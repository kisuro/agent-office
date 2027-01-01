"""Write-only v1 event streams. Store opaque IDs and bounded metadata only."""
import hashlib
import json
from typing import Annotated, Literal

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field

# The legacy events table remains the sequence and retention authority for replay.
# Both projections are removed automatically when their parent event expires.
SCHEMA = """
CREATE TABLE IF NOT EXISTS api_sources(
    id TEXT PRIMARY KEY, pid TEXT NOT NULL REFERENCES projects ON DELETE CASCADE,
    name TEXT NOT NULL, remote INTEGER NOT NULL, key_hash TEXT UNIQUE, beat REAL);
CREATE INDEX IF NOT EXISTS api_project ON api_sources(pid);
CREATE TABLE IF NOT EXISTS api_details(
    seq INTEGER PRIMARY KEY REFERENCES events ON DELETE CASCADE, payload TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS api_members(
    cid TEXT REFERENCES api_sources ON DELETE CASCADE, member TEXT NOT NULL,
    seq INTEGER NOT NULL REFERENCES events ON DELETE CASCADE,
    PRIMARY KEY(cid,member));
CREATE INDEX IF NOT EXISTS api_member_event ON api_members(seq);
"""

Alias = Annotated[str, Field(pattern=r'^[A-Za-z0-9_:-]{1,128}$')]
Action = Literal['unknown','work','command','result','edit','tool','search','agents','message',
                 'request','approval','input','delegate','stopped','done','test','build','read','diff','plan']
EXCHANGES = ('delegate', 'send', 'reply')


class Strict(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True, allow_inf_nan=False)


class Connection(Strict):
    name: str = Field(max_length=48)
    remote: bool = False


class Event(Strict):
    id: Alias
    session: Alias
    actor: Alias | None = None
    turn: Alias | None = None
    event: Literal['start','update','done','delegate','send','reply']
    stamp: float = Field(ge=0, lt=10**11)
    receiver: Alias | None = None
    role: int | None = Field(default=None, ge=-1, le=7)
    roleName: str | None = Field(default=None, pattern=r'^[\p{L}][\p{L}\p{N}_-]{0,31}$')
    status: Literal['active','approval','input','idle','recent','uncertain','systemError'] | None = None
    action: Action | None = None
    tokenCount: int | None = Field(default=None, ge=0, lt=10**14)
    tokenPartial: bool = False
    workSeconds: float | None = Field(default=None, ge=0, lt=10**11)


class Events(Strict):
    events: list[Event] = Field(max_length=100)


def sources(c, pid):
    rows = c.execute("""SELECT id,name,remote,beat,key_hash IS NULL AS disabled
                        FROM api_sources WHERE pid=? ORDER BY rowid""", (pid,))
    return [dict(row, remote=bool(row['remote']), disabled=bool(row['disabled'])) for row in rows]


def alias(*parts):
    return hashlib.sha256('\0'.join(parts).encode()).hexdigest()[:16]


def current(c, cid, member):
    row = c.execute("""SELECT stamp,event,role,payload FROM api_members
                       JOIN events USING(seq) JOIN api_details USING(seq)
                       WHERE cid=? AND member=?""", (cid, member)).fetchone()
    return dict(row, **json.loads(row['payload'])) if row else {}


def append(c, connection, event, now):
    pid, cid = connection['pid'], connection['id']
    exchange = event.event in EXCHANGES
    done = event.event == 'done'
    if (not now-604800 < event.stamp <= now+30
            or event.actor == event.session
            or exchange != bool(event.receiver)
            or (done and event.status not in (None, 'idle', 'systemError'))
            or (event.tokenPartial and event.tokenCount is None)):
        raise HTTPException(422)

    eid = 'api:' + hashlib.sha256((cid+'\0'+event.id).encode()).hexdigest()
    if c.execute('SELECT 1 FROM events WHERE pid=? AND eid=?', (pid,eid)).fetchone():
        return
    session = alias('api', cid, event.session)
    actor = alias('api', cid, event.session, event.actor) if event.actor else ''
    member = actor or session
    turn = alias('turn', cid, event.session, event.turn) if event.turn else ''
    previous = current(c, cid, member)
    if exchange:
        receiver = session if event.receiver == event.session else alias('api', cid, event.session, event.receiver)
        if receiver == member or not previous or not current(c, cid, receiver):
            raise HTTPException(422)
    elif previous.get('stamp') == event.stamp and previous['event'] == 'done':
        return

    # A late event is useful for history but must never copy newer state backwards.
    late = previous.get('stamp', -1) > event.stamp
    prior = {} if late else previous
    role = event.role if event.role is not None else prior.get('role', -1)
    extra = dict(tool='api', connectionId=cid, connectionName=connection['name'],
                 roleName=event.roleName or prior.get('roleName', ''),
                 status=event.status or ('idle' if done else 'recent'),
                 action=event.action or ('done' if done else 'unknown'),
                 workSeconds=event.workSeconds if event.workSeconds is not None else prior.get('workSeconds'),
                 tokenCount=event.tokenCount if event.tokenCount is not None else prior.get('tokenCount'),
                 tokenPartial=event.tokenPartial if event.tokenCount is not None else prior.get('tokenPartial',False))
    if exchange:
        extra.update(receiver=receiver, action='delegate' if event.event=='delegate' else 'message')
    seq = c.execute("""INSERT INTO events(pid,eid,stamp,source,session,turn,actor,role,event,ticket,pipeline,target)
                       VALUES (?,?,?,'api',?,?,?,?,?,'',0,-1)""",
                    (pid,eid,event.stamp,session,turn,actor,role,event.event)).lastrowid
    c.execute('INSERT INTO api_details VALUES (?,?)', (seq,json.dumps(extra)))
    if not exchange and not late:
        c.execute('INSERT OR REPLACE INTO api_members VALUES (?,?,?)', (cid,member,seq))


def enrich(c, rows):
    index = {r['seq']:r for r in rows if r['source']=='api'}
    # Stay below SQLite's historical parameter limit even on a full replay page.
    keys = list(index)
    for i in range(0,len(keys),500):
        batch = keys[i:i+500]
        marks = ','.join('?' for _ in batch)
        for seq, payload in c.execute(f'SELECT seq,payload FROM api_details WHERE seq IN ({marks})', batch):
            index[seq].update(json.loads(payload))


def participants(c, pid, now):
    rows = c.execute("""SELECT e.stamp,e.session,e.actor,e.turn,e.role,d.payload,s.beat
                        FROM api_members m JOIN api_sources s ON s.id=m.cid
                        JOIN events e ON e.seq=m.seq JOIN api_details d ON d.seq=m.seq
                        WHERE s.pid=? AND s.key_hash IS NOT NULL AND e.stamp>?
                        ORDER BY e.stamp DESC,e.seq DESC LIMIT 61""", (pid,now-86400))
    items = []
    for row in rows:
        item = dict(row)
        item.update(json.loads(item.pop('payload')))
        offline = item.pop('beat') <= now-40
        item.update(source='api',ticket='',pipeline=False,waiting_for=[],offline=offline)
        if (offline or item['stamp'] <= now-40) and item['status'] not in ('idle','systemError'):
            item['status'] = 'uncertain'
        items.append(item)
    return items


def combine(snapshot, items, rows, now):
    if not items:
        return snapshot
    if not snapshot:
        snapshot = dict(runtime=False,logs=False,hooks='optional',items=[],links=[])
    room = max(0, 60-len(snapshot['items']))
    if len(items) > room:
        snapshot['truncated'] = True
    visible = items[:room]
    snapshot['items'].extend(visible)
    online = {i['actor'] or i['session'] for i in visible if not i['offline']}
    for row in rows:
        if len(snapshot['links']) >= 24 or row['stamp'] < now-12:
            break
        if row['source']=='api' and row['event'] in EXCHANGES:
            sender = row['actor'] or row['session']
            if sender in online and row['receiver'] in online:
                snapshot['links'].append(dict(sender=sender, receiver=row['receiver'],
                                              stamp=row['stamp'],kind=row['event']))
    return snapshot
