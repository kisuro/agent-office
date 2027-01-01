// Exercise geometry, drawing calls and labels without a browser or native canvas dependency.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const env=vm.createContext({});
vm.runInContext(fs.readFileSync(__dirname+'/../web/room.js','utf8'),env);
const calls=[],gradient={addColorStop(){}};
const c=new Proxy({
 measureText:s=>({width:s.length*12}),
 createLinearGradient:()=>gradient,createRadialGradient:()=>gradient
},{get(target,key){
 if(key in target)return target[key];
 return (...args)=>{
   for(const a of args)if(typeof a==='number')assert.ok(Number.isFinite(a),key);
   calls.push([key,...args])
 }
}});
const notes=Array.from({length:8},()=>[]);
notes[0]=[{id:'owner',owner:true,waiting:true,text:'Ждёт Developer'}];
notes[4]=['D1','D2','D3','D4'].map(id=>({id,text:'Поиск '+id}));
const arrows=[{a:4,b:4,sender:'D1',receiver:'D3'},{a:0,b:4,sender:'owner',receiver:'D2'}];
const away=[{i:6,slot:0,elapsed:10},{i:6,slot:1,elapsed:10}];
const visible=new Set([0,4]);
function frame(t,small=false){
 calls.length=0;
 const marks=env.paint(c,{}, {},visible,'alone',1,small,true,[],{notes,arrows,away},t);
 assert.equal(marks.length,8);
 assert.equal(calls.filter(v=>v[0]==='save').length,calls.filter(v=>v[0]==='restore').length);
 const labels=calls.filter(v=>v[0]==='fillText').map(v=>v[1]);
 for(const s of ['Product owner','Zzzz…','Ждёт Developer','DEVELOPER №4 / 4','Поиск D4'])assert.ok(labels.includes(s),s);
 const hits=marks.hits.filter(h=>h.label.includes('DEVELOPER'));
 assert.equal(hits.length,4);
 for(const a of hits)for(const b of hits)if(a!==b)assert.ok(Math.hypot(a.x-b.x,a.y-b.y)>60);
 assert.equal(marks.west,480);
 assert.ok(hits.every(h=>h.x<0&&h.x>-marks.west));
 return calls.filter(v=>v[0]==='translate')
}
assert.notDeepEqual(frame(0),frame(1));
frame(3,true);
{
 const note=notes[4][1];
 Object.assign(note,{loopLevel:'red',loopSince:1000});
 assert.equal(env.fidget(note,0),0);
 assert.notEqual(env.fidget(note,1.1),0);
 assert.equal(env.fidget(note,2),0);
 for(const scale of [.15,.38,.62]){
  for(const level of ['red','yellow']){
   note.loopLevel=level;
   calls.length=0;
   const {hits}=env.paint(c,{}, {},visible,'alone',1,scale<.44,true,[],{notes,arrows,scale},1.1);
   const warned=hits.filter(h=>h.warning);
   assert.equal(warned.length,1);
   assert.equal(warned[0].note.id,'D2');
   assert.ok(calls.some(([f,text])=>f==='fillText'&&text===(level==='red'?'!!':'!')));
   const [x,y,w,h]=warned[0].warning;
   assert.ok(w*scale>=14);
   for(const {cap:[cx,cy,cw,ch]} of hits)assert.ok(Math.abs(x-cx)>=(w+cw)/2||Math.abs(y-cy)>=(h+ch)/2)
  }
 }
 assert.equal(env.fidget(note,1.1),0);
 delete note.loopLevel;delete note.loopSince
}
const slots=new Set();
const largeTeam=Array.from({length:25},(_,slot)=>({i:slot%8,slot,id:'member'+slot}));
for(const {i,slot} of largeTeam){
 const walking=env.leavePose(i,1,slot),seated=env.leavePose(i,12,slot);
 const back=env.leavePose(i,1,slot,true);
 assert.equal(back.x,walking.x);assert.equal(back.y,walking.y);
 assert.ok(Math.abs(Math.abs(back.angle-walking.angle)-180)<1e-8);
 assert.ok(walking.u>0&&walking.u<1);
 assert.ok(seated.x>1536&&seated.x<env.roomWidth(largeTeam));
 assert.equal(seated.s,1);assert.equal(seated.phone,1);
 slots.add([seated.x,seated.y].join(','))
}
assert.equal(slots.size,largeTeam.length);
assert.equal(env.roomWidth(largeTeam.slice(0,12)),2020);
const kitchen=env.paint(c,{}, {},new Set(),'alone',1,false,false,[],{away:largeTeam},10);
assert.equal(kitchen.hits.length,largeTeam.length);
assert.ok(kitchen.hits.every(h=>h.cap&&h.cap[0]>1536&&h.cap[0]<env.roomWidth(largeTeam)));
console.log('Office canvas, two-way motion, group positions and additional kitchen tables passed');
{
 // Exercise the real shadow pass with a mock canvas, including overflow rooms.
 const shadows=[],gradients=[];
 const layer={getContext:()=>Object.create(c,{translate:{value:(x,y)=>shadows.push([x,y])}})};
 const context=Object.create(c,{
  canvas:{value:{ownerDocument:{createElement:()=>layer}}},
  createRadialGradient:{value:(...args)=>{gradients.push(args);return gradient}}
 });
 const group=notes.map(list=>list.slice());
 group[4].push({id:'D5',text:'Testing'});
 const rooms=[[-960,-480],[-480,0],[0,1536],[1536,2020],[2020,2504],[2504,2988]];
 function lighting(t,darkness){
  calls.length=gradients.length=shadows.length=0;
  env.paint(context,{}, {},visible,'alone',1,false,false,[],{notes:group,away:largeTeam,darkness,sceneryTime:t},0);
  const covers=(y,h)=>calls.findIndex(([op,x,top,width,height])=>
   op==='fillRect'&&x===-960&&top===y&&width===3948&&height===h);
  assert.equal(covers(39,985)>=0,darkness<1);
  const dim=covers(0,1024);
  assert.equal(dim>=0,darkness>0);
  if(darkness)for(const label of ['QA','5'])assert.ok(calls.slice(dim).some(([op,text])=>op==='fillText'&&text===label));
  assert.equal(calls.filter(v=>v[0]==='save').length,calls.filter(v=>v[0]==='restore').length);
  assert.ok(calls.some(([op,img,x,y,w,h])=>op==='drawImage'&&img===layer&&x===-960&&y===0&&w===3948&&h===1024));
  assert.equal(layer.width,3948/4);
  return rooms.map(([left,right])=>{
   const inside=([x])=>x>=left&&x<right;
   const lights=gradients.filter(inside);
   assert.ok(lights.some(g=>g[5]===345),'window at '+left);
   assert.equal(lights.some(g=>g[5]===114),darkness<1,'lamp at '+left);
   assert.equal(lights.some(g=>g[5]===49),darkness>0,'unlit bulb at '+left);
   return shadows.slice(1).filter(inside) // Skip the shadow map origin.
  })
 }
 const start=lighting(0,0),later=lighting(80,0);
 assert.deepEqual(lighting(0,0),start);
 for(let i=0;i<rooms.length;i++)assert.notDeepEqual(start[i],later[i]);
 // The last kitchen has just one person. Empty chairs must cast shadows too.
 assert.ok(start.at(-1).length>=12);
 lighting(0,.5);lighting(330,1);
 calls.length=gradients.length=0;
 env.paint(context,{}, {},new Set(),'alone',1,false,false,[],{darkness:1},0);
 assert.equal(layer.width,1536/4);
 // The cat and the table share the night pass. Only labels stay bright.
 const cat=calls.findIndex(([op,x,y])=>op==='translate'&&x===800&&y===529);
 const dim=calls.findIndex(([op,x,y,w,h])=>op==='fillRect'&&x===0&&y===0&&w===1536&&h===1024);
 assert.ok(cat>=0&&cat<dim);
 assert.ok(!calls.slice(dim).some(([op])=>op==='drawImage'));
 assert.ok(gradients.every(([x])=>x>=0&&x<1536))
}
console.log('Shared daylight, night, moving shadows and labels across temporary rooms passed');
const goal='Проверяю, что гость не может менять данные без разрешения владельца';
const team=Array.from({length:8},()=>[]);
team[6]=[{id:'Q',text:goal,origin:'Поручение'}];
team[5]=[{id:'R',text:'Проверяю, как сервер отзывает доступ к списку',origin:'План'}];
for(const compact of [false,true]){
 for(const order of [[5,6],[6,5]]){
  calls.length=0;
  const boxes=env.paint(c,{}, {},new Set(order),'alone',1,compact,false,[],{notes:team},1);
  const words=calls.filter(([op])=>op==='fillText').map(v=>v[1]);
  assert.ok(words.join(' ').includes('QA · поручение '+goal));
  const [x,y,w,h]=boxes[6], [rx,ry,rw,rh]=boxes[5];
  assert.ok(x<rx&&Math.abs(rx-1274)<120);
  assert.ok(Math.abs(x-rx)>=(w+rw)/2||Math.abs(y-ry)>=(h+rh)/2);
  assert.ok(y+h/2<872&&ry+rh/2<787)
 }
}
console.log('Full QA goal and adjacent Reviewer captions passed');
const finding='Нашёл причину. Кнопка отправки заказа доступна даже без подтверждения заказа…';
for(const compact of [false,true]){
 const top=Array.from({length:8},()=>[]);
 for(const i of [0,4,7])top[i]=[{text:finding,id:'member'+i,owner:i===0}];
 calls.length=0;
 const boxes=env.paint(c,{}, {},new Set([0,4,7]),'alone',1,compact,true,[],{notes:top},1);
 const [x,y,w,h]=boxes[0];
 assert.ok(y-h/2>0&&y+h/2<133);
 for(const i of [4,7])assert.ok(Math.abs(boxes[i][0]-x)>=(w+boxes[i][2])/2);
 const text=calls.filter(([op])=>op==='fillText').map(v=>v[1]).join(' ');
 assert.ok(text.includes('Product owner '+finding),text)
}
console.log('Full owner finding between two busy desks passed');
team[6].push({id:'Q2',text:'Проверяю, что автор может удалить свой черновик',origin:'План'});
for(let i=0;i<2;++i){
 calls.length=0;
 env.paint(c,{}, {},new Set([6]),'alone',1,false,false,[],{notes:team},5*i);
 const text=calls.filter(([op])=>op==='fillText').map(v=>v[1]).join(' ');
 assert.ok(text.includes('QA №'+(i+1)+' / 2'));
 assert.ok(text.includes(team[6][i].text))
}
const historyMarks=env.paint(c,{}, {},visible,'alone',1,true,true,[],{notes,arrows,away},12);
const seated=historyMarks.hits.filter(h=>h.i===4);
assert.ok(seated.every(h=>h.cap));
assert.equal(new Set(seated.map(h=>h.cap[1])).size,4);
const kitchenHits=historyMarks.hits.filter(h=>h.note.away);
assert.equal(kitchenHits.length,2);
assert.ok(kitchenHits.every(h=>h.cap&&h.x>1536));
console.log('Clickable people, group captions and kitchen seats passed');
notes[0][0].nickname='Адам';
notes[4].forEach((n,j)=>n.nickname=['Майкл','Анна','Лев К.','Лев Т.'][j]);
away[0].nickname='Кира';
for(const compact of [false,true]){
 calls.length=0;
 const {hits}=env.paint(c,{}, {},visible,'alone',1,compact,true,[],{notes,arrows,away},12);
 const labels=calls.filter(([op])=>op==='fillText').map(v=>v[1]);
 assert.ok(labels.includes('Product owner · Адам'));
 assert.ok(labels.includes('Кира'));
 for(const {note,label} of hits)if(note.nickname)assert.ok(label.endsWith(' · '+note.nickname));
 for(const note of notes[4]){
  assert.ok(labels.some(s=>s.endsWith(' · '+note.nickname)));
  assert.ok(labels.includes(note.text))
 }
}
console.log('Named map labels, grouped agents and kitchen click targets passed');
{
 const photo={},agent={id:'ivy',nickname:'Ivy',text:'Testing'};
 const group=Array.from({length:8},()=>[]);
 group[4]=[agent];
 function portraits(overlay,active=true){
  calls.length=0;
  env.paint(c,{},photo,new Set(active?[4]:[]),'alone',1,false,false,[],
   {modelFor:n=>n.id===agent.id?6:0,...overlay},2);
  return calls.filter(([op,img,,,w])=>op==='drawImage'&&img===photo&&w===84).map(call=>call[2])
 }
 const ivy=952-42;
 assert.deepEqual(portraits({notes:group}),[ivy]);
 group[4].unshift({id:'other',text:'Review'});
 assert.deepEqual(portraits({notes:group}),[771-42,ivy]);
 for(const elapsed of [.01,1,12]){
  const faces=portraits({away:[{...agent,i:4,slot:0,elapsed}]},false);
  assert.ok(faces.length&&faces.every(x=>x===ivy))
 }
}
for(const scale of [.25,.7]){
 calls.length=0;
 const deskLabels={0:'Coordinator',1:'Editor',4:'Web team',5:'Очень длинная подпись рабочего места для тестирования'};
 const scene=env.paint(c,{}, {},visible,'alone',1,scale<.44,true,[],{notes,scale,deskLabels},0);
 const captions=calls.filter(([op])=>op==='fillText').map(v=>v[1]);
 assert.ok(captions.includes('EDITOR'));
 assert.ok(captions.some(s=>s.startsWith(scale<.33?'WEB TEAM':'WEB TEAM №1 / 4')));
 assert.ok(captions.some(s=>s.startsWith('ОЧЕНЬ')&&s.endsWith('…')));
 assert.equal(scene.hits.filter(h=>h.label.startsWith('WEB TEAM №')).length,4);
 assert.ok(scene.hits.some(h=>h.label.startsWith('Product owner')));
 assert.ok(!captions.includes('COORDINATOR'))
}
const guests=env.meetingSeats([{i:4,id:'D1'},{i:4,id:'D3'}]);
const seats=vm.runInContext('seats',env);
const discussion=t=>env.paint(c,{}, {},visible,'explicit',t,false,true,[],{notes,arrows,guests},t);
const byId=(marks,id)=>marks.hits.find(h=>h.note.id===id);
const before=discussion(0),moving=discussion(.6),during=discussion(1);
assert.equal(during.hits.length,5);
assert.equal(during.routes.length,2);
assert.notEqual(guests[0].place,guests[1].place);
for(const {id,place} of guests){
 const hit=byId(during,id);
 assert.ok(hit.cap);
 assert.ok(Math.hypot(hit.x-seats[place][0],hit.y-seats[place][1])<.01);
 assert.ok(byId(moving,id).x>byId(before,id).x&&byId(moving,id).x<hit.x)
}
for(const id of ['owner','D2','D4']){
 const hit=byId(during,id),origin=byId(before,id);
 assert.ok(hit.cap);
 assert.equal(hit.x,origin.x);assert.equal(hit.y,origin.y);
 assert.equal(hit.index,origin.index)
}
assert.notEqual(byId(during,'D2').cap[1],byId(during,'D4').cap[1]);
console.log('West office participants, distinct central chairs, captions and transfers passed');
for(const hit of [...during.hits,...kitchen.hits,...historyMarks.hits]){
 const route=env.exitRoute(hit);
 const start=env.exitPose(route,0);
 assert.equal(start.x,hit.x);assert.equal(start.y,hit.y);
 if(hit.note.away){
  assert.equal(start.s,1);
  assert.equal(env.exitPose(route,route.rise).s,0);
  assert.ok(route.path.some(([x,y])=>x===1596&&y===618))
 }
 const door=env.exitPose(route,route.end-.19);
 assert.equal(door.x,768);assert.ok(door.y>963&&door.y<1024);
 assert.ok(env.exitPose(route,route.end).y>1070)
}
console.log('Exits from desks, meetings and all kitchen tables cross the front door');
const four=env.meetingSeats(notes[4].map(({id})=>({id,i:4})),guests,500);
assert.equal(new Set(four.map(g=>g.place)).size,4);
for(const original of guests)assert.deepEqual(four.find(g=>g.id===original.id),original);
const longNotes=notes.map(list=>list.map(n=>({...n,text:goal.repeat(3)})));
for(const compact of [false,true]){
 const table=env.paint(c,{}, {},new Set([4]),'explicit',1,compact,false,[],{notes:longNotes,guests:four});
 assert.equal(table.hits.length,4);
 for(const hit of table.hits){
  const [x,y,w,h]=hit.cap;
  assert.ok(seats.some(([a,b])=>Math.hypot(hit.x-a,hit.y-b)<.01));
  for(const other of table.hits){
   assert.ok(Math.abs(other.x-x)>w/2||Math.abs(other.y-y)>h/2);
   if(other===hit)continue;
   const [ox,oy,ow,oh]=other.cap;
   assert.ok(Math.abs(ox-x)>=(w+ow)/2||Math.abs(oy-y)>=(h+oh)/2)
  }
 }
}
console.log('All four chairs and unobstructed participant hit targets passed');

// A small overview trades body text for readable names. It must still point
// to the same people and transfers as the expanded view, including namesakes.
for(const scale of [.15,.3,.55]){
 calls.length=0;
 const scene=env.paint(c,{}, {},visible,'alone',1,scale<.44,true,[],{notes,arrows,away,scale},0);
 const captions=calls.filter(([op])=>op==='fillText').map(v=>v[1]);
 assert.equal(scene.routes.length,2);
 assert.ok(captions.some(s=>s.includes('Zzzz…')));
 assert.equal(captions.some(s=>s.includes('Поиск D4')),scale===.55);
 const devs=scene.hits.filter(h=>h.i===4);
 assert.equal(devs.length,4);
 for(const person of devs){
  assert.ok(captions.some(s=>s.includes(person.note.nickname)));
  const [x,y,w,h]=person.cap;
  assert.ok(x-w/2>=-scene.west&&x+w/2<=0&&y-h/2>=0);
  assert.ok(y+h/2<person.y);
  for(const other of devs){
   if(person===other)continue;
   const [a,b,width,height]=other.cap;
   assert.ok(Math.abs(x-a)>=(w+width)/2||Math.abs(y-b)>=(h+height)/2)
  }
 }
}
console.log('Narrow and expanded room labels, individual desk targets and transfer routes passed');

// Multiple roles can use the west office at once without sharing click targets.
for(const scale of [.19,.24,.34,.55]){
 const context=scale<.33?Object.create(c,{measureText:{value:s=>({width:s.length*26})}}):c;
 for(const count of [2,3,4]){
  const adjacent=Array.from({length:8},()=>[]);
  for(const i of [5,6]){
   const names=i===5?['Николь','Вадим','Элла','Максим']:['Филипп','Вика','Майкл','Анна'];
   adjacent[i]=names.slice(0,count).map((nickname,j)=>({id:i+'-'+j,nickname,text:'Выполняет команду'}))
  }
  for(const meeting of [false,true]){
   const guests=meeting?env.meetingSeats([5,6].map(i=>({i,id:i+'-0'}))):[];
   const {hits,west}=env.paint(context,{}, {},new Set([5,6]),meeting?'explicit':'alone',1,
    scale<.44,false,[],{notes:adjacent,scale,guests},0);
   assert.equal(hits.length,count*2);
   assert.equal(west,480*Math.ceil(count*2/4));
   assert.equal(hits.filter(h=>h.x<0).length,count*2-guests.length);
   for(const hit of hits){
    const [x,y,w,h]=hit.cap;
    for(const other of hits){
     assert.ok(Math.abs(other.x-x)>w/2||Math.abs(other.y-y)>h/2);
     if(other===hit)continue;
     const [a,b,width,height]=other.cap;
     assert.ok(Math.abs(x-a)>=(w+width)/2||Math.abs(y-b)>=(h+height)/2)
    }
   }
  }
 }
}
console.log('Multiple roles and meeting labels keep distinct name and face targets');

// Gestures, coffee breaks and the paper plane are visual only.
function motionFrame(t){
 calls.length=0;
 const {hits,routes}=env.paint(c,{}, {},visible,'explicit',1,false,true,[],{notes,guests,away,arrows},t);
 return {hits,routes,drawing:calls.slice()}
}
const paused=motionFrame(0),animated=motionFrame(1.25);
assert.deepEqual(animated.hits,paused.hits);
assert.deepEqual(animated.routes,paused.routes);
assert.notDeepEqual(animated.drawing,paused.drawing);
assert.deepEqual(motionFrame(0),paused);
console.log('Motion preserves click targets, routes and the paused frame');

// Each occupied workstation uses the scene clock, including the west wing.
const drawMonitor=env.monitorMotion;
function screens(t,overlay={notes}){
 const frames=[];
 env.monitorMotion=(ctx,screen,time)=>{
  const start=calls.length;
  drawMonitor(ctx,screen,time);
  frames.push(calls.slice(start))
 };
 try{env.paint(c,{}, {},visible,'explicit',1,false,true,[],overlay,t)}
 finally{env.monitorMotion=drawMonitor}
 return frames
}
const stillScreens=screens(0);
assert.equal(stillScreens.length,7); // Three central displays and four extra desks.
assert.deepEqual(screens(0),stillScreens);
assert.notDeepEqual(screens(.4),stillScreens);
assert.equal(screens(1,{notes,guests}).length,5);
assert.equal(screens(1,{notes:[[],[],[],[],[{id:'solo',text:'Testing'}]]}).length,5);

assert.equal(env.weather(0).sun,1);
assert.equal(env.weather(270).sun,1);
assert.equal(env.weather(300).rain,1);
assert.equal(env.weather(570).rain,1);
assert.equal(env.weather(600).snow,1);
assert.equal(env.weather(870).snow,1);
assert.equal(env.weather(900).sun,1);
for(const t of [285,585,885]){
 const {sun,rain,snow}=env.weather(t);
 assert.equal(sun+rain+snow,1);
 assert.equal(Math.max(sun,rain,snow),.5);
 const scene=env.paint(c,{}, {},new Set(),'alone',1,false,false,[],{sceneryTime:t},0);
 assert.equal(scene.hits.length,0);
 assert.equal(scene.routes.length,0)
}
// Two west columns, main hall and two kitchen sections share the same sky.
for(const [t,op] of [[310,'lineTo'],[610,'arc']]){
 calls.length=0;
 env.windowWeather(c,t,env.weather(t),960,2504);
 const windows=calls.filter(([key,,,w,h])=>key==='rect'&&h===39);
 assert.equal(windows.length,11+4*3);
 for(const [,x,,w] of windows)assert.ok(calls.some(([key,px])=>key===op&&px>=x&&px<x+w));
 assert.ok(calls.some(([key,x,,w])=>key==='fillRect'&&x===-960&&w===3464))
}
for(let i=0;i<=360;i++){
 const {x,y}=env.catPose(i/10);
 assert.ok(x>440&&x<1100&&y>300&&y<730);
 assert.ok(Math.hypot(x-768,y-510)>190)
}
for(const t of [0,4,9,13,18,22,27,31]){
 const jump=env.catPose(t,.35),landing=env.catPose(t,.55),asleep=env.catPose(t,1);
 assert.ok(jump.lift>40);
 assert.equal(landing.curl,0);
 for(const p of [landing,asleep]){
  assert.equal(p.x,800);assert.equal(p.y,529);
  assert.equal(p.lift,0);assert.equal(p.stride,0)
 }
 assert.equal(asleep.curl,1);
 const back=env.catPose(t,.35,true);
 assert.ok(Math.cos(jump.angle-back.angle)<-.99);
 assert.deepEqual(env.catPose(t,0,true),env.catPose(t))
}
function sleepingFrame(t){
 calls.length=0;
 const {hits,routes}=env.paint(c,{}, {},new Set(),'alone',1,false,false,[],{darkness:1,sceneryTime:t});
 assert.equal(hits.length+routes.length,0);
 const start=calls.findIndex(([op,x,y])=>op==='translate'&&x===800&&y===529);
 assert.ok(start>=0);
 return calls.slice(start).filter(([op])=>op==='ellipse'||op==='quadraticCurveTo'||op==='bezierCurveTo')
}
const asleep=sleepingFrame(0);
assert.deepEqual(asleep,sleepingFrame(0));
assert.notDeepEqual(asleep,sleepingFrame(.75));
console.log('Weather transitions and cat circuit leave the empty office interactive state unchanged');

{
 const notes=Array.from({length:8},()=>[]);
 notes[0]=[{id:'main',owner:true,tool:'codex',text:'Task'},
  {id:'a',generic:true,roleName:'Explore',tool:'claude',text:'Look up'},
  {id:'b',generic:true,roleName:'Explore',tool:'api',text:'Read'}];
 const wing=env.wingLayout(notes);
 assert.equal(wing.size,2);
 assert.ok(!wing.has('main'));
 calls.length=0;
 const marks=env.paint(c,{}, {},new Set([0]),'alone',1,false,true,[],{notes,wing,scale:.5});
 assert.equal(marks.hits.filter(h=>h.label.includes('Explore')&&h.x<0).length,2);
 for(const text of ['CX','CC','API'])assert.ok(calls.some(v=>v[0]==='fillText'&&v[1]===text));
 const shapes=new Set();
 for(const tool of ['codex','opencode','claude','api']){
  calls.length=0;
  env.sourcePatch(c,{x:10,y:15},tool,.12);
  assert.ok(calls.some(v=>v[0]==='fill'));
  assert.ok(!calls.some(v=>v[0]==='fillText'));
  shapes.add(JSON.stringify(calls))
 }
 assert.equal(shapes.size,4);
 assert.equal(env.wingLayout([[notes[0][1]]]).size,1);
 console.log('Generic role desks, source badges and distinct hit targets passed')
}

{
 const guardian={id:'g1',generic:true,roleName:'Guardian',tool:'codex',text:'Checking'};
 const group=Array.from({length:8},()=>[]);
 group[0]=[guardian,{...guardian,id:'g2',waiting:true},
  {...guardian,id:'other',tool:'api'},{...guardian,id:'peer',roleName:'Explore',nickname:'Guardian'}];
 const cap=env.guardCap;
 let count=0;
 env.guardCap=ctx=>{count++;cap(ctx)};
 const scene=env.paint(c,{}, {},new Set([0]),'alone',1,true,false,[],{notes:group,scale:.2},0);
 assert.equal(count,2);
 assert.equal(scene.hits.length,4);
 for(const elapsed of [.01,1,12]){
  count=0;
  const away=[{...guardian,i:0,slot:0,elapsed}];
  env.paint(c,{}, {},new Set(),'alone',1,false,false,[],{away},2);
  assert.ok(count>0,'Guardian keeps the cap on the way to the kitchen')
 }
 env.guardCap=cap;
 console.log('Codex Guardian uniform at shared desks, in transit and on break passed')
}

// Theme changes repaint the plates, but retain labels, positions and arrow targets.
// The west wing also needs room for a custom role above every agent's name.
{
 const team=Array.from({length:8},()=>[]);
 team[4]=notes[4].map(n=>({...n,roleName:'Studio',tool:'opencode'}));
 function draw(scale,lightTheme){
  const captions=[];
  const ctx=Object.create(c,{fillText:{value(text){captions.push([text,this.fillStyle])}}});
  const scene=env.paint(ctx,{}, {},new Set([4]),'alone',1,scale<.44,false,[],
   {notes:team,arrows:[arrows[0]],lightTheme,scale});
  return {scene,captions}
 }
 for(const scale of [.145,.38,.55]){
  const ink=draw(scale,false),ivory=draw(scale,true);
  assert.deepEqual(ink.scene,ivory.scene);
  assert.equal(ink.scene.routes.length,1);
  assert.notDeepEqual(ink.captions,ivory.captions);
  assert.deepEqual(ink.captions.map(v=>v[0]),ivory.captions.map(v=>v[0]));
  const desks=ink.scene.hits.slice().sort((a,b)=>a.y-b.y);
  assert.equal(desks.length,4);
  for(const [j,desk] of desks.entries()){
   const [,y,,h]=desk.cap;
   assert.ok(y+h/2<=desk.y-40);
   assert.ok(y-h/2>=(j?desks[j-1].y+54:0))
  }
 }
 console.log('Both themes preserve interaction targets and stacked captions clear adjacent agents')
}
