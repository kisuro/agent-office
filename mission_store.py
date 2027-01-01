"""Owner-only Mission Control archive. No raw messages or project paths."""
from contextlib import contextmanager, closing
import hashlib
import json
import os
import re
import sqlite3

from task_details import title

WEEK = 7 * 86400
PAGE = 50
STATUS = {'planned', 'working', 'waiting', 'done', 'failed', 'stopped', 'unknown'}


def version(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True).encode()).hexdigest()


def scope(binding):
    ref, root, device = binding
    return ref, version([str(root), device])


@contextmanager
def database(folder):
    info = folder.stat(follow_symlinks=False)
    if folder.is_symlink() or getattr(info, 'st_file_attributes', 0) & 0x400:
        raise OSError('Unsafe history directory')
    if os.name != 'nt' and (info.st_uid != os.getuid() or info.st_mode & 0o077):
        raise OSError('History directory must be private')
    path = folder / 'missions.sqlite3'
    if any((folder / (path.name + suffix)).is_symlink() for suffix in ('', '-journal', '-shm', '-wal')):
        raise OSError('Unsafe history file')
    with closing(sqlite3.connect(path, timeout=1)) as db, db:
        db.execute('PRAGMA secure_delete=ON')
        if db.execute('PRAGMA user_version').fetchone()[0] == 0:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS cards (
                    ref TEXT, binding TEXT, id TEXT, started REAL, stamp REAL, oldest REAL,
                    snapshot TEXT, PRIMARY KEY(ref,binding,id));
                CREATE INDEX IF NOT EXISTS newest ON cards(ref,binding,started DESC,id);
                PRAGMA user_version=1;
            """)
        if db.execute('PRAGMA user_version').fetchone()[0] != 1:
            raise ValueError('Unsupported history format')
        yield db


def alias(value):
    if not re.fullmatch('[a-f0-9]{16,64}', value):
        raise ValueError('Invalid alias')
    return value


def choice(value, options):
    if value not in options:
        raise ValueError('Invalid field')
    return value


def participant(person):
    if person is not None:
        return dict(session=alias(person['session']), actor=alias(person['actor']) if person['actor'] else '',
                    role=choice(person['role'], range(-1, 8)))


def durable_card(card, now):
    """Allowlist the durable fields, including nested fields, before serialization."""
    def stamp(row, key='stamp'):
        t = row.get(key, row['stamp'])
        if type(t) not in (float, int) or not 0 < t <= now + 30:
            raise ValueError('Invalid time')
        return t

    steps = [dict(id=alias(s['id']), parent=alias(s['parent']) if s['parent'] else '',
                  title=title(s['title']), status=choice(s['status'], STATUS), stamp=stamp(s),
                  source=choice(s['source'], {'plan', 'assignment', 'event'}),
                  members=[participant(m) for m in s['members']]) for s in card['steps']]
    events = [dict(id=alias(e['id']), step=alias(e['step']) if e['step'] else '', stamp=stamp(e),
                   kind=choice(e['kind'], {'delegate', 'send', 'reply', 'start', 'stop', 'waiting', 'error'}),
                   sender=participant(e['sender']), receiver=participant(e['receiver'])) for e in card['events']]
    return dict(id=alias(card['id']), session=alias(card['session']), turn=alias(card['turn']),
                title=title(card['title']), status=choice(card['status'], STATUS),
                partial=bool(card['partial']), started=stamp(card, 'started'), stamp=stamp(card), steps=steps, events=events)


def trim(card, cutoff):
    if card['started'] <= cutoff:
        card['title'] = ''
        card['partial'] = True
    ids = {s['id'] for s in card['steps'] if s['stamp'] > cutoff}
    for key, link in (('steps', 'parent'), ('events', 'step')):
        rows = card[key]
        card[key] = [row for row in rows if row['stamp'] > cutoff]
        if len(card[key]) < len(rows):
            card['partial'] = True
        for row in card[key]:
            if row[link] and row[link] not in ids:
                row[link] = ''
                card['partial'] = True
    return card


def merge(old, new):
    # A truncated tail after restart must not erase already observed events.
    if new['stamp'] < old['stamp']:
        old, new = new, old
    new['started'] = min(old['started'], new['started'])
    if new['partial'] and not new['steps']:
        new['steps'] = old['steps']
    records = {e['id']: e for e in old['events']}
    for row in new['events']:
        previous = records.get(row['id'])
        if previous and previous['step'] and not row['step']:
            row['step'] = previous['step']
        records[row['id']] = row
    new['events'] = sorted(records.values(), key=lambda e: (e['stamp'], e['id']))
    return new


def put(db, key, card, previous, cutoff):
    if previous:
        card = merge(json.loads(previous), card)
    trim(card, cutoff)
    if len(card['events']) > 512:
        card['events'] = card['events'][-512:]
        card['partial'] = True
    snapshot = json.dumps(card, sort_keys=True)
    if snapshot != previous:
        oldest = min([card['started'] if card['title'] else card['stamp']] +
                     [r['stamp'] for r in card['steps'] + card['events']])
        db.execute('INSERT OR REPLACE INTO cards VALUES(?,?,?,?,?,?,?)',
                   (*key, card['started'], card['stamp'], oldest, snapshot))


def save(folder, batches, now, allowed):
    """One local scan. Check live connections under the write lock to serialize deletion."""
    cutoff = now - WEEK
    if not batches and not (folder / 'missions.sqlite3').exists():
        return
    with database(folder) as db:
        db.execute('BEGIN IMMEDIATE')
        db.execute('DELETE FROM cards WHERE stamp<=?', (cutoff,))
        for ref, binding, mid, snapshot in db.execute(
                'SELECT ref,binding,id,snapshot FROM cards WHERE oldest<=?', (cutoff,)).fetchall():
            put(db, (ref, binding, mid), json.loads(snapshot), None, cutoff)
        if not batches:
            return
        valid = allowed()
        for binding, cards in batches.items():
            ref, _, device = binding
            if not device or valid.get(ref) != device:
                continue
            owner = scope(binding)
            for raw in cards:
                try:
                    card = durable_card(raw, now)
                except (KeyError, TypeError, ValueError):
                    continue
                if card['stamp'] <= cutoff:
                    continue
                key = (*owner, card['id'])
                row = db.execute('SELECT snapshot FROM cards WHERE ref=? AND binding=? AND id=?', key).fetchone()
                put(db, key, card, row[0] if row else None, cutoff)


def forget(folder, ref):
    if (folder / 'missions.sqlite3').exists():
        with database(folder) as db:
            db.execute('DELETE FROM cards WHERE ref=?', (ref,))


def read(folder, binding, now, offset=0, mid='', live=()):
    # A previous scan can outlive its collector. Never present it as live.
    current = {c['id']:c for c in live}
    with database(folder) as db:
        sql = 'SELECT snapshot FROM cards WHERE ref=? AND binding=? AND stamp>?'
        args = (*scope(binding), now - WEEK)
        if mid:
            result = db.execute(sql + ' AND id=?', (*args, mid))
        else:
            result = db.execute(sql + ' ORDER BY started DESC,id LIMIT ? OFFSET ?', (*args, PAGE + 1, offset))
        cards = [trim(json.loads(row[0]), now - WEEK) for row in result]
    for card in cards:
        latest = current.get(card['id'], {})
        if latest.get('stamp') != card['stamp']:
            latest = {}
        if card['status'] in ('working', 'waiting') and latest.get('status') != card['status']:
            card['status'] = 'unknown'
        # The archive keeps its stricter labels. Only the matching live scan
        # can supply local text such as a path or URL to the owner response.
        if latest.get('title') and card['started'] > now - WEEK:
            card['title'] = latest['title']
        steps = {s['id']:s for s in latest.get('steps', [])}
        for step in card['steps']:
            current = steps.get(step['id'], {})
            if current.get('stamp') == step['stamp'] and current.get('title'):
                step['title'] = current['title']
            if step['status'] in ('working', 'waiting') and current.get('status') != step['status']:
                step['status'] = 'unknown'
    if mid:
        return cards[0] if cards else None
    for card in cards:
        card['version'] = version(card)
        del card['steps'], card['events']
    return dict(rows=cards[:PAGE], more=len(cards) > PAGE, partial=False)
