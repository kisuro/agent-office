"""Codex hook. No dependencies, network calls, transcript access or execution of incoming values."""
import hashlib
import json
import os
import re
import sqlite3
import sys
import time
from pathlib import Path

NAMES = ['orchestrator','analysis_plan','writer','designer','developer','reviewer','qa','release']
EVENTS = ['SessionStart','UserPromptSubmit','SubagentStart','SubagentStop','Stop','Interrupt','SessionEnd']
LIMIT = 2*1024*1024

def anon(value):
    if not isinstance(value,str) or not 1<=len(value)<=512:
        return ''
    return hashlib.sha256(value.encode()).hexdigest()[:16]

def file_json(p):
    return json.loads(p.read_text(encoding="utf-8"))

def role_index(profile):
    """Only explicit role IDs and owner-defined aliases, never inferred from chat."""
    if not isinstance(profile,str):return -1
    simple=profile.removeprefix('pipeline_').replace('-','_')
    if simple in NAMES:return NAMES.index(simple)
    path=Path.home()/'.local/share/agent-office-bridge/roles.json'
    try:
        if path.is_symlink() or not path.is_file() or path.stat().st_size>16384:return -1
        mapping=file_json(path)
        mapped=mapping.get(profile) if isinstance(mapping,dict) else None
        return NAMES.index(mapped) if mapped in NAMES else -1
    except (OSError,ValueError,RecursionError):return -1

def local_path(value):
    """Treat log paths as untrusted. Do not follow Windows network/device paths."""
    if not isinstance(value,str) or not value or chr(0) in value:
        return None
    if os.name=='nt':
        value=value.replace('/',chr(92)).removeprefix('\\\\?\\')
        if not re.match(r'^[A-Za-z]:\\',value) or ':' in value[2:]:
            return None
    path=Path(value)
    return path if path.is_absolute() else None

def project_for(cwd, projects):
    path=local_path(cwd)
    if path is None:
        return None
    d=path.resolve()
    for folder in (d,*d.parents):
        for name,root in projects.items():
            if folder==Path(root):
                return name
        # Worktrees created outside a project root share its .git/worktrees directory.
        marker=folder/'.git'
        if marker.is_file() and not marker.is_symlink() and marker.stat().st_size<4096:
            line=marker.read_text(encoding='utf-8').strip()
            if line.startswith('gitdir: '):
                g=(folder/line[8:]).resolve()
                for name,root in projects.items():
                    if g.parent==(Path(root)/'.git/worktrees').resolve() and g.is_dir():
                        back=g/'gitdir'
                        if back.is_file() and back.stat().st_size<4096 and (g/back.read_text(encoding='utf-8').strip()).resolve()==marker:
                            return name
            return None
        if marker.is_dir():
            break
    return None

def database(d):
    db=sqlite3.connect(str(d/'queue.sqlite3'),timeout=.6)
    db.execute('CREATE TABLE IF NOT EXISTS queue(seq INTEGER PRIMARY KEY AUTOINCREMENT, pid TEXT, stamp REAL, data TEXT)')
    return db

def append(d,p,src,session,turn,actor,role,event,ticket='',pipeline=0,target=-1):
    if not session: return
    stamp=time.time()
    data=dict(eid=os.urandom(16).hex(),stamp=stamp,source=src,session=session,turn=turn,actor=actor,
              role=role,event=event,ticket=ticket,pipeline=pipeline,target=target)
    db=database(d)
    try:
        with db:
            db.execute('DELETE FROM queue WHERE stamp<?',(stamp-604800,))
            db.execute('INSERT INTO queue(pid,stamp,data) VALUES(?,?,?)',(p,stamp,json.dumps(data)))
    finally: db.close()

def observe(d,obj):
    ev=obj.get('hook_event_name')
    if ev not in EVENTS:
        return
    name=project_for(obj.get('cwd'),{p:v['root'] for p,v in file_json(d/'settings.json')['projects'].items()})
    if not name:
        return
    session,turn=anon(obj.get('session_id')),anon(obj.get('turn_id'))
    ticket,pipe,actor,role='',0,'',-1
    if ev=='UserPromptSubmit':
        # Only the literal trigger flag and a narrowly scoped issue number may leave memory.
        prompt=obj.get('prompt')
        if isinstance(prompt,str) and prompt.startswith('PIPELINE:'):
            pipe=1
            issues=set(re.findall(r'(?<![A-Za-z0-9_-])[A-Z][A-Z0-9]{0,9}-[0-9]{1,9}(?![A-Za-z0-9_-])',prompt))
            if len(issues)==1:
                ticket=issues.pop()
    elif ev.startswith('Subagent'):
        actor=anon(obj.get('agent_id'))
        if not actor:
            return
        role=role_index(obj.get('agent_type'))
    append(d,name,'mac',session,turn,actor,role,ev,ticket,pipe)

if __name__=='__main__':
    os.umask(0o077)
    try:
        raw=sys.stdin.buffer.read(LIMIT+1)
        if len(raw)<=LIMIT:
            observe(Path(__file__).resolve().parent,json.loads(raw))
    except Exception:
        # Never pass source payloads or failure details to Codex.
        pass
    print('{}')
