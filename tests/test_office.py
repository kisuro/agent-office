"""Integration tests. No account credentials or existing repositories required."""
import os,sys,subprocess,tempfile,time,socket,json,shlex,unittest,threading
from pathlib import Path
from unittest.mock import patch
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
tmp=tempfile.TemporaryDirectory(prefix='office test ')
HOME=Path(tmp.name).resolve()
os.environ.update(USERPROFILE=str(HOME),HOME=str(HOME),CODEX_HOME=str(HOME/'codex'),OFFICE_DATA=str(HOME/'server'))
for k in ('OFFICE_ORIGIN','OFFICE_INGEST_ORIGIN','OPENAI_CLIENT_ID','OFFICE_CONTAINER'):os.environ.pop(k,None)
with socket.socket() as sock:
    sock.bind(('127.0.0.1',0))
    os.environ['PORT']=str(sock.getsockname()[1])
import server,bridge,identity,httpx,uvicorn
url=server.ORIGIN
class Office(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.srv=uvicorn.Server(uvicorn.Config(server.app,host='127.0.0.1',port=server.PORT,log_level='error',access_log=False))
        cls.t=threading.Thread(target=cls.srv.run,daemon=True);cls.t.start()
        for _ in range(100):
            if cls.srv.started:break
            time.sleep(.04)
        cls.owner=cls.client();cls.member=cls.client()
        cls.start=server.bootstrap().split('=')[-1]
        cls.creds=dict(name='owner',password='private-system-pass')
        assert cls.owner.post('/api/login',json={**cls.creds,'invite':cls.start}).status_code==200
        assert cls.owner.get('/api/me').json()['projects']==[]
        cls.pid,cls.pid2=[cls.owner.post('/api/projects',json={'name':name}).raise_for_status().json()['id']
                          for name in ('Catalog','Inventory')]
        cls.path='/api/projects/'+cls.pid
        iv=cls.owner.post('/api/invite',json={}).json()['url'].split('=')[-1]
        assert cls.member.post('/api/login',json=dict(name='member',password='member-test-pass',invite=iv)).status_code==200
    @classmethod
    def tearDownClass(cls):
        cls.owner.close();cls.member.close();cls.srv.should_exit=True;cls.t.join(10);tmp.cleanup()
    @staticmethod
    def client():
        return httpx.Client(base_url=url,headers={'Origin':url,'X-Office':'1'},trust_env=False)
    def test_accounts(self):
        with self.client() as c:
            self.assertEqual(c.get(self.path).status_code,401)
            self.assertEqual(c.post('/api/login',json={**self.creds,'invite':self.start}).status_code,403)
            self.assertEqual(c.post('/api/login',json={**self.creds,'password':'a wrong password'}).status_code,403)
            self.assertEqual(c.post('/api/login',json=self.creds).status_code,200)
            self.assertEqual(c.post('/api/logout',json={}).status_code,200)
            self.assertEqual(c.get(self.path).status_code,401)
        self.assertEqual(self.member.get(self.path).status_code,404)
        for act in ('pair','delete','revoke'):
            self.assertEqual(self.member.post(self.path+'/'+act,json={}).status_code,404)
        self.assertEqual(self.member.post('/api/invite',json={}).status_code,403)
        self.assertEqual(self.owner.post('/api/invite',headers={'Origin':'https://example.org'},json={}).status_code,403)
        self.assertEqual(self.owner.get('/',headers={'Host':'example.org'}).status_code,400)
        for f in ('/','/assets/room.js','/assets/room.webp','/assets/people.webp','/assets/style.css','/assets/app.js'):
            self.assertEqual(self.owner.get(f).status_code,200)
        self.assertEqual(self.owner.get('/assets/server.py').status_code,404)
        self.assertEqual(self.member.get('/api/me').json()['projects'],[])
        p=self.member.post('/api/projects',json={'name':'Мой проект 3'}).json()['id']
        self.assertEqual(self.owner.get('/api/projects/'+p).status_code,404)
        self.assertEqual(self.member.post('/api/projects/'+p+'/delete',json={}).status_code,200)
    def test_api_upgrade_and_restart(self):
        # Build a legacy database in isolation. Re-open it in two fresh server processes.
        import sqlite3
        with tempfile.TemporaryDirectory() as folder:
            env=dict(os.environ, OFFICE_DATA=folder)
            with server.db() as live:
                schema=[row[0] for row in live.execute(
                    "SELECT sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'api_%'")]
            legacy=sqlite3.connect(Path(folder)/'office.db')
            with legacy:
                for sql in schema:legacy.execute(sql)
                legacy.execute("INSERT INTO projects(id,name,device) VALUES('test','Demo','old-key-hash')")
                legacy.execute("INSERT INTO events(pid,source,eid,stamp) VALUES('test','stream','old',?)",(time.time(),))
            legacy.close()
            check="""
import server,source_api
with server.db(True) as c:
    assert c.execute("SELECT device FROM projects WHERE id='test'").fetchone()[0]=='old-key-hash'
    assert c.execute("SELECT source FROM events WHERE eid='old'").fetchone()[0]=='stream'
    now=server.now()
    c.execute("INSERT OR IGNORE INTO api_sources VALUES('src','test','Demo',0,'hash',?)",(now,))
    source=c.execute("SELECT * FROM api_sources WHERE id='src'").fetchone()
    for eid,kind,stamp in [('end','done',now),('late','start',now-5)]:
        source_api.append(c,source,source_api.Event(id=eid,event=kind,stamp=stamp,session='one'),now)
    assert c.execute("SELECT count(*) FROM events WHERE source='api'").fetchone()[0]==2
    assert source_api.participants(c,'test',now)[0]['status']=='idle'
"""
            for _ in range(2):
                subprocess.run([sys.executable,'-c',check],cwd=ROOT,env=env,check=True)

    def test_api_connections(self):
        pid=self.owner.post('/api/projects',json={'name':'Adapters'}).json()['id']
        path='/api/projects/'+pid
        self.addCleanup(self.owner.post,path+'/delete',json={})
        sources=path+'/sources'
        def create(name,remote=False):
            return self.owner.post(sources,json=dict(name=name,remote=remote))
        def feed():
            return self.owner.get(path).raise_for_status().json()
        def auth(source):
            return {'Authorization':'Bearer '+source['key']}
        def send(source,*events,**headers):
            return self.owner.post('/v1/events',headers={**auth(source),**headers},json={'events':events})
        self.assertEqual(self.member.get(sources).status_code,404)
        self.assertEqual(self.member.post(sources,json={'name':'worker'}).status_code,404)
        self.assertEqual(self.owner.post(sources,headers={'Origin':'https://example.org'},json={'name':'worker'}).status_code,403)
        self.assertEqual(create('  ').status_code,422)
        self.assertEqual(create('remote',True).status_code,422)
        first=create('First').raise_for_status().json()
        second=create('Second').raise_for_status().json()
        with httpx.Client(base_url=url,headers=auth(first),trust_env=False) as writer:
            self.assertEqual(writer.get(path).status_code,401)
            self.assertEqual(writer.get(sources).status_code,401)
            self.assertEqual(writer.post('/v1/events',json={'events':[]}).status_code,200)
            self.assertEqual(writer.post('/v1/events',json={'events':[],'project':self.pid}).status_code,422)
            bad=writer.post('/v1/events',json={'events':[{'secret':'never echo'}]})
            self.assertEqual(bad.status_code,422)
            self.assertNotIn('never echo',bad.text)
            self.assertEqual(writer.post('/v1/events',content=b' '*65537).status_code,413)
            self.assertEqual(writer.post('/ingest',json={'rows':[]}).status_code,403)
        stamp=time.time()-5
        root=dict(id='init',stamp=stamp,event='start',session='raw-session',role=0)
        child=dict(root,id='child',actor='raw-actor',role=-1,roleName='Explore',status='active',tokenCount=800,tokenPartial=True)
        transfer=dict(root,id='handoff',event='delegate',receiver=child['actor'])
        self.assertEqual(send(first,root,child,transfer).status_code,200)
        self.assertEqual(send(second,root,child,transfer).status_code,200)
        self.assertEqual(send(second,root,child,transfer).status_code,200)
        for invalid in [dict(child,raw='test'),dict(child,status='idle',tokenCount=-1),dict(child,roleName='/path'),
                        dict(child,stamp=stamp+9999),dict(transfer,receiver='missing'),dict(child,actor=root['session'])]:
            self.assertEqual(send(first,dict(root,id='rollback',event='done'),dict(invalid,id='invalid')).status_code,422)
        state=feed()
        self.assertEqual(len(state['rows']),6)
        for secret in (first['key'],second['key'],'raw-session','raw-actor'):
            self.assertNotIn(secret,json.dumps(state))
        items=state['snapshot']['items']
        self.assertEqual(len({i['actor'] or i['session'] for i in items}),4)
        self.assertEqual(len(state['snapshot']['links']),2)
        for link in state['snapshot']['links']:
            self.assertIn((link['sender'],link['receiver']),[(i['session'],i['actor']) for i in items])
        first_child=next(i for i in items if i['connectionId']==first['id'] and i['actor'])
        self.assertEqual(first_child['roleName'],'Explore')
        self.assertTrue(first_child['tokenPartial'])
        self.assertNotIn(first['key'],self.owner.get(sources).text)
        with server.db() as c:
            self.assertNotIn(first['key'],' '.join(c.iterdump()))
            self.assertNotIn('raw-actor',' '.join(c.iterdump()))

        code=self.owner.post(path+'/pair',json={}).json()['code'].split('#')[1]
        legacy=self.owner.post('/exchange',headers={'Authorization':'Bearer '+code},json={}).json()['token']
        def ingest(body):
            self.owner.post('/ingest',headers={'Authorization':'Bearer '+legacy},json=body).raise_for_status()
        local=dict(session='a'*16,turn='',actor='',role=4,stamp=stamp,ticket='',pipeline=False,
                   status='recent',source='log',action='read')
        snap=dict(runtime=False,logs=True,hooks='optional',items=[local,dict(local,session='b'*16,tool='opencode'),
                  dict(local,session='c'*16,tool='claude',status='approval',tokenPartial=True,tokenCount=800)])
        ingest(dict(rows=[],snapshot=snap))
        self.assertEqual([x['tool'] for x in feed()['snapshot']['items'][:3]],['codex','opencode','claude'])
        self.assertEqual(len(feed()['snapshot']['items']),7)
        ingest({'rows':[]})
        self.assertEqual(len(feed()['snapshot']['items']),4)

        prefix=sources+'/'+first['id']
        self.assertEqual(self.member.post(prefix+'/rotate',json={}).status_code,404)
        self.assertEqual(self.owner.post(self.path+'/sources/'+first['id']+'/revoke',json={}).status_code,404)
        new=self.owner.post(prefix+'/rotate',json={}).raise_for_status().json()
        self.assertEqual(send(first).status_code,403)
        end=dict(child,id='finished',event='done',status='idle',stamp=stamp+2)
        send(new,end).raise_for_status()
        send(new,child,dict(child,id='late',stamp=stamp+1),dict(child,id='tie',stamp=stamp+2)).raise_for_status()
        state=feed()
        self.assertEqual(len(state['rows']),8)
        updated=next(i for i in state['snapshot']['items'] if i['actor']==first_child['actor'])
        self.assertEqual(updated['status'],'idle')
        self.assertEqual(updated['tokenCount'],800)
        replay=self.owner.get(path+'/replay',params={'start':int(stamp)-1,'end':int(stamp)-1+86400}).json()
        self.assertEqual(replay['rows'],state['rows'][::-1])
        with patch.object(server,'now',return_value=time.time()+50):
            send(new).raise_for_status()
            state=feed()
            self.assertTrue(all(i['offline']==(i['connectionId']==second['id']) for i in state['snapshot']['items']))
            self.assertFalse(any(i['status']=='active' for i in state['snapshot']['items']))
        self.owner.post(prefix+'/revoke',json={}).raise_for_status()
        self.assertEqual(send(new).status_code,403)
        self.assertEqual(len(feed()['rows']),8)
        self.assertEqual({i['connectionId'] for i in feed()['snapshot']['items']},{second['id']})

        with patch.object(server,'INGEST_ORIGIN','https://events.example'):
            remote=create('Remote',True).raise_for_status().json()
            headers={'Host':'events.example','X-Forwarded-Proto':'https'}
            self.assertEqual(send(remote,root,Host='events.example').status_code,403)
            self.assertEqual(send(second,root,**headers).status_code,403)
            self.assertEqual(send(second,root,Forwarded='for=proxy').status_code,403)
            self.assertEqual(self.owner.get(path,headers=headers).status_code,400)
            self.assertEqual(send(remote,root,**headers).status_code,200)
            self.assertEqual(len(feed()['snapshot']['items']),3)
        send(second,*[dict(root,id=f'r{i}',session=f's{i}') for i in range(65)]).raise_for_status()
        self.assertTrue(feed()['snapshot']['truncated'])
        self.assertEqual(len(feed()['snapshot']['items']),60)

    def test_bridge(self):
        hooks=bridge.hooks;hooks.parent.mkdir()
        original={'hooks':{'Stop':[{'hooks':[{'type':'command','command':'existing'}]}]}}
        hooks.write_text(json.dumps(original))
        root=HOME/'My Project';root.mkdir();(root/'.git').mkdir()
        other=HOME/'Second';other.mkdir()
        for pid,path in ((self.pid,root),(self.pid2,other)):
            code=self.owner.post('/api/projects/'+pid+'/pair',json={}).json()['code']
            with patch('getpass.getpass',return_value=code),patch('builtins.input',return_value='y'),patch('builtins.print'):
                bridge.prepare();bridge.install(type('Args',(),{'folder':str(path),'action':'connect'}))
            self.assertEqual(self.owner.post('/exchange',headers={'Authorization':'Bearer '+code.split('#')[1]},json={}).status_code,403)
        cfg=json.loads(hooks.read_text())['hooks']
        self.assertEqual(len(cfg['Stop']),2)
        def hook(ev,cwd=root,**kw):
            cmd=cfg[ev][-1]['hooks'][0]['command']
            body=dict(hook_event_name=ev,cwd=str(cwd),session_id='secretSession',turn_id='secretTurn',**kw)
            out=subprocess.run(shlex.split(cmd),input=json.dumps(body),text=True,capture_output=True,check=True)
            self.assertEqual(out.stdout.strip(),'{}')
        hook('UserPromptSubmit',prompt='PIPELINE: DEMO-123 secretPrompt')
        hook('SubagentStart',agent_id='a',agent_type='pipeline_reviewer')
        hook('SubagentStart',agent_id='b',agent_type='pipeline_qa')
        hook('SubagentStop',agent_id='b',agent_type='pipeline_qa',last_assistant_message='secretReply')
        hook('SessionStart',cwd=other)
        hook('SessionStart',cwd=HOME)
        sub=root/'nested';sub.mkdir();(sub/'.git').mkdir();hook('SessionStart',cwd=sub)
        wt=HOME/'worktree';wt.mkdir()
        git=root/'.git/worktrees/test';git.mkdir(parents=True)
        (wt/'.git').write_text('gitdir: '+str(git));(git/'gitdir').write_text(str(wt/'.git'))
        hook('Interrupt',cwd=wt)
        def cli(*args,body=''):
            return subprocess.run([sys.executable,str(ROOT/'bridge.py'),*args],input=body,text=True,capture_output=True,check=True).stdout
        line='{"type":"turn.started","message":"secretCLI"}\n'
        self.assertEqual(cli('stream','Catalog',body=line),line)
        cli('report','Catalog','DEMO-123','qa','fix','developer')
        for pid,v in bridge.current()['projects'].items():bridge.flush(pid,v)
        resp=self.owner.get(self.path)
        self.assertNotIn('secret',resp.text);self.assertNotIn(str(root),resp.text)
        self.assertEqual(len(self.owner.get('/api/projects/'+self.pid2).json()['rows']),1)
        rows=resp.json()['rows'][::-1]
        self.assertEqual(len(rows),7)
        self.assertEqual(rows[0]['ticket'],'DEMO-123')
        self.assertEqual([x['role'] for x in rows[1:4]],[5,6,6])
        self.assertEqual(rows[-1]['target'],4)
        self.assertEqual(rows[-2]['source'],'stream')
        v=next(v for v in bridge.current()['projects'].values() if v['name']=='Catalog')
        with self.client() as c:
            c.headers['authorization']='Bearer '+v['key']
            self.assertEqual(c.get(self.path).status_code,401)
            first={**rows[1],'eid':'e'*32};del first['seq']
            self.assertEqual(c.post('/ingest',json={'rows':[{**first,'raw':'secret'}]}).status_code,422)
            self.assertEqual(c.post('/ingest',json={'rows':[first,first]}).status_code,200)
            self.assertEqual(len(self.owner.get(self.path).json()['rows']),8)
            self.owner.post(self.path+'/revoke',json={})
            self.assertEqual(c.post('/ingest',json={'rows':[]}).status_code,403)
        cli('remove',body='y\n')
        self.assertEqual(json.loads(hooks.read_text()),original)
    def test_mission_routes(self):
        from types import SimpleNamespace
        import mission_store
        bridge.prepare()
        pid=self.owner.post('/api/projects',json={'name':'Tasks'}).json()['id']
        path='/api/projects/'+pid
        ref=bridge.lib.anon(url)+'-'+pid
        key=(ref,'demo',server.digest('dummy'))
        projects={ref:dict(url=url,root='demo',key='dummy')}
        with server.db(True) as c:
            c.execute('UPDATE projects SET device=? WHERE id=?',(key[2],pid))
        card=dict(id='a'*16,session='b'*16,turn='c'*16,title='Build form',stamp=time.time(),
                  status='unknown',partial=False,steps=[],events=[])
        views={key:SimpleNamespace(missions=[card])}
        base=path+'/missions'
        detail=base+'/'+card['id']
        with patch.object(server,'LOCAL_SETUP',True), patch.object(bridge,'current',return_value=dict(projects=projects)):
            server.archive_missions(views)
            for route in (base,detail):
                self.assertEqual(self.member.get(route).status_code,404)
                self.assertEqual(self.owner.get(route,headers={'Forwarded':'for=demo'}).status_code,403)
                with patch.dict(os.environ,OFFICE_PLAN_TITLES='0'):
                    self.assertEqual(self.owner.get(route).status_code,403)
                result=self.owner.get(route).raise_for_status().json()
                self.assertEqual(self.owner.get(route,params=dict(version=result['version'])).json(),{'unchanged':True})
            self.assertEqual(self.owner.get(base).json()['rows'][0]['title'],'Build form')
            self.assertEqual(self.owner.get(detail).json()['turn'],card['turn'])
            self.assertEqual(self.owner.get(base+'?offset=-1').status_code,422)
            self.assertEqual(self.owner.get(base+'/'+'d'*16).status_code,404)
            self.assertNotIn('Build form',self.owner.get(path).text)
            with patch.object(mission_store,'read',side_effect=OSError):
                self.assertEqual(self.owner.get(detail).status_code,503)
                self.assertEqual(self.owner.get(path).status_code,200)
            self.owner.post(path+'/revoke',json={}).raise_for_status()
            self.assertEqual(self.owner.get(detail).status_code,404)
            self.owner.post(path+'/delete',json={}).raise_for_status()
            server.archive_missions(views)
            self.assertFalse(mission_store.read(bridge.state,key,time.time())['rows'])

    def test_replay(self):
        pid=self.owner.post('/api/projects',json={'name':'Replay'}).json()['id']
        path='/api/projects/'+pid
        self.addCleanup(self.owner.post,path+'/delete',json={})
        def insert(stamps,offset=0):
            with server.db(write=True) as c:
                return [c.execute('''INSERT INTO events
                    (pid,eid,stamp,source,session,turn,actor,role,event,ticket,pipeline,target)
                    VALUES (?,?,?,'mac','0123456789abcdef','','',-1,'SessionStart','',0,-1)''',
                    (pid,f'{i:032x}',stamp)).lastrowid for i,stamp in enumerate(stamps,offset)]
        clock=int(time.time())
        start=clock-2*86400
        end=start+25*3600
        day=dict(start=start,end=end)
        ids=insert([end,start-0.5,end-0.5]+[start+0.25]*1001+[start])
        def page(**args):
            return self.owner.get(path+'/replay',params=args).raise_for_status().json()
        first=page(**day)
        self.assertFalse(first['partial'])
        self.assertEqual(set(first['rows'][0]),set('seq stamp source session turn actor role event ticket pipeline target'.split()))
        self.assertEqual([x['seq'] for x in first['rows']],[ids[-1]]+ids[3:1002])
        cursor=first['cursor']
        cutoff=clock-604800
        insert([start+0.25,end-1,clock,clock+0.1,cutoff,cutoff+0.1],len(ids))
        rest=page(**day,cursor=cursor)
        self.assertEqual(rest['asOf'],first['asOf'])
        self.assertIsNone(rest['cursor'])
        self.assertEqual([x['seq'] for x in rest['rows']],ids[1002:-1]+[ids[2]])
        with patch.object(server,'now',return_value=clock):
            for lo,expected in ((clock-3600,[clock]),(cutoff-3600,[cutoff+0.1])):
                partial=page(start=lo,end=lo+23*3600)
                self.assertTrue(partial['partial'])
                self.assertEqual([x['stamp'] for x in partial['rows']],expected)
        self.assertEqual(page(start=start-86400,end=start)['rows'][0]['stamp'],start-0.5)
        other=self.path+'/replay'
        self.assertEqual(self.owner.get(other,params=day).json()['rows'],[])
        self.assertEqual(self.owner.get(other,params=dict(day,cursor=cursor)).status_code,422)
        self.assertEqual(self.member.get(path+'/replay',params=day).status_code,404)
        with self.client() as client:
            self.assertEqual(client.get(path+'/replay',params=day).status_code,401)
        for bad in ({},dict(day,start='NaN'),dict(day,end=start),dict(day,end=end+1),
                    dict(day,start=[start,start]),dict(day,cursor=''),dict(day,cursor=cursor+'a'),
                    dict(day,start=start+1,cursor=cursor),dict(start=clock+3600,end=clock+90000),
                    dict(start=cutoff-86400,end=cutoff)):
            with self.subTest(bad=bad):
                self.assertEqual(self.owner.get(path+'/replay',params=bad).status_code,422)

    def test_translation_restricted_to_local_owner_and_local_models(self):
        body={'text':'Проверь поиск','target':'en'}
        path='/api/local/translate'
        self.assertEqual(self.owner.post(path,json=body).status_code,403)
        with patch.object(server,'LOCAL_SETUP',True):
            self.assertEqual(self.member.post(path,json=body).status_code,403)
            self.assertEqual(self.owner.post(path,json=body,headers={'Forwarded':'for=client'}).status_code,403)
            self.assertEqual(self.owner.post(path,json={**body,'target':'other'}).status_code,422)
            with patch('httpx.Client') as client:
                ollama=client.return_value.__enter__.return_value
                tags=ollama.get.return_value.raise_for_status.return_value.json
                tags.return_value={'models':[{'name':'fake:cloud','size':1}]}
                self.assertEqual(self.owner.post(path,json=body).status_code,503)
                ollama.post.assert_not_called()
                tags.return_value={'models':[{'name':'test:local','size':234}]}
                responses=ollama.post.return_value.raise_for_status.return_value.json
                responses.return_value={'remote_host':'example','capabilities':['completion']}
                self.assertEqual(self.owner.post(path,json=body).status_code,503)
                self.assertEqual(ollama.post.call_count,1)
                responses.side_effect=[{'capabilities':['completion']},{'response':'Check search'}]
                self.assertEqual(self.owner.post(path,json=body).json(),{'text':'Check search'})
                self.assertEqual(client.call_args.kwargs['base_url'],'http://127.0.0.1:11434')
                self.assertFalse(client.call_args.kwargs['trust_env'])
                self.assertEqual(ollama.post.call_args.args[0],'/api/generate')

    def test_identity_validation(self):
        from cryptography.hazmat.primitives.asymmetric import rsa
        import jwt
        pk=rsa.generate_private_key(public_exponent=65537,key_size=2048)
        jwk=json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(pk.public_key()));jwk['kid']='local'
        conf={'issuer':identity.ISS,'authorization_endpoint':identity.ISS+'/auth','token_endpoint':identity.ISS+'/token','jwks_uri':identity.ISS+'/keys'}
        def get(url,**kw):return httpx.Response(200,json={'keys':[jwk]} if url.endswith('/keys') else conf,request=httpx.Request('GET',url))
        def post(url,**kw):
            claims=dict(sub='sample-id',nonce='expected',aud='test',iss=identity.ISS,iat=int(time.time()),exp=int(time.time())+60)
            tok=jwt.encode(claims,pk,algorithm='RS256',headers={'kid':'local'})
            return httpx.Response(200,json={'id_token':tok},request=httpx.Request('POST',url))
        with patch.object(identity,'CLIENT','test'),patch.object(httpx,'get',get),patch.object(httpx,'post',post):
            self.assertIn('code_challenge_method=S256',identity.begin('https://office.example','state','expected','v'*43))
            self.assertEqual(len(identity.finish('https://office.example','code','expected','v'*43)),64)
            with self.assertRaises(ValueError):identity.finish('https://office.example','code','wrong','v'*43)
    def test_oidc_disabled(self):
        self.assertEqual(self.owner.post('/api/oidc',json={}).status_code,404)
if __name__=='__main__':unittest.main()
