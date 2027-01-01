'use strict';
// The public feed has no plan text. A team, a ticket or a nearby timestamp
// cannot establish which request owns an event.
function feedMissions(rows,items,links,now){
 const root=chatRoots(items,rows),cards=new Map(),runs=new Map();
 function request(e,source='chat',turn=e.turn){
  const session=root(e),id=[source,session,turn].join(':');
  if(!cards.has(id))cards.set(id,{id,session,turn,source,started:e.stamp,stamp:e.stamp,
   title:'',status:'unknown',events:[],steps:[]});
  const card=cards.get(id);
  card.stamp=Math.max(card.stamp,e.stamp);
  card.started=Math.min(card.started,e.stamp);
  return card
 }
 const person=({session,actor,role,source,tool,roleName,connectionName})=>({session,actor,role,source,tool,roleName,connectionName});
 for(const e of [...rows].reverse()){
  if(e.stamp>now+2)continue;
  const report=e.source==='report',cli=e.source==='stream';
  let turn=e.turn;
  if(cli&&!turn){
   if(e.event==='turn.started')runs.set(e.session,'run'+e.seq);
   turn=runs.get(e.session);
   if(['turn.completed','turn.failed'].includes(e.event))runs.delete(e.session)
  }
  // Manual reports identify a role and ticket only. Keep them independent.
  if(report&&!turn)turn='report'+e.seq;
  if(!turn)continue;
  // A nested chat's own turn isn't necessarily the root request.
  if(!report&&!cli&&root(e)!==e.session&&!cards.has(['chat',root(e),turn].join(':')))continue;
  const card=request(e,report||cli?e.source:'chat',turn);
  const title=e.source==='api'?apiLabel(e):descriptions[e.event]||e.event;
  if(report)card.title=[e.ticket,roles[e.role],title].filter(Boolean).join(' · ');
  if(cli)card.title='CLI · '+e.session.slice(0,6);
  if(e.event==='UserPromptSubmit'&&e.ticket)card.title=e.ticket;
  const status={waiting:'waiting',fail:'failed','turn.failed':'failed',Interrupt:'stopped',Stop:'stopped',SessionEnd:'stopped'}[e.event];
  if(status&&!e.actor)card.status=status;
  const who=report?[roles[e.role],roles[e.target]].filter(Boolean).join(' → '):'';
  card.events.push({stamp:e.stamp,label:[who,title].filter(Boolean).join(' · '),sender:e.actor?person(e):null})
 }
 const byMember=new Map(),edges=new Set();
 for(const e of items){
  if(!e.turn||e.stamp>now+2)continue;
  if(e.actor&&!items.some(main=>!main.actor&&main.session===root(e)&&main.turn===e.turn)&&
     !cards.has(['chat',root(e),e.turn].join(':')))continue;
  const card=request(e);
  if(!e.actor&&e.session===card.session){
   card.status=({active:'working',waiting:'waiting',systemError:'failed',stopped:'stopped'})[memberStatus(e)]||'unknown'
  }
  const id=identity(e);
  byMember.set(id,byMember.has(id)?null:e)
 }
 for(const edge of links){
  const a=byMember.get(edge.sender),b=byMember.get(edge.receiver);
  // A 12-second arrow can span two requests. Today's feed omits its turn.
  if(!edge.turn||!a||!b||edge.turn!==a.turn||a.turn!==b.turn||root(a)!==root(b)||edge.stamp>now+2)continue;
  const key=[edge.kind,edge.sender,edge.receiver,edge.stamp].join(':');
  if(edges.has(key))continue;
  edges.add(key);
  const card=request(a),sender=person(a),receiver=person(b);
  const evt={stamp:edge.stamp,kind:edge.kind,sender,receiver};
  if(edge.kind==='delegate'){
   evt.step=key;
   card.steps.push({id:evt.step,title:tr('Поручение','Assignment'),source:'assignment',status:'unknown',
    stamp:edge.stamp,members:[receiver]})
  }
  card.events.push(evt)
 }
 return [...cards.values()]
}

// Simulation shares the office's own step, cast and sample conversations.
function simulatedMission(){
 const card={id:'simulation',title:tr('Поиск товаров','Product search'),stamp:step*4.5,
  status:step===12?'done':'working',steps:[],events:[]};
 function stage(id,title,from,to,cast,parent=''){
  const status=step<from?'planned':step>to?'done':'working';
  const members=step<from?[]:cast.map(role=>({role,actor:'demo'+role+'-0'}));
  card.steps.push({id,title,status,members,parent,stamp:Math.min(step,to)*4.5,source:'plan'})
 }
 stage('plan',tr('План и требования','Plan and requirements'),0,0,[1]);
 stage('build',tr('Реализация','Implementation'),1,3,[2,3,4]);
 stage('copy',tr('Подсказка','Search hint'),1,1,[2],'build');
 stage('layout',tr('Макет','Layout'),1,2,[3],'build');
 stage('code',tr('Фильтр','Filter'),2,3,[4],'build');
 stage('check',tr('Проверка поиска','Search checks'),4,10,[5,6]);
 stage('release',tr('Выпуск','Release'),11,11,[7]);
 for(let k=0;k<=step;k++){
  const group=['plan','copy','layout','code','check','check','check','code','code','check','check','release'][k];
  for(const arrow of demoOverlay(k).arrows){
   const pair=endpoints(arrow),ids=pair.map(identity);
   for(const row of demoMessages({step:k,ids})){
    if(row.stamp<k*4.5)continue;
    const [sender,receiver]=row.sender===ids[0]?pair:pair.slice().reverse();
    if(!card.events.some(e=>e.stamp===row.stamp&&e.text===row.text))
     card.events.push({step:group,kind:'send',stamp:row.stamp,text:row.text,sender,receiver})
   }
  }
 }
 return card
}

const missions=(()=>{
 const tabKey='ao:mission-tab';
 let visible=false,state=null;
 function reset(){
  state=null;
  $('missionList').replaceChildren();
  if(missions.origin){
   missions.origin=null;
   $('modal').close();
   $('contents').replaceChildren();
   $('modalTitle').textContent=''
  }
 }
 function showTab(active){
  visible=active;
  $('taskPanel').hidden=!active;$('logPanel').hidden=active;
  $('taskTab').ariaPressed=String(active);$('logTab').ariaPressed=String(!active);
 }
 function restoreTab(){
  let task=false;
  try{task=localStorage.getItem(tabKey)==='task'}catch{}
  showTab(task)
 }
 function select(active){
  showTab(active);
  try{localStorage.setItem(tabKey,active?'task':'log')}catch{}
  if(active)update(true);else reset()
 }
 function update(poll){
  if(!visible||replay)return;
  const selected=demo?'':$('session').value;
  const scope=JSON.stringify([projectId,selected,demo,detailEpoch,!!localAccess()]);
  if(scope!==state?.scope){
   reset();
   state={scope,selected,open:new Map(),details:new Map(),loading:new Set(),failed:new Set(),
    pages:1,rows:[],loaded:false,cache:new Map()}
  }
  const s=state;
  if(!demo&&localAccess()&&(poll||!s.loaded)&&!s.busy)load(s);
  draw(s)
 }
 function denied(s,error){
  if(s!==state)return true;
  if(error.status!==403)return false;
  denyDetails();return true
 }
 async function load(s){
  s.busy=true;
  const rows=[];
  try{
   for(let page=0;page<s.pages;page++){
    const response=await api('/api/projects/'+projectId+'/missions?offset='+rows.length);
    if(state!==s)return;
    rows.push(...response.rows);
    s.partial=response.partial;
    s.more=response.more;
    if(!response.more||!response.rows.length)break
   }
   const summaries=new Map(rows.map(row=>[row.id,row]));
   s.rows=[...summaries.values()];s.error=false;
   for(const id of s.details.keys())if(!summaries.has(id))s.details.delete(id)
  }catch(error){
   if(denied(s,error))return;
   s.error=true;s.rows=[];s.details.clear()
  }finally{
   s.busy=false;s.loaded=true;
   if(s===state)draw(s,true)
  }
 }
 async function detail(s,id){
  s.loading.add(id);
  // The list version describes stored data. The detail version also
  // accounts for message text hydrated on demand from the local logs.
  const summaryVersion=s.rows.find(row=>row.id===id)?.version;
  const version=s.details.get(id)?.version;
  try{
   const card=await api('/api/projects/'+projectId+'/missions/'+encodeURIComponent(id)+
    (version?'?version='+encodeURIComponent(version):''));
   if(s!==state||!s.rows.some(c=>c.id===id)||card.unchanged&&!s.details.has(id))return;
   s.details.set(id,{...(card.unchanged?s.details.get(id):card),summaryVersion});
   s.failed.delete(id)
  }catch(error){
   if(denied(s,error))return;
   s.details.delete(id);s.failed.add(id)
  }finally{
   s.loading.delete(id);
   if(s===state)draw(s)
  }
 }
 const hint=text=>el('p',text,'missionHint');
 const time=stamp=>demo?duration(stamp):new Date(stamp*1000).toLocaleString(en?'en-GB':'ru-RU',
  {day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'});
 function status(value,active){
  if(!active&&['working','waiting'].includes(value))return tr('Последний статус · ','Last status · ')+status(value,true);
  return ({
   planned:tr('○ Запланировано','○ Planned'),working:tr('◐ В работе','◐ In progress'),
   waiting:tr('Ⅱ Ожидание','Ⅱ Waiting'),done:tr('✓ Завершено','✓ Completed'),
   failed:tr('! Ошибка','! Failed'),stopped:tr('■ Остановлено','■ Stopped')
  })[value]||tr('– Статус неизвестен','– Status unknown')
 }
 function progress(steps){
  const known=steps.filter(t=>t.source==='plan');
  return known.length?tr('Выполнено известных этапов · ','Known steps completed · ')+
   known.filter(t=>t.status==='done').length+'/'+known.length:''
 }
 function personName(m){
  return [named(m),!demo&&identity(m)?.slice(0,6)].filter(Boolean).join(' · ')
 }
 function stepStatus(card,t){
  if(t.source!=='assignment'||t.status!=='unknown')return status(t.status,card.live);
  return tr('Передано','Assigned')
 }
 // Show evidence about the participant, not a guessed assignment outcome.
 function assignmentInfo(card,t,items,n){
  const member=t.members[0];
  const title=t.title||[tr('Поручение','Assignment')+' '+(n+1),member&&memberName(member)].filter(Boolean).join(' · ');
  if(!member)return {...t,title};
  const current=items.find(e=>e.turn===card.turn&&memberKey(e)===memberKey(member)&&e.stamp>=t.stamp);
  let activity='';
  if(current&&current.source==='runtime'&&['active','approval','input'].includes(current.status)){
   activity=memberStatus(current)==='waiting'?tr('Агент ждёт','Agent waiting'):tr('Агент работает','Agent working')
  }
  if(current&&localAccess()&&current.progress&&['active','recent'].includes(current.status)&&
   (!current.progressAt||current.progressAt>=t.stamp))activity=current.progress;
  return {...t,title,activity}
 }
 function eventLine(e,compact=false){
  const labels={delegate:tr('Поручение передано','Task assigned'),send:tr('Сообщение','Message'),
   reply:tr('Ответ получен','Reply received'),start:tr('Начало','Started'),stop:tr('Остановка','Stopped'),
   waiting:tr('Ожидание','Waiting'),error:tr('Ошибка','Error')};
  const participants=[e.sender,e.receiver].filter(Boolean).map(m=>compact?nickname(m):personName(m)).join(' → ');
  return [time(e.stamp),e.label||labels[e.kind],participants].filter(Boolean).join(' · ')
 }
 function openStep(card,t,origin,refresh=false){
  if(demo&&playing){playing=false;render()}
  missions.origin=origin;
  const events=card.events.filter(e=>e.step===t.id);
  const body=el('section',null,'missionInfo');
  const source=t.source==='plan'?tr('План','Plan'):t.source==='assignment'?tr('Поручение','Assignment'):tr('Событие','Event');
  const count=progress(card.steps.filter(v=>v.parent===t.id));
  body.append(el('b',card.title||tr('Задача','Task')),hint([t.title,stepStatus(card,t),time(t.stamp)].join(' · ')),
   hint([tr('Источник · ','Source · ')+source,count].filter(Boolean).join(' · ')));
  if(t.activity)body.append(hint(t.activity));
  function agent(m){
   const i=Math.max(0,m.role);
   const item=demo?demoWork(step).notes[i]?.find(n=>n.id===identity(m)):
    data?.snapshot?.items.find(e=>memberKey(e)===memberKey(m));
   const note=demo?item||{id:identity(m)}:participantInfo(item||m);
   openAgent({label:personName(m),i,note,stage:body,returnTo:origin})
  }
  if(!t.members.length)body.append(hint(tr('Исполнитель пока неизвестен','Assignee unknown')));
  // A new assignment updates the card. Only a user action opens an
  // agent's history, so a polling cycle cannot navigate away.
  const member=refresh&&openedAgent?.mission&&t.members.find(m=>
   m.session===openedAgent.note.session&&identity(m)===openedAgent.note.id);
  if(t.members.length>1||refresh&&t.members.length&&!member){
   body.append(el('h3',tr('Участники','Participants')));
   for(const m of t.members){
    const b=button(personName(m),()=>agent(m));
    b.dataset.focus='participant:'+memberKey(m);
    body.append(b)
   }
  }
  const history=events.filter(e=>!(e.text||e.hidden||e.encrypted));
  if(history.length){
   body.append(el('h3',tr('История этапа','Step history')));
   for(const e of history)body.append(hint(eventLine(e)))
  }
  if(demo||localAccess()){
   const pairs=new Map();
   body.append(el('h3',tr('Сообщения по этапу','Messages for this step')));
   let linked=false;
   for(const e of events){
    if(e.sender&&e.receiver&&['send','reply','delegate'].includes(e.kind)){
     const pair=[e.sender,e.receiver];
     pairs.set(pairKey(pair),pair)
    }
    const text=e.text||(e.encrypted?tr('Текст в журнале зашифрован','Encrypted in the log'):e.hidden?tr('Текст скрыт фильтром','Filtered text'):'');
    if(!text)continue;
    linked=true;
    const msg=el('div',null,'bubble');
    msg.append(el('b',eventLine(e)),el('div',text));body.append(msg)
   }
   if(!linked)body.append(hint(pairs.size?tr('Текст сообщений недоступен.','Message text is unavailable.'):
    tr('Нет сообщений с подтверждённой связью с этапом.','No messages linked to this step.')));
   for(const [key,pair] of pairs){
    const b=button(tr('Открыть весь чат участников','Open full chat')+
     ' · '+pair.map(m=>nickname(m)).join(' ↔ '),()=>openChat(pair,origin));
    b.dataset.focus='fullChat:'+key;
    body.append(b)
   }
   if(pairs.size)body.append(hint(tr('В чате могут обсуждаться другие задачи.','This chat may include other tasks.')))
  }
  const dialog=$('modal'),scroll=dialog.scrollTop,focused=document.activeElement;
  const previous=member&&$('contents').querySelector('.missionInfo');
  if(previous){
   // Leave the selected agent's scrolling operation history in place.
   previous.replaceWith(body)
  }else if(t.members.length===1&&(!refresh||member))agent(t.members[0]);
  else modal(t.title,body);
  if(refresh){
   dialog.scrollTop=scroll;
   if(focused&&!focused.isConnected){
    focusControl(focused.dataset?.focus);
    if(!dialog.contains(document.activeElement))$('close').focus({preventScroll:true})
   }
  }
 }
 function expanded(s,key,fallback=false){return s.open.get(key)??fallback}
 function toggle(s,key,title,open,cls){
  const b=button('',()=>{
   s.open.set(key,!open);
   if(open&&cls==='missionTitle')s.details.delete(key);
   draw(s)
  },cls);
  b.dataset.focus='mission:'+key;
  b.ariaExpanded=String(open);
  b.ariaLabel=(open?tr('Свернуть','Collapse'):tr('Развернуть','Expand'))+' · '+title;
  b.append(el('span',open?'⌄':'›','missionArrow'));
  return b
 }
 function tree(s,card,steps){
  const list=el('ul',null,'missionTree');
  for(const t of steps){
   const key=card.id+':'+t.id,children=card.steps.filter(v=>v.parent===t.id);
   const item=el('li'),row=el('div',null,'missionRow');
   const open=expanded(s,key,true);
   if(children.length)row.append(toggle(s,key,t.title,open,'missionToggle'));
   const origin='stage:'+key;
   const b=button('',()=>openStep(card,t,origin),'missionStep');
   b.dataset.focus=origin;
   const text=el('span',t.title);
   const assignees=t.members.map(m=>nickname(m)).join(', ');
   const meta=el('span',[stepStatus(card,t),assignees].filter(Boolean).join(' · '),'missionMeta '+t.status);
   b.append(text,meta);
   if(t.activity)b.append(el('span',t.activity,'missionMeta'));
   row.append(b);
   item.append(row);
   if(children.length&&open)item.append(tree(s,card,children));
   list.append(item)
  }
  return list
 }
 function task(s,card,title,isOpen){
  const box=el('section',null,'missionCard');
  const head=toggle(s,card.id,title,isOpen,'missionTitle');
  head.append(el('span',title));
  const assignments=card.steps?.filter(t=>t.source==='assignment').length;
  const replies=card.events?.filter(e=>e.kind==='reply').length;
  const summary=assignments&&card.status==='unknown'?
   tr('Поручений','Assignments')+' '+assignments+' · '+tr('Ответов','Replies')+' '+replies:
   status(card.status,card.live);
  const meta=[summary];
  if(card.title||time(card.started||card.stamp)!==time(card.stamp))meta.push(time(card.stamp));
  if(!demo&&card.source!=='report')meta.push(card.session.slice(0,6));
  const steps=card.steps?.filter(t=>!t.parent)||[];
  const count=progress(steps);
  head.append(el('span',meta.join(' · '),'missionMeta'));
  if(count)head.append(el('span',count,'missionMeta'));
  head.ariaLabel+=' · '+meta.join(' · ')+(count?' · '+count:'');
  box.append(head);
  if(!isOpen)return box;
  if(s.failed.has(card.id)){
   box.append(hint(tr('Не удалось загрузить карту задачи.','Could not load the task map.')),
    button(tr('Повторить','Try again'),()=>detail(s,card.id)));return box
  }
  if(!card.steps){box.append(hint(tr('Загружаем задачу…','Loading task…')));return box}
  if(card.partial)box.append(hint(tr('Часть ранних событий может отсутствовать.','Some earlier events may be missing.')));
  if(!count&&!assignments)box.append(hint(card.events.length||steps.length?tr('План недоступен. Показаны подтверждённые события.','No plan available. Showing confirmed events.'):
   tr('Нет доступных этапов или событий.','No steps or events available.')));
  if(steps.length)box.append(tree(s,card,steps));
  const others=card.events.filter(e=>!e.step);
  if(others.length){
   const key='other:'+card.id,label=tr('Другие события задачи','Other task events');
   const open=expanded(s,key,!steps.length);
   const b=toggle(s,key,label,open,'missionOther');
   b.append(label+' · '+others.length);box.append(b);
   if(open)for(const e of others)box.append(hint(eventLine(e)))
   else if(assignments)box.append(hint(eventLine(others[others.length-1],true)))
  }
  return box
 }
 function draw(s,refresh=false){
  const list=$('missionList'),nodes=[],selected=s.selected;
  const online=demo||!!(data?.paired&&data.beat&&data.now-data.beat<40);
  const items=online||data?.apiSources?.length?data?.snapshot?.items||[]:[];
  const base=demo?[simulatedMission()]:feedMissions(data?.rows||[],items,data?.snapshot?.links||[],data?.now);
  const local=new Set(s.rows.map(c=>c.session+':'+c.turn));
  const cards=[...s.rows,...base.filter(c=>c.source!=='chat'||!local.has(c.session+':'+c.turn))]
   .filter(c=>!selected||c.session===selected)
   .sort((a,b)=>(b.started||b.stamp)-(a.started||a.stamp));
  if(!demo&&data&&!localAccess())nodes.push(hint(data.detailMode==='disabled'?tr('Локальные сведения отключены.','Local details are off.'):
   tr('Упрощённый вид. Планы и переписка остаются на компьютере владельца.','Limited view. Plans and messages stay on the owner’s computer.')));
  if(!demo&&!online&&data?.paired)nodes.push(hint(tr('Нет связи со сборщиком.','Collector offline.')+
   (data.beat?tr(' Последнее обновление · ',' Last update · ')+time(data.beat):'')));
  if(s.error||failedPoll){
   nodes.push(hint(tr('Сохранённая история недоступна.','Saved history is unavailable.')),
    button(tr('Повторить','Try again'),()=>failedPoll?poll():load(s)))
  }else if(s.partial)nodes.push(hint(tr('Часть ранних событий может отсутствовать.','Some earlier events may be missing.')));
  if(!cards.length&&!s.error&&!failedPoll)nodes.push(hint(s.busy||!demo&&projectId&&!data?
   tr('Загружаем задачи…','Loading tasks…'):tr('Пока нет доступных задач.','No tasks to show yet.')));
  const history=tr('Предыдущие задачи','Previous tasks');
  const current=new Set(),keep=new Set();
  if(selected&&s.first&&cards[0]?.id!==s.first&&cards.some(c=>c.id===s.first)&&s.open.get(s.first))s.open.set('history',true);
  s.first=cards[0]?.id;
  for(const [i,row] of cards.entries()){
   if(selected&&i===1){
    const show=expanded(s,'history');
    const b=toggle(s,'history',history,show,'missionOther');
    b.append(history+' · '+(cards.length-1));nodes.push(b);
    if(!show)break
   }
   const first=!current.has(row.session);
   current.add(row.session);
   const open=expanded(s,row.id,i===0);
   if(open&&i===0)s.open.set(row.id,true);
   const saved=s.details.get(row.id);
   const changed=!saved||saved.summaryVersion!==row.version||(!row.version&&refresh);
   if(open&&!row.steps&&changed&&!s.loading.has(row.id)&&!s.failed.has(row.id))detail(s,row.id);
   const card={...(open&&saved||row)};
   card.live=demo||first&&items.some(e=>!e.actor&&e.session===row.session&&e.turn===row.turn&&
    ['runtime','api'].includes(e.source)&&['active','approval','input'].includes(e.status));
   const main=!demo&&localAccess()&&items.find(e=>!e.actor&&e.session===row.session&&e.turn===row.turn);
   if(!card.title&&main)card.title=main.step||main.progress||'';
   const title=card.title||tr('Задача · ','Task · ')+time(card.started||card.stamp);
   if(card.steps)card.steps=card.steps.map((t,n)=>t.source==='assignment'?assignmentInfo(card,t,items,n):
    {...t,title:t.title||tr('Этап ','Step ')+(n+1)});
   const signature=JSON.stringify([en,card,open,s.failed.has(card.id),
    open&&[...s.open].filter(([key])=>key.startsWith(row.id+':')||key==='other:'+row.id)]);
   if(s.cache.get(row.id)?.signature!==signature){
    s.cache.set(row.id,{signature,node:task(s,card,title,open)});
    const prefix='stage:'+card.id+':';
    if($('modal').open&&missions.origin?.startsWith(prefix)){
     const step=card.steps?.find(t=>prefix+t.id===missions.origin);
     if(step)openStep(card,step,missions.origin,true);
     else $('modal').close()
    }
   }
   keep.add(row.id);
   nodes.push(s.cache.get(row.id).node)
  }
  for(const id of s.cache.keys())if(!keep.has(id)){
   s.cache.delete(id);
   if(missions.origin?.startsWith('stage:'+id+':'))$('modal').close()
  }
  if(s.more){
   const more=button(tr('Показать ещё','Show more'),()=>{if(!s.busy){s.pages++;return load(s)}});
   more.dataset.focus='mission:more';nodes.push(more)
  }
  if(nodes.length===list.children.length&&nodes.every((node,i)=>node===list.children[i]))return;
  const key=document.activeElement?.dataset.focus,scroll=list.scrollTop;
  list.replaceChildren(...nodes);list.scrollTop=scroll;
  if(key?.startsWith('mission:')||key?.startsWith('stage:'))focusControl(key)
 }
 return {restoreTab,select,update,reset,origin:null}
})();
document.getElementById('taskTab').onclick=()=>missions.select(true);
document.getElementById('logTab').onclick=()=>missions.select(false);
