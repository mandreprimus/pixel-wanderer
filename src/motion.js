// Whole-pixel motion. Sources stay in the sprite light cache. Only their
// placement changes as air loads the cloth or a worker reaches a destination.
(function (PW) {
"use strict";
const jobs = {
  greenmere:"rake", applewick:"pick", emberwood:"pick", glimmerfen:"gather",
  reedwater:"cut", deepwood:"gather", mycelium:"gather", bramblemoor:"herd",
  skyreach:"herd", frostspire:"herd", saltglass:"rake", jadestep:"gather",
  rustfield:"dig", cinderveil:"cut", tidewatch:"net"
};
const sources = new Map();
function source(key,w,h,draw) {
  let a=sources.get(key);
  if (!a) {
    const L=new PW.Layer(w,h);
    draw(L);
    a=L.arrays();
    sources.set(key,a);
  }
  return a;
}
function worker(region,pose,hem) {
  const key="worker/"+region+"/"+pose+"/"+hem;
  return source(key,10,4,L=>{
    const [coat,hat]=PW.workDress[region], job=jobs[region];
    const low=pose===2 && job!=="herd" && job!=="pick";
    const head=4+Number(low), hand=5+Number(pose===2);
    const reach=pose===2 ? job==="pick"?0:low?3:2 : 2;
    const dot=(m,x,y,c,nx=0,ny=0)=>L.material(m,()=>L.hit(x,y,1,nx,ny,c));
    dot("cloth",4,3,PW.mul(coat,.5));
    if(pose===1) dot("cloth",3,3,PW.mul(coat,.65));
    dot("cloth",4,2,coat,-.3);
    if(hem) dot("cloth",4+hem,2,PW.mul(coat,.82));
    if(!low) dot("skin",4,1,[199,147,109],.35);
    dot("cloth",head,+low,hat,.1,-.7);
    dot("cloth",hand,reach,coat,.5);
    if(job==="herd" || job==="dig" || job==="rake" || job==="cut") {
      const x=hand+1;
      L.panel("wood",1,()=>L.line(x,job==="herd"?0:1,x,3,[110,74,46]));
      if(job!=="herd") dot(job==="rake"?"wood":"metal",x+1,3,[89,78,69]);
    } else if(job==="net") {
      L.panel("rope",1,()=>L.line(hand+1,2,8,3,[177,141,93]));
    } else if(pose===3) {
      dot("unglazed pottery",6,2,[182,97,65],.55,-.3);
    }
  });
}
// Work down a row, then carry the load home. Time is distance at walking
// speed plus dwell per stop, so seeking or unloading a chunk needs no replay.
function task(t,seed,town) {
  const stops=town?1:4, spacing=3, speed=1.35+seed*.65;
  const dwell=1.8+seed, period=spacing/speed+dwell, length=stops*spacing;
  const u=(t+seed*37)%(period*stops+length/speed+2);
  if(u>=period*stops) return [Math.max(0,length-(u-period*stops)*speed),3,true];
  const d=(u%period)*speed;
  return [Math.floor(u/period)*spacing+Math.min(d,spacing),d>=spacing?2:Math.floor(d)%2,false];
}
// A damped hinge. Signed drag follows the relative wind. Gravity returns
// a panel to its pin in a lull. An attached array belongs to one instance.
function deflect(a,wind,dt) {
  const sw=a.cloth || (a.cloth={q:0,v:0});
  const n=Math.ceil(Math.min(.1,dt)*60);
  for(let j=0;j<n;j++){
    const h=Math.min(.1,dt)/n, relative=wind-sw.v;
    const pressure=relative*Math.abs(relative);
    sw.v+=h*(22*(pressure/(36+Math.abs(pressure))-sw.q)-6*sw.v);
    sw.q+=h*sw.v;
  }
  return Math.max(-1,Math.min(1,sw.q));
}
function textile(a,vertical) {
  const w=a[3],h=a[4],c=vertical?[190,46,50]:a[5];
  const key="cloth/"+w+"/"+h+"/"+c+"/"+vertical;
  return source(key,w,h,L=>L.material("cloth",()=>{
    for(let y=0;y<h;y++) for(let x=0;x<w;x++)
      L.hit(x,y,1,.35*Math.cos(x*1.2),-.2,vertical && y>=h-3?[232,190,80]:y===h-1?PW.mul(c,.75):c);
  }));
}
function draw(E,a,x,y,LS,h,alpha,flip){
  const kind=a[0], workerHere=kind==="work";
  if(workerHere && (LS.night>.6 || E.world.weather==="storm")) return;
  const air=E.life?.velocityAt(x,E.gbPar || PW.PAR[E.curLayer] || 1,workerHere?1:3) || 0;
  if(a.windTime!==E.t){
    a.push=deflect(a,air,E.dtLast??1/30);
    a.windTime=E.t;
  }
  const push=a.push || 0, g=E.g;
  g.globalAlpha=alpha;
  if(workerHere){
    const [dx,pose,back]=task(E.t,a[4],a[5]), hem=Math.round(push*.85);
    const s=E.sprite("work/"+a[3]+"/"+pose+"/"+hem,worker(a[3],pose,hem),LS,h,back);
    E.blit(s,Math.round(x+dx)-(back?5:4),y-3);
    return;
  }
  const vertical=kind==="banner", w=a[3], ht=a[4], dir=Math.sign(push)||1;
  const img=textile(a,vertical);
  const s=E.sprite("fabric/"+w+"/"+ht+"/"+(vertical?"banner":a[5]),img,LS,h,!vertical && dir<0);
  // Group consecutive strips at the same offset into one source rectangle.
  const n=vertical?ht:w, offset=i=>Math.round((vertical?push*ht*.23:(1-Math.abs(push))*w*.85)*(i/n)**2);
  const bx=Math.round(x)-(vertical?flip?w-1:0:dir<0?w:-1);
  for(let i=0;i<n;){
    const d=offset(i);
    let j=i+1;
    while(j<n && offset(j)===d) j++;
    if(vertical) g.drawImage(s,0,i,w,j-i,bx+d,y+i,w,j-i);
    else {
      const col=dir>0?i:w-j;
      g.drawImage(s,col,0,j-i,ht,bx+col,y+d,j-i,ht);
    }
    i=j;
  }
}
PW.movingParts={jobs,task,worker,deflect,draw};
})(self.PW);
