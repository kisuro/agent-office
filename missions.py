"""Owner-only projections. Never add these records to feed snapshots or /ingest."""
from __future__ import annotations

import os

from observe import anon
import task_details
from session_policy import RECENT

MAX_TURNS = 128
MAX_STEPS = 128
MAX_EVENTS = 512
STATUS = {'pending':'planned', 'inprogress':'working', 'completed':'done',
          'waiting':'waiting', 'failed':'failed', 'stopped':'stopped'}


def _key(*parts):
    return anon(':'.join(map(str, parts)))


def _member(item):
    return {k:item[k] for k in ('session','actor','role')}


def _id(item):
    return item['actor'] or item['session']


def _label(text):
    if not isinstance(text,str) or len(text)>1200 or '\n' in text:
        return ''
    return task_details.public_line(text)


def _plan(rows):
    """Filter before caching, even for an unacknowledged tool request."""
    if not isinstance(rows, list) or len(rows) > MAX_STEPS:
        return None
    steps = []
    for row in rows:
        if not isinstance(row, dict):
            return None
        text, status = row.get('step'), row.get('status')
        if not isinstance(text,str) or not isinstance(status,str):
            return None
        title = _label(text)
        state = STATUS.get(status.replace('_','').lower(), 'unknown')
        # Flat Codex plans normally have no IDs. Never match those by label.
        sid = anon(row.get('step_id') or row.get('id'))
        agents = row.get('agent_ids', [])
        members = [anon(a) for a in agents[:60]] if isinstance(agents, list) else []
        if row.get('agent_id'):
            members.append(anon(row['agent_id']))
        steps.append((sid, anon(row.get('parent_id')), title, state, members))
    return steps


def _new(turn, stamp):
    return dict(turn=turn, stamp=stamp, started=stamp, plan=None, events={}, status='unknown',
                pending={}, partial=False)


def _record(bucket, kind, sender, receiver, stamp, call='', step=''):
    # Replies have a different sender. Include both endpoints to preserve fan-out.
    key = _key(kind, sender, receiver, call or stamp)
    events = bucket['events']
    if key in events:
        if step and stamp >= events[key]['stamp']:
            events[key]['step'] = step
        return
    if len(events) >= MAX_EVENTS:
        bucket['partial'] = True
        events.pop(next(iter(events)))
    events[key] = dict(id=key, kind=kind, sender=sender, receiver=receiver, stamp=stamp, step=step)
    bucket['stamp'] = max(stamp, bucket['stamp'])


def observe(state, payload, stamp, links, call, args, terminal, partial=False):
    """Fold one parsed log record. Explicit turn references win over file order."""
    event = payload['type']
    turns = state['_missions']
    who = _id(state)
    if any(payload.get(k) and not anon(payload[k]) for k in ('turn_id','turnId','root_turn_id')):
        return
    ref = anon(payload.get('turn_id') or payload.get('turnId'))
    root = anon(payload.get('root_turn_id'))
    if event in ('task_started', 'turn_started'):
        if not state['own_turn'] or not state['turn'] or (state['actor'] and not root):
            return
        if state['own_turn'] not in turns and len(turns) >= MAX_TURNS:
            turns.pop(next(iter(turns)))
        bucket = turns.setdefault(state['own_turn'], _new(state['turn'], stamp))
        bucket['partial'] |= partial
        _record(bucket, 'start', who, '', stamp)
        return
    bucket = turns.get(ref or state.get('own_turn'))
    if root and not ref and bucket and bucket['turn'] != root:
        bucket = None
    if not bucket and (root or ref):
        matches = [b for b in turns.values() if b['turn'] == (ref or root)]
        if len(matches)==1:
            bucket = matches[0]
    if not bucket or (root and bucket['turn'] != root):
        return
    if stamp < bucket['started'] or (bucket.get('ended') and not ref and not root and not terminal):
        return
    if terminal:
        failed = event == 'turn_failed'
        _record(bucket, 'error' if failed else 'stop', who, '', stamp)
        if stamp >= bucket.get('closed_at',0):
            bucket['closed_at'] = stamp
            bucket['status'] = 'failed' if failed else 'stopped' if 'aborted' in event else 'unknown'
            bucket['ended'] = True
    if event in ('collab_waiting_begin','exec_approval_request','apply_patch_approval_request','request_user_input'):
        _record(bucket, 'waiting', who, '', stamp, call)
    if event in ('function_call','custom_tool_call') and call and task_details.tool_name(payload.get('name')) == 'update_plan':
        plan = _plan(args.get('plan'))
        if plan is not None:
            pending = bucket['pending']
            pending[call] = (stamp, plan, _label(args.get('explanation')))
            if len(pending) > 16:
                pending.pop(next(iter(pending)))
    if event in ('function_call_output','custom_tool_call_output') and call in bucket['pending']:
        requested, plan, title = bucket['pending'].pop(call)
        output = payload.get('output')
        if not isinstance(output,str) or output.strip() != 'Plan updated' or payload.get('error'):
            return
        version = requested
    elif event in ('plan_update','turn_plan_updated'):
        plan = _plan(payload.get('plan'))
        version = stamp
        title = _label(payload.get('explanation'))
    else:
        plan = None
    if plan is not None and version >= bucket.get('version', 0):
        bucket.update(title=title,plan=plan, version=version, plan_stamp=stamp, stamp=max(stamp,bucket['stamp']))
    for edge in links:
        _record(bucket, edge['kind'], edge['sender'], edge['receiver'], stamp, call,
                anon(payload.get('step_id')))


def _steps(bucket, owner, group):
    rows = bucket['plan'] or []
    counts = {}
    for sid, *_ in rows:
        if sid:
            counts[sid] = counts.get(sid,0) + 1
    unique = {sid:_key(owner,sid) for sid,count in counts.items() if count == 1}
    result = []
    for i, (sid, parent, title, status, agents) in enumerate(rows):
        ident = unique.get(sid) or _key(owner,bucket['version'],i)
        members = [_member(group[a]) for a in dict.fromkeys(agents) if a in group]
        result.append(dict(id=ident, parent=unique.get(parent,''), title=title,
                           status=status, source='plan', members=members, stamp=bucket['plan_stamp']))
    parents = {step['id']:step['parent'] for step in result}
    for step in result:
        seen = set()
        key = step['id']
        while key:
            if key in seen or len(seen) > 12:
                step['parent'] = ''
                break
            seen.add(key)
            key = parents[key]
    return result, unique


def _card(source, session, turn, records, group, resolve, now):
    steps, events = [], {}
    card = dict(id=_key(source,session,turn), session=session, turn=turn, title='',
                stamp=max(b['stamp'] for _,b in records), status='unknown',
                partial=any(b['partial'] for _,b in records), steps=steps)
    for owner,b in records:
        plan, ids = _steps(b, owner, group)
        steps.extend(plan)
        if owner == session:
            card.update(status=b['status'],title=b.get('title',''),started=b['started'])
            if plan and all(s['status']=='done' for s in plan) and b['status']=='unknown':
                card['status'] = 'done'
            elif not b.get('ended') and group[owner]['turn']==turn:
                current = group[owner]
                if current['status'] in ('approval','input') or (
                    current['action'] in ('input','agents','approval') and current['status'] in ('active','recent')):
                    card['status'] = 'waiting'
                elif current['status']=='active':
                    card['status'] = 'working'
        for edge in b['events'].values():
            sender = resolve(edge['sender'],group[owner])
            dest = resolve(edge['receiver'],group[owner]) if edge['receiver'] else None
            if sender not in group or sender == dest:
                card['partial'] = True
                continue
            if edge['receiver'] and dest not in group:
                # The delegation is confirmed but the target is not a known project member.
                card['partial'] = True
                dest = None
            step = ids.get(edge['step'],'')
            if not step and not plan and edge['kind']=='delegate':
                step = _key('assignment',edge['id'])
                steps.append(dict(id=step,parent='',title='',source='assignment',status='unknown',
                                  members=[_member(group[dest])] if dest else [],stamp=edge['stamp']))
            elif step and dest and edge['kind']=='delegate':
                row = next(s for s in steps if s['id']==step)
                if _member(group[dest]) not in row['members']:
                    row['members'].append(_member(group[dest]))
            events[edge['id']] = dict(edge,step=step,sender=_member(group[sender]),
                                      receiver=_member(group[dest]) if dest else None)
    if not card['title'] and len(steps)==1:
        card['title'] = steps[0]['title']
    if card['status']=='done' and (card['partial'] or any(s['status']!='done' for s in steps)):
        card['status'] = 'unknown'
    if len(steps)>MAX_STEPS or len(events)>MAX_EVENTS:
        card['partial'] = True
    card['steps'] = steps[:MAX_STEPS]
    known = {s['id'] for s in card['steps']}
    for row in card['steps']:
        if row['parent'] not in known:
            row['parent'] = ''
        if row['status']=='working' and (card['status'] in ('stopped','failed') or
                                         group[session]['turn']!=turn or group[session]['status']=='idle' or
                                         now-row['stamp']>RECENT and card['status']!='working'):
            row['status'] = 'unknown'
    card['events'] = sorted(events.values(),key=lambda e:(e['stamp'],e['id']))[-MAX_EVENTS:]
    for e in card['events']:
        if e['step'] not in known:
            e['step'] = ''
    return card


def project(records, group, resolve, now, opencode):
    grouped = {}
    for owner, state in records.items():
        session = state['session']
        if session not in group or group[session]['actor']:
            continue
        for b in state['_missions'].values():
            grouped.setdefault(('codex',session,b['turn']),[]).append((owner,b))
    for session, bucket in opencode.items():
        if session in group and not group[session]['actor']:
            grouped['opencode',session,bucket['turn']] = [(session,bucket)]
    families = {}
    for key, item in group.items():
        families.setdefault(item['session'],{})[key] = item
    cards = []
    for key, items in grouped.items():
        # Child-only data cannot establish an independent root request.
        if not any(owner==key[1] for owner,_ in items):
            continue
        cards.append(_card(*key,items,families[key[1]],resolve,now))
    return cards


def opencode_turn(turn, owner, start, end):
    bucket = _new(turn,start)
    _record(bucket,'start',owner,'',start)
    if end:
        _record(bucket,'stop',owner,'',end)
        bucket['ended'] = True
    return bucket


def opencode_event(bucket, edge):
    _record(bucket,edge['kind'],edge['sender'],edge['receiver'],edge['stamp'])


def messages(local_project, roots, ref, card):
    """Resolve text only for linked events, without modifying the saved projection."""
    import conversations
    if not local_project or os.getenv('OFFICE_PLAN_TITLES')=='0':
        return card
    result = dict(card,events=[dict(e) for e in card['events']])
    pairs = {}
    for event in result['events']:
        if event['step'] and event['sender'] and event['receiver'] and event['kind'] in ('delegate','send','reply'):
            pair = tuple(sorted((_id(event['sender']),_id(event['receiver']))))
            pairs.setdefault(pair,{})[event['id']] = event
    for i, ((a,b),targets) in enumerate(pairs.items()):
        if i >= 16:
            result['partial'] = True
            break
        data = conversations.read(local_project.chat,roots,ref,a,b,mission=(card['session'],card['turn']))
        if data.get('partial'):
            result['partial'] = True
        seen = set()
        for row in data['rows']:
            peer = b if row['sender']==a else a
            kinds = ('delegate',) if row['kind']=='delegate' else ('send','reply')
            for kind in kinds:
                key = _key(kind,row['sender'],peer,row.get('_call') or row['stamp'])
                if key not in targets:
                    continue
                target = targets[key]
                if key in seen:
                    target.pop('text',None)
                    target['hidden'] = True
                else:
                    for field in ('text','hidden','encrypted'):
                        if field in row:
                            target[field] = row[field]
                seen.add(key)
    # Labels belong only to this authorized detail response. Never copy
    # message text into the collector's projection or the seven-day archive.
    assignments = {e['step']:e for e in result['events'] if e['step'] and e['kind']=='delegate'}
    result['steps'] = [dict(step) for step in card['steps']]
    for step in result['steps']:
        if step['source']!='assignment' or step['title']:
            continue
        event = assignments.get(step['id'], {})
        if event.get('encrypted') or event.get('hidden') or not event.get('text'):
            continue
        text = event['text']
        label = task_details.assignment(text)
        if not label:
            label = task_details.public_line(text.splitlines()[0])
        if label and '[…]' not in label:
            step['title'] = label
    return result
