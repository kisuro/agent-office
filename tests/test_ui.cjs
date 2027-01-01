const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const ui=fs.readFileSync(__dirname+'/../web/app.js','utf8');
const env=vm.createContext({localStorage:{getItem:()=> 'ru'}});
vm.runInContext(ui.split('// UI')[0],env);
const start={source:'mac',stamp:100,role:5,actor:'R',session:'S',event:'SubagentStart',turn:'T'};
const qa={...start,role:6,actor:'Q'};
const reduce=(rows,now=102,online=true)=>env.derive(rows,now,online);
assert.equal(reduce([qa,start]).parallel,true);
assert.equal(reduce([{...qa,turn:'T2'},start]).parallel,false);
assert.equal(reduce([{...qa,session:'2'},start]).parallel,false);
assert.equal(reduce([{...qa,event:'SubagentStop'},qa,start]).visible.size,1);
assert.equal(reduce([{...qa,event:'Interrupt'},qa,start]).visible.size,0);
assert.equal(reduce([qa,start],1100).visible.size,0);
assert.equal(reduce([qa,start],110,false).visible.size,0);
assert.equal(reduce([{...qa,event:'SubagentStop'},qa,{...qa,actor:'Q2'}]).counts[6],1);
assert.equal(reduce([{...start,role:-1,event:'UserPromptSubmit',pipeline:1}]).visible.size,0);
assert.equal(reduce([{...start,source:'stream',event:'turn.started'}]).visible.size,0);
const e={...start,source:'report',event:'fix',target:4};
const previousTZ=process.env.TZ;
try{
 process.env.TZ='America/New_York';
 for(const [date,hours] of [['2025-03-09',23],['2025-11-02',25]]){
  const days=env.replayDays(Date.parse(date+'T12:00:00')/1000);
  assert.equal(days[0].end-days[0].start,hours*3600);
  assert.equal(days[1].end,days[0].start)
 }
}finally{if(previousTZ===undefined)delete process.env.TZ;else process.env.TZ=previousTZ}
const replayRows=[start,{...start,session:'other'},{...start,event:'SubagentStop'},{...start,event:'SessionEnd',session:'other'}];
const replayAt=i=>env.replayBoard(replayRows,i,100);
assert.equal(replayAt(3).active.length,0);
assert.equal(replayAt(2).active[0].session,'other');
assert.equal(new Set(replayAt(1).overlay.notes[5].map(n=>n.id)).size,2);
assert.equal(replayAt(0).active.length,1);
const nestedReplay=env.replayBoard([{...start,role:4,actor:'D'},{...start,session:'D'}],1,100);
assert.equal(nestedReplay.overlay.arrows.length,1);
const delegated=nestedReplay.overlay.arrows[0];
assert.equal(delegated.kind,'delegate');
assert.equal(delegated.sender,nestedReplay.overlay.notes[4][0].id);
assert.equal(delegated.receiver,nestedReplay.overlay.notes[5][0].id);
assert.equal(env.replayBoard(replayRows,1,1000).active.length,0);
assert.equal(env.replayAdvance(replayRows,0,100,.1,1,true).index,1);
for(const speed of [1,5,20])assert.equal(env.replayAdvance([start,{stamp:160}],0,100,1,speed,true).clock,100+speed);
assert.equal(env.replayAdvance([start,{stamp:161}],0,100,1,1,true).skipped,61);
assert.equal(env.replayAdvance([start,{stamp:161}],0,100,1,1,false).clock,101);
const reviewFix={...e,ticket:'A-1'};
const total=env.replayTotals([reviewFix,reviewFix,{...reviewFix,role:6,ticket:'B-1'},{...reviewFix,role:4},
 {...reviewFix,event:'handoff'},{...reviewFix,event:'fail'},{source:'stream',event:'turn.failed'},{source:'stream',event:'error'}]);
assert.equal(total.failures,3);assert.equal(total.transfers,4);
assert.equal(total.fixes.get('A-1'),2);assert.equal(total.fixes.get('B-1'),0);
assert.equal(env.replayBoard([reviewFix],0,111).overlay.arrows.length,1);
assert.equal(env.replayBoard([reviewFix],0,112).overlay.arrows.length,0);
console.log('Replay dates, ties, backwards seeks, expiry, speed, gaps and report totals passed');
assert.equal(reduce([e]).visible.size,2);
assert.equal(reduce([e],113).visible.size,0);
assert.equal(reduce([e],103,false).visible.size,0);
const note={...e,role:0,event:'start',target:-1,ticket:'X-1'};
assert.equal(reduce([note]).reported.has(0),true);
assert.equal(reduce([{...note,event:'done'},note]).visible.has(0),false);
console.log('UI state checks passed');
const main={session:'S',actor:'',role:-1,stamp:100,source:'log',status:'recent'};
const qaLive={...main,actor:'Q',role:6,turn:'T'};
const reviewLive={...qaLive,actor:'R',role:5};
const view=(items,rows=[],online=true,now=102)=>env.derive(rows,now,online,items);
const work=(items,rows=[],online=true,now=102)=>env.workTimes(view(items,rows,online,now),rows,now,online);
const timed={...qaLive,workSeconds:65,workSince:100};
assert.equal(work([timed],[qa])[0].seconds,67);
assert.equal(work([timed],[qa]).length,1);
assert.equal(work([timed],[],false)[0].seconds,65);
assert.equal(work([timed],[],true,301)[0].seconds,65);
assert.equal(work([{...timed,status:'approval',source:'runtime'}])[0].seconds,65);
assert.equal(work([qaLive])[0].seconds,null);
assert.equal(work([timed,{...timed,actor:'another'}]).length,2);
const stopped={...qa,stamp:125,event:'SubagentStop'};
const resumed={...qa,stamp:140,turn:'T2'};
const periods=[{...resumed,event:'Interrupt',stamp:150},resumed,stopped,qa];
assert.equal(work([],periods,false,160)[0].seconds,35);
assert.equal(work([],periods.slice(1),true,145)[0].seconds,30);
assert.equal(work([],periods.slice(1),false,145)[0].seconds,25);
assert.equal(work([],[{...qa,session:'other'},qa]).length,2);
assert.equal(work([],[qa],true,2000)[0].seconds,null);
assert.equal(env.workDuration(3693.9),'01:01:33');
assert.equal(env.workDuration(null),'—');
assert.equal(env.demoTimes(4).length,11);
assert.equal(env.demoTimes(4).find(e=>e.role===7).seconds,0);
console.log('Per-agent work time, waits, missing starts, stale data and hooks passed');
assert.equal(view([main]).main,true);
assert.equal(view([main]).visible.has(0),false);
assert.equal(view([qaLive,reviewLive],[qa,start]).parallel,true);
assert.equal(view([qaLive],[qa]).counts[6],1);
assert.equal(view([{...qaLive,status:'idle'}],[qa]).visible.size,0);
assert.equal(view([qaLive],[{...qa,stamp:101,event:'SubagentStop'}]).visible.size,0);
const stopTurn={...qa,actor:'',event:'Stop',stamp:101};
assert.equal(view([qaLive],[{...stopTurn,turn:'other'}]).current.length,1);
assert.equal(view([qaLive],[{...stopTurn,session:'other'}]).current.length,1);
assert.equal(view([qaLive],[{...stopTurn,turn:''}]).current.length,0);
assert.equal(view([qaLive],[{...stopTurn,stamp:99}]).current.length,1);
assert.equal(view([{...qaLive,role:-1}],[qa,{...qa,role:4}]).current[0].role,6);
assert.equal(reduce([{...e,ticket:'new'},{...e,ticket:'old'}]).overlay.arrows[0].ticket,'new');
assert.equal(view([qaLive],[],false).visible.size,0);
assert.equal(view([qaLive],[],true,290).visible.size,0);
assert.equal(view([{...qaLive,status:'approval',source:'runtime'}],[],true,290).visible.size,1);
console.log('Live sessions passed')
const waiting={...main,action:'agents',waiting_for:['Q']};
const link={sender:'S',receiver:'Q',stamp:100,kind:'send'};
const linked=env.derive([],102,true,[waiting,qaLive],[link,{...link,sender:'Q',receiver:'S'}]);
assert.equal(linked.overlay.arrows.length,2);
assert.equal(linked.overlay.notes[0][0].text,'Ждёт ответа · '+env.nickname(qaLive)+' (QA)');
assert.equal(linked.overlay.notes[0][0].waiting,true);
assert.equal(view([qaLive,reviewLive]).overlay.arrows.length,0);
assert.equal(env.derive([],113,true,[waiting,qaLive],[link]).overlay.arrows.length,0);
assert.equal(env.derive([],102,false,[waiting,qaLive],[link]).overlay.arrows.length,0);
assert.equal(env.derive([],102,true,[qaLive],[link]).overlay.arrows.length,0);
assert.equal(view([{...qaLive,status:'approval',source:'runtime'}]).overlay.notes[6][0].text,'Ждёт разрешения');
assert.equal(view([{...qaLive,step:'Проверить список',ticket:'DEMO-2'}]).overlay.notes[6][0].text,'DEMO-2 · Проверить список');
assert.equal(view([qaLive,{...qaLive,actor:'Q2',action:'input'}]).overlay.notes[6].length,2);
const waitReport={...note,event:'waiting',target:6};
assert.equal(reduce([waitReport]).meeting,null);
assert.equal(reduce([waitReport]).visible.has(0),true);
assert.equal(reduce([waitReport]).overlay.notes[0][0].text,'X-1 · Ждёт QA');
assert.equal(reduce([waitReport]).overlay.arrows.length,0);
assert.equal(reduce([e]).overlay.arrows[0].b,4);
console.log('Agent conversations, tasks and waits passed');
const devs=['D','B','A','C'].map(actor=>({...qaLive,role:4,actor}));
const transfer=(sender,receiver)=>({sender,receiver,stamp:101,kind:'send'});
const group=env.derive([],102,true,[...devs,main],[transfer('A','D'),transfer('B','D'),transfer('D','A')]);
assert.equal(group.counts[4],4);
assert.deepEqual(Array.from(group.overlay.notes[4],n=>n.id),['A','B','C','D']);
assert.equal(group.overlay.arrows.length,3);
assert.equal(group.overlay.arrows[0].receiver,'D');
assert.deepEqual(Array.from(view(devs.slice().reverse()).overlay.notes[4],n=>n.id),['A','B','C','D']);
const finish=e=>({...e,status:'idle',action:'done'});
const meeting=(items,links,now=102,online=true)=>env.derive([],now,online,items,links).meeting;
for(const kind of ['send','delegate','reply']){
 const live=meeting([main,qaLive],[{...link,kind}]);
 assert.deepEqual(Array.from(live.participants,p=>p.id),['S','Q']);
 assert.deepEqual(meeting([qaLive,main],[{...link,kind,sender:'Q',receiver:'S'}]).participants,live.participants)
}
assert.equal(env.derive([qa],102,true,[main]).meeting.edge.kind,'delegate');
assert.equal(reduce([e]).meeting.edge.kind,'fix');
assert.equal(linked.meeting,null);
assert.equal(meeting([main,qaLive],[]),null);
assert.equal(meeting([main,qaLive],[link],112),null);
assert.equal(meeting([main,qaLive],[link],102,false),null);
assert.equal(meeting([main,finish(qaLive)],[link]),null);
assert.equal(meeting([main,qaLive],[transfer('S','missing')]),null);
assert.equal(meeting([main,qaLive],[transfer('Q','Q')]),null);
const attendees=m=>Array.from(m.participants,p=>p.id);
assert.deepEqual(attendees(group.meeting),['A','B','D']);
const latestPair=meeting([...devs,main],[link,transfer('A','D'),{...transfer('B','C'),stamp:102}]);
assert.deepEqual(attendees(latestPair),['B','C']);
// A bridge can be older than the two exchanges it connects.
const chain=[transfer('A','B'),transfer('D','C'),{...transfer('C','B'),stamp:100}];
assert.deepEqual(attendees(meeting(devs,chain)),['A','B','C','D']);
assert.deepEqual(attendees(meeting(devs,chain,112)),['A','B']);
const fanOut=['D','A','B','C'].map((id,j)=>({...transfer('S',id),kind:'delegate',stamp:101-j}));
assert.deepEqual(attendees(meeting([main,...devs],fanOut)),['S','A','B','D']);
assert.deepEqual(attendees(meeting([main,finish(devs[0]),...devs.slice(1)],fanOut)),['S','A','B','C']);
const reportA={...e,ticket:'X',stamp:101},reportB={...e,role:4,target:6,ticket:'X'};
assert.deepEqual(attendees(reduce([reportA,reportB]).meeting),['X:4','X:5','X:6']);
assert.deepEqual(attendees(reduce([reportA,{...reportB,ticket:'Y'}]).meeting),['X:4','X:5']);
console.log('Live meetings, participant identity, reports, waits and expiry passed');
assert.equal(view([finish(main)]).overlay.away.length,0);
assert.equal(view([finish(main)],[],false).overlay.away.length,0);
assert.equal(view([finish(main)],[],true,160).overlay.away.length,0);
assert.equal(view([{...main,status:'idle',action:'unknown'}]).overlay.away.length,0);
assert.equal(view([{...qaLive,status:'uncertain'}]).overlay.away.length,0);
const done=view([finish(devs[0]),...devs.slice(1)]);
assert.equal(done.overlay.notes[4].length,3);
assert.equal(done.overlay.away[0].id,'D');
assert.equal(view([main,finish(qaLive)],[{...qa,event:'SubagentStop'}]).overlay.away.length,1);
assert.equal(view([finish(main),finish(qaLive)],[{...qa,event:'SubagentStop'}]).overlay.away.length,0);
assert.equal(view(devs.map(finish)).overlay.away.length,0);
assert.equal(view([{...qaLive,status:'active',source:'runtime'}],[{...qa,event:'SubagentStop'}]).overlay.away.length,0);
assert.equal(view([{...main,action:'agents',waiting_for:['Q']},qaLive]).overlay.notes[0][0].text,'Ждёт ответа · '+env.nickname(qaLive)+' (QA)');
assert.equal(env.demoOverlay(3).notes[4].length,4);
console.log('Concurrent role identities and break states passed');
const running={...main,source:'runtime',status:'active',turn:'T',stamp:1500};
const team=Array.from({length:15},(_,j)=>finish({...qaLive,actor:'agent'+j}));
const onBreak=(items,rows=[])=>view(items,rows,true,1501).overlay.away.map(n=>n.id);
assert.equal(onBreak([running,...team]).length,team.length);
assert.equal(onBreak([running,{...qaLive,status:'idle',action:'unknown'}])[0],'Q');
assert.equal(onBreak([running,{...qaLive,status:'uncertain'}]).length,0);
assert.equal(onBreak([running,{...finish(qaLive),turn:'old'}]).length,0);
assert.equal(onBreak([running,{...finish(qaLive),session:'other'}]).length,0);
assert.equal(onBreak([finish(main),...team]).length,0);
assert.equal(onBreak([running,{...qaLive,stamp:1500}],[{...qa,event:'SubagentStop'}]).length,0);
const prompt={...main,source:'mac',event:'UserPromptSubmit',turn:'T',stamp:90};
const stoppedQA={...qa,event:'SubagentStop'};
assert.equal(onBreak([],[stoppedQA,qa,prompt]).join(),'Q');
// No current parent or fresh participant remains. A stale hook is not a break.
assert.equal(onBreak([],[stoppedQA,qa,start]).length,0);
assert.equal(onBreak([],[{...prompt,event:'Stop',stamp:120},stoppedQA,qa,prompt]).length,0);
assert.equal(reduce([{...prompt,event:'Stop',stamp:101},stoppedQA,qa,prompt]).overlay.away.length,0);
const reportedDone={...note,role:6,event:'done'};
assert.equal(reduce([{...note,event:'done'},reportedDone]).overlay.away.length,0);
assert.equal(onBreak([],[{...note,stamp:1500},reportedDone]).join(),'X-1:6');
assert.equal(onBreak([],[{...note,stamp:1500,ticket:'X-2'},reportedDone]).length,0);
const memory=new Map();
const pollTeam=items=>env.derive([],1501,true,items,[],memory).overlay;
pollTeam([running,{...qaLive,stamp:1500}]);
assert.equal(pollTeam([running]).away.length,0);
pollTeam([running,finish(qaLive)]);
assert.equal(pollTeam([running]).away[0].id,'Q');
assert.equal(pollTeam([{...running,turn:'T2'}]).away.length,0);
assert.equal(pollTeam([finish(running)]).away.length,0);
assert.equal(memory.size,0);
const other={...running,session:'other'};
const otherAgent=finish({...other,role:6,actor:'B'});
const recentQA=finish({...qaLive,stamp:1500});
assert.equal(pollTeam([running,recentQA,other,otherAgent]).away.length,2);
assert.equal(pollTeam([finish(running),recentQA,other,otherAgent]).away.map(n=>n.id).join(),'B');
assert.equal(pollTeam([finish(running),recentQA,finish(other),otherAgent]).away.length,0);
assert.equal(memory.size,0);
const cast=new Set();
for(let k=0;k<12;k++){
 const {notes,away}=env.demoOverlay(k);
 for(const n of notes.flat())cast.add(n.id);
 const here=[...notes.flat(),...away].map(n=>n.id);
 assert.deepEqual(new Set(here),cast);
 assert.equal(here.length,cast.size)
}
assert.equal(cast.size,11);
assert.equal(env.demoOverlay(12).notes.flat().length,0);
assert.equal(env.demoOverlay(12).away.length,0);
console.log('Long breaks, task boundaries, snapshot gaps and complete simulation cast passed');
const specific={...qaLive,activity:'Тесты · list.spec.ts',step:'Проверить список',progress:'Проверяю новые фильтры'};
const tip=row=>view([row]).overlay.notes[6][0];
assert.equal(tip(specific).text,'Проверяю новые фильтры');
assert.equal(tip(specific).details.at(-1)[1],'Тесты · list.spec.ts');
assert.equal(tip({...specific,previous:true,action:'result'}).text,'Проверяю новые фильтры');
assert.equal(tip({...specific,previous:true,progress:''}).text,'Проверить список');
assert.equal(tip({...specific,status:'input'}).text,'Ждёт ответа пользователя');
const last=tip({...qaLive,activity:'Тесты · list.spec.ts',previous:true,action:'work'});
assert.equal(last.text,'Запуск тестов');
assert.equal(last.previous,true);
assert.equal(last.details[0][0],'Последнее действие');
console.log('Activity priority, retained context and wait labels passed');
const dark=(items=[],rows=[],online=true,now=102)=>env.lightsOff({now,rows,snapshot:{items,logs:true}},online,view(items,rows,online,now));
assert.equal(dark(),true);
assert.equal(dark([finish(qaLive),finish(main)]),true);
assert.equal(dark([main]),false);
assert.equal(dark([waiting]),false);
assert.equal(dark([qaLive,reviewLive]),false);
assert.equal(dark([{...main,actor:'anonymous'}]),false);
for(const status of ['approval','active','input'])assert.equal(dark([{...main,source:'runtime',status}]),false);
assert.equal(dark([],[waitReport]),false);
assert.equal(dark([],[e]),false);
assert.equal(dark([],[e],true,113),true);
assert.equal(dark([],[qa]),false);
assert.equal(dark([],[],false),false);
assert.equal(env.lightsOff({rows:[],snapshot:{logs:false,runtime:false,hooks:'missing'}},true,view([])),false);
const request={...start,actor:'',role:-1,event:'UserPromptSubmit'};
assert.equal(dark([],[request]),false);
assert.equal(dark([finish(main)],[request]),true);
assert.equal(dark([],[{...request,event:'Stop'},request]),true);
const cli={...request,source:'stream',event:'turn.started'};
assert.equal(dark([],[cli]),false);
assert.equal(dark([],[{...cli,event:'turn.completed'},cli]),true);
assert.equal(dark([],[{...cli,event:'turn.completed'},request,cli]),false);
console.log('Idle lights, waits, handoffs, CLI, hooks and offline states passed');
const assigned={...qaLive,action:'result',assignment:'Проверить фильтры каталога'};
assert.equal(tip(assigned).text,assigned.assignment);
assert.equal(tip({...assigned,action:'tool'}).text,assigned.assignment);
assert.equal(tip({...assigned,activity:'Снимок страницы'}).text,assigned.assignment);
assert.equal(tip({...assigned,activity:'Тесты · product.spec.ts'}).text,assigned.assignment);
assert.equal(tip({...assigned,activity:'Тесты · product.spec.ts',previous:true}).text,assigned.assignment);
assert.equal(tip({...assigned,status:'input'}).text,'Ждёт ответа пользователя');
assert.equal(tip(assigned).details[0][0],'Поручение');
const leader={...main,turn:'T',step:'Проверить фильтры каталога'};
const follower={...qaLive,action:'result'};
const qaTip=parent=>view([follower,parent]).overlay.notes[6][0];
assert.equal(qaTip(leader).text,leader.step);
assert.equal(qaTip(leader).origin,'План команды');
assert.equal(qaTip({...leader,turn:'another'}).details.length,0);
assert.equal(qaTip({...leader,session:'another'}).details.length,0);
assert.equal(qaTip(finish(leader)).details.length,0);
assert.equal(view([assigned,leader]).overlay.notes[6][0].text,assigned.assignment);
console.log('Personal assignments and matching team plans passed');
const rule='гость не может менять данные без разрешения владельца';
const testRun={...qaLive,action:'test',activity:'Тесты · list.spec.ts'};
const task={...testRun,assignment:'Проверь, что '+rule};
assert.equal(tip(task).text,'Проверяю, что '+rule);
assert.equal(tip(task).origin,'Поручение');
assert.equal(tip(task).details[0][1],task.assignment);
assert.equal(tip(task).details[1][1],testRun.activity);
assert.equal(tip({...task,previous:true,progress:'Запускаю тесты'}).text,'Проверяю, что '+rule);
assert.equal(tip({...task,progress:'Запускаю list.spec.ts'}).text,'Проверяю, что '+rule);
assert.equal(tip({...testRun,step:'Проверить, что '+rule}).text,'Проверяю, что '+rule);
assert.equal(tip({...task,progress:'Проверяю, что редактор может сохранять'}).text,'Проверяю, что редактор может сохранять');
for(const progress of ['Проверю, что видно по ссылке','Нашёл причину в List.tsx','Проверка завершена. Все тесты прошли']){
 assert.equal(tip({...task,progress}).text,progress);
 assert.equal(tip({...task,progress,status:'approval'}).text,'Ждёт разрешения');
}
assert.equal(tip({...task,status:'approval'}).text,'Ждёт разрешения');
assert.equal(tip(testRun).text,'Запускаю тесты');
assert.equal(tip(testRun).details.length,1);
const pair=view([task,{...testRun,actor:'R',assignment:'Проверь, что закрыт доступ к чату'}]);
assert.deepEqual(Array.from(pair.overlay.notes[6],n=>n.text),['Проверяю, что '+rule,'Проверяю, что закрыт доступ к чату']);
console.log('Goal before command, explicit provenance and no scenario guessed from a file passed');
const dispatch={sender:qaLive,recipients:[{...reviewLive,actor:'abcdef01'}],text:'Проверь разрешения в списке.',status:'sent'};
const sent=tip({...task,dispatch,action:'result',progress:'Сначала посмотрю правила проекта'});
const recipient=dispatch.recipients[0];
assert.equal(sent.text,'Ревьюеру '+env.nickname(recipient,true)+' · Проверь разрешения в списке.');
assert.equal(sent.dispatch.route,env.nickname(qaLive)+' (QA) → '+env.nickname(recipient)+' (Reviewer)');
assert.equal(sent.details[0][0],'Отправлено · Ревьюеру '+env.nickname(recipient,true));
assert.equal(tip({...task,dispatch,status:'input'}).text,'Ждёт ответа пользователя');
const pending=tip({...task,dispatch:{...dispatch,status:'pending',recipients:[main]}});
assert.equal(pending.text,'Без подтверждения · Владельцу продукта '+env.nickname(main,true)+' · Проверь разрешения в списке.');
assert.equal(pending.dispatch.status,'Отправка не подтверждена');
const failed=tip({...task,dispatch:{...dispatch,status:'failed',text:'',hidden:true,recipients:[]}});
assert.match(failed.text,/Ошибка → Адресат не определён · Текст скрыт фильтром/);
assert.equal(env.messageView({...dispatch,text:'',encrypted:true}).body,'Текст в журнале зашифрован');
console.log('Recipients, message excerpts and delivery confirmation passed');

const mikes=Array.from({length:2000},(_,i)=>({actor:'a'+i,role:3})).filter(e=>env.nickname(e)==='Майкл').slice(0,2);
assert.equal(mikes.length,2);
assert.equal(env.messageView({...dispatch,recipients:[mikes[0]]}).target,'Дизайнеру Майклу');
env.distinguish([...mikes,mikes[0]]);
const names=mikes.map(e=>env.nickname(e));
assert.notEqual(names[0],names[1]);
assert.match(names[0],/^Майкл [А-Я]+\.$/);
env.distinguish([...mikes].reverse());
assert.deepEqual(mikes.map(e=>env.nickname({...e,role:4})),names);
assert.equal(env.messageView({...dispatch,recipients:mikes}).target,names.map(n=>n.replace('Майкл','Дизайнеру Майклу')).join(', '));
assert.equal(env.nickname(note),'');
env.distinguish([mikes[0],mikes[0]]);
assert.equal(env.nickname(mikes[0]),'Майкл');
console.log('Stable names, collisions, dative recipients and manual reports passed');
{
 const female=new Set(('Anna Lisa Dasha Eva Karina Mila Vera Lena Nina Alice Sasha Inna Elena Marina Emma Olga '+
  'Kira Sofia Lina Julia Yana Nadia Clara Diana Rita Irina Ida Elina Maya Alina Kate Mira '+
  'Zoe Lara Valeria Sarah Tina Nicole Ella Vika Ada Mia Ivy Nora').split(' '));
 const english=vm.createContext({localStorage:{getItem:()=> 'en'}});
 vm.runInContext(ui.split('// UI')[0],english);
 const count=vm.runInContext('englishNames.length',english);
 const ids=Array.from({length:count},(_,i)=>String.fromCharCode(1024+i));
 assert.equal(new Set(ids.map(english.given)).size,count);
 for(const id of ids.concat(vm.runInContext('Object.keys(castNames)',english))){
  const name=english.given(id),face=english.modelFor({id,nickname:name},0);
  assert.ok((female.has(name)?[2,3,6]:[0,1,4,5,7]).includes(face),name);
  assert.equal(env.modelFor({id,nickname:env.given(id)+' К.'},6),face,name)
 }
 assert.equal(env.modelFor({id:'ticket',nickname:''},3),3)
}

const runtime={...qaLive,source:'runtime',status:'active',action:'agents'};
assert.equal(env.memberStatus(runtime),'waiting');
assert.equal(env.memberStatus(finish(qaLive)),'done');
assert.equal(env.memberStatus({...finish(qaLive),action:'unknown'}),'idle');
assert.equal(env.memberStatus({...finish(qaLive),action:'stopped'}),'stopped');
assert.equal(view([qaLive],[],true,280).current.length,1);
assert.equal(view([qaLive],[qa],true,281).active.length,0);
assert.equal(view([qaLive],[qa],true,281).sessionRows[0].status,'uncertain');
for(const row of [runtime,{...runtime,status:'input'},{...runtime,status:'systemError'},{...qaLive,status:'uncertain'}]){
 assert.ok(!work([row],[qa])[0].running);
 assert.equal(work([{...row,workSeconds:8,workSince:100}],[qa])[0].seconds,8);
 assert.equal(dark([row]),false);
}
assert.equal(view([qaLive],[{...stoppedQA,session:'other'}]).current.length,1);
assert.equal(tip({...qaLive,action:'work'}).text,'Недавний сигнал');
assert.equal(reduce([qa]).overlay.notes[6][0].text,'Старт по хуку');
assert.equal(view([{...qaLive,ticket:note.ticket}],[{...waitReport,role:6}]).overlay.notes[6][0].waiting,false);
console.log('Evidence boundaries, hook fallback, wait clocks and role-only reports passed');

const hookView=item=>{
 const evidence=new Map([['S:Q',item]]);
 const state=env.derive([qa],102,true,[],[],null,evidence);
 const [person]=env.workTimes(state,[qa],102,true,evidence);
 return {person,state}
};
for(const status of ['approval','input','systemError','idle','uncertain']){
 const {person,state}=hookView({...runtime,status,action:'unknown',workSeconds:52});
 assert.equal(person.seconds,52);
 assert.ok(!person.running);
 assert.equal(state.active.length,0)
}
assert.equal(hookView({...runtime,turn:'T2'}).person.running,true);
assert.equal(hookView({...runtime,status:'active',action:'command'}).state.active.length,1);
console.log('Hooks retain their event scope without restarting matching paused clocks');

// Live and replay API exchange rows connect the namespaced participants.
// They cannot restart an idle agent or turn a recent signal into measured work.
{
 const root={source:'api',tool:'api',connectionName:'CI',session:'api-a',actor:'',
    role:-1,event:'start',stamp:100,action:'edit',status:'recent'};
 const helper={...root,actor:'api-b',roleName:'Explore',status:'active',tokenCount:800,tokenPartial:true};
 const peer={...helper,source:'log',tool:'claude',connectionName:null,session:'local',actor:'local-helper'};
 const edge={...root,event:'delegate',stamp:102,receiver:helper.actor};
 const board=env.derive([],102,true,[root,helper,peer],[{sender:root.session,receiver:helper.actor,kind:'delegate',stamp:102}]);
 const notes=board.overlay.notes.flat();
 assert.equal(notes.length,3);
 assert.equal(notes.filter(n=>n.roleName==='Explore').length,2);
 assert.ok(notes.every(n=>n.generic&&!n.owner));
 assert.equal(board.overlay.arrows[0].receiver,helper.actor);
 assert.equal(env.workTimes(board,[edge,helper,root],102,true).find(p=>p.actor===helper.actor).seconds,null);
 const replay=[root,helper,edge];
 const first=env.replayBoard(replay,2,102);
 assert.equal(first.overlay.arrows.length,1);
 assert.equal(first.active.find(e=>e.actor===helper.actor).stamp,100);
 assert.equal(env.replayBoard(replay,2,140).active.length,0);
 const stopped={...helper,event:'done',status:'idle',action:'done',stamp:103};
 replay.push(stopped,{...edge,stamp:105});
 assert.equal(env.replayBoard(replay,4,105).active.length,1);
 assert.equal(env.replayBoard(replay,1,100).active.length,2);
 assert.equal(env.demoOverlay(2).notes.flat().length,7);
 assert.equal(env.demoOverlay(2).notes[0].filter(n=>n.generic&&n.roleName==='Explore').length,2);
 assert.ok(env.demoOverlay(4).notes[0][0].owner);
 console.log('Mixed participants, API exchange replay and unmeasured work passed')
}
