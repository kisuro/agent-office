const tags=['ORCHESTRATOR','ANALYSIS / PLAN','WRITER','DESIGNER','DEVELOPER','REVIEWER','QA','RELEASE'];
const graphite='#242529';
const palette=['#ffc338','#438bff','#bfc4cf','#ff79a1','#54c6f5','#ff8b21','#ab70ec','#fb604c'];
// Head pivot, coat colours, individual workstation clipping bounds and hair silhouettes.
const people=[
 [771,171,'#303750',[556,68,413,239],[[0,-31],[14,-28],[22,-19],[22,-6],[18,10],[12,21],[0,26],[-16,19],[-21,9],[-21,-13],[-15,-24]],49],
 [234,490,'#a4b0cd',[97,365,286,242],[[-22,-13],[-14,-21],[4,-25],[17,-20],[28,-8],[20,5],[16,18],[1,24],[-14,21],[-23,13],[-25,0]],343],
 [250,794,'#d7bd99',[112,663,253,248],[[0,-27],[14,-24],[22,-8],[23,7],[30,22],[24,35],[0,42],[-21,39],[-34,28],[-29,11],[-20,-13],[-12,-22]],644],
 [1291,488,'#bb5a37',[1166,366,264,244],[[-22,-11],[-5,-25],[14,-25],[24,-17],[20,2],[11,12],[0,20],[-7,31],[-24,32],[-32,17],[-27,5]],343],
 [280,198,'#29485c',[125,99,296,219],[[0,-28],[13,-24],[22,-14],[23,-2],[18,13],[10,26],[-3,28],[-15,22],[-22,10],[-23,-10],[-14,-23]],80],
 [1274,787,'#5e593a',[1167,664,252,238],[[-20,-17],[-4,-27],[12,-24],[21,-16],[21,1],[14,14],[1,21],[-14,19],[-24,7],[-25,-6]],644],
 [952,872,'#763f46',[815,754,259,220],[[0,-26],[13,-22],[23,-10],[21,6],[9,17],[12,31],[5,46],[-7,48],[-17,32],[-14,17],[-24,7],[-22,-11],[-13,-22]],736],
 [1268,194,'#382f2f',[1138,99,267,220],[[0,-27],[18,-20],[24,-5],[18,13],[9,20],[12,28],[3,36],[-8,36],[-15,27],[-14,16],[-24,0],[-18,-20]],80]];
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
function upper(c,photo,i,p){
 const [x,y,,,mask]=people[(i+3*(p.j||0))%people.length],shade=people[i][2],{leg,s}=p;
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
 rect(c,-41,-13,82,52,21,gradient(c,shade,0,-13,0,40));
 rect(c,-27,4,54,24,12,'#20121165');
 for(let sign of [-1,1]){
  let armY=-leg*sign*20-s*29;
  c.save();c.translate(sign*40,0);
  c.beginPath();c.moveTo(-2*sign,10);c.lineTo(5*sign,3);c.lineTo((5-s*11)*sign,armY-11);
  c.lineCap='round';c.lineJoin='round';c.strokeStyle='#271811';c.lineWidth=23;c.stroke();c.strokeStyle=gradient(c,shade,-8,0,17,0);c.lineWidth=21;c.stroke();

  c.translate((5-s*12)*sign,armY-17);c.rotate(-s*sign*.40);
  rect(c,-7,-7,14,16,5,gradient(c,'#e5a678',-11,0,14,0));
  for(let k=0;k<4;k++)rect(c,k*3.4-6.5,-11-(k===1||k===2?2:0),3.1,10,1.4,k%2?'#e7ab7b':'#d99d72');
  rect(c,-sign*7-1,-5,4,10,2,'#d18b5f');
  rect(c,-10,5,20,5,2,gradient(c,shade,-13,0,12,0));c.restore()
 }
 c.save();c.shadowBlur=6;c.shadowOffsetY=6;c.shadowColor='#140e0dcc';orb(c,0,1,25,'#281a15');c.restore();
 c.beginPath();mask.forEach(([mx,my],n)=>n?c.lineTo(mx,my):c.moveTo(mx,my));c.closePath();c.clip();c.drawImage(photo,x-40,y-35,80,94,-40,-35,80,94);
 c.restore()
}
function fitRole(c,name,limit){
 if(c.measureText(name).width<=limit)return name;
 let end=name.length;
 while(end>1&&c.measureText(name.slice(0,end)+'…').width>limit)end--;
 return name.slice(0,end).trimEnd()+'…'
}
function badge(c,i,p,small,placed,role,count=0){
 const col=palette[i],a=people[i];
 let by=a[5]+(p.y-a[1])+((p.y-a[5]-(p.y-a[1]))-86)*p.w;
 let dx=p.x,dy=by;
 if(p.s>0){
 const lower=p.y>510;
 dy=by*(1-p.s)+(p.y+(lower?88:-86))*p.s;
 if(lower)dx+=Math.sin(Math.PI*p.s)*(p.x>770?140:-140);
 dx+=(p.x<770?-24:24)*p.s
 }
 let size=small?34:21;
 if(small&&i===0&&p.w===0)dy+=3;

 setFont(c,size);
 const suffix=count>1&&role!=='Product owner'?' ×'+count:'';
 const name=fitRole(c,role,400-c.measureText(suffix).width)+suffix;
 const tw=c.measureText(name).width+57,h=small?50:34;
 for(const [x,y,width,height] of placed){
   let gap=(width+tw)/2+7;
   if(Math.abs(y-dy)<(height+h)/2+4 && Math.abs(dx-x)<gap)dx=x+(dx>x?gap:-gap)
 }
 dx=Math.min(1530-tw/2,Math.max(6+tw/2,dx));
 c.save();c.translate(dx,dy);c.shadowBlur=7;c.shadowOffsetY=3;c.shadowColor='#29170966';
 rect(c,-tw/2,-h/2,tw,h,11,graphite+'f5','#ffffffaa');c.shadowColor='transparent';
 orb(c,-tw/2+21,0,small?8:6.5,col);
 c.fillStyle='#fff';c.textAlign='center';c.textBaseline='middle';c.fillText(name,10,1);c.restore();
 return [dx,dy,tw,h]
}
// Joint positions in office pixels, relative to the head at each workstation.
const wrists=[[[-41,9],[39,9]],[[-25,12],[30,11]],[[-29,-2],[33,0]],[[-21,9],[32,-4]],
               [[-30,4],[30,4]],[[-39,-13],[38,3]],[[-29,7],[30,-15]],[[-35,6],[37,6]]];
function segment(c,x,y,u,v,size,color){
 const dx=v-y,dy=x-u,r=size/(2*Math.max(1,Math.hypot(dx,dy)));
 const g=c.createLinearGradient(x-dx*r,y-dy*r,x+dx*r,y+dy*r);
 g.addColorStop(0,'#1c1314');g.addColorStop(.24,color);g.addColorStop(.5,color);g.addColorStop(1,'#211819');
 c.beginPath();c.moveTo(x,y);c.lineTo(u,v);c.lineCap='round';c.lineWidth=size;c.strokeStyle=g;c.stroke();
 c.lineWidth=size*.35;c.strokeStyle='#ffefdc26';c.stroke()
}
function hand(c,x,y,angle,sign,t,pen=false){
 c.save();c.translate(x,y);c.rotate(angle);c.scale(sign,1);
 c.shadowColor='#210f0e70';c.shadowBlur=3;c.shadowOffsetY=2;
 rect(c,-7,-10,14,18,6,'#dd905d');c.shadowColor='transparent';
 if(pen){
  segment(c,-9,-18,11,0,4,'#342c29');
  segment(c,-5,-5,-1,-11,6,'#f3b982')
 }else{
  for(let k=0;k<4;k++){
   const h=Math.sin(t*13+k*2)*2.5;
   rect(c,-7+k*3.6,-16+h+(k===3?4:0),3.7,12,2,'#f3b881');
   rect(c,-6.7+k*3.6,-15+h+(k===3?4:0),3,3,1.5,'#ffdbb0')
  }
 }
 segment(c,-4,-1,-10,-9,5.5,'#f6b87d');c.restore()
}
function hair(c,photo,i,x,y,angle){
 const [sx,sy,,,mask]=people[i];
 c.save();c.translate(x,y);c.rotate(angle);c.shadowColor='#160f0ba6';c.shadowBlur=8;c.shadowOffsetY=4;
 c.beginPath();mask.forEach(([a,b],k)=>k?c.lineTo(a,b):c.moveTo(a,b));c.closePath();
 c.fillStyle='#332322';c.fill();c.clip();c.drawImage(photo,sx-42,sy-40,84,92,-42,-40,84,92);c.restore()
}
function deskMotion(c,bg,photo,i,t,sleep){
 const [x,y,color]=people[i],phase=t+i*1.73,breath=Math.sin(phase*2.15);
 c.save();c.translate(x,y);
 // Restore only the desktop under the original hands. Keep the monitor and chair.
 c.save();c.beginPath();c.roundRect(-58,-36,116,72,16);c.clip();
 c.drawImage(bg,x-59,y-37,118,74,-59,-37,118,74);c.restore();
 const lean=sleep*(37+breath*1.8);
 c.save();c.shadowColor='#25170d85';c.shadowBlur=10;c.shadowOffsetY=5;
 const cloth=c.createRadialGradient(-14,17,4,0,32,55);
 cloth.addColorStop(0,color);cloth.addColorStop(.60,color);cloth.addColorStop(1,'#211b20');
 c.beginPath();c.moveTo(-44,42);c.quadraticCurveTo(-55,4-lean,0,10-lean);
 c.quadraticCurveTo(55,4-lean,44,42);c.quadraticCurveTo(0,83,-44,42);
 c.fillStyle=cloth;c.fill();c.restore();
 for(let k=0;k<3;k++){
  c.beginPath();c.moveTo(-31,31+k*7-lean*.55);c.quadraticCurveTo(0,57+k*4-lean*.55,31,31+k*7-lean*.55);
  c.lineWidth=2;c.strokeStyle='#fff7e516';c.stroke()
 }
 for(let side of [-1,1]){
  const [a,b]=wrists[i][side===1?1:0];
  const q=phase*4.8+side*1.87;
  const reach=side===1&&[0,4,7].includes(i)?Math.pow(Math.max(0,Math.sin(phase*1.22)),4):0;
  const mix=(u,v)=>u+(v-u)*sleep;
  const hx=mix(a+6*Math.sin(q*.67)+reach*25,-side*18),hy=mix(b+5*Math.sin(q)+2*Math.sin(q*2.2),-25+side*8);
  const ex=side*(45+3*Math.sin(q*.67)*(1-sleep)+6*sleep),ey=mix(38+Math.sin(q)*3,-13+side*6);
  segment(c,side*27,28-lean*.65,ex,ey,24,color);
  segment(c,ex,ey,hx,hy+5*(1-sleep),19,color);
  hand(c,hx,hy,mix(-side*.28+.15*Math.sin(q),-side*1.34),side,q,side===1&&[1,3,5,6].includes(i)&&sleep<.4)
 }
 hair(c,photo,i,Math.sin(phase*1.7)*1.8+sleep*4,breath*1.5-lean,.075*Math.sin(phase*2)+sleep*.58);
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
 if(standing&&origin.x>520&&origin.x<1020&&origin.y>300&&origin.y<700){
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
 if(x>1536){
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
 if(y<740||x>1536)path.push([left?421:1115,732]);
 if(x<445||x>1090||y<740)path.push([left?414:1122,911],[left?444:1092,950]);
 else path.push([x,950]);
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
function kitchen(c,bg,t,offset,width){
 const w=kitchenWidth;
 c.save();c.translate(offset,0);
 c.fillStyle='#282522';c.fillRect(0,0,w,1024);
 for(let k=0;k<24;k++){
  c.drawImage(bg,136,296+(k%2)*2,264,44,0,40+k*40,w,40);
  c.fillStyle='#371e101a';c.fillRect(0,40+k*40,w-21,2)
 }
 c.drawImage(bg,515,0,299,68,0,0,w-20,68);
 if(offset+w===width)c.drawImage(bg,1495,50,41,910,w-27,50,27,910);
 c.drawImage(bg,480,978,179,46,0,979,w-20,45);
 const dark=c.createLinearGradient(0,0,w,0);
 dark.addColorStop(0,'#22171487');dark.addColorStop(.18,'#22171414');dark.addColorStop(.76,'#ffc07911');dark.addColorStop(1,'#130f0a99');
 c.fillStyle=dark;c.fillRect(0,43,w-20,935);
 c.save();c.shadowBlur=14;c.shadowOffsetY=9;c.shadowColor='#1b1209ac';
 rect(c,56,258,365,651,58,'#41494a','#cda271');
 rect(c,67,269,343,629,49,'#383d40','#a18865');
 rect(c,55,90,374,130,16,'#5d402c','#c09065');
 rect(c,55,77,374,122,16,'#dcc4a1','#fff1d2');
 rect(c,144,295,194,587,55,'#5d402c','#d4a675');
 rect(c,144,284,194,587,55,'#e1cdb1','#fff2d9');
 c.restore();
 c.save();c.beginPath();c.roundRect(145,285,192,585,54);c.clip();c.globalAlpha=.44;
 for(let j=0;j<20;j++)c.drawImage(bg,151,304,230,31,145,285+j*31,192,31);
 c.restore();
 for(const y of restY){
  for(const x of [115,367]){
   rect(c,x-42,y-39,84,86,28,'#624026','#241b16');
   rect(c,x-41,y-42,82,82,27,'#bd946e','#f6dcb1');
   rect(c,x-34,y-35,68,68,22,'#ac825e','#996d50')
  }
 }
 for(const x of [303,350,397])cup(c,x,145);
 // Warm copper kettle, lid, spout and steam.
 c.save();c.translate(178,140);c.shadowBlur=8;c.shadowOffsetY=6;c.shadowColor='#35180890';
 rect(c,-58,-47,122,95,16,'#302d2c','#77614f');c.shadowColor='transparent';
 orb(c,0,0,42,'#171614');orb(c,49,32,4,'#ffb352');
 const copper=gradient(c,'#e3a358',-46,-28,43,22);
 c.beginPath();c.moveTo(20,1);c.lineTo(65,-40);c.lineTo(70,-33);c.lineTo(40,18);c.fillStyle=copper;c.fill();
 orb(c,0,0,38,copper);orb(c,0,0,25,'#4c2b21');orb(c,0,0,23,copper);orb(c,0,0,9,'#362322');
 c.beginPath();c.arc(-27,0,25,Math.PI*.52,Math.PI*1.48);c.lineWidth=10;c.strokeStyle='#211c1b';c.stroke();
 for(let j=0;j<3;j++){
  const u=(t*.46+j/3)%1;
  c.beginPath();c.moveTo(67,-40-u*38);
  c.bezierCurveTo(85,-55-u*38,50,-61-u*38,72,-72-u*38);
  c.lineCap='round';c.lineWidth=4+u*5;c.strokeStyle='rgba(255,255,255,'+.78*Math.sin(u*Math.PI)+')';c.stroke()
 }
 c.restore();
 for(const [x,y,r] of [[85,133,42],[241,578,36]]){
  c.save();c.translate(x,y);c.rotate(.06*Math.sin(t*1.4+x));c.beginPath();c.arc(0,0,r,0,2*Math.PI);c.clip();
  c.drawImage(bg,40,18,85,87,-r,-r,r*2,r*2);c.restore()
 }
 c.restore();
 if(offset!==officeWidth)return;
 c.drawImage(bg,450,416,71,77,1454,579,121,78);
 for(const y of [573,655]){
  rect(c,1453,y,123,9,3,'#493122','#dfb974');
  rect(c,1497,y-3,36,12,3,'#d69d4c','#ffe392')
 }
}
function phoneUser(c,photo,i,p,t){
 const color=people[i][2],f=t+i*1.15,tap=Math.sin(f*3.3),swipe=Math.max(0,Math.sin(f*1.9));
 c.save();c.translate(p.x,p.y);c.rotate(p.angle*Math.PI/180);c.scale(1-.12*p.s,1-.12*p.s);
 c.shadowBlur=13;c.shadowOffsetY=6;c.shadowColor='#0009';
 for(const side of [-1,1])rect(c,side*18-11,13,22,32,11,'#211c1c');
 rect(c,-42,-12,84,54,23,gradient(c,color,-42,0,42,0));
 c.shadowColor='transparent';
 for(const side of [-1,1]){
  segment(c,side*31,12,side*40,-10,23,color);
  segment(c,side*40,-10,side*18,-47+tap,19,color);
  hand(c,side*16,-49+tap,-side*.3,side,0)
 }
 c.save();c.translate(0,-59+tap+5*p.s);c.rotate(.06*tap);
 rect(c,-14,-23,28,47,5,'#161521','#e4cfa8');
 c.shadowColor='#76dfff';c.shadowBlur=12;
 rect(c,-11,-19,22,39,3,'#9bdeff');c.shadowBlur=0;
 c.save();c.beginPath();c.rect(-11,-17,22,34);c.clip();
 for(let y=-15;y<45;y+=12){
  rect(c,-9,y-swipe*12,18,9,2,y%3?'#fff':'#3077ad');
  rect(c,-7,y+3-swipe*12,10,2,1,'#d5ecff')
 }
 c.restore();segment(c,14,14,5,8-13*swipe,7,'#efb581');c.restore();
 hair(c,photo,i,1,-9+tap,-.18+.08*tap);c.restore()
}

// Curved, directed paths use the sender's colour. Reciprocal paths bend to opposite sides.
function transfer(c,p,q,edge,t,small,blocks){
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
   if(x<12||x>(Math.max(p.x,q.x)>1536?2006:1524)||y<14||y>1010)cost+=10;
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
  c.lineWidth=small?5:3.5;c.strokeStyle='#18191d';c.stroke();c.fillStyle=color;c.fill();c.restore()
 }
 const phase=(t*.65+.32)%1,w=small?9:5;
 stroke(0,1,w+4,'#18191de6');stroke(0,1,w,col);
 const from=curve(0);
 orb(c,from.x,from.y,w+4,'#18191d');orb(c,from.x,from.y,w+1,col);
 if(t&&phase>.04&&phase<.94){
  const dot=curve(phase);
  const radius=(w+2)*clamp(Math.min(phase-.04,.94-phase)*12);
  orb(c,dot.x,dot.y,radius,'#fffefa')
 }
 pointer(1,small?33:23,col);c.restore()
 return Array.from({length:33},(_,i)=>curve(i/32))
}

function balloon(c,i,p,list,small,role,count,t,placed,number=0){
 const n=list[0],z=n.waiting;
 const origin=n.previous?(n.en?'latest':'последнее'):n.origin?.toLowerCase();
 const suffix=number?' №'+number+' / '+count:count>1?' ×'+count:'';
 const detail=suffix+(n.nickname?' · '+n.nickname:'')+(origin?' · '+origin:'');
 const bottom=p.y-(p.w?41:46)-(z?28:0);
 const high=i===0&&bottom<145&&!z;
 const head=small?(high?26:29):22,margin=small?17:15,top=small?(high?37:42):34;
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
  const maxLines=Math.max(2,Math.min(5,Math.floor((bottom-top-(high?15:30))/line)));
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
 const w=Math.ceil(Math.max(bodyWidth,Math.min(limit,width(title)+26+(z?zz:0)))+2*margin);
 const h=top+line*lines.length+(high?10:small?13:12);
 // Bottom-row captions would otherwise cover the people in the top chairs.
 const below=p.s>.5&&p.y>510;
 // Leave a clear band between headers at the table and those at side desks.
 const center=p.x+(p.x<770?-1:1)*p.s*w*.25;
 const desired=below?p.y+54:Math.max(7,bottom-h-9-24*p.s);
 const [x,cap]=placePlate(center,desired,w,h,placed);
 const left=x-w/2,base=cap+h,tip=Math.max(left+24,Math.min(left+w-24,p.x));
 const bg=z?'#f0ebff':'#fffefa',dark=z?'#3f345a':graphite;
 c.save();c.shadowColor='#160d0866';c.shadowBlur=9;c.shadowOffsetY=4;
 rect(c,left,cap,w,h,small?15:11,dark,'#ffffffaa');c.shadowColor='transparent';
 if(below){
  c.beginPath();c.moveTo(tip-12,cap+3);c.lineTo(p.x,cap-13);c.lineTo(tip+12,cap+3);
  c.fillStyle=dark;c.fill()
 }
 c.beginPath();c.roundRect(left+1,cap+top,w-2,h-top-1,[0,0,11,11]);
 if(!below){
  c.moveTo(tip+12,base-3);c.lineTo(p.x,base+13);c.lineTo(tip-12,base-3);c.closePath()
 }
 c.fillStyle=bg;c.fill();
 orb(c,left+margin+5,cap+top/2,small?8:6,palette[i]);
 c.textBaseline='middle';c.textAlign='left';c.fillStyle='#fff';
 c.fillText(title,left+margin+22,cap+top/2+1,w-2*margin-22-(z?zz:0));
 if(z){
  setFont(c,small?29:21);
  c.fillStyle='#e2d5ff';c.fillText('Zzzz…',left+w-margin-zz+6,cap+top/2+Math.sin(t*3)*2)
 }
 c.textAlign='center';c.fillStyle=dark;setFont(c,font,false);
 lines.forEach((s,j)=>c.fillText(s,x,cap+top+line*(j+.5)+(high?4:small?7:6)));
 c.restore();return [x,cap+h/2,w,h]
}

// Each desk has one chair. Coworkers lean towards the same screen from the sides.
function groupPositions(i,list,p){
 const sign=[0,3,5,6,7].includes(i)?-1:1;
 const places=[[-102,11],[102,11],[sign*63,85],[-sign*63,85],[-180,48],[180,48]];
 if(list.length>7){
  const cols=Math.ceil(Math.sqrt((list.length-1)*2)),rows=Math.ceil((list.length-1)/cols);
  const gap=Math.min(74,330/cols,128/rows);
  for(let j=0;j<list.length-1;j++){
   const k=j%cols;
   places[j]=[(k-(cols-1)/2)*gap+(k<cols/2?-55:55),-18+(Math.floor(j/cols)+.5)*gap]
  }
 }
 return list.map((n,j)=>{
  if(!j)return {...p,n,j,size:1};
  const [dx,dy]=places[j-1],size=list.length>7?Math.min(.7,2.1/Math.sqrt(list.length)):.9;
  return {x:p.x+dx,y:p.y+dy,angle:Math.atan2(-dx,dy+67),size,n,j}
 })
}
function coworker(c,photo,i,p,t){
 const {x,y,j,angle,size,n}=p,phase=t*2.3+j*3,tilt=Math.sin(phase),sleep=n.waiting;
 const color=people[i][2],face=(i+3*j)%people.length;
 c.save();c.translate(x,y);c.rotate(angle);c.scale(size,size);
 c.shadowBlur=13;c.shadowOffsetY=7;c.shadowColor='#190b06a6';
 for(const side of [-1,1])rect(c,side*16-10,23,20,34,10,'#251e1d');
 rect(c,-36,-13,72,57,25,gradient(c,color,-42,-12,42,18));c.shadowColor='transparent';
 for(const side of [-1,1]){
  const point=side===1&&!sleep?Math.max(0,Math.sin(phase*.61))*18:0;
  segment(c,side*27,11,side*38,-5,22,color);
  segment(c,side*38,-5,side*(sleep?4:30),-32-point+tilt,18,color);
  hand(c,side*(sleep?4:29),-34-point+tilt,-side*(sleep?1.4:.22),side,t)
 }
 hair(c,photo,face,2*tilt,(sleep?-32:-14)+tilt*2,.09*tilt+(sleep?.45:0));c.restore()
}
function marker(c,x,y,i,num,r){
 orb(c,x,y,r+2,'#221f20');orb(c,x,y,r,palette[i]);
 setFont(c,r*1.33);c.textAlign='center';c.textBaseline='middle';c.fillStyle='#171416';c.fillText(String(num),x,y+1,r*1.7)
}
// Shared desks can be closer together than the combined width of their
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
// pixels. Each visible name has its own hit box, even at a shared desk.
// Expand restores the full captions without changing the underlying notes.
function namePlate(c,i,p,group,total,scale,t,role,obstacles){
 const size=Math.min(56,Math.round(11/scale)),line=size+14;
 const start=4*(Math.floor(t/4)%Math.ceil(group.length/4));
 const shown=group.slice(start,start+4),cols=Math.min(2,shown.length);
 const names=shown.map(({n})=>(n.nickname||role)+(n.waiting?' Zzzz…':''));
 c.save();setFont(c,size);
 const numbered=total>1,pad=numbered?size+16:40;
 const header=role!==tags[i]&&role!=='Product owner'&&shown.every(({n})=>n.nickname)?size+6:0;
 const nameWidth=Math.ceil(Math.max(...names.map(s=>c.measureText(s).width)))+pad+14;
 const roleWidth=header?(c.measureText(role).width+24)/cols:0;
 const cell=Math.min(cols===2?244:394,Math.max(nameWidth,roleWidth));
 const w=cols*cell,h=line*Math.ceil(shown.length/cols)+header;
 const center=p.x+(p.x<770?-1:1)*p.s*w*.42;
 const below=p.s>.5&&p.y>510;
 const desired=below?p.y+52:Math.max(6,p.y-52-(shown[0].n.waiting?26:0)-h);
 const [x,top]=placePlate(center,desired,w,h,obstacles),left=x-w/2;
 rect(c,left,top,w,h,16,graphite,'#fffefa');
 if(header){
  setFont(c,Math.round(size*.8));c.fillStyle='#fffefa';c.textAlign='center';c.textBaseline='middle';
  c.fillText(fitRole(c,role,w-24),x,top+header/2+2)
 }
 for(const [j,{n,hit}] of shown.entries()){
  const a=left+(j%cols)*cell,b=top+header+(Math.floor(j/cols)+.5)*line;
  if(numbered)marker(c,a+pad/2,b,i,hit.index+1,size*.46);
  else orb(c,a+20,b,11,palette[i]);
  setFont(c,size);c.textAlign='left';c.textBaseline='middle';
  c.fillStyle=n.waiting?'#e1d3ff':'#fffefa';
  c.fillText(names[j],a+pad,b+1,cell-pad-10);
  hit.cap=[a+cell/2,b,cell,line]
 }
 c.restore();
 return [x,top+h/2,w,h]
}

function groupBalloon(c,i,p,group,small,t,role,placed,total){
 const list=group.map(p=>p.n);
 // A clipped prefix can hide the actual requirement or its negation.
 // Page through full captions when the compact list cannot fit them.
 setFont(c,small?26:23,false);
 const caption=n=>(n.nickname?n.nickname+' · ':'')+(n.waiting?'Zzzz… ':n.previous?(n.en?'Last · ':'Было · '):'')+n.text;
 if(list.some(n=>n.origin||c.measureText(caption(n)).width>(small?390:354))){
  const index=Math.floor(t/5)%list.length;
  const number=group[index].j;
  const box=balloon(c,i,p,[list[index]],small,role,total,t,placed,number+1);
  box.number=number;return box
 }
 const step=4,page=Math.floor(t/4)%Math.ceil(list.length/step);
 const start=page*step,shown=list.slice(start,start+step);
 const line=small?29:27,top=small?36:32,w=small?444:408,h=top+shown.length*line+6;
 const [x,y]=placePlate(p.x,Math.max(6,p.y-48-h),w,h,placed),left=x-w/2;
 c.save();c.shadowColor='#130f0a9c';c.shadowOffsetY=4;c.shadowBlur=9;
 rect(c,left,y,w,h,11,graphite,'#fff9ec');c.shadowColor='transparent';
 rect(c,left+1,y+top,w-2,h-top-1,[0,0,11,11],'#fffefa');
 orb(c,left+19,y+top/2,7,palette[i]);c.fillStyle='#fff';c.textAlign='left';c.textBaseline='middle';
 setFont(c,small?26:22);c.fillText(fitRole(c,role,w-45-c.measureText(' ×'+total).width)+' ×'+total,left+35,y+top/2+1);
 shown.forEach((note,j)=>{
  const cy=y+top+(j+.5)*line;
  marker(c,left+20,cy,i,group[start+j].j+1,line*.39);
  setFont(c,small?26:23,false);c.textAlign='left';c.fillStyle=note.waiting?'#593887':graphite;
  let text=caption(note);
  if(c.measureText(text).width>w-54){
   while(text.length&&c.measureText(text+'…').width>w-54)text=text.slice(0,-1);
   text=text.trimEnd()+'…'
  }
  c.fillText(text,left+40,cy+1)
 });
 c.restore();
 const box=[x,y+h/2,w,h];box.rows={start,count:shown.length,top:y+top,line};return box
}
// Light from the windows fades across the floor. Keep the adjoining kitchen
// and all interactive labels independent of the office light switch.
function night(c,level,breakRoom){
 c.save();c.globalAlpha=level;
 c.beginPath();c.rect(0,0,officeWidth,1024);c.clip();
 c.globalCompositeOperation='multiply';
 const shade=c.createLinearGradient(0,0,0,1024);
 shade.addColorStop(0,'#5279be');shade.addColorStop(.10,'#304b87');
 shade.addColorStop(.47,'#283e70');shade.addColorStop(1,'#172443');
 c.fillStyle=shade;c.fillRect(0,0,officeWidth,1024);
 // The lamp bulbs are baked into the original illustration.
 for(const [x,y] of [[389,134],[946,139],[1384,133],[324,400],[1392,402],[330,690],[1379,690],[672,780],[1023,780]]){
  const bulb=c.createRadialGradient(x,y,10,x,y,49);
  bulb.addColorStop(0,'#393742');bulb.addColorStop(.53,'#797985');bulb.addColorStop(1,'#fff');
  c.fillStyle=bulb;c.fillRect(x-50,y-50,100,100)
 }
 const edge=c.createRadialGradient(765,412,284,765,412,870);
 edge.addColorStop(0,'#fff');edge.addColorStop(1,'#63607c');
 c.fillStyle=edge;c.fillRect(0,0,officeWidth,1024);
 c.globalCompositeOperation='screen';
 const sky=c.createLinearGradient(0,32,0,660);
 sky.addColorStop(0,'#83bdff46');sky.addColorStop(.4,'#649dff1a');sky.addColorStop(1,'#649dff00');
 c.fillStyle=sky;
 for(const [x,w] of [[136,98],[245,112],[368,94],[519,71],[601,107],[721,94],[827,98],[937,78],[1071,91],[1175,116],[1303,105]]){
  c.beginPath();c.moveTo(x,36);c.lineTo(x+w,36);c.lineTo(x+w-225,660);c.lineTo(x-225,660);c.fill()
 }
 if(breakRoom){
  const spill=c.createRadialGradient(1536,618,15,1536,618,225);
  spill.addColorStop(0,'#ffb85eba');spill.addColorStop(1,'#ffb85e00');
  c.fillStyle=spill;c.beginPath();c.moveTo(1536,571);c.lineTo(1290,526);
  c.lineTo(1290,710);c.lineTo(1536,665);c.fill()
 }
 c.restore()
}

function paint(c,bg,photo,visible,which='alone',progress=0,compact=false,main=false,counts=[],overlay={},time=0){
 c.save();c.drawImage(bg,0,0,1536,1024);
 const notes=overlay.notes||[],arrows=overlay.arrows||[];
 const deskRole=(i,owner=main&&i===0)=>owner?'Product owner':overlay.deskLabels?.[i]?.toUpperCase()||tags[i];
 const away=overlay.away||[],actors=new Set(visible);
 const poses=people.map((_,i)=>{
  const group=notes[i]||[];
  const stay=group.length>1||group[0]?.waiting;
  return pose(i,which,stay?0:overlay.arrived?.[group[0]?.id]??progress)
 });
 const trips=away.map((a,j)=>({...a,p:leavePose(a.i,a.elapsed??Infinity,a.slot??j,a.returning,a.route)}));
 for(const a of overlay.departures||[])trips.push({...a,exiting:true,p:exitPose(a.route,a.elapsed)});
 const fullWidth=roomWidth(trips);
 const mini=overlay.scale>0&&overlay.scale<.33;
 for(let offset=officeWidth;offset<fullWidth;offset+=kitchenWidth)kitchen(c,bg,time,offset,fullWidth);
 if(overlay.door>0)slidingDoors(c,bg,overlay.door);
 for(const {i,p,exiting} of trips)if(!actors.has(i)&&(!exiting||p.w<1)){poses[i]=p;actors.add(i)}
 const groups=poses.map((p,i)=>groupPositions(i,visible.has(i)?notes[i]||[]:[],p));
 // A live meeting moves individuals, including two people with the same role.
 // Keep everyone else's desk position and number unchanged.
 const guests=[];
 for(const {i,id,place,delay} of overlay.guests||[]){
  const p=groups[i].find(p=>p.n.id===id);
  if(!p)continue; // Still returning from the kitchen.
  const t=clamp(((overlay.arrived?.[id]??progress)-delay)/(1-delay));
  Object.assign(p,pose(i,which,t,place,[p.x,p.y]),{guest:true});
  guests.push({i,p})
 }
 const badges=[],placed=[],peers=new Map(),hits=[],routes=[];
 for(const i of actors){
  if(i<0)continue;
  const [x,y,w,h]=people[i][3],v=groups[i][0]||poses[i];
  if(v.w>=1)continue;
  c.save();c.beginPath();c.roundRect(x,y,w,h,7);c.clip();c.globalAlpha=1-v.w;
  c.drawImage(photo,x,y,w,h,x,y,w,h);
  const note=notes[i]?.[0];
  if(note)deskMotion(c,bg,photo,i,time,note.waiting?(overlay.rest?.[i]??1):0);
  c.restore()
 }
 for(const i of visible){
  const group=groups[i],v=group[0]||poses[i];
  if(v.w>0){c.save();c.globalAlpha=v.w;upper(c,photo,i,v);c.restore()}
  for(const p of group){
   if(p.n.id)peers.set(p.n.id,p);
   if(p.j&&p.guest&&p.w>0)upper(c,photo,i,p);
   else if(p.j)coworker(c,photo,i,p,time);
   const name=deskRole(i,p.n.owner||main&&i===0);
   p.hit={x:p.x,y:p.y,posture:{s:p.s,angle:p.angle,j:p.j},r:52*p.size,i,index:p.j,label:name+(group.length>1?' №'+(p.j+1):'')+(p.n.nickname?' · '+p.n.nickname:''),note:p.n};
   hits.push(p.hit)
  }
  if(group.length>1){
   c.save();
   for(const p of group)marker(c,p.x+(p.x<poses[i].x?-29:29)*p.size,p.y+23*p.size,i,p.j+1,(mini?26:compact?20:16)*p.size);
   c.restore()
  }
 }
 for(const {i,id,p:v} of trips){
  if(id)peers.set(id,v);
  if(v.w<=0)continue;
  c.save();c.globalAlpha=v.w;
  if(v.phone>.8){
   phoneUser(c,photo,i,v,time);
   if(v.s>.5)cup(c,v.x+(v.angle>0?52:-52),v.y+45)
  }else upper(c,photo,i,v);
  c.restore()
 }
 if(overlay.darkness>0)night(c,overlay.darkness,fullWidth>officeWidth);
 // Anchor edge desks first. The central desks have room to move their
 // captions inward when the QA and Reviewer goals both need several lines.
 const occupied=hits.map(({x,y,r})=>[x,y,Math.round(r*1.4),Math.round(r*1.4)]);
 const outerFirst=[...visible].sort((a,b)=>Math.abs(poses[b].x-768)-Math.abs(poses[a].x-768));
 for(const i of outerFirst){
   const desk=groups[i].filter(p=>!p.guest);
   if(!desk.length)continue;
   const role=deskRole(i);
   const box=mini?namePlate(c,i,poses[i],desk,groups[i].length,overlay.scale,time,role,occupied)
     :groups[i].length>1?groupBalloon(c,i,poses[i],desk,compact,time,role,occupied,groups[i].length)
     :balloon(c,i,poses[i],notes[i],compact,role,counts[i],time,occupied);
   if(!mini)for(const [index,{hit}] of desk.entries()){
    if(box.rows){
     const {start,count,top,line}=box.rows,j=index-start;
     if(j>=0&&j<count)hit.cap=[box[0],top+(j+.5)*line,box[2],line]
    }else if(hit.index===(box.number??0))hit.cap=box
   }
   badges[i]=box;placed.push(box);occupied.push(box)
 }
 for(const {i,p} of guests){
   const total=groups[i].length;
   const role=deskRole(i,!!p.n.owner);
   const box=mini?namePlate(c,i,p,[p],total,overlay.scale,time,role,occupied)
     :balloon(c,i,p,[p.n],compact,role,total,time,occupied,total>1?p.j+1:0);
   p.hit.cap=box;
   badges[i]??=box;placed.push(box);occupied.push(box)
 }
 for(const edge of arrows){
   if((edge.sender&&!peers.has(edge.sender))||(edge.receiver&&!peers.has(edge.receiver)))continue;
   const from=peers.get(edge.sender)||groups[edge.a][0]||poses[edge.a],to=peers.get(edge.receiver)||groups[edge.b][0]||poses[edge.b];
   const obstacles=placed.concat(groups.flat().filter(p=>p!==from&&p!==to).map(p=>[p.x,p.y,95,95]));
   c.save();
   for(const [x,y,w,h] of placed){
    c.beginPath();c.rect(0,0,fullWidth,1024);c.roundRect(x-w/2-2,y-h/2-2,w+4,h+4,16);c.clip('evenodd')
   }
   // Short paths across a crowded desk must not obscure another face or number.
   for(const p of groups.flat()){
    if(p===from||p===to)continue;
    c.beginPath();c.rect(0,0,fullWidth,1024);c.moveTo(p.x+43*p.size,p.y);
    c.arc(p.x,p.y,43*p.size,0,Math.PI*2);c.clip('evenodd')
   }
   const points=transfer(c,from,to,edge,time,compact,obstacles);
   if(points)routes.push({edge,points});
   c.restore()
 }
 for(const {i,p:v,owner,index=0,route,returning,exiting,slot,...rest} of trips){
   if(exiting&&v.y>=1024)continue;
   const label=deskRole(i,!!owner)+(rest.nickname?' · '+rest.nickname:'');
   const badge=rest.nickname||label;
   const x=Math.min(fullWidth-101,Math.max(100,v.x)),y=v.phone>.8?v.y+52:Math.max(28,v.y-75);
   c.save();if(exiting)c.globalAlpha=clamp((1000-v.y)/52);
   const size=mini?48:compact?29:22,h=size+12;
   setFont(c,size);const width=Math.min(193,c.measureText(badge).width+44);
   rect(c,x-width/2,y-h/2,width,h,12,graphite,'#ffffffaa');orb(c,x-width/2+15,y,mini?10:7,palette[i]);
   c.fillStyle='#fff';c.textAlign='center';c.textBaseline='middle';c.fillText(badge,x+8,y+1,width-32);
   const cap=[x,y,width,h];
   hits.push({x:v.x,y:v.y,posture:v,slot,exiting,r:50,i,index,label,note:{...rest,owner,away:!returning&&!exiting},cap});
   c.restore();badges[i]??=cap
 }
 for(const i of [0,1,2,3,4,5,6,7].sort((a,b)=>poses[a].u-poses[b].u)){
   if(badges[i])continue;
   c.save();if(!visible.has(i))c.globalAlpha=.86-.08*(overlay.darkness||0);
   badges[i]=badge(c,i,poses[i],compact,badges.filter(Boolean),deskRole(i),counts[i]);c.restore()
 }
 c.restore();badges.hits=hits;badges.routes=routes;return badges
}
