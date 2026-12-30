"""Simulated OIDC callback. No OpenAI calls."""
from pathlib import Path
from unittest.mock import patch
import os,sys,tempfile,unittest
from fastapi.testclient import TestClient
from urllib.parse import urlparse,parse_qs
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import identity

class Oidc(unittest.TestCase):
    def test_browser_binding(self):
        import server
        with tempfile.TemporaryDirectory() as d,patch.object(server,'HOME',Path(d)),patch.object(server,'LOGIN',True),patch.object(server,'ORIGIN','https://office.example'),patch.object(server,'SECURE',True),patch.object(server,'COOKIE','__Host-office'),patch.object(identity,'begin',lambda origin,state,n,v:'https://auth.openai.com/?state='+state),patch.object(identity,'finish',lambda *args:'verified-subject'):
            with server.db() as c:
                c.executescript('CREATE TABLE users(id INTEGER PRIMARY KEY,name TEXT UNIQUE COLLATE NOCASE,pwd TEXT,admin INTEGER,oid TEXT UNIQUE); CREATE TABLE sessions(hash TEXT PRIMARY KEY,uid INTEGER,until REAL); CREATE TABLE oidc(hash TEXT PRIMARY KEY,browser TEXT,nonce TEXT,verifier TEXT,uid INTEGER,until REAL); CREATE TABLE invites(hash TEXT PRIMARY KEY,admin INTEGER,until REAL); CREATE TABLE events(stamp REAL); CREATE TABLE snapshots(stamp REAL); CREATE TABLE macs(uid INTEGER,key TEXT); CREATE TABLE projects(id TEXT PRIMARY KEY,uid INTEGER,name TEXT,device TEXT,beat REAL);')
            def client():return TestClient(server.app,base_url=server.ORIGIN,headers={'Origin':server.ORIGIN,'X-Office':'1'},follow_redirects=False)
            a,b=client(),client()
            def start():
                loc=a.post('/api/oidc',json={}).json()['url']
                return '/auth/openai/callback?code=ok&state='+parse_qs(urlparse(loc).query)['state'][0]
            iv=server.bootstrap().split('=')[-1]
            self.assertEqual(a.post('/api/login',json={'name':'demo','password':'test-account-123','invite':iv}).status_code,200)
            url=start()
            self.assertEqual(b.get(url).headers['location'],'/#auth-error')
            self.assertEqual(a.get(url).headers['location'],'/')
            self.assertTrue(a.get('/api/me').json()['linked'])
            self.assertEqual(a.get(url).headers['location'],'/#auth-error')
            a.post('/api/logout',json={})
            self.assertEqual(a.get(start()).headers['location'],'/')
            self.assertEqual(a.get('/api/me').json()['name'],'demo')
            a.close();b.close()
if __name__=='__main__':
    with tempfile.TemporaryDirectory() as d:
        os.environ['OFFICE_DATA']=d
        unittest.main()
