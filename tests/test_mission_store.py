"""Synthetic local archive tests. No session files or real project configuration."""
from pathlib import Path
import tempfile
import unittest

import mission_store as store


class Archive(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.key = ('demo', 'internal-path', 'local-device')
        self.now = 2 * store.WEEK
        self.step = dict(id='b'*16, parent='', title='Build form', status='working',
                         source='plan', stamp=self.now, members=[])
        self.event = dict(id='c'*16, step='', stamp=self.now, kind='delegate', receiver=None,
                          sender=dict(session='a'*16, actor='', role=0, text='excluded'))
        self.card = dict(id='d'*16, session='a'*16, turn='e'*16, title='Demo', stamp=self.now,
                         status='working', partial=False, steps=[self.step], events=[self.event])

    def save(self, *cards):
        store.save(self.folder, {self.key:list(cards)}, self.now, lambda: {'demo':'local-device'})

    def read(self):
        return store.read(self.folder, self.key, self.now, mid=self.card['id'])

    def test_scope_and_projection(self):
        self.event['text'] = 'excluded'
        self.step.update(title='password=excluded', command='excluded')
        self.save(dict(self.card, id='invalid'), dict(self.card, prompt='excluded'))
        self.assertEqual(self.read()['steps'][0]['title'], '')
        data = (self.folder/'missions.sqlite3').read_bytes()
        for content in (b'excluded', b'internal-path', b'local-device'):
            self.assertNotIn(content, data)
        for key in (('demo', 'other', 'local-device'), ('demo', 'internal-path', 'new')):
            self.assertFalse(store.read(self.folder, key, self.now)['rows'])
        store.forget(self.folder, 'demo')
        store.save(self.folder, {self.key:[self.card]}, self.now, lambda: {})
        self.assertIsNone(self.read())

    def test_live_labels_stay_out_of_archive(self):
        self.card['title'] = 'Check https://example.org/navigation'
        self.step['title'] = 'Review web/app.js:14'
        self.save(self.card)
        live = store.read(self.folder, self.key, self.now, mid=self.card['id'], live=[self.card])
        self.assertEqual(live['title'], self.card['title'])
        self.assertEqual(live['steps'][0]['title'], self.step['title'])
        self.assertEqual(self.read()['title'], '')
        self.assertEqual(self.read()['steps'][0]['title'], '')
        stale = store.read(self.folder, self.key, self.now, mid=self.card['id'],
                           live=[dict(self.card, stamp=self.now-1)])
        self.assertEqual(stale['steps'][0]['title'], '')
        self.assertNotIn(b'web/app.js', (self.folder/'missions.sqlite3').read_bytes())

    def test_late_event_and_expiry(self):
        self.save(self.card)
        self.now += 1
        linked = dict(self.event, step=self.step['id'])
        later = dict(self.card, events=[linked], stamp=self.now, status='done')
        self.save(later, later, self.card)
        self.assertEqual(self.read()['status'], 'done')
        self.assertEqual([e['step'] for e in self.read()['events']], [self.step['id']])
        self.save(dict(later, partial=True, steps=[], events=[]))
        self.assertEqual(len(self.read()['steps']), 1)
        self.now += store.WEEK - 1
        card = self.read()
        self.assertTrue(card['partial'])
        self.assertEqual(card['events'], [])
        self.assertEqual(card['steps'], [])
        store.save(self.folder, {}, self.now, lambda: {})
        self.assertNotIn(b'Build form', (self.folder/'missions.sqlite3').read_bytes())
        self.now += 1
        self.save(later)
        self.assertIsNone(self.read())

    def test_restart_requires_current_evidence(self):
        self.save(self.card)
        self.assertEqual(self.read()['status'], 'unknown')
        self.assertEqual(self.read()['steps'][0]['status'], 'unknown')
        live = store.read(self.folder, self.key, self.now, mid=self.card['id'], live=[self.card])
        self.assertEqual(live['status'], 'working')
        self.assertEqual(live['steps'][0]['status'], 'working')

    def test_request_order_and_pages(self):
        self.save(*(dict(self.card, id=f'{i:016x}', started=self.now-i)
                    for i in range(store.PAGE + 1)))
        first = store.read(self.folder, self.key, self.now)
        self.assertTrue(first['more'])
        self.assertEqual(len(first['rows']), store.PAGE)
        self.assertNotIn('steps', first['rows'][0])
        last = store.read(self.folder, self.key, self.now, store.PAGE)
        self.assertFalse(last['more'])
        self.assertEqual(last['rows'][0]['started'], self.now-store.PAGE)
