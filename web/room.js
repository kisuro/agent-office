const tags=['ORCHESTRATOR','ANALYSIS / PLAN','WRITER','DESIGNER','DEVELOPER','REVIEWER','QA','RELEASE'];
const graphite='#101012';
const palette=['#f5c976','#90a0ff','#c5ceda','#f797ad','#70d5ff','#ff9e59','#d7a1fc','#ff7969'];
const inkPlate={paper:'#19191d',ink:'#fafafa',body:'#d7d7de',edge:'#ffffff47',wait:'#e0c8ff'};
const ivoryPlate={paper:'#fffefd',ink:'#17171b',body:'#45454b',edge:'#14141959',wait:'#633c81'};
// All labels share a cut edge of the agent's role colour. Keep the centre
// opaque so text stays readable on dark timber and sunlit stone alike.
function plate(c,style,i,x,y,w,h,small=false){
 c.save();c.shadowColor='#08080b94';c.shadowBlur=small?12:9;c.shadowOffsetY=small?6:4;
 const r=small?14:10;
 rect(c,x,y,w,h,r,style.paper,style.edge);
 c.shadowColor='transparent';c.clip();
 c.fillStyle=palette[i];c.fillRect(x,y,small?11:7,h);
 c.restore()
}
// Head pivot, coat colours, individual workstation clipping bounds and hair silhouettes.
const people=[
 [771,171,'#303750',[556,68,413,239],[[0,-31],[14,-28],[22,-19],[22,-6],[18,10],[12,21],[0,26],[-16,19],[-21,9],[-21,-13],[-15,-24]],49],
 [234,490,'#a4b0cd',[97,365,286,242],[[-22,-13],[-14,-21],[4,-25],[17,-20],[28,-8],[20,5],[16,18],[1,24],[-14,21],[-23,13],[-25,0]],343],
 [250,794,'#d7bd99',[112,663,253,248],[[0,-27],[14,-24],[22,-8],[23,7],[30,22],[24,35],[0,42],[-21,39],[-34,28],[-29,11],[-20,-13],[-12,-22]],644],
 [1291,488,'#bb5a37',[1166,366,264,244],[[-22,-11],[-5,-25],[14,-25],[24,-17],[20,2],[11,12],[0,20],[-7,31],[-24,32],[-32,17],[-27,5]],343],
 [280,198,'#29485c',[125,99,296,219],[[0,-28],[13,-24],[22,-14],[23,-2],[18,13],[10,26],[-3,28],[-15,22],[-22,10],[-23,-10],[-14,-23]],80],
 [1274,787,'#5e593a',[1167,664,252,238],[[-20,-17],[-4,-27],[12,-24],[21,-16],[21,1],[14,14],[1,21],[-14,19],[-24,7],[-25,-6]],644],
 [952,872,'#763f46',[815,754,259,220],[[0,-26],[13,-22],[23,-10],[21,6],[9,17],[12,31],[5,46],[-7,48],[-17,32],[-14,17],[-24,7],[-22,-11],[-13,-22]],736],
 [1268,194,'#382f2f',[1138,99,267,220],[[0,-25],[13,-20],[21,-6],[18,12],[10,25],[1,28],[-10,25],[-18,12],[-20,-6],[-13,-19]],80]];
const seats=[[662,400,137],[876,400,224],[661,614,47],[875,614,-46]];
const walks=[
 [[773,268],[770,308]],
 [[280,557],[363,570],[435,501]],
 [[305,865],[384,883],[434,786],[474,713]],
 [[1250,560],[1154,570],[1087,498],[992,439]],
 [[334,269],[427,310],[540,329]],
 [[1215,858],[1131,862],[1091,777],[1036,689]],
 [[1000,925],[1081,937],[1115,864],[1110,771],[1025,702]],
 [[1228,271],[1111,310],[998,330]]
];
const parties={alone:{},explicit:{},plan:{0:1,1:0},prep:{1:0,2:2,3:1},design:{2:2,3:1,4:0},build:{1:2,4:0},review:{4:0,5:1,6:3},wait:{0:0,5:3},issue:{0:0,6:3},fix:{0:1,4:0},spec:{0:0,2:2,3:1},reports:{0:0,5:1,6:3},release:{0:0,7:1}};
const clamp=x=>Math.max(0,Math.min(x,1));
const ease=t=>t*t*(3-2*t);
function meetingSeats(participants,previous=[],start=0){
 // Reserve occupied chairs before assigning any newcomers, even when a new
 // participant sorts ahead of someone who is already sitting down.
 const existing=participants.map(({i,id})=>previous.find(p=>p.id===id&&p.i===i));
 const taken=new Set(existing.filter(Boolean).map(p=>p.place));
 const review=participants.some(p=>p.i===5)&&participants.some(p=>p.i===6);
 const departures=new Map();
 return participants.map(({i,id},index)=>{
  if(existing[index])return existing[index];
  const [x,y]=walks[i].at(-1);
  const distances=seats.map(([a,b],j)=>taken.has(j)?Infinity:Math.hypot(x-a,y-b));
  // Reviewer can use the aisle to the upper chair, leaving the lower one for QA.
  const place=review&&i===5&&!taken.has(1)?1:distances.indexOf(Math.min(...distances));
  taken.add(place);
  const aisle=review&&i===6?5:i;
  const ahead=departures.get(aisle)||0;
  departures.set(aisle,ahead+1);
  return {i,id,place,delay:ahead*.16,since:start}
 })
}
function pose(i,which,t,place=parties[which][i],origin=people[i]){
 const [x,y]=origin;
 if(place==null||t===0)return {x,y,angle:0,leg:0,w:0,s:0,u:0};
 if(i===6&&parties[which][5]!=null)t=clamp((t-.27)/.73);
 if(i===5&&parties[which][6]!=null)t=clamp(t/.87);
 if(i===0&&place===1)t=clamp(t/.76);
 let [xx,yy,end]=seats[place],u=clamp(t),walk=walks[i].slice();
 if(which==='explicit'){
  // Reach the opposite side by the aisle, without walking over the table.
  const [ax,ay]=walk.at(-1),side=xx<768?545:990,aisle=yy<510?310:710;
  if(Math.abs(ax-xx)>280||Math.abs(ay-yy)>240){
   if(ax>545&&ax<990)walk.push([side,ay]);
   else walk.push([ax,aisle]);
   walk.push([side,aisle])
  }
 }else if(i===5&&place===1)walk.push([1019,574],[1000,471]);
 if(i===6&&which==='review')walk.splice(3,1,[1110,756]);
 let path=[[x,y],...walk,[xx,yy]],lengths=path.map(([px,py],j)=>j?Math.hypot(px-path[j-1][0],py-path[j-1][1]):0),len=lengths.reduce((a,b)=>a+b,0);
 let dist=len*(.55*u+.45*ease(u));
 function point(d){
  for(let n=1;n<path.length;n++){
   if(d<=lengths[n])return path[n].map((v,a)=>path[n-1][a]+(v-path[n-1][a])*d/lengths[n]);
   d-=lengths[n]
  }
  return [xx,yy]
 }
 let [ax,ay]=point(dist),[bx,by]=point(Math.min(len,dist+14)),[cx,cy]=point(Math.max(0,dist-14));
 let angle=Math.atan2(bx-cx,cy-by)*180/Math.PI;
 let s=ease(clamp((u-.83)/.17)),w=ease(clamp(u/.12));
 angle*=w;
 let delta=((end-angle+540)%360)-180;
 angle+=s*delta;
 return {x:ax,y:ay,angle,leg:Math.sin(dist/58*Math.PI)*(1-s),w,s,u}
}
function setFont(c,size,bold=true){c.font=(bold?'700 ':'400 ')+size+'px '+(typeof window==='undefined'?(bold?'OfficeBold':'OfficeRegular'):'system-ui,"Segoe UI",sans-serif')}
function rect(c,x,y,w,h,r,col,stroke){
 c.beginPath();c.roundRect(x,y,w,h,r);c.fillStyle=col;c.fill();if(stroke){c.lineWidth=1.5;c.strokeStyle=stroke;c.stroke()}
}
function orb(c,x,y,r,col){c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fillStyle=col;c.fill()}
function gradient(c,color,x,y,a,b){let g=c.createLinearGradient(x,y,a,b);g.addColorStop(0,'#2c1919');g.addColorStop(.24,color);g.addColorStop(.52,color);g.addColorStop(1,'#271d1d');return g}
function upper(c,photo,i,p,t,model){
 const {face}=model,{leg,s}=p;
 const rhythm=t*1.36+i*2.1+face*.73+(p.j||0)*1.7;
 // A seated speaker turns before the reaching arm. Let the wrist settle
 // a little later than the shoulder, without moving the hit target.
 const gesture=t?s*Math.max(0,Math.sin(rhythm))**3:0;
 const turn=t?s*Math.max(0,Math.sin(rhythm+.24))**3:0;
 const nod=s*Math.max(0,Math.sin(rhythm*.68-1))**4;
 c.save();c.translate(p.x,p.y);c.rotate(p.angle*Math.PI/180);
 const alpha=.86+.14*s;c.scale(alpha,alpha);
 c.save();c.shadowColor='#1c0c05aa';c.shadowBlur=14;c.shadowOffsetY=6;
 c.beginPath();c.ellipse(0,9,47,30,0,0,Math.PI*2);c.fillStyle='#322019ad';c.fill();c.restore();
 for(let side of [-1,1]){
  c.save();c.translate(side*14,0);c.rotate(side*s*.17);
  let dy=leg*side*20-s*21;
  rect(c,-10,dy-22,20,36,9,'#292425');rect(c,-9,dy-24,18,13,6,'#392c25');
  rect(c,-12,dy-8,24,31,9,'#333339');c.restore()
 }
 c.translate(leg*2+fidget(p.n,t)+turn*3,-3*leg*leg-turn*4);c.rotate(-leg*.085+turn*.09);
 jacket(c,i,0,model);
 for(let sign of [-1,1]){
  const reach=gesture*(sign===1?24:6);
  let armY=-leg*sign*20-s*29-reach;
  const hx=sign*(46-s*12+gesture*8)-reach*.25;
  sleeve(c,model,sign,10,sign*(46+4*gesture),3+armY*.38,hx,armY-17);
  hand(c,hx,armY-17,-s*sign*.4+gesture*.42,sign,rhythm,false,gesture)
 }
 head(c,photo,model,leg*1.5,-10-5*nod-3*gesture,.13*leg+.21*s*Math.sin(rhythm*.74)+turn*.15);
 c.restore()
}
function fitRole(c,name,limit){
 if(c.measureText(name).width<=limit)return name;
 let end=name.length;
 while(end>1&&c.measureText(name.slice(0,end)+'…').width>limit)end--;
 return name.slice(0,end).trimEnd()+'…'
}
function badge(c,i,p,small,placed,role,count=0){
 const a=people[i];
 let by=a[5]+(p.y-a[1])+((p.y-a[5]-(p.y-a[1]))-86)*p.w;
 let dx=p.x,dy=by;
 if(p.s>0){
 const lower=p.y>510;
 dy=by*(1-p.s)+(p.y+(lower?88:-86))*p.s;
 if(lower)dx+=Math.sin(Math.PI*p.s)*(p.x>770?140:-140);
 dx+=(p.x<770?-24:24)*p.s
 }
 const size=small?36:22;
 if(small&&i===0&&p.w===0)dy+=3;

 setFont(c,size);
 const suffix=count>1&&role!=='Product owner'?' ×'+count:'';
 const name=fitRole(c,role,400-c.measureText(suffix).width)+suffix;
 const tw=c.measureText(name).width+46,h=small?48:32;
 for(const [x,y,width,height] of placed){
   let gap=(width+tw)/2+7;
   if(Math.abs(y-dy)<(height+h)/2+4 && Math.abs(dx-x)<gap)dx=x+(dx>x?gap:-gap)
 }
 dx=Math.min(1530-tw/2,Math.max(6+tw/2,dx));
 c.save();c.translate(dx,dy);
 // Unoccupied desks use quiet, recessed metal signs in both themes.
 rect(c,-tw/2,-h/2,tw,h,5,'#232326f5','#d8cbb779');
 orb(c,-tw/2+17,0,small?7:5,palette[i]);
 c.fillStyle='#f2ede6';c.textAlign='center';c.textBaseline='middle';c.fillText(name,8,1);c.restore();
 return [dx,dy,tw,h]
}
// Joint positions in office pixels, relative to the head at each workstation.
const wrists=[[[-41,9],[39,9]],[[-25,12],[30,11]],[[-29,-2],[33,0]],[[-21,9],[32,-4]],
               [[-30,4],[30,4]],[[-39,-13],[38,3]],[[-29,7],[30,-15]],[[-35,6],[37,6]]];
// Local coordinates: the collar sits just behind the head pivot.
function jacket(c,i,lean,{color,guard}){
 c.save();
 const top=-12-lean,back=48-lean*.12;
 const cloth=c.createRadialGradient(-16,top+9,4,-5,top+12,65+lean*.5);
 cloth.addColorStop(0,color);cloth.addColorStop(.55,color);cloth.addColorStop(1,'#19151b');
 c.shadowColor='#20100899';c.shadowBlur=9;c.shadowOffsetY=5;
 c.beginPath();c.moveTo(-40,back-12);
 c.bezierCurveTo(-49,top+4,-38,top,-14,top);
 c.lineTo(14,top);c.bezierCurveTo(38,top,49,top+4,40,back-12);
 c.quadraticCurveTo(0,back+16,-40,back-12);
 c.fillStyle=cloth;c.fill();c.shadowColor='transparent';
 c.clip();
 const light=c.createLinearGradient(-14,top,8,back);
 light.addColorStop(0,'#e4ebff99');light.addColorStop(.33,'#fff1d700');light.addColorStop(1,'#130e184f');
 c.fillStyle=light;c.fillRect(-50,top,100,back-top+8);
 if(!guard&&[2,3,6].includes(i)){
  for(let x=-32;x<=32;x+=4){
   c.beginPath();c.moveTo(x,top);c.quadraticCurveTo(x*1.16,top+29,x*.93,back+8);
   c.strokeStyle='#ffefd91f';c.lineWidth=1.3;c.stroke()
  }
 }
 for(const side of [-1,1]){
  c.beginPath();c.moveTo(side*34,top+4);c.quadraticCurveTo(side*26,top+22,side*36,back);
  c.strokeStyle='#1b101438';c.lineWidth=2;c.stroke();
  c.translate(side*1.5,0);c.strokeStyle='#fff2d52b';c.lineWidth=1;c.stroke();c.translate(-side*1.5,0)
 }
 // Contrast piping follows the shoulder seam even on a forward lean.
 c.beginPath();c.moveTo(-44,top+14);c.quadraticCurveTo(0,top-6,44,top+14);
 c.strokeStyle=guard?'#ffcf60':palette[i];c.lineWidth=3.5;c.stroke();
 if(guard){
  c.beginPath();c.moveTo(-44,top+29);c.quadraticCurveTo(0,top+46,44,top+29);
  c.strokeStyle='#ffcb48';c.lineWidth=10;c.stroke();
  c.strokeStyle='#fff5cc';c.lineWidth=4;c.stroke()
 }
 c.translate(0,top+9);
 if(!guard&&i===4){
  c.beginPath();c.moveTo(-26,4);c.quadraticCurveTo(0,62,26,4);
  c.quadraticCurveTo(0,28,-26,4);c.fillStyle='#182734';c.fill();
  c.strokeStyle='#728999';c.lineWidth=2;c.stroke()
 }
 for(const [radius,fill] of [[20,'#1b131871'],[18,color],[14,'#241517'],[12,'#ba704a']])orb(c,0,0,radius,fill);
 c.restore()
}
function sleeve(c,{color,guard},side,shoulder,ex,ey,hx,hy){
 const angle=Math.atan2(hx-ex,ey-hy);
 segment(c,side*31,shoulder,ex,ey,24,color);
 segment(c,ex,ey,hx-6*Math.sin(angle),hy+6*Math.cos(angle),20,color);
 c.save();c.translate(hx,hy);c.rotate(angle);
 rect(c,-10,5,20,7,2,gradient(c,color,-12,0,12,0));
 rect(c,-9,6,18,1.5,1,'#fff2d562');
 if(guard){
  rect(c,-10,12,20,8,2,'#ffcb48');
  rect(c,-10,14,20,3,1,'#fff5cc')
 }else if(side<0){
  rect(c,-10,5,20,5,2,'#302628');
  orb(c,0,7,5.5,'#d2b382');orb(c,0,7,4.2,'#192536');
  rect(c,-1,4,2,4,1,'#f4e1c2')
 }
 c.restore()
}
function segment(c,x,y,u,v,size,color){
 const dx=v-y,dy=x-u,r=size/(2*Math.max(1,Math.hypot(dx,dy)));
 const g=c.createLinearGradient(x-dx*r,y-dy*r,x+dx*r,y+dy*r);
 g.addColorStop(0,'#382626');g.addColorStop(.28,color);g.addColorStop(.64,color);g.addColorStop(1,'#211819');
 c.beginPath();c.moveTo(x,y);c.lineTo(u,v);c.lineCap='round';c.lineWidth=size;c.strokeStyle=g;c.stroke();
 c.lineWidth=size*.55;c.strokeStyle='#ffefdc15';c.stroke()
}
function hand(c,x,y,angle,sign,t,pen=false,activity=1){
 c.save();c.translate(x,y);c.rotate(angle);c.scale(sign,1);
 c.shadowColor='#210f0e70';c.shadowBlur=3;c.shadowOffsetY=2;
 rect(c,-7,-10,14,18,6,'#dd905d');c.shadowColor='transparent';
 if(pen){
  segment(c,-9,-18,11,0,4,'#342c29');
  segment(c,-5,-5,-1,-11,6,'#f3b982')
 }else{
  for(let k=0;k<4;k++){
   const h=Math.sin(t*13+k*2)*2.5*activity;
   rect(c,-7+k*3.6,-16+h+(k===3?4:0),3.7,12,2,'#f3b881');
   rect(c,-6.7+k*3.6,-15+h+(k===3?4:0),3,3,1.5,'#ffdbb0')
  }
 }
 segment(c,-4,-1,-10,-9,5.5,'#f6b87d');c.restore()
}
// The visor faces the hands. Keep the shield above the shoulder markers.
function guardCap(c){
 c.shadowColor='#080c19bc';c.shadowBlur=6;c.shadowOffsetY=4;
 c.beginPath();c.ellipse(0,-18,23,19,0,0,Math.PI*2);
 c.fillStyle='#0c1421';c.fill();c.shadowColor='transparent';
 c.strokeStyle='#708299';c.lineWidth=1.5;c.stroke();
 const wool=c.createRadialGradient(-12,-13,2,0,-6,32);
 wool.addColorStop(0,'#526e90');wool.addColorStop(.64,'#243f61');wool.addColorStop(1,'#0b172b');
 c.beginPath();c.moveTo(-28,-10);
 c.bezierCurveTo(-28,-28,28,-28,28,-10);
 c.bezierCurveTo(28,32,-28,32,-28,-10);
 c.fillStyle=wool;c.fill();c.strokeStyle='#0e1b30';c.stroke();
 c.beginPath();c.moveTo(-26,-6);c.quadraticCurveTo(0,-22,26,-6);
 c.strokeStyle='#101828';c.lineWidth=9;c.stroke();
 c.strokeStyle='#f8c35d';c.lineWidth=3;c.stroke();
 c.beginPath();c.moveTo(-10,-13);c.lineTo(0,-17);c.lineTo(10,-13);
 c.quadraticCurveTo(10,1,0,5);c.quadraticCurveTo(-10,1,-10,-13);
 c.fillStyle='#ffc54b';c.fill();c.strokeStyle='#fff0b0';c.lineWidth=2;c.stroke();
 c.beginPath();c.moveTo(0,-14);c.lineTo(2,-9);c.lineTo(8,-9);
 c.lineTo(3,-5);c.lineTo(5,1);c.lineTo(0,-3);c.lineTo(-5,1);
 c.lineTo(-3,-5);c.lineTo(-8,-9);c.lineTo(-2,-9);
 c.fillStyle='#132b49';c.fill()
}
function head(c,photo,{face:i,guard},x,y,angle){
 const [sx,sy,,,mask]=people[i];
 c.save();c.translate(x,y);c.rotate(angle);c.shadowColor='#160f0ba6';c.shadowBlur=8;c.shadowOffsetY=4;
 c.save();c.beginPath();mask.forEach(([a,b],k)=>k?c.lineTo(a,b):c.moveTo(a,b));c.closePath();
 c.fillStyle='#332322';c.fill();c.shadowColor='transparent';c.clip();
 c.drawImage(photo,sx-42,sy-40,84,92,-42,-40,84,92);
 // Rim light catches the hair at the crown as the head turns.
 const rim=c.createLinearGradient(-18,-29,12,24);
 rim.addColorStop(0,'#d3e3ff94');rim.addColorStop(.28,'#dae5ff00');rim.addColorStop(1,'#36141755');
 c.fillStyle=rim;c.fillRect(-42,-40,84,92);
 if(i===6)rect(c,-12,19,24,4,2,'#cd9952');
 c.restore();
 if(guard)guardCap(c);
 c.restore()
}
// Screen interiors in the workstation artwork: left, top, width, height, slope.
const monitors=[
 [[635,109,82,43,-.3],[727,81,98,42,0],[835,84,81,43,.3]],
 [[185,379,99,40,0]],[[195,668,99,39,0]],[[1248,375,110,44,0]],
 [[206,112,73,39,-.05],[287,108,74,39,.05]],
 [[1245,668,102,39,0]],[[899,764,97,38,0]],[[1213,115,99,38,0]]
];
function monitorMotion(c,[x,y,w,h,slope],t){
 c.save();c.translate(x,y);c.transform(1,slope,0,1,0,0);
 // Cool spill on the desk beneath the glass.
 const spill=c.createRadialGradient(w/2,h-4,0,w/2,h,w*.72);
 spill.addColorStop(0,'#90bcff59');spill.addColorStop(1,'#7b9dff00');
 c.fillStyle=spill;c.fillRect(-w*.24,0,w*1.48,h+60);
 rect(c,-1,-1,w+2,h+2,4,'#161923','#939db7');
 // A new line grows at the bottom, then the completed lines scroll up.
 const tick=t*1.35,line=Math.floor(tick),progress=tick-line;
 const scroll=ease(clamp((progress-.8)*5)),step=h/5;
 for(let row=0;row<5;row++){
  const k=(line+row)%7,left=6+(k%3)*5,top=(row+.32-scroll)*step;
  if(top<0)continue;
  const width=(w-26)*(.45+(k*3%7)*.085);
  const typed=row===4?Math.floor(clamp(progress/.72)*12)/12:1;
  c.fillStyle=k%2?'#f7cf8b':'#9ec9ff';
  c.fillRect(left,top,Math.min(width*typed,13),3);
  if(width*typed>17){
   c.fillStyle='#d6dbe8';c.fillRect(left+17,top,width*typed-17,3)
  }
  if(row===4&&progress<.8){
   c.fillStyle='#fff1b3';c.fillRect(left+width*typed+2,top-1,3,5)
  }
 }
 c.restore()
}
// Two brief shoulder shifts at the start of a red warning. Still scenes use t=0.
function fidget(note,t){
 if(!t||note?.loopLevel!=='red'||!Number.isFinite(note.loopSince))return 0;
 const u=(t-note.loopSince/1000)/.85;
 return u>0&&u<1?3*Math.sin(4*Math.PI*u)*Math.sin(Math.PI*u):0
}
// A leather shell and brass swivel base fit both the full and shallow desks.
// Draw the silhouette directly so no rectangular atlas crop covers the floor.
function deskChair(c,back){
 c.save();c.shadowColor='#180d09bc';c.shadowBlur=8;c.shadowOffsetY=6;
 const low=back+26;
 for(const side of [-1,1]){
  const x=side*20;
  segment(c,0,low-8,x,low+12,5,'#e1af5f');
  orb(c,x,low+12,4,'#1b1715')
 }
 rect(c,-40,14,80,back-6,23,gradient(c,'#986543',-42,0,42,0),'#e1bc84');
 c.shadowColor='transparent';
 const leather=c.createLinearGradient(0,back,0,low+8);
 leather.addColorStop(0,'#dfa879');leather.addColorStop(.4,'#a36b40');leather.addColorStop(1,'#563527');
 c.beginPath();c.moveTo(-36,back-3);c.quadraticCurveTo(0,back+12,36,back-3);
 c.quadraticCurveTo(37,low,16,low+2);c.quadraticCurveTo(-36,low+10,-36,back-3);
 c.fillStyle=leather;c.fill();c.strokeStyle='#efc893';c.lineWidth=1.6;c.stroke();
 c.beginPath();c.moveTo(-31,back+4);c.quadraticCurveTo(0,back+16,31,back+4);
 c.strokeStyle='#7a452a';c.lineWidth=2;c.stroke();c.restore()
}
function deskMotion(c,photo,i,t,sleep,model,note){
 const {face}=model,[x,y]=people[i],phase=t+i*1.73+face*.53,breath=Math.sin(phase*2.15);
 // Pause between bursts of typing to lean back and glance across the desk.
 const glance=t?(1-sleep)*ease(clamp((Math.sin(phase*.81)-.65)*3)):0;
 c.save();c.translate(x,y);
 deskChair(c,[68,63,59,64,67,66,58,70][i]);
 // The neck follows the shoulders during a glance.
 const lean=sleep*(33+breath*1.8)-glance*8+breath*1.2;
 c.translate(fidget(note,t)+glance*(i%2?3:-3),0);
 c.save();c.translate(0,17);jacket(c,i,lean,model);c.restore();
 for(let side of [-1,1]){
  const [a,b]=wrists[i][side===1?1:0];
  const q=phase*4.8+side*1.87;
  const reach=side===1&&[0,4,7].includes(i)?(1-glance)*Math.pow(Math.max(0,Math.sin(phase*1.22)),4):0;
  const mix=(u,v)=>u+(v-u)*sleep;
  const hx=mix(a+6*Math.sin(q*.67)*(1-glance)+reach*25,-side*18),hy=mix(b+(5*Math.sin(q)+2*Math.sin(q*2.2))*(1-glance)+10*glance,-25+side*8);
  const ex=side*(45+3*Math.sin(q*.67)*(1-sleep)+6*sleep),ey=mix(38+Math.sin(q)*3,-13+side*6);
  sleeve(c,model,side,23-lean*.8,ex,ey,hx,hy);
  hand(c,hx,hy,mix(-side*.28+.15*Math.sin(q),-side*1.34),side,phase+side*.7,side===1&&[1,3,5,6].includes(i)&&sleep<.4,(1-glance)*(1-sleep))
 }
 head(c,photo,model,Math.sin(phase*1.7)*1.8+sleep*4,breath*.6-lean,.075*Math.sin(phase*2)+sleep*.58+glance*(i%2?.36:-.36));
 c.restore()
}

// The right-hand passage is level with the aisle between the two east desks.
const officeWidth=1536,kitchenWidth=484;
const exits=[
 [[775,277],[1007,310],[1064,377],[1088,592]],
 [[240,570],[413,596],[507,683],[655,713],[954,718],[1084,621]],
 [[262,873],[410,896],[459,714],[620,708],[963,712],[1084,621]],
 [[1276,565],[1209,617]],
 [[277,289],[446,323],[467,582],[529,680],[649,710],[967,709],[1087,621]],
 [[1266,872],[1123,884],[1107,629]],
 [[949,930],[1091,918],[1102,654]],
 [[1260,290],[1097,329],[1076,518],[1105,617]]
];
const restY=[318,423,528,633,738,843];
const kitchenSeats=restY.length*2;
// World coordinates stay anchored to the main office. Extra desks extend west.
const wingColumn=480,wingRows=[177,688,407,918];
function wingDesk(slot){
 return {x:-wingColumn*(Math.floor(slot/wingRows.length)+.5),y:wingRows[slot%wingRows.length]}
}
function wingLayout(notes,previous=new Map()){
 const members=notes.flatMap((group,i)=>{
  const shared=group.filter(n=>!n.generic).length>1;
  return group.flatMap((n,j)=>shared||n.generic?[{i,j,id:n.id}]:[])
 });
 const free=new Set(members.map((_,j)=>j)),layout=new Map();
 for(const member of members){
  const old=previous.get(member.id);
  if(old?.i===member.i&&free.delete(old.slot))layout.set(member.id,{...member,slot:old.slot,...wingDesk(old.slot)})
 }
 for(const member of members){
  if(layout.has(member.id))continue;
  const slot=free.values().next().value;free.delete(slot);
  layout.set(member.id,{...member,slot,...wingDesk(slot)})
 }
 return layout
}
function wingWidth(layout,walkers=[]){
 let columns=Math.ceil(layout.size/wingRows.length);
 for(const p of walkers)if(p.x<0)columns=Math.max(columns,Math.ceil(-p.x/wingColumn));
 return columns*wingColumn
}
function wingAisle({x,y}){
 const aisle=-wingColumn*Math.floor(-x/wingColumn)-46;
 return [[aisle,y],[aisle,532],[-46,532],[-34,618],[0,618]]
}
function toWestDoor({x,y}){
 if(x<0)return wingAisle({x,y});
 const path=[];
 if(x>1510)return [[1080,618],[1000,714],[468,714],[436,618],[0,618]];
 if(y<340)path.push([x,313],[465,313]);
 else if(y>735)path.push([x,907],[x>768?1110:423,907],[x>768?1100:430,716],[473,716]);
 else if(x>540){
  const aisle=y<510?310:712;
  path.push([x,aisle],[465,aisle])
 }
 else if(x<405)path.push([x,618]);
 path.push([435,618],[0,618]);
 return path
}
function wingWalk(from,to){
 const start=[from.x,from.y],end=[to.x,to.y];
 if(from.x>=0&&to.x>=0){
  const path=[start,...toWestDoor(from)],back=[end,...toWestDoor(to)];
  // A group dissolved before the walker reached the door. Turn around
  // at the nearest common aisle instead of going all the way to the door.
  while(path.length>1&&back.length>1&&path.at(-2).every((v,j)=>v===back.at(-2)[j])){
   path.pop();back.pop()
  }
  return walkPath([...path,...back.reverse().slice(1)])
 }
 if(from.x<0&&to.x<0){
  const a=wingAisle(from),b=wingAisle(to);
  return walkPath([start,a[0],a[1],b[1],b[0],end])
 }
 return walkPath([start,...toWestDoor(from),...toWestDoor(to).reverse(),end])
}
function walkingPose(route,u){
 const d=route.total*(.7*u+.3*ease(u)),[x,y]=pathPoint(route,d);
 const a=pathPoint(route,Math.max(0,d-18)),b=pathPoint(route,d+18);
 return {x,y,w:1,s:0,leg:Math.sin(d/48*Math.PI),angle:Math.atan2(b[0]-a[0],a[1]-b[1])*180/Math.PI,u,walking:true}
}
function roomWidth(trips){
 const last=trips.reduce((max,a,j)=>Math.max(max,a.slot??j),-1);
 return officeWidth+kitchenWidth*Math.ceil((last+1)/kitchenSeats)
}
function kitchenRoute(i,slot,origin){
 const offset=kitchenWidth*Math.floor(slot/kitchenSeats);
 const left=slot%2===0,y=restY[Math.floor(slot%kitchenSeats/2)],x=offset+(left?1654:1900);
 const desk=people[i].slice(0,2);
 const standing=origin&&(origin.x!==desk[0]||origin.y!==desk[1]);
 const path=[standing?[origin.x,origin.y]:desk];
 // Leave the meeting table by its nearest aisle, without flashing back
 // to an empty workstation. Coworkers start from their own desk positions.
 if(standing&&origin.x<0){
  path.push(...wingAisle(origin),[435,618],[490,710],[995,710],[1090,618])
 }else if(standing&&origin.x>520&&origin.x<1020&&origin.y>300&&origin.y<700){
  const aisle=origin.y<510?310:710;
  path.push([origin.x,aisle],[1008,aisle],[1090,618])
 }else path.push(...exits[i]);
 path.push([1400,618],[1536,618],[1596,618]);
 if(offset||!left){
  const aisle=offset+(left?1596:1956);
  path.push([1596,934],[aisle,934],[aisle,y])
 }
 else path.push([1596,y]);
 path.push([x,y]);
 const route=walkPath(path),duration=.55+route.total/850;
 return {...route,duration,left,standing,end:duration+.55}
}
function walkPath(path){
 const lengths=path.map(([px,py],k)=>k?Math.hypot(px-path[k-1][0],py-path[k-1][1]):0);
 return {path,lengths,total:lengths.reduce((sum,n)=>sum+n,0)}
}
function pathPoint({path,lengths},at){
 for(let j=1;j<path.length;j++){
  if(lengths[j]&&at<=lengths[j])return path[j].map((v,a)=>path[j-1][a]+(v-path[j-1][a])*at/lengths[j]);
  at-=lengths[j]
 }
 return path.at(-1)
}
function leavePose(i,elapsed,slot,returning=false,route=kitchenRoute(i,slot)){
 const {total,duration,left}=route;
 const u=clamp(elapsed/duration),d=total*(u*.72+.28*ease(u));
 const [px,py]=pathPoint(route,d),a=pathPoint(route,Math.max(0,d-21)),b=pathPoint(route,d+21);
 const face=ease(clamp((u-.92)/.08)),sit=ease(clamp((elapsed-duration)/.55));
 let angle=Math.atan2(b[0]-a[0],a[1]-b[1])*180/Math.PI;
 if(returning)angle=(angle+360)%360-180;
 angle+=(((left?90:-90)-angle+540)%360-180)*face;
 return {x:px+(left?1:-1)*sit*18,y:py,u,w:route.standing?1:ease(clamp(d/58)),leg:Math.sin(d/48*Math.PI)*(1-face),s:sit,angle,phone:face}
}
// The double doors are south of the planter between the two low desks.
// Approach along the narrow strip behind the desks, then cross the threshold.
const exitSpeed=510;
function exitRoute({x,y,i,slot,posture={}}){
 const path=[[x,y]],left=x<768;
 if(x<0){
  path.push(...wingAisle({x,y}),[424,618],[421,732],[414,911],[444,950])
 }else if(x>1536){
  const offset=kitchenWidth*Math.floor(slot/kitchenSeats);
  const aisle=offset+(slot%2?1956:1596);
  if(y>=925)path.push([1596,934]);
  else if(x>1610){
   path.push([aisle,y]);
   if(aisle>1596)path.push([aisle,934],[1596,934])
  }
  if(x>=1596)path.push([1596,618]);
  path.push([1120,618])
 }else if(y<310){
  path.push([x,315],[left?468:1068,315])
 }else if(y<690){
  if(x<406||x>1130)path.push([x,610],[left?450:1090,618]);
  else path.push([left?470:1068,y])
 }else if(y>740&&(x<400||x>1140)){
  path.push([x,895])
 }
 if(x>=0){
  if(y<740||x>1536)path.push([left?421:1115,732]);
  if(x<445||x>1090||y<740)path.push([left?414:1122,911],[left?444:1092,950]);
  else path.push([x,950])
 }
 path.push([left?738:798,950],[768,966],[768,1090]);
 const route=walkPath(path);
 const desk=x===people[i][0]&&y===people[i][1];
 const rise=desk||posture.s>.1 ? .48 : .12;
 return {...route,desk,posture,rise,end:rise+route.total/exitSpeed}
}
function exitPose(route,elapsed){
 const {posture,rise,desk}=route;
 const stand=ease(clamp(elapsed/rise));
 // Take a small first step away from the chair before reaching walking speed.
 const d=elapsed<rise?18*stand:18+(route.total-18)*clamp((elapsed-rise)/(route.end-rise));
 const [x,y]=pathPoint(route,d),a=pathPoint(route,Math.max(0,d-28)),b=pathPoint(route,d+28);
 const heading=Math.atan2(b[0]-a[0],a[1]-b[1])*180/Math.PI;
 const angle=heading+(((posture.angle||0)-heading+540)%360-180)*(1-stand);
 return {x,y,angle,w:desk?stand:1,s:(posture.s||0)*(1-stand),phone:(posture.phone||0)*(1-stand),
         leg:Math.sin(d/48*Math.PI),u:d/route.total,j:posture.j}
}
function slidingDoors(c,bg,open){
 // Slide the original glass panels into the wall pockets.
 c.save();c.beginPath();c.rect(674,963,188,61);c.clip();
 c.drawImage(bg,463,483,68,64,674,963,188,61);
 const light=c.createLinearGradient(0,963,0,1024);
 light.addColorStop(0,'#ffdea800');light.addColorStop(1,'#ffedc7ee');
 c.fillStyle=light;c.fillRect(674,963,188,61);
 for(const side of [-1,1]){
  const x=side<0?674:768;
  c.drawImage(bg,x,963,94,61,x+side*94*open,963,94,61)
 }
 c.restore()
}
function cup(c,x,y){
 c.save();c.shadowColor='#220e0880';c.shadowBlur=6;c.shadowOffsetY=3;
 rect(c,x+8,y-5,12,10,5,'#ece2c9');orb(c,x,y,15,'#fff2d6');c.shadowColor='transparent';
 orb(c,x,y,12,'#974d21');orb(c,x,y,10,'#482718');orb(c,x-6,y-5,2,'#d7b378');c.restore()
}
// Both extensions use the same floorboards, three window panes and baseboard.
function sideRoom(c,bg,x,width){
 for(let row=0;row<23;row++)c.drawImage(bg,147,297+row%2,260,43,x,31+row*42,width,42);
 // Brass and oak skirting brings the same finish into the annexes.
 for(const left of [x+22,x+width-29]){
  rect(c,left,45,7,945,2,'#432f23aa');rect(c,left+2,45,2,945,1,'#e6b987a8')
 }
 c.drawImage(bg,601,0,324,65,x,0,width,65);
 c.drawImage(bg,481,978,184,46,x,978,width,46)
}
function threshold(c,bg,x,y,w){
 c.save();c.shadowColor='#210f0e78';c.shadowBlur=9;c.shadowOffsetY=6;
 c.drawImage(bg,450,416,71,77,x,y,w,78);c.shadowColor='transparent';
 for(const top of [y-4,y+73]){
  rect(c,x,top,w,9,3,'#493122','#dfb974');
  rect(c,x+w/2-20,top-3,40,12,3,gradient(c,'#d7b379',x+w/2-28,0,x+w/2+28,0),'#f4d395')
 }
 c.restore()
}
// Inlaid brass and midnight wool around the round table. Stay outside
// the four chairs and inside the perspective ellipse in the illustration.
function carpet(c){
 c.save();c.translate(767,518);c.scale(1,.92);
 c.beginPath();c.arc(0,0,212,0,Math.PI*2);c.strokeStyle='#242632ef';c.lineWidth=19;c.stroke();
 for(const r of [202,219]){
  c.beginPath();c.arc(0,0,r,0,Math.PI*2);c.strokeStyle='#e7bb78';c.lineWidth=2;c.stroke()
 }
 c.beginPath();
 for(let i=0;i<64;i++){
  const a=i*Math.PI/32,x=Math.cos(a),y=Math.sin(a);
  const end=i%4?211:216;
  c.moveTo(x*205,y*205);c.lineTo(x*end,y*end)
 }
 c.strokeStyle='#e6c59199';c.lineWidth=2.3;c.stroke();
 for(const side of [-1,1]){
  orb(c,side*211,0,6,'#ebc281');orb(c,0,side*211,6,'#ebc281')
 }
 c.restore()
}
const kitchenChairs=[115,367];
function kitchenChair(c,bg,x,y){
 // Turn the meeting chair towards the table, keeping the cushion at the back.
 c.save();c.translate(x,y);c.scale(x<241 ? .79 : -.79,.79);c.rotate(-Math.PI/4);
 c.beginPath();c.moveTo(-50,-20);
 c.quadraticCurveTo(-31,-49,2,-64);c.quadraticCurveTo(19,-71,34,-53);
 c.quadraticCurveTo(61,-27,57,12);c.quadraticCurveTo(56,24,7,60);
 c.quadraticCurveTo(-5,70,-42,33);c.quadraticCurveTo(-58,5,-50,-20);c.clip();
 c.drawImage(bg,604,330,120,140,-58,-70,120,140);c.restore()
}
const kitchenLamps=[[394,122],[241,820]];
function kitchen(c,bg,t,offset,width){
 const w=kitchenWidth;
 c.save();c.translate(offset,0);
 sideRoom(c,bg,0,w);
 if(offset+w===width)c.drawImage(bg,1495,150,41,678,w-27,50,27,928);
 c.save();c.shadowBlur=14;c.shadowOffsetY=9;c.shadowColor='#1b1209ac';
 rect(c,56,258,365,651,58,'#343543','#cda271');
 c.save();c.beginPath();c.roundRect(58,260,361,647,56);c.clip();c.shadowColor='transparent';
 c.globalAlpha=.44;
 for(let y=260;y<907;y+=36)c.drawImage(bg,730,624,76,28,58,y,361,36);
 c.restore();
 rect(c,55,90,374,130,16,'#5d402c','#c09065');
 rect(c,55,77,374,122,16,'#b68964','#ebc489');
 rect(c,144,295,194,587,55,'#432d21','#d4a675');
 rect(c,144,284,194,587,55,'#d7c3ab','#fff2d9');
 c.restore();
 c.save();c.beginPath();c.roundRect(145,285,192,585,54);c.roundRect(56,78,372,120,15);c.clip();c.globalAlpha=.55;
 for(let y=78;y<870;y+=37)c.drawImage(bg,151,304,230,31,55,y,374,37);
 c.restore();
 // Linen runner, brass coasters and the same porcelain as the kettle bar.
 rect(c,206,287,70,583,23,'#272835c4','#daa96b');
 for(const y of [337,433,714]){
  orb(c,242,y,22,'#1c201fa0');orb(c,241,y-2,21,'#b89563');orb(c,241,y-2,19,'#664328');
  cup(c,241,y-3)
 }
 for(const y of restY)for(const x of kitchenChairs)kitchenChair(c,bg,x,y);
 for(const [x,y] of kitchenLamps){
  c.save();c.beginPath();c.arc(x,y,18,0,2*Math.PI);c.roundRect(x-9,y+13,25,23,11);c.clip();
  c.drawImage(bg,310,667,40,58,x-20,y-20,40,58);c.restore()
 }
 for(const x of [268,310,352])cup(c,x,145);
 // Warm copper kettle, lid, spout and steam.
 c.save();c.translate(178,140);c.shadowBlur=8;c.shadowOffsetY=6;c.shadowColor='#35180890';
 rect(c,-58,-47,122,95,16,'#302d2c','#77614f');c.shadowColor='transparent';
 orb(c,0,0,42,'#171614');orb(c,49,32,4,'#ffb352');
 const copper=c.createRadialGradient(-15,-21,1,-7,-6,48);
 copper.addColorStop(0,'#fff6ca');copper.addColorStop(.24,'#edb974');copper.addColorStop(.64,'#ac6335');
 copper.addColorStop(.88,'#582e20');copper.addColorStop(1,'#da9a56');
 c.beginPath();c.moveTo(20,1);c.lineTo(65,-40);c.lineTo(70,-33);c.lineTo(40,18);c.fillStyle=copper;c.fill();
 orb(c,0,0,38,copper);orb(c,0,0,25,'#4c2b21');orb(c,0,0,23,copper);orb(c,0,0,9,gradient(c,'#624c40',-6,-6,6,6));
 c.beginPath();c.arc(-27,0,25,Math.PI*.52,Math.PI*1.48);c.lineWidth=10;c.strokeStyle='#211c1b';c.stroke();
 for(let j=0;j<3;j++){
  const u=(t*.46+j/3)%1;
  c.beginPath();c.moveTo(67,-40-u*38);
  c.bezierCurveTo(85,-55-u*38,50,-61-u*38,72,-72-u*38);
  c.lineCap='round';c.lineWidth=4+u*5;c.strokeStyle='rgba(255,255,255,'+.78*Math.sin(u*Math.PI)+')';c.stroke()
 }
 c.restore();
 // Tray and pot from the meeting table. The crowns move in swayPlants.
 c.drawImage(bg,736,494,88,53,201,583,76,46);
 c.drawImage(bg,746,511,28,24,80,147,24,21);
 c.restore();
 if(offset!==officeWidth)return;
 threshold(c,bg,1454,579,121)
}
function phoneUser(c,photo,i,p,t,model){
 const f=t+i*1.15+p.y*.017;
 const sideCup=Math.sign(p.angle),cycle=(f%9);
 const lift=t?p.s*ease(clamp((1.25-Math.abs(cycle-4))/.85)):0;
 const grab=t?p.s*ease(clamp((1.75-Math.abs(cycle-4))/.5)):0;
 const tap=Math.sin(f*3.3)*(1-grab),swipe=Math.max(0,Math.sin(f*1.9))*(1-grab);
 const cx=sideCup*(37-23*lift),cy=-74+35*lift;
 c.save();c.translate(p.x,p.y);c.rotate(p.angle*Math.PI/180);c.scale(1-.12*p.s,1-.12*p.s);
 c.shadowBlur=13;c.shadowOffsetY=6;c.shadowColor='#0009';
 for(const side of [-1,1])rect(c,side*18-11,13,22,32,11,'#211c1c');
 c.shadowColor='transparent';
 jacket(c,i,0,model);
 for(const side of [-1,1]){
  const taking=side===sideCup?grab:0;
  const hx=side*17+(cx+side*14-side*17)*taking,hy=-49+tap+(cy+49)*taking;
  sleeve(c,model,side,12,side*40,-10,hx,hy);
  hand(c,hx,hy,-side*(.3+taking),side,0)
 }
 c.save();c.translate(-sideCup*21*grab,-59+tap+5*p.s);c.rotate(.06*tap-sideCup*.2*grab);
 rect(c,-14,-23,28,47,5,'#161521','#e4cfa8');
 c.shadowColor='#76dfff';c.shadowBlur=12;
 rect(c,-11,-19,22,39,3,'#9bdeff');c.shadowBlur=0;
 c.save();c.beginPath();c.rect(-11,-17,22,34);c.clip();
 for(let y=-15;y<45;y+=12){
  rect(c,-9,y-swipe*12,18,9,2,y%3?'#fff':'#3077ad');
  rect(c,-7,y+3-swipe*12,10,2,1,'#d5ecff')
 }
 c.restore();segment(c,-sideCup*14,14,-sideCup*5,8-13*swipe,7,'#efb581');c.restore();
 if(p.s>0){
  c.save();c.translate(cx,cy);c.scale(sideCup*p.s,p.s);cup(c,0,0);c.restore()
 }
 head(c,photo,model,1+sideCup*4*lift,-9+tap-3*lift,-.18+.08*tap+sideCup*.35*lift);c.restore()
}

// Curved, directed paths use the sender's colour. Reciprocal paths bend to opposite sides.
function transfer(c,p,q,edge,t,small,blocks,west=0,east=officeWidth){
 const dx=q.x-p.x,dy=q.y-p.y,d=Math.hypot(dx,dy),col=palette[edge.a];
 if(d<35)return;
 function path(bend){
  const midX=(p.x+q.x)/2-dy/d*bend,midY=(p.y+q.y)/2+dx/d*bend;
  const pad=Math.min(.32,(d<245?40:65)/Math.hypot(d,2*bend));
  return u=>{
   const f=pad+u*(1-pad*2),g=1-f;
   return {x:g*g*p.x+2*f*g*midX+f*f*q.x,y:g*g*p.y+2*f*g*midY+f*f*q.y}
  }
 }
 let curve,score=Infinity;
 for(const bend of [...(edge.a===edge.b?[...(d>145?[289,-289]:[85,-85]),165,-165]:[]),Math.min(d*.24,104),Math.min(d*.49,240),-Math.min(d*.31,200),-Math.min(d*.68,440),Math.min(d*.68,440),0]){
  const trial=path(bend);
  let cost=0;
  for(let k=0;k<=16;k++){
   const {x,y}=trial(k/16);
   if(x<12-west||x>east-12||y<14||y>1010)cost+=10;
   for(const [a,b,w,h] of blocks)if(Math.abs(a-x)<w/2+8&&Math.abs(b-y)<h/2+8)cost+=k===16?50:1
  }
  if(cost<score){curve=trial;score=cost}
  if(!cost)break
 }
 c.save();c.lineJoin='round';c.lineCap='round';
 function stroke(start,end,width,color){
  c.beginPath();
  for(let j=0;j<=32;j++){
   const v=curve(start+(end-start)*j/32);
   if(j)c.lineTo(v.x,v.y);else c.moveTo(v.x,v.y)
  }
  c.lineWidth=width;c.strokeStyle=color;c.stroke()
 }
 function pointer(u,size,color){
  const v=curve(u),prev=curve(u-.01);
  c.save();c.translate(v.x,v.y);c.rotate(Math.atan2(v.y-prev.y,v.x-prev.x));
  c.beginPath();c.moveTo(size*.5,0);c.lineTo(-size*.62,-size*.57);c.lineTo(-size*.36,0);c.lineTo(-size*.62,size*.57);c.closePath();
  c.lineWidth=small?5:3.5;c.strokeStyle=graphite;c.stroke();c.fillStyle=color;c.fill();c.restore()
 }
 const phase=(t*.49+edge.a*.23+edge.b*.13)%1,w=small?10:5;
 stroke(0,1,w+5,'#0e0e12e6');stroke(0,1,w,col);
 const from=curve(0);
 orb(c,from.x,from.y,w+5,graphite);orb(c,from.x,from.y,w+2,col);orb(c,from.x,from.y,w*.58,graphite);
 if(t&&phase<.83){
  const u=phase/.83,dot=curve(u),prev=curve(u-.01);
  const size=Math.min(small?26:19,d*.09)*clamp(Math.min(u,1-u)*7);
  for(let j=1;j<=3;j++){
   const v=u-j*size/d;
   if(v<0)break;
   const trail=curve(v);
   orb(c,trail.x,trail.y,size*(.27-.05*j),'#fffefa')
  }
  c.save();c.translate(dot.x,dot.y);c.rotate(Math.atan2(dot.y-prev.y,dot.x-prev.x));
  c.beginPath();c.moveTo(size,0);c.lineTo(-size,-size*.8);c.lineTo(-size*.55,0);c.lineTo(-size,size*.8);c.closePath();
  c.lineWidth=3;c.strokeStyle=graphite;c.stroke();c.fillStyle='#fffefa';c.fill();
  c.beginPath();c.moveTo(size,0);c.lineTo(-size*.55,0);c.lineTo(-size,size*.8);
  c.fillStyle=col;c.fill();c.restore()
 }else if(t){
  const end=curve(1),u=(phase-.83)/.17;
  c.save();c.globalAlpha=1-u;c.strokeStyle='#fffefa';c.lineWidth=w*.7;
  c.beginPath();c.arc(end.x,end.y,(w+4)*(1+2*u),0,Math.PI*2);c.stroke();c.restore()
 }
 pointer(1,small?37:25,col);c.restore()
 return Array.from({length:33},(_,i)=>curve(i/32))
}

function balloon(c,i,p,style,small,role,count,t,placed,number){
 const n=p.n,z=n.waiting;
 const origin=n.previous?(n.en?'latest':'последнее'):n.origin?.toLowerCase();
 const suffix=number?' №'+number+' / '+count:count>1?' ×'+count:'';
 const detail=suffix+(n.nickname?' · '+n.nickname:'')+(origin?' · '+origin:'');
 const bottom=p.y-(p.w?41:46)-(z?28:0);
 const high=i===0&&bottom<145&&!z;
 const head=small?(high?27:30):25,margin=small?14:12,top=small?(high?37:42):34;
 // Use the gap between the two neighbouring desks for a third line of
 // context above the owner. Never expand into an occupied caption.
 let limit=small?422:374;
 if(high){
  let room=small?540:460;
  for(const [x,y,w,h] of placed){
   if(y-h/2<bottom)room=Math.min(room,2*(Math.abs(x-p.x)-8-margin)-w)
  }
  limit=Math.max(limit,room)
 }
 const words=n.text.split(/\s+/);
 const width=s=>c.measureText(s).width;
 // Show the entire condition whenever there is room. At the top desks
 // allow less height so a long goal won't cover the agent's head.
 let font=small?31:24,lines,line;
 for(;;font--){
  setFont(c,font,false);
  lines=[''];line=font+(high?2:4);
  const maxLines=Math.max(2,Math.min(p.x<0?(small?2:3):5,Math.floor((bottom-top-(high?15:30))/line)));
  let clipped=false;
  for(const word of words){
   const last=lines.length-1,trial=(lines[last]+' '+word).trim();
   if(width(trial)<=limit)lines[last]=trial;
   else if(!lines[last]||lines.length===maxLines){
    let text=trial;
    while(text.length&&width(text+'…')>limit)text=text.slice(0,-1);
    lines[last]=text.trimEnd()+'…';clipped=true;break
   }else lines.push(word)
  }
  if(!clipped||font<=(small?23:18))break
 }
 if(width(lines.at(-1))>limit){
  let text=lines.pop();
  while(text.length&&width(text+'…')>limit)text=text.slice(0,-1);
  lines.push(text+'…')
 }
 const bodyWidth=Math.max(...lines.map(width));
 setFont(c,head);
 const zz=small?96:74;
 const title=(role===tags[i]?role:fitRole(c,role,Math.max(160,limit-26-(z?zz:0)-width(detail))))+detail;
 const w=Math.ceil(Math.max(bodyWidth,Math.min(limit,width(title)+(z?zz:0)))+2*margin+6);
 const h=top+line*lines.length+(high?10:small?13:12);
 // Bottom-row captions would otherwise cover the people in the top chairs.
 const screenTop=p.annex?p.y-108:monitors[i][0][1];
 const atDesk=p.annex||!p.w;
 // Keep the wide central caption between the two outer desks. In the
 // wing, leave room for the person immediately above the next monitor.
 const below=p.s>.5&&p.y>510||atDesk&&!p.annex&&i!==0&&h>screenTop+10;
 // Leave a clear band between headers at the table and those at side desks.
 const center=p.x+(p.x<770?-1:1)*p.s*w*.25;
 const desired=below?p.y+54:Math.max(7,p.annex?p.y-174:0,atDesk?screenTop-h-13:bottom-h-9-24*p.s);
 const [x,cap]=p.x<0?[p.x,desired]:placePlate(center,desired,w,h,placed);
 const left=x-w/2,base=cap+h,tip=Math.max(left+24,Math.min(left+w-24,p.x));
 c.save();
 plate(c,style,i,left,cap,w,h,small);
 const anchor=below?cap:base,dir=below?-1:1;
 c.beginPath();c.moveTo(tip-11,anchor-3*dir);c.lineTo(tip,anchor+10*dir);
 c.lineTo(tip+11,anchor-3*dir);c.fillStyle=style.paper;c.fill();
 const inset=left+margin+4;
 c.textBaseline='middle';c.textAlign='left';c.fillStyle=style.ink;
 c.fillText(title,inset,cap+top/2+4,w-2*margin-(z?zz:0));
 if(z){
  setFont(c,small?29:21);
  c.fillStyle=style.wait;c.fillText('Zzzz…',left+w-margin-zz+6,cap+top/2+4+Math.sin(t*3)*2)
 }
 c.fillStyle=z?style.wait:style.body;setFont(c,font,false);
 lines.forEach((s,j)=>c.fillText(s,inset,cap+top+line*(j+.5)+1));
 c.restore();return [x,cap+h/2,w,h]
}

function workroom(c,bg,west,layout){
 c.save();
 for(let x=-west;x<0;x+=wingColumn)sideRoom(c,bg,x,wingColumn);
 c.drawImage(bg,0,150,56,678,-west,50,28,928);
 threshold(c,bg,-63,579,143);
 for(const {x,y} of layout.values()){
  c.save();c.translate(x,y);
  c.shadowBlur=11;c.shadowOffsetY=7;c.shadowColor='#2213098a';
  rect(c,-168,-122,336,208,38,'#383945','#c3a16b');
  c.shadowColor='transparent';
  rect(c,-160,-115,320,194,30,'#242530','#826f52');
  c.beginPath();c.roundRect(-152,-109,304,179,25);c.clip();
  c.drawImage(bg,96,652,292,222,-158,-120,316,194);
  c.scale(.83,.74);deskChair(c,48);
  c.restore()
 }
 c.restore()
}
function coworker(c,photo,i,p,t,model){
 const {x,y,angle,size,n}=p,phase=t*2.3+model.face*1.8,tilt=Math.sin(phase),sleep=n.waiting;
 const reach=sleep?0:Math.max(0,Math.sin(phase*.61))**3;
 c.save();c.translate(x,y);c.rotate(angle);c.scale(size,size);
 c.shadowBlur=13;c.shadowOffsetY=7;c.shadowColor='#190b06a6';
 for(const side of [-1,1])rect(c,side*16-10,23,20,34,10,'#251e1d');
 c.shadowColor='transparent';c.translate(fidget(n,t)+3*reach,-4*reach);jacket(c,i,sleep?20:tilt,model);
 for(const side of [-1,1]){
  const point=side===1?reach*18:0;
  const hx=side*(sleep?4:29)-point*.43,hy=-34-point+tilt;
  sleeve(c,model,side,sleep?-5:11,side*41,-5,hx,hy);
  hand(c,hx,hy,-side*(sleep?1.4:.22),side,phase*.45,false,sleep?0:1)
 }
 head(c,photo,model,2*tilt,(sleep?-32:-14)+tilt*2,.09*tilt+(sleep?.45:.2*reach));c.restore()
}
function marker(c,x,y,i,num,r){
 orb(c,x,y,r+2,'#221f20');orb(c,x,y,r,palette[i]);
 setFont(c,r*1.33);c.textAlign='center';c.textBaseline='middle';c.fillStyle='#171416';c.fillText(String(num),x,y+1,r*1.7)
}
// Desks can be closer together than the combined width of their
// nameplates. Keep each plate near its desk, clear of earlier plates and
// heads. Try the original row first, then the edges of occupied rows.
function placePlate(cx,top,w,h,obstacles){
 const min=8+w/2,max=officeWidth-min;
 const preferred=Math.min(max,Math.max(min,cx));
 let best,score=Infinity;
 function row(y){
  if(y<6||y+h>1018||Math.abs(y-top)>=score)return;
  const blocked=obstacles.filter(([,b,,height])=>Math.abs(y+h/2-b)<(h+height)/2+6);
  function tryX(x){
   const cost=Math.abs(x-preferred)+Math.abs(y-top);
   if(x<min||x>max||cost>=score)return;
   if(blocked.some(([a,,width])=>Math.abs(x-a)<(w+width)/2+8))return;
   best=[x,y];score=cost
  }
  tryX(preferred);
  if(!score)return;
  for(const [x,,width] of blocked){
   const gap=(w+width)/2+8;
   tryX(x-gap);tryX(x+gap)
  }
 }
 row(top);
 if(score)for(const [,y,,height] of obstacles){
  row(y-height/2-6-h);row(y+height/2+6)
 }
 return best||[preferred,top]
}

// On a small overview show names instead of shrinking task text to a few
// pixels. Each visible name has its own hit box.
// Expand restores the full captions without changing the underlying notes.
function namePlate(c,i,p,total,scale,role,obstacles,style){
 const {n,hit}=p,name=(n.nickname||role)+(n.waiting?' Zzzz…':'');
 // Stacked west desks leave about 125px between the previous shoulder
 // patch and the next head. Fit the custom role and name into that gap.
 const hasRole=role!==tags[i]&&role!=='Product owner'&&n.nickname;
 const size=Math.min(p.annex&&hasRole?57:76,Math.round(12/scale)),line=size+14;
 c.save();setFont(c,size);
 const numbered=total>1,pad=numbered?size+22:25;
 const header=hasRole?Math.round(size*.8)+6:0;
 const nameWidth=Math.ceil(c.measureText(name).width)+pad+14;
 const roleWidth=header?c.measureText(role).width+24:0;
 const w=Math.min(414,Math.max(nameWidth,roleWidth)),h=line+header;
 const center=p.x+(p.x<770?-1:1)*p.s*w*.42;
 const below=p.s>.5&&p.y>510;
 const topEdge=p.annex?p.y-108:!p.w?monitors[i][0][1]:p.y-52-(n.waiting?26:0);
 const desired=below?p.y+52:Math.max(6,p.annex?p.y-166:0,topEdge-h-5);
 const [x,top]=p.x<0?[p.x,desired]:placePlate(center,desired,w,h,obstacles),left=x-w/2;
 plate(c,style,i,left,top,w,h,true);
 if(header){
  setFont(c,Math.round(size*.8));c.fillStyle=style.body;c.textAlign='center';c.textBaseline='middle';
  c.fillText(fitRole(c,role,w-24),x,top+header/2+2)
 }
 const b=top+header+line/2;
 if(numbered)marker(c,left+pad/2+5,b,i,hit.index+1,size*.42);
 setFont(c,size);c.textAlign='left';c.textBaseline='middle';
 c.fillStyle=n.waiting?style.wait:style.ink;
 c.fillText(name,left+pad,b+1,w-pad-10);
 c.restore();
 return [x,top+h/2,w,h]
}

// Project soft silhouettes into a reusable quarter-resolution shadow map.
// Composite once, below people and labels, so overlapping shadows stay soft.
let shadowLayer;
function castShadows(c,t,sky,dark,{west,east,plants,lights},wing,groups,trips,cat){
 if(!c.canvas?.ownerDocument)return;
 shadowLayer??=c.canvas.ownerDocument.createElement('canvas');
 const width=(west+east)/4;
 if(shadowLayer.width!==width||shadowLayer.height!==256){
  shadowLayer.width=width;shadowLayer.height=256
 }
 const m=shadowLayer.getContext('2d');
 m.clearRect(0,0,width,256);m.save();m.scale(.25,.25);m.translate(west,0);
 const dx=(1-dark)*(.35+.18*Math.sin(t*.018))-.32*dark;
 const length=.54+.42*Math.abs(dx);
 function shade(x,y,w,h,height,angle=0){
  m.save();m.translate(x+dx*height*.65,y+length*height);
  m.rotate(angle);m.scale(w,h);
  const fade=m.createRadialGradient(0,0,.38,0,0,1);
  fade.addColorStop(0,'#201426');fade.addColorStop(.75,'#211629aa');fade.addColorStop(1,'#21162900');
  m.fillStyle=fade;m.fillRect(-1,-1,2,2);m.restore()
 }
 for(const [x,y] of people)shade(x,y+37,164,55,43);
 for(const {x,y} of wing.values())shade(x,y+37,168,50,42);
 for(const [x,y,r] of plants)shade(x,y+r*.64,r*1.2,r*.72,r*(1+.08*Math.sin(t*2+x)));
 for(const [x,y] of lights)shade(x,y+21,21,10,26);
 for(let x=officeWidth;x<east;x+=kitchenWidth){
  shade(x+242,202,208,46,42);
  shade(x+241,576,124,319,45);
  shade(x+178,150,55,36,32);
  for(const y of restY)for(const seat of kitchenChairs)shade(x+seat,y+14,51,39,30)
 }
 shade(768,525,112,85,48);
 for(const group of groups)for(const p of group)shade(p.x,p.y,53,33,44);
 for(const {p} of trips)shade(p.x,p.y,53,33,44);
 shade(cat.x,cat.y,53-13*cat.curl,23+10*cat.curl,19+cat.lift,cat.angle);
 m.restore();
 c.save();c.globalAlpha=.17+.17*sky.sun+.06*dark;
 c.globalCompositeOperation='multiply';
 c.drawImage(shadowLayer,-west,0,west+east,1024);c.restore()
}
const panes=[[136,98],[245,112],[368,94],[519,71],[601,107],[721,94],[827,98],[937,78],[1071,91],[1175,116],[1303,105]];
const lamps=[[389,134],[946,139],[1384,133],[324,400],[1392,402],[330,690],[1379,690],[672,780],[1023,780]];
const foliage=[[78,66,49],[499,77,64],[1052,78,60],[1472,69,48],[82,889,64],[1449,900,64],[765,480,44],
 [168,137,32],[604,143,30],[1340,110,34],[140,399,40],[1208,398,32],[141,691,40],[1206,702,33],[508,778,31]];

// Keep fixtures in world coordinates, even while a walker holds an empty room open.
function roomScenery(west,east,wing){
 const lights=lamps.slice(),plants=foliage.slice(),windows=[302,768,1234];
 for(let x=-west;x<0;x+=wingColumn)windows.push(x+wingColumn/2);
 for(const {x,y} of wing.values()){
  // The west desks reuse the writer's desk, including its lamp and plant.
  lights.push([x+95,y-89]);
  plants.push([x-110,y-86,36,141,691,40])
 }
 for(let x=officeWidth;x<east;x+=kitchenWidth){
  windows.push(x+kitchenWidth/2);
  for(const [lx,ly] of kitchenLamps)lights.push([x+lx,ly]);
  plants.push([x+97,125,36,765,480,44],[x+226,571,38,765,480,44])
 }
 return {west,east,lights,plants,windows}
}

// Five minutes per weather type, including a 30-second crossfade.
function weather(t){
 const duration=300,transition=30,phase=Math.floor(t/duration)%3;
 const front=ease(clamp((t%duration-duration+transition)/transition));
 const rain=phase===0?front:phase===1?1-front:0;
 const snow=phase===0?0:phase===1?front:1-front;
 return {rain,snow,sun:1-rain-snow,wind:.55+rain+.25*Math.sin(t*1.7)}
}
function windowWeather(c,t,{rain,snow},west,east){
 if(!rain&&!snow)return;
 c.save();c.beginPath();
 for(const [x,w] of panes)c.rect(x,0,w,39);
 // Match the source rectangle used by sideRoom.
 function sideWindows(offset,width){
  const scale=width/324;
  c.rect(offset,0,107*scale,39);
  c.rect(offset+120*scale,0,94*scale,39);
  c.rect(offset+226*scale,0,98*scale,39)
 }
 for(let x=-west;x<0;x+=wingColumn)sideWindows(x,wingColumn);
 for(let x=officeWidth;x<east;x+=kitchenWidth)sideWindows(x,kitchenWidth);
 c.clip();
 c.fillStyle=`rgba(44,73,101,${rain*.76})`;c.fillRect(-west,0,west+east,40);
 c.fillStyle=`rgba(153,191,214,${snow*.74})`;c.fillRect(-west,0,west+east,40);
 // World-space indices keep the drops in place when rooms open or close.
 if(rain){
  c.globalAlpha=rain;c.beginPath();
  for(let j=Math.floor((-west-24)/9);j*9<east+24;j++){
   const seed=Math.abs(j),y=(seed*37+t*(164+seed%5*24))%64-12,x=j*9+4*Math.sin(j*71)-y*.36;
   c.moveTo(x,y);c.lineTo(x-5,y+14)
  }
  c.lineWidth=2;c.strokeStyle='#d4efffc9';c.stroke()
 }
 if(snow){
  c.globalAlpha=snow;c.fillStyle='#fff';c.beginPath();
  for(let j=Math.floor((-west-14)/11);j*11<east+14;j++){
   const seed=Math.abs(j),x=j*11+9*Math.sin(t*1.5+j),y=(seed*37+t*(15+seed%5*6))%52-6;
   c.moveTo(x,y);c.arc(x,y,1.7+seed%3,0,2*Math.PI)
  }
  c.fill()
 }
 c.restore();
}
// Outline of the meeting table plant, excluding the pale stone behind it.
const tableLeaves=[[-41,13],[-32,0],[-36,-11],[-20,-12],[-20,-22],[-7,-23],[-3,-37],[6,-30],[20,-35],[19,-22],
 [34,-20],[28,-11],[40,-5],[30,3],[32,19],[15,15],[9,27],[0,26],[-8,40],[-16,32],[-28,35],[-26,18]];
function swayPlants(c,bg,t,{wind},plants){
 // Move the illustrated crowns around the stems, leaving the pots anchored.
 for(const [x,y,r,sx=x,sy=y,sr=r] of plants){
  const sway=wind*(.062*Math.sin(t*2+x*.012)+.026*Math.sin(t*3.3+y));
  c.save();c.translate(x,y+r*.72);c.rotate(sway);
  c.scale(r/sr,r/sr);c.translate(0,-sr*.72);c.beginPath();
  if(x>=officeWidth){
   tableLeaves.forEach(([a,b],j)=>j?c.lineTo(a,b):c.moveTo(a,b))
  }else c.ellipse(0,0,sr,sr*.94,0,0,Math.PI*2);
  c.clip();c.drawImage(bg,sx-sr,sy-sr,2*sr,2*sr,-sr,-sr,2*sr,2*sr);c.restore()
 }
}
// The illustration already has window light. Add only a soft tint near the sill.
function windowLight(c,windows,color,strength){
 c.save();c.globalAlpha=strength;
 for(const x of windows){
  const light=c.createRadialGradient(x,0,0,x,0,345);
  light.addColorStop(0,color+'ff');light.addColorStop(.5,color+'42');light.addColorStop(1,color+'00');
  c.fillStyle=light;c.fillRect(x-345,0,690,345)
 }
 c.restore()
}
function daylight(c,t,{sun,rain,snow},dark,{west,east,lights,windows},lightTheme){
 c.save();
 const cloud=(1+Math.sin(t*.12))/2,open=1-dark;
 // Cool timber and stone in the shade. The switch is always driven by
 // the scene, never by the selected interface theme.
 c.globalAlpha=open;
 const shade=c.createLinearGradient(0,39,0,1024);
 shade.addColorStop(0,lightTheme?'#ffe6c70c':'#17162628');
 shade.addColorStop(.57,lightTheme?'#8042130d':'#18172545');
 shade.addColorStop(1,lightTheme?'#42201630':'#10101e74');
 c.fillStyle=shade;c.fillRect(-west,39,west+east,985);
 if(rain||snow){
  c.globalAlpha=open*(rain*.26+snow*.14);
  c.fillStyle='#21385e';c.fillRect(-west,39,west+east,985)
 }
 c.globalCompositeOperation='screen';
 if(sun){
  const sunlight=open*sun*(1-.28*cloud);
  windowLight(c,windows,lightTheme?'#ffeac3':'#e1e6ff',sunlight*.35);
  // Long bands of window light move with the same sun as the shadows.
  const shift=(.35+.18*Math.sin(t*.018))*590;
  const rays=c.createLinearGradient(0,40,0,630);
  rays.addColorStop(0,'#def4ff');rays.addColorStop(.5,'#c7e5fa5d');rays.addColorStop(1,'#b8e3f500');
  c.globalAlpha=sunlight*.145;c.fillStyle=rays;c.beginPath();
  for(const x of windows)for(const offset of [-170,-53,64]){
   const left=x+offset;
   c.moveTo(left,44);c.lineTo(left+100,44);c.lineTo(left+shift+100,630);c.lineTo(left+shift,630);c.closePath()
  }
  c.fill()
 }
 c.globalAlpha=open*(lightTheme ? .40 : .68);
 for(const [x,y] of lights){
  const glow=c.createRadialGradient(x,y,9,x,y,114);
  glow.addColorStop(0,'#ffe7a4');glow.addColorStop(.4,'#ffb65086');glow.addColorStop(1,'#ff983600');
  c.fillStyle=glow;c.fillRect(x-114,y-114,228,228)
 }
 c.restore()
}

// One light switch for the whole floor. Labels are drawn after this pass.
function night(c,level,weather,{west,east,lights,windows}){
 c.save();c.globalAlpha=level;
 c.globalCompositeOperation='multiply';
 const shade=c.createLinearGradient(0,0,0,1024);
 shade.addColorStop(0,'#818da6');shade.addColorStop(.10,'#424865');
 shade.addColorStop(.47,'#30354f');shade.addColorStop(1,'#1c2035');
 c.fillStyle=shade;c.fillRect(-west,0,west+east,1024);
 // The lamp bulbs are baked into the original illustration.
 for(const [x,y] of lights){
  const bulb=c.createRadialGradient(x,y,10,x,y,49);
  bulb.addColorStop(0,'#393742');bulb.addColorStop(.53,'#797985');bulb.addColorStop(1,'#fff');
  c.fillStyle=bulb;c.fillRect(x-50,y-50,100,100)
 }
 c.save();c.translate(-west,0);c.scale((west+east)/officeWidth,1);
 const edge=c.createRadialGradient(765,412,284,765,412,870);
 edge.addColorStop(0,'#fff');edge.addColorStop(1,'#63607c');
 c.fillStyle=edge;c.fillRect(0,0,officeWidth,1024);c.restore();
 c.globalCompositeOperation='screen';
 windowLight(c,windows,'#c0e8ff',level*(.13-.05*weather.rain-.02*weather.snow));
 c.restore()
}

// A rounded circuit in the aisles, with a short stop on each side.
function catPose(t,sleep=0,returning=false){
 const u=t%9,step=clamp(u/7);
 const progress=Math.floor(t/9)+step-Math.sin(2*Math.PI*step)/(2*Math.PI);
 const a=progress*Math.PI/2,s=Math.sin(a),k=Math.cos(a);
 const stride=Math.sin(step*Math.PI)**2;
 const x=768+312*k*(1+.38*s*s),y=510+201*s*(1+.38*k*k);
 const heading=Math.atan2(201*k*(1.38-1.14*s*s),-312*s*(1.38-1.14*k*k));
 // Turn, spring onto the notebook beside the plant, then tuck in.
 const dx=800-x,dy=529-y;
 const turn=ease(clamp(sleep/.16)),jump=ease(clamp((sleep-.16)/.38));
 const curl=ease(clamp((sleep-.56)/.44));
 const across=Math.atan2(dy,dx)+(returning?Math.PI:0);
 const rotate=(a,b,f)=>a+Math.atan2(Math.sin(b-a),Math.cos(b-a))*f;
 const angle=rotate(rotate(heading,across,turn),0,ease(clamp((sleep-.54)/.27)));
 return {x:x+dx*jump,y:y+dy*jump,lift:180*jump*(1-jump),angle,curl,
  stride:stride*(1-turn),step:progress*22*Math.PI}
}
function gingerCat(c,t,{x,y,angle,stride,step,lift,curl}){
 const swing=Math.sin(step)*stride,look=(1-stride)*Math.sin(t*2.8)*(1-curl);
 const mix=(a,b)=>a+(b-a)*curl;
 c.save();c.translate(x,y-lift);c.rotate(angle);
 function oval(x,y,w,h,color){
  c.beginPath();c.ellipse(x,y,w,h,0,0,2*Math.PI);c.fillStyle=color;c.fill()
 }
 if(!lift)oval(0,5,mix(40,36),mix(20,29),'#26150842');
 const tail=14*Math.sin(t*3.4)+10*look;
 function drawTail(){
  const tipX=mix(-62,20),tipY=mix(tail,24)+16*Math.sin(curl*Math.PI);
  c.beginPath();c.moveTo(mix(-19,-28),0);
  c.bezierCurveTo(mix(-44,-36),curl*24,mix(-51,-6),mix(tail*1.6,33),tipX,tipY);
  c.lineCap='round';c.lineWidth=mix(12,16);c.strokeStyle='#843515';c.stroke();
  c.lineWidth=mix(9,12);c.strokeStyle='#ec7823';c.stroke();
  orb(c,tipX,tipY,mix(5,6),'#ffe5b3')
 }
 if(curl<.5)drawTail();
 for(const side of [-1,1]){
  for(const end of [-1,1]){
   const foot=end*mix(18+side*9*swing+lift*.14,8);
   oval(foot,side*14,9,5,'#ad491a');oval(foot+4,side*14,6,4,'#fff0cb')
  }
 }
 c.rotate(swing*.065);
 const fur=c.createLinearGradient(0,-18,0,18);
 fur.addColorStop(0,'#ae4514');fur.addColorStop(.38,'#ffad46');fur.addColorStop(.72,'#ec741a');fur.addColorStop(1,'#9e3c0e');
 const breath=curl*Math.sin(t*2.1);
 oval(-3,-6*curl,31,18+curl*4+breath,fur);
 for(const side of [-1,1]){
  for(const x of [-19,-9,1]){
   const edge=side*mix(14,18)-6*curl;
   c.beginPath();c.moveTo(x-4,edge);c.lineTo(x+2,side*4-6*curl);c.lineTo(x+2,edge+side);c.fillStyle='#a94115';c.fill()
  }
 }
 oval(mix(15,7),curl*5,8,17,'#ffedcc');
 c.save();c.translate(mix(25+Math.abs(swing)*2,16),look*5+curl*3);c.rotate(look*.68+curl*1.97);
 oval(2,0,18,18,fur);
 for(const side of [-1,1]){
  c.beginPath();c.moveTo(-3,side*7);c.lineTo(-18,side*19);c.lineTo(1,side*17);
  c.closePath();c.strokeStyle='#a44612';c.lineWidth=3;c.stroke();c.fillStyle='#ffb568';c.fill();
  oval(14,side*5,7,6,'#fff2d3');
  if(curl<.7)orb(c,10,side*10,2.5,'#382417');
  else{
   c.beginPath();c.moveTo(6,side*5);c.quadraticCurveTo(10,side*9,6,side*13);
   c.strokeStyle='#48241a';c.lineWidth=2.4;c.stroke()
  }
  for(const dy of [0,6]){
   c.beginPath();c.moveTo(16,side*6);c.lineTo(21-dy,side*23);c.lineWidth=1.4;c.strokeStyle='#fff4d9';c.stroke()
  }
 }
 orb(c,21,0,2.8,'#653527');c.restore();
 // Sweep the white-tipped tail around the tucked paws.
 if(curl>=.5)drawTail();
 c.restore()
}

const patchNames={codex:'CX',opencode:'OC',claude:'CC',api:'API'};
function sourcePatch(c,p,tool,scale){
 const text=patchNames[tool];
 if(!text)return;
 const small=scale<.36;
 c.save();
 const angle=(p.angle||0)*Math.PI/180;
 const dx=14*Math.cos(angle)-33*Math.sin(angle);
 const dy=14*Math.sin(angle)+33*Math.cos(angle);
 const offset=small?(dx<0?-1:1)*Math.max(Math.abs(dx),4.5/scale):dx;
 c.translate(p.x+offset,p.y+dy);
 if(small){
  // Readable silhouettes at map scale. The opposite shoulder carries the number.
  const r=Math.max(11,3.8/scale);
  c.beginPath();
  if(tool==='codex')c.arc(0,0,r,0,Math.PI*2);
  else if(tool==='opencode')c.rect(-r,-r,2*r,2*r);
  else if(tool==='claude'){c.moveTo(0,-r*1.25);c.lineTo(r*1.15,r);c.lineTo(-r*1.15,r)}
  else{c.moveTo(0,-r*1.3);c.lineTo(r*1.2,0);c.lineTo(0,r*1.3);c.lineTo(-r*1.2,0)}
  c.closePath();
  c.lineWidth=1.5/scale;c.strokeStyle=graphite;c.stroke();
  c.fillStyle='#fff4d8';c.fill();
  c.restore();return
 }
 const width=Math.min(39,Math.max(28,21/(scale||1)));
 const h=Math.round(width*.63);
 rect(c,-width/2,-h/2,width,h,5,graphite,'#ffecbf');
 c.fillStyle='#fff9e8';
 c.textAlign='center';c.textBaseline='middle';
 setFont(c,Math.round(h*.8));
 c.fillText(text,0,1,width-4);
 c.restore()
}

function loopMarker(c,hit,scale,occupied,west,east){
 const red=hit.note.loopLevel==='red';
 const size=Math.max(26,Math.min(100,Math.round((scale<.44?15:21)/scale)));
 const r=size/2,d=hit.r*.7+r+4;
 // Prefer the side above the shoulder. Keep clear of the caption and face markers.
 const offsets=[[d,-d*.6],[-d,-d*.6],[d,0],[-d,0],[0,-d],[d*1.5,0],[-d*1.5,0],[0,d]];
 let x=hit.x,y=hit.y,best=Infinity;
 for(const [dx,dy] of offsets){
  const cx=hit.x+dx,cy=hit.y+dy;
  if(cx-r<-west||cx+r>east||cy-r<0||cy+r>1024)continue;
  let score=0;
  for(const [a,b,w,h] of occupied){
   score+=Math.max(0,w/2+r+2-Math.abs(cx-a))*Math.max(0,h/2+r+2-Math.abs(cy-b))
  }
  if(score<best){best=score;x=cx;y=cy}
  if(!score)break
 }
 c.save();c.translate(x,y);c.scale(size/32,size/32);
 c.beginPath();c.moveTo(0,-15);c.lineTo(16,13);c.lineTo(-16,13);c.closePath();
 c.lineJoin='round';c.lineWidth=2.5;c.strokeStyle=graphite;c.fillStyle=red?'#ff7968':'#ffcc42';
 c.fill();c.stroke();
 c.fillStyle=graphite;setFont(c,18);c.textAlign='center';c.textBaseline='middle';
 c.fillText(red?'!!':'!',0,4);c.restore();
 return [x,y,size+4,size+4]
}
function paint(c,bg,photo,visible,which='alone',progress=0,compact=false,main=false,counts=[],overlay={},time=0){
 const notes=overlay.notes||[],arrows=overlay.arrows||[];
 function modelFor(note,i){
  const guard=note?.tool==='codex'&&note.roleName==='Guardian';
  const face=note&&overlay.modelFor?overlay.modelFor(note,i):i;
  return {face,guard,color:guard?'#153353':people[i][2]}
 }
 const wing=overlay.wing||wingLayout(notes),west=overlay.west??wingWidth(wing);
 c.save();c.translate(west,0);c.drawImage(bg,0,0,1536,1024);
 carpet(c);
 if(west)workroom(c,bg,west,wing);
 const sceneryTime=overlay.sceneryTime??time,sky=weather(sceneryTime);
 const deskRole=(i,owner=main&&i===0)=>owner?'Product owner':overlay.deskLabels?.[i]?.toUpperCase()||tags[i];
 const away=overlay.away||[],actors=new Set(visible);
 const poses=people.map((_,i)=>{
  const group=notes[i]||[];
  const stay=group.length>1||group[0]?.waiting;
  return pose(i,which,stay?0:overlay.arrived?.[group[0]?.id]??progress)
 });
 const trips=away.map((a,j)=>a.p?a:{...a,p:leavePose(a.i,a.elapsed??Infinity,a.slot??j,a.returning,a.route)});
 for(const a of overlay.departures||[])trips.push({...a,exiting:true,p:a.p||exitPose(a.route,a.elapsed)});
 const fullWidth=roomWidth(trips);
 const scenery=roomScenery(west,fullWidth,wing);
 const mini=overlay.scale>0&&overlay.scale<.33;
 const style=overlay.lightTheme?ivoryPlate:inkPlate;
 for(let offset=officeWidth;offset<fullWidth;offset+=kitchenWidth)kitchen(c,bg,time,offset,fullWidth);
 windowWeather(c,sceneryTime,sky,west,fullWidth);
 swayPlants(c,bg,sceneryTime,sky,scenery.plants);
 if(overlay.door>0)slidingDoors(c,bg,overlay.door);
 for(const {i,p,exiting} of trips)if(!actors.has(i)&&(!exiting||p.w<1)){poses[i]=p;actors.add(i)}
 const groups=poses.map((p,i)=>(visible.has(i)?notes[i]||[]:[]).map((n,j)=>{
  const desk=wing.get(n.id);
  const base=desk?{...desk,w:1,u:0,s:0,angle:0,annex:true}:p;
  return {...base,n,j,size:1,...overlay.walkers?.get(n.id)}
 }));
 // A live meeting moves individuals, including two people with the same role.
 // Keep everyone else's desk position and number unchanged.
 const guests=[];
 for(const {i,id,place,delay} of overlay.guests||[]){
  const p=groups[i].find(p=>p.n.id===id);
  if(!p)continue; // Still returning from the kitchen.
  const t=clamp(((overlay.arrived?.[id]??progress)-delay)/(1-delay));
  if(p.walking)continue;
  if(p.annex&&t<1&&!overlay.walkers){
   const [x,y]=seats[place];
   if(t>0)Object.assign(p,walkingPose(wingWalk(p,{x,y}),t));
   continue
  }
  const origin=p.annex?people[i]:[p.x,p.y];
  Object.assign(p,pose(i,which,t,place,origin),{guest:true});
  guests.push({i,p})
 }
 const sleep=overlay.catSleep??overlay.darkness??0;
 const cat=catPose(overlay.catClock??sceneryTime,sleep,overlay.catReturning);
 castShadows(c,sceneryTime,sky,overlay.darkness||0,scenery,wing,groups,trips,cat);
 // Wash the room before the figures so the shafts never obscure a head.
 if(overlay.darkness!==1)daylight(c,sceneryTime,sky,overlay.darkness||0,scenery,overlay.lightTheme);
 const badges=[],placed=[],peers=new Map(),hits=[],routes=[];
 for(const i of actors){
  if(i<0)continue;
  const [x,y,w,h]=people[i][3],v=groups[i][0]||poses[i];
  if(v.w>=1)continue;
  c.save();c.beginPath();c.roundRect(x,y,w,h,7);c.clip();c.globalAlpha=1-v.w;
  const note=groups[i][0]?.n||trips.find(a=>a.p===v);
  if(!note)c.drawImage(photo,x,y,w,h,x,y,w,h);
  if(visible.has(i)&&!v.w)monitors[i].forEach((screen,j)=>monitorMotion(c,screen,time+i*1.73+j*.48));
  if(note)deskMotion(c,photo,i,time,note.waiting?(overlay.rest?.[i]??1):0,modelFor(note,i),note);
  c.restore()
 }
 gingerCat(c,sceneryTime,cat);
 for(const i of visible){
  const group=groups[i],v=group[0]||poses[i];
  if(!group.length&&v.w>0)upper(c,photo,i,v,time,modelFor(null,i));
  for(const p of group){
   if(p.n.id)peers.set(p.n.id,p);
   if(p.annex&&!p.guest&&!p.walking){
    monitorMotion(c,[p.x-50,p.y-106,105,34,0],time+i*1.73+p.j*.48);
    coworker(c,photo,i,p,time,modelFor(p.n,i))
   }
   else if(p.w>0){c.save();c.globalAlpha=p.w;upper(c,photo,i,p,time,modelFor(p.n,i));c.restore()}
   const name=p.n.roleName||deskRole(i,!!p.n.owner);
   p.hit={x:p.x,y:p.y,posture:{s:p.s,angle:p.angle,j:p.j},r:52*p.size,i,index:p.j,label:name+(group.length>1?' №'+(p.j+1):'')+(p.n.nickname?' · '+p.n.nickname:''),note:p.n};
   hits.push(p.hit)
  }
 }
 for(const trip of trips){
  const {i,id,p:v}=trip;
  if(id)peers.set(id,v);
  if(v.w<=0)continue;
  c.save();c.globalAlpha=v.w;
  if(v.phone>.8){
   phoneUser(c,photo,i,v,time,modelFor(trip,i));
  }else upper(c,photo,i,v,time,modelFor(trip,i));
  c.restore()
 }
 if(overlay.darkness>0)night(c,overlay.darkness,sky,scenery);
 const numberBounds=[];
 for(const i of visible)for(const p of groups[i])sourcePatch(c,p,p.n.tool,overlay.scale);
 for(const trip of trips)if(!trip.exiting)sourcePatch(c,trip.p,trip.tool,overlay.scale);
 for(const i of visible)if(groups[i].length>1){
  c.save();
  for(const p of groups[i]){
   const angle=(p.angle||0)*Math.PI/180;
   const patchX=14*Math.cos(angle)-33*Math.sin(angle);
   const side=patchX>=0?-1:1;
   const x=p.x+side*35*p.size,y=p.y+23*p.size,r=(mini?26:compact?20:16)*p.size;
   marker(c,x,y,i,p.j+1,r);
   numberBounds.push([x,y,2*r+4,2*r+4])
  }
  c.restore()
 }
 // Anchor edge desks first. The central desks have room to move their
 // captions inward when the QA and Reviewer goals both need several lines.
 const occupied=hits.map(({x,y,r})=>[x,y,Math.round(r*1.4),Math.round(r*1.4)]);
 const outerFirst=[...visible].sort((a,b)=>Math.abs(poses[b].x-768)-Math.abs(poses[a].x-768));
 for(const i of outerFirst){
   for(const p of groups[i]){
    if(p.guest)continue;
    const role=p.n.roleName||deskRole(i,!!p.n.owner),total=groups[i].length;
    let box;
    if(p.walking){
     const x=Math.max(-west+112,Math.min(fullWidth-112,p.x)),y=Math.max(30,p.y-79);
     const h=mini?58:40;
     plate(c,style,i,x-108,y-h/2,216,h,mini);
     setFont(c,mini?40:24);c.fillStyle=style.ink;c.textAlign='center';c.textBaseline='middle';
     c.fillText(p.n.nickname||role,x,y,194);box=[x,y,216,h]
    }else box=mini?namePlate(c,i,p,total,overlay.scale,role,occupied,style)
     :balloon(c,i,p,style,compact,role,total>1?total:counts[i],time,occupied,total>1?p.j+1:0);
    p.hit.cap=box;
    badges[i]??=box;placed.push(box);occupied.push(box)
   }
 }
 for(const {i,p} of guests){
   const total=groups[i].length;
   const role=p.n.roleName||deskRole(i,!!p.n.owner);
    const box=mini?namePlate(c,i,p,total,overlay.scale,role,occupied,style)
     :balloon(c,i,p,style,compact,role,total,time,occupied,total>1?p.j+1:0);
   p.hit.cap=box;
   badges[i]??=box;placed.push(box);occupied.push(box)
 }
 occupied.push(...numberBounds);
 for(const hit of hits)if(hit.note.loopLevel){
  hit.warning=loopMarker(c,hit,overlay.scale||.6,occupied,west,fullWidth);
  occupied.push(hit.warning);placed.push(hit.warning)
 }
 const participants=arrows.length?groups.flat():[];
 for(const edge of arrows){
   if((edge.sender&&!peers.has(edge.sender))||(edge.receiver&&!peers.has(edge.receiver)))continue;
   const from=peers.get(edge.sender)||groups[edge.a][0]||poses[edge.a],to=peers.get(edge.receiver)||groups[edge.b][0]||poses[edge.b];
   const obstacles=placed.slice();
   c.save();
   for(const [x,y,w,h] of placed){
    c.beginPath();c.rect(-west,0,west+fullWidth,1024);c.roundRect(x-w/2-2,y-h/2-2,w+4,h+4,16);c.clip('evenodd')
   }
   // Short paths across a crowded desk must not obscure another face or number.
   for(const p of participants){
    if(p===from||p===to)continue;
    obstacles.push([p.x,p.y,95,95]);
    c.beginPath();c.rect(-west,0,west+fullWidth,1024);c.moveTo(p.x+43*p.size,p.y);
    c.arc(p.x,p.y,43*p.size,0,Math.PI*2);c.clip('evenodd')
   }
   const points=transfer(c,from,to,edge,time,compact,obstacles,west,fullWidth);
   if(points)routes.push({edge,points});
   c.restore()
 }
 for(const {i,p:v,owner,index=0,route,returning,exiting,slot,...rest} of trips){
   if(exiting&&v.y>=1024)continue;
   const label=(rest.roleName||deskRole(i,!!owner))+(rest.nickname?' · '+rest.nickname:'');
   const badge=rest.nickname||label;
   const x=Math.min(fullWidth-101,Math.max(100-west,v.x)),y=v.phone>.8?v.y+(mini?58:52):Math.max(42,v.y-75);
   c.save();if(exiting)c.globalAlpha=clamp((1000-v.y)/52);
   const size=mini?68:compact?29:22,h=size+12;
   setFont(c,size);const width=Math.min(193,c.measureText(badge).width+44);
   plate(c,style,i,x-width/2,y-h/2,width,h,mini);
   c.fillStyle=style.ink;c.textAlign='center';c.textBaseline='middle';c.fillText(badge,x+4,y+1,width-24);
   const cap=[x,y,width,h];
   hits.push({x:v.x,y:v.y,posture:v,slot,exiting,r:50,i,index,label,note:{...rest,owner,away:!returning&&!exiting},cap});
   c.restore();badges[i]??=cap
 }
 for(const i of [0,1,2,3,4,5,6,7].sort((a,b)=>poses[a].u-poses[b].u)){
   if(badges[i])continue;
   c.save();if(!visible.has(i))c.globalAlpha=.86-.08*(overlay.darkness||0);
   badges[i]=badge(c,i,poses[i],compact,badges.filter(Boolean),deskRole(i),counts[i]);c.restore()
 }
 // Keep a touch target around the cat on small maps, separate from agent hits.
 badges.cat={...cat,r:Math.min(64,12/(overlay.scale||1))};
 c.restore();badges.west=west;badges.hits=hits;badges.routes=routes;return badges
}
