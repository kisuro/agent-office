'use strict';
const defaultRoles=['Orchestrator','Analysis / Plan','Writer','Designer','Developer','Reviewer','QA','Release'];
let roles=defaultRoles,sources,descriptions,demoSteps;
function localizeEvents(){
sources={api:'API',mac:'Codex',report:tr('Отчёт','Report'),stream:'CLI'};
descriptions={update:tr('Обновление','Update'),delegate:tr('Поручение','Assignment'),send:tr('Сообщение','Message'),reply:tr('Ответ','Reply'),SessionStart:tr('Начало сеанса','Session started'),UserPromptSubmit:tr('Запрос отправлен','Request sent'),Stop:tr('Сигнал остановки','Stop signal'),SessionEnd:tr('Сеанс закрыт','Session closed'),Interrupt:tr('Прерывание','Interrupted'),SubagentStart:tr('Старт','Start'),SubagentStop:tr('Сигнал остановки','Stop signal'),'thread.started':tr('Новый поток','New thread'),'turn.started':tr('Начало шага','Turn started'),'turn.completed':tr('Шаг завершён','Turn completed'),'turn.failed':tr('Ошибка шага','Turn failed'),'item.started':tr('Начало действия','Action started'),'item.completed':tr('Действие завершено','Action completed'),error:tr('Ошибка','Error'),start:tr('В работе','Working'),done:tr('Завершено','Completed'),waiting:tr('Ожидание','Waiting'),pass:'PASS',fail:'FAIL',fix:tr('Исправления →','Fixes →'),handoff:tr('Передача →','Handoff →')};
demoSteps=[
 ['plan',tr('План и критерии приёмки','Plan and acceptance criteria'),[0,1]],['prep',tr('Тексты и макет','Copy and design'),[1,2,3]],['design',tr('Семь агентов из трёх инструментов','Seven agents across three tools'),[0,1,2,3,4]],
 ['alone',tr('Четыре разработчика за одним столом','Four developers sharing one desk'),[4]],['reports',tr('Review и QA параллельно','Parallel review and QA'),[0,1,2,3,4,5,6,7]],['wait',tr('Review готов · ждём QA','Review complete · waiting for QA'),[0,5,6]],
 ['issue',tr('QA обнаружил ошибку','QA found a bug'),[0,6]],['fix',tr('Возврат на исправление','Returned for fixes'),[0,4]],['alone',tr('Вторая версия','Second version'),[4]],
 ['review',tr('Повторные Review и QA','Review and QA rerun'),[4,5,6]],['reports',tr('Обе проверки пройдены','Both checks passed'),[0,5,6]],['release',tr('Передача в Release','Handoff to Release'),[0,7]],
 ['alone',tr('Релиз завершён · команда уходит','Release complete · team heading out'),[]]];
}
const actions={test:'Тесты',build:'Сборка',read:'Чтение файлов',diff:'Проверка изменений',plan:'План',command:'Команда',result:'Получен результат',edit:'Изменение файлов',tool:'Инструмент',search:'Поиск',agents:'Ожидание агентов',message:'Ответ',request:'Получен запрос',approval:'Запрос разрешения',input:'Запрос ответа',delegate:'Делегирование',stopped:'Прервано',done:'Шаг завершён',work:'Обработка'};
const statuses={active:'В работе',waiting:'Ожидание',idle:'Нет активного шага',done:'Шаг завершён',stopped:'Остановлено',systemError:'Ошибка сеанса',recent:'Недавний сигнал',uncertain:'Статус неизвестен',hook:'Старт по хуку'};
const taskNames={command:'Выполняет команду',result:'Получен результат',edit:'Правит файлы',tool:'Вызов инструмента',search:'Ищет информацию',message:'Готовит ответ',request:'Читает запрос',delegate:'Передаёт задачу',work:'Обрабатывает задачу',read:'Изучает файлы',test:'Запускает тесты',build:'Собирает проект',diff:'Проверяет изменения',plan:'Обновляет план'};
let en=true;
try{en=localStorage.getItem('ao-agent-language')!=='ru'}catch{}
const tr=(ru,eng)=>en?eng:ru;
localizeEvents();
const englishNames=('Michael Anna Alex Lisa Mark Dasha Luca Eva David Karina Daniel Mila Nick Vera Tom Lena '+
 'Eric Nina Leo Alice Jack Sasha Sam Inna Ivan Elena James Marina Roman Emma Ben Olga '+
 'Adam Kira Edward Sofia Andrew Lina Victor Julia Max Yana Peter Nadia Oscar Clara Martin Diana '+
 'Lev Rita Harry Irina Theo Ida Boris Elina Denis Maya Paul Alina Arthur Kate Igor Mira '+
 'Felix Zoe John Lara Robert Valeria Richard Sarah Ray Tina Tim Nicole Vadim Ella Philip Vika').split(' ');
const actionEN={test:'Testing',build:'Building',read:'Reading files',diff:'Checking changes',plan:'Updating plan',command:'Running a command',result:'Result received',edit:'Editing files',tool:'Using a tool',search:'Searching',agents:'Waiting for agents',message:'Preparing a reply',request:'Reading request',approval:'Waiting for approval',input:'Waiting for input',delegate:'Delegating',stopped:'Interrupted',done:'Turn completed',work:'Working'};
const statusEN={active:'Working',waiting:'Waiting',idle:'No active turn',done:'Turn completed',stopped:'Stopped',systemError:'Session error',recent:'Recent signal',uncertain:'Status unknown',hook:'Hook start'};
const describeStatus=s=>s==='offline'?tr('Нет связи','Offline'):(en?statusEN:statuses)[s];
function memberStatus(e){
 if(e.offline&&e.status==='uncertain')return 'offline';
 if(e.source==='mac')return 'hook';
 if(e.status==='idle'&&['done','stopped'].includes(e.action))return e.action;
 if(['approval','input'].includes(e.status)||e.status==='active'&&['agents','approval','input'].includes(e.action))return 'waiting';
 return e.status
}
const memberKey=e=>e.session+':'+(e.source==='report'?e.role:identity(e));
const englishSamples=[
 ['Clarifying the task','Planning the work'],['Checking requirements','Writing hints','Designing the layout'],
 ['Sending copy','Explaining the layout','Clarifying details'],[],['Sending the build','Reviewing code','Testing search'],
 ['Waiting for QA','Sending feedback','Checking search by first letter'],['Investigating the bug','Reporting a failure'],
 ['Sending feedback','Investigating the issue'],['Fixing the filter'],['Waiting for review and QA','Reviewing changes','Repeating the test'],
 ['Checking results','Sending feedback','Sending a report'],['Approving the release','Preparing the release'],[]
];
const identity=e=>e.actor||e.session;
const toolName={codex:'Codex',opencode:'OpenCode',claude:'Claude Code',api:'API'};
function sourceLabel(e){
 if(e.source==='report'||e.source==='stream')return sources[e.source];
 return [toolName[e.tool||e.source]||'Codex',e.connectionName].filter(Boolean).join(' · ')
}
const ownerRole=e=>e.role<0&&!e.actor&&!e.roleName&&(!e.tool||e.tool==='codex');
const memberName=e=>e.roleName||roles[e.role]||(ownerRole(e)?'Product owner':tr('Агент','Agent'));
const seat=e=>e.role>=0?e.role:0;
// Unmapped members borrow the main group's walking routes, never its job or desk.
function participantInfo(e){
 const generic=e.role<0&&!ownerRole(e);
 return {id:mapId(e),session:e.session,source:e.source,ticket:e.ticket,owner:ownerRole(e),
   generic,roleName:generic?memberName(e):e.roleName,tool:e.tool||(e.source!=='report'?'codex':null),
   connectionName:e.connectionName}
}
function apiLabel(e){
 const event=e.event==='start'?tr('Старт','Start'):descriptions[e.event];
 return [event,e.receiver?('→ '+nickname({actor:e.receiver})):describeStatus(memberStatus(e)),
   e.action!=='unknown'&&(en?actionEN:actions)[e.action]].filter(Boolean).join(' · ')
}
// The opaque session/actor key already contains randomness. Never use a
// chat name, user profile or a fresh random draw during a dashboard poll.
const firstNames=('Майкл Анна Алекс Лиза Марк Даша Лука Ева Дэвид Карина Даниэль Мила Ник Вера Том Лена '+
 'Эрик Нина Лео Алиса Джек Саша Сэм Инна Иван Елена Джеймс Марина Роман Эмма Бен Ольга '+
 'Адам Кира Эдвард София Андрей Лина Виктор Юля Макс Яна Пётр Надя Оскар Клара Мартин Диана '+
 'Лев Рита Гарри Ирина Тео Ида Борис Элина Денис Майя Павел Алина Артур Катя Игорь Мира '+
 'Феликс Зоя Джон Лара Роберт Валерия Ричард Сара Рэй Тина Тим Николь Вадим Элла Филипп Вика').split(' ');
const toRole=['Оркестратору','Аналитику','Редактору','Дизайнеру','Разработчику','Ревьюеру','Тестировщику','Инженеру релиза'];
const initials=new Map();
function nameSeed(id){
 let h=0;
 for(const ch of id)h=(Math.imul(h,31)+ch.charCodeAt(0))>>>0;
 return h
}
// The third entry selects a portrait from people.webp for the simulation.
const castNames={
 'demo0-0':['Алекс','Alex',0],'demo1-0':['Ноа','Noah',1],'demo2-0':['Ада','Ada',2],
 'demo3-0':['Мия','Mia',3],'demo4-0':['Кай','Kai',4],'demo4-1':['Бен','Ben',1],
 'demo4-2':['Айви','Ivy',6],'demo4-3':['Дэн','Dan',7],'demo5-0':['Эли','Eli',5],
 'demo6-0':['Нора','Nora',6],'demo7-0':['Сэм','Sam',7]
};
// Both locale lists contain the same alternating male/female pairs.
// Use the alias slot before translation, declension or collision initials.
const portraits=[[0,1,4,5,7],[2,3,6]];
function modelFor({id,nickname},role){
 if(!id||!nickname)return role;
 if(Object.hasOwn(castNames,id))return castNames[id][2];
 const seed=nameSeed(id),choices=portraits[(seed%firstNames.length)%2];
 return choices[Math.floor(seed/firstNames.length)%choices.length]
}
function given(id){
 if(Object.hasOwn(castNames,id))return castNames[id][en?1:0];
 return (en?englishNames:firstNames)[nameSeed(id)%firstNames.length]}
function distinguish(items){
 // Reserve initials across the whole office before applying display filters.
 initials.clear();
 const groups=new Map();
 for(const id of [...new Set(items.map(identity).filter(Boolean))].sort()){
  const name=given(id);
  if(!groups.has(name))groups.set(name,[]);
  groups.get(name).push(id)
 }
 const letters=en?'ABCDEFGHIJKLMNOPQRSTUVWXYZ':'АБВГДЕЖЗИКЛМНОПРСТУФХЦЧШЭЮЯ';
 for(const ids of groups.values()){
  if(ids.length<2)continue;
  const used=new Set();
  for(const id of ids){
   let n=(nameSeed(id)>>>8)%letters.length;
   while(used.has(n))n++;
   used.add(n);
   initials.set(id,' '+(n>=letters.length?letters[Math.floor(n/letters.length)-1]:'')+letters[n%letters.length]+'.')
  }
 }
}
function nickname(e,dative=false){
 const id=identity(e);
 if(!id||e.source==='report')return '';
 let name=given(id);
 if(dative&&!en){
  const forms={'Пётр':'Петру','Лев':'Льву','Павел':'Павлу','Николь':'Николь'};
  name=forms[name]||(/ия$/.test(name)?name.slice(0,-1)+'и':/[ая]$/.test(name)?name.slice(0,-1)+'е':
   /[йь]$/.test(name)?name.slice(0,-1)+'ю':/[ои]$/.test(name)?name:name+'у')
 }
 return name+(initials.get(id)||'')
}
const named=e=>nickname(e)+' ('+memberName(e)+')';
function messageView(send){
 const names=send.recipients.map(e=>{
  if(en)return 'To '+named(e);
  if(e.roleName||roles[e.role]!==defaultRoles[e.role])return 'Кому · '+named(e);
  return (toRole[e.role]||(e.actor?'Агенту':'Владельцу продукта'))+' '+nickname(e,true)
 });
 const peers=send.recipients.map(named);
 if(!names.length||send.unresolved){const missing=tr('Адресат не определён','Unknown recipient');names.push(missing);peers.push(missing)}
 const target=names.join(', '),route=named(send.sender)+' → '+peers.join(', ');
 const body=(send.text&&prose(send.text))||(send.encrypted?tr('Текст в журнале зашифрован','Encrypted in the log'):
  send.hidden?tr('Текст скрыт фильтром','Filtered text'):tr('Текста в журнале нет','No text in log'));
 const status=en?({sent:'Sent',failed:'Failed'}[send.status]||'Unconfirmed'):send.status==='sent'?'Отправлено':send.status==='failed'?'Ошибка отправки':'Отправка не подтверждена';
 const prefix=send.status==='sent'?'':send.status==='failed'?tr('Ошибка → ','Failed → '):tr('Без подтверждения · ','Unconfirmed · ');
 return {route,target,body,status,caption:prefix+target+' · '+body}
}
// Keep the evidence verbatim in the journal. Only rephrase the leading
// verb on the map, never infer a requirement or result from a filename.
function goalFor(e){
 const choices=[['Агент',e.progress],['План',e.step],['Поручение',e.assignment],['План команды',e.teamStep]];
 for(const [source,raw] of choices){
  if(!raw)continue;
  const phrase=raw.replace(/^(?:цель|goal)\s*:\s*/i,'').trim();
  if(!phrase)continue;
  const condition=/(?:,\s*|\s)(?:что|чтобы|как|ли|that|whether)\s/i.test(phrase);
  if(!condition){
   const line=phrase.replace(/^(?:сейчас|теперь|дальше)\s+/i,'');
   if(/^(?:запускаю|запустить|запусти|прогоняю|прогнать|прогони|run|running)\s+(?:тесты|проверки|сборку|tests?|build|playwright|pytest|vitest)(?:[\s.!…]|$)/i.test(line))continue;
   if(/^(?:проверяю|проверить|проверь|check|checking)\s+(?:тесты|проверки|правки|изменения|сборку|tests?|changes|build)[.!…]?$/i.test(line))continue;
   if(/\S+\.[a-z0-9]{1,8}(?:\s|$|[,;:])/i.test(line)&&
      (source!=='Агент'||/^(?:проверяю|запускаю|читаю|смотрю|checking|reading|running)\s+\S+$/i.test(line)))continue
  }
  const text=source==='План команды'||source==='Агент'?phrase:phrase
   .replace(/^(?:проверь|проверить|проверю|убедись|убедиться|убедиться в том|убежусь),?\s+что\s+/i,'Проверяю, что ')
   .replace(/^(?:проверь|проверить|проверю),?\s+(как|почему|может ли|работает ли)\s+/i,'Проверяю, $1 ');
  return {source,raw,text}
 }
 return null
}
function operation(e){
 if(!e.activity)return taskNames[e.action]||(e.event==='SubagentStart'?'Старт агента':'В работе');
 const [verb]=e.activity.split(' · ');
 if(verb==='Тесты')return e.previous?'Запуск тестов':'Запускаю тесты';
 return e.activity
}
function prose(text){return typeof translated==='function'?translated(text):text}
function describe(e,members){
 let wait='';
 if(e.status==='approval'||e.action==='approval')wait=tr('Ждёт разрешения','Waiting for approval');
 else if(e.status==='input'||e.action==='input')wait=tr('Ждёт ответа пользователя','Waiting for user input');
 else if(e.action==='agents'){
   const names=[...new Set((e.waiting_for||[]).map(id=>members.get(id)).filter(Boolean).map(named))];
   wait=names.length?tr('Ждёт ответа · ','Waiting for ')+names.join(', '):tr('Ждёт ответа агентов','Waiting for agents')
 }else if(e.event==='waiting')wait=e.target>=0?tr('Ждёт ','Waiting for ')+roles[e.target]:tr('Причина не указана','Reason unknown');
 const goal=goalFor(e),send=e.dispatch&&messageView(e.dispatch);
 const fallback=e.status==='recent'?[describeStatus('recent'),e.action!=='work'&&(en?actionEN:actions)[e.action]].filter(Boolean).join(' · '):
  en?actionEN[e.action]||describeStatus('active'):operation(e);
 const label=wait||(e.source==='mac'&&describeStatus('hook'))||(e.source==='report'&&tr('Старт по отчёту','Reported start'))||
  send?.caption||(goal&&prose(en?goal.raw:goal.text))||(e.activity?(en?agentCopy(operation(e)):operation(e)):fallback);
 const previous=!!(e.previous&&e.activity&&!goal&&!wait&&!send);
 const details=[];
 if(send)details.push([send.status+' · '+send.target,send.body]);
 if(goal)details.push([goal.source,goal.raw]);
 for(const [source,value] of [['Поручение',e.assignment],['План команды',e.teamStep],['План',e.step],['Агент',e.progress]]){
  if(value&&!details.some(([,v])=>v===value))details.push([source,value])
 }
 if(e.progressAt){
  const comment=details.find(([source])=>source==='Агент');
  if(comment)comment[0]+=' · '+new Date(e.progressAt*1000).toLocaleTimeString((en?'en-GB':'ru-RU'),{hour12:false})
 }
 if(e.activity)details.push([e.previous?'Последнее действие':'Действие',e.activity]);
 for(const row of details){
  if(send&&row===details[0])continue;
  if(en)row[0]=agentCopy(row[0]);
  row[1]=row[1]===e.activity?(en?agentCopy(row[1]):row[1]):prose(row[1])
 }
 const text=[e.ticket,label].filter(Boolean).join(' · ');
 return {text,en,origin:!wait&&!send&&goal&&goal.source!=='Агент'?(en?agentCopy(goal.source):goal.source):'',previous,details,waiting:!!wait,
         dispatch:send,nickname:nickname(e),
         ...participantInfo(e)}
}
const mapId=e=>e.source==='report'?e.ticket+':'+e.role:e.replayId||identity(e);
// A child's stop closes its assignment only. Keep the team scoped to the
// current parent turn (or the ticket for manual reports), never the project.
function taskMembership(participants,sessionRows,rows,reports,now){
 const tasks=new Map(),tickets=new Set(),ended=new Set();
 for(const e of [...rows].reverse()){
  if(e.stamp>now+2)continue;
  if(e.source==='stream'||e.source==='report'){
   if(['turn.completed','turn.failed','done','pass','fail'].includes(e.event))ended.add(e.session);
   else ended.delete(e.session);
   continue
  }
  if(e.source!=='mac')continue;
  if(e.event==='UserPromptSubmit'){tasks.set(e.session,e);ended.delete(e.session)}
  if(e.event==='SessionEnd'||['Interrupt','Stop'].includes(e.event)&&
    (!e.turn||!tasks.get(e.session)?.turn||tasks.get(e.session).turn===e.turn)){
   tasks.delete(e.session);
   ended.add(e.session)
  }
 }
 for(const e of participants)if(e.actor&&!tasks.has(e.session))tasks.set(e.session,e);
 for(const e of sessionRows){
  if(e.actor)continue;
  const task=tasks.get(e.session);
  const prompt=task?.event==='UserPromptSubmit';
  if(prompt&&task.stamp>e.stamp)continue;
  if(e.status==='idle')ended.add(e.session);
  if(['idle','systemError'].includes(e.status))tasks.delete(e.session);
  else if(e.turn||!prompt&&e.status!=='uncertain')tasks.set(e.session,e)
 }
 for(const e of reports.values())if(['start','waiting'].includes(e.event)&&e.stamp<=now+2){
  tickets.add(e.ticket);
  ended.delete(e.session)
 }
 const belongs=e=>{
  if(e.source==='report')return tickets.has(e.ticket);
  const task=tasks.get(e.session);
  if(!task)return false;
  if(e.turn&&task.turn)return task.turn===e.turn;
  return task.event!=='UserPromptSubmit'||e.stamp>=task.stamp
 }
 return {belongs,ended}
}
function overlays(active,sessionRows,reports,rows,links,now,connected,{belongs,roster}){
 const notes=roles.map(()=>[]),arrows=[],members=new Map(),edges=new Set();

 const add=(a,b,stamp,kind,sender='',receiver='')=>{
   const key=(sender||a)+':'+(receiver||b);
   if(!connected||a<0||b<0||stamp>now+2||now-stamp>=12||edges.has(key))return;
   const edge={a,b,stamp,kind,sender,receiver};
   edges.add(key);arrows.push(edge);
   return edge
 };
 for(const e of [...sessionRows,...active])members.set(e.actor||e.session,e);
 // Prefer a confirmed transfer over a duplicate start hook for the same pair.
 for(const link of links){
   const a=members.get(link.sender),b=members.get(link.receiver);
   if(a&&b)add(seat(a),seat(b),link.stamp,link.kind,link.sender,link.receiver)
 }
 for(const e of active){
   const i=seat(e);
   const parent=members.get(e.session);
   const ticket=e.ticket||(e.actor&&e.turn&&e.turn===parent?.turn?parent.ticket:'');
   const note=describe({...e,ticket},members);
   note.status=memberStatus(e);
   if(e.source==='log'&&e.status==='recent'&&!note.origin&&!note.text.includes(describeStatus('recent')))note.origin=tr('Журнал','Log');
   notes[i].push(note);
   if(e.event==='SubagentStart'&&parent&&parent!==e)add(seat(parent),i,e.stamp,'delegate',mapId(parent),mapId(e))
 }
 for(const e of reports.values()){
   if(!connected||now-e.stamp>=900||now<e.stamp-2)continue;
   if(e.event==='waiting'||e.event==='start'){
    const note=describe(e,members);
    const group=notes[e.role];
    // Reports identify a role and ticket, never an additional live agent.
    if(!group.some(n=>!n.generic)||e.replayId)group.push(note);
   }
 }
 for(const e of rows){
   if(e.source!=='report'||!['handoff','fix'].includes(e.event)||e.target<0||e.target===e.role)continue;
   const sender=e.replayId?mapId(e):'',receiver=e.replayId?mapId({...e,role:e.target}):'';
   const edge=add(e.role,e.target,e.stamp,e.event,sender,receiver);
   if(!edge)continue;
   const {a,b,kind}=edge;
   edge.ticket=e.ticket;
   const ref={source:'report',ticket:e.ticket,session:e.session};
   if(!notes[a].some(n=>!n.generic)||sender&&!notes[a].some(n=>n.id===sender))notes[a].push({...ref,id:mapId({...ref,role:a}),text:kind==='fix'?tr('Возврат на доработку','Returning for fixes'):tr('Передаёт задачу','Handing off work')});
   if(!notes[b].some(n=>!n.generic)||receiver&&!notes[b].some(n=>n.id===receiver))notes[b].push({...ref,id:mapId({...ref,role:b}),text:kind==='fix'?tr('Получает замечания','Receiving feedback'):tr('Получает задачу','Receiving work')})
 }
 // The snapshot is sorted by latest activity. Keep seat assignments stable across polls.
 for(const group of notes)group.sort((a,b)=>Number(!!a.generic)-Number(!!b.generic)||Number(!!b.waiting)-Number(!!a.waiting)||String(a.id).localeCompare(String(b.id)));
 const away=new Map(),working=new Set(notes.flat().map(n=>n.id));
 function leave(e){
  const i=seat(e),id=mapId(e);
  if(!connected||now<e.stamp-2||working.has(id)||!belongs(e))return;
  if(e.source==='report'&&notes[i].length)return;
  if(!away.has(id)||away.get(id).stamp<e.stamp)away.set(id,{...participantInfo(e),i,stamp:e.stamp,nickname:nickname(e)})
 }
 for(const e of sessionRows)if(e.status==='idle')leave(e);
 for(const e of rows)if(e.source==='mac'&&e.event==='SubagentStop'&&!members.has(e.actor))leave(e);
 for(const e of reports.values())if(['done','fail','pass','handoff','fix'].includes(e.event))leave(e);
 // A busy project may push an idle member out of the bounded snapshot.
 if(roster&&connected){
  for(const [id,e] of roster){
   if(!belongs(e)||members.has(id))roster.delete(id);
   else leave(e)
  }
  for(const e of members.values())if(e.status==='idle'&&belongs(e)){
   const {actor,session,role,turn,stamp,source,ticket,roleName,tool,connectionName}=e;
   roster.set(identity(e),{actor,session,role,turn,stamp,source,ticket,roleName,tool,connectionName})
  }
 }
 const trips=[...away.values()].sort((a,b)=>b.stamp-a.stamp);
 const mapped=new Set([...notes.flat(),...trips].map(n=>n.id));
 return {notes,arrows:arrows.filter(e=>!e.sender||mapped.has(e.sender)&&mapped.has(e.receiver)),away:trips}
}
function chooseMeeting({notes,arrows}){
 // Only active participants can leave their desks. A role-only report
 // cannot identify a participant at a shared workstation.
 function participant(i,id){
  const group=id?notes[i]:notes[i].filter(n=>!n.generic);
  return id?group.find(n=>n.id===id):group.length===1?group[0]:null
 }
 const transfers=[];
 for(const edge of [...arrows].sort((a,b)=>b.stamp-a.stamp)){
  const {a,b,sender,receiver,kind}=edge;
  if(!['send','reply','delegate','handoff','fix'].includes(kind))continue;
  const from=participant(a,sender),to=participant(b,receiver);
  if(!from||!to||from.waiting||to.waiting||from.id===to.id)continue;
  if(edge.ticket&&[from,to].some(n=>n.ticket&&n.ticket!==edge.ticket))continue;
  transfers.push({edge,from:{i:a,id:from.id},to:{i:b,id:to.id}})
 }
 if(!transfers.length)return null;
 // Start with the latest exchange. Follow links in either direction, always
 // taking the most recent connected transfer with a new participant.
 const {edge,from,to}=transfers[0];
 const members=new Map([[from.id,from],[to.id,to]]);
 while(members.size<4){
  const next=transfers.find(t=>t.edge.ticket===edge.ticket&&members.has(t.from.id)!==members.has(t.to.id));
  if(!next)break;
  members.set(next.from.id,next.from);
  members.set(next.to.id,next.to)
 }
 const participants=[...members.values()].sort((x,y)=>x.i-y.i||x.id.localeCompare(y.id));
 return {edge,participants}
}
const samples=[
 [{0:'Уточняет задачу',1:'Составляет план'},[[0,1],[1,0]]],
 [{1:'Сверяет требования',2:'Пишет подсказки',3:'Рисует макет'},[[1,2],[1,3]]],
 [{2:'Передаёт тексты',3:'Объясняет макет',4:'Уточняет детали'},[[2,4],[3,4],[4,3]]],
 [{4:'Добавляет поиск'},[]],
 [{4:'Передаёт сборку',5:'Проверяет код',6:'Тестирует поиск'},[[4,5],[4,6]]],
 [{0:'~Ждёт QA',5:'Отправляет отзыв',6:'Проверяю, что поиск находит товар по первой букве названия'},[[5,0]]],
 [{0:'Уточняет ошибку',6:'Сообщает о сбое'},[[6,0],[0,6]]],
 [{0:'Передаёт замечания',4:'Разбирает ошибку'},[[0,4]]],
 [{4:'Исправляет фильтр'},[]],
 [{4:'~Ждёт Review и QA',5:'Проверяет правки',6:'Повторяет тест'},[[4,5],[4,6]]],
 [{0:'Сверяет результаты',5:'Отправляет отзыв',6:'Передаёт отчёт'},[[5,0],[6,0]]],
 [{0:'Согласует выпуск',7:'Готовит релиз'},[[0,7],[7,0]]],
 [{},[]]
];
function demoWork(step){
 const work=demoScene(step);
 for(const [i,group] of work.notes.entries())for(const note of group){
  note.tool=i===7?'api':[1,5,6].includes(i)?'claude':i===4?'opencode':'codex';
  if(i===7)note.connectionName='CI';
  if(i===0&&step===4)note.owner=true
 }
 if(step===2)for(const i of [5,6]){
  const note=work.notes[i].pop();
  work.notes[0].push({...note,roleName:'Explore',generic:true})
 }
 return work
}
function demoScene(step){
 const [texts,edges]=samples[step];
 if(step===4){
   const tasks=[
    [['Сверяю результаты поиска','Comparing search results']],
    [['Проверяю правила поиска','Checking search rules']],
    [['Пишу подсказку для поиска','Writing the search hint']],
    [['Оформляю пустую выдачу','Designing the empty state']],
    [['Проверяю фильтр','Checking the filter'],['Подключаю поле','Wiring the input'],['Пишу тесты','Writing tests']],
    [['Проверяю учёт регистра','Reviewing case handling']],
    [['Ищу товар с заглавной буквы','Testing uppercase search']],
    [['Жду Review и QA','Waiting for review and QA']]
   ];
   const notes=tasks.map((group,i)=>group.map(([ru,eng],j)=>{
     const id='demo'+i+'-'+j;
     return {id,nickname:given(id),text:tr(ru,eng),waiting:i===7}
   }));
   return {notes,arrows:[[4,0],[1,0],[3,5],[5,6]].map(([a,b])=>({a,b}))}
 }
 if(step===3){
   const notes=roles.map(()=>[]);
   notes[4]=['Добавляет поиск','Верстает фильтры','Пишет тесты','Правит запрос'].map((text,j)=>({text:en?['Adding search','Building filters','Writing tests','Editing the query'][j]:text,id:'demo4-'+j,nickname:given('demo4-'+j)}));
   return {notes,arrows:[{a:4,b:4,sender:'demo4-1',receiver:'demo4-0'}]}
 }
 if(step===2){
  const extra={0:tr('Уточняю цель','Checking the goal'),1:tr('Сравниваю варианты','Comparing options'),
    5:tr('Изучаю каталог','Exploring the catalog'),6:tr('Проверяю примеры','Checking examples')};
  const notes=roles.map((_,i)=>i===7?[]:[{id:'demo'+i+'-0',nickname:given('demo'+i+'-0'),
    text:extra[i]||(en?englishSamples[step][i-2]:texts[i])}]);
  return {notes,arrows:edges.map(([a,b])=>({a,b}))}
 }
 return {notes:roles.map((_,i)=>texts[i]?[{id:'demo'+i+'-0',text:en?englishSamples[step][Object.keys(texts).indexOf(String(i))]:texts[i].replace(/^~/,''),nickname:given('demo'+i+'-0'),waiting:texts[i].startsWith('~')}]:[]),
         arrows:edges.map(([a,b])=>({a,b}))}
}
function demoOverlay(step){
 const work=demoWork(step),away=new Map();
 if(step===demoSteps.length-1)return {...work,away:[],finale:true};
 for(let k=0;k<step;k++)demoWork(k).notes.forEach((group,i)=>{
  group.forEach(({id,nickname,tool,roleName,connectionName,owner},index)=>away.set(id,{i,id,nickname,index,tool,roleName,connectionName,owner}))
 });
 for(const n of work.notes.flat())away.delete(n.id);
 return {...work,away:[...away.values()]}
}

function canEstimate(e){
 return ['active','recent'].includes(memberStatus(e))&&!['approval','input','agents'].includes(e.action)
}
// Filtering the log must not restart a clock or reseat someone based on an
// earlier hook. Keep the event itself and use only a matching member's time.
function pausedHook(hook,byMember){
 if(hook.source!=='mac')return;
 const item=byMember?.get(memberKey(hook));
 if(!item||canEstimate(item))return;
 if(hook.turn&&item.turn&&hook.turn!==item.turn)return;
 if(item.source==='log'&&hook.stamp>item.stamp&&(!hook.turn||!item.turn))return;
 return item
}
function indexEvents(rows){
 const open=new Map(),reports=new Map(),latest=new Map(),byMember=new Map();
 const memberStops=new Map(),sessionStops=new Map();
 // Newest rows come first. Replay chronologically so ties follow the server's sequence.
 for(let i=rows.length-1;i>=0;i--){
  const e=rows[i];
  if(e.source==='report'){reports.set(e.ticket+':'+e.role,e);continue}
  if(e.source!=='mac')continue;
  const key=memberKey(e);
  if(e.actor)byMember.set(key,e);
  if(e.event==='SubagentStart')open.set(key,e);
  if(e.event==='SubagentStop'){
   open.delete(key);
   memberStops.set(key,Math.max(memberStops.get(key)??-Infinity,e.stamp))
  }
  if(['SessionEnd','Interrupt','Stop'].includes(e.event)){
   if(!sessionStops.has(e.session))sessionStops.set(e.session,[]);
   sessionStops.get(e.session).push(e);
   for(const [k,v] of open)if(v.session===e.session&&(e.event==='SessionEnd'||!e.turn||!v.turn||v.turn===e.turn))open.delete(k);
  }
  if(e.role>=0)latest.set(e.role,e);
 }
 function stopped(e,key){
  return memberStops.get(key)>=e.stamp||sessionStops.get(e.session)?.some(x=>
   x.stamp>=e.stamp&&(!x.turn||!e.turn||x.turn===e.turn))
 }
 return {open,reports,latest,byMember,stopped}
}
function derive(rows,now,connected,items=[],links=[],roster,hookEvidence){
 const {open,reports,latest,byMember,stopped}=indexEvents(rows);
 const counts=roles.map(()=>0);
 const recent=e=>connected&&now-e.stamp>=-30&&now-e.stamp<900;
 const current=[],seen=new Set(),sessionRows=[];
 for(const item of items){
  const key=memberKey(item);
  if(seen.has(key))continue;
  const hook=byMember.get(key);
  const e={...item};
  if(e.source==='log'&&e.status==='recent'&&now-e.stamp>180)e.status='uncertain';
  if(e.source==='log'&&e.status!=='idle'&&stopped(e,key)){e.status='idle';e.action='stopped'}
  if(hook&&hook.role>=0&&e.role===-1)e.role=hook.role;
  // A stale opening hook is not evidence that an uncertain session is running.
  if(e.source==='runtime'||!hook||hook.stamp<=e.stamp||e.status==='recent')seen.add(key);
  sessionRows.push(e);
  if(connected&&['active','approval','input','recent'].includes(e.status)&&seen.has(key)){
   if(hook&&hook.event==='SubagentStart'&&hook.session===e.session&&hook.turn&&!e.turn)e.turn=hook.turn;
   current.push(e)
  }
 }
 // A shared plan is context, not a personal assignment. Require an exact
 // parent and turn match and keep it separate from the agent's own notes.
 const parents=new Map(current.filter(e=>!e.actor&&e.turn&&e.step).map(e=>[e.session,e]));
 for(const e of current){
  if(!e.actor||!e.turn||e.step||e.assignment||e.progress)continue;
  const parent=parents.get(e.session);
  if(parent?.turn===e.turn)e.teamStep=parent.step
 }
 const hooks=[...open.values()].filter(e=>!seen.has(memberKey(e))&&recent(e)&&!pausedHook(e,hookEvidence));
 const active=hooks.concat(current);
 for(const e of active)if(e.role>=0)counts[e.role]++;
 const parallel=active.some(e=>e.role===5&&e.turn&&active.some(v=>v.role===6&&v.turn===e.turn&&v.session===e.session));
 const visible=new Set(active.map(e=>e.role).filter(i=>i>=0));
 const reported=new Set([...reports.values()].filter(e=>recent(e)&&['start','waiting'].includes(e.event)).map(e=>e.role));
 for(const role of reported)visible.add(role);
 const {belongs,ended}=taskMembership([...current,...hooks],sessionRows,rows,reports,now);
 const overlay=overlays(active,sessionRows,reports,rows,links,now,connected,{belongs,roster});
 // A missing snapshot, filter change or lost connection is not a departure.
 const completed=new Set();
 if(connected){
  for(const e of sessionRows)if(e.status==='idle'&&!belongs(e))completed.add(e.session);
  for(const e of rows)if(e.source==='mac'&&['SessionEnd','Stop','Interrupt','SubagentStop'].includes(e.event)&&!belongs(e))completed.add(e.session);
  for(const e of reports.values())if(['done','pass','fail'].includes(e.event)&&!belongs(e))completed.add(e.session)
 }
 overlay.completed=completed;
 const meeting=chooseMeeting(overlay);
 for(const edge of overlay.arrows)if(edge.kind==='handoff'||edge.kind==='fix'){
  visible.add(edge.a);visible.add(edge.b)
 }
 const main=active.some(ownerRole)&&!visible.has(0);
 if(!main&&overlay.notes[0].length)visible.add(0);
 return {visible,counts,parallel,meeting,latest,active,reports,reported,main,sessionRows,current,overlay,ended};
}
function workTimes(state,rows,now,online,hookEvidence){
 const people=new Map(),open=new Map();
 const key=memberKey;
 function finish(id,stamp){
  const start=open.get(id);
  if(!start)return;
  const person=people.get(id);
  person.seconds=(person.seconds||0)+Math.max(0,stamp-start.stamp);
  open.delete(id)
 }
 // Hooks, CLI runs and role reports can supply intervals even without a local log.
 for(const e of [...rows].reverse()){
  if(e.source==='api')continue; // Do not infer measured work from the gap between messages.
  const id=key(e);
  if(['SubagentStart','UserPromptSubmit','turn.started','start'].includes(e.event)){
   if(!people.has(id))people.set(id,{...e,seconds:null});
   if(e.turn&&open.get(id)?.turn===e.turn)continue;
   open.set(id,e)
  }else if(['Stop','Interrupt','SessionEnd'].includes(e.event)){
   for(const [k,v] of open)if(v.source==='mac'&&v.session===e.session&&
    (e.event==='SessionEnd'||!e.turn||!v.turn||v.turn===e.turn))finish(k,e.stamp)
  }else if(['SubagentStop','turn.completed','turn.failed','waiting','done','pass','fail','handoff','fix'].includes(e.event)){
   const v=open.get(id);
   if(v&&(!v.turn||!e.turn||v.turn===e.turn))finish(id,e.stamp)
  }
 }
 // The log already covers the same turns as the hooks. Never sum both sources.
 for(const e of state.sessionRows){
  const id=key(e);
  const active=state.current.includes(e)&&canEstimate(e);
  if(e.workSeconds==null&&people.has(id)){
   Object.assign(people.get(id),e);
   if(!active)open.delete(id);
   continue
  }
  open.delete(id);
  const running=active&&e.workSince!=null&&e.workSeconds!=null;
  const seconds=e.workSeconds==null?null:e.workSeconds+(running?Math.max(0,now-e.workSince):0);
  people.set(id,{...e,seconds,running})
 }
 for(const [id,e] of open){
  if(!online||now-e.stamp>=900||now<e.stamp-30)continue;
  const person=people.get(id);
  const paused=pausedHook(e,hookEvidence);
  if(paused){
   person.seconds=paused.workSeconds??person.seconds;
   continue
  }
  person.seconds=(person.seconds||0)+Math.max(0,now-e.stamp);
  person.running=true
 }
 return [...people.values()]
}
function demoTimes(step){
 const people=new Map();
 for(let n=0;n<=step;n++)demoWork(n).notes.forEach((group,role)=>{
  for(const {id,waiting,roleName,owner} of group){
   if(!people.has(id))people.set(id,{actor:id,role,session:'demo',seconds:0,tokenCount:0});
   Object.assign(people.get(id),{role,roleName:owner?'Product owner':roleName});
   if(!waiting){
    people.get(id).seconds+=4.5;
    people.get(id).tokenCount+=320+((role+1)*137+n*83)%780
   }
  }
 });
 return [...people.values()]
}
function workDuration(seconds){
 if(seconds==null)return '—';
 if(seconds>0&&seconds<1)return tr('< 1 с','< 1 s');
 return [seconds/3600,seconds/60%60,seconds%60].map(n=>String(Math.floor(n)).padStart(2,'0')).join(':')
}

// The lights follow the selected session across all sources.
function lightsOff(data,online,state){
 if(!online||state.sessionRows.some(e=>['systemError','uncertain'].includes(e.status))||state.active.length||state.visible.size||state.overlay.arrows.length)return false;
 const snap=data.snapshot;
 if(snap&&!snap.logs&&!snap.runtime&&snap.hooks!=='configured')return false;
 // CLI turns and main-thread hooks can precede the first session snapshot.
 const busy=new Map();
 for(const e of [...data.rows].reverse()){
  if(data.now-e.stamp>=900||e.stamp>data.now+2)continue;
  const key=e.source+':'+e.session;
  if(e.source==='stream'){
   if(['turn.started','item.started','item.completed'].includes(e.event))busy.set(key,e);
   if(['turn.completed','turn.failed','error'].includes(e.event))busy.delete(key)
  }else if(e.source==='mac'){
   if(e.event==='UserPromptSubmit')busy.set(key,e);
   if(e.event==='SessionEnd'||(['Stop','Interrupt'].includes(e.event)&&
      (!e.turn||!busy.get(key)?.turn||busy.get(key).turn===e.turn)))busy.delete(key)
  }
 }
 for(const item of state.sessionRows){
  const key='mac:'+item.session;
  if(!item.actor&&item.status==='idle'&&item.stamp>=busy.get(key)?.stamp)busy.delete(key)
 }
 return !busy.size
}
// Calendar midnights, not 24-hour offsets: the oldest date can be partial.
function replayDays(clock){
 const today=new Date(clock*1000),days=[];
 const midnight=offset=>new Date(today.getFullYear(),today.getMonth(),today.getDate()+offset).getTime()/1000;
 for(let offset=0;;offset--){
  const start=midnight(offset),end=midnight(offset+1);
  if(end<=clock-604800)return days;
  days.push({start,end});
 }
}
const replayFailure=e=>e.source==='report'?e.event==='fail':e.source==='stream'&&['error','turn.failed'].includes(e.event);
function replayTotals(rows){
 const fixes=new Map();
 let failures=0,transfers=0;
 for(const e of rows){
  if(e.source==='api'&&e.receiver)transfers++;
  if(replayFailure(e))failures++;
  if(e.ticket&&!fixes.has(e.ticket))fixes.set(e.ticket,0);
  if(e.source!=='report'||!['handoff','fix'].includes(e.event)||e.target<0||e.role===e.target)continue;
  transfers++;
  if(e.event==='fix'&&e.role===5&&e.target===4)fixes.set(e.ticket,fixes.get(e.ticket)+1)
 }
 return {failures,transfers,fixes}
}
function replayBoard(rows,index,clock){
 // Keep each hook's original identity for names and session matching. Scope
 // map positions separately, including role-only reports by ticket.
 const prefix=rows.slice(0,index+1).reverse().map(e=>({...e,replayId:memberKey(e)}));
 const members=new Map(),links=[];
 for(const e of prefix){
  if(e.source!=='api'||e.stamp>clock)continue;
  const sender=identity(e);
  if(e.receiver){
   links.push({sender,receiver:e.receiver,stamp:e.stamp,kind:e.event});
   continue
  }
  if(!members.has(sender)&&clock-e.stamp<40)members.set(sender,{...e,replayId:sender})
 }
 return derive(prefix,clock,true,[...members.values()],links)
}
function replayAdvance(rows,index,clock,elapsed,speed,skip){
 const until=clock+elapsed*speed,initial=index;
 while(index+1<rows.length){
  const next=rows[index+1].stamp;
  if(index!==initial&&(next===clock||skip&&next-clock>60))break;
  if(skip&&next-rows[index].stamp>60)return {index:index+1,clock:next,skipped:next-clock};
  if(next>until)return {index,clock:until,skipped:0};
  // Leave simultaneous entries individually selectable and visible.
  if(next===rows[index].stamp)return {index:index+1,clock:next,skipped:0};
  clock=next;index++
 }
 return {index,clock,skipped:0}
}
// UI
const $=id=>document.getElementById(id);
function el(kind,text,cls){const node=document.createElement(kind);if(text!=null)node.textContent=text;if(cls)node.className=cls;return node}
function button(text,action,cls){let b=el('button',text,cls);b.type='button';b.onclick=act(action);return b}
// Restore keyboard position across polled lists by identity, not display order.
function focusControl(key,preventScroll=true){
 if(!key)return;
 const btn=Array.from(document.querySelectorAll('[data-focus]')).find(b=>b.dataset.focus===key);
 btn?.focus({preventScroll});
 // A changed status can reorder people inside a tall desk. Reveal the
 // focused person below the sticky role button without scrolling the page.
 if(btn&&key.startsWith('person:')){
  const desk=btn.parentElement,box=btn.getBoundingClientRect();
  const top=desk.firstElementChild.getBoundingClientRect().bottom;
  const bottom=desk.getBoundingClientRect().bottom;
  if(box.top<top||box.height>bottom-top)desk.scrollTop+=box.top-top;
  else if(box.bottom>bottom)desk.scrollTop+=box.bottom-bottom
 }
}
function dot(i){const d=el('i');d.style.background=palette[i]||'#a39683';return d}
let toastTimer;
function notify(msg){
 if($('modal').open){let warn=$('warning')||el('p',null,'danger');warn.id='warning';warn.textContent=msg;$('contents').append(warn);return}
 clearTimeout(toastTimer);$('toast').hidden=false;$('toast').textContent=msg;toastTimer=setTimeout(()=>$('toast').hidden=true,5000)
}
function act(f){return async function(ev){ev?.preventDefault();try{await f(ev)}catch(e){notify(e.message)}}}
let pageBuild='',reloading=false;
function checkBuild(build){
 if(!build)return;
 if(!pageBuild)pageBuild=build;
 if(build===pageBuild||reloading||!account?.name||$('modal').open)return;
 // Keep this tab's selection even when another tab has a different project open.
 try{
  sessionStorage.setItem('ao-reload-'+account.name,JSON.stringify({projectId,channel:$('channel').value,
    session:$('session').value,followedChat,roleFilter,demo,step,playing}))
 }catch{}
 reloading=true;location.reload()
}
const systemMessages={
 "Проверьте данные": "Check the entered values.",
 "Название до 48 знаков без спецсимволов": "Use up to 48 characters without special symbols.",
 "Проект с таким именем уже есть": "A project with this name already exists.",
 "Войдите в офис": "Sign in to your office.",
 "Проект не найден": "Project not found.",
 "Слишком много попыток. Подождите минуту.": "Too many attempts. Wait a minute.",
 "Логин 3–48 знаков латиницей. Пароль от 12 до 256 знаков.": "Use 3–48 ASCII letters, numbers, dots, underscores or hyphens and a password of 12–256 characters.",
 "Приглашение истекло или использовано": "The invitation expired or has already been used.",
 "Логин занят": "Username already taken.",
 "Проверьте логин и пароль": "Check your username and password.",
 "Проверьте настройки OpenAI": "Check your OpenAI settings.",
 "Привязка изменилась. Обновите страницу и проверьте папку.": "The connection changed. Refresh and check the folder.",
 "Папка не выбрана.": "No folder selected.",
 "Выберите папку проекта": "Select a project folder.",
 "Не удалось найти выбранную папку. Обновите список.": "Folder not found. Refresh the list.",
 "Выберите исходники проекта. Для самого офиса создайте вкладку вручную.": "Select the project source folder. To monitor Agent Office itself, create a tab manually.",
 "Папка уже подключена или недоступна.": "Folder already connected or unavailable.",
 "Проверьте, что папка свободна и доступна для подключения.": "Check that the folder is accessible and not linked elsewhere.",
 "Сначала отключите прежний компьютер в профиле": "Disconnect the previous computer in your profile first.",
 "Код недействителен": "Invalid code.",
 "Local translation unavailable": "Local translation unavailable",
 "Автообновление выключено.": "Automatic updates are off.",
 "Автообновление включено · проверка main каждую минуту.": "Automatic updates enabled · checking main every minute.",
 "Обновление на паузе. В папке AgentOffice есть локальные изменения.": "Updates paused. Local changes detected.",
 "Обновление на паузе. Нужна ветка main без расхождений с GitHub.": "Updates paused. Switch to a main branch that has not diverged from GitHub.",
 "Обновление на паузе. Проверьте адрес origin и доступ к GitHub.": "Updates paused. Check origin and GitHub access.",
 "Новая версия не прошла проверку. Текущий офис продолжает работать.": "Update validation failed. The current version is still running."
};
function systemMessage(text){
 if(!en||!text)return text;
 if(Object.hasOwn(systemMessages,text))return systemMessages[text];
 return text.replace(/^Проверяю новую версию /,'Checking version ')
}
async function api(url,body,ctrl=new AbortController()){
 const timer=setTimeout(()=>ctrl.abort(),body?.folder==='finder'?300000:url==='/api/local/translate'?55000:15000);
 try{
 const r=await fetch(url,{cache:'no-store',signal:ctrl.signal,...(body===undefined?{}:{method:'POST',headers:{'X-Office':'1','Content-Type':'application/json'},body:JSON.stringify(body)})});
 if(r.status===401){location.replace('/');throw Error(tr('Сеанс истёк','Session expired'))}
 if(r.ok)checkBuild(r.headers?.get('X-Office-Build'));
 const data=await r.json().catch(error=>{throw Object.assign(error,{status:r.status})});
 if(!r.ok)throw Object.assign(Error(typeof data.detail==='string'?systemMessage(data.detail):tr('Не удалось выполнить запрос','Request failed')),{status:r.status});
 return data
 }finally{clearTimeout(timer)}
}
let openedAgent=null,failedPoll=false,detailEpoch=0;
function localAccess(){
 return account?.local&&data?.paired&&data.detailMode==='local'
}
// Discard local-only content on access loss, including replies still in flight.
function clearDetails(){
 window.costMonitor?.clear();
 clearLiveDetails()
}
// Cost history stays available when only the live heartbeat expires.
function clearLiveDetails(){
 missions.reset();
 loopSignals.clear();
 detailEpoch++;
 closeChat();pairs.clear();
 cacheText.clear();queueText.clear();translateLive=false;localModel=false;translationFailure=false;
 translationRevision++;
 if(openedAgent){openedAgent=null;$('contents').replaceChildren();$('modal').close()}
}
function denyDetails(){
 clearDetails();
 if(data){
  data.detailMode='unavailable';
  data.snapshot=null
 }
 render()
}
function modal(title,...content){

 openedAgent=null;$('modal').classList.toggle('agentWindow',false);
 $('modalTitle').textContent=title;$('contents').replaceChildren(...content);
 if(!$('modal').open)$('modal').showModal()
}
$('close').onclick=()=>$('modal').close();
$('modal').onclose=()=>{
 if($('modal').open)return;
 // A queued close event can run after keyboard focus has moved on.
 if(!openedChat&&(!missions.origin||!document.activeElement?.dataset.focus))
  focusControl(openedAgent?.origin||missions.origin);
 missions.origin=null;
 openedAgent=null;$('contents').replaceChildren()
};
function share(title,text,info){
 const input=el('input');input.readOnly=true;input.value=text;input.onclick=()=>input.select();
 modal(title,el('p',info),input,button(tr('Скопировать','Copy'),async e=>{try{await navigator.clipboard.writeText(text);e.target.textContent=tr('Скопировано','Copied')}catch{input.select();notify(tr('Скопируйте выделенный код вручную','Copy the selected code manually'))}},'primary'));
}
const params=new URLSearchParams(location.hash.slice(1)),invite=params.get('invite')||'',authError=location.hash==='#auth-error';
if(location.hash)history.replaceState(null,'','/');
let lightTheme=false;
try{lightTheme=localStorage.getItem('ao:theme')==='light'}catch{}
function syncTheme(){
 document.documentElement.classList.toggle('light',lightTheme);
 $('themeColor').content=lightTheme?'#f4f4f5':'#101012';
 $('theme').ariaLabel=$('theme').title=lightTheme?tr('Тёмная тема','Dark theme'):tr('Светлая тема','Light theme')
}
$('theme').onclick=()=>{
 lightTheme=!lightTheme;
 syncTheme();
 redrawZoom?.();
 try{localStorage.setItem('ao:theme',lightTheme?'light':'dark')}catch{}
};
const showMetricPanels=[];
function rememberFold(section){
 const key='ao:fold:'+section.dataset.fold;
 try{
  const saved=localStorage.getItem(key);
  if(saved==='open'||saved==='closed')section.open=saved==='open'
 }catch{}
 // Opening a section from markup or restoring it can also queue a toggle.
 let previous=section.open;
 // Reveal the new task without overwriting the user's saved fold preference.
 if(['work','token'].includes(section.dataset.fold))showMetricPanels.push(()=>{previous=section.open=true});
 function save(){
  if(section.open===previous)return;
  previous=section.open;
  try{localStorage.setItem(key,section.open?'open':'closed')}catch{}
 }
 section.ontoggle=save;
 window.addEventListener('pagehide',save); // A reload can precede the queued toggle.
}
for(const section of document.querySelectorAll('details[data-fold]'))rememberFold(section);
missions.restoreTab();
function syncLanguage(){
 localizeEvents();
 if(!document.documentElement)return;
 document.documentElement.lang=en?'en':'ru';
 syncTheme();
 for(const node of document.querySelectorAll('[data-ru]')){
  node.dataset.en ??= node.textContent;
  node.textContent=tr(node.dataset.ru,node.dataset.en)
 }
 for(const attr of ['aria-label','placeholder','alt','title']){
  for(const node of document.querySelectorAll('[data-ru-'+attr+']')){
   node.setAttribute(attr,tr(node.getAttribute('data-ru-'+attr),node.getAttribute('data-en-'+attr)))
  }
 }
 $('signinLanguage').textContent=en?'Русский':'English';
 if(invite){
  $('welcome').textContent=tr('Создайте офис','Create your office');
  $('intro').textContent=tr('Задайте отдельный логин и пароль для входа. Приглашение одноразовое.','Set a username and password for this office. The invitation works once.');
  $('enter').textContent=tr('Создать аккаунт','Create account')
 }
 if(authError)$('notice').textContent=tr('Вход не выполнен. Сначала привяжите ChatGPT в профиле.','Sign-in failed. Link ChatGPT in your profile first.');
 if(account?.name){
  if(!projectId)$('title').textContent=tr('Ваш офис','Your office');
  $('manage').textContent=tr('Подключение','Connection');
 }
}
let account,projectId='',data=null,rev=0,roleFilter=-1,demo=false,step=0,playing=false,deadline=0,pending=null;
const roster=new Map(),finishedStarts=new Map();
const knownTasks=new Set();
let followedChat='',lastFeed=null,lastTaskStamp=0;
const project=()=>account.projects.find(p=>p.id===projectId);
function connectGPT(){return api('/api/oidc',{}).then(d=>location.assign(d.url))}
$('openai').onclick=act(connectGPT);
$('signin').onsubmit=act(async()=>{
 $('enter').disabled=true;
 try{await api('/api/login',{name:$('username').value,password:$('password').value,invite});location.replace('/')}
 catch(e){$('notice').textContent=e.message}finally{$('enter').disabled=false}
});
$('profile').onclick=act(()=>{
 const items=[el('p',tr('Ваши проекты доступны только в вашей учётной записи. Приглашённые пользователи создают свои офисы.','Only your account can access your projects. Invited users create their own offices.'))];
 if(account.local)items.push(el('p',tr('Компьютер подключён локально. Для нового проекта выберите его папку.','This computer is connected. Select a folder for the new project.')));
 if(account.admin)items.push(button(tr('Пригласить пользователя','Invite a user'),async()=>share(tr('Личная ссылка','Private link'),(await api('/api/invite',{})).url,tr('Действует 30 минут для одной регистрации. Передайте её лично.','Valid for one registration within 30 minutes. Share privately.'))));
 if(!account.local||account.mac)items.push(account.mac?button(tr('Отключить компьютер','Disconnect computer'),async()=>{if(confirm(tr('Отключить компьютер и проекты, связанные через него?','Disconnect this computer and all its linked projects?'))){await api('/api/mac/revoke',{});$('modal').close();await init();notify(tr('Связанный компьютер отключён.','Linked computer disconnected.'))}}):button(tr('Подключить компьютер один раз','Connect computer once'),pairMac));
 if(account.chatgpt)items.push(account.linked?el('p',tr('ChatGPT подключён для входа.','ChatGPT sign-in is connected.')):button(tr('Привязать ChatGPT','Link ChatGPT'),connectGPT));
 items.push(button(tr('Выйти','Sign out'),async()=>{await api('/api/logout',{});location.replace('/')},'danger'));
 modal(account.name,...items);
 if(account.local){
  const info=el('p',account.build?'main · '+account.build.slice(0,8):tr('Автообновление выключено.','Automatic updates are off.'),'hint');
  $('contents').append(info);
  if(account.build)api('/api/me').then(m=>{info.textContent='main · '+m.build.slice(0,8)+' · '+systemMessage(m.updates)}).catch(()=>{})
 }
});
async function init(prefer){
 account=await api('/api/me');
 if(!account.name){
  if(invite){$('welcome').textContent=tr('Создайте офис','Create your office');$('intro').textContent=tr('Задайте отдельный логин и пароль для входа. Приглашение одноразовое.','Set a username and password for this office. The invitation works once.');$('enter').textContent=tr('Создать аккаунт','Create account');$('password').autocomplete='new-password'}
  $('openai').hidden=!account.chatgpt||!!invite;
  $('notice').textContent=authError?tr('Вход не выполнен. Сначала привяжите ChatGPT в профиле.','Sign-in failed. Link ChatGPT in your profile first.'):'';
  return
 }
 if(document.documentElement)$('signinLanguage').hidden=true;$('auth').hidden=true;$('dashboard').hidden=false;$('profile').hidden=false;$('profile').textContent=account.name+' ▾';
 if(authError)notify(tr('Не удалось привязать ChatGPT','Could not link ChatGPT'));
 if(invite)notify(tr('Для регистрации по приглашению откройте ссылку в отдельном приватном окне.','Open the invitation in a private window to register.'));
 let chosen=prefer,restore;
 try{
  const key='ao-reload-'+account.name;
  restore=JSON.parse(sessionStorage.getItem(key));sessionStorage.removeItem(key);
  chosen ||= restore?.projectId
 }catch{}
 try{chosen ||= localStorage.getItem('ao-'+account.name)}catch{}
 const selected=account.projects.some(p=>p.id===chosen)?chosen:account.projects[0]?.id||'';
 choose(selected,restore?.projectId===selected?restore:null)
}
function choose(id,restore){
 if($('modal').open)$('modal').close();
 cancelReplay();
 clearDetails();failedPoll=false;
 loopCutoff=0;
 rev++;projectId=id;data=null;demo=playing=false;roleFilter=-1;roster.clear();finishedStarts.clear();
 knownTasks.clear();lastFeed=null;lastTaskStamp=0;followedChat=restore?.followedChat||'';
 $('session').value='';$('session').replaceChildren(new Option(tr('Все чаты','All chats'),''));$('channel').value='';
 try{localStorage.setItem('ao-'+account.name,id)}catch{}
 $('tabs').replaceChildren(...account.projects.map(p=>button(p.name,()=>choose(p.id),p.id===id?'on':'')));
 $('tabs').querySelector('.on')?.scrollIntoView({block:'nearest',inline:'nearest'});
 $('title').textContent=project()?.name||tr('Ваш офис','Your office');$('manage').hidden=!id;
 $('manage').textContent=tr('Подключение','Connection');
 if(restore){
  $('channel').value=restore.channel||'';roleFilter=restore.roleFilter;
  if(restore.session){
   $('session').append(new Option(restore.session.slice(0,6),restore.session));
   $('session').value=restore.session
  }
  if(restore.demo&&demoSteps[restore.step]){
   demo=true;step=restore.step;playing=restore.playing;advance(0);return
  }
 }
 render();
 if(id)poll()
}
$('add').onclick=act(async()=>{
 const input=el('input');input.placeholder=tr('Название проекта','Project name');input.maxLength=48;
 const add=button(tr('Создать проект','Create project'),async()=>{const p=await api('/api/projects',{name:account.local?name.value:input.value});$('modal').close();await init(p.id);await manage()},'primary');
 const title=tr('Новый проект','New project');
 if(!account.local){
  input.onkeydown=e=>{if(e.key==='Enter')add.click()};
  modal(title,el('p',tr('Добавьте проект и свяжите его с локальной папкой.','Create a project and link it to a local folder.')),input,add);input.focus();return
 }
 const list=el('div',null,'pickProject'),folders=el('select');
 folders.ariaLabel=tr('Папка проекта','Project folder');
 folders.append(new Option(tr('Выберите папку проекта…','Choose a project folder…'),''));
 let failed=false;
 const choices=await api('/api/local/folders').catch(()=>{failed=true;return []});
 for(const f of choices)if(!f.office)folders.append(new Option(f.path,f.id));
 const path=el('div','','folderPath');
 path.hidden=true;
 folders.onchange=()=>{
  const selected=choices.find(f=>f.id===folders.value);
  path.textContent=selected?.path||'';path.hidden=!selected;
  input.value=(selected?.name||'').replace(/[^\p{L}\p{N}_ .+()#-]/gu,' ').trim().slice(0,48)
 };
 const connect=button(tr('Подключить проект','Connect project'),()=>link(folders.value),'primary');
 async function link(folder){
  if(!folder)return notify(tr('Сначала выберите папку','Select a folder first'));
  connect.disabled=true;
  try{
   const created=await api('/api/local/projects',{folder,name:folder==='finder'?'':input.value});
   $('modal').close();await init(created.id);notify(tr('Папка подключена. Ищем сеансы…','Connected. Looking for sessions…'))
  }finally{connect.disabled=false}
 }
 list.append(el('p',tr('Выберите папку, которую открыли в Codex, OpenCode или Claude Code. Офис прочитает метаданные локальных сеансов проекта.','Choose the folder you opened in Codex, OpenCode or Claude Code. The office will read local session metadata for this project.')));
 if(choices.some(f=>!f.office))list.append(folders,path,input,connect);
 else if(failed)list.append(el('p',tr('Не удалось загрузить папки. Закройте окно и повторите попытку.','Could not load folders. Close this window and try again.'),'danger'));
 else list.append(el('p',tr('Откройте проект в Codex, OpenCode или Claude Code, затем снова нажмите «＋ Проект».','Open your project in Codex, OpenCode or Claude Code, then click Add project again.')));
 if(account.picker)list.append(button(tr('Подключить папку вручную…','Browse for a folder…'),()=>link('finder')));
 const manual=el('details'),name=el('input');name.placeholder=input.placeholder;name.maxLength=48;
 manual.append(el('summary',tr('Создать вкладку вручную','Create a tab manually')),name,add);
 list.append(manual);modal(title,list)
});
function cli(text){
 const windows=account.local?account.windows:typeof navigator!=='undefined'&&/Win/.test(navigator.platform);
 return windows?text.replaceAll('python3 bridge.py','py -3 bridge.py'):text
}
async function pairMac(){
 share(tr('Подключение компьютера','Connect computer'),(await api('/api/mac/pair',{})).code,tr(cli('Код одноразовый, действует 10 минут. На компьютере выполните python3 bridge.py account, вставьте код и подтвердите предложенные папки. Для удалённого офиса оставьте python3 bridge.py run запущенным.'),cli('This code works once within 10 minutes. Run python3 bridge.py account on your computer, paste the code and confirm the folders. For a remote office, keep python3 bridge.py run running.')))
}
function folderKey(name){return name.toLowerCase().replace(/[ _.-]+/g,'')}
function isOfficeMismatch(p,f){return f?.office&&folderKey(p.name)!=='agentoffice'}
function folderSelector(list,p,folders,info){
 const pid=p.id,path='/api/projects/'+pid;
 const matches=(x,f)=>folderKey(f.name)===folderKey(x.name)&&!isOfficeMismatch(x,f);
 const options=folders.filter(f=>f.id!==info?.previous);
 options.sort((a,b)=>Number(matches(p,b))-Number(matches(p,a)));
 if(info){
  list.push(el('b',tr('Текущая папка','Current folder')),el('div',info.path,'folderPath'));
  const detail=!info.exists?tr('Папка не найдена на диске.','Folder not found on disk.'):isOfficeMismatch(p,info)?tr('Выбрана папка самого Agent Office. Укажите исходники проекта ','This is the Agent Office folder. Select the source folder for ')+p.name+'.':!info.logDir&&!info.matched?tr('Локальные сеансы не найдены.','No local sessions found.'):!info.recent?tr('Нет локальных журналов за последние сутки.','No local logs in the last 24 hours.'):!info.matched?tr('За сутки нет совпадений с этой папкой. Проверьте путь к исходникам.','No matches for this folder in the last 24 hours. Check the source path.'):tr('Последнее изменение журнала · ','Last log update · ')+new Date(info.last*1000).toLocaleString((en?'en-GB':'ru-RU'));
  list.push(el('p',detail,info.matched?'hint':'danger'),el('p',tr('Журналы за 24 часа · ','Logs in 24 hours · ')+info.recent+tr(' / В этой папке · ',' / In this folder · ')+info.matched+tr(' / Ошибки чтения · ',' / Read errors · ')+info.errors,'hint'));
 }else list.push(el('p',tr('Компьютер уже подключён. Выберите папку проекта в Codex, OpenCode или Claude Code. Офис начнёт читать метаданные сеансов этой папки и связанных worktree.','This computer is connected. Select a Codex, OpenCode or Claude Code project folder to read session metadata for it and its worktrees.')));
 async function link(folder){
  if(!folder)return notify(tr('Выберите папку','Select a folder'));
  const chosen=options.find(f=>f.id===folder);
  if(isOfficeMismatch(p,chosen)&&!confirm(tr('Вы выбрали сам Agent Office. Отслеживать разработку офиса во вкладке ','You selected Agent Office itself. Track its development in the tab ')+p.name+'?'))return;
  await api(path+'/local',{folder,previous:info?.previous});
   $('modal').close();await init(pid);notify(tr('Папка связана. Ищем сеансы…','Folder linked. Looking for sessions…'))
 }
 if(options.length){
  const select=el('select');select.id='roots';select.ariaLabel=tr('Папка исходников','Source folder');
  if(options.filter(f=>matches(p,f)).length!==1)select.append(new Option(tr('Выберите папку…','Choose a folder…'),''));
  for(const f of options)select.append(new Option(f.path+(f.office?tr(' · сам офис',' · Agent Office itself'):''),f.id));
  list.push(select,button(info?tr('Сменить папку','Change folder'):tr('Связать папку','Link folder'),()=>link(select.value),'primary'));
 }else if(!info)list.push(el('p',tr('Папки не найдены. Откройте проект в Codex, OpenCode или Claude Code.','No folders found. Open a project in Codex, OpenCode or Claude Code.')));
 if(account.picker)list.push(button(tr('Выбрать вручную…','Browse for a folder…'),()=>link('finder')));
 if(info)return;
 const pairs=account.projects.filter(x=>!x.paired).map(x=>[x,folders.filter(f=>matches(x,f))]).filter(([,fs])=>fs.length===1);
 if(pairs.length>1&&new Set(pairs.map(([,fs])=>fs[0].id)).size===pairs.length){
  const group=el('details');group.append(el('summary',tr('Связать сразу несколько проектов · ','Link multiple projects · ')+pairs.length));
  for(const [x,fs] of pairs)group.append(el('p',x.name+' → '+fs[0].path));
  group.append(button(tr('Подключить перечисленные папки','Connect listed folders'),async()=>{
   try{for(const [x,fs] of pairs)await api('/api/projects/'+x.id+'/local',{folder:fs[0].id})}
   finally{$('modal').close();await init(pid)}
  }));
  list.push(group);
 }
}
async function manage(){
 const pid=projectId,p=project(),path='/api/projects/'+pid;
 const list=[];
 if(!p.paired&&!data?.paired){
  if(account.local){
   const folders=await api('/api/local/folders').catch(()=>null);
   if(projectId!==pid)return;
   if(folders)folderSelector(list,p,folders,null);
   else list.push(el('p',tr('Не удалось загрузить папки.','Couldn’t load folders.'),'danger'));
  }else if(account.mac){
   list.push(el('p',tr('Компьютер уже подключён. Для привязки папки выполните в каталоге AgentOffice на этом компьютере','This computer is connected. To link a folder, run this from the Agent Office directory on that computer.')),el('code',cli('python3 bridge.py link "')+p.name+'"'));
  }else list.push(el('p',tr('Один код для компьютера. При подключении вы сможете выбрать сразу несколько проектов.','One code connects your computer. You can select multiple projects during setup.')),button(tr('Подключить компьютер один раз','Connect computer once'),pairMac,'primary'));
  const details=el('details');
  details.append(el('summary',tr('Ручной выбор папки и установка хуков','Manual folder selection and hooks')),el('p',tr(cli('Для отдельного ключа проекта выполните python3 bridge.py connect, вставьте код и выберите папку. Проверьте доверие к командам в Settings → Hooks.'),cli('Run python3 bridge.py connect, paste the code and choose a folder. Check trusted commands in Settings → Hooks.'))),button(tr('Разовый код проекта','Single-use project code'),async()=>share(tr('Подключение проекта','Connect project'),(await api(path+'/pair',{})).code,tr(cli('Выполните python3 bridge.py connect и вставьте код. Он действует 10 минут.'),cli('Run python3 bridge.py connect and paste the code within 10 minutes.')))));
  list.push(details);
 }else{
  if(account.local){
   const [info,folders]=await Promise.all([api(path+'/diagnostics'),api('/api/local/folders')]).catch(()=>[]);
   if(projectId!==pid)return;
   if(info?.previous)folderSelector(list,p,folders,info);
   if(!info)list.push(el('p',tr('Не удалось проверить папку.','Couldn’t check the folder.'),'danger'))
  }
  if(!list.length)list.push(el('p',tr('Проверьте папку в Терминале на подключённом компьютере.','Check the folder in a terminal on the connected computer.')),el('code',cli('python3 bridge.py list')));
  const help=el('details');
  help.append(el('summary',tr('Настройка хуков Codex','Configure Codex hooks')),el('p',tr(cli('Выполните python3 bridge.py repair и проверьте Settings → Hooks. Поиск сеансов работает отдельно.'),cli('Run python3 bridge.py repair and check Settings → Hooks. Session discovery works independently.'))));
  list.push(help);
 }
 const sourcesButton=button(tr('Источники','Sources'),()=>showSources(p));
 sourcesButton.id='sourcesButton';
 list.push(sourcesButton);
 if(data?.paired||p.paired)list.push(button(tr('Отозвать ключ сборщика','Revoke collector key'),async()=>{if(confirm(tr('Отключить сборщик? Подключения по API и история сохранятся.','Disconnect the collector? API connections and history will remain.'))){await api(path+'/revoke',{});$('modal').close();await init(pid)}}));
 list.push(button(tr('Удалить проект из офиса','Remove project from office'),async()=>{if(confirm(tr('Удалить проект и его журнал из офиса? Локальные файлы проекта сохранятся.','Remove this project and its office history? Local project files will be kept.'))){await api(path+'/delete',{});$('modal').close();await init()}},'danger'));
 modal(p.name,list[0],...list.slice(1))
}
$('manage').onclick=act(manage);
const bg=new Image(),photo=new Image(),canvas=$('room'),ctx=canvas.getContext('2d');
let frame,redrawZoom,marks=[],lastScene='',mainOnMap=false,darkness=0;
let sceneryPausedAt=null,sceneryDelay=0;
let catSleep=0,catClock=0,catReturning=false;
let motionKey='',journeys=new Map(),resting=new Map(),meetingKey='',meetingStart=0,guests=null;
const departures=new Map();
let wing=new Map(),deskWalks=new Map();
function planDesks(notes,start,still){
 const next=wingLayout(notes,wing),walks=new Map();
 if(!still)notes.forEach((group,i)=>group.forEach((n,j)=>{
  const desk=next.get(n.id),old=deskWalks.get(n.id);
  const journey=journeys.get(n.id);
  if(!desk&&!wing.has(n.id)&&!old&&!journey)return;
  const guest=guests?.find(g=>g.id===n.id&&g.i===i);
  const [x,y]=guest?seats[guest.place]:people[i];
  const target=guest||!desk?{x,y}:desk;
  if(old&&old.x===target.x&&old.y===target.y){
   if(start<old.until)walks.set(n.id,old);
   return
  }
  const hit=marks.hits?.find(h=>h.note.id===n.id&&h.i===i);
  let origin=hit||{x:people[i][0],y:people[i][1]};
  let since=start+(!hit?Math.min(j,6)*150:0);
  if(journey){
   const remaining=travelTime(journey,start);
   if(remaining>=journey.route.duration)return; // planJourneys reroutes from the kitchen.
   const [x,y]=journey.route.path[0];
   origin={x,y};since=start+remaining*1000
  }
  if(origin.x===target.x&&origin.y===target.y)return;
  if(origin.x>=0&&target.x>=0&&!old)return;
  const route=wingWalk(origin,target);
  walks.set(n.id,{x:target.x,y:target.y,route,since,until:since+350+route.total*1.55})
 }));
 wing=next;deskWalks=walks
}
function planDepartures(overlay,start,reduced){
 const here=new Set([...overlay.notes.flat(),...(overlay.away||[])].map(n=>n.id));
 for(const [id,a] of departures){
  if(reduced||here.has(id)||a.until+350<=start)departures.delete(id)
 }
 if(reduced)return;
 const leaving=[];
 for(const hit of marks.hits||[]){
  const {note,i,index,slot,exiting}=hit;
  if(exiting||!note.id||here.has(note.id)||departures.has(note.id))continue;
  if(!overlay.finale&&!overlay.completed?.has(note.session))continue;
  leaving.push({...note,i,index,slot:slot??-1,route:exitRoute(hit)})
 }
 // Give each person a distinct arrival time at the shared doorway.
 let last=Math.max(start,...Array.from(departures.values(),a=>a.until));
 for(const a of leaving.sort((a,b)=>a.route.end-b.route.end)){
  const duration=a.route.end*1000;
  const until=Math.max(start+duration,last+260);
  departures.set(a.id,{...a,since:until-duration,until});
  last=until
 }
}
function travelTime(trip,t){
 const dt=(t-trip.since)/1000;
 return Math.min(trip.route.end,Math.max(0,trip.elapsed+(trip.returning?-dt:dt)))
}
function planJourneys(away,notes,start,still){
 const next=new Map(),slots=new Set();
 for(const a of away){
  const old=journeys.get(a.id);
  if(!old||old.i!==a.i)continue;
  const elapsed=still?old.route.end:travelTime(old,start);
  next.set(a.id,{...a,slot:old.slot,route:old.route,elapsed,since:still?start:Math.max(old.since,start)});
  slots.add(old.slot)
 }
 // Reverse the same path, even if a new assignment arrives mid-walk.
 if(!still)notes.forEach((group,i)=>group.forEach((n,index)=>{
  const old=journeys.get(n.id);
  if(!old||old.i!==i)return;
  let elapsed=travelTime(old,start),route=old.route;
  const desk=wing.get(n.id)||pose(i,'alone',0);
  if(elapsed>=route.duration&&(route.path[0][0]!==desk.x||route.path[0][1]!==desk.y)){
   route=kitchenRoute(i,old.slot,desk);
   elapsed+=route.duration-old.route.duration
  }
  if(elapsed>0){
   slots.add(old.slot);
   next.set(n.id,{...n,i,index,slot:old.slot,route,returning:true,elapsed,since:start})
  }
 }));
 let slot=0,delay=0;
 for(const a of away){
  if(next.has(a.id))continue;
  while(slots.has(slot))slot++;
  const origin=marks.hits?.find(h=>h.note.id===a.id&&h.i===a.i);
  const route=kitchenRoute(a.i,slot,origin);
  next.set(a.id,{...a,slot,route,since:still?start:start+delay,elapsed:still?route.end:0});
  slot++;delay+=180
 }
 journeys=next
}
function scene(visible,which,stamp,main=false,counts=[],overlay={notes:[],arrows:[]}){
 overlay={...overlay,deskLabels:roles,modelFor};
 mainOnMap=main||!!overlay.away?.some(a=>a.owner)&&!visible.has(0);
 if(main)visible=new Set([...visible,0]);
 const key=[rev,detailEpoch,projectId,$('session').value,$('channel').value,[...visible],which,stamp,innerWidth,demo,main,...counts,JSON.stringify(overlay),playing,replay?.running].join('|');
 if(!bg.naturalWidth||!photo.naturalWidth||!bg.complete||!photo.complete||key===lastScene)return;
 lastScene=key;cancelAnimationFrame(frame);
 const start=performance.now(),reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
 const instance=[projectId,demo,rev,detailEpoch,$('session').value,$('channel').value].join('/');
 if(instance!==motionKey){
  journeys.clear();departures.clear();resting.clear();wing.clear();deskWalks.clear();
  if(!overlay.returnToOverview)marks=[];
  motionKey=instance;meetingKey='';guests=null
 }
 guests=overlay.participants?meetingSeats(overlay.participants,guests||[],start):null;
 const movement=[which,stamp].join('/');
 if(movement!==meetingKey){meetingStart=start;meetingKey=movement}
 const still=reduced||demo&&!playing||!!replay&&!replay.running,duration=which==='alone'||still?0:1750;
 if(still)sceneryPausedAt??=start;
 else if(sceneryPausedAt!==null){
  sceneryDelay+=start-sceneryPausedAt;
  sceneryPausedAt=null
 }
 planDepartures(overlay,start,reduced||!!replay&&still);
 const exiting=[...departures.values()];
 const first=Math.min(...exiting.map(a=>a.until)),last=Math.max(...exiting.map(a=>a.until));
 const close=last+350;
 const from=darkness,to=overlay.lightsOff?1:0;
 const fade=from===to||still&&!exiting.length?0:to?950:400;
 const fadeStart=to?Math.max(start,close):start;
 const sleepFrom=catSleep;
 if(!sleepFrom)catReturning=false;
 if(sleepFrom===1)catReturning=true;
 const away=overlay.away||[];
 planDesks(overlay.notes,start,still);
 planJourneys(away,overlay.notes,start,still);
 resting=new Map(overlay.notes.flatMap((list,i)=>list.some(n=>n.waiting)?[[i,resting.get(i)??start]]:[]));
 const busy=visible.size||away.length||overlay.arrows.length;
 let previous=-Infinity,displayWidth;
 function draw(t){
  const x=duration?clamp((t-meetingStart)/duration):1;
  const progress=fade?clamp((t-fadeStart)/fade):1;
  const leaving=t<close;
  // Keep the cat and weather moving at a lower frame rate in an empty office.
  if(x<1||t-previous>(busy||leaving||progress<1||catSleep!==to?40:90)||still){
   darkness=from+(to-from)*ease(progress);
   // Pause the aisle circuit from takeoff to landing, even across scene refreshes.
   const elapsed=Math.max(0,t-fadeStart);
   catSleep=still&&!leaving?to:clamp(sleepFrom+elapsed/(to?2100:-1250));
   if(!catSleep&&!still)catClock+=(t-Math.max(start,previous))/1000;
   previous=t;
   const rest=Object.fromEntries([...resting].map(([i,since])=>[i,still?1:ease(clamp((t-since)/740))]));
   const trips=[],returning=new Set(),arrived={};
   // A changing group must not send seated participants back to their desks.
   for(const guest of guests||[])arrived[guest.id]=duration?clamp((t-guest.since)/duration):1;
   for(const a of journeys.values()){
    const elapsed=travelTime(a,t);
    if(a.returning){
     if(!elapsed){
      arrived[a.id]=clamp((t-a.since-a.elapsed*1000)/1200);
      continue
     }
     returning.add(a.id)
    }
    trips.push({...a,elapsed,p:leavePose(a.i,elapsed,a.slot,a.returning,a.route)})
   }
   const outgoing=exiting.filter(a=>t<a.until).map(a=>{
    const elapsed=Math.max(0,(t-a.since)/1000);
    return {...a,elapsed,p:exitPose(a.route,elapsed)}
   });
   const door=leaving?ease(clamp(Math.min((t-first+710)/360,(close-t)/350))):0;
   const walkers=new Map();
   for(const [id,walk] of deskWalks){
    if(t<walk.until&&!returning.has(id))walkers.set(id,walkingPose(walk.route,clamp((t-walk.since)/(walk.until-walk.since))))
   }
   const traveling=trips.concat(outgoing);
   const west=wingWidth(wing,[...walkers.values(),...traveling.map(a=>a.p)]);
   const width=west+roomWidth(traveling);
   if(canvas.width!==width){
    canvas.width=width;displayWidth=0;
    canvas.style.minWidth=width>officeWidth+2*kitchenWidth?Math.round(width*.34)+'px':''
   }
   const desks=new Set(visible);
   const notes=overlay.notes.map((group,i)=>{
    const seated=group.filter(n=>!returning.has(n.id));
    if(group.length&&!seated.length)desks.delete(i);
    return seated
   });
   // Measure once per scene or backing-size change, never on every animation frame.
   displayWidth ||= expanded?Math.min(canvas.clientWidth,canvas.clientHeight*width/canvas.height):canvas.clientWidth;
   const scale=displayWidth/width;
   const sceneryTime=Math.max(0,(sceneryPausedAt??t)-sceneryDelay)/1000;
   marks=paint(ctx,bg,photo,desks,which,x,scale<.44,main,counts,{...overlay,lightTheme,west,wing,walkers,scale,guests,notes,away:trips,rest,darkness,arrived,departures:outgoing,door,sceneryTime,catSleep,catClock,catReturning},still?0:t/1000);
   if(!leaving)departures.clear()
  }
  if(!still||x<1||progress<1||leaving)frame=requestAnimationFrame(draw)
 }
 // Rescale the existing scene without refreshing chats or restarting trips.
 redrawZoom=()=>{
  displayWidth=0;
  previous=-Infinity;
  cancelAnimationFrame(frame);
  draw(performance.now())
 };
 draw(start)
}
bg.onload=photo.onload=()=>{if(account?.name)render()};
bg.src='/assets/room.webp';photo.src='/assets/people.webp';
const mapView=$('map');
let expanded=false;
function setExpanded(on){
 if(expanded===on)return;
 expanded=on;
 document.body.classList.toggle('expanded',on);
 $(on?'exitZoom':'zoom').focus({preventScroll:true});
 redrawZoom?.()
}
$('zoom').onclick=async()=>{
 // Keep the viewport-sized view when the browser denies native fullscreen.
 setExpanded(true);
 try{await mapView.requestFullscreen?.()}catch{}
};
async function exitZoom(){
 if(document.fullscreenElement===mapView){
  try{await document.exitFullscreen()}catch{return}
 }
 setExpanded(false)
}
$('exitZoom').onclick=exitZoom;
window.addEventListener('fullscreenchange',()=>setExpanded(document.fullscreenElement===mapView));
window.addEventListener('keydown',e=>{if(expanded&&e.key==='Escape')exitZoom()});
window.addEventListener('resize',()=>{if(expanded)redrawZoom?.();else if(account?.name)render()});
function filterRole(i){if(demo)return;missions.select(false);roleFilter=roleFilter===i?-1:i;render()}
function agentAt(x,y){
 const hits=marks.hits||[];
 const signal=hits.find(({warning:w})=>w&&Math.abs(x-w[0])<w[2]/2&&Math.abs(y-w[1])<w[3]/2);
 if(signal)return signal;
 const label=hits.find(({cap})=>cap&&Math.abs(x-cap[0])<cap[2]/2&&Math.abs(y-cap[1])<cap[3]/2);
 if(label)return label;
 return hits.filter(h=>Math.hypot(x-h.x,y-h.y)<h.r).sort((a,b)=>
   Math.hypot(x-a.x,y-a.y)-Math.hypot(x-b.x,y-b.y))[0]
}
function activityRows(view,board){
 const {note:n,i}=view;
 if(view.demo){
  const result=[];
  for(let k=0;k<=view.step;k++){
   const notes=demoWork(k).notes;
   const item=n.id?notes.flat().find(member=>member.id===n.id):notes[i][view.index];
   if(item)result.unshift({stamp:k*4.5,label:item.text,kind:'event'})
  }
  return result
 }
 if(!board||!n.session)return [];
 const events=board.rows.filter(e=>e.session===n.session&&(n.source==='report'
  ?e.source==='report'&&e.ticket===n.ticket&&(e.role===i||e.target===i)
  :(e.source==='mac'||e.source==='api')&&identity(e)===n.id));
 const rows=events.map(e=>e.source==='api'?{stamp:e.stamp,kind:'event',source:sourceLabel(e),label:apiLabel(e)}:({stamp:e.stamp,kind:'event',source:e.source==='mac'?tr('Хук Codex','Codex hook'):tr('Отчёт','Report'),
   label:(e.role>=0&&e.target>=0?roles[e.role]+' · ':'')+(descriptions[e.event]||e.event)+(e.target>=0?' '+roles[e.target]:'')}));
 if(n.source!=='report'&&n.source!=='api'&&!view.localRows.length){
  const e=board.snapshot?.items.find(e=>e.session===n.session&&identity(e)===n.id);
  if(e&&e.stamp&&actions[e.action])rows.push({kind:'event',stamp:e.stamp,label:e.activity||(en?actionEN:actions)[e.action],source:tr('Последний сигнал','Last signal')})
 }
 return [...view.localRows,...rows].filter(r=>r.stamp>board.now-86400).sort((a,b)=>b.stamp-a.stamp).slice(0,100)
}
function duration(seconds){
 if(seconds<1)return tr('< 1 с','< 1 s');
 const s=Math.floor(seconds),m=Math.floor(s/60);
 return (m?m+tr(' мин ',' min '):'')+s%60+tr(' с',' s')
}
function drawOperations(view,rows,message){
 const key=JSON.stringify([message,view.busy,translationRevision,rows]);
 if(view.key===key)return;
 view.key=key;
 const parts=[],time=t=>new Date(t*1000).toLocaleTimeString((en?'en-GB':'ru-RU'),{hour12:false});
 let date='';
 for(const op of rows){
  const day=view.demo?tr('Симуляция · от начала сценария','Simulation · elapsed'):new Date(op.stamp*1000).toLocaleDateString((en?'en-GB':'ru-RU'),{day:'numeric',month:'long',year:'numeric'});
  if(day!==date){parts.push(el('div',day,'opDate'));date=day}
  const send=op.dispatch&&messageView(op.dispatch);
  const comment=op.kind==='commentary'||!!send;
  const row=el('div',null,comment?'opRow opComment':'opRow'),info=el('div');
  row.append(el('time',view.demo?'+'+op.stamp.toLocaleString((en?'en-GB':'ru-RU'))+tr(' с',' s'):time(op.stamp)),info);
  if(send)info.append(el('b',send.route),el('div',send.body));
  else if(comment)info.append(el('b',tr('Сообщение агента','Agent message')),el('div',prose(op.label)));
  else info.append(el('b',agentCopy(op.label)+(op.added!=null?' · +'+op.added+' −'+op.removed:'')));
  let detail=op.source||'';
  if(op.kind==='call'){
   if(op.end!=null){
    const midnight=new Date(op.stamp*1000).toDateString()!==new Date(op.end*1000).toDateString();
    const day=midnight?new Date(op.end*1000).toLocaleDateString((en?'en-GB':'ru-RU'))+' ':'';
    detail=(op.reply?tr('Ответ в ','Reply at '):tr('Окончание в ','Ended at '))+day+time(op.end)+' · '+duration(op.end-op.stamp)
   }else detail=tr('Зафиксировано начало','Start recorded')
  }else if(op.kind==='result'&&!send)detail=op.label==='Ответ без данных о вызове'?tr('Известно только время ответа','Only response time known'):tr('Начало не найдено в журнале','Start missing in log');
  if(send)info.append(el('div',send.status,op.dispatch.status==='failed'?'opMeta danger':'opMeta'));
  if(op.outcome)info.append(el('div',agentCopy(op.outcome),op.outcome==='Правки применены'?'opMeta success':'opMeta danger'));
  if(op.code!=null)detail=[detail,tr('Код выхода ','Exit code ')+op.code].filter(Boolean).join(' · ');
  if(detail)info.append(el('div',detail,op.code?'opMeta danger':'opMeta'));
  if(send){
   const {sender,recipients}=op.dispatch;
   for(const peer of recipients){
    const fromMe=identity(sender)===view.note.id;
    if(fromMe||identity(peer)===view.note.id){
     const thread=button(tr('Чат · ','Chat · ')+nickname(fromMe?peer:sender),()=>openChat([sender,peer]),'openThread');
     thread.dataset.focus=['thread',op.stamp,identity(sender),identity(peer)].join(':');
     info.append(thread)
    }
   }
  }
  parts.push(row)
 }
 view.count.textContent=String(rows.length);
 view.message.textContent=message;
 if(!parts.length)parts.push(el('p',view.busy?tr('Загрузка истории…','Loading history…'):tr('Для этого агента пока нет записей.','No entries for this agent yet.'),'opEmpty'));
 const offset=view.list.scrollTop||0,keyBefore=document.activeElement?.dataset.focus;
 view.list.replaceChildren(...parts);
 view.list.scrollTop=offset;
 if(keyBefore?.startsWith('thread:'))focusControl(keyBefore)
}
function workLabel(e){
 return e?.seconds==null?'':tr('Время работы · ','Work time · ')+(e.running?'≈ ':'')+workDuration(e.seconds)
}
let times=new Map(),sessionState=new Map();
let loopSignals=new Map(),loopCutoff=0;
function updateLoops(projectState,state){
 const next=new Map();
 // Track transitions before filtering so a resize or chat selection won't replay the fidget.
 if(localAccess())for(const item of projectState.current){
  const loop=item.loop;
  const key=memberKey(item),previous=loopSignals.get(key);
  if(['approval','input'].includes(item.status)||['approval','input','agents'].includes(item.action)){
   next.set(key,{pausedAt:data.now});
   continue
  }
  if(previous?.pausedAt&&(!loop||loop.lastAt<=previous.pausedAt)){
   next.set(key,previous);
   continue
  }
  if(!loop||!['active','recent'].includes(item.status)||!['log','runtime'].includes(item.source))continue;
  if(!['yellow','red'].includes(loop.level)||!['edit_check','command','read','search','tool'].includes(loop.kind)||
     !Number.isSafeInteger(loop.attempts)||loop.attempts<3||!Number.isFinite(loop.durationSeconds)||
     loop.durationSeconds<0||loop.durationSeconds>900||!Number.isFinite(loop.lastAt)||
     loop.lastAt<=loopCutoff||loop.lastAt>data.now+30||data.now-loop.lastAt>=180)continue;
  if(loop.level==='red'&&(!Number.isSafeInteger(loop.sameErrorCount)||loop.sameErrorCount<5||loop.sameErrorCount>loop.attempts))continue;
  const continuing=previous?.turn===item.turn&&previous?.since!=null;
  const since=loop.level==='red'?(continuing?previous.since:performance.now()):null;
  next.set(key,{loop,turn:item.turn,since})
 }
 loopSignals=next;
 for(const note of state.overlay.notes.flat()){
  const signal=next.get(note.session+':'+note.id);
  if(signal?.loop&&!note.waiting&&['log','runtime'].includes(note.source)){
   note.loopLevel=signal.loop.level;
   note.loopSince=signal.since
  }
 }
}
function loopTitle(level){
 return level==='red'?tr('Повторяется одна ошибка','Same error keeps recurring'):tr('Возможное зацикливание','Possible loop')
}
function showLoop(view,loop){
 const key=loop?JSON.stringify([en,loop]):'';
 if(view.loopKey===key)return;
 view.loopKey=key;
 const box=view.warning;
 box.hidden=!loop;
 if(!loop){box.replaceChildren();return}
 const {level,kind,attempts,sameErrorCount,tokens,durationSeconds}=loop;
 const label={edit_check:tr('Правка и проверка','Edit and check'),command:tr('Команда','Command'),
   read:tr('Чтение файла','File read'),search:tr('Поиск','Search'),tool:tr('Вызов инструмента','Tool call')}[kind];
 const rules=new Intl.PluralRules('ru');
 const form=(n,one,few,many)=>({one,few}[rules.select(n)]||many);
 const number=n=>n.toLocaleString(en?'en-GB':'ru-RU');
 const count=number(attempts)+' '+tr(form(attempts,'попытка','попытки','попыток')+' за ','attempts in ');
 const parts=[el('b',loopTitle(level)),el('div',label+' · '+count+duration(durationSeconds))];
 if(level==='red'){
  const n=number(sameErrorCount);
  parts.push(el('div',tr('Одна и та же ошибка возникла '+n+' '+form(sameErrorCount,'раз','раза','раз')+' подряд.',
    'The last '+n+' attempts failed with the same error.')))
 }
 if(Number.isSafeInteger(tokens)&&tokens>=0)parts.push(el('small',
   tr('Расход за это время по всему сеансу','Session usage during this period')+' · '+number(tokens)+' '+
   tr(form(tokens,'токен','токена','токенов'),tokens===1?'token':'tokens')));
 box.dataset.level=level;
 box.replaceChildren(...parts)
}
function showAgentState(view,note){
 const key=view.demo?view.note.id:view.note.session+':'+view.note.id;
 const item=sessionState.get(key);
 const status=item?memberStatus(item):note?.status;
 const measured=times.get(key);
 const count=measured?.tokenCount;
 const tokens=count==null?'—':count.toLocaleString(en?'en-US':'ru-RU')+(measured.tokenPartial?tr(' (неполные данные)',' (partial)'):'');
 const signal=item?.stamp?tr('Последний сигнал · ','Last signal · ')+new Date(item.stamp*1000).toLocaleTimeString(en?'en-GB':'ru-RU'):'';
 view.info.textContent=[status&&describeStatus(status),workLabel(measured),tr('Токены · ','Tokens · ')+tokens,signal].filter(Boolean).join(' · ');
 if(view.warning)showLoop(view,note&&!note.waiting&&['log','runtime'].includes(note.source)&&loopSignals.get(key)?.loop);

 const nodes=[];
 if(note?.dispatch&&!note.waiting)nodes.push(el('b',note.dispatch.route),el('div',note.dispatch.body),el('div',note.dispatch.status));
 else if(note?.text)nodes.push(el('b',note.text));
 for(const [name,value] of note?.details||[]){
  if(value!==note.text&&(note.waiting||value!==note.dispatch?.body))nodes.push(el('div',name+' · '+value))
 }
 view.focus.hidden=!nodes.length;
 view.focus.replaceChildren(...nodes)
}
async function refreshAgent(state){
 const view=openedAgent;
 if(!view||view.demo||!$('modal').open||view.project!==projectId)return;
 const n=view.note;
 if(!data)return;
 if(state&&!view.mission){
  const current=state.overlay.notes.flat().find(v=>v.session===n.session&&v.id===n.id&&
   (n.source!=='report'||v.ticket===n.ticket&&state.overlay.notes[view.i].includes(v)));
  showAgentState(view,current);
  const item=sessionState.get(n.session+':'+n.id);
  if(item&&n.source!=='report'){
   const group=state.overlay.notes[seat(item)];
   const index=group?.findIndex(note=>note.session===n.session&&note.id===n.id);
   $('modalTitle').textContent=memberName(item)+(group?.length>1&&index>=0?' №'+(index+1):'')+' · '+nickname(item)
  }
 }
 if(view.busy)return;
 const local=localAccess()&&!['report','api'].includes(n.source)&&n.session&&n.id;
 let status=local?tr('Местное время · до 100 записей за 24 часа','Local time · up to 100 entries in 24 hours'):tr('Местное время · доступные события за 24 часа','Local time · available events in 24 hours');
 if(local){
  view.busy=true;
  if(!view.key)drawOperations(view,activityRows(view,data),status);
  try{
   const result=await api('/api/projects/'+view.project+'/operations/'+encodeURIComponent(n.session)+'/'+encodeURIComponent(n.id));
   if(openedAgent!==view||!$('modal').open||projectId!==view.project||!data)return;
   view.localRows=result.rows
  }catch(error){
   if(view!==openedAgent)return;
   if([403,404].includes(error.status))return denyDetails();
   status=tr('Не удалось обновить историю. Повторим автоматически.','Could not refresh history. Retrying automatically.')}
  finally{view.busy=false}
 }else view.localRows=[];
 if(openedAgent===view&&$('modal').open)drawOperations(view,activityRows(view,data),status)
}
function operationWindow(label,...content){
 const head=el('div',null,'row opHead');
 const count=el('span','0'),list=el('div',null,'opList'),message=el('div','','opHint');
 list.tabIndex=0;
 head.append(el('b',tr('История операций','Operation history')),count);
 if(demo&&playing){playing=false;render()}
 modal(label,...content,head,message,list);
 $('modal').classList.toggle('agentWindow',true);
 return {count,message,list}
}
function openAgent({label,i,note,index=0,stage,returnTo}){
 const meta=el('div',null,'agentMeta'),focus=el('div',null,'agentFocus');
 meta.append(dot(i),demo?tr('Симуляция','Simulation'):note.source==='report'?tr('Отчёт · ','Report · ')+note.ticket:
   [project()?.name,note.id&&'ID '+note.id.slice(0,6)].filter(Boolean).join(' · '));
 const info=el('span'),origin=returnTo||document.activeElement?.dataset.focus;
 const warning=demo||stage?null:el('div',null,'agentLoop');
 if(warning){warning.role='status';warning.ariaAtomic='true'}
 meta.append(el('span',sourceLabel(note),'agentSource'),info);
 const controls=operationWindow(label,meta,...[stage,warning].filter(Boolean),focus);
 const view=openedAgent={mission:!!stage,i,note,index,project:projectId,demo,step,...controls,focus,info,warning,origin,localRows:[]};
 showAgentState(view,note);
 if(demo)drawOperations(view,activityRows(view), tr('Пример · шаг ','Example · step ')+(step+1)+tr(' из ',' of ')+demoSteps.length);
 else refreshAgent()
}
function openCat(){
 const asleep=marks.cat.curl>.7;
 const view=operationWindow(tr('Офисный кот','Office cat'));
 // Repeat the cat's routine every three hours so reopening keeps past timestamps.
 const now=Math.floor(Date.now()/1000),cycle=3*3600;
 const rows=[
  [3,tr('Поел','Had a snack')],
  [10,tr('Походил по офису','Went for a stroll around the office')],
  [12,tr('Походил по клавиатуре','Walked across the keyboard')],
  [75,tr('Поспал','Took a nap')],
  [81,tr('Покакал','Pooped')],
  [87,tr('Обоссал сумку человека','Pissed on a human’s bag')],
  [88,tr('Сделал вид, что так и было','Pretended it was already like that')],
  [89,tr('Почесал ухо','Scratched his ear')],
  [135,tr('Поспал','Took a nap')]
 ].map(([minute,label])=>({stamp:now-(now-minute*60)%cycle,label,kind:'event'}));
 rows.sort((a,b)=>b.stamp-a.stamp);
 rows.unshift({stamp:now,kind:'event',label:asleep?tr('Мурлыкнул во сне','Purred in his sleep'):tr('Мурлыкнул','Purred')});
 drawOperations(view,rows,tr('Со слов кота','According to the cat'))
}
function catAt(x,y){
 const cat=marks.cat;
 if(!cat)return false;
 // Match the position and rotation of the last painted frame, including the jump.
 const dx=x-cat.x,dy=y-cat.y+cat.lift;
 if(cat.curl>.5)return Math.hypot(dx,dy)<Math.max(44,cat.r);
 const c=Math.cos(cat.angle),s=Math.sin(cat.angle);
 const along=dx*c+dy*s,across=dy*c-dx*s;
 return Math.hypot(dx,dy)<cat.r||Math.abs(across)<34&&along> -70&&along<54
}
function canvasHit(e){
 const b=canvas.getBoundingClientRect();
 return [(e.clientX-b.left)*canvas.width/b.width-(marks.west||0),(e.clientY-b.top)*1024/b.height]
}
canvas.onpointermove=e=>{const [x,y]=canvasHit(e);canvas.style.cursor=agentAt(x,y)||arrowAt(x,y)||catAt(x,y)?'pointer':''};
canvas.onclick=e=>{
 if(replay)return;
 const [x,y]=canvasHit(e),hit=agentAt(x,y);
 if(hit)return openAgent(hit);
 const edge=arrowAt(x,y);
 if(edge)return openChat(endpoints(edge));
 if(catAt(x,y))return openCat();
 const i=marks.findIndex(([a,d,w,h])=>Math.abs(x-a)<w/2&&Math.abs(y-d)<h/2);
 if(i===0&&mainOnMap)return notify(tr('Product owner · основной сеанс Codex','Product owner · main Codex session'));
 if(i>=0)filterRole(i);else{let j=people.findIndex(([,,,[a,d,w,h]])=>x>a&&x<a+w&&y>d&&y<d+h);if(j===0&&mainOnMap)return notify(tr('Product owner · основной сеанс Codex','Product owner · main Codex session'));if(j>=0)filterRole(j)}
};
let tickWork,clockUpdated=0;
// Follow only explicit parent relationships within this project. Keep the
// original session on every record for history, stops and time accounting.
function chatRoots(items,rows){
 const parents=new Map(),roots=new Map();
 for(const e of [...items,...rows]){
  if(!e.actor||e.actor===e.session||['report','stream'].includes(e.source))continue;
  const previous=parents.get(e.actor);
  parents.set(e.actor,previous&&previous!==e.session?e.actor:e.session)
 }
 for(const id of parents.keys()){
  let key=id;
  const seen=new Set();
  while(parents.has(key)&&!seen.has(key)){
   seen.add(key);
   key=parents.get(key)
  }
  if(!seen.has(key))roots.set(id,key)
 }
 return e=>['report','stream'].includes(e.source)?e.session:roots.get(e.session)||e.session
}
function finishedChats(state,rows,chatId){
 const ended=new Set(state.ended),starts=new Map();
 // The event window can outlive the snapshot that closed a chat. Remember
 // only the last opening hook, so a gap cannot restart an old clock.
 for(const e of rows){
  if(e.source!=='mac'||!['UserPromptSubmit','SubagentStart'].includes(e.event))continue;
  const id=chatId(e);
  if(!starts.has(id))starts.set(id,e.seq??e.stamp)
 }
 for(const e of state.active)if(e.source==='mac')ended.delete(chatId(e));
 for(const [id,start] of finishedStarts)if(starts.get(id)===start)ended.add(id);
 // A parent can finish before a nested agent. Wait for the whole chat.
 for(const e of state.sessionRows)if(e.status!=='idle')ended.delete(chatId(e));
 finishedStarts.clear();
 for(const [id,start] of starts)if(ended.has(id))finishedStarts.set(id,start);
 return ended
}
function sessionOptions(items,rows,chatId=chatRoots(items,rows)){
 const groups=new Map(),prefixes=new Map();
 function groupFor(e){
  const id=chatId(e),prefix=id.slice(0,6);
  if(!groups.has(id)){
   prefixes.set(prefix,(prefixes.get(prefix)||0)+1);
   groups.set(id,{id,stamp:0})
  }
  const group=groups.get(id);
  group.stamp=Math.max(group.stamp,e.stamp||0);
  return group
 }
 for(const e of items){
  const group=groupFor(e);
  if(e.session!==group.id)continue;
  if(!e.actor)group.main=e;
  else if(e.assignment&&['active','recent'].includes(e.status))group.child ||= e
 }
 for(const e of rows)groupFor(e).event ||= e;
 const labels=new Map();
 for(const [id,{main,child,event,stamp}] of groups){
  const prefix=id.slice(0,6);
  const external=['stream','report'].includes(event?.source);
  const current=main&&['recent','active'].includes(main.status);
  const assignment=child&&(!main||current&&main.turn&&main.turn===child.turn)?child.assignment:'';
  const task=main?.sessionTitle||(current&&(main.step||main.progress))||assignment||'';
  let title=task.replace(/^(?:цель|goal)\s*:\s*/i,'').replace(/\s+/g,' ').trim();
  if(title.length>56){
   const space=title.lastIndexOf(' ',55);
   title=title.slice(0,space>30?space:55)+'…'
  }
  if(event?.source==='api'||main?.tool&&main.tool!=='codex'){
   const source=sourceLabel(main||event);
   if(title!==source)title=[source,title].filter(Boolean).join(' · ')
  }
  if(external)title=[event.source==='stream'?'CLI':roles[event.role],descriptions[event.event],roles[event.target]].filter(Boolean).join(' · ');
  if(!title){
   const time=stamp&&new Date(stamp*1000).toLocaleString(en?'en-GB':'ru-RU',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
   title=tr('Без названия','Untitled')+(time?' · '+time:'')
  }
  const ticket=main?.ticket||(!main||event?.turn===main.turn?event?.ticket:'');
  labels.set(id,[prefixes.get(prefix)>1?id:prefix,ticket,title].filter(Boolean).join(' · '))
 }
 return labels
}
function followNewTask(state,rows,chatId,ended,labels){
 const select=$('session');
 let newest;
 // A prompt and a snapshot can announce the same task on separate polls.
 // Remember completed turns too, so late records cannot steal manual focus.
 function observe(e,key,live){
  if(knownTasks.has(key)||e.stamp>data.now+2)return;
  knownTasks.add(key);
  if(!live||ended.has(e.session)||e.stamp<lastTaskStamp||e.stamp<data.now-180||
     lastFeed!==null&&e.stamp<lastFeed-15)return;
  if(!newest||e.stamp>newest.stamp)newest=e
 }
 const root=e=>!e.actor&&chatId(e)===e.session;
 const turnKey=e=>e.session+':'+e.turn;
 for(const e of rows){
  if(!root(e))continue;
  const start=e.source==='mac'&&e.event==='UserPromptSubmit'||e.source==='stream'&&e.event==='turn.started'||
   e.source==='api'&&e.event==='start'&&state.current.some(item=>!item.actor&&item.session===e.session);
  if(!start)continue;
  observe(e,e.turn?turnKey(e):e.session+':start:'+(e.seq??e.stamp),true)
 }
 for(const e of state.sessionRows){
  if(!root(e))continue;
  const live=state.current.includes(e);
  if(e.turn)observe(e,turnKey(e),live);
  else if(live)observe(e,e.session,true);
  // Runtime may briefly omit a turn ID. A gap alone is not a new task.
  if(live)knownTasks.add(e.session);
  else if(e.status==='idle')knownTasks.delete(e.session)
 }
 const restored=lastFeed===null&&(select.value||$('channel').value||roleFilter>=0);
 lastFeed=data.now;
 const finished=followedChat&&followedChat===select.value&&ended.has(followedChat);
 if(!finished&&(!newest||restored))return false;
 followedChat=restored?'':newest?.session||'';
 if(followedChat){
  lastTaskStamp=newest.stamp;
  for(const reveal of showMetricPanels)reveal()
 }
 select.value=followedChat;
 select.title=labels.get(followedChat)||'';
 resetChatFilters();
 return !followedChat
}
function updateSessions(state,rows,chatId,ended){
 const select=$('session'),selected=select.value;
 const labels=sessionOptions(state.sessionRows,rows,chatId);
 if(selected&&!labels.has(selected))labels.set(selected,selected.slice(0,6)+' · '+tr('Нет данных','No data'));
 const live=new Set(state.active.map(chatId).filter(id=>!ended.has(id)));
 const other=new Set(rows.filter(e=>['stream','report'].includes(e.source)).map(chatId));
 const groups=[tr('С активностью','With activity'),tr('Другие чаты','Other chats'),tr('CLI и отчёты','CLI and reports')];
 const choices=[['',tr('Все чаты','All chats'),'']];
 for(const [index,group] of groups.entries()){
  for(const [id,label] of labels){
   if((other.has(id)?2:live.has(id)?0:1)===index)choices.push([id,label,group])
  }
 }
 if(select.options.length!==choices.length||choices.some(([id,label,group],i)=>{
  const opt=select.options[i];
  return opt.value!==id||opt.textContent!==label||(opt.parentElement?.label||'')!==group
 })){
  const nodes=[new Option(choices[0][1],'')];
  for(const [id,label,group] of choices.slice(1)){
   if(nodes.at(-1).label!==group){
    const block=el('optgroup');block.label=group;nodes.push(block)
   }
   nodes.at(-1).append(new Option(label,id))
  }
  select.replaceChildren(...nodes);
  select.value=selected
 }
 select.title=labels.get(selected)||'';
 return labels
}
// Count visible chats before measuring. A start event can precede the
// first counters, and nested agents can have their own session IDs.
function metricChats(items,rows=[],chatId=chatRoots(items,rows)){
 return new Set([...items,...rows].map(chatId))
}
function showWorkTimes(people,cleared=false,chats=metricChats(people)){
 // Keep individual times for the session cards and operation history.
 times=new Map(people.map(e=>[demo?e.actor:memberKey(e),e]));
 const chat=$('session').value||(chats.size===1&&chats.values().next().value);
 $('tokenScope').textContent=$('workScope').textContent=demo?tr('Симуляция','Simulation'):
  chat?tr('Чат ','Chat ')+chat.slice(0,6):tr('Все чаты','All chats');
 if(chats.size>1){
  tickWork=null;
  $('workList').replaceChildren();
  $('tokenList').replaceChildren();
  $('workHint').hidden=$('tokenHint').hidden=false;
  $('workHint').textContent=$('tokenHint').textContent=tr('Выберите чат рядом с названием проекта.','Choose a chat next to the project name.');
  return
 }
 const groups=new Map();
 for(const e of people){
  const owner=ownerRole(e);
  // Mapped profiles share a role. In Simulation the index can be a borrowed desk.
  const profile=(e.role<0||demo)&&e.roleName;
  const key=profile?'profile:'+profile:owner?'owner':e.role;
  if(!groups.has(key))groups.set(key,{
   name:profile||roles[e.role]||(owner?'Product owner':tr('Роль не указана','Unknown role')),
   color:owner?0:e.role,seconds:null,running:0,missing:0,tokens:null,missingTokens:0
  });
  const group=groups.get(key);
  if(e.tokenCount==null||e.tokenPartial)group.missingTokens++;
  if(e.tokenCount!=null)group.tokens=(group.tokens??0)+e.tokenCount;
  if(e.seconds==null){group.missing++;continue}
  group.seconds=(group.seconds??0)+e.seconds;
  if(e.running)group.running++
 }
 const totals=[...groups.values()];
 function ranking(list,values,format){
  values.sort((a,b)=>(b.total??-1)-(a.total??-1)||a.name.localeCompare(b.name));
  const max=values[0]?.total||1;
  list.replaceChildren(...values.map(g=>{
   const row=el('div',null,'workRow'),label=el('div');
   label.append(dot(g.color),el('b',g.name));
   if(g.missing&&g.total!=null)label.append(el('span',tr('неполные данные','partial data')));
   const bar=el('div',null,'workBar'),fill=el('div');
   fill.style.width=(100*(g.total??0)/max)+'%';
   fill.style.background=palette[g.color]||'#a39683';
   bar.append(fill);
   row.append(label,bar,el('b',(g.running?'≈ ':'')+format(g.total),g.running?'counting':''));
   return row
  }))
 }
 const numbers=new Intl.NumberFormat(en?'en-US':'ru-RU');
 ranking($('tokenList'),totals.map(g=>({name:g.name,color:g.color,total:g.tokens,missing:g.missingTokens})),
  n=>n==null?'—':numbers.format(n));
 $('tokenHint').textContent=cleared?'':demo?tr('Пример на конец текущего этапа.','Example through the end of this stage.'):
  !totals.length?tr('Пока нет данных о расходе токенов.','No token usage recorded yet.'):
  totals.some(g=>g.tokens==null)?tr('Прочерк означает, что источник не передал расход токенов.','A dash means the source did not report token usage.'):'';
 $('tokenHint').hidden=!$('tokenHint').textContent;
 function draw(elapsed){
  // Each active agent adds one second per second, including parallel work.
  for(const g of totals)g.total=g.seconds==null?null:g.seconds+elapsed*g.running;
  ranking($('workList'),totals,workDuration)
 }
 draw(0);
 tickWork=totals.some(g=>g.running)?draw:null;
 $('workHint').textContent=cleared?'':!people.length?tr('Пока нет данных о времени работы.','No work time recorded yet.'):
  demo?tr('Пример на конец текущего этапа.','Example through the end of this stage.'):
  [tickWork&&tr('≈ Время текущей работы уточняется по журналу.','≈ Ongoing work is estimated until confirmed.'),
   totals.some(g=>g.seconds==null)&&tr('Прочерк означает, что данных недостаточно.','A dash means there is not enough data.')].filter(Boolean).join(' ');
 $('workHint').hidden=!$('workHint').textContent
}
function showTeam(visible,notes,latest=new Map(),cleared=false){
 const team=$('roster'),scope=[rev,projectId,demo,$('channel').value,$('session').value].join('|');
 $('teamHint').hidden=cleared;
 if(cleared){team.replaceChildren();return}
 const offsets=team.dataset.scope===scope?Array.from(team.children,card=>card.scrollTop):[];
 const pageY=offsets.some(Boolean)?window.scrollY:null;
 team.dataset.scope=scope;
 const entries=Array.from(sessionState.values());
 const headings=roles.slice();
 if(notes[0]?.some(n=>n.generic)||entries.some(e=>e.role<0&&!ownerRole(e)))headings.push(tr('Другие роли','Other roles'));
 team.replaceChildren(...headings.map((nameOfRole,k)=>{
  const generic=k===roles.length,i=generic?0:k;
  const owner=!generic&&i===0&&mainOnMap,role=owner?'Product owner':nameOfRole;
  const group=(notes[i]||[]).filter(n=>!!n.generic===generic);
  const card=el('div',null,visible.has(i)||group.length?'desk hot':'desk');
  const filter=button('',()=>filterRole(i),'roleFilter');
  filter.dataset.focus='role:'+k;
  filter.disabled=generic||owner||demo;
  filter.ariaPressed=String(roleFilter===i);
  filter.append(dot(i),role);
  if(!filter.disabled)filter.title=tr('Фильтр журнала · ','Filter log · ')+role;
  const inactive=entries.filter(e=>
   (generic?e.role<0&&!ownerRole(e):e.role===i||i===0&&ownerRole(e))&&!group.some(n=>n.session===e.session&&n.id===identity(e)));
  if(!group.length&&!inactive.length)filter.append(el('span',latest.get(i)?.event==='SubagentStop'?tr('Стоп получен','Stop received'):tr('Нет сигнала','No signal')));
  card.append(filter);
  const others=inactive.map(e=>({...participantInfo(e),status:memberStatus(e),nickname:nickname(e)}));
  [...group,...others].forEach((note,index)=>{
   const mapIndex=notes[i].indexOf(note);
   const number=mapIndex>=0&&notes[i].length>1?' №'+(mapIndex+1):'';
   const label=(note.roleName||(note.owner?'Product owner':nameOfRole))+number+(note.nickname?' · '+note.nickname:'');
   const name=number.trim()+(number?' · ':'')+(note.nickname||note.ticket||role);
   const person=button(name,()=>openAgent({label,i,note,index}),'person');
   person.title=tr('История · ','History · ')+label;
   person.dataset.focus='person:'+note.session+':'+note.id;
   const source=note.source==='report'?'':note.status&&describeStatus(note.status);
   const detail=note.text&&!(note.status==='waiting'||note.text.includes(source))?source:'';
   const summary=[detail,note.text||source].filter(Boolean).join(' · ');
   const provider=[note.roleName||note.owner&&'Product owner',sourceLabel(note)].filter(Boolean).join(' · ');
   person.append(el('span',provider,'personSource'));
   person.append(el('span',summary));
   person.ariaLabel=[person.title,provider,summary].filter(Boolean).join(' · ');
   if(note.loopLevel)person.ariaLabel+=' · '+loopTitle(note.loopLevel);
   card.append(person)
  });
  return card
 }));
 offsets.forEach((offset,i)=>{if(offset)team.children[i].scrollTop=offset});
 // Detaching a focused button can scroll the document before focus returns.
 if(pageY!=null&&window.scrollY!==pageY)window.scrollTo(window.scrollX,pageY)
}
function entry(e){
 const row=el('div',null,'entry'),top=el('div',null,'row'),name=el('b');
 const who=(e.source==='mac'&&e.actor)||e.source==='api'?named(e):roles[e.role];
 name.append(dot(e.role),(who?who+' · ':'')+(e.source==='api'?apiLabel(e):e.pipeline?tr('Запрос PIPELINE','PIPELINE request'):descriptions[e.event])+(e.target>=0?' '+roles[e.target]:''));
 const date=new Date(e.stamp*1000),time=el('time',date.toLocaleTimeString((en?'en-GB':'ru-RU')));time.title=date.toLocaleString((en?'en-GB':'ru-RU'));
 top.append(name,time);row.append(top,el('div',[sourceLabel(e),e.ticket||e.session.slice(0,6),date.toLocaleDateString((en?'en-GB':'ru-RU'),{day:'2-digit',month:'2-digit'}),e.event].join(' · '),'meta'));
 return row
}
function showSessions(state,online,chatId){
 const wrap=$('sessions');
 wrap.hidden=!state.sessionRows.length;
 if(wrap.hidden){wrap.replaceChildren();return}
 const title=el('div',null,'row');
 title.append(el('b',tr('Сеансы','Sessions')),el('span',tr('Участники · ','Members · ')+state.sessionRows.filter(e=>roleFilter<0||roleFilter===e.role).length,'hint'));
 const out=[title],members=new Map(state.sessionRows.map(e=>[e.actor||e.session,e]));
 for(const e of state.sessionRows){
   if(roleFilter>=0&&roleFilter!==e.role)continue;
   const root=chatId(e),selected=$('session').value===root;
   const node=button('',()=>{$('session').value=selected?'':root;$('session').onchange()},'liveItem');
   node.ariaPressed=String(selected);
   node.dataset.focus='session:'+memberKey(e);
   node.title=selected?tr('Показать все чаты','Show all chats'):tr('Показать только чат ','Show only chat ')+root.slice(0,6);
   const group=state.overlay.notes[seat(e)];
   const index=group?.findIndex(n=>n.session===e.session&&n.id===identity(e));
   const name=memberName(e)+(group?.length>1&&index>=0?' №'+(index+1):'')+' · '+nickname(e);
   const live=online&&state.current.includes(e);
   const id=e.ticket||root.slice(0,6);
   const kind=memberStatus(e);
   const flag=el('span',online||e.source==='api'?describeStatus(kind):tr('Нет связи','Offline'),!online?'hint':kind==='systemError'?'danger':live?(kind==='active'?'running':'recent'):'hint');
   const first=el('div',null,'row'),label=el('b');
   label.append(dot(!e.actor&&e.role===-1?0:e.role),name);first.append(label,flag);
   const source=e.source==='runtime'?'Codex API':sourceLabel(e)+(e.source==='api'?'':tr(' · Журнал',' · Log'));
   const time=new Date(e.stamp*1000).toLocaleTimeString((en?'en-GB':'ru-RU'));
   const note=live?describe(e,members):participantInfo(e);
   const more=live&&note.details.length>0;
   node.append(first);
   if(live&&note.waiting)node.append(el('div',note.text,'taskDetail'));
   if(more)for(const [title,value] of note.details){
    const line=el('div',null,'taskDetail');
    line.append(el('span',title+' · '),value);
    node.append(line)
   }
   const action=live&&!more&&!note.waiting&&e.action!=='work'&&(en?actionEN:actions)[e.action];
   node.append(el('div',[id,action,source,time].filter(Boolean).join(' · '),'meta'));
   const card=el('div',null,'sessionCard');
   const historyButton=button(tr('История','History'),()=>openAgent({
    i:seat(e),label:name,index:Math.max(index??0,0),
    note
   }),'historyButton');
   historyButton.title=tr('История операций · ','Operation history · ')+name;
   historyButton.ariaLabel=historyButton.title;
   historyButton.dataset.focus='history:'+memberKey(e);
   card.append(node,historyButton,el('div',workLabel(times.get(memberKey(e))),'workLabel'));out.push(card)
 }
 wrap.replaceChildren(...out)
}
$('closeChat').onclick=()=>closeChat(true);
$('language').onclick=changeLanguage;
if(document.documentElement){
 syncLanguage();
 $('signinLanguage').onclick=()=>{
  en=!en;
  try{localStorage.setItem('ao-agent-language',en?'en':'ru')}catch{}
  $('notice').textContent='';
  syncLanguage()
 }
}
function showOverview(state,online){
 const wrap=$('overview'),out=[],counts=new Map();
 const scope=[$('channel').value&&$('channel').selectedOptions?.[0]?.textContent,
  $('session').value&&tr('Чат ','Chat ')+$('session').value.slice(0,6)].filter(Boolean);
 if(scope.length)out.push(el('span',scope.join(' · '),'scope'));
 for(const e of [...state.sessionRows,...state.active.filter(e=>e.source==='mac')]){
  const kind=memberStatus(e);
  counts.set(kind,(counts.get(kind)||0)+1)
 }
 for(const kind of ['active','waiting','systemError','recent','hook','uncertain','offline','done','stopped','idle']){
  if(counts.has(kind))out.push(el('b',describeStatus(kind)+' · '+counts.get(kind),kind==='systemError'?'danger':''))
 }
 const members=new Map(state.sessionRows.map(e=>[identity(e),e]));
 const wait=state.current.find(e=>memberStatus(e)==='waiting')||
  state.current.find(e=>e.status==='recent'&&['input','approval','agents'].includes(e.action));
 const error=state.sessionRows.find(e=>e.status==='systemError');
 for(const e of [error,wait].filter(Boolean)){
  const note=e===error?participantInfo(e):describe(e,members),label=memberName(e)+' · '+nickname(e);
  const reason=e===error?describeStatus('systemError'):e.status==='recent'?describeStatus('recent')+' · '+note.text:note.text;
  const b=button(nickname(e)+' · '+reason,()=>openAgent({label,i:seat(e),note}),'attention');
  b.dataset.focus='attention:'+memberKey(e);
  b.title=tr('История · ','History · ')+label;
  out.push(b)
 }
 wrap.hidden=!online||!out.length;
 wrap.replaceChildren(...(online?out:[]))
}
function showFilters(){
 const channel=$('channel'),session=$('session');
 const labels=[channel.value&&channel.selectedOptions?.[0]?.textContent,
  session.value&&tr('Чат ','Chat ')+session.value.slice(0,6),
  roleFilter>=0&&tr('Журнал · ','Log · ')+roles[roleFilter]].filter(Boolean);
 $('filterScope').hidden=demo||!labels.length;
 $('filterLabel').textContent=labels.join(' · ')
}
$('clearFilters').onclick=()=>{
 $('session').value='';$('session').onchange();$('channel').focus()
};
let replay=null;
function cancelReplay(){
 replay?.request.abort();
 replay=null;
 $('replayEvents').replaceChildren();
 $('replayTotals').replaceChildren()
}
async function loadReplay(){
 cancelReplay();
 rev++;
 const {start,end}=replayDates[Number($('replayDate').value)];
 const state=replay={request:new AbortController(),loading:true,failed:false,rows:[],index:0,clock:start,running:false};
 render();
 const url=`/api/projects/${projectId}/replay?start=${start}&end=${end}`;
 const rows=[];
 let cursor=null;
 try{
  do{
   const page=await api(url+(cursor?'&cursor='+encodeURIComponent(cursor):''),undefined,state.request);
   if(replay!==state)return;
   rows.push(...page.rows);
   state.partial ||= page.partial;
   cursor=page.cursor
  }while(cursor);
  state.rows=rows;
  state.clock=rows[0]?.stamp??start
 }catch{
  if(replay!==state)return;
  state.failed=true
 }
 state.loading=false;
 render()
}
let replayDates=[];
$('replayOpen').onclick=()=>{
 if(!projectId||demo||replay)return;
 replayDates=replayDays(data?.now??Date.now()/1000);
 pending?.abort();pending=null;
 clearDetails();data=null;tickWork=null;
 $('replayDate').value='0';
 const result=loadReplay();
 $('replayDate').focus();
 return result
};
$('replayDate').onchange=loadReplay;
$('replayRetry').onclick=()=>{$('replayDate').focus();return loadReplay()};
$('replayExit').onclick=()=>{
 cancelReplay();rev++;failedPoll=false;lastFeed=null;
 render();$('replayOpen').focus();poll()
};
function replaySeek(index,running=false){
 const s=replay;
 if(!s?.rows[index])return;
 rev++;s.index=index;s.clock=s.rows[index].stamp;s.running=running;s.skipped=0;
 renderReplayPosition()
}
$('replayRange').oninput=()=>replaySeek(Number($('replayRange').value));
$('replayPrev').onclick=()=>replaySeek(replay.index-1);
$('replayNext').onclick=()=>replaySeek(replay.index+1);
$('replayPlay').onclick=()=>{
 const s=replay;
 s.lastTick=performance.now();
 if(s.index===s.rows.length-1)return replaySeek(0,true);
 s.running=!s.running;
 renderReplayPosition()
};
function replayTick(){
 const s=replay;
 if(!s?.running)return;
 const now=performance.now();
 const next=replayAdvance(s.rows,s.index,s.clock,(now-s.lastTick)/1000,Number($('replaySpeed').value),$('replaySkip').checked);
 s.lastTick=now;
 const changed=s.index!==next.index;
 const redraw=changed||Math.floor(s.clock)!==Math.floor(next.clock);
 s.index=next.index;s.clock=next.clock;
 if(next.skipped)s.skipped=next.skipped;
 if(next.skipped)rev++;
 if(s.index===s.rows.length-1)s.running=false;
 if(redraw)renderReplayPosition()
}
setInterval(replayTick,100);
function replayTime(stamp){
 return new Date(stamp*1000).toTimeString().slice(0,8)
}
function replayLabel(e){
 if(e.source==='api')return [sourceLabel(e),named(e),apiLabel(e)].join(' · ');
 const role=e.source==='report'?roles[e.role]:e.source==='mac'?named(e):'';
 const action=e.event==='start'?tr('Старт','Start'):e.event==='fix'?tr('На исправление','Returned for fixes'):
  e.event==='handoff'?tr('Передача','Handoff'):descriptions[e.event];
 return [sources[e.source],e.ticket,role+(e.target>=0?' → '+roles[e.target]:''),action].filter(Boolean).join(' · ')
}
function renderReplay(){
 const s=replay,{rows,failed,loading}=s;
 $('signal').className='mock';
 $('signal').textContent=tr('Повтор','Replay');
 $('source').textContent=tr('ПОВТОР СОБЫТИЙ','AGENT REPLAY');
 $('overview').hidden=$('pairs').hidden=$('sessionFilter').hidden=true;
 if(s.language!==en){
  const selected=$('replayDate').value;
  $('replayDate').replaceChildren(...replayDates.map(({start},i)=>new Option(
   new Date(start*1000).toLocaleDateString(en?'en-GB':'ru-RU',{day:'numeric',month:'short',year:'numeric'}),String(i))));
  $('replayDate').value=selected||'0';
  $('replayHeading').textContent=tr('Итоги за ','Summary for ')+$('replayDate').options[Number(selected)].textContent;
  s.language=en;s.listReady=false
 }
 $('replayRetry').hidden=!failed;
 $('replayControls').hidden=!rows.length;
 $('replayRail').hidden=loading||failed;
 $('replayPartial').hidden=loading||failed||!s.partial;
 $('replayStatus').textContent=loading?tr('Загружаем события…','Loading events…'):failed?
  tr('Не удалось загрузить события за день.','Could not load events for this date.'):
  !rows.length?tr('За этот день нет сохранённых событий.','No saved events for this date.'):'';
 if(!loading&&!failed&&!s.listReady){
  distinguish(rows.filter(e=>e.source==='mac'||e.source==='api'));
  const {failures,transfers,fixes}=replayTotals(rows);
  const metric=(text,count)=>{const line=el('div',null,'row');line.append(el('span',text),el('b',count));return line};
  const totals=$('replayTotals');
  totals.replaceChildren(metric(tr('Сохранённые события','Saved events'),rows.length),
   metric(tr('События с ошибкой','Failure events'),failures),metric(tr('Передачи по отчётам','Reported transfers'),transfers),
   el('h3',tr('Возвраты на исправление по задачам','Returns for fixes by ticket')),
   el('p',tr('Здесь учтены только прямые возвраты от Reviewer к Developer.','Only direct returns from Reviewer to Developer count here.')));
  if(!fixes.size)totals.append(metric(tr('Всего','Total'),0));
  for(const [ticket,count] of fixes)totals.append(metric(ticket,count));
  const list=$('replayEvents');
  list.replaceChildren();
  rows.forEach((e,i)=>{
   const item=button('',()=>replaySeek(i),replayFailure(e)?'danger':'');
   item.append(el('time',replayTime(e.stamp)),el('span',replayLabel(e)));
   list.append(item)
  });
  s.listReady=true;s.current=null
 }
 if(rows.length)renderReplayPosition();
 else scene(new Set(),'alone',0)
}
function renderReplayPosition(){
 const s=replay,{rows,index,running,clock}=s;
 const end=index===rows.length-1,single=rows.length===1;
 const item=$('replayEvents').children[index];
 if(s.current!==item){
  if(s.current)s.current.ariaCurrent='false';
  item.ariaCurrent='step';s.current=item;
  const list=$('replayEvents'),top=item.offsetTop;
  if(top<list.scrollTop||top+item.offsetHeight>list.scrollTop+list.clientHeight)list.scrollTop=top
 }
 const label=replayLabel(rows[index]),position=`${replayTime(clock)} · ${index+1}/${rows.length}`;
 $('replayLabel').textContent=label;
 $('replayLabel').className=replayFailure(rows[index])?'danger':'';
 $('replayTime').textContent=position;
 const range=$('replayRange');
 range.max=String(rows.length-1);range.value=String(index);range.disabled=single;
 range.ariaValueText=tr('Событие ','Event ')+(index+1)+tr(' из ',' of ')+rows.length+' · '+replayTime(rows[index].stamp)+' · '+label;
 $('replayPrev').disabled=index===0;
 $('replayNext').disabled=end;
 $('replayPlay').disabled=$('replaySpeed').disabled=$('replaySkip').disabled=single;
 $('replayPlay').textContent=running?tr('Пауза','Pause'):end&&!single?tr('Сначала','Restart'):tr('Старт','Play');
 $('replayStatus').textContent=end?tr('Повтор завершён','Replay finished'):'';
 $('replaySkipped').textContent=s.skipped?tr('Последний пропуск: ','Last gap skipped: ')+workDuration(s.skipped):'';
 const state=replayBoard(rows,index,clock);
 const participants=state.meeting?.participants;
 scene(state.visible,participants?'explicit':'alone',JSON.stringify(participants),state.main,state.counts,{...state.overlay,participants})
}
function render(fromPoll=false){
 const before=document.activeElement;
 renderBoard(fromPoll);
 missions.update(fromPoll);
 if(before&&!before.isConnected)focusControl(before.dataset?.focus)
}
function renderBoard(fromPoll){
 const desks=!demo&&localAccess()&&data.folder?.deskLabels;
 roles=desks?defaultRoles.map((name,i)=>desks[i]||name):defaultRoles;
 $('add').textContent=tr('＋ Проект','＋ Add project');
 $('language').textContent=en?'EN ⇄ RU':'RU ⇄ EN';
 document.body.classList.toggle('sim',demo);
 $('sessionFilter').hidden=demo||!projectId;
 $('playback').hidden=!demo;$('filters').hidden=demo;$('demo').textContent=demo?tr('К событиям','Back to events'):tr('Симуляция','Simulation');
 $('source').textContent=demo?tr('СИМУЛЯЦИЯ · ПРИМЕР','SIMULATION · EXAMPLE'):tr('СОБЫТИЯ ПРОЕКТА','PROJECT EVENTS');
 const box=$('context'),log=$('events'),signal=$('signal');
 $('sessions').hidden=$('diagnostic').hidden=true;
 document.body.classList.toggle('replaying',!!replay);
 $('replayOpen').hidden=demo||!projectId;
 $('replayConsole').hidden=!replay;
 $('liveFoot').hidden=$('liveRail').hidden=!!replay;
 window.costMonitor?.sync(!!account?.local&&!!account.name&&!demo&&!replay&&!failedPoll);
 if(replay)return renderReplay();
 $('replayRail').hidden=true;
 if(demo){
  const [party,label,cast]=demoSteps[step],set=new Set(cast);
  signal.textContent=tr('Симуляция · без записи','Simulation · not recorded');signal.className='mock';
  $('play').textContent=playing?tr('Пауза','Pause'):tr('Старт','Start');$('stage').textContent=(step+1)+' / '+demoSteps.length;
  $('summary').textContent=label;$('active').textContent=tr('Пример','Example');$('clock').textContent=tr('Сценарий','Scenario');
  box.replaceChildren(el('b',label),tr('Это вымышленная задача. Журнал проекта не изменяется.','This is a fictional task. Your project log stays unchanged.'));
  const sample=demoOverlay(step);
  log.replaceChildren(...(sample.finale?[]:demoSteps.slice(0,step+1)).reverse().map(([,l],j)=>el('div',(step+1-j)+'. '+l,'entry')));
  $('overview').hidden=$('filterScope').hidden=true;
  $('sessions').replaceChildren();sessionState.clear();
  showWorkTimes(sample.finale?[]:demoTimes(step),sample.finale);
  if(openedChat?.demo&&openedChat.step!==step)closeChat();
  rememberPairs(sample.arrows);
  if(step===4)signal.textContent=tr('Симуляция · 10 за столами · 1 на кухне','Simulation · 10 at desks · 1 on break');
  sample.lightsOff=!set.size;
  scene(set,party,step,step===4,sample.notes.map(group=>group.length),sample);
  showTeam(set,sample.notes,undefined,sample.finale);
  return
 }
 const localOnline=collectorOnline(data);
 const apiSources=data?.apiSources||[];
 const apiOnline=apiSources.some(c=>!c.disabled&&c.beat&&data.now-c.beat<40);
 const online=localOnline||apiOnline;
 signal.textContent=!projectId?tr('Создайте первый проект','Create your first project'):!data?failedPoll?tr('Сервер недоступен','Server unavailable'):tr('Загружаем проект…','Loading project…'):!data.paired?(account.local||account.mac?tr('Папка не выбрана','No folder selected'):tr('Компьютер не подключён','Computer not connected')):online?tr('Сборщик на связи','Collector online'):tr('Нет связи со сборщиком','Collector offline');
 if(!localOnline&&apiSources.length){
  signal.textContent=apiOnline?tr('Есть связь по API','API online'):
   apiSources.some(c=>c.beat&&!c.disabled)?tr('Нет связи по API','API offline'):
   apiSources.some(c=>!c.disabled)?tr('Ждём первого сигнала по API','Waiting for the first API signal'):tr('API отключён','API disconnected')
 }
 signal.className=online?'up':'';
 $('clock').textContent=data?new Date(data.now*1000).toLocaleTimeString((en?'en-GB':'ru-RU')):'—';
 const snap=localOnline||apiSources.length?data.snapshot:null;
 // A live API connection must not revive stale collector hooks or reports.
 const liveRows=rows=>!localOnline&&apiOnline?rows.filter(e=>e.source==='api'):rows;
 distinguish([...(snap?.items||[]),...(data?.rows||[]).filter(e=>e.source==='mac'&&e.actor)]);
 // Resolve stop hooks and stale signals before filtering their source out.
 if(!online)roster.clear();
 const projectState=derive(liveRows(data?.rows||[]),data?.now,online,snap?.items||[],snap?.links||[],roster);
 const chatId=chatRoots(projectState.sessionRows,data?.rows||[]);
 // Keep the full picker and history. Only the overview drops finished chats.
 const ended=finishedChats(projectState,data?.rows||[],chatId);
 const labels=updateSessions(projectState,data?.rows||[],chatId,ended);
 const returnToOverview=fromPoll&&online&&followNewTask(projectState,liveRows(data.rows),chatId,ended,labels);
 const selected=$('session').value,channel=$('channel').value;
 const matchesSession=e=>selected?chatId(e)===selected:!ended.has(chatId(e));
 const items=projectState.sessionRows.filter(matchesSession);
 const events=(data?.rows||[]).filter(matchesSession);
 const cleared=!selected&&ended.size>0&&!items.length&&!events.length;
 if(localOnline&&(snap?.hooks==='mixed'||snap?.hooks==='missing')){
   $('diagnostic').hidden=false;
   $('diagnostic').textContent=(snap.hooks==='mixed'?tr('Два источника хуков. ','Two hook sources. '):tr('Проверьте хуки. ','Check your hooks. '))+tr(cli('На компьютере в папке офиса выполните python3 bridge.py repair. Сеансы читаются отдельно.'),cli('Run python3 bridge.py repair from the office directory. Session logs are read independently.'))
 }
 const rows=events.filter(e=>!channel||e.source===channel||channel==='codex'&&e.source==='mac');
 const filteredItems=items.filter(e=>channel==='sessions'?e.source!=='api':channel===(e.tool||'codex'));
 const history=ended.has(selected);
 const live=online&&!history;
 const scopedState=selected||ended.size?derive(liveRows(events),data?.now,live,items,snap?.links,
   new Map([...roster].filter(([,e])=>matchesSession(e)))):projectState;
 const hookEvidence=channel==='mac'?new Map(items.map(e=>[memberKey(e),e])):null;
 const state=channel?derive(liveRows(rows),data?.now,live,filteredItems,snap?.links,null,hookEvidence):scopedState;
 // The map still needs completion signals to animate the walk to the door.
 if(history||!selected&&ended.size)state.overlay.completed=projectState.overlay.completed;
 state.overlay.lightsOff=lightsOff({...data,rows:history?[]:events},online,scopedState)&&!state.visible.size&&!state.main
  &&!isOfficeMismatch(project(),data?.folder)&&data?.folder?.exists!==false;
 showFilters();
 sessionState=new Map(state.sessionRows.map(e=>[memberKey(e),e]));
 updateLoops(projectState,state);
 const chats=metricChats(state.sessionRows,rows,chatId);
 showWorkTimes(workTimes(state,rows,data?.now,live&&localOnline,hookEvidence),cleared,chats);
 showOverview(state,online);
 const participantsInView=new Set(state.sessionRows.map(identity));
 const chatLinks=state.sessionRows.map(e=>e.chatLink).filter(edge=>edge&&
   participantsInView.has(edge.sender)&&participantsInView.has(edge.receiver));
 rememberPairs([...chatLinks,...state.overlay.arrows]);
 showSessions(state,online,chatId);
 refreshChat();
 refreshAgent(state);
 const {visible,counts,parallel,meeting,latest,active}=state;
 const participants=meeting?.participants;
 scene(visible,meeting?'explicit':'alone',JSON.stringify(participants),state.main,counts,{...state.overlay,participants,returnToOverview});
 showTeam(visible,state.overlay.notes,latest,cleared);
 const peer=(i,id)=>{
   const list=state.overlay.notes[i],j=list.findIndex(n=>n.id===id);
   const person=list[j]||state.overlay.away.find(a=>a.id===id);
   const name=person?.roleName||(person?.owner?'Product owner':roles[i]);
   if(person?.nickname)return person.nickname+' ('+name+')';
   return name+(list.length>1&&j>=0?' №'+(j+1):'')
 };
 const total=[...new Set([...visible,...(state.main?[0]:[])])].reduce((n,i)=>n+Math.max(1,state.overlay.notes[i].length),0);
 $('active').textContent=tr('У столов · ','At desks · ')+total+(state.overlay.away.length?tr(' · Перерыв · ',' · On break · ')+state.overlay.away.length:'');
 const report=meeting&&!meeting.edge.sender?meeting.edge:null;
 const folderHint=tr('Выберите папку, которую открыли в Codex, OpenCode или Claude Code.','Choose the folder you opened in Codex, OpenCode or Claude Code.');
 const startHint=tr('Проверьте папку проекта и запустите задачу в Codex, OpenCode или Claude Code.','Check the project folder and start a task in Codex, OpenCode or Claude Code.');
 let summary='';
 if(!projectId&&account.local)summary=folderHint;
 else if(failedPoll)summary=tr('Текущий статус неизвестен','Current status unknown');
 else if(data?.paired&&!online)summary=tr('Доступна только история','History only');
 else if(state.overlay.lightsOff)summary=tr('Активных задач не видно · свет выключен','No visible tasks · lights off');
 else if(report)summary=tr('По отчёту · ','Reported · ')+roles[report.a]+' → '+roles[report.b];
 else if(state.overlay.arrows.length){
  const arrows=state.overlay.arrows;
  summary=arrows.slice(0,3).map(({a,b,sender,receiver})=>peer(a,sender)+' → '+peer(b,receiver)).join(' · ');
  if(arrows.length>3)summary+=' · +'+(arrows.length-3)
 }else if(state.reported.size)summary=tr('По отчётам · ','Reports · ')+[...state.reported].map(i=>roles[i]).join(', ');
 else if(parallel)summary=(roles[5]===defaultRoles[5]?'Review':roles[5])+tr(' и ',' and ')+roles[6]+
   tr(' · старты в одном шаге',' · started in the same turn');
 else if(active.length)summary=tr('Нажмите на агента, чтобы открыть историю, или на стрелку, чтобы открыть чат.','Select an agent for history or an arrow for chat.');
 $('summary').textContent=summary;
 const shown=rows.filter(e=>roleFilter<0||e.role===roleFilter||e.target===roleFilter);
 let headline=signal.textContent,hint='';
 if(!projectId){
  headline=tr('Добавьте проект','Add a project');
  hint=account.local?folderHint:tr('Нажмите «＋ Проект» и укажите название.','Click “＋ Add project” and enter a name.')
 }else if(!data){
  hint=failedPoll?tr('Повторим запрос автоматически. Текущий статус неизвестен.','Retrying automatically. Current status is unknown.'):tr('Проверяем соединение с сервером.','Checking the server connection.')
 }else if(!data.paired){
  hint=account.local?tr('Для локального наблюдения выберите папку проекта на этом компьютере.','To monitor locally, choose the project folder on this computer.'):
   account.mac?tr('Свяжите проект с папкой на подключённом компьютере.','Link the project to a folder on the connected computer.'):
   tr('Откройте настройки подключения.','Open connection settings.')
 }else if(!online){
  hint=tr('Проверьте сборщик на компьютере. Доступна только история.','Check the collector on your computer. Only history is available.')
 }else if(!rows.length){
  headline=tr('Ожидаем первое событие','Waiting for the first event');
  hint=startHint
 }else{
  headline=tr('Последние события','Recent events');
  hint=tr('Событий в выборке · ','Matching events · ')+shown.length+(data.rows.length===1000?tr(' · окно ограничено',' · limited window'):'')
 }
 if(online&&snap&&(!channel||['sessions','codex','opencode','claude'].includes(channel))&&(!selected||items.length)){
   headline=state.sessionRows.length?tr('Участники сеансов','Session members'):active.length?tr('Получен старт агента','Agent started'):tr('Сеансы не найдены','No sessions found');
   hint=(snap.runtime?tr('Доступен локальный сервер Codex. ','Local Codex server available. '):snap.logs?tr('Доступны локальные журналы. ','Local logs available. '):tr('Нет доступа к локальным сеансам. ','Local sessions unavailable. '))+(state.sessionRows.length?tr('Обновляется автоматически.','Updates automatically.'):tr('Проверьте папку и выбранный сеанс.','Check the folder and selected session.'));
   const matching=state.current.filter(e=>e.source!=='api'&&(roleFilter<0||roleFilter===e.role));
   if(account.local&&matching.length){
    const total=matching.length;
    const count=matching.filter(e=>e.dispatch||e.assignment||e.progress||e.step||e.teamStep||e.activity).length;
    hint=data.detailMode==='disabled'?tr('Детали отключены через OFFICE_PLAN_TITLES=0.','Details disabled by OFFICE_PLAN_TITLES=0.'):
      data.detailMode==='unavailable'?tr('Проверьте локальную привязку проекта в разделе «Подключение».','Check the local project folder under Connection.'):
      tr('Детали задач · ','Task details · ')+count+tr(' из ',' of ')+total
   }
 }
 const wrong=isOfficeMismatch(project(),data?.folder);
 const missing=data?.folder&&!data.folder.exists;
 if(online&&selected&&!state.sessionRows.length&&!rows.length){
   headline=tr('Нет событий в этом чате','No events in this chat');
   hint=channel?tr('Попробуйте выбрать «Все источники».','Try selecting All sources.'):tr('Выберите другой чат или дождитесь новых событий.','Choose another chat or wait for new events.')
 }else if(online&&!cleared&&!$('filterScope').hidden&&!shown.length&&!state.sessionRows.some(e=>roleFilter<0||roleFilter===e.role)){
   headline=tr('Совпадений нет','No matches');
   hint=tr('Измените фильтры журнала.','Change the log filters.')
 }else if(online&&(wrong||missing)){
   headline=missing?tr('Папка не найдена','Folder not found'):tr('Выбрана папка Agent Office','Agent Office folder selected');
   hint=tr('Сейчас отслеживается «','Currently tracking “')+data.folder.name+tr('». Выберите папку исходников ','”. Choose the source folder for ')+project().name+'.'
 }else if(online&&cleared){
   headline=tr('Нет активных задач','No active tasks');
   hint=tr('Чтобы посмотреть команду, время работы и журнал, выберите задачу в списке «Чат».','Choose a task in Chat to see its team, work time and activity log.')
 }else if(online&&snap&&!snap.items.length&&data.folder&&roleFilter<0&&!channel&&!selected){
   headline=tr('Сеансов в «','No sessions in “')+data.folder.name+tr('» не найдено','”');
   hint=snap.logs||snap.runtime?startHint:tr('Проверьте доступ к локальным сеансам Codex, OpenCode или Claude Code.','Check access to local Codex, OpenCode or Claude Code sessions.')
 }
 if(apiSources.length&&(!channel||channel==='api')&&roleFilter<0){
  if(!localOnline&&(!selected||state.sessionRows.length)){
   headline=signal.textContent;
   hint=tr('Откройте «Подключение» → «Источники», чтобы проверить связь.','Open Connection → Sources to check the connection.')
  }
  const offline=apiSources.filter(c=>!c.disabled&&c.beat&&data.now-c.beat>=40);
  if(offline.length)hint+=' · '+tr('Нет связи · ','Offline · ')+offline.map(c=>c.name).join(', ')
 }
 if(snap?.truncated)hint+=' · '+tr('На карте поместились не все агенты.','Some agents don’t fit on the map.');
 box.replaceChildren(el('b',headline),hint);
 if(online&&data?.folder&&(wrong||missing||!selected&&!cleared&&!snap?.items.length))box.append(el('br'),button(wrong||missing?tr('Сменить папку','Change folder'):tr('Проверить папку','Check folder'),manage));
 if(!projectId)box.append(el('br'),button(tr('Подключить первый проект','Connect first project'),()=>$('add').onclick(),'primary'));
 if(projectId&&data&&!data.paired&&!apiSources.length)box.append(el('br'),button(account.local?tr('Выбрать папку','Choose folder'):tr('Подключение','Connection'),manage));
 Array.from(box.querySelectorAll?.('button')||[]).forEach((b,i)=>b.dataset.focus='context:'+i);
 log.replaceChildren(...shown.slice(0,100).map(entry));if(shown.length>100)log.append(el('p',tr('Показаны 100 последних событий. Выберите чат для уточнения.','Showing the latest 100 events. Choose a chat to narrow the results.')));
}
function collectorOnline(board){
 return !!(board?.paired&&board.beat&&board.now-board.beat<40)
}
function keepApiOnly(board){
 const items=board.snapshot?.items.filter(e=>e.source==='api')||[];
 const ids=new Set(items.map(identity));
 board.snapshot=items.length?{items,links:(board.snapshot.links||[]).filter(l=>ids.has(l.sender)&&ids.has(l.receiver)),truncated:board.snapshot.truncated}:null
}
async function poll(){
 if(!projectId||demo||replay||pending||!account?.name)return;
 const request=pending=new AbortController(),id=rev,epoch=detailEpoch;
 try{
  const update=await api('/api/projects/'+projectId,undefined,request);
  if(rev!==id||demo||epoch!==detailEpoch)return;
  const offline=!collectorOnline(update);
  if(offline){loopCutoff=update.now;keepApiOnly(update)}
  // A nonlocal feed should never carry these fields. Don't display them even
  // if an older server or cached response accidentally includes them.
  for(const e of update.snapshot?.items||[]){
   if(e.source==='api'||!account.local||update.detailMode!=='local'){
    if(e.source!=='api')delete e.roleName;
    for(const key of ['dispatch','assignment','step','progress','progressAt','activity','previous','teamStep','sessionTitle','chatLink','loop'])delete e[key]
   }
  }
  if((data?.paired&&!update.paired)||(localAccess()&&update.detailMode!=='local'))clearDetails();
  else if(offline&&collectorOnline(data))clearLiveDetails();
  data=update;failedPoll=false;clockUpdated=Date.now();project().paired=data.paired;
  render(true)
 }catch{
  if(rev===id&&!demo&&epoch===detailEpoch){
   if(data)loopCutoff=data.now;
   clearDetails();data=null;failedPoll=true;render()
  }
 }
 finally{if(pending===request){pending=null;if(rev!==id&&!demo)poll()}}
}
$('channel').onchange=()=>{roleFilter=-1;render()};
function resetChatFilters(){
 if(openedAgent)$('modal').close();
 $('channel').value='';roleFilter=-1
}
$('session').onchange=()=>{
 followedChat='';
 resetChatFilters();
 render()
};
function advance(d){step=(step+d+demoSteps.length)%demoSteps.length;deadline=Date.now()+(step===demoSteps.length-1?9500:4500);render()}
$('prev').onclick=()=>{playing=false;advance(-1)};$('next').onclick=()=>{playing=false;advance(1)};
$('play').onclick=()=>{playing=!playing;advance(0)};
$('demo').onclick=()=>{clearDetails();failedPoll=false;rev++;demo=!demo;playing=demo;roleFilter=-1;step=0;data=null;advance(0);if(!demo)poll()};
setInterval(()=>{if(playing&&Date.now()>=deadline)advance(1)},200);
setInterval(poll,2300);
setInterval(()=>{
 // Interpolate only between healthy polls. The next snapshot replaces the estimate.
 const elapsed=(Date.now()-clockUpdated)/1000;
 // Expire the last observed heartbeat even when a pending request stalls.
 let expired=false;
 if(data?.paired&&data.beat&&data.now-data.beat+elapsed>=40){
  loopCutoff=data.now+elapsed;
  clearLiveDetails();keepApiOnly(data);data.beat=null;expired=true
 }
 for(const source of data?.apiSources||[]){
  if(source.disabled||!source.beat||data.now-source.beat>=40||data.now-source.beat+elapsed<40)continue;
  expired=true;
  for(const item of data.snapshot?.items||[])if(item.connectionId===source.id){
   item.offline=true;
   if(!['idle','systemError'].includes(item.status))item.status='uncertain'
  }
 }
 if(expired){data.now+=elapsed;clockUpdated=Date.now();render();return}
 if(elapsed<0||elapsed>3)return;
 tickWork?.(elapsed)
},1000);
setInterval(()=>{
 if(pageBuild&&account?.name&&(demo||!projectId))api('/api/me').catch(()=>{})
},10000);
init().catch(()=>notify(tr('Сервер не отвечает. Обновите страницу.','Server is not responding. Refresh the page.')));
