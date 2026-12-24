/* Trades and holidays. Positions in each little scene are relative to
 * its centre at the near bank. Only the scenery is a single card. */
(function(PW){
"use strict";
const {day,dawn,dusk,night,midday,startBack,backX}=PW.EV;
const {sin,cos,round,abs,PI}=Math, tau=2*PI;
const white=[241,230,204],red=[188,52,42],gold=[232,171,68],wood=[133,84,51],
  dark=[56,46,50],iron=[82,77,84],green=[76,127,58],pink=[255,183,183],blue=[62,95,140];
const fair=w=>day(w)&&!["rain","storm"].includes(w.weather);
const evening=w=>dusk(w)||night(w);
const toNoon=w=>(12-PW.DAY_HOUR-(w.hour()+24-PW.DAY_HOUR)%24)/24;   // (days from now to the waking day's noon)
function date(season,n,test=fair){
  // (a holiday is one whole waking day, whatever hour the season itself turned at: counted at that day's noon. away: how many days until it, below 0 once past)
  const away=w=>w.season!==season?Infinity:n<0?Math.floor(w.seasonLeft-toNoon(w))+n+1:n-Math.floor(w.seasonSince+toNoon(w));
  return Object.assign(w=>away(w)===0&&test(w),{away});
}
const sunDay=(which,test)=>Object.assign(w=>PW.isAstroDay(w.now,which)&&test(w),{away:w=>PW.isAstroDay(w.now,which)?0:Infinity});   // (a solstice)
const mirror=w=>PW.seasonReg(w.region,w.scene[1]).mirror;
const scenes=[];
function country(region,entries){
  for(const [id,name,tier,when] of entries) scenes.push({id,name,regions:[region],tier,when,
    // A calendar scene has a fixed site. Do not start another copy
    // every time the walkers pass its far edge during the same feast.
    gapH:tier==="calendar"?24:undefined,
    dur:600,layer:"back",init(e,E){e.x=e.forced?E.world.camX*.55+PW.W/2:startBack(E,118);},
    draw(e,E,LS){
      const x=backX(E,e);
      if(x < -120) return false;
      if(x<PW.W+120) play(id,region,x,e,E,LS);
    }});
}
country("saltglass",[
  ["salt-caravan","A salt caravan","uncommon",w=>fair(w)&&mirror(w)],
  ["salt-raking","Salt-raking","common",w=>fair(w)&&!mirror(w)],
  ["mirror-day","The mirror day","calendar",date("winter",0,w=>mirror(w)&&fair(w))],
  ["glass-growers","Tending the glass","rare",fair]
]);
country("cinderveil",[
  ["vent-eggs","Steam from the vents","common",day],
  ["lava-night","The lava's night","calendar",date("summer",5,evening)],
  ["basalt-cutters","Basalt cutters","uncommon",fair]
]);
country("applewick",[
  ["apple-harvest","Apple harvest","common",w=>w.season==="autumn"&&fair(w)],
  ["apple-fair","The apple fair","calendar",date("autumn",5,w=>fair(w)||dusk(w))],
  ["blossom-day","Blossom day","calendar",date("spring",5)]
]);
country("deepwood",[
  ["tree-lights","The tree-houses lit","common",dusk],
  ["glade-fire","Fire in the glade","calendar",sunDay("december",evening)],
  ["forest-deer","Deer at the forest edge","common",w=>dusk(w)||dawn(w)]
]);
country("rustfield",[
  ["wheel-day","Wheel day","calendar",date("summer",4)],
  ["allotments","Allotments","common",w=>fair(w)&&w.season!=="winter"],
  ["gantry-bees","Bees in the gantries","uncommon",w=>fair(w)&&PW.EV.insects(w)]
]);
country("reedwater",[
  ["eel-boats","Eel boats at dawn","uncommon",w=>dawn(w)&&!w.land.snow],
  ["first-skating","First skating day","calendar",w=>day(w)&&w.season==="winter"&&PW.iceCover(w.region,w.now,w.seed)>=.8&&
    PW.iceCover(w.region,w.now-PW.DAY,w.seed)<.8],
  ["reed-harvest","Reed harvest","common",w=>w.season==="winter"&&day(w)]
]);
country("emberwood",[
  ["tower-race","The tower race","calendar",date("summer",6,midday)],
  ["chestnut-fire","Chestnut fire","calendar",date("autumn",4,evening)]
]);
country("mycelium",[["spore-night","Spore night","calendar",date("autumn",3,evening)]]);
country("frostspire",[
  ["cows-up","Cows going up","calendar",date("spring",-2,day)],
  ["cows-down","Cows coming down","calendar",date("autumn",2,day)]
]);
country("skyreach",[
  ["new-flags","Prayer flags changed","calendar",date("spring",0,day)],
  ["pilgrim-stair","Pilgrims on the stair","uncommon",fair],
  ["monastery-bell","The monastery bell at dusk","common",dusk]
]);
country("jadestep",[
  ["cormorants","Cormorant fishing","uncommon",dusk],
  ["transplanting","Transplanting","calendar",date("spring",4,day)],
  ["dragon-boats","Dragon-boat race","calendar",date("summer",5)],
  ["river-lights","Lantern night on the river","calendar",date("autumn",4,evening)]
]);
country("bramblemoor",[
  ["ring-fire","Midsummer on the stone ring","calendar",sunDay("june",dusk)],
  ["chapel-bell","The storm chapel's bell in the mist","rare",w=>w.weather==="fog"],
  ["shearing","Shearing","calendar",date("summer",2)],
  ["peat-cutting","Peat cutting","common",fair]
]);
country("tidewatch",[
  ["home-boats","Boats coming home","common",w=>day(w)&&w.hour()>=15&&w.hour()<19],
  ["net-mending","Mending nets","common",fair],
  ["boat-blessing","Blessing of the boats","calendar",date("spring",6)]
]);
country("greenmere",[
  ["may-dancing","May dancing","calendar",date("spring",7)],
  ["harvest-home","Harvest home","calendar",date("autumn",-2,w=>day(w)||dusk(w))]
]);
PW.CATALOG.push(...scenes);
// Evening decorations stay out after the daytime procession has passed.
const holidays=new Map();
for(const c of scenes)if(c.when.away){
  const [region]=c.regions;
  if(!holidays.has(region))holidays.set(region,[]);
  holidays.get(region).push(c.when.away);
}
// The fen's lantern night has no dated procession: it is kept whenever the Rose is full.
holidays.set("glimmerfen",[w=>Math.round((0.5-w.sky.rosePhase(w.now+toNoon(w)*PW.DAY))*PW.ROSE_CYCLE)]);
const EVE=5;                                              // days a holiday is got ready for
/* How near the people here are to a holiday of theirs: 1 on the day, a little while it is got ready for, else 0. */
PW.festive=w=>Math.max(0,...(holidays.get(w.region)||[]).map(away=>{const d=away(w);return d===0?1:d>0&&d<=EVE?.4*(1-d/(EVE+1)):0;}));
PW.festivalEvening=w=>PW.festive(w)===1;
/* Market days: every so many days, by each people's own count (docs/world/CULTURES.md), and which of them. */
const MARKETS={greenmere:[7,6],tidewatch:[6,1],jadestep:[5,2],emberwood:[8,5],glimmerfen:[9,4],bramblemoor:[11,9]};
PW.marketDay=w=>{const m=MARKETS[w.region];return !!m&&w.rhythm.day(w.now).d%m[0]===m[1];};
PW.customs=scenes;


function play(id,r,x,e,E,LS){
  e.entered ??= e.t;
  const t=e.t-e.entered, gy=PW.G0+1, wind=E.life?.driftAt(x,.55,4)||0;
  const cast=(key,w,h,a,b,paint,flip=false,alpha)=>{
    const name="custom-"+key;
    if(!PW.propReady(name))PW.prop(name,w,h,L=>L.panel("wood",0,()=>paint(PW.drawKit(L,w/2,h-1))),false);
    const rows=-round(b);
    const water=rows>0 && rows<=13 && ["salt-caravan","mirror-day","transplanting","river-lights","cormorants","eel-boats","home-boats","boat-blessing","dragon-boats"].includes(id);
    PW.blitProp(E,name,x+round(a),gy+round(b),LS,{par:.55,flip,alpha,
      mirror:water?{rows,wind,phase:2*t+Math.floor(a/9)}:null});
  };
  if(PW.propLater(E,"custom-set-"+id,"setting",id))cast("set-"+id,184,88,0,0);   // (drawn by the builders, off the page: settings.js)
  const TOOL={"salt-raking":"rake","reed-harvest":"scythe","peat-cutting":"spade","basalt-cutters":"spade","allotments":"spade","apple-harvest":"basket","vent-eggs":"basket","transplanting":"basket","glass-growers":"rake"};
  const H=14, walked=e.walked||(e.walked=new Map());   // (a person at this distance: PAR.near)
  // Steps by the ground covered: the way someone moved since the last frame turns them and moves their feet.
  const step=(key,a)=>{const w=walked.get(key)||{a,d:0,left:false};walked.set(key,w);const v=a-w.a;if(Math.abs(v)>.001&&Math.abs(v)<20){w.d+=Math.abs(v);w.left=v<0;}w.a=a;return w;};
  // One of the country's own people (folk.js), at work with the tool of it, sitting, walking, playing or standing about.
  function person(a,b,i=0,action="stand"){
    const seed=(i*7+3)%24, tool=action==="work"?TOOL[id]:action==="play"?"fiddle":null;
    const w=action==="walk"?step("p"+i,a):null, f=w?Math.floor(w.d/(H/24)): null;
    const turn=action==="work"||action==="play"?(Math.sin(t*1.9+i*2.4)>0?.35:.85)*(i%2?-1:1):null;   // (bending to it, and up)
    const phase=f==null?(turn??""):((f%10)+10)%10;
    cast(["folk",r,seed,action,tool,phase].join("-"),26,24,a,b,({L,X,Y})=>PW.townsperson(L,X,Y,{h:H,region:r,seed,tool,sit:action==="sit",f:f==null?undefined:phase,turn:turn??undefined}),!!(w&&w.left));
  }
  function lantern(a,b){
    cast("lantern",6,6,a,b,({beam,lamp})=>{beam(-2,-5,5,6,red);lamp(0,-1);});
  }
  function flecks(a,b,n,width,height,c,rate,fall=false){
    const vapour=c===white||c===iron,bee=id==="gantry-bees";
    const material=vapour?(c===white?"steam":"smoke"):bee?"fur":fall?"leaf":c===gold?"ember":"glowcap";
    for(let i=0;i<n;i++){
      const f=(t*rate+PW.hash01(i,96))%1;
      // Wind entrains a rising puff over the first part of its life.
      // It spreads and loses optical depth as the plume widens.
      const drift=wind*(f-.2*(1-Math.exp(-5*f)))*.35;
      const dx=a+width*(PW.hash01(i,24)-.5)+drift+sin(i+t)*2;
      const dy=b-height*(fall?1-f:f);
      const radius=vapour?1+Math.floor(3*f):0;
      const alpha=vapour?.38*(1-f)**2:Math.min(1,8*(1-f));
      cast(material+"-mote-"+radius+"-"+i%3,12,10,dx,dy,({L,X,Y,oval})=>{
        if(vapour)oval(0,-4,radius,radius,c,material);
        else L.material(material,()=>{
          L.hit(X,Y,1,-.25,-.5,c,!bee&&!fall);
          if(i%3===0)L.hit(X+1,Y,.6,.6,0,c,!bee&&!fall);
        });
      },false,alpha);
    }
  }
  function fire(a){
    for(let i=-3;i<=3;i++){
      const h=round(4+5*cos(i*.5)+1.6*sin(i*7+t*5));
      cast("flame"+h+"-"+abs(i%2),4,12,a+i,0,({L,X,Y})=>L.material("ember",()=>{
        for(let j=0;j<h;j++)L.hit(X,Y-j,2,0,-j/h,j<h*.42?[255,237,145]:i%2?gold:[251,98,30],true);
      }));
    }
    flecks(a,-5,16,6,26,gold,.42);
  }
  function birds(){
    for(let i=0;i<9;i++){
      const f=(t*.07+i*.017)%1,wing=round(2*sin(i+7*t));
      cast("wing"+wing,10,7,-39+f*99+sin(i*13)*15,-32-48*f+9*cos(i),({L,line})=>{
        L.material("feather",()=>{for(const s of [-1,1])line(0,-2,s*4,-2+wing,dark);});
      });
    }
  }
  // An animal of the fields (beasts.js), its feet by the ground it covers; a caravan's under its load, a herd's in its flowers.
  function animal(a,b,i,kind,flip=false){
    const w=step(kind+i,a), F=PW.BEASTS[kind==="fawn"?"hind":kind], size=(kind==="fawn"?.62:1)*H/1.6, f=Math.floor(w.d/(H/24))%F.cycle;
    cast(["beast",kind,f,id].join("-"),52,34,a,b,({L,X,Y,beam,oval,garland})=>{
      PW.figureOn(L,X,Y,F,{yaw:1.2,f,cycle:F.cycle},size,["beast",kind,f].join());
      if(kind==="cow"){garland(3,8,-9,2);if(id==="cows-down")for(let j=-6;j<=5;j+=3)oval(j,-13,1,1,j%2?red:gold,"leaf");oval(6,-6,1,1,gold,"metal");}
      if(kind==="mule"){beam(-5,-15,9,8,white,"salt");beam(-2,-15,2,8,blue,"cloth");}
    },w.d?w.left:flip);
  }
  function boat(a,b,i){
    const race=id==="dragon-boats",raft=id==="cormorants",bless=id==="boat-blessing",w=race?30:17;
    const roll=round(sin(t*1.6+i)),bow=round(2*Math.tanh(wind/16));
    b+=roll;
    cast(id+"-hull"+bow,72,32,a,b,({L,line,beam,oval,garland})=>{
      for(let j=0;j<5;j++)beam(-w+j,j-5,2*w-2*j,1,raft?gold:j===0?red:wood);
      if(raft)return;
      if(id==="eel-boats")L.material("rope",()=>line(-w,-5,-w-12,0,white));
      for(const s of [-1,1])line(s*w,-5,s*(w+2),-9,red);
      oval(w-3,-4,1,1,white);line(w-3,-4,w-3,-4,dark);
      if(race){oval(w,-10,4,2,green);line(w,-12,w-3,-15,gold);oval(18,-9,4,4,red);}
      if(bless||id==="home-boats"){
        beam(-1,-28,2,24);
        for(let j=0;j<18;j++){
          const billow=round(bow*sin(j*PI/18));
          beam(1+billow,-26+j,1+round(j*.7),1,white,"sailcloth");
        }
        if(bless)garland(-16,15,-9);
      }
    });
    person(a-5,b-4,i,"sit");
    if(race){
      person(a+13,b-5,i,"stand");
      for(let j=-3;j<=1;j++)person(a+j*6,b-3,j+4,"sit");
    }
  }
  const group=(n,start,spacing,y,action)=>{for(let i=0;i<n;i++)person(start+i*spacing,y-i%2,i,action);};
  switch(id){
    case "salt-caravan":case "cows-up":case "cows-down":{
      const dir=id==="cows-down"?-1:1,dx=dir*(t-50)*1.28;
      const caravan=id==="salt-caravan",foot=caravan?-7:0;
      for(let i=0;i<4;i++)animal(dx+dir*(i*27-44),foot,i,caravan?"mule":"cow",dir<0);
      person(dx+dir*57,foot,1,"walk");if(!caravan)birds();break;
    }
    case "salt-raking":group(4,-48,27,0,"work");break;
    case "mirror-day":group(5,-42+22*sin(t*.15),17,-5,"walk");break;
    case "glass-growers":person(-17,-42,0,"work");person(13,-24,1,"work");break;
    case "vent-eggs":group(2,-16,27,-6,"work");flecks(0,-9,55,34,33,white,.25);break;
    case "lava-night":for(let i=-1;i<=1;i++){group(3,i*43-10,7,-43+abs(i)*18);}break;
    case "basalt-cutters":group(3,-15,10,0,"work");break;
    case "apple-harvest":person(-40,-16,1,"work");person(54,-21,0,"work");person(23,0,2,"work");break;
    case "apple-fair":group(7,-19,6,0);person(-32,0,0,"play");if(dusk(E.world))for(let i=0;i<6;i++)lantern(i*16-43,-27-(t*3+i*13)%48);break;
    case "blossom-day":group(4,-55,30,0,"sit");flecks(0,0,68,140,44,pink,.17,true);break;
    case "tree-lights":for(let i=0;i<6;i++)if(t>2+i*1.4)lantern((i<3?-55:57)+i%3*8-8,-48);break;
    case "forest-deer":case "glade-fire":
      if(id==="forest-deer"){
        const a=60*sin(t*.05);animal(a,0,0,"hind",cos(t*.05)<0);animal(57*sin(t*.05-.4),0,1,"fawn",cos(t*.05-.4)<0);break;
      }
    case "ring-fire":case "chestnut-fire":
      for(let i=0;i<9;i++){const f=t*.04+i*tau/9;person(24*cos(f),-4+4*sin(f),i,"sit");}
      fire(0);if(id==="chestnut-fire")flecks(0,-10,24,7,30,iron,.23);break;
    case "wheel-day":group(6,-32,12,-1,"sit");break;
    case "allotments":group(4,-52,22,-3,"work");fire(53);break;
    case "gantry-bees":group(3,-32,30,-1,"work");flecks(0,-8,35,104,17,gold,.32);break;
    case "eel-boats":case "boat-blessing":case "home-boats":case "dragon-boats":case "cormorants":
      for(let i=0;i<(id==="cormorants"?1:id==="dragon-boats"?2:3);i++){
        const f=t*.14+i*tau/3;
        const a=id==="boat-blessing"?59*cos(f):id==="cormorants"?-14:
          id==="dragon-boats"?(i-.5)*67+18*sin(t*.17+i*.2):sin(t*.13)*21+(i-1)*44;
        boat(a,-7+4*sin(f),i);
        if(id==="cormorants"){
          lantern(a+9,-12);
          for(let j=0;j<3;j++)if(sin(f*5+j*2)>0)cast("diver",10,10,a+24+j*12,-3,({oval,line})=>{oval(0,-1,4,1,dark);line(3,-1,3,-6);line(3,-6,5,-6,gold);});
        }
      }
      if(id==="home-boats")birds();
      if(id==="dragon-boats"||id==="home-boats")group(6,24,8,0);
      break;
    case "first-skating":
      cast("sledge",24,10,33*sin(t*.4),-1,({beam,line})=>{
        beam(-8,-5,16,2);for(const a of [-6,5])beam(a,-3,2,3);
        line(-9,0,9,0);line(9,0,11,-2);
      });
      for(let i=0;i<12;i++)person(52*sin(t*.4+i*7),-5+4*cos(i),i,"walk");
      flecks(-58,-20,20,7,24,white,.3);break;
    case "reed-harvest":group(4,-51,24,0,"work");break;
    case "tower-race":case "pilgrim-stair":
      for(let i=0;i<6;i++){const f=(t*(id==="tower-race"?1.9:.62)+i*2.5)%15;person(-51+6*f,-2-3*Math.floor(f),i,"walk");}
      if(id==="tower-race")group(5,35,7,-66);break;
    case "spore-night":
      for(let j=-2;j<=2;j++)person(j*18,-33-j*j,j+2);
      for(const a of [-55,57]){flecks(a,-50,48,41,36,[146,250,230],.1);}break;
    case "new-flags":
      for(let j=0;j<14;j++){
        const f=(t*.15+j*.31)%1;
        cast("flag"+j%3,8,10,-45+7*j+wind*f,-64+18*sin(j*PI/13)+22*f,({beam})=>beam(-3,-8,6,8,[gold,blue,red][j%3],"cloth"));
      }person(38,-62);break;
    case "monastery-bell":case "chapel-bell":birds();person(18*sin(t*.2),0,1,"walk");lantern(18*sin(t*.2)+6,-5);break;
    case "transplanting":group(8,-54,14,-4,"work");break;
    case "river-lights":for(let i=0;i<12;i++)lantern((i*13+t*3)%156-78,-4+3*sin(i*11));break;
    case "shearing":for(let i=0;i<5;i++)animal(-51+12*i,-1,i,"sheep");person(18,0,0,"work");break;
    case "peat-cutting":group(3,-45,27,0,"work");break;
    case "net-mending":group(5,-52,23,0,"sit");break;
    case "may-dancing":
      for(let i=0;i<9;i++){
        const f=t*.34+i*tau/9,a=35*cos(f),b=-5+5*sin(f);
        // Four short cloth spans between the pin and the moving hand.
        // Cache by quantised tangent, so poses stay bounded.
        let px=0,py=-50;
        for(let j=1;j<=4;j++){
          const q=j/4,nx=round(a*q+3*Math.tanh(wind/14)*sin(PI*q)),ny=round(-50+(42+b)*q);
          const dx=nx-px,dy=ny-py;
          cast(["ribbon",i%3,dx,dy].join("-"),26,15,px,ny,({L,line})=>
            L.material("cloth",()=>line(0,-dy,dx,0,[red,blue,gold][i%3])));
          px=nx;py=ny;
        }
        person(a,b,i,"walk");
      }break;
    case "harvest-home":group(8,-14,10,-4,"sit");break;
  }
}
})(globalThis.PW);
