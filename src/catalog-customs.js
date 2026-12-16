/* Trades and holidays. Positions in each little scene are relative to
 * its centre at the near bank. Only the scenery is a single card. */
(function(PW){
"use strict";
const {day,dawn,dusk,night,midday,startBack,backX}=PW.EV;
const {sin,cos,round,abs,PI}=Math, tau=2*PI;
const white=[241,230,204],red=[188,52,42],gold=[232,171,68],wood=[133,84,51],
  dark=[56,46,50],iron=[82,77,84],green=[76,127,58],pink=[255,183,183],blue=[62,95,140];
const dress=PW.workDress={
  glimmerfen:[[109,139,137],[204,195,160]],
  saltglass:[white,blue],cinderveil:[dark,[201,117,65]],applewick:[blue,red],
  deepwood:[green,[53,77,46]],rustfield:[wood,iron],reedwater:[gold,wood],
  emberwood:[red,white],mycelium:[[111,69,151],[61,187,164]],frostspire:[white,red],
  skyreach:[[130,42,54],gold],jadestep:[blue,gold],bramblemoor:[[168,150,125],white],
  tidewatch:[blue,white],greenmere:[white,gold]
};
const fair=w=>day(w)&&!["rain","storm"].includes(w.weather);
const evening=w=>dusk(w)||night(w);
function date(season,n,test=fair){
  const holiday=w=>w.season===season && Math.floor(n<0?w.seasonLeft:w.seasonSince)===(n<0?-n-1:n);
  return Object.assign(w=>holiday(w)&&test(w),{holiday});
}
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
  ["glade-fire","Fire in the glade","calendar",w=>PW.isAstroDay(w.now,"december")&&evening(w)],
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
  ["ring-fire","Midsummer on the stone ring","calendar",w=>PW.isAstroDay(w.now,"june")&&dusk(w)],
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
for(const c of scenes)if(c.when.holiday){
  const [region]=c.regions;
  if(!holidays.has(region))holidays.set(region,[]);
  holidays.get(region).push(c.when.holiday);
}
// The fen's weekly lantern night has no dated procession.
PW.festivalEvening=w=>w.region==="glimmerfen"
  ? w.rhythm.day(w.now).theme.id==="festival"
  : !!holidays.get(w.region)?.some(today=>today(w));
PW.customs=scenes;

// A beam has a bevel and lengthwise grain. Round forms share the
// same ellipsoid depth and normal across cloth, fruit, iron and wool.
function kit(L,X,Y){
  function beam(x,y,w,h,c=wood,m="wood"){
    L.material(m,()=>{
      for(let j=0;j<h;j++)for(let i=0;i<w;i++){
        const nx=i===w-1?.55:i===0?-.55:0,ny=j===0?-.65:j===h-1?.5:0;
        const grain=PW.hash2(x+(w>h?i>>2:i),y+(h>w?j>>2:j),97);
        L.hit(X+x+i,Y+y+j,1-.35*(abs(nx)+abs(ny)),nx,ny,PW.ramp(c,.88+.22*grain));
      }
    });
  }
  function oval(x,y,w,h,c,m="cloth"){
    L.material(m,()=>{
      for(let j=-h;j<=h;j++)for(let i=-w;i<=w;i++){
        const a=i/(w+.25),b=j/(h+.25),z=1-a*a-b*b;
        if(z>=0)L.hit(X+x+i,Y+y+j,Math.sqrt(z)*w,a,b,c);
      }
    });
  }
  const line=(a,b,c,d,col=dark)=>L.line(X+a,Y+b,X+c,Y+d,col);
  const lamp=(x,y)=>L.rect(X+x-1,Y+y-2,X+x+2,Y+y+1,[255,187,79],true);
  function garland(a,b,y,sag=3){
    for(let i=a;i<=b;i++){
      const j=y+round(sag*sin(PI*(i-a)/(b-a)));
      line(i,j,i,j,green);
      if((i-a)%4===0)oval(i,j,1,1,[pink,gold,red][(i-a)/4%3]);
    }
  }
  return {L,X,Y,beam,oval,line,lamp,garland};
}
function setting(id,{L,X,Y,beam,oval,line,lamp,garland}){
  function wheel(x,y,r,m="wood"){
    for(let i=0;i<r*8;i++){
      const a=i*PI/(4*r),u=x+round(r*cos(a)),v=y+round(r*sin(a));
      if(i%r===0)line(x,y,u,v,iron);
      oval(u,v,r>8?1:0,r>8?1:0,wood,m);
    }
    oval(x,y,2,2,gold,"metal");
  }
  function cart(x){
    beam(x,-10,26,6);beam(x-9,-5,35,2);
    for(let i=2;i<26;i+=4)oval(x+i,-11,2,2,id==="apple-harvest"?red:gold);
    wheel(x+12,-4,4);
  }
  function stall(x){
    for(const a of [x,x+23])beam(a,-23,2,23);
    for(let a=-2;a<27;a+=4)beam(x+a,-25,4,6,a%8===2?red:white,"cloth");
    beam(x-1,-7,26,7);for(let a=2;a<22;a+=4)oval(x+a,-8,2,2,gold);
  }
  function trunks(){
    for(const x of [-62,52]){
      beam(x,-84,13,84,dark,"bark");
      for(let j=0;j<5;j++)line(x+j*3,-80,x-7+j*6,0,wood);
    }
  }
  function barn(){
    PW.masonry(L,X-18,Y-28,X+18,Y,white,{seed:12});
    beam(-12,-24,24,24,dark);
    for(let j=0;j<14;j++)beam(-8-j,j-42,16+j*2,1,wood);
    beam(-22,-29,44,2,gold);
  }
  function stair(){
    for(let i=0;i<15;i++)beam(-53+i*6,-3*i-2,6,3*i+2,[149,134,119],"stone");
  }
  if(["salt-caravan","mirror-day","transplanting","river-lights","cormorants","dragon-boats","eel-boats","boat-blessing","home-boats","first-skating"].includes(id)){
    const ice=id==="first-skating",salt=id==="mirror-day"||id==="salt-caravan";
    for(let j=0;j<14;j++){
      const w=round(88*Math.sqrt(1-((j-7)/7.5)**2));
      beam(-w,j-13,w*2,1,ice?[203,224,235]:salt?[174,207,221]:[79,145,163],ice?"ice":"water");
      for(let k=0;k<4;k++){
        const a=round((PW.hash2(j,k,31)-.5)*w*1.7);
        line(a,j-13,a+4,j-13,white);
      }
    }
  }
  switch(id){
    case "salt-raking":
      for(let x=-64;x<70;x+=27)for(let j=0;j<11;j++)beam(x-j,-10+j,2*j+1,1,white,"salt");
      break;
    case "glass-growers":
      PW.crystal(L,X,Y,58,23);
      for(const a of [-25,24])beam(a,-48,2,48);
      for(let j=-42;j<0;j+=18){beam(-28,j,56,2);line(-25,j,24,j+17,wood);}
      break;
    case "vent-eggs":
      oval(0,-4,35,4,iron,"stone");oval(0,-5,29,3,[83,164,159],"water");
      for(let i=-6;i<=6;i+=3)oval(i,-6,1,2,white,"stone");
      break;
    case "lava-night":
      for(let i=-1;i<=1;i++){
        const h=43-abs(i)*18,x=i*43;
        PW.masonry(L,X+x-16,Y-h,X+x+16,Y,iron,{seed:19+i});
        beam(x-18,-h,36,3,[176,102,64],"metal");
        for(let j=-10;j<=10;j+=10)lamp(x+j,-h+11);
        lamp(x+12,-h-1);
      }break;
    case "basalt-cutters":
      for(let j=0;j<5;j++)beam(-51+8*j,-42+5*j,8,42-5*j,iron,"stone");
      beam(12,-3,37,3);line(48,-2,53,-6);
      for(let j=0;j<3;j++)beam(15+j*10,-11,9,8,iron,"stone");
      break;
    case "apple-harvest":case "blossom-day":
      for(const a of [-51,45]){
        beam(a,-35,5,35,wood,"bark");
        for(let j=-1;j<=1;j++){
          line(a+2,-16,a+j*12,-33,wood);
          PW.leafBundle(L,X+a+j*11,Y-34-7*(1-abs(j)),15,12,id==="blossom-day"?pink:green,{seed:71+j});
        }
        for(let i=0;i<27;i++)oval(a+round(40*PW.hash01(i,43))-20,-27-round(17*PW.hash01(i,23)),1,1,id==="blossom-day"?white:red);
        if(id==="apple-harvest"){
          for(const k of [0,6])line(a+16+k,0,a+5+k,-31,white);
          for(let j=0;j<8;j++)line(a+16-j*1.4,-4*j,a+22-j*1.4,-4*j,wood);
          beam(a-11,-6,8,6,gold);
        }else beam(a-18,-3,35,4,white,"cloth");
      }
      if(id==="apple-harvest")cart(-11);
      break;
    case "apple-fair":
      stall(-67);stall(44);garland(-43,45,-24,6);
      for(const a of [-9,8])beam(a,-18,2,18);
      beam(-12,-19,24,3);beam(-8,-9,16,9);beam(-1,-24,2,17,iron,"metal");
      beam(-6,-23,12,1);beam(-7,-11,14,2);break;
    case "tree-lights":case "spore-night":{
      const cap=id==="spore-night";
      if(!cap)trunks();
      for(const a of [-55,57]){
        if(cap){beam(a-4,-49,9,49,white);oval(a,-49,23,10,[141,83,159],"fungus");}
        else {beam(a-14,-60,28,18);for(let j=0;j<9;j++)beam(a-9-j,-69+j,19+2*j,1,green);}
        beam(a-18,-42,36,3);
      }
      for(let i=-55;i<=57;i++){
        const y=-42+round(9*cos(i*PI/112));
        beam(i,y,1,2);line(i,y-6,i,y-6,wood);
        if(i%9===0)line(i,y-6,i,y);
        if(i%18===0&&!cap)lamp(i,y-6);
      }break;
    }
    case "glade-fire":case "forest-deer":trunks();break;
    case "wheel-day":
      for(const x of [-23,20])beam(x,-35,4,35,iron,"metal");
      wheel(0,-34,23,"metal");garland(-24,24,-44,14);
      beam(-42,-3,84,4,red,"cloth");break;
    case "allotments":
      for(const j of [-17,-1])beam(-72,j,144,2,iron,"metal");
      for(let j=0;j<3;j++)for(let i=-60;i<40;i+=8)oval(i,-14+6*j,3,2,green,"leaf");
      break;
    case "gantry-bees":
      for(let i=-60;i<=60;i+=30){beam(i,-42,3,42,wood,"metal");if(i<60)line(i,-40,i+30,-24,wood);}
      beam(-64,-42,130,4,wood,"metal");
      for(let i=-46;i<=46;i+=22){beam(i,-14,13,14,gold);beam(i-1,-15,15,2,white);beam(i+4,-3,6,1,dark);}
      break;
    case "first-skating":stall(-69);break;
    case "reed-harvest":
      for(let x=-60;x<65;x+=22){
        for(let i=-6;i<=6;i++)line(x+i*.55,0,x+i,-21+abs(i%4),i%2?gold:wood);
        beam(x-5,-10,11,2,dark);
      }break;
    case "tower-race":stair();PW.masonry(L,X+36,Y-66,X+64,Y,wood,{seed:42});garland(-45,47,-52,14);break;
    case "chestnut-fire":beam(-12,-10,24,2,iron,"metal");for(let i=-8;i<10;i+=3)oval(i,-11,1,1,wood);break;
    case "pilgrim-stair":case "monastery-bell":case "new-flags":
      stair();
      for(const x of [-60,33]){
        PW.masonry(L,X+x,Y-(x<0?32:61),X+x+24,Y,white,{seed:x});
        beam(x-2,x<0?-33:-62,28,4,red);
      }
      if(id==="new-flags")garland(-48,46,-64,19);
      else {beam(38,-61,15,17,dark);oval(45,-54,4,6,gold,"metal");beam(39,-50,13,2,gold,"metal");}
      break;
    case "transplanting":
      for(let i=-60;i<66;i+=6)line(i,-4,i-2,-8,green);
      break;
    case "ring-fire":case "chapel-bell":
      for(const x of [-51,-35,33,50])beam(x,-29,8,29,iron,"stone");
      if(id==="chapel-bell"){beam(-51,-34,24,6,iron,"stone");oval(-39,-25,4,5,gold,"metal");}
      break;
    case "shearing":barn();for(let x=-60;x<=60;x+=12)beam(x,-10,2,10);
      beam(-60,-9,121,2);for(let i=0;i<6;i++)oval(38+i%3*7,-4-5*(i>>1),5,3,white);break;
    case "peat-cutting":
      for(let i=-65;i<=60;i+=31)for(let j=0;j<4;j++)for(let k=0;k<4-j;k++)beam(i+k*7+j*3,-4-j*4,6,4,dark,"earth");
      break;
    case "net-mending":
      beam(-78,-4,156,5);
      for(let x=-60;x<48;x+=4){line(x,0,x+14,-12,white);line(x,-12,x+14,0,white);}break;
    case "may-dancing":beam(-1,-51,3,51);oval(0,-51,3,3,gold);garland(-9,9,-50);break;
    case "harvest-home":barn();cart(-60);garland(-60,-34,-11);beam(-20,-7,84,3);
      for(let x=-17;x<65;x+=15){beam(x,-5,2,5);oval(x,-9,3,1,gold);}break;
  }
}
function play(id,r,x,e,E,LS){
  e.entered ??= e.t;
  const t=e.t-e.entered, gy=PW.G0+1, wind=E.life?.driftAt(x,.55,4)||0;
  const cast=(key,w,h,a,b,paint,flip=false,alpha)=>{
    const name="custom-"+key;
    if(!PW.propReady(name))PW.prop(name,w,h,L=>L.panel("wood",0,()=>paint(kit(L,w/2,h-1))),false);
    const rows=-round(b);
    const water=rows>0 && rows<=13 && ["salt-caravan","mirror-day","transplanting","river-lights","cormorants","eel-boats","home-boats","boat-blessing","dragon-boats"].includes(id);
    PW.blitProp(E,name,x+round(a),gy+round(b),LS,{par:.55,flip,alpha,
      mirror:water?{rows,wind,phase:2*t+Math.floor(a/9)}:null});
  };
  cast(id,184,88,0,0,k=>setting(id,k));
  const [coat,trim]=dress[r];
  function person(a,b,i=0,action="stand"){
    const phase=t*(action==="walk"?4:1.9)+i*2.4, stride=round(sin(phase)*2);
    const bend=action==="work"?round(2-2*cos(phase)):action==="sit"?3:0;
    const step=action==="walk"?stride:0;
    const reach=action==="work"||action==="play"?stride:0;
    cast([r,i%3,step,bend,reach,action,action==="work"?id:""].join("-"),18,18,a,b,({L,X,Y,beam,oval,line})=>{
      const body=PW.ramp(coat,.8+.14*(i%3)),h=-10+bend+(abs(step)===2?1:0),lean=round(.8*bend);
      for(const s of [-1,1]){
        line(s,-4+bend,s*(1+step),-1,dark);
        beam(s*(1+step),-1,2,2,dark,"cloth");
      }
      oval(0,h+5,2,2,body);oval(lean,h+3,2,2,body);
      line(lean-1,h+3,4+lean,h+4+reach,trim);
      oval(lean,h,1,1,[227,172,124],"skin");
      if(r==="jadestep")for(let j=0;j<4;j++)line(lean-j,h-4+j,lean+j,h-4+j,gold);
      else if(r==="deepwood"){oval(lean-1,h-1,2,2,trim);line(lean+1,h,lean+1,h,[233,173,119]);}
      else if(r==="frostspire")for(const s of [-1,1])line(s,h+2,s,h+5,red);
      else if(id==="gantry-bees"){oval(lean,h,2,2,white);line(lean-1,h,lean+1,h,iron);}
      else {
        oval(lean,h-1,2,1,trim);
        if(r==="greenmere"||r==="reedwater")line(lean-4,h-1,lean+4,h-1,trim);
        if(r==="applewick"||r==="saltglass")line(lean-2,h,lean-3,h+3,trim);
        if(r==="cinderveil")line(lean,h+2,lean+1,h+2,trim);
      }
      if(action==="play"){oval(3,h+2,2,1,wood);line(1,h+4+reach,6,h-2+reach,white);}
      if(action==="work"){
        if(id==="salt-raking"){line(lean,h+3,7,0,wood);line(4,0,8,0,dark);}
        if(id==="reed-harvest"){line(4,h+4,7,h+2,white);line(7,h+2,6,h,iron);}
        if(id==="basalt-cutters"){line(3,h+4,5,h+reach,wood);beam(3,h+reach,5,2,iron,"metal");}
      }
    });
  }
  const light=(a,b,size=14,col=[1,.58,.24])=>E.light([x+a,gy+b,col,size,1]);
  function lantern(a,b){
    cast("lantern",6,6,a,b,({beam,lamp})=>{beam(-2,-5,5,6,red);lamp(0,-1);});
    light(a,b-2);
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
    light(a,-4,37+2*sin(t*4));flecks(a,-5,16,6,26,gold,.42);
  }
  function birds(){
    for(let i=0;i<9;i++){
      const f=(t*.07+i*.017)%1,wing=round(2*sin(i+7*t));
      cast("wing"+wing,10,7,-39+f*99+sin(i*13)*15,-32-48*f+9*cos(i),({L,line})=>{
        L.material("feather",()=>{for(const s of [-1,1])line(0,-2,s*4,-2+wing,dark);});
      });
    }
  }
  function animal(a,b,i,kind,flip=false){
    const cow=kind==="cow",deer=kind==="hind"||kind==="fawn",small=kind==="fawn"||kind==="sheep";
    // Phase follows ground distance. Planted feet travel back by the
    // distance the shoulders advance, then clear the ground on return.
    const ph=PW.posmod(round((a*(flip?-1:1)+i*4)*8/12),8);
    cast(kind+ph+id,32,25,a,b,({L,oval,line,beam,garland})=>{
      const h=small?6:cow?10:9,w=small?5:cow?10:8,c=kind==="sheep"?white:cow?[158,81,44]:[174,118,74];
      for(let j=0;j<4;j++){
        const f=ph*PI/4+j*PI/2,u=(j<2?-1:1)*(w-2);
        const cycle=(f/tau)%1,foot=u+round(3-12*Math.min(cycle,1-cycle)),lift=round(2*Math.max(0,-sin(f)));
        line(u,-h,u+round(cos(f)),-3,c);line(u+round(cos(f)),-3,foot,-lift,dark);
      }
      const y=-h-round(abs(sin(ph*PI/4)));
      oval(0,y,w,cow?5:small?3:4,c,"fur");
      oval(w-1,y-3,2,small?3:5,c,"fur");oval(w+1,y-(small?5:7),3,2,kind==="sheep"?dark:c,"fur");
      line(w+2,y-(small?5:7),w+2,y-(small?5:7),dark);
      if(!small)L.material(cow?"horn":"fur",()=>{for(const s of [-1,1])line(w,y-8,w+s*2,y-(cow||kind==="mule"?11:9),cow?white:wood);});
      if(cow){oval(-3,y,3,3,white);garland(-8,7,y-4);if(id==="cows-down")for(let j=-7;j<=6;j+=3)oval(j,y-3,2,1,j%2?red:gold,"leaf");oval(w,y,2,2,gold,"metal");}
      if(kind==="mule"){beam(-5,y-8,9,9,white,"cloth");beam(-2,y-8,2,9,blue,"cloth");}
      if(deer)oval(-w+1,y-1,1,2,white);
    },flip);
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
      person(a+13,b-5,i,"play");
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
    case "glass-growers":person(-17,-42,0,"work");person(13,-24,1,"work");light(0,-37,25,[.4,.8,1]);break;
    case "vent-eggs":group(2,-16,27,-6,"work");flecks(0,-9,55,34,33,white,.25);break;
    case "lava-night":for(let i=-1;i<=1;i++){group(3,i*43-10,7,-43+abs(i)*18);light(i*43,-42+abs(i)*18,42,[1,.28,.09]);}break;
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
      for(const a of [-55,57]){flecks(a,-50,48,41,36,[146,250,230],.1);light(a,-55,36,[.4,1,.8]);}break;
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
