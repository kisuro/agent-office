"""Desk names from explicit project declarations, for the local owner's feed only."""
from pathlib import Path
import re
import stat
import tomllib

import observe


def _linked(path):
    # Windows junctions, like symlinks, can point outside the selected project.
    return path.is_symlink() or bool(getattr(path.lstat(),'st_file_attributes',0) & stat.FILE_ATTRIBUTE_REPARSE_POINT)


def _read(path):
    try:
        if _linked(path) or not path.is_file() or path.stat().st_size>131072:
            return ''
        with path.open('rb') as f:
            data=f.read(131073)
        if len(data)<=131072:
            return data.decode('utf-8-sig')
    except (OSError,UnicodeError):
        pass
    return ''


def _toml(path):
    try:
        return tomllib.loads(_read(path))
    except (ValueError,RecursionError,OverflowError):
        return {}


def _table(text):
    # Only paired columns in an explicit role table. Ignore prose and fenced examples.
    profile_headers={'native agent profile','agent profile','profile','agent_type','agent type','agent',
                     'профиль агента','профиль','тип агента','агент'}
    label_headers={'stage','role','role name','этап','роль','название роли'}
    columns=fence=None
    for line in text.splitlines():
        line=line.strip()
        if line.startswith(('```','~~~')):
            if not fence:fence=line[:3]
            elif line.startswith(fence):fence=None
        if fence or '|' not in line:
            columns=None
            continue
        cells=[v.strip().strip('`*').strip() for v in line.strip('|').split('|')]
        names=[v.lower() for v in cells]
        profile=next((i for i,v in enumerate(names) if v in profile_headers),None)
        label=next((i for i,v in enumerate(names) if v in label_headers),None)
        if profile is not None and label is not None:
            columns=profile,label
        elif columns and len(cells)>max(columns):
            yield cells[columns[0]],cells[columns[1]]


def definitions(root):
    """Never follow config_file references or use instructions as labels."""
    result={}
    def add(profile,label=None):
        if not isinstance(profile,str) or not re.fullmatch(r'[A-Za-z][A-Za-z0-9_-]{0,63}',profile):
            return
        if label is None and profile.removeprefix('pipeline_').replace('-','_') not in observe.NAMES:
            label=profile.replace('_',' ').replace('-',' ')
            label=label[0].upper()+label[1:]
        if len(result)<64 and (label is None or re.fullmatch(r'\w[\w &+()./-]{0,63}',label)):
            result.setdefault(profile,label)
    try:
        if _linked(root):return {}
        for profile,label in _table(_read(root/'AGENTS.md')):
            add(profile,label)
        config=root/'.codex'
        if _linked(config) or not config.is_dir():return result
        agents=_toml(config/'config.toml').get('agents')
        if isinstance(agents,dict):
            for name,settings in agents.items():
                if isinstance(settings,dict):add(name)
        directory=config/'agents'
        if not _linked(directory) and directory.is_dir():
            for path in sorted(directory.glob('*.toml'))[:64]:
                add(_toml(path).get('name'))
    except OSError:
        pass
    return result


def apply(root,items,rows,profiles):
    """Only modify response copies. Keep built-in and explicitly mapped desks reserved."""
    labels={}
    custom={}
    for profile,label in definitions(Path(root)).items():
        index=observe.role_index(profile)
        if index<0:
            custom[observe.anon(profile)]=label
        elif index not in labels:
            labels[index]=label
        elif label and labels[index]!=label:
            labels[index]=None  # Multiple names for one desk are ambiguous.
    if custom:
        reserved={e['role'] for e in items+rows} | {e['target'] for e in rows} | set(labels)
        free=iter(i for i in range(1,len(observe.NAMES)) if i not in reserved)
        desks=dict(zip(custom,free))
        labels.update({i:custom[key] for key,i in desks.items()})
        assigned={}
        for item in items:
            key=item['session'],item['actor']
            saved=profiles.get(key)
            if (item['actor'] and item['role']==-1 and saved and saved[:2]==(item['turn'],item['stamp'])
                    and saved[2] in desks):
                item['role']=assigned[key]=desks[saved[2]]
        for row in rows:
            if row['source']=='mac' and row['role']==-1:
                row['role']=assigned.get((row['session'],row['actor']),-1)
    return {i:name for i,name in labels.items() if name}
