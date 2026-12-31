"""Plan reversible changes to the office's handlers, never migrate third-party handlers."""
import json
import time
import observe

BEGIN='# BEGIN Agent Office hooks'
END='# END Agent Office hooks'

def data(path):
    if path.is_symlink():raise ValueError('Не изменяю символическую ссылку '+path.name)
    return path.read_bytes() if path.exists() else None

def parse(raw):
    if not raw:return {}
    try:import tomllib
    except ImportError:raise ValueError('Для проверки config.toml нужен Python 3.11+')
    return tomllib.loads(raw.decode('utf-8'))

def inline(raw):
    return any(isinstance(v,list) and v for v in parse(raw).get('hooks',{}).values())

def snippet(command):
    return BEGIN+'\n'+''.join(
        '[[hooks.'+event+']]\n[[hooks.'+event+'.hooks]]\ntype = "command"\ncommand = '+
        json.dumps(command,ensure_ascii=False)+'\ntimeout = 2\n' for event in observe.EVENTS)+END+'\n'

def changes(hooks,command,previous,remove,edit):
    toml=hooks.with_name('config.toml')
    raw=data(toml)
    content=(raw or b'').decode()
    marked=BEGIN in content or END in content
    use_toml=marked or inline(raw)
    old,new=edit(command,previous,remove or use_toml)
    updates=[]
    if use_toml:
        if marked:
            expected=snippet(previous or command)
            if content.count(BEGIN)!=1 or content.count(END)!=1 or expected not in content:
                raise ValueError('Блок Agent Office в config.toml изменён вручную. Проверьте его.')
            content=content.replace(expected,'')
        before=parse(content.encode())
        if not remove:
            if content and not content.endswith('\n'):content+='\n'
            content+=snippet(command)
            after=parse(content.encode())
            for event in observe.EVENTS:
                if after['hooks'][event][:-1]!=before.get('hooks',{}).get(event,[]):
                    raise ValueError('Нельзя безопасно дополнить существующие хуки.')
        encoded=content.encode()
        if raw!=encoded:updates.append((toml,raw,encoded))
        if old is not None:
            edited=json.loads(new)
            if json.loads(old)!=edited:
                updates.append((hooks,old,None if edited=={'hooks':{}} else new))
    elif (old is not None or not remove) and old!=new:
        updates.append((hooks,old,new))
    return updates

def apply(updates,state,write):
    for path,old,_ in updates:
        if data(path)!=old:raise ValueError(path.name+' изменился. Повторите настройку.')
        if old is not None:
            backup=state/(path.name+'-'+str(time.time_ns())+'.bak')
            write(backup,old)
            print('Резервная копия:',backup)
    done=[]
    try:
        for path,old,new in updates:
            if data(path)!=old:raise ValueError('Конфигурация изменилась во время настройки.')
            if new is None:path.unlink()
            else:write(path,new)
            done.append((path,old,new))
    except Exception:
        for path,old,new in reversed(done):
            if data(path)==new:
                if old is not None:write(path,old)
                else:path.unlink(missing_ok=True)
        raise
