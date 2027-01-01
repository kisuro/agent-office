'use strict';
// Local owner only. Keep the report in memory and persist only settings and opaque IDs.
window.costMonitor=(()=>{
 const math=CostMath;
 const dialog=document.getElementById('costDialog'),open=document.getElementById('costOpen');
 let panel,enabled=false,request,report,failed=false,settings,rows,pool,alerts=[],revision=0;
 let pid='',date='',view='project',selected='',returnFocus,scroll=0;
 const units=['total','cost'],fields=['input','read','write','output'];
 const locale=()=>en?'en-US':'ru-RU';
 const number=n=>n.toLocaleString(locale(),{maximumFractionDigits:10});
 const time=t=>new Date(t*1000).toLocaleString(locale(),{dateStyle:'short',timeStyle:'short'});
 const value=(n,unit)=>n==null?'—':unit==='cost'?n.toLocaleString(locale(),{style:'currency',currency:'USD',maximumFractionDigits:12}):number(n);
 const names=()=>({total:tr('Токены','Tokens'),cost:tr('Оценка стоимости','Estimated cost'),
  input:tr('Вход без кэша','Uncached input'),read:tr('Чтение из кэша','Cache reads'),
  write:tr('Запись в кэш','Cache writes'),output:tr('Выход','Output'),
  project:tr('Проекты','Projects'),task:tr('Задачи','Tasks'),model:tr('Модели','Models'),
  agent:tr('Агенты','Agents'),chat:tr('Чаты','Chats')});
 const short=id=>id.slice(-8);
 const taskName=t=>(t.description||tr('Задача','Task'))+' · '+short(t.last.task);
 const projectName=id=>id?report.projects.find(p=>p.id===id)?.name:tr('Все проекты','All projects');
 const incomplete=()=>tr('Неполные данные','Partial data');
 function coverage(sums){
  if(sums.missing.total)return incomplete();
  if(sums.estimate==null)return tr('Стоимость неизвестна','Cost unavailable');
  return tr('Без оценки стоимости · ','Unpriced usage · ')+number(sums.unpricedTokens)+tr(' ток.',' tokens')
 }
 function costNote(items,sums){
  const notes=[];
  if(sums.reference)notes.push(tr('Сумма включает оценку по ценам OpenRouter. Она не отражает списания по подписке.',
   'Includes OpenRouter price estimates. Subscription charges are separate.'));
  if(items.some(r=>r.referenceCost!=null&&r.rateStamp>r.stamp))
   notes.push(tr('Для ранних записей взяты цены из первого каталога.','Earlier usage is priced from the first catalog.'));
  if(sums.missing.estimate){
   const unmatched=new Set(),known=new Set(report.rates.map(r=>JSON.stringify([r.provider,r.model])));
   let missingModel=false,missingCounts=false;
   for(const r of items){
    if(r.cost!=null||r.referenceCost!=null)continue;
    if(!r.model||!r.provider)missingModel=true;
    else if(!known.has(JSON.stringify([r.provider,r.model])))unmatched.add(r.model);
    if(r.partial||fields.some(f=>r[f]==null))missingCounts=true
   }
   if(report.refreshFailed&&!report.updated)notes.push(tr('Не удалось загрузить цены OpenRouter.','Couldn’t load OpenRouter prices.'));
   else if(!report.updated)notes.push(tr('Цены OpenRouter пока недоступны.','OpenRouter prices aren’t available yet.'));
   else if(unmatched.size)notes.push(tr('Нет тарифа для ','No rate for ')+[...unmatched].slice(0,3).join(', ')+(unmatched.size>3?'…':'.'));
   if(missingModel)notes.push(tr('В части записей не указан поставщик или модель.','Some records lack a provider or model.'));
   if(missingCounts)notes.push(tr('Записи без разбивки токенов пропущены.','Records without a token breakdown are excluded.'));
  }
  return notes.join(' ')
 }
 const settingKey=()=> 'ao-cost-'+report.owner;
 function load(){
  const initial={budgets:{},rules:{...math.defaults},choices:{},seen:{}};
  try{return {...initial,...JSON.parse(localStorage.getItem(settingKey()))}}catch{return initial}
 }
 function save(){
  try{localStorage.setItem(settingKey(),JSON.stringify(settings));return true}catch{return false}
 }
 function clear(){
  revision++;
  request?.abort();request=null;
  enabled=failed=false;
  if(dialog.open)dialog.close();
  dialog.replaceChildren();
  $('costEntry').hidden=true;$('costWarning').replaceChildren();$('costWarning').hidden=true;
  report=settings=rows=pool=panel=null;alerts=[];pid=date=selected='';view='project'
 }
 function sync(active){
  if(!active){if(enabled)clear();return}
  $('costEntry').hidden=false;
  if(enabled){if(report)warning();return}
  enabled=true;refresh()
 }
 function alertText(a){
  const prefix=projectName(a.pid)+' · '+names()[a.unit]+' · ';
  if(a.kind==='budget')return prefix+(a.partial?tr('не менее ','at least '):'')+
   number(math.percentage(a.value,a.limit))+'% '+tr('бюджета','of budget')+' ('+value(a.value,a.unit)+')';
  return prefix+(a.kind==='spike'?tr('За 10 мин','In 10 min'):tr('Задача ','Task ')+short(a.task.last.task))+
   ' · '+value(a.value,a.unit)+tr(' при медиане ',' vs. median ')+value(a.base,a.unit)
 }
 function warning(){
  const box=$('costWarning');box.hidden=!alerts.length;
  if(alerts.length)box.textContent=alertText(alerts[0])+(alerts.length>1?' (+'+(alerts.length-1)+')':'')
 }
 function evaluate(){
  alerts=math.alerts(rows,pool,report.now,replayDays(report.now)[0],settings);
  warning();
  const fresh=alerts.filter(a=>!settings.seen[JSON.stringify(a.key)]);
  if(!fresh.length)return;
  for(const a of fresh)settings.seen[JSON.stringify(a.key)]=report.now;
  for(const [k,t] of Object.entries(settings.seen))if(t<report.now-604800)delete settings.seen[k];
  save();
  if(!dialog.open&&!$('modal').open)notify(alertText(fresh[0]))
 }
 async function refresh(force=false){
  if(!enabled||request&&!force)return;
  request?.abort();
  const ctrl=request=new AbortController();
  try{
   const next=await api('/api/costs',undefined,ctrl);
   if(ctrl!==request)return;
   if(report&&report.owner!==next.owner){clear();return}
   report=next;failed=false;
   if(!report.details)for(const r of report.records)r.description='';
   rows=report.records.filter(r=>!r.limitsOnly);
   pool=math.tasks(rows);
   settings=load();
   if(pid&&!report.projects.some(p=>p.id===pid)){pid='';selected='';panel=null}
   if(!pool.has(selected))selected='';
   evaluate()
  }catch{
   if(ctrl!==request)return;
   failed=true;report=pool=rows=settings=panel=null;alerts=[];warning();selected=''
  }finally{if(ctrl===request){request=null;if(dialog.open)draw()}}
 }
 setInterval(()=>{if(enabled)refresh()},15000);
 open.onclick=()=>{
  date=pid=selected='';view='project';
  draw();dialog.showModal();refresh()
 };
 dialog.onclose=()=>{panel=null;dialog.replaceChildren();if(enabled)open.focus()};
 function control(text,click,key,cls){
  const b=el('button',text,cls);b.type='button';b.onclick=click;
  if(key)b.dataset.costKey=key;
  return b
 }
 function line(...nodes){
  const row=el('div',null,'costLine');row.append(...nodes);return row
 }
 function label(text,input){
  const l=el('label',text);l.append(input);return l
 }
 function pick(text,values,current,change,key){
  const select=el('select');
  for(const [v,title] of values)select.append(new Option(title,v));
  select.value=current;select.dataset.costKey=key;
  select.onchange=()=>{change(select.value);draw()};
  return label(text,select)
 }
 function draw(focusKey,position){
  const previous=document.activeElement;
  const kept=panel?.contains(previous);
  const key=focusKey??previous?.dataset.costKey;
  const top=position??dialog.scrollTop;
  const title=el('h2',tr('Расходы на ИИ','AI costs'));title.id='costTitle';
  const close=control('✕',()=>dialog.close(),'close');
  close.setAttribute('aria-label',tr('Закрыть монитор расходов','Close cost monitor'));close.autofocus=true;
  const body=[line(title,close)];
  if(failed)body.push(el('p',tr('Не удалось загрузить статистику.','Couldn’t load usage.'),'danger'),
   control(tr('Повторить','Try again'),()=>refresh(true),'retry'));
  else if(!report)body.push(el('p',tr('Загружаем статистику…','Loading usage…')));
  else if(selected)body.push(...detail(pool.get(selected)));
  else body.push(...overview());
  dialog.replaceChildren(...body);
  if($('costRates'))priceInfo($('costRates'));
  if(dialog.open){
   const target=[...dialog.querySelectorAll('[data-cost-key]')].find(n=>n.dataset.costKey===key);
   (kept&&previous.isConnected?previous:target||close).focus({preventScroll:true})
  }
  dialog.scrollTop=top
 }
 function overview(){
  const today=new Date(report.now*1000);
  const midnight=n=>new Date(today.getFullYear(),today.getMonth(),today.getDate()-n).getTime()/1000;
  const days=Array.from({length:31},(_,i)=>({start:midnight(i),end:midnight(i-1)}));
  const day=days.find(d=>String(d.start)===date)||days[0];
  const scoped=report.records.filter(r=>!pid||r.pid===pid);
  const items=scoped.filter(r=>!r.limitsOnly&&r.stamp>=day.start&&r.stamp<day.end);
  const sums=math.summary(items);
  const controls=line(
   pick(tr('Дата расхода','Usage date'),days.map((d,i)=>[i?String(d.start):'',i?new Date(d.start*1000).toLocaleDateString(locale()):tr('Сегодня','Today')]),day===days[0]?'':date,v=>date=v,'date'),
   pick(tr('Проект','Project'),[['',projectName('')],...report.projects.map(p=>[p.id,p.name])],pid,v=>pid=v,'scope'));
  controls.className='costGrid';
  const body=[controls,el('p',time(day.start)+' – '+time(day.end)+' · '+tr('местное время','local time'))];
  if(day.start<report.now-30*86400)body.push(el('p',incomplete()));
  if(!items.length)body.push(el('p',tr('За этот день нет данных о расходе.','No usage recorded for this day.')));
  const budget=day===days[0]?settings.budgets[pid]:null;
  const metrics=['total','estimate'];
  if(sums.reference&&budget?.cost)metrics.push('cost');
  for(const metric of metrics){
   const unit=metric==='estimate'?'cost':metric;
   const title=metric==='cost'?tr('Расход по бюджету API','API budget usage'):names()[unit];
   const limit=metric==='estimate'&&sums.reference?null:budget?.[unit];
   const n=sums[metric],partial=sums.missing[metric];
   const box=el('div',null,'costBudget');
   box.append(line(el('b',title),el('strong',value(n,unit)+(limit?' / '+value(limit,unit):''))));
   if(metric==='estimate'){
    const note=costNote(items,sums);
    if(note)box.append(el('p',note));
   }
   if(limit&&n!=null){
    const track=el('progress');track.max=limit;track.value=Math.min(n,limit);
    track.setAttribute('aria-label',title+(partial?' · '+incomplete():''));
    box.append(track);
    if(!partial)box.append(el('p',n>limit?tr('Бюджет превышен','Budget exceeded'):tr('Остаток ','Remaining ')+value(math.sum([limit,-n]),unit)))
   }
   if(partial&&metric==='estimate'&&!sums.missing.total)
    box.append(el('p',coverage(sums)));
   if(partial&&unit==='cost'&&limit)
    box.append(el('p',tr('Остаток бюджета API неизвестен.','The remaining API budget is unknown.'),'costNotice'));
   if(partial&&metric==='total')box.append(el('p',incomplete(),'costNotice'));
   body.push(box)
  }
  if(day===days[0]){
   const warnings=alerts.filter(a=>!pid||pid===a.pid);
   if(warnings.length){
    const box=el('div',null,'costNotice');box.setAttribute('role','status');
    for(const a of warnings)box.append(el('div',alertText(a)));
    body.push(box)
   }
  }
  body.push(components(sums));
  const windows=math.limits(scoped,report.now);
  body.push(el('h3',tr('Текущие лимиты подписки','Current subscription limits')));
  if(!windows.length)body.push(el('p',tr('Источник не передал данные о лимите.','The source hasn’t reported a limit.')));
  for(const w of windows)body.push(line(el('span',[w.provider,w.name,w.minutes+tr(' мин',' min')].join(' · ')),
   el('b',number(w.used)+tr('% использовано','% used')+(w.reset?tr(' · сброс ',' · resets ')+time(w.reset):''))));
  body.push(pick(tr('Группировать по','Group by'),['project','task','model','agent','chat'].map(k=>[k,names()[k]]),view,v=>view=v,'view'));
  body.push(el('p',tr('За 30 дней показаны только доступные записи. Расход за день может отличаться от сводки по ролям. Тире означает, что данных нет.','Only available records from the past 30 days are included. Daily usage can differ from the live role summary. A dash means no data.')));
  body.push(...breakdown(items,view));
  // Preserve form elements and draft values across background polls.
  if(panel?.dataset.scope!==pid)panel=settingsPanel();
  body.push(panel);
  return body
 }
 function components(sums){
  const box=el('div',null,'costCounts');
  for(const f of fields){
   const row=el('div');row.append(el('span',names()[f]),el('b',value(sums[f],f)+(sums[f]!=null&&sums.missing[f]?' · '+incomplete():'')));box.append(row)
  }
  return box
 }
 function breakdown(items,kind){
  const by={project:r=>r.pid,task:math.taskId,model:r=>JSON.stringify([r.provider,r.model]),
   agent:r=>JSON.stringify([r.pid,r.source,r.chat,r.agent]),chat:r=>JSON.stringify([r.pid,r.source,r.chat])};
  const groups=[...math.group(items,by[kind])].map(([id,list])=>({id,r:list[0],s:math.summary(list)}));
  groups.sort((a,b)=>(b.s.total??-1)-(a.s.total??-1));
  const result=[];
  for(const {id,r,s} of groups){
   let name;
   if(kind==='project')name=control(projectName(id),()=>{pid=id;view='task';draw('view')},'p'+id);
   if(kind==='task')name=id?control(taskName(pool.get(id)),()=>{
    returnFocus='t'+id;scroll=dialog.scrollTop;selected=id;draw('back',0)
   },'t'+id):el('span',tr('Без привязки к задаче','No linked task'));
   if(kind==='agent'){
    name=el('span');name.append(dot(r.role),[defaultRoles[r.role],nickname({actor:r.agent}),short(r.agent)].filter(Boolean).join(' · '))
   }
   if(kind==='model')name=el('span',[r.provider,r.model||tr('Модель неизвестна','Unknown model')].filter(Boolean).join(' · '));
   if(kind==='chat')name=el('span',r.source+' · '+short(r.chat));
   const totals=el('div',value(s.total,'total')+' '+tr('ток.','tokens')+' · '+value(s.estimate,'cost'));
   if(s.missing.total||s.missing.estimate)totals.append(el('p',coverage(s)));
   const row=line(name,totals);row.classList.add('costItem');result.push(row)
  }
  return result
 }
 function detail(task){
  const body=[control(tr('К сводке','Back to overview'),()=>{selected='';draw(returnFocus,scroll)},'back'),
   el('h3',taskName(task)),el('p',projectName(task.last.pid)+' · '+time(task.last.stamp)),
   el('p',tr('Вся задача, включая работу субагентов.','Full task, including work by subagents.')),components(task.values)];
  for(const kind of ['agent','model'])body.push(el('h3',names()[kind]),...breakdown(task.items,kind));
  const reasons=new Set(task.items.map(r=>{
   if(r.referenceCost!=null)return 'OpenRouter · '+time(r.rateStamp);
   if(r.cost!=null)return (r.rateSource==='manual'?tr('Ваш тариф','Your rate'):tr('Официальный тариф','Official rate'))+(r.rateStamp?' · '+time(r.rateStamp):'');
   if(r.billing==='subscription')return tr('Подписка','Subscription');
   if(r.billing==='unknown')return tr('Способ оплаты неизвестен','Payment method unknown');
   return tr('Нет подходящего тарифа или данных для оценки.','No matching rate or insufficient usage data.')
  }));
  const note=costNote(task.items,task.values);
  if(note)body.push(el('p',note));
  body.push(el('p',[...reasons].join(' · ')),el('h3',tr('Похожие задачи','Similar tasks')));
  const choices=settings.choices[task.id]??={},comparison=math.compare(task,pool,choices);
  for(const unit of units){
   const key=unit==='cost'?'estimate':unit;
   const {count,median}=comparison[key];
   body.push(line(el('b',names()[unit]),el('span',value(task.values[key],unit)+(task.values.missing[key]?' · '+coverage(task.values):'')+
    tr(' · медиана ',' · median ')+value(median,unit)+' ('+count+')')))
  }
  if(!comparison.peers.length)body.push(el('p',tr('Пока нет других завершённых задач для сравнения.','No other completed tasks to compare yet.')));
  else if(!comparison.peers.some(p=>p.selected))body.push(el('p',tr('Совпадений пока нет. Выберите задачи для сравнения.','No matches yet. Choose tasks to compare.')));
  if(units.some(u=>comparison[u].count<5))body.push(el('p',tr('Для предупреждения нужно пять сопоставимых задач по каждому показателю.','Alerts require five comparable tasks per metric.')));
  const peers=comparison.peers.sort((a,b)=>Number(b.selected)-Number(a.selected)||b.peer.last.stamp-a.peer.last.stamp);
  for(const {peer,reason,selected:included} of peers){
   const key='peer'+peer.id,title=projectName(peer.last.pid)+' · '+taskName(peer);
   const name=el('span',title);
   name.append(el('p',value(peer.values.total,'total')+' '+tr('ток.','tokens')+' · '+value(peer.values.estimate,'cost')+
    (peer.values.missing.total||peer.values.missing.estimate?' · '+coverage(peer.values):'')));
   name.append(el('p',reason==='description'?tr('Похожие описания','Similar descriptions'):reason==='activity'?tr('Похожие действия и роли','Similar actions and roles'):tr('Ручной выбор','Manual selection')));
   const toggle=control(included?tr('Исключить','Remove'):tr('Добавить','Add'),()=>{
    choices[peer.id]=!included;
    if(!save()){toggle.textContent=tr('Не удалось сохранить','Couldn’t save');return}
    evaluate();draw(key);document.activeElement.scrollIntoView({block:'nearest'})
   },key);
   toggle.setAttribute('aria-label',toggle.textContent+' · '+title);
   body.push(line(name,toggle))
  }
  return body
 }
 function field(form,key,title,type='number',initial=''){
  const input=el('input');input.type=type;input.name=key;input.value=initial??'';
  input.dataset.costKey=form.id+key;
  if(type==='number'){input.min='0';input.step='any'}
  form.append(label(title,input));
  return input
 }
 function submit(form,action){
  const button=el('button',tr('Сохранить','Save'),'primary'),status=el('div');
  button.type='submit';status.setAttribute('role','status');
  form.append(button,status);
  form.onsubmit=async e=>{
   e.preventDefault();button.disabled=true;status.textContent='';
   try{
    await action();
    status.textContent=tr('Сохранено','Saved')
   }catch{
    status.textContent=tr('Не удалось сохранить изменения. Повторите попытку.','Couldn’t save changes. Try again.')
   }finally{button.disabled=false}
  }
 }
 function settingsPanel(){
  const panel=el('div');panel.id='costSettings';panel.dataset.scope=pid;
  function section(title,id){
   const details=el('details'),form=el('form',null,'costGrid');
   form.id=id;details.append(el('summary',title),form);panel.append(details);return form
  }
  const limits=section(tr('Дневные бюджеты','Daily budgets')+' · '+projectName(pid),'costBudgets');
  limits.append(el('p',tr('Оставьте поле пустым, чтобы отключить лимит.','Leave a field empty to turn off that budget.')));
  const budget=settings.budgets[pid]||{};
  for(const key of units){
   const n=field(limits,key,key==='total'?tr('Токенов в день','Tokens per day'):tr('Бюджет на день (USD)','Daily budget (USD)'),'number',budget[key]);
   n.min=key==='total'?'1':'0.000000001';if(key==='total')n.step='1'
  }
  submit(limits,()=>{
   settings.budgets[pid]=Object.fromEntries(units.map(k=>[k,limits.elements[k].valueAsNumber||null]));
   if(!save())throw Error();
   evaluate();draw()
  });
  const rules=section(tr('Предупреждения для всех проектов','Alerts for all projects'),'costRules');
  rules.append(el('p',tr('При достижении порога агенты продолжают работу.','Agents keep working when you reach a threshold.')));
  const labels={warn:tr('Первый порог (%)','First alert (%)'),high:tr('Второй порог (%)','Second alert (%)'),
   task:tr('Расход задачи относительно медианы (×)','Task usage relative to the median (×)'),
   spike:tr('Расход за 10 минут относительно обычного (×)','Usage over 10 minutes relative to normal (×)')};
  for(const [key,title] of Object.entries(labels)){
   const n=field(rules,key,title,'number',settings.rules[key]);n.min='0.01';n.required=true
  }
  rules.oninput=()=>rules.elements.high.setCustomValidity(rules.elements.high.valueAsNumber<=rules.elements.warn.valueAsNumber?
   tr('Второй порог должен быть выше первого.','The second threshold must exceed the first.'): '');
  submit(rules,()=>{
   settings.rules=Object.fromEntries(Object.keys(labels).map(k=>[k,rules.elements[k].valueAsNumber]));
   if(!save())throw Error();
   evaluate();draw()
  });
  const rates=section(tr('Тарифы','Rates'),'costRates');
  rates.append(el('p',tr('USD за миллион токенов. Изменения действуют для новых запросов во всех проектах. Пустое поле означает, что цена неизвестна.','USD per million tokens. Changes apply to future requests across all projects. Blank prices are unknown.')));
  const info=el('div');info.id='costUpdated';rates.append(info);
  const known=new Map();
  for(const r of [...rows,...report.rates])if(r.model&&r.provider)known.set(r.provider+' · '+r.model,{provider:r.provider,model:r.model});
  const provider=field(rates,'provider',tr('Поставщик','Provider'),'text');
  const model=field(rates,'model',tr('Модель','Model'),'text');
  for(const n of [provider,model]){
   n.maxLength=160;n.pattern=String.raw`[a-zA-Z0-9][a-zA-Z0-9._:\/@+~\-]{0,159}`;
   n.required=true;n.autocomplete='off'
  }
  const prices=el('div');prices.id='costPrices';rates.append(prices);
  const inputs=fields.map(k=>field(rates,k,names()[k]));
  for(const n of inputs)n.max='1000000000';
  const confirm=field(rates,'confirmApi','','checkbox');
  confirm.parentElement.append(tr('Применять этот тариф к будущим запросам этого поставщика и модели с неизвестным способом оплаты во всех проектах.','Apply this API rate to future requests for this provider and model with unknown billing across all projects.'));
  confirm.parentElement.className='costConfirm';
  const choice=el('select');choice.append(new Option(tr('Указать вручную','Enter manually'),''));
  for(const key of [...known.keys()].sort())choice.append(new Option(key,key));
  const choose=label(tr('Известные модели','Known models'),choice);choose.className='costWide';
  rates.insertBefore(choose,provider.parentElement);
  function reset(){
   const match=report.rates.find(r=>r.model===model.value&&r.provider===provider.value&&r.manual);
   for(const n of inputs){n.value=match?.[n.name]??'';n.setCustomValidity('')}
   confirm.checked=!!match?.confirmApi;
   priceInfo(rates)
  }
  choice.onchange=()=>{
   const r=known.get(choice.value);provider.value=r?.provider||'';model.value=r?.model||'';reset()
  };
  provider.oninput=model.oninput=()=>{choice.value='';reset()};
  rates.oninput=()=>inputs[0].setCustomValidity('');
  const restore=control(tr('Вернуться к официальному тарифу','Use official rate'),()=>{
   restoreMode=true;rates.requestSubmit();restoreMode=false
  },'restore');
  restore.id='costRestore';rates.append(restore);restore.hidden=true;
  let restoreMode=false;
  submit(rates,async()=>{
   const remove=restoreMode,rev=revision;
   if(!remove&&!inputs.some(n=>n.value!=='')){
    inputs[0].setCustomValidity(tr('Укажите хотя бы одну цену.','Enter at least one price.'));
    inputs[0].reportValidity();throw Error()
   }
   const data={provider:provider.value,model:model.value};
   if(remove)data.remove=true;
   else{
    data.confirmApi=confirm.checked;
    for(const n of inputs)data[n.name]=n.value===''?null:n.valueAsNumber
   }
   for(const n of rates.elements)n.disabled=true;
   try{
    await api('/api/costs/rate',data);
    if(rev===revision){
     await refresh(true);
     if(report&&rates.isConnected)reset()
    }
   }finally{for(const n of rates.elements)n.disabled=false}
  });
  return panel
 }
 function priceInfo(form){
  const find=id=>form.querySelector('#'+id);
  const provider=form.elements.provider.value,model=form.elements.model.value;
  const matches=report.rates.filter(r=>r.provider===provider&&r.model===model);
  find('costUpdated').textContent=(report.refreshFailed?tr('Не удалось обновить тарифы. ','Couldn’t update rates. '):'')+
   (report.updated?'OpenRouter · '+tr('Последняя проверка ','Last checked ')+time(report.updated):tr('Официальные тарифы недоступны.','Official rates unavailable.'));
  find('costPrices').replaceChildren(...matches.map(r=>{
   const title=(r.manual?tr('Ваш тариф · приоритет','Your rate · takes priority'):
    math.currentRate(r,report.now)?'OpenRouter':
     tr('Тариф OpenRouter устарел','OpenRouter rate expired'))+' · '+time(r.stamp);
   const p=el('div',title);
   for(const rate of [r,...r.tiers||[]]){
    const prefix=rate.above==null?'':tr('Свыше ','Over ')+number(rate.above)+tr(' входных токенов · ',' input tokens · ');
    p.append(el('p',prefix+fields.map(f=>names()[f]+' '+value(rate[f],'cost')).join(' · ')))
   }
   return p
  }));
  find('costRestore').hidden=!matches.some(r=>r.manual);
  find('costRestore').textContent=matches.some(r=>math.currentRate(r,report.now))?tr('Вернуться к официальному тарифу','Use official rate'):tr('Удалить свой тариф','Remove custom rate')
 }
 return {clear,sync}
})();
