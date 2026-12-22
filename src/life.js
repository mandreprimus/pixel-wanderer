/* Pixel Wanderer: what makes the picture breathe. Wind (gusts, treetops and grass swaying, waves
 * of wind across the meadow), weather that leaves marks (wet road and puddles that reflect the sky,
 * settling snow, footprints, splashes), light from the real sun (shadows that point away from it
 * and lengthen toward evening, rim light at golden hour, light shafts, pools of lantern light on the
 * road, glints on water), depth (haze between the far layers), and the music (audio.js): the walk
 * falls into the beat, glows breathe with the bass, stars twinkle with the treble.
 *
 * The engine calls: update(dt, LS), sway(...) when drawing the near and foreground layers,
 * after(layer, LS), shadow/rim around each traveler, and fx(LS) with the effects. */
(function (G) {
"use strict";
const RIME = [214, 226, 242];   // hoar frost: small ice crystals, whiter than ice and a little blue
const RIPPLE = 0.012;   // how fast sand ripples creep against the wind over them (their crests move about a hundredth of the sand-laden air's run)
const PW = G.PW;
const { W, H, HORIZON, G0, HW, HH, clamp, hash01, hash2, v3 } = PW;
const { FEET_Y } = PW;   // (gen.js: the shared rows)
const { PATH0, PATH1 } = PW;
const mkCanvas = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
const rgb = (c, a = 1) => `rgba(${c.map((v) => Math.round(clamp(v, 0, 1) * 255))},${a})`;

// catalog entries the travelers stop and look at
const WATCH = new Set(["vista", "fireworks", "comet", "double-rainbow", "fallen-star", "leviathan", "balloons", "paper-birds", "sky-ferry", "constellation",
  "light-bridge", "moon-occult", "moonbow", "floating-castle", "antlered-giant", "new-year", "aurora-eels", "cloud-grazers"]);

// what lifts off the ground on a dry wind: loose ground (the road's kind: sand, salt, ash, a dirt track a little), the
// ground's own colour a tone toward grey so it shows against it (climate.js: dry when the ground's wet is gone and the air
// is dry)
const LOOSE = { sand: 1, salt: 1, ash: 1, flag: 0.6, dirt: 0.25, rails: 0.2, peat: 0.1 };
class Life {
  constructor(E, analyser, playing) {
    this.E = E;
    this.listen = new PW.Listener(analyser, playing);
    this.t = 0; this.gust = 0; this.U = 0; this.airX = 0; this.strength = 0;
    this.wet = 0; this.snow = 0; this.ground = new PW.Ground(E);   // the road's memory: standing water, footprints (ground.js)
    this.air = PW.Air ? new PW.Air(W, H) : null;
    this.wind3 = new PW.Wind3D({ seed: 7 });   // the air itself, solved: a coarse 3D grid round the road (wind.js) - every wind below is read from it      // smoke and steam on the one wind (air.js)
    this.art = null;
    this.stars = null;
  }

  /* ---------------------------------------------------------------- per frame */
  update(dt, LS) {
    const w = this.E.world, A = this.listen;
    this.t += dt; this.dt = dt;
    A.update(dt);
    // the wind: one air mass for everything. U is the exposed wind at ten metres in m/s, blowing
    // toward -x; gusts are a pattern carried along with the air (gustAt), so a gust that bends the
    // grass reaches the trees, the snow and the scarf in turn, and every one of them agrees.
    const em = this.E.events.mods, target = (w.wind * (em ? em.windMul : 1) + ((em && em.windAdd) || 0));   // (windMul: the day the wind stops)
    this.Uw = this.airX ? this.Uw + (target - this.Uw) * Math.min(1, dt / 20) : target;   // eases between weathers; starts settled
    // the music as a breeze: the song's swell (audio.js) lifts the air - a light air in a still hour, a little more in a
    // windy one - eased over a few seconds, so a chorus stirs the grass, the trees, the cloth, the water's glints and the
    // smoke together, each by its own material (the one air: nothing listens on its own)
    const breath = A.active ? A.swell * (5 + 0.15 * this.Uw) : 0;
    this.Um = (this.Um || 0) + (breath - (this.Um || 0)) * Math.min(1, dt / 4);
    this.U = this.Uw + this.Um;
    this.airX += this.U * PW.CAM.pxPerM(1) * dt;
    // the solved air: the day's wind in at its upwind face, turning slowly off the road's line (a quarter-hour's swing,
    // toward and away from the eye), eddies shed off the land; the grid scrolls with the camera
    // (the direction's swing is the wind's own turbulence over its speed: the spread of direction falls as 1/U, so a light
    // air wanders widely and a gale holds its line; 0.5 at a breeze of 5.5 m/s, softened below a few m/s so it stays smooth)
    const swing = Math.hypot(5.5, 3) / Math.hypot(this.U, 3);
    this.wind3.step(dt, { U: this.U, dirZ: swing * (0.35 * Math.sin(this.t * 0.0045 + 1.3) + 0.15 * Math.sin(this.t * 0.011)), camM: w.camX * PW.CAM.D0 / PW.CAM.F, t: this.t });
    if (this.shake) this.shake = Math.max(0, this.shake - dt * 1.5);   // a footfall's tremor dying away (E.quake)
    this.strength = clamp(Math.abs(this.U) / 20, 0, 1);
    this.gust = this.strength * (0.35 + 0.65 * this.gustAt(w.lead ? w.lead.x - w.camXf : W * 0.4));
    if (this.air) this.airStep(dt, LS);
    // the road gets wet in rain, dries over twenty minutes; snow settles and melts
    // the ground wet and the snow lying: the country's own, from what fell there and the warmth, sun and wind since
    // (climate.js groundWet, snowLying), eased toward (a crossing brings the next country's ground in over a minute); a
    // shower forced by a wonder wets it here and now
    const lean = w.weatherLean || null;
    const pin = w.pins?.weather;
    const q = Math.floor(w.now / 300000);
    if (this.historyQ !== q || this.historyRegion !== w.region || this.historyLean !== lean) {
      this.historyQ = q; this.historyRegion = w.region; this.historyLean = lean;
      this.history = PW.historyAt(w.region,w.now,w.seed,lean);
    }
    const flux = w.precipitation(this.E.events.mods?.forceRain,LS.canopy);
    this.snow = pin ? +(pin === "snow") : Math.min(1,this.history.snow);
    this.wet = Math.max(pin ? 0 : this.history.wet, Math.min(1,flux.rain));
    // how the rain that wet things leaned: the wind it came on at a wall's height (0.74 of the ten-metre wind) over a drop's
    // fall, 7 m/s; the weather comes from the right (held at a slant of 37 degrees: past it a wall streams all over)
    this.rainTilt = Math.min(0.75, (flux.rain > 0 ? this.U : this.history.rainWind || 0) * 0.74 / 7);
    this.raining = flux.rain > 0;
    // the music: walk in time with a steady beat; amble through quiet passages
    w.cruise = null;
    if (A.active && A.steady && A.bpm) w.cruise = clamp((PW.CHARS[w.lead?.kind]?.cycle || PW.STRIDE) * A.bpm / 120, 9, 17.5);
    if (A.active && A.quietFor > 6) w.cruise = 6;
    // Music changes future pace only. Never advance a foot without its body.
    this.ground.update(dt, this);                       // footfalls, standing water, rings (ground.js)
    // the travelers stop to look at something wonderful
    for (const e of this.E.events.active) if (WATCH.has(e.c.id) && !e.watched && e.t > 1) { e.watched = true; this.lookAt(W * 0.6, 6); }
  }
  /* The air near the road (air.js): stepped on the one wind, scrolled with the ground; and what the cold adds
   * to it - breath, a puff every couple of seconds from each who walks or stands on the road, and on a cold still
   * morning a mist lifting off the water (more over a hot spring, always). */
  airStep(dt, LS) {
    const E = this.E, w = E.world, air = this.air, cam = w.camX;
    const shift = this.airCam == null ? 0 : -(cam - this.airCam) * E.groundScale(FEET_Y); this.airCam = cam;
    air.step(dt, (x) => this.driftAt(x), shift);
    const temp = PW.tempAt ? PW.tempAt(w.region, w.now, w.seed) : 10, hot = PW.hotSpring(w.region);
    if (temp < 4) for (const t of w.cast) {
      if (t.state !== "party" || (w.hideParty && t.state === "party")) continue;
      const ph = (this.t * 0.42 + (t.kind.charCodeAt(0) % 7) * 0.13) % 1, was = t.breathPh ?? ph; t.breathPh = ph;
      if (ph < was) { const sx = t.x - w.camXf, face = t.flip ? -1 : 1;
        for (let k = 0; k < 3; k++) air.add("steam", sx + face * (3 + k * 2), FEET_Y - 13 + (k & 1), 1.1 * Math.min(1, (4 - temp) / 4)); }
    }
    // mist in the low ground: on a calm evening that has it (and after rain) it gathers from dusk, settling into
    // the hollows (air.js: heavier than the air, lying on the floor), drifting slowly with the wind, and lies through the
    // night; as the sun climbs it lifts and burns off
    // (from the air: near its dew point - climate.js - after the evening's cooling, in a calm; not a chance per country)
    const el = w.sun()[0], calm = this.strength < 0.5 && !["rain", "storm", "snow"].includes(w.weather);
    const sky = w.skyAt || PW.skyOf(w.weather), Ta = PW.tempAt(w.region, w.now, w.seed, sky === "clear" ? 0.1 : 1), hum = PW.relHumidity(Ta, PW.dewAt(w.region, w.now, w.seed, sky));
    air.floor = (x) => G0 + 4 + 9 * PW.fbm1((x + cam) / 130, 940, 2);
    air.mistRise = el > 2 ? Math.min(6, (el - 2) * 0.7) : 0; air.mistLife = el > 2 ? Math.max(0.04, 1 - (el - 2) / 10) : 1;
    if (calm && el < 2 && el > -40 && !(PW.inTown && PW.inTown(w)) && (hum >= 0.86 || this.wet > 0.5)) {
      const m = Math.min(1, (2 - el) / 6) * (1 - this.strength * 1.6);
      for (let k = 0; k < 5; k++) { const x = Math.random() * W; air.add("mist", x, air.floor(x) - 1 - Math.random() * 3, 0.5 * m); }
    }
    // sand, salt and ash on the wind: lifted off the ground where the gust is strong, in the dry countries
    const R = PW.seasonReg(w.region, w.scene[1]), loose = (LOOSE[R.path] || 0) * (this.snow > 0.2 ? 0 : 1) * clamp((0.6 - hum) / 0.3, 0, 1) * (this.wet < 0.2 ? 1 : 0);
    air.dustCol = loose > 0 ? (R.grass || R.dirt).map((v) => Math.round(v + (128 - v) * 0.3)) : null;
    if (loose > 0 && !["rain", "storm", "snow"].includes(w.weather) && this.strength > 0.35)
      for (let k = Math.floor((this.strength - 0.35) * 24 * loose + Math.random()); k > 0; k--) { const x = Math.random() * W, g2 = this.gustAt(x);
        if (g2 > 0.45) air.add("dust", x, G0 + 6 + Math.random() * (H - G0 - 14), 0.5 * g2); }
    const F = E.lakes && E.lakes.field, misty = hot ? 1 : temp < 6 && LS && LS.night < 0.7 && this.strength < 0.45 ? Math.min(1, (6 - temp) / 6) * (1 - this.strength * 2) : 0;
    if (F && misty > 0) for (let k = 0; k < 6; k++) {
      const r = Math.floor(Math.random() * 40), y = G0 + 3 + r, wx = Math.floor(cam + W / 2 + (Math.random() - 0.5) * W / E.groundScale(y));
      if (F.wet(wx, r)) air.add("steam", E.groundX(wx - cam, y), y - 1, 0.8 * misty);
    }
  }
  /* How gusty the air is at screen x (art px), 0..1, for a thing at pace z and h metres up (the ground's, z 1 and 2 m,
   * unless told): the solved wind's speed there against the day's mean at that height (0.5 the mean, 1 half again as
   * strong, 0 a lull). */
  gustAt(sx, z = 1, h = 2) {
    const v = this.velocity3At(sx, z, h), m = this.wind3.mean(h);
    return m < 0.05 ? 0 : clamp(0.5 + (Math.hypot(v[0], v[2]) / m - 1) * 1.2, 0, 1);
  }
  /* The wind where a thing is: screen x sx (art px), at pace z, h metres above the land - [along the road (+: toward
   * screen right), up, away from the eye], m/s. From the solved grid (wind.js). */
  velocity3At(sx, z = 1, h = 2, out = this._v3 || (this._v3 = [0, 0, 0])) {
    const C = PW.CAM, d = C.D0 / Math.max(0.02, z), X = this.E.world.camX * C.D0 / C.F + (sx - W / 2) * d / C.F;
    return this.wind3.at(X, h, d, out);
  }
  // Signed m/s, positive toward screen right: the solved wind along the road where the thing is.
  velocityAt(sx, z = 1, h = 2) { return this.velocity3At(sx, z, h)[0]; }
  airV3(sx, z = 1, h = 2) { return this.velocity3At(sx, z, h)[1]; }   // (the air's rise, m/s: fx.js)
  driftAt(sx, z = 1, h = 2) { return this.velocityAt(sx,z,h)*PW.CAM.pxPerM(z); }
  // Local headwind for articulated props (m/s). FX needs road px/s
  // and projects them once by the particle's pace.
  airAt(sx) { return -this.velocityAt(sx); }
  /* How far the air has carried what rides it, in px at pace z, h metres up: the road's run of air (airX, px at pace 1)
   * scaled to its depth (a px there is z of the road's) and to the wind at its height (the log profile velocityAt
   * uses) - a fog bank on the far hills, a rain curtain under its cloud, ice motes in the air, each by where it is. */
  airDrift(z = 1, h = 2) { const prof = (q) => Math.max(.3, Math.min(1.6, Math.log(Math.max(.15, q) / .1) / Math.log(100))); return this.airX * z * prof(h) / prof(2); }
  airAt3(sx,z=1,h=2) { return -this.velocityAt(sx,z,h)*PW.CAM.pxPerM(1); }
  shakeAt(x) { return (this.shake || 0) / (1 + ((x - (this.shakeX ?? W/2))/120)**2); }
  lookAt(x, s) { const w = this.E.world; if (w.piece) return; w.holdFor(s); this.look = { x, until: this.t + s }; }
  facing(t, sx) { return this.look && this.look.until > this.t && t.state === "party" ? this.look.x < sx : null; }
  /* How much brighter glowing things are right now: they breathe with the song - mostly its slow swell, a small lift on
   * each beat (speed <-> degree: the beat's change is small and quick, the swell's larger and slow). */
  glowBoost() { const A = this.listen; return A.active ? 1 + 0.12 * A.pulse + 0.1 * A.bass + 0.3 * A.swell : 1; }
  /* The day's golden-hour palette, nudged toward the playing album's cover. */
  tintDay(dayp) {
    if (!this.art) return dayp;
    const mix = (p, c) => p.map((v, i) => Math.round(v + (c[i] - v) * 0.4));
    return Object.assign({}, dayp, { dawn: [mix(dayp.dawn[0], this.art[0]), mix(dayp.dawn[1], this.art[1])], dusk: [mix(dayp.dusk[0], this.art[0]), mix(dayp.dusk[1], this.art[1])] });
  }

  /* ---------------------------------------------------------------- wind on the layers */
  // Each branch samples the advected pressure field at its own tip.
  // Integrate once even when a clearing draws the same chunk in slices.
  sway(c,x,z,y0=0){
    if(!c.branch || !c.boughs?.length) return null;
    if(c.swayTime===this.t) return c.windRects;
    c.swayTime=this.t;
    if((c.swayTurn=(c.swayTurn??-1)+1)&1) return c.windRects;   // (every other frame: a bough's beat is a second or so; what it missed is stepped with the next)
    let changed=false, moving=false;
    for(const b of c.boughs){
      const v=this.velocityAt(x+b.x,z,Math.max(1,(b.root-b.y)/PW.CAM.pxPerM(z)));
      const force=v*Math.abs(v), target=b.travel*force/(80+Math.abs(force));
      let dt=Math.min(.2,2*(this.dt||0)), d=b.d??target, u=b.u||0;
      while(dt>0){
        const h=Math.min(.02,dt);
        u+=h*b.omega*(b.omega*(target-d)-.94*u);
        d+=h*u; dt-=h;
      }
      const shift=Math.round(d);
      changed ||= shift!==b.shift;
      moving ||= !!shift;
      b.shift=shift; b.d=d; b.u=u;
      // Release from a real exposed sample. From here the ordinary FX
      // integrator handles drag, camera travel, landing and re-entrainment.
      const fx=this.E.fx, sx=x+b.x+shift;
      if(!b.wood && fx?.amb && fx.amb.length<500 && z>=.5 && sx>=0 && sx<W &&
         Math.abs(v)>7 && hash2(Math.floor(this.t*1000),Math.round(b.x*73+b.y),281)<this.dt*.006){
        const i=Math.round(b.y)*c.w+Math.round(b.x);
        if(c.leaf?.[i] && c.branch[i] && c.boughs[c.branch[i]-1]===b){
          const k=HW/W, m=PW.CAM.pxPerM(z)*k;
          fx.amb.push({x:sx*k,y:(y0+b.y)*k,col:Array.from(c.rgba.subarray(i*4,i*4+3)),
            cam:z,z,land:(y0+b.root)*k,vx:v*m*.3,vy:m,dx:0,drag:1,follow:1,
            life:40,settles:1,look:"flake",ph:b.x});
        }
      }
    }
    if(!moving) return c.windRects=null;
    if(!changed && c.windRects) return c.windRects;
    // Coalesce neighbouring spans with the same displacement. Reuse
    // the same source rectangles for lighting, the rim and the G-buffer.
    // The branch mask is immutable. Cache its runs once, so a
    // changed spring never requires visiting every pixel of the sky.
    if(!c.windRuns){
      const runs=[];
      for(let y=0;y<c.h;y++){
        const row=y*c.w;
        for(let a=0;a<c.w;){
          const id=c.branch[row+a];
          let b=a+1;
          while(b<c.w && c.branch[row+b]===id)b++;
          runs.push(b,id);
          a=b;
        }
      }
      c.windRuns=Uint32Array.from(runs);
    }
    const rects=[],above=[],runs=c.windRuns;
    let i=0;
    for(let y=0;y<c.h;y++){
      let start=0,prev=0,leftEdge=-Infinity;
      for(let a=0;;){
        const b=a<c.w && c.boughs[runs[i+1]-1];
        const dx=b ? b.wood ? Math.round(b.d*clamp(((b.root-y)/b.h-.52)*2.5,0,1)) : b.shift : 0;
        if(a===c.w || dx!==prev){
          if(a>start){
            // Extending into the next row is safe unless an earlier
            // span there has shifted over this one (painter order).
            const last=above[start];
            if(last && last[2]===a && last[4]===prev && last[3]===y && leftEdge<=start+prev)last[3]++;
            else {
              const r=[start,y,a,y+1,prev];
              rects.push(r); above[start]=r;
            }
            leftEdge=Math.max(leftEdge,a+prev);
          }
          if(a===c.w)break;
          start=a;prev=dx;
        }
        a=runs[i];i+=2;
      }
    }
    return c.windRects=rects;
  }
  drawBoughs(img,x,y,rects,end=Infinity){
    const g=this.E.g, left=this.E.snap(x);
    for(const [a,t,b,bot,dx] of rects){
      if(t>=end) break;
      const h=Math.min(bot,end)-t;
      g.drawImage(img,a,t,b-a,h,left+a+dx,y+t,b-a,h);
    }
  }
  // A crown is a volume: where a bough swings off its place, the leaves behind it show, not the sky. So under the moving
  // boughs the crown's inside is drawn where it stands - each row between its outermost leaves, two pixels in - and the
  // silhouette's edge still moves with the boughs; the seams between boughs never open onto what is behind the tree.
  underlay(img,x,c,y0=0,end=Infinity){
    let sp=c.rowSpan;
    if(!sp){ sp=c.rowSpan=new Int16Array(c.h*2).fill(-1);
      for(let y=0;y<c.h;y++){ let a=-1,b=-1; for(let i=0;i<c.w;i++) if(c.branch[y*c.w+i]){ if(a<0)a=i; b=i; } sp[y*2]=a; sp[y*2+1]=b; } }
    const g=this.E.g, left=this.E.snap(x);
    for(let y=0;y<Math.min(c.h,end);y++){ const a=sp[y*2]+2, b=sp[y*2+1]-2; if(sp[y*2]<0||b<a) continue;
      g.drawImage(img,a,y,b-a+1,1,left+a,y0+y,b-a+1,1); }
  }
  // The whole tree, including its upper wood, moves by branch.
  drawNear(img, x, runs, c, rigid = c && c.rigid) {
    img.gnote = 1;                                      // (in the G-buffer as its piece: engine.drawLayer)
    if(c?.branch && !rigid){
      const rects=this.sway(c,x,PW.PAR.near);
      const paint=cv=>rects?this.drawBoughs(cv,x,0,rects):this.E.blitRuns(cv,runs,x);
      if(rects) this.underlay(img,x,c);
      paint(img);
      if(this.strength>.1 && c.leaf && c.rform && !PW.off?.has("flutter")){
        // The gust turns the leaves: blown downwind, they tip toward the light where the sun is on the downwind side
        // (the even sets) and away from it where it is upwind (the odd); the stronger the air at this tree, the more of
        // its leaves are turned at once (0-3 of the three sets), and which of them changes as they flutter.
        const fl=this.flicker(c), v=this.velocityAt(x+c.w/2,PW.PAR.near,6), sl=this.E.lsLast&&this.E.lsLast.sunL;
        const n=Math.min(3,Math.round(Math.max(0,Math.abs(v)-3)/4*(0.4+0.8*this.gustAt(x+c.w/2,PW.PAR.near,6))));
        const par=sl&&Math.sign(sl.x)===Math.sign(v)?0:1, start=Math.floor(this.t*(1+4*this.strength))%3;
        for(let j=0;j<n;j++){const f=fl[((start+j)%3)*2+par]; if(f) paint(f);}
      }
      return;
    }
    this.E.blitRuns(img,runs,x);
  }
  /* A near chunk's six sets of turning leaves, as they look in this light: for each, the leaves of that set whose tone
   * changes when tilted (half the sets toward the light, half away), in that tone - the lit image's own colour moved
   * along its ramp by the ratio of the tones. Remade when the chunk is re-lit. */
  flicker(c) {
    // (the light's direction to a thousandth: the sun's own moves a hair every frame, and six pictures a piece with it)
    const LS = this.E.lsLast, sl = LS && LS.sunL, lh = sl ? Math.hypot(sl.x, sl.y) : 1, lx = sl ? sl.x / lh : 0, ly = sl ? sl.y / lh : 0, key = c.tk + "|" + (sl ? lx.toFixed(3) + "," + ly.toFixed(3) : "-");
    if (c.flk && c.flk.key === key && c.flk.sets.every((f) => !f || !f.isLit || f.chip.t)) return c.flk.sets;   // (one let go for room - chiplight sweep, recycle - is made again)
    if (!sl || !c.tinted) { c.flk = { key, sets: [] }; return c.flk.sets; }
    const { w, h, leaf, rule, rform } = c;
    if (c.tinted.isLit) return this.flickerChip(c, key, lx, ly);
    const rd = this.flkCv || (this.flkCv = document.createElement("canvas")); rd.width = w; rd.height = h;
    const rg = rd.getContext("2d", { willReadFrequently: true }); rg.clearRect(0, 0, w, h); rg.drawImage(c.tinted, 0, 0);
    const lit = rg.getImageData(0, 0, w, h).data, sets = [];
    for (let s = 0; s < 6; s++) {
      const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
      const cg = cv.getContext("2d"), img = cg.createImageData(w, h), d = img.data, toward = s % 2 === 0;
      let n = 0;
      for (let i = 0; i < w * h; i++) {
        const ru = rule[i], q = PW.hash2((i % w)>>1, Math.floor(i/w)>>1, 900);
        if (!leaf[i] || !ru || ru > 11 || ru === 6 || ru === 7 || ru === 9 || !lit[i * 4 + 3] || q <= 0.88 || Math.floor((q - 0.88) / 0.02) !== s) continue;
        const fx = rform[i * 2] / 32000, fy = rform[i * 2 + 1] / 32000, t0 = PW.leafTone(fx * 1.2, fy * 1.2, lx, ly, ru);
        const k = toward ? 0.55 : -0.55, t1 = PW.leafTone((fx + lx * k) * 1.2, (fy + ly * k) * 1.2, lx, ly, ru);   // the leaf tilted toward the light, or away
        if (t1 === t0) continue;
        const cc = PW.ramp([lit[i * 4], lit[i * 4 + 1], lit[i * 4 + 2]], t1 / t0);
        d[i * 4] = cc[0]; d[i * 4 + 1] = cc[1]; d[i * 4 + 2] = cc[2]; d[i * 4 + 3] = 255; n++;
      }
      cg.putImageData(img, 0, 0); sets.push(n ? cv : null);
    }
    c.flk = { key, sets };
    return sets;
  }
  /* The same on the chip (chiplight.js flicker), from the piece's lit picture there: which set each leaf is in and its two
   * tones worked out here once for the light's direction (a plane of bytes), the six pictures made on the chip whenever
   * the piece is lit again. */
  flickerChip(c, key, lx, ly) {
    const chip = this.E.chip, { w, h, leaf, rule, rform } = c, dk = lx.toFixed(3) + "," + ly.toFixed(3), TI = { 0.58: 0, 0.72: 1, 1: 2, 1.2: 3 };
    let pl = c.flkPlane;
    if (!pl || pl.dk !== dk) {
      if (pl) chip.dropPlane(pl);
      const px = new Uint8Array(w * h * 2), has = [0, 0, 0, 0, 0, 0];
      for (let i = 0; i < w * h; i++) {
        const ru = rule[i], q = PW.hash2((i % w)>>1, Math.floor(i/w)>>1, 900);
        if (!leaf[i] || !ru || ru > 11 || ru === 6 || ru === 7 || ru === 9 || q <= 0.88) continue;
        const s = Math.floor((q - 0.88) / 0.02); if (s > 5) continue;
        const fx = rform[i * 2] / 32000, fy = rform[i * 2 + 1] / 32000, t0 = PW.leafTone(fx * 1.2, fy * 1.2, lx, ly, ru);
        const k = s % 2 === 0 ? 0.55 : -0.55, t1 = PW.leafTone((fx + lx * k) * 1.2, (fy + ly * k) * 1.2, lx, ly, ru);   // the leaf tilted toward the light, or away
        if (t1 === t0) continue;
        px[i * 2] = s + 1; px[i * 2 + 1] = TI[t0] * 4 + TI[t1]; has[s]++;
      }
      pl = c.flkPlane = { dk, px, has, t: null };
    }
    const old = c.flk && c.flk.sets || [], sets = [];
    for (let s = 0; s < 6; s++) sets.push(pl.has[s] ? chip.flicker(c.tinted, pl, s, old[s]) : (old[s] && chip.drop(old[s]), null));
    c.flk = { key, sets };
    return sets;
  }
  /* The foreground: the tall grass is drawn in whole wind poses (regions.js fg, "fg@pose": the tip's
   * push in pixels), switched as the wind changes, so every blade stays in one piece; the leaves
   * overhanging the top drift as one mass. */
  get fgPose() {
    if (PW.off && PW.off.has("fgposes")) return 0;
    const v=this.velocityAt(W/2,1,.6), raw=5*v*Math.abs(v)/(18+v*v);
    if (this._pose === undefined || Math.abs(raw - this._pose) > 0.75) this._pose = Math.max(-5, Math.min(2, Math.round(raw)));
    return this._pose;
  }
  drawFg(img, x, runs) {
    img.gnote = 1;
    const E = this.E, top = 60, st = this.strength, gF = this.gustAt(W * 0.5);
    const leaf = -st * (0.4 + 1.2 * gF) + (0.3 + st * 0.5) * Math.sin(this.t * 2 * Math.PI * 0.25);
    E.blitRuns(img, runs, x, 0, top, Math.round(leaf));
    E.blitRuns(img, runs, x, top, H);
  }

  /* ---------------------------------------------------------------- after each layer */
  after(name, LS) {
    const w = this.E.world, g = this.E.g, E = this.E;
    // (the air between the layers and the fog lying low: each pixel's own, by its distance and height - gpass air)
    if (name === "far") {
      this.rainShafts(LS);
    }
    // (the sun's or moon's path on open water: the mirrors' glitter on the chip, gpass mirrorCol, from where it stands)
    if (name === "ground") { if (!this.surfaced) this.surface(LS); this.drawDrops(LS); this.insects(LS); }   // what is in the air over it: clumps of snow falling off the boughs, moths at the lights, bees at the flowers
  }
  /* What lies on the ground's own surface: drawn once a frame with the ground, after its pieces and before anything that
   * stands on it (engine.drawLayer, before the standers) - so a house, a tree or a walker in front of it hides it. Drawn
   * after everything, the rime lay over the town's walls and doors as a pale stone pattern, and the snow, the wet and the
   * grass's bands over whatever stood on those rows. (The clouds' shadows: engine.cloudShadows.) */
  surface(LS) {
    this.surfaced = true; this.grassWaves(LS); this.road(LS); this.dew(LS);
  }
  /* Rain in the distance: grey curtains hanging from the cloud base to the far hills, slanted by the
   * wind and carried along with the clouds (on rainy and stormy days, and in showers about to come). */
  rainShafts(LS) {
    if (PW.off && PW.off.has("shafts")) return;
    const w = this.E.world, g = this.E.g;
    const k = w.weather === "storm" ? 1 : w.weather === "rain" ? 0.75 : w.weather === "overcast" && w.nightFlag("showers", 0.35) ? 0.45 : 0;
    if (!k) return;
    const c = v3(LS.top, LS.haze, 0.5).map((v) => v * 0.8 * LS.gradeK), top = H * 0.2, bot = HORIZON + 12, slant = this.U * 0.04;
    const drift = w.camX * 0.1 + this.airDrift(0.1, 800), sp = 230;   // (under their clouds, out over the far land)
    // each curtain drawn once into its own picture (its streaks, its fall-off down its height, its slant) and laid with its
    // slow breathing as the alpha: redrawn only when its colour or slant has moved a step (a path of rects
    // every two rows cost 3-7 ms a frame)
    const RC = this.rainCv || (this.rainCv = new Map()), sl = Math.round(slant * 40) / 40, ck = c.map((v) => v >> 2).join(",") + "|" + sl;
    if (RC.size > 24) RC.clear();
    for (let i = Math.floor(drift / sp) - 1; i < Math.floor(drift / sp) + W / sp + 2; i++) {
      if (hash01(i, 851) > 0.6) continue;
      const cx = i * sp + hash01(i, 852) * 120 - drift, wd = 30 + hash01(i, 853) * 50, hh = Math.ceil(bot - top), lean = sl * hh, pad = Math.ceil(Math.abs(lean)) + 2;
      let e = RC.get(i); if (!e || e.k !== ck) {
        const cv = (e && e.cv) || mkCanvas(Math.ceil(wd) + 2 * pad + 2, hh + 2), cg = cv.getContext("2d"); cv.gnote = 1;   // (translucent: not a surface)
        cg.clearRect(0, 0, cv.width, cv.height);
        for (let y = 0; y < hh; y += 2) { const f = y / (bot - top), a = 0.22 * Math.sin(Math.PI * Math.min(1, f * 1.4)), x0 = pad + wd / 2 - y * sl;
          cg.fillStyle = rgb(c, a); cg.beginPath();
          for (let x = 0; x < wd; x += 2) if (hash01(i * 97 + x, 854) > 0.25) cg.rect(Math.round(x0 + x - wd / 2), y, 1, 2);
          cg.fill(); }
        RC.set(i, e = { cv, k: ck });
      }
      const ga = g.globalAlpha; g.globalAlpha = ga * k * (0.7 + 0.3 * Math.sin(this.t * 0.7 + i));
      g.drawImage(e.cv, Math.round(cx - wd / 2 - pad), Math.round(top)); g.globalAlpha = ga;
    }
  }
  /* Dew on the meadow after a clear night: points of light in the grass, each catching the low sun
   * for a moment, gone by the time the sun is well up. Fixed in the world, so the camera passes them. */
  dew(LS) {
    if (PW.off && PW.off.has("dew")) return;
    const w = this.E.world, g = this.E.g, el = w.sun()[0];
    // (formed where the night took the grass to the air's dew point above freezing - frostState; seen only as the low sun
    // catches it)
    if (el < 0 || el > 14 || w.weather !== "clear" || this.snow > 0.2) return;
    const dw = this.frostState().dew; if (dw < 0.3) return;
    const sd = this.shadowDir(LS);                     // the sun takes the dew first where it reaches
    const k = Math.min(1, el / 3) * Math.min(1, (14 - el) / 6), sp = 3, i0 = Math.floor((w.camX - W) / sp) - 1;   // (the far verge shows more of the ground)
    // each drop a round little lens: it flashes when the sun, it and the eye line up (the stage's facet rule, a drop's
    // curve standing in for a facet's face: wide), so the sparkle runs along the verge as the wanderer walks
    for (let i = i0; i < i0 + 3 * W / sp + 2; i++) {
      const h = hash01(i, 861); if (h < 0.5) continue;
      const y = G0 + 4 + Math.floor(hash01(i, 862) * (H * 0.835 - G0 - 6)), x = this.E.groundX(i * sp + h * 2 - w.camX, y);   // on the receding verge
      if (x < 0 || x >= W) continue;
      if (el > 5 && sd && this.E.inShade(x, y, sd, 0, [0]) < 0.3 && h < 0.5 + el / 28) continue;   // dried off already where the sun has been
      const tw = this.E.facet(x, y, i, LS, 120); if (tw < 0.05) continue;
      g.fillStyle = `rgba(255,252,236,${(k * tw * 0.8).toFixed(3)})`;
      g.fillRect(Math.round(x * this.E.S) / this.E.S, y, 1, 1);
    }
  }
  /* The ground wet: darker where water has soaked it, in cells of the world (4 x 2 art px). It does not dry
   * evenly - the high spots and the sunlit ones first, the hollows and the shade last (where the puddles were) - and while
   * it rains the ground under the near trees' crowns stays dry (the crown's own footprint, straight below it: inShade with
   * the light overhead). Two steps of darkness, whole cells: never a smooth wash. */
  wetGround(LS) {
    const E = this.E, w = E.world, g = E.g; if (this.wet < 0.04 || this.snow > 0.4 || (PW.off && PW.off.has("wetground"))) return;
    const raining = ["rain", "storm"].includes(w.weather) || (E.events.mods && E.events.mods.forceRain), sd = this.shadowDir(LS), sun = sd ? Math.min(1, sd.alpha / 0.7) : 0;   // (how sunny: the direct light's share)
    const over = { dir: 1, len: 0, ax: 0, ay: 1.2, alpha: 1 }, cam = w.camX, P0 = PW.GROUND_Y0;
    const d1 = Math.round(255 * 0.14 * (1 - 0.5 * LS.night)), d2 = Math.round(255 * 0.24 * (1 - 0.5 * LS.night));   // how much darker the wet earth is (its own colour: engine.wetLay)
    // Each world cell's lie and shade looked up once and kept a while (the shade moves slowly, the lie never), in a ring
    // per row indexed by the cell's world column (a map cleared whole when full makes ~6000 shade questions
    // in one frame: 85 ms frames in the Deepwood's rain). Each frame asks at most 160 new cells (what comes in at the
    // edge is a few; a fresh start fills in over a second, an unasked cell taking its left neighbour's answer meanwhile)
    // and re-asks at most 48 stale ones, so no frame waits on the shade.
    const NR = 512, NY = H >> 1, R = this.wetR || (this.wetR = { tag: new Int32Array(NR * NY).fill(-2147483648), low: new Float32Array(NR * NY), sh: new Uint8Array(NR * NY), cr: new Uint8Array(NR * NY), t: new Float32Array(NR * NY) }), now = this.t;
    let fresh = 160, reask = 48;
    for (let y = G0 + 4; y < H - 1; y += 2) {
      const sc = E.groundScale(y), cw = 4, rb = (y >> 1) * NR; let run = -1, rl = 0, shade = 0, crown = 0;
      const flush = (end) => { if (run >= 0 && rl) E.wetLay(run, y, end - run, 2, rl === 2 ? d2 : d1); run = -1; rl = 0; };   // (a run of cells alike)
      for (let sx = 0; sx < W; sx += cw) {
        const wx = Math.floor((cam + W / 2 + (sx - W / 2) / sc) / 4), i = rb + (wx & (NR - 1));
        if (R.tag[i] !== wx) { R.tag[i] = wx; R.low[i] = PW.fbm2(wx / 9, y / 5, 1407, 2); R.t[i] = -1e9; }   // (the lie: cheap, at once)
        const unasked = R.t[i] < -1e8;
        if (now - R.t[i] > 3 + (wx % 7 + 7) % 7 * 0.4 && (unasked ? fresh-- > 0 : reask-- > 0)) {
          R.sh[i] = sd && E.inShade(sx + 2, y, sd, 0, [0]) > 0.3 ? 1 : 0; R.cr[i] = raining && y < P0 && E.inShade(sx + 2, y, over, 0, [0]) > 0.5 ? 1 : 0; R.t[i] = now; }
        if (R.t[i] > -1e8) { shade = R.sh[i]; crown = R.cr[i]; }   // (else the left neighbour's, kept from the last cell)
        const low = R.low[i];
        let v = this.wet * 1.5 - (0.25 + 0.5 * (1 - low)) * (1 - this.wet) - (1 - shade) * sun * 0.25 * (1 - this.wet);   // high and sunlit ground dries first
        if (raining && crown) v = Math.min(v, 0.05);   // under a crown, kept dry
        const lv = v < 0.25 ? 0 : v > 0.7 ? 2 : 1;
        if (lv !== rl) { flush(sx); if (lv) { run = sx; rl = lv; } }
      }
      flush(W);
    }
  }
  /* Insects drawn to light and flowers: on a mild night two or three moths at every lamp, window and fire,
   * looping round it - pale, lit by the lamp itself; on a warm day bees going from flower to flower in the grass, a
   * curving flight and a hover at each. Small, and only where the thing that draws them is. */
  insects(LS) {
    const E = this.E, w = E.world, g = E.g, temp = PW.tempAt ? PW.tempAt(w.region, w.now, w.seed) : 15, wet = ["rain", "storm", "snow"].includes(w.weather);
    const fl = E.visFlowers || []; E.visFlowers = [];
    if (wet || (PW.off && PW.off.has("insects"))) return;
    if (LS.night > 0.4 && temp > 6) {
      g.fillStyle = PW.litCss([236, 228, 206], LS); let n = 0;   // (lit by the lamps they fly round: light.js)
      for (const [lx, ly, , rad, a] of E.lights) { if ((rad || 0) < 9 || (a ?? 1) < 0.3 || n > 40 || !E.nearLight(lx, ly)) continue;   // (only round near lights)
        // (each moth its own: flying with its back turned to the light, it is held in an orbit round it that keeps breaking -
        // stalls, loops, dives - Fabian et al. 2024, filming moths at lamps; a jinking random walk on top)
        const M = this.moths || (this.moths = new Map()), dt = Math.min(0.1, E.dtLast ?? 1 / 30);
        for (let k = 0; k < 3; k++) { const key = Math.round(lx) * 131 + Math.round(ly) * 7 + k; let m = M.get(key);
          if (!m) M.set(key, (m = { x: lx + (k - 1) * 4, y: ly - 3, vx: (k - 1) * 6, vy: 0, seen: 0 }));
          m.seen = this.t; m.x += lx - (m.lx ?? lx); m.y += ly - (m.ly ?? ly); m.lx = lx; m.ly = ly;   // (it goes with its lamp as the lamp scrolls)
          const dx = m.x - lx, dy = m.y - ly, d = Math.hypot(dx, dy) || 1, tx = -dy / d, ty = dx / d;   // (the tangent: its back to the light keeps it turning)
          m.vx += (tx * 30 - dx * 1.2 + (Math.random() - 0.5) * 220) * dt - m.vx * 1.5 * dt; m.vy += (ty * 30 - dy * 1.6 + (Math.random() - 0.5) * 220) * dt - m.vy * 1.5 * dt;
          m.x += m.vx * dt; m.y += m.vy * dt; g.fillRect(Math.round(m.x), Math.round(m.y), 1, 1); n++; } }
      if (this.moths && this.moths.size > 200) for (const [k2, m] of this.moths) if (this.t - m.seen > 5) this.moths.delete(k2);
    }
    if (LS.night < 0.3 && temp > 12 && (w.land.bloom > 0 || w.land.leaf >= 0.9) && fl.length) {
      const B = this.bees || (this.bees = []), pts = [];
      for (const [c, x] of fl) for (let j = 0; j < c.flowers.length; j += 4) { const fy = c.flowers[j + 1], sx = E.groundX(x + c.flowers[j], fy); if (sx > 4 && sx < W - 4) pts.push([sx, fy]); }
      if (!pts.length) return;
      while (B.length < Math.min(5, Math.floor(pts.length / 10))) B.push({ x: pts[0][0], y: pts[0][1] - 2, to: null, hov: 0 });
      const dt = this.dt || 1 / 30;
      for (const b of B) {
        if (!b.to || (b.hov -= dt) < -3) { const p = pts[Math.floor(Math.random() * pts.length)]; b.to = [p[0], p[1] - 1]; b.hov = 1.5 + Math.random() * 2; b.fly = 0; }
        const dx = b.to[0] - b.x, dy = b.to[1] - b.y, d = Math.hypot(dx, dy);
        if (d > 1) { b.fly += dt; const sp = Math.min(d, 26 * dt); b.x += dx / d * sp + Math.sin(b.fly * 9) * 0.4;
          b.y += dy / d * sp + Math.cos(b.fly * 7) * 0.4 - Math.sin(Math.min(1, b.fly) * Math.PI) * 0.3; b.hov = Math.max(b.hov, 0.01); }
        const left = E.lightLeft(Math.round(b.x), Math.round(b.y), 1, LS);   // (in a tree's shadow, the shade's light: not a fleck of sun)
        g.fillStyle = PW.litCss([236, 196, 60], LS, 1, left); g.fillRect(Math.round(b.x), Math.round(b.y), 1, 1); g.fillStyle = PW.litCss([50, 40, 30], LS, 1, left);
        g.fillRect(Math.round(b.x) + 1, Math.round(b.y), 1, 1);
      }
    }
  }
  /* Frost, as it forms and goes . Hoar frost is water vapour freezing onto a
   * surface colder than 0 degrees; a surface falls below the air by radiating its warmth to the sky, by about 4 degrees
   * under a clear still sky and hardly at all under cloud or in wind and rain. So it forms on clear nights with the air near
   * freezing, not on every cold one. It forms on what loses warmth fast and is cut off from the ground's - grass, leaves,
   * wood - less on bare trodden earth, and hardly on paving and stone, which hold the ground's warmth. It goes with the sun
   * that reaches it (an hour or so of morning sun) and, in the shade, as the air warms above freezing (a couple of
   * degree-hours); on a day that stays below freezing it lies in the shade all day. Rain since washes it off. An event can
   * lay it (frostForce: a hoarfrost dawn; set each frame it holds, 0..1) and make it glitter (frostGlitter). */
  frost(LS) {
    this.rimeForce = this.frostForce || 0;   // (an event's frost lies on what stands too: rimeLie, the next frame)
    // (frost glitters wherever the sun is low and shining on it - a wonder of the rules, not only of a hoarfrost dawn's)
    const E = this.E, w = E.world, g = E.g, force = this.frostForce || 0, elg = w.sun()[0], glit = Math.max(this.frostGlitter || 0, elg > 0 && elg < 15 && w.weather === "clear" ? 0.5 : 0); this.frostForce = 0; this.frostGlitter = 0;
    if (this.snow > 0.3 || (PW.off && PW.off.has("frost")) || !PW.tempAt) return;
    const F0 = this.frostState(), k = Math.max(force, F0.formed); if (k <= 0.05) return;
    const sparks = [];
    const sd = this.shadowDir(LS), cam = w.camX, P0 = PW.GROUND_Y0, gb = E.gbAsk ? E.gbAsk() : null;
    const sunLeft = force ? 1 : F0.sun, shadeLeft = force ? 1 : F0.shade;   // what of it the sun and the warmed air have left, in the sun and in the shade
    // how readily each surface takes it: the road by what it is made of, elsewhere by the G-buffer's material (stone and
    // brick: paving, a street's cobbles, a wall's foot - none; anything glossy - water, ice, glass - none; the rest - grass,
    // earth, wood - takes it)
    const ROAD_TAKE = { dirt: 0.45, leaves: 0.9, moss: 0.8, peat: 0.5, sand: 0.35, ash: 0.3, boardwalk: 1, rails: 0.3, flag: 0, steps: 0, salt: 0, snow: 0 };
    // (asked of sixteen thousand cells a frame: the materials' answers and the ragged edge's chances are tables, made once)
    const TK = this.frostTk || (this.frostTk = Uint8Array.from({ length: 256 }, (_, i) => { try { const M = PW.material(i); return !M.gloss && !M.glow && !M.lamp ? 1 : 0; } catch (e) { return 1; } }));
    const RG = this.frostRg || (this.frostRg = Float32Array.from({ length: 256 * H }, (_, i) => (hash01(i & 255, i >> 8) - 0.5) * 0.1));
    const roadTake = ROAD_TAKE[(PW.REG[w.region] || {}).path] ?? 0.45;
    const take = (sx, y) => { const rt = y >= P0 && y < P0 + PW.GROUND_ROWS ? roadTake : 1; return !gb || TK[gb.m(y * W + sx)] ? rt : 0; };
    // Each world cell's lie and shade kept in a ring per row indexed by its world column, as wetGround's are (a Map keyed
    // by world cell grew by every cell ever walked past: hundreds of thousands after a morning, and the TV fell to 5 fps).
    // At most 160 new and 20 stale cells asked a frame, so no frame waits on the shade.
    const NR = 512, NY = H, R = this.frostR || (this.frostR = { tag: new Int32Array(NR * NY).fill(-2147483648), low: new Float32Array(NR * NY), sh: new Uint8Array(NR * NY), cr: new Uint8Array(NR * NY), t: new Float32Array(NR * NY) }), t = this.t, over = { dir: 1, len: 0, ax: 0, ay: 1.2, alpha: 1 };
    let fresh = 160, reask = 20;   // (the sun's shade asked again every quarter minute, a crown overhead once)
    const fr = [0, 0.12, 0.22, 0.34, 0.46].map((a) => `rgba(229,236,247,${(a * (1 - 0.4 * LS.night)).toFixed(2)})`);
    const F = E.lakes && E.lakes.field;
    for (let y = G0 + 4; y < H - 1; y++) {
      const sc = E.groundScale(y); let run = -1, rl = 0;
      const flush = (end) => { if (run >= 0 && rl) { g.fillStyle = fr[rl]; g.fillRect(run, y, end - run, 1); } run = -1; rl = 0; };
      for (let sx = 0; sx < W; sx += 2) {               // cells two pixels wide, one high, their edges ragged: rime on the grass, not a wash
        const wxp = Math.round(cam + W / 2 + (sx + 1 - W / 2) / sc), wx = Math.floor(wxp / 4), i = y * NR + (wx & (NR - 1));
        const tk = take(sx, y); if (!tk) { if (rl) flush(sx); continue; }   // (paving, water, glass: none)
        if (R.tag[i] !== wx) { R.tag[i] = wx; R.low[i] = PW.fbm2(wx / 9, (y & ~1) / 5, 1407, 2); R.t[i] = -1e9; R.sh[i] = i > 0 ? R.sh[i - 1] : 0; R.cr[i] = i > 0 ? R.cr[i - 1] : 0; }
        const first = R.t[i] < -1e8;
        if (t - R.t[i] > 12 + (wx % 7 + 7) % 7 && (first ? fresh-- > 0 : reask-- > 0)) { R.sh[i] = sd && E.inShade(sx + 2, y, sd, 0, [0]) > 0.3 ? 1 : 0; if (first) R.cr[i] = y < P0 && E.inShade(sx + 2, y, over, 0, [0]) > 0.5 ? 1 : 0; R.t[i] = t; }
        const left = R.sh[i] ? shadeLeft : Math.min(sunLeft, shadeLeft);
        const v = k * tk * (R.cr[i] ? 0.35 : 1) * left * (2.2 * R.low[i] - 0.3) + RG[y << 8 | wxp >> 1 & 255];   // (in drifts and patches, their edges ragged)
        const lv = v < 0.2 || (F && F.wet(wxp, y - G0 - 3)) ? 0 : v > 0.8 ? 4 : v > 0.6 ? 3 : v > 0.4 ? 2 : 1;   // (never on the water)
        if (lv !== rl) { flush(sx); if (lv) { run = sx; rl = lv; } }
        if (glit && lv === 4 && hash01(wxp >> 1, y * 3 + 1) < 0.5) { const a = this.E.facet(sx, y, (wxp >> 1) * 977 + y, LS, 500) * glit * 2;   // (an ice needle's face: the stage's facet rule)
          if (a > 0.3) sparks.push(sx + (wxp & 1), y, a); }
      }
      flush(W);
    }
    for (let i = 0; i < sparks.length; i += 3) E.emit(sparks[i], sparks[i + 1], 1, 1, [255, 255, 250], sparks[i + 2] * Math.min(1, LS.mult[1] + 0.3));   // sun (or moon) off the ice crystals
  }
  /* The night and the morning that made the frost now, from the world's own weather and temperatures (worked out again
   * once a world minute): formed - how much the night laid (0..1); sun - what of it is left where the sun has reached since
   * sunrise; shade - what is left where it has not (only the air's warmth takes it there). */
  frostState() {
    const w = this.E.world; if (this.fsT && Math.abs(w.now - this.fsT) < 60e3) return this.fs;
    const HR = 3600e3, now = w.now, DROP = { clear: 4, shower: 2.5, fog: 1, overcast: 1, snow: 0.5, rain: 0, storm: 0 };
    // (frost where the surface is below freezing and at or below the air's dew point - the frost point: in dry air a clear
    // cold night leaves none - and dew where it is at its dew point above freezing: climate.js dewAt)
    let formed = 0, at = -1, dew = 0;
    for (let h = 18; h >= 0; h--) {                     // the last eighteen hours, an hour at a time, oldest first
      const t = now - h * HR, el = w.sky.sun(t)[0], wx = w.weatherAt(t), air = PW.tempAt(w.region, t, w.seed, wx === "clear" ? 0.1 : 1);
      if (wx === "rain" || wx === "storm") { formed = 0; dew = 0; continue; }   // (rain melts and washes it)
      if (el > 2) { if (el > 14) dew = 0; continue; }    // (it forms at night and in the dawn; the risen sun dries the dew)
      const surf = air - (DROP[wx] ?? 2), Td = PW.dewAt(w.region, t, w.seed, PW.skyOf(wx)) + 1;
      if (surf < 0 && surf <= Td) { formed = Math.min(1, formed + Math.min(1, -surf / 2) * 0.4); at = t; }
      else if (surf >= 0 && surf <= Td) dew = Math.min(1, dew + 0.35);
    }
    let sunDose = 0, airDH = 0;
    if (formed > 0) for (let t = Math.max(at, now - 12 * HR); t <= now; t += 15 * 60e3) {   // since it last formed: the sun and the warmth that took it
      const el = w.sky.sun(t)[0], wx = w.weatherAt(t), air = PW.tempAt(w.region, t, w.seed, wx === "clear" ? 0.1 : 1);
      if (el > 0) sunDose += Math.sin(el * Math.PI / 180) * (wx === "clear" ? 1 : wx === "shower" ? 0.6 : 0.25) * 0.25;   // (a quarter hour of sun at its height)
      airDH += Math.max(0, air - (DROP[wx] ?? 2) * Math.max(0, 1 - Math.max(0, el) / 20)) * 0.25;   // (what it lies on is colder than the air, as when it formed, until the day fills the sky)
    }
    this.fsT = now;
    return (this.fs = { formed, dew, sun: Math.max(0, 1 - sunDose / 0.25), shade: Math.max(0, 1 - airDH / 2.5) });
  }
  /* Sand ripples on the open desert: rows of little crests across the verges, creeping downwind as the air
   * moves - a pixel every half minute or so in a wind (speed vs degree) - lit on the side toward the light. */
  ripples(LS) {
    const E = this.E, w = E.world, g = E.g; if (!PW.soilOf || PW.soilOf(w.region) !== "sand" || this.snow > 0.2 || w.weather === "rain" || w.weather === "storm" || (PW.off && PW.off.has("ripples"))) return;   // (wherever the soil is loose dry sand)
    const R = PW.seasonReg(w.region, w.scene[1]), lit = (c) => `rgb(${c.map((v, i) => Math.round(Math.min(255, v * LS.mult[i] + LS.haze[i] * 30)))})`;
    const hi = lit(PW.ramp(R.grass, 1.1)), lo = lit(PW.ramp(R.grass, 0.88)), drift = -this.airDrift(1, 0.1) * RIPPLE, cam = w.camX, P0 = PW.GROUND_Y0;
    for (let y = G0 + 6; y < H - 3; y += 3) { if (y >= P0 - 1 && y <= P0 + PW.GROUND_ROWS + 1) continue;   // (not on the road)
      const sc = E.groundScale(y), a = Math.floor((cam + W / 2 - W / 2 / sc + drift) / 13) - 1, b = Math.ceil((cam + W / 2 + W / 2 / sc + drift) / 13) + 1;
      for (let k = a; k <= b; k++) { if (hash01(k, y) < 0.35) continue;
        const wx = k * 13 + Math.floor(hash01(k, y + 7) * 6) - drift, x = E.groundX(wx - cam, y), n = Math.max(2, Math.round(3 * sc));
        g.fillStyle = hi; g.fillRect(x, y, n, 1); g.fillStyle = lo; g.fillRect(x + 1, y + 1, n, 1); } }
  }
  /* Wind across the meadow, as a field of wheat shows it: gusts are patches lying on the ground, long across the wind
   * and short in depth (flattened by the distance), carried downwind with the air over grass that stays where it is.
   * Where a patch passes, the blades lean over: a leaning blade faces up toward the sky, round toward the wind's side,
   * and shows its pale waxy back - so the grass's own colour is scaled by the light that facing takes over the upright
   * one (the sun by N.L, the sky by how much it faces up, the back's sheen), in painted steps; never a light laid over it.
   * Each pixel's blade has its own threshold, fixed in the world, so a patch's edge is ragged in streaks along the wind. */
  grassWaves(LS) {
    if (PW.off && PW.off.has("waves")) return;
    if (Math.abs(this.U) < 0.3 || this.snow > 0.5) return;           // (a dead calm; grass under snow does not lean)
    const g = this.E.g, E = this.E, cam = E.world.camX, air = this.airX, dir = Math.sign(-this.U) || -1, t = this.t;
    const s = LS.sunL, sk = s ? Math.max(0, s.k) * Math.max(0, -s.y + 0.15) * 1.4 : 0, sn = s ? Math.hypot(s.x, s.y, s.z) || 1 : 1;
    const light = (a) => {                                           // the light on the meadow's mean facing, its blades leant by a
      const sa = Math.sin(a), nx = -dir * 0.6 * sa, ny = -0.35 - 0.8 * sa, nz = 0.94 * Math.cos(a), nl = Math.hypot(nx, ny, nz);
      const sun = s ? Math.max(0, (nx * s.x + ny * s.y + nz * s.z) / (nl * sn)) : 0;
      return (0.45 * (0.5 - 0.5 * ny / nl) + sk * sun) * (1 + 0.4 * sa); };   // (x the blade's back: paler, waxy - more of it shown the further it leans)
    const l0 = light(0), LV = [];                                    // the factor for each lean step (0..7)
    for (let k = 0; k < 8; k++) LV.push(Math.round((0.45 * Math.max(-0.2, Math.min(0.4, light(k / 7 * 0.95) / l0 - 1)) - 0.05) / 0.03) * 0.03);   // (a little darker upright, a little paler lying down: the waves pass and the meadow's own brightness stays)
    const H2 = PW.hash2, sm = (v) => v * v * (3 - 2 * v);
    // The gusts are carried by the air down among the grass, not at ten metres: the log profile at the canopy (~0.5 m)
    // gives a third of the ten-metre wind, and the eddies that make the waves travel at ~0.8 of that (Finnigan, "Turbulence
    // in plant canopies", 2000: honami convected at ~the canopy-top wind). Each patch of grass is a damped spring, fixed in
    // the world (a cell every 3 px along each row), driven by the gust over it: it sways at the grass's own natural rate
    // and dies by its own damping (the material's stiffness, density and thickness: PX.swayFreq - ~0.5 Hz for grass half a
    // metre tall), lags the gust, overshoots and springs back.
    const dt = Math.min(0.1, this.dt || 0); this.airC = (this.airC || 0) + this.U * 0.28 * PW.CAM.pxPerM(1) * dt;
    const GH = PW.material ? PW.material("grass").height ?? 0.5 : 0.5, SW = PW.swayFreq ? PW.swayFreq("grass") : { f: 0.5, damping: 0.2 }, om = 2 * Math.PI * SW.f, ze = SW.damping, dt2 = Math.min(0.2, dt * 2), nsub = Math.max(1, Math.ceil(dt2 / 0.034)), h = dt2 / nsub, CW3 = 3, N = 1024;
    // (every other row a frame, the rest the next: grass sways at half a beat a second, and nobody sees a row a thirtieth late. All of
    // them when the view has jumped)
    const jumped = !(Math.abs(cam - (this.leanCam ?? 1e9)) < 3), turn = (this.leanTurn = (this.leanTurn || 0) + 1) & 1; this.leanCam = cam; let gBase = 0, gEnd = -1, gRow = -9;
    const SP = this.grassSprings || (this.grassSprings = new Map());
    // (every row of the ground, the road's too: which pixels lean is said by what each is made of, on the chip - gpass lean -
    // so paving, a street's stone, a track's earth stay still and the grass between them moves)
    const buf = this.leanBuf || (this.leanBuf = new Uint8Array(W * H));
    // the push on the grass: the solved wind among it (wind.js, at the blades' mid-height, its own gusts and eddies), through
    // the grass's own bending (reactions.js windResponse: a blade's lean as its height cubed over stiffness x thickness
    // cubed, softly capped - it lies down, it does not fold; it goes as the wind squared, so one number of the grass says it)
    const K = PW.windResponse ? PW.windResponse("grass", GH, 1).raw * 0.25 : 0.05, M = N - 1, WS = 5;
    const FW = this.grassPush || (this.grassPush = new Float32Array(N));
    for (let y = G0 + 2; y < H; y++) {
      if (!jumped && ((y ^ turn) & 1)) continue;
      const sc = E.groundScale(y), dep = 40 / sc;                    // (the row's depth, in the field's units)
      const par = E.groundPar(y);                                      // (its pace: where the solved wind is read)
      let R = SP.get(y); if (!R) SP.set(y, R = { id: new Float64Array(N).fill(NaN), d: new Float32Array(N), v: new Float32Array(N) });
      const wx0 = cam + W / 2 - W / 2 / sc, i0 = Math.floor(wx0 / CW3) - 1, i1 = Math.ceil((cam + W / 2 + W / 2 / sc) / CW3) + 1;
      // the wind along the row, read every metre or so (the grid's cells are 4 m: between two readings it runs straight)
      const g0 = Math.floor(i0 / WS), g1 = Math.floor(i1 / WS) + 1;
      if (y - gRow > 5 || g0 < gBase || g1 > gEnd) { gRow = y; gBase = g0; gEnd = g1; for (let q = g0; q <= g1; q++) { const vw = this.velocity3At(W / 2 + ((q * WS + 0.5) * CW3 - cam - W / 2) * sc, par, GH * 0.5); FW[q - g0] = Math.hypot(vw[0], vw[2]); } }   // (and every sixth row: the rows between lie in the same cells of the wind)
      // the finer gusts the grid cannot hold, carried on at the canopy's pace as a smaller share (noise, its two columns kept)
      const nv = dep / 4 + t * 0.01, iv = Math.floor(nv), fv = sm(nv - iv), col = (iu) => H2(iu, iv, 611) * (1 - fv) + H2(iu, iv + 1, 611) * fv;
      let nu = NaN, n0 = 0, n1 = 0;
      const { id, d: D, v: V } = R;
      for (let i = i0; i <= i1; i++) {                               // the springs on this row in view: driven, stepped
        const j = i & M, un = ((i + 0.5) * CW3 + this.airC) / 70 * 2.3 + 5.1, iu = Math.floor(un);
        if (iu !== nu) { n0 = iu === nu + 1 ? n1 : col(iu); n1 = col(iu + 1); nu = iu; }
        const gi = Math.floor(i / WS), a = FW[gi - gBase], sp = a + (FW[gi - gBase + 1] - a) * (i / WS - gi), raw = K * sp * sp, n = n0 + (n1 - n0) * sm(un - iu);
        const F = raw / (1 + raw) * (0.75 + 0.5 * n) * 1.4;
        if (id[j] !== i) { id[j] = i; D[j] = F; V[j] = 0; }          // (a spring come into view starts settled under its gust)
        let d = D[j], v = V[j];
        for (let q = 0; q < nsub; q++) { v += h * (om * om * (F - d) - 2 * ze * om * v); d += h * v; }
        D[j] = d; V[j] = v;
      }
      let ba = NaN, bb = NaN, blade = 0;
      for (let x = 0, o = y * W; x < W; x++, o++) {
        const wx = cam + W / 2 + (x - W / 2) / sc, fi = wx / CW3 - 0.5, i = Math.floor(fi), a0 = D[i & M];
        const bend = a0 + (D[(i + 1) & M] - a0) * (fi - i);          // the lean under this pixel, between its two springs
        const ka = Math.floor(wx / 3), kb = Math.floor(wx * 0.37);   // each blade its own stiffness: streaks along the wind
        if (ka !== ba || kb !== bb) { ba = ka; bb = kb; blade = H2(ka, kb + y * 7, 613) * 0.35; }
        const L = (bend - blade) * 7 + 0.5; buf[o] = L < 0 ? 0 : L > 7 ? 7 : L;
      }
    }
    E.leanField = { buf, lv: Float32Array.from(LV) };   // (laid by the engine once the ground is drawn: stage.js, gpass lean)
  }
  /* The road after weather: wet and dark, snow whitening it; what stands and stays on it is the ground's (ground.js). */
  road(LS) {
    const w = this.E.world, g = this.E.g, E = this.E;
    if (this.wet > 0.02) {
      E.wetLay(0, PATH0, W, PATH1 - PATH0, Math.round(255 * 0.22 * this.wet));   // the road darker wet: its own colour darkened (engine.wetLay), not a dark wash over it
    }
    // (the snow lying on the verges and the road is the ground's own colour, lit as the ground is: snowLie, engine.js)
    this.wetGround(LS);                              // the ground darker where it is wet, drying unevenly
    this.frost(LS);                                  // rime after a freezing night, going first where the sun reaches
    this.ripples(LS);                                // sand ripples creeping downwind
    this.ground.draw(LS, this);                      // puddles in the road's hollows, everyone's footprints
    if (this.E.lakes) this.E.lakes.surface(LS);       // all the water as one surface: lakes, streams, puddles (lakes.js)
  }

  /* The snow lying on the ground, for the ground's light (engine LS.snowLie; the engine's chiplight.js snowAt lays it into
   * the ground's own colour where it faces the sky, by what each pixel is made of - none on the beach's wet sand, on salt or
   * water): how much at most, in eighths (each step lights the ground's pieces again), and the road's rows, trodden, keeping
   * under two thirds of it. Not on ground with its own fire (Cinderveil's warm field) nor on a salt basin's flats (salt melts
   * it: their ground is not drawn as salt pixel by pixel). Not a pale wash over the lit picture (that stops at a lantern's
   * pool's edge, and glows at night). */
  snowLie() {
    const L = (PW.LAND && PW.LAND[this.E.world.region]) || {}, k = L.basin === "salt" || (L.heat || 0) > 0.5 ? 0 : Math.round(this.snow * 0.55 * 8) / 8;
    return k > 0 ? { snow: k, snowRow: [PATH0, PATH1, 0.64] } : null;
  }

  /* The rime on what stands (LS.rimeLie, laid as the snow is: chiplight.js snowAt): the night's frost on whatever faces the open
   * sky - roofs, walls' copings, the tops of crowns - where the ground has it; an upright wall, which sees as much warm land as
   * cold sky, takes none (the turf and the road have theirs from frost(), cell by cell as the shade crosses them). The sun takes it first off the faces it stands on (thaw), the warming air off the rest. */
  rimeLie() {
    if (this.snow > 0.3 || !PW.tempAt || (PW.off && PW.off.has("frost"))) return null;
    const F = this.frostState(), force = this.rimeForce || 0, k = Math.round(Math.max(force, F.formed) * (force ? 1 : F.shade) * 0.45 * 16) / 16; this.rimeForce = 0;   // (thin: what is under it shows through)
    // (the sun's dose is counted on level ground; a face square to a low sun has had as many times that as the sun is low)
    const th = force ? 0 : (1 - F.sun) * 2 / Math.max(0.1, Math.sin(Math.max(0, this.E.world.sun()[0]) * Math.PI / 180));
    return k > 0 ? { snow: k, snowCol: RIME, snowSide: 0, snowThin: 1.2, snowRow: [G0 - 2, H, 0], thaw: Math.min(8, Math.round(th * 4) / 4) } : null;
  }

  /* ---------------------------------------------------------------- snow settling on everything */
  /* A chunk's tops, whitened: every opaque pixel with sky above it, two deep. Made once per chunk. */
  /* Snow building up on what stands in the snow: each piece's top surfaces - roofs, boughs, rails, walls - and
   * how much each can hold (a flat top four pixels, a steep roof one: it slides off); the snow drawn as whole pixels piled
   * above them, a pixel deeper at a time as it settles (life.snow), never faded in. Now and then in a gust a clump drops
   * off a bough (snowDrops) and that place starts again from bare. */
  capSurface(c) {
    if (c.capS) return c.capS;
    const { w, h, rgba } = c, top = new Int16Array(w).fill(-1), cap = new Uint8Array(w), rows = [];   // rows: every surface under open sky in each column
    for (let x = 0; x < w; x++) { let open = true; for (let y = 0; y < h; y++) { const on = rgba[(y * w + x) * 4 + 3] > 0;
        if (on && open && y > 0) rows.push([x, y]); if (on && open && top[x] < 0) top[x] = y; open = !on; } }
    for (let x = 0; x < w; x++) { if (top[x] < 0) continue;
      const l = top[Math.max(0, x - 1)], r = top[Math.min(w - 1, x + 1)], sl = Math.max(Math.abs((l < 0 ? top[x] : l) - top[x]), Math.abs((r < 0 ? top[x] : r) - top[x]));
      cap[x] = sl <= 0 ? 4 : sl <= 1 ? 2 : 1; }
    return (c.capS = { rows, cap, top, cut: new Float32Array(w).fill(-1e9) });
  }
  caps(c, level) {
    // lit as the scene is (at full white whatever the hour it is a glaring line along every ridge at night), and
    // the first of it a broken dusting, more of the top covered as it settles, never a whole outline at once
    const LS = this.E.lsLast, m = LS && LS.mult ? LS.mult.map((v) => Math.round(Math.min(1.05, v) * 12) / 12) : [1, 1, 1], cover = Math.min(4, Math.ceil(this.snow * 10));
    const S = this.capSurface(c), key = level + "|" + (c.capCutN || 0) + "|" + (c.capCutN && this.t - (c.capCutT || 0) < 200 ? Math.floor(this.t / 25) : 0) + "|" + m + "|" + cover;   // (regrowing: redrawn as it deepens)
    if (c.capK === key) return c.capCv;
    if (!S.rows.length || level <= 0) { c.capK = key; return (c.capCv = null); }
    const { w, h } = c, cv = c.capCv || mkCanvas(w, h), cg = cv.getContext("2d"), img = cg.createImageData(w, h), d = img.data, t = this.t;
    const TOP = [234, 240, 250].map((v, i) => Math.min(250, Math.round(v * m[i]))), BASE = [208, 220, 244].map((v, i) => Math.min(250, Math.round(v * m[i])));   // (its underside in the blue of snow's shade)
    for (const [x, y] of S.rows) {
      if (cover < 4 && PW.hash01(x >> 1, 4177 + (y >> 2)) > cover / 4) continue;
      const dep = Math.min(level, S.cap[x], Math.floor(Math.max(0, t - S.cut[x] - 30) / 25));   // (a bough that has shed starts again, a pixel every half minute or so)
      for (let k = 0; k <= dep; k++) { const yy = y - k + (k ? 0 : 0); if (yy < 0) break; const o = (yy * w + x) * 4;
        const cl = k === 0 && dep > 0 ? BASE : TOP; d[o] = cl[0]; d[o + 1] = cl[1]; d[o + 2] = cl[2]; d[o + 3] = 255; }
    }
    cg.putImageData(img, 0, 0); c.capK = key;
    return (c.capCv = cv);
  }
  snowOn(c, name, x, alpha) {
    if (this.snow < 0.03 || !["mid", "near", "fg"].includes(name)) return;
    const level = Math.min(name === "mid" ? 1 : 4, Math.ceil(this.snow * 4 - 0.2)), cv = this.caps(c, level);   // a pixel deeper as it settles (far off, one pixel at most: detail by distance)
    if (!cv) return;
    const g = this.E.g, ga = g.globalAlpha;
    g.globalAlpha = alpha * (name === "mid" ? 0.85 : 1);
    if (c.windRects) this.drawBoughs(cv,x,0,c.windRects); else this.E.blitRuns(cv,c.runs,x);   // (on the near trees it sways with them)
    g.globalAlpha = ga;
    const sh = this.shakeAt(x + c.w/2);                       // (a gust, or the ground shaken by a giant's footfall: E.quake)
    if (name === "near" && (this.strength * this.gustAt(Math.max(0, Math.min(W, x + c.w / 2)), PW.PAR.near, 6) > 0.4 || sh > 0.3) && Math.random() < (this.dt ?? 1 / 30) * (0.15 * this.snow + 2.5 * sh)) this.snowDrop(c, x);
  }
  /* A clump of snow slipping off a bough in a gust: a few pixels falling, and the bough bare there again. */
  snowDrop(c, x) {
    const S = this.capSurface(c); if (!S.rows.length) return;
    const [cx, cy] = S.rows[Math.floor(Math.random() * S.rows.length)]; if (cy > G0 - 4 || S.cap[cx] < 2) return;
    for (let k = -2; k <= 2; k++) if (cx + k >= 0 && cx + k < c.w) S.cut[cx + k] = this.t;
    c.capCutN = (c.capCutN || 0) + 1; c.capCutT = this.t;
    (this.drops || (this.drops = [])).push(...[0, 1, 2, 3, 4].map((k) => ({ x: x + cx + k - 2, y: cy - (k & 1), vy: 0, vx: (Math.random() - 0.5) * 6, stop: G0 + 4 + Math.random() * 6 })));
  }
  drawDrops(LS) {
    if (!this.drops || !this.drops.length) return;
    const g = this.E.g, dt = this.dt ?? 1 / 30; g.fillStyle = `rgb(${[244, 248, 255].map((v, i) => Math.round(Math.min(255, v * LS.mult[i])))})`;
    for (const p of this.drops) { p.vy += PW.gravityAt() * dt; p.y += p.vy * dt; p.x += (p.vx - this.airAt(Math.max(0, Math.min(W, p.x))) * 0.3) * dt;
      if (p.y < p.stop) g.fillRect(Math.round(p.x), Math.round(p.y), 1, 1); }
    this.drops = this.drops.filter((p) => p.y < p.stop);
  }

  /* ---------------------------------------------------------------- shadows and rim light */
  /* Where shadows fall: away from the sun (or a bright moon), longer as it gets lower. */
  shadowDir(LS) { return this.E.shadowDir(LS); }   // (the light's own geometry: the stage's, stage.js)

  /* (Shadows - of the sun, the moon, a lamp - are the one shadow's and the light's: shadow.js, light.js.) */
  /* Golden hour: a line of warm light along the edge that faces the sun. */
  rim(key, src, x0, top, flip, LS) {
    if (LS.gold < 0.15) return;
    const w = this.E.world, side = w.sun()[1] < 180 ? -1 : 1, E = this.E;
    const cv = E.rimCanvas(key, src, flip, side);
    E.g.globalAlpha = LS.gold * 0.85;
    E.g.drawImage(cv, E.snap(x0), top);
    E.g.globalAlpha = 1;
  }

  /* ---------------------------------------------------------------- the effects pass (960-space) */
  /* Stars twinkling gently: one in four, each in its own slow time, now and then brightening for a
   * moment and settling again; never all at once. With music playing, the treble makes the glints a little
   * brighter and more frequent. The stars are the sky's (sky.js stars(): same hash, drifting with the hour). */
  twinkle(LS) {
    const w = this.E.world, A = this.listen;
    if (LS.night < 0.3 || w.weather !== "clear") return;
    const epoch = this.E.starEpoch;
    if (epoch == null) return;
    if (this.starEpoch !== epoch) {
      this.starEpoch = epoch;
      this.stars = [];
      PW.projectStars(epoch, PW.LAT, (i,x,y) => {
        if (hash2(i,0,9094) <= .93 && hash2(i,0,9095) < .25)
          this.stars.push([x, y, 2.5 + 5 * hash2(i,0,9096), 6.28 * hash2(i,0,9097)]);
      });
    }
    const g = this.E.g, k = (LS.night - 0.3) / 0.7, tr = A.active ? Math.min(1, A.treble * 4) : 0;
    for (const [x, y, per, ph] of this.stars) {
      const v = Math.sin(this.t * 6.283 / per + ph), a = Math.pow(Math.max(0, v), 8 - 4 * tr) * k * (0.5 + 0.3 * tr);
      if (a < 0.04) continue;
      g.fillStyle = `rgba(255,252,240,${a.toFixed(2)})`; g.fillRect(x, y, 1, 1);
      if (a > 0.35) { g.fillStyle = `rgba(255,252,240,${(a * 0.3).toFixed(2)})`; g.fillRect(x - 1, y, 3, 1); g.fillRect(x, y - 1, 1, 3); }   // a moment's tiny cross
    }
  }
  fx(LS) {
    const E = this.E, g = E.g, A = this.listen, w = E.world;
    // (pools of light on the road are the ground layer's own pixel lighting, engine.pixelLight, by distance)
  }
}

Object.assign(PW, { Life, WATCH });
})(typeof self !== "undefined" ? self : this);
