'use strict';
// Ledger rows are distinct usage increments. Never fold live role snapshots into them.
const CostMath=(()=>{
 const defaults={warn:80,high:100,task:2,spike:3};
 const units=['total','cost'];
 function summary(rows){
  const sums={},missing={};
  for(const field of [...units,'input','read','write','output']){
   sums[field]=null;
   missing[field]=false;
   for(const row of rows){
    if(row[field]!=null)sums[field]=(sums[field]??0)+row[field];
    if(row.partial||row[field]==null)missing[field]=true
   }
  }
  return {...sums,missing}
 }
 function group(rows,key){
  const groups=new Map();
  for(const row of rows){
   const id=key(row);
   if(!groups.has(id))groups.set(id,[]);
   groups.get(id).push(row)
  }
  return groups
 }
 const taskId=r=>r.task?JSON.stringify([r.pid,r.source,r.chat,r.task]):'';
 function tasks(rows){
  const result=new Map();
  for(const [id,items] of group(rows,taskId)){
   if(!id)continue;
   items.sort((a,b)=>a.stamp-b.stamp);
   const latest=new Map(items.map(r=>[r.agent,r]));
   const last=items.at(-1),description=items.find(r=>r.description)?.description||'';
   result.set(id,{id,items,last,description,done:[...latest.values()].every(r=>r.done),
    values:summary(items),roles:new Set(items.map(r=>r.role).filter(r=>r>=0)),
    actions:new Set(items.flatMap(r=>r.actions||[])),words:keywords(description)})
  }
  return result
 }
 function median(values){
  if(!values.length)return null;
  const sorted=values.slice().sort((a,b)=>a-b),mid=Math.floor(values.length/2);
  return values.length%2?sorted[mid]:(sorted[mid-1]+sorted[mid])/2
 }
 // Local keyword matching only. Fall back to the work pattern if text was filtered.
 function keywords(text){
  const words=text.toLowerCase().match(/[\p{L}\p{N}]+/gu)||[];
  return new Set(words.filter(w=>w.length>=3&&!/^(add|write|update|the|for|and|with|для|или|добавить|написать|обновить)$/.test(w))
   .map(w=>/^(test(s|ing)?|тест(ы|ов|ами|ирование)?)$/.test(w)?'test':w))
 }
 function overlaps(a,b){return [...a].some(x=>b.has(x))}
 function match(task,peer){
  if(task.last.pid!==peer.last.pid)return '';
  if(task.words.size&&peer.words.size)return overlaps(task.words,peer.words)?'description':'';
  return overlaps(task.roles,peer.roles)&&overlaps(task.actions,peer.actions)?'activity':''
 }
 function compare(task,pool,choices={}){
  const peers=[];
  for(const peer of pool.values()){
   if(!peer.done||peer===task||peer.id===task.id)continue;
   const reason=match(task,peer);
   peers.push({peer,reason,selected:choices[peer.id]??!!reason})
  }
  const metrics={};
  for(const unit of units){
   const samples=peers.filter(p=>p.selected&&!p.peer.values.missing[unit]).map(p=>p.peer.values[unit]);
   metrics[unit]={count:samples.length,median:median(samples)}
  }
  return {peers,...metrics}
 }
 function spikeBase(records,now){
  const current=Math.floor(now/600);
  const bins=group(records,r=>Math.floor(r.stamp/600));
  const history=[...bins.keys()].filter(k=>k<current).sort((a,b)=>b-a).map(k=>summary(bins.get(k)));
  const result={};
  for(const unit of units){
   const values=history.filter(v=>!v.missing[unit]).slice(0,10).map(v=>v[unit]);
   result[unit]=values.length===10?median(values):null
  }
  return {current,base:result,usage:summary(bins.get(current)||[])}
 }
 function alerts(rows,pool,now,day,settings){
  const result=[],rules={...defaults,...settings.rules};
  const today=r=>r.stamp>=day.start&&r.stamp<day.end;
  const scopes=group(rows,r=>r.pid);
  scopes.set('',rows);
  for(const [pid,records] of scopes){
   const usage=summary(records.filter(today)),spike=spikeBase(records,now);
   for(const unit of units){
    const limit=settings.budgets[pid]?.[unit],value=usage[unit];
    if(limit&&value!=null){
     const level=[rules.high,rules.warn].find(n=>value>=limit*n/100);
     if(level)result.push({kind:'budget',pid,unit,value,limit,level,partial:usage.missing[unit],key:[day.start,pid,unit,level]})
    }
    const base=spike.base[unit];
    if(base>0&&!spike.usage.missing[unit]&&spike.usage[unit]>=rules.spike*base)
     result.push({kind:'spike',pid,unit,value:spike.usage[unit],base,key:['spike',spike.current,pid,unit]})
   }
  }
  for(const task of pool.values()){
   if(!today(task.last))continue;
   const comparison=compare(task,pool,settings.choices[task.id]);
   for(const unit of units){
    const {count,median:base}=comparison[unit];
    if(count>=5&&base>0&&!task.values.missing[unit]&&task.values[unit]>=rules.task*base)
     result.push({kind:'task',pid:task.last.pid,task,unit,value:task.values[unit],base,key:['task',task.id,unit]})
   }
  }
  return result
 }
 function limits(rows,now){
  const latest=new Map();
  for(const r of rows){
   if(r.billing!=='subscription')continue;
   for(const limit of r.limits||[]){
    const key=JSON.stringify([r.source,r.provider,limit.name,limit.minutes,limit.account]);
    if(!latest.has(key)||latest.get(key).stamp<r.stamp)
     latest.set(key,{...limit,stamp:r.stamp,provider:r.provider||r.source})
   }
  }
  return [...latest.values()].filter(l=>l.reset==null||l.reset>now)
 }
 return {defaults,group,summary,tasks,taskId,compare,alerts,limits}
})();
if(typeof module!=='undefined')module.exports=CostMath;
