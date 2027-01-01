"""Read-only local session discovery. Keep only allowlisted metadata between polls."""
from __future__ import annotations

import json
import os
import re
import sqlite3
import time
from datetime import datetime
from pathlib import Path

import claude_adapter
import local_text
import loop_detector
import missions
import observe
import opencode_adapter
import task_details
from session_policy import HISTORY, RECENT, project_for

MAX_FILE = 2 * 1024 * 1024
END = {'task_complete', 'turn_complete', 'turn_completed', 'turn_aborted',
       'task_aborted', 'shutdown_complete', 'turn_failed'}
# Outside the detail window only read usage, turn boundaries and wait transitions.
TIME_MARKERS = tuple(name.encode() for name in (*END,'task_started','turn_started','token_count',
                     'wait','Wait','approval','request_user_input','requestUserInput'))
WAIT_ACTIONS = ('agents','approval','input')
PLAN_MARKERS = (b'plan_update', b'turn_plan_updated', b'update_plan', b'Plan updated')
ACTIONS = {'exec_command_begin': 'command', 'exec_command_end': 'result',
           'patch_apply_begin': 'edit', 'patch_apply_end': 'result',
           'mcp_tool_call_begin': 'tool', 'mcp_tool_call_end': 'result',
           'web_search_begin': 'search', 'web_search_end': 'result',
           'collab_waiting_begin': 'agents', 'collab_waiting_end': 'result',
           'agent_message': 'message', 'agent_reasoning': 'work',
           'agent_message_delta': 'message', 'token_count': 'work',
           'user_message': 'request', 'exec_approval_request': 'approval',
           'apply_patch_approval_request': 'approval', 'request_user_input': 'input',
           'collab_agent_spawn_end': 'delegate', 'collab_agent_spawn_begin': 'delegate'}
TOOLS = {'exec_command':'command', 'shell':'command', 'shell_command':'command',
         'apply_patch':'edit', 'wait_agent':'agents', 'wait':'agents',
         'spawn_agent':'delegate', 'request_user_input':'input', 'web_search':'search'}

def obj(v):
    return v if isinstance(v,dict) else {}

def when(v):
    if isinstance(v,(float,int)) and 0<v<10**13:
        return v/1000 if v>10**11 else v
    if isinstance(v,str):
        try:return datetime.fromisoformat(v.replace('Z','+00:00')).timestamp()
        except (ValueError,OverflowError,OSError):pass
    return 0

def identity(v):
    source=obj(v.get('source'))
    sub=obj(source.get('subagent') or source.get('subAgent') or source.get('sub_agent'))
    spawn=obj(sub.get('thread_spawn') or sub.get('threadSpawn'))
    parent=v.get('parentThreadId') or v.get('parent_thread_id') or spawn.get('parent_thread_id') or spawn.get('parentThreadId')
    role=v.get('agentRole') or v.get('agent_role') or spawn.get('agent_role') or spawn.get('agentRole')
    idx=observe.role_index(role)
    # Guardian is a local display label, not a declared project profile.
    name='Guardian' if not role and sub.get('other')=='guardian' else claude_adapter.role_name(role)
    aid=observe.anon(v.get('id'))
    if not aid:raise ValueError('Missing Codex thread ID')
    return dict(session=observe.anon(parent) or aid,actor=aid if parent or sub or idx>=0 else '',
                role=idx,profile=observe.anon(role),role_name=name,turn='',ticket='',pipeline=False)

def recent_paths(home):
    # Bound discovery to the active sessions tree. Never follow symlinks or paths supplied in records.
    root=home/'sessions'
    if root.is_symlink() or not root.is_dir():return []
    files=[]
    for base,dirs,names in os.walk(root,followlinks=False):
        if len(Path(base).relative_to(root).parts)>=4:dirs.clear()
        for name in names:
            if not name.startswith('rollout-') or not name.endswith('.jsonl'):continue
            p=Path(base)/name
            try:
                if not p.is_symlink() and p.is_file():files.append((p.stat().st_mtime,p))
            except OSError:pass
    return [p for _,p in sorted(files,reverse=True)[:512]]

def diagnostics(home,roots,ref,opencode=False):
    """Only for the signed-in local owner. No message bodies, titles or device keys."""
    root=Path(roots[ref])
    now=time.time()
    paths=recent_paths(home)
    result=dict(path=str(root),exists=root.is_dir(),files=len(paths),recent=0,matched=0,
                errors=0,last=None,logDir=(home/'sessions').is_dir())
    for path in paths:
        try:
            stamp=path.stat().st_mtime
            if now-stamp>HISTORY:continue
            result['recent']+=1
            with path.open('rb') as f:meta=header(f)
            if not meta.get('cwd'):
                result['errors']+=1
            elif project_for(meta['cwd'],roots)==ref:
                result['matched']+=1
                result['last']=max(result['last'] or 0,stamp)
        except (OSError,ValueError,TypeError,RuntimeError,RecursionError):result['errors']+=1
    if opencode:
        claude,_=claude_adapter.scan(roots,{ref},now,{},False)
        for item,_,_ in claude.values():
            result['logDir']=True
            result['matched']+=1
            result['recent']+=1
            result['last']=max(result['last'] or 0,item['stamp'])
        for activity in opencode_adapter.scan(roots,{ref},now):
            result['logDir']=True
            result['matched']+=1
            result['recent']+=1
            result['last']=max(result['last'] or 0,activity.item['stamp'])
    return result

def indexed(home):
    """Use only the cwd column of recent non-archived projects. No DB writes."""
    for db in sorted(home.glob('state_*.sqlite'),key=lambda p:len(p.name),reverse=True):
        if db.is_symlink() or not db.is_file():continue
        try:
            conn=sqlite3.connect(db.as_uri()+'?mode=ro',uri=True,timeout=.1)
            try:
                conn.execute('PRAGMA query_only=ON')
                conn.execute('PRAGMA trusted_schema=OFF')
                return [p for (p,) in conn.execute(
                    'SELECT cwd FROM threads WHERE archived=0 ORDER BY updated_at DESC LIMIT 300')]
            finally:conn.close()
        except (sqlite3.Error,OSError,ValueError):continue
    return []

def header(fp):
    line=fp.readline(MAX_FILE+1)
    if len(line)>MAX_FILE or not line.endswith(b'\n'):return {}
    item=obj(json.loads(line))
    if item.get('type')!='session_meta':return {}
    meta=obj(item.get('payload'))
    info=identity(meta)
    source=obj(meta.get('source'))
    sub=obj(source.get('subagent') or source.get('subAgent') or source.get('sub_agent'))
    spawn=obj(sub.get('thread_spawn') or sub.get('threadSpawn'))
    path=spawn.get('agent_path') or spawn.get('agentPath') or meta.get('agent_path') or meta.get('agentPath')
    info['aliases']=[]
    if isinstance(path,str) and path.startswith('/'):
        info['aliases'].append(observe.anon(path))
        if path.startswith('/root/') and path.count('/')==2:
            info['aliases'].append(observe.anon(path[6:]))
    nickname=spawn.get('agent_nickname') or spawn.get('agentNickname') or meta.get('agent_nickname') or meta.get('agentNickname')
    if nickname:info['aliases'].append(observe.anon(nickname))
    created=when(meta.get('timestamp') or item.get('timestamp'))
    if created and spawn and info['session']!=info['actor']:
        info['links']=[dict(sender=info['session'],receiver=info['actor'],stamp=created,kind='delegate')]
    return dict(cwd=meta.get('cwd'),**info)

def folders(home,opencode=False):
    """Local owner only. No path supplied by a browser is ever opened."""
    paths=indexed(home)
    if opencode:
        paths.extend(opencode_adapter.folders())
        paths.extend(claude_adapter.folders())
    try:
        import tomllib
        with (home/'config.toml').open('rb') as f:
            paths.extend(obj(tomllib.load(f).get('projects')).keys())
    except (OSError,ValueError,ImportError):pass
    for p in recent_paths(home)[:100]:
        try:
            with p.open('rb') as f:paths.append(header(f).get('cwd'))
        except (OSError,ValueError,RecursionError):pass
    out=[]
    for path in paths:
        path=observe.local_path(path)
        if path is None:continue
        try:
            root=Path(path).resolve(strict=True)
            if not root.is_dir() or root in (root.parent,Path.home()) or root==home or home in root.parents:continue
            root=next((x for x in (root,*root.parents) if (x/'.git').is_dir()),root)
            if root in (root.parent,Path.home()) or root in out:continue
            out.append(root)
        except (OSError,RuntimeError,ValueError):pass
    return out[:64]

# Keep only short-lived, pseudonymous endpoints. A wait request alone isn't a reply.
FLOW_SECONDS=12
MESSENGERS={'sendinput','sendmessage','followuptask'}
AGENT_TOOLS=MESSENGERS | {'spawnagent','waitagent','wait'}

def parse_object(raw):
    if isinstance(raw,str) and len(raw)<131072:
        try: return obj(json.loads(raw))
        except (ValueError,RecursionError):return {}
    return obj(raw)

def token(raw):
    return raw.replace('_','').lower() if isinstance(raw,str) else ''

def plan_step(s,plan):
    # The current plan step is displayed only in the local owner's browser.
    # Never export prompt/arguments, free-form messages or tool outputs.
    s.pop('step',None)
    if os.getenv('OFFICE_PLAN_TITLES')=='0' or not isinstance(plan,list):return
    for row in plan:
        step=obj(row).get('step')
        if token(obj(row).get('status'))!='inprogress' or not isinstance(step,str):continue
        text=task_details.public_line(step)
        if text:s['step']=text
        return

def tool_action(name,args):
    if name in ('exec_command','shell_command','shell'):
        cmd=args.get('cmd',args.get('command',''))
        if isinstance(cmd,list):cmd=' '.join(x for x in cmd if isinstance(x,str))
        if isinstance(cmd,str):
            if re.search(r'\b(pytest|unittest|playwright test|vitest|npm test|swift test|go test|cargo test|mvn test|xcodebuild test)\b',cmd):return 'test'
            if re.search(r'\b(npm run build|swift build|cargo build|xcodebuild|make|gradle build)\b',cmd):return 'build'
            if re.search(r'\bgit (diff|show|status|log)\b',cmd):return 'diff'
            if re.match(r'^\s*(rg|grep|find|cat|sed|head|tail|ls)\s',cmd):return 'read'
    return TOOLS.get(name,'tool')

def exchange(s,p,event,stamp,dispatch):
    me=s['actor'] or s['session']
    def assignment(message):
        if dispatch is None:return ''
        return task_details.assignment(message)
    def assigned(dest,text):
        if not dest or not text:return
        recent=dict(s.get('assigned',{}))
        recent[dest]=(stamp,text)
        s['assigned']=dict(list(recent.items())[-32:])
    def link(a,b,kind):
        if not a or not b or a==b:return
        s['links']=[*s.get('links',[])[-23:],dict(sender=a,receiver=b,stamp=stamp,kind=kind)]
    def recipients(ids):
        if not isinstance(ids,list):ids=[ids]
        return [v for x in ids[:8] if (v:=observe.anon(x))]
    def message(targets,body,status):
        if dispatch is None:return
        if targets:dispatch['targets']=targets
        if body:
            if task_details.encrypted_message(body):
                dispatch['encrypted']=True
            else:
                text,hidden=local_text.redact(task_details.message_text(body))
                if text:dispatch['text']=text
                if hidden:dispatch['hidden']=True
        dispatch['status']=status
    def wait_for(ids):
        s['waiting_for']=recipients(ids)
        return 'agents'
    def received(statuses):
        for who,value in list(obj(statuses).items())[:12]:
            state=obj(value).get('status',value)
            if state=='completed' or 'completed' in obj(state):
                link(observe.anon(who),me,'reply')
        return 'result'
    if event.startswith('collab_') and p.get('sender_thread_id') and observe.anon(p['sender_thread_id'])!=me:
        return
    if event in ('collab_agent_interaction_begin','collab_agent_interaction_end'):
        targets=recipients(p.get('receiver_thread_id') or p.get('receiver_thread_ids'))
        status=p.get('status')
        failed=p.get('error') or token(status) in ('notfound','failed','errored','cancelled') or 'errored' in obj(status)
        finished=event.endswith('_end')
        message(targets,p.get('message') or p.get('prompt'),'failed' if failed else 'sent' if finished else 'pending')
        if failed:return 'result'
        if finished:
            for dest in targets:link(me,dest,'send')
        return 'message'
    if event=='collab_agent_spawn_end':
        status=p.get('status')
        if p.get('error') or token(status) in ('notfound','failed','errored','cancelled') or 'errored' in obj(status):
            return 'result'
        dest=observe.anon(p.get('new_thread_id'))
        link(me,dest,'delegate')
        assigned(dest,assignment(p.get('prompt')))
        return 'delegate'
    if event=='collab_waiting_begin':return wait_for(p.get('receiver_thread_ids',[]))
    if event=='collab_waiting_end':return received(p.get('statuses'))
    if event in ('item_started','item_completed'):
        item=obj(p.get('item'))
        kind=token(item.get('type'))
        if kind=='subagentactivity' and event=='item_completed':
            who=observe.anon(item.get('agent_thread_id') or item.get('agentThreadId'))
            if item.get('kind')=='started':link(me,who,'delegate')
            if item.get('kind')=='completed':link(who,me,'reply')
        if kind!='collabagenttoolcall':return
        sender=observe.anon(item.get('sender_thread_id') or item.get('senderThreadId'))
        if sender and sender!=me:return
        ids=item.get('receiver_thread_ids') or item.get('receiverThreadIds') or []
        tool=token(item.get('tool'))
        if tool in MESSENGERS:
            status=token(item.get('status'))
            confirmed=event=='item_completed' and status=='completed'
            failed=status in ('failed','cancelled','errored','notfound') or item.get('error')
            message(recipients(ids),item.get('message') or item.get('prompt'),
                    'failed' if failed else 'sent' if confirmed else 'pending')
            if failed:return 'result'
            if not confirmed:return 'message'
        if tool in ('wait','waitagent'):
            if event=='item_started':return wait_for(ids)
            return received(item.get('agents_states') or item.get('agentsStates'))
        if event=='item_completed' and item.get('status')=='completed' and tool in AGENT_TOOLS:
            for dest in recipients(ids):
                link(me,dest,'delegate' if tool=='spawnagent' else 'send')
                if tool=='spawnagent':assigned(dest,assignment(item.get('prompt')))
            return 'delegate' if tool=='spawnagent' else 'message'
    if event in ('function_call','custom_tool_call'):
        name=task_details.tool_name(p.get('name'))
        if not name:return
        args=parse_object(p.get('arguments') or p.get('input'))
        tool=token(name)
        if tool=='updateplan':
            if dispatch is not None:plan_step(s,args.get('plan'))
            return 'plan'
        if tool not in AGENT_TOOLS:return tool_action(name,args)
        ids=(args.get('ids') or args.get('targets') or args.get('id') or args.get('target')
             or args.get('agent_id') or args.get('recipient') or args.get('receiver_thread_id'))
        if tool in MESSENGERS:
            message(recipients(ids),args.get('message') or args.get('items'),'pending')
        if tool=='wait' and not ids:return 'tool'
        call=call_id(p)
        if call:
            calls=dict(s.get('calls',{}))
            task=assignment(args.get('message') or args.get('items')) if tool=='spawnagent' else ''
            calls[call]=(tool,recipients(ids),task)
            s['calls']=dict(list(calls.items())[-16:])
        if tool in ('wait','waitagent'):return wait_for(ids)
        return 'delegate' if tool=='spawnagent' else 'message'
    if event in ('function_call_output','custom_tool_call_output'):
        calls=dict(s.get('calls',{}))
        tool,targets,task=calls.pop(call_id(p),('',[],''))
        s['calls']=calls
        if not tool:return 'result'
        data=parse_object(p.get('output'))
        if (data.get('error') or data.get('success') is False or data.get('delivered') is False
                or token(data.get('status')) in ('failed','cancelled','errored','notfound')):
            if tool in MESSENGERS:message(targets,None,'failed')
            return 'result'
        if tool=='spawnagent':
            dest=observe.anon(data.get('agent_id'))
            link(me,dest,'delegate')
            assigned(dest,task)
        elif tool in ('wait','waitagent'):return received(data.get('status'))
        elif (data.get('submission_id') or data.get('message_id') or data.get('success') is True
              or data.get('delivered') is True or token(data.get('status')) in ('sent','delivered')):
            message(targets,None,'sent')
            for dest in targets:link(me,dest,'send')
        return 'result'


def call_id(p):
    item=obj(p.get('item'))
    return observe.anon(p.get('call_id') or p.get('callId') or p.get('tool_call_id') or p.get('toolCallId')
                        or item.get('call_id') or item.get('callId') or item.get('id'))


def track_work(s,stamp,action,turn=''):
    """Accumulate only inside a started turn. The immutable tuple is safe across cache copies."""
    seconds,last,mode,owner=s.get('work',(0,0,'idle',''))
    if stamp<last:return
    if action=='start':
        # A new turn without a matching stop doesn't prove the agent worked through the gap.
        if mode!='idle' and turn and turn==owner:return
        s['work']=(seconds,stamp,'working',turn)
        return
    if mode=='idle' or (turn and owner and turn!=owner):return
    if mode=='working':seconds+=stamp-last
    mode='idle' if action=='end' else action if action in WAIT_ACTIONS else 'working'
    s['work']=(seconds,stamp,mode,owner)


def _observe_loop(s, event, p, stamp, action, call):
    """Project one local Codex operation, without retaining its payload."""
    if s.get('phase')!='open' or not s.get('own_turn') or stamp<s['began']:return
    ref=p.get('turn_id') or p.get('turnId')
    if ref and observe.anon(ref)!=s['own_turn']:return
    if p.get('root_turn_id') and observe.anon(p['root_turn_id'])!=s['turn']:return
    if event=='token_count':
        count=obj(obj(p.get('info')).get('total_token_usage')).get('total_tokens')
        if type(count) is not int or not 0<=count<10**14:count=None
        samples=s.setdefault('_samples',[])
        samples.append((stamp,count))
        if len(samples)>512:del samples[0]
        return
    if '_detector' not in s:s['_detector']=loop_detector.Detector()
    detector=s['_detector']
    if action in WAIT_ACTIONS or action in ('delegate','plan','request','message'):
        detector.pause(stamp)
        return
    if not call:
        if event in task_details.STARTS:detector.pause(stamp)
        return
    data=obj(p.get('item')) or p
    if event in task_details.STARTS:
        if event in ('function_call','custom_tool_call'):
            name=p.get('name')
            args=p.get('arguments',p.get('input'))
        elif event in ('exec_command_begin','local_shell_call'):
            name='exec_command'
            args={'command':(obj(p.get('action')) or data).get('command')}
        elif event=='patch_apply_begin':
            name='apply_patch'
            args={'changes':data.get('changes')}
        elif event=='mcp_tool_call_begin':
            inv=obj(data.get('invocation')) or data
            name=inv.get('tool') or inv.get('name')
            server=inv.get('server')
            if isinstance(server,str) and server and isinstance(name,str):name=f'mcp__{server}__{name}'
            args=inv.get('arguments')
        else:
            name='web_search'
            args={'query':data['query']} if data.get('query') else None
        detector.begin(call,stamp,name,args,data.get('cwd') or '')
    elif event in task_details.FINISHES:
        result=data.get('output',data.get('result'))
        error=data.get('error')
        success=None
        if event=='exec_command_end':
            result=data.get('aggregated_output') or data.get('aggregatedOutput') or (
                '\n'.join(part for part in (data.get('stdout'),data.get('stderr')) if isinstance(part,str)) or result)
            code=data.get('exit_code',data.get('exitCode'))
            if type(code) is int:success=code==0
        elif event=='patch_apply_end':
            success=data.get('success') is True or (data.get('success') is None and data.get('status')=='completed')
        elif event=='mcp_tool_call_end':
            error=error or obj(result).get('Err')
            if error or data.get('status')=='failed' or obj(result).get('isError') is True:success=False
            elif data.get('status')=='completed' or obj(result).get('isError') is False:success=True
        # Native completion supersedes a tool reply for this same call ID.
        detector.end(call,stamp,result,success=success,error=error,truncated=bool(data.get('truncated')),
                     authoritative=event not in task_details.REPLIES)


def _codex_warning(s,now):
    detector=s.get('_detector')
    if not detector:return
    warning=detector.warning(now)
    if not warning or now-warning['lastAt']>RECENT:return
    # Totals belong to the entire session. A nearby sample is not a boundary.
    start,end=warning['startedAt'],warning['lastAt']
    samples=[(t,n) for t,n in s.get('_samples',[]) if start<=t<=end]
    samples.sort(key=lambda pair:pair[0])
    if (samples and start<end and samples[0][0]==start and samples[-1][0]==end
            and all(n is not None for _,n in samples)
            and all(n<=m and (t!=u or n==m) for (t,n),(u,m) in zip(samples,samples[1:]))):
        warning['tokens']=samples[-1][1]-samples[0][1]
    return warning


def update(s,record,local):
    p=obj(record.get('payload'))
    event=p.get('type')
    stamp=when(record.get('timestamp'))
    if not stamp or not isinstance(event,str) or stamp>time.time()+30:return
    kind=record.get('type')
    dispatch={} if local else None
    if kind=='event_msg':
        if event=='token_count':
            # Codex repeats cumulative usage, including after the final turn.
            count=obj(obj(p.get('info')).get('total_token_usage')).get('total_tokens')
            if type(count) is int and 0<=count<10**14 and stamp>=s.get('usageStamp',0):
                s.update(tokenCount=count,usageStamp=stamp)
        if event in ('task_started','turn_started'):
            if stamp<s.get('began',0):return
            for field in ('step','progress','comment_stamp','activity','waiting_for','calls'):s.pop(field,None)
            s.pop('assigned',None)
            s.setdefault('first_start',stamp)
            own=observe.anon(p.get('turn_id'))
            if not own or own!=s.get('own_turn') or s['phase']!='open':
                s.pop('_detector',None)
                s.pop('_samples',None)
            s['began']=stamp
            s['own_turn']=own
            track_work(s,stamp,'start',s['own_turn'])
            s.update(turn=observe.anon(p.get('root_turn_id') or p.get('turn_id')),
                     ticket='',pipeline=False,phase='open',action='work',stamp=stamp)
            if local:task_details.operation(s,event,stamp)
            return
        if event in END:
            if stamp<s.get('began',0):return
            if p.get('turn_id') and s.get('own_turn') and observe.anon(p['turn_id'])!=s['own_turn']:return
            track_work(s,stamp,'end',observe.anon(p.get('turn_id')))
            for field in ('step','progress','comment_stamp','activity','waiting_for','calls'):s.pop(field,None)
            s.pop('_detector',None)
            s.pop('_samples',None)
            s.update(phase='idle',action='stopped' if event in ('turn_aborted','turn_failed','task_aborted') else 'done',stamp=stamp)
            if local:task_details.operation(s,event,stamp,action=s['action'])
            return
        if event=='user_message' and isinstance(p.get('message'),str) and p['message'].startswith('PIPELINE:'):
            ids=set(re.findall(r'(?<![A-Za-z0-9_-])[A-Z][A-Z0-9]{0,9}-[0-9]{1,9}(?![A-Za-z0-9_-])',p['message']))
            s.update(ticket=ids.pop() if len(ids)==1 else '',pipeline=True)
        if event in ('plan_update','turn_plan_updated'):
            if local:plan_step(s,p.get('plan'))
            s.pop('progress',None)
            s.pop('activity',None)
            action='plan'
        elif event=='exec_command_begin':action=tool_action('shell',p)
        else:action=exchange(s,p,event,stamp,dispatch) or ACTIONS.get(event)
    elif kind=='response_item':
        if event in ('function_call','custom_tool_call','function_call_output','custom_tool_call_output'):
            action=exchange(s,p,event,stamp,dispatch)
        elif event=='message' and p.get('role')=='assistant':action='message'
        elif event=='local_shell_call':action=tool_action('shell',obj(p.get('action')))
        elif event=='web_search_call':action='search'
        elif event=='reasoning':action='work'
        else:return
    else:return
    if s.get('phase')=='idle':return
    operation=event
    item=obj(p.get('item'))
    if event=='item_completed' and token(item.get('type'))=='agentmessage':
        if item.get('phase') not in ('commentary','final_answer'):return
        action='message'
        event='agent_message'
    if not action and event in ('item_started','item_completed'):
        kind=token(item.get('type'))
        if kind in ('commandexecution','filechange','mcptoolcall','dynamictoolcall'):
            action='result' if event=='item_completed' else {'commandexecution':'command','filechange':'edit'}.get(kind,'tool')
            prefix={'commandexecution':'exec_command','filechange':'patch_apply'}.get(kind,'mcp_tool_call')
            operation=prefix+('_end' if event=='item_completed' else '_begin')
    if local and event in ('agent_message','message'):
        turn=p.get('turn_id') or obj(p.get('internal_chat_message_metadata_passthrough')).get('turn_id')
        if turn and s.get('own_turn') and observe.anon(turn)!=s['own_turn']:return
        if stamp<s.get('comment_stamp',0):return
        message=item if operation=='item_completed' else p
        task_details.record_comment(s,message,stamp,observe.anon(message.get('id')))
    elif local:
        call=call_id(p)
        if dispatch and event in ('item_started','collab_agent_interaction_begin'):operation='function_call'
        # Local projection exists only for projects with owner details enabled.
        if '_missions' in s:
            _observe_loop(s,operation,p,stamp,action,call)
        label=task_details.record(s,p,parse_object(p.get('arguments')),stamp,call)
        if dispatch and action=='message':s.pop('activity',None)
        # A browser tool's short-lived "title" can be free text. Keep only
        # the category in longer-lived history.
        if task_details.tool_name(p.get('name'))=='js':label='Действие в браузере'
        task_details.operation(s,operation,stamp,call,action,label,payload=item if item else p,dispatch=dispatch)
    if action:
        if event=='token_count' and (s['action'] not in ('unknown','work') or
                                     ('work' in s and s['work'][2] in WAIT_ACTIONS)):return
        track_work(s,stamp,action,observe.anon(p.get('turn_id')))
        if action!='agents':s.pop('waiting_for',None)
        s.update(stamp=stamp,action=action)

def read_log(p,roots,cache,now,local,details):
    if p.is_symlink() or not p.is_file():return
    st=p.stat()
    if now-st.st_mtime>HISTORY:return
    signature=(st.st_ino,st.st_size,st.st_mtime_ns)
    prev=cache.get(p)
    if prev and prev[0]==signature:return prev[2]
    with p.open('rb') as f:
        h=header(f)
        pid=project_for(h.get('cwd'),roots)
        if not pid or not h.get('session'):
            cache[p]=(signature,0,None)
            return
        h.pop('cwd')
        s=dict(**h,pid=pid,stamp=0,phase='unknown',action='unknown')
        if pid in local:s['_missions']={}
        if prev and prev[2] and prev[0][0]==st.st_ino and prev[0][1]<st.st_size and prev[2]['pid']==pid:
            s=prev[2].copy()
            s['operations']=list(s.get('operations',[]))
            f.seek(prev[1])
        # Keep older totals even on a cold start with a large session file.
        cutoff=st.st_size-MAX_FILE
        earlier=s if f.tell()<cutoff else None
        if earlier is not None:
            s=dict(**h,pid=pid,stamp=0,phase='unknown',action='unknown')
            carry=('work','tokenCount','usageStamp')
            if pid in local:
                # The prefix pass may cross a turn boundary. Retain identity and
                # sanitized projections only, not calls, raw output or operations.
                carry+=('turn','own_turn','began','phase','stamp','_missions')
                current=earlier['_missions'].get(earlier.get('own_turn'))
                if current:current['partial']=True
            for key in carry:
                if key in earlier:s[key]=earlier[key]
        offset=f.tell()
        while offset<st.st_size:
            prefix=offset<cutoff
            raw=f.readline(min(MAX_FILE,st.st_size-offset))
            if not raw.endswith(b'\n'):
                while raw and not raw.endswith(b'\n'):
                    raw=f.readline(min(MAX_FILE,st.st_size-f.tell()))
                if not raw:break
                offset=f.tell()
                continue
            offset=f.tell()
            if prefix and earlier['action'] not in WAIT_ACTIONS:
                head=raw[:1024]
                if not any(marker in head for marker in TIME_MARKERS):
                    if '_missions' not in s or not any(marker in head for marker in PLAN_MARKERS):continue
            try:
                rec=obj(json.loads(raw))
                if prefix:
                    update(earlier,rec,local=False)
                    for key in carry:
                        if key in earlier:s[key]=earlier[key]
                if '_missions' in s:
                    links=s.get('links',[])
                    if not prefix:update(s,rec,local=pid in details)
                    if rec.get('type') not in ('event_msg','response_item'):continue
                    data=obj(rec.get('payload'))
                    stamp=when(rec.get('timestamp'))
                    event=data.get('type')
                    if not isinstance(event,str) or not 0<stamp<=now+30:continue
                    # Preserve explicit plan records across the tail boundary.
                    # Older operations, messages and tool output stay excluded.
                    if prefix:
                        if rec['type']=='event_msg':
                            if event not in ('task_started','turn_started','plan_update','turn_plan_updated') and event not in END:continue
                        elif event not in ('function_call','custom_tool_call','function_call_output','custom_tool_call_output'):
                            continue
                    fresh=[]
                    for edge in reversed(s.get('links',[])):
                        if links and edge is links[-1]:break
                        fresh.append(edge)
                    args={}
                    if event in ('function_call','custom_tool_call') and task_details.tool_name(data.get('name'))=='update_plan':
                        args=parse_object(data.get('arguments') or data.get('input'))
                    missions.observe(s,data,stamp,fresh,call_id(data),args,event in END,partial=prefix)
                elif not prefix:update(s,rec,local=pid in details)
            except (ValueError,TypeError,RecursionError):continue
        cache[p]=(signature,offset,s)
        return s

def rpc_threads(sock):
    """Only ask for loaded thread IDs and metadata. No thread/resume, start, subscription or input."""
    from websockets.sync.client import unix_connect
    deadline=time.monotonic()+3
    with unix_connect(str(sock),open_timeout=1,close_timeout=.2,max_size=2**21,proxy=None) as conn:
        def call(n,method,params):
            conn.send(json.dumps(dict(id=n,method=method,params=params)))
            while True:
                left=deadline-time.monotonic()
                if left<=0:raise TimeoutError()
                reply=json.loads(conn.recv(timeout=left))
                if reply.get('id')==n and 'method' not in reply:return obj(reply.get('result'))
        if not call(1,'initialize',dict(clientInfo=dict(name='agent_office',version='1.1'))):raise ValueError()
        conn.send(json.dumps(dict(method='initialized',params={})))
        ids=[];cursor=None
        for n in range(2,6):
            page=call(n,'thread/loaded/list',dict(limit=64,cursor=cursor))
            ids.extend(page['data'])
            cursor=page.get('nextCursor')
            if not cursor:break
        for i,tid in enumerate(ids[:256]):
            item=call(10+i,'thread/read',dict(threadId=tid,includeTurns=False)).get('thread')
            if item and item.get('id')==tid:yield item

def public(s,status,source):
    record={k:s[k] for k in ('session','actor','turn','role','action','ticket','pipeline','stamp')}
    if 'tokenCount' in s:record['tokenCount']=s['tokenCount']
    if 'work' in s:
        seconds,last,mode,_=s['work']
        record['workSeconds']=seconds
        if mode=='working':record['workSince']=last
    return dict(record,status=status,source=source)


def chat_names(home,wanted):
    """Read only explicit Codex thread names for known local chats, never previews."""
    if not wanted or os.getenv('OFFICE_PLAN_TITLES')=='0':return {}
    path=home/'session_index.jsonl'
    try:
        if path.is_symlink() or not path.is_file():return {}
        with path.open('rb') as f:
            start=max(0,f.seek(0,2)-MAX_FILE)
            f.seek(start)
            lines=f.read(MAX_FILE).split(b'\n')
    except OSError:return {}
    # The index is append-only. A hidden or cleared rename supersedes older names.
    names={}
    for line in reversed(lines[1 if start else 0:-1]):
        if not line or len(line)>16384:continue
        try:
            row=obj(json.loads(line))
            key=observe.anon(row.get('id'))
        except (ValueError,TypeError,RecursionError):continue
        if key in wanted and key not in names:
            names[key]=task_details.public_line(row.get('thread_name'))
            if len(names)==len(wanted):break
    return names


def chat_titles(home,snapshots,histories):
    """Local only. A title belongs to a chat across turns, never to its child agents."""
    if os.getenv('OFFICE_PLAN_TITLES')=='0':return {}
    roots={p:[e for e in snapshots[p]['items'] if not e['actor']] for p in histories}
    names=chat_names(home,{e['session'] for items in roots.values() for e in items})
    titles={p:{} for p in roots}
    for pid,items in roots.items():
        for item in items:
            key=item['session']
            title=names.get(key)
            if not title:
                rows=histories[pid].get((key,key),[])
                first=next((r for r in reversed(rows) if r['kind']=='commentary' and r['stamp']<=item['stamp']),None)
                if first:title=task_details.progress_line(first['label'])
            if title:titles[pid][key]=(item['turn'],item['stamp'],title)
    return titles


def local_messages(group,histories,details,resolve,now):
    """Resolve peers after scanning all actors. Never mutate cached rows or ingest payloads."""
    incoming={}
    def person(key):
        return {k:group[key][k] for k in ('session','actor','role')}
    for (_,key),rows in histories.items():
        owner=group[key]
        for index,row in enumerate(rows):
            send=row.get('dispatch')
            if not send:continue
            targets=[]
            for ref in send.get('targets',[]):
                dest=resolve(ref,owner)
                if dest and dest!=key and dest in group and dest not in targets:targets.append(dest)
            info=dict(sender=person(key),recipients=[person(k) for k in targets],status=send['status'],
                      text=send.get('text',''),hidden=send.get('hidden',False))
            if send.get('encrypted'):info['encrypted']=True
            if len(targets)<len(set(send.get('targets',[]))):info['unresolved']=True
            rows[index]=dict(row,dispatch=info)
            stamp=row.get('end',row['stamp'])
            if (index==0 and owner['status'] in ('active','recent') and 0<=now-stamp<task_details.AGE
                    and owner['action'] in ('message','result','work')):
                entry=details.setdefault(key,(owner['turn'],owner['stamp'],{}))
                if entry[2].get('progressAt',0)<=row['stamp']:
                    entry[2]['dispatch']=dict(info,text=task_details.caption(info['text'],360))
                    entry[2].pop('activity',None)
                    entry[2].pop('previous',None)
            if send['status']=='sent':
                for dest in targets:
                    where=(group[dest]['session'],dest)
                    incoming.setdefault(where,[]).append(dict(kind='event',label='Входящее сообщение',
                                                             stamp=stamp,dispatch=info))
    for key,extra in incoming.items():
        merged=histories.get(key,[])+extra
        histories[key]=sorted(merged,key=lambda r:-r['stamp'])[:task_details.HISTORY_LIMIT]


class Scanner:
    def __init__(self,home):
        self.home=home
        self.roots={}
        self.claude_cache={}
        self.cache={}
        self.refresh=0
        self.paths=[]
        self.live={}
        self.profiles={}
        self.rpc_due=0
        self.connected=False
        self.details={}
        self.operations={}
        self.missions={}
        self.mission_projects=set()
        self.detail_projects=set()

    def scan(self,roots,now=None,local=None):
        now=time.time() if now is None else now
        # The bridge always passes its local bindings, including an empty set
        # for remote collectors. Direct Codex-only scans can omit the argument.
        collect=os.getenv('OFFICE_PLAN_TITLES')!='0'
        details=set(roots if local is None else local) if collect else set()
        local=set(local or ())
        enabled=local if collect else set()
        self.missions={}
        records={pid:{} for pid in enabled}
        oc_records={pid:{} for pid in enabled}
        if roots!=self.roots or enabled!=self.mission_projects or details!=self.detail_projects:
            self.detail_projects=details
            self.mission_projects=enabled
            self.roots=roots.copy()
            self.refresh=self.rpc_due=0
            self.cache.clear()
            self.claude_cache.clear()
            self.live.clear()
        if now>=self.refresh:
            self.paths=recent_paths(self.home)
            paths=set(self.paths)
            self.cache={p:v for p,v in self.cache.items() if p in paths}
            self.refresh=now+8
        rows={pid:{} for pid in roots}
        flows={pid:{} for pid in roots}
        aliases={pid:{} for pid in roots}
        assignments={}
        started={}
        turns={}
        self.details={pid:{} for pid in roots}
        self.operations={pid:{} for pid in roots}
        self.profiles={pid:{} for pid in roots}
        self.opencode={pid:set() for pid in roots}
        self.oc_chats={pid:{} for pid in roots}
        profiles={}
        names={}
        self.claude_chats={}
        for path in self.paths:
            try:
                if not path.resolve().is_relative_to(self.home/'sessions'):continue
                s=read_log(path,roots,self.cache,now,enabled,details)
            except (ValueError,TypeError,RuntimeError,OSError,RecursionError):continue
            if not s or not -30<=now-s['stamp']<HISTORY:continue
            for link in s.get('links',[]):
                if 0<=now-link['stamp']<FLOW_SECONDS:
                    key=(link['sender'],link['receiver'])
                    bucket=flows[s['pid']]
                    if key not in bucket or link['stamp']>bucket[key]['stamp']:bucket[key]=link
            status='idle' if s['phase']=='idle' else 'recent' if (s['phase']=='open' or s['action'] in ('command','edit','tool','search','agents','delegate','test','build','read','diff','plan')) and now-s['stamp']<=RECENT else 'uncertain'
            record=public(s,status,'log')
            d=rows[s['pid']]
            key=s['actor'] or s['session']
            for alias in s.get('aliases',[]):
                if alias:aliases[s['pid']].setdefault((s['session'],alias),set()).add(key)
            if not s['actor']:
                aliases[s['pid']].setdefault((s['session'],observe.anon('/root')),set()).add(key)
            if key not in d or d[key]['stamp']<s['stamp']:
                if s['pid'] in enabled:records[s['pid']][key]=s
                profiles[s['pid'],key]=s['profile']
                names[s['pid'],key]=s['role_name']
                turns[s['pid'],key]=(s.get('began'),s.get('own_turn'))
                if s.get('began')==s.get('first_start'):
                    started[s['pid'],key]=s.get('began')
                else:
                    started.pop((s['pid'],key),None)
                assignments[s['pid'],key]=s.get('assigned',{})
                if s.get('waiting_for'):record['waiting_for']=s['waiting_for']
                self.details[s['pid']].pop(key,None)
                if s['pid'] in details:
                    self.operations[s['pid']][s['session'],key]=[
                        row for _,row in reversed(s.get('operations',[])) if -30<=now-row['stamp']<HISTORY]
                    if status=='recent':
                        detail=task_details.current(s,now)
                        if detail:self.details[s['pid']][key]=(s['turn'],s['stamp'],detail)
                d[key]=record
        if now>=self.rpc_due:
            self.live={}
            self.connected=False
            sock=self.home/'app-server-control/app-server-control.sock'
            try:
                if os.name!='nt' and sock.is_socket() and not sock.is_symlink() and sock.stat().st_uid==os.getuid():
                    for thread in rpc_threads(sock):
                        pid=project_for(thread.get('cwd'),roots)
                        if not pid:continue
                        info=identity(thread)
                        if not info['session']:continue
                        status=obj(thread.get('status'))
                        mode=status.get('type')
                        if mode not in ('active','idle','systemError'):continue
                        flags=status.get('activeFlags') or []
                        if mode=='active':
                            mode='approval' if 'waitingOnApproval' in flags else 'input' if 'waitingOnUserInput' in flags else mode
                        info.update(stamp=min(when(thread.get('updatedAt')) or now,now),action='unknown')
                        self.live[(pid,info['actor'] or info['session'])]=(public(info,mode,'runtime'),info['profile'],info['role_name'])
                    self.connected=True
            except Exception:
                # A missing optional transport, incompatible server or timeout must not stop hooks.
                self.live={}
            self.rpc_due=now+(4 if self.connected else 10)
        for (pid,key),(value,profile,name) in self.live.items():
            if name and (profile or not profiles.get((pid,key))):names[pid,key]=name
            if profile:profiles[pid,key]=profile
            entry=value.copy()
            last=rows[pid].get(key)
            if last:
                for field in ('workSeconds','tokenCount'):
                    if field in last:entry[field]=last[field]
                if entry['status']=='active' and 'workSince' in last:entry['workSince']=last['workSince']
                if not entry['actor'] and last['actor']:
                    entry.update(actor=last['actor'],session=last['session'])
                if entry['role']==-1:entry['role']=last['role']
                if (entry['status']=='idle')==(last['status']=='idle'):
                    entry['turn']=last['turn']
                if entry['status']=='idle' and last['status']=='idle':
                    entry.update(action=last['action'],stamp=last['stamp'])
                if last['status']=='recent' and entry['status']=='active':
                    for k in ('action','ticket','turn','pipeline','stamp'):entry[k]=last[k]
                    if 'waiting_for' in last:entry['waiting_for']=last['waiting_for']
            rows[pid][key]=entry
        if local:
            claude,self.claude_chats=claude_adapter.scan(roots,local,now,self.claude_cache,bool(enabled))
            for (pid,key),(item,history,role) in claude.items():
                rows[pid][key]=item
                if pid in enabled:
                    names[pid,key]=role
                    self.operations[pid][item['session'],key]=history
                pair=self.claude_chats[pid].get(key)
                if pair:
                    edge=pair[0]
                    if pid in enabled:
                        self.details[pid][key]=(item['turn'],item['stamp'],dict(chatLink=edge))
                    if 0<=now-edge['stamp']<FLOW_SECONDS:
                        flows[pid][edge['sender'],edge['receiver']]=edge
            for activity in opencode_adapter.scan(roots,local,now,self.oc_chats,oc_records):
                pid,key,item=activity.project,activity.key,activity.item
                rows[pid][key]=item
                self.opencode[pid].add(key)
                profiles[pid,key]=activity.profile
                if os.getenv('OFFICE_PLAN_TITLES')!='0':
                    if activity.detail:
                        self.details[pid][key]=(item['turn'],item['stamp'],activity.detail)
                    self.operations[pid][item['session'],key]=activity.history
            for pid,pairs in self.oc_chats.items():
                for key,pair in pairs.items():
                    edge=pair.edge
                    if os.getenv('OFFICE_PLAN_TITLES')!='0':
                        child=rows[pid][key]
                        detail=self.details[pid].setdefault(key,(child['turn'],child['stamp'],{}))
                        detail[2]['chatLink']=edge
                    if 0<=now-edge['stamp']<FLOW_SECONDS:
                        flows[pid][edge['sender'],edge['receiver']]=edge
        result={}
        for pid,group in rows.items():
            # Some logs give a child only its own turn ID. For completed work
            # we can still place it in the parent's current turn by start time.
            # Never infer a shared plan or assignment for an active child.
            for key,item in group.items():
                if not item['actor'] or item['status']!='idle':continue
                parent=group.get(item['session'])
                if not parent or parent['actor'] or parent['status']=='idle' or not parent['turn']:continue
                began,own=turns.get((pid,key),(None,None))
                root_start=turns.get((pid,item['session']),(None,None))[0]
                if began and root_start and began>=root_start and item['turn']==own:
                    item['turn']=parent['turn']
            items=sorted(group.values(),key=lambda x:(x['status'] in ('idle','uncertain'),-x['stamp']))[:60]
            # Match a confirmed delegation to that child's initial turn in
            # this project. A role, a similar name or a shared ticket won't do.
            if pid in details:
                for item in items:
                    child=item['actor']
                    began=started.get((pid,child))
                    task=assignments.get((pid,item['session']),{}).get(child)
                    if not child or not began or not task or item['status'] not in ('active','recent'):continue
                    if abs(task[0]-began)>30 or not 0<=now-task[0]<900:continue
                    if not item['turn']:continue
                    detail=self.details[pid].setdefault(child,(item['turn'],item['stamp'],{}))
                    detail[2]['assignment']=task[1]
            known={item['actor'] or item['session'] for item in items}
            def resolve(peer,owner):
                if peer in group:return peer
                matches=aliases[pid].get((owner['session'],peer),set())
                if len(matches)==1:return next(iter(matches))
                return None
            if pid in enabled:
                self.missions[pid]=missions.project(records[pid],group,resolve,now,oc_records[pid])
                for key,state in records[pid].items():
                    item=group[key]
                    if '_detector' not in state:continue
                    if item['status'] not in ('active','recent') or item['action'] in WAIT_ACTIONS:
                        state['_detector'].pause(now)
                    warning=_codex_warning(state,now)
                    if (item['session'],item['stamp'],item['turn'])!=(state['session'],state['stamp'],state['turn']):continue
                    if warning:
                        detail=self.details[pid].setdefault(key,(item['turn'],item['stamp'],{}))
                        detail[2]['loop']=warning
            local_messages(group,self.operations[pid],self.details[pid],resolve,now)
            for item in items:
                key=item['actor'] or item['session']
                if pid in enabled and names.get((pid,key)):
                    saved=self.details[pid].setdefault(key,(item['turn'],item['stamp'],{}))
                    saved[2]['roleName']=names[pid,key]
                # The profile fingerprint stays in process, outside the ingest allowlist.
                profile=profiles.get((pid,item['actor']))
                if profile and item['role']==-1:
                    self.profiles[pid][item['session'],item['actor']]=(item['turn'],item['stamp'],profile)
                if 'waiting_for' in item:
                    item['waiting_for']=[actor for v in item['waiting_for'] if (actor:=resolve(v,item)) in known]
            links=[]
            for (a,b),link in flows[pid].items():
                if a not in known:continue
                dest=resolve(b,group[a])
                if dest in known and dest!=a:links.append(dict(link,receiver=dest))
            result[pid]=dict(runtime=self.connected,logs=bool(self.opencode[pid]) or any(item.get('tool')=='claude' for item in items) or (self.home/'sessions').is_dir(),items=items,
                             links=sorted(links,key=lambda x:-x['stamp'])[:24])
            # Standalone collectors may still be sending to older strict servers.
            if pid in local and len(group)>len(items):result[pid]['truncated']=True
        return result
