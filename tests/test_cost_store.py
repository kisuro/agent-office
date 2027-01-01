"""Private cost history, dated prices and local API, with synthetic inputs only."""
from contextlib import nullcontext
import importlib.util
import json
import os
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import httpx

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import cost_store as store

NOW = 1_800_000_000
RATE = dict(provider='openrouter', model='example/small', remove=False, confirmApi=False,
            input=2, read=.5, write=None, output=8)


def record(**fields):
    return dict(dict(id='sample', source='codex', stamp=NOW, agent='alpha', task='test',
                     chat='demo', role=1, provider='openrouter', model='example/small',
                     billing='api', total=1200, input=400, read=600, write=0, output=200,
                     partial=False, done=True, limits=[], actions=['edit'], description='Add tests'),
                **fields)


def snapshot(db, details=True, now=NOW):
    return store.report(db, 'owner', {'project':'binding'}, now, details)


def save(db, *events, now=NOW):
    store.save(db, {'local':'binding'}, {'local':events}, now, True)


class History(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name)

    def test_upserts_and_redaction(self):
        with store.database(self.home) as db:
            save(db, record(raw='sensitive'), record(raw='sensitive'))
            self.assertNotIn('sensitive', db.execute('SELECT payload FROM usage').fetchone()[0])
            self.assertEqual(len(snapshot(db)['records']), 1)
        with store.database(self.home) as db:
            save(db, record(done=False), record(stamp=NOW-1, done=True))
            self.assertFalse(snapshot(db)['records'][0]['done'])
            self.assertEqual(snapshot(db, False)['records'][0]['description'], '')
            save(db, record())
            self.assertEqual(snapshot(db)['records'][0]['description'], '')
            save(db, record(limitsOnly=True, total=None))
            self.assertEqual(snapshot(db)['records'], [])
            save(db, record(id='new', stamp=NOW+1), now=NOW+1)
            self.assertEqual(snapshot(db, now=NOW+1)['records'][0]['description'], 'Add tests')
            old = snapshot(db, now=NOW+7*store.DAY+2)['records'][0]
            self.assertEqual((old['description'], old['total']), ('', 1200))
            self.assertEqual(snapshot(db, now=NOW+30*store.DAY+2)['records'], [])

    def test_bridge_local_bindings(self):
        import bridge
        local = 'http://127.0.0.1:8787'
        projects = {'a': dict(root='demo', key='one', url=local),
                    'b': dict(root='other', key='two', url='https://example.org')}
        from unittest.mock import Mock
        reader = SimpleNamespace(read=Mock(return_value={'a':[record()], 'b':[record(id='other')]}))
        with patch.object(bridge, 'current', return_value={'projects':projects}), \
                patch.dict(sys.modules, cost_reader=reader), patch.object(store.time, 'time', return_value=NOW), \
                patch.object(bridge.time, 'sleep', side_effect=StopIteration), self.assertRaises(StopIteration):
            bridge.watch_costs(self.home, local)
        self.assertEqual(reader.read.call_args.args[2], {'a'})
        with store.database(self.home) as db:
            self.assertEqual(db.execute('SELECT id FROM usage').fetchall(), [('sample',)])

    def test_disabled_sessions_purge_without_scanning(self):
        with store.database(self.home) as db:
            save(db,record())
        from unittest.mock import Mock
        reader = SimpleNamespace(read=Mock())
        with patch.dict(os.environ, OFFICE_SESSIONS='0'), patch.dict(sys.modules, cost_reader=reader), \
                patch.object(store.time,'time',return_value=NOW):
            store.collect(self.home,self.home,{'local':'root'},{'local':'binding'})
        reader.read.assert_not_called()
        with store.database(self.home) as db:
            self.assertEqual(snapshot(db)['records'][0]['description'], '')

    def test_component_prices_and_unknowns(self):
        self.assertAlmostEqual(store.estimate(record(), RATE), .0027)
        for changes in (dict(total=1800), dict(read=None), dict(partial=True), dict(unsupported=True),
                        dict(billing='unknown'), dict(billing='subscription')):
            self.assertIsNone(store.estimate(record(**changes), RATE))
        self.assertIsNone(store.estimate(record(), dict(RATE, read=None)))
        confirmed = dict(RATE, confirmApi=True)
        self.assertAlmostEqual(store.estimate(record(billing='unknown'), confirmed), .0027)
        self.assertIsNone(store.estimate(record(billing='subscription'), confirmed))
        self.assertIsNone(store.estimate(record(billing='unknown', unsupported=True), confirmed))

    def test_catalog(self):
        pricing = dict(prompt='0.000002', completion='0.000008', input_cache_read='0.0000005')
        model = dict(id='example/small', pricing=pricing)
        data = dict(data=[dict(id='~example/small-latest', pricing=pricing), model,
                          dict(id='automatic', pricing=dict(prompt='-1', completion='-1'))])
        prices = store.catalog(data)
        self.assertEqual(prices, {'example/small':dict(input=2., output=8., read=.5, write=None)})
        for bad in [dict(currency='EUR'), dict(request='1'), dict(prompt='nan'),
                    dict(prompt=True), dict(completion='-2'), dict(tiers=[{}])]:
            with self.assertRaises(ValueError):
                store.catalog(dict(data=[dict(model, pricing={**pricing, **bad})]))
        response = httpx.Response(200, json=data, request=httpx.Request('GET', store.CATALOG))
        with patch.object(httpx, 'stream', return_value=nullcontext(response)) as call:
            self.assertEqual(store.download(), prices)
            call.assert_called_once_with('GET', store.CATALOG, timeout=8, follow_redirects=False, trust_env=False)

    def test_price_timeline(self):
        prices = {'example/small':dict(input=1., output=4., read=.25, write=None)}
        with patch.object(store, 'download', return_value=prices), patch.object(store.time, 'time', return_value=NOW-5):
            store.refresh(self.home)
        with patch.object(store, 'download', side_effect=ValueError):
            store.refresh(self.home)
        with store.database(self.home) as db:
            self.assertTrue(snapshot(db)['refreshFailed'])
            self.assertEqual(snapshot(db)['updated'], NOW-5)
            store.override(db, 'owner', RATE, NOW-4)
            db.execute('INSERT INTO catalogs VALUES(?,?)', (NOW-3, json.dumps(
                {'example/small':dict(input=0., output=0., read=0., write=0.)})))
            self.assertEqual(len(snapshot(db)['rates']), 2)
            store.override(db, 'owner', dict(RATE, remove=True), NOW-1)
            save(db, *(record(id=str(i), stamp=NOW+i) for i in (-6, -5, -4, -2, 0)))
            result = snapshot(db)
            self.assertEqual(len(result['rates']), 1)
            self.assertEqual([r['cost'] for r in result['records']], [None, .00135, .0027, .0027, 0])
            self.assertEqual([r['rateSource'] for r in result['records']],
                             ['reference', 'official', 'manual', 'manual', 'official'])
            first = result['records'][0]
            self.assertEqual((first['rateStamp'], first['referenceCost']), (NOW-5, .00135))
            self.assertEqual(store.report(db, 'other', {}, NOW, True)['records'], [])
            self.assertEqual(store.report(db, 'other', {'project':'new'}, NOW, True)['records'], [])

    def test_reference_prices_and_long_prompts(self):
        pricing = dict(prompt='0.000002', completion='0.000008', input_cache_read='0.0000005',
                       overrides=[dict(min_prompt_tokens=1500, prompt='0.000006'),
                                  dict(min_prompt_tokens=1000, prompt='0.000004', completion='0.000012')])
        timed = dict(pricing, overrides=[dict(utc_start=700, prompt='0.000009')])
        prices = store.catalog(dict(data=[dict(id='openai/small', pricing=pricing),
                                          dict(id='other/small', pricing=timed)]))
        self.assertEqual(list(prices), ['openai/small'])

        def sample(key, **extra):
            return dict(record(id=key, provider='openai', model='small', billing='subscription'), **extra)

        with store.database(self.home) as db:
            db.execute('INSERT INTO catalogs VALUES(?,?)', (NOW-1, json.dumps(prices)))
            save(db, sample('A', stamp=NOW-30),
                 sample('B', model='openai/small', billing='unknown', source='opencode', total=1201, read=601),
                 sample('C', total=2000, input=1200),
                 sample('D', provider='other'), sample('E', provider='other', model='openai/small'),
                 sample('F', partial=True), sample('G', model=''), sample('H', unsupported=True),
                 sample('I', provider='openrouter', model='openai/small', billing='unknown'))
            result = snapshot(db)
            self.assertTrue(all(r['cost'] is None for r in result['records']))
            self.assertEqual([r['referenceCost'] for r in result['records']],
                             [.0027, .0043005, .0091, None, None, None, None, None, .0027])
            self.assertEqual(result['records'][0]['billing'], 'subscription')
            self.assertEqual(result['records'][0]['rateStamp'], NOW-1)
            self.assertIn(('openai', 'small'), [(r['provider'], r['model']) for r in result['rates']])
            store.override(db, 'owner', dict(RATE, provider='openai', model='small', input=1), NOW-1)
            save(db, sample('J', billing='api'), sample('K'))
            manual, subscription = snapshot(db)['records'][-2:]
            self.assertEqual((manual['cost'], manual['referenceCost'], manual['rateSource']), (.0023, None, 'manual'))
            self.assertEqual((subscription['cost'], subscription['referenceCost']), (None, .0027))

    def test_expired_catalog_is_not_used_for_new_usage(self):
        prices = {'openai/small': dict(input=2, read=.5, write=None, output=8)}
        with store.database(self.home) as db:
            db.execute('INSERT INTO catalogs VALUES(?,?)', (NOW-2*store.DAY, json.dumps(prices)))
            save(db, record(provider='openai', model='small', billing='subscription'))
            row, = snapshot(db)['records']
            self.assertIsNone(row['referenceCost'])
            self.assertIsNone(row['cost'])

    def test_refresh_interval(self):
        with store.database(self.home) as db, patch.object(store.threading, 'Thread') as launch, \
                patch.dict(os.environ, OFFICE_COST_REFRESH='1'):
            store.schedule(db, self.home, NOW)
            store.schedule(db, self.home, NOW+1)
            store.schedule(db, self.home, NOW+store.DAY)
            self.assertEqual(launch.call_count, 2)
            db.execute("REPLACE INTO settings VALUES('failed',1)")
            store.schedule(db, self.home, NOW+store.DAY+1)
            self.assertEqual(launch.call_count, 2)
            store.schedule(db, self.home, NOW+store.DAY+300)
            self.assertEqual(launch.call_count, 3)
            with patch.dict(os.environ, OFFICE_COST_REFRESH='0'):
                store.schedule(db, self.home, NOW+3*store.DAY)
            self.assertEqual(launch.call_count, 3)


class LocalAPI(unittest.IsolatedAsyncioTestCase):
    async def test_owner_gate(self):
        with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, HOME=tmp, USERPROFILE=tmp,
                OFFICE_DATA=tmp, CODEX_HOME=tmp, OFFICE_ORIGIN='', OFFICE_COST_REFRESH='0',
                OFFICE_PLAN_TITLES='1'):
            del os.environ['OFFICE_ORIGIN']
            spec = importlib.util.spec_from_file_location('test_server_costs', ROOT/'server.py')
            server = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(server)
            import bridge
            server.LOCAL_SETUP = True
            with server.db(True) as db:
                db.execute("INSERT INTO users VALUES(1,'owner','',1,NULL)")
                db.execute("INSERT INTO users VALUES(2,'guest','',0,NULL)")
                for i in (1, 2):
                    db.execute('INSERT INTO sessions VALUES(?,?,?)', (server.digest(str(i)), i, server.now()+60))
                pid = server.project(db, 1, 'Demo')
                db.execute("UPDATE projects SET device=?", (server.digest('synthetic'),))
            ref = bridge.lib.anon(server.LOCAL)+'-'+pid
            data = dict(url=server.LOCAL, root='demo', key='synthetic')
            key = store.binding(ref, data['root'], server.digest('synthetic'))
            with store.database(server.HOME) as db:
                store.save(db, {ref:key}, {ref:[record(stamp=server.now()-1)]}, server.now(), True)
            client = httpx.AsyncClient(transport=httpx.ASGITransport(app=server.app),
                                       base_url=server.LOCAL, headers={'origin':server.LOCAL, 'x-office':'1'})
            with patch.object(bridge, 'current', return_value={'projects':{ref:data}}):
                async with client:
                    url = '/api/costs'
                    rate = url+'/rate'
                    self.assertEqual((await client.get(url)).status_code, 401)
                    client.cookies.set(server.COOKIE, '2')
                    self.assertEqual((await client.get(url)).status_code, 403)
                    self.assertEqual((await client.post(rate, json=RATE)).status_code, 403)
                    client.cookies.set(server.COOKIE, '1')
                    self.assertEqual((await client.get(url, headers={'Forwarded':'example'})).status_code, 403)
                    self.assertEqual((await client.post(rate, json=dict(RATE, input=-1))).status_code, 422)
                    self.assertEqual((await client.post(rate, json=dict(RATE, input='2'))).status_code, 422)
                    self.assertEqual((await client.post(rate, json=RATE)).status_code, 200)
                    view = (await client.get(url)).json()
                    self.assertEqual(view['records'][0]['description'], 'Add tests')
                    self.assertIsNone(view['records'][0]['cost'])
                    self.assertEqual(view['rates'][0]['model'], RATE['model'])
                    os.environ['OFFICE_PLAN_TITLES'] = '0'
                    self.assertEqual((await client.get(url)).json()['records'][0]['description'], '')
                    data['root'] = 'another'
                    self.assertEqual((await client.get(url)).json()['records'], [])
                    data['key'] = 'revoked'
                    self.assertEqual((await client.get(url)).json()['projects'], [])
                    server.LOCAL_SETUP = False
                    self.assertEqual((await client.get(url)).status_code, 403)
