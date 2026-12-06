import * as THREE from 'three';
import { gnd, clamp, lerp } from '../game/config.js';
import { J } from '../game/player.js';
import { SETS } from './newsroom.js';

// ---------------------------------------------------------------------------
// NewsDesk: the producer of a live news channel that never goes off the air (camera mode BERITA).
//
//   LIVE      the broadcast rolls on by itself: the anchor opens, hands over to a reporter in the
//             field, a professor in the studio, the government spokesperson at the lectern or a
//             guest on a video call; then the next story. Scenarios are drawn at random so the
//             programme does not repeat itself.
//   BREAKING  the player launches (or the enemy does): the programme is interrupted, the anchor
//             announces it ...
//   FIELD     ... and the channel cuts to its field footage, which the cinematic Director films
//             (news telephoto, CCTV, dashcam, residents' phones, onboard) up to the detonation.
//   REPLAY    the detonation again, in slow motion, from what the channel itself broadcast.
//   then back to the studio, where the stories are now about the aftermath (casualties, the
//   government's response, international law, hospitals, weather and smoke, the economy).
//
// The desk exposes the same surface the Director does (out, fx, style, headline, interview, score,
// events ...) as `view`, so the overlay and audio code in main.js treat both alike.
// ---------------------------------------------------------------------------

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const _a = V(), _b = V();
const lineDur = (s) => Math.max(2.6, 1.1 + s.length * 0.062);

// ---------------------------------------------------------------- camera setups
// each returns (o, u, dt): fill pose o = { pos, look, fov, hand } for progress u in 0..1
const fwdOf = (c) => V(-Math.sin(c.yaw), 0, -Math.cos(c.yaw));
const rgtOf = (c) => V(Math.cos(c.yaw), 0, -Math.sin(c.yaw));
function portrait(c, dist, off, dy, fov, drift = 0.25, hand = 0.0005) {
    return (o, u) => {
        const h = c.joints[J.HEAD], f = fwdOf(c), r = rgtOf(c);
        o.pos.copy(h).addScaledVector(f, dist - drift * u).addScaledVector(r, off); o.pos.y = h.y + dy;
        o.look.copy(h).addScaledVector(r, -off * 0.3); o.look.y = h.y - 0.1;
        o.fov = fov; o.hand = hand;
    };
}
const CAMS = {
    // ---- studio
    anchorWide: () => { const S = SETS.studio; return (o, u) => { o.pos.set(S.x + 0.6, S.y + 1.5, S.z + 4.5 - 0.9 * u); o.look.set(S.x - 0.1, S.y + 1.6, S.z - 3); o.fov = 42; o.hand = 0.0005; }; },
    anchorCrane: () => { const S = SETS.studio; return (o, u) => { o.pos.set(S.x - 0.9, S.y + lerp(3.3, 1.7, u), S.z + 4.2); o.look.set(S.x, S.y + 1.35, S.z - 1.4); o.fov = 40; o.hand = 0.0005; }; },
    anchorMed: (x) => portrait(x.staff.anchor, 2.4, 0.5, 0.05, 34, 0.35),
    anchorClose: (x) => portrait(x.staff.anchor, 1.6, -0.3, 0.02, 26, 0.2),
    wall: () => { const S = SETS.studio; return (o, u) => { o.pos.set(S.x - 1.8 + 1.2 * u, S.y + 1.5, S.z + 1.5); o.look.set(S.x + 0.2, S.y + 2.45, S.z - 5.2); o.fov = 34; o.hand = 0.0005; }; },
    twoShot: () => { const S = SETS.studio; return (o, u) => { o.pos.set(S.x + 1.9 + 0.3 * u, S.y + 1.45, S.z + 4.3 - 0.5 * u); o.look.set(S.x + 1.3, S.y + 1.35, S.z - 0.1); o.fov = 36; o.hand = 0.0005; }; },
    profMed: (x) => portrait(x.staff.prof, 2.3, 0.45, 0.05, 34, 0.3),
    profClose: (x) => portrait(x.staff.prof, 1.55, -0.28, 0.0, 26, 0.2),
    // ---- press room
    podWide: () => { const P = SETS.press; return (o, u) => { o.pos.set(P.x, P.y + 1.6, P.z + 3.6 - 0.6 * u); o.look.set(P.x, P.y + 1.65, P.z - 3); o.fov = 44; o.hand = 0.0005; }; },
    podMed: (x) => portrait(x.staff.gov, 2.5, 0.35, 0.0, 32, 0.4),
    podClose: (x) => portrait(x.staff.gov, 1.7, -0.25, 0.0, 26, 0.2),
    podSide: (x) => (o, u) => {
        const c = x.staff.gov, h = c.joints[J.HEAD], f = fwdOf(c), r = rgtOf(c);
        o.pos.copy(h).addScaledVector(f, 1.3).addScaledVector(r, 1.35 - 0.2 * u); o.pos.y = h.y - 0.1;
        o.look.copy(h); o.look.y -= 0.15; o.fov = 30; o.hand = 0.0007;
    },
    // ---- video call
    callMed: (x) => portrait(x.staff.guest, 1.55, 0.0, 0.03, 40, 0.1, 0.0009),
    callClose: (x) => portrait(x.staff.guest, 1.15, 0.0, 0.0, 34, 0.1, 0.0009),
    // ---- field reporter: the action behind him
    repMed: (x) => (o, u) => {
        const r = x.staff.reporter, h = r.joints[J.HEAD], d = x.focus.clone().sub(r.pos).setY(0).normalize(), sd = V(-d.z, 0, d.x);
        o.pos.copy(r.pos).addScaledVector(d, -2.9 + 0.4 * u).addScaledVector(sd, 0.55); o.pos.y = r.pos.y + 1.55;
        o.look.copy(h).addScaledVector(sd, 0.38); o.look.y = h.y - 0.05;
        o.fov = 38; o.hand = 0.0035;
    },
    repWide: (x) => (o, u) => {
        const r = x.staff.reporter, d = x.focus.clone().sub(r.pos).setY(0).normalize(), sd = V(-d.z, 0, d.x);
        o.pos.copy(r.pos).addScaledVector(d, -7 + 1.2 * u).addScaledVector(sd, 1.8); o.pos.y = r.pos.y + 1.7;
        o.look.copy(r.pos).addScaledVector(d, 60); o.look.y = r.pos.y + 18;
        o.fov = 52; o.hand = 0.0035;
    },
    repOS: (x) => (o, u) => {
        const r = x.staff.reporter, d = x.focus.clone().sub(r.pos).setY(0).normalize(), sd = V(-d.z, 0, d.x);
        o.pos.copy(r.pos).addScaledVector(d, -1.3).addScaledVector(sd, 0.45); o.pos.y = r.pos.y + 1.66;
        o.look.copy(x.focus); o.look.y = gnd(x.focus.x, x.focus.z) + 25;
        o.fov = lerp(26, 18, u); o.hand = 0.004;
    },
};
const SHOTS_BY = {
    anchor: ['anchorWide', 'anchorMed', 'anchorClose', 'anchorCrane', 'wall'],
    expert: ['twoShot', 'profMed', 'profClose'],
    press: ['podWide', 'podMed', 'podSide', 'podClose'],
    call: ['callMed', 'callClose'],
    field: ['repMed', 'repWide', 'repOS', 'repMed'],
};
const SET_OF = { anchor: 'studio', expert: 'studio', press: 'press', call: 'office', field: 'field' };
const WHO_OF = { anchor: 'anchor', expert: 'prof', press: 'gov', call: 'guest', field: 'reporter' };
const TAG_OF = { anchor: 'KBN', expert: 'ANALISIS', press: 'PERS', call: 'VIDEO', field: 'LAPANGAN' };
const SUB_OF = {
    anchor: 'STUDIO KBN · PUSAT BERITA', expert: 'STUDIO KBN · ANALISIS', press: 'KONFERENSI PERS · KEMENTERIAN PERTAHANAN',
    call: 'SAMBUNGAN VIDEO', field: 'LAPORAN LANGSUNG · LOKASI',
};

export class NewsDesk {
    constructor(dir) {
        this.dir = dir; this.view = this;
        this.out = { pos: V(), look: V(0, 0, -1), fov: 40, roll: 0, hand: 0, up: null, near: 0.05 };
        this.fx = { mono: 0, fade: 1, bars: 0, slow: 1, duck: 1, glitch: 0 };
        this.score = { tension: 0.1, riser: 0 }; this.events = [];
        this.style = 'studio'; this.headline = ''; this.subline = ''; this.tag = 'BERITA TERKINI'; this.src = '';
        this.interview = null; this.cur = null; this.act = 'IDLE'; this.liveCaption = ''; this.caption = ''; this.capFresh = false;
        this.newsSting = null; this.signalLost = false; this.warnT = null; this.blastT = -99; this.plateOn = true;
        this.ticker = null;
        this.mode = 'LIVE'; this.queue = []; this.beat = null; this.shot = null;
        this.seenM = new WeakSet(); this.lastScn = ''; this.impacts = 0; this._li = null; this.lastBlastP = null; this.calmFocus = null;
        this.focus = V(0, 0, -600); this.N = null; this.handT = Math.random() * 50; this.scn = '';
    }

    reset() {
        this.mode = 'LIVE'; this.queue = []; this.beat = null; this.shot = null; this.view = this;
        this.fx.fade = 1; this.fx.slow = 1; this.interview = null; this.first = true; this.replayPlaying = false;
    }
    leave(W) {
        if (this.N) { this.N.silence(); this.N.replay.stop(); }
        if (W && W.civ) W.civ.unfeature();
        this.view = this; this.replayPlaying = false;
    }

    // ------------------------------------------------------------ world watching
    _live(W) {
        const l = [];
        for (const m of W.missiles || []) if (m.alive) l.push(m);
        if (W.war && W.war.plus) for (const th of W.war.plus.list) if (th.alive) l.push(th);
        return l;
    }
    _figures(W) {
        const S = W.civ ? W.civ.stats : { dead: 0, hurt: 0, fled: 0 };
        return { impacts: this.impacts, dead: S.dead, hurt: S.hurt, fledN: Math.max(120, S.fled * 37), target: String(W.targetName || 'SASARAN').toUpperCase(), guestName: '' };
    }
    _focusNow(W) {
        if (this.lastBlastP && this.impacts > 0) return this.lastBlastP;
        if (!this.calmFocus) {
            const L = (W.structures || []).filter(s => s.alive && !s.civilian);
            this.calmFocus = (L.length ? pick(L).center : (W.batteryCenter || V(0, 0, -600))).clone();
        }
        return this.calmFocus;
    }

    // ------------------------------------------------------------ the programme
    _mk(kind, lines, o = {}) {
        const b = { kind, who: WHO_OF[kind], set: SET_OF[kind], lines, ld: lines.map(lineDur), li: -1, lt: 0, t: 0, tail: 0.8, done: false, shots: SHOTS_BY[kind], shotI: -1, headline: this.scn, ...o };
        b.total = b.ld.reduce((a, c) => a + c, 0) + b.tail;
        return b;
    }
    _plan(W) {
        const N = this.N, F = this._figures(W), war = !!W.war, after = this.impacts > 0; this.war = war;
        const ph = after ? 'after' : 'calm';
        const guestOf = (keys) => {
            const g = N.guestByKey(pick(keys)); F.guest = g; F.guestName = g.name;
            return g;
        };
        const A = (k, n) => this._mk('anchor', N.lines(k, ph, F, war));
        const head = (list) => pick(list).replace('{target}', F.target);
        const calm = [
            ['PERBATASAN', () => [A('open'), this._field('calm', F), A('toExpert'), this._expert('calm', F)]],
            ['DIPLOMASI', () => [A('open'), A('toPress'), this._press('calm', F), A('toExpert'), this._expert('calm', F)]],
            ['SIAGA WARGA', () => { guestOf(['bnpb', 'rs', 'ngo']); return [A('open'), A('toCall'), this._call('calm', F), A('toField'), this._field('calm', F)]; }],
            ['EKONOMI', () => { guestOf(['eco', 'diplo']); return [A('open'), A('toCall'), this._call('calm', F), A('toExpert'), this._expert('calm', F)]; }],
            ['PERTAHANAN', () => { guestOf(['jend', 'bmkg']); return [A('open'), A('toCall'), this._call('calm', F), A('toPress'), this._press('calm', F)]; }],
            ['CUACA', () => { guestOf(['bmkg']); return [A('open'), A('toCall'), this._call('calm', F), A('toField'), this._field('calm', F)]; }],
        ];
        const aft = [
            ['KORBAN', () => { guestOf(['rs', 'bnpb', 'ngo']); return [A('anchorAfter'), A('toField'), this._field('after', F), A('toCall'), this._call('after', F)]; }],
            ['RESPONS', () => [A('anchorAfter'), A('toPress'), this._press('after', F), A('toExpert'), this._expert('after', F)]],
            ['INTERNASIONAL', () => { guestOf(['law', 'diplo']); return [A('anchorAfter'), A('toCall'), this._call('after', F), A('toPress'), this._press('after', F)]; }],
            ['ASAP & EKONOMI', () => { guestOf(['bmkg', 'eco']); return [A('anchorAfter'), A('toCall'), this._call('after', F), A('toField'), this._field('after', F)]; }],
            ['ANALISIS', () => { guestOf(['jend']); return [A('anchorAfter'), A('toExpert'), this._expert('after', F), A('toCall'), this._call('after', F)]; }],
            ['KEMANUSIAAN', () => { guestOf(['ngo', 'rs']); return [A('anchorAfter'), A('toCall'), this._call('after', F), A('toField'), this._field('after', F)]; }],
        ];
        const pool = (after ? aft : calm).filter(s => s[0] !== this.lastScn);
        const [name, build] = pick(pool); this.lastScn = name;
        this.scn = head(after ? N.anchorHeads('after') : N.anchorHeads('calm'));
        const beats = build();
        // consecutive anchor beats are one beat
        const out = [];
        for (const b of beats) {
            const p = out[out.length - 1];
            if (p && p.kind === 'anchor' && b.kind === 'anchor') { p.lines.push(...b.lines); p.ld.push(...b.ld); p.total += b.total - b.tail; }
            else out.push(b);
        }
        for (const b of out) b.headline = this.scn;
        // a short breath between stories
        return out;
    }
    _field(ph, F) { return this._mk('field', this.N.lines('reporter', ph, F)); }
    _expert(ph, F) { return this._mk('expert', this.N.lines('prof', ph, F)); }
    _press(ph, F) { return this._mk('press', this.N.lines('gov', ph, F, this.war)); }
    _call(ph, F) { return this._mk('call', this.N.lines('guest', ph, F), { guest: F.guest }); }

    _nextBeat(W, t) {
        if (!this.queue.length) this.queue = this._plan(W);
        const b = this.queue.shift();
        this._beginBeat(b, W, t);
    }
    _beginBeat(b, W, t) {
        const N = this.N, prev = this.beat;
        this.beat = b; this.style = 'studio'; this.mode = this.mode === 'FIELD' || this.mode === 'REPLAY' ? 'LIVE' : this.mode;
        this.tag = b.tag || (this.impacts > 0 ? 'BERITA TERKINI' : 'LAPORAN KHUSUS');
        this.subline = b.sub || SUB_OF[b.kind];
        this.headline = b.headline || this.scn;
        this.src = b.kind === 'call' ? 'SAMBUNGAN VIDEO · TIDAK LANGSUNG DI STUDIO' : b.kind === 'press' ? 'SIARAN LANGSUNG · PERS RESMI' : '';
        N.setLight(b.set === 'field' ? 'studio' : b.set);
        const feed = (x) => x && (x.kind === 'call' || x.kind === 'field');
        if (feed(b) || feed(prev)) { this.fx.glitch = 1; this.events.push({ n: 'whoosh', d: 0 }); }
        if (b.kind === 'call') {
            const g = this.guestFor(b);
            N.applyGuest(g);
            b.plate = { name: g.name, role: g.role };
        } else if (b.kind === 'field') {
            const f = this._focusNow(W);
            this.focus = f.clone();
            N.placeReporter(f, W.batteryCenter);
            const r = N.staff.reporter, d = f.clone().sub(r.pos).setY(0).normalize();
            r.yaw = Math.atan2(d.x, d.z);
            b.plate = { name: 'ANDI PRASETYO', role: 'Reporter KBN · di lokasi' };
            b.sub = `LAPORAN LANGSUNG · ${this.impacts > 0 ? 'LOKASI LEDAKAN' : 'WILAYAH PERBATASAN'}`;
            this.subline = b.sub;
        } else if (b.kind === 'anchor') b.plate = { name: 'RATNA KUSUMA', role: 'Pembawa Berita' };
        else if (b.kind === 'expert') b.plate = { name: 'PROF. DR. HARYO WIBISONO', role: 'Pengamat Militer · Universitas Nusa Bangsa' };
        else if (b.kind === 'press') b.plate = { name: 'DIMAS ARYAPUTRA', role: 'Juru Bicara Kementerian Pertahanan' };
        // the shot list for this beat: do not start on the same set-up twice in a row
        this.shotName = null; this._cut(b, 0);
        if (b.breaking) { this.events.push({ n: 'sting', d: 0 }); this.newsSting = t; }
    }
    guestFor(b) { return b.guest || this._lastGuest || this.N.guestByKey('bnpb'); }
    _cut(b, t) {
        const N = this.N;
        const choices = b.shots.filter(s => s !== this.shotName);
        const name = pick(choices.length ? choices : b.shots);
        this.shotName = name;
        const fn = CAMS[name]({ staff: N.staff, focus: this.focus });
        const remain = Math.max(2.4, b.total - b.t);
        this.shot = { name, fn, t: 0, dur: b.shots.length === 1 ? remain : Math.min(rnd(4.2, 6.8), remain), seed: Math.random() * 100 };
    }

    // ------------------------------------------------------------ per frame
    update(dt, t, W, cam) {
        this.t = t;
        const N = this.N = W.news;
        N.ensureStaff();
        // bookkeeping: blasts
        if (W.lastImpact && W.lastImpact !== this._li) { this._li = W.lastImpact; this.impacts++; this.lastBlastP = W.lastImpact.p.clone(); this.blastT = t; this.calmFocus = null; }
        const live = this._live(W);
        let fresh = false;
        for (const m of live) if (!this.seenM.has(m)) { this.seenM.add(m); fresh = true; }
        if (this.first) { this.first = false; if (live.length) { this._startField(W, t); fresh = false; } }
        if (fresh && (this.mode === 'LIVE' || this.mode === 'REPLAY')) this._startBreaking(W, t, live);

        if (this.mode === 'FIELD') this._fieldUpdate(dt, t, W, cam, live);
        else if (this.mode === 'REPLAY') this._replayUpdate(dt, t, W, cam);
        else this._studioUpdate(dt, t, W, cam, live);

        // look requests: when the director films, its own decide; otherwise ours
        if (this.mode !== 'FIELD') {
            const F = this.fx;
            F.fade = Math.max(0, F.fade - dt / 0.8); F.glitch = Math.max(0, F.glitch - dt / 0.35);
            F.slow = 1; F.duck = lerp(F.duck, 1, 1 - Math.exp(-dt * 4));
            const base = this.mode === 'REPLAY' ? 0.45 : this.beat && this.beat.breaking ? 0.85 : this.impacts > 0 ? 0.3 : 0.12;
            this.score.tension = lerp(this.score.tension, base, 1 - Math.exp(-dt * 1.5)); this.score.riser = 0;
        }
        // the wall on the studio set shows where it is happening
        N.wallFocus = this.mode === 'FIELD' && this.dir.blastP ? this.dir.blastP : this._focusNow(W);
        return this.out;
    }

    _setStaffTalking(talkWho) {
        for (const k of ['anchor', 'prof', 'gov', 'guest', 'reporter']) {
            const c = this.N.staff[k]; if (c && c.script) c.script.talk = k === talkWho;
        }
    }

    _studioUpdate(dt, t, W, cam, live) {
        const N = this.N;
        if (!this.beat) { this._nextBeat(W, t); }
        let b = this.beat;
        b.t += dt;
        // lines
        if (b.li < 0 || b.lt >= b.ld[b.li]) {
            b.li++; b.lt = 0;
            if (b.li < b.lines.length) {
                const txt = b.lines[b.li];
                this.interview = { name: b.plate.name, role: b.plate.role, tag: TAG_OF[b.kind], line: txt, q: false, dur: b.ld[b.li], plate: b.who !== 'anchor' || b.t < 6 || b.li === 0 };
                this.curLine = txt; this.curWho = N.staff[b.who];
                N.speak(txt, this.curWho);
            } else this.interview = null;
        }
        b.lt += dt;
        if (b.li >= b.lines.length) { b.tail -= dt; if (b.tail <= 0) b.done = true; }
        this._setStaffTalking(b.li < b.lines.length ? b.who : null);
        // breaking news: cut to the field footage after the announcement, or as soon as it is about to land
        if (b.breaking && b.li >= b.lines.length) b.done = true;
        if (b.breaking && b.t > 3 && live.some(m => m.target && m.pos.distanceTo(m.target) < 650)) b.done = true;
        // camera: shots change every few seconds; hard cuts
        this.shot.t += dt;
        if (this.shot.t >= this.shot.dur && b.shots.length > 1 && b.total - b.t > 2.2) { this._cut(b, t); }
        const o = this.out;
        o.up = null; o.roll = 0; o.near = 0.05; o.fov = 40; o.hand = 0.0005;
        this.shot.fn(o, clamp(this.shot.t / this.shot.dur, 0, 1), dt);
        this._finishCam(dt, cam);
        if (b.done) {
            this.interview = null; this._setStaffTalking(null);
            if (b.breaking) this._startField(W, t);
            else this.beat = null;
        }
    }

    _finishCam(dt, cam) {
        const o = this.out;
        cam.up.set(0, 1, 0);
        cam.position.copy(o.pos); cam.lookAt(o.look);
        if (o.hand) {
            this.handT += dt;
            const s = this.shot ? this.shot.seed : 0, k = this.handT * 0.9 + s;
            cam.rotateX((Math.sin(k * 1.3) + Math.sin(k * 2.9 + 1)) * o.hand * 3); cam.rotateY((Math.sin(k * 1.1 + 2) + Math.sin(k * 3.3)) * o.hand * 3);
        }
    }

    // ------------------------------------------------------------ breaking / field / replay
    _startBreaking(W, t, live) {
        const N = this.N, F = this._figures(W), war = !!W.war || live.some(m => m.enemy);
        N.replay.stop(); this.replayPlaying = false; N.silence();
        const lines = N.lines('breaking', 'calm', F, war);
        const b = this._mk('anchor', lines, { breaking: true, tag: 'BERITA TERKINI', headline: war ? 'SIRENE BERBUNYI, RUDAL MUSUH MENGARAH KE WILAYAH KITA' : 'PELUNCURAN RUDAL TERDETEKSI, SIARAN DIINTERUPSI', sub: 'STUDIO KBN · BERITA TERKINI', shots: ['anchorMed', 'anchorClose'] });
        this.queue = []; this.mode = 'LIVE'; this._beginBeat(b, W, t);
        this.fx.glitch = 1; this.fx.fade = 0.6;
    }
    _startField(W, t) {
        const N = this.N, D = this.dir;
        N.silence(); this._setStaffTalking(null); this.interview = null;
        this.mode = 'FIELD'; this.view = D; D.reset(); this.fieldT0 = t; this.fieldBlast0 = D.blastT; this.fieldImpact = false;
        this.queue = []; this.beat = null;
        D.fx.glitch = 1;
    }
    _fieldUpdate(dt, t, W, cam, live) {
        const D = this.dir, o = D.update(dt, t, W, cam);
        this.out = o; this.style = D.style; this.act = D.act;
        if (D.blastT > this.fieldBlast0) this.fieldImpact = true;
        const since = t - D.blastT, noM = live.length === 0;
        // in a war the barrage never stops, so the channel goes back to the studio a while after each detonation anyway
        const end = (this.fieldImpact && since > (noM ? 8.5 : 14)) || (!this.fieldImpact && noM && t - this.fieldT0 > 9) || t - this.fieldT0 > 60;
        if (end) this._endField(W, t);
    }
    _endField(W, t) {
        const N = this.N, D = this.dir;
        W.civ.unfeature();
        this.view = this; this.style = 'studio'; this.out = { pos: V(), look: V(0, 0, -1), fov: 40, roll: 0, hand: 0, up: null, near: 0.05 };
        const f = this._figures(W);
        if (this.fieldImpact && N.replay.start(D.blastT)) {
            this.mode = 'REPLAY'; this.replayPlaying = true; this.rt = 0;
            const lines = N.lines('toReplay', 'after', f);
            this.beat = this._mk('anchor', lines, { headline: 'TAYANG ULANG: DETIK-DETIK LEDAKAN', sub: 'TAYANG ULANG · GERAK LAMBAT', tag: 'TAYANG ULANG', shots: ['anchorWide'] });
            this.beat.plate = { name: 'RATNA KUSUMA', role: 'Pembawa Berita' };
            this.headline = this.beat.headline; this.subline = this.beat.sub; this.tag = this.beat.tag; this.src = '';
            this.shotName = null; this._cut(this.beat, t);
            this.events.push({ n: 'whoosh', d: 0 }); this.fx.glitch = 1;
            const txt = lines[0]; this.interview = { name: '', role: '', line: txt, q: false, dur: 6, plate: false }; N.speak(txt, N.staff.anchor);
        } else {
            this.mode = 'LIVE'; this.beat = null; this.fx.fade = 1;
        }
    }
    _replayUpdate(dt, t, W, cam) {
        const N = this.N, R = N.replay;
        this.rt += dt;
        const P = R.play;
        // studio camera idles while the replay covers the screen
        this.shot.t += dt;
        const o = this.out; o.up = null; o.roll = 0; o.near = 0.05; this.shot.fn(o, clamp(this.shot.t / 8, 0, 1), dt);
        this._finishCam(dt, cam);
        this.replayPlaying = !!(P && !P.done);
        if (!P || P.done || this.rt > 14) {
            R.stop(); this.replayPlaying = false; this.interview = null; N.silence();
            this.fx.glitch = 1; this.mode = 'LIVE'; this.beat = null; this.events.push({ n: 'whoosh', d: 0 });
        }
    }
}
