/* What the trades and festivals (catalog-customs.js) are set in, each drawn once as one picture: the made things of homes.js, set out, with the small stuff between them.
 * Loaded by the page and by the builders, who draw them (PW.MAKERS.setting: props.js propLater). */
(function(root){
"use strict";
const PW=root.PW,{sin,cos,round,abs,PI}=Math;
const white=[241,230,204],red=[188,52,42],gold=[232,171,68],wood=[133,84,51],
  dark=[56,46,50],iron=[82,77,84],green=[76,127,58],pink=[255,183,183],blue=[62,95,140];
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
  const lamp=(x,y)=>L.material("lantern",()=>L.rect(X+x-1,Y+y-2,X+x+2,Y+y+1,[255,187,79],"lamp"));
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
  // (made in the round: homes.js; the fair's things at the scale of the people before them)
  const set=(kind,x,size,seed,yaw)=>PW.home(L,X+x,Y,kind,{size,yaw,seed,line:1});
  const cart=x=>set("fruitcart",x+14,7,id==="harvest-home"?1:0,.35);
  const stall=x=>set("stall",x+13,7,Math.abs(x)*3+id.length,x<0?.35:-.35);
  const trunks=()=>{for(const x of [-60,58])set("greattrunk",x,5.4,x+90,.3);};
  const barn=()=>set("barn",0,6.2,3,.5);
  const stair=()=>set("stairhill",-8,7,1,.12);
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
    case "salt-raking":set("saltcones",0,7,1,.1);break;
    case "glass-growers":
      PW.crystal(L,X,Y,58,23);
      set("scaffold",0,7,1,.12);
      break;
    case "vent-eggs":
      set("ventpool",0,8,1,.1);break;
    case "lava-night":for(let i=-1;i<=1;i++)set("ashtower",i*56,i?4.4:4.2,i+3,i*-.35);break;
    case "basalt-cutters":set("basaltface",0,7,1,.3);break;
    case "apple-harvest":case "blossom-day":
      for(const a of [-51,45])PW.crown(L,X+a,Y,id==="blossom-day"?44:40,"apple",a+99,[id==="blossom-day"?pink:green],id==="blossom-day"?{season:"spring",region:"applewick"}:{season:"autumn",fruit:red,region:"applewick"});
      if(id==="apple-harvest")cart(-14);
      break;
    case "apple-fair":
      stall(-67);stall(44);garland(-43,45,-24,6);
      set("ciderpress",0,7,1,.3);break;
    case "tree-lights":case "spore-night":{
      const cap=id==="spore-night";
      for(const a of [-55,57])set(cap?"caphouse":"treehouse",a,cap?6:4.9,a+80,a<0?.3:-.3);
      for(let i=-37;i<=39;i++){   // (the rope walk between them)
        const y=-34+round(9*cos((i-1)*PI/76));
        beam(i,y,1,2);line(i,y-6,i,y-6,wood);if(i%9===0)line(i,y-6,i,y);if(i%9===0)lamp(i,y-6);
      }}break;
    case "glade-fire":case "forest-deer":trunks();break;
    case "wheel-day":
      set("bigwheel",0,6.2,2,.3);set("longtable",-56,5,2,.2);break;
    case "allotments":
      set("allotment",-32,7.4,1,.12);set("allotment",48,5.6,2,-.2);break;
    case "gantry-bees":set("beegantry",0,8,1,.12);break;
    case "first-skating":stall(-69);break;
    case "reed-harvest":set("sheaves",0,8,1,.2);break;
    case "tower-race":stair();set("tower",58,5,1,-.35);garland(-45,47,-52,14);break;
    case "chestnut-fire":set("brazier",0,8,1,.2);break;
    case "pilgrim-stair":case "monastery-bell":case "new-flags":
      stair();
      set("monastery",40,4.6,1,-.3);
      if(id==="new-flags")garland(-48,46,-64,19);
      else set("bellgate",66,7,1,-.3);
      break;
    case "transplanting":
      for(let i=-60;i<66;i+=6)line(i,-4,i-2,-8,green);
      break;
    case "ring-fire":case "chapel-bell":
      if(id==="chapel-bell")set("bellgate",-42,7,1,.3);else set("stonering",-34,5,2,.4);set("stonering",46,5,4,1.2);break;
    case "shearing":barn();set("sheeppen",4,7.4,1,.08);break;
    case "peat-cutting":set("peatstacks",0,8,1,.12);break;
    case "net-mending":beam(-78,-3,156,4);set("netrack",0,8,1,.1);break;
    case "may-dancing":set("maypole",0,8,1,.4);break;
    case "harvest-home":barn();cart(-60);garland(-60,-34,-11);set("longtable",26,7,1,.12);break;
  }
}
PW.drawKit=kit;
PW.customSetting=(id,L,X,Y)=>setting(id,kit(L,X,Y));
/* The places met along the road, set out from the same models: [across, high] of the picture, px, and what stands in it, back to front.
 * put(kind, x, px to a metre, seed, yaw, px off the ground); own(x, size, seed, yaw): one of the country's own houses; walk(x0, x1, y, sag): a rope walk between two decks. */
const PLACE={
  hamlet:[300,72,({own,put,wash,folk})=>{own(-108,5.6,1,.5);own(108,5.4,3,-.45);own(-12,6,2,.12);wash(-70,-46,13);put("well",47,7.4,1,.3);folk(62,3);}],
  windmills:[230,96,({own,put})=>{own(2,5.4,7,.2);put("windmill",-66,6,1,.35);put("windmill",74,5.4,2,.35);}],
  treetop:[316,128,({put,crown,walk})=>{for(const [x,s,sd,y] of [[-84,4.6,50,.3],[82,4.6,52,-.3],[0,5,51,.1]]){crown("maple",x,s*23,sd);put("treehouse",x,s,sd,y);}walk(-67,-18,-32,5);walk(18,65,-32,5);}],
  "stilt-village":[250,64,({put,walk})=>{for(const [x,i] of [[-96,0],[34,2],[96,3],[-32,1]])put("stilt",x,5,i+20,i%2?.3:-.25);walk(-78,-52,-11,1);walk(-12,14,-11,1);walk(54,76,-11,1);}],
  "mushroom-homes":[236,84,({put,walk})=>{put("caphouse",-78,5.4,1,.3);put("caphouse",80,5,2,-.3);put("caphouse",0,6.6,3,.1);walk(-58,-20,-20,5);walk(22,62,-20,5);}],
  "hot-spring":[210,70,({own,put})=>{own(-42,6,31,.25);put("ventpool",50,7,1,.05);}],
  watchtower:[130,96,({put})=>{put("ruinkeep",16,5.6,1,.3);}],
  circus:[250,92,({put,garland,lamp})=>{put("tent",0,8,0,.1);put("tent",-84,5,1,.3);put("wagon",62,8,0,-.2);put("wagon",100,7.4,2,.25);garland(-62,-39,-22,4);for(let i=0;i<5;i++)lamp(-60+i*5,-20+round(3*sin(PI*i/4)));}],
  market:[236,40,({put,folk})=>{for(let i=0;i<5;i++){put("stall",-88+i*44,8,i*3+1,.12*(i%3-1));}for(const [x,i] of [[-99,2],[-50,9],[-6,5],[3,17],[52,12],[78,21]])folk(x,i);}],
  fort:[236,60,({put})=>{put("fort",0,8.6,1,.05);}],
  watermill:[170,92,({put})=>{put("watermill",-16,7,1,.12);}],
  amphitheater:[200,70,({put})=>{put("amphitheater",0,8.4,1,.06);}],
  "forest-shrine":[34,26,({put})=>{put("shrine",0,11,1,.25);}],
  observatory:[90,70,({put})=>{put("observatory",0,6.4,1,.1);}],
  "lake-lighthouse":[90,84,({put})=>{put("light",0,5.6,1,.3);}],
  monastery:[110,92,({put})=>{put("crag",0,3.4,1,.2);put("monastery",0,3.2,1,.3,43);}],
  "monastery-two":[170,92,({put,walk})=>{put("crag",-46,3.2,2,.4);put("crag",46,3.6,4,-.3);put("monastery",-46,2.9,2,.3,41);put("monastery",46,3,3,-.3,46);walk(-28,28,-43,7);}],
  "monastery-tiers":[110,96,({put})=>{put("crag",0,3.4,2,.1);put("whitepagoda",0,3,1,.3,43);}],
  "floating-castle":[90,96,({put})=>{put("crag",0,3.4,51,.2);put("hallcastle",0,3.3,1,.25,43);}],
  "bridge-town":[230,98,({put})=>{for(let i=0;i<8;i++)put(["gabled","timbered","stepgable"][i%3],-84+i*24,3,i+60,.25*(i%3-1),43);put("viaduct",0,3.4,2,0);}],
  viaduct:[190,42,({put})=>{put("viaduct",0,2.7,2,0);}],
  inn:[190,104,({own,put})=>{own(-14,8.6,99,.22);put("innsign",66,9,1,.2);put("bench",-78,9,1,.3);}],
  hill:[190,150,(o)=>hill(o,8.6)], "hill-mid":[70,56,(o)=>hill(o,2.9)], "hill-far":[36,28,(o)=>hill(o,1.45)],
};
/* The place the road comes to at dusk, the same a long way off in the morning: a castle in Greenmere; elsewhere what stands at the heart of the country's towns with houses beside it. size: px to a metre */
function hill({put,own,region},size){
  if(region==="greenmere"){put("hallcastle",0,size,1,.22);return;}
  const heart=PW.heartOf(region); if(heart)put(heart,5*size,size*.9,217,-.3);else own(5.5*size,size*.9,92,-.5);
  own(-4.6*size,size*.86,82,.39);
}
/* The Old Tree, one vast oak: a forked beam under its long bough, ribbons and small bells tied where a hand can reach, a swing, a bench, a lantern. */
const FOL={spring:[[150,190,96],[186,212,120]],summer:[[86,146,70],[110,168,82]],autumn:[[214,110,50],[236,160,64]],winter:[[120,96,74]]};
for(const season in FOL)PLACE["old-tree-"+season]=[190,142,({L,X,Y,put,line,beam,oval,lamp})=>{
  PW.crown(L,X,Y,132,"oak",11,FOL[season],{bare:season==="winter",season});
  put("oldtrunk",0,season==="winter"?8:7,1,0); if(season!=="winter")for(const [x,y,h] of [[-30,-42,44],[32,-44,42],[2,-52,52]])PW.crown(L,X+x,Y+y,h,"bush",x+40,FOL[season],{season});
  beam(39,-44,3,44);line(37,-49,40,-44,wood);line(44,-49,41,-44,wood);
  for(let i=0;i<9;i++){const x=-50+i*12,y=-50+round(5*sin(i*2.1)),c=[red,gold,blue,white,pink][i%5];if(abs(x)<9)continue;line(x,y,x,y+5+i%3,c);line(x+1,y+1,x+1,y+4,c);if(i%3===0)oval(x,y+8,1,1,gold,"metal");}
  line(-36,-54,-36,-10,[200,190,160]);line(-26,-54,-26,-10,[200,190,160]);beam(-38,-10,15,2);
  put("bench",62,8,1,-.35);line(20,-46,20,-38,dark);lamp(20,-36);
}];
PLACE["night-market"]=PLACE.market;
/* A place's picture, drawn in its own country (its snow is laid on it as on any prop: props.js snowed); where its fires smoke and its sails turn goes with it, from its foot's middle. */
PW.MAKERS.place=(name,id,region,season)=>{
  const [w,h,set]=PLACE[id], X=w>>1, Y=h-1; let own=null;
  const a=PW.prop(name,w,h,L=>L.panel("wood",0,()=>{
    own=L; const k=kit(L,X,Y);
    const put=(kind,x,size,seed,yaw,up=0)=>PW.home(L,X+x,Y-up,kind,{size,yaw,seed,line:1});
    set({...k,put,region,own:(x,size,seed,yaw)=>{const K=PW.houseKinds(region,1);put(K[seed%K.length],x,size,seed,yaw);},
      crown:(kind,x,h,seed)=>PW.crown(L,X+x,Y,h,kind,seed,PW.seasonReg(region,season||"summer").fol,{region,season:season||"summer",R:PW.seasonReg(region,season||"summer")}),
      folk:(x,seed)=>PW.townsperson(L,X+x,Y,{h:14,region,seed}),
      wash:(a,b,y)=>{k.line(a,-y,b,-y);[white,red,blue].forEach((c,i)=>k.beam(a+3+i*6,-y+1,4,5,c,"cloth"));},
      walk:(a,b,y,sag)=>{for(let i=a;i<=b;i++){const j=y+round(sag*sin(PI*(i-a)/(b-a)));k.beam(i,j,1,2);k.line(i,j-5,i,j-5,wood);if((i-a)%7===0)k.line(i,j-5,i,j);}}});
  }),false);
  const at=(q)=>[q[0]-X,q[1]-Y,...q.slice(2)];
  a.smokes=(own.smoke||[]).map(at); a.hubs=(own.hubs||[]).map(at); a.beams=(own.beams||[]).map(at); return a;
};
PW.placeSize=(id)=>PLACE[id];
/* A landform of a country's own rock by itself, for a scene that needs a cliff. */
PW.MAKERS.crag=(name,kind,h,seed,region,season)=>{const w=PW.massifWide(kind,h)*2+4,R=PW.seasonReg(region,season),up=PW.massifRows(kind,h,seed,region,R);
  return PW.prop(name,w,up+3,L=>PW.massif(L,w>>1,up,kind,h,seed,region,R),false);};
/* One model by itself, for what moves on its own: a mill's wheel, a train, a flower. */
PW.MAKERS.model=(name,kind,size,seed,w,h,yaw=0)=>PW.prop(name,w,h,L=>PW.home(L,w/2,h-1,kind,{size,yaw,seed,line:1}),false);
PW.MAKERS.setting=(name,id)=>PW.prop(name,184,88,L=>L.panel("wood",0,()=>PW.customSetting(id,L,92,87)),false);
})(typeof self!=="undefined"?self:this);
