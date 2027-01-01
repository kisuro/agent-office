"""One bounded, memory-only detector per local participant and own turn."""
from dataclasses import dataclass
import hashlib
import json
import math
import re
import shlex

WINDOW = 900
LIMIT = 512
MAX_SIZE = 262144
WAITS = {'wait', 'wait_agent', 'write_stdin', 'request_user_input', 'question',
         'sleep', 'wait_for_agents', 'wait_for_completion', 'poll', 'check_status'}
SHELL = {'shell', 'shell_command', 'exec_command', 'bash', 'command', 'commandexecution'}
EDIT = {'apply_patch', 'patch', 'edit', 'write', 'write_file', 'edit_file', 'multiedit'}


def _digest(value):
    data = json.dumps(value, sort_keys=True, allow_nan=False, separators=(',', ':'))
    if len(data) > MAX_SIZE:
        raise ValueError('oversized operation')
    return hashlib.sha256(data.encode()).digest()


def _time(value):
    return type(value) in (float, int) and 0 <= value < 10**12 and math.isfinite(value)


def _path(args):
    changes = args.get('changes')
    if isinstance(changes, dict) and len(changes) == 1:
        return next(iter(changes))
    if isinstance(changes, list) and len(changes) == 1 and isinstance(changes[0], dict):
        return changes[0].get('path')
    patch = args.get('patch') or args.get('input') or args.get('patchText')
    if isinstance(patch, str):
        paths = re.findall(r'^\*\*\* (?:Update|Add|Delete) File: (.+)$', patch, re.M)
        return paths[0] if len(paths) == 1 else None
    return args.get('filePath') or args.get('file_path') or args.get('path')


def _command(command):
    if isinstance(command, str) and len(command) <= 8192:
        parts = shlex.split(command)
    elif isinstance(command, list) and len(command) <= 300 and all(isinstance(s, str) and len(s) <= 8192 for s in command):
        parts = command
    else:
        return None, None
    if not parts or not parts[0]:
        return None, None
    exe = parts[0].replace('\\', '/').rsplit('/', 1)[-1].lower().removesuffix('.exe')
    if isinstance(command, list) and exe in ('sh', 'bash', 'zsh') and len(parts) == 3 and parts[1] in ('-c', '-lc'):
        return _command(parts[2])
    if exe in WAITS or parts[:3] in (['gh', 'run', 'watch'], ['gh', 'run', 'view'],
                                    ['gh', 'pr', 'checks']) or parts[:2] == ['kubectl', 'wait']:
        return None, None
    if exe in ('cat', 'sed', 'head', 'tail', 'less', 'type', 'get-content'):
        return 'read', parts[-1] if len(parts) > 1 else None
    if exe in ('grep', 'rg', 'ag', 'find', 'git-grep', 'select-string') or parts[:2] == ['git', 'grep']:
        return 'search', None
    return 'command', None


def _action(name, args, cwd):
    if not isinstance(name, str) or not name.strip() or len(name) > 512:
        return
    tool = name.lower().split('.')[-1].split('__')[-1]
    if tool in WAITS:
        return
    if isinstance(args, str) and len(args) <= MAX_SIZE:
        args = {'patch': args} if args.startswith('*** Begin Patch') else json.loads(args)
    if not isinstance(args, dict):
        return
    directory = args.get('workdir') or args.get('cwd') or cwd
    path = None
    if tool in SHELL:
        cmd = args.get('cmd') or args.get('command')
        kind, path = _command(cmd)
        if not kind:
            return
        key = _digest([name, directory, cmd, args.get('shell'), args.get('env')])
    elif tool in EDIT:
        kind = 'edit'
        path = _path(args)
        if not isinstance(path, str) or not path:
            return
        key = _digest([directory, path])
    else:
        kind = 'tool'
        if tool in ('read', 'read_file', 'readfile'):
            kind = 'read'
            path = _path(args)
            if not isinstance(path, str) or not path:
                return
        elif tool in ('grep', 'glob', 'search', 'web_search', 'web_search_call', 'websearch', 'search_code'):
            if not any(isinstance(args.get(k), str) and args[k].strip() for k in ('query', 'q', 'pattern', 'regex', 'search')):
                return
            kind = 'search'
        key = _digest([name, directory, args])
    return kind, key, _digest([directory, path]) if path else None


# Only strip the execution envelope. Do not search arbitrary stdout for exit codes.
_HEADER = re.compile(r'\A(?:Chunk ID: [\w-]+\r?\n)?(?:Wall time: [\d.]+ seconds\r?\n)?'
                     r'Process exited with code (-?\d{1,3})\r?\n'
                     r'(?:Wall time: [\d.]+ seconds\r?\n)?(?:Original token count: \d+\r?\n)?'
                     r'Output:\r?\n')
_RUNNING = re.compile(r'\A(?:Chunk ID: [\w-]+\r?\n)?(?:Wall time: [\d.]+ seconds\r?\n)?'
                      r'Process running with session ID ')
_DIAGNOSTIC = re.compile(r'^(?:FAILED \S+::\S+ - )?'
                         r'(?:[\w.]+(?:Error|Exception)|error\[\w+\]):[ \t]*(.+)$', re.M)
# A failed tool often supplies a wrapper ("Command failed with exit code 1")
# in its error field instead of a diagnostic. Require positive evidence in
# that field too. Unknown formats still contribute to the yellow count.
_CAUSE = re.compile(r'^(?:error: *)?(?:bad input|invalid (?:argument|input|parameter)|'
                    r'permission denied|no such file or directory|connection refused|'
                    r'file not found|module not found|syntax error)\b', re.I | re.M)
# Ignore the entire status line, including quoted command arguments and
# exception names. A separate diagnostic line can still confirm the cause.
_STATUS = re.compile(r'\b(?:exit(?:ed|ing)?|return(?:ed)?|status|rc|non[- ]?zero|'
                     r'failed|code)(?![a-z])|(?:exit|return)[_-]?(?:code|status)|'
                     r'calledprocesserror', re.I)


def _diagnostic(text):
    if not isinstance(text, str) or len(text) > MAX_SIZE or 'tokens truncated' in text:
        return False
    for line in text.splitlines():
        if _STATUS.search(line.removeprefix('FAILED ')):
            continue
        if _CAUSE.match(line):
            return True
        match = _DIAGNOSTIC.match(line)
        if match:
            words = re.findall(r'[^\W\d_]+', match[1].lower())
            generic = {'command', 'process', 'tool', 'error', 'failure', 'execution'}
            if any(word not in generic for word in words) or '!=' in match[1]:
                return True
    return False


def _outcome(result, success, error, truncated):
    if type(success) is not bool:
        success = None
    if isinstance(result, str) and success is None:
        if len(result) > MAX_SIZE:
            truncated = True
        elif _RUNNING.match(result):
            return
        elif match := _HEADER.match(result):
            success = int(match[1]) == 0
            result = result[match.end():]
        elif result.startswith('{'):
            try:
                obj = json.loads(result)
            except ValueError:
                obj = None
            if isinstance(obj, dict) and isinstance(obj.get('metadata'), dict):
                result = obj
    if isinstance(result, dict) and success is None:
        meta = result.get('metadata')
        if isinstance(meta, dict) and type(meta.get('exit_code')) is int:
            success = meta['exit_code'] == 0
            truncated = truncated or meta.get('truncated')
            result = result.get('output')
    if isinstance(result, str) and (len(result) > MAX_SIZE or 'tokens truncated' in result):
        truncated = True
    if truncated:
        return success, None, None
    # Compare the complete diagnostic, not just its type, first line or exit code.
    failure = None
    if error and success is not True:
        success = False
        message = error.get('message') if isinstance(error, dict) else error
        if _diagnostic(message):
            failure = _digest(error)
    if not failure and success is False and _diagnostic(result):
        # A test runner's elapsed time is not part of the failure.
        diagnostic = re.sub(r'(?m)^([= ]*\d+ failed(?:, \d+ \w+)*) in [0-9.]+s[ =]*$', r'\1', result.strip())
        failure = _digest(diagnostic)
    output = _digest(result) if result is not None and success is not False else None
    return success, failure, output


@dataclass
class _Call:
    start: float
    kind: str
    key: bytes
    path: bytes | None
    end: float | None = None
    authoritative: bool = False
    success: bool | None = None
    failure: bytes | None = None
    output: bytes | None = None


class Detector:
    def __init__(self):
        self._calls = {}
        self._paused = -1

    def pause(self, stamp):
        if _time(stamp):
            self._paused = max(self._paused, stamp)

    def begin(self, call, stamp, name, args, cwd=''):
        if not _time(stamp):
            return
        if not call or not isinstance(call, (str, tuple)):
            self.pause(stamp)
            return
        try:
            identity = _digest(call)
            if identity in self._calls:
                return
            action = _action(name, args, cwd)
        except (ValueError, TypeError, RecursionError):
            action = None
        if not action:
            self.pause(stamp)
            return
        self._calls[identity] = _Call(stamp, *action)
        if len(self._calls) > LIMIT:
            oldest = min(self._calls, key=lambda k: self._calls[k].start)
            del self._calls[oldest]

    def end(self, call, stamp, result=None, *, success=None, error=None, truncated=False, authoritative=False):
        if not _time(stamp):
            return
        try:
            op = self._calls.get(_digest(call))
            if not op or stamp < op.start:
                return
            # A native completion can refine a preliminary reply for this ID.
            if op.end is not None and (op.authoritative or not authoritative):
                return
            outcome = _outcome(result, success, error, truncated)
        except (ValueError, TypeError, RecursionError):
            self.pause(stamp)
            return
        if outcome is not None:
            op.authoritative = authoritative
            op.end = stamp
            op.success, op.failure, op.output = outcome

    def warning(self, now):
        if not _time(now):
            return
        self._calls = {k: v for k, v in self._calls.items() if v.start >= now - WINDOW}
        ordered = sorted((v for v in self._calls.values() if v.start <= now), key=lambda v: v.start)
        if not ordered:
            return
        latest = ordered[-1]
        if latest.end is None or latest.end > now or latest.end <= self._paused or latest.kind == 'edit':
            return
        # Only the current scenario can be visible. Replaying a bounded window
        # makes duplicate scans and late arrivals independent of delivery order.
        if latest.kind == 'command' and latest.success is True:
            return
        attempts = []
        edit = None
        busy_until = -1
        failure = output = None
        previous = None
        for op in ordered:
            if op.end is None or op.end > now:
                edit = None
                continue
            overlap = op.start < busy_until
            busy_until = max(busy_until, op.end)
            if op.kind == 'edit':
                edit = op if op.success is True and not overlap else None
                if op.success is True and latest.path == op.path:
                    attempts.clear()
                    failure = output = previous = None
                continue
            patch = edit if op.kind == 'command' else None
            edit = None
            if op.key != latest.key:
                continue
            if ((op.kind == 'command' and op.success is True)
                    or (op.success is not None and previous is not None and previous != op.success)
                    or (op.failure and failure and op.failure != failure)
                    or (op.output and output and op.output != output)):
                attempts.clear()
                failure = output = previous = None
            if overlap:
                if op is latest:
                    return
                continue
            if op.kind == 'command' and op.success is True:
                continue
            if op.success is not None:
                previous = op.success
            failure = op.failure or failure
            output = op.output or output
            attempts.append((op, patch))

        # Attribute each completed check to one edit target or one standalone
        # run, never to both. A different failure above resets both series.
        last_patch = attempts[-1][1]
        target = last_patch.path if last_patch else None
        starts = []
        streak = 0
        for op, patch in attempts:
            if (patch.path if patch else None) != target:
                if not op.failure:
                    streak = 0
                continue
            starts.append(patch.start if patch else op.start)
            streak = streak + 1 if op.failure else 0
        if len(starts) >= 3:
            return dict(level='red' if streak >= 5 else 'yellow',
                        kind='edit_check' if target else latest.kind,
                        attempts=len(starts), sameErrorCount=streak,
                        durationSeconds=int(latest.end - starts[0]),
                        startedAt=starts[0], lastAt=latest.end)
