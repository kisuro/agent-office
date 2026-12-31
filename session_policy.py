"""Shared session windows and local project matching."""
import observe

RECENT = 180
HISTORY = 86400

def project_for(cwd,roots):
    # A Finder path and Codex cwd can spell the same Git root differently on macOS.
    # Require filesystem identity, never match repositories just by name or by case.
    pid=observe.project_for(cwd,roots)
    if pid or observe.local_path(cwd) is None:return pid
    path=observe.local_path(cwd).resolve()
    for folder in (path,*path.parents):
        for key,root in roots.items():
            try:
                if folder.samefile(root):return key
            except OSError:pass
        if (folder/'.git').exists():break
    return None
