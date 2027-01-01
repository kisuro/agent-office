'use strict';
// An API key belongs only to the response that issued it. Never put it in
// dashboard state, URLs, notifications or the list of existing connections.
async function showSources(project,focusId=''){
 const path='/api/projects/'+project.id+'/sources';
 const pane=el('section',null,'sourcesPanel'),status=el('p',tr('Загрузка…','Loading…'));
 status.role='status';
 const back=button(tr('Назад','Back'),async()=>{
  await manage();
  $('sourcesButton')?.focus()
 });
 pane.append(back,status);
 modal(tr('Источники · ','Sources · ')+project.name,pane);
 $('modal').scrollTop=0;
 back.focus();
 const current=()=>$('modal').open&&pane.isConnected&&projectId===project.id;
 function failure(message){
  status.textContent=message;
  status.className='danger';
  const retry=button(tr('Обновить список','Refresh list'),()=>showSources(project));
  back.disabled=false;
  pane.replaceChildren(back,status,retry);
  retry.focus()
 }
 let response;
 try{response=await api(path)}
 catch{
  if(current())failure(tr('Не удалось загрузить источники. Попробуйте ещё раз.','Couldn’t load sources. Try again.'));
  return
 }
 if(!current())return;
 status.textContent=tr('С этим ключом агенты могут отправлять события в проект. Читать историю проекта по ключу нельзя.',
  'This key lets agents send events to this project. It can’t read project history.');
 const {sources,remoteAvailable,remoteOrigin}=response;
 let busy=false;
 async function change(url,body,label,id){
  if(!current()||busy)return;
  busy=true;
  for(const node of pane.querySelectorAll('button,input'))node.disabled=true;
  status.textContent=tr('Сохраняем…','Saving…');
  try{
   const result=await api(path+url,body);
   if(!current())return;
   if(url.endsWith('/revoke'))return showSources(project,id);
   if(!result.key)throw Error();
   const field=el('label',tr('Ключ API · ','API key · ')+label);
   const input=el('input',null,'apiSecret');
   input.readOnly=true;
   input.autocomplete='off';
   input.value=result.key;
   input.onclick=()=>input.select();
   field.append(input);
   status.textContent=tr('Сохраните ключ сейчас. Повторно посмотреть его не получится.',
    'Save the key now. You won’t see it again.');
   const copy=button(tr('Скопировать ключ','Copy key'),async()=>{
    try{
     await navigator.clipboard.writeText(input.value);
     copy.textContent=tr('Ключ скопирован','Key copied')
    }catch{
     input.focus();input.select();
     status.textContent=tr('Выделите ключ и скопируйте его вручную.','Select the key and copy it manually.')
    }
   },'primary');
   pane.replaceChildren(field,status,copy,button(tr('К источникам','Back to sources'),()=>showSources(project,result.id)));
   input.focus();input.select()
  }catch{
   if(!current())return;
   failure(tr('Не удалось подтвердить изменение. Обновите список.','Couldn’t confirm the change. Refresh the list.'))
  }
 }
 if(account.local){
  const help=el('details');
  const tools=el('p');
  for(const tool of ['codex','opencode','claude']){
   const count=data?.snapshot?.items.filter(e=>(e.tool||'codex')===tool).length||0;
   tools.append(el('span',toolName[tool]+' · '+count))
  }
  help.append(el('summary',tr('Локальные участники и хуки','Local agents and hooks')),tools,
   el('p',tr('Только владелец может просматривать доступные сообщения и подробности операций на этом компьютере.',
    'Only the owner can see available messages and operation details on this computer.')),
   el('h3',tr('Хуки Claude Code (необязательно)','Claude Code hooks (optional)')),
   el('p',tr('Офис автоматически читает доступные журналы подключённого проекта. Чтобы добавить хуки, выполните команду в папке Agent Office. Проверьте изменения перед подтверждением.',
    'The office reads available logs for the connected project automatically. To add hooks, run this command in the Agent Office folder. Review the changes before confirming.')),
   el('code',cli('python3 bridge.py claude-hooks')),
   el('p',tr('Удалить хуки Agent Office для Claude Code','Remove Agent Office hooks for Claude Code')),
   el('code',cli('python3 bridge.py claude-hooks --remove')));
  pane.append(help)
 }
 const heading=el('h3',tr('Подключения по API','API connections'));
 const refresh=button(tr('Обновить','Refresh'),()=>showSources(project));
 pane.append(heading);
 if(!sources.length)pane.append(el('p',tr('Подключений по API пока нет.','No API connections yet.')));
 const label=el('label',tr('Название подключения','Connection name')),input=el('input');
 input.required=true;input.maxLength=48;input.autocomplete='off';
 label.append(input);
 const remote=el('input'),allow=el('label',null,'allowRemote');
 remote.type='checkbox';
 remote.disabled=!remoteAvailable;
 allow.append(remote,tr('Принимать события с других компьютеров по HTTPS','Allow remote events over HTTPS'));
 const form=el('form');
 const create=el('button',tr('Добавить источник','Add source'),'primary');
 create.type='submit';
 form.onsubmit=act(()=>{
  const name=input.value.trim();
  if(!/^[\p{L}\p{N}_ .+()#-]{1,48}$/u.test(name)){
   status.textContent=tr('Введите до 48 знаков. Допустимы буквы, цифры, пробелы и _ . + ( ) # -',
    'Use up to 48 characters including letters, numbers, spaces and _ . + ( ) # -');
   input.focus();
   return
  }
  return change('',{name,remote:remote.checked},name)
 });
 form.append(label,allow);
 if(!remoteAvailable)form.append(el('p',tr('Для удалённого приёма настройте HTTPS на сервере.','Configure HTTPS on the server to accept remote events.')));
 else if(remoteOrigin)form.append(el('code',remoteOrigin+'/v1/events'));
 form.append(status,create);
 pane.append(form,refresh);
 let focus;
 for(const {id,name,remote,beat,disabled} of sources){
  const row=el('section',null,'apiSource');
  const state=disabled?tr('Отключено','Disconnected'):!beat?tr('Ждём первого сигнала','Waiting for the first signal'):
   (data?.now??Date.now()/1000)-beat>=40?tr('Нет связи','Offline'):tr('Недавний сигнал','Recent signal');
  const scope=remote?'HTTPS':tr('Только этот компьютер','This computer only');
  row.append(el('b',name),el('p',state+' · '+scope));
  if(beat)row.append(el('p',tr('Последний сигнал · ','Last signal · ')+new Date(beat*1000).toLocaleString(en?'en-GB':'ru-RU')));
  if(!disabled){
   const actions=el('div',null,'buttons');
   const rotate=button(tr('Заменить ключ','Replace key'),()=>{
    if(confirm(tr('Заменить ключ подключения «'+name+'»? Старый ключ сразу перестанет действовать.',
     'Replace the key for “'+name+'”? The old key will stop working immediately.')))return change('/'+id+'/rotate',{},name)
   });
   const revoke=button(tr('Отключить','Disconnect'),()=>{
    if(confirm(tr('Отключить «'+name+'»? Офис перестанет принимать события от этого источника. История сохранится.',
     'Disconnect “'+name+'”? The office will stop accepting events from this source. Its history will remain.')))return change('/'+id+'/revoke',{},name,id)
   });
   for(const action of [rotate,revoke])action.ariaLabel=action.textContent+' · '+name;
   actions.append(rotate,revoke);
   row.append(actions)
  }
  pane.append(row);
  if(id===focusId)focus=row
 }
 if(focus){focus.tabIndex=-1;focus.focus()}
}
