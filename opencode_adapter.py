"""Read-only OpenCode V2 discovery, activity and local conversations."""
from __future__ import annotations

import json
import os
import sqlite3
import time
from contextlib import closing
from pathlib import Path
from typing import NamedTuple

import loop_detector
import observe
from claude_hook import role_name
import missions
import task_details
from session_policy import HISTORY, RECENT, project_for


class Activity(NamedTuple):
    project: str
    key: str
    item: dict
    profile: str
    history: list
    detail: dict


def _connect():
    base=Path(os.getenv('XDG_DATA_HOME') or Path.home()/'.local/share')
    path=observe.local_path(os.getenv('OPENCODE_DB') or str(base/'opencode/opencode.db'))
    if not path or path.is_symlink() or not path.is_file():raise FileNotFoundError
    # Keep WAL visibility while OpenCode is writing. Never create or migrate its database.
    return sqlite3.connect(path.as_uri()+'?mode=ro',uri=True,timeout=.05)

def folders():
    try:
        with closing(_connect()) as db:
            return [row[0] for row in db.execute(
                'SELECT directory FROM session_v2 WHERE time_archived IS NULL ORDER BY time_updated DESC LIMIT 100')]
    except (OSError,ValueError,sqlite3.Error):return []


TOOLS={'read':'read','grep':'search','glob':'search','websearch':'search',
          'shell':'command','bash':'command','patch':'edit','edit':'edit','write':'edit',
          'apply_patch':'edit','subagent':'delegate','task':'delegate'}
LABELS={'read':'Чтение файла','search':'Поиск в коде','command':'Запуск команды',
           'edit':'Изменение файла','delegate':'Запуск агента','tool':'Вызов инструмента'}

def _tokens(raw):
    if not isinstance(raw,str):return
    try:usage=json.loads(raw)
    except (ValueError,RecursionError):return
    if not isinstance(usage,dict):return
    if 'total' in usage:
        parts=[usage['total']]
    else:
        cache=usage.get('cache',{})
        if not isinstance(cache,dict):return
        parts=[usage.get('input'),usage.get('output'),usage.get('reasoning',0),
               cache.get('read',0),cache.get('write',0)]
    if all(type(n) is int and n>=0 for n in parts):return sum(parts)

def _loop_part(detector,mid,ordinal,raw,busy,at):
    """Read an OpenCode tool part while its source row is in scope."""
    if not isinstance(mid,str) or not mid or type(ordinal) is not int:
        detector.pause(at/1000)
        return
    try:part=json.loads(raw) if raw else None
    except (ValueError,TypeError,RecursionError):part=None
    state=part.get('state') if isinstance(part,dict) else None
    timing=part.get('time') if isinstance(part,dict) else None
    if not isinstance(state,dict) or not isinstance(timing,dict):
        detector.pause(at/1000)
        return
    start,end=timing.get('ran'),timing.get('completed')
    name=part.get('name')
    args=state.get('input')
    status=state.get('status')
    meta=state.get('metadata')
    if not isinstance(meta,dict):meta={}
    if (type(start) is not int or type(end) is not int or not busy<=start<=end<=at
            or not isinstance(args,dict) or status not in ('completed','error')
            or name in ('question','task','subagent') or meta.get('status')=='running'):
        detector.pause(at/1000)
        return
    call=(mid,ordinal)
    detector.begin(call,start/1000,name,args)
    result=state.get('content',state.get('output'))
    if isinstance(result,list) and result and all(isinstance(part,dict) and part.get('type')=='text'
            and isinstance(part.get('text'),str) for part in result):
        result='\n'.join(part['text'] for part in result)
    success=status=='completed'
    if success and name in ('bash','shell','exec_command'):
        # Completing the shell tool does not mean the command succeeded.
        code=meta.get('exit',meta.get('exitCode'))
        success=code==0 if type(code) is int else None
    detector.end(call,end/1000,result,success=success,error=state.get('error') if status=='error' else None,
                 truncated=bool(meta.get('truncated')))


def _loop_usage(db,sid,warning):
    """Only whole, measured messages can be attributed to this interval."""
    start,end=round(warning['startedAt']*1000),round(warning['lastAt']*1000)
    counts={}
    for mid,created,completed,usage in db.execute("""SELECT id,time_created,
            CASE WHEN json_valid(data) THEN json_extract(data,'$.time.completed') END,
            CASE WHEN json_valid(data) THEN json_extract(data,'$.tokens') END FROM session_message
            WHERE session_id=? AND type IN ('assistant','compaction')
            AND time_created<=? AND time_updated>=? LIMIT 513""",(sid,end,start)):
        if (len(counts)>=512 or not isinstance(mid,str) or not mid or mid in counts
                or type(created) is not int or type(completed) is not int
                or not start<=created<=completed<=end):return
        count=_tokens(usage)
        if count is None:return
        counts[mid]=count
    total=sum(counts.values())
    if counts and total<10**14:warning['tokens']=total


def _work(db,sid,busy,idle,now,item):
    """Union measured assistant intervals, excluding explicit question waits (milliseconds)."""
    floor=int((now-HISTORY)*1000)
    ceiling=int((now+30)*1000)
    spans=[]
    current=None
    latest=None
    tokens=None
    for mid,start,end,kind,usage in db.execute('''SELECT id,time_created,
            json_extract(data,'$.time.completed'),type,json_extract(data,'$.tokens') FROM session_message
            WHERE session_id=? AND type IN ('assistant','compaction') AND time_updated BETWEEN ? AND ?
            AND json_valid(data) ORDER BY seq''',(sid,floor,ceiling)):
        if not isinstance(start,int) or not 0<start<=ceiling:continue
        count=_tokens(usage)
        if count is not None:tokens=(tokens or 0)+count
        if kind!='assistant':continue
        latest=mid
        if end is None:
            if not idle and start>=busy:current=(mid,start)
        elif isinstance(end,int) and start<end<=ceiling:
            spans.append((max(floor,start),end))
    if tokens is not None and tokens<10**14:item['tokenCount']=tokens
    live=current and current[0]==latest and item['status']=='recent'
    if live:spans.append((max(floor,current[1]),round(item['stamp']*1000)))
    if not spans:return
    waits=[]
    for mid,start,end in db.execute('''SELECT message_id,json_extract(data,'$.time.ran'),
            json_extract(data,'$.time.completed') FROM session_part
            WHERE session_id=? AND type='tool' AND time_updated>=?
            AND instr(data,'"question"') AND json_valid(data) AND json_extract(data,'$.name')='question'
            ''',(sid,floor)):
        if not isinstance(start,int) or not 0<start<=ceiling:continue
        if end is None and live and mid==latest and start>=current[1]:
            end=ceiling
            item['action']='input'
        if isinstance(end,int) and start<end<=ceiling:waits.append((start,end))
    # Sweep boundaries once; parallel tool calls are already inside the assistant interval.
    events=[]
    for intervals,delta in ((spans,(1,0)),(waits,(0,1))):
        for start,end in intervals:
            if end>start:
                events.extend(((start,*delta),(end,-delta[0],-delta[1])))
    active=waiting=total=last=0
    for at,work,pause in sorted(events):
        if active and not waiting:total+=at-last
        active+=work
        waiting+=pause
        last=at
    item['workSeconds']=total/1000
    if live and item['action']!='input':item['workSince']=item['stamp']

class OpenCodePair(NamedTuple):
    parent: str
    child: str
    edge: dict

def _exchanges(db,parent,children,now,include_text=False):
    """Only completed subagent calls and OpenCode's delivered subagent notifications."""
    floor=int((now-HISTORY)*1000)
    ceiling=int((now+30)*1000)
    prompt="CASE WHEN length(p.data)<=262144 THEN json_extract(p.data,'$.state.input.prompt') END" if include_text else 'NULL'
    for stamp,child,target,text in db.execute(f'''SELECT p.time_updated,
            json_extract(p.data,'$.state.metadata.sessionID'),
            json_extract(p.data,'$.state.input.sessionID'),{prompt}
            FROM session_part p JOIN session_message m ON m.id=p.message_id AND m.session_id=p.session_id
            WHERE p.session_id=? AND m.type='assistant' AND p.type='tool'
            AND p.time_updated BETWEEN ? AND ? AND instr(p.data,'"subagent"')
            AND json_valid(p.data) AND json_extract(p.data,'$.name')='subagent'
            AND json_extract(p.data,'$.state.status')='completed'
            ORDER BY m.seq,p.ordinal''',(parent,floor,ceiling)):
        if child in children and (target is None or target==child) and isinstance(stamp,int):
            yield stamp/1000,parent,child,'send' if target else 'delegate',text
    body="CASE WHEN length(data)<=262144 THEN json_extract(data,'$.text') END" if include_text else 'NULL'
    for stamp,child,text in db.execute(f'''SELECT time_created,json_extract(data,'$.metadata.childID'),{body}
            FROM session_message WHERE session_id=? AND type='synthetic'
            AND time_created BETWEEN ? AND ? AND json_valid(data)
            AND json_extract(data,'$.metadata.source')='subagent'
            AND json_extract(data,'$.metadata.state')='completed' ORDER BY seq''',(parent,floor,ceiling)):
        if child in children and isinstance(stamp,int):
            yield stamp/1000,child,parent,'reply',text

def _comment(raw,before_tool,include_text):
    """V2 persists assistant text at text.end. Unphased prose needs a following tool."""
    try:part=json.loads(raw)
    except (ValueError,TypeError,RecursionError):return None
    if not isinstance(part,dict) or part.get('type','text')!='text':return None
    if part.get('synthetic') or part.get('ignored'):return None
    native=part.get('native',{})
    if not isinstance(native,dict):return None
    phases=[obj['phase'] for obj in (part,native,*native.values())
            if isinstance(obj,dict) and obj.get('phase') is not None]
    if phases:
        if any(p!='commentary' for p in phases):return None
    elif not before_tool:return None
    # An empty filtered comment supersedes the previous caption.
    return task_details.excerpt(part.get('text')) if include_text else ''

def scan(roots,local,now,chats=None,records=None):
    """OpenCode V2. Public excerpts are restricted to the local detail scan."""
    try:
        with closing(_connect()) as db:
            return _read(db,roots,local,now,chats,records)
    except (OSError,ValueError,sqlite3.Error):return []

def _read(db,roots,local,now,chats,records=None):
    found=[]
    comments=chats is not None and os.getenv('OFFICE_PLAN_TITLES')!='0'
    with db:
        db.execute('BEGIN')
        candidates=db.execute('''SELECT id,parent_id,directory,agent,time_busy,time_idle
            FROM session_v2 WHERE time_archived IS NULL AND time_busy IS NOT NULL
            AND (time_idle IS NULL OR time_idle<time_busy OR time_idle>=?) ORDER BY time_updated DESC LIMIT 512''',
            ((now-HISTORY)*1000,))
        members={}
        for sid,parent,cwd,agent,busy,idle in candidates:
            if not isinstance(sid,str) or not 0<len(sid)<=256:continue
            if not isinstance(busy,int) or not 0<busy<=(now+30)*1000:continue
            if idle is not None and (not isinstance(idle,int) or not 0<idle<=(now+30)*1000):continue
            # A resumed session retains the preceding idle timestamp until it stops again.
            if idle and idle<busy:idle=None
            try:pid=project_for(cwd,roots)
            except (OSError,RuntimeError,ValueError):continue
            if pid in local:members[sid]=(pid,parent,agent,busy,idle)
        families={}
        for sid,(pid,parent,agent,busy,idle) in members.items():
            key=observe.anon('opencode:'+sid)
            child=parent in members and members[parent][0]==pid and parent!=sid
            session=observe.anon('opencode:'+parent) if child else key
            stamp=(idle or busy)/1000
            action='stopped' if idle else 'work'
            calls=[]
            notes=[]
            latest_note=None
            detector=loop_detector.Detector() if comments and not idle else None
            messages=db.execute('''SELECT id,time_updated,time_created FROM session_message
                WHERE session_id=? AND type='assistant' ORDER BY seq DESC LIMIT 32''',(sid,))
            for mid,updated,created in messages:
                if not isinstance(updated,int) or not busy<=updated<=(idle or (now+30)*1000):continue
                stamp=max(stamp,updated/1000)
                if now-updated/1000>=HISTORY or len(calls)>=task_details.HISTORY_LIMIT:continue
                last_tool=None
                for at,name,ordinal,raw in db.execute('''SELECT time_updated,
                        CASE WHEN length(CAST(data AS BLOB))<=262144 THEN
                            CASE WHEN json_valid(data) THEN json_extract(data,'$.name') END END,ordinal,
                        CASE WHEN ? AND time_updated>=? AND length(CAST(data AS BLOB))<=262144 THEN data END
                        FROM session_part WHERE session_id=? AND message_id=? AND type='tool'
                        ORDER BY ordinal DESC LIMIT 32''',(detector is not None,(now-loop_detector.WINDOW)*1000,sid,mid)):
                    if not isinstance(at,int) or not busy<=at<=(idle or (now+30)*1000):continue
                    if now-at/1000>=HISTORY:continue
                    if last_tool is None and isinstance(ordinal,int):last_tool=ordinal
                    calls.append((at/1000,TOOLS.get(name,'tool')))
                    if detector and now-at/1000<=loop_detector.WINDOW:
                        _loop_part(detector,mid,ordinal,raw,busy,at)
                if not isinstance(created,int) or created<busy:continue
                # Parts can be persisted after the message timestamp while a tool is running.
                # Keep phase checks for activity even when SQLite must omit the text.
                floor=max(created,(now-HISTORY)*1000)
                ceiling=min(idle or now*1000,now*1000)
                for at,ordinal,raw in db.execute('''SELECT time_updated,ordinal,
                        CASE WHEN ? THEN data WHEN json_valid(data) THEN json_remove(data,'$.text') END
                        FROM session_part
                        WHERE session_id=? AND message_id=? AND type='text'
                        AND length(CAST(data AS BLOB))<=262144 ORDER BY ordinal DESC LIMIT 32''',(comments,sid,mid)):
                    if not isinstance(at,int) or not floor<=at<=ceiling:continue
                    if not isinstance(ordinal,int):continue
                    text=_comment(raw,last_tool is not None and ordinal<last_tool,comments)
                    if text is None:continue
                    stamp=max(stamp,at/1000)
                    if not comments:continue
                    note=dict(kind='commentary',stamp=at/1000,label=text)
                    if latest_note is None or note['stamp']>latest_note['stamp']:latest_note=note
                    if text:notes.append(note)
            calls.sort(key=lambda r:-r[0])
            if calls:
                latest,kind=calls[0]
                stamp=max(stamp,latest)
                if not idle and latest>=stamp-2:action=kind
            if now-stamp>=HISTORY:continue
            status='idle' if idle else 'recent' if now-stamp<=RECENT else 'uncertain'
            item=dict(session=session,actor=key if child else '',role=observe.role_index(agent),
                      turn=observe.anon(f'opencode:{sid}:{busy}'),ticket='',pipeline=False,
                      action=action,stamp=stamp,status=status,source='log',tool='opencode')
            if not parent and records is not None and pid in records:
                records[pid][key]=missions.opencode_turn(item['turn'],key,busy/1000,idle/1000 if idle else None)
            if chats is not None:
                _work(db,sid,busy,idle,now,item)
                if child:families.setdefault((pid,parent),set()).add(sid)
            history=[dict(kind='call',stamp=at,label=LABELS[kind])
                     for at,kind in calls[:task_details.HISTORY_LIMIT]]
            if notes:
                history=sorted(history+notes,key=lambda r:-r['stamp'])[:task_details.HISTORY_LIMIT]
            detail={}
            if detector and status=='recent' and item['action']!='input':
                warning=detector.warning(now)
                if warning and now-warning['lastAt']<=RECENT:
                    _loop_usage(db,sid,warning)
                    detail['loop']=warning
            if latest_note and latest_note['label'] and status=='recent' and now-latest_note['stamp']<task_details.AGE:
                detail.update(progress=task_details.progress_line(latest_note['label']),progressAt=latest_note['stamp'])
            if comments and role_name(agent):detail['roleName']=agent
            found.append(Activity(pid,key,item,observe.anon(agent),history,detail))
        pairs={}
        for (pid,parent),children in families.items():
            owner=observe.anon('opencode:'+parent)
            bucket=records[pid].get(owner) if records and pid in records else None
            delegated=set()
            for at,sender,receiver,kind,_ in _exchanges(db,parent,children,now):
                child=sender if kind=='reply' else receiver
                key=observe.anon('opencode:'+child)
                edge=dict(stamp=at,sender=observe.anon('opencode:'+sender),
                          receiver=observe.anon('opencode:'+receiver),kind=kind)
                if bucket and bucket['started']<=at and (not members[parent][4] or at<=members[parent][4]/1000):
                    if kind=='delegate':delegated.add(child)
                    if kind!='reply' or child in delegated:missions.opencode_event(bucket,edge)
                if (pid,key) not in pairs or pairs[pid,key].edge['stamp']<=at:
                    pairs[pid,key]=OpenCodePair(parent,child,edge)
    for (pid,key),pair in pairs.items():chats[pid][key]=pair
    return found


def chat_rows(parent, child, roots, project, message_body):
    rows = []
    try:
        with closing(_connect()) as db:
            db.execute('BEGIN')
            members = {sid: (owner, project_for(cwd, roots)) for sid, owner, cwd in db.execute(
                'SELECT id,parent_id,directory FROM session_v2 WHERE id IN (?,?) AND time_archived IS NULL',
                (parent, child))}
            if members.get(child) != (parent, project) or parent not in members or members[parent][1] != project:
                return None
            for stamp, sender, _, kind, text in _exchanges(db, parent, {child}, time.time(), True):
                if kind == 'reply':
                    # Strip only the known OpenCode envelope. Never display a raw notification.
                    header, _, body = text.partition('\n') if isinstance(text, str) else ('', '', '')
                    if not (header.startswith(f'<background-result kind="subagent" sessionID="{child}" state="completed" ')
                            and header.endswith('>') and body.endswith('\n</background-result>')):
                        text = None
                    else:
                        text = body.removesuffix('\n</background-result>')
                body = message_body(text) if isinstance(text, str) and len(text) <= 65536 else dict(text='', hidden=True)
                rows.append(dict(sender=observe.anon('opencode:'+sender), stamp=stamp, status='sent',
                                 kind='delegate' if kind == 'delegate' else 'message', **body))
    except (sqlite3.Error, OSError, RuntimeError, ValueError):
        return None
    return rows
