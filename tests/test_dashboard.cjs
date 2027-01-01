/* Exercise the complete dashboard script with a small DOM stand-in. No browser required. */
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const web=__dirname+'/../web/';
class Element{
 constructor(tag){this.tag=tag;this.children=[];this.value='';this.dataset={};this.style={};this.classList={contains:()=>false,toggle(){}}}
 get options(){return this.children.flatMap(n=>n.tag==='optgroup'?n.children:[n])}
 append(...nodes){if(this.tag==='optgroup')for(const node of nodes)node.parentElement=this;this.children.push(...nodes)}
 replaceChildren(...nodes){this.children=nodes}
 getContext(){return {}}
 querySelector(){return null}
 showModal(){this.open=true}
 close(){this.open=false;this.onclose?.()}
 focus(){}
}
const nodes=Object.fromEntries([...fs.readFileSync(web+'index.html','utf8').matchAll(/id="(\w+)"/g)].map(m=>[m[1],new Element(m[1])]));
const projects=[{id:'one',name:'Catalog',paired:true},{id:'two',name:'Inventory',paired:false}];
const event={source:'mac',stamp:100,role:5,actor:'R',session:'S',event:'SubagentStart',turn:'T',target:-1};
const listeners={};
const ctx=vm.createContext({document:{documentElement:new Element('html'),querySelectorAll:()=>[],createElement:t=>new Element(t),body:new Element(),getElementById:id=>nodes[id]},window:{addEventListener(name,fn){listeners[name]=fn}},
  URLSearchParams,location:{hash:''},Image:class {},AbortController,Option:class{
   constructor(text,value){this.textContent=text;this.value=value}
  },localStorage:{getItem(){},setItem(){}},
  clearTimeout,setTimeout,performance,innerWidth:390,setInterval(fn,ms){if(ms===1000)listeners.heartbeat=fn},
  fetch:async url=>({ok:true,status:200,json:async()=>url==='/api/me'?{projects,name:'owner',admin:1,local:true}:url.endsWith('diagnostics')?{office:true,exists:true,previous:'O',path:'/demo/AgentOffice',matched:0,recent:327,errors:0}:url==='/api/local/folders'?[{id:'L',name:'catalog',path:'/demo/catalog'},{id:'D',name:'Inventory',path:'/demo/Inventory'}]:url.endsWith('one')?{paired:true,snapshot:{runtime:true,hooks:'mixed',items:[{...event,status:'active',source:'runtime',action:'command'}]},beat:101,now:102,rows:[event,{...event,role:6,actor:'Q'}]}:{paired:false,now:103,rows:[]}})});
for(const f of ['room.js','chat.js','missions.js','sources.js','app.js'])vm.runInContext(fs.readFileSync(web+f,'utf8'),ctx);
const alias=actor=>ctx.nickname({actor});
const card=i=>nodes.sessions.children[i].children[0];
const flush=()=>new Promise(r=>setImmediate(r));
(async()=>{
 await flush();await flush();
 assert.equal(ctx.document.documentElement.lang,'en');
 assert.equal(nodes.add.textContent,'＋ Add project');
 assert.equal(nodes.signal.textContent,'Collector online');
 assert.equal(nodes.workList.children.length,2);
 assert.equal(nodes.workList.children[0].children[2].textContent,'≈ 00:00:02');
 assert.equal(nodes.theme.title,'Light theme');
 nodes.theme.onclick();
 assert.equal(nodes.theme.title,'Dark theme');
 nodes.theme.onclick();
 // Independently restore both initially open sections and the closed help section.
 {
  const storage=ctx.localStorage,saved=new Map();
  ctx.localStorage={getItem:key=>saved.get(key),setItem:(key,value)=>saved.set(key,value)};
  assert.equal(nodes.logTab.ariaPressed,'true');
  nodes.taskTab.onclick();
  assert.equal(saved.get('ao:mission-tab'),'task');
  nodes.taskPanel.hidden=true;
  nodes.taskTab.ariaPressed='false';
  vm.runInContext('missions.restoreTab()',ctx);
  assert.equal(nodes.taskPanel.hidden,false);
  assert.equal(nodes.taskTab.ariaPressed,'true');
  nodes.logTab.onclick();
  assert.equal(saved.get('ao:mission-tab'),'log');
  saved.set('ao:mission-tab','invalid');
  vm.runInContext('missions.restoreTab()',ctx);
  assert.equal(nodes.logPanel.hidden,false);
  assert.equal(nodes.logTab.ariaPressed,'true');
  function fold(name,open=true){
   const section={dataset:{fold:name},open};
   ctx.rememberFold(section);
   return section
  }
  const task=fold('task'),help=fold('help',false);
  task.open=false;task.ontoggle();
  help.open=true;help.ontoggle();
  assert.equal(fold('log').open,true);
  assert.equal(fold('help',false).open,true);
  const restored=fold('task');
  assert.equal(restored.open,false);
  restored.open=true;listeners.pagehide();
  assert.equal(fold('task').open,true);
  ctx.localStorage={getItem(){throw Error('disabled')},setItem(){throw Error('disabled')}};
  nodes.taskTab.onclick();
  assert.equal(nodes.taskPanel.hidden,false);
  vm.runInContext('missions.restoreTab()',ctx);
  assert.equal(nodes.logPanel.hidden,false);
  nodes.logTab.onclick();
  const team=fold('team');
  assert.equal(team.open,true);
  team.open=false;team.ontoggle();
  ctx.localStorage=storage
 }
 // The map also fills the window when the native API is blocked.
 nodes.map.requestFullscreen=async()=>{throw Error('fullscreen disabled')};
 await nodes.zoom.onclick();
 assert.equal(vm.runInContext('expanded',ctx),true);
 listeners.keydown({key:'Escape'});
 assert.equal(vm.runInContext('expanded',ctx),false);
 nodes.map.requestFullscreen=async()=>{ctx.document.fullscreenElement=nodes.map};
 ctx.document.exitFullscreen=async()=>{ctx.document.fullscreenElement=null};
 await nodes.zoom.onclick();
 await nodes.exitZoom.onclick();
 assert.equal(ctx.document.fullscreenElement,null);
 assert.equal(vm.runInContext('expanded',ctx),false);
 const totalsByRole=list=>list.children.map(row=>[row.children[0].children[1].textContent,row.children[2].textContent]);
 const timesByRole=()=>totalsByRole(nodes.workList);
 ctx.showWorkTimes([
  {session:'S',actor:'R',role:5,seconds:null,tokenCount:500},
  {session:'S',actor:'D',role:4,roleName:'pipeline_developer',seconds:10.5,running:true,tokenCount:600},
  {session:'S',actor:'E',role:4,roleName:'developer',seconds:1,tokenCount:400},
  {session:'D',actor:'F',role:4,seconds:1.5,running:true},
  {session:'D',actor:'G',role:4,seconds:null},
  {session:'S',actor:'Q',role:6,seconds:15,tokenCount:0},
  {session:'S',actor:'',role:-1,seconds:0}
 ]);
 assert.deepEqual(timesByRole(),[['QA','00:00:15'],['Developer','≈ 00:00:13'],['Product owner','00:00:00'],['Reviewer','—']]);
 assert.equal(nodes.workList.children[1].children[0].children[2].textContent,'partial data');
 vm.runInContext('tickWork(2)',ctx);
 assert.deepEqual(nodes.tokenList.children.map(row=>[row.children[0].children[1].textContent,row.children[2].textContent,
  row.children[1].children[0].style.width]),[['Developer','1,000','100%'],['Reviewer','500','50%'],['QA','0','0%'],['Product owner','—','0%']]);
 assert.equal(nodes.tokenList.children[0].children[0].children[2].textContent,'partial data');
 assert.deepEqual(timesByRole()[0],['Developer','≈ 00:00:17']);
 assert.equal(nodes.workList.children[0].children[1].children[0].style.width,'100%');
 assert.equal(vm.runInContext("times.get('S:D').seconds",ctx),10.5);
 // Missing roles share a summary row, while named profiles and individual histories stay distinct.
 ctx.showWorkTimes([
  {session:'S',actor:'',role:-1,seconds:60,tokenCount:600},
  {session:'S',actor:'A',role:-1,seconds:44,tokenCount:300},
  {session:'A',actor:'B',role:-1,roleName:'',seconds:6,tokenCount:200},
  {session:'A',actor:'C',role:-1,roleName:'Explore',seconds:3,tokenCount:30},
  {session:'A',actor:'D',role:-1,roleName:'Explore',seconds:2,tokenCount:20}
 ]);
 assert.deepEqual(timesByRole(),[['Product owner','00:01:00'],['Unknown role','00:00:50'],['Explore','00:00:05']]);
 assert.deepEqual(totalsByRole(nodes.tokenList),[['Product owner','600'],['Unknown role','500'],['Explore','50']]);
 assert.equal(vm.runInContext("times.get('S:A').seconds",ctx),44);
 assert.equal(vm.runInContext("times.get('A:B').tokenCount",ctx),200);
 const guardian={session:'S',role:-1,roleName:'Guardian',seconds:10,tokenCount:150};
 ctx.showWorkTimes([
  {...guardian,actor:'G1',running:true},
  {...guardian,actor:'G2',seconds:25,tokenCount:200},
  {...guardian,actor:'U',roleName:''}
 ]);
 vm.runInContext('tickWork(2)',ctx);
 assert.deepEqual(timesByRole(),[['Guardian','≈ 00:00:37'],['Unknown role','00:00:10']]);
 assert.deepEqual(totalsByRole(nodes.tokenList),[['Guardian','350'],['Unknown role','150']]);
 ctx.render();
 assert.equal(ctx.systemMessage('Логин занят'),'Username already taken.');
 // Task history is scoped by request, not the last reply or role.
 {
  const agent={session:'S',actor:'R',role:5},peer={...agent,actor:'P'};
  const task={id:'a',version:'initial',session:'S',turn:'T',title:'Search',status:'working',started:90,stamp:100};
  const old={...task,id:'b',turn:'old',title:'Menu',started:80,stamp:101};
  const stage={id:'one',parent:'',title:'Check search',source:'plan',status:'waiting',members:[agent,peer],stamp:99};
  const details={...task,steps:[stage,{...stage,id:'two',title:'Next',members:[]}],events:[
   {id:'m',stamp:98,step:'one',sender:agent,receiver:peer,kind:'send',text:'Related only'},
   {id:'n',stamp:99,step:'',sender:agent,receiver:peer,kind:'send',text:'Unlinked'}]};
  const text=node=>typeof node==='string'?node:[node.textContent,...node.children.map(text)].join(' ');
  const find=(node,key)=>node.dataset?.focus===key?node:node.children?.map(n=>find(n,key)).find(Boolean);
  const saved=ctx.fetch,selectedBefore=nodes.session.value,requests=[];
  let finish;
  ctx.fetch=async url=>{
   requests.push(url);
   if(url.endsWith('/missions/b'))return new Promise(resolve=>{finish=resolve});
   return {ok:true,status:200,json:async()=>url.includes('/missions/a')?details:{rows:[old,task]}}
  };
  nodes.session.value='S';
  vm.runInContext("data.detailMode='local'",ctx);
  nodes.taskTab.onclick();await flush();await flush();
  assert.equal(nodes.taskPanel.hidden,false);
  assert.equal(nodes.logPanel.hidden,true);
  assert.match(text(nodes.missionList),/Check search/);
  assert.doesNotMatch(text(nodes.missionList),/Menu|Unlinked/);
  await find(nodes.missionList,'stage:a:one').onclick();
  assert.match(text(nodes.contents),/Related only/);
  assert.doesNotMatch(text(nodes.contents),/Unlinked/);
  nodes.close.onclick();
  await find(nodes.missionList,'stage:a:two').onclick();
  assert.match(text(nodes.contents),/Assignee unknown/);
  vm.runInContext('missions.update(true)',ctx);await flush();
  assert.equal(requests.filter(url=>url.includes('/missions/a')).length,1);
  task.version='changed';
  details.steps[1]={...details.steps[1],title:'Revised',members:[agent]};
  details.events.push({id:'msg',stamp:101,step:'two',sender:agent,receiver:peer,kind:'send'});
  vm.runInContext('missions.update(true)',ctx);await flush();await flush();
  assert.equal(requests.filter(url=>url.includes('/missions/a')).length,2);
  assert.match(text(nodes.contents),/Revised/);
  assert.match(text(nodes.contents),/Message text is unavailable/);
  assert.doesNotMatch(text(nodes.contents),/Assignee unknown|No messages linked/);
  assert.match(text(nodes.contents),/Reviewer/);
  assert.equal(nodes.modalTitle.textContent,'Revised');
  nodes.close.onclick();
  // An unplanned request still has useful, request-scoped evidence.
  Object.assign(task,{version:'delegated',title:'',status:'unknown'});
  const root={session:'S',actor:'',role:-1,turn:'T',stamp:101,source:'runtime',status:'active',action:'command'};
  const before=vm.runInContext('data.snapshot.items',ctx);
  ctx.taskItems=[{...root,progress:'Checking checkout'}, {...root,...agent,progress:'Reviewing the panel'},
   {...root,...peer,turn:'old',progress:'Wrong request'}];
  vm.runInContext('data.snapshot.items=taskItems',ctx);
  Object.assign(details,task,{partial:true,steps:[agent,peer].map((m,i)=>({
   ...stage,id:String(i),title:i?'':'Verify checkout',status:'unknown',source:'assignment',members:[m]
  })),events:[{kind:'reply',sender:agent,receiver:root,step:'',stamp:100}]});
  vm.runInContext('missions.update(true)',ctx);await flush();await flush();
  const map=text(nodes.missionList);
  assert.match(map,/Checking checkout/);
  assert.match(map,/Verify checkout/);
  assert.match(map,/Reviewing the panel/);
  assert.match(map,/Assignment 2/);
  assert.match(map,/Reply received/);
  assert.doesNotMatch(map,/Wrong request|Status unknown|Completed/);
  ctx.taskItems=before;
  vm.runInContext('data.snapshot.items=taskItems',ctx);
  requests.length=0;
  nodes.close.onclick();
  await find(nodes.missionList,'mission:history').onclick();
  await find(nodes.missionList,'mission:b').onclick();
  assert.deepEqual(requests.map(url=>url.split('/').pop()),['b']);
  vm.runInContext("data.detailMode='unavailable';missions.update(true)",ctx);
  finish({ok:true,status:200,json:async()=>({...details,title:'Private history'})});
  await flush();await flush();
  assert.match(text(nodes.missionList),/Limited view/);
  assert.doesNotMatch(text(nodes.missionList),/Private history|Check search/);
  assert.equal(requests.length,1);
  nodes.logTab.onclick();ctx.fetch=saved;nodes.session.value=selectedBefore;
  assert.equal(nodes.taskPanel.hidden,true);
  const stream={source:'stream',session:'cli',stamp:120,event:'turn.started',turn:''};
  const report={source:'report',session:'ref',ticket:'TEST-1',turn:'',role:5,stamp:120,event:'pass'};
  const remote=ctx.feedMissions([{...stream,seq:7},{...stream,event:'turn.completed',seq:6},{...stream,seq:5},
   {...report,seq:4},{...report,seq:3},{...event,turn:''},{...event,event:'SubagentStop'}],
   [{...agent,turn:'T',status:'recent',stamp:120},{...peer,turn:'X',stamp:120}],
   [{sender:'R',receiver:'P',kind:'delegate',stamp:120}],121);
  assert.equal(remote.filter(c=>c.source==='stream').length,2);
  assert.equal(remote.filter(c=>c.source==='report').length,2);
  assert.equal(remote.find(c=>c.turn==='T').events.length,1);
  assert.ok(remote.every(c=>!c.steps.length&&c.status==='unknown'));
  // An old arrow can be visible after both participants start another turn.
  const next=[{session:'S'},agent,peer].map(m=>({...m,turn:'B',stamp:123}));
  const arrow={sender:'R',receiver:'P',kind:'delegate',stamp:120};
  const cards=ctx.feedMissions([],next,[arrow,{...arrow,turn:'A'}],124);
  assert.equal(cards[0].steps.length,0);
  assert.equal(cards[0].events.length,0);
  assert.equal(ctx.feedMissions([],next,[{...arrow,turn:'B'}],124)[0].steps.length,1);
  console.log('Task map, linked messages, late replies, limited feed and independent CLI runs passed')
 }

 vm.runInContext("data.folder={deskLabels:{5:'Проверка',6:'Testing'}};data.detailMode='local';render()",ctx);
 const deskName=i=>nodes.roster.children[i].children[0].children[1];
 assert.equal(deskName(5),'Проверка');
 assert.equal(deskName(4),'Developer');
 assert.match(nodes.summary.textContent,/Проверка and Testing/);
 assert.ok(timesByRole().some(([name])=>name==='Проверка'));
 vm.runInContext("data.detailMode='unavailable';render()",ctx);
 assert.equal(deskName(5),'Reviewer');
 vm.runInContext("data.detailMode='local';render()",ctx);
 nodes.demo.onclick();
 assert.equal(deskName(5),'Reviewer');
 assert.equal(nodes.workScope.textContent,'Simulation');
 assert.equal(nodes.workList.children.length,2);
 for(let i=0;i<13;i++){
   assert.doesNotMatch(nodes.summary.textContent,/[а-яё]/i);
   if(i===2)assert.ok(timesByRole().some(([name])=>name==='Explore'));
   if(i===4)assert.ok(timesByRole().some(([name])=>name==='Product owner'));
   nodes.next.onclick();
 }
 nodes.demo.onclick();await flush();await flush();
 nodes.language.onclick();
 assert.equal(ctx.document.documentElement.lang,'ru');
 assert.equal(nodes.signal.textContent,'Сборщик на связи');
 assert.equal(nodes.theme.title,'Светлая тема');
 nodes.language.onclick();
 assert.equal(nodes.manage.textContent,'Connection');
 nodes.language.onclick();

 await flush();
 assert.equal(nodes.title.textContent,'Catalog');assert.match(nodes.signal.textContent,/на связи/);
 assert.equal(nodes.roster.children.length,8);assert.match(nodes.summary.textContent,/Review и QA/);
 assert.equal(nodes.sessions.hidden,false);
 assert.equal(nodes.sessions.children.length,2);
 assert.match(card(1).children[1].textContent,/Команда · Codex API/);
 assert.match(nodes.diagnostic.textContent,/Два источника/);
 assert.equal(card(1).children[0].children[0].children[1],'Reviewer · '+alias('R'));
 vm.runInContext(`data.snapshot.items=[
   {role:-1,session:'PS',actor:'',stamp:101,status:'recent',source:'log',action:'agents',waiting_for:['B']},
   ...['D','B','C','A'].map(actor=>({role:4,session:'PS',actor,stamp:101,status:'recent',source:'log',action:'test'}))
 ]; data.snapshot.links=[{sender:'PS',receiver:'C',stamp:101,kind:'send'}];render()`,ctx);
 assert.equal(nodes.roster.children[0].children[1].title,'История · Product owner · '+ctx.nickname({session:'PS'}));
 assert.equal(card(1).children[0].children[0].children[1],'Product owner · '+ctx.nickname({session:'PS'}));
 assert.equal(nodes.summary.textContent,ctx.nickname({session:'PS'})+' (Product owner) → '+alias('C')+' (Developer)');
 assert.equal(card(2).children[0].children[0].children[1],'Developer №4 · '+alias('D'));
 assert.equal(nodes.roster.children[4].children.length,5);
 assert.equal(nodes.workScope.textContent,'Все чаты');
 nodes.session.value='PS';nodes.session.onchange();
 assert.deepEqual(timesByRole(),[['Developer','—'],['Product owner','—']]);
 nodes.session.value='';nodes.session.onchange();
 assert.equal(ctx.folderKey('Demo Shop'),ctx.folderKey('demo-shop'));
 vm.runInContext(`Object.assign(data.snapshot.items[1],{action:'result',previous:true,activity:'Проверка правок · List.tsx',progress:'Проверяю панель инструментов'}); render()`,ctx);
 assert.equal(card(2).children[1].children[1],'Проверяю панель инструментов');
 assert.equal(card(2).children[2].children[1],'Проверка правок · List.tsx');
 assert.doesNotMatch(card(2).children[3].textContent,/Получен результат/);
 vm.runInContext(`Object.assign(data.snapshot.items[2],{action:'tool',assignment:'Проверить меню товара'});render()`,ctx);
 assert.equal(card(3).children[1].children[1],'Проверить меню товара');
 assert.match(nodes.context.children[1],/Детали задач · 2 из 5/);
 const savedFetch=ctx.fetch,requests=[];
 ctx.fetch=async url=>{
   requests.push(url);
   return {ok:true,status:200,json:async()=>({rows:[
     {stamp:100,kind:'call',label:'Чтение · List.tsx',end:101,reply:true},
     {stamp:99,kind:'call',label:'Тесты · list.spec.ts'}
   ]})}
 };
 vm.runInContext("data.detailMode='local'",ctx);
 await nodes.sessions.children[2].children[1].onclick();await flush();
 assert.equal(nodes.modal.open,true);assert.match(nodes.modalTitle.textContent,/Developer №4/);
 assert.equal(requests[0],'/api/projects/one/operations/PS/D');
 assert.equal(nodes.contents.children.find(n=>n.className==='row opHead').children[1].textContent,'2');
 const ops=nodes.contents.children.find(n=>n.className==='opList');
 assert.equal(ops.children[1].children[1].children[0].textContent,'Чтение · List.tsx');
 assert.match(ops.children[1].children[1].children[1].textContent,/Ответ в .*1 с/);
 assert.equal(ops.children[2].children[1].children[1].textContent,'Зафиксировано начало');
 const finding='Нашёл причину. Кнопка видна до подтверждения заказа';
 const dispatch={sender:{role:4,actor:'D'},recipients:[{role:6,actor:'a121ff19'}],text:'Проверь отправку заказа.',status:'sent'};
 ctx.fetch=async url=>{
   requests.push(url);
   return {ok:true,status:200,json:async()=>({rows:[
    {stamp:101,kind:'commentary',label:finding+'. Разделю эти состояния.'},
    {stamp:100,kind:'result',label:'Изменение файла · orders.ts',added:4,removed:1,outcome:'Правки применены'},
    {stamp:99,kind:'call',label:'Сообщение',dispatch,end:99.1,reply:true}
   ]})}
 };
 ctx.finding=finding;
 vm.runInContext('Object.assign(data.snapshot.items[1],{progress:finding,progressAt:101});render()',ctx);
 await flush();
 assert.equal(card(2).children[1].children[1],finding);
 assert.match(card(2).children[1].children[0].textContent,/Агент · \d\d:\d\d:\d\d/);
 assert.equal(nodes.contents.children.find(n=>n.className==='agentFocus').children[0].textContent,finding);
 assert.equal(ops.children[1].children[1].children[0].textContent,'Сообщение агента');
 assert.equal(ops.children[1].children[1].children[1].textContent,finding+'. Разделю эти состояния.');
 assert.equal(ops.children[2].children[1].children[0].textContent,'Изменение файла · orders.ts · +4 −1');
 assert.equal(ops.children[2].children[1].children[1].textContent,'Правки применены');
 assert.match(ops.children[2].children[1].children[2].textContent,/Начало не найдено/);
 const msg=ops.children[3].children[1].children;
 assert.equal(msg[0].textContent,alias('D')+' (Developer) → '+alias('a121ff19')+' (QA)');
 assert.equal(msg[1].textContent,dispatch.text);
 assert.equal(msg[2].textContent,'Отправлено');
 assert.equal(requests.length,2);
 nodes.close.onclick();ctx.render();await flush();
 assert.equal(requests.length,2);
 nodes.room.width=1536;nodes.room.getBoundingClientRect=()=>({left:0,top:0,width:768,height:512});
 vm.runInContext("marks.hits=[{x:500,y:400,r:40,i:4,index:1,label:'Developer №2',note:{id:'B',session:'PS',text:'Задача'}}]",ctx);
 nodes.room.onclick({clientX:250,clientY:200});await flush();
 assert.equal(nodes.modalTitle.textContent,'Developer №2');
 assert.equal(requests.at(-1),'/api/projects/one/operations/PS/B');
 nodes.close.onclick();
 ctx.fetch=savedFetch;
 const read=n=>typeof n==='string'?n:[n?.textContent,...(n?.children||[]).map(read)].join(' ');
 {
  const loop={level:'red',kind:'edit_check',attempts:6,sameErrorCount:5,durationSeconds:75,startedAt:26,lastAt:101,tokens:18400};
  ctx.loop=loop;
  ctx.fetch=async()=>({ok:true,status:200,json:async()=>({rows:[]})});
  vm.runInContext('data.snapshot.items[1].loop=loop;render()',ctx);
  const members=nodes.roster.children[4].children.slice(1);
  assert.match(members[3].ariaLabel,/Повторяется одна ошибка/);
  assert.ok(members.slice(0,3).every(n=>!n.ariaLabel.includes('ошибка')));
  const since=vm.runInContext("loopSignals.get('PS:D').since",ctx);
  members[3].onclick();await flush();
  const box=nodes.contents.children.find(n=>n.className==='agentLoop');
  assert.match(read(box),/Правка и проверка · 6 попыток за 1 мин 15 с.*5 раз подряд.*18\s400 токенов/);
  ctx.render();await flush();
  assert.equal(vm.runInContext("loopSignals.get('PS:D').since",ctx),since);
  Object.assign(loop,{level:'yellow',kind:'read',attempts:3,sameErrorCount:0});delete loop.tokens;
  ctx.render();await flush();
  assert.match(read(box),/Возможное зацикливание.*Чтение файла · 3 попытки/);
  assert.doesNotMatch(read(box),/токенов|подряд/);
  vm.runInContext("data.snapshot.items[1].action='input';render()",ctx);await flush();
  assert.ok(box.hidden);
  assert.equal(box.children.length,0);
  vm.runInContext("data.snapshot.items[1].action='result';data.detailMode='disabled';render()",ctx);await flush();
  assert.ok(box.hidden);
  nodes.close.onclick();ctx.fetch=savedFetch;
  vm.runInContext("delete data.snapshot.items[1].loop;data.detailMode='local';render()",ctx);
 }
 const path={edge:{a:0,b:4,sender:'PS',receiver:'D'},points:[{x:100,y:100},{x:500,y:100}]};
 assert.equal(ctx.routeAt(101,107,[path],9),path.edge);
 assert.equal(ctx.routeAt(101,110,[path],9),undefined);
 ctx.path=path;
 vm.runInContext('marks.hits=[];marks.routes=[path]',ctx);
 const chats=[];
 ctx.fetch=async url=>{
   chats.push(url);
   return {ok:true,status:200,json:async()=>({version:'v'+chats.length,rows:[
    {sender:'PS',stamp:123,text:'Проверь поиск',status:'sent'},
    {sender:'D',stamp:132,text:'Done',status:'sent',hidden:true},
    {sender:'PS',stamp:141,text:'',kind:'message',status:'pending',encrypted:true},
    {sender:'D',stamp:145,text:'Checking layout.',kind:'commentary'}]})}
 };
 nodes.room.onclick({clientX:130,clientY:55});await flush();
 assert.equal(nodes.modal.open,false);assert.equal(nodes.chatPanel.hidden,false);
 assert.equal(chats[0],'/api/projects/one/chat/PS/D');
 assert.match(read(nodes.chatBody),/Проверь поиск.*\d\d:\d\d:\d\d.*Done/);
 assert.match(read(nodes.chatBody),/Done.*Часть сообщения скрыта/);
 assert.match(read(nodes.chatBody),/Сообщений · 3 · Комментариев · 1.*Текст в журнале зашифрован.*Без подтверждения/);
 const comment=nodes.chatBody.children[2].children.at(-1);
 assert.match(read(comment),/Публичный комментарий.*Checking layout.*\d\d:\d\d:\d\d/);
 assert.doesNotMatch(read(comment),/Без подтверждения|скрыт/);
 assert.equal(nodes.chatBody.children[2].children[2].className,'bubble other');
 await ctx.refreshChat();assert.equal(chats[1],chats[0]+'?version=v1');
 nodes.language.onclick();await flush();
 assert.match(read(nodes.chatBody),/Local time.*Проверь поиск/);
 assert.match(read(nodes.chatBody),/Messages · 3 · Comments · 1.*Encrypted in the log.*Public comment.*Checking layout/);
 assert.ok(!/[а-я]/i.test(nodes.chatTitle.textContent));
 ctx.window.Translator={create:async()=>({translate:async t=>t==='Проверь поиск'?'Check search':t})};
 await nodes.chatBody.children[0].children[1].onclick();await flush();await flush();
 assert.match(read(nodes.chatBody),/Check search.*Translated/);
 await nodes.chatBody.children[0].children[1].onclick();await flush();
 assert.match(read(nodes.chatBody),/Проверь поиск/);
 assert.equal(ctx.prose('Проверь поиск'),'Проверь поиск');
 nodes.closeChat.onclick();nodes.language.onclick();
 // Historical OpenCode pairs remain available without a live arrow or a mapped role.
 vm.runInContext(`{
   const original=data;
   data={...data,rows:[],snapshot:{...data.snapshot,links:[],items:[
    {session:'PS',actor:'',role:-1,stamp:101,status:'recent',source:'log',sessionTitle:'OpenCode'},
    {session:'PS',actor:'D',role:-1,stamp:70,status:'idle',source:'log',
     chatLink:{sender:'D',receiver:'PS',stamp:70,kind:'reply'}}
   ]}};
   pairs.clear();render();globalThis.restoreChat=original
 }`,ctx);
 assert.equal(nodes.pairs.children.length,1);
 nodes.pairs.children[0].onclick();await flush();
 assert.equal(chats.at(-1).split('?')[0],'/api/projects/one/chat/D/PS');
 nodes.closeChat.onclick();ctx.fetch=savedFetch;
 vm.runInContext('data=restoreChat;render()',ctx);
 console.log('Arrow targeting, original, translation and two-way chat passed');
 // API-only projects can render without a legacy collector. API history and
 // arrow clicks never request local operations or transcripts.
 {
  const prior=vm.runInContext('data',ctx);
  const remote={source:'api',tool:'api',session:'ext',actor:'',role:-1,connectionId:'test',
    connectionName:'Server',roleName:'Explore',stamp:120,status:'active',action:'search',turn:'T',
    tokenPartial:true,tokenCount:800};
  const child={...remote,actor:'child'};
  const rows=[{...remote,event:'delegate',receiver:'child'}, {...child,event:'start'}, {...remote,event:'start'}];
  const apiOnly={paired:false,now:121,rows,apiSources:[{id:'test',name:'Server',beat:120}],
   snapshot:{items:[remote,child],links:[{sender:'ext',receiver:'child',kind:'delegate',stamp:120}],truncated:true}};
  const paths=[];
  ctx.fetch=async path=>{paths.push(path);return {ok:true,json:async()=>apiOnly}};
  await ctx.poll();await flush();
  assert.match(read(nodes.roster),/Explore · API · Server/);
  assert.match(read(nodes.context),/не все агенты/);
  assert.match(read(nodes.tokenList),/неполные данные/);
  assert.equal(nodes.roster.children.at(-1).children.length,3);
  await nodes.roster.children.at(-1).children[1].onclick();await flush();
  assert.match(read(nodes.contents),/800 .*неполные данные/);
  nodes.close.onclick();
  await nodes.pairs.children[0].onclick();await flush();
  assert.match(read(nodes.chatBody),/без текста/);
  nodes.closeChat.onclick();
  assert.ok(!paths.some(path=>path.includes('/operations/')||path.includes('/chat/')));
  apiOnly.now=180;
  for(const item of apiOnly.snapshot.items)Object.assign(item,{status:'uncertain',offline:true});
  await ctx.poll();
  assert.match(read(nodes.roster),/Нет связи/);
  assert.match(read(nodes.signal),/Нет связи/);
  ctx.fetch=savedFetch;
  ctx.prior=prior;
  vm.runInContext("data=prior;project().paired=true;resetChatFilters();$('session').value='';followedChat='';pairs.clear();render()",ctx);
  console.log('API-only cards, partial usage, liveness and transcript boundaries passed')
 }
 // Session selection precedes source and role filters and survives missing snapshots.
 const labels=()=>Array.from(nodes.session.options,o=>o.textContent);
 vm.runInContext(`const beforeSelection=data;
   data={...data,snapshot:{...data.snapshot,items:[
    {...data.snapshot.items[0],session:'idle1234',action:'done',status:'idle',sessionTitle:'Поиск по каталогу'},
    {...data.snapshot.items[1],session:'active12',turn:'T',assignment:'Проверить фильтры'},
    {...data.snapshot.items[0],session:'active12',turn:'T',step:'Добавить фильтр цены',ticket:'SHOP-4'}
   ],links:[{sender:'active12',receiver:'D',stamp:101,kind:'send'}]},
   rows:[{...data.rows[0],session:'idle1234',actor:'',role:-1,event:'Stop'},...data.rows]};render()`,ctx);
 assert.equal(labels()[0],'Все чаты');
 assert.equal(labels()[1],'active · SHOP-4 · Добавить фильтр цены');
 assert.equal(labels()[3],'idle12 · Поиск по каталогу');
 assert.equal(nodes.session.options[1].parentElement.label,'С активностью');
 assert.equal(nodes.session.options[3].parentElement.label,'Другие чаты');
 const samePrefix=ctx.sessionOptions([
  {session:'abcdef01',turn:'new',action:'plan'},
  {session:'abcdef01',turn:'old',actor:'R',assignment:'Старая задача'},
  {session:'abcdef02',turn:'other',status:'recent',progress:'Цель: Проверить поиск'}
 ],[{session:'abcdef01',turn:'old',ticket:'OLD-1'}]);
 assert.equal(samePrefix.get('abcdef01'),'abcdef01 · Без названия');
 assert.equal(samePrefix.get('abcdef02'),'abcdef02 · Проверить поиск');
 assert.equal(nodes.pairs.hidden,false);
 assert.equal(nodes.sessions.children.length,3);
 assert.doesNotMatch(read(nodes.sessions)+read(nodes.events),/idle12/);
 nodes.session.value='idle1234';nodes.session.onchange();
 assert.equal(nodes.session.value,'idle1234');
 assert.equal(nodes.sessions.children.length,2);
 assert.equal(nodes.workList.children.length,1);
 assert.equal(nodes.events.children.length,1);
 assert.equal(nodes.pairs.hidden,true);
 assert.match(nodes.summary.textContent,/свет выключен/);
 assert.match(nodes.active.textContent,/0$/);
 assert.doesNotMatch(read(nodes.roster),/Старт ×|Недавний сигнал/);
 nodes.channel.value='report';nodes.channel.onchange();
 assert.equal(nodes.session.value,'idle1234');
 assert.equal(nodes.session.options.length,4);
 assert.equal(nodes.events.children.length,0);
 assert.match(read(nodes.context),/Все источники/);
 nodes.channel.value='';nodes.channel.onchange();
 nodes.session.value='active12';nodes.session.onchange();
 assert.equal(nodes.pairs.children.length,1);
 assert.equal(nodes.workList.children.length,2);
 assert.equal(nodes.events.children.length,0);
 nodes.language.onclick();
 assert.equal(labels()[0],'All chats');
 assert.match(labels()[1],/Добавить фильтр цены/);
 assert.equal(nodes.session.value,'active12');
 vm.runInContext('data={...data,snapshot:null};render()',ctx);
 assert.equal(nodes.session.value,'active12');
 assert.match(labels().at(-1),/No data/);
 assert.equal(nodes.workList.children.length,0);
 assert.equal(nodes.events.children.length,0);
 nodes.session.value='';nodes.session.onchange();
 assert.equal(nodes.events.children.length,2);
 assert.doesNotMatch(read(nodes.events),/idle12/);
 vm.runInContext('data=beforeSelection',ctx);nodes.language.onclick();
 const report={session:'A',source:'report',role:5,ticket:'SHOP-1',event:'start',target:-1,stamp:101};
 assert.equal(ctx.activityRows({note:report,i:5,localRows:[]},{now:102,rows:[report,{...report,session:'B'}]}).length,1);
 console.log('Session titles, scoped activity, source changes and snapshot gaps passed');
 // Two simultaneous chats with the same role, a nested agent and multiple turns.
 vm.runInContext(`{
   const root={source:'log',status:'recent',action:'plan',role:-1,stamp:101,actor:'',turn:'T'};
   const hook={source:'mac',role:-1,stamp:100,actor:'',event:'UserPromptSubmit',target:-1};
   data={...beforeSelection,rows:[
    {...hook,session:'Alpha',turn:'T'},{...hook,session:'Beta',turn:'T'},
    {...hook,session:'Alpha',turn:'first',stamp:90}
   ],snapshot:{logs:true,items:[
    {...root,session:'Alpha',sessionTitle:'Поиск товаров',workSeconds:1550,tokenCount:600},
    {...root,session:'Alpha',actor:'A',role:4,workSeconds:30,tokenCount:100},
    {...root,session:'A',actor:'nested',role:6,workSeconds:10,tokenCount:50},
    {...root,session:'Beta',sessionTitle:'Корзина',workSeconds:0,workSince:101,tokenCount:17},
    {...root,session:'Beta',actor:'B',role:4,workSeconds:0,tokenCount:3}
   ],links:[{sender:'Alpha',receiver:'A',stamp:101,kind:'send'},
            {sender:'Beta',receiver:'B',stamp:101,kind:'send'}]}};
   render()
 }`,ctx);
 assert.deepEqual(labels(),['Все чаты','Alpha · Поиск товаров','Beta · Корзина']);
 const assertChooseChat=()=>{
   for(const id of ['workList','tokenList'])assert.equal(nodes[id].children.length,0);
   for(const id of ['workHint','tokenHint'])assert.match(nodes[id].textContent,/Выберите чат/);
   assert.equal(vm.runInContext('tickWork',ctx),null)
 };
 assertChooseChat();
 assert.equal(vm.runInContext("times.get('Alpha:Alpha').seconds",ctx),1550);
 await card(3).onclick();
 assert.equal(nodes.session.value,'Alpha');
 assert.equal(nodes.sessions.children.length,4);
 assert.equal(nodes.workList.children.length,3);
 assert.deepEqual(timesByRole(),[['Product owner','00:25:50'],['Developer','00:00:30'],['QA','00:00:10']]);
 assert.deepEqual(totalsByRole(nodes.tokenList),[['Product owner','600'],['Developer','100'],['QA','50']]);
 assert.equal(nodes.events.children.length,2);
 assert.equal(nodes.pairs.children.length,1);
 assert.match(read(nodes.overview),/Недавний сигнал · 3/);
 assert.doesNotMatch(read(nodes.workList)+read(nodes.events),/Beta|Корзина/);
 vm.runInContext("Object.assign(data.snapshot.items[0],{turn:'next',step:'Изменить стили'});render()",ctx);
 assert.equal(nodes.session.value,'Alpha');
 assert.equal(labels()[1],'Alpha · Поиск товаров');
 nodes.session.value='Beta';nodes.session.onchange();
 assert.equal(nodes.sessions.children.length,3);
 assert.equal(nodes.workScope.textContent,'Чат Beta');
 assert.equal(nodes.tokenScope.textContent,'Чат Beta');
 assert.deepEqual(timesByRole(),[['Product owner','≈ 00:00:01'],['Developer','00:00:00']]);
 assert.deepEqual(totalsByRole(nodes.tokenList),[['Product owner','17'],['Developer','3']]);
 assert.equal(nodes.workList.children.length,2);
 assert.equal(nodes.events.children.length,1);
 assert.match(read(nodes.overview),/Недавний сигнал · 2/);
 assert.doesNotMatch(read(nodes.workList)+read(nodes.events),/Alpha|Поиск товаров/);
 nodes.clearFilters.onclick();
 assertChooseChat();
 // A chat can appear in the log before it reports its first measurement.
 vm.runInContext(`{
   const original=data;
   data={...data,rows:[{...data.rows[1],event:'SessionStart'}],
    snapshot:{...data.snapshot,items:[data.snapshot.items[0]],links:[]}};
   render();
   data=original
 }`,ctx);
 assertChooseChat();
 // Finishing the parent alone must not hide a nested agent waiting for input.
 vm.runInContext(`for(const item of data.snapshot.items)Object.assign(item,{
   status:item.actor==='nested'?'input':'idle',action:item.actor==='nested'?'input':'done',workSeconds:12
 });render()`,ctx);
 assert.equal(nodes.sessions.children.length,4);
 assert.equal(nodes.events.children.length,2);
 assert.equal(nodes.workScope.textContent,'Чат Alpha');
 assert.deepEqual(totalsByRole(nodes.tokenList),[['Product owner','600'],['Developer','100'],['QA','50']]);
 assert.match(read(nodes.roster),/Ждёт ответа пользователя/);
 assert.doesNotMatch(read(nodes.events),/Beta/);
 nodes.channel.value='mac';nodes.channel.onchange();
 assert.equal(nodes.events.children.length,2);
 vm.runInContext("Object.assign(data.snapshot.items[2],{status:'idle',action:'done'});render()",ctx);
 const assertCleared=()=>{
   for(const id of ['workList','tokenList','roster','sessions','events'])assert.equal(nodes[id].children.length,0,id);
  assert.equal(vm.runInContext('tickWork',ctx),null)
 };
 assertCleared();
 nodes.clearFilters.onclick();
 assertCleared();
 assert.match(read(nodes.context),/списке «Чат»/);
 assert.equal(labels().length,3);
 nodes.session.value='Alpha';nodes.session.onchange();
 ctx.render();
 assert.equal(nodes.sessions.children.length,4);
 assert.equal(nodes.events.children.length,2);
 assert.match(read(nodes.roster),new RegExp(alias('nested')));
 assert.equal(nodes.workList.children.length,3);
 assert.match(read(nodes.workList),/00:00:12/);
 nodes.clearFilters.onclick();
 assertCleared();
 vm.runInContext("data.rows.unshift({...data.rows[0],turn:'new',stamp:102});render()",ctx);
 assert.equal(nodes.events.children.length,3);
 assert.doesNotMatch(read(nodes.events),/Beta/);
 // A late stop for the previous turn cannot clear a new one. With hooks
 // alone, only a matching parent stop closes the chat.
 vm.runInContext(`data.snapshot=null;
   data.rows.unshift({...data.rows[1],event:'Stop',stamp:103});
   data.now=104;render()`,ctx);
 assert.equal(nodes.events.children.length,4);
 vm.runInContext("data.rows.unshift({...data.rows[1],event:'Stop',stamp:104});render()",ctx);
 assertCleared();
 nodes.session.value='Beta';nodes.session.onchange();
 assert.equal(nodes.events.children.length,1);
 assert.doesNotMatch(read(nodes.workList),/≈/);
 nodes.session.value='Alpha';nodes.session.onchange();
 assert.equal(nodes.events.children.length,5);
 nodes.clearFilters.onclick();
 assertCleared();
 // Reports stay visible while another role waits. A completed CLI run
 // remains available separately in the picker.
 vm.runInContext(`{
   const run={source:'stream',session:'Run',role:-1,target:-1};
   const report={source:'report',session:'Ticket',ticket:'SHOP-1',target:-1};
   data.rows=[{...report,role:4,event:'done',stamp:103},
     {...report,role:6,event:'waiting',stamp:102},
     {...run,event:'turn.completed',stamp:101},{...run,event:'turn.started',stamp:90}];
   render()
 }`,ctx);
 assert.equal(nodes.events.children.length,2);
 assert.match(read(nodes.events),/waiting/);
 vm.runInContext("data.rows.unshift({...data.rows[1],event:'pass',stamp:104});render()",ctx);
 assertCleared();
 nodes.session.value='Run';nodes.session.onchange();
 assert.match(read(nodes.workList),/00:00:11/);
 nodes.clearFilters.onclick();
 vm.runInContext('data=beforeSelection;render()',ctx);
 console.log('Parallel Codex chats, nested agents and multi-turn continuity passed');
 nodes.channel.value='report';ctx.render();
 assert.doesNotMatch(nodes.summary.textContent,/свет выключен/);
 nodes.channel.value='';
 vm.runInContext("const originalData=data;data={...data,rows:[],snapshot:{...data.snapshot,items:[]}};render()",ctx);
 assert.match(nodes.summary.textContent,/свет выключен/);
 vm.runInContext("data.beat=1;render()",ctx);
 assert.doesNotMatch(nodes.summary.textContent,/свет выключен/);
 vm.runInContext("data=originalData;render()",ctx);
 assert.equal(ctx.folderKey('Demo Shop'),ctx.folderKey('DemoShop'));
 vm.runInContext("data.folder={name:'AgentOffice',exists:true,office:true};render()",ctx);
 assert.equal(nodes.context.children[0].textContent,'Выбрана папка Agent Office');
 await nodes.manage.onclick();
 assert.equal(nodes.contents.children[1].textContent,'/demo/AgentOffice');
 assert.match(nodes.contents.children[3].textContent,/В этой папке · 0/);
 assert.equal(nodes.contents.children[5].textContent,'Сменить папку');
 nodes.close.onclick();
 // Two people at one desk. A log signal and a runtime wait are distinct.
 const mixed={paired:true,detailMode:'local',now:105,beat:101,rows:[],snapshot:{runtime:true,logs:true,items:[
  {...event,source:'runtime',status:'active',action:'agents',waiting_for:['B'],workSeconds:32},
  {...event,actor:'B',source:'log',status:'recent',action:'test'},
  {...event,actor:'E',role:6,source:'runtime',status:'systemError',action:'unknown'},
  {...event,actor:'Z',role:4,source:'log',status:'uncertain',action:'command'}
 ],links:[{sender:'R',receiver:'B',stamp:103,kind:'send'},{sender:'B',receiver:'R',stamp:101,kind:'reply'}]}};
 const response=json=>({ok:true,status:200,json:async()=>structuredClone(json)});
 ctx.fetch=async()=>response(mixed);
 await ctx.poll();
 assert.match(read(nodes.overview),/Ожидание · 1.*Ошибка сеанса · 1.*Недавний сигнал · 1.*Статус неизвестен · 1/);
 assert.doesNotMatch(read(nodes.roster),/В работе ×|Недавний сигнал · Недавний сигнал/);
 assert.doesNotMatch(read(card(4)),/Команда/);
 nodes.roster.children[5].scrollTop=587;
 ctx.render();
 assert.equal(nodes.roster.children[5].scrollTop,587);
 assert.match(read(nodes.pairs),new RegExp(alias('R')+' → '+alias('B')));
 mixed.now=125;mixed.beat=125;mixed.snapshot.links=[];
 await ctx.poll();
 assert.match(read(nodes.pairs),new RegExp(alias('R')+' → '+alias('B')));
 await nodes.roster.children[5].children[1].onclick();await flush();
 assert.match(read(nodes.contents),/00:00:32/);
 nodes.close.onclick();
 await nodes.roster.children[5].children[0].onclick();
 assert.doesNotMatch(read(nodes.context),/запустите задачу/);
 nodes.session.value='S';nodes.session.onchange();
 assert.equal(nodes.filterScope.hidden,false);
 nodes.clearFilters.onclick();
 assert.equal(nodes.filterScope.hidden,true);
 assert.equal(nodes.session.value,'');
 mixed.snapshot.links=[{sender:'R',receiver:'B',stamp:124,kind:'delegate'}];
 await ctx.poll();
 let release;
 ctx.fetch=async url=>url.includes('/chat/')?new Promise(r=>release=r):response({...mixed,detailMode:'disabled'});
 await nodes.pairs.children[0].onclick();await flush();
 await ctx.poll();
 release(response({rows:[{sender:'R',stamp:123,text:'Late message',status:'sent'}]}));await flush();
 assert.equal(nodes.chatPanel.hidden,true);
 assert.doesNotMatch(read(nodes.chatBody),/Late message/);
 mixed.rows=[{...event,stamp:45}];
 ctx.fetch=async()=>response(mixed);
 await ctx.poll();
 nodes.channel.value='mac';nodes.channel.onchange();
 assert.ok(!nodes.roster.children[5].scrollTop);
 assert.equal(nodes.sessions.hidden,true);
 assert.match(read(nodes.workList),/00:00:32/);
 assert.doesNotMatch(read(nodes.workList),/≈/);
 assert.doesNotMatch(read(nodes.roster),/Старт по хуку/);
 assert.match(read(nodes.events),/SubagentStart/);
 nodes.channel.value='';nodes.channel.onchange();
 // Source changes must not revive a stopped log. History ordinals belong
 // to the selected session even when another session has the same role.
 const scoped={...mixed,rows:[],snapshot:{...mixed.snapshot,links:[],items:[
  {...event,source:'log',status:'recent',action:'command',progress:'Checking cart',workSeconds:52,workSince:107},
  {...event,actor:'B',session:'Other',source:'runtime',status:'approval',action:'unknown'}
 ]}};
 const paths=[];
 ctx.fetch=async url=>{
  if(url.includes('/operations/')){paths.push(url);return response({rows:[]})}
  return response(scoped)
 };
 await ctx.poll();
 await card(1).onclick();
 await nodes.sessions.children[1].children[1].onclick();await flush();
 const scopedTitle='Reviewer · '+alias('R');
 assert.equal(nodes.modalTitle.textContent,scopedTitle);
 await ctx.poll();await flush();
 assert.equal(nodes.modalTitle.textContent,scopedTitle);
 assert.equal(paths.at(-1),'/api/projects/one/operations/S/R');
 assert.equal(nodes.sessions.children.length,2);
 nodes.close.onclick();nodes.clearFilters.onclick();
 scoped.rows=[{...event,stamp:115,event:'SubagentStop'}];
 await ctx.poll();
 assert.match(read(card(1)),/Остановлено/);
 assert.doesNotMatch(labels().join(' '),/Checking cart|Шаг завершён/);
 nodes.channel.value='sessions';nodes.channel.onchange();
 scoped.now+=4;await ctx.poll();
 assert.match(read(nodes.sessions.children[1]),/Остановлено.*00:00:52/);
 assert.doesNotMatch(read(nodes.sessions.children[1])+read(nodes.roster),/≈|Checking cart/);
 assert.equal(nodes.events.children.length,0);
 nodes.clearFilters.onclick();
 ctx.fetch=async()=>response(mixed);
 await ctx.poll();
 ctx.fetch=async url=>url.includes('/operations/')?new Promise(r=>release=r):response({...mixed,paired:false,snapshot:null});
 await nodes.sessions.children[1].children[1].onclick();await flush();await ctx.poll();
 release(response({rows:[{stamp:104,kind:'call',label:'Late reply'}]}));await flush();
 assert.equal(nodes.modal.open,false);
 assert.doesNotMatch(read(nodes.contents),/Late reply/);
 mixed.snapshot.items[1].progress='Local note';
 ctx.fetch=async url=>url.includes('/chat/')?{ok:false,status:403,json:async()=>({})}:response(mixed);
 await ctx.poll();
 assert.match(read(nodes.sessions),/Local note/);
 await nodes.pairs.children[0].onclick();await flush();
 assert.equal(nodes.chatPanel.hidden,true);
 assert.doesNotMatch(read(nodes.sessions)+read(nodes.roster),/Local note/);
 let clearedCosts=0;
 ctx.window.costMonitor={clear(){clearedCosts++},sync(){}};
 ctx.fetch=async()=>response({...mixed,beat:85});
 await ctx.poll();
 assert.match(nodes.signal.textContent,/Нет связи/);
 assert.equal(nodes.sessions.hidden,true);
 assert.equal(clearedCosts,0);
 ctx.fetch=async()=>{throw Error()};
 await ctx.poll();
 assert.match(nodes.signal.textContent,/Сервер недоступен/);
 assert.equal(clearedCosts,1);
 delete ctx.window.costMonitor;
 assert.match(read(nodes.context),/автоматически/);
 ctx.fetch=async()=>response(mixed);
 await ctx.poll();
 assert.equal(nodes.sessions.hidden,false);
 ctx.fetch=savedFetch;
 console.log('Mixed roles, retained direction, reset, revocation, offline and recovery passed');
 // A new chat gets its own view, even with an older chat still working.
 const fresh={source:'mac',stamp:126,session:'Fresh',actor:'',turn:'T',role:-1,target:-1,event:'UserPromptSubmit'};
 const feed={...structuredClone(mixed),now:126,beat:126,rows:[fresh,...mixed.rows]};
 ctx.fetch=async()=>response(feed);
 nodes.session.value='S';nodes.session.onchange();
 nodes.channel.value='sessions';nodes.channel.onchange();
 ctx.filterRole(5);
 await ctx.poll();
 assert.equal(nodes.session.value,'Fresh');
 assert.equal(nodes.channel.value,'');
 assert.equal(nodes.events.children.length,1);
 assert.match(read(nodes.events),/Fresh/);
 assert.deepEqual(timesByRole(),[['Product owner','≈ 00:00:00']]);
 assert.equal(nodes.sessions.hidden,true);
 assert.equal(nodes.pairs.hidden,true);
 assert.ok(nodes.roster.children.every(desk=>desk.children.length===1));
 const root={...fresh,source:'runtime',status:'active',action:'agents',workSeconds:2,tokenCount:82};
 const worker={...root,actor:'freshAgent',role:5,action:'test',workSeconds:1,tokenCount:11};
 feed.snapshot.items.push(root,worker);
 feed.now=128;
 await ctx.poll();
 assert.deepEqual(timesByRole(),[['Product owner','00:00:02'],['Reviewer','00:00:01']]);
 assert.deepEqual(totalsByRole(nodes.tokenList),[['Product owner','82'],['Reviewer','11']]);
 assert.equal(nodes.sessions.children.length,3);
 nodes.session.value='S';nodes.session.onchange();
 root.stamp=129;feed.now=129;
 feed.snapshot.items.push({...worker,session:'freshAgent',actor:'nestedAgent',role:4,stamp:129});
 await ctx.poll();
 assert.equal(nodes.session.value,'S');
 assert.match(read(nodes.workList),/00:00:32/);
 assert.doesNotMatch(read(nodes.events),/Fresh/);
 // A new root turn in an existing chat switches both panels on the first poll.
 nodes.channel.value='report';nodes.channel.onchange();
 Object.assign(root,{turn:'next',stamp:129.5,workSeconds:3,tokenCount:91});
 feed.now=129.5;
 await ctx.poll();
 assert.equal(nodes.session.value,'Fresh');
 assert.equal(nodes.channel.value,'');
 assert.deepEqual(timesByRole()[0],['Product owner','00:00:03']);
 assert.deepEqual(totalsByRole(nodes.tokenList)[0],['Product owner','91']);
 // The matching hook can arrive later. Do not select the same turn twice.
 nodes.session.value='S';nodes.session.onchange();
 feed.rows.unshift({...fresh,turn:'next',stamp:129.5});
 await ctx.poll();
 assert.equal(nodes.session.value,'S');
 const second={...root,session:'Second',stamp:130,workSeconds:0};
 feed.now=130;feed.snapshot.items.push(second);
 await ctx.poll();
 assert.equal(nodes.session.value,'Second');
 assert.equal(nodes.events.children.length,0);
 assert.deepEqual(timesByRole(),[['Product owner','00:00:00']]);
 ctx.fetch=async url=>response(url.includes('/replay?')?{rows:[],cursor:null}:feed);
 await nodes.replayOpen.onclick();
 Object.assign(second,{status:'idle',action:'done',workSeconds:9});
 nodes.replayExit.onclick();await flush();
 assert.equal(nodes.session.value,'');
 assert.doesNotMatch(read(nodes.sessions),/Second/);
 nodes.session.value='Second';nodes.session.onchange();
 await nodes.replayOpen.onclick();
 nodes.replayExit.onclick();await flush();
 assert.equal(nodes.session.value,'Second');
 assert.deepEqual(timesByRole(),[['Product owner','00:00:09']]);
 // An existing chat can restart while another tool is still working.
 const folded=['work','token'].map(fold=>{
   const section={dataset:{fold},open:false};
   ctx.rememberFold(section);
   return section
 });
 Object.assign(second,{tool:'opencode',source:'log',role:4,turn:'another',status:'recent',action:'command',
   stamp:132,workSeconds:9,workSince:132,tokenCount:107});
 feed.now=133;
 nodes.clearFilters.onclick();
 await ctx.poll();
 assert.equal(nodes.session.value,'Second');
 assert.deepEqual(timesByRole(),[['Developer','≈ 00:00:10']]);
 assert.deepEqual(totalsByRole(nodes.tokenList),[['Developer','107']]);
 assert.ok(folded.every(section=>section.open));
 await ctx.poll();
 assert.equal(nodes.session.value,'Second');
 folded[0].open=false;folded[0].ontoggle();
 nodes.clearFilters.onclick();
 await ctx.poll();
 assert.equal(nodes.session.value,'');
 assert.equal(folded[0].open,false);
 // A prompt without a turn ID still gets a stable identity from the feed.
 feed.rows.unshift({...fresh,turn:'',seq:50,stamp:134});
 feed.now=134;
 await ctx.poll();
 assert.equal(nodes.session.value,'Fresh');
 assert.ok(folded[0].open);
 nodes.session.value='Second';nodes.session.onchange();
 feed.rows.unshift({...fresh,turn:'past',seq:51,stamp:131});
 await ctx.poll();
 assert.equal(nodes.session.value,'Second');
 nodes.clearFilters.onclick();ctx.fetch=savedFetch;
 console.log('Fresh chat clocks, roster, event scope and manual history passed');
 let lateFeed,lateDay,signal;
 ctx.fetch=()=>new Promise(resolve=>lateFeed=resolve);
 const oldPoll=ctx.poll();
 nodes.channel.value='mac';nodes.session.value='S';
 ctx.fetch=async url=>url.includes('cursor=')?response({rows:[{...event,event:'SubagentStop',seq:2}],cursor:null}):
  response({rows:[{...event,seq:1}],cursor:'more',partial:true});
 await nodes.replayOpen.onclick();
 lateFeed(response(mixed));await oldPoll;
 assert.equal(nodes.signal.textContent,'Повтор');
 assert.equal(nodes.replayEvents.children.length,2);
 assert.equal(nodes.replayEvents.children[0].ariaCurrent,'step');
 assert.equal(nodes.replayPartial.hidden,false);
 assert.equal(nodes.replayRail.hidden,false);
 assert.equal(vm.runInContext('data===null&&!replay.running',ctx),true);
 nodes.replayNext.onclick();
 assert.equal(nodes.replayEvents.children[1].ariaCurrent,'step');
 nodes.replayRange.value='0';nodes.replayRange.oninput();
 assert.equal(nodes.replayEvents.children[0].ariaCurrent,'step');
 assert.equal(nodes.replayHeading.textContent,'Итоги за '+nodes.replayDate.options[0].textContent);
 assert.match(read(nodes.replayTotals),/Возвраты на исправление по задачам/);
 nodes.language.onclick();assert.equal(nodes.signal.textContent,'Replay');
 assert.equal(nodes.replayHeading.textContent,'Summary for '+nodes.replayDate.options[0].textContent);
 assert.match(read(nodes.replayTotals),/Only direct returns from Reviewer to Developer count here/);
 nodes.replayDate.value='1';await nodes.replayDate.onchange();
 assert.equal(nodes.replayHeading.textContent,'Summary for '+nodes.replayDate.options[1].textContent);
 assert.equal(nodes.replayEvents.children.length,2);
 nodes.language.onclick();
 ctx.fetch=async url=>{if(url.includes('cursor='))throw Error();return response({rows:[event],cursor:'more'})};
 await nodes.replayDate.onchange();
 assert.equal(nodes.replayRetry.hidden,false);
 assert.equal(nodes.replayRail.hidden,true);
 assert.equal(nodes.replayTotals.children.length,0);
 ctx.fetch=async()=>response({rows:[],cursor:null});
 await nodes.replayRetry.onclick();assert.match(nodes.replayStatus.textContent,/нет сохранённых/);
 ctx.fetch=savedFetch;
 nodes.replayExit.onclick();await flush();
 assert.equal(nodes.channel.value,'mac');assert.equal(nodes.session.value,'S');
 ctx.fetch=(url,options)=>url.includes('/replay?')?new Promise(resolve=>{lateDay=resolve;signal=options.signal}):savedFetch(url);
 const stale=nodes.replayOpen.onclick();
 ctx.choose('two');await flush();
 assert.equal(signal.aborted,true);
 lateDay(response({rows:[event],cursor:null}));await stale;
 assert.equal(nodes.replayConsole.hidden,true);
 assert.equal(nodes.title.textContent,'Inventory');
 ctx.fetch=savedFetch;ctx.choose('one');await flush();
 console.log('Replay pagination, retries, filter restoration and stale feed/day isolation passed');
 nodes.demo.onclick();assert.equal(nodes.sessions.hidden,true);assert.match(nodes.signal.textContent,/Симуляция/);
 ctx.openAgent({i:0,label:'Orchestrator',note:{text:'Игровой сценарий'}});
 assert.match(nodes.contents.children[4].children[0].textContent,/Симуляция/);
 assert.equal(nodes.contents.children[4].children[1].children[0].textContent,'+0 с');
 nodes.close.onclick();
 await nodes.pairs.children[0].onclick();
 assert.match(read(nodes.chatBody),/Уточни, как искать товар/);
 nodes.language.onclick();
 assert.match(read(nodes.chatBody),/How should product search work/);
 nodes.closeChat.onclick();nodes.language.onclick();
 for(let i=0;i<4;i++)nodes.next.onclick();
 await nodes.pairs.children[0].onclick();
 assert.match(read(nodes.chatBody),/Нора/);
 assert.equal(nodes.chatBody.children[2].children.length,4);
 nodes.language.onclick();assert.match(read(nodes.chatBody),/Nora.*capital/);
 nodes.language.onclick();
 for(let i=4;i<12;i++)nodes.next.onclick();
 assert.equal(nodes.chatPanel.hidden,true);
 assertCleared();
 nodes.prev.onclick();
 assert.ok(nodes.workList.children.length&&nodes.roster.children.length&&nodes.events.children.length);
 nodes.demo.onclick();await flush();
 await nodes.tabs.children[1].onclick();await flush();
 assert.equal(nodes.title.textContent,'Inventory');assert.equal(nodes.events.children.length,0);
 assert.match(nodes.signal.textContent,/Папка не выбрана/);
 assert.equal(nodes.sessions.hidden,true);
 await nodes.manage.onclick();
 assert.match(nodes.contents.children[0].textContent,/Компьютер уже подключён/);
 assert.equal(nodes.contents.children[2].textContent,'Связать папку');
 nodes.close.onclick();
 await nodes.add.onclick();assert.equal(nodes.modal.open,true);nodes.close.onclick();
 vm.runInContext("account.projects=[];choose('')",ctx);
 assert.equal(nodes.title.textContent,'Ваш офис');
 assert.equal(nodes.manage.hidden,true);
 await nodes.add.onclick();
 const choices=nodes.contents.children[0].children;
 choices[1].value='L';choices[1].onchange();
 assert.equal(choices[3].value,'catalog');
 let connected;
 ctx.fetch=async (url,options)=>{
   if(url!=='/api/local/projects')return savedFetch(url,options);
   connected=JSON.parse(options.body);
   return {ok:true,status:200,json:async()=>({id:'two'})}
 };
 await choices[4].onclick();await flush();
 assert.deepEqual(connected,{folder:'L',name:'catalog'});
 ctx.fetch=savedFetch;
 const saved=new Map();let reloads=0;
 ctx.sessionStorage={setItem:(k,v)=>saved.set(k,v),getItem:k=>saved.get(k),removeItem:k=>saved.delete(k)};
 ctx.location.reload=()=>{reloads++};
 nodes.session.value='S';nodes.channel.value='sessions';
 ctx.checkBuild('first');ctx.checkBuild('first');assert.equal(reloads,0);
 nodes.modal.showModal();ctx.checkBuild('second');assert.equal(reloads,0);
 nodes.modal.close();ctx.checkBuild('second');ctx.checkBuild('second');
 assert.equal(reloads,1);
 const opts=JSON.parse(saved.get('ao-reload-owner'));
 assert.equal(opts.projectId,'two');assert.equal(opts.channel,'sessions');assert.equal(opts.session,'S');
 await ctx.init();await flush();
 assert.equal(nodes.title.textContent,'Inventory');assert.equal(nodes.channel.value,'sessions');
 assert.equal(saved.size,0);
 const paintRoom=ctx.paint;
 let queued=null,now=100,lightLevel,lightTheme,cat;
 ctx.performance={now:()=>now};ctx.matchMedia=()=>({matches:false});
 ctx.requestAnimationFrame=cb=>{queued=cb;return 1};ctx.cancelAnimationFrame=()=>{queued=null};
 ctx.paint=(...args)=>{cat=args[9];lightLevel=cat.darkness;lightTheme=cat.lightTheme;return []};
 vm.runInContext("bg.naturalWidth=photo.naturalWidth=1;bg.complete=photo.complete=true",ctx);
 const switchLight=off=>ctx.scene(new Set(),'alone',0,false,[],{notes:[],arrows:[],lightsOff:off});
 const tick=ms=>{const f=queued;queued=null;now+=ms;f(now)};
 switchLight(true);assert.equal(lightLevel,0);
 tick(500);assert.ok(lightLevel>0&&lightLevel<1);
 tick(500);assert.equal(lightLevel,1);assert.equal(typeof queued,'function');
 const midJump=cat.catSleep;
 assert.ok(midJump>0&&midJump<1);
 switchLight(false);assert.equal(cat.catSleep,midJump);
 tick(410);assert.equal(lightLevel,0);assert.equal(typeof queued,'function');
 assert.ok(cat.catSleep<midJump);
 tick(500);assert.equal(cat.catSleep,0);
 ctx.matchMedia=()=>({matches:true});switchLight(true);
 assert.equal(lightLevel,1);assert.equal(cat.catSleep,1);assert.equal(queued,null);
 // A paused floor reflects a theme change without restarting the motion loop.
 assert.equal(lightTheme,false);
 nodes.theme.onclick();
 assert.equal(lightTheme,true);assert.equal(lightLevel,1);assert.equal(queued,null);
 nodes.theme.onclick();
 assert.equal(lightTheme,false);assert.equal(queued,null);
 let drawn;
 ctx.paint=(...args)=>{drawn={desks:args[3],...args[9]};return []};
 const agent={id:'Q',i:6,nickname:'Nora',text:'Testing'};
 const showBreak=(idle,stamp)=>ctx.scene(new Set(idle?[]:[6]),'alone',0,false,[],{
  notes:Array.from({length:8},(_,i)=>!idle&&i===6?[agent]:[]),
  arrows:[],away:idle?[{...agent,stamp}]:[]
 });
 showBreak(true,1);
 assert.equal(drawn.away[0].elapsed,drawn.away[0].route.end);
 assert.equal(queued,null);
 ctx.matchMedia=()=>({matches:false});
 showBreak(false);
 assert.equal(drawn.desks.size,0);
 assert.ok(drawn.away[0].returning);
 assert.equal(nodes.room.width,2020);
 tick(1000);
 const position=drawn.away[0].elapsed;
 assert.ok(position>0&&position<drawn.away[0].route.end);
 showBreak(true,2);
 assert.equal(drawn.away[0].elapsed,position);
 tick(200);showBreak(true,3);
 assert.ok(drawn.away[0].elapsed>position);
 showBreak(false);tick(5000);
 assert.equal(nodes.room.width,1536);
 assert.equal(drawn.away.length,0);
 assert.ok(drawn.desks.has(6));
 assert.equal(drawn.notes[6][0].id,'Q');
 console.log('Stable kitchen seat, mid-walk reversal and desk arrival passed');
 ctx.paint=(...args)=>{drawn={which:args[4],progress:args[5],...args[9]};return []};
 vm.runInContext(`data={now:102,beat:101,paired:true,rows:[],snapshot:{logs:true,items:[
   {role:-1,session:'S',actor:'',stamp:101,status:'recent',source:'log',action:'delegate'},
   {role:6,session:'S',actor:'Q',stamp:101,status:'recent',source:'log',action:'test'}
 ],links:[{sender:'S',receiver:'Q',stamp:101,kind:'delegate'}]}};render()`,ctx);
 assert.equal(drawn.which,'explicit');
 assert.equal(drawn.progress,0);
 const seated=drawn.guests;
 assert.deepEqual(Array.from(seated,g=>g.id),['S','Q']);
 tick(1800);assert.equal(drawn.progress,1);
 vm.runInContext(`data.snapshot.links.unshift({sender:'Q',receiver:'S',stamp:102,kind:'send'});render()`,ctx);
 assert.deepEqual(drawn.guests,seated);assert.equal(drawn.progress,1);
 vm.runInContext(`data.snapshot.items.push({...data.snapshot.items[1],role:4,actor:'D'});
   data.snapshot.links.unshift({sender:'D',receiver:'Q',stamp:102,kind:'send'});render()`,ctx);
 assert.equal(drawn.guests.length,3);
 assert.equal(drawn.arrived.D,0);
 for(const guest of seated){
  assert.deepEqual(drawn.guests.find(g=>g.id===guest.id),guest);
  assert.equal(drawn.arrived[guest.id],1)
 }
 tick(875);
 vm.runInContext(`data.snapshot.items.push({...data.snapshot.items[1],role:5,actor:'R'});
   data.snapshot.links.unshift({sender:'R',receiver:'D',stamp:102,kind:'send'});render()`,ctx);
 assert.equal(new Set(drawn.guests.map(g=>g.place)).size,4);
 assert.equal(drawn.arrived.D,.5);assert.equal(drawn.arrived.R,0);
 tick(1800);
 assert.ok(drawn.guests.every(g=>drawn.arrived[g.id]===1));
 vm.runInContext("data.snapshot.items.splice(2);data.snapshot.links.splice(0,2);render()",ctx);
 assert.deepEqual(drawn.guests,seated);
 assert.equal(drawn.arrived.S,1);assert.equal(drawn.arrived.Q,1);
 console.log('Joining and leaving a group preserves chairs and walks already in progress');
 vm.runInContext("data.now=114;render()",ctx);
 assert.equal(drawn.which,'alone');assert.equal(drawn.guests,null);
 console.log('Live dashboard seats the same pair across replies until the transfer expires');
 const gradient={addColorStop(){}};
 const canvasContext=new Proxy({
   measureText:s=>({width:s.length*10}),
   createLinearGradient:()=>gradient,createRadialGradient:()=>gradient
 },{get:(obj,key)=>obj[key]??(()=>{})});
 ctx.paint=(...args)=>{
  const marks=paintRoom(canvasContext,...args.slice(1));
  drawn={...args[9],hits:marks.hits,cat:marks.cat};
  return marks
 };
 vm.runInContext("Object.assign(data.snapshot.items[1],{status:'idle',action:'done',stamp:114});render()",ctx);
 tick(5000);
 assert.equal(drawn.away.length,1);
 assert.equal(nodes.room.width,2020);
 vm.runInContext("Object.assign(data.snapshot.items[0],{status:'idle',action:'done',stamp:114});render()",ctx);
 assert.equal(drawn.away.length,0);
 assert.equal(drawn.notes.flat().length,0);
 assert.equal(drawn.departures.length,2);
 assert.equal(drawn.hits.length,2);
 assert.equal(nodes.room.width,2020);
 const [first,last]=drawn.departures.map(a=>a.until);
 assert.ok(last-first>=260);
 tick(900);
 assert.ok(drawn.hits.every(h=>h.exiting));
 assert.equal(drawn.darkness,0);
 assert.equal(drawn.catSleep,0);
 ctx.innerWidth++;
 ctx.render();
 assert.equal(drawn.departures[0].until,first);
 tick(first-now-190);
 assert.equal(drawn.door,1);
 assert.ok(drawn.hits.some(h=>h.x===768&&h.y>=963));
 tick(last-now+50);
 assert.equal(drawn.hits.length,0);
 assert.equal(drawn.darkness,0);
 tick(1400);
 assert.equal(drawn.door,0);
 assert.equal(drawn.darkness,1);
 tick(100);assert.equal(drawn.darkness,1);
 tick(1500);assert.equal(drawn.catSleep,1);
 const parked=drawn.catClock;
 tick(3000);assert.equal(drawn.catClock,parked);
 assert.equal(typeof queued,'function');
 assert.equal(nodes.room.width,1536);
 assert.doesNotMatch(nodes.active.textContent,/Перерыв|On break/);
 const clickCat=()=>{
  const {x,y,lift}=drawn.cat;
  const point={clientX:(x+drawn.west)*768/nodes.room.width,clientY:(y-lift)/2};
  nodes.room.onpointermove(point);
  assert.equal(nodes.room.style.cursor,'pointer');
  nodes.room.onclick(point);
  assert.ok(nodes.modal.open);
  assert.equal(vm.runInContext('openedAgent',ctx),null);
  const text=read(nodes.contents);
  assert.doesNotMatch(text,/Токены|Время работы|Tokens|Work time/);
  nodes.close.onclick();
  return text
 };
 assert.match(clickCat(),/История операций.*Мурлыкнул во сне.*Обоссал сумку человека/);
 console.log('Team walks out once, the doors close and the lights go off');
 const showDevelopers=(ids,away=[])=>{
  const notes=Array.from({length:8},()=>[]);
  notes[4]=ids.map(id=>({id,nickname:id,text:'Testing'}));
  ctx.scene(new Set([4]),'alone',0,false,[],{notes,arrows:[],away})
 };
 const locate=id=>drawn.hits.find(h=>h.note.id===id);
 showDevelopers(['D1']);tick(500);
 assert.ok(drawn.catReturning&&drawn.catSleep>0&&drawn.catSleep<1);
 tick(900);assert.equal(drawn.catSleep,0);
 tick(200);assert.ok(drawn.catClock>parked);
 assert.equal(locate('D1').x,280);
 showDevelopers(['D1','D2']);
 assert.equal(nodes.room.width,2016);
 assert.equal(drawn.wing.size,2);
 tick(700);
 const walkingX=locate('D1').x;
 assert.ok(walkingX>280&&walkingX<=465);
 showDevelopers(['D2','D1']);
 assert.equal(locate('D1').x,walkingX);
 tick(4000);
 const westDesk=locate('D1');
 assert.ok(westDesk.x<0&&locate('D2').x<0);
 assert.notEqual(westDesk.y,locate('D2').y);
 const [cx,cy]=westDesk.cap;
 const [mx,my]=ctx.canvasHit({clientX:(cx+480)*768/2016,clientY:cy/2});
 assert.equal(ctx.agentAt(mx,my).note.id,'D1');
 assert.match(clickCat(),/Мурлыкнул .*Походил по клавиатуре/);
 showDevelopers(['D1'],[{id:'D2',i:4,nickname:'D2'}]);
 assert.equal(nodes.room.width,2500);
 assert.equal(locate('D1').x,westDesk.x);
 tick(6000);
 assert.equal(nodes.room.width,2020);
 assert.equal(locate('D1').x,280);assert.ok(locate('D2').x>1536);
 showDevelopers(['D1','D2']);tick(6000);
 assert.ok(locate('D2').x<0);
 assert.equal(nodes.room.width,2016);
 showDevelopers(['D2']);tick(4000);
 assert.equal(nodes.room.width,1536);
 assert.equal(locate('D2').x,280);
 ctx.matchMedia=()=>({matches:true});
 showDevelopers(['D2','D3']);
 assert.ok(locate('D2').x<0&&locate('D3').x<0);
 showDevelopers(['D3']);
 assert.equal(nodes.room.width,1536);assert.equal(queued,null);
 console.log('Temporary west office, stable desks, pointer targeting, kitchen and return passed');
 nodes.language.onclick();
 nodes.demo.onclick();
 assert.match(clickCat(),/Operation history.*Purred.*Walked across the keyboard/);
 assert.equal(vm.runInContext('playing',ctx),false);
 nodes.demo.onclick();await flush();
 nodes.language.onclick();
 console.log('Cat history follows the sleeping and walking cat and pauses Simulation');
 {
  const loop={level:'yellow',kind:'tool',attempts:3,sameErrorCount:0,durationSeconds:40,startedAt:960,lastAt:1000,tokens:0};
  const item={role:4,session:'T',actor:'D',source:'log',status:'recent',action:'result',stamp:1000,loop};
  const feed={paired:true,detailMode:'local',rows:[],beat:1001,now:1001,snapshot:{items:[item],logs:true}};
  ctx.fetch=async url=>response(url.includes('/operations/')?{rows:[]}:feed);
  ctx.choose('one');await flush();await flush();
  const warning=()=>locate('D')?.warning;
  clearedCosts=0;
  ctx.window.costMonitor={clear(){clearedCosts++},sync(){}};
  assert.ok(warning());
  const person=ctx.agentAt(...warning());
  assert.equal(person.note.id,'D');
  ctx.openAgent(person);await flush();
  assert.ok(nodes.modal.open);
  feed.now=1042;
  await ctx.poll();
  assert.ok(!warning()&&!nodes.modal.open);
  feed.beat=1042;
  await ctx.poll();
  assert.ok(!warning());
  item.stamp=loop.lastAt=feed.now=1043;
  await ctx.poll();
  assert.ok(warning());
  item.action='approval';await ctx.poll();
  assert.ok(!warning());
  item.action='result';await ctx.poll();
  assert.ok(!warning());
  item.stamp=loop.lastAt=feed.now=1045;
  await ctx.poll();assert.ok(warning());
  // A stalled poll expires live details without clearing the cost history.
  vm.runInContext('clockUpdated=Date.now()-41000',ctx);
  listeners.heartbeat();
  assert.ok(!warning());
  assert.equal(clearedCosts,0);
  feed.now=feed.beat=1087;
  await ctx.poll();assert.ok(!warning());
  item.stamp=loop.lastAt=feed.now=1088;
  await ctx.poll();assert.ok(warning());
  feed.now=feed.beat=item.stamp=1300;
  await ctx.poll();assert.ok(!warning());
  loop.lastAt=1300;feed.detailMode='disabled';
  await ctx.poll();assert.ok(!warning());
  assert.equal(vm.runInContext('data.snapshot.items[0].loop',ctx),undefined);
  assert.equal(clearedCosts,1);
  delete ctx.window.costMonitor;
  console.log('Loop warning follows exact participant, pause, reconnect and access boundaries')
 }
 console.log('Dashboard, task details and automatic reload passed')
})().catch(err=>{console.error(err);process.exitCode=1});
