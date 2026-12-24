/* Falling water (all water is water).
 *
 * Water that leaves a lip - a floating island's edge, a notch in a far range, a catalog's fall - is not painted: its builder marks the lip
 * (Layer.fall: x, y, width, how far it may be seen to fall, in the picture's own pixels) and it falls here, every frame,
 * by the one set of rules:
 *   - it falls under gravity from the lip, the drops reaching their terminal speed (a sheet's about 9 m/s) after a few
 *     metres: how fast that crosses the screen is the camera's (the lens: CAM.lens.size, metres a pixel at its pace) - a
 *     fall of three hundred metres seen from two kilometres creeps, as it does;
 *   - what it looks like is the water moving: a pattern of streaks carried down each column at the water's own speed (a
 *     row's phase is the time the water took to get there), so it accelerates off the lip and runs steady below;
 *   - the wind bends it where it has broken: a sheet is far too heavy for the air to move, but each drop loosed from it eases toward the wind's speed sideways as it falls (the air aloft, life.js U);
 *   - it holds together as a sheet only so far (80-200 m, more water further) and then breaks into spray, thinning and
 *     spreading into a veil the air takes;
 *   - where it lands on the land (a far range's fall down its face: { foot: 1 }) it breaks on the rock into a foot of
 *     churn and spray thrown back up, a mist rising off it and leaning with the wind;
 *   - the climate feeds it (climate.js riverAt: full after rain and in the thaw, a thread in a drought) and the cold stops it (a freeze:
 *     it stands as ice, the streaks still, the spray gone).
 * Drawn after its layer's pieces, lit as the land round it is (the light's colour on a surface, the air's haze by its
 * pace), not noted in the G-buffer (a thin moving veil: no mirror, no lamp lights it).
 * The streams' falls and rapids lie flat on the ground (a step of a metre at forty metres is a row): they are the
 * ground's water (regions.js stream, water.js), their churn by the same flow (engine.cycleOverlay). */
(function (G) {
"use strict";
const PX = G.PX;
const GRAV = 9.81, VT = 9, TAU = 1.5;                     // gravity; the drops' terminal speed (m/s); how fast a drop takes up the wind (s)
/* The time water takes to fall s metres from rest (free fall, then at the terminal speed). */
const fallTime = (s) => { const s0 = VT * VT / (2 * GRAV); return s < s0 ? Math.sqrt(2 * s / GRAV) : VT / GRAV + (s - s0) / VT; };
// Piecewise constant wind at a fixed lip. Retain over eight seconds, the
// longest lifetime of the two fine spray parcels even below freezing.
// A change at t acts only on the remainder of a parcel's flight.
class LipWind {
  constructor(seconds=8){
    this.values=new Float32Array(2+Math.ceil(seconds*8));
  }
  sample(t,v){
    const bin=Math.floor(t*8);
    if(this.last==null || t<this.last || t-this.last>1){
      this.values.fill(v);
    } else {
      // The slot labelled i covers [i/8,(i+1)/8). Accumulate
      // elapsed time at the previous speed, including partial slots.
      const n=this.values.length;
      for(let i=this.bin;i<=bin;i++){
        const index=((i%n)+n)%n;
        const prior=i===this.bin?this.last*8-i:0;
        const elapsed=Math.min(1,t*8-i);
        if(elapsed>prior)
          this.values[index]=(prior*this.values[index]+(elapsed-prior)*this.current)/elapsed;
      }
    }
    this.start=0;
    this.last=t;
    this.bin=bin;
    this.current=v;
  }
  displacement(age,tau){
    // Integrate u(t-s) * (1-exp(-s/tau)) ds backwards from now.
    // Rows of a narrow fall ask in age order. Keep their common
    // integral to the previous row instead of re-walking all older bins.
    const reuse=this.start>0 && this.start<=age && this.tau===tau;
    let bin=reuse?this.cursor:this.bin, start=reuse?this.start:0;
    let total=reuse?this.total:0, expStart=reuse?this.exp:1;
    while(start<age){
      const end=Math.min(age,this.last-bin/8);
      const expEnd=tau?Math.exp(-end/tau):0;
      total+=this.values[((bin%this.values.length)+this.values.length)%this.values.length]*(end-start-tau*(expStart-expEnd));
      expStart=expEnd;
      start=end;
      if(end>=this.last-bin/8) bin--;
    }
    this.cursor=bin; this.start=start; this.exp=expStart; this.total=total; this.tau=tau;
    return total;
  }
}
PX.LipWind=LipWind;

PX.lipDischarge=h=>h*Math.sqrt(GRAV*h);
PX.brokenSheet=(thickness,pulse)=>thickness<.028*(.55+pulse);
class Falls {
  constructor(E) { this.histories=new Map(); this.E = E; this.list = []; this.stateAt = -1; this.st = { flow: 1, frozen: false }; }
  /* A lip on screen this frame: its left (x, y) in art px, its width and the length it may be seen to fall (px), its pace.
   * o: { dir: -1 for water falling up (a wonder: the same rule turned over), still: time held (a frozen moment - water, not
   * ice), ice: frozen whatever the air }. */
  add(x, y, w, len, par, o = null) { if (x + w < -40 || x > PX.W + 40) return; this.list.push([x, y, w, len, par, o]); }
  /* What the climate does to falling water now: { flow 0.15..1, frozen }, asked a few times a minute. */
  state() {
    const E = this.E, w = E.world;
    if (E.t - this.stateAt > 5 || this.stateAt < 0) { this.stateAt = E.t;
      const temp = w.temp;
      this.st.flow = Math.min(1, (w.region ? PX.riverAt(w.region, w.now, w.seed).flow : 0.5) + 0.2 * (w.precipitation?.(E.events?.mods?.forceRain).rain || 0) + (E.events?.mods?.flood || 0));   // (what the hills send down, what is falling in it now, a brook in flood)
      this.st.frozen = temp < -3; }

    return this.st;
  }
  lipWind(x,par,height) {
    return this.E.env?.velocityAt?.(x,par,Math.max(2,height/2)) || 0;
  }
  /* Water out of the common run of things - held in time (o.still), or running up (o.dir -1) - keeps together whatever the air and the cold do.
   * Every lip added since the last call, drawn (after its layer: engine.drawLayer). */
  draw(LS) {
    if (!this.list.length) return;
    if (PX.off && PX.off.has("falls")) { this.list.length = 0; return; }
    const E = this.E, g = E.g, S0 = this.state(), on = E.gbOn; E.gbOn = false;
    for (const [x0, y0, w0, len, par, o] of this.list) {
      const whole = !!(o && (o.still || o.dir < 0)), S = o && o.ice ? Object.assign({}, S0, { frozen: true }) : whole ? { flow: Math.max(0.7, S0.flow), frozen: false } : S0, t = S.frozen || (o && o.still) ? 0 : E.t, dir = (o && o.dir) || 1;
      const mpp = PX.CAM.lens.size(par), tone = PX.litAt(LS, PX.CAM.lens.hazeOf(LS, par));
      // Stable lip identity follows the card or terrain chunk through
      // camera travel. Sample one history for the narrow sheet.
      const id=o?.lip || [par,y0,w0,len,Math.round(x0+(E.world.camX||0)*par)].join("/");
      let history=this.histories.get(id);
      if(!history){
        history=new LipWind(Math.max(8,fallTime(len*mpp)));
        this.histories.set(id,history);
      }
      history.sample(E.t,S.frozen?0:this.lipWind(x0,par,len*mpp));
      const drift=age=>S.frozen||whole||age<=0?0:history.displacement(age,TAU)/mpp;   // (age: how long it has been loose in the air)
      const C0 = tone(S.frozen ? [206, 224, 238] : [176, 212, 240]), C1 = tone(S.frozen ? [232, 242, 250] : [222, 240, 255]), C2 = tone([240, 248, 255]);
      const flow = S.flow, wpx = o && o.wide ? w0 : Math.max(1, Math.round(w0 * (0.5 + 0.5 * flow)));   // (o.wide: a river's whole lip - its width the river's, only its water thinner when low)
      // A thinning sheet breaks into spray. Frozen lips grow short icicles.
      const SR = Math.max(0.3, Math.min(6, VT / (8 * mpp)));   // (streak phases a second: a streak ~8 px long)
      const depth=.16+.58*flow, discharge=PX.lipDischarge(depth);
      const sheet = S.frozen?Math.min(len, Math.round(40/mpp)):len, end=sheet;
      let firstBreak=end, loosed=Infinity, flown=0, was=0;   // (loosed: how long it had fallen when it broke, s; flown: how far through the air the spray has come since it broke, down and sideways, px)
      for (let r = 0; r < end; r++) {
        const T = fallTime((r + 0.5) * mpp), thickness=discharge/Math.hypot(Math.sqrt(GRAV*depth),GRAV*T);
        if(!S.frozen && !whole && r<firstBreak && PX.brokenSheet(thickness,1)) { firstBreak=r; loosed=T; }
        const dx = drift(T - loosed), aside = dx - was; was = dx;   // (the wind taken up as it falls)
        const out=Math.max(0,r-firstBreak), y=y0+dir*r; if (out > 0) flown += Math.hypot(1, aside); if (Math.exp(-flown / (14 + 26 * flow)) < 0.04) break;
        for (let k = 0; k < wpx + (out > 0 ? Math.floor(flown * 0.12) : 0); k++) {
          // the streaks carried down at the water's speed, each some 8 px long at any distance (the water's time down a pixel is
          // mpp / its speed: at a fixed 6 a second a near fall's phase changed every row or two - a curtain of speckle, the)
          const ph = Math.floor((t - T) * SR + PX.hash01(k * 31 + y0 * 7, 81) * 3);
          const h = PX.hash2(k, ph, 82);
          let xx = x0 + k + dx, col;
          if (S.frozen || whole || !PX.brokenSheet(thickness,h)) { if (S.frozen && r > sheet * (0.4 + 0.6 * PX.hash01(k, 84))) continue;   // (an icicle: its columns end raggedly)
            col = h > 0.72 ? C2 : h > 0.35 ? C1 : C0; }
          else {                                        // spray: the sheet broken into falling drops, spreading and thinning into a
            // veil that the air takes (a long fall's water reaches the ground as mist, if at all): streaks, not dots, fading
            // with the water (they ended in dotted dashes)
            const fa = Math.exp(-flown / (14 + 26 * flow)); if (PX.hash2(k + r * 13, ph, 83) > fa * 0.9) continue;
            xx += (PX.hash2(k, ph, 85) - 0.5) * flown * 0.3; col = C1; const run = Math.max(1, Math.round(Math.abs(aside)));   // (blown aside, a streak runs on to the next row's)
            g.fillStyle = `rgba(${col},${(0.2 + 0.5 * fa).toFixed(2)})`; g.fillRect(E.snap(xx), y, run, 2); o?.spray?.(E.snap(xx), y, fa); continue; }
          g.fillStyle = `rgb(${col})`; g.fillRect(E.snap(xx), y, S.frozen || whole ? 1 : Math.max(1, Math.round(Math.abs(aside))), 1);
        }
      }
      // its foot (o.foot: it lands on the land there): the water broken on the rock to white churn and spray thrown back up,
      // a mist rising off it and leaning with the wind - a dome some metres high (12 m at full flow), churning; frozen, none
      if (o && o.foot && !S.frozen && dir === 1) {
        const T = fallTime(len * mpp), dxe = drift(T - loosed), yf = y0 + len, cx = x0 + wpx / 2 + dxe;
        const R0 = Math.max(1.5, 12 * (0.5 + 0.5 * flow) / mpp), RH = R0 * 1.6, lean = history.displacement(.9,.32) / Math.max(.5,mpp);
        for (let r = 0; r <= RH; r++) for (let k = -Math.ceil(R0); k <= Math.ceil(R0); k++) {
          const u = Math.abs(k) / R0, v = r / RH, dome = 1 - u * u - v; if (dome <= 0) continue;
          const ph = Math.floor(t * 4 + PX.hash01(k * 17 + r * 5, 86) * 4);
          if (PX.hash2(k + y0 * 3, r + ph * 7, 87) > dome * 1.1) continue;
          g.fillStyle = `rgba(${v < 0.3 ? C2 : C1},${(0.3 + 0.5 * dome).toFixed(2)})`; g.fillRect(E.snap(cx + k + lean * v), yf - r, 1, 1);
          o.spray?.(E.snap(cx + k + lean * v), yf - r, dome);
        }
      }
    }
    for(const [id,h] of this.histories) if(E.t-h.last>2 || E.t<h.last) this.histories.delete(id);
    E.gbOn = on; this.list.length = 0;
  }
}
PX.Falls = Falls;
PX.fallTime = fallTime;
})(typeof self !== "undefined" ? self : this);
