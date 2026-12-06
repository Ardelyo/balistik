import * as THREE from 'three';
import { gnd, clamp, lerp, smoothstep } from '../game/config.js';
import { J } from '../game/player.js';

// ---------------------------------------------------------------------------
// NewsCrew: what KBN can actually show from the field, and nothing else.
//
// In news mode there is no film director: every picture comes from a KBN camera that is
// somewhere in the world, operated by a person, with that person's limits.
//   BASE     a crew outside the launch base, on a tripod 1.3–1.7 km away, long lens. It catches
//            the launch and follows the climb until the round is too small to keep in frame.
//   TELE     a crew on high ground 1.2–1.7 km from the place under threat, long lens on a tripod.
//   HELI     the channel's helicopter orbiting 2 km out, gyro-stabilised long lens.
//   REP      the reporter's live shot: Andi in front of the camera, the place behind him.
//   SHOULDER the reporter's camera operator turning off him to the sky, hand-held.
// The operator lags behind what he follows, zooms by hand on a rocker, loses the round when it
// is too fast, and is jolted when the blast wave reaches him (it arrives at the speed of sound,
// so a camera 1.5 km away shakes about 4 s after the flash). The control room cuts between
// feeds every few seconds, and holds still on one camera in the last seconds before an impact.
// ---------------------------------------------------------------------------

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const _a = V(), _b = V();
const targetOf = (m) => m.target || m.goal || null;
// is the straight line a → b clear of the ground?
function los(a, b, steps = 18) {
    for (let i = 1; i < steps; i++) {
        const u = i / steps; _a.lerpVectors(a, b, u);
        if (gnd(_a.x, _a.z) + 1.5 > _a.y) return false;
    }
    return true;
}
// a spot for a tripod crew around point P: as high as possible with a clear view of P
function crewSpot(P, dMin, dMax, prefer) {
    let best = null, bs = -1e9;
    const aim = V(P.x, gnd(P.x, P.z) + 25, P.z);
    for (let k = 0; k < 16; k++) {
        const a = prefer != null && k < 8 ? prefer + rnd(-0.9, 0.9) : rnd(0, Math.PI * 2), d = rnd(dMin, dMax);
        const x = P.x + Math.cos(a) * d, z = P.z + Math.sin(a) * d;
        const p = V(x, gnd(x, z) + 3, z);
        let lift = 0;
        while (!los(p, aim) && lift < 60) { p.y += 6; lift += 6; }       // a rooftop or a tower
        const sc = (lift < 60 ? 100 : 0) - lift * 0.8 + (p.y - gnd(P.x, P.z)) * 0.15 + Math.random() * 6;
        if (sc > bs) { bs = sc; best = p; }
    }
    return best;
}
const fovFor = (width, dist, lo = 1.1, hi = 60) => clamp(2 * Math.atan(width / 2 / Math.max(1, dist)) * 57.2958, lo, hi);
const kmText = (m) => m >= 1000 ? `${(m / 1000).toFixed(1).replace('.', ',')} KM` : `${Math.round(m / 50) * 50} M`;

export const FEED_LABEL = {
    base: 'KAMERA KBN · LUAR PANGKALAN',
    tele: 'KAMERA KBN · TELE',
    heli: 'HELIKOPTER KBN',
    rep: 'KAMERA KBN · LAPORAN LANGSUNG',
    shoulder: 'KAMERA KBN · LANGSUNG',
    road: 'KAMERA KBN · JALAN MENUJU LOKASI',
    scene: 'KAMERA KBN · GARIS POLISI',
};

export class NewsCrew {
    constructor() {
        this.out = { pos: V(), look: V(0, 0, -1), fov: 30, hand: 0, up: null, near: 0.1 };
        this.feed = ''; this.feedT = 0; this.dur = 6;
        this.P = V(); this.ops = {}; this.handT = Math.random() * 40;
        this.shake = 0; this.jolts = [];
    }

    // place the crews for an incident at P (and at the launch site L, if it is ours)
    deploy(W, N, P, L, launchM, opts = {}) {
        this.P.copy(P); this.L = L ? L.clone() : null; this.launchM = launchM || null;
        this.jolts = []; this.blastSeen = null; this.N = N; this.W = W;
        this.repReady = opts.repReady ?? 0; this.heliReady = opts.heliReady ?? 0; this.near = !!opts.near;
        this.lost = false; this.lostT = -99; this.backT = 0; this.knock = null; this.knockPending = false; this.repOkAfter = 0;
        this.blastT = -99;
        this.tele = crewSpot(P, 1150, 1650);
        this.base = L ? crewSpot(L, 1300, 1700) : null;
        this.heliA = rnd(0, Math.PI * 2); this.heliR = rnd(1700, 2200); this.heliH = rnd(480, 650);
        // the reporter: where the crew already is, or (still on the road) nowhere yet
        this.reporter = opts.rep || N.staff.reporter;
        if (opts.at) N._putReporter(this.reporter, P, { x: opts.at.x, z: opts.at.z });
        else if (this.repReady <= (opts.t || 0)) N.placeReporter(P, W.batteryCenter);
        else { this.reporter.hidden = true; N.van.visible = false; this.placed = false; }
        this.placed = !!opts.at || this.repReady <= (opts.t || 0);
        this.ops = {};
        this.feed = ''; this.feedT = 0; this.seq = 0;
        this.repDist = this.reporter ? this.reporter.pos.distanceTo(P) : 600;
    }
    retarget(P) {
        if (P.distanceTo(this.P) < 600) { this.P.copy(P); return; }
        this.P.copy(P); this.tele = crewSpot(P, 1150, 1650); this.ops.tele = null; this.ops.heli = null;
    }

    // ------------------------------------------------------------ feeds
    // each returns { pos, want, width, lag, zoomRate, hand, gyro }
    _feed(name, ctx) {
        const P = this.P, gP = gnd(P.x, P.z), t = ctx.t, since = ctx.since, m = ctx.track;
        const plume = since < 40 ? Math.min(650, since * 90) : 650;
        const afterLook = () => V(P.x, gP + 30 + plume * 0.38, P.z);
        const afterW = () => 260 + Math.min(700, since * 70);
        switch (name) {
            case 'base': {
                const lm = this.launchM;
                const alive = lm && lm.alive && lm.pos.distanceTo(this.base) < 11000;
                const want = alive ? lm.pos.clone() : (this.baseLast || this.L).clone();
                if (alive) this.baseLast = lm.pos.clone();
                const agl = alive ? lm.pos.y - gnd(lm.pos.x, lm.pos.z) : 400;
                return { pos: this.base, want, width: alive ? 45 + agl * 0.35 : 500, lag: 2.2, zoomRate: 1.4, hand: 0.0012 };
            }
            case 'tele': {
                let want, width;
                if (since < 30) { want = afterLook(); width = afterW(); }
                else if (m && m.alive && m.pos.distanceTo(P) < 5000 && ctx.tti > 2.6) { want = m.pos.clone(); width = 160; }
                else { want = V(P.x, gP + 22, P.z); width = ctx.tti < 6 ? 340 : 240; }
                return { pos: this.tele, want, width, lag: 1.7, zoomRate: 1.2, hand: 0.0014 };
            }
            case 'heli': {
                this.heliA += ctx.dt * 0.022;
                const pos = V(P.x + Math.cos(this.heliA) * this.heliR, gP + this.heliH, P.z + Math.sin(this.heliA) * this.heliR);
                const want = since < 30 ? afterLook() : V(P.x, gP + 15, P.z);
                return { pos, want, width: since < 30 ? afterW() * 1.2 : 420, lag: 0.7, zoomRate: 0.6, hand: 0.0004, gyro: true };
            }
            case 'rep': {
                const r = this.reporter; if (!r) return null;
                const h = r.joints[J.HEAD], d = _b.copy(P).sub(r.pos).setY(0).normalize().clone(), sd = V(-d.z, 0, d.x);
                const pos = r.pos.clone().addScaledVector(d, -2.8).addScaledVector(sd, 0.6); pos.y = r.pos.y + 1.6;
                // the reporter on the left third, the place over his shoulder
                const want = h.clone().addScaledVector(sd, 0.55).addScaledVector(d, 2.0); want.y = h.y - 0.02;
                return { pos, want, fixedFov: 40, lag: 6, zoomRate: 3, hand: 0.0022 };
            }
            case 'road': {
                // a crew at the roadside, long lens on a unit racing to the scene
                const R = this.roadCam; if (!R || !R.v || R.v.wrecked) return null;
                const want = R.v.pos.clone(); want.y += 1.3;
                return { pos: R.pos, want, width: 16 + R.v.L * 1.4, lag: 3.2, zoomRate: 1.4, hand: 0.0016 };
            }
            case 'scene': {
                // the crew at the police line: the responders at work, the smoke behind them
                const S = this.sceneCam; if (!S) return null;
                const want = S.c.clone(); want.y += 3 + Math.min(40, since * 0.4);
                return { pos: S.pos, want, width: 110, lag: 1.2, zoomRate: 1, hand: 0.002 };
            }
            case 'shoulder': {
                const r = this.reporter; if (!r) return null;
                const d = _b.copy(P).sub(r.pos).setY(0).normalize().clone(), sd = V(-d.z, 0, d.x);
                const pos = r.pos.clone().addScaledVector(d, -2.2).addScaledVector(sd, 1.6); pos.y = r.pos.y + 1.62;
                let want, width;
                if (since < 30) { want = afterLook(); width = afterW() * 1.1; }
                else if (m && m.alive && m.pos.distanceTo(pos) < 6000) { want = m.pos.clone(); width = 420; }
                else { want = V(P.x, gP + 40, P.z); width = 520; }
                return { pos, want, width, lag: 2.6, zoomRate: 1.6, hand: 0.0042 };
            }
        }
        return null;
    }
    _ok(name, ctx) {
        if (name === 'base') return !!(this.base && this.launchM && this.launchM.alive && ctx.t - ctx.launchT < 14);
        if (name === 'rep' || name === 'shoulder') return !!this.reporter && this.placed && !this.lost && ctx.t >= this.repOkAfter;
        if (name === 'heli') return ctx.t >= this.heliReady;
        if (name === 'tele') return !!this.tele;
        if (name === 'road') return ctx.since > 3 && !!this._roadV(ctx);
        if (name === 'scene') return ctx.since > 12 && !!this._cop(ctx);
        return true;
    }
    _roadV(ctx) {
        const R = ctx.response; if (!R) return null;
        let best = null, bd = 2600;
        for (const v of R.list) { if (v.civil || !v.moving || v.wrecked || !v.sirens && v.kind !== 'army' && v.kind !== 'bus') continue; const d = v.pos.distanceTo(this.P); if (d > 90 && d < bd) { bd = d; best = v; } }
        return best;
    }
    _cop(ctx) {
        const R = ctx.response, I = R && R.latest(); if (!I || I.p.distanceTo(this.P) > 400) return null;
        return I.units.find(v => v.kind === 'police' && v.onScene && !v.wrecked) || null;
    }
    _arrive(ctx) {
        if (this.placed || ctx.t < this.repReady) return;
        this.placed = true; this.N.placeReporter(this.P, this.W.batteryCenter);
        this.repDist = this.reporter.pos.distanceTo(this.P);
    }
    _next(ctx) {
        const order = ctx.since < 99 ? ['rep', 'heli', 'road', 'tele', 'scene', 'shoulder', 'road', 'heli', 'scene'] : ['rep', 'tele', 'heli', 'shoulder', 'tele'];
        for (let k = 0; k < order.length; k++) {
            const n = order[(this.seq + k) % order.length];
            if (n !== this.feed && this._ok(n, ctx)) { this.seq = (this.seq + k + 1) % order.length; return n; }
        }
        return this._ok('heli', ctx) ? 'heli' : 'tele';
    }
    _cut(name, ctx) {
        this.feed = name; this.feedT = 0; this.cutFlag = true;
        if (name === 'road') {
            const v = this._roadV(ctx); const h = V(Math.sin(v.yaw), 0, Math.cos(v.yaw)), sd = V(-h.z, 0, h.x);
            const p = v.pos.clone().addScaledVector(h, 60 + v.v * 2).addScaledVector(sd, 11); p.y = gnd(p.x, p.z) + 1.7;
            this.roadCam = { v, pos: p }; this.ops.road = null;
        }
        if (name === 'scene') {
            const cop = this._cop(ctx), I = ctx.response.latest();
            const d = cop.pos.clone().sub(I.p).setY(0).normalize();
            const p = cop.pos.clone().addScaledVector(d, 9).add(V(-d.z * 3, 0, d.x * 3)); p.y = gnd(p.x, p.z) + 1.7;
            const c = I.p.clone().lerp(cop.pos, 0.55); c.y = gnd(c.x, c.z);
            this.sceneCam = { pos: p, c }; this.ops.scene = null;
        }
        this.dur = name === 'rep' ? rnd(7, 9.5) : name === 'base' ? rnd(6, 8) : rnd(5, 7.5);
        // a human operator: after the cut he is not yet on the subject; he looks a little off,
        // finds it, swings to it, and the focus hunts before it settles
        this.cutT = ctx.t;
        this.search = name !== 'rep' && name !== 'heli' && Math.random() < 0.75 ? { until: ctx.t + rnd(0.6, 1.8), yaw: (Math.random() < 0.5 ? -1 : 1) * rnd(0.12, 0.4), pitch: rnd(-0.08, 0.12) } : null;
        this.hunt = name === 'heli' ? 0.4 : name === 'rep' ? 0.25 : 1;
        const f = this._feed(name, ctx);
        if (f && !this.ops[name]) this.ops[name] = { look: f.want.clone(), fov: f.fixedFov || fovFor(f.width * 2, f.pos.distanceTo(f.want)) };
        if (f && this.ops[name] && name !== 'heli') {
            // a fresh cut starts a little wide and searching, like an operator finding the shot
            this.ops[name].look.lerp(f.want, 0.7);
        }
    }

    // ------------------------------------------------------------ per frame
    // ctx: { t, dt, since (s since the last blast, 99 if none), blastP, tti, track, launchT }
    update(ctx, cam) {
        const dt = ctx.dt;
        this.feedT += dt;
        this._arrive(ctx);
        if (ctx.blastP && ctx.blastP !== this.blastSeen) this.blastT = ctx.t;
        // the crew's own camera was knocked over: black, then the control room goes to another camera
        if (this.lost && ctx.t > this.lostUntil) { this.lost = false; this.backT = ctx.t; this.repOkAfter = ctx.t + 5; this._cut(this._ok('heli', ctx) ? 'heli' : 'tele', ctx); }
        // the control room: hold in the last seconds, cut to the field camera at the start
        const hold = ctx.tti < 6.5 || ctx.since < 3.8;
        const repOk = this._ok('rep', ctx);
        if (this.lost) { /* nothing to cut to until the control room reacts */ }
        else if (!this.feed) this._cut(this._ok('base', ctx) ? 'base' : this.near && repOk ? 'shoulder' : repOk && !hold ? 'rep' : 'tele', ctx);
        // a crew right under it stays on its own camera, turned to the sky: that is the picture
        else if (hold && this.near && repOk && ctx.tti < 6.5 && this.feed !== 'shoulder' && !this.knock) this._cut('shoulder', ctx);
        else if (hold && !this.near && (this.feed === 'rep' || this.feed === 'shoulder' || this.feed === 'base') && ctx.tti < 6.5) this._cut(this.tele && los(this.tele, V(this.P.x, gnd(this.P.x, this.P.z) + 20, this.P.z)) ? 'tele' : this._ok('heli', ctx) ? 'heli' : 'tele', ctx);
        else if (!hold && this.feedT > this.dur && !this.knock) this._cut(this._next(ctx), ctx);
        else if (this.feed === 'base' && !this._ok('base', ctx) && this.feedT > 2) this._cut(this._next(ctx), ctx);
        // a detonation: every crew is jolted when the blast wave arrives
        if (ctx.blastP && ctx.blastP !== this.blastSeen) {
            this.blastSeen = ctx.blastP;
            for (const k of ['base', 'tele', 'rep', 'shoulder']) {
                const p = k === 'tele' ? this.tele : k === 'base' ? this.base : this.reporter && this.reporter.pos;
                if (p) this.jolts.push({ k, at: ctx.t + p.distanceTo(ctx.blastP) / 343, s: clamp(900 / Math.max(300, p.distanceTo(ctx.blastP)), 0.25, 1.4) });
            }
            // close enough that the blast wave knocks the operator down
            const rd = this.reporter && this.placed ? this.reporter.pos.distanceTo(ctx.blastP) : 1e9;
            if (rd < 750 && (this.feed === 'shoulder' || this.feed === 'rep')) { this.knock = { at: ctx.t + rd / 343, u: 0, roll: (Math.random() < 0.5 ? -1 : 1) * rnd(1.1, 1.6) }; this.knockPending = true; }
            // the tele operator zooms out hard to catch the whole cloud
            if (this.ops.tele) this.ops.tele.punch = 1;
        }
        const f = this._feed(this.feed, ctx) || this._feed('heli', ctx);
        const op = this.ops[this.feed] || (this.ops[this.feed] = { look: f.want.clone(), fov: 30 });
        // a round in the sky is not found at once: the operator scans where he expects it first
        const m = ctx.track, onM = m && m.alive && f.want.distanceTo(m.pos) < 1;
        if (onM) {
            if (!op.foundAt || op.foundM !== m) { op.foundM = m; op.foundAt = ctx.t + rnd(1.2, 2.8); op.scan = V(rnd(-1, 1), rnd(-0.3, 0.6), rnd(-1, 1)).normalize(); }
            if (ctx.t < op.foundAt) { const k = f.pos.distanceTo(m.pos) * 0.18; f.want.addScaledVector(op.scan, k).add(V(Math.sin(ctx.t * 1.7) * k * 0.3, Math.sin(ctx.t * 1.1) * k * 0.2, 0)); f.width *= 1.6; }
        }
        let lag = f.lag;
        if (this.search) {
            if (ctx.t < this.search.until) {
                const d = f.want.clone().sub(f.pos), r = d.length(); d.applyAxisAngle(V(0, 1, 0), this.search.yaw); d.y += this.search.pitch * r;
                f.want.copy(f.pos).add(d); lag *= 0.6;
            } else { lag *= 3.2; if (ctx.t > this.search.until + 0.6) this.search = null; }
        }
        const prevDir = op.look.clone().sub(f.pos).normalize();
        op.look.lerp(f.want, 1 - Math.exp(-dt * lag));
        const dist = f.pos.distanceTo(op.look);
        let wantFov = f.fixedFov || fovFor(f.width, dist);
        if (op.punch) { op.punch = Math.max(0, op.punch - dt * 0.35); wantFov = Math.min(55, wantFov * (1 + op.punch * 1.6)); }
        op.fov = lerp(op.fov, wantFov, 1 - Math.exp(-dt * f.zoomRate));
        // shake from the blast wave reaching this crew
        let jolt = 0;
        for (const j of this.jolts) { if (j.k !== this.feed) continue; const u = ctx.t - j.at; if (u > 0 && u < 2.5) jolt += j.s * Math.exp(-u * 2.2) * (u < 0.1 ? u / 0.1 : 1); }
        this.jolts = this.jolts.filter(j => ctx.t - j.at < 3);
        const o = this.out;
        o.pos.copy(f.pos); o.look.copy(op.look); o.fov = op.fov; o.up = null; o.near = 0.1;
        o.pos.y = Math.max(o.pos.y, gnd(o.pos.x, o.pos.z) + 1.2);
        // motion blur on a whip pan; the focus hunting after a cut; auto-exposure after the flash
        const w = op.look.clone().sub(f.pos).normalize().angleTo(prevDir) / Math.max(dt, 1e-3);
        const zoomK = clamp(30 / Math.max(2, op.fov), 1, 8);
        const u = ctx.t - (this.cutT || 0);
        o.blur = clamp(w * zoomK * 0.25, 0, 1) + (this.hunt || 0) * 0.7 * Math.exp(-u * 2.2) * Math.abs(Math.sin(u * 7.5));
        const sb = ctx.t - this.blastT;
        o.expo = sb < 0 ? 1 : sb < 0.25 ? 1 + 1.8 * (1 - sb / 0.25) : 1 - 0.42 * Math.exp(-(sb - 0.25) * 1.1) * (1 - Math.exp(-(sb - 0.25) * 8));
        o.lost = this.lost;
        cam.up.set(0, 1, 0); cam.position.copy(o.pos); cam.lookAt(o.look);
        // knocked over: the camera drops and rolls, then the signal goes
        if (this.knock && ctx.t > this.knock.at) {
            const K = this.knock; K.u = Math.min(1, (ctx.t - K.at) / 0.7); this.knockPending = false;
            const e = K.u * K.u;
            cam.position.y = lerp(o.pos.y, gnd(o.pos.x, o.pos.z) + 0.3, e); cam.rotateZ(K.roll * e); cam.rotateX(0.5 * e);
            o.blur = Math.max(o.blur, 0.8 * (1 - K.u * 0.5)); o.expo = 1.4 - 0.4 * K.u;
            if (ctx.t - K.at > 0.95 && !this.lost) { this.lost = true; this.lostT = ctx.t; this.lostUntil = ctx.t + rnd(5, 7); this.knock = null; o.lost = true; }
        }
        // the hand on the camera: tripods barely move, a shoulder rig breathes; the jolt kicks it
        this.handT += dt;
        const k = this.handT, h = f.hand * (f.fixedFov ? 1 : clamp(30 / Math.max(1, op.fov), 1, 6) * 0.5);
        cam.rotateX((Math.sin(k * 1.3) * 0.6 + Math.sin(k * 2.9 + 1) * 0.3 + Math.sin(k * 7.3) * 0.1) * h * 3 + jolt * (Math.sin(k * 31) * 0.02 - 0.012));
        cam.rotateY((Math.sin(k * 1.1 + 2) * 0.6 + Math.sin(k * 3.3) * 0.3) * h * 3 + jolt * Math.sin(k * 27 + 1) * 0.02);
        if (f.gyro) cam.rotateZ(Math.sin(k * 0.3) * 0.004);
        // what the producer shows as the source
        const d = this.feed === 'heli' ? 0 : f.pos.distanceTo(this.P);
        this.label = this.lost ? '' : this.feed === 'heli' ? (ctx.t - this.heliReady < 8 && this.heliReady > 0 ? `${FEED_LABEL.heli} · BARU TIBA DI LOKASI` : FEED_LABEL.heli) : this.feed === 'rep' || this.feed === 'shoulder' || this.feed === 'scene' ? FEED_LABEL[this.feed] : `${FEED_LABEL[this.feed]} · ${kmText(d)} DARI LOKASI`;
        if (this.feed === 'base') this.label = `${FEED_LABEL.base} · ${kmText(f.pos.distanceTo(this.L))}`;
        return o;
    }
}
