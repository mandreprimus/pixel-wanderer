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
      for(const a of [-25,24])beam(a,-48,2,48);
      for(let j=-42;j<0;j+=18){beam(-28,j,56,2);line(-25,j,24,j+17,wood);}
      break;
    case "vent-eggs":
      oval(0,-4,35,4,iron,"stone");oval(0,-5,29,3,[83,164,159],"water");
      for(let i=-6;i<=6;i+=3)oval(i,-6,1,2,white,"stone");
      break;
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
        beam(i,y,1,2);line(i,y-6,i,y-6,wood);if(i%9===0)line(i,y-6,i,y);if(i%18===0)lamp(i,y-6);
      }}break;
    case "glade-fire":case "forest-deer":trunks();break;
    case "wheel-day":
      set("bigwheel",0,6.2,2,.3);
      beam(-42,-3,84,4,red,"cloth");break;
    case "allotments":
      for(const j of [-17,-1])beam(-72,j,144,2,iron,"metal");
      for(let j=0;j<3;j++)for(let i=-60;i<40;i+=8)oval(i,-14+6*j,3,2,green,"leaf");
      break;
    case "gantry-bees":set("beegantry",0,8,1,.12);break;
    case "first-skating":stall(-69);break;
    case "reed-harvest":set("sheaves",0,8,1,.2);break;
    case "tower-race":stair();set("tower",58,5,1,-.35);garland(-45,47,-52,14);break;
    case "chestnut-fire":beam(-12,-10,24,2,iron,"metal");for(let i=-8;i<10;i+=3)oval(i,-11,1,1,wood);break;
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
    case "shearing":barn();for(let x=-60;x<=60;x+=12)beam(x,-10,2,10);
      beam(-60,-9,121,2);for(let i=0;i<6;i++)oval(38+i%3*7,-4-5*(i>>1),5,3,white);break;
    case "peat-cutting":set("peatstacks",0,8,1,.12);break;
    case "net-mending":beam(-78,-3,156,4);set("netrack",0,8,1,.1);break;
    case "may-dancing":set("maypole",0,8,1,.4);break;
    case "harvest-home":barn();cart(-60);garland(-60,-34,-11);beam(-20,-7,84,3);
      for(let x=-17;x<65;x+=15){beam(x,-5,2,5);oval(x,-9,3,1,gold);}break;
  }
}
PW.drawKit=kit;
PW.customSetting=(id,L,X,Y)=>setting(id,kit(L,X,Y));
PW.MAKERS.setting=(name,id)=>PW.prop(name,184,88,L=>L.panel("wood",0,()=>PW.customSetting(id,L,92,87)),false);
})(typeof self!=="undefined"?self:this);
