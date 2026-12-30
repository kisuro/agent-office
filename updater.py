"""Opt-in supervisor for the local Agent Office clone. Standard library only."""
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import zipfile

INTERVAL = 60
ORIGIN = re.compile(r'(?:https://github\.com/|git@github\.com:|ssh://git@github\.com/)[A-Za-z0-9][A-Za-z0-9-]{0,38}/[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}(?:\.git)?/?', re.I)
OFF = 'Автообновление выключено.'
CURRENT = 'Автообновление включено · проверка main каждую минуту.'
DIRTY = 'Обновление на паузе. В папке AgentOffice есть локальные изменения.'
BRANCH = 'Обновление на паузе. Нужна ветка main без расхождений с GitHub.'
REMOTE = 'Обновление на паузе. Проверьте адрес origin и доступ к GitHub.'
FAILED = 'Новая версия не прошла проверку. Текущий офис продолжает работать.'


class Skip(Exception):
    """Only these public, constant messages are shown to the user."""


def launch(argv):
    # Windows execv does not quote arguments or keep the parent console attached.
    if os.name == 'nt':
        raise SystemExit(subprocess.call(argv))
    os.execv(argv[0], argv)


def git(root, *args, timeout=15):
    env = dict(os.environ, GIT_TERMINAL_PROMPT='0', GCM_INTERACTIVE='Never',
               GIT_SSH_COMMAND='ssh -o BatchMode=yes -o ConnectTimeout=10')
    env['GIT_ASKPASS'] = 'false' if os.name == 'nt' else '/usr/bin/false'
    result = subprocess.run(['git', '-c', 'core.hooksPath=/dev/null', *args], cwd=root,
                            stdin=subprocess.DEVNULL, capture_output=True, env=env, timeout=timeout)
    if result.returncode:
        raise Skip(REMOTE)
    return result.stdout.decode('utf-8', 'replace').strip()


def check_clone(root, expected):
    if not (root/'.git').is_dir() or git(root, 'remote', 'get-url', 'origin') != expected:
        raise Skip(REMOTE)
    if git(root, 'branch', '--show-current') != 'main':
        raise Skip(BRANCH)
    if git(root, 'status', '--porcelain', '--untracked-files=normal'):
        raise Skip(DIRTY)
    return git(root, 'rev-parse', 'HEAD')


def candidate(root, expected, running):
    if check_clone(root, expected) != running:
        raise Skip(BRANCH)
    git(root, 'fetch', '--quiet', '--no-tags', '--no-recurse-submodules', 'origin',
        'refs/heads/main:refs/remotes/origin/main', timeout=35)
    target = git(root, 'rev-parse', 'refs/remotes/origin/main')
    if target == running:
        return None
    if git(root, 'merge-base', running, target) != running:
        raise Skip(BRANCH)
    return target


def preflight(root, target, prepare):
    # Test the fetched tree without changing the files served by the active process.
    with tempfile.TemporaryDirectory(prefix='agent-office-check-') as tmp:
        folder = Path(tmp)
        stage = folder/'candidate'
        archive = folder/'code.zip'
        git(root, 'archive', '--format=zip', '-o', str(archive), target)
        with zipfile.ZipFile(archive) as snapshot:
            snapshot.extractall(stage)
        for name in ('start.py', 'updater.py', 'bridge.py', 'server.py', 'web/index.html',
                     'web/app.js', 'web/room.js', 'web/style.css', 'web/room.webp', 'web/people.webp'):
            if not (stage/name).is_file():
                raise Skip(FAILED)
        for path in stage.glob('*.py'):
            compile(path.read_bytes(), str(path), 'exec')
        node = shutil.which('node')
        if node:
            for script in ('web/app.js', 'web/room.js', 'web/chat.js'):
                subprocess.run([node, '--check', script], cwd=stage, check=True, timeout=15,
                               stdin=subprocess.DEVNULL, capture_output=True)
        py = prepare(stage)
        env = dict(os.environ, HOME=tmp, USERPROFILE=tmp, OFFICE_DATA=str(folder/'db'), CODEX_HOME=str(folder/'codex'))
        # No contact with Codex, production databases or a second HTTP listener.
        subprocess.run([py, '-c', 'import server, bridge, updater; assert server.app'],
                       cwd=stage, env=env, check=True, timeout=25,
                       stdin=subprocess.DEVNULL, capture_output=True)


def apply_update(root, expected, running, target):
    # Recheck after the network request and dependency installation. Never reset or stash.
    if check_clone(root, expected) != running or git(root, 'rev-parse', 'refs/remotes/origin/main') != target:
        raise Skip(BRANCH)
    git(root, 'merge', '--ff-only', '--no-overwrite-ignore', target)
    if git(root, 'rev-parse', 'HEAD') != target:
        raise Skip(BRANCH)


def configure(root, args):
    enable, disable = '--auto-update' in args, '--no-auto-update' in args
    if enable and disable:
        sys.exit('Выберите один режим автообновления.')
    if '--invite' in args or '--server-only' in args:
        return None
    pin = root/'.git'/'agent-office-origin'
    if disable:
        if pin.is_file():
            pin.unlink()
        print(OFF, flush=True)
        return None
    if not (enable or pin.is_file()):
        return None
    if not (root/'.git').is_dir():
        sys.exit('Для автообновления нужен отдельный клон AgentOffice из GitHub.')
    if enable:
        url = git(root, 'remote', 'get-url', 'origin')
        if not ORIGIN.fullmatch(url):
            sys.exit('Проверьте origin. Поддерживается клон github.com/OWNER/REPOSITORY через HTTPS или SSH.')
        if git(root, 'branch', '--show-current') != 'main':
            sys.exit(BRANCH)
        if pin.is_symlink():
            sys.exit(REMOTE)
        print('Автообновление будет запускать код из',url,'ветка main.',flush=True)
        pin.write_text(url, encoding='utf-8')
    expected = pin.read_text(encoding='utf-8').strip()
    if not ORIGIN.fullmatch(expected):
        sys.exit(REMOTE)
    return expected


def supervise(root, args, expected, prepare):
    running = git(root, 'rev-parse', 'HEAD')
    status = root/'.git'/'agent-office-status'
    last = None

    def report(message):
        nonlocal last
        if message != last:
            print('Agent Office ·', running[:8], '·', message, flush=True)
            last = message
        try:
            if not status.is_symlink():status.write_text(message, encoding='utf-8')
        except OSError:
            pass

    def stop(*_):
        raise SystemExit(0)

    report(CURRENT)
    py = prepare(root)
    signal.signal(signal.SIGTERM, stop)
    child = subprocess.Popen([py, str(root/'server.py'), *args],
                             env=dict(os.environ, OFFICE_BUILD=running))
    restart = False
    try:
        # Wait for the first local startup. A second launcher that cannot bind exits here.
        delay = 5
        while child.poll() is None:
            try:
                child.wait(timeout=delay)
                break
            except subprocess.TimeoutExpired:
                delay = INTERVAL
            try:
                target = candidate(root, expected, running)
                if not target:
                    report(CURRENT)
                    continue
                report('Проверяю новую версию ' + target[:8] + '…')
                preflight(root, target, prepare)
                if child.poll() is not None:
                    break
                apply_update(root, expected, running, target)
                restart = True
                break
            except Skip as exc:
                report(str(exc))
            except (OSError, ValueError, SyntaxError, subprocess.SubprocessError, zipfile.BadZipFile):
                report(FAILED)
    except KeyboardInterrupt:
        return 0
    finally:
        if child.poll() is None:
            child.terminate()
            try:
                child.wait(timeout=12)
            except subprocess.TimeoutExpired:
                child.kill()
                child.wait()
    if not restart:
        return child.returncode
    print('Agent Office · установлено обновление', target[:8], flush=True)
    # Reload the supervisor too. Do not reopen the browser or repeat the hook repair wizard.
    next_args = [arg for arg in args if arg not in ('--repair', '--auto-update', '--headless', '--private')]
    launch([sys.executable, str(root/'start.py'), '--headless', *next_args])
