"""On-demand local pair transcripts. Never put message bodies into a snapshot."""
from bisect import bisect_left
import hashlib
import json
import os
import re
import stat
import time

import observe
import opencode_adapter
import sessions
import task_details


def indexes(scanner, projects):
    """Group allowed files in one pass, keeping aliases local to each project."""
    sources = {pid: (scanner.home / 'sessions', {}, {}, dict(scanner.oc_chats.get(pid, {}))) for pid in projects}
    for pid,(_,_,_,chats) in sources.items():
        for key,(edge,rows) in getattr(scanner,'claude_chats',{}).get(pid,{}).items():
            chats[key]=(None,rows,edge)
    for path, (_, _, state) in scanner.cache.items():
        if not state or state['pid'] not in sources:
            continue
        _, files, aliases, _ = sources[state['pid']]
        actor = state['actor'] or state['session']
        files.setdefault(actor, []).append(path)
        for alias in state.get('aliases', []):
            aliases.setdefault((state['session'], alias), set()).add(actor)
        if not state['actor']:
            aliases.setdefault((state['session'], observe.anon('/root')), set()).add(actor)
    return sources


def index(scanner, project):
    return indexes(scanner, [project])[project]


# Chat is local and multiline. Keep the stricter task-card policy elsewhere.
# In Russian even "включил" contains "ключ". Exempt common verbs only.
_ORDINARY = re.compile(r'(?i)\b(?:в|вы|под|от|пере|ис|за|при)ключ(?:и\w*|а\w*|ен\w*|ён\w*)\b')
_CREDENTIAL = re.compile(
    r'(?i)secret|token|password|passwd|bearer|api[ _-]?key|парол|ключ|cookie|credential|'
    r'authorization|private key|секрет|токен|\.env\b|\b(?:pwd|pass|auth|pin)\s*[:=]')
_REFERENCE = re.compile(r"""(?i)\b(?:https?|ssh|ftp)://[^\s<>"'\x60]+|(?<![^\s<>"'\x60])[^\s<>"'\x60]*@[^\s<>"'\x60]+""")
_PATH = re.compile(r"""(?<![\w.~+-])(?:[A-Za-z]:)?[\w.~+-]*(?:[/\\]+[\w.~+-]*)+(?::\d+){0,2}""")
_OPAQUE = re.compile(r'(?<!\S)\S*(?:[A-Za-z0-9_-]{24,}|\d{10,})\S*')
_FENCE = re.compile(r'^\s*(\x60{3,}|~{3,})')
_MARK = '[…]'


def _path_label(match):
    path = match[0].rstrip('.')
    name = task_details.files([re.sub(r'(:\d+){1,2}$', '', path)])
    return (name or _MARK) + match[0][len(path):]


def clean(value):
    value = task_details.message_text(value)
    lines, hidden, fence, pem, continuation = [], False, '', False, False
    for raw in value.split('\n'):
        line = raw.strip()
        if not line:
            continue
        if pem or line.startswith('-----BEGIN '):
            pem = not line.startswith('-----END ')
            hidden = True
            continue
        if fence:
            if line.startswith(fence) and not line.strip(fence[0]):
                fence = ''
            continue
        marker = _FENCE.match(line)
        if marker:
            fence = marker[1]
            hidden = True
            continue
        if continuation or raw.startswith(('    ', '\t')) or line.startswith('>'):
            continuation = False
            hidden = True
            continue
        # Mask references before testing prose. Never expose a URL query or home directory.
        line = _REFERENCE.sub(_MARK, line).replace(chr(96), '')
        line = line.replace(' -> ', ' → ').replace(' => ', ' ⇒ ')
        probe = _ORDINARY.sub(' ', line)
        if _CREDENTIAL.search(probe) or re.search(r'[=$<>\x00-\x1f]', line):
            continuation = line.lower().endswith((':', '=', chr(92), 'bearer'))
            hidden = True
            continue
        line = _OPAQUE.sub(_MARK, line)
        line = _PATH.sub(_path_label, line)
        if task_details.PRIVATE.search(_ORDINARY.sub(' ', line)):
            hidden = True
            continue
        if _MARK in line:
            hidden = True
            if not re.search(r'\w', line):
                continue
        lines.append(line)
    return '\n'.join(lines), hidden


def message_body(value):
    value = task_details.message_text(value)
    if task_details.encrypted_message(value):
        return dict(text='', hidden=False, encrypted=True)
    text, hidden = clean(value)
    return dict(text=text, hidden=hidden)


_EVENT_MARKERS = (b'function_call', b'custom_tool_call', b'collab_', b'item_started', b'item_completed',
                  b'task_started', b'turn_started', b'commentary', *(name.encode() for name in sessions.END))


def events(fp, size):
    while fp.tell() < size:
        raw = fp.readline(min(sessions.MAX_FILE, size - fp.tell()))
        if not raw.endswith(b'\n'):
            while raw and not raw.endswith(b'\n'):
                raw = fp.readline(min(sessions.MAX_FILE, size - fp.tell()))
            continue
        if not any(k in raw for k in _EVENT_MARKERS):
            continue
        try:
            rec = sessions.obj(json.loads(raw))
            stamp = sessions.when(rec.get('timestamp'))
        except (ValueError, RecursionError, OverflowError):
            continue
        if rec.get('type') in ('response_item', 'event_msg') and 0 < stamp <= time.time()+30:
            yield stamp, rec['type'], sessions.obj(rec.get('payload'))


def public_comment(state, source, p, stamp):
    """Only completed public commentary from the current turn, as in operation history."""
    event = p.get('type')
    if source == 'event_msg' and event == 'item_completed':
        note = sessions.obj(p.get('item'))
        if sessions.token(note.get('type')) != 'agentmessage':
            return
    elif source == 'event_msg' and event == 'agent_message':
        note = p
    elif source == 'response_item' and event == 'message' and p.get('role') == 'assistant':
        note = p
    else:
        return
    ref = p.get('turn_id') or sessions.obj(p.get('internal_chat_message_metadata_passthrough')).get('turn_id')
    if note.get('phase') != 'commentary' or (ref and observe.anon(ref) != state['own_turn']):
        return
    entry = task_details.record_comment(state, note, stamp, observe.anon(note.get('id')))
    if entry:
        return clean(entry['label'])[0]


def messages(fp, size, meta, actor, peer, aliases, files, mission=None):
    pending, rows = {}, {}
    state = dict(meta)
    turn, task, comments = '', None, {}
    mission_turns = set()
    for stamp, source, p in events(fp, size):
        event = p.get('type')
        if not isinstance(event, str):
            continue
        if source == 'event_msg' and event in ('task_started', 'turn_started'):
            turn = observe.anon(p.get('turn_id')) or stamp
            task = (meta['session'], observe.anon(p.get('root_turn_id')) or turn)
            if mission and task == mission:
                mission_turns.update((turn, mission[1]))
            comments = dict(own_turn=turn)
            pending.clear()
            state.pop('calls', None)
            continue
        if source == 'event_msg' and event in sessions.END:
            if not p.get('turn_id') or observe.anon(p['turn_id']) == turn:
                task = None
            continue
        if mission:
            # A delayed record can name an older turn even inside a newer one.
            explicit = observe.anon(p.get('turn_id') or p.get('turnId'))
            root = observe.anon(p.get('root_turn_id'))
            if any(p.get(k) and not observe.anon(p[k]) for k in ('turn_id','turnId','root_turn_id')):
                continue
            if root and root != mission[1]:
                continue
            if explicit or root:
                if (explicit or root) not in mission_turns:
                    continue
            elif task != mission:
                continue
        if task and (text := public_comment(comments, source, p, stamp)):
            rows[('commentary', len(rows))] = dict(sender=actor, stamp=stamp, kind='commentary', text=text, _task=task)
            continue
        item = sessions.obj(p.get('item'))
        call = sessions.call_id(p)
        scope = mission or task
        record_turn = mission[1] if mission else turn
        key = (record_turn, call) if call else (record_turn, stamp, len(rows))
        args = sessions.parse_object(p.get('arguments') or p.get('input'))
        tool = sessions.token(task_details.tool_name(p.get('name')) or item.get('tool'))
        if event in ('function_call', 'custom_tool_call') and tool not in sessions.AGENT_TOOLS:
            continue
        if event in ('item_started','item_completed') and sessions.token(item.get('type')) != 'collabagenttoolcall':
            continue
        if event in ('function_call_output','custom_tool_call_output') and call not in state.get('calls',{}):
            continue
        dispatch = {}
        # Reuse the live parser for sender checks, explicit targets and delivery receipts.
        action = sessions.exchange(state, p, event, stamp, dispatch)
        if tool == 'spawnagent' and call and event in ('function_call','custom_tool_call'):
            pending[call] = message_body(args.get('message') or args.get('items'))
        if action in ('delegate', 'result') and state.get('links'):
            link = state['links'][-1]
            if link['stamp']==stamp and link['kind']=='delegate' and link['receiver']==peer:
                body = pending.pop(call, None)
                prompt = item.get('prompt') if event == 'item_completed' else (
                    p.get('prompt') if event == 'collab_agent_spawn_end' else None)
                if not body or (body.get('encrypted') and prompt):
                    body = message_body(prompt)
                rows[key] = dict(sender=actor, stamp=stamp, status='sent', kind='delegate', _task=scope, **body)
        if not dispatch:
            continue
        targets = dispatch.get('targets', [])
        if targets and not any(ref == peer or (ref not in files and aliases.get((meta['session'], ref)) == {peer})
                               for ref in targets):
            continue
        if not targets and key not in rows:
            continue
        row = rows.setdefault(key, dict(sender=actor, stamp=stamp, text='', hidden=False, kind='message', _task=scope))
        value = (args.get('message') or args.get('items')) if event in ('function_call','custom_tool_call') else (
            item.get('message') or item.get('prompt') if event in ('item_started','item_completed')
            else p.get('message') or p.get('prompt') if event.startswith('collab_agent_interaction_') else None)
        if value and not row['text'] and not row['hidden']:
            body = message_body(value)
            if body['text'] or body['hidden']:
                row.pop('encrypted', None)
            row.update(body)
        if dispatch['status'] != 'pending' or 'status' not in row:
            row['status'] = dispatch['status']
    if mission:
        return [dict(row, _call=key[1] if len(key)==2 else '')
                for key,row in rows.items() if row['_task']==mission and row.get('status')=='sent']
    return rows.values()


def with_context(rows):
    """Keep public updates near encrypted sends, never treat them as replies."""
    rows.sort(key=lambda row: row['stamp'])
    times = {}
    for row in rows:
        if row.get('encrypted') and row['_task']:
            times.setdefault(row['_task'], []).append(row['stamp'])
    for row in rows:
        task = row.pop('_task')
        if row['kind'] == 'commentary':
            stamps = times.get(task, ())
            i = bisect_left(stamps, row['stamp'] - task_details.AGE)
            if i == len(stamps) or stamps[i] > row['stamp'] + task_details.AGE:
                continue
        yield row


def open_log(path, flags):
    """Open the file itself, never a symlink target. The caller also checks file identity."""
    if os.name != 'nt':
        return os.open(path, flags | os.O_NOFOLLOW)
    import ctypes
    from ctypes import wintypes
    import msvcrt

    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    create = kernel.CreateFileW
    create.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, ctypes.c_void_p,
                       wintypes.DWORD, wintypes.DWORD, wintypes.HANDLE]
    create.restype = wintypes.HANDLE
    # GENERIC_READ, share read/write/delete with Codex, OPEN_EXISTING,
    # FILE_FLAG_OPEN_REPARSE_POINT. Transfer handle ownership to the file descriptor.
    handle = create(path, 0x80000000, 7, None, 3, 0x00200000, None)
    if handle == wintypes.HANDLE(-1).value:
        raise ctypes.WinError(ctypes.get_last_error())
    try:
        return msvcrt.open_osfhandle(handle, os.O_RDONLY | os.O_BINARY)
    except OSError:
        kernel.CloseHandle(wintypes.HANDLE(handle))
        raise


def read_opencode(parent, child, roots, project, version):
    rows = opencode_adapter.chat_rows(parent, child, roots, project, message_body)
    if rows is None:
        return dict(rows=[], partial=True)
    rows.sort(key=lambda row: row['stamp'])
    mark = hashlib.sha256(json.dumps(rows, sort_keys=True).encode()).hexdigest()
    if version == mark:
        return dict(unchanged=True)
    return dict(rows=rows, partial=False, version=mark)


def read(source, roots, project, a, b, version='', mission=None):
    root, files, aliases, chats = source
    for key in (a, b):
        if key in chats:
            parent, child, edge = chats[key]
            if {a, b} == {edge['sender'], edge['receiver']}:
                if parent is None:
                    # Claude rows contain only locally filtered assignments, never tool output.
                    rows=[r for r in child if time.time()-r['stamp']<sessions.HISTORY]
                    mark=hashlib.sha256(json.dumps(rows,sort_keys=True).encode()).hexdigest()
                    if version==mark:return dict(unchanged=True)
                    return dict(rows=rows,partial=True,version=mark)
                return read_opencode(parent, child, roots, project, version)
    if a == b or a not in files or b not in files or root.is_symlink():
        return dict(rows=[], partial=True)
    inputs, result, partial = [], [], False
    for actor, peer in ((a,b),(b,a)):
        for path in files[actor]:
            try:
                if path.is_symlink() or not path.resolve().is_relative_to(root.resolve()):
                    raise ValueError()
                st = path.stat()
                if not stat.S_ISREG(st.st_mode):
                    raise ValueError()
                inputs.append((actor, peer, path, (st.st_dev, st.st_ino), st.st_size, st.st_mtime_ns))
            except (OSError, ValueError, RuntimeError):
                partial = True
    mark = hashlib.sha256(repr(('chat-v3', inputs, aliases, partial)).encode()).hexdigest()
    if version == mark and not partial:
        return dict(unchanged=True)
    for actor, peer, path, identity, size, _ in inputs:
        try:
            with open(path, 'rb', opener=open_log) as fp:
                opened = os.fstat(fp.fileno())
                if (opened.st_dev, opened.st_ino) != identity or not stat.S_ISREG(opened.st_mode):
                    raise ValueError()
                meta = sessions.header(fp)
                if (meta.get('actor') or meta.get('session')) != actor or sessions.project_for(meta['cwd'], roots) != project:
                    raise ValueError()
                result.extend(messages(fp, size, meta, actor, peer, aliases, files, mission))
        except (OSError, ValueError, TypeError, RecursionError, KeyError, OverflowError):
            partial = True
    if mission:return dict(rows=result, partial=partial)
    return dict(rows=list(with_context(result)), partial=partial, version='' if partial else mark)
