"""Ephemeral task hints for the local owner's browser, never for ingestion."""
import json
import re
import shlex
from pathlib import PurePosixPath

AGE = 120
HISTORY_LIMIT = 100
PRIVATE = re.compile(
    r'(?i)secret|token|password|passwd|bearer|api[ _-]?key|парол|ключ|cookie|credential|'
    r'https?[:/]|@|\.env\b|[A-Za-z0-9_-]{24,}|\d{10,}|[=<>$\\{}]|[\x00-\x08\x0b-\x1f]|'
    r'[\ud800-\udfff\u202a-\u202e\u2066-\u2069]|authorization|private key|секрет|токен'
)
SOURCE = re.compile(
    r'(?i)[\w-][\w.-]{0,62}\.(?:[cm]?[jt]sx?|vue|svelte|html?|css|scss|less|py|rb|swift|m|h|'
    r'java|kt|kts|go|rs|c|cpp|cs|php|dart|sql|graphql|md|mdx|json|ya?ml|toml|xml|sh|feature|gradle)'
)
PROGRESS = re.compile(
    r"(?i)^(?:(?:сейчас|теперь|дальше|заодно|сначала|параллельно)\s+)?"
    r"(?:проверяю|сверяю|сравниваю|изучаю|смотрю|разбираю|ищу|запускаю|тестирую|"
    r"убеждаюсь|убежусь|выясняю|выясню|уточняю|воспроизвожу|пишу|реализую|настраиваю|"
    r"добавляю|меняю|исправляю|правлю|обновляю|собираю|готовлю|переношу|убираю|читаю|"
    r"проверю|посмотрю|сравню|изучу|прогоняю|прогоню|запущу|исправлю|добавлю|"
    r"(?:i['’]m |i am )?(?:checking|reviewing|testing|running|updating|fixing|adding|building|reading))\b"
)
TASK = re.compile(
    r'(?i)^(?:провер(?:ь|ить)|убедись|убедиться|выясни|выяснить|протестир(?:уй|овать)|прогони|сверь|найди|сравни|'
    r'оцени|изучи|проведи|исправь|добавь|реализуй|обнови|подготовь|сделай|'
    r'review|check|verify|audit|test|implement|fix|update|run|investigate|validate),?\s+\S'
)
CONDITION = re.compile(r'(?i)(?:,?\s+(?:что|чтобы|как|почему|ли|если|that|whether|when)\s+)')


def title(text,limit=120):
    if not isinstance(text,str) or not text or len(text)>1200 or PRIVATE.search(text):
        return ''
    text=' '.join(text.split())
    if '/' in text:
        return ''
    return text if len(text)<=limit else text[:limit-1].rstrip()+'…'


def public_line(line,limit=120):
    # Keep only basenames for standalone source paths. Other paths,
    # URLs and secret-like strings fail closed.
    line=line.strip(' -*.').replace('`','')
    if PRIVATE.search(line):return ''
    def shorten(match):
        path=match.group()
        return files([path]) or path
    return title(re.sub(r'(?<!\S)[\w./-]+/[\w.-]+(?=\s|[,.;)]|$)',shorten,line),limit)


def short_line(text, pattern):
    # Only public progress or an explicit agent-to-agent assignment.
    if not isinstance(text,str):return ''
    candidates=[]
    for line in re.split(r'[\r\n]|(?<=[.!?])\s+',text[:2400])[:8]:
        marker=re.match(r'(?i)^(?:цель|goal)\s*:\s*(.+)',line.strip(' -*'))
        if marker:return public_line(marker[1])
        line=re.sub(r'(?i)^(?:задача|поручение|task|assignment|reviewer|qa|designer)\s*:\s*','',line.strip())
        line=public_line(line)
        if pattern.match(line):candidates.append(line)
    # "Запускаю тесты. Проверяю, что ..." describes a single activity.
    return next((s for s in candidates if CONDITION.search(s)),candidates[0] if candidates else '')


def assignment(text):
    if isinstance(text,list):
        text=next((x.get('text') for x in text[:8] if isinstance(x,dict)
                   and x.get('type') in ('text','input_text') and isinstance(x.get('text'),str)),None)
    return short_line(text,TASK)


def commentary_text(p):
    """Only public prose from explicit commentary, never prompts or final answers."""
    if p.get('phase')!='commentary' or p.get('role','assistant')!='assistant':return ''
    if p.get('type')=='agent_message' and 'message' in p:
        text=p['message']
    elif p.get('type') in ('agentMessage','agent_message','AgentMessage') and 'text' in p:
        text=p['text']
    else:
        content=p.get('content')
        if not isinstance(content,list):return ''
        if p.get('type')=='message' and p.get('role')=='assistant':types=('output_text',)
        elif p.get('type') in ('agentMessage','agent_message','AgentMessage'):types=('Text','text')
        else:return ''
        text=' '.join(x['text'][:2400] for x in content[:8] if isinstance(x,dict)
                      and x.get('type') in types and isinstance(x.get('text'),str))
    return excerpt(text)


def message_text(value):
    if isinstance(value,list):
        return '\n'.join(x['text'] for x in value if isinstance(x,dict)
                         and x.get('type') in ('text','input_text','Text') and isinstance(x.get('text'),str))
    return value if isinstance(value,str) else ''


def encrypted_message(value):
    """Recognize the opaque envelope used in some Codex logs without decoding it."""
    return bool(re.fullmatch(r'gAAAA[A-Za-z0-9_-]{90,}={0,2}',message_text(value).strip()))


def message_excerpt(value):
    """Only explicit outgoing message text, never an entire prompt or a tool reply."""
    if isinstance(value,list):
        value=' '.join(x['text'][:2400] for x in value[:8] if isinstance(x,dict)
                       and x.get('type') in ('text','input_text','Text') and isinstance(x.get('text'),str))
    return excerpt(value)


def excerpt(text):
    if not isinstance(text,str) or not text.strip():return ''
    # Stop at the first sensitive sentence or code block. Skipping ahead
    # could expose its continuation without the marker that made it unsafe.
    parts=[]
    for raw in re.split(r'[\r\n]|(?<=[.!?])[ \t]+',text[:2400])[:8]:
        if not raw.strip():continue
        if PRIVATE.search(raw) or raw.lstrip().startswith(('```','~~~','>')) or raw.startswith('    '):break
        line=public_line(raw.strip(),360)
        if not line or not re.search(r'[^\W\d_]{2,}',line):break
        if parts and not parts[-1].endswith(('.','?','!','…')):parts[-1]+='.'
        parts.append(line+('.' if raw.rstrip().endswith('.') and not line.endswith('…') else ''))
        if len(parts)==3:break
    return title(' '.join(parts),360)


def progress_line(text):
    # A new report may describe a finding, a failure or a next step in any
    # language. Action verbs help rank sentences, never gate a new report.
    parts=re.split(r'(?<=[.!?])\s+',text)
    first=parts[0].rstrip('.')
    if any(re.match(r'(?i)^(?:цель|goal)\s*:',p) for p in parts) or PROGRESS.match(first):
        return short_line(text,PROGRESS) or title(first)
    if len(first)<45 and len(parts)>1:
        first=parts[0]+' '+parts[1].rstrip('.')
    if len(first)>120:
        cut=max(first.rfind(c,0,119) for c in (', ',' — ','; '))
        if cut<65:cut=first.rfind(' ',0,119)
        if cut>65:first=first[:cut]+'…'
    return title(first)


def record_comment(state,p,stamp,ref):
    if p.get('role','assistant')!='assistant' or p.get('phase') not in ('commentary','final_answer'):return
    # One Codex message can appear as both an item_completed and a
    # response_item. Preserve the first timestamp even across scanner polls.
    text=commentary_text(p)
    turn=state.get('own_turn') or state.get('began')
    key=('commentary',turn,ref)
    rows=state.get('operations',[])
    if ref and any(k==key for k,_ in rows):return
    if text and rows:
        k,last=rows[-1]
        if (last['kind']=='commentary' and k[1]==turn and not (k[2] and ref)
                and last['label']==text and 0<=stamp-last['stamp']<2):return
    state['comment_stamp']=stamp
    state.pop('progress',None)
    if not text:return
    state['progress']=(stamp,progress_line(text))
    entry=dict(kind='commentary',stamp=stamp,label=text)
    append_operation(state,key,entry)
    return entry


def files(values):
    names=[]
    for value in values:
        if not isinstance(value,str) or len(value)>512 or value.startswith('-') or '://' in value:continue
        name=PurePosixPath(value.split('::',1)[0].replace(chr(92),'/')).name
        if SOURCE.fullmatch(name) and not PRIVATE.search(name) and name not in names:
            names.append(name)
        if len(names)==3:break
    return ', '.join(names[:2])+(' и др.' if len(names)>2 else '')


def hint(verb,subject):
    return verb+' · '+subject if subject else ''


def shell(command,depth=0):
    # Parse a bounded argv without evaluating it. Do not retain arguments,
    # patterns, selectors, arbitrary branch names, paths or stdout.
    if depth>2:return ''
    if isinstance(command,str) and len(command)<=8192:
        try:
            lexer=shlex.shlex(command.replace(chr(92),'/') if re.search(r'[a-zA-Z]:\\',command) else command,posix=True,punctuation_chars=';&|')
            lexer.whitespace_split=True
            parts=list(lexer)
        except ValueError:
            return ''
    elif isinstance(command,list) and len(command)<=300 and all(isinstance(v,str) and len(v)<=8192 for v in command):
        parts=command
    else:
        return ''
    if not parts or len(parts)>300:return ''
    if parts[0].split('/')[-1] in ('bash','sh','zsh') and len(parts)>=3 and 'c' in parts[1]:
        return shell(parts[2],depth+1)
    if depth<2 and any(x in ('&&',';') for x in parts):
        # A leading pwd, git status or cd must not obscure the specific action.
        labels=[]
        start=0
        for j,sym in enumerate(parts+[';']):
            if sym in ('&&',';','||','|','&'):
                label=shell(parts[start:j],depth+1)
                if label:labels.append(label)
                if sym in ('||','|','&'):break
                start=j+1
        return next((x for x in labels if '.' in x or '#' in x),labels[-1] if labels else '')
    while parts and ('=' in parts[0] or parts[0] in ('env','time')):parts=parts[1:]
    if not parts:return ''
    end=next((j for j,x in enumerate(parts) if x in ('&&','||',';','|','&')),len(parts))
    if parts[0]=='cd' and end<len(parts):
        parts=parts[end+1:]
        end=next((j for j,x in enumerate(parts) if x in ('&&','||',';','|','&')),len(parts))
    if not end:return ''
    cmd,*args=parts[:end]
    cmd=cmd.replace(chr(92),'/').split('/')[-1].lower().removesuffix('.exe')
    if cmd in ('pwsh','powershell'):
        for index,arg in enumerate(args[:-1]):
            if arg.lower() in ('-c','-command'):return shell(args[index+1],depth+1)
    cmd={'get-content':'cat','get-childitem':'ls','select-string':'grep'}.get(cmd,cmd)
    if cmd=='git':
        if args[:1]==['-C']:args=args[2:]
        if not args:return ''
        action=args[0]
        if action=='diff':
            subject=files(args[1:]) or ('индекс Git' if {'--cached','--staged'}&set(args) else 'Git diff')
            return hint('Проверка правок',subject)
        if action=='show':return hint('Просмотр изменений',files(args[1:]) or 'Git show')
        if action=='log':return hint('История изменений',files(args[1:]) or 'Git log')
        if action=='status':return 'Проверка статуса Git'
        if action=='add':return hint('Подготовка к коммиту',files(args[1:])) or 'Подготовка к коммиту'
        return {'commit':'Создание коммита','push':'Отправка изменений в Git','fetch':'Получение обновлений Git',
                'pull':'Обновление локальной ветки','branch':'Работа с ветками Git','rev-parse':'Проверка версии Git',
                'merge':'Слияние веток Git','ls-files':'Список файлов Git','worktree':'Работа с копиями Git'}.get(action,'Команда Git')
    if cmd=='gh' and len(args)>=2 and args[0]=='pr':
        label={'diff':'Проверка правок','view':'Просмотр','checks':'Проверка CI'}.get(args[1])
        if label:
            number=next((a for a in args[2:] if re.fullmatch('[0-9]{1,8}',a)),None)
            return hint(label,'PR'+(' #'+number if number else ''))
    if cmd in ('cat','head','tail','less','sed','awk','nl','bat','wc','more','read_file'):
        subject=files(args[1:] if cmd in ('sed','awk') else args)
        if cmd=='sed' and subject and '-n' in args:
            span=next((x for x in args if re.fullmatch(r'[0-9]{1,7},[0-9]{1,7}p',x)),None)
            if span:subject+=' · строки '+span[:-1].replace(',','–')
        return hint('Чтение',subject) or 'Чтение файла'
    if cmd in ('rg','grep','ag'):
        return hint('Поиск в коде',files(args[1:]) or cmd)
    if cmd in ('ls','find','tree','fd'):return 'Просмотр списка файлов'
    if cmd in ('npx','npm','pnpm','yarn','bun','bunx','node','python','python3','uv','poetry','pytest',
               'playwright','vitest','jest','swift','xcodebuild','go','cargo','mvn','gradle','gradlew','make'):
        tools=[cmd,*args]
        runner=next((v for v in tools if v in ('playwright','pytest','vitest','jest','unittest','xcodebuild')),cmd)
        subject=files(args)
        if any(v in ('test','tests','pytest','unittest','vitest','jest','--test','test-without-building')
               or v.startswith('test:') for v in tools) or re.search(r'(?i)(?:^test_|[._]test[. ]|\.spec\.)',subject):
            task=next((v for v in args if re.fullmatch('test:(?:unit|e2e|integration|ui|smoke)',v)),None)
            return hint('Тесты',subject or task or runner)
        if 'build' in tools or cmd=='xcodebuild':
            return hint('Сборка',subject or runner)
        if 'lint' in tools or 'eslint' in tools or 'typecheck' in tools or 'tsc' in tools:
            return hint('Проверка кода',subject or next(v for v in tools if v in ('lint','eslint','typecheck','tsc')))
        return hint('Запуск '+cmd,subject) or 'Запуск '+cmd
    if cmd in ('pwd','which','command','uname','date'):return 'Проверка окружения'
    if cmd in ('curl','wget'):return 'Запрос к серверу'
    return ''


def tool_name(value):
    return value.rsplit('.',1)[-1] if isinstance(value,str) else ''


def patch_label(patch):
    if not isinstance(patch,str):return ''
    paths=re.findall(r'^\*\*\* (?:Update|Add|Delete) File: (.+)$',patch[:131072],re.M)
    return hint('Правки',files(paths))


def wrapper(code):
    # Read a literal command argument only. Do not execute JS, interpolate a
    # template, or copy code, arbitrary tool arguments or a result to the UI.
    if not isinstance(code,str) or len(code)>131072:return ''
    labels=[]
    for match in re.finditer(
            r"""\btools\.(exec_command|shell_command|apply_patch)\s*\(\s*"""
            r"""(?:\{\s*["']?(?:cmd|command)["']?\s*:\s*)?"""
            r"""("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\x60[^\x60]*\x60)\s*[,})]""",code):
        kind,literal=match.groups()
        if '${' in literal:continue
        if literal.startswith('"'):
            try:value=json.loads(literal)
            except ValueError:continue
        else:value=literal[1:-1].replace(r'\n','\n')
        label=patch_label(value) if kind=='apply_patch' else shell(value)
        if label:labels.append(label)
        if len(labels)>=8:break
    return next((x for x in labels if '.' in x or '#' in x),labels[0] if labels else '')


def known_tool(name,args,raw=None):
    if name in ('exec_command','shell_command','shell','local_shell','command_execution','commandExecution'):
        return shell(args.get('cmd',args.get('command')))
    if name in ('exec','js_repl','node_repl','js'):
        label=wrapper(raw or args.get('code')) or shell(args.get('cmd',args.get('command')))
        if label:return label
        if name=='js' and isinstance(args.get('title'),str):
            return title(args['title'])
    if name=='apply_patch':return patch_label(raw or args.get('patch'))
    if name in ('read_file','view_image','list_dir','grep_files'):
        subject=files([args.get('path') or args.get('file_path') or args.get('dir_path')])
        if subject:return hint('Просмотр',subject)
        return {'read_file':'Чтение файла','view_image':'Просмотр изображения',
                'list_dir':'Просмотр списка файлов','grep_files':'Поиск по файлам'}[name]
    if name.endswith(('github_fetch_pr','github_get_pr_info','github_get_pr_diff',
                      'github_fetch_pr_patch','github_fetch_pr_file_patch','pull_request_read')):
        number=args.get('pr_number',args.get('pullNumber'))
        if type(number) is int and 0<number<10**9:
            diff=name.endswith(('diff','patch')) or args.get('method')=='get_diff'
            return hint('Проверка правок' if diff else 'Просмотр','PR #'+str(number))
    if name.endswith(('github_fetch_file','get_file_contents')):
        return hint('Чтение',files([args.get('path')]))
    if name.endswith(('linear_get_issue','linear_get_task')):
        ticket=args.get('id')
        if isinstance(ticket,str) and re.fullmatch('[A-Z][A-Z0-9]{0,9}-[0-9]{1,9}',ticket):
            return hint('Карточка задачи',ticket)
    return {
        'browser_navigate':'Открытие страницы','browser_snapshot':'Проверка структуры страницы',
        'browser_take_screenshot':'Снимок страницы','browser_console_messages':'Проверка консоли браузера',
        'browser_network_requests':'Проверка сетевых запросов','browser_click':'Нажатие на странице',
        'browser_resize':'Изменение размера окна','browser_run_code':'Выполнение сценария в браузере',
        'browser_evaluate':'Проверка страницы в браузере','web_search':'Поиск в интернете',
        'web_search_call':'Поиск в интернете','web_run':'Поиск в интернете',
        'tool_search':'Поиск доступных инструментов','list_mcp_resources':'Список ресурсов MCP',
        'spawn_agent':'Делегирование задачи','send_input':'Отправка задания агенту',
        'send_message':'Сообщение агенту','followup_task':'Передача уточнений агенту'
    }.get(name.split('__')[-1],'')


def command_label(p):
    label=shell(p.get('command'))
    if ' · ' in label and not label.endswith((' · rg',' · grep')):return label
    # Some clients give the parsed action even when the shell was wrapped.
    commands=p.get('parsed_cmd') or p.get('commandActions')
    if isinstance(commands,list):
        for item in commands[:12]:
            if not isinstance(item,dict):continue
            verb={'read':'Чтение','search':'Поиск в коде'}.get(str(item.get('type')).lower())
            subject=files([item.get('path'),item.get('name')])
            if verb and subject:return hint(verb,subject)
    return label


def change_label(changes):
    if isinstance(changes,dict):return hint('Правки',files(changes.keys()))
    if isinstance(changes,list):
        return hint('Правки',files(x.get('path') for x in changes if isinstance(x,dict)))
    return ''


def mcp_label(inv):
    if not isinstance(inv,dict):return ''
    args=inv.get('arguments')
    name=tool_name(inv.get('tool'))
    if name=='js':return 'Действие в браузере'
    return known_tool(name,args if isinstance(args,dict) else {})


def record(state,p,arguments,stamp,call):
    event=p['type']
    last=state.get('activity')
    label=''
    if event in REPLIES:
        if last and call and call==last[0]:state['activity']=(call,stamp,last[2],True)
        return
    if event in ('function_call','custom_tool_call'):
        name=tool_name(p.get('name'))
        if name=='update_plan':
            state.pop('progress',None)
            state.pop('activity',None)
            return
        if name=='write_stdin':return
        label=known_tool(name,arguments,p.get('input'))
    elif event in ('exec_command_begin','exec_command_end'):
        label=command_label(p)
    elif event in ('patch_apply_begin','patch_apply_end'):
        label=change_label(p.get('changes'))
    elif event=='local_shell_call':
        if isinstance(p.get('action'),dict):label=shell(p['action'].get('command'))
    elif event in ('web_search_call','web_search_begin','web_search_end'):
        label=known_tool('web_search',{})
    elif event in ('mcp_tool_call_begin','mcp_tool_call_end'):
        label=mcp_label(p.get('invocation'))
    elif event in ('item_started','item_completed'):
        item=p.get('item')
        if not isinstance(item,dict):return
        kind=str(item.get('type')).replace('_','').lower()
        if kind=='commandexecution':label=command_label(item)
        elif kind=='filechange':label=change_label(item.get('changes'))
        elif kind in ('mcptoolcall','dynamictoolcall'):label=mcp_label(item)
        else:return
    else:
        return
    if event in FINISHES:
        if last and call and call==last[0]:
            state['activity']=(call,stamp,label or last[2],True)
        elif label and (not last or last[3]):
            state['activity']=(call,stamp,label,True)
        return label
    if label:
        state['activity']=(call,stamp,label,event=='item_completed')
    elif last:
        # Keep the last known operation as history, never renew its age with
        # an unrelated call or mistake its output for the new tool's result.
        state['activity']=(None,last[1],last[2],True)
    return label


STARTS={'function_call','custom_tool_call','exec_command_begin','patch_apply_begin',
        'mcp_tool_call_begin','web_search_begin','local_shell_call','web_search_call'}
REPLIES={'function_call_output','custom_tool_call_output'}
FINISHES=REPLIES | {'exec_command_end','patch_apply_end','mcp_tool_call_end','web_search_end'}
EVENT_LABELS={
    'task_started':'Начало шага','turn_started':'Начало шага',
    'plan_update':'Обновление плана','turn_plan_updated':'Обновление плана',
    'exec_approval_request':'Запрос разрешения','apply_patch_approval_request':'Запрос разрешения',
    'request_user_input':'Запрос ответа пользователя','collab_waiting_begin':'Ожидание агентов',
    'collab_waiting_end':'Ожидание закончено','collab_agent_spawn_end':'Ответ на запуск агента',
    'collab_agent_interaction_end':'Ответ на передачу сообщения'
}
CALL_LABELS={'command':'Вызов команды','test':'Запуск тестов','read':'Чтение файлов',
             'diff':'Проверка изменений','build':'Сборка','edit':'Правки файлов',
             'search':'Поиск в интернете','plan':'Обновление плана','input':'Запрос ответа',
             'agents':'Ожидание агентов','delegate':'Делегирование','message':'Сообщение агенту'}
TOOL_LABELS={'exec':'Выполнение сценария Codex','js_repl':'Выполнение JavaScript','node_repl':'Выполнение JavaScript',
             'write_stdin':'Связь с запущенным процессом','apply_patch':'Правки файлов',
             'exec_command':'Команда терминала','shell_command':'Команда терминала','shell':'Команда терминала',
             'update_plan':'Обновление плана','wait':'Ожидание ответа','wait_agent':'Ожидание агентов',
             'request_user_input':'Запрос ответа пользователя','skills__read':'Чтение инструкций',
             'skills__list':'Список доступных инструкций','search_service_web_run':'Поиск в интернете'}


def fallback_label(event,action,p):
    """Use only the operation's own metadata when its other half is missing."""
    inv=p.get('invocation')
    name=tool_name(inv.get('tool') if isinstance(inv,dict) else p.get('name') or p.get('tool'))
    name=name.removeprefix('mcp__codex_apps__')
    if name in TOOL_LABELS:return TOOL_LABELS[name]
    if name and not PRIVATE.search(name) and re.fullmatch('[a-z][a-z0-9_]{1,55}',name):
        return 'Инструмент · '+name
    if event.startswith('exec_command') or event=='local_shell_call':return 'Команда терминала'
    if event.startswith('patch_apply'):return 'Правки файлов'
    if event.startswith('mcp_tool_call'):return 'Обращение к MCP'
    if event.startswith('web_search'):return 'Поиск в интернете'
    if event in REPLIES:return 'Ответ без данных о вызове'
    return CALL_LABELS.get(action,'Вызов без названия в журнале')


def patch_summary(p):
    """Keep the type of edit and line counts for one named file, never the diff."""
    changes=p.get('changes')
    diff=''
    if isinstance(changes,dict) and len(changes)==1:
        path,entry=next(iter(changes.items()))
        if not isinstance(entry,dict):return None
        kind=entry.get('type')
        diff=entry.get('unified_diff','')
    elif isinstance(changes,list) and len(changes)==1 and isinstance(changes[0],dict):
        entry=changes[0]
        path,kind=entry.get('path'),entry.get('kind')
        if isinstance(kind,dict):kind=kind.get('type')
        diff=entry.get('diff','')
    elif tool_name(p.get('name'))=='apply_patch':
        patch=p.get('input')
        if not isinstance(patch,str) or len(patch)>131072:return None
        matches=re.findall(r'^\*\*\* (Update|Add|Delete) File: (.+)$',patch,re.M)
        if len(matches)!=1:return None
        (kind,path),=matches
        diff=patch
    else:return None
    name=files([path])
    verb={'update':'Изменение файла','add':'Создание файла','delete':'Удаление файла'}.get(str(kind).lower())
    if not name or not verb:return None
    summary=dict(label=hint(verb,name))
    if isinstance(diff,str) and 0<len(diff)<=131072:
        plus=len(re.findall(r'^\+(?!\+\+ )',diff,re.M))
        minus=len(re.findall(r'^-(?!-- )',diff,re.M))
        if plus or minus:summary.update(added=plus,removed=minus)
    return summary


def reply_code(output):
    # Accept only Codex's bounded execution header or structured metadata.
    # Never infer a result by searching a command's stdout for success words.
    if isinstance(output,str):
        match=re.match(r'\A(?:Chunk ID: [a-fA-F0-9]+\r?\n)?Wall time: [0-9.]+ seconds\r?\n'
                       r'Process exited with code (-?\d{1,3})\r?\n',output[:200])
        if match:return int(match[1])
        if len(output)>131072 or not output.startswith('{'):return
        try:output=json.loads(output)
        except (ValueError,RecursionError):return
    if isinstance(output,dict) and isinstance(output.get('metadata'),dict):
        return output['metadata'].get('exit_code')


def result_details(row,event,p):
    code=p.get('exit_code',p.get('exitCode'))
    output=p.get('output')
    if event in REPLIES and code is None:code=reply_code(output)
    if type(code) is int and -255<=code<=255 and (event not in REPLIES or 'code' not in row):
        row['code']=code
        if row['label']=='Ответ без данных о вызове':row['label']='Завершение команды'
    status=p.get('status')
    if event in REPLIES and isinstance(output,str) and output.startswith(
            ('unsupported custom tool call:', 'unsupported function call:')):
        row['outcome']='Инструмент недоступен'
    elif event=='patch_apply_end':
        if p.get('success') is False or status in ('failed','declined'):row['outcome']='Правки не применены'
        elif p.get('success') is True or status=='completed':row['outcome']='Правки применены'
    elif event=='mcp_tool_call_end':
        result=p.get('result')
        if status=='failed' or p.get('error') or isinstance(result,dict) and ('Err' in result or result.get('isError') is True):
            row['outcome']='Ошибка инструмента'
    elif event=='exec_command_end' and status=='failed':row['outcome']='Ошибка выполнения'


def append_operation(state,key,row):
    rows=state.setdefault('operations',[])
    rows.append((key,row))
    if len(rows)>HISTORY_LIMIT:del rows[:-HISTORY_LIMIT]


def operation(state, event, stamp, call='', action=None, label=None, payload=None, dispatch=None):
    """Track only short technical labels. Never retain arguments or output.

    Two representations of the same call may arrive, and parallel calls may
    finish in reverse order. Only pair explicit IDs within one turn.
    """
    rows=state.setdefault('operations',[])
    key=(state.get('own_turn') or state.get('began'),call) if call else None
    p=payload or {}
    if action=='plan' and state.get('step'):label=hint('План',state['step'])
    if event in STARTS or event in FINISHES or dispatch:
        index=next((i for i in range(len(rows)-1,-1,-1) if rows[i][0]==key),None) if key else None
        if index is not None:
            row=rows[index][1].copy()
        else:
            row=dict(stamp=stamp,kind='call' if event in STARTS else 'result',
                     label=label or fallback_label(event,action,p))
        patch=patch_summary(p) if event.startswith('patch_apply') or tool_name(p.get('name'))=='apply_patch' else None
        if patch:row.update(patch)
        elif label and 'added' not in row and (' · ' in label or ' · ' not in row['label']):row['label']=label
        if dispatch:
            row['dispatch']={**row.get('dispatch',{}),**dispatch}
            if row['dispatch'].get('text'):
                row['dispatch'].pop('encrypted',None)
                row['dispatch'].pop('hidden',None)
            elif row['dispatch'].get('hidden'):
                row['dispatch'].pop('encrypted',None)
            row['label']='Сообщение'
        if event in FINISHES or (dispatch and dispatch.get('status') in ('sent','failed')):
            if row['kind']=='call' and stamp>=row['stamp'] and ('end' not in row or event not in REPLIES):
                row.update(end=stamp,reply=event in REPLIES)
            result_details(row,event,p)
        if index is not None:
            rows[index]=(key,row)
            return
    else:
        text={'done':'Шаг завершён','stopped':'Шаг прерван'}.get(action) or EVENT_LABELS.get(event)
        if not text:return
        row=dict(stamp=stamp,label=label or text,kind='event')
        key=None
    append_operation(state,key,row)


def current(state,now):
    result={}
    if state.get('step'):result['step']=state['step']
    if 'progress' in state:
        stamp,text=state['progress']
        if 0<=now-stamp<AGE:result.update(progress=text,progressAt=stamp)
    if 'activity' in state:
        _,stamp,label,finished=state['activity']
        if 0<=now-stamp<AGE:
            result.update(activity=label,previous=finished or state['action'] in ('result','work','message'))
    return result
