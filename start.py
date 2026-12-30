"""One-command local launch. Uses a private Python virtual environment."""
from pathlib import Path
import os, subprocess, sys, venv
if sys.version_info < (3,11):
    sys.exit('Python 3.11+ required. https://www.python.org/downloads/')
if os.name == 'nt':
    os.environ.setdefault('PYTHONUTF8', '1')
    sys.stdout.reconfigure(errors='replace')
if '--private' in sys.argv:
    import shutil,json,re
    cli=shutil.which('tailscale') or '/Applications/Tailscale.app/Contents/MacOS/Tailscale'
    try:
        info=json.loads(subprocess.check_output([cli,'status','--json'],timeout=8))
        domain=info['Self']['DNSName'].rstrip('.')
        if info.get('BackendState')!='Running' or not re.fullmatch(r'[A-Za-z0-9.-]+\.ts\.net',domain):
            raise ValueError()
    except Exception:
        sys.exit('Check Tailscale or set OFFICE_ORIGIN manually.')
    os.environ['OFFICE_ORIGIN']='https://'+domain
    print('Run this in another terminal for private access via Tailscale',flush=True)
    print(cli,'serve',os.environ.get('PORT','8787'),flush=True)
here=Path(__file__).resolve().parent
def prepare(source):
    # A changed requirements file gets its own environment. A failed pip run
    # cannot damage the running release or its installed hook interpreter.
    import hashlib
    req = source/'requirements.txt'
    contents = req.read_bytes()
    env = here/'.venv'
    stamp = env/'installed.txt'
    if stamp.exists() and stamp.read_bytes() != contents:
        env = env/'releases'/hashlib.sha256(contents).hexdigest()[:16]
        stamp = env/'installed.txt'
    py = env/('Scripts/python.exe' if os.name == 'nt' else 'bin/python')
    if not py.exists() or not stamp.exists() or stamp.read_bytes() != contents:
        print('Setting up the local Python environment and dependencies...', flush=True)
        venv.create(env, with_pip=True)
        subprocess.run([py, '-m', 'pip', 'install', '-r', req], check=True, timeout=300)
        stamp.write_bytes(contents)
    return py


import updater
try:
    expected = updater.configure(here, sys.argv[1:])
    if expected:
        sys.exit(updater.supervise(here, sys.argv[1:], expected, prepare))
except updater.Skip as error:
    sys.exit(str(error))
py = prepare(here)
updater.launch([str(py), str(here/'server.py'), *sys.argv[1:]])
