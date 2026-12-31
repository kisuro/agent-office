"""On-demand local pair transcripts. Never put message bodies into a snapshot."""
import hashlib
import json
import os
import re
import stat
import time

import observe
import sessions
import task_details


def index(scanner, project):
    """Reuse the collector's allowlist, without retaining its mutable state."""
    files, aliases = {}, {}
    for path, (_, _, state) in scanner.cache.items():
        if not state or state['pid'] != project:
            continue
        actor = state['actor'] or state['session']
        files.setdefault(actor, []).append(path)
        for alias in state.get('aliases', []):
            aliases.setdefault((state['session'], alias), set()).add(actor)
        if not state['actor']:
            aliases.setdefault((state['session'], observe.anon('/root')), set()).add(actor)
    return scanner.home / 'sessions', files, aliases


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
    if isinstance(value, list):
        value = '\n'.join(x['text'] for x in value if isinstance(x, dict)
                          and x.get('type') in ('text', 'input_text', 'Text') and isinstance(x.get('text'), str))
    if not isinstance(value, str):
        return '', False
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


def events(fp, size):
    while fp.tell() < size:
        raw = fp.readline(min(sessions.MAX_FILE, size - fp.tell()))
        if not raw.endswith(b'\n'):
            while raw and not raw.endswith(b'\n'):
                raw = fp.readline(min(sessions.MAX_FILE, size - fp.tell()))
            continue
        if not any(k in raw for k in (b'function_call', b'custom_tool_call', b'collab_', b'item_started',
                                      b'item_completed', b'task_started', b'turn_started')):
            continue
        try:
            rec = sessions.obj(json.loads(raw))
            stamp = sessions.when(rec.get('timestamp'))
        except (ValueError, RecursionError, OverflowError):
            continue
        if rec.get('type') in ('response_item', 'event_msg') and 0 < stamp <= time.time()+30:
            yield stamp, sessions.obj(rec.get('payload'))


def messages(fp, size, meta, actor, peer, aliases, files):
    pending, rows = {}, {}
    state = dict(meta)
    turn = ''
    for stamp, p in events(fp, size):
        event = p.get('type')
        if not isinstance(event, str):
            continue
        if event in ('task_started', 'turn_started'):
            turn = observe.anon(p.get('turn_id')) or stamp
            pending.clear()
            state.pop('calls', None)
            continue
        item = sessions.obj(p.get('item'))
        call = sessions.call_id(p)
        key = (turn, call) if call else (turn, stamp, len(rows))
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
            pending[call] = clean(args.get('message') or args.get('items'))
        if action in ('delegate', 'result') and state.get('links'):
            link = state['links'][-1]
            if link['stamp']==stamp and link['kind']=='delegate' and link['receiver']==peer:
                body, hidden = pending.pop(call, None) or clean(item.get('prompt') or p.get('prompt'))
                rows[key] = dict(sender=actor, stamp=stamp, text=body, hidden=hidden, status='sent', kind='delegate')
        if not dispatch:
            continue
        targets = dispatch.get('targets', [])
        if targets and not any(ref == peer or (ref not in files and aliases.get((meta['session'], ref)) == {peer})
                               for ref in targets):
            continue
        if not targets and key not in rows:
            continue
        row = rows.setdefault(key, dict(sender=actor, stamp=stamp, text='', hidden=False, kind='message'))
        value = (args.get('message') or args.get('items')) if event in ('function_call','custom_tool_call') else (
            item.get('message') or item.get('prompt') if event in ('item_started','item_completed')
            else p.get('message') or p.get('prompt') if event.startswith('collab_agent_interaction_') else None)
        if value and not row['text'] and not row['hidden']:
            row['text'], row['hidden'] = clean(value)
        if dispatch['status'] != 'pending' or 'status' not in row:
            row['status'] = dispatch['status']
    return rows.values()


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


def read(source, roots, project, a, b, version=''):
    root, files, aliases = source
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
    mark = hashlib.sha256(repr(('chat-v2', inputs, aliases, partial)).encode()).hexdigest()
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
                result.extend(messages(fp, size, meta, actor, peer, aliases, files))
        except (OSError, ValueError, TypeError, RecursionError, KeyError, OverflowError):
            partial = True
    return dict(rows=sorted(result, key=lambda x:x['stamp']), partial=partial, version='' if partial else mark)
