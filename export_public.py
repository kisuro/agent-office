"""Build a source ZIP from an explicit list of committed files. No push or history."""
from pathlib import Path
import io
import subprocess
import zipfile

ROOT = Path(__file__).resolve().parent
FILES = """
.gitattributes start.bat start.command .dockerignore .env.example .gitignore ADAPTERS.md API.md Caddyfile Dockerfile README.md
bridge.py claude_adapter.py claude_hook.py cost_store.py cost_reader.py compose.yaml conversations.py events.schema.json export_public.py
hookconfig.py identity.py local_text.py loop_detector.py mission_store.py missions.py observe.py opencode_adapter.py project_roles.py requirements.txt server.py
session_policy.py sessions.py source_api.py
skill/agent-office/SKILL.md start.py task_details.py updater.py
tests/test_claude.py tests/test_desktop.py tests/test_dashboard.cjs tests/test_loop_detector.py tests/test_mission_store.py tests/test_office.py tests/test_oidc.py tests/test_room.cjs
tests/test_sessions.py tests/test_ui.cjs tests/test_update.py
tests/test_cost_store.py tests/test_cost_reader.py tests/test_cost_ui.cjs
web/app.js web/chat.js web/costs.js web/cost_math.js web/index.html web/missions.js web/people.webp web/room.js web/room.webp web/sources.js web/style.css
""".split()


def main():
    def git(*args):
        return subprocess.check_output(['git', *args], cwd=ROOT)
    commit = git('rev-parse', '--verify', 'HEAD').decode().strip()
    if Path(git('rev-parse', '--show-toplevel').decode().strip()).resolve()!=ROOT:
        raise SystemExit('Run from a separate clone of Agent Office.')
    entries = git('ls-tree', '-r', '-z', commit).split(b'\0')
    modes = {v.split(b'\t',1)[1].decode():v.split()[0] for v in entries if v}
    if not all(modes.get(path) == (b'100755' if path=='start.command' else b'100644') for path in FILES):
        raise SystemExit('Missing or unexpected file type. Check the release manifest.')
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer,'w') as archive:
        for path in FILES:
            content = git('cat-file','blob',commit+':'+path)
            item = zipfile.ZipInfo('AgentOffice/'+path)
            item.external_attr = (0o100755 if path=='start.command' else 0o100644) << 16
            archive.writestr(item,content,compress_type=zipfile.ZIP_DEFLATED)
    dest = ROOT.parent/'AgentOffice-clean.zip'
    try:
        with dest.open('xb') as f:
            f.write(buffer.getvalue())
    except FileExistsError:
        raise SystemExit('Move the existing AgentOffice-clean.zip before exporting again.')
    print(dest)


if __name__ == '__main__':
    main()
