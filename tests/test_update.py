"""Local Git origin, isolated server, no Internet or real Codex profile."""
import json
import os
from pathlib import Path
import shutil
import shlex
import signal
import socket
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import updater


class Updates(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name).resolve()
        self.origin = self.base/'upstream'
        self.root = self.base/'office'
        self.origin.mkdir()
        self.git(self.origin, 'init', '-q', '-b', 'main')
        for path in [*ROOT.glob('*.py'), ROOT/'requirements.txt', ROOT/'.gitignore']:
            shutil.copyfile(path, self.origin/path.name)
        shutil.copytree(ROOT/'web', self.origin/'web')
        self.initial = self.commit('initial')
        self.git(self.base, 'clone', '-q', str(self.origin), str(self.root))

    def git(self, root, *args):
        return subprocess.check_output(['git', '-c', 'user.name=Test', '-c', 'user.email=test@example.org',
                                        *args], cwd=root, text=True).strip()

    def commit(self, msg):
        self.git(self.origin, 'add', '.')
        self.git(self.origin, 'commit', '-qm', msg)
        return self.git(self.origin, 'rev-parse', 'HEAD')

    def test_safety(self):
        root, remote = self.root, str(self.origin)
        self.assertIsNone(updater.configure(root, []))
        with self.assertRaises(SystemExit):
            updater.configure(root, ['--auto-update'])
        self.assertIsNone(updater.candidate(root, remote, self.initial))
        (self.origin/'server.py').write_text('syntax error !')
        new = self.commit('broken')
        self.assertEqual(updater.candidate(root, remote, self.initial), new)
        with self.assertRaises(SyntaxError):
            updater.preflight(root, new, lambda stage: sys.executable)
        self.assertEqual(self.git(root, 'rev-parse', 'HEAD'), self.initial)
        local = root/'server.py'
        local.write_text('work in progress')
        with self.assertRaisesRegex(updater.Skip, 'локальные изменения'):
            updater.apply_update(root, remote, self.initial, new)
        self.assertEqual(local.read_text(), 'work in progress')
        with self.assertRaises(updater.Skip):
            updater.candidate(root, 'other', self.initial)
        self.git(root, 'restore', 'server.py')
        self.git(root, 'switch', '-qc', 'feature')
        with self.assertRaisesRegex(updater.Skip, 'main'):
            updater.candidate(root, remote, self.initial)
        self.git(root, 'switch', '-q', 'main')
        self.git(root, 'commit', '--allow-empty', '-qm', 'diverge')
        head = self.git(root, 'rev-parse', 'HEAD')
        with self.assertRaisesRegex(updater.Skip, 'main'):
            updater.candidate(root, remote, head)

    def test_update_and_restart(self):
        # Only the fetch transport is redirected to the disposable test repository.
        root = self.root
        self.git(root, 'remote', 'set-url', 'origin', 'https://github.com/demo-user/AgentOffice.git')
        url = updater.configure(root, ['--auto-update'])
        self.assertEqual(updater.configure(root, []), url)
        self.assertIsNone(updater.configure(root, ['--no-auto-update']))
        self.assertIsNone(updater.configure(root, []))
        bindir = self.base/'bin'
        bindir.mkdir()
        shim = bindir/'git'
        shim.write_text('''#!/bin/sh
if [ "$3" = fetch ]; then
  exec "$REAL_GIT" -c "url.$TEST_ORIGIN.insteadOf=https://github.com/demo-user/AgentOffice.git" "$@"
fi
exec "$REAL_GIT" "$@"
''')
        shim.chmod(0o700)
        env = root/'.venv'
        (env/'bin').mkdir(parents=True)
        interpreter = env/'bin/python'
        interpreter.write_text('#!/bin/sh\nexec '+shlex.quote(sys.executable)+' "$@"\n')
        interpreter.chmod(0o700)
        shutil.copyfile(root/'requirements.txt', env/'installed.txt')
        with socket.socket() as sock:
            sock.bind(('127.0.0.1', 0))
            port = sock.getsockname()[1]
        host = f'http://127.0.0.1:{port}'
        options = dict(os.environ, HOME=str(self.base), OFFICE_DATA=str(self.base/'state'),
                       CODEX_HOME=str(self.base/'codex'), OFFICE_ORIGIN=host, PORT=str(port),
                       REAL_GIT=shutil.which('git'), TEST_ORIGIN=str(self.origin),
                       PATH=str(bindir)+os.pathsep+os.environ['PATH'])
        (self.origin/'web/index.html').write_text('<html>second release</html>')
        new = self.commit('second')
        log = self.base/'test.log'
        with log.open('wb') as out:
            server = subprocess.Popen([sys.executable, 'start.py', '--auto-update', '--headless'],
                env=options, cwd=root, stdout=out, stderr=out, start_new_session=True)
        try:
            opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
            def wait_for(sha):
                deadline = time.monotonic()+18
                while time.monotonic() < deadline and server.poll() is None:
                    try:
                        with opener.open(host+'/', timeout=1) as r:
                            if r.headers.get('X-Office-Build') == sha:
                                return r.read()
                    except (OSError, EOFError):
                        pass
                    time.sleep(.12)
                self.fail(log.read_text())
            self.assertIn(b'Agent Office', wait_for(self.initial))
            iv = log.read_text().split('#invite=')[1].splitlines()[0]
            req = urllib.request.Request(host+'/api/login', json.dumps(dict(
                invite=iv, name='owner', password='isolated-password')).encode(),
                {'Origin':host, 'Content-Type':'application/json', 'X-Office':'1'})
            with opener.open(req, timeout=4) as r:
                cookie = r.headers['Set-Cookie'].split(';')[0]
            self.assertIn(b'second release', wait_for(new))
            self.assertEqual(self.git(root,'rev-parse','HEAD'),new)
            req = urllib.request.Request(host+'/api/me',headers={'Cookie':cookie})
            with opener.open(req, timeout=3) as r:
                profile = json.load(r)
            self.assertEqual(profile['name'], 'owner')
            self.assertEqual(profile['build'],new)
            self.assertIn('включено',profile['updates'])
            self.assertEqual(log.read_text().count('#invite='),1)
        finally:
            if server.poll() is None:
                server.terminate()
            try:
                server.wait(timeout=8)
            except subprocess.TimeoutExpired:
                os.killpg(server.pid,signal.SIGKILL)
                server.wait()
                self.fail('supervisor did not exit')


if __name__ == '__main__':
    unittest.main()
