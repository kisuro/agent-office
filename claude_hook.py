"""Private Claude Code hook. Persist only bounded metadata, never tool payloads."""
import json
import os
from pathlib import Path
import re
import sqlite3
import sys
import time
from contextlib import closing

if __name__ == '__main__':
    # Installed alongside an isolated copy of observe.py in the owner's private state.
    sys.path.insert(0, str(Path(__file__).resolve().parent))
import observe

EVENTS = {'UserPromptSubmit':'request', 'SubagentStart':'work', 'SubagentStop':'done',
          'PermissionRequest':'approval', 'PreToolUse':'tool', 'PostToolUse':'result',
          'PostToolUseFailure':'result', 'Stop':'done', 'Interrupt':'stopped',
          'StopFailure':'stopped', 'SessionEnd':'stopped'}
TOOLS = {'Bash':'command', 'Read':'read', 'Grep':'search', 'Glob':'search',
         'WebSearch':'search', 'Edit':'edit', 'MultiEdit':'edit', 'Write':'edit',
         'Task':'delegate', 'Agent':'delegate', 'SendMessage':'message', 'AskUserQuestion':'input'}


def identifier(value):
    return value if isinstance(value,str) and re.fullmatch(r'[A-Za-z0-9_-]{1,160}',value) else ''


def role_name(value):
    if (isinstance(value,str) and re.fullmatch(r'[^\W\d_][\w.: -]{0,62}',value)
            and not re.search(r'(?i)secret|token|password|bearer|api.key|credential|[\w-]{24}|\d{10}',value)):
        return value
    return ''


def participant(session, agent=''):
    return observe.anon(f'claude:{session}:{agent}')


def capture(state, data):
    event=data.get('hook_event_name')
    session=identifier(data.get('session_id'))
    agent=identifier(data.get('agent_id'))
    if event not in EVENTS or not session:return
    if not agent and (event.startswith('Subagent') or data.get('agent_id')):return
    projects=observe.file_json(state/'settings.json')['projects']
    roots={p:v['root'] for p,v in projects.items() if v['url'].startswith('http://127.0.0.1:')}
    pid=observe.project_for(data.get('cwd'),roots)
    if not pid or not observe.anon(roots[pid]):return
    action=EVENTS[event]
    if action=='tool':action=TOOLS.get(data.get('tool_name'),'tool')
    call=observe.anon(identifier(data.get('tool_use_id')))
    turn=observe.anon(identifier(data.get('prompt_id')))
    profile=role_name(data.get('agent_type')) if agent else ''
    child=''
    complete=False
    count=None
    response=data.get('tool_response')
    if event=='PostToolUse' and data.get('tool_name') in ('Agent','Task') and isinstance(response,dict):
        dest=identifier(response.get('agentId'))
        if dest and call and response.get('status') in ('completed','async_launched'):
            child=participant(session,dest)
            complete=response['status']=='completed'
            total=response.get('totalTokens')
            if complete and type(total) is int and 0<=total<10**14:count=total
    stamp=time.time()
    path=state/'claude.sqlite3'
    if path.is_symlink():return
    with closing(sqlite3.connect(path,timeout=.25)) as db,db:
        db.execute('''CREATE TABLE IF NOT EXISTS signals(
            pid TEXT, root TEXT, session TEXT, actor TEXT, turn TEXT, profile TEXT,
            stamp REAL, action TEXT, call TEXT, child TEXT, complete INTEGER, count INTEGER)''')
        db.execute('DELETE FROM signals WHERE stamp<?',(stamp-86400,))
        db.execute('INSERT INTO signals VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
                   (pid,observe.anon(roots[pid]),participant(session),participant(session,agent) if agent else '',
                    turn,profile,stamp,action,call,child,complete,count))


if __name__=='__main__':
    os.umask(0o077)
    try:
        raw=sys.stdin.buffer.read(observe.LIMIT+1)
        if len(raw)<=observe.LIMIT:
            capture(Path(__file__).resolve().parents[1],json.loads(raw))
    except Exception:
        # Never pass hook input or internal errors back to the client.
        pass
    print('{}')
