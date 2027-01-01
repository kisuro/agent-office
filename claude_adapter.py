"""Read-only local Claude Code transcripts plus the opt-in hook's metadata."""
from __future__ import annotations

from collections import defaultdict
from contextlib import closing
from dataclasses import dataclass
from datetime import datetime
import json
import os
import re
from pathlib import Path
import sqlite3
import stat

import observe
from claude_hook import identifier, participant, role_name, TOOLS, EVENTS
from session_policy import HISTORY, RECENT, project_for
import task_details

LIMIT=2*1024*1024
LABELS={'read':'Чтение файла','search':'Поиск в коде','command':'Запуск команды',
        'edit':'Изменение файла','delegate':'Запуск агента','tool':'Вызов инструмента',
        'message':'Сообщение','input':'Ожидание ответа','approval':'Ожидание разрешения'}


def home():
    return observe.local_path(os.environ.get('CLAUDE_CONFIG_DIR') or str(Path.home()/'.claude'))


def link(path):
    try:
        return path.is_symlink() or bool(getattr(path.lstat(),'st_file_attributes',0)&0x400)
    except FileNotFoundError:return False


def files():
    base=home()
    if not base:return []
    root=base/'projects'
    paths=[]
    try:
        if link(base) or link(root) or not root.is_dir():return []
        for folder,dirs,names in os.walk(root,followlinks=False):
            path=Path(folder)
            depth=len(path.relative_to(root).parts)
            dirs[:]=[d for d in dirs if depth<3 and (depth!=2 or d=='subagents') and not link(path/d)]
            if depth not in (1,3):continue
            for name in names:
                if not name.endswith('.jsonl'):continue
                file=path/name
                if link(file) or not file.is_file():continue
                sid=identifier(file.stem if depth==1 else path.parent.name)
                aid=identifier(file.stem[6:]) if depth==3 and name.startswith('agent-') else ''
                if not sid or (depth==3 and not aid):continue
                stat=file.stat()
                paths.append((stat.st_mtime_ns,file,sid,aid,stat.st_size,stat.st_ino))
    except (OSError,ValueError):pass
    return sorted(paths,reverse=True)[:512]


def lines(path,size):
    from conversations import open_log
    base=home()
    if not base or not path.resolve(strict=True).is_relative_to((base/'projects').resolve()):return
    expected=path.lstat()
    with open(path,'rb',opener=open_log) as f:
        actual=os.fstat(f.fileno())
        if not stat.S_ISREG(actual.st_mode) or not os.path.samestat(expected,actual):return
        start=max(0,size-LIMIT)
        f.seek(start)
        for raw in f.read(LIMIT).split(b'\n')[int(bool(start)):-1]:
            if not raw:continue
            try:row=json.loads(raw)
            except (ValueError,RecursionError):continue
            if isinstance(row,dict):yield row


def folders():
    found=[]
    for _,path,sid,aid,size,_ in files()[:100]:
        if aid:continue
        try:
            for row in lines(path,size):
                if row.get('sessionId')==sid and observe.local_path(row.get('cwd')):
                    found.append(row['cwd'])
                    break
        except (ValueError,OSError,RuntimeError):pass
    return found


def timestamp(value):
    if type(value) in (float,int) and 0<value<10**13:
        return value/1000 if value>10**11 else value
    if isinstance(value,str):
        try:return datetime.fromisoformat(value.replace('Z','+00:00')).timestamp()
        except (ValueError,OverflowError,OSError):pass
    return 0


def tokens(usage):
    if not isinstance(usage,dict):return None
    parts=[usage.get('input_tokens'),usage.get('output_tokens'),
           usage.get('cache_creation_input_tokens',0),usage.get('cache_read_input_tokens',0)]
    if all(type(n) is int and n>=0 for n in parts) and sum(parts)<10**14:return sum(parts)


@dataclass
class Signal:
    stamp: float
    action: str
    call: str=''
    turn: str=''
    profile: str=''
    request: str=''
    message: str=''
    count: int | None=None
    child: str=''
    complete: bool=False
    assignment: dict | None=None
    began: bool=False


def events(row,sid,details):
    """Project a transcript record without retaining a user message or tool result."""
    at=timestamp(row.get('timestamp'))
    if not at:return
    message=row.get('message')
    if not isinstance(message,dict):return
    if row.get('type')=='user' and message.get('role')=='user' and not row.get('isMeta'):
        # The input itself is never collected. A request is only a recent signal.
        if isinstance(message.get('content'),str):
            yield Signal(at,'request')
            return
    if not isinstance(message.get('content'),list):return
    if row.get('type')=='assistant' and message.get('role')=='assistant':
        yield Signal(at,'work',request=observe.anon(identifier(row.get('requestId'))),
                     message=observe.anon(identifier(message.get('id'))),count=tokens(message.get('usage')))
        for block in message['content']:
            if not isinstance(block,dict) or block.get('type')!='tool_use':continue
            call=observe.anon(identifier(block.get('id')))
            name=block.get('name')
            if not call or not isinstance(name,str):continue
            data=block.get('input')
            signal=Signal(at,TOOLS.get(name,'tool'),call)
            if signal.action=='delegate' and isinstance(data,dict):
                signal.profile=role_name(data.get('subagent_type'))
                prompt=data.get('prompt')
                if details and isinstance(prompt,str) and len(prompt)<=65536:
                    from conversations import message_body
                    signal.assignment=message_body(prompt)
            yield signal
        if message.get('stop_reason')=='end_turn':yield Signal(at,'done')
    elif row.get('type')=='user' and message.get('role')=='user':
        result=row.get('toolUseResult')
        replies=[block for block in message['content'] if isinstance(block,dict) and block.get('type')=='tool_result']
        for block in replies:
            call=observe.anon(identifier(block.get('tool_use_id')))
            if not call:continue
            signal=Signal(at,'result',call)
            if len(replies)==1 and not block.get('is_error') and isinstance(result,dict):
                child=identifier(result.get('agentId'))
                if child and result.get('status') in ('completed','async_launched'):
                    signal.child=participant(sid,child)
                    signal.complete=result['status']=='completed'
            yield signal


def transcript(path,sid,aid,size,roots,local,details):
    pid=None
    signals=[]
    role=''
    matched={}
    for row in lines(path,size):
        if row.get('sessionId')!=sid or (row.get('agentId') or '')!=aid:continue
        cwd=row.get('cwd')
        if not isinstance(cwd,str):continue
        if cwd not in matched:matched[cwd]=project_for(cwd,roots)
        if matched[cwd] not in local or (pid and pid!=matched[cwd]):return None
        pid=matched[cwd]
        role=role_name(row.get('agentType')) or role
        signals.extend(events(row,sid,details))
    if pid and signals:
        if aid and not role:
            meta=path.with_suffix('.meta.json')
            try:
                if not link(meta) and meta.is_file() and meta.stat().st_size<=16384:
                    from conversations import open_log
                    with open(meta,'rb',opener=open_log) as f:
                        info=json.loads(f.read(16384))
                        if isinstance(info,dict):role=role_name(info.get('agentType'))
            except (OSError,ValueError,RecursionError):pass
        if role and signals[0].action!='delegate':signals[0].profile=role
        return pid,participant(sid),participant(sid,aid) if aid else '',signals


def hook_events(roots,local,now):
    path=Path.home()/'.local/share/agent-office-bridge/claude.sqlite3'
    try:
        if link(path.parent) or link(path) or not path.is_file():return
        with closing(sqlite3.connect(path.as_uri()+'?mode=ro',uri=True,timeout=.05)) as db:
            db.execute('PRAGMA trusted_schema=OFF')
            allowed=set(TOOLS.values()) | set(EVENTS.values())
            for pid,root,session,actor,turn,profile,at,action,call,child,complete,count in db.execute(
                    'SELECT * FROM signals WHERE stamp BETWEEN ? AND ? ORDER BY rowid DESC LIMIT 10000',
                    (now-HISTORY,now+30)):
                if pid not in local or not root or root!=observe.anon(roots[pid]):continue
                if not session or action not in allowed or not isinstance(at,(float,int)):continue
                if not all(isinstance(v,str) and re.fullmatch('[a-f0-9]{16}|',v)
                           for v in (session,actor,turn,call,child)):continue
                if type(count) is not int or not 0<=count<10**14:count=None
                yield pid,session,actor,Signal(at,action,call,turn,role_name(profile),
                    child=child,complete=bool(complete),count=count,began=action in ('request','work'))
    except (OSError,ValueError,sqlite3.Error):pass


def summarize(session,actor,signals,now):
    role=''
    calls={}
    counts={}
    edges=[]
    turn=''
    elapsed=0
    started=None
    signals.sort(key=lambda e:e.stamp)
    # A response can span blocks, some without requestId. Resolve aliases
    # before counting so it doesn't matter which block arrived first.
    requests={s.message:s.request for s in signals if s.request and s.message}
    for s in signals:
        if s.action!='delegate' and s.profile:role=s.profile
        if s.turn and s.turn!=turn:
            # No stop for the previous request: the gap isn't measured work.
            started=None
            turn=s.turn
        request=s.request or requests.get(s.message)
        if s.count is not None and (request or s.message):
            counts[request or 'message:'+s.message]=s.count
        if s.began and started is None:
            started=s.stamp
        if s.action in ('done','stopped','approval','input') and started is not None:
            elapsed+=s.stamp-started
            started=None
        if s.call and s.action in LABELS and (s.call not in calls or s.assignment is not None):
            calls[s.call]=s
        if s.child and s.call in calls and calls[s.call].action=='delegate':
            edges.append((calls[s.call],s))
    last=signals[-1]
    if last.action in ('done','stopped'):status='idle'
    elif now-last.stamp>RECENT:status='uncertain'
    elif last.action in ('approval','input'):status=last.action
    else:status='recent'
    item=dict(session=session,actor=actor,turn=turn,role=observe.role_index(role),ticket='',pipeline=False,
              stamp=last.stamp,status=status,action=last.action,source='log',tool='claude')
    if counts and sum(counts.values())<10**14:
        item.update(tokenCount=sum(counts.values()),tokenPartial=True)
    if elapsed:item['workSeconds']=elapsed
    history=[dict(kind='call',stamp=c.stamp,label=LABELS[c.action])
             for c in sorted(calls.values(),key=lambda c:-c.stamp)[:task_details.HISTORY_LIMIT]]
    return item,history,role,edges


def scan(roots,local,now,cache,details=True):
    groups=defaultdict(list)
    current={}
    bindings=frozenset(local)
    for mtime,path,sid,aid,size,ino in files():
        if now-mtime/1e9>=HISTORY:continue
        signature=(path,mtime,size,ino,bindings,details)
        try:
            record=cache[signature] if signature in cache else transcript(path,sid,aid,size,roots,local,details)
        except (OSError,ValueError,RuntimeError,RecursionError,OverflowError):continue
        current[signature]=record
        if record:
            pid,session,actor,signals=record
            groups[pid,session,actor].extend(s for s in signals if -30<=now-s.stamp<HISTORY)
    cache.clear()
    cache.update(current)
    for pid,session,actor,s in hook_events(roots,local,now):
        groups[pid,session,actor].append(s)
    result={}
    pairs=defaultdict(dict)
    for (pid,session,actor),signals in groups.items():
        if not signals:continue
        key=actor or session
        item,history,role,edges=summarize(session,actor,signals,now)
        result[pid,key]=(item,history,role)
        for call,reply in edges:
            pair=pairs[pid,reply.child]
            # Prefer the log's filtered assignment and the hook's final request usage.
            previous=pair.get(call.call)
            if previous and previous[2].count is not None and reply.count is None:
                reply=previous[2]
            pair[call.call]=(key,call,reply)
    chats=defaultdict(dict)
    for (pid,child),pairs_for_child in pairs.items():
        rows=[]
        if (pid,child) not in result:continue
        for parent,call,reply in pairs_for_child.values():
            item,history,role=result[pid,child]
            if item['session']!=parent:continue
            if not role and call.profile:
                item['role']=observe.role_index(call.profile)
                result[pid,child]=(item,history,call.profile)
            if reply.complete and reply.count is not None and 'tokenCount' not in item:
                # A hook only accounts for the last request. Never add it to transcript totals.
                item.update(tokenCount=reply.count,tokenPartial=True)
            if reply.complete and item['stamp']<=reply.stamp:
                item.update(action='done',status='idle',stamp=reply.stamp)
            edge=dict(sender=parent,receiver=child,kind='delegate',stamp=call.stamp)
            if details:
                rows.append(dict(sender=parent,kind='delegate',stamp=call.stamp,status='sent',
                                 **(call.assignment or dict(text='',hidden=True))))
            if reply.complete:
                edge=dict(sender=child,receiver=parent,kind='reply',stamp=reply.stamp)
                if details:rows.append(dict(sender=child,kind='message',stamp=reply.stamp,status='sent',
                                            text='',hidden=True))
            chats[pid][child]=(edge,rows)
    return result,chats
