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
    if(!low) dot("skin",4,1,PX.material("skin").colour,.35);
    dot("cloth",head,+low,hat,.1,-.7);
    dot("cloth",hand,reach,coat,.5);
    if(job==="herd" || job==="dig" || job==="rake" || job==="cut") {
      const x=hand+1;
      L.panel("wood",1,()=>L.line(x,job==="herd"?0:1,x,3,[110,74,46]));
      if(job!=="herd") dot(job==="rake"?"wood":"metal",x+1,3,[89,78,69]);
    } else if(job==="net") {
      L.panel("rope",1,()=>L.line(hand+1,2,8,3,PX.material("rope").colour));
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
// Cloth on its pin in the wind: the engine's one law for what hangs or flies in it (reactions.js windOn), by the cloth's
// material and its length in metres. An attached array belongs to one instance.
function deflect(a,wind,dt,len=.6) {
  return PW.windOn(a.cloth || (a.cloth={}),"cloth",len,wind,dt);
}
function textile(a,vertical) {
  const w=a[3],h=a[4],c=a[5],trim=vertical?a[6]:null;   // (the caller's own colours: a flag's cloth; a banner's cloth and the trim along its foot)
  const key="cloth/"+w+"/"+h+"/"+c+"/"+trim;
  return source(key,w,h,L=>L.material("cloth",()=>{
    for(let y=0;y<h;y++) for(let x=0;x<w;x++)
      L.hit(x,y,1,.35*Math.cos(x*1.2),-.2,vertical && y>=h-3?trim:y===h-1?PW.mul(c,.75):c);
  }));
}
function draw(E,a,x,y,LS,h,alpha,flip){
  const kind=a[0], workerHere=kind==="work";
  if(workerHere && (LS.night>.6 || E.world.weather==="storm")) return;
  const pace=E.gbPar || PW.PAR[E.curLayer] || 1, air=E.life?.velocityAt(x,pace,workerHere?1:3) || 0;
  if(a.windTime!==E.t){
    const cl=deflect(a,air,E.dtLast??1/30,Math.max(.1,(kind==="banner"?a[4]:workerHere?3:a[3])/PW.CAM.pxPerM(pace)));
    a.push=cl.lean; a.flap=cl.flap; a.ph=cl.ph;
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
  const s=E.sprite("fabric/"+w+"/"+ht+"/"+(vertical?"banner/"+a[5]+"/"+a[6]:a[5]),img,LS,h,!vertical && dir<0);
  // Group consecutive strips at the same offset into one source rectangle.
  // (its flap: a ripple running out along it from the pin, a pixel at most, at the cloth's own rate in this wind)
  const n=vertical?ht:w, offset=i=>Math.round((vertical?push*ht*.23:(1-Math.abs(push))*w*.85)*(i/n)**2+(a.flap||0)*Math.sin((a.ph||0)-i*.8)*(i/n));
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
/* Anything hung or flying in the wind where it is (a flag, a pennant, a line of bunting, a kite's tail, a kerchief, a
 * lantern on a pole): the solved wind at its screen x, depth (pace) and height (hM metres), on the engine's one law
 * (reactions.js windOn) for its material and its length (lenPx at its depth). st: its own state, kept with it.
 * Returns st: lean (-1..1, +: blown toward screen right), flap (0..1), ph (rad). */
function inWind(E,st,x,pace,hM,lenPx,mat="cloth"){
  if(st.at===E.t) return st;
  const dt=st.at==null?0:Math.min(.1,E.t-st.at); st.at=E.t;
  const v=E.life?E.life.velocityAt(Math.max(0,Math.min(PW.W,x)),pace,hM):0;
  return PW.windOn(st,mat,Math.max(.05,lenPx/PW.CAM.pxPerM(pace)),v,dt);
}
/* A kite on its string (L px) from a hand at (hx, hy): flown downwind of the hand, the higher the stronger the wind at its
 * height - its line's elevation from ~20 degrees in a light air to ~70 in a fresh breeze (a kite's lift against its drag) -
 * following the wind with the lag of its own inertia (a second or so), so each gust lifts and swings it; its tail a ribbon
 * in that wind (inWind). Returns st with x, y (the kite), dir (downwind, +1 screen right) and tail(j) -> [dx, dy] of the
 * j-th bow below it. */
function kiteAt(E,st,hx,hy,L,pace=1){
  const dt=st.kt==null?0:Math.min(.1,E.t-st.kt); st.kt=E.t;
  const hM=Math.max(2,(L*.6)/PW.CAM.pxPerM(pace)), v=E.life?E.life.velocityAt(Math.max(0,Math.min(PW.W,hx)),pace,hM):0;
  st.v=st.v==null?v:st.v+(v-st.v)*Math.min(1,dt/1.2);
  const el=Math.min(1.2,.35+.1*Math.abs(st.v)), dir=st.v<0?-1:1;
  st.x=hx+dir*L*Math.cos(el); st.y=hy-L*Math.sin(el); st.dir=dir;
  const tl=inWind(E,st.tailSt||(st.tailSt={}),st.x,pace,hM,8);
  st.tail=(j)=>[-dir*j*Math.abs(tl.lean)*1.2+tl.flap*1.5*Math.sin(tl.ph-j*.7),j*2*(1-.6*Math.abs(tl.lean))+.6*j];
  return st;
}
PW.movingParts={jobs,task,worker,deflect,draw,inWind,kiteAt};
PW.kiteAt=kiteAt;
PW.inWind=inWind;
})(self.PW);
