"""Simulate real files, start an actual server and test recovery without editing Codex."""
from contextlib import closing
import json, os, socket, sys, tempfile, time, unittest, subprocess, sqlite3
from pathlib import Path
from unittest.mock import patch
import httpx
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
import sessions, hookconfig, bridge, project_roles

class Files(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name).resolve()
        self.home=self.root/'codex'
        self.enterContext(patch.dict(os.environ,HOME=str(self.root),USERPROFILE=str(self.root),
                                     CLAUDE_CONFIG_DIR=str(self.root/'claude'),OPENCODE_DB=str(self.root/'none')))
        self.logs=self.home/'sessions/2026/10/31'
        self.logs.mkdir(parents=True)
        self.folders=[self.root/x for x in ('Catalog','Inventory','Private')]
        for p in self.folders:(p/'.git').mkdir(parents=True)
        self.roots={x.name:str(x) for x in self.folders[:2]}
        self.watch=sessions.Scanner(self.home)
    def write(self,aid='parent',prof='',folder=0):
        meta=dict(id=aid,cwd=str(self.folders[folder]),source='cli',base_instructions='secret')
        if prof:meta.update(source={'subagent':{'thread_spawn':{'agent_role':prof,'parent_thread_id':'parent'}}})
        path=self.logs/('rollout-2026-'+aid+'.jsonl')
        path.write_text(json.dumps(dict(type='session_meta',payload=meta))+'\n')
        self.append(path,'task_started',turn_id='step',root_turn_id='root')
        return path
    def event_time(self):
        if not hasattr(self,'clock'):return time.time()
        self.clock+=0.01
        return self.clock

    def append(self,path,event,**kwargs):
        with path.open('a') as f:f.write(json.dumps(dict(timestamp=self.event_time(),type='event_msg',payload=dict(type=event,**kwargs)))+'\n')
    def response(self,path,kind,**payload):
        with path.open('a') as f:
            f.write(json.dumps(dict(timestamp=self.event_time(),type='response_item',payload={'type':kind,**payload}))+'\n')

    def test_local_aliases(self):
        with patch.object(Path,'home',return_value=self.root):
            roles=self.root/'.local/share/agent-office-bridge/roles.json'
            roles.parent.mkdir(parents=True)
            meta=dict(id='helper',parentThreadId='root',agentRole='app_builder')
            self.assertEqual(sessions.identity(meta)['role'],-1)
            roles.write_text('{"app_builder":"developer","proofreader":"reviewer"}')
            self.assertEqual(sessions.identity(meta)['role'],4)
            self.assertEqual(sessions.observe.role_index('proofreader'),5)
            self.assertEqual(sessions.observe.role_index('unmapped'),-1)
            roles.write_text('bad')
            self.assertEqual(sessions.identity(meta)['role'],-1)
            self.assertEqual(sessions.observe.role_index('pipeline_qa'),6)

    def test_guardian_local_role(self):
        source={'subagent':{'other':'guardian'}}
        meta=dict(id='helper',parent_thread_id='parent',source=source,cwd=self.roots['Catalog'])
        path=self.logs/'rollout-helper.jsonl'
        path.write_text(json.dumps(dict(type='session_meta',payload=meta))+'\n')
        self.append(path,'task_started',turn_id='one')
        self.append(path,'token_count',info={'total_token_usage':{'total_tokens':250}})
        self.append(path,'task_complete',turn_id='one')
        key=sessions.observe.anon('helper')
        board=self.watch.scan(self.roots,local={'Catalog'})
        item=board['Catalog']['items'][0]
        self.assertEqual((item['actor'],item['role'],item['tokenCount']),(key,-1,250))
        self.assertEqual(self.watch.details['Catalog'][key][2]['roleName'],'Guardian')
        self.assertNotIn('Guardian',json.dumps(board))
        self.assertFalse(self.watch.profiles['Catalog'])
        self.watch.scan(self.roots,local=set())
        self.assertNotIn('roleName',str(self.watch.details))
        explicit=sessions.identity(dict(meta,agentRole='pipeline_qa'))
        self.assertEqual((explicit['role'],explicit['role_name']),(6,'pipeline_qa'))
        unknown=sessions.identity(dict(meta,source={'subagent':{'other':'unrecognized'}}))
        self.assertEqual(unknown['role_name'],'')

    def test_guardian_runtime_preserves_log_profile(self):
        self.write('helper','Explore')
        live=dict(id='helper',parentThreadId='parent',cwd=self.roots['Catalog'],
                  source={'subAgent':{'other':'guardian'}},status={'type':'active'})
        sock=self.home/'app-server-control/app-server-control.sock'
        sock.parent.mkdir()
        sock.touch()
        with patch.object(Path,'is_socket',return_value=True),patch.object(sessions,'rpc_threads',return_value=[live]):
            board=self.watch.scan(self.roots,local={'Catalog'})
        self.assertTrue(board['Catalog']['runtime'])
        key=sessions.observe.anon('helper')
        self.assertEqual(self.watch.details['Catalog'][key][2]['roleName'],'Explore')

    def test_project_desks(self):
        project=self.folders[0]
        (project/'AGENTS.md').write_text(
            '| Stage | Native agent profile | Example task name |\n|---|---|---|\n'
            '| Editorial | `pipeline_writer` | private |\n| Проверка | `checker` | hidden |\n'
            '| <script> | `qa` | ignored |\n',encoding='utf-8')
        agents=project/'.codex/agents'
        agents.mkdir(parents=True)
        (agents/'alpha.toml').write_text('name="sound_artist"\ndeveloper_instructions="private"')
        (agents/'bad.toml').write_text('not toml')
        (project/'.codex/config.toml').write_text('[agents.art_lead]\nconfig_file="ignored"')
        with patch.object(Path,'home',return_value=self.root):
            self.write('A','checker')
            self.write('B','checker')
            self.write('C','unknown')
            self.write('D','pipeline_analysis_plan')
            snapshot=self.watch.scan(self.roots)['Catalog']
            self.assertNotRegex(json.dumps(snapshot),'checker|private|profile|sound_artist')
            items=snapshot['items']
            a,b,c,d=[next(e for e in items if e['actor']==sessions.observe.anon(key)) for key in 'ABCD']
            self.assertEqual([a['role'],b['role'],c['role'],d['role']],[-1,-1,-1,1])
            b['stamp']+=1  # A newer snapshot must not inherit stale metadata.
            rows=[dict(source='mac',session=e['session'],actor=e['actor'],role=-1,target=-1) for e in (a,b)]
            labels=project_roles.apply(project,items,rows,self.watch.profiles['Catalog'])
            self.assertEqual(labels,{2:'Editorial',3:'Проверка',4:'Art lead',5:'Sound artist'})
            self.assertEqual([a['role'],b['role'],c['role'],d['role']],[3,-1,-1,1])
            self.assertEqual([e['role'] for e in rows],[3,-1])
            self.assertEqual(project_roles.apply(self.folders[1],[],[],{}),{})

    def test_project_desks_respect_aliases_and_ignore_examples(self):
        project=self.folders[0]
        roles=self.root/'.local/share/agent-office-bridge/roles.json'
        roles.parent.mkdir(parents=True)
        roles.write_text('{"checker":"qa"}')
        (project/'AGENTS.md').write_text(
            '```md\n| Role | Profile |\n|---|---|\n| Example | writer |\n```\n'
            '| Profile | Role |\n|---|---|\n| checker | Quality checks |\n')
        (project/'.codex').mkdir()
        (project/'.codex/config.toml').write_text(
            '[agents.checker]\n[agents.analysis_plan]\n[agents.sound_artist]\n')
        with patch.object(Path,'home',return_value=self.root):
            self.assertEqual(project_roles.apply(project,[],[],{}),{6:'Quality checks',2:'Sound artist'})
            (project/'AGENTS.md').write_bytes(b'\xff')
            self.assertEqual(project_roles.apply(project,[],[],{}),{6:'Checker',2:'Sound artist'})

    def test_local_views_follow_project_folder_and_device(self):
        left=self.write()
        right=self.write('other',folder=1)
        snaps=self.watch.scan(self.roots)
        origin='http://127.0.0.1:8787'
        projects={pid:dict(url=origin,key=pid) for pid in self.roots}
        def collect():
            return bridge.collect_local(self.watch,projects,self.roots,snaps,origin)
        views=collect()
        self.assertEqual(len(views),2)
        for (pid,root,_),view in views.items():
            self.assertEqual(root,self.roots[pid])
            self.assertEqual(list(view.chat[1].values()),[[left if pid=='Catalog' else right]])
            self.assertIs(view.operations,self.watch.operations[pid])
            self.assertIs(view.details,self.watch.details[pid])
        projects['Inventory']['url']='https://example.invalid'
        projects['Catalog']['key']='replacement'
        changed=collect()
        self.assertEqual([key[0] for key in changed],['Catalog'])
        self.assertTrue(views.keys().isdisjoint(changed))

    def test_chat_full_history_same_role_and_privacy(self):
        import conversations
        main=self.write()
        a=self.write('A','pipeline_designer')
        b=self.write('B','pipeline_designer')
        self.write('C','pipeline_reviewer',1)
        root,first,second,other=map(sessions.observe.anon,('parent','A','B','C'))
        def send(path,target,call,text,answer='{"submission_id":"ok"}'):
            self.response(path,'function_call',name='send_message',call_id=call,
                          arguments=json.dumps(dict(target=target,message=text)))
            self.response(path,'function_call_output',call_id=call,output=answer)
        send(main,'A','one','Раз. Два. Три. Четыре. Пять.')
        send(main,'B','two','Отдельная переписка.')
        send(main,'C','three','Другой проект.')
        send(a,'/root','one','Ответ получен.')
        send(a,'parent','fail','Попытка.','{"error":"private"}')
        for i in range(110):
            self.append(main,'exec_command_begin',call_id=str(i),command='ls')
        self.response(main,'function_call_output',call_id='unrelated',output='X'*2200000)
        send(main,'A','four','Секретный пароль 123')
        def chat(actor,peer,version=''):
            self.watch.scan(self.roots)
            source=conversations.index(self.watch,'Catalog')
            return conversations.read(source,self.roots,'Catalog',actor,peer,version)
        v=chat(root,first)
        self.assertEqual(len(v['rows']),4,v)
        self.assertEqual(v['rows'][0]['text'],'Раз. Два. Три. Четыре. Пять.')
        self.assertEqual(v['rows'][1]['sender'],first)
        self.assertEqual(v['rows'][2]['status'],'failed')
        self.assertTrue(v['rows'][-1]['hidden'])
        self.assertEqual(v['rows'][-1]['text'],'Секретный пароль […]')
        self.assertNotRegex(str(v),'Отдельная|Другой|private')
        self.assertEqual(chat(root,first,v['version']),{'unchanged':True})
        self.assertEqual(chat(first,root)['rows'],v['rows'])
        self.assertEqual(chat(root,other)['rows'],[])
        self.assertEqual(chat(first,second)['rows'],[])
        send(a,'parent','reply','Включил поиск в src/view.ts:14.\npassword=sample\nНовый ответ.')
        self.assertEqual(chat(root,first,v['version'])['rows'][-1]['text'],'Включил поиск в src/view.ts:14.\nНовый ответ.')
        self.assertEqual(chat(root,second)['rows'][0]['text'],'Отдельная переписка.')
        self.append(a,'collab_agent_interaction_end',receiver_thread_id='parent',prompt='Всё готово.')
        self.assertEqual(chat(root,first)['rows'][-1]['text'],'Всё готово.')
        self.response(b,'function_call',name='spawn_agent',call_id='spawn',arguments=json.dumps({'message':'Проверь макет.'}))
        self.response(b,'function_call_output',call_id='spawn',output='{"agent_id":"A"}')
        self.assertEqual(chat(first,second)['rows'][0]['text'],'Проверь макет.')

    def test_chat_encrypted_messages_with_public_context(self):
        import conversations
        self.clock=time.time()-200
        main=self.write()
        peer=self.write('A','pipeline_designer')
        other=self.write('B','pipeline_designer')
        root,first,second=map(sessions.observe.anon,('parent','A','B'))
        self.append(main,'agent_message',phase='commentary',message='Too early.')
        self.clock+=150
        self.append(main,'agent_message',phase='commentary',message='Проверяю панель.')
        self.append(peer,'item_completed',item=dict(type='AgentMessage',id='note',phase='commentary',
                    content=[dict(type='Text',text='The button moved.')]))
        self.response(peer,'message',id='note',phase='commentary',role='assistant',
                      content=[dict(type='output_text',text='The button moved.')])
        self.append(other,'agent_message',phase='commentary',message='Unrelated agent.')
        self.append(main,'agent_message',phase='commentary',message='Password: private')
        self.append(main,'agent_message',phase='commentary',turn_id='another',message='Wrong turn.')
        self.append(main,'item_started',item=dict(type='AgentMessage',phase='commentary',text='Draft.'))
        self.response(peer,'message',phase='commentary',role='user',content=[dict(type='output_text',text='User.')])
        self.append(peer,'agent_message',phase='final_answer',message='Final.')
        self.append(peer,'agent_reasoning',phase='commentary',message='Reasoning.')
        self.append(peer,'task_complete',turn_id='step')
        self.append(peer,'agent_message',phase='commentary',message='After completion.')
        self.response(main,'function_call',name='send_message',call_id='normal',
                      arguments=json.dumps(dict(target='B',message='Check the layout.')))
        opaque='gAAAA'+'x'*115+'=='
        self.response(main,'function_call',name='send_message',call_id='send',
                      arguments=json.dumps(dict(target='A',message=opaque)))
        self.response(main,'function_call_output',call_id='send',output='')
        def chat(actor,version=''):
            snapshot=self.watch.scan(self.roots)
            self.assertNotRegex(str(snapshot),'панель|button|encrypted|dispatch')
            self.assertNotIn(opaque,str(self.watch.cache))
            return conversations.read(conversations.index(self.watch,'Catalog'),self.roots,'Catalog',root,actor,version)
        view=chat(first)
        rows=view['rows']
        self.assertEqual([(r['sender'],r['kind'],r['text']) for r in rows],[
            (root,'commentary','Проверяю панель.'),(first,'commentary','The button moved.'),(root,'message','')])
        self.assertNotIn('status',rows[0])
        self.assertLess(rows[1]['stamp'],rows[2]['stamp'])
        self.assertEqual(rows[2]['status'],'pending')
        self.assertTrue(rows[2]['encrypted'])
        self.assertFalse(rows[2]['hidden'])
        self.assertNotRegex(str(view),'_task|gAAAA')
        dispatch=self.watch.operations['Catalog'][root,root][0]['dispatch']
        self.assertTrue(dispatch['encrypted'])
        self.assertFalse(dispatch['hidden'])
        self.assertEqual([r['text'] for r in chat(second)['rows']],['Check the layout.'])
        self.assertEqual(chat(first,view['version']),{'unchanged':True})
        self.append(peer,'task_started',turn_id='new',root_turn_id='different')
        self.append(peer,'agent_message',phase='commentary',message='Different task.')
        self.append(main,'agent_message',phase='commentary',message='Кнопка видна.')
        self.assertEqual([r['text'] for r in chat(first)['rows']],['Проверяю панель.','The button moved.','','Кнопка видна.'])
        # A later explicit copy for the same call replaces the envelope, never a tool result.
        self.append(main,'collab_agent_interaction_end',receiver_thread_id='A',call_id='send',
                    prompt='Проверь кнопку.\npassword=private')
        final=chat(first,view['version'])['rows']
        self.assertEqual(len(final),1)
        self.assertEqual(final[0],dict(sender=root,kind='message',text='Проверь кнопку.',hidden=True,
                                      status='sent',stamp=rows[2]['stamp']))
        self.assertNotIn('encrypted',self.watch.operations['Catalog'][root,root][1]['dispatch'])

    def test_chat_encrypted_assignment_and_filtered_text(self):
        import conversations
        main=self.write()
        self.write('A','pipeline_qa')
        root,peer=map(sessions.observe.anon,('parent','A'))
        self.append(main,'agent_message',phase='commentary',message='Проверяю форму.')
        self.response(main,'function_call',name='send_message',call_id='first',
                      arguments=json.dumps(dict(target='A',message='password=sample')))
        def rows():
            self.watch.scan(self.roots)
            source=conversations.index(self.watch,'Catalog')
            return conversations.read(source,self.roots,'Catalog',root,peer)['rows']
        self.assertEqual([(r['text'],r['hidden']) for r in rows()],[('',True)])
        self.response(main,'function_call',name='spawn_agent',call_id='next',
                      arguments=json.dumps(dict(items=[dict(type='input_text',text='gAAAA'+'x'*115)])))
        self.response(main,'function_call_output',call_id='next',output='{"agent_id":"A","message":"Private."}')
        result=rows()
        self.assertEqual([r['kind'] for r in result],['commentary','message','delegate'])
        self.assertTrue(result[-1]['encrypted'])
        self.assertNotRegex(str(result),'Private|sample|gAAAA')

    def test_chat_redaction(self):
        from conversations import clean
        for line in ['Включил кнопку.', 'Подключи проверку.', 'Исключение исправлено.',
                     'PR #123 готов. ' * 130, 'Review -> QA', 'Check commit ' + 'a'*40,
                     r'Проверь src/ui/App.tsx:24 и C:\Users\demo\test.py', 'Пиши demo@example.org.',
                     '    sample', '~~~python\nif x < 42: y = {"cost": "$5"}\n~~~', '> status: 12345678901',
                     'Проверь пароль и ключ.', 'Check password reset and token usage.', 'Token count: 1000',
                     'Token expired, retrying', 'Токен доступа обновлён.', 'Token usage=10',
                     'Open https://example.org/a?view=full&n=5 and check .env']:
            self.assertEqual(clean(line), (line.rstrip(), False))
        self.assertEqual(clean([{'type':'input_text','text':'Review https://example.org/?token=hidden&ok=1'},
                                {'type':'text','text':'Then check search.'}]),
                         ('Review https://example.org/?token=[…]&ok=1\nThen check search.', True))
        for private in ['Пароль: sample', 'API_KEY=sample', 'ключ доступа: sample',
                        'password:\nsample', 'Authorization: Bearer sample', 'DB_PASSWORD="sample value"',
                        '-----BEGIN PRIVATE KEY-----\nsample\n-----END PRIVATE KEY-----']:
            self.assertEqual(clean(private), ('', True))
            self.assertEqual(clean('До.\n'+private+'\nПосле.'), ('До.\nПосле.', True))
        for private in ['password=sample', 'Bearer sample', 'токен доступа: sample', '--token sample',
                        'https://user:sample@example.org/path', 'https://example.org/#invite=sample',
                        '{"apiKey":"sample with spaces","status":"sent"}', 'Authorization: Basic sample',
                        'Authorization: token sample', 'Bearer\nsample',
                        'sk-proj-sample123456789', 'ghp_sample123456789', 'Cookie: session=sample']:
            text,hidden=clean('Before '+private+'\nAfter')
            self.assertTrue(hidden,private)
            self.assertNotIn('sample',text)
            self.assertIn('Before',text)
            self.assertIn('After',text)

    def test_local_text_scope_and_delivery(self):
        main=self.write()
        self.write('A','pipeline_qa')
        other=self.write('other',folder=1)
        self.append(other,'agent_message',phase='commentary',message='RemoteOnly /web/page')
        self.append(other,'plan_update',plan=[dict(step='RemoteOnly',status='in_progress')])
        self.append(other,'collab_agent_spawn_end',new_thread_id='B',prompt='RemoteOnly')
        body='Check /web/app.js:10\n'+'One. Two. Three. Four. '*25+'\nurl?token=sample&ok=1'
        masked=body.replace('sample','[…]')
        self.append(main,'agent_message',phase='commentary',message=body)
        self.response(main,'function_call',name='send_message',call_id='msg',
                      arguments=json.dumps(dict(target='A',message=body)))
        self.response(main,'function_call_output',call_id='msg',output='{"status":"sent"}')
        snapshot=self.watch.scan(self.roots,local={'Catalog'})
        root=sessions.observe.anon('parent')
        rows=self.watch.operations['Catalog'][root,root]
        self.assertEqual(rows[1]['label'],masked)
        self.assertEqual(rows[0]['dispatch']['text'],masked)
        self.assertTrue(rows[0]['dispatch']['hidden'])
        self.assertEqual(rows[0]['dispatch']['status'],'sent')
        self.assertNotRegex(str(self.watch.cache.values()),'RemoteOnly|sample')
        self.assertNotRegex(str(snapshot),'RemoteOnly|sample|web/app|dispatch')
        self.assertFalse(self.watch.operations['Inventory'])
        self.watch.scan(self.roots,local=set())
        self.assertFalse(self.watch.operations['Catalog'])
        self.assertNotIn('web/app',str(self.watch.cache.values()))

    def test_two_way_exchange_and_expiry(self):
        main=self.write()
        dev=self.write('A','pipeline_developer')
        self.write('B','pipeline_qa',1)
        self.append(main,'collab_agent_spawn_end',sender_thread_id='parent',new_thread_id='A',prompt='secret')
        self.append(main,'collab_agent_interaction_end',receiver_thread_id='B',prompt='wrong project')
        self.append(dev,'item_completed',item=dict(type='collab_agent_tool_call',tool='send_message',
                    sender_thread_id='A',receiver_thread_ids=['parent'],status='completed',prompt='secret'))
        self.append(main,'collab_waiting_begin',receiver_thread_ids=['A','B'])
        self.append(main,'token_count')
        now=time.time()
        board=self.watch.scan(self.roots,now)
        a,b=map(sessions.observe.anon,('parent','A'))
        links=board['Catalog']['links']
        self.assertEqual({(v['sender'],v['receiver']) for v in links},{(a,b),(b,a)})
        self.assertNotRegex(json.dumps(board),'secret|wrong project|parent')
        self.assertEqual(board['Inventory']['links'],[])
        item=next(e for e in board['Catalog']['items'] if not e['actor'])
        self.assertEqual((item['action'],item['waiting_for']),('agents',[b]))
        self.assertFalse(self.watch.scan(self.roots,now+13)['Catalog']['links'])
        self.append(main,'collab_waiting_end',statuses={'A':{'completed':'secret'}})
        board=self.watch.scan(self.roots)['Catalog']
        self.assertNotIn('waiting_for',next(e for e in board['items'] if not e['actor']))
        self.assertIn('reply',[v['kind'] for v in board['links']])
        self.assertNotIn('secret',json.dumps(board))

    def test_only_confirmed_messages(self):
        p=self.write()
        self.write('A','pipeline_qa')
        self.response(p,'function_call',name='send_input',call_id='send',arguments=json.dumps({'id':'A','message':'secret'}))
        self.assertEqual(self.watch.scan(self.roots)['Catalog']['links'],[])
        self.response(p,'function_call_output',call_id='send',output='{"error":"failed"}')
        self.append(p,'item_completed',item=dict(type='collabAgentToolCall',tool='sendInput',
                    receiverThreadIds=['A'],status='failed'))
        self.append(p,'collab_agent_interaction_end',receiver_thread_id='A',status='failed')
        self.append(p,'collab_agent_spawn_end',new_thread_id='A',status='errored')
        self.assertFalse(self.watch.scan(self.roots)['Catalog']['links'])
        self.response(p,'function_call',name='send_input',call_id='next',arguments='{"id":"A"}')
        self.response(p,'function_call_output',call_id='next',output='{"submission_id":"private"}')
        board=self.watch.scan(self.roots)['Catalog']
        self.assertEqual([x['kind'] for x in board['links']],['send'])
        self.assertNotRegex(json.dumps(board),'secret|private')

    def test_local_recipient_and_message_across_parallel_sends(self):
        main=self.write()
        a=self.write('A','pipeline_designer')
        self.write('B','pipeline_designer')
        self.write('C','pipeline_reviewer',1)
        lines=a.read_text().splitlines()
        header=json.loads(lines[0])
        header['payload']['source']['subagent']['thread_spawn']['agent_path']='/root/visual'
        lines[0]=json.dumps(header)
        a.write_text('\n'.join(lines)+'\n')
        root,first,second=map(sessions.observe.anon,('parent','A','B'))
        body='Проверь кнопку подтверждения в заказе.'
        self.append(main,'agent_message',phase='commentary',message='Сначала проверю правила проекта.')
        self.response(main,'function_call',name='collaboration.send_message',call_id='a',
                      arguments=json.dumps(dict(target='visual',message=body)))
        def scan():
            snapshot=self.watch.scan(self.roots)
            self.assertNotRegex(str(snapshot),'заказе|проверю|входа|dispatch|visual|кнопку')
            return self.watch.operations['Catalog']
        rows=scan()
        tip=self.watch.details['Catalog'][root][2]['dispatch']
        self.assertEqual(tip['status'],'pending')
        self.assertEqual(tip['text'],body)
        self.assertEqual(tip['recipients'],[dict(role=3,session=root,actor=first)])
        self.assertNotIn('dispatch',str(rows[root,first]))
        self.response(main,'function_call',name='send_input',call_id='b',
                      arguments=json.dumps(dict(id='B',items=[dict(type='text',text='Уточни условия входа.')])))
        self.response(main,'function_call_output',call_id='b',output='{"error":"private"}')
        self.response(main,'function_call_output',call_id='a',output='{"submission_id":"private"}')
        rows=scan()
        self.assertEqual(rows[root,root][0]['dispatch']['status'],'failed')
        self.assertEqual(rows[root,root][1]['dispatch']['status'],'sent')
        self.assertEqual(rows[root,first][0]['dispatch']['text'],body)
        self.assertEqual(rows[root,first][0]['dispatch']['sender']['actor'],'')
        self.assertNotIn('dispatch',str(rows[root,second]))
        self.assertNotRegex(str(rows),'private|visual|/root')
        self.response(a,'function_call',name='send_message',call_id='return',
                      arguments=json.dumps(dict(target='/root',message='Готово. Токен доступа скрыт.')))
        self.response(a,'function_call_output',call_id='return',output='{"status":"sent"}')
        rows=scan()
        self.assertEqual(rows[root,root][0]['dispatch']['text'],'Готово. Токен доступа скрыт.')
        self.assertEqual(rows[root,root][0]['dispatch']['recipients'],[dict(role=-1,session=root,actor='')])
        self.append(main,'collab_agent_interaction_end',receiver_thread_id='C',prompt='Проверь пароль.')
        rows=scan()
        self.assertEqual(rows[root,root][0]['dispatch']['text'],'Проверь пароль.')
        self.assertFalse(rows[root,root][0]['dispatch']['hidden'])
        self.assertTrue(rows[root,root][0]['dispatch']['unresolved'])
        self.assertNotIn('dispatch',str(self.watch.operations['Inventory']))
        with patch.dict(os.environ,OFFICE_PLAN_TITLES='0'):
            self.watch=sessions.Scanner(self.home)
            self.assertFalse(scan())
            self.assertNotIn('заказе',str(self.watch.cache))

    def test_chat_titles_across_turns_and_index_renames(self):
        main=self.write()
        key=sessions.observe.anon('parent')
        def scan():
            snapshot=self.watch.scan(self.roots)
            self.assertNotRegex(str(snapshot),'sessionTitle|Поиск|secret')
            return sessions.chat_titles(self.home,snapshot,self.watch.operations).get('Catalog',{}).get(key)
        self.append(main,'user_message',message='secret')
        self.append(main,'agent_message',phase='commentary',message='Цель: Поиск по каталогу.')
        self.append(main,'agent_message',phase='commentary',message='Проверяю изменения.')
        self.assertEqual(scan()[2],'Поиск по каталогу')
        self.append(main,'task_complete')
        self.assertEqual(scan()[2],'Поиск по каталогу')
        self.watch=sessions.Scanner(self.home)
        self.assertEqual(scan()[2],'Поиск по каталогу')
        with patch.dict(os.environ,OFFICE_PLAN_TITLES='0'):
            self.assertIsNone(scan())
        self.append(main,'task_started',turn_id='another')
        self.append(main,'agent_message',phase='commentary',message='Проверяю пароль secret')
        self.append(main,'agent_message',phase='final_answer',message='secret')
        self.append(main,'task_complete')
        self.assertEqual(scan()[2],'Поиск по каталогу')
        index=self.home/'session_index.jsonl'
        def rename(thread,title):
            with index.open('a',encoding='utf-8') as f:
                f.write(json.dumps(dict(id=thread,thread_name=title))+'\n')
        rename('parent','Первый чат')
        rename('outside','Другой проект')
        self.assertEqual(scan()[2],'Первый чат')
        rename('parent','Поиск товаров')
        self.assertEqual(scan()[2],'Поиск товаров')
        with index.open('ab') as f:f.write(b'bad json\n')
        self.assertEqual(sessions.chat_names(self.home,{key}),{key:'Поиск товаров'})
        rename('parent','password=secret')
        self.assertFalse(sessions.chat_names(self.home,{key})[key])
        self.assertEqual(scan()[2],'Поиск по каталогу')
        with patch.dict(os.environ,OFFICE_PLAN_TITLES='0'):
            self.assertIsNone(scan())

    def mission_scan(self):
        with patch.dict(os.environ, OPENCODE_DB=str(self.root/'none')):
            snapshot=self.watch.scan(self.roots,local={'Catalog'})
        self.assertNotRegex(json.dumps(snapshot),'Mission label|secret|step_id|_missions')
        return self.watch.missions['Catalog']

    def test_mission_turns_and_late_delivery(self):
        self.clock=time.time()-5
        self.write('A','pipeline_developer')
        self.write('B','pipeline_developer')
        self.write('other','',1)
        p=self.write()
        self.append(p,'user_message',message='Never retain the original request')
        self.append(p,'plan_update',explanation='Prepare navigation',plan=[
            dict(id='impl',step='Mission label',status='in_progress',agent_ids=['A','B']),
            dict(id='test',parent_id='impl',step='Test',status='pending'),
            dict(step='password=secret',status='pending')])
        self.append(p,'collab_agent_spawn_end',new_thread_id='A',call_id='spawn',prompt='Check panel')
        [first]=self.mission_scan()
        self.assertNotRegex(str(first),'Never retain|secret|Check panel')
        self.assertEqual(first['title'],'Prepare navigation')
        self.assertEqual(len(first['steps']),3)
        impl,test,hidden=first['steps']
        self.assertEqual(impl['title'],'Mission label')
        self.assertEqual(impl['id'],test['parent'])
        self.assertEqual(hidden['title'],'')
        self.assertEqual([x['role'] for x in impl['members']],[4,4])
        self.assertEqual(len({x['actor'] for x in impl['members']}),2)
        self.assertEqual([e['step'] for e in first['events'] if e['kind']=='delegate'],[''])
        self.append(p,'task_complete',turn_id='step')
        self.append(p,'task_started',turn_id='next')
        self.append(p,'turn_plan_updated',plan=[dict(id='impl',step='Mission label',status='completed')])
        for _ in range(2):
            self.append(p,'collab_agent_spawn_end',new_thread_id='A',turn_id='step',
                        step_id='impl',call_id='spawn',prompt='Check panel')
            self.append(p,'collab_waiting_end',turn_id='step',call_id='received',
                        statuses={'A':{'status':'completed'}})
        cards=self.mission_scan()
        self.assertEqual(len(cards),2)
        previous=next(c for c in cards if c['id']==first['id'])
        current=next(c for c in cards if c['id']!=first['id'])
        self.assertLess(previous['started'],current['started'])
        self.assertEqual([e['step'] for e in previous['events'] if e['kind']=='delegate'],[impl['id']])
        self.assertEqual(len([e for e in previous['events'] if e['kind']=='reply']),1)
        self.assertNotEqual(previous['status'],'done')
        self.assertEqual(current['status'],'done')
        self.assertEqual([e['kind'] for e in current['events']],['start'])
        self.watch=sessions.Scanner(self.home)
        self.assertEqual(cards,self.mission_scan())
        self.assertNotIn('Inventory',self.watch.missions)
        with patch.dict(os.environ,OFFICE_PLAN_TITLES='0'):
            self.watch.scan(self.roots,local={'Catalog'})
            self.assertFalse(self.watch.missions)
        self.watch.scan(self.roots)
        self.assertFalse(self.watch.missions)

    def test_mission_plan_confirmation_and_revisions(self):
        self.clock=time.time()-4
        p=self.write()
        plan=[dict(step='One',status='completed'),dict(step='Two',status='in_progress')]
        self.response(p,'function_call',name='update_plan',call_id='one',arguments=json.dumps(dict(plan=plan)))
        self.assertFalse(self.mission_scan()[0]['steps'])
        self.response(p,'function_call_output',call_id='one',output='Plan updated')
        [card]=self.mission_scan()
        self.assertEqual([s['status'] for s in card['steps']],['done','working'])
        self.append(p,'plan_update',plan=[None])
        self.append(p,'plan_update',plan='malformed')
        self.assertEqual(self.mission_scan(),[card])
        self.append(p,'plan_update',plan=[dict(id='x',parent_id='y',step='One',status='in_progress'),
                                        dict(id='y',parent_id='x',step='One',status='pending')])
        late=self.clock
        self.clock-=0.5
        self.append(p,'plan_update',plan=plan)
        self.clock=late
        self.append(p,'turn_failed',turn_id='step')
        [card]=self.mission_scan()
        self.assertEqual(card['status'],'failed')
        first,second=card['steps']
        self.assertNotEqual(first['id'],second['id'])
        self.assertFalse(first['parent'] or second['parent'])
        self.assertEqual(first['status'],'unknown')
        self.assertEqual(second['status'],'planned')

    def test_mission_assignment_messages_are_on_demand(self):
        import conversations, missions
        from types import SimpleNamespace
        self.clock=time.time()-4
        p=self.write()
        self.write('A','pipeline_qa')
        self.append(p,'collab_agent_spawn_end',new_thread_id='A',prompt='Review panel',call_id='c')
        self.append(p,'task_started',turn_id='next')
        self.append(p,'collab_agent_spawn_end',new_thread_id='A',prompt='Review header',call_id='c')
        cards=self.mission_scan()
        self.assertEqual(len(cards),2)
        local=SimpleNamespace(chat=conversations.index(self.watch,'Catalog'))
        for card in cards:
            [step]=card['steps']
            self.assertEqual(step['source'],'assignment')
            self.assertEqual(step['members'][0]['role'],6)
            self.assertNotIn('Review',str(card))
            out=missions.messages(local,self.roots,'Catalog',card)
            expected='Review panel' if card['turn']==sessions.observe.anon('root') else 'Review header'
            self.assertEqual([e['text'] for e in out['events'] if 'text' in e],[expected])
            self.assertEqual(out['steps'][0]['title'],expected)
            self.assertNotIn('Review',str(card))
            self.assertNotIn('_task',str(out))

    def test_mission_assignment_labels_respect_hidden_text(self):
        import conversations, missions
        from types import SimpleNamespace
        p=self.write()
        for name,prompt in [('A','Check form'),('B','password=secret'),('C','Goal: Test checkout')]:
            self.write(name,'pipeline_developer')
            self.append(p,'collab_agent_spawn_end',new_thread_id=name,prompt=prompt,call_id=name)
        [card]=self.mission_scan()
        local=SimpleNamespace(chat=conversations.index(self.watch,'Catalog'))
        out=missions.messages(local,self.roots,'Catalog',card)
        self.assertCountEqual([s['title'] for s in out['steps']],['Check form','','Test checkout'])
        self.assertNotIn('secret',str(out))
        self.assertNotRegex(str(card),'Check form|checkout|secret')

    def test_mission_unavailable_recipient_and_ambiguous_request(self):
        p=self.write()
        self.append(p,'collab_agent_spawn_end',new_thread_id='missing',prompt='Check panel')
        self.append(p,'collab_agent_spawn_end',new_thread_id='failed',status='failed')
        self.append(p,'task_started')
        self.append(p,'plan_update',plan=[dict(step='Ignore',status='completed')])
        [card]=self.mission_scan()
        [step]=card['steps']
        self.assertEqual(step['source'],'assignment')
        self.assertFalse(step['members'])
        self.assertTrue(card['partial'])
        self.assertNotRegex(str(card),'Check panel|Ignore')
        self.assertNotEqual(card['status'],'done')

    def test_mission_late_text_is_bound_to_original_turn(self):
        import conversations, missions
        from types import SimpleNamespace
        p=self.write()
        self.write('A','pipeline_developer')
        for turn, label in [('step','First'),('next','Second')]:
            if turn=='next':
                self.append(p,'task_complete',turn_id='step')
                self.append(p,'task_started',turn_id=turn)
            self.append(p,'plan_update',plan=[dict(id='impl',step=label,status='in_progress')])
        for turn, text in [('next','Review menu'),('step','Build panel')]:
            self.append(p,'collab_agent_spawn_end',new_thread_id='A',turn_id=turn,
                        step_id='impl',call_id='reused',prompt=text)
        cards=self.mission_scan()
        local=SimpleNamespace(chat=conversations.index(self.watch,'Catalog'))
        by_title={card['title']:missions.messages(local,self.roots,'Catalog',card) for card in cards}
        self.assertEqual(set(by_title),{'First','Second'})
        for title, expected in [('First','Build panel'),('Second','Review menu')]:
            self.assertEqual([e['text'] for e in by_title[title]['events'] if 'text' in e],[expected])

    def test_mission_plan_before_large_output(self):
        p=self.write()
        self.response(p,'function_call',name='functions.update_plan',call_id='plan',
                      arguments=json.dumps(dict(plan=[dict(step='Review changes',status='completed')])))
        self.response(p,'function_call_output',call_id='plan',output='Plan updated')
        for _ in range(32):
            self.response(p,'function_call_output',output='private output'*5600)
        [card]=self.mission_scan()
        self.assertEqual([s['title'] for s in card['steps']],['Review changes'])
        self.assertTrue(card['partial'])
        self.assertNotIn('private output',str(card))

    def test_mission_tail_preserves_request(self):
        p=self.write()
        self.append(p,'plan_update',plan=[dict(step='Before',status='pending')])
        [initial]=self.mission_scan()
        for _ in range(32):
            self.response(p,'function_call_output',output='private output'*5600)
        self.append(p,'plan_update',turn_id='step',root_turn_id='root',
                    plan=[dict(step='After',status='in_progress')])
        for cold in (False,True):
            if cold:self.watch=sessions.Scanner(self.home)
            [card]=self.mission_scan()
            self.assertEqual(card['id'],initial['id'])
            self.assertEqual(card['steps'][0]['title'],'After')
            self.assertTrue(card['partial'])
            self.assertNotIn('private output',str(card))
            self.append(p,'plan_update',plan=[dict(step='After',status='completed')])
            self.assertEqual(self.mission_scan()[0]['steps'][0]['status'],'done')

    def test_mission_opencode(self):
        import conversations, missions
        from types import SimpleNamespace
        path=self.opencode_fixture(self.folders[0])
        with patch.dict(os.environ,OPENCODE_DB=str(path)),closing(sqlite3.connect(path)) as db:
            self.oc_pair(db,self.folders[0])
            self.watch.scan(self.roots,local={'Catalog'})
            [card]=self.watch.missions['Catalog']
            self.assertEqual([e['kind'] for e in card['events']],['start','delegate','send','reply'])
            self.assertNotRegex(str(card),'Task|Done|secret|private')
            local=SimpleNamespace(chat=conversations.index(self.watch,'Catalog'))
            out=missions.messages(local,self.roots,'Catalog',card)
            self.assertEqual(out['events'][1]['text'],'Task 1')
            self.assertNotIn('secret',str(out))
            db.execute("UPDATE session_v2 SET time_busy=time_updated WHERE id='parent'")
            db.commit()
            self.watch.scan(self.roots,local={'Catalog'})
            [current]=self.watch.missions['Catalog']
            self.assertNotEqual(card['id'],current['id'])
            self.assertEqual([e['kind'] for e in current['events']],['start'])

    def test_plan_and_wait_lifecycle(self):
        p=self.write()
        self.write('A','pipeline_qa')
        def plan(text):
            self.response(p,'function_call',name='update_plan',arguments=json.dumps(dict(plan=[
                dict(step='Done',status='completed'),dict(step=text,status='in_progress')])))
            return self.watch.scan(self.roots)['Catalog']
        private='Check product list'
        main=sessions.observe.anon('parent')
        self.assertNotIn(private,json.dumps(plan(private)))
        self.assertEqual(self.watch.details['Catalog'][main][2]['step'],private)
        self.response(p,'function_call',name='wait_agent',arguments='{"ids":["A"]}',call_id='w')
        board=self.watch.scan(self.roots)['Catalog']
        item=next(e for e in board['items'] if not e['actor'])
        self.assertEqual(item['waiting_for'],[sessions.observe.anon('A')])
        self.assertFalse(board['links'])
        self.response(p,'function_call_output',call_id='w',output='{"status":{"A":{"completed":"ok"}}}')
        self.assertEqual(self.watch.scan(self.roots)['Catalog']['links'][0]['kind'],'reply')
        self.append(p,'task_complete')
        self.watch.scan(self.roots)
        self.assertFalse(self.watch.details['Catalog'])
        self.append(p,'task_started',turn_id='another')
        with patch.dict(os.environ,OFFICE_PLAN_TITLES='0'):
            plan('Keep me private')
            self.assertFalse(self.watch.details['Catalog'])
        plan('Review password=secret')
        self.assertEqual(self.watch.details['Catalog'][main][2]['step'],'Review password=[…]')
        self.response(p,'function_call',name='exec_command',arguments='{"cmd":"npm test"}')
        item=next(e for e in self.watch.scan(self.roots)['Catalog']['items'] if not e['actor'])
        self.assertEqual(item['action'],'test')

    def test_activity_survives_generic_updates(self):
        main=self.write()
        other=self.write('A','pipeline_qa')
        self.append(main,'exec_command_begin',call_id='run',command=[
            '/bin/zsh','-lc','git diff -- /tmp/sample/catalog/List.tsx'])
        self.response(other,'function_call',name='exec_command',call_id='test',arguments=json.dumps({
            'cmd':'cd /private && npx playwright test tests/product-list.spec.ts'}))
        key=sessions.observe.anon('parent')
        child=sessions.observe.anon('A')
        board=self.watch.scan(self.roots)
        details=self.watch.details['Catalog']
        self.assertNotRegex(json.dumps(board),'List.tsx|product-list|private')
        self.assertEqual(details[key][2],{'activity':'Проверка правок · List.tsx','previous':False})
        self.assertEqual(details[child][2]['activity'],'Тесты · product-list.spec.ts')
        self.append(main,'exec_command_end',call_id='run',stdout='sensitive tool output')
        self.response(main,'function_call_output',call_id='run',output='secret text')
        self.response(main,'reasoning',summary='private reasoning')
        self.append(main,'token_count')
        self.watch.scan(self.roots)
        self.assertEqual(self.watch.details['Catalog'][key][2],
                         {'activity':'Проверка правок · List.tsx','previous':True})
        self.assertNotRegex(str(self.watch.details),'Users|private|secret|sensitive')
        self.watch.scan(self.roots,time.time()+121)
        self.assertEqual(self.watch.details['Catalog'],{})
        self.append(main,'task_started',turn_id='another')
        self.watch.scan(self.roots)
        self.assertNotIn(key,self.watch.details['Catalog'])

    def test_nested_tools_and_generic_results(self):
        review=self.write('R','pipeline_reviewer')
        key=sessions.observe.anon('R')
        def detail():
            snapshot=self.watch.scan(self.roots)['Catalog']
            self.assertNotRegex(str(snapshot),'product|secret|Проверка правок')
            return self.watch.details['Catalog'][key][2]
        run='text(await tools.exec_command({cmd:"pwd; git status && git diff -- src/product.tsx",workdir:"/private"}))'
        self.response(review,'custom_tool_call',name='exec',namespace='functions',input=run,call_id='run')
        self.assertEqual(detail(),dict(activity='Проверка правок · product.tsx',previous=False))
        self.response(review,'custom_tool_call_output',call_id='run',output='secret output')
        self.response(review,'function_call',name='unknown',arguments='{"key":"secret"}',call_id='next')
        self.assertEqual(detail(),dict(activity='Проверка правок · product.tsx',previous=True))
        self.response(review,'function_call_output',call_id='next',output='private output')
        self.assertEqual(detail(),dict(activity='Проверка правок · product.tsx',previous=True))
        self.response(review,'custom_tool_call',name='exec',input='await tools.exec_command({cmd: variable})')
        self.assertTrue(detail()['previous'])
        self.response(review,'custom_tool_call_output',output='ignored')
        self.assertNotRegex(str(self.watch.cache.values()),'private output|secret|workdir|/private|variable')
        self.response(review,'local_shell_call',action={'type':'exec','command':['/bin/zsh','-lc','npx playwright test product.spec.ts']})
        self.assertEqual(detail()['activity'],'Тесты · product.spec.ts')
        self.append(review,'mcp_tool_call_begin',invocation={'tool':'browser_snapshot','arguments':{'url':'secret'}})
        self.assertEqual(detail()['activity'],'Проверка структуры страницы')
        self.response(review,'function_call',name='functions.exec_command',arguments='{"cmd":"cat src/Button.tsx"}')
        self.assertEqual(detail()['activity'],'Чтение · Button.tsx')
        self.append(review,'agent_message',phase='commentary',message='Нашёл расхождение. Проверяю панель инструментов.')
        self.assertEqual(detail()['progress'],'Нашёл расхождение. Проверяю панель инструментов')
        self.append(review,'task_complete')
        self.watch.scan(self.roots)
        self.assertFalse(self.watch.details['Catalog'])

    def test_assignment_scoped_to_child_and_first_turn(self):
        parent=self.write()
        first=self.write('A','pipeline_qa')
        second=self.write('B','pipeline_qa')
        self.write('C','pipeline_reviewer',1)
        self.write('D','pipeline_developer')
        self.append(parent,'user_message',message='Проверить чужую переписку')
        self.response(parent,'function_call',name='collaboration.spawn_agent',call_id='a',
                      arguments=json.dumps(dict(message='Ты QA. Проверь фильтры каталога. Secret text.')))
        self.response(parent,'function_call_output',call_id='a',output='{"agent_id":"A","nickname":"private"}')
        for dest,text in [('B','Задача: Протестируй меню списка.'),('C','Проверь чужой проект.'),('D','Проверь пароль 123.')]:
            self.append(parent,'collab_agent_spawn_end',new_thread_id=dest,prompt=text)
        self.response(first,'function_call',name='unsupported',arguments='{}')
        self.response(first,'function_call_output',output='sensitive')
        self.response(second,'function_call',name='unsupported',arguments='{}')
        board=self.watch.scan(self.roots)
        a,b=map(sessions.observe.anon,('A','B'))
        details=self.watch.details['Catalog']
        self.assertEqual(details[a][2],{'assignment':'Проверь фильтры каталога'})
        self.assertEqual(details[b][2],{'assignment':'Протестируй меню списка'})
        self.assertEqual(details[sessions.observe.anon('D')][2]['assignment'],'Проверь пароль […]')
        self.assertFalse(self.watch.details['Inventory'])
        self.assertNotRegex(str(details),'secret|пароль 123|private|чуж|sensitive')
        self.assertNotRegex(str(board),'assignment|фильтры|меню')
        self.append(first,'task_complete')
        self.append(first,'task_started',turn_id='another')
        self.append(second,'turn_aborted')
        self.watch.scan(self.roots)
        self.assertNotIn(a,self.watch.details['Catalog'])
        self.assertNotIn(b,self.watch.details['Catalog'])
        with patch.dict(os.environ,OFFICE_PLAN_TITLES='0'):
            other=sessions.Scanner(self.home)
            other.scan(self.roots)
            self.assertFalse(other.details['Catalog'])
            self.assertNotIn('фильтры',str(other.cache))

    def test_behavioral_goal_during_test_run(self):
        p=self.write()
        qa=self.write('A','pipeline_qa')
        requirement='гость не может менять данные без разрешения владельца'
        task='Проверь, что '+requirement
        self.response(p,'function_call',name='spawn_agent',call_id='spawn',
                      arguments=json.dumps({'items':[{'type':'text','text':'QA: '+task+'.'}]}))
        self.response(p,'function_call_output',call_id='spawn',output='{"agent_id":"A"}')
        self.response(qa,'function_call',name='exec_command',call_id='test',
                      arguments=json.dumps({'cmd':'npx playwright test tests/list.spec.ts'}))
        key=sessions.observe.anon('A')
        def check():
            result=self.watch.scan(self.roots)
            self.assertNotIn(requirement,str(result))
            return self.watch.details['Catalog'][key][2]
        self.assertEqual(check(),dict(activity='Тесты · list.spec.ts',previous=False,assignment=task))
        self.response(qa,'function_call_output',call_id='test',output='fake scenario')
        self.assertTrue(check()['previous'])
        self.assertEqual(check()['assignment'],task)
        self.append(qa,'agent_message',phase='commentary',message='Запускаю тесты. Проверяю, что '+requirement+'.')
        self.assertEqual(check()['progress'],'Проверяю, что '+requirement)
        self.append(qa,'agent_message',phase='commentary',message='Цель: Проверить отмену разрешения.')
        self.assertEqual(check()['progress'],'Проверить отмену разрешения')
        self.append(qa,'turn_aborted')
        self.watch.scan(self.roots)
        self.assertNotIn(key,self.watch.details['Catalog'])

    def test_agent_history_parallel_and_reload(self):
        a=self.write('A','pipeline_qa')
        b=self.write('B','pipeline_qa')
        anon=sessions.observe.anon
        key=(anon('parent'),anon('A'))
        def history():
            snapshots=self.watch.scan(self.roots)
            self.assertNotRegex(str(snapshots),'operations|tsx|secret|spec.ts')
            return self.watch.operations['Catalog'][key]
        self.response(a,'function_call',name='exec_command',call_id='read',
                      arguments=json.dumps(dict(cmd='cat /private/src/List.tsx')))
        self.append(a,'exec_command_begin',call_id='read',command=['cat','src/List.tsx'])
        self.response(a,'function_call',name='exec_command',call_id='test',
                      arguments=json.dumps(dict(cmd='npx playwright test list.spec.ts')))
        self.response(b,'function_call',name='exec_command',call_id='test',arguments='{"cmd":"cat Other.tsx"}')
        initial=history()
        self.assertEqual(len(initial),3)
        self.assertEqual(initial[0]['label'],'Тесты · list.spec.ts')
        self.assertNotIn('end',initial[0])
        self.response(a,'function_call_output',call_id='test',output='secret result')
        self.append(a,'exec_command_end',call_id='read',exit_code=1,stdout='secret output')
        self.response(a,'function_call_output',call_id='read',output='private')
        updated=history()
        self.assertEqual(updated[0]['stamp'],initial[0]['stamp'])
        self.assertNotIn('end',initial[0])
        self.assertTrue(updated[0]['reply'])
        self.assertFalse(updated[1]['reply'])
        self.assertLessEqual(updated[0]['end'],updated[1]['end'])
        self.assertEqual(updated[1]['code'],1)
        self.assertNotRegex(str(updated),'Other|secret|private|call_id')
        self.assertIn('Other.tsx',str(self.watch.operations['Catalog'][anon('parent'),anon('B')]))
        self.append(a,'task_complete')
        self.assertEqual(history()[0]['label'],'Шаг завершён')
        self.append(a,'task_started',turn_id='another')
        self.response(a,'function_call',name='exec_command',call_id='test',arguments='{"cmd":"cat Next.tsx"}')
        after=history()
        self.assertNotIn('end',after[0])
        self.assertEqual(len(after),6)
        self.watch=sessions.Scanner(self.home)
        self.assertEqual(history(),after)
        self.assertEqual(history(),after)
        with patch.dict(os.environ,OFFICE_PLAN_TITLES='0'):
            self.watch.scan(self.roots)
            self.assertFalse(self.watch.operations['Catalog'])

    def test_history_bound_and_unmatched_result(self):
        state={}
        for i in range(110):
            sessions.task_details.operation(state,'function_call',100+i,str(i),label='Чтение')
        self.assertEqual(len(state['operations']),100)
        self.assertEqual(state['operations'][0][1]['stamp'],110)
        sessions.task_details.operation(state,'function_call_output',220,'absent')
        self.assertEqual(state['operations'][-1][1]['kind'],'result')
        self.assertNotIn('end',state['operations'][-2][1])
        sessions.task_details.operation(state,'function_call',240,'one',label='Чтение · One.ts')
        sessions.task_details.operation(state,'function_call',240,'two',label='Чтение · Two.ts')
        sessions.task_details.operation(state,'exec_command_end',241,'two',payload={'exit_code':0})
        sessions.task_details.operation(state,'exec_command_end',241,'one',payload={'exit_code':1})
        self.assertEqual([(r['label'],r['code']) for _,r in state['operations'][-2:]],
                         [('Чтение · One.ts',1),('Чтение · Two.ts',0)])

    def test_history_describes_separate_terminal_patch_and_mcp_results(self):
        main=self.write()
        key=sessions.observe.anon('parent')
        self.append(main,'exec_command_end',call_id='orphan1',exit_code=0,
                    command=['/bin/zsh','-lc',"cd app && sed -n '30,90p' src/orders.ts"],stdout='secret')
        self.append(main,'exec_command_end',call_id='orphan2',exit_code=1,command='unknown',
                    parsed_cmd=[dict(type='read',name='Panel.tsx',cmd='secret')])
        self.append(main,'patch_apply_end',call_id='orphan3',success=True,changes={
            'src/orders.ts':dict(type='update',unified_diff='@@\n-old private\n+secret code\n+new code')})
        self.append(main,'mcp_tool_call_end',call_id='mcp',invocation=dict(
            tool='github_get_pr_diff',arguments={'pr_number':23,'token':'secret'}),result={'Err':'private'})
        self.append(main,'item_completed',item=dict(type='FileChange',id='change',status='failed',
                    changes=[dict(kind={'type':'add'},path='src/Panel.tsx')]))
        self.response(main,'function_call_output',call_id='unknown',output='secret')
        board=self.watch.scan(self.roots)
        rows=self.watch.operations['Catalog'][key,key]
        self.assertNotRegex(str(board),'Panel|invites|outcome|added')
        self.assertNotRegex(str(rows),'Результат инструмента|Вызов инструмента|src/|secret|private|new code|call_id')
        self.assertEqual(len(rows),7)
        self.assertEqual(rows[0]['label'],'Ответ без данных о вызове')
        self.assertEqual((rows[1]['label'],rows[1]['outcome']),('Создание файла · Panel.tsx','Правки не применены'))
        self.assertEqual((rows[2]['label'],rows[2]['outcome']),('Проверка правок · PR #23','Ошибка инструмента'))
        self.assertEqual(rows[3],dict(kind='result',stamp=rows[3]['stamp'],label='Изменение файла · orders.ts',
                                      outcome='Правки применены',added=2,removed=1))
        self.assertEqual(rows[4]['label'],'Чтение · Panel.tsx')
        self.assertEqual(rows[5]['label'],'Чтение · orders.ts · строки 30–90')
        self.assertTrue(all('end' not in row for row in rows))

    def test_history_explicit_ids_and_exit_metadata_only(self):
        main=self.write()
        key=sessions.observe.anon('parent')
        self.response(main,'custom_tool_call',name='apply_patch',call_id='change',
                      input='*** Begin Patch\n*** Update File: src/orders.ts\n@@\n+secret\n*** End Patch')
        self.append(main,'patch_apply_end',toolCallId='change',success=True,changes={'src/orders.ts':{'type':'update'}})
        self.response(main,'custom_tool_call_output',call_id='change',output='private')
        self.response(main,'function_call',name='exec_command',call_id='run',arguments='{"cmd":"npm test"}')
        self.response(main,'function_call_output',call_id='run',
                      output='Chunk ID: abcd\nWall time: 0.1 seconds\nProcess exited with code 2\nOutput:\nsecret')
        self.response(main,'function_call',name='write_stdin',call_id='poll',arguments='{}')
        self.response(main,'function_call_output',call_id='poll',output='secret\nProcess exited with code 0\n')
        self.response(main,'function_call',name='functions.exec',call_id='wrap',arguments='{}')
        self.response(main,'function_call_output',call_id='wrap',output='{"metadata":{"exit_code":0},"output":"secret"}')
        self.watch.scan(self.roots)
        rows=self.watch.operations['Catalog'][key,key]
        self.assertEqual(len(rows),5)
        self.assertEqual((rows[0]['label'],rows[0]['code']),('Выполнение сценария Codex',0))
        self.assertNotIn('code',rows[1])
        self.assertEqual(rows[1]['label'],'Связь с запущенным процессом')
        self.assertEqual((rows[2]['label'],rows[2]['code']),('Тесты · npm',2))
        self.assertFalse(rows[3]['reply'])
        self.assertEqual(rows[3]['added'],1)
        self.assertEqual(rows[3]['outcome'],'Правки применены')
        # Keys are log paths, which can start with /private/var on macOS.
        self.assertNotRegex(str(self.watch.cache.values()),'secret|private|Process exited|src/|npm test')

    def test_only_safe_progress(self):
        main=self.write()
        self.assertEqual(sessions.task_details.assignment('Проверь правки в web/src/Toolbar.tsx.'),'Проверь правки в web/src/Toolbar.tsx')
        self.assertEqual(sessions.task_details.assignment('Проверь токен доступа'),'Проверь токен доступа')
        def message(phase,role,text):
            self.response(main,'message',phase=phase,role=role,content=[{'type':'output_text','text':text}])
            self.watch.scan(self.roots)
            return self.watch.details['Catalog']
        self.assertFalse(message('commentary','user','Проверяю сообщения'))
        self.assertFalse(message('final_answer','assistant','Проверяю итог'))
        for line in ('Проверяю пароль 123','Проверяю https://example.com','Проверяю /tmp/example/private',
                     'Цель: Проверяю пароль 123'):
            detail=next(iter(message('commentary','assistant',line).values()))[2]
            self.assertEqual(detail['progress'],line.removeprefix('Цель: ').replace('123','[…]'))
        self.assertFalse(message('final_answer','assistant','Цель: Проверить ограничение'))
        self.assertFalse(message('commentary','user','Цель: Проверить ограничение'))
        data=message('commentary','assistant','Проверяю правки в списке. Остальной текст.')
        latest=next(iter(data.values()))[2]
        self.assertEqual(latest['progress'],'Проверяю правки в списке')
        self.assertAlmostEqual(latest['progressAt'],time.time(),delta=5)
        self.append(main,'task_complete')
        self.watch.scan(self.roots)
        self.assertFalse(self.watch.details['Catalog'])

    def test_commentary_finding_replaces_check_and_deduplicates_codex_records(self):
        main=self.write()
        key=sessions.observe.anon('parent')
        def scan():
            result=self.watch.scan(self.roots)
            self.assertNotRegex(str(result),'приглашен|проверю|Кнопка|progress')
            rows=self.watch.operations['Catalog'][key,key]
            return self.watch.details['Catalog'].get(key,(None,None,{}))[2], [
                row for row in rows if row['kind']=='commentary']
        self.append(main,'agent_message',phase='commentary',message='Проверю, что видно в заказе.')
        self.assertEqual(scan()[0]['progress'],'Проверю, что видно в заказе')
        first='Нашёл причину. Кнопка видна до подтверждения заказа.'
        second='Разделю эти состояния.'
        self.append(main,'item_completed',turn_id='step',item={
            'type':'AgentMessage','id':'msg1','phase':'commentary',
            'content':[dict(type='Text',text=first+' '+second)]})
        current,rows=scan()
        self.assertEqual(current['progress'],first.rstrip('.'))
        self.assertEqual(current['progressAt'],rows[0]['stamp'])
        self.assertEqual(rows[0]['label'],first+' '+second)
        self.assertEqual(len(rows),2)
        self.response(main,'message',id='msg1',role='assistant',phase='commentary',
                      content=[dict(type='output_text',text=x) for x in (first,second)])
        self.append(main,'exec_command_begin',command='git diff -- Invite.tsx')
        updated,after=scan()
        self.assertEqual(after,rows)
        self.assertEqual(updated['progressAt'],current['progressAt'])
        self.assertEqual(updated['progress'],current['progress'])
        self.assertIn('Invite.tsx',updated['activity'])
        self.response(main,'message',id='msg2',role='assistant',phase='commentary',
                      content=[dict(type='output_text',text='Всё готово.'),dict(type='output_text',text='Тесты прошли.')])
        self.assertEqual(scan()[0]['progress'],'Всё готово. Тесты прошли')
        self.append(main,'item_completed',turn_id='old',item=dict(type='agentMessage',phase='commentary',text='Старое сообщение'))
        self.assertEqual(len(scan()[1]),3)
        self.watch=sessions.Scanner(self.home)
        self.assertEqual(len(scan()[1]),3)
        self.append(main,'task_complete')
        self.assertEqual(scan()[0],{})
        self.assertEqual(len(scan()[1]),3)

    def test_commentary_privacy_and_invalidation(self):
        main=self.write()
        key=sessions.observe.anon('parent')
        def check():
            self.watch.scan(self.roots)
            return self.watch.details['Catalog'].get(key,(None,None,{}))[2].get('progress')
        def comment(text):
            self.append(main,'agent_message',phase='commentary',message=text)
            return check()
        self.assertEqual(comment('Проверяю фильтр.'),'Проверяю фильтр')
        self.assertEqual(comment('Нашёл пароль.'),'Нашёл пароль')
        self.assertEqual(comment('Описание в https://invalid.example'),'Описание в https://invalid.example')
        self.assertEqual(comment('Исправлена сортировка. API key: sample.'),'Исправлена сортировка. API key:[…]')
        self.assertFalse(comment('password=sample'))
        self.assertEqual(comment('Проверяю тесты.\n~~~\nstatus = 42\n~~~'),'Проверяю тесты')
        self.response(main,'reasoning',summary='закрытый текст')
        self.response(main,'message',role='user',phase='commentary',content=[dict(type='output_text',text='закрытый текст')])
        self.assertEqual(check(),'Проверяю тесты')
        self.response(main,'message',role='assistant',phase='final_answer',content=[dict(type='output_text',text='закрытый текст')])
        self.assertFalse(check())
        self.assertIn('status = 42',str(self.watch.cache))
        self.assertNotRegex(str(self.watch.cache),'закрытый|sample')
        with patch.dict(os.environ,OFFICE_PLAN_TITLES='0'):
            self.watch=sessions.Scanner(self.home)
            self.assertFalse(check())
            self.assertFalse(self.watch.operations['Catalog'])
            self.assertNotIn('сортировка',str(self.watch.cache))

    def test_patch_and_pull_request(self):
        main=self.write()
        def detail():
            self.watch.scan(self.roots)
            return next(iter(self.watch.details['Catalog'].values()))[2]
        self.response(main,'custom_tool_call',name='apply_patch',
                      input='*** Update File: app/Product.tsx\n+secret code\n*** Add File: .env')
        self.assertEqual(detail()['activity'],'Правки · Product.tsx')
        self.append(main,'patch_apply_begin',changes={'app/List.vue':{'patch':'secret'},'auth/token.json':{}})
        self.assertEqual(detail()['activity'],'Правки · List.vue')
        self.append(main,'item_started',item=dict(type='commandExecution',command='gh pr diff 547'))
        self.assertEqual(detail()['activity'],'Проверка правок · PR #547')
        self.append(main,'item_completed',item=dict(type='fileChange',changes=[{'path':'src/list.css'}]))
        self.assertEqual(detail(),{'activity':'Правки · list.css','previous':True})
        with patch.dict(os.environ,OFFICE_PLAN_TITLES='0'):
            self.watch.scan(self.roots)
            self.assertFalse(self.watch.details['Catalog'])

    def test_work_time_across_turns_waits_and_restart(self):
        t=int(time.time())-600
        self.clock=t
        path=self.write('A','pipeline_qa')
        def at(offset,event,**kwargs):
            self.clock=t+offset
            self.append(path,event,**kwargs)
        def item(scanner):
            return scanner.scan(self.roots)['Catalog']['items'][0]
        at(10,'collab_waiting_begin')
        at(20,'token_count')
        waiting=item(self.watch)
        self.assertAlmostEqual(waiting['workSeconds'],10)
        self.assertNotIn('workSince',waiting)
        at(50,'collab_waiting_end')
        at(60,'turn_completed',turn_id='another')
        at(70,'task_complete',turn_id='step')
        at(75,'shutdown_complete')
        self.assertAlmostEqual(item(self.watch)['workSeconds'],30)
        at(500,'turn_started',turn_id='next')
        at(510,'exec_approval_request')
        at(525,'exec_command_begin')
        running=item(self.watch)
        self.assertAlmostEqual(running['workSeconds'],40)
        self.assertAlmostEqual(running['workSince'],t+525.01)
        at(530,'request_user_input')
        at(550,'turn_aborted',turn_id='next')
        final=item(self.watch)
        self.assertAlmostEqual(final['workSeconds'],45)
        self.assertNotIn('workSince',final)
        with patch.dict(os.environ,OFFICE_PLAN_TITLES='0'):
            self.assertEqual(item(sessions.Scanner(self.home)),final)

    def test_work_time_large_log_and_missing_start(self):
        self.clock=int(time.time())-100
        path=self.write()
        self.clock+=10
        self.response(path,'function_call',name='wait_agent',arguments='{}')
        self.assertAlmostEqual(self.watch.scan(self.roots)['Catalog']['items'][0]['workSeconds'],10.01,places=5)
        self.response(path,'message',role='user',content='X'*(sessions.MAX_FILE+100))
        self.clock+=40
        self.response(path,'function_call_output',output='{}')
        self.clock+=20
        self.append(path,'task_complete')
        item=self.watch.scan(self.roots)['Catalog']['items'][0]
        self.assertAlmostEqual(item['workSeconds'],30.02,places=5)
        cold=sessions.Scanner(self.home).scan(self.roots)['Catalog']['items'][0]
        self.assertEqual(cold['workSeconds'],item['workSeconds'])
        self.assertNotIn('workSince',item)
        path.write_text(path.read_text().splitlines()[0]+'\n')
        self.append(path,'task_complete')
        self.assertNotIn('workSeconds',self.watch.scan(self.roots)['Catalog']['items'][0])

    def test_existing(self):
        p=self.write()
        self.append(p,'user_message',message='PIPELINE: DEMO-132 secret text')
        a=self.write('A','pipeline_qa')
        self.append(a,'exec_command_begin',command='do not forward')
        self.write('B','pipeline_reviewer')
        self.write('C','pipeline_writer',1)
        self.write('X','pipeline_designer',2)
        board=self.watch.scan(self.roots)
        self.assertEqual({e['role'] for e in board['Catalog']['items']},{-1,5,6})
        self.assertEqual({e['role'] for e in board['Inventory']['items']},{2})
        self.assertNotRegex(json.dumps(board),'secret|do not forward|parent|Private')
        self.assertEqual(len(set(x['session'] for x in board['Catalog']['items'])),1)
        self.assertTrue(all(x['status']=='recent' for x in board['Catalog']['items']))
        self.assertTrue(any(x['ticket']=='DEMO-132' for x in board['Catalog']['items']))
        with a.open('a') as f:f.write('{"timestamp":')
        self.assertEqual(self.watch.scan(self.roots),board)
        with a.open('a') as f:f.write(str(time.time())+',"type":"event_msg","payload":{"type":"task_complete"}}\n')
        updated=self.watch.scan(self.roots)
        self.assertEqual(next(e for e in updated['Catalog']['items'] if e['role']==6)['status'],'idle')
        again=sessions.Scanner(self.home).scan(self.roots)
        self.assertEqual(again,updated)
        old=self.watch.scan(self.roots,time.time()+181)
        self.assertTrue(all(e['status']!='recent' for e in old['Catalog']['items']))
        self.assertEqual(self.watch.scan({'new':self.roots['Inventory']})['new']['items'][0]['role'],2)
    def test_break_belongs_to_parent_turn(self):
        self.clock=time.time()-60
        main=self.write()
        child=self.write('A','pipeline_qa')
        self.append(child,'task_started',turn_id='personal')
        self.append(child,'task_complete',turn_id='personal')
        def turn():
            items=self.watch.scan(self.roots)['Catalog']['items']
            return next(e['turn'] for e in items if e['actor'])
        self.assertEqual(turn(),sessions.observe.anon('root'))
        self.append(main,'task_started',turn_id='next')
        self.assertEqual(turn(),sessions.observe.anon('personal'))

    def test_token_count(self):
        path=self.write()
        def item(scanner):
            return scanner.scan(self.roots)['Catalog']['items'][0]
        self.assertNotIn('tokenCount',item(self.watch))
        for n in (20,45,45,None,True,-1,'99'):
            self.append(path,'token_count',info={'total_token_usage':{'total_tokens':n}})
        self.assertEqual(item(self.watch)['tokenCount'],45)
        self.response(path,'message',role='user',content='X'*(sessions.MAX_FILE+100))
        self.append(path,'task_complete')
        self.assertEqual(item(sessions.Scanner(self.home))['tokenCount'],45)
        self.append(path,'token_count',info={'total_token_usage':{'total_tokens':60}})
        final=item(self.watch)
        self.assertEqual(final['tokenCount'],60)
        self.assertEqual(final['status'],'idle')

    def test_runtime(self):
        with patch.object(self,'event_time',return_value=time.time()):
            path=self.write('A','pipeline_qa')
            self.append(path,'token_count',info={'total_token_usage':{'total_tokens':123}})
        live=[dict(id='A',agentRole='pipeline_qa',cwd=self.roots['Catalog'],
                   status={'type':'active','activeFlags':['waitingOnApproval']},
                   source={'subAgent':{'thread_spawn':{'parent_thread_id':'parent'}}},preview='secret')]
        with patch.object(Path,'is_socket',return_value=True),patch.object(sessions,'rpc_threads',return_value=iter(live)):
            sock=self.home/'app-server-control/app-server-control.sock'
            sock.parent.mkdir();sock.touch()
            data=self.watch.scan(self.roots)
            self.assertTrue(data['Catalog']['runtime'])
            self.assertEqual(len(data['Catalog']['items']),1)
            self.assertEqual(data['Catalog']['items'][0]['status'],'approval')
            self.assertEqual(data['Catalog']['items'][0]['workSeconds'],0)
            self.assertEqual(data['Catalog']['items'][0]['tokenCount'],123)
            self.assertNotIn('workSince',data['Catalog']['items'][0])
            self.assertEqual(data['Catalog']['items'][0]['turn'],sessions.observe.anon('root'))
            self.assertNotIn('secret',json.dumps(data))
    def test_runtime_state_changes(self):
        self.write('A','pipeline_qa')
        live=dict(id='A',agentRole='pipeline_qa',cwd=self.roots['Catalog'],
                  parentThreadId='parent',status={'type':'active','activeFlags':[]})
        sock=self.home/'app-server-control/app-server-control.sock'
        sock.parent.mkdir();sock.touch()
        t=time.time()
        with patch.object(Path,'is_socket',return_value=True),patch.object(sessions,'rpc_threads',return_value=[live]) as rpc:
            def read(dt):return self.watch.scan(self.roots,t+dt)['Catalog']['items'][0]
            self.assertEqual(read(0)['status'],'active')
            self.assertEqual(read(1)['session'],sessions.observe.anon('parent'))
            live['status']={'type':'idle'}
            self.assertEqual(read(5)['status'],'idle')
            rpc.side_effect=TimeoutError()
            self.assertEqual(read(10)['status'],'recent')
            self.assertEqual(read(200)['status'],'uncertain')

    def test_rpc(self):
        from contextlib import nullcontext
        class Socket:
            calls=[]
            def send(self,s):
                data=json.loads(s)
                self.calls.append(data['method'])
                self.obj=data
            def recv(self,timeout):
                n=self.obj['id']
                res={1:{'userAgent':'codex'},2:{'data':['A']},10:{'thread':{'id':'A'}}}
                return json.dumps(dict(id=n,result=res[n]))
        sock=Socket()
        with patch('websockets.sync.client.unix_connect',return_value=nullcontext(sock)):
            self.assertEqual(list(sessions.rpc_threads('example')),[{'id':'A'}])
        self.assertEqual(sock.calls,['initialize','initialized','thread/loaded/list','thread/read'])
        self.assertFalse(sock.obj['params']['includeTurns'])
    def test_discovery(self):
        conn=sqlite3.connect(self.home/'state_5.sqlite')
        conn.execute('CREATE TABLE threads(cwd TEXT,updated_at INT,archived INT)')
        conn.executemany('INSERT INTO threads VALUES(?,2,?)',[(str(p),int(i==2)) for i,p in enumerate(self.folders)])
        conn.commit();conn.close()
        self.assertEqual(set(sessions.folders(self.home)),set(self.folders[:2]))
    def test_toml(self):
        config=self.home/'config.toml'
        hooks=self.home/'hooks.json'
        before='# custom user settings\n[[hooks.SessionStart]]\n[[hooks.SessionStart.hooks]]\ntype="command"\ncommand="echo existing"\n'
        config.write_text(before)
        with patch.object(bridge,'hooks',hooks),patch('builtins.print'):
            _,raw=bridge.config_edit('echo office',None,False);hooks.write_bytes(raw)
            def change(remove=False):
                updates=hookconfig.changes(hooks,'echo office','echo office',remove,bridge.config_edit)
                hookconfig.apply(updates,self.root,bridge.safe_write)
                return updates
            change()
            self.assertFalse(hooks.exists())
            self.assertEqual(change(),[])
            self.assertEqual(config.read_text().count('echo office'),7)
            self.assertEqual(config.read_text().count('echo existing'),1)
            change(True)
            self.assertEqual(config.read_text(),before)
            hooks.write_bytes(bridge.config_edit('another team',None,False)[1])
            unchanged=hooks.read_bytes()
            change()
            self.assertEqual(hooks.read_bytes(),unchanged)
    def opencode_fixture(self,folder):
        path=self.root/'opencode.db'
        now=int(time.time()*1000)
        with closing(sqlite3.connect(path)) as db:
            db.executescript('''
                CREATE TABLE session_v2(id,parent_id,directory,agent,time_busy,time_idle,time_updated,time_archived);
                CREATE TABLE session_message(id,session_id,type,seq,time_updated,time_created,data);
                CREATE TABLE session_part(session_id,message_id,type,ordinal,time_updated,data);
            ''')
            db.execute("INSERT INTO session_v2 VALUES ('parent',NULL,?,'build',?,NULL,?,NULL)",
                       (str(folder),now-1000,now))
            db.execute("INSERT INTO session_message VALUES ('m','parent','assistant',1,?,?,'{}')",(now,now-900))
            db.execute("INSERT INTO session_part VALUES ('parent','m','tool',0,?,?)",
                       (now,'{"name":"patch","output":"secret"}'))
            db.commit()
        return path

    def test_opencode(self):
        self.write()
        path=self.opencode_fixture(self.folders[0])
        with patch.dict(os.environ,OPENCODE_DB=str(path)),closing(sqlite3.connect(path)) as db:
            for sid,folder in [('child',0),('other',1)]:
                db.execute("INSERT INTO session_v2 VALUES (?,'parent',?,'qa',?,NULL,?,NULL)",
                           (sid,str(self.folders[folder]),int(time.time()*1000),int(time.time()*1000)))
            db.commit()
            self.assertIn(self.folders[1],sessions.folders(self.home,opencode=True))
            now=time.time()
            def scan(delay=0):
                return self.watch.scan(self.roots,now+delay,local={'Catalog'})
            board=scan()
            self.assertEqual(board['Inventory']['items'],[])
            items=board['Catalog']['items']
            self.assertEqual(len(items),3)
            main=next(x for x in items if x['action']=='edit')
            key=main['session']
            self.assertNotEqual(key,sessions.observe.anon('parent'))
            self.assertEqual(next(x for x in items if x['actor'])['session'],key)
            self.assertNotRegex(str((board,self.watch.operations)),'secret|parent|child')
            self.assertEqual(len(self.watch.scan(self.roots)['Catalog']['items']),1)
            self.assertTrue(all(x['status']=='uncertain' for x in scan(181)['Catalog']['items']))
            db.execute("UPDATE session_v2 SET time_idle=?",(int(now*1000)+1,))
            db.commit()
            self.watch=sessions.Scanner(self.home)
            self.assertEqual(sum(x['status']=='idle' for x in scan(1)['Catalog']['items']),2)
            self.assertFalse(scan(86402)['Catalog']['items'])
            db.execute('DROP TABLE session_message')
            db.commit()
            self.assertEqual(len(scan()['Catalog']['items']),1)

    def oc_progress(self,db):
        db.commit()
        snap=self.watch.scan(self.roots,local={'Catalog'})
        key=snap['Catalog']['items'][0]['session']
        self.assertNotRegex(str(snap),'progress|Проверяю|Скрытый|пароль|secret')
        details=self.watch.details['Catalog'].get(key,(None,None,{}))[2]
        rows=self.watch.operations['Catalog'].get((key,key),[])
        return details,[row for row in rows if row['kind']=='commentary']

    def test_opencode_commentary(self):
        path=self.opencode_fixture(self.folders[0])
        with patch.dict(os.environ,OPENCODE_DB=str(path)),closing(sqlite3.connect(path)) as db:
            t=db.execute('SELECT time_updated FROM session_v2').fetchone()[0]
            def comment(i,text):
                data=dict(text=text,native=dict(openai=dict(phase='commentary')))
                db.execute("INSERT INTO session_part VALUES ('parent','m','text',?,?,?)",
                           (i,t-300+i*100,json.dumps(data)))
            db.execute('UPDATE session_part SET time_updated=?',(t-500,))
            comment(1,'Проверяю сортировку.')
            details,rows=self.oc_progress(db)
            self.assertEqual(details.get('progress'),'Проверяю сортировку')
            self.assertEqual(details['progressAt'],(t-200)/1000)
            self.assertEqual(rows,[dict(kind='commentary',stamp=(t-200)/1000,label='Проверяю сортировку.')])
            with patch.dict(os.environ,OFFICE_PLAN_TITLES='0'):
                self.assertEqual(self.oc_progress(db),({},[]))
                self.assertFalse(self.watch.operations['Catalog'])
            self.assertEqual(self.oc_progress(db),(details,rows))
            comment(2,'пароль: Скрытый')
            current,history=self.oc_progress(db)
            self.assertNotIn('progress',current)
            self.assertNotIn('progressAt',current)
            self.assertEqual(history,rows)
            self.assertNotRegex(str((self.watch.details,self.watch.operations)),'Скрытый|пароль|secret')

    def test_opencode_activity_independent_of_details(self):
        path=self.opencode_fixture(self.folders[0])
        with patch.dict(os.environ,OPENCODE_DB=str(path)),closing(sqlite3.connect(path)) as db:
            t=db.execute('SELECT time_updated FROM session_v2').fetchone()[0]
            db.execute('UPDATE session_v2 SET time_busy=?',(t-300000,))
            db.execute('UPDATE session_message SET time_created=?,time_updated=?',(t-299000,t-290000))
            db.execute('UPDATE session_part SET time_updated=?',(t-290000,))
            for i,phase in enumerate(('commentary','final_answer')):
                data=dict(text='Проверяю список.',native=dict(openai=dict(phase=phase)))
                db.execute("INSERT INTO session_part VALUES ('parent','m','text',?,?,?)",
                           (i+1,t-1000+i*1000,json.dumps(data)))
            db.commit()
            stamp=(t-1000)/1000
            def scan(age):
                return self.watch.scan(self.roots,stamp+age,local={'Catalog'})['Catalog']['items'][0]
            for age,status in [(1,'recent'),(180,'recent'),(181,'uncertain')]:
                with self.subTest(age=age),patch.dict(os.environ,OFFICE_PLAN_TITLES='1'):
                    item=scan(age)
                    self.assertEqual((item['status'],item['action'],item['stamp']),(status,'work',stamp))
                    if status=='recent':
                        self.assertEqual(item['workSince'],stamp)
                        self.assertEqual(item['workSeconds'],298)
                    else:
                        self.assertNotIn('workSince',item)
                    with patch.dict(os.environ,OFFICE_PLAN_TITLES='0'),patch.object(sessions.task_details,'excerpt') as excerpt:
                        self.assertEqual(scan(age),item)
                        excerpt.assert_not_called()
                        self.assertFalse(self.watch.details['Catalog'])
                        self.assertFalse(self.watch.operations['Catalog'])

    def test_opencode_hidden_comments_preserve_history(self):
        path=self.opencode_fixture(self.folders[0])
        with patch.dict(os.environ,OPENCODE_DB=str(path)),closing(sqlite3.connect(path)) as db:
            t=db.execute('SELECT time_updated FROM session_v2').fetchone()[0]
            db.execute('UPDATE session_part SET time_updated=?',(t-800,))
            db.execute("INSERT INTO session_part VALUES ('parent','m','text',1,?,?)",
                       (t-700,json.dumps(dict(phase='commentary',text='Проверяю список.'))))
            details,_=self.oc_progress(db)
            self.assertIn('progress',details)
            previous=next(iter(self.watch.operations['Catalog'].values()))
            self.assertEqual([r['kind'] for r in previous],['commentary','call'])
            hidden=json.dumps(dict(phase='commentary',text='пароль: Скрытый'))
            for i in range(5):
                db.execute("INSERT INTO session_message VALUES (?,'parent','assistant',?,?,?,'{}')",
                           (str(i),i+2,t,t-500))
                db.executemany("INSERT INTO session_part VALUES ('parent',?,'text',?,?,?)",
                               [(str(i),j,t-400+i*20+j,hidden) for j in range(20)])
            current,_=self.oc_progress(db)
            self.assertNotIn('progress',current)
            self.assertNotIn('progressAt',current)
            self.assertEqual(next(iter(self.watch.operations['Catalog'].values())),previous)
            db.execute("INSERT INTO session_part VALUES ('parent','4','text',20,?,?)",
                       (t-100,json.dumps(dict(phase='commentary',text='Проверяю результат.'))))
            restored,_=self.oc_progress(db)
            self.assertEqual(restored['progress'],'Проверяю результат')
            self.assertEqual(restored['progressAt'],(t-100)/1000)
            latest=dict(kind='commentary',stamp=(t-100)/1000,label='Проверяю результат.')
            self.assertEqual(next(iter(self.watch.operations['Catalog'].values())),[latest,*previous])

    def test_opencode_unphased_text_needs_later_tool_in_same_message(self):
        path=self.opencode_fixture(self.folders[0])
        with patch.dict(os.environ,OPENCODE_DB=str(path)),closing(sqlite3.connect(path)) as db:
            t=db.execute('SELECT time_updated FROM session_v2').fetchone()[0]
            db.execute('UPDATE session_part SET ordinal=1,time_updated=?',(t-200,))
            db.execute("INSERT INTO session_message VALUES ('other','parent','assistant',0,?,?,'{}')",(t-600,t-800))
            for mid,i,at,text in [('other',0,t-600,'Скрытый черновик.'),
                                  ('m',0,t-400,'Проверяю список.'),
                                  ('m',2,t,'Скрытый итог.')]:
                db.execute("INSERT INTO session_part VALUES ('parent',?,'text',?,?,?)",
                           (mid,i,at,json.dumps(dict(text=text))))
            details,rows=self.oc_progress(db)
            self.assertEqual(details.get('progress'),'Проверяю список')
            self.assertEqual(details['progressAt'],(t-400)/1000)
            self.assertEqual(rows,[dict(kind='commentary',stamp=(t-400)/1000,label='Проверяю список.')])

    def test_opencode_private_parts(self):
        path=self.opencode_fixture(self.folders[0])
        with patch.dict(os.environ,OPENCODE_DB=str(path)),closing(sqlite3.connect(path)) as db:
            t=db.execute('SELECT time_updated FROM session_v2').fetchone()[0]
            db.execute("INSERT INTO session_message VALUES ('old','parent','assistant',-1,?,?,'{}')",(t-1200,t-1400))
            db.execute("INSERT INTO session_message VALUES ('u','parent','user',0,?,?,'{}')",(t-950,t-980))
            db.execute('UPDATE session_part SET ordinal=5')
            for i,(mid,kind,phase,at) in enumerate([
                    ('old','text','commentary',t-1200),('u','text','commentary',t-950),
                    ('m','reasoning','commentary',t-700),('m','text','reasoning',t-600),
                    ('m','text','final_answer',t-500)]):
                data=dict(text=f'Скрытый текст {i}.',native=dict(openai=dict(phase=phase)))
                db.execute("INSERT INTO session_part VALUES ('parent',?,?,?,?,?)",
                           (mid,kind,i,at,json.dumps(data)))
            details,rows=self.oc_progress(db)
            self.assertNotIn('progress',details)
            self.assertNotIn('progressAt',details)
            self.assertFalse(rows)
            self.assertNotRegex(str((self.watch.details,self.watch.operations)),'Скрытый|secret')

    def test_opencode_tokens(self):
        path=self.opencode_fixture(self.folders[0])
        with patch.dict(os.environ,OPENCODE_DB=str(path)),closing(sqlite3.connect(path)) as db:
            t=db.execute('SELECT time_updated FROM session_v2').fetchone()[0]
            usage=dict(input=20,output=10,reasoning=2,cache=dict(read=12,write=1))
            for seq,(kind,tokens) in enumerate([('assistant',usage),('assistant',dict(total=7,input=1,output=2)),
                                               ('compaction',usage),('user',usage),('assistant',dict(total=-2))],2):
                db.execute("INSERT INTO session_message VALUES (?,'parent',?,?,?,?,?)",
                           (str(seq),kind,seq,t,t-500,json.dumps(dict(tokens=tokens))))
            db.commit()
            for scanner in (self.watch,self.watch,sessions.Scanner(self.home)):
                item=scanner.scan(self.roots,local={'Catalog'})['Catalog']['items'][0]
                self.assertEqual(item['tokenCount'],97)

    def test_opencode_timing(self):
        path=self.opencode_fixture(self.folders[0])
        with patch.dict(os.environ,OPENCODE_DB=str(path)),closing(sqlite3.connect(path)) as db:
            t=db.execute('SELECT time_updated FROM session_v2').fetchone()[0]
            db.execute('UPDATE session_v2 SET time_idle=?',(t-5000,))
            for seq,start,end in [(-2,-20000,-12000),(-1,-14000,-10000),(0,-8000,-6000)]:
                db.execute("INSERT INTO session_message VALUES (?,'parent','assistant',?,?,?,?)",
                           (str(seq),seq,t+end,t+start,json.dumps(dict(time=dict(completed=t+end)))))
            db.execute("INSERT INTO session_part VALUES ('parent','-2','tool',1,?,?)",
                       (t-15000,json.dumps(dict(name='question',time=dict(ran=t-18000,completed=t-15000)))))
            db.commit()
            def item(delay=0):
                return sessions.Scanner(self.home).scan(self.roots,t/1000+delay,local={'Catalog'})['Catalog']['items'][0]
            running=item()
            self.assertEqual(running['status'],'recent')
            self.assertAlmostEqual(running['workSeconds'],9.9)
            self.assertEqual(running['workSince'],t/1000)
            self.assertNotIn('workSince',item(181))
            db.execute("INSERT INTO session_part VALUES ('parent','m','tool',1,?,?)",
                       (t,json.dumps(dict(name='question',time=dict(ran=t-400)))))
            db.commit()
            self.assertEqual(item()['action'],'input')
            self.assertNotIn('workSince',item())
            db.execute("UPDATE session_part SET data=? WHERE message_id='m' AND ordinal=1",
                       (json.dumps(dict(name='question',time=dict(ran=t-400,completed=t+500))),))
            db.execute("UPDATE session_message SET data=?,time_updated=? WHERE id='m'",
                       (json.dumps(dict(time=dict(completed=t+2000))),t+2000))
            db.execute('UPDATE session_v2 SET time_idle=?',(t+2100,))
            db.commit()
            self.assertAlmostEqual(item(3)['workSeconds'],11)
            self.assertNotIn('workSince',item(3))

    def oc_pair(self,db,folder):
        t=db.execute('SELECT time_updated FROM session_v2 WHERE id="parent"').fetchone()[0]
        db.execute("INSERT INTO session_v2 VALUES ('child','parent',?,'general',?,?,?,NULL)",
                   (str(folder),t-800,t-100,t-100))
        for i,who,status in [(1,None,'completed'),(2,'child','completed'),(3,'child','error'),(4,'other','completed')]:
            args=dict(prompt=f'Task {i}\npassword: secret')
            if who:args['sessionID']=who
            state=dict(status=status,input=args,metadata=dict(sessionID='child'),content=['private output'])
            db.execute("INSERT INTO session_part VALUES ('parent','m','tool',?,?,?)",
                       (i,t-900+i*100,json.dumps(dict(name='subagent',state=state))))
        text='<background-result kind="subagent" sessionID="child" state="completed" description="Example">\nDone\n</background-result>'
        for i,source in enumerate(['shell','subagent'],2):
            message=dict(metadata=dict(source=source,state='completed',childID='child'),text=text)
            db.execute("INSERT INTO session_message VALUES (?,'parent','synthetic',?,?,?,?)",
                       (str(i),i,t-50,t-50,json.dumps(message)))
        db.commit()

    def test_opencode_child_progress_with_chat_link(self):
        path=self.opencode_fixture(self.folders[0])
        with patch.dict(os.environ,OPENCODE_DB=str(path)),closing(sqlite3.connect(path)) as db:
            self.oc_pair(db,self.folders[0])
            t=db.execute("SELECT time_updated FROM session_v2 WHERE id='parent'").fetchone()[0]
            db.execute("DELETE FROM session_message WHERE type='synthetic'")
            db.execute("UPDATE session_v2 SET time_idle=NULL WHERE id='child'")
            db.execute("INSERT INTO session_message VALUES ('c','child','assistant',1,?,?,'{}')",(t-500,t-600))
            data=dict(text='Проверяю список.',native=dict(openai=dict(phase='commentary')))
            db.execute("INSERT INTO session_part VALUES ('child','c','text',0,?,?)",(t-100,json.dumps(data)))
            db.commit()
            snap=self.watch.scan(self.roots,t/1000,local={'Catalog'})['Catalog']
            child=next(item for item in snap['items'] if item['actor'])
            key=child['actor']
            stamp=(t-100)/1000
            turn,updated,detail=self.watch.details['Catalog'][key]
            self.assertEqual((turn,updated,child['stamp']),(child['turn'],stamp,stamp))
            self.assertEqual(detail['chatLink'],snap['links'][0])
            self.assertEqual(detail['chatLink']['receiver'],key)
            self.assertEqual(detail['progress'],'Проверяю список')
            self.assertEqual(detail['progressAt'],stamp)
            self.assertEqual(self.watch.operations['Catalog'][child['session'],key],
                             [dict(kind='commentary',stamp=stamp,label=data['text'])])
            self.assertNotRegex(str(snap),'Проверяю|progress|chatLink')

    def test_opencode_chat(self):
        import conversations
        path=self.opencode_fixture(self.folders[0])
        with patch.dict(os.environ,OPENCODE_DB=str(path)),closing(sqlite3.connect(path)) as db:
            self.oc_pair(db,self.folders[0])
            snap=self.watch.scan(self.roots,local={'Catalog'})['Catalog']
            self.assertNotRegex(str(snap),'Task|Done|secret|private')
            edge=snap['links'][0]
            self.assertEqual(edge['kind'],'reply')
            a,b=edge['sender'],edge['receiver']
            source=conversations.index(self.watch,'Catalog')
            def read(version=''):
                return conversations.read(source,self.roots,'Catalog',b,a,version)
            result=read()
            self.assertEqual([(r['sender'],r['text']) for r in result['rows']],[(b,'Task 1'),(b,'Task 2'),(a,'Done')])
            self.assertTrue(result['rows'][0]['hidden'])
            self.assertEqual(read(result['version']),dict(unchanged=True))
            long_text='Review /web/page:42. '*3300+'Done'
            db.execute("UPDATE session_part SET data=json_set(data,'$.state.input.prompt',?) WHERE ordinal=1 AND type='tool'",
                       (long_text+'\nAPI_KEY=sample',))
            db.commit()
            self.assertEqual(read(result['version'])['rows'][0]['text'],long_text)
            db.execute("UPDATE session_v2 SET directory=? WHERE id='child'",(str(self.folders[1]),))
            db.commit()
            self.assertEqual(read(),dict(rows=[],partial=True))
            self.assertFalse(self.watch.scan(self.roots,local=set(self.roots))['Catalog']['links'])

    def loop_detail(self, key='parent', now=None):
        board=self.watch.scan(self.roots,now,local={'Catalog'})
        self.assertNotIn("'loop'",str((board,self.watch.operations,self.watch.missions)))
        detail=self.watch.details['Catalog'].get(sessions.observe.anon(key))
        if detail:return detail[2].get('loop')

    @patch.dict(os.environ,OPENCODE_DB='disabled')
    def test_codex_loop(self):
        self.clock=time.time()-950
        path=self.write()
        def attempt(i,at,code=1):
            self.clock=at
            self.append(path,'exec_command_begin',call_id=str(i),command='pytest tests/test_sample.py')
            self.response(path,'function_call_output',call_id=str(i),output='Process running with session ID 54')
            self.append(path,'exec_command_end',call_id=str(i),exit_code=code,stderr='AssertionError: private_marker')
            self.response(path,'function_call_output',call_id=str(i),output='duplicate')
        start=self.clock
        for i in range(6):
            attempt(i,start+168*i)
            result=self.loop_detail(now=self.clock)
            if i<2:self.assertIsNone(result)
            else:
                self.assertEqual(result['attempts'],i+1)
                self.assertEqual(result['level'],'red' if i>=4 else 'yellow')
                self.assertNotIn('tokens',result)
        self.assertEqual(result['durationSeconds'],840)
        self.watch=sessions.Scanner(self.home)
        self.assertEqual(self.loop_detail(now=self.clock),result)
        self.assertNotIn('private_marker',str((self.watch.details,self.watch.cache)))
        self.append(path,'exec_approval_request')
        self.assertIsNone(self.loop_detail(now=self.clock))
        self.append(path,'agent_message',message='Resuming')
        self.assertIsNone(self.loop_detail(now=self.clock))
        attempt(6,start+910)
        self.assertEqual(self.loop_detail(now=self.clock)['attempts'],6)
        attempt(7,start+912,0)
        self.assertIsNone(self.loop_detail(now=self.clock))
        for i in range(3):attempt(8+i,start+913+i)
        self.assertEqual(self.loop_detail(now=self.clock)['level'],'yellow')
        self.append(path,'task_complete')
        self.assertIsNone(self.loop_detail(now=self.clock))
        self.append(path,'task_started',turn_id='another')
        attempt(12,start+920)
        self.assertIsNone(self.loop_detail(now=self.clock))

    @patch.dict(os.environ,OPENCODE_DB='disabled')
    def test_codex_loop_command_completion_supersedes_reply(self):
        self.clock=time.time()-60
        path=self.write()
        def attempt(i,code):
            call=str(i)
            self.append(path,'exec_command_begin',call_id=call,command='pytest tests/test_sample.py')
            self.response(path,'function_call_output',call_id=call,output='opaque reply')
            self.append(path,'exec_command_end',call_id=call,exit_code=code,
                        stderr='AssertionError: expected 2' if code else '')
            self.response(path,'function_call_output',call_id=call,output='duplicate')
        for i in range(3):attempt(i,0)
        self.assertIsNone(self.loop_detail())
        for i in range(3,8):attempt(i,1)
        warning=self.loop_detail()
        self.assertEqual((warning['level'],warning['attempts'],warning['sameErrorCount']),('red',5,5))
        attempt(8,0)
        self.assertIsNone(self.loop_detail())

    @patch.dict(os.environ,OPENCODE_DB='disabled')
    def test_codex_loop_categories(self):
        self.clock=time.time()-60
        path=self.write()
        for name,args,kind in [('exec_command',{'cmd':'cat file.py'},'read'),
                               ('exec_command',{'cmd':'rg target src'},'search'),
                               ('lookup',{'id':7},'tool'),
                               ('exec_command',{'cmd':'pytest -q'},'edit_check')]:
            for i in range(3):
                if kind=='edit_check':
                    self.append(path,'patch_apply_begin',call_id='edit'+str(i),changes={'file.py':{'type':'update'}})
                    self.append(path,'patch_apply_end',call_id='edit'+str(i),success=True)
                key=kind+str(i)
                self.response(path,'function_call',name=name,arguments=json.dumps(args),call_id=key)
                self.response(path,'function_call_output',call_id=key,output='same result')
            self.assertEqual(self.loop_detail()['kind'],kind)
        with patch.dict(os.environ,OFFICE_PLAN_TITLES='0'):
            self.assertIsNone(self.loop_detail())
            self.assertNotIn('_detector',str(self.watch.cache))
        self.watch.scan(self.roots)
        self.assertNotIn('_detector',str(self.watch.cache))

    @patch.dict(os.environ,OPENCODE_DB='disabled')
    def test_codex_loop_tokens(self):
        self.clock=time.time()-60
        path=self.write()
        def sample(n):
            self.append(path,'token_count',info={'total_token_usage':{'total_tokens':n}})
        sample(120)
        self.clock-=.01  # The first call and initial total share a timestamp.
        for i in range(3):
            self.response(path,'function_call',name='lookup',arguments='{}',call_id=str(i))
            self.response(path,'function_call_output',call_id=str(i),output='same result')
        self.clock-=.01
        sample(420)
        self.assertEqual(self.loop_detail()['tokens'],300)
        self.clock-=.01
        sample(5)
        self.assertNotIn('tokens',self.loop_detail())

    def test_opencode_loop_generic_exit_code(self):
        path=self.opencode_fixture(self.folders[0])
        with patch.dict(os.environ,OPENCODE_DB=str(path)),closing(sqlite3.connect(path)) as db:
            t=db.execute('SELECT time_updated FROM session_v2').fetchone()[0]
            db.execute("DELETE FROM session_part")
            for i in range(5):
                at=t-850+i*10
                data=dict(name='shell',time=dict(ran=at,completed=at+5),state=dict(
                    status='error',input=dict(command='pytest'),error='Command failed with exit code 1'))
                db.execute("INSERT INTO session_part VALUES ('parent','m','tool',?,?,?)",
                           (i,at+5,json.dumps(data)))
            db.commit()
            warning=self.loop_detail('opencode:parent')
            self.assertEqual((warning['level'],warning['attempts'],warning['sameErrorCount']),('yellow',5,0))

    def test_opencode_loop(self):
        path=self.opencode_fixture(self.folders[0])
        with patch.dict(os.environ,OPENCODE_DB=str(path)),closing(sqlite3.connect(path)) as db:
            t=db.execute('SELECT time_updated FROM session_v2').fetchone()[0]
            key='opencode:parent'
            def detail():
                db.commit()
                return self.loop_detail(key)
            def insert(i,name,args,exit=None,status='completed'):
                at=t-850+i*10
                data=dict(name=name,time=dict(ran=at,completed=at+5),state=dict(
                    status=status,input=args,content=[dict(type='text',text='AssertionError: private_marker')],
                    metadata=dict(exit=exit)))
                db.execute("INSERT INTO session_part VALUES ('parent','m','tool',?,?,?)",
                           (i,at+5,json.dumps(data)))
            db.execute("DELETE FROM session_part")
            for i in range(6):insert(i,'shell',dict(command='pytest'),1)
            db.execute('UPDATE session_message SET time_created=?,time_updated=?,data=?',
                       (t-850,t-795,json.dumps(dict(time=dict(completed=t-795),tokens=dict(total=213)))))
            result=detail()
            self.assertEqual((result['level'],result['attempts'],result['tokens']),('red',6,213))
            self.assertEqual(detail(),result)
            self.assertNotIn('private_marker',str((self.watch.details,self.watch.operations)))
            db.execute("UPDATE session_message SET data='{}'")
            self.assertNotIn('tokens',detail())
            insert(6,'question',{})
            self.assertIsNone(detail())
            for ix,(name,args,kind) in enumerate([('read',dict(filePath='file.py'),'read'),
                     ('grep',dict(pattern='word'),'search'),('lookup',dict(id=7),'tool')]):
                for i in range(3):insert(7+3*ix+i,name,args)
                self.assertEqual(detail()['kind'],kind)
            for i in range(3):
                insert(16+2*i,'edit',dict(filePath='file.py'))
                insert(17+2*i,'bash',dict(command='pytest'),1)
            self.assertEqual(detail()['kind'],'edit_check')
            insert(22,'bash',dict(command='pytest'),status='running')
            self.assertIsNone(detail())
            db.execute("UPDATE session_part SET data=json_set(data,'$.state.status','completed','$.state.metadata.exit',0) WHERE ordinal=22")
            self.assertIsNone(detail())
            with patch.dict(os.environ,OFFICE_PLAN_TITLES='0'):
                self.assertIsNone(detail())

    def test_local_and_remote(self):
        # The assertions below check order across separate files. Windows wall
        # clock ticks may otherwise give delegation and the following send identical times.
        self.clock=time.time()-1
        qa=self.write('A','pipeline_qa')
        review=self.write('R','pipeline_reviewer')
        self.append(review,'exec_command_begin',command='git diff -- src/List.tsx')
        self.append(review,'exec_command_end',stdout='secret')
        self.append(review,'agent_message',phase='commentary',message='Проверяю правки в списке.')
        self.response(qa,'function_call',name='update_plan',arguments='{"plan":[{"step":"Verify the product","status":"in_progress"}]}')
        parent=self.write()
        index=self.home/'session_index.jsonl'
        index.write_text(json.dumps(dict(id='parent',thread_name='Товары в каталоге'))+'\n')
        self.append(parent,'collab_agent_spawn_end',new_thread_id='R',prompt='Проверь меню товара.')
        self.append(qa,'collab_agent_interaction_end',sender_thread_id='A',receiver_thread_id='R',prompt='Сверь панель инструментов. https://example.org/?token=sample&tab=1')
        writer=self.write('writer','copy_editor',1)
        for i in range(5):
            self.append(writer,'exec_command_begin',call_id=str(i),command='pytest')
            self.append(writer,'exec_command_end',call_id=str(i),exit_code=1,stdout='AssertionError: secret')
        (self.folders[1]/'AGENTS.md').write_text(
            '| Role | Profile |\n|---|---|\n| Planning | analysis_plan |\n| Copy desk | copy_editor |\n')
        party=self.root/'DemoShop'
        (party/'.git').mkdir(parents=True)
        self.folders.append(party)
        self.write('dev','pipeline_developer',3)
        (self.home/'config.toml').write_text('[projects.'+json.dumps(str(ROOT))+']\n')
        with socket.socket() as s:
            s.bind(('127.0.0.1',0))
            port=str(s.getsockname()[1])
        env={**{k:os.environ[k] for k in ('SystemRoot','TEMP','TMP') if k in os.environ},'PYTHONUTF8':'1','USERPROFILE':str(self.root),'PATH':os.environ['PATH'],'HOME':str(self.root),'CODEX_HOME':str(self.home),'PORT':port}
        claude=self.root/'.claude/projects/demo'
        claude.mkdir(parents=True)
        request=dict(sessionId='parent',cwd=str(party),timestamp=time.time(),type='assistant',
                     requestId='request',message=dict(role='assistant',
                     usage=dict(input_tokens=50,output_tokens=25),content=[
                         dict(type='tool_use',id='tool',name='Read',input={'path':'secret path'})]))
        (claude/'parent.jsonl').write_text(json.dumps(request)+'\n')
        env['OPENCODE_DB']=str(self.opencode_fixture(party))
        with closing(sqlite3.connect(env['OPENCODE_DB'])) as ocdb:
            self.oc_pair(ocdb,party)
        running=[]
        def launch():
            proc=subprocess.Popen([sys.executable,'server.py','--headless'],cwd=ROOT,env=env,stdout=subprocess.PIPE,text=True,encoding='utf-8')
            running.append(proc)
            self.addCleanup(stop,proc)
            proc.stdout.readline()
            url=proc.stdout.readline().strip()
            for _ in range(60):
                try:
                    httpx.get(url.split('/#')[0],timeout=1,trust_env=False).raise_for_status()
                    return url
                except httpx.ConnectError:time.sleep(.1)
            self.fail('no listener')
        def stop(proc):
            if proc.poll() is None:proc.terminate();proc.wait(timeout=6)
            proc.stdout.close()
        url,iv=launch().split('/#invite=')
        headers={'Origin':url,'X-Office':'1'}
        with httpx.Client(base_url=url,headers=headers,trust_env=False) as c:
            c.post('/api/login',json=dict(name='owner',password='isolated-password',invite=iv)).raise_for_status()
            me=c.get('/api/me').json()
            self.assertTrue(me['local'])
            self.assertEqual(me['projects'],[])
            left,right=['/api/projects/'+c.post('/api/projects',json={'name':name}).raise_for_status().json()['id']
                        for name in ('Catalog','Inventory')]
            me=c.get('/api/me').json()
            paths=c.get('/api/local/folders').json()
            self.assertEqual(len(paths),4)
            def select(name):return next(p['id'] for p in paths if p['name']==name)
            body={'folder':select('DemoShop')}
            self.assertEqual(c.post('/api/local/projects',json={'folder':select(ROOT.name)}).status_code,409)
            portal='/api/projects/'+c.post('/api/local/projects',json=body).raise_for_status().json()['id']
            self.assertEqual(c.post('/api/local/projects',json={**body,'name':'Duplicate'}).status_code,409)
            self.assertEqual([x['name'] for x in c.get('/api/me').json()['projects']],['Catalog','Inventory','DemoShop'])
            for path,name in ((left,ROOT.name),(right,'Inventory')):
                c.post(path+'/local',json={'folder':select(name)}).raise_for_status()
            self.assertTrue(c.get(left).json()['folder']['office'])
            diag=c.get(left+'/diagnostics').raise_for_status().json()
            self.assertEqual((diag['matched'],diag['recent'],diag['errors']),(0,5,0))
            self.assertNotIn('secret',json.dumps(diag))
            self.assertEqual(c.get(left+'/diagnostics',headers={'X-Forwarded-For':'127.0.0.1'}).status_code,403)
            fix=dict(folder=select('Catalog'),previous=diag['previous'])
            self.assertEqual(c.post(left+'/local',json={'folder':fix['folder']}).status_code,409)
            c.post(left+'/local',json=fix).raise_for_status()
            self.assertEqual(c.post(left+'/local',json=fix).status_code,409)
            diag=c.get(left+'/diagnostics').json()
            self.assertFalse(diag['office'])
            self.assertEqual(diag['matched'],3)
            self.assertFalse((self.home/'hooks.json').exists())
            def wait(path,expected,after=0):
                for _ in range(80):
                    r=c.get(path).raise_for_status().json()
                    if r['snapshot'] and r['beat']>after and {x['role'] for x in r['snapshot']['items'] if x['status']=='recent'}==expected:
                        return r['snapshot']['items']
                    time.sleep(.15)
                self.fail('missing live activity '+str(r))
            wait(left,{-1,5,6});wait(right,{2})
            combined=wait(portal,{-1,4})
            cards=c.get(left+'/missions').raise_for_status().json()['rows']
            [card]=cards
            self.assertNotIn('events',card)
            detail=c.get(left+'/missions/'+card['id']).raise_for_status().json()
            self.assertEqual([s['source'] for s in detail['steps']],['assignment'])
            self.assertEqual(detail['steps'][0]['title'],'Проверь меню товара')
            self.assertEqual([e['text'] for e in detail['events'] if 'text' in e],['Проверь меню товара.'])
            self.assertEqual(c.get(right+'/missions/'+card['id']).status_code,404)
            self.assertEqual(c.get(left+'/missions',headers={'X-Forwarded-For':'127.0.0.1'}).status_code,403)
            cc=next(x for x in combined if x.get('tool')=='claude')
            self.assertEqual((cc['sessionTitle'],cc['tokenCount'],cc['tokenPartial']),('Claude Code',75,True))
            self.assertNotIn('secret',str(combined))
            oc=next(x for x in combined if not x['actor'] and x.get('tool')=='opencode')
            self.assertNotEqual(cc['session'],oc['session'])
            self.assertEqual(oc['tool'],'opencode')
            # Mix a real scanner delivery with an independent API writer. Both
            # Claude and the writer use 'parent' as their raw session ID.
            source=c.post(portal+'/sources',json={'name':'Runner'}).raise_for_status().json()
            event=dict(id='first',stamp=time.time(),event='start',session='parent',
                       status='active',roleName='Explore',tokenCount=11)
            auth={'Authorization':'Bearer '+source['key']}
            for _ in range(2):
                c.post('/v1/events',headers=auth,json={'events':[event]}).raise_for_status()
            mixed=c.get(portal).raise_for_status().json()
            agents=mixed['snapshot']['items']
            self.assertEqual({i['tool'] for i in agents},{'codex','opencode','claude','api'})
            self.assertEqual(len({i['actor'] or i['session'] for i in agents}),len(combined)+1)
            self.assertEqual([i['tokenCount'] for i in agents if i['tool']=='api'],[11])
            self.assertEqual([i['tokenCount'] for i in agents if i['tool']=='claude'],[75])
            self.assertEqual(len([r for r in mixed['rows'] if r['source']=='api']),1)
            self.assertNotIn(source['key'],str(mixed))
            self.assertNotIn('Runner',c.get(left).text)
            c.post(portal+'/sources/'+source['id']+'/revoke',json={}).raise_for_status()
            remaining=c.get(portal).raise_for_status().json()['snapshot']['items']
            self.assertEqual({i['tool'] for i in remaining},{'codex','opencode','claude'})
            self.assertEqual((oc['sessionTitle'],oc['action']),('OpenCode','edit'))
            self.assertAlmostEqual(oc['workSeconds'],0.9,places=3)
            edge=next(x['chatLink'] for x in combined if 'chatLink' in x)
            route=portal+'/chat/'+edge['sender']+'/'+edge['receiver']
            self.assertEqual(c.get(route).raise_for_status().json()['rows'][-1]['text'],'Done')
            self.assertEqual(c.get(route,headers={'X-Forwarded-For':'127.0.0.1'}).status_code,403)
            self.assertNotIn('chatLink',c.get(portal,headers={'X-Forwarded-For':'127.0.0.1'}).text)
            route=portal+'/operations/'+oc['session']+'/'+oc['session']
            self.assertEqual(c.get(route).raise_for_status().json()['rows'][0]['label'],'Изменение файла')
            self.assertEqual(c.get(right).json()['folder']['deskLabels'],{'1':'Planning','2':'Copy desk'})
            self.assertNotIn('deskLabels',c.get(left).text)
            remote=c.get(right,headers={'X-Forwarded-For':'127.0.0.1'}).json()
            self.assertNotRegex(str(remote),'deskLabels|Copy desk|copy_editor|roleName|loop|secret')
            local_item=c.get(right).json()['snapshot']['items'][0]
            self.assertEqual(local_item['loop']['level'],'red')
            self.assertNotIn('secret',str(local_item))
            self.assertEqual(remote['snapshot']['items'][0]['role'],-1)
            result=c.get(left).json()['snapshot']
            self.assertEqual(next(x for x in result['items'] if not x['actor'])['sessionTitle'],'Товары в каталоге')
            self.assertEqual(result['links'][0]['kind'],'send')
            self.assertEqual(next(x for x in result['items'] if x['role']==6)['step'],'Verify the product')
            review_item=next(x for x in result['items'] if x['role']==5)
            self.assertGreaterEqual(review_item['workSeconds'],0)
            self.assertEqual(review_item['workSince'],review_item['stamp'])
            self.assertEqual(c.get(left).json()['detailMode'],'local')
            self.assertEqual(review_item['assignment'],'Проверь меню товара')
            self.assertEqual(review_item['activity'],'Проверка правок · List.tsx')
            self.assertEqual(review_item['progress'],'Проверяю правки в списке')
            self.assertTrue(review_item['previous'])
            suffix='/operations/'+review_item['session']+'/'+review_item['actor']
            history=c.get(left+suffix).raise_for_status().json()['rows']
            pair='/chat/'+review_item['actor']+'/'+next(x['actor'] for x in result['items'] if x['role']==6)
            chats=c.get(left+pair).raise_for_status().json()
            self.assertEqual(chats['rows'][-1]['text'],'Сверь панель инструментов. https://example.org/?token=[…]&tab=1')
            self.assertEqual(c.get(left+pair,params={'version':chats['version']}).json(),{'unchanged':True})
            self.assertEqual(c.get(right+pair).json()['rows'],[])
            self.assertEqual(c.get(left+pair,headers={'X-Forwarded-For':'127.0.0.1'}).status_code,403)
            self.assertEqual(history[0]['dispatch']['text'],'Сверь панель инструментов. https://example.org/?token=[…]&tab=1')
            self.assertEqual(history[0]['dispatch']['sender']['role'],6)
            self.assertEqual(history[0]['dispatch']['recipients'][0]['role'],5)
            self.assertEqual(history[1],dict(stamp=review_item['progressAt'],kind='commentary',label='Проверяю правки в списке.'))
            self.assertIn('List.tsx',str(history))
            self.assertNotRegex(str(history),'secret|private|меню товара|src/|call_id|git diff')
            self.assertEqual(c.get(left+suffix,headers={'X-Forwarded-For':'127.0.0.1'}).status_code,403)
            self.assertEqual(c.get(right+suffix).json()['rows'],[])
            self.assertNotIn('operations',str(result))
            self.assertNotRegex(c.get(left,headers={'X-Forwarded-For':'127.0.0.1'}).text,
                                'Verify the product|List.tsx|assignment|меню товара|Проверяю правки|progress|activity|dispatch|Сверь|example.org|sample|sessionTitle|Товары в каталоге')
            with closing(sqlite3.connect(self.root/'.local/share/agent-office-server/office.db')) as db:
                self.assertNotRegex(str(db.execute('SELECT payload FROM snapshots').fetchall()),'Verify the product|List.tsx|assignment|меню товара|progress|activity|chatLink|example.org|Сверь|Task 1|Done|secret|sameErrorCount')
            stop(running[-1])
            # The persisted snapshot can predate the restarted collector and
            # its in-memory operation history. Wait for a fresh scan.
            restart=time.time()
            self.assertEqual(launch(),url)
            wait(left,{-1,5,6},restart);wait(right,{2});wait(portal,{-1,4})
            self.assertEqual(c.get(left+suffix).json()['rows'],history)
            self.append(qa,'task_complete')
            items=wait(left,{-1,5})
            resting=next(x for x in items if x['role']==6)
            self.assertEqual(resting['status'],'idle')
            self.assertEqual(resting['turn'],next(x['turn'] for x in items if not x['actor']))
            self.append(parent,'agent_message',phase='commentary',message='Цель: Поиск по каталогу.')
            self.append(parent,'task_complete')
            finished=next(x for x in wait(left,{5}) if not x['actor'])
            self.assertEqual(finished['sessionTitle'],'Товары в каталоге')
            self.assertNotIn('sessionTitle',c.get(left,headers={'X-Forwarded-For':'127.0.0.1'}).text)
            with closing(sqlite3.connect(self.root/'.local/share/agent-office-server/office.db')) as db:
                self.assertNotIn('sessionTitle',str(db.execute('SELECT payload FROM snapshots').fetchall()))
            iv=c.post('/api/invite',json={}).json()['url'].split('=')[-1]
            with httpx.Client(base_url=url,headers=headers,trust_env=False) as guest:
                guest.post('/api/login',json=dict(name='other',password='isolated-password',invite=iv)).raise_for_status()
                self.assertEqual(guest.get('/api/local/folders').status_code,403)
                self.assertEqual(guest.post('/api/local/projects',json=body).status_code,403)
                self.assertEqual(guest.get(left).status_code,404)
                self.assertEqual(guest.get(left+suffix).status_code,404)
                self.assertEqual(guest.get(left+'/diagnostics').status_code,403)
                pids=[guest.post('/api/projects',json=dict(name=name)).json()['id'] for name in ('One','Two')]
                code=guest.post('/api/mac/pair',json={}).json()['code'].split('#mac-')[-1]
                mac=bridge.post(url+'/device/exchange',code,{})['token']
                res=bridge.post(url+'/device/link',mac,{})['projects']
                self.assertEqual([x['id'] for x in res],pids)
                keys=[bridge.post(url+'/device/link',mac,dict(pid=pid))['token'] for pid in pids]
                self.assertNotEqual(keys[0],keys[1])
                for key in keys:bridge.post(url+'/ingest',key,dict(rows=[]))
                auth={'Authorization':'Bearer '+keys[0]}
                snap=json.loads(json.dumps(result))
                self.assertEqual(c.post('/ingest',headers=auth,json={'rows':[],'snapshot':snap}).status_code,422)
                for member in snap['items']:
                    for field in ('step','activity','progress','progressAt','previous','assignment','dispatch','sessionTitle','roleName'):member.pop(field,None)
                snap['links'][0]['receiver']='0'*16
                self.assertEqual(c.post('/ingest',headers=auth,json={'rows':[],'snapshot':snap}).status_code,400)
                self.assertEqual(c.post('/device/link',headers={'Authorization':'Bearer '+mac},json={'pid':me['projects'][0]['id']}).status_code,409)
                guest.post('/api/mac/revoke',json={}).raise_for_status()
                for key in keys:
                    self.assertEqual(c.post('/ingest',headers={'Authorization':'Bearer '+key},json={'rows':[]}).status_code,403)
            c.post(left+'/revoke',json={}).raise_for_status()
            self.assertEqual(c.get(left+suffix).status_code,404)
            self.assertIsNone(c.get(left).json()['snapshot'])
            # Removing the local binding stops both scanner and hook collection.
            import claude_hook
            state=self.root/'.local/share/agent-office-bridge'
            def capture():
                claude_hook.capture(state,dict(session_id='parent',hook_event_name='UserPromptSubmit',
                                               cwd=str(self.folders[0])))
            capture()
            self.assertFalse((state/'claude.sqlite3').exists())
            relinked=c.post('/api/local/projects',json={'folder':fix['folder'],'name':'Relinked'}).raise_for_status().json()
            capture()
            c.post('/api/projects/'+relinked['id']+'/delete',json={}).raise_for_status()
            capture()
            with closing(sqlite3.connect(state/'claude.sqlite3')) as signals:
                self.assertEqual(signals.execute('SELECT count(*) FROM signals').fetchone()[0],1)
            self.assertTrue(c.get(right).json()['folder']['exists'])
if __name__=='__main__':unittest.main()
