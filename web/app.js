'use strict';
const roles=['Orchestrator','Analysis / Plan','Writer','Designer','Developer','Reviewer','QA','Release'];
const sources={mac:'Codex',report:'Отчёт',stream:'CLI'};
const descriptions={SessionStart:'Начало сеанса',UserPromptSubmit:'Запрос отправлен',Stop:'Сигнал остановки',SessionEnd:'Сеанс закрыт',Interrupt:'Прерывание',SubagentStart:'Старт',SubagentStop:'Сигнал остановки','thread.started':'Новый поток','turn.started':'Начало шага','turn.completed':'Шаг завершён','turn.failed':'Ошибка шага','item.started':'Начало действия','item.completed':'Действие завершено',error:'Ошибка',start:'В работе',done:'Завершено',waiting:'Ожидание',pass:'PASS',fail:'FAIL',fix:'Исправления →',handoff:'Передача →'};
const demoSteps=[
 ['plan','План и критерии приёмки',[0,1]],['prep','Тексты и макет',[1,2,3]],['design','Передача в разработку',[2,3,4]],
 ['alone','Четыре разработчика за одним столом',[4]],['review','Review и QA параллельно',[4,5,6]],['wait','Review готов · ждём QA',[0,5,6]],
 ['issue','QA обнаружил ошибку',[0,6]],['fix','Возврат на исправление',[0,4]],['alone','Вторая версия',[4]],
 ['review','Повторные Review и QA',[4,5,6]],['reports','Обе проверки пройдены',[0,5,6]],['release','Передача в Release',[0,7]],
 ['alone','Релиз завершён · перерыв на кухне',[]]];
const actions={test:'Тесты',build:'Сборка',read:'Чтение файлов',diff:'Проверка изменений',plan:'План',command:'Команда',result:'Получен результат',edit:'Изменение файлов',tool:'Инструмент',search:'Поиск',agents:'Ожидание агентов',message:'Ответ',request:'Получен запрос',approval:'Запрос разрешения',input:'Запрос ответа',delegate:'Делегирование',stopped:'Прервано',done:'Шаг завершён',work:'Обработка'};
const statuses={active:'В работе',approval:'Ждёт разрешения',input:'Ждёт ответа',idle:'Нет активного шага',systemError:'Ошибка сеанса',recent:'Недавний сигнал',uncertain:'Нет свежих данных'};
const taskNames={command:'Выполняет команду',result:'Получен результат',edit:'Правит файлы',tool:'Вызов инструмента',search:'Ищет информацию',message:'Готовит ответ',request:'Читает запрос',delegate:'Передаёт задачу',work:'Обрабатывает задачу',read:'Изучает файлы',test:'Запускает тесты',build:'Собирает проект',diff:'Проверяет изменения',plan:'Обновляет план'};
let en=false;
try{en=localStorage.getItem('ao-agent-language')==='en'}catch{}
const tr=(ru,eng)=>en?eng:ru;
const englishNames=('Michael Anna Alex Lisa Mark Dasha Luca Eva David Karina Daniel Mila Nick Vera Tom Lena '+
 'Eric Nina Leo Alice Jack Sasha Sam Inna Ivan Elena James Marina Roman Emma Ben Olga '+
 'Adam Kira Edward Sofia Andrew Lina Victor Julia Max Yana Peter Nadia Oscar Clara Martin Diana '+
 'Lev Rita Harry Irina Theo Ida Boris Elina Denis Maya Paul Alina Arthur Kate Igor Mira '+
 'Felix Zoe John Lara Robert Valeria Richard Sarah Ray Tina Tim Nicole Vadim Ella Philip Vika').split(' ');
const actionEN={test:'Testing',build:'Building',read:'Reading files',diff:'Checking changes',plan:'Updating plan',command:'Running a command',result:'Result received',edit:'Editing files',tool:'Using a tool',search:'Searching',agents:'Waiting for agents',message:'Preparing a reply',request:'Reading request',approval:'Waiting for approval',input:'Waiting for input',delegate:'Delegating',stopped:'Interrupted',done:'Turn completed',work:'Working'};
const statusEN={active:'Working',approval:'Awaiting approval',input:'Awaiting input',idle:'Idle',systemError:'Session error',recent:'Recent activity',uncertain:'No recent data'};
const describeStatus=s=>(en?statusEN:statuses)[s];
const englishSamples=[
 ['Clarifying the task','Planning the work'],['Checking requirements','Writing hints','Designing the layout'],
 ['Sending copy','Explaining the layout','Clarifying details'],[],['Sending the build','Reviewing code','Testing search'],
 ['Waiting for QA','Sending feedback','Checking search by first letter'],['Investigating the bug','Reporting a failure'],
 ['Sending feedback','Investigating the issue'],['Fixing the filter'],['Waiting for review and QA','Reviewing changes','Repeating the test'],
 ['Checking results','Sending feedback','Sending a report'],['Approving the release','Preparing the release'],[]
];
const identity=e=>e.actor||e.session;
const memberName=e=>roles[e.role]||(e.actor?tr('Агент','Agent'):'Product owner');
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
function given(id){return (en?englishNames:firstNames)[nameSeed(id)%firstNames.length]}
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
 const names=send.recipients.map(e=>en?'To '+named(e):(toRole[e.role]||(e.actor?'Агенту':'Владельцу продукта'))+' '+nickname(e,true));
 const peers=send.recipients.map(named);
 if(!names.length||send.unresolved){const missing=tr('Адресат не определён','Unknown recipient');names.push(missing);peers.push(missing)}
 const target=names.join(', '),route=named(send.sender)+' → '+peers.join(', ');
 const body=(send.text&&prose(send.text))||(send.hidden?tr('Текст скрыт фильтром','Filtered text'):tr('Текста в журнале нет','No text in log'));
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
 if(e.status==='approval'||(e.source==='log'&&e.action==='approval'))wait=tr('Ждёт разрешения','Waiting for approval');
 else if(e.status==='input'||(e.source==='log'&&e.action==='input'))wait=tr('Ждёт ответа пользователя','Waiting for user input');
 else if(e.action==='agents'){
   const names=[...new Set((e.waiting_for||[]).map(id=>members.get(id)).filter(Boolean).map(named))];
   wait=names.length?tr('Ждёт ответа · ','Waiting for ')+names.join(', '):tr('Ждёт ответа агентов','Waiting for agents')
 }else if(e.event==='waiting')wait=e.target>=0?tr('Ждёт ','Waiting for ')+roles[e.target]:tr('Причина не указана','Reason unknown');
 const goal=goalFor(e),send=e.dispatch&&messageView(e.dispatch);
 const label=wait||send?.caption||(goal&&prose(en?goal.raw:goal.text))||(en?(e.activity?agentCopy(operation(e)):actionEN[e.action]||'Working'):operation(e));
 const previous=!!(e.previous&&e.activity&&!goal&&!wait&&!send);
 const details=[];
 if(send)details.push([send.status+' · '+send.target,send.body]);
 if(goal)details.push([goal.source,goal.raw]);
 for(const [source,value] of [['Поручение',e.assignment],['План команды',e.teamStep],['План',e.step],['Агент',e.progress]]){
  if(value&&!details.some(([,v])=>v===value))details.push([source,value])
 }
 if(e.progressAt){
  const comment=details.find(([source])=>source==='Агент');
  if(comment)comment[0]+=' · '+new Date(e.progressAt*1000).toLocaleTimeString('ru-RU',{hour12:false})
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
         id:identity(e),session:e.session,source:e.source,ticket:e.ticket,owner:e.role<0&&!e.actor}
}
function overlays(active,sessionRows,reports,rows,links,now,connected){
 const notes=roles.map(()=>[]),arrows=[],members=new Map(),edges=new Set();
 const seat=e=>e.role>=0?e.role:e.actor?-1:0;
 const add=(a,b,stamp,kind,sender='',receiver='')=>{
   const key=(sender||a)+':'+(receiver||b);
   if(!connected||a<0||b<0||stamp>now+2||now-stamp>=12||edges.has(key))return;
   edges.add(key);arrows.push({a,b,stamp,kind,sender,receiver})
 };
 for(const e of [...sessionRows,...active])members.set(e.actor||e.session,e);
 for(const e of active){
   const i=seat(e);
   if(i<0)continue;
   const parent=members.get(e.session);
   const ticket=e.ticket||(e.actor&&e.turn&&e.turn===parent?.turn?parent.ticket:'');
   const note=describe({...e,ticket},members);
   notes[i].push(note);
   if(e.event==='SubagentStart'&&parent&&parent!==e)add(seat(parent),i,e.stamp,'delegate',identity(parent),identity(e))
 }
 for(const link of links){
   const a=members.get(link.sender),b=members.get(link.receiver);
   if(a&&b)add(seat(a),seat(b),link.stamp,link.kind,link.sender,link.receiver)
 }
 for(const e of reports.values()){
   if(!connected||now-e.stamp>=900||now<e.stamp-2)continue;
   if(e.event==='waiting'||e.event==='start'){
    const note=describe(e,members);
    const group=notes[e.role];
    // Reports identify a role and ticket, never an additional live agent.
    if(!group.length)group.push(note);
    else if(note.waiting&&group.length===1&&group[0].text.startsWith(e.ticket+' · ')){
     Object.assign(group[0],{text:note.text,waiting:true})
    }
   }
 }
 for(const e of rows){
   if(e.source!=='report'||!['handoff','fix'].includes(e.event)||e.target<0||e.target===e.role)continue;
   add(e.role,e.target,e.stamp,e.event);
 }
 for(const {a,b,kind,stamp} of arrows){
   if(!['handoff','fix'].includes(kind))continue;
   const report=rows.find(e=>e.source==='report'&&e.stamp===stamp&&e.role===a&&e.target===b&&e.event===kind);
   const ref={source:'report',ticket:report?.ticket,session:report?.session};
   if(!notes[a].length)notes[a].push({...ref,text:kind==='fix'?'Возврат на доработку':'Передаёт задачу'});
   if(!notes[b].length)notes[b].push({...ref,text:kind==='fix'?'Получает замечания':'Получает задачу'})
 }
 // The snapshot is sorted by latest activity. Keep seat assignments stable across polls.
 for(const group of notes)group.sort((a,b)=>Number(!!b.waiting)-Number(!!a.waiting)||String(a.id).localeCompare(String(b.id)));
 const away=new Map();
 function leave(e){
  const i=seat(e);
  const id=e.source==='report'?identity(e)+':'+i:identity(e);
  if(!connected||i<0||now<e.stamp-2||now-e.stamp>=60)return;
  if(notes[i].some(n=>n.id===id||!n.id)||e.source==='report'&&notes[i].length)return;
  if(!away.has(id)||away.get(id).stamp<e.stamp)away.set(id,{i,id,stamp:e.stamp,owner:e.role<0,nickname:nickname(e),
    session:e.session,source:e.source,ticket:e.ticket})
 }
 for(const e of sessionRows)if(e.status==='idle'&&['done','stopped'].includes(e.action))leave(e);
 for(const e of rows)if(e.source==='mac'&&e.event==='SubagentStop'&&e.role>=0)leave(e);
 for(const e of reports.values())if(['done','pass','fail'].includes(e.event))leave(e);
 const trips=[...away.values()].sort((a,b)=>b.stamp-a.stamp).slice(0,8);
 const mapped=new Set([...notes.flat(),...trips].map(n=>n.id));
 return {notes,arrows:arrows.filter(e=>!e.sender||mapped.has(e.sender)&&mapped.has(e.receiver)),away:trips}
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
function demoOverlay(step){
 const [texts,edges]=samples[step];
 if(step===3){
   const notes=roles.map(()=>[]);
   notes[4]=['Добавляет поиск','Верстает фильтры','Пишет тесты','Правит запрос'].map((text,j)=>({text:en?['Adding search','Building filters','Writing tests','Editing the query'][j]:text,id:'demo4-'+j,nickname:given('demo4-'+j)}));
   return {notes,away:[],arrows:[{a:4,b:4,sender:'demo4-1',receiver:'demo4-0'}]}
 }
 const rests={6:[5],7:[5,6],8:[5,6],11:[5,6],12:[5,6,7,0]};
 return {away:(rests[step]||[]).map(i=>({i,nickname:given('demo'+i+'-0'),stamp:i+(step>=11?20:0)})),notes:roles.map((_,i)=>texts[i]?[{text:en?englishSamples[step][Object.keys(texts).indexOf(String(i))]:texts[i].replace(/^~/,''),nickname:given('demo'+i+'-0'),waiting:texts[i].startsWith('~')}]:[]),
         arrows:edges.map(([a,b])=>({a,b}))}
}

function derive(rows,now,connected,items=[],links=[]){
 const open=new Map(),reports=new Map(),latest=new Map(),counts=roles.map(()=>0);
 for(const e of [...rows].reverse()){
  if(e.source==='report'){reports.set(e.ticket+':'+e.role,e);continue}
  if(e.source!=='mac')continue;
  const key=e.session+':'+e.actor;
  if(e.event==='SubagentStart')open.set(key,e);
  if(e.event==='SubagentStop')open.delete(key);
  if(['SessionEnd','Interrupt','Stop'].includes(e.event)){
   for(const [k,v] of open)if(v.session===e.session&&(e.event==='SessionEnd'||!e.turn||!v.turn||v.turn===e.turn))open.delete(k);
  }
  if(e.role>=0)latest.set(e.role,e);
 }
 const recent=e=>connected&&now-e.stamp>=-30&&now-e.stamp<900;
 const current=[],seen=new Set(),sessionRows=[];
 for(const item of items){
  const key=identity(item);
  if(seen.has(key))continue;
  const hook=rows.find(e=>e.source==='mac'&&e.actor&&e.actor===key);
  let e={...item};
  if(e.source==='log'&&e.status==='recent'&&now-e.stamp>180)e.status='uncertain';
  const stopped=rows.some(x=>x.source==='mac'&&x.stamp>=e.stamp&&(
    (x.event==='SubagentStop'&&x.actor===key)||
    (['Stop','SessionEnd','Interrupt'].includes(x.event)&&x.session===e.session&&(!x.turn||!e.turn||x.turn===e.turn))));
  if(stopped&&e.source==='log'){e.status='idle';e.action='stopped'}
  if(hook&&hook.role>=0&&e.role===-1)e.role=hook.role;
  if(e.source==='runtime'||e.status!=='uncertain'&&(!hook||hook.stamp<=e.stamp||hook.event==='SubagentStart'&&e.status==='recent'))seen.add(key);
  sessionRows.push(e);
  if(connected&&['active','approval','input','recent'].includes(e.status)&&seen.has(key)){
   if(hook&&hook.event==='SubagentStart'&&hook.session===e.session&&hook.turn)e.turn=hook.turn;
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
 const active=[...open.values()].filter(e=>recent(e)&&!seen.has(e.actor)).concat(current);
 for(const e of active)if(e.role>=0)counts[e.role]++;
 const parallel=active.some(e=>e.role===5&&e.turn&&active.some(v=>v.role===6&&v.turn===e.turn&&v.session===e.session));
 const visible=new Set(active.map(e=>e.role).filter(i=>i>=0));
 const reported=new Set([...reports.values()].filter(e=>recent(e)&&['start','waiting'].includes(e.event)).map(e=>e.role));
 for(const role of reported)visible.add(role);
 const overlay=overlays(active,sessionRows,reports,rows,links,now,connected);
 const hand=rows.find(e=>e.source==='report'&&['handoff','fix'].includes(e.event));
 const meeting=hand&&recent(hand)&&now-hand.stamp<12&&hand.stamp<=now+2&&hand.target>=0&&hand.target!==hand.role?hand:null;
 for(const edge of overlay.arrows)if(edge.kind==='handoff'||edge.kind==='fix'){
  visible.add(edge.a);visible.add(edge.b)
 }
 const main=active.some(e=>e.role===-1&&!e.actor)&&!visible.has(0);
 return {visible,counts,parallel,meeting,latest,active,reports,reported,main,sessionRows,current,overlay};
}
// Use the entire project. Session/source filters change the view, not the lights.
function lightsOff(data,online,state){
 if(!online||state.active.length||state.visible.size||state.overlay.arrows.length)return false;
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
// UI
const $=id=>document.getElementById(id);
function el(kind,text,cls){const node=document.createElement(kind);if(text!=null)node.textContent=text;if(cls)node.className=cls;return node}
function button(text,action,cls){let b=el('button',text,cls);b.type='button';b.onclick=act(action);return b}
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
    session:$('session').value,roleFilter,demo,step,playing}))
 }catch{}
 reloading=true;location.reload()
}
async function api(url,body){
 const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),body?.folder==='finder'?300000:url==='/api/local/translate'?55000:15000);
 try{
 const r=await fetch(url,{cache:'no-store',signal:ctrl.signal,...(body===undefined?{}:{method:'POST',headers:{'X-Office':'1','Content-Type':'application/json'},body:JSON.stringify(body)})});
 if(r.status===401){location.replace('/');throw Error('Сеанс истёк')}
 if(r.ok)checkBuild(r.headers?.get('X-Office-Build'));
 const data=await r.json();if(!r.ok)throw Error(typeof data.detail==='string'?data.detail:'Не удалось выполнить запрос');
 return data
 }finally{clearTimeout(timer)}
}
let openedAgent=null;
function modal(title,...content){
 openedChat=null;$('modal').classList.toggle('chatWindow',false);
 openedAgent=null;$('modal').classList.toggle('agentWindow',false);
 $('modalTitle').textContent=title;$('contents').replaceChildren(...content);
 if(!$('modal').open)$('modal').showModal()
}
$('close').onclick=()=>$('modal').close();
$('modal').onclose=()=>{openedAgent=null;openedChat=null;$('modal').classList.toggle('chatWindow',false);$('contents').replaceChildren()};
function share(title,text,info){
 const input=el('input');input.readOnly=true;input.value=text;input.onclick=()=>input.select();
 modal(title,el('p',info),input,button('Скопировать',async e=>{try{await navigator.clipboard.writeText(text);e.target.textContent='Скопировано'}catch{input.select();notify('Скопируйте выделенный код вручную')}},'primary'));
}
const params=new URLSearchParams(location.hash.slice(1)),invite=params.get('invite')||'',authError=location.hash==='#auth-error';
if(location.hash)history.replaceState(null,'','/');
let account,projectId='',data=null,rev=0,roleFilter=-1,demo=false,step=0,playing=false,deadline=0,pending=false;
const project=()=>account.projects.find(p=>p.id===projectId);
function connectGPT(){return api('/api/oidc',{}).then(d=>location.assign(d.url))}
$('openai').onclick=act(connectGPT);
$('signin').onsubmit=act(async()=>{
 $('enter').disabled=true;
 try{await api('/api/login',{name:$('username').value,password:$('password').value,invite});location.replace('/')}
 catch(e){$('notice').textContent=e.message}finally{$('enter').disabled=false}
});
$('profile').onclick=act(()=>{
 const items=[el('p','Ваши проекты доступны только в вашей учётной записи. Приглашённые пользователи создают свои офисы.')];
 if(account.local)items.push(el('p','Mac подключён локально. Для нового проекта выберите его папку.'));
 if(account.admin)items.push(button('Пригласить пользователя',async()=>share('Личная ссылка',(await api('/api/invite',{})).url,'Действует 30 минут для одной регистрации. Передайте её лично.')));
 if(!account.local||account.mac)items.push(account.mac?button('Отключить Mac',async()=>{if(confirm('Отключить Mac и проекты, связанные через него?')){await api('/api/mac/revoke',{});$('modal').close();await init()}}):button('Подключить Mac один раз',pairMac));
 if(account.chatgpt)items.push(account.linked?el('p','ChatGPT подключён для входа.'):button('Привязать ChatGPT',connectGPT));
 items.push(button('Выйти',async()=>{await api('/api/logout',{});location.replace('/')},'danger'));
 modal(account.name,...items);
 if(account.local){
  const info=el('p',account.build?'main · '+account.build.slice(0,8):'Автообновление выключено.','hint');
  $('contents').append(info);
  if(account.build)api('/api/me').then(m=>{info.textContent='main · '+m.build.slice(0,8)+' · '+m.updates}).catch(()=>{})
 }
});
async function init(prefer){
 account=await api('/api/me');
 if(!account.name){
  if(invite){$('welcome').textContent='Создайте офис';$('intro').textContent='Задайте отдельный логин и пароль для входа. Приглашение одноразовое.';$('enter').textContent='Создать аккаунт';$('password').autocomplete='new-password'}
  $('openai').hidden=!account.chatgpt||!!invite;
  $('notice').textContent=authError?'Вход не выполнен. Сначала привяжите ChatGPT в профиле.':'';
  return
 }
 $('auth').hidden=true;$('dashboard').hidden=false;$('profile').hidden=false;$('profile').textContent=account.name+' ▾';
 if(authError)notify('Не удалось привязать ChatGPT');
 if(invite)notify('Для регистрации по приглашению откройте ссылку в отдельном приватном окне.');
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
 if(openedAgent||openedChat)$('modal').close();
 cacheText.clear();queueText.clear();translateLive=false;localModel=false;translationFailure=false;
 rev++;projectId=id;data=null;demo=playing=false;roleFilter=-1;
 $('session').value='';$('session').replaceChildren(new Option('Все сеансы',''));$('channel').value='';
 try{localStorage.setItem('ao-'+account.name,id)}catch{}
 $('tabs').replaceChildren(...account.projects.map(p=>button(p.name,()=>choose(p.id),p.id===id?'on':'')));
 $('tabs').querySelector('.on')?.scrollIntoView({block:'nearest',inline:'nearest'});
 $('title').textContent=project()?.name||'Ваш офис';$('manage').hidden=!id;
 $('manage').textContent=project()?.paired?'Подключение':'Выбрать папку';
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
 folders.append(new Option(tr('Выберите папку Codex…','Choose a Codex folder…'),''));
 const choices=await api('/api/local/folders').catch(()=>[]);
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
   $('modal').close();await init(created.id);notify(tr('Папка подключена. Ищем сеансы Codex…','Connected. Looking for Codex sessions…'))
  }finally{connect.disabled=false}
 }
 list.append(el('p',tr('Выберите папку исходников. Офис прочитает локальные журналы Codex для этого проекта.','Choose the source folder. The office will read local Codex logs for this project.')));
 if(choices.some(f=>!f.office))list.append(folders,path,input,connect);
 else list.append(el('p',tr('Откройте проект в Codex, затем снова нажмите «＋ Проект».','Open your project in Codex, then click Add project again.')));
 if(account.picker)list.append(button(tr('Подключить папку через Finder…','Connect folder in Finder…'),()=>link('finder')));
 const manual=el('details'),name=el('input');name.placeholder=input.placeholder;name.maxLength=48;
 manual.append(el('summary',tr('Создать вкладку вручную','Create a tab manually')),name,add);
 list.append(manual);modal(title,list)
});
async function pairMac(){
 share('Подключение Mac',(await api('/api/mac/pair',{})).code,'Код одноразовый, действует 10 минут. На Mac выполните python3 bridge.py account, вставьте код и подтвердите предложенные папки. Для удалённого офиса оставьте python3 bridge.py run запущенным.')
}
function folderKey(name){return name.toLowerCase().replace(/[ _.-]+/g,'')}
function isOfficeMismatch(p,f){return f?.office&&folderKey(p.name)!=='agentoffice'}
function folderSelector(list,p,folders,info){
 const pid=p.id,path='/api/projects/'+pid;
 const matches=(x,f)=>folderKey(f.name)===folderKey(x.name)&&!isOfficeMismatch(x,f);
 const options=folders.filter(f=>f.id!==info?.previous);
 options.sort((a,b)=>Number(matches(p,b))-Number(matches(p,a)));
 if(info){
  list.push(el('b','Текущая папка'),el('div',info.path,'folderPath'));
  const detail=!info.exists?'Папка не найдена на диске.':isOfficeMismatch(p,info)?'Выбрана папка самого Agent Office. Укажите исходники проекта '+p.name+'.':!info.logDir?'Не найден каталог сеансов Codex.':!info.recent?'Нет локальных журналов за последние сутки.':!info.matched?'За сутки нет совпадений с этой папкой. Проверьте путь к исходникам.':'Последнее изменение журнала · '+new Date(info.last*1000).toLocaleString('ru-RU');
  list.push(el('p',detail,info.matched?'hint':'danger'),el('p','Журналы за 24 часа · '+info.recent+' / В этой папке · '+info.matched+' / Ошибки чтения · '+info.errors,'hint'));
 }else list.push(el('p','Mac уже подключён. Выберите папку исходников из проектов Codex. Офис начнёт читать метаданные сеансов этой папки и связанных worktree.'));
 async function link(folder){
  if(!folder)return notify('Выберите папку');
  const chosen=options.find(f=>f.id===folder);
  if(isOfficeMismatch(p,chosen)&&!confirm('Вы выбрали сам Agent Office. Отслеживать разработку офиса во вкладке '+p.name+'?'))return;
  await api(path+'/local',{folder,previous:info?.previous});
  $('modal').close();await init(pid);notify('Папка связана. Ищем сеансы Codex…')
 }
 if(options.length){
  const select=el('select');select.id='roots';select.ariaLabel='Папка исходников';
  if(options.filter(f=>matches(p,f)).length!==1)select.append(new Option('Выберите папку…',''));
  for(const f of options)select.append(new Option(f.path+(f.office?' · сам офис':''),f.id));
  list.push(select,button(info?'Сменить папку':'Связать папку',()=>link(select.value),'primary'));
 }else if(!info)list.push(el('p','Папок в локальном профиле Codex пока нет. Откройте проект в Codex или выберите папку вручную.'));
 if(account.picker)list.push(button('Выбрать в Finder…',()=>link('finder')));
 if(info)return;
 const pairs=account.projects.filter(x=>!x.paired).map(x=>[x,folders.filter(f=>matches(x,f))]).filter(([,fs])=>fs.length===1);
 if(pairs.length>1&&new Set(pairs.map(([,fs])=>fs[0].id)).size===pairs.length){
  const group=el('details');group.append(el('summary','Связать сразу несколько проектов · '+pairs.length));
  for(const [x,fs] of pairs)group.append(el('p',x.name+' → '+fs[0].path));
  group.append(button('Подключить перечисленные папки',async()=>{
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
   const folders=await api('/api/local/folders');
   if(projectId!==pid)return;
   folderSelector(list,p,folders,null);
  }else if(account.mac){
   list.push(el('p','Mac уже подключён. Для привязки папки выполните в каталоге AgentOffice на этом Mac'),el('code','python3 bridge.py link "'+p.name+'"'));
  }else list.push(el('p','Один код для Mac. При подключении вы сможете выбрать сразу несколько проектов.'),button('Подключить Mac один раз',pairMac,'primary'));
  const details=el('details');
  details.append(el('summary','Ручной выбор через Finder и установка хуков'),el('p','Для отдельного ключа проекта выполните python3 bridge.py connect, вставьте код и выберите папку. Проверьте доверие к командам в Settings → Hooks.'),button('Разовый код проекта',async()=>share('Подключение проекта',(await api(path+'/pair',{})).code,'Выполните python3 bridge.py connect и вставьте код. Он действует 10 минут.')));
  list.push(details);
 }else{
  if(account.local){
   const [info,folders]=await Promise.all([api(path+'/diagnostics'),api('/api/local/folders')]);
   if(projectId!==pid)return;
   if(info.previous)folderSelector(list,p,folders,info)
  }
  if(!list.length)list.push(el('p','Проверьте папку в Терминале на подключённом Mac.'),el('code','python3 bridge.py list'));
  const help=el('details');
  help.append(el('summary','Настройка хуков'),el('p','Выполните python3 bridge.py repair и проверьте Settings → Hooks. Поиск сеансов работает отдельно.'));
  list.push(help);
 }
 if(data?.paired||p.paired)list.push(button('Отозвать ключ',async()=>{if(confirm('Остановить приём событий? История сохранится.')){await api(path+'/revoke',{});$('modal').close();await init(pid)}}));
 list.push(button('Удалить проект из офиса',async()=>{if(confirm('Удалить проект и его журнал из офиса? Локальные файлы проекта сохранятся.')){await api(path+'/delete',{});$('modal').close();await init()}},'danger'));
 modal(p.name,list[0],...list.slice(1))
}
$('manage').onclick=act(manage);
const bg=new Image(),photo=new Image(),canvas=$('room'),ctx=canvas.getContext('2d');
let frame,marks=[],lastScene='',mainOnMap=false,darkness=0;
let motionKey='',departed=new Map(),resting=new Map(),meetingKey='',meetingStart=0;
function scene(visible,which,stamp,main=false,counts=[],overlay={notes:[],arrows:[]}){
 mainOnMap=main||!!overlay.away?.some(a=>a.owner)&&!visible.has(0);
 if(main)visible=new Set([...visible,0]);
 const key=[rev,projectId,$('session').value,$('channel').value,[...visible],which,stamp,innerWidth,demo,main,...counts,JSON.stringify(overlay),playing].join('|');
 if(!bg.naturalWidth||!photo.naturalWidth||!bg.complete||!photo.complete||key===lastScene)return;
 lastScene=key;cancelAnimationFrame(frame);
 const start=performance.now(),reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
 const instance=[projectId,demo,rev,$('session').value,$('channel').value].join('/');
 if(instance!==motionKey){departed.clear();resting.clear();motionKey=instance;meetingKey=''}
 const movement=[which,stamp].join('/');
 if(movement!==meetingKey){meetingStart=start;meetingKey=movement}
 const still=reduced||demo&&!playing,duration=which==='alone'||still?0:1750;
 const from=darkness,to=overlay.lightsOff?1:0;
 const fade=still||from===to?0:to?950:400;
 const away=overlay.away||[];
 const width=away.length?fullWidth:officeWidth;
 if(canvas.width!==width)canvas.width=width;
 const keyOf=a=>a.id??a.i;
 const arrivals=new Map(),slots=new Set();
 for(const a of away){
   const old=departed.get(keyOf(a));
   if(old?.stamp===a.stamp){arrivals.set(keyOf(a),old);slots.add(old.slot)}
 }
 let delay=0;
 for(const a of away){
   if(arrivals.has(keyOf(a)))continue;
   const slot=[0,1,2,3,4,5,6,7].find(n=>!slots.has(n));
   slots.add(slot);arrivals.set(keyOf(a),{slot,stamp:a.stamp,since:start+delay});delay+=340
 }
 departed=arrivals;
 resting=new Map(overlay.notes.flatMap((list,i)=>list.some(n=>n.waiting)?[[i,resting.get(i)??start]]:[]));
 const loop=!still&&(visible.size||away.length||overlay.arrows.length);
 let previous=-Infinity;
 function draw(t){
  const x=duration?clamp((t-meetingStart)/duration):1;
  const progress=fade?clamp((t-start)/fade):1;
  if(x<1||t-previous>40||!loop&&progress===1){
   darkness=from+(to-from)*ease(progress);
   previous=t;
   const rest=Object.fromEntries([...resting].map(([i,since])=>[i,still?1:ease(clamp((t-since)/740))]));
   const trips=away.map(a=>{
    const {slot,since}=departed.get(keyOf(a));
    return {...a,slot,elapsed:still?10:Math.max(0,(t-since)/1000)}
   });
   marks=paint(ctx,bg,photo,visible,which,x,innerWidth<760,main,counts,{...overlay,away:trips,rest,darkness},still?0:t/1000)
  }
  if(x<1||progress<1||loop)frame=requestAnimationFrame(draw)
 }
 draw(start)
}
bg.onload=photo.onload=()=>{if(account?.name)render()};
bg.src='/assets/room.webp';photo.src='/assets/people.webp';
window.addEventListener('resize',()=>{if(account?.name)render()});
$('zoom').onclick=()=>{let on=$('map').classList.toggle('large');$('zoom').textContent=on?'Уместить ↙':'Увеличить ↗';$('map').scrollLeft=($('map').scrollWidth-$('map').clientWidth)/2};
function filterRole(i){if(demo)return;roleFilter=roleFilter===i?-1:i;render()}
function agentAt(x,y){
 const hits=marks.hits||[];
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
   const group=demoOverlay(k).notes[i];
   const item=group.length>1?group[view.index]:view.index===0?group[0]:null;
   if(item)result.unshift({stamp:k*4.5,label:item.text,kind:'event'})
  }
  return result
 }
 if(!board||!n.session)return [];
 const events=board.rows.filter(e=>n.source==='report'
  ?e.source==='report'&&e.ticket===n.ticket&&(e.role===i||e.target===i)
  :e.source==='mac'&&e.session===n.session&&identity(e)===n.id);
 const rows=events.map(e=>({stamp:e.stamp,kind:'event',source:e.source==='mac'?'Хук Codex':'Отчёт',
   label:(e.role>=0&&e.target>=0?roles[e.role]+' · ':'')+(descriptions[e.event]||e.event)+(e.target>=0?' '+roles[e.target]:'')}));
 if(n.source!=='report'&&!view.localRows.length){
  const e=board.snapshot?.items.find(e=>e.session===n.session&&identity(e)===n.id);
  if(e&&e.stamp&&actions[e.action])rows.push({kind:'event',stamp:e.stamp,label:e.activity||actions[e.action],source:'Последний сигнал'})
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
 const parts=[],time=t=>new Date(t*1000).toLocaleTimeString('ru-RU',{hour12:false});
 let date='';
 for(const op of rows){
  const day=view.demo?tr('Симуляция · от начала сценария','Simulation · elapsed'):new Date(op.stamp*1000).toLocaleDateString(en?'en-GB':'ru-RU',{day:'numeric',month:'long',year:'numeric'});
  if(day!==date){parts.push(el('div',day,'opDate'));date=day}
  const send=op.dispatch&&messageView(op.dispatch);
  const comment=op.kind==='commentary'||!!send;
  const row=el('div',null,comment?'opRow opComment':'opRow'),info=el('div');
  row.append(el('time',view.demo?'+'+op.stamp.toLocaleString('ru-RU')+' с':time(op.stamp)),info);
  if(send)info.append(el('b',send.route),el('div',send.body));
  else if(comment)info.append(el('b',tr('Сообщение агента','Agent message')),el('div',prose(op.label)));
  else info.append(el('b',agentCopy(op.label)+(op.added!=null?' · +'+op.added+' −'+op.removed:'')));
  let detail=op.source||'';
  if(op.kind==='call'){
   if(op.end!=null){
    const midnight=new Date(op.stamp*1000).toDateString()!==new Date(op.end*1000).toDateString();
    const day=midnight?new Date(op.end*1000).toLocaleDateString('ru-RU')+' ':'';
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
    if(fromMe||identity(peer)===view.note.id)
     info.append(button(tr('Чат · ','Chat · ')+nickname(fromMe?peer:sender),()=>openChat([sender,peer]),'openThread'))
   }
  }
  parts.push(row)
 }
 view.count.textContent=String(rows.length);
 view.message.textContent=message;
 if(!parts.length)parts.push(el('p',view.busy?'Загрузка истории…':'Для этого агента пока нет записей.','opEmpty'));
 const offset=view.list.scrollTop||0;
 view.list.replaceChildren(...parts);
 view.list.scrollTop=offset
}
function showAgentState(view,note){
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
 if(!view||view.demo||!$('modal').open||view.project!==projectId||view.busy)return;
 const n=view.note;
 if(!data){view.key=null;view.message.textContent='Связь прервана. Показаны последние данные.';return}
 if(state){
  const current=state.overlay.notes.flat().find(v=>v.session===n.session&&v.id===n.id&&
   (n.source!=='report'||v.ticket===n.ticket&&state.overlay.notes[view.i].includes(v)));
  showAgentState(view,current)
 }
 const local=data.detailMode==='local'&&n.source!=='report'&&n.session&&n.id;
 let status=en?'Local time · up to 100 events in 24 hours':local?'Местное время · до 100 записей за 24 часа':'Местное время · доступные события за 24 часа';
 if(local){
  view.busy=true;
  if(!view.key)drawOperations(view,activityRows(view,data),status);
  try{
   const result=await api('/api/projects/'+view.project+'/operations/'+encodeURIComponent(n.session)+'/'+encodeURIComponent(n.id));
   if(openedAgent!==view||!$('modal').open||projectId!==view.project||!data)return;
   view.localRows=result.rows
  }catch{status='Не удалось обновить историю. Повторим автоматически.'}
  finally{view.busy=false}
 }else view.localRows=[];
 if(openedAgent===view&&$('modal').open)drawOperations(view,activityRows(view,data),status)
}
function openAgent({label,i,note,index=0}){
 const meta=el('div',null,'agentMeta'),focus=el('div',null,'agentFocus'),head=el('div',null,'row opHead');
 const count=el('span','0'),list=el('div',null,'opList'),message=el('div','','opHint');
 list.tabIndex=0;
 meta.append(dot(i),demo?'Симуляция':note.source==='report'?'Отчёт · '+note.ticket:
   [project()?.name,note.id&&'ID '+note.id.slice(0,6)].filter(Boolean).join(' · '));
 head.append(el('b',tr('История операций','Operation history')),count);
 modal(label,meta,focus,head,message,list);
 $('modal').classList.toggle('agentWindow',true);
 const view=openedAgent={i,note,index,project:projectId,demo,step,count,message,list,focus,localRows:[]};
 showAgentState(view,note);
 if(demo)drawOperations(view,activityRows(view), 'Пример · шаг '+(step+1)+' из '+demoSteps.length);
 else refreshAgent()
}
function canvasHit(e){
 const b=canvas.getBoundingClientRect();
 return [(e.clientX-b.left)*canvas.width/b.width,(e.clientY-b.top)*1024/b.height]
}
canvas.onpointermove=e=>{const [x,y]=canvasHit(e);canvas.style.cursor=agentAt(x,y)||arrowAt(x,y)?'pointer':''};
canvas.onclick=e=>{
 const [x,y]=canvasHit(e),hit=agentAt(x,y);
 if(hit)return openAgent(hit);
 const edge=arrowAt(x,y);
 if(edge)return openChat(endpoints(edge));
 const i=marks.findIndex(([a,d,w,h])=>Math.abs(x-a)<w/2&&Math.abs(y-d)<h/2);
 if(i===0&&mainOnMap)return notify('Product owner · основной сеанс Codex');
 if(i>=0)filterRole(i);else{let j=people.findIndex(([,,,[a,d,w,h]])=>x>a&&x<a+w&&y>d&&y<d+h);if(j===0&&mainOnMap)return notify('Product owner · основной сеанс Codex');if(j>=0)filterRole(j)}
};
function showTeam(visible,counts=[],latest=new Map(),reported=new Set(),current=[],notes=[]){
 $('roster').replaceChildren(...roles.map((name,i)=>{
  const owner=i===0&&mainOnMap,group=notes[i]||[];
  const b=button('',()=>owner?notify('Product owner · основной сеанс Codex'):filterRole(i),(visible.has(i)||group.length?'hot ':'')+(roleFilter===i?'selected':''));
  const live=current.find(e=>owner?e.role===-1&&!e.actor:e.role===i);
  const title=(owner?'Product owner':name)+(group.length===1&&group[0].nickname?' · '+group[0].nickname:'');
  b.append(dot(i),title,el('span',demo?(visible.has(i)?'Сценарий':'—'):live?describeStatus(live.status)+(counts[i]>1?' × '+counts[i]:''):counts[i]?'Старт × '+counts[i]:reported.has(i)?'Старт · отчёт':visible.has(i)?'Передача':latest.get(i)?.event==='SubagentStop'?'Стоп получен':'Нет сигнала'));
  if(group.length>1)group.forEach((note,n)=>b.append(el('span',(n+1)+'. '+(note.nickname?note.nickname+' · ':'')+(note.waiting?'Zzzz… ':note.previous?'Последнее · ':'')+note.text)));
  return b
 }))
}
function entry(e){
 const row=el('div',null,'entry'),top=el('div',null,'row'),name=el('b');
 const who=e.source==='mac'&&e.actor?named(e):roles[e.role];
 name.append(dot(e.role),(who?who+' · ':'')+(e.pipeline?'Запрос PIPELINE':descriptions[e.event])+(e.target>=0?' '+roles[e.target]:''));
 const date=new Date(e.stamp*1000),time=el('time',date.toLocaleTimeString('ru-RU'));time.title=date.toLocaleString('ru-RU');
 top.append(name,time);row.append(top,el('div',[sources[e.source],e.ticket||e.session.slice(0,6),date.toLocaleDateString('ru-RU',{day:'2-digit',month:'2-digit'}),e.event].join(' · '),'meta'));
 return row
}
function showSessions(state,online){
 const wrap=$('sessions');
 wrap.hidden=!state.sessionRows.length;
 if(wrap.hidden)return;
 const title=el('div',null,'row');
 title.append(el('b','Сеансы Codex'),el('span','С сигналом · '+state.current.length,'hint'));
 const out=[title],members=new Map(state.sessionRows.map(e=>[e.actor||e.session,e]));
 for(const e of state.sessionRows){
   if(roleFilter>=0&&roleFilter!==e.role)continue;
   const node=button('',()=>{$('session').value=$('session').value===e.session?'':e.session;render()},'liveItem');
   const group=state.overlay.notes[e.role<0&&!e.actor?0:e.role];
   const index=group?.findIndex(n=>n.id===identity(e));
   const name=memberName(e)+(group?.length>1&&index>=0?' №'+(index+1):'')+' · '+nickname(e);
   const live=online&&state.current.includes(e);
   const id=e.ticket||e.session.slice(0,6);
   const flag=el('span',online?describeStatus(e.status):tr('Нет связи','Offline'),live?(e.source==='runtime'?'running':'recent'):'hint');
   const first=el('div',null,'row'),label=el('b');
   label.append(dot(!e.actor&&e.role===-1?0:e.role),name);first.append(label,flag);
   const source=e.source==='runtime'?'Codex API':tr('Журнал','Log');
   const time=new Date(e.stamp*1000).toLocaleTimeString('ru-RU');
   const note=describe(e,members);
   const more=live&&note.details.length>0;
   node.append(first);
   if(live&&note.waiting)node.append(el('div',note.text,'taskDetail'));
   if(more)for(const [title,value] of note.details){
    const line=el('div',null,'taskDetail');
    line.append(el('span',title+' · '),value);
    node.append(line)
   }
   node.append(el('div',[id,!more&&(en?actionEN:actions)[e.action],source,time].filter(Boolean).join(' · '),'meta'));
   const card=el('div',null,'sessionCard');
   const historyButton=button(tr('История','History'),()=>openAgent({
    i:e.role<0&&!e.actor?0:e.role,label:name,index:Math.max(index??0,0),
    note:live?note:{...note,text:'',details:[]}
   }),'historyButton');
   historyButton.title='История операций · '+name;
   card.append(node,historyButton);out.push(card)
 }
 wrap.replaceChildren(...out)
}
$('language').onclick=changeLanguage;
function render(){
 $('add').textContent=tr('＋ Проект','＋ Add project');
 $('language').textContent=en?'EN ⇄ RU':'RU ⇄ EN';
 translationInfo();
 document.body.classList.toggle('sim',demo);
 $('playback').hidden=!demo;$('filters').hidden=demo;$('demo').textContent=demo?'К событиям':'Симуляция';
 $('source').textContent=demo?'СИМУЛЯЦИЯ · ПРИМЕР':'СОБЫТИЯ ПРОЕКТА';
 const box=$('context'),log=$('events'),signal=$('signal');
 $('sessions').hidden=$('diagnostic').hidden=true;
 if(demo){
  const [party,label,cast]=demoSteps[step],set=new Set(cast);
  signal.textContent='Симуляция · без записи';signal.className='mock';
  $('play').textContent=playing?'Пауза':'Старт';$('stage').textContent=(step+1)+' / '+demoSteps.length;
  $('summary').textContent=label;$('active').textContent='Пример';$('clock').textContent='Сценарий';
  box.replaceChildren(el('b',label),'Это вымышленная задача. Журнал проекта не изменяется.');
  log.replaceChildren(...demoSteps.slice(0,step+1).reverse().map(([p,l],j)=>el('div',(step+1-j)+'. '+l,'entry')));
  const sample=demoOverlay(step);rememberPairs(sample.arrows);sample.lightsOff=!set.size;scene(set,party,step,false,[],sample);showTeam(set,[],new Map(),new Set(),[],sample.notes);return
 }
 const online=data?.paired&&data.beat&&data.now-data.beat<40;
 signal.textContent=!projectId?'Создайте первый проект':!data?'Связь не установлена':!data.paired?(account.local||account.mac?'Папка не выбрана':'Mac не подключён'):online?'Сборщик на связи':'Нет связи со сборщиком';
 signal.className=online?'up':'';
 $('clock').textContent=data?new Date(data.now*1000).toLocaleTimeString('ru-RU'):'—';
 const snap=data?.snapshot;
 distinguish([...(snap?.items||[]),...(data?.rows||[]).filter(e=>e.source==='mac'&&e.actor)]);
 const items=(!$('channel').value||$('channel').value==='sessions')?(snap?.items||[]):[];
 if(snap?.hooks==='mixed'||snap?.hooks==='missing'){
   $('diagnostic').hidden=false;
   $('diagnostic').textContent=(snap.hooks==='mixed'?'Два источника хуков. ':'Проверьте хуки. ')+'На Mac в папке офиса выполните python3 bridge.py repair. Сеансы читаются отдельно.'
 }
 const all=(data?.rows||[]).filter(e=>!$('channel').value||e.source===$('channel').value);
 const sessions=new Map();
 for(const e of [...items,...all]){if(!sessions.has(e.session)||(e.ticket&&!sessions.get(e.session).includes(' · ')))sessions.set(e.session,(e.ticket?e.ticket+' · ':'')+e.session.slice(0,6))}
 const select=$('session'),prev=select.value;
 if(data&&(select.options.length!==sessions.size+1||select.dataset.list!==JSON.stringify([...sessions]))){
  select.dataset.list=JSON.stringify([...sessions]);select.replaceChildren(new Option('Все сеансы',''),...[...sessions].map(([s,l])=>new Option(l,s)));
  if(sessions.has(prev))select.value=prev
 }
 const rows=all.filter(e=>!select.value||e.session===select.value);
 const projectState=derive(data?.rows||[],data?.now,online,snap?.items||[],snap?.links||[]);
 const state=select.value||$('channel').value
  ?derive(rows,data?.now,online,items.filter(e=>!select.value||e.session===select.value),snap?.links||[])
  :projectState;
 state.overlay.lightsOff=lightsOff(data,online,projectState)&&!state.visible.size&&!state.main
  &&!isOfficeMismatch(project(),data?.folder)&&data?.folder?.exists!==false;
 rememberPairs(state.overlay.arrows);
 showSessions(state,online);
 refreshChat();
 refreshAgent(projectState);
 const {visible,counts,parallel,meeting,latest,active}=state;
 const gather=meeting&&[meeting.role,meeting.target].every(i=>state.overlay.notes[i].length<=1);
 if(gather)parties.explicit={[meeting.role]:0,[meeting.target]:3};
 scene(visible,gather?'explicit':'alone',meeting?.seq||0,state.main,counts,state.overlay);
 showTeam(visible,counts,latest,state.reported,state.current,state.overlay.notes);
 const peer=(i,id)=>{
   const list=state.overlay.notes[i],j=list.findIndex(n=>n.id===id);
   const person=list[j]||state.overlay.away.find(a=>a.id===id);
   const name=person?.owner?'Product owner':roles[i];
   if(person?.nickname)return person.nickname+' ('+name+')';
   return name+(list.length>1&&j>=0?' №'+(j+1):'')
 };
 const total=[...new Set([...visible,...(state.main?[0]:[])])].reduce((n,i)=>n+Math.max(1,state.overlay.notes[i].length),0);
 $('active').textContent='У столов · '+total+(state.overlay.away.length?' · Перерыв · '+state.overlay.away.length:'');
 $('summary').textContent=state.overlay.lightsOff?'Активных задач не видно · свет выключен':meeting?'По отчёту · '+roles[meeting.role]+' → '+roles[meeting.target]:state.overlay.arrows.length?state.overlay.arrows.map(({a,b,sender,receiver})=>peer(a,sender)+' → '+peer(b,receiver)).join(' · '):state.reported.size?'По отчётам · '+[...state.reported].map(i=>roles[i]).join(', '):parallel?'Review и QA · старты в одном шаге':state.current.length?'Сеансов с активностью · '+state.current.length:online?'По событиям · 1 свободный стол':'Офис · 8 ролей и 1 свободный стол';
 const shown=rows.filter(e=>roleFilter<0||e.role===roleFilter||e.target===roleFilter);
 let headline=roleFilter>=0?roles[roleFilter]:!projectId?'Добавьте проект':!data?'Получение событий':!data.paired?'Выберите папку проекта':!online?'Нет свежего сигнала':!rows.length?'Ожидаем первое событие':parallel?'Review и QA параллельно':active.length?'Получен старт агента':state.reported.size?'Отчёт агента':'Последние события';
 let hint=!projectId?'Нажмите «＋ Проект» и укажите название.':!data?'Проверяем соединение с сервером.':!data.paired?(account.local||account.mac)?'Mac уже подключён. Укажите папку этого проекта.':'Откройте настройки подключения.':!online?'Проверьте сборщик на Mac. Здесь показана только история.':!rows.length?'Проверьте /hooks в Codex и откройте новый диалог. Также проверьте фильтры.':(shown.length?'Событий в выборке · '+shown.length:'Нет событий по фильтру')+(data.rows.length===1000?' · окно ограничено':'');
 if(online&&snap&&roleFilter<0&&(!$('channel').value||$('channel').value==='sessions')){
   headline=parallel?'Review и QA параллельно':state.current.length?'Обнаружена активность':active.length?'Получен старт агента':state.sessionRows.length?'Последние сеансы':'Ищем сеансы Codex';
   hint=(snap.runtime?'Доступен локальный сервер Codex. ':snap.logs?'Доступны локальные журналы. ':'Нет доступа к локальным сеансам. ')+(state.sessionRows.length?'Обновляется автоматически.':'Проверьте папку и выбранный сеанс.');
   if(account.local&&state.current.length){
    const total=state.current.length;
    const count=state.current.filter(e=>e.dispatch||e.assignment||e.progress||e.step||e.teamStep||e.activity).length;
    hint=data.detailMode==='disabled'?'Детали отключены через OFFICE_PLAN_TITLES=0.':
      data.detailMode==='unavailable'?'Проверьте локальную привязку проекта в разделе «Подключение».':
      'Детали задач · '+count+' из '+total+(count<total?'. Если описания нет, показан тип события.':'')
   }
 }
 const wrong=isOfficeMismatch(project(),data?.folder);
 const missing=data?.folder&&!data.folder.exists;
 if(wrong||missing){
   headline=missing?'Папка не найдена':'Выбрана папка Agent Office';
   hint='Сейчас отслеживается «'+data.folder.name+'». Выберите папку исходников '+project().name+'.'
 }else if(online&&snap&&!snap.items.length&&data.folder&&roleFilter<0&&!$('channel').value){
   headline='Сеансов в «'+data.folder.name+'» не найдено';
   hint=snap.logs?'Проверьте, где Codex открыл проект.':'Проверьте доступ к локальным журналам Codex.'
 }
 box.replaceChildren(el('b',headline),hint);
 if(data?.folder&&(wrong||missing||!snap?.items.length))box.append(el('br'),button(wrong||missing?'Сменить папку':'Проверить папку',manage));
 if(!projectId)box.append(el('br'),button(tr('Подключить первый проект','Connect first project'),()=>$('add').onclick(),'primary'));
 if(projectId&&data&&!data.paired)box.append(el('br'),button('Выбрать папку',manage));
 if(roleFilter>=0)box.append(el('br'),button('Снять фильтр',()=>filterRole(roleFilter)));
 log.replaceChildren(...shown.slice(0,100).map(entry));if(shown.length>100)log.append(el('p','Показаны 100 последних событий. Выберите сеанс для уточнения.'));
}
async function poll(){
 if(!projectId||demo||pending||!account?.name)return;
 pending=true;const id=rev;
 try{const update=await api('/api/projects/'+projectId);if(rev===id&&!demo){data=update;project().paired=data.paired;$('manage').textContent=data.paired?'Подключение':'Выбрать папку';render()}}
 catch(e){if(rev===id&&!demo){data=null;render();$('signal').textContent='Сервер недоступен'}}
 finally{pending=false;if(rev!==id&&!demo)poll()}
}
$('channel').onchange=()=>{$('session').value='';roleFilter=-1;render()};$('session').onchange=render;
function advance(d){step=(step+d+demoSteps.length)%demoSteps.length;deadline=Date.now()+(step===demoSteps.length-1?9500:4500);render()}
$('prev').onclick=()=>{playing=false;advance(-1)};$('next').onclick=()=>{playing=false;advance(1)};
$('play').onclick=()=>{playing=!playing;advance(0)};
$('demo').onclick=()=>{rev++;demo=!demo;playing=demo;roleFilter=-1;step=0;data=null;advance(0);if(!demo)poll()};
setInterval(()=>{if(playing&&Date.now()>=deadline)advance(1)},200);
setInterval(poll,2300);
setInterval(()=>{
 if(pageBuild&&account?.name&&(demo||!projectId))api('/api/me').catch(()=>{})
},10000);
init().catch(()=>notify('Сервер не отвечает. Обновите страницу.'));
