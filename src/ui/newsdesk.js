import * as THREE from 'three';
import { gnd, clamp, lerp } from '../game/config.js';
import { J } from '../game/player.js';
import { SETS, SPOTS } from './newsroom.js';
import { NewsCrew } from './newscrew.js';
import { PEOPLE, story, head, breakingLines, LIVE, REPLAY, lineOf, fill } from './newsscript.js';
import { NewsGfx, cueOf } from './newsgfx.js';

// ---------------------------------------------------------------------------
// NewsDesk: the producer of KBN, a live news channel that never goes off the air (camera BERITA).
//
//   LIVE     the programme rolls on: a story is a block of segments (the anchor's opening, a
//            cross to the reporter, a studio guest, the ministry's press conference, a guest on a
//            video call). Every segment is a dialogue, one line at a time; the director cuts to
//            whoever speaks, with a name super the first time they appear.
//   BREAKING a launch (ours, or the enemy's in a war) interrupts the programme with the breaking
//            news package; the anchor announces it and hands over to the field.
//   FIELD    pictures from KBN's own crews only (newscrew.js): a crew outside the base, a tele
//            camera on high ground, the helicopter, the reporter's live shot. No film shots, no
//            slow motion, no music. The reporter talks over the pictures.
//   REPLAY   the detonation again at half speed from the channel's own footage, with the point
//            of impact circled, while the anchor talks over it.
//   then back to the studio, where the stories are now about the aftermath.
//
// The desk exposes the look requests main.js reads (out, fx, score, events) and what the
// broadcast graphics show (headline, flag, loc, src, cc, plate, live).
// ---------------------------------------------------------------------------

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const estDur = (s) => Math.max(2.2, 0.9 + s.length * 0.066);
const targetOf = (m) => m.target || m.goal || null;
// seconds to impact: only for a round that is coming down (a climbing ballistic round is far off,
// whatever the straight-line distance says)
function tti(m) {
    const T = targetOf(m); if (!T || !m.vel) return 99;
    const s = m.vel.length(); if (s < 1) return 99;
    const straight = m.pos.distanceTo(T) / s;
    if (m.vel.y > -2 && straight > 4) return 99;
    const alt = m.pos.y - gnd(m.pos.x, m.pos.z);
    return Math.max(straight, m.vel.y < -2 ? alt / -m.vel.y : 0);
}
const titleCase = (s) => String(s).toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());

// ---------------------------------------------------------------- studio camera set-ups
// each returns (o, u): fill o = { pos, look, fov, hand, wall } for progress u in 0..1
const S_ = SETS.studio, P_ = SETS.press, O_ = SETS.office;
const headOf = (c) => c.joints[J.HEAD];
const CAMS = {
    // ---- studio
    studioWide: () => (o, u) => { o.pos.set(S_.x + 5.6 - 0.8 * u, S_.y + 3.3 - 0.3 * u, S_.z + 5.8); o.look.set(S_.x - 0.4, S_.y + 1.4, S_.z - 3.2); o.fov = 48; o.hand = 0.0003; },
    anchorWide: () => (o, u) => { o.pos.set(S_.x + 0.35, S_.y + 1.42, S_.z + 2.7 - 0.35 * u); o.look.set(S_.x + 0.05, S_.y + 1.45, S_.z - 3.4); o.fov = 40; o.hand = 0.0003; },
    anchorMed: (x) => (o, u) => { const h = headOf(x.staff.anchor); o.pos.set(S_.x + 0.12, h.y + 0.02, S_.z + SPOTS.anchor.z + 2.15 - 0.08 * u); o.look.set(h.x - 0.05, h.y - 0.12, h.z); o.fov = 27; o.hand = 0.0003; },
    anchorClose: (x) => (o, u) => { const h = headOf(x.staff.anchor); o.pos.set(S_.x + 0.06, h.y + 0.02, S_.z + SPOTS.anchor.z + 1.65); o.look.set(h.x, h.y - 0.06, h.z); o.fov = 21; o.hand = 0.0003; },
    anchorWall: () => (o, u) => { o.pos.set(S_.x - 1.7 + 0.25 * u, S_.y + 1.5, S_.z + 2.1); o.look.set(S_.x + 0.9, S_.y + 1.95, S_.z - 4.6); o.fov = 44; o.hand = 0.0003; },
    twoShot: (x) => (o, u) => { const a = headOf(x.staff.anchor), b = headOf(x.staff.prof); o.pos.set(S_.x + 0.75 + 0.15 * u, S_.y + 1.42, S_.z + 1.5); o.look.copy(a).lerp(b, 0.5); o.look.y -= 0.15; o.fov = 34; o.hand = 0.0003; },
    anchorToProf: (x) => (o, u) => { const h = headOf(x.staff.anchor); o.pos.set(S_.x + 1.25, h.y + 0.03, S_.z + 0.25); o.look.set(h.x, h.y - 0.08, h.z); o.fov = 19; o.hand = 0.0003; },
    profMed: (x) => (o, u) => { const h = headOf(x.staff.prof); o.pos.set(S_.x - 0.25, h.y + 0.04, S_.z + 0.15 - 0.1 * u); o.look.set(h.x, h.y - 0.1, h.z); o.fov = 19; o.hand = 0.0003; },
    profClose: (x) => (o, u) => { const h = headOf(x.staff.prof); o.pos.set(S_.x - 0.15, h.y + 0.03, S_.z + 0.3); o.look.set(h.x, h.y - 0.05, h.z); o.fov = 13; o.hand = 0.0003; },
    profOS: (x) => (o, u) => { const h = headOf(x.staff.prof); o.pos.set(S_.x - 0.42, S_.y + 1.5, S_.z - 2.62); o.look.set(h.x, h.y - 0.08, h.z); o.fov = 30; o.hand = 0.0003; },
    // ---- press room
    podWide: () => (o, u) => { o.pos.set(P_.x + 0.3, P_.y + 2.05, P_.z + 4.4 - 0.3 * u); o.look.set(P_.x, P_.y + 1.65, P_.z - 3); o.fov = 38; o.hand = 0.0004; },
    podMed: (x) => (o, u) => { const h = headOf(x.staff.gov); o.pos.set(P_.x + 0.45, h.y - 0.05, P_.z + 0.7); o.look.set(h.x, h.y - 0.14, h.z); o.fov = 15; o.hand = 0.0005; },
    podClose: (x) => (o, u) => { const h = headOf(x.staff.gov); o.pos.set(P_.x - 0.3, h.y - 0.05, P_.z + 1.0); o.look.set(h.x, h.y - 0.05, h.z); o.fov = 9.5; o.hand = 0.0005; },
    podSide: (x) => (o, u) => { const h = headOf(x.staff.gov); o.pos.set(P_.x + 2.3, h.y - 0.1, P_.z - 0.5); o.look.set(h.x, h.y - 0.12, h.z); o.fov = 20; o.hand = 0.0006; },
    pressFloor: () => (o, u) => { o.pos.set(P_.x - 2.6, P_.y + 1.7, P_.z - 1.3); o.look.set(P_.x + 0.6 * u, P_.y + 0.9, P_.z + 1.8); o.fov = 42; o.hand = 0.0012; },
    // ---- video call: the guest's laptop camera
    callWeb: (x) => (o, u) => { const h = headOf(x.staff.guest); o.pos.set(O_.x + SPOTS.webcam.x, O_.y + SPOTS.webcam.y, O_.z + SPOTS.webcam.z); o.look.set(h.x, h.y - 0.1, h.z); o.fov = 52; o.hand = 0; },
    // ---- the reporter's live shot, in the programme
    repMed: (x) => (o, u) => {
        const r = x.staff.reporter, h = headOf(r), d = x.focus.clone().sub(r.pos).setY(0).normalize(), sd = V(-d.z, 0, d.x);
        o.pos.copy(r.pos).addScaledVector(d, -2.8 + 0.2 * u).addScaledVector(sd, 0.6); o.pos.y = r.pos.y + 1.6;
        o.look.copy(h).addScaledVector(sd, 0.55).addScaledVector(d, 2.0); o.look.y = h.y - 0.02; o.fov = 40; o.hand = 0.0022;
    },
    repWide: (x) => (o, u) => {
        const r = x.staff.reporter, d = x.focus.clone().sub(r.pos).setY(0).normalize(), sd = V(-d.z, 0, d.x);
        o.pos.copy(r.pos).addScaledVector(d, -6.5 + 0.8 * u).addScaledVector(sd, 1.6); o.pos.y = r.pos.y + 1.65;
        o.look.copy(r.pos).addScaledVector(d, 40); o.look.y = r.pos.y + 6; o.fov = 50; o.hand = 0.0022;
    },
};
// shots for each speaker, by segment kind
const SHOTS = {
    anchor: { anchor: ['anchorMed', 'anchorWide', 'anchorClose', 'anchorMed'], expert: ['anchorToProf', 'twoShot', 'anchorMed'], call: ['anchorWall', 'anchorMed'], field: ['anchorWall', 'anchorMed'], press: ['anchorMed', 'anchorWide'], breaking: ['anchorMed', 'anchorClose'], replay: ['anchorWide'] },
    prof: ['profMed', 'profClose', 'twoShot', 'profOS', 'profMed'],
    gov: ['podMed', 'podWide', 'podClose', 'podSide', 'podMed'],
    press: ['pressFloor'],
    guest: ['callWeb'],
    reporter: ['repMed', 'repWide', 'repMed'],
};
const SET_OF = { anchor: 'studio', prof: 'studio', gov: 'press', press: 'press', guest: 'office', reporter: 'field' };

export class NewsDesk {
    constructor() {
        this.view = this;
        this.out = { pos: V(), look: V(0, 0, -1), fov: 40, roll: 0, hand: 0, up: null, near: 0.05 };
        this.fx = { mono: 0, fade: 1, bars: 0, slow: 1, duck: 1, glitch: 0 };
        this.score = { tension: 0, riser: 0 }; this.events = [];
        this.style = 'kbn'; this.act = 'IDLE'; this.liveCaption = ''; this.caption = ''; this.capFresh = false;
        this.headline = ''; this.flag = 'LAPORAN KHUSUS'; this.loc = ''; this.src = ''; this.live = 'LANGSUNG';
        this.cc = null; this.plate = null; this.newsSting = null; this.call = false;
        this.crew = new NewsCrew();
        this.mode = 'LIVE'; this.queue = []; this.seg = null; this.shot = null;
        this.seen = new WeakSet(); this.lastStory = ''; this.impacts = 0; this._li = null; this.lastBlastP = null; this.blastT = -99;
        this.focus = V(0, 0, -600); this.handT = Math.random() * 40; this.wallPose = null; this.wallOn = false;
        this.lastFieldEnd = -99; this.storyN = 0;
        this.gfx = new NewsGfx(); this.gfxOn = null; this.wallGfx = false;
    }

    reset() {
        this.mode = 'LIVE'; this.queue = []; this.seg = null; this.shot = null; this.first = true;
        this.fx.fade = 1; this.cc = null; this.plate = null; this.replayPlaying = false; this.storyN = 0; this.gfxOn = null; this.gfx.hide();
    }
    leave(W) {
        if (this.N) { this.N.silence(); this.N.replay.stop(); if (this.N.staff.reporter) this.N.staff.reporter.hidden = true; this.N.van.visible = false; }
        this.replayPlaying = false; this.wallOn = false; this.gfxOn = null; this.gfx.hide();
    }

    // ------------------------------------------------------------ the world
    _live(W) {
        const l = [];
        for (const m of W.missiles || []) if (m.alive) l.push(m);
        if (W.war && W.war.plus) for (const th of W.war.plus.list) if (th.alive) l.push(th);
        return l;
    }
    _village(W, P) {
        let best = null, bd = 1e9;
        for (const s of W.structures || []) {
            const c = s.compound; if (!c || !c.civilian || !c.name) continue;
            const d = Math.hypot(s.center.x - P.x, s.center.z - P.z); if (d < bd) { bd = d; best = c.name; }
        }
        return best ? titleCase(String(best).replace(/^(DESA|KOTA|KAMPUNG)\s+/i, '')) : 'Sektor Utara';
    }
    _figures(W) {
        const S = W.civ ? W.civ.stats : { dead: 0, hurt: 0, fled: 0 };
        const tod = ((W.tod ?? 0.5) * 24 + 24) % 24;
        const P = this._focusNow(W);
        const rd = this.N && this.N.staff.reporter && !this.N.staff.reporter.hidden ? this.N.staff.reporter.pos.distanceTo(P) : 600;
        const R = W.response, RS = R ? R.stats : {}, sc = R ? R.sceneCount() : {};
        // evacuees: residents who ran (each stands for a household of the village) and bus loads
        const evacN = Math.max(S.fled > 0 || RS.evac > 0 ? 0 : 120, (RS.evac || 0) + S.fled * 23);
        const hh = Math.floor(tod), mm = Math.floor((tod % 1) * 60), clock = `${String(hh).padStart(2, '0')}.${String(mm).padStart(2, '0')}`;
        const toHosp = Math.max(RS.toHosp || 0, Math.round(S.hurt * 0.8));
        const incidents = R ? R.incidents.map(I => { const td = (tod - ((this.t || 0) - I.t) / 3600 + 24) % 24; return { name: I.name, blasts: I.blasts, clock: `${String(Math.floor(td)).padStart(2, '0')}.${String(Math.floor((td % 1) * 60)).padStart(2, '0')}` }; }) : [];
        return {
            amb: sc.ambulance || RS.ambulance || 0, police: sc.police || RS.police || 0, damkar: sc.damkar || RS.damkar || 0, sar: sc.sar || RS.sar || 0,
            army: sc.army || (RS.army || 0) + (RS.jeep || 0), bus: RS.bus || 0, units: RS.units || 0, trips: RS.trips || 0, toHosp, blocks: RS.blocks || 0,
            evacN, posko: 1 + Math.floor(evacN / 400), searching: W.structures ? W.structures.filter(x => x.civilian && !x.alive).length : 0,
            clock, focus: this.impacts > 0 && this.lastBlastP ? this.lastBlastP : null, roads: R ? R.roads : null, vehicles: R ? R.list : null, incidents,
            impacts: this.impacts, dead: S.dead, hurt: S.hurt, fledN: evacN.toLocaleString('id-ID'),
            target: String(W.targetName || (R && R.latest() ? R.latest().name : 'SASARAN')).toUpperCase(),
            village: this.impacts > 0 && R && R.latest() && R.latest().village ? titleCase(String(R.latest().village.name).replace(/^(DESA|KOTA|KAMPUNG)\s+/i, '')) : this._village(W, P), war: !!W.war,
            greet: tod < 11 ? 'pagi' : tod < 15 ? 'siang' : tod < 18.5 ? 'sore' : 'malam',
            dist: `${Math.round(rd / 50) * 50} meter`,
        };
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
    _planStory(W) {
        const ph = this.impacts > 0 ? 'after' : 'calm';
        const F = this._figures(W);
        const st = story(ph, F, this.lastStory); this.lastStory = st.name;
        this.headline = head(ph, F); this.storyN++;
        return st.segs;
    }
    _startSeg(seg, W, t) {
        const N = this.N;
        this.seg = seg; seg.i = -1; seg.lt = 0; seg.ld = 0; seg.gap = 0; seg.seenWho = new Set(); seg.t = 0;
        if (seg.kind === 'call' && seg.guest) N.applyGuest(seg.guest);
        if (seg.kind === 'field') {
            const f = this._focusNow(W); this.focus = f.clone();
            // after a strike the reporter stands at the police line, the responders behind him
            const R = W.response, I = this.impacts > 0 && R ? R.latest() : null;
            const cop = I ? I.units.find(v => v.kind === 'police' && v.onScene && !v.wrecked) : null;
            let at = null;
            if (cop) { const d = cop.pos.clone().sub(f).setY(0).normalize(); at = cop.pos.clone().addScaledVector(d, 14).add(V(-d.z * 5, 0, d.x * 5)); }
            N.placeReporter(f, W.batteryCenter, at);
            // the reporter's distance and place go into his lines, now that he stands there
            const F = this._figures(W);
            for (const l of seg.lines) l.text = l.text.replace(/\d+ meter/, F.dist);
            seg.village = F.village;
        } else if (N.staff.reporter && !(this.mode === 'FIELD')) { N.staff.reporter.hidden = true; N.van.visible = false; }
        // a new story opens on the wide shot of the studio
        seg.opening = seg.story !== this.openedStory; this.openedStory = seg.story;
        this.shotName = null; this.shot = null;
    }
    _nextLine(W, t) {
        const seg = this.seg, N = this.N;
        seg.i++; seg.lt = 0; seg.gap = 0;
        if (seg.i >= seg.lines.length) { seg.done = true; return; }
        const L = seg.lines[seg.i], who = L.who;
        if (L.raw) {
            const F = this._figures(W), g = seg.guest;
            if (g) Object.assign(F, { gname: g.name.replace(/,.*$/, ''), grole: g.role.replace(/,.*$/, '').toLowerCase(), call: g.call });
            if (seg.village) F.village = seg.village;
            L.text = fill(L.raw, F);
        }
        const c = N.staff[who] || null;
        seg.ld = estDur(L.text);
        const voiced = who === 'press' ? N.speak(L.text, { fem: Math.random() < 0.4, age: 30 }) : N.speak(L.text, c);
        seg.voiced = voiced;
        // name super: the first time someone speaks in the segment (the anchor once per story)
        const firstTime = !seg.seenWho.has(who) && who !== 'press' && !(who === 'anchor' && (this._anchorNamed === this.storyN || seg.kind === 'breaking'));
        seg.seenWho.add(who);
        if (who === 'anchor' && firstTime) this._anchorNamed = this.storyN;
        const person = who === 'guest' ? { name: seg.guest ? seg.guest.name : '', role: seg.guest ? seg.guest.role : '' } : PEOPLE[who];
        let role = person.role;
        if (who === 'reporter') role = `Reporter KBN · Melaporkan dari ${seg.village || this._figures(W).village}`;
        if (firstTime) this.plate = { name: person.name, role, t0: t, dur: 6.5 };
        this.cc = { who, label: who === 'press' ? 'WARTAWAN' : '', text: L.text, t0: t };
        this._cue(L, who, W, t);
        // who is talking, who is listening (and turns to the speaker)
        this._talking(who);
        // the camera follows the speaker
        const speakerChanged = this.lastWho !== who;
        this.lastWho = who;
        if (speakerChanged || !this.shot || this.shot.t > 5.5) this._cut(who, seg, t);
    }
    // a line that quotes figures puts up a data board: full screen, or on the video wall behind
    // the anchor. Boards stay at least 4.5 s; the same board is not repeated within 30 s.
    _cue(L, who, W, t) {
        // a question asks for the figures; the board goes up with the answer
        const type = L.g || (/\?\s*$/.test(L.text) ? null : cueOf(L.text));
        const keep = this.gfxOn && t - this.gfxOn.t0 < 4.5;
        if (!type || (this.gfx.recently(type, t, 30) && !(this.gfxOn && this.gfxOn.type === type))) { if (!keep) this.gfxOn = null; return; }
        if (this.gfxOn && this.gfxOn.type === type) return;
        const calmOk = type === 'pasar' || type === 'angin' || type === 'peta' || type === 'evakuasi';
        if (this.impacts === 0 && !calmOk) { if (!keep) this.gfxOn = null; return; }
        if (keep) return;
        const D = this._figures(W);
        this.gfx.show(type, D, t);
        // the anchor often stands it on the wall behind her instead
        const wall = who === 'anchor' && Math.random() < 0.4;
        this.gfxOn = { type, t0: t, wall };
        if (wall) { this.shotName = null; this.shot = { name: 'anchorWall', fn: CAMS.anchorWall({ staff: this.N.staff, focus: this.focus }), t: 0, dur: 7, set: 'studio', seed: Math.random() * 50 }; }
    }
    get gfxFull() { return !!(this.gfxOn && !this.gfxOn.wall && this.mode === 'LIVE'); }
    _talking(who) {
        const N = this.N, S = N.staff;
        for (const k of ['anchor', 'prof', 'gov', 'guest', 'reporter']) { const c = S[k]; if (c && c.script) c.script.talk = k === who; }
        // the anchor and the studio guest turn to each other while they talk
        const ex = this.seg && this.seg.kind === 'expert';
        if (S.anchor) S.anchor.yawWant = ex && who === 'prof' ? Math.PI + 0.42 : ex && who === 'anchor' && Math.random() < 0.6 ? Math.PI + 0.3 : Math.PI;
        if (S.prof) S.prof.yawWant = ex && who === 'prof' && Math.random() < 0.5 ? Math.PI - 0.15 : SPOTS.prof.yaw;
    }
    _cut(who, seg, t) {
        const N = this.N;
        let list = who === 'anchor' ? (seg.opening && seg.i === 0 && !seg.kind.startsWith('break') ? ['studioWide'] : SHOTS.anchor[seg.kind] || SHOTS.anchor.anchor) : SHOTS[who];
        const choices = list.filter(s => s !== this.shotName);
        const name = pick(choices.length ? choices : list);
        const prevSet = this.shot ? this.shot.set : null;
        this.shotName = name;
        this.shot = { name, fn: CAMS[name]({ staff: N.staff, focus: this.focus }), t: 0, dur: rnd(4.5, 7), set: SET_OF[who], seed: Math.random() * 50 };
        if (who === 'guest' || prevSet === 'office') this.fx.glitch = Math.max(this.fx.glitch, 0.45);
        N.setLight(SET_OF[who] === 'field' ? 'studio' : SET_OF[who]);
    }

    // ------------------------------------------------------------ per frame
    update(dt, t, W, cam) {
        this.t = t;
        const N = this.N = W.news;
        N.ensureStaff();
        // people turn smoothly to whoever they look at
        for (const k of ['anchor', 'prof']) { const c = N.staff[k]; if (c && c.yawWant != null) c.yaw = lerp(c.yaw, c.yawWant, 1 - Math.exp(-dt * 2.5)); }
        N.update(t, dt);
        if (W.lastImpact && W.lastImpact !== this._li && W.lastImpact.t <= t + 0.5) { this._li = W.lastImpact; this.impacts++; this.lastBlastP = W.lastImpact.p.clone(); this.blastT = t; this.calmFocus = null; }
        const live = this._live(W);
        let fresh = null;
        for (const m of live) if (!this.seen.has(m)) { this.seen.add(m); if (!fresh || !m.enemy) fresh = m; if (!m.enemy && !this.ownLaunch) this.ownLaunch = { m, p: m.pos.clone() }; }
        if (this.ownLaunch && !this.ownLaunch.m.alive) this.ownLaunch = null;
        if (this.first) { this.first = false; if (live.length) { this._startField(W, t, live); fresh = null; } }
        const cool = W.war && t - this.lastFieldEnd < 30;
        if (fresh && !cool && (this.mode === 'LIVE' || this.mode === 'REPLAY') && !(this.seg && this.seg.kind === 'breaking')) this._startBreaking(W, t, live, fresh);

        if (this.mode === 'FIELD') this._fieldUpdate(dt, t, W, cam, live);
        else if (this.mode === 'REPLAY') this._replayUpdate(dt, t, W, cam);
        else this._studioUpdate(dt, t, W, cam, live);

        const F = this.fx;
        F.fade = Math.max(0, F.fade - dt / 0.6); F.glitch = Math.max(0, F.glitch - dt / 0.3); F.slow = 1; F.duck = 1; F.mono = 0; F.bars = 0;
        // no film score on a news channel: only a low bed under the breaking news package
        const bed = this.seg && this.seg.kind === 'breaking' ? 0.3 : 0;
        this.score.tension = lerp(this.score.tension, bed, 1 - Math.exp(-dt * 1.2)); this.score.riser = 0;
        // the graphics
        this.flag = this.mode === 'REPLAY' ? 'TAYANG ULANG' : this.impacts > 0 || (this.seg && this.seg.kind === 'breaking') || this.mode === 'FIELD' ? 'BERITA TERKINI' : 'LAPORAN KHUSUS';
        if (this.plate && t - this.plate.t0 > this.plate.dur) this.plate = null;
        this._wall(W, t);
        return this.out;
    }

    _wall(W, t) {
        const N = this.N, sh = this.shot;
        this.wallOn = this.mode !== 'FIELD' && !!sh && sh.set === 'studio';
        this.wallGfx = this.wallOn && !!this.gfxOn && this.gfxOn.wall;
        if (!this.wallOn || this.wallGfx) return;
        const k = this.seg && this.seg.kind;
        const p = this.wallPose || (this.wallPose = { pos: V(), look: V(), fov: 38 });
        if (k === 'call') {
            const h = headOf(N.staff.guest);
            p.pos.set(O_.x + SPOTS.webcam.x, O_.y + SPOTS.webcam.y, O_.z + SPOTS.webcam.z); p.look.set(h.x, h.y - 0.1, h.z); p.fov = 50;
        } else if (k === 'field' && N.staff.reporter && !N.staff.reporter.hidden) {
            CAMS.repMed({ staff: N.staff, focus: this.focus })(p, 0.5);
        } else {
            const f = this.mode === 'FIELD' ? this.crew.P : this._focusNow(W), a = t * 0.02;
            const R = this.impacts > 0 ? 700 : 1500; p.pos.set(f.x + Math.cos(a) * R, gnd(f.x, f.z) + R * 0.3, f.z + Math.sin(a) * R); p.look.set(f.x, gnd(f.x, f.z) + (this.impacts > 0 ? 15 : 60), f.z); p.fov = this.impacts > 0 ? 24 : 30;
        }
    }

    _studioUpdate(dt, t, W, cam, live) {
        if (!this.seg) {
            if (!this.queue.length) { const st = this.storyN; this.queue = this._planStory(W); for (const s of this.queue) s.story = st + 1; }
            this._startSeg(this.queue.shift(), W, t);
        }
        const seg = this.seg, N = this.N;
        seg.t += dt;
        // the breaking package plays before the anchor speaks
        if (seg.kind === 'breaking' && seg.t < 1.9) { this._camStudio(dt, cam, seg); return; }
        if (seg.i < 0) this._nextLine(W, t);
        else {
            seg.lt += dt;
            const done = seg.voiced ? (N.spokeDone && seg.lt > 0.6) || seg.lt > seg.ld * 2.2 : seg.lt >= seg.ld;
            if (done) { seg.gap += dt; if (seg.gap > 0.35) this._nextLine(W, t); }
        }
        if (seg.done) { this._talking(null); this.cc = null; this.gfxOn = null; }
        if (this.gfxOn && this.gfx.D && Math.floor(t * 2) !== this._gfxTick) { this._gfxTick = Math.floor(t * 2); const D = this._figures(W); Object.assign(this.gfx.D, { vehicles: D.vehicles, amb: D.amb, police: D.police, sar: D.sar, army: D.army, damkar: D.damkar, bus: D.bus, evacN: D.evacN, toHosp: D.toHosp, trips: D.trips }); }
        // breaking news: go to the field when the announcement is done, or when it is about to land
        const climbing = this.ownLaunch && this.ownLaunch.m.alive && this.ownLaunch.m.vel && this.ownLaunch.m.vel.y > 0;
        if (seg.kind === 'breaking' && (seg.done || (seg.t > 4 && (climbing || live.some(m => tti(m) < 9))))) { this._startField(W, t, live); return; }
        this.loc = seg.kind === 'breaking' ? 'LANGSUNG · STUDIO KBN' : this._locFor(this.lastWho, seg);
        this.src = this.lastWho === 'guest' ? 'SAMBUNGAN VIDEO' : '';
        this.call = this.lastWho === 'guest';
        this.live = this.lastWho === 'guest' ? '' : 'LANGSUNG';
        this._camStudio(dt, cam, seg);
        if (seg.done) this.seg = null;
    }
    _locFor(who, seg) {
        if (who === 'gov' || who === 'press') return 'LANGSUNG · GEDUNG KEMENTERIAN PERTAHANAN';
        if (who === 'guest') return `SAMBUNGAN VIDEO · ${seg.guest ? seg.guest.call.toUpperCase() : ''}`;
        if (who === 'reporter') return `LANGSUNG · ${String(seg.village || '').toUpperCase()}`;
        return 'LANGSUNG · STUDIO KBN';
    }
    _camStudio(dt, cam, seg) {
        if (!this.shot) this._cut(seg.kind === 'breaking' ? 'anchor' : (seg.lines[0] || {}).who || 'anchor', seg, this.t);
        const sh = this.shot;
        sh.t += dt;
        // a long answer gets a second angle
        if (sh.t > sh.dur && this.lastWho && SHOTS[this.lastWho] && seg.lt < seg.ld - 1.5) this._cut(this.lastWho, seg, this.t);
        const o = this.out; o.up = null; o.roll = 0; o.near = 0.05; o.hand = 0;
        this.shot.fn(o, clamp(this.shot.t / 9, 0, 1));
        cam.up.set(0, 1, 0); cam.position.copy(o.pos); cam.lookAt(o.look);
        if (o.hand) {
            this.handT += dt; const k = this.handT + this.shot.seed;
            cam.rotateX((Math.sin(k * 1.3) + Math.sin(k * 2.9 + 1)) * o.hand * 3); cam.rotateY((Math.sin(k * 1.1 + 2) + Math.sin(k * 3.3)) * o.hand * 3);
        }
    }

    // ------------------------------------------------------------ breaking / field / replay
    _startBreaking(W, t, live, m) {
        const N = this.N, F = this._figures(W);
        F.war = !!W.war || !!m.enemy;
        N.replay.stop(); this.replayPlaying = false; N.silence(); this.gfxOn = null;
        const seg = { kind: 'breaking', lines: breakingLines(F), story: -1 };
        this.queue = []; this.mode = 'LIVE'; this.lastWho = null;
        this._startSeg(seg, W, t);
        this.headline = F.war ? 'SIRENE BERBUNYI, RUDAL MENGARAH KE WILAYAH KITA' : 'PELUNCURAN RUDAL TERDETEKSI DARI WILAYAH SELATAN';
        this.newsSting = t; this.events.push({ n: 'sting', d: 0 }); this.fx.glitch = 0.6; this.cc = null; this.plate = null;
        this.breakM = m; this.breakT = t;
    }
    _startField(W, t, live) {
        const N = this.N;
        N.silence(); this._talking(null); this.cc = null; this.plate = null; this.gfxOn = null;
        this.mode = 'FIELD'; this.fieldT0 = t; this.fieldImpact = false; this.fieldBlast0 = this.blastT;
        this.queue = []; this.seg = null; this.shot = null;
        // where it will happen: the target of the round that lands first
        let P = null, best = 1e9;
        for (const m of live) { const T = targetOf(m); if (T) { const k = tti(m); if (k < best) { best = k; P = T; } } }
        P = (P || this._focusNow(W)).clone(); P.y = gnd(P.x, P.z);
        this.focus.copy(P);
        // our own round, still climbing: the crew outside the base has it
        const OL = this.ownLaunch && this.ownLaunch.m.alive && this.ownLaunch.m.vel && this.ownLaunch.m.vel.y > 0 ? this.ownLaunch : null;
        const own = OL ? OL.m : null;
        this.crew.deploy(W, N, P, OL ? OL.p.clone().setY(gnd(OL.p.x, OL.p.z)) : null, own);
        this.launchT = own ? t : -99;
        N.setLight('studio');
        this.fx.glitch = 0.7;
        // what is said over the field pictures
        const F = this._figures(W);
        this.liveQ = [];
        if (own) this.liveQ.push({ who: 'anchor', text: lineOf(LIVE.base, F), at: t + 0.6 });
        this.liveQ.push({ who: 'reporter', text: lineOf(LIVE.start, F), at: t + (own ? 6.5 : 1.0) });
        this.saidSoon = false; this.saidBlast = false; this.saidAfter = 0; this.liveSpeaking = null; this.respSaid = {};
        this.village = F.village;
        if (N.staff.reporter) N.staff.reporter.helmetOn = true;
    }
    _say(who, text, t) {
        const N = this.N, c = N.staff[who];
        N.speak(text, c); this.liveSpeaking = { who, t0: t, dur: estDur(text) };
        this._talkingField(who);
        this.cc = { who, label: '', text, t0: t };
        if (who === 'reporter' && !this.repNamed) { this.repNamed = true; this.plate = { name: PEOPLE.reporter.name, role: `Reporter KBN · Melaporkan langsung dari ${this.village}`, t0: t, dur: 6.5 }; }
    }
    _talkingField(who) { const S = this.N.staff; for (const k of ['anchor', 'prof', 'gov', 'guest', 'reporter']) { const c = S[k]; if (c && c.script) c.script.talk = k === who; } }
    _fieldUpdate(dt, t, W, cam, live) {
        const N = this.N, C = this.crew;
        if (this.blastT > this.fieldBlast0 && !this.fieldImpact) { this.fieldImpact = true; this.fieldBlastT = this.blastT; N.replay.keep = this.blastT; }
        // the round landing first, and where
        let soon = 99, track = null;
        for (const m of live) { const k = tti(m); if (k < soon) { soon = k; track = m; } }
        if (track && targetOf(track) && !this.fieldImpact) C.retarget(targetOf(track).clone().setY(gnd(targetOf(track).x, targetOf(track).z)));
        const since = this.fieldImpact ? t - this.fieldBlastT : 99;
        this.out = C.update({ t, dt, since, blastP: this.fieldImpact ? this.lastBlastP : null, tti: soon, track, launchT: this.launchT, response: W.response }, cam);
        // the reporter reacts: he turns to look when it hits
        const r = N.staff.reporter;
        if (r && r.script) r.script.face = since < 5 ? this.lastBlastP : since < 30 ? r.pos.clone().multiplyScalar(2).sub(C.P) : null;
        // live commentary
        if (!this.saidSoon && soon < 7 && t - this.fieldT0 > 2) { this.saidSoon = true; this.liveQ.push({ who: 'reporter', text: lineOf(LIVE.soon, this._figures(W)), at: t }); }
        if (this.fieldImpact && !this.saidBlast && since > 0.6) { this.saidBlast = true; this.liveQ = [{ who: 'reporter', text: lineOf(LIVE.blast, this._figures(W)), at: t }]; }
        if (this.fieldImpact && this.saidBlast && this.saidAfter < 2 && since > 5 + this.saidAfter * 4.5) { this.liveQ.push({ who: 'reporter', text: LIVE.after[this.saidAfter], at: t }); this.saidAfter++; }
        // the responders arriving, as the reporter sees them
        if (this.fieldImpact && W.response) {
            const sc = W.response.sceneCount(), seen = this.respSaid || (this.respSaid = {});
            for (const [k, txt] of LIVE.resp) if (sc[k] > 0 && !seen[k]) { seen[k] = true; this.liveQ.push({ who: 'reporter', text: txt, at: t }); break; }
        }
        const busy = this.liveSpeaking && (N.speaking || t - this.liveSpeaking.t0 < this.liveSpeaking.dur);
        if (this.liveQ.length && this.liveQ[0].at <= t && (!busy || this.liveQ[0].text.startsWith('Ledakan') || this.liveQ[0].text.includes('ledakan baru saja'))) { const q = this.liveQ.shift(); this._say(q.who, q.text, t); }
        if (!busy && this.liveSpeaking) { this._talkingField(null); if (t - this.liveSpeaking.t0 > this.liveSpeaking.dur + 1) this.cc = null; }
        // graphics
        this.loc = this.fieldImpact ? `LANGSUNG · ${String(this.village).toUpperCase()}` : `LANGSUNG · ARAH ${String(this.village).toUpperCase()}`;
        this.headline = this.fieldImpact ? `LEDAKAN GUNCANG ${String(this.village).toUpperCase()}, ASAP TEBAL MEMBUMBUNG` : this.headline;
        this.src = C.label; this.live = 'LANGSUNG'; this.call = false;
        if (C.cutFlag) { C.cutFlag = false; }
        // back to the studio a while after the detonation (in a war the barrage never stops)
        const noM = live.length === 0;
        // stay while the responders are still racing to the scene (up to 45 s after the blast)
        const coming = W.response && W.response.list.some(v => v.sirens && v.moving && !v.civil && v.pos.distanceTo(C.P) < 2600);
        const end = (this.fieldImpact && since > (coming && since < 45 ? 45 : noM ? 10 : 14)) || (!this.fieldImpact && noM && t - this.fieldT0 > 9) || t - this.fieldT0 > 70;
        if (end) this._endField(W, t);
    }
    _endField(W, t) {
        const N = this.N;
        this.lastFieldEnd = t; this.repNamed = false;
        this._talkingField(null); N.silence();
        if (N.staff.reporter) { N.staff.reporter.script.face = null; }
        this.out = { pos: V(), look: V(0, 0, -1), fov: 40, roll: 0, hand: 0, up: null, near: 0.05 };
        const F = this._figures(W);
        if (this.fieldImpact && N.replay.start(this.fieldBlastT, this.lastBlastP)) {
            this.mode = 'REPLAY'; this.replayPlaying = true; this.rt = 0; this.saidPoint = false;
            this.seg = { kind: 'replay', lines: [], i: 0, t: 0, lt: 0, ld: 99, seenWho: new Set() };
            this.lastWho = 'anchor'; this.shotName = null; this._cut('anchor', this.seg, t);
            this.events.push({ n: 'whoosh', d: 0 }); this.fx.glitch = 0.6;
            this.headline = 'DETIK-DETIK RUDAL MENGHANTAM ' + String(F.village).toUpperCase();
            const txt = lineOf(REPLAY.open, F); N.speak(txt, N.staff.anchor); this.cc = { who: 'anchor', label: '', text: txt, t0: t };
        } else {
            this.mode = 'LIVE'; this.seg = null; this.queue = []; this.fx.fade = 1; this.lastWho = null;
        }
    }
    _replayUpdate(dt, t, W, cam) {
        const N = this.N, R = N.replay;
        this.rt += dt;
        this._camStudio(dt, cam, this.seg);
        this.replayPlaying = !!(R.play && !R.play.done);
        this.src = R.src || ''; this.loc = 'TAYANG ULANG · GERAK LAMBAT'; this.live = 'TAYANG ULANG'; this.call = false;
        if (R.circled && !this.saidPoint && this.rt > 2.5) { this.saidPoint = true; const txt = lineOf(REPLAY.point, this._figures(W)); N.speak(txt, N.staff.anchor); this.cc = { who: 'anchor', label: '', text: txt, t0: t }; }
        if (!R.play || R.play.done || this.rt > 15) {
            R.stop(); this.replayPlaying = false; this.cc = null; N.silence();
            this.fx.glitch = 0.6; this.mode = 'LIVE'; this.seg = null; this.queue = []; this.lastWho = null; this.events.push({ n: 'whoosh', d: 0 });
        }
    }
}
