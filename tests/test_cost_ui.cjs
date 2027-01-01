'use strict';
const assert=require('node:assert/strict');
const cost=require('../web/cost_math.js');
const now=43230,day={start:43200,end:129600};
function row(task,total=1000,extra={}){
 return {task,total,stamp:now,pid:'A',source:'codex',chat:'C',agent:'dev',role:4,description:'Write tests',
  actions:['edit'],cost:1,done:true,...extra}
}
const prefs={budgets:{'':{cost:20},A:{cost:5}},choices:{}};
function alerts(rows){return cost.alerts(rows,cost.tasks(rows),now,day,prefs)}
const api=row('task',1200,{input:400,read:600,write:0,output:200,cost:.0027});
assert.equal(cost.summary([api]).total,1200);
assert.equal(cost.summary([api]).read,600);
assert.equal(cost.summary([]).cost,null);
assert.equal(cost.summary([row('free',0,{cost:0})]).cost,0);
const missing=[row('a',1000,{cost:6}),row('b',null,{cost:null,partial:true}),row('c',100,{cost:null})];
const partial=cost.summary(missing);
assert.equal(partial.cost,6);
assert.equal(partial.total,1100);
assert(partial.missing.cost&&partial.missing.total);
assert.deepEqual(alerts(missing).map(a=>[a.level,a.partial]),[[100,true]]);
const projects=[missing[0],row('d',10,{cost:4,pid:'B'}),row('e',100,{cost:2,pid:'C'})];
assert.equal(cost.summary(projects).cost,12);
assert.deepEqual(alerts(projects).map(a=>a.pid),['A']);
assert.deepEqual(alerts([row('a',100,{cost:4})]).map(a=>a.level),[80]);
assert.deepEqual(alerts([row('a',100,{cost:4,stamp:day.start-1})]),[]);
prefs.rules={warn:50,high:75};
assert.deepEqual(alerts([row('a',100,{cost:4})]).map(a=>a.level),[75]);
prefs.budgets={};
prefs.rules={};
const history=Array.from({length:10},(_,i)=>row('',1000,{stamp:now-(i+1)*600}));
assert.equal(alerts([...history,row('',2999)]).length,0);
const spikes=alerts([...history,row('',3000)]);
assert.deepEqual(spikes.map(a=>[a.pid,a.unit,a.kind]),[['A','total','spike'],['','total','spike']]);
assert.equal(alerts([...history.slice(1),row('',3000)]).length,0);
assert.equal(alerts([...history.map(r=>({...r,total:0})),row('',3000)]).length,0);
assert.equal(alerts([...history,row('',3000,{partial:true})]).length,0);
assert.deepEqual(spikes.map(a=>a.key),alerts([...history,row('',3000)]).map(a=>a.key));

const baseline=[8,9,10,11,12].map(i=>row('t'+i,i*1000,{cost:i===8?null:1}));
const request=[row('focus',16000,{description:'Add unit testing',done:false}),row('focus',4000,{agent:'other',description:''})];
const unrelated=row('other',10,{description:'Write readme'});
const list=[...baseline,...request,unrelated,row('focus',1,{pid:'B'}),row('',99)];
const tasks=cost.tasks(list),focus=tasks.get(cost.taskId(request[0]));
assert.equal(tasks.size,8);
assert.equal(focus.values.total,20000);
assert(!focus.done);
const match=cost.compare(focus,tasks);
assert.deepEqual(match.total,{count:5,median:10000});
assert.equal(match.cost.count,4);
assert.equal(match.peers.find(p=>p.peer.last.task==='other').selected,false);
assert.equal(alerts(list).filter(a=>a.kind==='task'&&a.task===undefined).length,0);
assert.deepEqual(alerts(list).map(a=>a.kind),['task']);
assert.equal(alerts(list.slice(1)).length,0);
const choice={[cost.taskId(unrelated)]:true,[cost.taskId(baseline[4])]:false};
assert.equal(cost.compare(focus,tasks,JSON.parse(JSON.stringify(choice))).total.median,9000);
const hidden=cost.tasks(list.map(r=>({...r,description:''})));
assert.equal(cost.compare(hidden.get(focus.id),hidden).peers[0].reason,'activity');
const sub=row('sub',0,{billing:'subscription',limits:[{name:'plan',minutes:300,used:10},{name:'plan',minutes:10080,used:45}]});
const latest={...sub,stamp:now+1,pid:'B',limits:[{name:'plan',minutes:300,used:20,reset:now+3}]};
assert.deepEqual(cost.limits([latest,sub],now).map(w=>w.used),[20,45]);
assert.deepEqual(cost.limits([latest,sub],now+3).map(w=>w.used),[45]);
console.log('Cost coverage, budgets, spikes, subagents, comparisons and subscription windows passed');
