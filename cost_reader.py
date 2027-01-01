"""Private, read-only cost inputs. Never part of a snapshot or ingestion payload."""
from __future__ import annotations

import json
import os
import re
import sqlite3
import time
from contextlib import closing
from dataclasses import dataclass, field

import observe
import opencode_adapter
import sessions
import task_details
from observe import anon
from session_policy import project_for
from sessions import obj, when

WEEK = 7 * 86400
FIELDS = ('total', 'input', 'read', 'write', 'output')
_cache = {}
_scope = None


def _count(n):
    return n if type(n) is int and 0 <= n < 10**14 else None


def _name(value):
    # A model slug can contain an organization prefix, never a path or free text.
    if (isinstance(value, str) and len(value) <= 128 and
            re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_.:+-]*(?:/[A-Za-z0-9][A-Za-z0-9_.:+-]*)?', value)
            and not task_details.PRIVATE.search(value)):
        return value
    return ''


def _billing(data, default='unknown'):
    mode = data.get('billing') or data.get('auth_mode')
    if mode in ('api', 'api_key', 'apikey', 'apiKey'):
        return 'api'
    if mode in ('chatgpt', 'subscription'):
        return 'subscription'
    return 'unknown' if mode else default


def _windows(rates):
    for key in ('primary', 'secondary'):
        window = obj(rates.get(key))
        used = window.get('used_percent')
        minutes = _count(window.get('window_minutes'))
        if minutes and type(used) in (float, int) and 0 <= used <= 100:
            yield dict(name=(_name(rates.get('limit_id')) or 'codex') + ':' + key,
                       used=used, minutes=minutes, reset=when(window.get('resets_at')) or None)


def _codex_counts(raw):
    usage = obj(raw)
    total = _count(usage.get('total_tokens'))
    incoming = _count(usage.get('input_tokens'))
    cached = _count(usage.get('cached_input_tokens'))
    written = _count(usage.get('cache_write_input_tokens', 0))
    output = _count(usage.get('output_tokens'))
    # Reasoning is a subset of output. Do not add cached tokens to input.
    if None not in (incoming, cached, written) and incoming >= cached + written:
        incoming -= cached + written
    else:
        incoming = None
    return total, incoming, cached, written, output


def _components(counts):
    if None not in counts and sum(counts[1:]) != counts[0]:
        counts = (counts[0], None, None, None, None)
    return dict(zip(FIELDS, counts))


def _advanced(previous, counts, last):
    return (previous is not None and None not in last and last[0] > 0
            and sum(last[1:]) == last[0]
            and all(old is not None and old + step == n
                    for old, step, n in zip(previous, last, counts)))


def _lagging_snapshots(ordered):
    """Match Codex snapshots that omit a typed increment after a context update."""
    paired = {}
    previous = snapshot = pending = None
    lagging = False
    for index, point in ordered:
        counts, last = point[1:3]
        typed = point[-1]
        if counts[0] is None:
            continue
        if typed:
            pending = last if _advanced(previous, counts, last) else None
            lagging = False
            previous = counts
        else:
            # The snapshot repeats its own baseline or advances by the very
            # same usage on a lower baseline. Never subtract it from the
            # typed stream. An unexplained decrease remains a real gap.
            repeated = counts == snapshot and (pending is not None or lagging)
            mirrored = last == pending and _advanced(snapshot, counts, last)
            lagging = (repeated or mirrored) and counts[0] < previous[0]
            if lagging:
                paired[index] = previous[0]
            else:
                previous = counts
            snapshot = counts
            pending = None
    return paired


@dataclass
class _Session:
    project: str
    agent: str
    parent: str
    role: int
    created: float
    provider: str
    billing: str
    contexts: list = field(default_factory=list)
    turn: str = ''
    first: str = ''
    roots: dict = field(default_factory=dict)
    delegates: dict = field(default_factory=dict)
    finished: set = field(default_factory=set)
    actions: dict = field(default_factory=dict)
    descriptions: dict = field(default_factory=dict)
    points: list = field(default_factory=list)

    def update(self, record, now, details):
        stamp = when(record.get('timestamp'))
        if stamp <= 0 or stamp > now + 30 or (self.created and stamp < self.created):
            return
        kind = record.get('type')
        p = obj(record.get('payload'))
        event = p.get('type')
        if kind == 'turn_context' or (kind == 'event_msg' and event in ('task_started', 'turn_started')):
            turn = anon(p.get('turn_id')) or (self.turn if kind == 'turn_context' else '')
            self.turn = turn
            self.first = self.first or turn
            if turn and p.get('root_turn_id'):
                self.roots[turn] = anon(p['root_turn_id'])
            self.contexts.append((stamp, len(self.points), turn, _name(p.get('model')),
                                  p.get('service_tier') not in (None, 'standard', 'default')))
            return
        if kind not in ('event_msg', 'token_usage_record'):
            return
        turn = anon(p.get('turn_id')) or self.turn
        if kind == 'token_usage_record':
            if anon(p.get('thread_id')) != self.agent:
                return
            if turn and p.get('root_turn_id'):
                self.roots[turn] = anon(p['root_turn_id'])
            counts = _codex_counts(p.get('thread_token_usage'))
            last = _codex_counts(p.get('usage'))
        elif event in ('token_count', 'rate_limits'):
            info = obj(p.get('info'))
            counts = _codex_counts(info.get('total_token_usage'))
            last = _codex_counts(info.get('last_token_usage'))
        else:
            if not isinstance(event, str) or not turn:
                return
            if event in sessions.END:
                if event in ('task_complete', 'turn_complete', 'turn_completed'):
                    self.finished.add(turn)
                self.contexts.append((stamp, len(self.points), turn, None, False))
                if self.turn == turn:
                    self.turn = ''
            if event == 'collab_agent_spawn_end' and not p.get('error'):
                child = anon(p.get('new_thread_id'))
                status = p.get('status')
                failed = sessions.token(status) in ('notfound', 'failed', 'errored', 'cancelled')
                if child and not failed and 'errored' not in obj(status):
                    self.delegates[child] = turn
            if event in ('plan_update', 'turn_plan_updated') and details and stamp >= now-WEEK:
                hint = {}
                sessions.plan_step(hint, p.get('plan'))
                self.descriptions[turn] = (stamp, task_details.title(hint.get('step')))
            action = sessions.ACTIONS.get(event)
            if action in ('command', 'edit', 'tool', 'search', 'delegate'):
                self.actions.setdefault(turn, set()).add(action)
            return
        rates = obj(p.get('rate_limits')) or (p if event == 'rate_limits' else {})
        mode = _billing(p, self.billing)
        if rates.get('plan_type') in ('free', 'go', 'plus', 'pro', 'team', 'business', 'enterprise', 'edu', 'prolite'):
            mode = 'subscription'
        windows = list(_windows(rates)) if mode == 'subscription' else []
        unsupported = p.get('service_tier') not in (None, 'standard', 'default')
        if counts[0] is not None or windows:
            self.points.append((stamp, counts, last, anon(p.get('turn_id')), _name(p.get('model')),
                                mode, windows, unsupported, kind == 'token_usage_record'))

    def records(self, family, now):
        root = self
        seen = set()
        while root.parent in family and root.parent not in seen:
            seen.add(root.agent)
            root = family[root.parent]
        chat = root.parent or root.agent
        # A late sample revises the next increment, whose identity stays the same.
        previous = (0,) * len(FIELDS)
        start = self.created
        seen_total = False
        emitted = set()
        # Newer logs may write a typed usage record followed by a cumulative
        # snapshot carrying the plan. Never monetize an explicitly bundled response.
        ordered = sorted(enumerate(self.points), key=lambda x:x[1][0])
        paired = _lagging_snapshots(ordered)
        bundled = {paired.get(i, p[1][0]) for i, p in ordered if p[5] == 'subscription'}
        # Resolve context in event order, even when usage was appended after
        # another turn started. File order breaks ties at the same timestamp.
        contexts = iter(sorted(self.contexts, key=lambda c: c[:2]))
        context = next(contexts, None)
        active = ''
        models = {}
        for index, point in ordered:
            stamp, counts, last, turn, model, mode, windows, unsupported, _ = point
            while context and context[:2] <= (stamp, index):
                _, _, key, name, tier = context
                if name is None:
                    if key == active:
                        active = ''
                else:
                    active = key
                    prior, blocked = models.get(key, ('', False))
                    models[key] = (name or prior, tier or blocked)
                context = next(contexts, None)
            turn = turn or active
            if turn:
                inferred, blocked = models.get(turn, ('', False))
                model = model or inferred
                unsupported |= blocked
            total = counts[0]
            if total is not None and total in bundled:
                mode = 'subscription'
            limits_only = index in paired or total is None or (seen_total and total == previous[0])
            # A repeated snapshot may also carry a new quota. Keep a tombstone
            # for late samples which replace a previously counted increment.
            identity = (stamp, total)
            if identity in emitted:
                if not windows:
                    continue
                total = None
                limits_only = True
            emitted.add(identity)
            delta = (None,) * len(FIELDS)
            partial = False
            if not limits_only:
                diff = total - previous[0]
                if diff < 0:
                    # A decrease is an uncertain baseline, never a negative charge.
                    partial = True
                elif last[0] == diff:
                    delta = last
                elif not start or time.localtime(start)[:3] != time.localtime(stamp)[:3]:
                    partial = True
                else:
                    delta = tuple(n-old if None not in (n, old) and n >= old else None
                                  for n, old in zip(counts, previous))
                previous, start, seen_total = counts, stamp, True
            if stamp < now-WEEK:
                continue
            task = self.roots.get(turn, '')
            if not task and not self.parent:
                task = turn
            if not task and self.parent in family and turn == self.first:
                parent = family[self.parent]
                linked = parent.delegates.get(self.agent)
                if linked:
                    task = parent.roots.get(linked, '' if parent.parent else linked)
            at, description = self.descriptions.get(turn, (0, ''))
            yield dict(id=anon(f'codex:{self.agent}:{stamp}:{total}'), stamp=stamp,
                       source='codex', chat=chat, task=anon(chat+task) if task else '',
                       agent=self.agent, role=self.role, provider=self.provider, model=model,
                       billing=mode, partial=partial, done=turn in self.finished,
                       actions=sorted(self.actions.get(turn, ())), limits=windows,
                       description=description, descriptionStamp=at if description else 0,
                       limitsOnly=limits_only, unsupported=unsupported, **_components(delta))


def _scan(path, roots, local, now, details):
    st = path.stat()
    if path.is_symlink() or now-st.st_mtime > WEEK:
        return
    signature = (st.st_ino, st.st_size, st.st_mtime_ns)
    old, offset, session = _cache.get(path, (None, 0, None))
    if old == signature:
        return session
    with path.open('rb') as f:
        line = f.readline(sessions.MAX_FILE + 1)
        if len(line) > sessions.MAX_FILE or not line.endswith(b'\n'):
            return
        first = obj(json.loads(line))
        meta = obj(first.get('payload'))
        if first.get('type') != 'session_meta':
            return
        pid = project_for(meta.get('cwd'), roots)
        if pid not in local:
            return
        identity = sessions.identity(meta)
        agent = identity['actor'] or identity['session']
        if (session and session.agent == agent and session.project == pid and
                old[0] == st.st_ino and old[1] < st.st_size):
            f.seek(offset)
        else:
            created = when(meta.get('timestamp') or first.get('timestamp'))
            if not 0 < created <= now + 30:
                created = 0
            session = _Session(pid, agent, identity['session'] if agent != identity['session'] else '',
                               identity['role'], created, _name(meta.get('model_provider')), _billing(meta))
        offset = f.tell()
        while offset < st.st_size:
            raw = f.readline(min(st.st_size-offset, sessions.MAX_FILE))
            if not raw.endswith(b'\n'):
                while raw and not raw.endswith(b'\n'):
                    raw = f.readline(min(st.st_size-f.tell(), sessions.MAX_FILE))
                if not raw:
                    break
            elif any(key in raw[:1024] for key in (b'event_msg', b'turn_context', b'token_usage_record')):
                try:
                    session.update(obj(json.loads(raw)), now, details)
                except (ValueError, RecursionError, TypeError, OverflowError):
                    pass
            offset = f.tell()
        _cache[path] = (signature, offset, session)
        return session


def _open_rows(db, roots, local, now):
    """Read only V2 accounting and relationship metadata, never message bodies."""
    db.execute('PRAGMA trusted_schema=OFF')
    db.execute('BEGIN')
    members = {}
    for sid, parent, cwd, role in db.execute('''SELECT id,parent_id,directory,agent
            FROM session_v2 WHERE time_archived IS NULL ORDER BY time_updated DESC LIMIT 512'''):
        if not isinstance(sid, str) or not 0 < len(sid) <= 256:
            continue
        try:
            pid = project_for(cwd, roots)
        except (ValueError, RuntimeError, OSError):
            continue
        if pid in local:
            members[sid] = (pid, parent, observe.role_index(role))
    delegations = {}
    for sid, (pid, parent, role) in members.items():
        if not parent:
            for child, target, request in db.execute("""SELECT json_extract(p.data,'$.state.metadata.sessionID'),
                      json_extract(p.data,'$.state.input.sessionID'),
                      CASE WHEN json_valid(m.data) THEN json_extract(m.data,'$.parentID') END
                    FROM session_part p LEFT JOIN session_message m
                      ON m.id=p.message_id AND m.session_id=p.session_id AND m.type='assistant'
                    WHERE p.session_id=? AND p.type='tool'
                      AND p.time_updated BETWEEN ? AND ? AND json_valid(p.data)
                      AND json_extract(p.data,'$.name')='subagent'
                      AND json_extract(p.data,'$.state.status')='completed'""",
                    (sid,(now-WEEK)*1000,(now+30)*1000)):
                # Only one confirmed creation can link an entire child session.
                # A follow-up cannot establish that link, even when the original
                # creation has left the scan window. Conflicts affect both IDs.
                for candidate in {child, target}:
                    if candidate not in members or members[candidate][:2] != (pid, sid):
                        continue
                    if candidate in delegations or target is not None:
                        delegations[candidate] = ''
                    else:
                        delegations[candidate] = anon(request)
    for sid, (pid, parent, role) in members.items():
        # V2 assistant steps may have no request ID. Never use time_busy as a substitute.
        chat = sid
        seen = set()
        while parent in members and members[parent][0] == pid and parent not in seen:
            seen.add(chat)
            chat = parent
            parent = members[parent][1]
        tools = {}
        for mid, name in db.execute("""SELECT message_id,json_extract(data,'$.name')
                FROM session_part WHERE session_id=? AND type='tool' AND time_updated>=?
                  AND json_valid(data)""", (sid, (now-WEEK)*1000)):
            tools.setdefault(mid, set()).add(opencode_adapter.TOOLS.get(name, 'tool'))
        messages = db.execute("""SELECT id,time_created,json_extract(data,'$.time.completed'),
                json_extract(data,'$.tokens'),json_extract(data,'$.model.id'),
                json_extract(data,'$.model.providerID'),json_extract(data,'$.billing'),
                json_extract(data,'$.auth_mode'),json_extract(data,'$.service_tier'),
                json_extract(data,'$.parentID'),json_extract(data,'$.modelID'),
                json_extract(data,'$.providerID')
            FROM session_message WHERE session_id=? AND type IN ('assistant','compaction')
              AND time_updated>=? AND json_valid(data) ORDER BY seq""", (sid, (now-WEEK)*1000))
        for mid, created, end, raw, model, provider, mode, auth, tier, request, model_id, provider_id in messages:
            if not isinstance(mid, str) or not 0 < len(mid) <= 256 or not isinstance(raw, str):
                continue
            stamp = end if end is not None else created
            if type(stamp) is not int or not now-WEEK <= stamp/1000 <= now+30:
                continue
            try:
                usage = obj(json.loads(raw))
            except (ValueError, RecursionError):
                continue
            total = _count(opencode_adapter._tokens(raw))
            if total is None:
                continue
            cache = obj(usage.get('cache'))
            output = _count(usage.get('output'))
            reasoning = _count(usage.get('reasoning'))
            counts = (total, _count(usage.get('input')), _count(cache.get('read')),
                      _count(cache.get('write')), output+reasoning if None not in (output, reasoning) else None)
            agent = anon('opencode:'+sid)
            task = anon(request) if not members[sid][1] else delegations.get(sid, '')
            root = anon('opencode:'+chat)
            yield pid, dict(id=anon(f'opencode:{agent}:{mid}'), stamp=stamp/1000, source='opencode',
                            chat=root, task=anon(root+task) if task else '',
                            agent=agent, role=role, provider=_name(provider or provider_id),
                            model=_name(model or model_id), billing=_billing(dict(billing=mode, auth_mode=auth)),
                            partial=False, done=end is not None, description='',
                            actions=sorted(tools.get(mid, ())), limits=[], limitsOnly=False,
                            unsupported=tier not in (None, 'default', 'standard'), **_components(counts))


def read(home, roots, local, now, details):
    """Only the in-process bridge calls this, serialized on its local scan loop."""
    global _scope
    details = bool(details) and os.getenv('OFFICE_PLAN_TITLES') != '0'
    scope = (home, roots.copy(), set(local), details)
    if scope != _scope:
        _cache.clear()
        _scope = scope
    result = {pid: [] for pid in local}
    if not local:
        return result
    paths = sessions.recent_paths(home)
    for path in _cache.keys() - set(paths):
        del _cache[path]
    families = {pid: {} for pid in local}
    for path in paths:
        try:
            session = _scan(path, roots, local, now, details)
        except (OSError, ValueError, TypeError, RecursionError, RuntimeError, OverflowError):
            continue
        if session:
            session.descriptions = {k:v for k,v in session.descriptions.items() if v[0] >= now-WEEK}
            families[session.project].setdefault(session.agent, session)
    for pid, family in families.items():
        for session in family.values():
            result[pid].extend(session.records(family, now))
    try:
        with closing(opencode_adapter._connect()) as db:
            for pid, record in _open_rows(db, roots, local, now):
                result[pid].append(record)
    except (OSError, ValueError, sqlite3.Error):
        pass
    return result
