"""Desktop smoke tests. All session data is synthetic."""
import json
import os
from pathlib import Path, PureWindowsPath
import subprocess
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

import observe
import sessions
import task_details

ROOT = Path(__file__).resolve().parents[1]


class Desktop(unittest.TestCase):
    def test_windows_paths(self):
        with patch.object(observe, 'Path', PureWindowsPath), patch.object(os, 'name', 'nt'):
            self.assertEqual(observe.local_path(r'\\?\C:\Dev\My App'), PureWindowsPath('c:/dev/my app'))
            for path in (r'\\host\share\app', r'\\?\UNC\host\share', 'C:relative', '/root', 'file://x', '//host/path'):
                self.assertIsNone(observe.local_path(path))
        self.assertEqual(task_details.shell(r'Get-Content "D:\My Project\Main.tsx"'), 'Чтение · Main.tsx')
        self.assertEqual(task_details.files([r'C:\private\src\file.py']), 'file.py')

    def test_existing_session(self):
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp).resolve()
            project = home/'Sample проект'
            (project/'.git').mkdir(parents=True)
            folder = project/'src'
            folder.mkdir()
            logs = home/'codex'/'sessions'
            logs.mkdir(parents=True)
            cwd = str(folder)
            if os.name=='nt':
                cwd = chr(92)*2+'?'+chr(92)+cwd
            events = [('session_meta',dict(id='parent',cwd=cwd)),
                      ('event_msg',dict(type='task_started',turn_id='T'))]
            (logs/'rollout-desktop.jsonl').write_text(''.join(
                json.dumps(dict(timestamp=time.time(),type=kind,payload=data))+'\n'
                for kind,data in events), encoding='utf-8')
            self.assertEqual(sessions.folders(home/'codex'),[project])
            board=sessions.Scanner(home/'codex').scan({'p':str(project)})
            self.assertEqual(board['p']['items'][0]['status'],'recent')
            self.assertEqual(observe.project_for(cwd,{'p':str(project)}),'p')

    def test_launcher(self):
        # Use the actual venv layout, avoiding package downloads during tests.
        import shutil, venv
        with tempfile.TemporaryDirectory(prefix='office launch ') as tmp:
            root=Path(tmp)
            for name in ['start.py','updater.py','start.command','start.bat','requirements.txt']:
                shutil.copy(ROOT/name, root/name)
            venv.create(root/'.venv',with_pip=False)
            shutil.copyfile(root/'requirements.txt',root/'.venv'/'installed.txt')
            (root/'server.py').write_text("from pathlib import Path\nPath('launched').touch()\n")
            command=['cmd.exe','/d','/c','start.bat'] if os.name=='nt' else ['./start.command']
            subprocess.run(command,cwd=root,check=True,timeout=30,stdin=subprocess.DEVNULL)
            self.assertTrue((root/'launched').exists())
