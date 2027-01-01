#!/usr/bin/env python3
"""Agent Office desktop. Python 3.11+. Run with --help. No package installation required."""
import argparse
import contextlib
from dataclasses import dataclass
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import shlex
import sqlite3
import subprocess
import sys
import tempfile
import time

import getpass, urllib.request, urllib.error, urllib.parse
import observe as lib
import hookconfig
import sessions
OBSERVER=Path(__file__).with_name('observe.py').read_text(encoding='utf-8')
state=Path.home()/'.local/share/agent-office-bridge'
settings=state/'settings.json'
agent=state/'observe.py'
hooks=Path(os.environ.get('CODEX_HOME') or Path.home()/'.codex').expanduser().resolve()/'hooks.json'
def readjson(p):
    def unique(pairs):
        d={}
        for k,v in pairs:
            if k in d:
                raise ValueError('Повторяющийся ключ в JSON. Файл оставлен без изменений.')
            d[k]=v
        return d
    return json.loads(p.read_text(encoding='utf-8'),object_pairs_hook=unique)

def safe_write(p,data):
    if p.is_symlink():
        raise ValueError('Символическая ссылка. Запись отменена.')
    with tempfile.NamedTemporaryFile(dir=p.parent,delete=False) as tmp:
        tmp.write(data)
        tmp.flush()
        os.fsync(tmp.fileno())
    os.replace(tmp.name,p)

def packed(obj):
    return (json.dumps(obj,ensure_ascii=False,indent=2)+'\n').encode()

def prepare():
    if state.is_symlink():
        raise ValueError('Недопустимый путь папки состояния.')
    state.mkdir(parents=True,exist_ok=True,mode=0o700)
    if os.name=='nt':
        if getattr(state.stat(follow_symlinks=False),'st_file_attributes',0) & 0x400:
            raise ValueError('Unsafe state directory')
    elif state.stat().st_uid!=os.getuid() or state.stat().st_mode & 0o077:
        raise ValueError('Папка состояния должна быть доступна только владельцу.')
    if any((state/z).is_symlink() for z in ('queue.sqlite3','settings.json','observe.py','account.json')):
        raise ValueError('Символическая ссылка в папке состояния.')

def picker_available():
    if sys.platform=='darwin':return True
    if os.name!='nt' and not os.getenv('DISPLAY'):return False
    import importlib.util
    return importlib.util.find_spec('tkinter') is not None

def hook_command():
    args=[sys.executable,'-I','-B',str(agent)]
    if os.name=='nt':
        if any(c in path for path in args for c in '%!&|<>^()'):
            raise ValueError('Unsupported shell characters in hook path. Use session logs.')
        return subprocess.list2cmdline(args)
    return shlex.join(args)

def chooser(name):
    if sys.platform=='darwin':
        msg='Выберите папку проекта для Agent Office'
        x=subprocess.run(['/usr/bin/osascript','-e','POSIX path of (choose folder with prompt "'+msg+'")'],capture_output=True,text=True)
        if x.returncode==0:
            return x.stdout.strip()
        raise ValueError('Выбор папки отменён. Изменений нет.')
    if picker_available():
        # Keep Tk on the main thread of its own process, outside the server.
        script=("import tkinter as tk;from tkinter import filedialog;"
                "r=tk.Tk();r.withdraw();r.attributes('-topmost',True);"
                "print(filedialog.askdirectory(parent=r,mustexist=True,title='Agent Office'));r.destroy()")
        try:
            result=subprocess.run([sys.executable,'-I','-X','utf8','-c',script],capture_output=True,
                                  encoding='utf-8',timeout=270)
        except subprocess.TimeoutExpired as exc:raise ValueError('Selection timed out') from exc
        folder=result.stdout.rstrip('\r\n')
        if result.returncode or lib.local_path(folder) is None:raise ValueError('No folder selected')
        return folder
    return input('Полный путь к '+name+': ').strip()

def config_edit(command,previous,remove):
    if hooks.is_symlink():
        raise ValueError('hooks.json является ссылкой. Автоматическое изменение отменено.')
    raw=hooks.read_bytes() if hooks.exists() else None
    obj=readjson(hooks) if raw is not None else {}
    if not isinstance(obj,dict) or not isinstance(obj.get('hooks',{}),dict):
        raise ValueError('Неизвестный формат hooks.json')
    conf=obj.setdefault('hooks',{})
    for event in lib.EVENTS:
        groups=conf.get(event,[])
        if not isinstance(groups,list):
            raise ValueError('Неизвестный формат '+event)
        rebuilt=[]
        for group in groups:
            if not isinstance(group,dict) or not isinstance(group.get('hooks'),list):
                raise ValueError('Неизвестный формат группы '+event)
            kept=[h for h in group['hooks'] if not (isinstance(h,dict) and h.get('type')=='command' and h.get('command') in (command,previous) and h.get('command'))]
            if kept or not group['hooks']:
                rebuilt.append(dict(group,hooks=kept))
        if not remove:
            rebuilt.append({'hooks':[{'type':'command','command':command,'timeout':2}]})
        if rebuilt:
            conf[event]=rebuilt
        else:
            conf.pop(event,None)
    return raw,packed(obj)

def claude_hooks(remove):
    import claude_hook
    import claude_adapter
    home=claude_adapter.home()
    if not home or not home.is_dir() or claude_adapter.link(home):
        raise ValueError('Claude Code configuration directory unavailable.')
    target=home/'settings.json'
    old=hookconfig.data(target)
    config=readjson(target) if old is not None else {}
    if not isinstance(config,dict) or not isinstance(config.get('hooks',{}),dict):
        raise ValueError('Unsupported Claude Code settings.')
    folder=state/'claude-observer'
    if claude_adapter.link(folder):raise ValueError('Unsafe observer directory.')
    handler={'type':'command','command':sys.executable,
             'args':['-I','-B',str(folder/'claude_hook.py')],'timeout':3}
    groups=config.setdefault('hooks',{})
    changed=False
    for event in claude_hook.EVENTS:
        entries=groups.get(event,[])
        if not isinstance(entries,list):raise ValueError('Unsupported hooks configuration.')
        kept=[]
        for entry in entries:
            if not isinstance(entry,dict) or not isinstance(entry.get('hooks'),list):
                raise ValueError('Unsupported hook group.')
            hooks=[h for h in entry['hooks'] if h!=handler]
            if hooks or not entry['hooks']:kept.append(dict(entry,hooks=hooks))
        if not remove:kept.append({'hooks':[handler]})
        if kept!=entries:
            changed=True
            if kept:groups[event]=kept
            else:groups.pop(event,None)
    if remove and not changed:
        print('No Agent Office hooks found.');return
    if not groups:config.pop('hooks',None)
    print('Remove' if remove else 'Install','Agent Office hooks in',target)
    print('Events:',', '.join(claude_hook.EVENTS))
    print('Command:',handler['command'],*handler['args'])
    print('Hooks run globally and record activity metadata only for connected local projects.')
    if input('Continue? [y/N] ').strip().lower() not in ('да','y','yes'):return
    if not remove:
        folder.mkdir(mode=0o700,exist_ok=True)
        for source in ('observe.py','claude_hook.py'):
            safe_write(folder/source,Path(__file__).with_name(source).read_bytes())
    if changed:hookconfig.apply([(target,old,packed(config))],state,safe_write)


def current():
    return readjson(settings) if settings.exists() else {'projects':{}}
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args): return None
def post(url,key,body):
    req=urllib.request.Request(url,json.dumps(body).encode(),{'Authorization':'Bearer '+key,'Content-Type':'application/json'})
    with urllib.request.build_opener(NoRedirect()).open(req,timeout=5) as r:
        return json.loads(r.read(16384))
def install(a):
    old=current()
    if old.get('codex_home',str(hooks.parent))!=str(hooks.parent):raise ValueError('Проверьте CODEX_HOME')
    remove=a.action=='remove'
    if remove and not old.get('command') and not old['projects'] and not (state/'account.json').exists():print('Уже отключено');return
    if not remove:
        value=getpass.getpass('Вставьте код подключения из офиса (ввод скрыт): ').strip()
        url,_,code=value.partition('#')
        if not re.fullmatch(r'(https://[a-zA-Z0-9.-]+(:[0-9]+)?|http://127\.0\.0\.1:[0-9]+)',url) or not re.fullmatch(r'[A-Za-z0-9_-]{43}',code):
            raise ValueError('Проверьте код подключения')
        root=Path(a.folder or chooser('проекта')).expanduser().resolve(strict=True)
        if not root.is_dir() or root in (Path.home(),root.parent):raise ValueError('Выберите отдельную папку проекта')
        if agent.exists() and (not old.get('command') or not known_observer()):
            raise ValueError('Другая версия observe.py. Сначала отключите прежнюю установку.')
        print('Сервер:',url,'\nПапка:',root)
        print('Другие привязки этой папки будут сняты. Новый ключ заменит предыдущий ключ проекта.')
        print('В очередь попадут время, тип события, псевдонимы, роль, признак PIPELINE и номер задачи. Текст и код не передаются.')
    command=hook_command()
    if old.get('command') and agent.exists() and agent.read_text(encoding='utf-8')==OBSERVER:
        command=old['command']
    updates=[] if remove and not old.get('command') else hookconfig.changes(hooks,command,old.get('command'),remove,config_edit)
    print('Изменения:',[str(x[0]) for x in updates],'\nКоманда:',command,'\nСобытия:',', '.join(lib.EVENTS))
    print('Снять все привязки, удалить очередь и отключить хуки офиса.' if remove else 'Хуки вызываются глобально. Сбор только в подключённых папках.')
    if input('Продолжить? [y/N] ').strip().lower() not in ('y','yes','да'):return
    if not remove:
        rec=post(url+'/exchange',code,{})
        pid=rec['id']
        if not re.fullmatch('[a-f0-9]{20}',pid) or not re.fullmatch('[a-zA-Z0-9_-]{43}',rec['token']):raise ValueError('Неверный ответ')
        pid=lib.anon(url)+'-'+pid
        projects={p:v for p,v in old['projects'].items() if Path(v['root'])!=root and p!=pid}
        projects[pid]={'name':rec['name'],'url':url,'root':str(root),'key':rec['token']}
    else:projects={}
    hooks.parent.mkdir(parents=True,exist_ok=True,mode=0o700)
    hookconfig.apply(updates,state,safe_write)
    if not remove:safe_write(agent,OBSERVER.encode())
    with contextlib.closing(lib.database(state)) as db,db:
        for p in old['projects']:
            if remove or p not in projects or p==pid:
                db.execute('DELETE FROM queue WHERE pid=?',(p,))
    safe_write(settings,packed(dict(projects=projects,command=None if remove else command,codex_home=str(hooks.parent))))
    if remove:
        (state/'account.json').unlink(missing_ok=True)
        if agent.exists() and known_observer():agent.unlink()
        print('Сбор отключён. Отзовите ключи в офисе.');return
    print('Проект:',rec['name'],'·',pid,'\nПроверьте доверие в Codex → Settings → Hooks. Для удалённого сервера запустите python3 bridge.py run.')
def link_account(project=None,folder=None):
    account=state/'account.json'
    if not project:
        value=getpass.getpass('Код компьютера из профиля офиса (ввод скрыт): ').strip()
        url,_,code=value.partition('#mac-')
        if not re.fullmatch(r'(https://[a-zA-Z0-9.-]+(:[0-9]+)?|http://127\.0\.0\.1:[0-9]+)',url) or not re.fullmatch(r'[A-Za-z0-9_-]{43}',code):
            raise ValueError('Нужен код компьютера из профиля')
        print('Сервер:',url,'· этот компьютер сможет привязывать свободные проекты аккаунта.')
        if account.exists():print('Заменится сохранённая привязка аккаунта на этом компьютере.')
        if input('Продолжить? [y/N] ').strip().lower() not in ('y','yes','да'):return
        key=post(url+'/device/exchange',code,{})['token']
        safe_write(account,packed(dict(url=url,key=key)))
    if not account.exists():raise ValueError('Сначала выполните python3 bridge.py account')
    saved=readjson(account)
    url,key=saved['url'],saved['key']
    projects=post(url+'/device/link',key,{})['projects']
    known=sessions.folders(hooks.parent)
    for p in projects:
        if project and p['name']!=project:continue
        matches=[x for x in known if x.name.casefold()==p['name'].casefold()]
        if folder:root=Path(folder).expanduser().resolve(strict=True)
        elif len(matches)==1:root=matches[0]
        elif project:root=Path(chooser('проекта')).expanduser().resolve(strict=True)
        else:continue
        if not root.is_dir() or root in (Path.home(),root.parent):raise ValueError('Нужна папка проекта')
        if any(Path(v['root'])==root and ref!=lib.anon(url)+'-'+p['id'] for ref,v in current()['projects'].items()):
            print('Папка уже связана. Проверьте bridge.py list и при необходимости используйте forget.');continue
        print(root,'→',url,p['name'],'· отправлять метаданные сессий и события')
        if input('Привязать? [y/N] ').strip().lower() not in ('y','yes','да'):continue
        child=post(url+'/device/link',key,dict(pid=p['id']))['token']
        local_link(url,p['id'],p['name'],root,child,account=True)
    print('Для новых папок выполните python3 bridge.py link "Название проекта". Сборщик запускается через python3 bridge.py run.')

def hook_status():
    try:
        conf=current()
        cmd=conf.get('command')
        if not cmd:return 'optional'
        if conf.get('codex_home')!=str(hooks.parent) or not agent.is_file():return 'missing'
        raw=hookconfig.data(hooks.with_name('config.toml'))
        inline=hookconfig.parse(raw).get('hooks',{})
        file=readjson(hooks).get('hooks',{}) if hooks.exists() else {}
        if any(file.values()) and hookconfig.inline(raw):return 'mixed'
        for event in lib.EVENTS:
            if not any(h.get('command')==cmd for group in (inline.get(event,[])+file.get(event,[]))
                       for h in group.get('hooks',[])):return 'missing'
        return 'configured'
    except (ValueError,OSError,AttributeError,TypeError):return 'missing'

def known_observer():
    # Allow upgrading only the exact previously shipped observer.
    if agent.is_symlink():return False
    text=agent.read_text(encoding='utf-8')
    return text==OBSERVER or hashlib.sha256(text.encode()).hexdigest()=='bea3c329adb16750557b917944a877874cd9eca4d25ccdd0c5c7d6f9799e2e34'

def repair():
    conf=current()
    if not conf.get('projects'):print('Нет подключённых папок.');return
    if conf.get('codex_home')!=str(hooks.parent):raise ValueError('Проверьте CODEX_HOME')
    if agent.exists() and not known_observer():raise ValueError('Проверьте локальный observe.py')
    cmd=conf.get('command') or hook_command()
    changes=hookconfig.changes(hooks,cmd,conf.get('command'),False,config_edit)
    if not changes and agent.exists() and agent.read_text(encoding='utf-8')==OBSERVER:
        print('Хуки офиса уже добавлены. При двух источниках сторонние команды нужно проверить отдельно.');return
    print('Будут настроены только обработчики Agent Office с резервной копией. Команда:',cmd)
    for path,_,new in changes:print('Обновить' if new else 'Убрать пустой файл после переноса',path)
    if input('Продолжить? [y/N] ').strip().lower() not in ('да','y','yes'):return
    hooks.parent.mkdir(parents=True,exist_ok=True,mode=0o700)
    safe_write(agent,OBSERVER.encode())
    hookconfig.apply(changes,state,safe_write)
    conf['command']=cmd
    safe_write(settings,packed(conf))
    print('Проверьте доверие к командам в Settings → Hooks. Состояние:',hook_status())

def local_link(url,pid,name,root,key,account=False):
    prepare()
    conf=current()
    if conf.get('codex_home',str(hooks.parent))!=str(hooks.parent):raise ValueError('Проверьте CODEX_HOME')
    ref=lib.anon(url)+'-'+pid
    if any(Path(v['root'])==root and p!=ref for p,v in conf['projects'].items()):
        raise ValueError('Эта папка уже связана с другим проектом.')
    if ref in conf['projects']:
        with contextlib.closing(lib.database(state)) as db,db:
            db.execute('DELETE FROM queue WHERE pid=?',(ref,))
    conf['projects'][ref]=dict(root=str(root),name=name,url=url,key=key,account=account)
    conf['codex_home']=str(hooks.parent)
    safe_write(settings,packed(conf))

def forget(ref,expected=None):
    conf=current()
    entry=conf['projects'].get(ref)
    if not entry:return
    key_hash=hashlib.sha256(entry['key'].encode()).hexdigest()
    if expected and (entry['url'],key_hash)!=expected:return
    prepare()
    del conf['projects'][ref]
    safe_write(settings,packed(conf))
    local_projects.pop((ref,entry['root'],key_hash),None)
    with contextlib.closing(lib.database(state)) as db,db:
        db.execute('DELETE FROM queue WHERE pid=?',(ref,))

def flush(pid,v,snapshot=None):
    with contextlib.closing(lib.database(state)) as db:
        records=db.execute('SELECT seq,data FROM queue WHERE pid=? ORDER BY seq LIMIT 80',(pid,)).fetchall()
        batch={'rows':[json.loads(row[1]) for row in records]}
        if snapshot is not None:batch['snapshot']=snapshot
        while records and len(json.dumps(batch))>65536:
            records=records[:len(records)//2]
            batch['rows']=batch['rows'][:len(records)]
        post(v['url']+'/ingest',v['key'],batch)
        if records:
            with db:db.execute('DELETE FROM queue WHERE pid=? AND seq<=?',(pid,records[-1][0]))
        return len(records)

# In-process only. Never include task details in HTTP ingestion or the disk queue.
@dataclass(frozen=True)
class LocalProject:
    chat: tuple
    details: dict
    operations: dict
    profiles: dict
    titles: dict
    missions: list


local_projects={}


def collect_local(scanner,projects,roots,snaps,origin):
    """Build one consistent view per local binding before publishing the scan."""
    import conversations
    histories={p:scanner.operations[p] for p in scanner.details if projects[p]['url']==origin}
    chats=conversations.indexes(scanner,histories)
    titles=sessions.chat_titles(scanner.home,snaps,histories)
    for pid in titles:
        for item in snaps[pid]['items']:
            if not item['actor'] and item.get('tool')=='claude':
                titles[pid][item['session']]=(item['turn'],item['stamp'],'Claude Code')
            elif not item['actor'] and item['session'] in scanner.opencode[pid]:
                titles[pid][item['session']]=(item['turn'],item['stamp'],'OpenCode')
    result={}
    for pid,operations in histories.items():
        device=hashlib.sha256(projects[pid]['key'].encode()).hexdigest()
        result[pid,roots[pid],device]=LocalProject(
            chats[pid],scanner.details[pid],operations,scanner.profiles[pid],titles.get(pid,{}),
            getattr(scanner,'missions',{}).get(pid,[]) if os.getenv('OFFICE_PLAN_TITLES')!='0' else [])
    return result


def watch_costs(home, origin):
    """Keep local usage reads off the live scanner's delivery path."""
    import cost_store
    while True:
        try:
            conf=current()
            projects=conf['projects']
            roots={ref:p['root'] for ref,p in projects.items()}
            bindings={ref:cost_store.binding(ref,roots[ref],hashlib.sha256(p['key'].encode()).hexdigest())
                      for ref,p in projects.items() if p['url']==origin}
            cost_store.collect(home,Path(conf.get('codex_home',str(hooks.parent))),roots,bindings)
        except Exception:
            # Never include paths or records in launcher output.
            print('Local usage scan unavailable.',file=sys.stderr)
        time.sleep(15)


def run(remote=False,local_origin=None,archive=None,cost_home=None):
    global local_projects
    prepare()
    if cost_home and local_origin and local_origin.startswith('http://127.0.0.1:'):
        import threading
        threading.Thread(target=watch_costs,args=(cost_home,local_origin),daemon=True).start()
    nextbeat={};retry={};last={};keys={}
    scanner=None
    while True:
        try:
            conf=current()
            projects=conf['projects']
            roots={p:v['root'] for p,v in projects.items()
                   if remote or v.get('account') or v['url']==local_origin or v['url'].startswith('http://127.0.0.1:')}
            snaps={}
            views={}
            if roots and os.getenv('OFFICE_SESSIONS')!='0':
                home=Path(conf.get('codex_home',str(hooks.parent)))
                if not scanner or scanner.home!=home:scanner=sessions.Scanner(home)
                try:
                    local={p for p in roots if local_origin and local_origin.startswith('http://127.0.0.1:')
                           and projects[p]['url']==local_origin}
                    snaps=scanner.scan(roots,local=local)
                    if local_origin and local_origin.startswith('http://127.0.0.1:'):
                        views=collect_local(scanner,projects,roots,snaps,local_origin)
                        local_projects=views
                    status=hook_status()
                    for value in snaps.values():value['hooks']=status
                except (ValueError,TypeError,OSError,RuntimeError,sqlite3.Error):
                    print('Не удалось прочитать состояние Codex. Хуки продолжают работать.',file=sys.stderr)
            if archive:archive(views)
            for pid,v in projects.items():
                if keys.get(pid)!=v['key']:
                    retry.pop(pid,None)
                    nextbeat.pop(pid,None)
                    keys[pid]=v['key']
                if retry.get(pid,0)>time.time(): continue
                with contextlib.closing(lib.database(state)) as db:
                    queued=db.execute('SELECT 1 FROM queue WHERE pid=? LIMIT 1',(pid,)).fetchone()
                snap=snaps.get(pid)
                if not queued and nextbeat.get(pid,0)>time.time() and last.get(pid)==snap:continue
                try:
                    flush(pid,v,snap)
                    last[pid]=snap
                    nextbeat[pid]=time.time()+12
                except (OSError,ValueError) as err:
                    retry[pid]=time.time()+(60 if getattr(err,'code',0)==403 else 6)
                    if nextbeat.get(pid,0)<=time.time():
                        print('Нет доставки',pid,'HTTP',getattr(err,'code','—'),'· проверьте адрес и ключ.',file=sys.stderr)
                        nextbeat[pid]=time.time()+60
        except (OSError,ValueError,sqlite3.Error):pass
        time.sleep(1.5)
def select(ref):
    found=[p for p,v in current()['projects'].items() if ref in (v['name'],p)]
    if len(found)!=1:raise ValueError('Укажите уникальный проект из списка list')
    return found[0]
def stream(project):
    run=secrets.token_hex(8)
    allowed={'thread.started','turn.started','turn.completed','turn.failed','error','item.started','item.completed'}
    for line in sys.stdin.buffer:
        sys.stdout.buffer.write(line);sys.stdout.buffer.flush()
        try:
            if len(line)>lib.LIMIT:continue
            val=json.loads(line)
            if isinstance(val,dict) and val.get('type') in allowed:
                lib.append(state,project,'stream',run,'','',-1,val['type'])
        except (ValueError,TypeError,sqlite3.Error,RecursionError):pass
def main():
    os.umask(0o077)
    ap=argparse.ArgumentParser(description='Agent Office · подключение компьютера')
    sub=ap.add_subparsers(dest='action',required=True)
    sub.add_parser('connect').add_argument('--folder')
    sub.add_parser('account')
    sub.add_parser('claude-hooks').add_argument('--remove',action='store_true')
    link=sub.add_parser('link')
    link.add_argument('project')
    link.add_argument('--folder')
    for s in ('list','remove','repair'):sub.add_parser(s)
    sub.add_parser('run').add_argument('--sync-sessions',action='store_true')
    for s in ('stream','report','forget'):
        a=sub.add_parser(s)
        a.add_argument('project')
    r=sub.choices['report']
    r.add_argument('ticket')
    r.add_argument('role',choices=lib.NAMES)
    r.add_argument('event',choices=['start','handoff','waiting','pass','fail','fix','done'])
    r.add_argument('target',choices=lib.NAMES,nargs='?')
    a=ap.parse_args();prepare()
    if a.action=='claude-hooks':return claude_hooks(a.remove)
    if a.action=='account':return link_account()
    if a.action=='link':return link_account(a.project,a.folder)
    if a.action in ('connect','remove'):return install(a)
    if a.action=='run':return run(a.sync_sessions)
    if a.action=='repair':return repair()
    if a.action=='list':
        for p,v in current()['projects'].items():print(p,v['name'],v['root'],v['url'])
        return
    p=select(a.project)
    if a.action=='stream':return stream(p)
    if a.action=='forget':return forget(p)
    if not re.fullmatch('[A-Z][A-Z0-9]{0,9}-[0-9]{1,9}',a.ticket) or (a.event!='waiting' and bool(a.target)!=(a.event in ('handoff','fix'))):
        raise ValueError('Нужен ID вида DEMO-123. Для handoff и fix укажите получателя.')
    lib.append(state,p,'report',lib.anon(a.ticket),'','',lib.NAMES.index(a.role),a.event,a.ticket,0,lib.NAMES.index(a.target) if a.target else -1)
if __name__=='__main__':
    try:main()
    except KeyboardInterrupt:pass
    except (OSError,ValueError,EOFError,sqlite3.Error,KeyError) as e:sys.exit('Agent Office: '+str(e))
