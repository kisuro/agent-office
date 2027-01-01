"""Synthetic Claude transcripts and opt-in command hooks. No client required."""
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import time
import unittest
from contextlib import closing
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))

import claude_hook
import conversations
import sessions


class Claude(unittest.TestCase):
    def setUp(self):
        self.home=Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()
        self.project=self.home/'shop'
        (self.project/'.git').mkdir(parents=True)
        self.roots={'shop':str(self.project)}
        self.cfg=self.home/'config'
        self.logs=self.cfg/'projects'/'shop'
        self.logs.mkdir(parents=True)
        self.state=self.home/'.local/share/agent-office-bridge'
        self.state.mkdir(parents=True,mode=0o700)
        self.state.chmod(0o700)
        self.enterContext(patch.dict(os.environ,HOME=str(self.home),USERPROFILE=str(self.home),
            CLAUDE_CONFIG_DIR=str(self.cfg),OPENCODE_DB=str(self.home/'missing')))
        (self.state/'settings.json').write_text(json.dumps({'projects':{'shop':{
            'root':str(self.project),'url':'http://127.0.0.1:8787'}}}))
        self.scanner=sessions.Scanner(self.home/'codex')
        self.at=time.time()-5

    def write(self,agent='',**fields):
        path=self.logs/'demo.jsonl'
        if agent:
            path=self.logs/'demo/subagents'/('agent-'+agent+'.jsonl')
            path.parent.mkdir(parents=True,exist_ok=True)
        data=dict(sessionId='demo',agentId=agent,cwd=str(self.project),timestamp=self.at,type='assistant')
        data.update(fields)
        with path.open('a') as f:f.write(json.dumps(data)+'\n')
        self.at+=.1
        return path

    def hook(self,event,**fields):
        data=dict(cwd=str(self.project),hook_event_name=event,session_id='demo',prompt_id='prompt')
        data.update(fields)
        with patch.object(time,'time',return_value=self.at):
            claude_hook.capture(self.state,data)
        self.at+=.1

    def scan(self,delay=0):
        return self.scanner.scan(self.roots,time.time()+delay,local={'shop'})['shop']

    def test_local_roles_dedup_chat_and_restart(self):
        assignment='Check the catalog. '+('/web/page:42 '*5100)+'Done'
        self.hook('UserPromptSubmit',prompt='secret prompt')
        self.hook('PreToolUse',tool_name='Agent',tool_use_id='call')
        self.write(message=dict(role='assistant',content=[dict(type='tool_use',id='call',name='Agent',
            input=dict(subagent_type='Explore',prompt=assignment+'\npassword=secret'))]))
        for agent in ('one','two'):
            self.hook('SubagentStart',agent_id=agent,agent_type='Explore')
            for _ in range(2):
                self.write(agent,requestId='duplicate',message=dict(role='assistant',
                    usage=dict(input_tokens=700,output_tokens=100),
                    content=[dict(type='thinking',thinking='secret thought'),
                             dict(type='tool_use',name='Read',id='read',input={'file_path':'secret path'})]))
        response=dict(agentId='one',status='completed',content='secret result',totalTokens=800)
        self.write(type='user',message=dict(role='user',content=[dict(type='tool_result',tool_use_id='call',
                   content='secret result')]),toolUseResult=response)
        self.hook('PostToolUse',tool_name='Agent',tool_use_id='call',tool_response=response)
        board=self.scan()
        self.assertEqual(len(board['items']),3)
        self.assertEqual([x['kind'] for x in board['links']],['reply'])
        self.assertIn(self.project,sessions.folders(self.scanner.home,opencode=True))
        self.assertEqual(sessions.diagnostics(self.scanner.home,self.roots,'shop',True)['matched'],3)
        self.assertNotRegex(str(board),'Explore|catalog|secret|demo|roleName')
        a=claude_hook.participant('demo')
        b=claude_hook.participant('demo','one')
        c=claude_hook.participant('demo','two')
        self.assertNotEqual(b,c)
        children={x['actor']:x for x in board['items'] if x['actor']}
        self.assertEqual(children[b]['status'],'idle')
        self.assertEqual(children[c]['status'],'recent')
        for child in (b,c):
            self.assertEqual(children[child]['tokenCount'],800)
            self.assertTrue(children[child]['tokenPartial'])
            self.assertEqual(self.scanner.details['shop'][child][2]['roleName'],'Explore')
            self.assertEqual(len(self.scanner.operations['shop'][a,child]),1)
        self.assertEqual(len(self.scanner.operations['shop'][a,a]),1)
        def chat(actor):
            return conversations.read(conversations.index(self.scanner,'shop'),self.roots,'shop',a,actor)
        self.assertEqual(chat(b)['rows'][0]['text'],assignment)
        self.assertTrue(chat(b)['rows'][0]['hidden'])
        self.assertTrue(chat(b)['rows'][-1]['hidden'])
        self.assertFalse(chat(c)['rows'])
        self.assertNotIn('secret',str((self.scanner.claude_cache,self.scanner.details,chat(b))))
        self.scanner=sessions.Scanner(self.scanner.home)
        self.assertEqual(self.scan(),board)
        with patch.dict(os.environ,OFFICE_PLAN_TITLES='0'):
            self.assertEqual(self.scan(),board)
            self.assertFalse(self.scanner.details['shop'])
            self.assertFalse(self.scanner.operations['shop'])
            self.assertNotIn('catalog',str(self.scanner.claude_cache))
        self.assertFalse(self.scanner.scan(self.roots)['shop']['items'])
        self.roots={'shop':str(self.home/'other')}
        self.assertFalse(self.scan()['items'])

    def test_split_response_and_incomplete_turn(self):
        message=dict(id='msg_A',role='assistant',content=[],usage=dict(input_tokens=700,output_tokens=100))
        self.write(message=message)
        self.write(requestId='req_A',message=message)
        self.write(message=message)
        self.write(requestId='req_A',message=dict(message,id=''))
        self.assertEqual(self.scan()['items'][0]['tokenCount'],800)
        import claude_adapter as adapter
        signals=[adapter.Signal(100,'request',turn='A',began=True),
                 adapter.Signal(3700,'request',turn='B',began=True),
                 adapter.Signal(3710,'done',turn='B')]
        self.assertEqual(adapter.summarize('demo','',signals,3710)[0]['workSeconds'],10)
        signals.pop(1)
        self.assertNotIn('workSeconds',adapter.summarize('demo','',signals,3710)[0])

    def test_malformed_and_partial_lines(self):
        path=self.write(message=dict(role='assistant',content=[]))
        with path.open('ab') as f:f.write(b'{bad}\n'+json.dumps(dict(sessionId='demo',
            cwd=str(self.project),timestamp=self.at,type='assistant',
            message=dict(role='assistant',content=[],stop_reason='end_turn'))).encode())
        self.assertEqual(self.scan()['items'][0]['status'],'recent')
        self.assertEqual(self.scan(200)['items'][0]['status'],'uncertain')
        with path.open('ab') as f:f.write(b'\n')
        self.assertEqual(self.scan()['items'][0]['status'],'idle')
        self.assertFalse(self.scan(90000)['items'])
        self.write(cwd=str(self.home/'private'),message=dict(role='assistant',content=[]))
        self.assertFalse(self.scan()['items'])

    def test_live_wait_and_interruption(self):
        self.hook('UserPromptSubmit')
        self.hook('PermissionRequest',tool_use_id='test',tool_input={'command':'secret'})
        self.assertEqual(self.scan()['items'][0]['status'],'approval')
        self.assertEqual(self.scan(190)['items'][0]['status'],'uncertain')
        self.hook('Interrupt')
        self.assertEqual(self.scan()['items'][0]['status'],'idle')
        self.assertNotIn(b'secret',(self.state/'claude.sqlite3').read_bytes())

    def test_background_delegation(self):
        self.write(message=dict(role='assistant',content=[dict(type='tool_use',id='call',name='Agent',
            input=dict(subagent_type='security-auditor',prompt='token=secret'))]))
        self.write('one',message=dict(role='assistant',content=[]))
        self.write(type='user',message=dict(role='user',content=[dict(type='tool_result',tool_use_id='call')]),
                   toolUseResult=dict(agentId='one',status='async_launched',totalTokens=500))
        board=self.scan()
        self.assertEqual([x['kind'] for x in board['links']],['delegate'])
        child=next(x for x in board['items'] if x['actor'])
        self.assertNotIn('tokenCount',child)
        self.assertEqual(child['status'],'recent')
        self.assertEqual(self.scanner.details['shop'][child['actor']][2]['roleName'],'security-auditor')
        self.assertNotIn('secret',str(self.scanner.claude_chats))

    def test_install_cancel_execute_remove(self):
        path=self.cfg/'settings.json'
        old={'other':True,'hooks':{'Stop':[{'hooks':[{'type':'command','command':'other'}]}]}}
        path.write_text(json.dumps(old))
        def configure(answer,*args):
            return subprocess.run([sys.executable,str(ROOT/'bridge.py'),'claude-hooks',*args],
                input=answer+'\n',text=True,capture_output=True,check=True)
        self.assertIn('SubagentStart',configure('n').stdout)
        self.assertEqual(json.loads(path.read_text()),old)
        configure('y')
        configure('y')
        config=json.loads(path.read_text())
        self.assertEqual(len(config['hooks']['Stop']),2)
        hook=config['hooks']['SubagentStart'][0]['hooks'][0]
        subprocess.run([hook['command'],*hook['args']],input=json.dumps(dict(
            cwd=str(self.project),session_id='demo',agent_id='one',agent_type='Explore',
            hook_event_name='SubagentStart',prompt='secret')),text=True,capture_output=True,check=True)
        with closing(sqlite3.connect(self.state/'claude.sqlite3')) as db:
            self.assertEqual(db.execute('SELECT profile FROM signals').fetchone()[0],'Explore')
        configure('yes','--remove')
        self.assertEqual(json.loads(path.read_text()),old)

    def test_hook_only_and_stale_assignment(self):
        self.hook('PreToolUse',tool_name='Agent',tool_use_id='test')
        self.hook('SubagentStart',agent_id='a',agent_type='Explore')
        self.hook('PostToolUse',tool_name='Agent',tool_use_id='test',
                  tool_response=dict(agentId='a',status='completed',totalTokens=650,content='secret result'))
        board=self.scan()
        child=next(x for x in board['items'] if x['actor'])
        self.assertEqual((child['tokenCount'],child['tokenPartial'],child['status']),(650,True,'idle'))
        self.assertEqual(board['links'][0]['kind'],'reply')
        self.assertFalse(self.scan(13)['links'])

    def test_symlink_and_disabled_details(self):
        path=self.write(message=dict(role='assistant',content=[]))
        target=self.home/'private.jsonl'
        path.rename(target)
        try:path.symlink_to(target)
        except OSError:self.skipTest('No permission to create symlinks')
        self.assertFalse(self.scan()['items'])
        self.assertNotIn(self.project,sessions.folders(self.scanner.home,opencode=True))

    def test_claude_and_codex_same_ids(self):
        self.write(message=dict(role='assistant',content=[]))
        logs=self.scanner.home/'sessions'
        logs.mkdir(parents=True)
        meta=dict(id='demo',cwd=str(self.project),source='cli')
        with (logs/'rollout-demo.jsonl').open('w') as f:
            f.write(json.dumps(dict(type='session_meta',payload=meta))+'\n')
            f.write(json.dumps(dict(type='event_msg',timestamp=self.at,
                                    payload=dict(type='task_started',turn_id='demo')))+'\n')
        items=self.scan()['items']
        self.assertEqual({x.get('tool','codex') for x in items},{'codex','claude'})
        self.assertEqual(len({x['session'] for x in items}),2)
