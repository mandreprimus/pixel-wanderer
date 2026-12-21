/* The engine's water that answers (simulation where things respond to each other).
 *
 * One small wave field over all the water in view - ponds, streams, the puddles in the road - the height of the surface
 * and how fast it is moving, a cell per art pixel of water, kept in the ground's own (flat, world) position so it holds
 * however the camera moves. Which cells are water is a mask: what is lake or stream (the land: kind 1) and what is
 * standing in the road's hollows just now (kind 2, remade as the puddles grow and shrink). A raindrop, a fish rising, a
 * duck paddling, a foot in a puddle, a skipped stone each push the surface down where they are; the push spreads as rings
 * (wide and flat, as rings look seen across water), the rings cross one another, come back off the shore, and die away.
 * Peaceful: stepped ten times a second, so a ring travels a few pixels a second and each step is small.
 * Rows are counted from the mirror line (G0 + 3) down. */
(function (G) {
"use strict";
const PX = G.PX;
const N = 2048, MASK = N - 1, RW = 80;
const CX = 0.24, CY = 0.24 * 0.16, DAMP = 0.972, LEVEL = 0.004;        // across, away (foreshortened: rings are ellipses about 0.4 as deep as wide), the loss per step, and the pull back to level

class WaveField {
  constructor() {
    this.h = new Float32Array(N * RW); this.v = new Float32Array(N * RW); this.w = new Uint8Array(N * RW);
    this.colX = new Int32Array(N).fill(-2147483648);
    this.energy = 0; this.acc = 0; this.tick = 0; this.prev = new Float32Array(N * RW);
  }
  /* The slot for world column wx, emptied if it held another column. */
  col(wx) {
    const i = wx & MASK;
    if (this.colX[i] !== wx) { this.colX[i] = wx; const o = i * RW; this.prev.fill(0, o, o + RW); this.h.fill(0, o, o + RW); this.v.fill(0, o, o + RW); this.w.fill(0, o, o + RW); this.chop?.fill(0, o, o + RW); }
    return i * RW;
  }
  /* Rows r0 (inclusive) to r1 (exclusive) of world column wx are water of the given kind (1 lake or stream, 2 puddle). */
  mark(wx, r0, r1, kind = 1) { const o = this.col(wx); for (let r = Math.max(0, r0); r < Math.min(RW, r1); r++) this.w[o + r] |= kind; }
  /* The water of a kind gone from a column (a puddle drying), its surface with it. */
  unmark(wx, kind) {
    const i = wx & MASK; if (this.colX[i] !== wx) return;
    for (let r = 0, o = i * RW; r < RW; r++) if (this.w[o + r] & kind) { this.w[o + r] &= ~kind; if (!this.w[o + r]) { this.prev[o + r] = this.h[o + r] = 0; this.v[o + r] = 0; if(this.chop) this.chop[o+r]=0; } }
  }
  /* A kind of water redrawn in a column: rows for which want(r) is true are water of that kind, the others not; a cell
   * that stays water keeps its waves, one that dries loses them (the puddles, as they grow and shrink: lakes.surface). */
  setKind(wx, kind, want) {
    const o = this.col(wx);
    for (let r = 0; r < RW; r++) { const on = want(r); if (on) this.w[o + r] |= kind; else if (this.w[o + r] & kind) { this.w[o + r] &= ~kind;
        if (!this.w[o + r]) { this.prev[o + r] = this.h[o + r] = 0; this.v[o + r] = 0; if(this.chop) this.chop[o+r]=0; } } }
  }
  /* (lakes.js: the lake's rows of a column.) */
  setColumn(wx, top, bot) { if (bot > top) this.mark(wx, top, bot, 1); }
  wet(wx, r) { const i = wx & MASK; return r >= 0 && r < RW && this.colX[i] === wx && this.w[i * RW + r] !== 0; }
  // Project a small circular impact onto the wet cells. Integrate the
  // Laplacian of a Gaussian by its normal derivative on each cell face.
  // Closed faces at the bank carry no flux. The paired differences telescope.
  rainImpact(x,y,amt,dx,dy){
    const cx=Math.round(x), cy=Math.round(y);
    if(!this.wet(cx,cy)) return false;
    const sigma=.075, area=dx*dy, r=sigma*4;
    const nx=Math.ceil(r/dx), ny=Math.ceil(r/dy);
    const profile=t=>Math.exp(-.5*t*t);
    // Integral of exp(-t²/2) from 0 to t, via a smooth erf approximation.
    const primitive=t=>1.253314137*Math.tanh(.79788456*t*(1+.044715*t*t));
    const weights=this.impulseWeights ||= [];
    let count=0, energy=0;
    for(let j=cy-ny;j<=cy+ny;j++){
      const v=(j-y)*dy/sigma, b=v-dy/(2*sigma), t=v+dy/(2*sigma);
      const fy=primitive(t)-primitive(b);
      for(let i=cx-nx;i<=cx+nx;i++){
        if(!this.wet(i,j)) continue;
        const u=(i-x)*dx/sigma, l=u-dx/(2*sigma), h=u+dx/(2*sigma);
        const fx=primitive(h)-primitive(l);
        const weight=fy*((i<cx+nx && this.wet(i+1,j)?h*profile(h):0)-
                         (i>cx-nx && this.wet(i-1,j)?l*profile(l):0))+
                     fx*((j<cy+ny && this.wet(i,j+1)?t*profile(t):0)-
                         (j>cy-ny && this.wet(i,j-1)?b*profile(b):0));
        weights[count++]=((i&MASK)*RW+j);
        weights[count++]=weight;
        energy+=weight*weight*area;
      }
    }
    // Equal incoming energy at each depth. The old seven-cell impulse
    // has sum of squared coefficients 1.86 at the road.
    if(energy>1e-10){
      const factor=amt*PX.CAM.D0/PX.CAM.F*Math.sqrt(1.86/energy);
      for(let i=0;i<count;i+=2){
        const kick=factor*weights[i+1];
        this.v[weights[i]]-=kick;
        this.energy=Math.max(this.energy,Math.abs(kick));
      }
    }
    return true;
  }
  /* Something touches the water: the surface pushed down (amt > 0) over a cell and, more gently, its neighbours. */
  poke(wx, r, amt) {
    wx = Math.floor(wx); r = Math.floor(r);
    if (!this.wet(wx, r)) return false;
    for (const [dx, dy, k] of [[0, 0, 1], [-1, 0, 0.3], [1, 0, 0.3], [-2, 0, -0.5], [2, 0, -0.5], [-3, 0, -0.3], [3, 0, -0.3]])   // down in the middle, heaped up round it: no water is added or lost
      if (this.wet(wx + dx, r + dy)) this.v[((wx + dx) & MASK) * RW + r + dy] -= amt * k;
    this.energy = Math.max(this.energy, Math.abs(amt));
    return true;
  }
  /* The height of the surface at a cell (0 level, + a crest, - a trough), and its slope across: what bends a reflection. */
  at(wx, r) {
    const i = wx & MASK;
    if (this.colX[i] !== wx || r < 0 || r >= RW) return 0;
    const wave = this.train?.[r];
    return this.display(i * RW + r) + (wave ? this.elevation(r, wx) * PX.CAM.F / wave.depth : 0);
  }
  elevation(r, wx) {
    let h = 0;
    for (const mode of this.train[r].modes) h += mode.a * Math.cos(mode.phase + mode.dx * wx);
    return h;
  }
  // Follow a sloping beach column. In shallow water group speed falls
  // to sqrt(g h). Conserve energy flux until wave height reaches .78 h.
  // The bore carries the lost energy as foam and leaves a draining film.
  swash(wx, time, elevation, rowsPerM, length, exposure) {
    this.beach ||= new Array(N);
    const slot = Math.floor(wx) & MASK;
    let b = this.beach[slot];
    if (!b || b.x !== Math.floor(wx) || time < b.t)
      b = this.beach[slot] = {x: Math.floor(wx), t: time, foam: 0, film: 0};
    const dt = time - b.t;
    b.t = time;
    const slope = .08, h = slope / rowsPerM;
    const group = .5 * Math.sqrt(9.81 * length / (2*Math.PI));
    const crest = Math.max(0, elevation) * exposure * Math.sqrt(group / Math.sqrt(9.81*h));
    const limit = .39*h, excess = Math.max(0, crest*crest - limit*limit);
    const run = (Math.min(crest, limit) + Math.sqrt(excess)) / slope;
    b.foam = Math.max(b.foam*Math.exp(-dt/1.2), excess/(excess + limit*limit));
    b.film = Math.max(run, b.film*Math.exp(-dt/4));
    b.run = run;
    return b;
  }
  // Eight cells inland of the tide line. Each edge owns a signed discharge.
  // Prepare all columns before exchanging volume so neither scan direction
  // nor repeated projections of a world column can move a crest twice.
  shoreColumn(wx,time,rowsPerM,bed){
    const slot=Math.floor(wx)&MASK;
    const shore=this.shore ||= new Array(N);
    let c=shore[slot];
    if(!c || c.x!==Math.floor(wx) || time<c.t || time-c.t>.5){
      const cells=()=>new Float32Array(8);
      c=shore[slot]={x:Math.floor(wx),t:time,h:cells(),air:cells(),qx:cells(),qy:cells(),
        dh:cells(),da:cells(),wet:cells()};
    }
    c.bed=bed;
    c.scale=rowsPerM;
    return c;
  }
  shoreStep(cols,time){
    const dt=Math.min(.1,Math.max(0,time-(this.shoreTime??time-1/30)));
    this.shoreTime=time;
    if(!dt) return;
    const steps=Math.ceil(dt*60), ds=dt/steps, dy=.5, slope=.08;
    for(let n=0;n<steps;n++){
      let left=null;
      for(const c of cols){
        if(!c || left===c){left=c;continue;}
        const bore=c.bore;
        const head=Math.max(0,slope*bore.run);
        if(head>c.h[0]){
          c.air[0]+=(head-c.h[0])*bore.foam;
          c.h[0]=head;
        }
        // Open offshore boundary on the backwash.
        if(!head){
          const keep=Math.exp(-ds*Math.sqrt(9.81*c.h[0])/dy);
          c.h[0]*=keep; c.air[0]*=keep;
        }
        for(let j=0;j<8;j++){
          if(j<7) this.shoreFlux(c,j,c,j+1,c.qy,dy,ds,slope*dy);
          if(left && left.x<c.x && c.x-left.x<=4)
            this.shoreFlux(left,j,c,j,left.qx,(c.x-left.x)*PX.CAM.D0/PX.CAM.F,ds,c.bed-left.bed);
          else if(!left) c.qx[j]=0;
        }
        left=c;
      }
      left=null;
      for(const c of cols){
        if(!c || left===c){left=c;continue;}
        for(let j=0;j<8;j++){
          const depth=c.h[j]+c.dh[j];
          // Infiltration removes the entrained fraction with the water.
          c.h[j]=Math.max(0,depth-.003*ds);
          c.air[j]=depth>0 ? Math.max(0,c.air[j]+c.da[j])*c.h[j]/depth*Math.exp(-ds/1.2) : 0;
          c.wet[j]=c.h[j]>.002 ? 1 : c.wet[j]*Math.exp(-ds/4);
          c.dh[j]=c.da[j]=0;
        }
        c.t=time;
        left=c;
      }
    }
  }
  shoreFlux(a,i,b,j,q,dx,dt,rise){
    // Only the depth above the higher sill participates. A dry uphill
    // neighbour cannot contribute pressure from the sand beneath it.
    const ha=Math.max(0,a.h[i]-Math.max(0,rise)), hb=Math.max(0,b.h[j]+Math.min(0,rise));
    const h=Math.max(ha,hb);
    if(!h){q[i]=0;return;}
    const flux=(q[i]+9.81*dt*h*(ha-hb)/dx)/(1+dt*(1+.04*Math.abs(q[i])/(h*h)));
    // At most four outgoing faces per cell.
    const amount=Math.max(-.25*hb,Math.min(.25*ha,flux*dt/dx));
    q[i]=amount*dx/dt;
    if(!amount) return;
    const gas=amount*(amount>0?a.air[i]/a.h[i]:b.air[j]/b.h[j]);
    a.dh[i]-=amount; b.dh[j]+=amount;
    a.da[i]-=gas; b.da[j]+=gas;
  }
  // Drag power varies as relative speed cubed. Deposit unresolved slope
  // variance around the stern, independently of the long displacement.
  wake(wx, r, speed) {
    const power = Math.min(1, (Math.abs(speed) / 2) ** 3);
    if (!power) return;
    this.chop ||= new Float32Array(N * RW);
    for (let x = wx - 2; x <= wx + 2; x++) for (let y = r - 1; y <= r + 1; y++) {
      if (!this.wet(x,y)) continue;
      const j = (x & MASK) * RW + y;
      this.chop[j] = Math.min(1, this.chop[j] + power / (1 + (x-wx)**2 + 3*(y-r)**2));
    }
    this.energy = Math.max(this.energy, power);
  }
  slope(wx, r) { return this.wet(wx - 1, r) && this.wet(wx + 1, r) ? (this.at(wx + 1, r) - this.at(wx - 1, r)) / 2 : 0; }
  // Incoming deep-water train. Z increases offshore, X to camera right.
  // Average elevation and its gradient over the depth spanned by a cell.
  swell(top, rows, time, wavelength, amplitude, angle = 0, plane = null) {
    const C = PX.CAM;
    this.train ||= [];
    // An exposed plane receives crossing seas. Shorter waves have less
    // height but comparable slope. Each band disperses independently.
    const bands = [[wavelength, amplitude, angle, 0]];
    if (plane) bands.push([wavelength*.43, amplitude*.29, -.49, 2.1],
      [wavelength*.17, amplitude*.095, .91, 4.4], [wavelength*.071, amplitude*.037, -1.13, .7]);
    for (let r = 0; r < rows; r++) {
      const y = top + r, rise = Math.max(1, y + .5 - C.GV);
      const depth = C.D0 * (C.rowAt(C.D0) - C.GV) / rise;
      const origin = plane ? plane.colOf(PX.W / 2, y) : PX.W / 2;
      const row = this.train[r] ||= { modes: [] };
      row.depth = depth;
      row.modes.length = bands.length;
      for (let i = 0; i < bands.length; i++) {
        const [length, height, heading, offset] = bands[i];
        const k = 2*Math.PI/length, kx = k*Math.sin(heading), kz = k*Math.cos(heading);
        const dx = kx*depth/C.F, dz = kz*depth/rise;
        // Gaussian pixel footprint suppresses spatial aliases beyond Nyquist.
        const a = height * Math.exp(-(dx*dx + dz*dz)/24);
        const phase = kz*depth + Math.sqrt(9.81*k)*time + offset - dx*origin
          + kx*((plane ? plane.cam/C.pxPerM(1) : 0) - (this.drift || 0));
        const m = row.modes[i] ||= {};
        m.a = a; m.phase = phase; m.dx = dx;
        m.across = -a*kx/PX.WAVE_TILT; m.toward = a*kz/PX.WAVE_TILT;
      }
    }
  }
  // RG8. Low six bits of each channel encode signed slope around 31.
  // The two high pairs carry the low and high bits of wake variance.
  // Offsets and strides are in cells.
  bendRow(r, c0, dc, n, out, o, step, all = false) {
    if (r < 0 || r >= RW) return;
    const { w, colX } = this, wave = this.train?.[r];
    // A single rotation per column avoids trig per pixel on the Pi.
    if (wave) {
      if (!this.sx || this.sx.length < n) {
        this.sx = new Float32Array(n); this.sz = new Float32Array(n);
      }
      const {sx, sz} = this;
      sx.fill(0); sz.fill(0);
      for (const m of wave.modes) {
        const ds = Math.sin(m.dx*dc), dc0 = Math.cos(m.dx*dc);
        let sn = Math.sin(m.phase+m.dx*c0), cs = Math.cos(m.phase+m.dx*c0);
        for (let j = 0; j < n; j++) {
          sx[j] += m.across*sn; sz[j] += m.toward*sn;
          const prev = sn; sn = sn*dc0 + cs*ds; cs = cs*dc0 - prev*ds;
        }
      }
    }
    if (this.energy <= 1 / 186) {                      // (nothing stirs it - advance leaves it lying under this: the wind's waves alone)
      if (!wave && !all) return;
      for (let k = 0, q = 2 * o; k < n; k++, q += 2 * step) {
        const vx = wave ? Math.round(31 * Math.max(-1, Math.min(1, this.sx[k]))) : 0, vz = wave ? Math.round(31 * Math.max(-1, Math.min(1, this.sz[k]))) : 0;
        if (vx || vz || all) { out[q] = 31 + vx; out[q + 1] = 31 + vz; } }
      return; }
    for (let k = 0; k < n; k++) {
      const wx = Math.round(c0 + k * dc), a = (wx - 1) & MASK, b = (wx + 1) & MASK, ia = a * RW + r, ib = b * RW + r;
      const sl = colX[a] === wx - 1 && colX[b] === wx + 1 && w[ia] && w[ib] ? (this.display(ib) - this.display(ia)) / 2 : 0;
      // and its slope toward the eye (rows count nearer): the high three bits, 3 + -3..3 - what tips the mirror's ray up
      // or down and the facet the glitter and Fresnel see (gpass mirrorCol)
      const c = (wx & MASK), ic = c * RW + r, own = colX[c] === wx && w[ic];
      const su = own && r > 0 && w[ic - 1] ? this.display(ic - 1) : own ? this.display(ic) : 0, sd = own && r + 1 < RW && w[ic + 1] ? this.display(ic + 1) : own ? this.display(ic) : 0, sz = (sd - su) / 2;
      const vz=Math.round(31*Math.max(-1,Math.min(1,sz*1.5+(wave?this.sz[k]:0))));
      const vx=Math.round(31*Math.max(-1,Math.min(1,sl*3+(wave?this.sx[k]:0))));
      const chop=own && this.chop ? Math.round(15*this.chop[ic]) : 0;
      if(vx || vz || chop || all){
        const offset=2*(o+k*step);
        out[offset]=(31+vx)|((chop&3)<<6);
        out[offset+1]=(31+vz)|((chop>>2)<<6);
      }
    }
  }
  /* One step of the surface between world columns a and b (the water in view). Land does not move: a wave meeting
   * the shore comes back. */
  step(a, b) {
    const { h, v, w, colX } = this; let e = 0;
    const hAt = (wx, y, c) => { const j = wx & MASK; return colX[j] === wx && w[j * RW + y] ? h[j * RW + y] : c; };
    for (let wx = a; wx <= b; wx++) {
      const i = wx & MASK; if (colX[i] !== wx) continue;
      const o = i * RW;
      for (let y = 0; y < RW; y++) {
        if (!w[o + y]) continue;
        const c = h[o + y], hl = hAt(wx - 1, y, c), hr = hAt(wx + 1, y, c), hu = y > 0 && w[o + y - 1] ? h[o + y - 1] : c, hd = y + 1 < RW && w[o + y + 1] ? h[o + y + 1] : c;
        v[o + y] = (v[o + y] + CX * (hl + hr - 2 * c) + CY * (hu + hd - 2 * c) - LEVEL * c) * DAMP;
      }
    }
    for (let wx = a; wx <= b; wx++) {
      const i = wx & MASK; if (colX[i] !== wx) continue;
      for (let y = 0, o = i * RW; y < RW; y++) { if (!w[o + y]) continue; if (this.chop) e = Math.max(e, this.chop[o+y] *= .94);
        this.prev[o + y] = h[o + y]; h[o + y] += v[o + y]; const m = Math.abs(h[o + y]) + Math.abs(v[o + y]); if (m > e) e = m; }
    }
    this.energy = e;
  }
  // Upwind transport of both components after each solver tick, in
  // downstream-to-upstream order so a value moves at most one cell.
  advect(a,b) {
    const dx = this.current || 0, dy = this.stream || 0;
    if (!dx && !dy) return;
    const sign = Math.sign(dx) || 1;
    for (let x = sign > 0 ? b : a; x >= a && x <= b; x -= sign) {
      const i = x & MASK;
      if (this.colX[i] !== x) continue;
      for (let y = RW-1; y >= 0; y--) {
        const j = i*RW+y, mask = this.w[j];
        if (!(mask & 1)) continue;
        const stream = mask & 4;
        const source = stream ? j-1 : ((x-sign)&MASK)*RW+y;
        if (stream ? !y || !(this.w[source]&4) : !dx || !this.wet(x-sign,y)) continue;
        const k = Math.min(1, .1 * (stream ? dy : Math.abs(dx)));
        this.h[j] += k*(this.h[source]-this.h[j]);
        if (this.chop) this.chop[j] += k*(this.chop[source]-this.chop[j]);
        this.v[j] += k*(this.v[source]-this.v[j]);
      }
    }
  }
  /* Time passing: ten steps a second, none at all once the water lies still. */
  due(dt) { return Math.floor((this.acc + dt + 1e-10) * 10); }
  advance(dt, a, b, force) {
    const ticks = this.due(dt);
    this.acc = Math.max(0, this.acc + dt - ticks / 10);
    for (let i = 0; i < ticks; i++) {
      this.tick++;
      if (force) force(this.tick);
      if (this.energy > 1/186) { this.step(a, b); this.advect(a,b); }
    }
    return ticks;
  }
  display(i) { return this.prev[i] + (this.h[i] - this.prev[i]) * (10 * this.acc); }
  /* The surface as pixels: put(wx, row, level, kind) for every cell standing clear of the level water - 2 a crest
   * catching the sky, 1 a lesser one, -1 a trough; kind the water's (1 lake or stream, 2 puddle). */
  each(a, b, put) {
    if (this.energy <= 0.05) return;
    const { h, w, colX } = this;
    for (let wx = a; wx <= b; wx++) {
      const i = wx & MASK; if (colX[i] !== wx) continue;
      for (let y = 0, o = i * RW; y < RW; y++) { if (!w[o + y]) continue; const c = this.display(o + y); if (c > 0.2) put(wx, y, c > 0.45 ? 2 : 1, w[o + y]); else if (c < -0.32) put(wx, y, -1, w[o + y]); }
    }
  }
}
/* Water lying on a plane beyond the ground's rows - the sea to the horizon, a fen's mere, flooded flats, a vista's lake -
 * on the same wave field as the ponds: rain rings, the wind's ruffle, a wake or a whale's back push it, the rings spread
 * and come back off the shore, and the mirror (reflect.js) is bent where it slopes. A screen pixel (x, y) is the field's
 * column x + the row's scroll, so neighbours on screen are neighbours on the water and each row slides at its own depth's
 * pace (rate(y): how fast that row moves with the camera; cam: how far the camera has come). Rows count from yW down.
 * The scroll is counted from a base set now and then (rows sliding at different paces would otherwise spread their
 * columns past the field's width); it is moved only while the water lies still, or when it must. */
class PlaneWater {
  constructor(seed = 1) { this.F = new WaveField(); this.seed = seed >>> 0; this.fr = 0; this.base = null; this.n = -1; }
  colOf(x, y) { return Math.round(x + (this.cam - this.base) * this.rate(y)); }
  /* Once a frame: the water's extent [x0, x1) x [yW, yB), its rows' pace and the camera; then the wind and rain on it
   * and time passing. o.ruffle: how much the wind roughens it (the sea: 1; a sheltered mere less; a mirror flat nearly 0). */
  frame(E, o) {
    if (this.n === E.profN) return this; this.n = E.profN;
    const F = this.F, step = E.dtLast ?? 0.033;
    this.x0 = Math.max(0, Math.floor(o.x0)); this.x1 = Math.min(PX.W, Math.ceil(o.x1)); this.yW = o.yW; this.rows = Math.min(RW, o.yB - o.yW); this.rate = o.rate; this.cam = o.cam;
    if (this.base === null) this.base = o.cam;
    const spread = Math.abs(o.cam - this.base) * Math.max(o.rate(o.yW), o.rate(o.yB - 1));
    if (spread > 1400 || (spread > 600 && F.energy < 0.05)) this.base = o.cam;   // (the columns start afresh: lying still, nothing is lost)
    for (let r = 0; r < this.rows; r++) { const y = this.yW + r; for (let x = this.x0; x < this.x1; x++) F.mark(this.colOf(x, y), r, r + 1, 1); }
    const ca = Math.min(this.colOf(this.x0, this.yW), this.colOf(this.x0, this.yW + this.rows - 1)) - 4, cb = Math.max(this.colOf(this.x1, this.yW), this.colOf(this.x1, this.yW + this.rows - 1)) + 4;
    F.current = (o.current || 0) * PX.CAM.pxPerM(this.rate(this.yW + this.rows / 2));
    F.drift = (F.drift || 0) + (o.current || 0)*step;
    if (o.swell) F.swell(this.yW, this.rows, E.t, o.swell.length, o.swell.amplitude, o.swell.angle, this);
    F.advance(step, ca, cb, () => {
      const fr = ++this.fr, rnd = (k) => PX.hash01(fr * 131 + k, this.seed % 9973);
      o.force?.(fr);
      const rx = () => this.x0 + rnd(fr + 2) * (this.x1 - this.x0);
      // (rain: each drop rings the water where it lands, at its own distance - fx.js, engine.dropLands)
      const gust = E.water?.calmNow ? 1 - E.water.calmNow() : E.windStrength ? Math.min(1.2, E.windStrength()) : 0.3, ruffle = (o.ruffle ?? 0.3) * gust;   // the wind: catspaws, more of them nearer (a row's cells are wider there)
      // (each where a gust touches the water - the game's gust pattern, E.life.gustAt, when it has one: a lull leaves the
      // water still, so a gust's patch runs across it)
      const gustAt = E.life && E.life.gustAt ? (x) => E.life.gustAt(x, 1, 0.3) : () => 0.5;
      for (let n = Math.floor(ruffle * 4 * (this.x1 - this.x0) / 200 + rnd(7)); n > 0; n--) { const x = this.x0 + rnd(40 + n) * (this.x1 - this.x0), gu = gustAt(x);
        if (rnd(90 + n) <= gu * gu) this.poke(x, this.yW + Math.floor(Math.sqrt(rnd(60 + n)) * this.rows), 0.45 + 0.4 * rnd(80 + n)); }
      if (o.fish && rnd(3) < 1 - 0.996 ** 3 && E.lsLast && E.lsLast.night < 0.8) this.poke(rx(), this.yW + 3 + Math.floor(rnd(5) * (this.rows - 3)), 1.6);   // a fish rising
    });
    return this;
  }
  // Project a small circular impact onto the wet cells. Integrate the
  // Laplacian of a Gaussian by its normal derivative on each cell face.
  // Closed faces at the bank carry no flux. The paired differences telescope.
  rainImpact(x,y,amt,dx,dy){
    const cx=Math.round(x), cy=Math.round(y);
    if(!this.wet(cx,cy)) return false;
    const sigma=.075, area=dx*dy, r=sigma*4;
    const nx=Math.ceil(r/dx), ny=Math.ceil(r/dy);
    const profile=t=>Math.exp(-.5*t*t);
    // Integral of exp(-t²/2) from 0 to t, via a smooth erf approximation.
    const primitive=t=>1.253314137*Math.tanh(.79788456*t*(1+.044715*t*t));
    const weights=this.impulseWeights ||= [];
    let count=0, energy=0;
    for(let j=cy-ny;j<=cy+ny;j++){
      const v=(j-y)*dy/sigma, b=v-dy/(2*sigma), t=v+dy/(2*sigma);
      const fy=primitive(t)-primitive(b);
      for(let i=cx-nx;i<=cx+nx;i++){
        if(!this.wet(i,j)) continue;
        const u=(i-x)*dx/sigma, l=u-dx/(2*sigma), h=u+dx/(2*sigma);
        const fx=primitive(h)-primitive(l);
        const weight=fy*((i<cx+nx && this.wet(i+1,j)?h*profile(h):0)-
                         (i>cx-nx && this.wet(i-1,j)?l*profile(l):0))+
                     fx*((j<cy+ny && this.wet(i,j+1)?t*profile(t):0)-
                         (j>cy-ny && this.wet(i,j-1)?b*profile(b):0));
        weights[count++]=((i&MASK)*RW+j);
        weights[count++]=weight;
        energy+=weight*weight*area;
      }
    }
    // Equal incoming energy at each depth. The old seven-cell impulse
    // has sum of squared coefficients 1.86 at the road.
    if(energy>1e-10){
      const factor=amt*PX.CAM.D0/PX.CAM.F*Math.sqrt(1.86/energy);
      for(let i=0;i<count;i+=2){
        const kick=factor*weights[i+1];
        this.v[weights[i]]-=kick;
        this.energy=Math.max(this.energy,Math.abs(kick));
      }
    }
    return true;
  }
  /* Something touches the water at screen (x, y). */
  rainImpact(x,y,amt){
    const row=Math.round(y);
    if(this.base===null || row<this.yW || row>=this.yW+this.rows) return false;
    const dx=PX.CAM.D0/(PX.CAM.F*this.rate(row));
    return this.F.rainImpact(x+(this.cam-this.base)*this.rate(row),y-this.yW,amt,dx,
      dx*PX.CAM.F/Math.max(1,row-PX.CAM.GV));
  }
  poke(x, y, amt) { if (this.base === null || y < this.yW || y >= this.yW + this.rows) return false; return this.F.poke(this.colOf(x, y), y - this.yW, amt); }
  /* The surface's height at screen (x, y), in the field's units (a px lift at that row): what floats there rides it. */
  heightAt(x, y) { if (this.base === null || y < this.yW || y >= this.yW + this.rows) return 0; return this.F.at(this.colOf(x, y), Math.floor(y - this.yW)); }
}
PX.WaveField = WaveField; PX.PlaneWater = PlaneWater; PX.WAVE_ROWS = RW;
})(typeof self !== "undefined" ? self : globalThis);
