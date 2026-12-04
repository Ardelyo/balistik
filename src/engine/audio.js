import * as THREE from 'three';
import { soundDelay } from '../game/config.js';

// Positional Web Audio with an outdoor reverb bus.
//  - explosions: supersonic crack + sampled boom (started at its transient, not at the
//    file's start) + sub thump + long rumble + debris patter + echo tail
//  - rocket motor: roar, crackle and sub-bass that follow the missile
//  - incoming warhead: synthesized hypersonic tearing roar during re-entry, the sampled
//    whistle timed to end exactly on impact, and a double sonic crack in the terminal dive
//  - ambience: gusting wind, crickets at night
// Sound arrives after the visual by a short distance-scaled delay (see soundDelay).

let ctx = null, master = null, comp = null, reverb = null, reverbIn = null;
const buffers = {};
const BASE = (import.meta.env.BASE_URL || '/') + 'assets/audio/';
const listenerPos = new THREE.Vector3();
let noiseBuf = null, whiteBuf = null;
let ambient = null;

// The supplied explosion file is "incoming whistle (0-1.3 s) + boom (from ~1.33 s)".
const EXPL_BOOM_AT = 1.31;     // where the boom transient starts
const EXPL_WHISTLE_AT = 0.14;  // first audible sample (leading silence trimmed)
const LAUNCH_AT = 0.14, FIRE_AT = 0.08;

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
            const k = 0.35 + 0.6 * t; // stronger low-pass as the tail decays
            lp += (Math.random() * 2 - 1 - lp) * (1 - k);
            // a couple of discrete slap-back echoes off distant terrain
            const slap = (Math.abs(i - rate * 0.21) < 40 ? 2.2 : 0) + (Math.abs(i - rate * 0.47) < 60 ? 1.4 : 0);
            d[i] = (lp + slap * (Math.random() * 2 - 1)) * Math.pow(1 - t, decay);
        }
    }
    return ir;
}

export function initAudio() {
    if (ctx) { ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 14; comp.ratio.value = 5; comp.attack.value = 0.004; comp.release.value = 0.3;
    master = ctx.createGain(); master.gain.value = 0.9;
    master.connect(comp); comp.connect(ctx.destination);

    reverb = ctx.createConvolver();
    reverb.buffer = makeImpulse(3.2, 2.6);
    const wet = ctx.createGain(); wet.gain.value = 0.55;
    reverbIn = ctx.createGain(); reverbIn.gain.value = 1;
    reverbIn.connect(reverb); reverb.connect(wet); wet.connect(master);

    // brown noise (roar/rumble) and white noise (cracks, debris)
    const len = ctx.sampleRate * 3;
    noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    whiteBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0), w = whiteBuf.getChannelData(0); let last = 0;
    for (let i = 0; i < len; i++) { const r = Math.random() * 2 - 1; last = (last + 0.02 * r) / 1.02; d[i] = last * 3.5; w[i] = Math.random() * 2 - 1; }
    load('launch', 'launch.mp3'); load('explosion', 'explosion.mp3'); load('fire', 'firing.mp3');
    startAmbient();
    ctx.resume();
}

export function setMuted(m) { if (master) master.gain.setTargetAtTime(m ? 0 : 0.9, ctx.currentTime, 0.05); }

function panner(x, y, z, ref = 30) {
    const p = ctx.createPanner();
    p.panningModel = 'HRTF'; p.distanceModel = 'inverse';
    p.refDistance = ref; p.maxDistance = 12000; p.rolloffFactor = 0.9;
    if (p.positionX) { p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z; } else p.setPosition(x, y, z);
    p.connect(master);
    return p;
}
function setPannerPos(p, pos) {
    const t = ctx.currentTime;
    if (p.positionX) { p.positionX.setTargetAtTime(pos.x, t, 0.03); p.positionY.setTargetAtTime(pos.y, t, 0.03); p.positionZ.setTargetAtTime(pos.z, t, 0.03); }
    else p.setPosition(pos.x, pos.y, pos.z);
}
function distTo(x, y, z) { return Math.hypot(x - listenerPos.x, y - listenerPos.y, z - listenerPos.z); }
function send(node, amount) { const g = ctx.createGain(); g.gain.value = amount; node.connect(g); g.connect(reverbIn); return g; }
function noise(white = false, loop = true) { const n = ctx.createBufferSource(); n.buffer = white ? whiteBuf : noiseBuf; n.loop = loop; return n; }

export function updateListener(camera) {
    if (!ctx) return;
    const l = ctx.listener, p = camera.position;
    listenerPos.copy(p);
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion), u = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    if (l.positionX) {
        const t = ctx.currentTime;
        l.positionX.setTargetAtTime(p.x, t, 0.02); l.positionY.setTargetAtTime(p.y, t, 0.02); l.positionZ.setTargetAtTime(p.z, t, 0.02);
        l.forwardX.value = f.x; l.forwardY.value = f.y; l.forwardZ.value = f.z; l.upX.value = u.x; l.upY.value = u.y; l.upZ.value = u.z;
    } else { l.setPosition(p.x, p.y, p.z); l.setOrientation(f.x, f.y, f.z, u.x, u.y, u.z); }
}

// ---------------------------------------------------------------- explosions
export function playExplosion(x, y, z, scale = 1) {
    if (!ctx) return 0;
    const dist = distTo(x, y, z);
    const delay = soundDelay(dist);
    const t0 = ctx.currentTime + delay;
    const p = panner(x, y, z, 70 * scale);
    // air absorbs high frequencies with distance
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = Math.max(700, 18000 / (1 + dist / 300)); lp.connect(p);
    send(lp, 0.25 + Math.min(0.6, dist / 1500)); // distant blasts are mostly echo

    // 1) supersonic crack: the shock front's sharp edge
    const cr = noise(true, false), crf = ctx.createBiquadFilter(), crg = ctx.createGain();
    crf.type = 'highpass'; crf.frequency.value = 700;
    crg.gain.setValueAtTime(0.0001, t0); crg.gain.exponentialRampToValueAtTime(1.1 * Math.min(1.4, scale), t0 + 0.003);
    crg.gain.exponentialRampToValueAtTime(0.001, t0 + 0.09);
    cr.connect(crf); crf.connect(crg); crg.connect(lp); cr.start(t0, Math.random()); cr.stop(t0 + 0.12);

    // 2) sampled boom, started at its transient so it lands with the flash
    if (buffers.explosion) {
        const s = ctx.createBufferSource(); s.buffer = buffers.explosion;
        s.playbackRate.value = 0.86 + Math.random() * 0.16 - (scale > 1.5 ? 0.14 : 0);
        const g = ctx.createGain(); g.gain.value = Math.min(1.7, 1.0 * scale);
        s.connect(g); g.connect(lp); s.start(t0, EXPL_BOOM_AT);
    }
    // 3) sub-bass thump (felt more than heard)
    const o = ctx.createOscillator(), og = ctx.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(78, t0); o.frequency.exponentialRampToValueAtTime(24, t0 + 0.9);
    og.gain.setValueAtTime(0.0001, t0); og.gain.exponentialRampToValueAtTime(1.0 * Math.min(1.5, scale), t0 + 0.015); og.gain.exponentialRampToValueAtTime(0.001, t0 + 1.5);
    o.connect(og); og.connect(lp); o.start(t0); o.stop(t0 + 1.6);
    // 4) long rolling rumble
    const n = noise(), nf = ctx.createBiquadFilter(), ng = ctx.createGain();
    nf.type = 'lowpass'; nf.frequency.value = 170;
    ng.gain.setValueAtTime(0.0001, t0); ng.gain.exponentialRampToValueAtTime(0.75 * scale, t0 + 0.06); ng.gain.exponentialRampToValueAtTime(0.001, t0 + 4.5 + scale * 2.5);
    n.connect(nf); nf.connect(ng); ng.connect(lp); n.start(t0, Math.random() * 2); n.stop(t0 + 7.5 + scale * 2.5);
    // 5) debris raining back down: short gritty grains thinning out
    const grains = Math.round(10 + 14 * Math.min(1.5, scale));
    for (let i = 0; i < grains; i++) {
        const tg = t0 + 0.5 + Math.pow(Math.random(), 1.6) * 3.2;
        const gsrc = noise(true, false), gf = ctx.createBiquadFilter(), gg = ctx.createGain();
        gf.type = 'bandpass'; gf.frequency.value = 900 + Math.random() * 3200; gf.Q.value = 1.8;
        const a = (0.05 + Math.random() * 0.12) * Math.min(1.3, scale) * (1 - (tg - t0) / 4.5);
        gg.gain.setValueAtTime(0.0001, tg); gg.gain.exponentialRampToValueAtTime(Math.max(0.002, a), tg + 0.004);
        gg.gain.exponentialRampToValueAtTime(0.0005, tg + 0.03 + Math.random() * 0.05);
        gsrc.connect(gf); gf.connect(gg); gg.connect(lp); gsrc.start(tg, Math.random() * 2.5); gsrc.stop(tg + 0.1);
    }
    return delay;
}

// ---------------------------------------------------------------- rocket motor
export function startEngine(x, y, z) {
    if (!ctx) return null;
    const p = panner(x, y, z, 50);
    const bus = ctx.createGain(); bus.gain.value = 1; bus.connect(p);
    send(bus, 0.22);
    const g = ctx.createGain(); g.gain.value = 0.0001; g.connect(bus);
    // broadband roar
    const n = noise(); n.playbackRate.value = 0.9 + Math.random() * 0.2;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1100;
    n.connect(lp); lp.connect(g);
    // supersonic exhaust crackle
    const crackle = noise(); crackle.playbackRate.value = 3.1;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2600; bp.Q.value = 0.6;
    const cg = ctx.createGain(); cg.gain.value = 0.3;
    // random amplitude flutter on the crackle
    const lfo = ctx.createOscillator(), lfoG = ctx.createGain(); lfo.type = 'square'; lfo.frequency.value = 17 + Math.random() * 6; lfoG.gain.value = 0.18;
    lfo.connect(lfoG); lfoG.connect(cg.gain);
    crackle.connect(bp); bp.connect(cg); cg.connect(g);
    // chest-thumping low end
    const sub = noise(); sub.playbackRate.value = 0.5;
    const sf = ctx.createBiquadFilter(); sf.type = 'lowpass'; sf.frequency.value = 110;
    const sg = ctx.createGain(); sg.gain.value = 1.3;
    sub.connect(sf); sf.connect(sg); sg.connect(g);

    const t0 = ctx.currentTime + soundDelay(distTo(x, y, z));
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(1.4, t0 + 0.35);
    n.start(t0); crackle.start(t0, 1); sub.start(t0, 2); lfo.start(t0);
    if (buffers.launch) { const s = ctx.createBufferSource(); s.buffer = buffers.launch; const gg = ctx.createGain(); gg.gain.value = 1.3; s.connect(gg); gg.connect(bus); s.start(t0, LAUNCH_AT); }
    if (buffers.fire) { const s = ctx.createBufferSource(); s.buffer = buffers.fire; const gg = ctx.createGain(); gg.gain.value = 0.9; s.connect(gg); gg.connect(bus); s.start(t0 + 0.05, FIRE_AT); }
    let stopped = false;
    return {
        update(pos) { setPannerPos(p, pos); },
        stop() {
            if (stopped) return; stopped = true;
            const t = ctx.currentTime;
            // motor tail-off: the roar drops in pitch and dies over half a second
            lp.frequency.setTargetAtTime(300, t, 0.2);
            g.gain.setTargetAtTime(0.0001, t, 0.25);
            n.stop(t + 2.5); crackle.stop(t + 2.5); sub.stop(t + 2.5); lfo.stop(t + 2.5);
        },
    };
}

// ---------------------------------------------------------------- incoming warhead
// Hypersonic tearing roar while the RV is heating up in the atmosphere.
export function startIncoming(x, y, z) {
    if (!ctx) return null;
    const p = panner(x, y, z, 90);
    const out = ctx.createGain(); out.gain.value = 0.0001; out.connect(p);
    send(out, 0.18);
    const n = noise(); n.playbackRate.value = 1.4;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 380; bp.Q.value = 0.8;
    n.connect(bp); bp.connect(out);
    const tear = noise(true); const hp = ctx.createBiquadFilter(); hp.type = 'bandpass'; hp.frequency.value = 2400; hp.Q.value = 0.9;
    const tg = ctx.createGain(); tg.gain.value = 0.25;
    const am = ctx.createOscillator(), amG = ctx.createGain(); am.type = 'sawtooth'; am.frequency.value = 9; amG.gain.value = 0.2;
    am.connect(amG); amG.connect(tg.gain);
    tear.connect(hp); hp.connect(tg); tg.connect(out);
    const t0 = ctx.currentTime;
    n.start(t0, Math.random() * 2); tear.start(t0, Math.random() * 2); am.start(t0);
    let stopped = false;
    return {
        update(pos, heat) {
            if (stopped) return;
            const t = ctx.currentTime, h = Math.min(1.5, heat);
            setPannerPos(p, pos);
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
        },
    };
}

// The sampled whistle (first part of the explosion file), trimmed so it ends on impact.
export function playIncomingWhistle(x, y, z, timeToImpact) {
    if (!ctx || !buffers.explosion) return;
    const len = EXPL_BOOM_AT - EXPL_WHISTLE_AT;
    const d = Math.min(len, Math.max(0.2, timeToImpact));
    const p = panner(x, y, z, 120);
    const g = ctx.createGain(); g.gain.value = 1.0; g.connect(p);
    const s = ctx.createBufferSource(); s.buffer = buffers.explosion; s.connect(g);
    // same propagation delay as the boom, so whistle and boom join seamlessly
    const lag = soundDelay(distTo(x, y, z));
    const t0 = ctx.currentTime + lag;
    s.start(t0, EXPL_BOOM_AT - d, d);
    // on impact: cut exactly when the boom (same lag) arrives
    return { update(pos) { setPannerPos(p, pos); }, stop() { try { s.stop(ctx.currentTime + lag); } catch (e) { /* already ended */ } } };
}

// N-wave of a supersonic body passing: the classic double "ba-boom".
export function playSonicBoom(x, y, z) {
    if (!ctx) return;
    const t0 = ctx.currentTime + soundDelay(distTo(x, y, z));
    const p = panner(x, y, z, 160);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2600; lp.connect(p);
    send(lp, 0.5);
    for (const [dt, a] of [[0, 1.0], [0.11, 0.8]]) {
        const s = noise(true, false), g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t0 + dt); g.gain.exponentialRampToValueAtTime(a, t0 + dt + 0.002);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + dt + 0.14);
        s.connect(g); g.connect(lp); s.start(t0 + dt, Math.random() * 2); s.stop(t0 + dt + 0.18);
        const o = ctx.createOscillator(), og = ctx.createGain(); o.frequency.value = 52;
        og.gain.setValueAtTime(0.0001, t0 + dt); og.gain.exponentialRampToValueAtTime(0.6 * a, t0 + dt + 0.01); og.gain.exponentialRampToValueAtTime(0.001, t0 + dt + 0.35);
        o.connect(og); og.connect(lp); o.start(t0 + dt); o.stop(t0 + dt + 0.4);
    }
}

export function playSeparation(x, y, z) {
    if (!ctx) return;
    const t0 = ctx.currentTime + soundDelay(distTo(x, y, z));
    const p = panner(x, y, z, 40);
    send(p, 0.3);
    // pyrotechnic bolts: sharp double pop
    for (const dt of [0, 0.045]) {
        const n = noise(true, false), f = ctx.createBiquadFilter(), g = ctx.createGain();
        f.type = 'bandpass'; f.frequency.value = 1600; f.Q.value = 0.7;
        g.gain.setValueAtTime(0.0001, t0 + dt); g.gain.exponentialRampToValueAtTime(0.7, t0 + dt + 0.002); g.gain.exponentialRampToValueAtTime(0.001, t0 + dt + 0.25);
        n.connect(f); f.connect(g); g.connect(p); n.start(t0 + dt, Math.random()); n.stop(t0 + dt + 0.3);
    }
}

// ---------------------------------------------------------------- UI / mechanics
export function playUIClick(freq = 1400) {
    if (!ctx) return;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'triangle'; o.frequency.value = freq;
    g.gain.setValueAtTime(0.06, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.06);
    o.connect(g); g.connect(master); o.start(); o.stop(ctx.currentTime + 0.07);
}

// Fire order acknowledged: three rising radio tones
export function playFireOrder() {
    if (!ctx) return;
    const t = ctx.currentTime;
    [880, 1175, 1568].forEach((f, i) => {
        const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'square'; o.frequency.value = f;
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3000;
        const ts = t + i * 0.12;
        g.gain.setValueAtTime(0.0001, ts); g.gain.exponentialRampToValueAtTime(0.05, ts + 0.01); g.gain.exponentialRampToValueAtTime(0.0005, ts + 0.1);
        o.connect(lp); lp.connect(g); g.connect(master); o.start(ts); o.stop(ts + 0.12);
    });
}

// Short countdown pip from the launcher (last seconds before ignition)
export function playCountdownPip(x, y, z, final = false) {
    if (!ctx) return;
    const t0 = ctx.currentTime + soundDelay(distTo(x, y, z));
    const p = panner(x, y, z, 25);
    const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine'; o.frequency.value = final ? 1320 : 990;
    const dur = final ? 0.45 : 0.12;
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.35, t0 + 0.01); g.gain.setValueAtTime(0.35, t0 + dur - 0.03); g.gain.exponentialRampToValueAtTime(0.0005, t0 + dur);
    o.connect(g); g.connect(p); o.start(t0); o.stop(t0 + dur + 0.02);
}

export function playHydraulic(x, y, z, dur) {
    if (!ctx) return;
    const t0 = ctx.currentTime + soundDelay(distTo(x, y, z));
    const p = panner(x, y, z, 12);
    const n = noise(); n.playbackRate.value = 1.6;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 320; f.Q.value = 3;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.35, t0 + 0.3); g.gain.setValueAtTime(0.35, t0 + dur - 0.3); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    n.connect(f); f.connect(g); g.connect(p); n.start(t0); n.stop(t0 + dur + 0.1);
}

// ---------------------------------------------------------------- ambience
function startAmbient() {
    // gusting wind
    const w = noise(); w.playbackRate.value = 0.6;
    const wf = ctx.createBiquadFilter(); wf.type = 'lowpass'; wf.frequency.value = 420;
    const wg = ctx.createGain(); wg.gain.value = 0.035;
    const gust = ctx.createOscillator(), gustG = ctx.createGain(); gust.frequency.value = 0.08; gustG.gain.value = 0.025;
    gust.connect(gustG); gustG.connect(wg.gain);
    w.connect(wf); wf.connect(wg); wg.connect(master);
    // crickets: a 4.4 kHz tone chopped into chirps
    const c = ctx.createOscillator(); c.frequency.value = 4400;
    const cg = ctx.createGain(); cg.gain.value = 0;
    const chop = ctx.createOscillator(), chopG = ctx.createGain(); chop.type = 'square'; chop.frequency.value = 30; chopG.gain.value = 0.5;
    const chirpG = ctx.createGain(); chirpG.gain.value = 0.5;
    chop.connect(chopG); chopG.connect(chirpG.gain);
    const level = ctx.createGain(); level.gain.value = 0;
    c.connect(chirpG); chirpG.connect(cg); cg.connect(level); level.connect(master);
    const phrase = ctx.createOscillator(), phraseG = ctx.createGain(); phrase.type = 'square'; phrase.frequency.value = 1.6; phraseG.gain.value = 0.5;
    phrase.connect(phraseG); phraseG.connect(cg.gain); cg.gain.value = 0.5;
    const t = ctx.currentTime;
    w.start(t); gust.start(t); c.start(t); chop.start(t); phrase.start(t);
    ambient = { wind: wg, crickets: level };
}

// nightness 0..1, quiet 0..1 (ducks the ambience under loud events)
export function setAmbient(nightness, quiet = 0) {
    if (!ambient) return;
    const t = ctx.currentTime;
    ambient.crickets.gain.setTargetAtTime(0.006 * nightness * (1 - quiet), t, 0.8);
    ambient.wind.gain.setTargetAtTime(0.03 + 0.015 * (1 - nightness), t, 1.5);
}
