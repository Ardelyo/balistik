import * as THREE from 'three';
import { CFG } from '../game/config.js';

// Positional Web Audio. Sound travels at CFG.SOUND_SPEED: distant impacts are
// seen first and heard later, as in real footage.

let ctx = null, master = null, comp = null;
const buffers = {};
const BASE = (import.meta.env.BASE_URL || '/') + 'assets/audio/';
let listenerPos = new THREE.Vector3();
let noiseBuf = null;

async function load(name, file) {
    try {
        const r = await fetch(BASE + file);
        buffers[name] = await ctx.decodeAudioData(await r.arrayBuffer());
    } catch (e) { console.warn('audio load failed', file, e); }
}

export function initAudio() {
    if (ctx) { ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 12; comp.ratio.value = 6;
    master = ctx.createGain(); master.gain.value = 0.9;
    master.connect(comp); comp.connect(ctx.destination);
    // brown noise for engine roar / rumble
    const len = ctx.sampleRate * 3;
    noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0); let last = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
    load('launch', 'launch.mp3'); load('explosion', 'explosion.mp3'); load('fire', 'firing.mp3');
    ctx.resume();
}

export function setMuted(m) { if (master) master.gain.value = m ? 0 : 0.9; }

function panner(x, y, z, ref = 30) {
    const p = ctx.createPanner();
    p.panningModel = 'HRTF'; p.distanceModel = 'inverse';
    p.refDistance = ref; p.maxDistance = 10000; p.rolloffFactor = 0.9;
    if (p.positionX) { p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z; } else p.setPosition(x, y, z);
    p.connect(master);
    return p;
}

function delayFor(x, y, z) {
    return Math.hypot(x - listenerPos.x, y - listenerPos.y, z - listenerPos.z) / CFG.SOUND_SPEED;
}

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

export function playExplosion(x, y, z, scale = 1) {
    if (!ctx) return;
    const delay = delayFor(x, y, z);
    const t0 = ctx.currentTime + delay;
    const dist = delay * CFG.SOUND_SPEED;
    const p = panner(x, y, z, 60 * scale);
    // air absorbs high frequencies with distance
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = Math.max(500, 16000 / (1 + dist / 250)); lp.connect(p);
    if (buffers.explosion) {
        const s = ctx.createBufferSource(); s.buffer = buffers.explosion; s.playbackRate.value = 0.85 + Math.random() * 0.2 - (scale > 1.5 ? 0.15 : 0);
        const g = ctx.createGain(); g.gain.value = Math.min(1.6, 0.9 * scale);
        s.connect(g); g.connect(lp); s.start(t0);
    }
    // sub-bass thump + long rumble
    const o = ctx.createOscillator(), og = ctx.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(70, t0); o.frequency.exponentialRampToValueAtTime(22, t0 + 0.9);
    og.gain.setValueAtTime(0.0001, t0); og.gain.exponentialRampToValueAtTime(0.9 * Math.min(1.5, scale), t0 + 0.02); og.gain.exponentialRampToValueAtTime(0.001, t0 + 1.4);
    o.connect(og); og.connect(lp); o.start(t0); o.stop(t0 + 1.5);
    const n = ctx.createBufferSource(); n.buffer = noiseBuf; n.loop = true;
    const nf = ctx.createBiquadFilter(); nf.type = 'lowpass'; nf.frequency.value = 180;
    const ng = ctx.createGain(); ng.gain.setValueAtTime(0.0001, t0); ng.gain.exponentialRampToValueAtTime(0.7 * scale, t0 + 0.05); ng.gain.exponentialRampToValueAtTime(0.001, t0 + 4 + scale * 2);
    n.connect(nf); nf.connect(ng); ng.connect(lp); n.start(t0); n.stop(t0 + 6.5 + scale * 2);
    return delay;
}

// Continuous rocket-motor roar that follows the missile
export function startEngine(x, y, z) {
    if (!ctx) return null;
    const p = panner(x, y, z, 45);
    const n = ctx.createBufferSource(); n.buffer = noiseBuf; n.loop = true; n.playbackRate.value = 0.9 + Math.random() * 0.2;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
    const g = ctx.createGain(); g.gain.value = 0.0001;
    const crackle = ctx.createBufferSource(); crackle.buffer = noiseBuf; crackle.loop = true; crackle.playbackRate.value = 3.1;
    const hp = ctx.createBiquadFilter(); hp.type = 'bandpass'; hp.frequency.value = 2400; hp.Q.value = 0.6;
    const cg = ctx.createGain(); cg.gain.value = 0.25;
    n.connect(lp); lp.connect(g); crackle.connect(hp); hp.connect(cg); cg.connect(g); g.connect(p);
    const t0 = ctx.currentTime + delayFor(x, y, z);
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(1.4, t0 + 0.4);
    n.start(t0); crackle.start(t0);
    if (buffers.launch) { const s = ctx.createBufferSource(); s.buffer = buffers.launch; const sg = ctx.createGain(); sg.gain.value = 1.3; s.connect(sg); sg.connect(p); s.start(t0); }
    if (buffers.fire) { const s = ctx.createBufferSource(); s.buffer = buffers.fire; const sg = ctx.createGain(); sg.gain.value = 0.9; s.connect(sg); sg.connect(p); s.start(t0 + 0.1); }
    return {
        update(pos) {
            const t = ctx.currentTime;
            if (p.positionX) { p.positionX.setTargetAtTime(pos.x, t, 0.05); p.positionY.setTargetAtTime(pos.y, t, 0.05); p.positionZ.setTargetAtTime(pos.z, t, 0.05); }
            else p.setPosition(pos.x, pos.y, pos.z);
        },
        stop() {
            const t = ctx.currentTime + delayFor(p.positionX ? p.positionX.value : x, p.positionY ? p.positionY.value : y, p.positionZ ? p.positionZ.value : z);
            g.gain.setTargetAtTime(0.0001, t, 0.35);
            n.stop(t + 2.5); crackle.stop(t + 2.5);
        },
    };
}

export function playSeparation(x, y, z) {
    if (!ctx) return;
    const t0 = ctx.currentTime + delayFor(x, y, z);
    const p = panner(x, y, z, 40);
    const n = ctx.createBufferSource(); n.buffer = noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1400;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.6, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.35);
    n.connect(f); f.connect(g); g.connect(p); n.start(t0); n.stop(t0 + 0.4);
}

export function playUIClick(freq = 1400) {
    if (!ctx) return;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'triangle'; o.frequency.value = freq;
    g.gain.setValueAtTime(0.06, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.06);
    o.connect(g); g.connect(master); o.start(); o.stop(ctx.currentTime + 0.07);
}

export function playHydraulic(x, y, z, dur) {
    if (!ctx) return;
    const t0 = ctx.currentTime + delayFor(x, y, z);
    const p = panner(x, y, z, 12);
    const n = ctx.createBufferSource(); n.buffer = noiseBuf; n.loop = true; n.playbackRate.value = 1.6;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 320; f.Q.value = 3;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.35, t0 + 0.3); g.gain.setValueAtTime(0.35, t0 + dur - 0.3); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    n.connect(f); f.connect(g); g.connect(p); n.start(t0); n.stop(t0 + dur + 0.1);
}
