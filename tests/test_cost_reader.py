"""Accounting tests with local synthetic sources only."""
import json
import os
import sqlite3
import tempfile
import unittest
from contextlib import closing
from datetime import datetime
from pathlib import Path
from unittest.mock import patch

import cost_reader


class Costs(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name).resolve()
        (self.home/'sessions').mkdir()
        self.roots = {k:str(self.home/k) for k in ('A','B')}
        for folder in self.roots.values():
            (Path(folder)/'.git').mkdir(parents=True)
        self.db = self.home/'test.db'
        env = patch.dict(os.environ, OPENCODE_DB=str(self.db), OFFICE_PLAN_TITLES='1')
        env.start()
        self.addCleanup(env.stop)
        self.start = datetime.now().replace(hour=12,minute=0,second=0,microsecond=0).timestamp()
        self.now = self.start + 200
        self.addCleanup(cost_reader._cache.clear)

    def scan(self, details=True):
        return cost_reader.read(self.home, self.roots, {'A'}, self.now, details)['A']

    def event(self, at, event, agent='main', kind='event_msg', **data):
        path = self.home/'sessions'/('rollout-'+agent+'.jsonl')
        with path.open('a') as f:
            f.write(json.dumps(dict(timestamp=self.start+at, type=kind, payload=dict(type=event, **data)))+'\n')

    def session(self, agent='main', project='A', created=0, **extra):
        self.event(created, '', agent, 'session_meta', id=agent, cwd=self.roots[project],
                   model_provider='openai', **extra)

    def usage(self, at, total, agent='main', **extra):
        self.event(at, 'token_count', agent, info=dict(total_token_usage=dict(total_tokens=total)), **extra)

    def test_duplicates_late_and_restart(self):
        self.session()
        self.usage(1,20)
        self.usage(4,45)
        self.usage(5,45)
        first = self.scan()
        self.assertEqual([x['total'] for x in first if not x['limitsOnly']], [20,25])
        self.assertEqual(self.scan(),first)
        self.usage(2,30)
        revised = self.scan()
        self.assertEqual([x['total'] for x in revised if not x['limitsOnly']], [20,10,15])
        self.assertEqual(revised[2]['id'],first[1]['id'])
        self.usage(3,45)
        combined = {x['id']:x for x in revised+self.scan()}
        self.assertEqual(sum(x['total'] or 0 for x in combined.values()),45)
        self.usage(6,0)
        self.usage(7,7)
        self.usage(8,True)
        rows = self.scan()
        self.assertEqual(sum(x['total'] or 0 for x in rows),52)
        self.assertTrue(rows[-2]['partial'])
        cost_reader._cache.clear()
        self.assertEqual(self.scan(),rows)

    def test_late_samples_follow_turn_context(self):
        self.session()
        self.event(1,'task_started',turn_id='A')
        self.event(2,'',kind='turn_context',turn_id='A',model='model-A',service_tier='priority')
        self.usage(3,10)
        self.event(4,'task_complete',turn_id='A')
        self.event(5,'task_started',turn_id='B')
        self.event(6,'',kind='turn_context',turn_id='B',model='model-B')
        self.usage(7,40)
        self.scan()
        self.usage(3.5,20,turn_id='A')
        self.usage(3.75,25)
        a,b,c,d = self.scan()
        self.assertEqual([x['total'] for x in (a,b,c,d)], [10,10,5,15])
        for x in (a,b,c):
            self.assertEqual((x['model'], x['task'], x['unsupported']), ('model-A',a['task'],True))
        self.assertEqual((d['model'], d['unsupported']), ('model-B',False))
        self.assertNotEqual(a['task'], d['task'])

    def test_unknown_baseline_and_midnight(self):
        self.session(created=-86400)
        self.usage(1,20)
        self.usage(2,45)
        first, second = self.scan()
        self.assertTrue(first['partial'])
        self.assertIsNone(first['total'])
        self.assertEqual(second['total'],25)

    def test_roles_subagents_and_no_guess(self):
        self.session()
        self.event(1,'task_started',turn_id='request')
        self.event(2,'plan_update',plan=[dict(status='in_progress',step='Check test cases')])
        self.event(3,'user_message',message='never store this')
        self.event(4,'collab_agent_spawn_end',new_thread_id='child',prompt='never store this')
        self.usage(5,30)
        self.event(6,'task_complete',turn_id='request')
        for child in ('child','other','unassigned'):
            self.session(child, parent_thread_id='main',agent_role='qa')
            self.event(5,'task_started',child,turn_id='step',root_turn_id='request' if child=='other' else '')
            self.usage(6,10,child)
        self.session('remote','B')
        self.usage(1,100,'remote')
        rows = self.scan()
        self.assertEqual(len(rows),4)
        self.assertEqual(len({x['agent'] for x in rows}),4)
        self.assertEqual(len({x['chat'] for x in rows}),1)
        self.assertEqual(sum(x['total'] for x in rows if x['task']),50)
        self.assertEqual(len({x['task'] for x in rows if x['task']}),1)
        self.assertNotIn('never store',str(rows))
        self.assertIn('Check test cases',str(rows))
        self.assertNotIn('Check test cases',str(self.scan(False)))
        self.event(7,'plan_update',turn_id='request',plan=[dict(status='in_progress',step='secret password')])
        self.assertNotIn('secret',str(self.scan()))

    def test_cache_model_and_subscription(self):
        self.session()
        self.event(1,'turn_started',turn_id='T')
        self.event(2,'','main','turn_context',turn_id='T',model='sample-model')
        usage = dict(total_tokens=1200,input_tokens=1000,cached_input_tokens=600,
                     output_tokens=200,reasoning_output_tokens=190)
        self.event(3,'token_count',info=dict(total_token_usage=usage),
                   rate_limits=dict(plan_type='plus',primary=dict(used_percent=44,window_minutes=300),
                                    secondary=dict(used_percent=70,window_minutes=10080)))
        row, = self.scan()
        self.assertEqual([row[k] for k in cost_reader.FIELDS],[1200,400,600,0,200])
        self.assertEqual(row['model'],'sample-model')
        self.assertEqual(row['billing'],'subscription')
        self.assertEqual([w['used'] for w in row['limits']],[44,70])
        self.event(4,'turn_started',turn_id='X')
        self.usage(5,1230)
        self.assertEqual(self.scan()[-1]['model'],'')
        self.assertEqual(self.scan()[-1]['billing'],'unknown')

    def test_typed_and_standalone(self):
        self.session(auth_mode='api_key')
        self.event(1,'turn_started',turn_id='T')
        self.event(2,'','main','token_usage_record',thread_id='main',model='sample',
                   turn_id='T',root_turn_id='T',usage=dict(total_tokens=5),
                   thread_token_usage=dict(total_tokens=5))
        self.usage(3,5)
        self.event(4,'rate_limits',plan_type='pro',primary=dict(window_minutes=300,used_percent=50))
        rows = self.scan()
        self.assertEqual(sum(r['total'] or 0 for r in rows),5)
        self.assertEqual(rows[0]['billing'],'api')
        self.assertTrue(rows[-1]['limitsOnly'])
        self.assertEqual(rows[-1]['limits'][0]['used'],50)

    def test_lagging_snapshots_keep_limits_without_recounting_typed_usage(self):
        self.session(auth_mode='api_key')
        self.event(1,'task_started',turn_id='T')

        def counts(n):
            return dict(total_tokens=n, input_tokens=n-2, cached_input_tokens=n-4, output_tokens=2)

        def add(*parts):
            return {k:sum(p[k] for p in parts) for k in parts[0]}

        def typed(at, total, last):
            self.event(at,'','main','token_usage_record',thread_id='main',turn_id='T',
                       usage=last,thread_token_usage=total)

        def snapshot(at, total, last):
            self.event(at,'token_count',info=dict(total_token_usage=total,last_token_usage=last),
                       rate_limits=dict(plan_type='pro',primary=dict(window_minutes=300,used_percent=at)))

        a,b,c,d = map(counts, (100,200,30,40))
        typed(2,a,a)
        snapshot(3,a,a)
        typed(4,add(a,b),b)
        # A context update repeats the previous snapshot, then both streams
        # advance by identical increments from different cumulative baselines.
        snapshot(5,a,dict(total_tokens=12,input_tokens=0,cached_input_tokens=0,output_tokens=0))
        snapshot(7,add(a,c),c)
        before = self.scan()
        typed(6,add(a,b,c),c)
        typed(8,add(a,b,c,d),d)
        snapshot(9,add(a,c,d),d)
        self.event(10,'task_complete',turn_id='T')
        rows = self.scan()
        self.assertTrue({r['id'] for r in before} <= {r['id'] for r in rows})
        self.assertEqual([r['total'] for r in rows if not r['limitsOnly']], [100,200,30,40])
        self.assertEqual([r['limits'][0]['used'] for r in rows if r['limits']], [3,5,7,9])
        self.assertTrue(all(r['done'] and not r['partial'] and r['billing']=='subscription' for r in rows))
        self.assertEqual(sum(r['read'] or 0 for r in rows), 354)
        cost_reader._cache.clear()
        self.assertEqual(self.scan(),rows)
        # A lower snapshot with a different increment still leaves a gap.
        typed(11,add(a,b,c,d,c),c)
        snapshot(12,counts(15),counts(15))
        self.usage(13,22)
        reset, after = self.scan()[-2:]
        self.assertTrue(reset['partial'])
        self.assertEqual(after['total'],7)

    def opencode_db(self):
        with closing(sqlite3.connect(self.db)) as db:
            db.executescript('''
                CREATE TABLE session_v2(id,parent_id,directory,agent,time_updated,time_archived);
                CREATE TABLE session_message(id,session_id,type,seq,time_updated,time_created,data);
                CREATE TABLE session_part(session_id,message_id,type,ordinal,time_updated,data);
            ''')

    def test_opencode_reused_child(self):
        self.opencode_db()
        t = int(self.start*1000)
        with closing(sqlite3.connect(self.db)) as db:
            for sid, parent in [('root',None),('child','root')]:
                db.execute("INSERT INTO session_v2 VALUES (?,?,?,'qa',?,NULL)",
                           (sid,parent,self.roots['A'],t))
                for i in (1,2):
                    data = dict(parentID='req'+str(i), tokens=dict(total=10*i))
                    db.execute("INSERT INTO session_message VALUES (?,?,'assistant',?,?,?,?)",
                               (sid+str(i),sid,i,t+i,t+i,json.dumps(data)))

            def link(mid, metadata, target, at=t):
                state = dict(status='completed',metadata=metadata,input=target)
                db.execute("INSERT INTO session_part VALUES ('root',?,'tool',1,?,?)",
                           (mid,at,json.dumps(dict(name='subagent',state=state))))
                db.commit()

            child = dict(sessionID='child')
            link('root1',child,{})
            original = self.scan()
            root = cost_reader.anon('opencode:root')
            first = next(r['task'] for r in original if r['agent']==root and r['total']==10)
            self.assertTrue(first)
            self.assertEqual(sum(r['total'] for r in original if r['task']==first),40)
            for mid, metadata, target in [('root2',child,child),('root2',{},child),
                                          ('root2',dict(sessionID='other'),child),
                                          ('root2',child,dict(sessionID='other')),('missing',child,{})]:
                with self.subTest(mid=mid,metadata=metadata,target=target):
                    db.execute("DELETE FROM session_part WHERE message_id!='root1'")
                    link(mid,metadata,target)
                    rows = self.scan()
                    self.assertEqual({r['chat'] for r in rows},{root})
                    self.assertEqual({r['id'] for r in original},{r['id'] for r in rows})
                    self.assertEqual(sum(r['total'] for r in rows),60)
                    self.assertEqual(sum(r['total'] for r in rows if r['task']==first),10)
                    self.assertEqual(sum(r['total'] for r in rows if not r['task']),30)
                    self.assertTrue(all(not r['task'] for r in rows if r['agent']!=root))
            # A send cannot establish a delegation when the original has aged out.
            db.execute('DELETE FROM session_part')
            link('root1',child,{},t-7*86400*1000)
            link('root2',child,child)
            self.assertTrue(all(not r['task'] for r in self.scan() if r['agent']!=root))

    def test_opencode_updates(self):
        self.opencode_db()
        t = int(self.start*1000)
        with closing(sqlite3.connect(self.db)) as db:
            db.execute("INSERT INTO session_v2 VALUES ('s',NULL,?,'qa',?,NULL)", (self.roots['A'],t))
            data = dict(model=dict(id='test/model',providerID='openrouter'),time=dict(completed=t),
                        tokens=dict(input=100,output=20,reasoning=10,cache=dict(read=20,write=2)))
            db.execute("INSERT INTO session_message VALUES ('m','s','assistant',1,?,?,?)",(t,t-1,json.dumps(data)))
            db.execute("INSERT INTO session_part VALUES ('s','m','tool',1,?,?)",
                       (t,json.dumps(dict(name='patch',output='secret'))))
            db.commit()
            row, = self.scan()
            self.assertEqual([row[k] for k in cost_reader.FIELDS],[152,100,20,2,30])
            self.assertEqual(row['provider'],'openrouter')
            self.assertEqual(row['model'],'test/model')
            self.assertEqual(row['actions'],['edit'])
            self.assertEqual(row['billing'],'unknown')
            self.assertFalse(row['task'])
            self.assertNotIn('secret',str(row))
            data['tokens']['input'] = 120
            db.execute("UPDATE session_message SET data=?", (json.dumps(data),))
            db.commit()
            self.now += 90000
            updated, = self.scan()
            self.assertEqual(updated['id'],row['id'])
            self.assertEqual(updated['total'],172)
