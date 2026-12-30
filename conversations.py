"""On-demand local pair transcripts. Never put message bodies into a snapshot."""
import hashlib
import json
import os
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


def clean(value):
    # Apply the same exclusions as task hints, but keep successive safe lines
    # instead of reducing a message to three sentences.
    if isinstance(value, list):
        value = '\n'.join(x['text'] for x in value if isinstance(x, dict)
                          and x.get('type') in ('text', 'input_text', 'Text') and isinstance(x.get('text'), str))
    if not isinstance(value, str):
        return '', False
    lines = []
    for line in value.splitlines():
        if not line.strip():
            continue
        if task_details.PRIVATE.search(line) or line.lstrip().startswith(('~~~', '```', '>')) or line.startswith('    '):
            return '\n'.join(lines), True
        safe = task_details.public_line(line, 1200)
        if not safe:
            return '\n'.join(lines), True
        lines.append(safe + ('.' if line.rstrip().endswith('.') else ''))
    return '\n'.join(lines), False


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
    mark = hashlib.sha256(repr((inputs, aliases, partial)).encode()).hexdigest()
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
