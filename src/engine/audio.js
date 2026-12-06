import * as THREE from 'three';
import { soundDelay } from '../game/config.js';

// ---------------------------------------------------------------------------------------
// Object-based spatial audio (an "Atmos-style" renderer built on Web Audio)
//
// Every sound is an AUDIO OBJECT with a 3-D position and a physical source level in dB SPL
// at 1 m. Each frame the renderer works out, per object and for the current listener:
//   • propagation delay (a delay line whose length follows the distance: moving sources
//     get a natural Doppler shift, see soundDelay)
//   • spherical spreading  −20·log10(r)  and air absorption (dB per metre plus a low-pass
//     that darkens distant sounds: far blasts rumble, near ones crack)
//   • the audible range: objects below the hearing threshold are culled, and the tactical
//     map draws the radius inside which a blast is painful or damaging to hearing
//   • distance-dependent reverb (far sounds are mostly echo) and discrete terrain echoes
//     that come back from the surrounding hills as objects of their own
//   • panning for the chosen output layout:
//       BINAURAL — HRTF (headphones, includes elevation: things overhead sound overhead)
//       STEREO   — equal-power
//       5.1/7.1  — vector-based amplitude panning over a discrete multichannel bed with an
//                  LFE send, offered when the device exposes that many output channels
// Browsers cannot emit a Dolby Atmos bitstream; this is an object renderer in the same
// spirit, feeding binaural or channel-based output (which OS spatialisers can take on).
// ---------------------------------------------------------------------------------------

let ctx = null, master = null, outBus = null, limiter = null, merger = null, bedIn = null;
let reverb = null, reverbIn = null, reverbOut = null;
const buffers = {};
const BASE = (import.meta.env.BASE_URL || '/') + 'assets/audio/';
const listenerPos = new THREE.Vector3(), listenerQi = new THREE.Quaternion();
let noiseBuf = null, whiteBuf = null, pinkBuf = null;
let ambient = null;
const objects = [];
let muted = false;

// The supplied explosion file is "incoming whistle (0-1.3 s) + boom (from ~1.33 s)".
const EXPL_BOOM_AT = 1.31, EXPL_WHISTLE_AT = 0.14, LAUNCH_AT = 0.14, FIRE_AT = 0.08;

// ---- acoustics ---------------------------------------------------------------------------
// The world is compressed for the map; sound uses its own scale so ranges feel right.
export const ACOUSTIC_SCALE = 4;           // acoustic metres per world metre
const ABSORB_DB_PER_M = 0.0022;            // broadband air absorption
const FULL_SCALE_DB = 132;                 // SPL that maps to digital unity gain
const HEARING_DB = 28;                     // below this an object is inaudible (culled)
// source levels, dB SPL at 1 m
export const LEVELS = { step: 78, body: 104, jet: 150, explosion: 194, motor: 180, incoming: 158, whistle: 160, sonicBoom: 168, separation: 150, pip: 104, hydraulic: 100, debris: 150 };

export function splAt(level, worldDist) {
    const da = Math.max(1, worldDist * ACOUSTIC_SCALE);
    return level - 20 * Math.log10(da) - ABSORB_DB_PER_M * da;
}
// world radius at which a source of `level` falls to `db`
export function audibleRange(level, db = HEARING_DB) {
    let lo = 0.1, hi = 2e5;
    for (let i = 0; i < 50; i++) { const m = Math.sqrt(lo * hi); if (splAt(level, m) > db) lo = m; else hi = m; }
    return lo;
}
function splToGain(L) {
    // soft knee above 126 dB: very close blasts saturate gracefully instead of exploding
    const Lk = L > 126 ? 126 + (L - 126) * 0.35 : L;
    return Math.min(2.2, Math.pow(10, (Lk - FULL_SCALE_DB) / 20));
}
function absorptionCutoff(da) { return Math.min(20000, 650 + 21000 / (1 + da / 700)); }

// ---- output layouts ------------------------------------------------------------------------
// speaker channel order follows the WAVE/WebAudio convention: L R C LFE (BL BR) (SL SR)
const LAYOUTS = {
    BINAURAL: { n: 2, kind: 'hrtf' },
    STEREO: { n: 2, kind: 'stereo' },
    '5.1': { n: 6, kind: 'vbap', lfe: 3, spk: [[0, -30], [1, 30], [2, 0], [4, -110], [5, 110]], surr: [4, 5] },
    '7.1': { n: 8, kind: 'vbap', lfe: 3, spk: [[0, -30], [1, 30], [2, 0], [4, -150], [5, 150], [6, -90], [7, 90]], surr: [6, 7, 4, 5] },
};
let layoutName = 'BINAURAL', layout = LAYOUTS.BINAURAL;
export function audioLayouts() {
    const max = ctx ? ctx.destination.maxChannelCount : 2;
    return Object.keys(LAYOUTS).filter(k => LAYOUTS[k].n <= Math.max(2, max));
}
export function getAudioLayout() { return layoutName; }
export function maxOutputChannels() { return ctx ? ctx.destination.maxChannelCount : 0; }

async function load(name, file) {
    try {
        const r = await fetch(BASE + file);
        buffers[name] = await ctx.decodeAudioData(await r.arrayBuffer());
    } catch (e) { console.warn('audio load failed', file, e); }
}

function makeImpulse(seconds, decay) {
    // diffuse outdoor echo: noise with an exponential tail that darkens over time
    const rate = ctx.sampleRate, len = Math.floor(rate * seconds);
    const ir = ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
        const d = ir.getChannelData(ch);
        let lp = 0;
        for (let i = 0; i < len; i++) {
            const t = i / len;
            const k = 0.35 + 0.6 * t;
            lp += (Math.random() * 2 - 1 - lp) * (1 - k);
            d[i] = lp * Math.pow(1 - t, decay) * (i < rate * 0.02 ? i / (rate * 0.02) : 1);
        }
    }
    return ir;
}

function softClipCurve() {
    const n = 2048, c = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = Math.tanh(x * 1.6) / Math.tanh(1.6); }
    return c;
}
function cut(n) { if (n) { try { n.disconnect(); } catch (e) { /* not connected */ } } }

function buildOutput() {
    cut(outBus); cut(limiter); cut(merger); cut(bedIn); cut(master); cut(reverbOut);
    merger = null;
    const N = layout.n;
    const interp = N > 2 ? 'discrete' : 'speakers';
    const dst = ctx.destination;
    try { dst.channelCount = N; dst.channelCountMode = 'explicit'; dst.channelInterpretation = interp; } catch (e) { /* device refused */ }
    master.channelCount = N; master.channelCountMode = 'explicit'; master.channelInterpretation = interp;
    outBus = ctx.createGain();
    outBus.channelCount = N; outBus.channelCountMode = 'explicit'; outBus.channelInterpretation = interp;
    outBus.connect(master);
    if (N === 2) {
        // stereo / binaural: a gentle bus compressor
        limiter = ctx.createDynamicsCompressor();
        limiter.threshold.value = -14; limiter.knee.value = 12; limiter.ratio.value = 6; limiter.attack.value = 0.003; limiter.release.value = 0.35;
    } else {
        // the compressor node is stereo-only: use a multichannel soft clipper instead
        limiter = ctx.createWaveShaper(); limiter.curve = softClipCurve(); limiter.oversample = '2x';
        limiter.channelCount = N; limiter.channelCountMode = 'explicit'; limiter.channelInterpretation = 'discrete';
        merger = ctx.createChannelMerger(N);
        merger.connect(outBus);
    }
    master.connect(limiter); limiter.connect(dst);
    // stereo "bed" (reverb, ambience, UI): front pair, plus the surrounds in multichannel
    bedIn = ctx.createGain(); bedIn.channelCount = 2; bedIn.channelCountMode = 'explicit';
    if (N === 2) bedIn.connect(outBus);
    else {
        const sp = ctx.createChannelSplitter(2); bedIn.connect(sp);
        sp.connect(merger, 0, 0); sp.connect(merger, 1, 1);
        const s = layout.surr;
        for (let i = 0; i < s.length; i++) { const g = ctx.createGain(); g.gain.value = i < 2 ? 0.8 : 0.55; sp.connect(g, i % 2); g.connect(merger, 0, s[i]); }
    }
    reverbOut.connect(bedIn);
    if (ambient) { cut(ambient.out); ambient.out.connect(bedIn); }
}

export function setAudioLayout(name) {
    if (!LAYOUTS[name]) return layoutName;
    layoutName = name; layout = LAYOUTS[name];
    if (!ctx) return layoutName;
    buildOutput();
    for (const o of objects) o.respatialise();
    return layoutName;
}

export function initAudio() {
    if (ctx) { ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC({ latencyHint: 'interactive' });
    master = ctx.createGain(); master.gain.value = muted ? 0 : 0.9;
    reverb = ctx.createConvolver(); reverb.buffer = makeImpulse(3.4, 2.4);
    reverbIn = ctx.createGain(); reverbIn.channelCount = 1; reverbIn.channelCountMode = 'explicit';
    reverbOut = ctx.createGain(); reverbOut.gain.value = 0.6;
    reverbIn.connect(reverb); reverb.connect(reverbOut);
    // pick 5.1/7.1 automatically when the device really exposes those outputs
    const max = ctx.destination.maxChannelCount;
    if (max >= 8) { layoutName = '7.1'; layout = LAYOUTS['7.1']; } else if (max >= 6) { layoutName = '5.1'; layout = LAYOUTS['5.1']; }
    buildOutput();

    // brown (roar/rumble), pink (broadband rocket noise) and white noise (cracks, debris)
    const len = ctx.sampleRate * 3;
    noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    whiteBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    pinkBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0), w = whiteBuf.getChannelData(0), pk = pinkBuf.getChannelData(0);
    let last = 0, b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0;
    for (let i = 0; i < len; i++) {
        const r = Math.random() * 2 - 1;
        last = (last + 0.02 * r) / 1.02; d[i] = last * 3.5; w[i] = r;
        b0 = 0.99886 * b0 + r * 0.0555179; b1 = 0.99332 * b1 + r * 0.0750759; b2 = 0.969 * b2 + r * 0.153852;
        b3 = 0.8665 * b3 + r * 0.3104856; b4 = 0.55 * b4 + r * 0.5329522; b5 = -0.7616 * b5 - r * 0.016898;
        pk[i] = (b0 + b1 + b2 + b3 + b4 + b5 + r * 0.5362) * 0.11;
    }
    load('launch', 'launch.mp3'); load('explosion', 'explosion.mp3'); load('fire', 'firing.mp3');
    load('siren', 'siren.mp3');   // air-raid siren test, Prague (Freesound #382611 by nooly, CC0)
    startAmbient();
    ctx.resume();
}

export function setMuted(m) { muted = m; if (master) master.gain.setTargetAtTime(m ? 0 : 0.9 * duckK, ctx.currentTime, 0.05); }
// the cinematic camera lowers the whole mix in the seconds before an impact
let duckK = 1;
export function setCineDuck(k) {
    if (!master || Math.abs(k - duckK) < 0.02) return;
    duckK = k;
    if (!muted) master.gain.setTargetAtTime(0.9 * duckK, ctx.currentTime, 0.12);
}

// ---- audio objects ------------------------------------------------------------------------
const _v = new THREE.Vector3(), _f = new THREE.Vector3(), _u = new THREE.Vector3();
const SORTED = new Map();
for (const k of Object.keys(LAYOUTS)) { const L = LAYOUTS[k]; if (L.spk) SORTED.set(L.spk, L.spk.map((s, i) => i).sort((a, b) => L.spk[a][1] - L.spk[b][1])); }
const _g = new Float32Array(8);

function vbapGains(spk, azDeg, out) {
    // 2-D VBAP over the speaker ring: find the enclosing pair and solve p = g1·l1 + g2·l2
    for (let i = 0; i < spk.length; i++) out[i] = 0;
    const sorted = SORTED.get(spk);
    const az = ((azDeg + 540) % 360) - 180;
    for (let k = 0; k < sorted.length; k++) {
        const i = sorted[k], j = sorted[(k + 1) % sorted.length];
        const a1 = spk[i][1];
        let a2 = spk[j][1], x = az;
        if (a2 <= a1) a2 += 360;
        if (x < a1) x += 360;
        if (x >= a1 && x <= a2) {
            const r1 = a1 * Math.PI / 180, r2 = a2 * Math.PI / 180, p = x * Math.PI / 180;
            const l1x = Math.sin(r1), l1y = Math.cos(r1), l2x = Math.sin(r2), l2y = Math.cos(r2), px = Math.sin(p), py = Math.cos(p);
            const det = l1x * l2y - l2x * l1y;
            const g1 = Math.max(0, (px * l2y - l2x * py) / det), g2 = Math.max(0, (l1x * py - px * l1y) / det);
            const nrm = Math.hypot(g1, g2) || 1;
            out[i] = g1 / nrm; out[j] = g2 / nrm;
            return out;
        }
    }
    out[0] = out[1] = Math.SQRT1_2;
    return out;
}

class AudioObject {
    // level: dB SPL at 1 m; life: seconds (null = until stopped); lfe: 0..1; rev: reverb scale
    constructor(x, y, z, { level, life = null, lfe = 0, rev = 1, spread = 0, trim = 1, speed = 1 }) {
        this.speed = speed;       // propagation speed relative to air (ground-borne waves travel ~4× faster)
        this.pos = new THREE.Vector3(x, y, z);
        this.level = level; this.lfe = lfe; this.rev = rev; this.spread = spread; this.trim = trim;
        this.continuous = false; this.L = 0;
        this.input = ctx.createGain();
        this.delay = ctx.createDelay(1.0);
        this.air = ctx.createBiquadFilter(); this.air.type = 'lowpass'; this.air.Q.value = 0.5;
        this.post = ctx.createGain(); this.post.channelCount = 1; this.post.channelCountMode = 'explicit'; this.post.channelInterpretation = 'speakers';
        this.revSend = ctx.createGain();
        this.input.connect(this.delay); this.delay.connect(this.air); this.air.connect(this.post);
        this.air.connect(this.revSend); this.revSend.connect(reverbIn);
        this.end = life == null ? Infinity : ctx.currentTime + life + 1.1;
        this.spat = null;
        this.respatialise();
        objects.push(this);
    }
    respatialise() {
        if (this.spat) for (const n of this.spat.nodes) cut(n);
        cut(this.post);
        const nodes = [];
        if (layout.kind === 'vbap') {
            const gains = layout.spk.map(([ch]) => { const g = ctx.createGain(); g.gain.value = 0; this.post.connect(g); g.connect(merger, 0, ch); nodes.push(g); return g; });
            if (this.lfe > 0) {
                const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 110;
                const lg = ctx.createGain(); lg.gain.value = this.lfe;
                this.post.connect(lp); lp.connect(lg); lg.connect(merger, 0, layout.lfe);
                nodes.push(lp, lg);
            }
            this.spat = { kind: 'vbap', gains, nodes };
        } else {
            const p = ctx.createPanner();
            p.panningModel = layout.kind === 'hrtf' ? 'HRTF' : 'equalpower';
            p.distanceModel = 'inverse'; p.refDistance = 1; p.rolloffFactor = 0; // distance handled here
            this.post.connect(p); p.connect(outBus); nodes.push(p);
            this.spat = { kind: 'panner', p, nodes };
        }
        this.update(true);
    }
    update(immediate = false) {
        const t = ctx.currentTime;
        const d = this.pos.distanceTo(listenerPos);
        const da = Math.max(1, d * ACOUSTIC_SCALE);
        const L = this.level - 20 * Math.log10(da) - ABSORB_DB_PER_M * da;
        this.L = L;
        const g = L < HEARING_DB ? 0 : splToGain(L) * this.trim;
        const delay = soundDelay(d) / this.speed;
        const fc = absorptionCutoff(da);
        const rev = g * this.rev * Math.min(1.6, 0.22 + da / 2600);
        if (immediate) {
            this.delay.delayTime.setValueAtTime(delay, t); this.air.frequency.setValueAtTime(fc, t);
            this.post.gain.setValueAtTime(g, t); this.revSend.gain.setValueAtTime(rev, t);
        } else {
            // the delay line glides with the distance: Doppler shift for free
            this.delay.delayTime.setTargetAtTime(delay, t, 0.06);
            this.air.frequency.setTargetAtTime(fc, t, 0.05);
            this.post.gain.setTargetAtTime(g, t, 0.04); this.revSend.gain.setTargetAtTime(rev, t, 0.05);
        }
        const S = this.spat;
        if (S.kind === 'panner') {
            const p = S.p;
            if (p.positionX) {
                if (immediate) { p.positionX.setValueAtTime(this.pos.x, t); p.positionY.setValueAtTime(this.pos.y, t); p.positionZ.setValueAtTime(this.pos.z, t); }
                else { p.positionX.setTargetAtTime(this.pos.x, t, 0.02); p.positionY.setTargetAtTime(this.pos.y, t, 0.02); p.positionZ.setTargetAtTime(this.pos.z, t, 0.02); }
            } else p.setPosition(this.pos.x, this.pos.y, this.pos.z);
        } else {
            // listener-relative direction → azimuth/elevation → VBAP gains, with spread for
            // height (folded into the horizontal ring) and for large, close sources
            _v.copy(this.pos).sub(listenerPos).applyQuaternion(listenerQi);
            const az = Math.atan2(_v.x, -_v.z) * 180 / Math.PI;
            const el = Math.atan2(_v.y, Math.hypot(_v.x, _v.z));
            const spk = layout.spk;
            vbapGains(spk, az, _g);
            const spread = Math.min(1, Math.abs(Math.sin(el)) * 0.6 + (d < 25 ? (1 - d / 25) * 0.5 : 0) + this.spread);
            for (let i = 0; i < spk.length; i++) {
                const v = Math.sqrt((1 - spread) * _g[i] * _g[i] + spread / spk.length);
                if (immediate) S.gains[i].gain.setValueAtTime(v, t); else S.gains[i].gain.setTargetAtTime(v, t, 0.03);
            }
        }
    }
    setPos(p) { this.pos.copy(p); }
    stopAt(t) { this.end = Math.min(this.end, t + 1.1); }
    dispose() { for (const n of [this.input, this.delay, this.air, this.post, this.revSend, ...(this.spat ? this.spat.nodes : [])]) cut(n); }
}

function distL(x, y, z) { return Math.hypot(x - listenerPos.x, y - listenerPos.y, z - listenerPos.z); }
function obj(x, y, z, opts) {
    if (!ctx) return null;
    // cull one-shots that would be inaudible at the listener
    if (opts.life != null && splAt(opts.level, distL(x, y, z)) < HEARING_DB) return null;
    return new AudioObject(x, y, z, opts);
}

// loudest sound currently reaching the listener (for the HUD's SPL meter), dB SPL
let splPeak = 0, lastT = 0;
const pendingSPL = [];
export function getSPL() { return splPeak; }
function noteSPL(L, at) { pendingSPL.push({ L, at }); }

function noise(kind = 'brown', loop = true) { const n = ctx.createBufferSource(); n.buffer = kind === 'white' ? whiteBuf : kind === 'pink' ? pinkBuf : noiseBuf; n.loop = loop; return n; }
function env(g, t0, a, peak, dec, floor = 0.0005) {
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(peak, t0 + a); g.gain.exponentialRampToValueAtTime(floor, t0 + a + dec);
}

export function updateListener(camera) {
    if (!ctx) return;
    const l = ctx.listener, p = camera.position;
    listenerPos.copy(p); listenerQi.copy(camera.quaternion).invert();
    const f = _f.set(0, 0, -1).applyQuaternion(camera.quaternion), u = _u.set(0, 1, 0).applyQuaternion(camera.quaternion);
    const t = ctx.currentTime;
    if (l.positionX) {
        l.positionX.setTargetAtTime(p.x, t, 0.02); l.positionY.setTargetAtTime(p.y, t, 0.02); l.positionZ.setTargetAtTime(p.z, t, 0.02);
        l.forwardX.value = f.x; l.forwardY.value = f.y; l.forwardZ.value = f.z; l.upX.value = u.x; l.upY.value = u.y; l.upZ.value = u.z;
    } else { l.setPosition(p.x, p.y, p.z); l.setOrientation(f.x, f.y, f.z, u.x, u.y, u.z); }
    for (let i = objects.length - 1; i >= 0; i--) {
        const o = objects[i];
        if (t > o.end) { o.dispose(); objects.splice(i, 1); continue; }
        o.update();
    }
    // SPL meter: peaks arrive after their propagation delay and decay at 25 dB/s
    const dt = Math.min(0.1, Math.max(0, t - lastT)); lastT = t;
    splPeak = Math.max(0, splPeak - 25 * dt);
    for (let i = pendingSPL.length - 1; i >= 0; i--) if (t >= pendingSPL[i].at) { splPeak = Math.max(splPeak, pendingSPL[i].L); pendingSPL.splice(i, 1); }
    for (const o of objects) if (o.continuous && o.L > splPeak) splPeak = o.L;
}

// ---- explosions ----------------------------------------------------------------------------
// A detonation is an object at the burst plus, for big blasts, echo objects placed on the
// surrounding terrain: the rolling "thunder" comes back from several directions.
export function playExplosion(x, y, z, scale = 1, kind = '') {
    if (!ctx) return 0;
    const level = LEVELS.explosion + 20 * Math.log10(Math.max(0.05, scale));
    const d = distL(x, y, z);
    noteSPL(splAt(level, d), ctx.currentTime + soundDelay(d));
    const o = obj(x, y, z, { level, life: 9 + scale * 3, lfe: 1, rev: 1.1, spread: 0.15 * Math.min(1, scale) });
    if (!o) return soundDelay(d);
    const t0 = ctx.currentTime, out = o.input, S = Math.min(1.6, scale);
    // character per kind: a buried charge is all ground thump and no crack, a thermobaric burst is a
    // long low "whoomph" without a sharp edge
    const buried = kind === 'buried', thermo = kind === 'thermobaric';
    // 0) ground-borne wave: seismic speed is ~4× the speed of sound, so this low thud arrives first
    if (scale >= 0.35) {
        const gb = obj(x, y, z, { level: level - (buried ? 0 : 8), life: 3.5, lfe: 1, rev: 0.15, speed: 4 });
        if (gb) {
            const gs = buried ? 1.5 : 1;
            const go = ctx.createOscillator(), gg = ctx.createGain(); go.type = 'sine';
            go.frequency.setValueAtTime(46, t0); go.frequency.exponentialRampToValueAtTime(20, t0 + 1.2);
            env(gg, t0, 0.02, 0.9 * gs * S, 1.2, 0.001); go.connect(gg); gg.connect(gb.input); go.start(t0); go.stop(t0 + 1.8);
            const gn = noise(), gf = ctx.createBiquadFilter(), gng = ctx.createGain(); gf.type = 'lowpass'; gf.frequency.value = 85;
            env(gng, t0, 0.03, 1.0 * gs * S, 2.2, 0.001); gn.connect(gf); gf.connect(gng); gng.connect(gb.input); gn.start(t0, Math.random() * 2); gn.stop(t0 + 3);
        }
    }
    // 1) blast-wave crack: an instantaneous pressure jump
    const cr = noise('white', false), crf = ctx.createBiquadFilter(), crg = ctx.createGain();
    crf.type = 'highpass'; crf.frequency.value = buried ? 900 : 500;
    env(crg, t0, 0.002, (buried ? 0.2 : thermo ? 0.45 : 1.2) * S, 0.08); cr.connect(crf); crf.connect(crg); crg.connect(out); cr.start(t0, Math.random()); cr.stop(t0 + 0.12);
    // 2) sampled boom from its transient
    if (buffers.explosion) {
        const s = ctx.createBufferSource(); s.buffer = buffers.explosion;
        s.playbackRate.value = 0.86 + Math.random() * 0.16 - (scale > 1.5 ? 0.14 : 0) + (scale < 0.5 ? 0.18 : 0);
        const g = ctx.createGain(); g.gain.value = S;
        s.connect(g); g.connect(out); s.start(t0, EXPL_BOOM_AT);
    }
    // 3) sub-bass pressure pulse (mostly to the LFE)
    const osc = ctx.createOscillator(), og = ctx.createGain();
    osc.type = 'sine'; osc.frequency.setValueAtTime(70, t0); osc.frequency.exponentialRampToValueAtTime(22, t0 + 1.0);
    env(og, t0, 0.012, 1.1 * S, 1.6, 0.001); osc.connect(og); og.connect(out); osc.start(t0); osc.stop(t0 + 1.8);
    // 4) fireball roar: turbulent combustion, a few seconds of darkening pink noise
    const fr = noise('pink'), ff = ctx.createBiquadFilter(), fg = ctx.createGain();
    ff.type = 'lowpass'; ff.frequency.setValueAtTime(2200, t0); ff.frequency.exponentialRampToValueAtTime(260, t0 + 2.5);
    env(fg, t0, thermo ? 0.25 : 0.05, (thermo ? 1.0 : 0.5) * S, thermo ? 4.5 : 2.8, 0.001); fr.connect(ff); ff.connect(fg); fg.connect(out); fr.start(t0, Math.random() * 2); fr.stop(t0 + (thermo ? 5 : 3.2));
    // 5) long rolling rumble
    const n = noise(), nf = ctx.createBiquadFilter(), ng = ctx.createGain();
    nf.type = 'lowpass'; nf.frequency.value = 160;
    env(ng, t0, 0.08, 0.7 * scale, 4.5 + scale * 2.5, 0.001); n.connect(nf); nf.connect(ng); ng.connect(out); n.start(t0, Math.random() * 2); n.stop(t0 + 7.5 + scale * 2.5);
    // 6) debris raining back down: short gritty grains, spread around the burst
    const grains = Math.round(10 + 16 * S);
    const deb = obj(x, y, z, { level: LEVELS.debris + 10 * Math.log10(Math.max(0.1, scale)), life: 5, rev: 0.6, spread: 0.35 });
    if (deb) for (let i = 0; i < grains; i++) {
        const tg = t0 + 0.5 + Math.pow(Math.random(), 1.6) * 3.4;
        const gsrc = noise('white', false), gf = ctx.createBiquadFilter(), gg = ctx.createGain();
        gf.type = 'bandpass'; gf.frequency.value = 700 + Math.random() * 3600; gf.Q.value = 1.8;
        const a = (0.08 + Math.random() * 0.18) * (1 - (tg - t0) / 4.8);
        env(gg, tg, 0.003, Math.max(0.002, a), 0.03 + Math.random() * 0.06);
        gsrc.connect(gf); gf.connect(gg); gg.connect(deb.input); gsrc.start(tg, Math.random() * 2.5); gsrc.stop(tg + 0.12);
    }
    // 7) terrain echoes: reflections off hills 600-1400 m away, arriving later and darker
    if (scale >= 0.5 && buffers.explosion) {
        for (let i = 0; i < 3; i++) {
            const a = Math.random() * Math.PI * 2, r = 600 + Math.random() * 800;
            const extra = (r * ACOUSTIC_SCALE) / 343 * 0.18; // path difference, compressed like soundDelay
            const e = obj(x + Math.cos(a) * r, y + 40, z + Math.sin(a) * r, { level: level - 14 - i * 3, life: 6 + extra, rev: 1.4, spread: 0.3 });
            if (!e) continue;
            const s = ctx.createBufferSource(); s.buffer = buffers.explosion; s.playbackRate.value = 0.78 + Math.random() * 0.1;
            const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700;
            const g = ctx.createGain(); g.gain.value = 0.8 * S;
            s.connect(lp); lp.connect(g); g.connect(e.input); s.start(t0 + 0.35 + extra, EXPL_BOOM_AT);
        }
    }
    return soundDelay(d);
}

// ---- rocket motor --------------------------------------------------------------------------
// Motor character per missile family: liquid engines are a smooth deep roar, solid motors a rough
// crackling one, boost-glide and artillery rockets higher and sharper.
const ENGINE = {
    liquid: { lp: 1100, rate: 0.8, crack: 0.07, lfo: 9, sub: 1.8, gain: 1.1 },
    solid: { lp: 1900, rate: 1.0, crack: 0.30, lfo: 21, sub: 1.2, gain: 1.2 },
    hgv: { lp: 2700, rate: 1.15, crack: 0.20, lfo: 26, sub: 0.9, gain: 1.15 },
    rocket: { lp: 2300, rate: 1.25, crack: 0.38, lfo: 31, sub: 0.7, gain: 1.1 },
};
export function startEngine(x, y, z, model = 'solid') {
    if (!ctx) return null;
    const E = ENGINE[model] || ENGINE.solid;
    const o = new AudioObject(x, y, z, { level: LEVELS.motor, lfe: 0.8, rev: 0.6 });
    o.continuous = true;
    const g = ctx.createGain(); g.gain.value = 0.0001; g.connect(o.input);
    // broadband roar (pink: rocket noise is broadband, peaking low-mid)
    const n = noise('pink'); n.playbackRate.value = E.rate * (0.9 + Math.random() * 0.2);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = E.lp;
    const ng = ctx.createGain(); ng.gain.value = 1.6;
    n.connect(lp); lp.connect(ng); ng.connect(g);
    // supersonic exhaust crackle: shock cells popping, with random amplitude flutter
    const crackle = noise('white');
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2400; bp.Q.value = 0.7;
    const cg = ctx.createGain(); cg.gain.value = E.crack;
    const lfo = ctx.createOscillator(), lfoG = ctx.createGain(); lfo.type = 'square'; lfo.frequency.value = E.lfo + Math.random() * 6; lfoG.gain.value = E.crack * 0.8;
    const lfo2 = ctx.createOscillator(), lfo2G = ctx.createGain(); lfo2.type = 'sawtooth'; lfo2.frequency.value = 5.3 + Math.random() * 2; lfo2G.gain.value = 0.08;
    lfo.connect(lfoG); lfoG.connect(cg.gain); lfo2.connect(lfo2G); lfo2G.connect(cg.gain);
    crackle.connect(bp); bp.connect(cg); cg.connect(g);
    // chest-thumping low end
    const sub = noise(); sub.playbackRate.value = 0.5;
    const sf = ctx.createBiquadFilter(); sf.type = 'lowpass'; sf.frequency.value = 100;
    const sg = ctx.createGain(); sg.gain.value = E.sub;
    sub.connect(sf); sf.connect(sg); sg.connect(g);
    const t0 = ctx.currentTime;
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(E.gain, t0 + 0.35);
    n.start(t0); crackle.start(t0, 1); sub.start(t0, 2); lfo.start(t0); lfo2.start(t0);
    if (buffers.launch) { const s = ctx.createBufferSource(); s.buffer = buffers.launch; const gg = ctx.createGain(); gg.gain.value = 1.2; s.connect(gg); gg.connect(o.input); s.start(t0, LAUNCH_AT); }
    if (buffers.fire) { const s = ctx.createBufferSource(); s.buffer = buffers.fire; const gg = ctx.createGain(); gg.gain.value = 0.8; s.connect(gg); gg.connect(o.input); s.start(t0 + 0.05, FIRE_AT); }
    let stopped = false;
    return {
        obj: o,
        update(pos) { o.setPos(pos); },
        stop() {
            if (stopped) return; stopped = true;
            const t = ctx.currentTime;
            // motor tail-off: the roar drops in pitch and dies over half a second
            lp.frequency.setTargetAtTime(300, t, 0.2);
            g.gain.setTargetAtTime(0.0001, t, 0.25);
            n.stop(t + 2.5); crackle.stop(t + 2.5); sub.stop(t + 2.5); lfo.stop(t + 2.5); lfo2.stop(t + 2.5);
            o.continuous = false; o.stopAt(t + 2.5);
        },
    };
}

// ---- cruise missile turbojet ----------------------------------------------------------------
// Small turbojet: a compressor whine (two detuned tones, the second a blade-pass harmonic),
// a hiss of intake/exhaust noise and a low rumble. The delay line gives it a Doppler drop as it
// passes; `power` raises the pitch in the terminal dive.
export function startTurbojet(x, y, z) {
    if (!ctx) return null;
    const o = new AudioObject(x, y, z, { level: LEVELS.jet, lfe: 0.25, rev: 0.6 });
    o.continuous = true;
    const out = ctx.createGain(); out.gain.value = 0.0001; out.connect(o.input);
    const mk = (type, f, g) => { const os = ctx.createOscillator(); os.type = type; os.frequency.value = f; const gg = ctx.createGain(); gg.gain.value = g; os.connect(gg); gg.connect(out); return os; };
    const w1 = mk('sawtooth', 2350, 0.05), w2 = mk('triangle', 2390 * 1.5, 0.035);
    const vib = ctx.createOscillator(), vibG = ctx.createGain(); vib.frequency.value = 6.5; vibG.gain.value = 14;
    vib.connect(vibG); vibG.connect(w1.frequency); vibG.connect(w2.frequency);
    const hiss = noise('pink'); const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1500; bp.Q.value = 0.5;
    const hg = ctx.createGain(); hg.gain.value = 0.9; hiss.connect(bp); bp.connect(hg); hg.connect(out);
    const rum = noise(); const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 160;
    const rg = ctx.createGain(); rg.gain.value = 0.9; rum.connect(lp); lp.connect(rg); rg.connect(out);
    const t0 = ctx.currentTime;
    out.gain.setValueAtTime(0.0001, t0); out.gain.exponentialRampToValueAtTime(0.9, t0 + 0.8);
    // spool-up: the whine climbs from a low growl
    w1.frequency.setValueAtTime(600, t0); w1.frequency.exponentialRampToValueAtTime(2350, t0 + 1.2);
    w2.frequency.setValueAtTime(900, t0); w2.frequency.exponentialRampToValueAtTime(3585, t0 + 1.2);
    for (const n of [w1, w2, vib]) n.start(t0);
    hiss.start(t0, Math.random() * 2); rum.start(t0, Math.random() * 2);
    let stopped = false, lastP = 1;
    return {
        obj: o,
        update(pos, power = 1) {
            if (stopped) return;
            o.setPos(pos);
            if (Math.abs(power - lastP) > 0.01 && ctx.currentTime > t0 + 1.3) {
                lastP = power;
                const t = ctx.currentTime;
                w1.frequency.setTargetAtTime(2350 * power, t, 0.4);
                w2.frequency.setTargetAtTime(3585 * power, t, 0.4);
                bp.frequency.setTargetAtTime(1500 * power, t, 0.4);
            }
        },
        stop() {
            if (stopped) return; stopped = true;
            const t = ctx.currentTime;
            out.gain.setTargetAtTime(0.0001, t, 0.02);
            for (const n of [w1, w2, vib, hiss, rum]) n.stop(t + 0.4);
            o.continuous = false; o.stopAt(t + 0.4);
        },
    };
}

// ---- incoming warhead ----------------------------------------------------------------------
// Hypersonic tearing roar while the RV heats up in the atmosphere (Doppler from the delay line).
export function startIncoming(x, y, z) {
    if (!ctx) return null;
    const o = new AudioObject(x, y, z, { level: LEVELS.incoming, lfe: 0.3, rev: 0.7 });
    o.continuous = true;
    const out = ctx.createGain(); out.gain.value = 0.0001; out.connect(o.input);
    const n = noise(); n.playbackRate.value = 1.4;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 380; bp.Q.value = 0.8;
    n.connect(bp); bp.connect(out);
    const tear = noise('white'); const hp = ctx.createBiquadFilter(); hp.type = 'bandpass'; hp.frequency.value = 2400; hp.Q.value = 0.9;
    const tg = ctx.createGain(); tg.gain.value = 0.25;
    const am = ctx.createOscillator(), amG = ctx.createGain(); am.type = 'sawtooth'; am.frequency.value = 9; amG.gain.value = 0.2;
    am.connect(amG); amG.connect(tg.gain);
    tear.connect(hp); hp.connect(tg); tg.connect(out);
    const t0 = ctx.currentTime;
    n.start(t0, Math.random() * 2); tear.start(t0, Math.random() * 2); am.start(t0);
    let stopped = false;
    return {
        obj: o,
        update(pos, heat) {
            if (stopped) return;
            const t = ctx.currentTime, h = Math.min(1.5, heat);
            o.setPos(pos);
            out.gain.setTargetAtTime(0.05 + 0.9 * h, t, 0.15);
            bp.frequency.setTargetAtTime(300 + 900 * h, t, 0.2);
            hp.frequency.setTargetAtTime(1800 + 1600 * h, t, 0.2);
            am.frequency.setTargetAtTime(7 + 10 * h, t, 0.3);
        },
        stop(fast = true) {
            if (stopped) return; stopped = true;
            const t = ctx.currentTime;
            out.gain.setTargetAtTime(0.0001, t, fast ? 0.02 : 0.3);
            n.stop(t + 0.6); tear.stop(t + 0.6); am.stop(t + 0.6);
            o.continuous = false; o.stopAt(t + 0.6);
        },
    };
}

// The sampled whistle (first part of the explosion file), trimmed so it ends on impact.
export function playIncomingWhistle(x, y, z, timeToImpact) {
    if (!ctx || !buffers.explosion) return null;
    const len = EXPL_BOOM_AT - EXPL_WHISTLE_AT;
    const d = Math.min(len, Math.max(0.2, timeToImpact));
    const o = obj(x, y, z, { level: LEVELS.whistle, life: d + 0.5, rev: 0.4 });
    if (!o) return null;
    const s = ctx.createBufferSource(); s.buffer = buffers.explosion; s.connect(o.input);
    s.start(ctx.currentTime, EXPL_BOOM_AT - d, d);
    // the object's delay line matches the boom's, so the whistle hands over seamlessly
    return { update(pos) { o.setPos(pos); }, stop() { try { s.stop(ctx.currentTime); } catch (e) { /* ended */ } } };
}

// N-wave of a supersonic body passing: the classic double "ba-boom".
export function playSonicBoom(x, y, z) {
    if (!ctx) return;
    const d = distL(x, y, z);
    noteSPL(splAt(LEVELS.sonicBoom, d), ctx.currentTime + soundDelay(d));
    const o = obj(x, y, z, { level: LEVELS.sonicBoom, life: 1.2, lfe: 0.6, rev: 1.2, spread: 0.25 });
    if (!o) return;
    const t0 = ctx.currentTime;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2600; lp.connect(o.input);
    for (const [dt, a] of [[0, 1.0], [0.11, 0.8]]) {
        const s = noise('white', false), g = ctx.createGain();
        env(g, t0 + dt, 0.002, a, 0.14, 0.001);
        s.connect(g); g.connect(lp); s.start(t0 + dt, Math.random() * 2); s.stop(t0 + dt + 0.18);
        const osc = ctx.createOscillator(), og = ctx.createGain(); osc.frequency.value = 52;
        env(og, t0 + dt, 0.01, 0.6 * a, 0.35, 0.001);
        osc.connect(og); og.connect(lp); osc.start(t0 + dt); osc.stop(t0 + dt + 0.4);
    }
}

export function playSeparation(x, y, z) {
    if (!ctx) return;
    const o = obj(x, y, z, { level: LEVELS.separation, life: 0.6, rev: 0.8 });
    if (!o) return;
    const t0 = ctx.currentTime;
    // pyrotechnic bolts: sharp double pop
    for (const dt of [0, 0.045]) {
        const n = noise('white', false), f = ctx.createBiquadFilter(), g = ctx.createGain();
        f.type = 'bandpass'; f.frequency.value = 1600; f.Q.value = 0.7;
        env(g, t0 + dt, 0.002, 0.7, 0.25, 0.001);
        n.connect(f); f.connect(g); g.connect(o.input); n.start(t0 + dt, Math.random()); n.stop(t0 + dt + 0.3);
    }
}

// ---- the player's body ---------------------------------------------------------------------
// Footstep on dry sand/dirt: a soft low-passed scuff plus a short thump; louder and sharper when running.
export function playFootstep(x, y, z, k = 0.5, run = 0) {
    if (!ctx) return;
    const o = obj(x, y, z, { level: LEVELS.step + 8 * k, life: 0.4, rev: 0.15 });
    if (!o) return;
    const t0 = ctx.currentTime;
    const n = noise('pink', false), f = ctx.createBiquadFilter(), g = ctx.createGain();
    f.type = 'bandpass'; f.frequency.value = 700 + 900 * k + Math.random() * 300 + run * 300; f.Q.value = 0.6;
    env(g, t0, 0.004, 0.55 * k + 0.15, 0.13, 0.001);
    n.connect(f); f.connect(g); g.connect(o.input); n.start(t0, Math.random()); n.stop(t0 + 0.22);
    const th = ctx.createOscillator(), tg = ctx.createGain(); th.type = 'sine';
    th.frequency.setValueAtTime(110 + Math.random() * 20, t0); th.frequency.exponentialRampToValueAtTime(48, t0 + 0.09);
    env(tg, t0, 0.003, 0.4 * k, 0.1, 0.001);
    th.connect(tg); tg.connect(o.input); th.start(t0); th.stop(t0 + 0.15);
}

// A body hitting the ground or a wall: dull low thump with a scrape of cloth and gear.
export function playBodyImpact(x, y, z, k = 0.5, self = false) {
    if (!ctx) return;
    const o = obj(x, y, z, { level: LEVELS.body + 14 * k, life: 0.9, rev: 0.3 });
    if (!o) return;
    const t0 = ctx.currentTime;
    const th = ctx.createOscillator(), tg = ctx.createGain(); th.type = 'sine';
    th.frequency.setValueAtTime(85, t0); th.frequency.exponentialRampToValueAtTime(32, t0 + 0.22);
    env(tg, t0, 0.004, 0.9 * k + 0.1, 0.3, 0.001);
    th.connect(tg); tg.connect(o.input); th.start(t0); th.stop(t0 + 0.4);
    const n = noise('brown', false), f = ctx.createBiquadFilter(), g = ctx.createGain();
    f.type = 'lowpass'; f.frequency.value = 500 + 1800 * k;
    env(g, t0, 0.003, 0.7 * k, 0.2, 0.001);
    n.connect(f); f.connect(g); g.connect(o.input); n.start(t0, Math.random()); n.stop(t0 + 0.4);
    if (k > 0.45) {          // gear rattle
        const r = noise('white', false), rf = ctx.createBiquadFilter(), rg = ctx.createGain();
        rf.type = 'highpass'; rf.frequency.value = 2500;
        env(rg, t0 + 0.03, 0.005, 0.25 * k, 0.18, 0.001);
        r.connect(rf); rf.connect(rg); rg.connect(o.input); r.start(t0 + 0.03, Math.random()); r.stop(t0 + 0.4);
    }
}

// Ear ringing after a close blast: the world is ducked and a high tone rings out, decaying over seconds.
export function playEarRing(k = 0.5) {
    if (!ctx) return;
    const t0 = ctx.currentTime, dur = 3 + 7 * k;
    for (const [fr, a] of [[4100, 0.05], [6300, 0.025]]) {
        const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine'; o.frequency.value = fr * (0.98 + Math.random() * 0.04);
        g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(a * (0.4 + k), t0 + 0.08);
        g.gain.exponentialRampToValueAtTime(0.0004, t0 + dur);
        o.connect(g); g.connect(bedIn); o.start(t0); o.stop(t0 + dur + 0.1);
    }
    if (master && !muted) {
        master.gain.cancelScheduledValues(t0);
        master.gain.setTargetAtTime(0.9 * (1 - 0.75 * k), t0, 0.03);
        master.gain.setTargetAtTime(0.9 * duckK, t0 + 0.6 + 2.5 * k, 0.9);
    }
}

// ---- UI / mechanics ------------------------------------------------------------------------
export function playUIClick(freq = 1400) {
    if (!ctx) return;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'triangle'; o.frequency.value = freq;
    g.gain.setValueAtTime(0.06, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.06);
    o.connect(g); g.connect(bedIn); o.start(); o.stop(ctx.currentTime + 0.07);
}

// Fire order acknowledged: three rising radio tones
export function playFireOrder() {
    if (!ctx) return;
    const t = ctx.currentTime;
    [880, 1175, 1568].forEach((f, i) => {
        const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'square'; o.frequency.value = f;
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3000;
        const ts = t + i * 0.12;
        env(g, ts, 0.01, 0.05, 0.09);
        o.connect(lp); lp.connect(g); g.connect(bedIn); o.start(ts); o.stop(ts + 0.12);
    });
}

// Short countdown pip from the launcher (last seconds before ignition)
export function playCountdownPip(x, y, z, final = false) {
    if (!ctx) return;
    const o = obj(x, y, z, { level: LEVELS.pip, life: 0.6, rev: 0.4 });
    if (!o) return;
    const t0 = ctx.currentTime;
    const osc = ctx.createOscillator(), g = ctx.createGain(); osc.type = 'sine'; osc.frequency.value = final ? 1320 : 990;
    const dur = final ? 0.45 : 0.12;
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.5, t0 + 0.01); g.gain.setValueAtTime(0.5, t0 + dur - 0.03); g.gain.exponentialRampToValueAtTime(0.0005, t0 + dur);
    osc.connect(g); g.connect(o.input); osc.start(t0); osc.stop(t0 + dur + 0.02);
}

export function playHydraulic(x, y, z, dur) {
    if (!ctx) return;
    const o = obj(x, y, z, { level: LEVELS.hydraulic, life: dur + 0.3, rev: 0.3 });
    if (!o) return;
    const t0 = ctx.currentTime;
    const n = noise(); n.playbackRate.value = 1.6;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 320; f.Q.value = 3;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.6, t0 + 0.3); g.gain.setValueAtTime(0.6, t0 + dur - 0.3); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    n.connect(f); f.connect(g); g.connect(o.input); n.start(t0); n.stop(t0 + dur + 0.1);
}

// ---- ambience (diffuse bed) ----------------------------------------------------------------
function startAmbient() {
    const out = ctx.createGain(); out.channelCount = 2; out.channelCountMode = 'explicit';
    // gusting wind, decorrelated left/right for width
    const lr = ctx.createChannelMerger(2);
    const wg = ctx.createGain(); wg.gain.value = 0.035;
    for (let ch = 0; ch < 2; ch++) {
        const w = noise(); w.playbackRate.value = 0.55 + ch * 0.08;
        const wf = ctx.createBiquadFilter(); wf.type = 'lowpass'; wf.frequency.value = 380 + ch * 60;
        w.connect(wf); wf.connect(lr, 0, ch); w.start(ctx.currentTime, ch * 1.3);
    }
    lr.connect(wg);
    const gust = ctx.createOscillator(), gustG = ctx.createGain(); gust.frequency.value = 0.08; gustG.gain.value = 0.025;
    gust.connect(gustG); gustG.connect(wg.gain);
    wg.connect(out);
    // crickets: a 4.4 kHz tone chopped into chirps
    const c = ctx.createOscillator(); c.frequency.value = 4400;
    const cg = ctx.createGain(); cg.gain.value = 0;
    const chop = ctx.createOscillator(), chopG = ctx.createGain(); chop.type = 'square'; chop.frequency.value = 30; chopG.gain.value = 0.5;
    const chirpG = ctx.createGain(); chirpG.gain.value = 0.5;
    chop.connect(chopG); chopG.connect(chirpG.gain);
    const level = ctx.createGain(); level.gain.value = 0;
    c.connect(chirpG); chirpG.connect(cg); cg.connect(level); level.connect(out);
    const phrase = ctx.createOscillator(), phraseG = ctx.createGain(); phrase.type = 'square'; phrase.frequency.value = 1.6; phraseG.gain.value = 0.5;
    phrase.connect(phraseG); phraseG.connect(cg.gain); cg.gain.value = 0.5;
    const t = ctx.currentTime;
    gust.start(t); c.start(t); chop.start(t); phrase.start(t);
    out.connect(bedIn);
    ambient = { wind: wg, crickets: level, out };
}

// nightness 0..1, quiet 0..1 (ducks the ambience under loud events)
export function setAmbient(nightness, quiet = 0) {
    if (!ambient) return;
    const t = ctx.currentTime;
    ambient.crickets.gain.setTargetAtTime(0.006 * nightness * (1 - quiet), t, 0.8);
    ambient.wind.gain.setTargetAtTime(0.03 + 0.015 * (1 - nightness), t, 1.5);
}

// ---- war mode ------------------------------------------------------------------------------
// Air-raid siren: a slow rising and falling wail in the diffuse bed (heard everywhere in the
// defended area, not a point source).
export function playSiren(dur = 7) {
    if (!ctx) return;
    const t0 = ctx.currentTime;
    // a real recording when it has loaded: distant, with the town's reverb
    if (buffers.siren) {
        const src = ctx.createBufferSource(); src.buffer = buffers.siren;
        const g = ctx.createGain(); g.gain.value = 0.55;
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 5200;
        src.connect(lp); lp.connect(g); g.connect(bedIn);
        const rs = ctx.createGain(); rs.gain.value = 0.35; g.connect(rs); rs.connect(reverbIn);
        src.start(t0);
        return;
    }
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.07, t0 + 0.8); g.gain.setValueAtTime(0.07, t0 + dur - 1.2); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1900;
    lp.connect(g); g.connect(bedIn);
    for (const [det, type] of [[0, 'sawtooth'], [6, 'square']]) {
        const o = ctx.createOscillator(); o.type = type; o.detune.value = det;
        o.frequency.setValueAtTime(260, t0);
        for (let k = 0; k < dur; k += 3.5) {
            o.frequency.linearRampToValueAtTime(610, t0 + k + 1.6);
            o.frequency.linearRampToValueAtTime(300, t0 + k + 3.5);
        }
        const og = ctx.createGain(); og.gain.value = type === 'square' ? 0.25 : 0.5;
        o.connect(og); og.connect(lp); o.start(t0); o.stop(t0 + dur + 0.1);
    }
}

// Radar warning: two short high beeps in the bed (new inbound track)
export function playThreatBeep() {
    if (!ctx) return;
    const t = ctx.currentTime;
    for (const dt of [0, 0.16]) {
        const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'square'; o.frequency.value = 1760;
        env(g, t + dt, 0.005, 0.045, 0.1);
        o.connect(g); g.connect(bedIn); o.start(t + dt); o.stop(t + dt + 0.12);
    }
}

// Interceptor leaving its canister: a hard crack and a rushing roar that fades as it climbs
export function playInterceptorLaunch(x, y, z) {
    if (!ctx) return;
    const o = obj(x, y, z, { level: LEVELS.motor - 8, life: 2.6, lfe: 0.35, rev: 1.1 });
    if (!o) return;
    const t0 = ctx.currentTime;
    const c = noise('white', false), cf = ctx.createBiquadFilter(), cg = ctx.createGain();
    cf.type = 'bandpass'; cf.frequency.value = 1200; cf.Q.value = 0.6;
    env(cg, t0, 0.002, 0.9, 0.18, 0.001);
    c.connect(cf); cf.connect(cg); cg.connect(o.input); c.start(t0, Math.random()); c.stop(t0 + 0.25);
    const n = noise('pink', false), f = ctx.createBiquadFilter(), g = ctx.createGain();
    f.type = 'lowpass'; f.frequency.setValueAtTime(5200, t0); f.frequency.exponentialRampToValueAtTime(900, t0 + 2.4);
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.7, t0 + 0.05); g.gain.exponentialRampToValueAtTime(0.0005, t0 + 2.5);
    n.connect(f); f.connect(g); g.connect(o.input); n.start(t0, Math.random() * 2); n.stop(t0 + 2.6);
}

// CIWS burst: a continuous buzz-saw of rounds (~75 Hz fundamental at 4500 rds/min)
export function playCIWS(x, y, z, dur = 1) {
    if (!ctx) return;
    const o = obj(x, y, z, { level: LEVELS.jet - 4, life: dur + 0.2, lfe: 0.2, rev: 0.9 });
    if (!o) return;
    const t0 = ctx.currentTime;
    const saw = ctx.createOscillator(); saw.type = 'sawtooth'; saw.frequency.value = 72 + Math.random() * 6;
    const n = noise('white', false), am = ctx.createGain(); am.gain.value = 0;
    saw.connect(am.gain); n.connect(am);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 0.5;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.8, t0 + 0.03); g.gain.setValueAtTime(0.8, t0 + dur - 0.05); g.gain.exponentialRampToValueAtTime(0.0005, t0 + dur);
    am.connect(f); f.connect(g); g.connect(o.input);
    saw.start(t0); saw.stop(t0 + dur + 0.05); n.start(t0, Math.random()); n.stop(t0 + dur + 0.05);
}

// Small propeller drone (whiny two-stroke buzz) or an old pulsejet (a hard low rattle).
// Returns { update(pos), stop() } like the turbojet.
export function startBuzz(x, y, z, kind = 'drone') {
    if (!ctx) return null;
    const jet = kind === 'pulse';
    const o = new AudioObject(x, y, z, { level: jet ? LEVELS.jet - 4 : LEVELS.jet - 30, lfe: jet ? 0.4 : 0, rev: 0.7 });
    o.continuous = true;
    const out = ctx.createGain(); out.gain.value = 0.0001; out.connect(o.input);
    const os = ctx.createOscillator(); os.type = 'sawtooth'; os.frequency.value = jet ? 46 : 190 + Math.random() * 40;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = jet ? 900 : 2400;
    // amplitude chop: the firing pulses of the engine
    const am = ctx.createGain(); am.gain.value = 0.5;
    const lfo = ctx.createOscillator(); lfo.type = 'square'; lfo.frequency.value = jet ? 23 : 11 + Math.random() * 4;
    const lfoG = ctx.createGain(); lfoG.gain.value = 0.45; lfo.connect(lfoG); lfoG.connect(am.gain);
    os.connect(lp); lp.connect(am); am.connect(out);
    const t0 = ctx.currentTime;
    out.gain.exponentialRampToValueAtTime(jet ? 0.9 : 0.5, t0 + 0.6);
    os.start(t0); lfo.start(t0);
    let stopped = false;
    return {
        obj: o,
        update(pos) { if (!stopped) o.setPos(pos); },
        stop() {
            if (stopped) return; stopped = true;
            const t = ctx.currentTime;
            out.gain.setTargetAtTime(0.0001, t, jet ? 0.05 : 0.1);
            os.stop(t + 0.6); lfo.stop(t + 0.6);
            o.continuous = false; o.stopAt(t + 0.6);
        },
    };
}

// Laser emitter firing: an electric hum with a rising whine
export function playLaser(x, y, z, dur = 1.5) {
    if (!ctx) return;
    const o = obj(x, y, z, { level: LEVELS.hydraulic + 6, life: dur + 0.3, rev: 0.4 });
    if (!o) return;
    const t0 = ctx.currentTime;
    const a = ctx.createOscillator(), b = ctx.createOscillator(), g = ctx.createGain();
    a.type = 'sawtooth'; a.frequency.value = 120; b.type = 'sine';
    b.frequency.setValueAtTime(900, t0); b.frequency.exponentialRampToValueAtTime(2600, t0 + dur);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1800;
    env(g, t0, 0.05, 0.5, dur, 0.001);
    a.connect(lp); b.connect(lp); lp.connect(g); g.connect(o.input);
    a.start(t0); b.start(t0); a.stop(t0 + dur + 0.3); b.stop(t0 + dur + 0.3);
}

// A high electromagnetic burst: a deep thump and a crackle (heard everywhere, not positional)
export function playEMP() {
    if (!ctx) return;
    const t0 = ctx.currentTime;
    const os = ctx.createOscillator(), g = ctx.createGain();
    os.type = 'sine'; os.frequency.setValueAtTime(70, t0); os.frequency.exponentialRampToValueAtTime(22, t0 + 2.5);
    env(g, t0, 0.01, 0.9, 2.5, 0.001);
    os.connect(g); g.connect(bedIn); os.start(t0); os.stop(t0 + 2.7);
    const n = noise('white', false), f = ctx.createBiquadFilter(), ng = ctx.createGain();
    f.type = 'highpass'; f.frequency.value = 3000;
    env(ng, t0 + 0.05, 0.01, 0.25, 1.4, 0.001);
    n.connect(f); f.connect(ng); ng.connect(bedIn); n.start(t0, Math.random()); n.stop(t0 + 1.6);
}

// ---- cinematic score ----------------------------------------------------------------------
// The director's music: a low drone whose filter and level follow the tension of the story, a
// riser in the last seconds before an impact, a heartbeat, a deep "braam" that lands with the
// blast sound, and a breath of air on slow camera glides. It bypasses the world mix (master),
// so the world can go quiet while the score keeps going.
let score = null;
function scoreBus() {
    if (score || !ctx) return score;
    const out = ctx.createGain(); out.gain.value = muted ? 0 : 1;
    out.connect(ctx.destination);
    const dLp = ctx.createBiquadFilter(); dLp.type = 'lowpass'; dLp.frequency.value = 200; dLp.Q.value = 0.8;
    const dG = ctx.createGain(); dG.gain.value = 0;
    dLp.connect(dG); dG.connect(out);
    const oscs = [];
    for (const [f, type, gain, det] of [[55, 'sawtooth', 0.5, -6], [55, 'sawtooth', 0.5, 7], [82.4, 'sawtooth', 0.32, 3], [27.5, 'sine', 1.0, 0]]) {
        const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = det;
        const g = ctx.createGain(); g.gain.value = gain; o.connect(g); g.connect(dLp); o.start(); oscs.push(o);
    }
    // slow breathing of the drone
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.09; const lg = ctx.createGain(); lg.gain.value = 60;
    lfo.connect(lg); lg.connect(dLp.frequency); lfo.start();
    // riser: band-passed noise sweeping up, and a rising tone
    const rn = ctx.createBufferSource(); rn.buffer = whiteBuf; rn.loop = true;
    const rBp = ctx.createBiquadFilter(); rBp.type = 'bandpass'; rBp.frequency.value = 500; rBp.Q.value = 1.4;
    const rG = ctx.createGain(); rG.gain.value = 0;
    rn.connect(rBp); rBp.connect(rG); rG.connect(out); rn.start();
    const rt = ctx.createOscillator(); rt.type = 'sine'; rt.frequency.value = 220;
    const rtG = ctx.createGain(); rtG.gain.value = 0; rt.connect(rtG); rtG.connect(out); rt.start();
    score = { out, dLp, dG, rBp, rG, rt, rtG, oscs, lfo, rn, on: false };
    return score;
}
export function setCineScore(on, tension = 0, riser = 0, car = 0) {
    if (!ctx) return;
    if (!on && !score) return;
    const S = scoreBus(), t = ctx.currentTime;
    const k = on ? 1 : 0;
    S.out.gain.setTargetAtTime(muted ? 0 : 1, t, 0.1);
    S.dG.gain.setTargetAtTime(k * (0.012 + 0.05 * tension), t, on ? 0.6 : 0.3);
    S.dLp.frequency.setTargetAtTime(140 + 900 * tension * tension, t, 0.8);
    S.rG.gain.setTargetAtTime(k * 0.05 * riser * riser, t, 0.15);
    S.rBp.frequency.setTargetAtTime(400 + 5200 * riser * riser, t, 0.2);
    S.rtG.gain.setTargetAtTime(k * 0.018 * riser, t, 0.2);
    S.rt.frequency.setTargetAtTime(180 + 700 * riser * riser, t, 0.2);
    // inside the dashcam car: tyre and engine rumble
    if (!S.car) {
        const n = ctx.createBufferSource(); n.buffer = noiseBuf; n.loop = true;
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 260;
        const g = ctx.createGain(); g.gain.value = 0;
        const e = ctx.createOscillator(); e.type = 'sawtooth'; e.frequency.value = 38;
        const eg = ctx.createGain(); eg.gain.value = 0.25; e.connect(eg); eg.connect(lp);
        n.connect(lp); lp.connect(g); g.connect(S.out); n.start(); e.start();
        S.car = { g, e };
    }
    S.car.g.gain.setTargetAtTime(k * 0.09 * car, t, 0.25);
    S.car.e.frequency.setTargetAtTime(30 + 20 * car, t, 0.4);
}
export function cineCue(name, delay = 0) {
    if (!ctx || muted) return;
    const S = scoreBus(), t0 = ctx.currentTime + Math.max(0, delay);
    if (name === 'beat') {
        for (const [dt, a] of [[0, 0.22], [0.16, 0.14]]) {
            const o = ctx.createOscillator(); o.type = 'sine';
            o.frequency.setValueAtTime(70, t0 + dt); o.frequency.exponentialRampToValueAtTime(38, t0 + dt + 0.18);
            const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0 + dt);
            g.gain.exponentialRampToValueAtTime(a, t0 + dt + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dt + 0.25);
            o.connect(g); g.connect(S.out); o.start(t0 + dt); o.stop(t0 + dt + 0.3);
        }
    } else if (name === 'braam') {
        // a low brass-like stack that swells under the arriving blast and decays for seconds
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass';
        lp.frequency.setValueAtTime(1400, t0); lp.frequency.exponentialRampToValueAtTime(220, t0 + 4.5);
        const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(0.16, t0 + 0.08); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 6);
        lp.connect(g); g.connect(S.out);
        const rv = ctx.createGain(); rv.gain.value = 0.5; g.connect(rv); rv.connect(reverbIn);
        for (const [f, det] of [[36.7, 0], [36.7, 9], [55, -5], [73.4, 4], [110, -8]]) {
            const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = det;
            o.connect(lp); o.start(t0); o.stop(t0 + 6.2);
        }
    } else if (name === 'sting') {
        // news intro: a whoosh into a bright brass-and-bell stab with a timpani hit
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 4200;
        const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0 + 0.35);
        g.gain.exponentialRampToValueAtTime(0.09, t0 + 0.38); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 2.4);
        lp.connect(g); g.connect(S.out);
        const rv = ctx.createGain(); rv.gain.value = 0.4; g.connect(rv); rv.connect(reverbIn);
        for (const f of [196, 246.9, 293.7, 392, 587.3]) {
            const o = ctx.createOscillator(); o.type = f > 400 ? 'triangle' : 'sawtooth'; o.frequency.value = f;
            o.connect(lp); o.start(t0 + 0.35); o.stop(t0 + 2.5);
        }
        const tim = ctx.createOscillator(); tim.type = 'sine';
        tim.frequency.setValueAtTime(110, t0 + 0.35); tim.frequency.exponentialRampToValueAtTime(55, t0 + 1.0);
        const tg = ctx.createGain(); tg.gain.setValueAtTime(0.0001, t0 + 0.35);
        tg.gain.exponentialRampToValueAtTime(0.3, t0 + 0.36); tg.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.3);
        tim.connect(tg); tg.connect(S.out); tim.start(t0 + 0.35); tim.stop(t0 + 1.4);
        cineCue('whoosh', delay);
    } else if (name === 'whoosh') {
        const n = ctx.createBufferSource(); n.buffer = pinkBuf;
        const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 0.7;
        bp.frequency.setValueAtTime(300, t0); bp.frequency.exponentialRampToValueAtTime(1600, t0 + 0.9); bp.frequency.exponentialRampToValueAtTime(500, t0 + 1.8);
        const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(0.02, t0 + 0.8); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.9);
        n.connect(bp); bp.connect(g); g.connect(S.out); n.start(t0); n.stop(t0 + 2);
    }
}
