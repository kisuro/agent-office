'use strict';
// Transfers are drawn as polylines. Pick the nearest segment in CSS pixels,
// including the arrow head, independent of canvas resolution or zoom.
function routeAt(x,y,paths,radius){
 let best=radius,hit;
 for(const {edge,points} of paths||[]){
  for(let i=1;i<points.length;i++){
   const a=points[i-1],b=points[i],dx=b.x-a.x,dy=b.y-a.y;
   const t=Math.max(0,Math.min(1,((x-a.x)*dx+(y-a.y)*dy)/(dx*dx+dy*dy||1)));
   const d=Math.hypot(x-a.x-t*dx,y-a.y-t*dy);
   if(d<=best){best=d;hit=edge}
  }
 }
 return hit
}
function arrowAt(x,y){
 return routeAt(x,y,marks.routes,Math.min(52,12*canvas.width/canvas.getBoundingClientRect().width))
}

const sampleChats=[
 [['Уточни, как искать товар.','How should product search work?'],['По первой букве имени.','Match the first letter of the product name.']],
 [['Подготовь подсказку для поиска.','Write a search hint.'],['Покажи поле поиска над списком.','Put the search box above the list.']],
 [['Текст готов. Введите название товара.','The hint is ready. Enter a product name.'],['Макет готов. Поле над списком.','The design is ready. The field goes above the list.'],['Добавлю поле над списком.','I’ll add the field above the list.']],
 [['Фильтры готовы, подключи поиск.','The filters are ready. Connect search.']],
 [['Проверь обработку фильтра.','Review the filter logic.'],['Проверь поиск по первой букве.','Test search by first letter.']],
 [['Код проверен, замечаний нет.','Code reviewed. No issues found.']],
 [['Поиск не учитывает заглавные буквы.','Search fails with uppercase letters.'],['Спасибо, передам разработчику.','Thanks, I’ll tell the developer.']],
 [['Исправь поиск по заглавной букве.','Fix uppercase search.']],[],
 [['Проверь исправленный фильтр.','Review the updated filter.'],['Повтори тест с заглавной буквой.','Recheck uppercase search.']],
 [['Исправление проверено.','I reviewed the fix.'],['Теперь обе проверки проходят.','Both tests now pass.']],
 [['Подготовь выпуск.','Prepare the release.'],['Выпуск готов.','The release is ready.']],[]
];
let openedChat=null,pairScope='',pairs=new Map();
function endpoints(edge){
 function person(i,id){
  if(demo)return {role:i,actor:id||'demo'+i+'-0'};
  if(!id)return {role:i,source:'report'};
  return data?.snapshot?.items.find(e=>identity(e)===id)||{role:i,actor:id}
 }
 return [person(edge.a,edge.sender),person(edge.b,edge.receiver)]
}
function pairKey(pair){return pair.map(identity).sort().join(':')}
function rememberPairs(arrows){
 const scope=[account?.name,projectId,demo,$('session').value,$('channel').value].join('|');
 if(scope!==pairScope){closeChat();pairs.clear();pairScope=scope}
 for(const edge of arrows){
  const pair=endpoints(edge);
  if(!pair.every(identity))continue;
  const key=pairKey(pair);
  // A pair is unordered for chat. Keep its newest observed direction separately.
  if(!demo&&pairs.get(key)?.stamp>=edge.stamp)continue;
  const participants=pair.map(({actor,session,role})=>({actor,session,role}));
  pairs.delete(key);pairs.set(key,{pair:participants,kind:edge.kind,stamp:edge.stamp})
 }
 const wrap=$('pairs');
 wrap.hidden=!pairs.size;
 const ordered=[...pairs.entries()].reverse();
 if(!demo)ordered.sort((a,b)=>b[1].stamp-a[1].stamp);
 for(const [key] of ordered.splice(16))pairs.delete(key);
 wrap.replaceChildren(...ordered.map(([key,{pair,kind,stamp}],index)=>{
  const label=pair.map(p=>nickname(p)).join(' ↔ ');
  const b=button((index?'':tr('Переписка · ','Chat · '))+label,()=>openChat(pair));
  b.dataset.focus='pair:'+key;
  b.ariaPressed=String(!!openedChat&&pairKey(openedChat.pair)===key);
  b.title=pair.map(named).join(' ↔ ');
  if(!demo){
   const type={delegate:tr('Поручение','Assignment'),send:tr('Сообщение','Message'),reply:tr('Результат','Result')}[kind];
   const time=new Date(stamp*1000).toLocaleTimeString(en?'en-GB':'ru-RU');
   b.append(el('span',[type,pair.map(p=>nickname(p)).join(' → '),time].filter(Boolean).join(' · ')))
  }
  return b
 }))
}
const reviewMessages=[
 [4,0,0,'Фильтр готов к проверке.','The filter is ready for review.'],
 [1,0,0,'Регистр первой буквы не должен влиять на выдачу.','The first letter should match regardless of case.'],
 [3,5,0,'Проверь, когда показывается пустая выдача.','Check when the empty state appears.'],
 [5,6,0,'Проверь поиск по первой букве.','Can you try searching by the first letter?'],
 [6,5,1,'По запросу «m» вижу все три товара.','Typing “m” returns all three products.'],
 [5,6,2,'А если ввести заглавную «M»?','What happens with a capital “M”?'],
 [6,5,3,'Список пуст. Проверю ещё раз без фильтров.','No results. I’ll try again with the filters cleared.']
];
function demoMessages(view){
 const rows=[];
 for(let i=0;i<=view.step;i++){
  if(i===4){
   for(const [a,b,offset,ru,eng] of reviewMessages){
    const from='demo'+a+'-0',to='demo'+b+'-0';
    if(view.ids.includes(from)&&view.ids.includes(to))
     rows.push({sender:from,stamp:i*4.5+offset,text:tr(ru,eng),status:'sent'})
   }
   continue
  }
  demoOverlay(i).arrows.forEach((edge,j)=>{
   const [a,b]=endpoints(edge).map(identity);
   if(view.ids.includes(a)&&view.ids.includes(b))
    rows.push({sender:a,stamp:i*4.5+j,text:sampleChats[i][j][en?1:0],status:'sent'})
  })
 }
 return rows
}
function markPair(){
 for(const b of $('pairs').children)b.ariaPressed=String(!!openedChat&&b.dataset.focus==='pair:'+pairKey(openedChat.pair))
}
function closeChat(restore=false){
 const origin=openedChat?.origin;
 openedChat=null;
 $('chatPanel').hidden=true;
 $('chatBody').replaceChildren();
 $('chatTitle').textContent='';
 markPair();
 if(restore)focusControl(origin,false)
}
function openChat(pair){
 const ids=pair.map(identity);
 const origin=openedAgent?.origin||'pair:'+pairKey(pair);
 const hint=el('div','','opHint'),list=el('div',null,'chatLog'),controls=el('div',null,'chatTools');
 list.tabIndex=0;
 if($('modal').open)$('modal').close();
 $('chatBody').replaceChildren(controls,hint,list);
 $('chatPanel').hidden=false;
 const view=openedChat={pair,ids,origin,project:projectId,demo,step,hint,list,controls,rows:[],first:true,original:!translateLive};
 if(demo){playing=false;view.rows=demoMessages(view);render()}
 if(!ids.every(Boolean))view.notice='report';
 else if(!demo&&!localAccess())view.notice='local';
 drawChat(view);
 if(!demo)refreshChat();
 markPair();
 $('closeChat').focus({preventScroll:true});
 $('chatPanel').scrollIntoView?.({block:innerWidth<=850?'start':'nearest'})
}
async function refreshChat(){
 const view=openedChat;
 if(!view||view.demo||!localAccess()||view.notice||view.busy||view.project!==projectId)return;
 view.busy=true;
 try{
  const path='/api/projects/'+view.project+'/chat/'+view.ids.map(encodeURIComponent).join('/');
  const r=await api(path+(view.version?'?version='+encodeURIComponent(view.version):''));
  if(view!==openedChat||view.project!==projectId)return;
  if(!r.unchanged){view.rows=r.rows;view.version=r.version;view.partial=r.partial}
  view.failed=false;view.loaded=true
 }catch(error){
  if(view!==openedChat)return;
  if(error.status===403)return denyDetails();
  if(error.status===404){view.rows=[];view.version='';view.partial=false}
  view.failed=true
 }
 finally{view.busy=false;if(view===openedChat)drawChat(view)}
}
function drawChat(view){
 const {list,hint,controls,pair,rows}=view;
 if(view!==openedChat)return;
 $('chatTitle').textContent=pair.map(p=>nickname(p)||memberName(p)).join(' ↔ ');
 const key=JSON.stringify([view.version,view.loaded,view.failed,view.original,en,translationRevision,view.partial,rows.length]);
 if(view.key===key)return;
 view.key=key;
 const bottom=view.first||list.scrollHeight-list.scrollTop-list.clientHeight<48,offset=list.scrollTop;
 const focused=document.activeElement?.dataset.focus;
 controls.replaceChildren(el('span',view.demo?tr('Симуляция · от начала','Simulation · elapsed'):tr('Местное время','Local time')));

 if(!view.demo&&!view.notice)controls.append(button(view.original?tr('Перевести','Translate'):tr('Оригинал','Original'),()=>{
   view.original=!view.original;
   if(!view.original)enableTranslation();
   drawChat(view)
 }));
 if(controls.children[1])controls.children[1].dataset.focus='chatTranslate';
 const notice=view.notice==='report'?tr('У передачи по отчёту нет идентификаторов участников.','A role report has no participant IDs.'):
  view.notice?tr('Чат доступен владельцу в локальном офисе с включёнными деталями.','Open the local office as owner with details enabled.'):'';
 const comments=rows.filter(row=>row.kind==='commentary').length;
 const count=tr('Сообщений · ','Messages · ')+(rows.length-comments)+(comments?tr(' · Комментариев · ',' · Comments · ')+comments:'');
 hint.textContent=notice||(view.failed?tr('Не удалось обновить чат. Повторяем запрос…','Could not refresh chat. Retrying…'):
   view.partial?tr('Часть журналов недоступна.','Some logs are unavailable.'):
   view.demo||view.loaded?count:tr('Загрузка…','Loading…'));
 if(!view.original&&!view.demo&&translationFailure&&!view.notice){
  hint.append(' · ',tr('Показан оригинал. ','Showing original. '),button(localModel?tr('Повторить с Ollama','Retry Ollama'):tr('Локальная Ollama','Use local Ollama'),()=>{
   localModel=true;enableTranslation();drawChat(view)
  }))
 }
 const parts=[];
 let day='';
 for(const row of rows){
  const index=view.ids.indexOf(row.sender);
  if(index<0)continue;
  const date=new Date(row.stamp*1000),locale=en?'en-GB':'ru-RU';
  const current=view.demo?'':date.toLocaleDateString(locale,{day:'numeric',month:'long',year:'numeric'});
  if(day!==current){day=current;parts.push(el('div',day,'chatDate'))}
  const comment=row.kind==='commentary';
  const item=el('article',null,comment?'bubble commentary':'bubble'+(index?' other':'')),who=el('b');
  const person=pair[index];
  who.append(dot(person.role<0&&!person.actor?0:person.role),named(person));
  const body=view.demo||view.original?row.text:translated(row.text);
  const meta=el('footer'),clock=view.demo?'+'+row.stamp+tr(' с',' s'):date.toLocaleTimeString(locale,{hour12:false});
  item.append(who);
  if(comment)item.append(el('small',tr('Публичный комментарий','Public comment')));
  if(row.kind==='delegate')item.append(el('small',tr('Поручение','Assignment')));
  if(body)item.append(el('div',body));
  if(row.encrypted)item.append(el('em',tr('Текст в журнале зашифрован','Encrypted in the log')));
  else if(!body||row.hidden)item.append(el('em',row.hidden?(body?tr('Часть сообщения скрыта','Partially redacted'):tr('Текст скрыт фильтром','Filtered text')):tr('В журнале нет текста','No text in log')));
  if(body&&body!==row.text)meta.append(tr('Перевод · ','Translated · '));
  if(!comment&&row.status==='failed')meta.className='danger';
  if(!comment&&row.status!=='sent')meta.append(tr(row.status==='failed'?'Ошибка · ':'Без подтверждения · ',row.status==='failed'?'Failed · ':'Unconfirmed · '));
  meta.append(el('time',clock));item.append(meta);parts.push(item)
 }
 if(!parts.length&&!view.notice&&!view.failed&&(view.loaded||view.demo))parts.push(el('p',tr('В доступных журналах нет сообщений этой пары. Стрелка может означать возврат результата.','No messages found for this pair. An arrow may indicate a returned result.')));
 list.replaceChildren(...parts);
 list.scrollTop=bottom?list.scrollHeight:offset;
 if(rows.length)view.first=false;
 if(focused==='chatTranslate')focusControl(focused)
}

// Live prose remains verbatim until the viewer requests local translation.
let translateLive=false,translationRevision=0,localModel=false,translating=false;
const cacheText=new Map(),queueText=new Set(),engines=new Map();
let currentText='';
function translationInfo(){
 const panel=$('languageInfo');
 panel.hidden=demo||!account?.local||data?.detailMode!=='local';
 if(panel.hidden)return;
 const toggle=button(translateLive?tr('Оригинал','Original'):tr('Перевести на русский','Translate to English'),()=>{
  if(translateLive){translateLive=false;queueText.clear();translationRevision++;render()}else enableTranslation()
 });
 toggle.dataset.focus='translate';
 panel.replaceChildren(toggle,' ',translateLive?tr('Локальный перевод','Local translation'):tr('Сообщения на языке авторов','Messages in their original language'));
 if(translateLive&&translationFailure){
  panel.append(' · ',tr('Показан оригинал. ','Showing original. '),button(localModel?tr('Повторить с Ollama','Retry Ollama'):tr('Перевод через локальную Ollama','Use local Ollama'),()=>{
   localModel=true;enableTranslation()
  }))
 }
}
let translationFailure=false;
function enableTranslation(){
 translateLive=true;translationFailure=false;translationRevision++;
 const target=en?'en':'ru',source=en?'ru':'en';
 if(!localModel&&!engines.has(target)&&window.Translator?.create){
  engines.set(target,window.Translator.create({sourceLanguage:source,targetLanguage:target}).catch(()=>null))
 }
 if(!localModel&&!engines.has(target))translationFailure=true;
 render()
}
function translated(text){
 if(!text||!translateLive||demo||!account?.local||data?.detailMode!=='local')return text;
 const target=en?'en':'ru';
 if(en?!/[а-яё]/i.test(text):/[а-яё]/i.test(text)||!/[a-z]{3}/i.test(text))return text;
 const key=target+text;
 if(cacheText.has(key))return cacheText.get(key);
 if(key!==currentText&&!translationFailure&&text.length<=8192&&cacheText.size+queueText.size<500){queueText.add(key);void translateNext()}
 return text
}
async function translateNext(){
 if(translating||!queueText.size||!translateLive||translationFailure)return;
 translating=true;
 const epoch=detailEpoch,key=queueText.values().next().value,target=key.slice(0,2),text=key.slice(2);
 queueText.delete(key);currentText=key;
 try{
  const engine=await engines.get(target);
  if(epoch!==detailEpoch||!localAccess())return;
  const output=localModel?(await api('/api/local/translate',{text,target})).text:await engine.translate(text);
  if(!output)throw Error();
  if(epoch===detailEpoch&&localAccess())cacheText.set(key,output);
  // Entries are discarded when the selected project changes.
 }catch{if(epoch===detailEpoch){translationFailure=true;queueText.clear();engines.delete(target)}}
 finally{
  translating=false;currentText='';translationRevision++;
  if(translateLive&&!demo&&account?.name){render();if(openedChat)drawChat(openedChat)}
  void translateNext()
 }
}
function changeLanguage(){
 en=!en;
 syncLanguage();
 try{localStorage.setItem('ao-agent-language',en?'en':'ru')}catch{}
 queueText.clear();translationRevision++;
 if(translateLive&&!demo)enableTranslation();else render();
 if(openedChat){
  if(openedChat.demo)openedChat.rows=demoMessages(openedChat);
  drawChat(openedChat)
 }
}
const labels={
 'Вызов без названия в журнале':'Unnamed call','Вызов команды':'Running command','Выполнение JavaScript':'Running JavaScript',
 'Выполнение сценария Codex':'Running Codex script','Выполнение сценария в браузере':'Running browser script',
 'Делегирование':'Delegation','Делегирование задачи':'Assigning task','Завершение команды':'Command finished',
 'Запрос к серверу':'Server request','Запрос ответа':'Requesting input','Запрос ответа пользователя':'Requesting user input',
 'Запрос разрешения':'Requesting permission','Изменение размера окна':'Resizing window','Инструмент':'Tool',
 'Инструмент недоступен':'Tool unavailable','История изменений':'Change history','Карточка задачи':'Task details',
 'Команда Git':'Git command','Команда терминала':'Terminal command','Нажатие на странице':'Page click',
 'Обновление локальной ветки':'Updating local branch','Обновление плана':'Updating plan','Обращение к MCP':'MCP call',
 'Ожидание агентов':'Waiting for agents','Ожидание закончено':'Wait over','Ожидание ответа':'Waiting for a response',
 'Ответ без данных о вызове':'Response without call details','Ответ на запуск агента':'Agent launch response',
 'Ответ на передачу сообщения':'Message response','Открытие страницы':'Opening page','Отправка задания агенту':'Assigning task',
 'Отправка изменений в Git':'Git push','Ошибка выполнения':'Execution failed','Ошибка инструмента':'Tool failed',
 'Передача уточнений агенту':'Sending clarification','Подготовка к коммиту':'Staging changes','Поиск в интернете':'Web search',
 'Поиск доступных инструментов':'Looking for tools','Поиск по файлам':'File search','Получение обновлений Git':'Git fetch',
 'Правки не применены':'Changes not applied','Правки файлов':'File edits','Проверка CI':'Checking CI',
 'Проверка версии Git':'Checking Git version','Проверка консоли браузера':'Browser console','Проверка окружения':'Environment check',
 'Проверка сетевых запросов':'Inspecting network requests','Проверка статуса Git':'Git status','Проверка страницы в браузере':'Checking page',
 'Проверка структуры страницы':'Checking page structure','Просмотр':'Viewing','Просмотр изменений':'Viewing changes',
 'Просмотр изображения':'Viewing image','Просмотр списка файлов':'Listing files','Работа с ветками Git':'Git branches',
 'Работа с копиями Git':'Git worktrees','Сборка':'Build','Связь с запущенным процессом':'Interacting with process',
 'Слияние веток Git':'Git merge','Снимок страницы':'Page snapshot','Создание коммита':'Git commit',
 'Создание файла':'Creating file','Сообщение':'Message','Сообщение агенту':'Agent message','Список доступных инструкций':'Available instructions',
 'Список ресурсов MCP':'MCP resources','Список файлов Git':'Git files','Удаление файла':'Deleting file',
 'Чтение инструкций':'Reading instructions','Чтение файла':'Reading file','Чтение файлов':'Reading files','индекс Git':'Git index',
'Сообщение агента':'Agent message','Правки применены':'Changes applied','Поиск в коде':'Code search','Правки':'Edits','Тесты':'Tests','Чтение':'Read','Проверка правок':'Review changes','Изменение файла':'File edit','Команда':'Command','Результат инструмента':'Tool result','Действие в браузере':'Browser action','Проверка изменений':'Check changes','План':'Plan','Действие':'Action','Последнее действие':'Last action','Поручение':'Assignment','Агент':'Agent','План команды':'Team plan','Начало шага':'Turn started','Шаг завершён':'Turn completed','Шаг прерван':'Turn interrupted','Запуск тестов':'Test run','Запускаю тесты':'Running tests','В работе':'Working','Старт агента':'Agent started','Проверка кода':'Code review'};
function agentCopy(text){
 if(!text||!en)return text;
 const [first,...rest]=text.replace(/ и др\.$/,' and more').split(' · ');
 return [first,...rest].map(v=>Object.hasOwn(labels,v)?labels[v]:v.replace(/^строки /,'lines ').replace(/^Запуск /,'Running ')).join(' · ')
}
