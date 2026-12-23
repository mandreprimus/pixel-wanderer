/* Wide free overfalls. A stationary discharge profile, sampled along characteristics
 * (time since crossing the brink). All lengths in metres until projection. */
(function (root) {
"use strict";
const { PW, PX } = root;
const G = 9.81, { hash2, fbm1 } = PX;
const ramp = [[52,82,98],[66,100,114],[84,120,130],[110,148,152],[152,186,182],
  [186,214,208],[124,158,172],[168,198,208],[208,226,232],[246,248,242]];
// Reconstruct an upland snowpack and a draining reservoir from the same spells
// as the valley. Fixed world-time bins keep visits independent of frame history.
function catchment(w,s) {
  const step=6*36e5, bin=Math.floor(w.now/step);
  const key=[w.region,w.seed,bin].join("/");
  if(s.basin?.key===key) return s.basin;
  let snow=0, melt=0, rain=0, cold=0;
  for(let k=95;k>=0;k--) {
    const time=(bin-k)*step, wx=PX.countryWeather(w.region,time,w.seed);
    const T=PX.tempAt(w.region,time,w.seed,wx==="clear" ? .1 : 1);
    const upland=T-6.5, wet=wx==="storm"?2:wx==="rain"||wx==="snow"?1:0;
    if(upland<=0) snow+=wet;
    const thaw=Math.min(snow,.16*Math.max(0,upland));
    snow-=thaw;
    const retain=Math.exp(-.055-.008*Math.max(0,T));
    melt=melt*retain+thaw;
    rain=rain*retain+(upland>0?wet:0);
    cold=Math.max(0,cold*.85-T);
  }
  return s.basin={key,snow,melt,rain,cold};
}
const sat=v=>Math.max(0,Math.min(1,v));
function supply(w,s,state) {
  if(!w.region) { // Fixed-supply reference tools without a calendar.
    s.head=.5+.5*state.flow;
    for(const a of s.columns) {
      a.h=a.wall?0:a.depth*s.head;
      a.q=a.h**1.5;
      a.distance=a.wall?Infinity:0;
    }
    return 0;
  }
  const b=catchment(w,s);
  const frost=sat((b.cold-2)/14-w.temp*.06);
  const head=.28+.39*state.flow+.46*sat(b.rain/3)+1.14*sat(b.melt/2.6)+.38*frost;
  const cols=s.columns;
  for(const a of cols) {
    // Critical discharge varies as depth ^ 1.5. Rock sills share a
    // water level. Low ribs emerge first as the reservoir drains.
    const h=Math.max(0,head+a.depth-1.22-(a.sill||0));
    a.q=h**1.5;
    a.lost=a.q-Math.max(0,h-(a.obstacle||0))**1.5;
    a.q-=a.lost;
  }
  // Route intercepted discharge to open neighbours on either side.
  for(let x=0;x<cols.length;x++) if(cols[x].lost>0) {
    const outlets=[];
    for(const sign of [-1,1]) {
      let n=0;
      for(let i=x+sign;cols[i]&&n<8;i+=sign)
        if(!cols[i].obstacle && cols[i].q>0) { outlets.push(cols[i]); n++; }
    }
    for(const a of outlets) a.q+=cols[x].lost/outlets.length;
  }
  for(const a of cols) a.h=a.q**(2/3);
  // Distance to the nearest active strand controls spray deposition.
  let dist=Infinity;
  for(const a of cols) a.distance=dist=a.h>.2 ? 0 : dist+1;
  dist=Infinity;
  for(let x=cols.length-1;x>=0;x--) cols[x].distance=dist=Math.min(dist+1,cols[x].distance);
  s.head=head;
  return frost;
}
function prepare(s) {
  const stone=PX.matId("stone");
  const water = PX.matId("water"), foam = PX.matId("white water");
  s.columns.forEach((a,x) => {
    // Respect overhangs, tree crowns and bedrock on any supplied card.
    a.blocked = Uint8Array.from({length:s.card.h}, (_,y) => {
      const id = s.card.a.mid[y*s.card.w+x];
      return s.card.a.rgba[4*(y*s.card.w+x)+3]>0 && id!==water && id!==foam && id!==stone;   // (where the card is empty the water falls free, before whatever stands behind)
    });
    a.coat=[];
    for(let y=0;y<a.foot;y++) {
      const i=y*s.card.w+x, art=s.card.a;
      if(!art.rgba[4*i+3] || art.mid[i]===water || art.mid[i]===foam) continue;
      const top=y===0 || !art.rgba[4*(i-s.card.w)+3];
      if(!top && !a.wall) continue;
      a.coat.push({y,top,rock:art.mid[i]===stone,grain:.16*hash2(x,y,s.seed)+.5*fbm1(x/6,s.seed+Math.floor(y/11),2)+.34*fbm1(y/14,s.seed+Math.floor(x/4),2)});
    }
    a.scale = (a.foot - a.lip) / s.height;
    a.rib = fbm1(x / 8, s.seed + 17, 2) + .34 * fbm1(x / 2.3, s.seed + 4, 1);
    a.phase = fbm1(x / 4, s.seed + 8, 1) * 2;
    a.times = Float32Array.from({length:a.foot-a.lip}, (_,i) => Math.sqrt(2*(i+.5)/(G*a.scale)));
  });
  s.sprayTop=new Int32Array(s.card.w);
  s.sprayEnd=new Int32Array(s.card.w);
  s.vapor = new Float32Array(s.card.w*s.card.h);
  s.mist = new Uint8Array(s.card.w*s.card.h);
}
const {LipWind}=PX;
function spray(s,t,life,lo,hi) {
  const {mist,columns,card:{w,h},seed,height} = s;
  // Clear last frame's support including columns scrolled out of view.
  // Both buffers are column-major and the support covers both phases.
  const top=s.sprayTop,end=s.sprayEnd;
  for(let x=0;x<w;x++) if(end[x]>top[x]){
    mist.fill(0,x*h+top[x],x*h+end[x]);
    s.vapor.fill(0,x*h+top[x],x*h+end[x]);
  }
  top.fill(h);
  end.fill(0);
  // Cohorts of entrained air and spray. Coarse splash returns ballistically,
  // fine spray expands, takes up the wind and dilutes as it rises.
  const v = Math.sqrt(2*G*height);
  for(let x=lo;x<hi;x++) {
    const a=columns[x]; if(a.h<.08) continue;
    const wind=a.wind, power = Math.sqrt(a.h)*v;
    for(let j=0;j<2;j++) {
      if(x%(j ? 13 : 3)) continue;
      const period=j ? life : .83, tick=t/period+hash2(x,j,seed);
      for(let k=0;k<=j;k++) {
        const age=(tick-Math.floor(tick)+k)*period, rand=hash2(x,Math.floor(tick)-k,seed+3);
        const speed=power*(.12+.19*rand);
        const rise=j ? speed*age*.99 : speed*age-G*age*age/2;
        if(rise<0) continue;
        const drift=j ? a.history.displacement(age,1)*(1+rise/22) : (rand-.5)*age*4+a.history.displacement(age,.32);
        const radius=(j ? 5+age*3.6 : 1.6+age*3)*a.scale;
        const cx=x+drift*a.scale, cy=a.foot-rise*a.scale;
        const density=sat(a.q/.85)*(j ? (1-age/(2*period))*Math.min(1,age)*life*1.7 : 6*Math.min(1,(period-age)*5));
        const shear=.48*Math.tanh(wind/4), r2=radius*radius;
        for(let u=Math.max(lo,Math.ceil(cx-radius));u<=Math.min(hi-1,cx+radius);u++) {
          const half=Math.sqrt(radius*radius-(u-cx)**2);
          // Shear across a rising parcel and smaller eddies carried with it.
          // The upwind side trails below the leading edge.
          const dx=u-cx;
          const row=j ? cy-shear*dx
            +radius*(.18*Math.sin(dx*.31+rand*13+age)+.08*Math.sin(dx*.87+age*2)) : cy;
          const y0=Math.max(0,Math.ceil(row-half)), y1=Math.min(h,1+Math.floor(row+half));
          if(y1<=y0) continue;
          top[u]=Math.min(top[u],y0);
          end[u]=Math.max(end[u],y1);
          for(let y=y0;y<y1;y++) {
            const i=u*h+y, d=density*(1-(j ? 1 : .65)*(dx*dx+(y-row)**2)/r2);
            if(j) s.vapor[i]+=density>0 ? d*d/density : 0;
            else mist[i]=Math.max(mist[i],Math.round(d));
          }
        }
      }
    }
  }
}
PW.drawCurtain = function(E,LS,s) {
  const {card:c,columns,seed,height}=s;
  if(c.x==null || c.x+c.w<0 || c.x>PX.W) return;
  if(!s.mist) prepare(s);
  const {t}=E, state=E.falls.state(), frost=supply(E.world,s,state), flow=s.head;
  const life=3.35-.065*Math.max(-8,Math.min(30,E.world.temp));
  const left=E.snap(c.x), lo=Math.max(0,Math.floor(-left)-48), hi=Math.min(c.w,Math.ceil(PX.W-left)+48);
  const hz=PX.CAM.lens.hazeOf(LS,c.p);
  // Accumulate surface travel, so changing the supply cannot reset a wave.
  const dt=s.last==null ? t : t-s.last;
  s.travel=(s.travel||0)+dt*Math.sqrt(G*flow);
  s.last=t;
  // Quantized sheet normals. Fine spray takes diffuse light as the
  // directional contrast of the ribs disappears into the cloud.
  const sun=LS.sunL, palettes=[];
  for(let face=-3;face<=3;face++) {
    const colors=[];
    for(let i=0;i<=3;i++) for(const rgb of ramp) {
      colors.push(rgb.map((v,k)=>{
        const albedo=v+(ramp[8][k]-v)*(.177*i);
        const direct=sun ? sun.k*(sun.x*face*.105*(1-i*.25)-.12*(sun.y+.58)) : 0;
        return Math.min(255,Math.round(albedo*Math.min(1.15,LS.mult[k])*(1+direct)*(1-hz)+LS.haze[k]*255*hz));
      }));
    }
    palettes.push(colors);
  }
  // A single versioned sprite for both passes. Only opaque sheet and
  // dense mist write depth. Thin mist blends over what stands behind it.
  if(!s.image){
    const img=s.image=new ImageData(c.w,c.h);
    img.graw=img.data;
    img.gsrc={w:c.w,h:c.h,rgba:img.data,nrmPacked:new Uint8Array(img.data.length),
      mid:new Uint8Array(c.w*c.h).fill(PX.matId("white water")),nrmV:0};
  }
  const img=s.image, rgba=img.data, normals=img.gsrc.nrmPacked;
  rgba.fill(0);
  const gloss=PX.materialByte(PX.matId("white water"));
  let nx=128;
  function paint(x,y,w,h,col,alpha=255){
    for(let j=Math.max(0,y);j<Math.min(c.h,y+h);j++) for(let i=Math.max(0,x);i<Math.min(c.w,x+w);i++){
      const p=(j*c.w+i)*4;
      rgba[p]=col[0];rgba[p+1]=col[1];rgba[p+2]=col[2];rgba[p+3]=alpha;
      normals[p]=nx;normals[p+1]=j<columns[i].lip?24:128;normals[p+2]=128;normals[p+3]=gloss;
    }
  }
  for(let x=lo;x<hi;x++){
    const a=columns[x];
    a.wind=E.falls.lipWind(left+x,c.p,height);
    (a.history ||= new LipWind()).sample(t,a.wind);
  }
  const snow=E.world.land?.snow||0;
  spray(s,t,life,lo,hi);
  for(let x=lo;x<hi;x++) {
    if(x+left < -1 || x+left>=PX.W) continue;
    const a=columns[x], {scale,lip,foot,rib}=a;
    // Critical flow at crest, q = h u per metre of brink. The horizontal
    // velocity persists while gravity adds a vertical component.
    const depth=a.h, u=Math.sqrt(G*depth), q=PX.lipDischarge(depth);
    const ice=frost*sat((.96-depth)*2)*sat(1.3-a.distance/10);
    const icicle=ice*(5+hash2(x,33,seed)**3*29);
    const face=Math.round(3*Math.sin(a.phase*7)), colors=palettes[3+face];
    nx=128+face*14;
    // Snow collects on exposed tops. Rime accretes on rough surfaces
    // within reach of drifting spray. Above freezing the film darkens stone.
    if(snow || frost || !depth) for(const {y,top,rock,grain} of a.coat) {
      const reach=Math.exp(-a.distance/15)*sat(1.25-(foot-y)/115);
      if(top && snow && grain<.83) {
        paint(x,y-1,1,grain>.52?3:2,colors[grain>.35?9:8]);
      } else if(frost*reach*(rock?1.05:1.8)>grain) {
        paint(x,y,1,2,colors[grain<.39?8:6]);
      } else if(rock && !frost && reach>.17 && y>=lip && !depth) paint(x,y,1,1,[4,18,40],69);
    }
    const lane=Math.floor(x/3), offset=a.phase, glint=rib>.93;
    const freq=1.45+.55*hash2(lane,17,seed);
    const surfaceOffset=-s.travel*.46+offset*.23+2*hash2(Math.floor(x/28),0,seed);
    let prev=-1,start=0;
    for(let y=a.bank;y<c.h;y++) {
      let tone=-1;
      if(y>=foot) {
        const d=y-foot;
        tone=d<(2+rib*3)*sat(q/3) ? 7 : -1;
      }
      else if(a.blocked[y] || depth<.06 || (y<lip && a.obstacle)) tone=-1;
      else if(y<lip) {
        const d=lip-y, band=Math.floor((y+surfaceOffset)/2);
        const wave=hash2(Math.floor(x/24+band*3.7),band,seed);
        tone=d===1 ? (depth>.55?9:5) : d<1+depth*2 ? 5 : wave>1-.06*flow ? 8 : wave>1-.32*flow ? 6 : y<a.bank+4 ? 7 : 2;
      } else {
        const age=a.times[y-lip], speed=Math.sqrt(u*u+(G*age)**2);
        const thickness=q/speed;
        // Aeration grows with exposure and surface per volume. Adjacent
        // filaments share a pulse, stretched vertically by acceleration.
        const air=age/(age+5*thickness);
        const phase=(t-age)*freq+offset;
        const pulse=hash2(lane,Math.floor(phase),seed+42);
        const light=rib+.2*(depth-1.1)+.16*air+(pulse>.85 ? .33 : pulse<.15 ? -.18 : 0);
        tone=light<.44 ? 0 : light<.63 ? 1 : light<.82 ? 2 : light<1 ? 6 : light<1.21 ? 7 : 8;
        if(age<.6+rib*.7) tone=glint ? 9 : age<.72 ? 5 : 4;
        else if(air<.35) tone=glint ? 8 : 3;
        if(pulse>.955 && age>.6) tone=9;
        if(PX.brokenSheet(thickness,pulse)) tone=-1;
      }
      // Turbulent spreading into the lee of a dry slot, wider with age.
      if(y>=lip && y<foot && !a.wall && !depth && !a.blocked[y]) {
        const age=a.times[y-lip];
        const spread=age*(.65+1.5*hash2(x,Math.floor((t-age)*1.5),seed))*flow;
        if(a.distance<spread) tone=rib>.73?7:2;
      }
      if(frost && y>=foot && y-foot<7*frost*sat(1-depth*1.8)*sat(1.3-a.distance/20))
        tone=y===foot?7:rib>.65?9:8;
      if(ice>0 && !a.blocked[y] && y>=lip-ice*4 && y<lip+icicle)
        tone=y<lip+ice*2 ? 9 : hash2(x,24,seed)>.45 ? 8 : 7;
      const index=x*c.h+y;
      const mist=s.mist[index]=Math.max(s.mist[index],Math.min(3,Math.round(s.vapor[index])));
      if(tone<0 && mist && mist<4 && !a.blocked[y]) {
        paint(x,y,1,1,colors[8],41*mist);
      }
      if(mist>=4) tone=mist>=5 ? 9 : 8;
      else if(mist && tone>=0 && tone<8) tone+=10*mist;
      if(tone!==prev) {
        if(prev>=0) paint(x,start,1,y-start,colors[prev]);
        start=y; prev=tone;
      }
    }
    if(prev>=0) paint(x,start,1,c.h-start,colors[prev]);
  }
  // Foam parcels leaving the roller. The spreading surface current slows
  // downstream. Integrate dx/dt = U/(1+x/L) and shorten as bubbles drain.
  for(let x=lo;x<hi;x+=1) {
    const a=columns[x]; if(a.h<.12 || hash2(x,5,seed)>sat(a.q*.42)) continue;
    const clock=t/6+hash2(x,1,seed), age=(clock-Math.floor(clock))*6;
    const distance=12*(Math.sqrt(1+2*age*a.h*.48)-1);
    const y=c.y+a.foot+Math.round(distance*.78*a.scale);
    nx=128;
    paint(x+Math.round(a.history.displacement(age,0)*.23),y-c.y,Math.ceil((6-age)*1.7*sat(a.q)),1,palettes[3][age<2?9:age<4?7:6]);
  }
  const [el,az]=E.world.sun();
  if(el>0 && el<43 && LS.src?.P.sun) {
    const {cx,cy,deg}=PW.antisolar(el,az);
    const bands=[[255,80,60],[255,170,60],[250,240,100],[120,220,110],[90,150,255],[150,100,220]];
    const light=Math.min(1,Math.max(...LS.src.P.sun.D));
    for(let x=lo;x<hi;x++) for(let y=s.sprayTop[x];y<s.sprayEnd[x];y++){
      const density=s.mist[x*c.h+y];
      if(!density) continue;
      const rgb=bands[Math.round((42*deg-Math.hypot(left+x-cx,c.y+y-cy))/2)];
      if(!rgb) continue;
      const p=4*(y*c.w+x);
      for(let k=0;k<3;k++) rgba[p+k]+=(rgb[k]-rgba[p+k])*light*density*.1;
    }
  }
  img.__v=++img.gsrc.nrmV;
  E.g.drawImage(img,left,c.y);
};
})(self);
