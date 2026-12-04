import * as THREE from 'three';
import { CFG, gnd, clamp, lerp, rand, smoothstep, soundDelay } from './game/config.js';
import { Q, isTouch, AdaptiveResolution, setQuality, QUALITY_NAMES } from './engine/quality.js';
import { loadAssets, TEX } from './engine/assets.js';
import { SkySystem } from './engine/sky.js';
import { Terrain } from './engine/terrain.js';
import { Post } from './engine/post.js';
import { LightPool } from './engine/lightPool.js';
import { initAudio, updateListener, playExplosion, playUIClick, startEngine, playSeparation, playHydraulic, setMuted, startIncoming, playIncomingWhistle, playSonicBoom, playFireOrder, playCountdownPip, setAmbient, setAudioLayout, audioLayouts, getAudioLayout, getSPL, maxOutputChannels } from './engine/audio.js';
import { initParticles, updateParticles, FX } from './game/particles.js';
import { MissileManager } from './game/missile.js';
import { Battery, scatterTargets } from './game/launcher.js';
import { Debris } from './game/debris.js';
import { Targets } from './game/targets.js';
import { Explosions } from './game/explosions.js';
import { CameraRig } from './ui/controls.js';
import { TacticalMap } from './ui/tacticalMap.js';

const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------- renderer
const canvas = $('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, Q.dprMax));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = Q.shadows;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.3, 14000);
camera.position.set(-30, 8, 70);

let W = null; // world, created after assets load
const state = {
    time: 0.915, timeTarget: null, target: null, targetName: null, count: 3, fired: 0, muted: false,
    lastImpact: null, elapsed: 0, track: null, envT: -1,
};

// time-of-day presets (computed from the sun model so DUSK/DAWN really are twilight)
function sunY(t) { const a = (t - 0.25) * Math.PI * 2; const v = new THREE.Vector3(Math.cos(a) * 0.62, Math.sin(a) * 0.92, 0.42).normalize(); return v.y; }
function solve(lo, hi, y) { for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; ((sunY(m) - y) * (sunY(hi) - sunY(lo)) > 0) ? hi = m : lo = m; } return (lo + hi) / 2; }
const TOD = [
    { name: 'MALAM', t: 0.915 },
    { name: 'FAJAR', t: solve(0.18, 0.3, -0.035) },
    { name: 'SIANG', t: 0.5 },
    { name: 'SENJA', t: solve(0.7, 0.82, -0.035) },
];
let todIdx = 0;

// ---------------------------------------------------------------- boot
const bar = $('boot-bar'), bootStatus = $('boot-status'), bootBtn = $('boot-btn');
loadAssets(renderer, (p, f) => { bar.style.width = `${Math.round(p * 85)}%`; bootStatus.textContent = `MEMUAT ${f.toUpperCase()}`; })
    .then(async () => {
        bootStatus.textContent = 'MENYIAPKAN MEDAN & SISTEM…';
        await new Promise(r => setTimeout(r, 30));
        buildWorld();
        bar.style.width = '100%';
        // warm up: compile shaders before the user starts
        renderer.compile(scene, camera);
        bootStatus.textContent = `SIAP · GRAFIS ${Q.name.toUpperCase()}`;
        bootBtn.disabled = false;
        requestAnimationFrame(loop);
    });

bootBtn.addEventListener('click', () => {
    initAudio();
    $('audLbl').textContent = getAudioLayout();
    $('boot').classList.add('gone');
    $('hud').hidden = false;
    toast(isTouch ? 'KETUK PETA UNTUK MEMILIH SASARAN' : 'KLIK PETA UNTUK MEMILIH SASARAN');
    W.map.resize();
});

// ---------------------------------------------------------------- world
function buildWorld() {
    const sky = new SkySystem(scene, renderer, Q);
    const terrain = new Terrain(scene, Q);
    const lights = new LightPool(scene, Q.lights);
    initParticles(scene, Q, TEX);
    const debris = new Debris(scene, Q, {
        rock: new THREE.MeshStandardMaterial({ map: TEX.groundDiff, color: 0x8f7f6c, roughness: 0.95 }),
        concrete: new THREE.MeshStandardMaterial({ color: 0xb4ada0, roughness: 0.9, map: TEX.groundDiff }),
        metal: new THREE.MeshStandardMaterial({ color: 0x8a8c86, roughness: 0.5, metalness: 0.7 }),
    });
    const explosions = new Explosions(scene, { lights, terrain, debris, sky, onShock, onFlash });
    const targets = new Targets(scene, Q, debris, terrain, {
        addFire: (p, r, d, k) => explosions.addFire(p, r, d, k),
        secondary: (p, delay, S, kind) => explosions.secondary(p, delay, S, kind),
    });
    explosions.ctx.targets = targets;
    const battery = new Battery(scene, { shadows: Q.shadows });
    const missiles = new MissileManager(scene, lights);
    battery.onLaunch = (tel, model, target) => {
        const base = new THREE.Vector3(); model.root.getWorldPosition(base);
        const m = missiles.launch(model, null, target, base);
        m.engine = startEngine(base.x, base.y, base.z);
        playCountdownPip(base.x, base.y + 2, base.z, true);
        state.fired++;
        state.track = m;
        if (W.rig.mode !== 'FOLLOW' && W.rig.mode !== 'FPV' && state.fired === 1) { W.rig.setMode('FOLLOW'); syncCamLabel(); }
    };
    const rig = new CameraRig(camera, canvas);
    const post = new Post(renderer, scene, camera, Q);
    const adapt = new AdaptiveResolution(renderer, (dpr) => { post.setSize(window.innerWidth, window.innerHeight, dpr); });
    const map = new TacticalMap($('map-canvas'), pickTarget);
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    const envSky = new THREE.Mesh(sky.sky.geometry, sky.sky.material); envSky.scale.setScalar(9000); envScene.add(envSky);
    const batteryCenter = new THREE.Vector3(-3, gnd(0, 40) + 1, 40);
    W = { sky, terrain, lights, debris, explosions, targets, battery, missiles, rig, post, adapt, map, pmrem, envScene, envRT: null, batteryCenter };
    post.setSize(window.innerWidth, window.innerHeight, renderer.getPixelRatio());
    bindUI();
    $('qLbl').textContent = Q.name.toUpperCase();
    updateHUD(true);
}

// ---------------------------------------------------------------- events from simulation
function onFlash(p, S) {
    const d = camera.position.distanceTo(p);
    W.sky.flash += S * 60 / (d + 120);
    // only flash the screen if the burst is on screen
    const v = p.clone().project(camera);
    if (v.z < 1 && Math.abs(v.x) < 1.2 && Math.abs(v.y) < 1.2) {
        const k = state.noFlash ? 0 : clamp(S * 50 / (d + 60), 0, 0.4) * (0.4 + 0.6 * W.sky.nightness);
        const f = $('flash'); f.style.transition = 'none'; f.style.opacity = k;
        requestAnimationFrame(() => { f.style.transition = 'opacity .5s ease-out'; f.style.opacity = 0; });
    }
}
const shockQueue = [];
function onShock(p, S, loud = 1) {
    const k = typeof loud === 'number' ? loud : (loud ? 1.5 : 1);
    const d = camera.position.distanceTo(p);
    shockQueue.push({ t: state.elapsed + soundDelay(d), amp: S * k * 90 / (d + 40) });
    playExplosion(p.x, p.y, p.z, S * k);
}

const hooks = {
    hitTest: (a, b, base) => W.targets.hitTest(a, b, base),
    onImpact: (p, m, hit) => {
        if (m.engine) { m.engine.stop(); m.engine = null; }
        if (m.incoming) { m.incoming.stop(true); m.incoming = null; }
        if (m.whistle) { m.whistle.stop(); m.whistle = null; }
        const inside = hit && hit.structure && (hit.structure.type === 'building' || hit.structure.type === 'hangar');
        W.explosions.detonate(p, 1.0, { direct: hit, W: 450, kind: inside ? 'structure' : 'ground' });
        state.lastImpact = { p: p.clone(), t: state.elapsed };
    },
    onBoosterImpact: (p) => W.explosions.detonate(p, 0.35, { W: 15, kind: 'booster' }),
    onSeparation: (p) => {
        playSeparation(p.x, p.y, p.z);
        // pyrotechnic bolts: a brief pop of light marks the staging event in the dark
        W.lights.flash(p.x, p.y, p.z, 0xffe2b8, 8000, 140, 0.3, 'flash');
    },
    onLiftoff: (m) => {
        W.lights.flash(m.pos.x, m.pos.y + 1, m.pos.z, 0xffc890, 7e4, 260, 1.1, 'fire');
        const d = camera.position.distanceTo(m.pos);
        shockQueue.push({ t: state.elapsed + soundDelay(d), amp: 25 / (d + 30) });
    },
};

// ---------------------------------------------------------------- UI
function toast(msg, warn = false) {
    const t = $('toast'); t.textContent = msg; t.classList.toggle('warn', warn); t.classList.add('show');
    clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 2600);
}
function syncCamLabel() { $('camLbl').textContent = ({ FREE: 'BEBAS', FOLLOW: 'IKUTI', FPV: 'FPV', TEL: 'PELUNCUR', TARGET: 'SASARAN' })[W.rig.mode]; }

function pickTarget(x, z) {
    playUIClick(1800);
    const s = W.targets.nearest(x, z, 70);
    if (s) { x = s.center.x; z = s.center.z; state.targetName = `${s.compound.name} · ${({ building: 'GEDUNG', hangar: 'HANGAR', tank: 'TANGKI BBM', radar: 'RADAR', vehicle: 'KENDARAAN' })[s.type]}`; }
    else state.targetName = `GRID ${Math.round(x * CFG.DISPLAY_SCALE / 1000)} / ${Math.round(-z * CFG.DISPLAY_SCALE / 1000)}`;
    const R = Math.hypot(x - W.batteryCenter.x, z - W.batteryCenter.z);
    if (R < 140) { toast('SASARAN TERLALU DEKAT DENGAN BATERAI', true); return; }
    state.target = new THREE.Vector3(x, gnd(x, z), z);
    $('tgtLbl').textContent = `${state.targetName} · ${(R * CFG.DISPLAY_SCALE / 1000).toFixed(0)} km`;
    $('btn-fire').disabled = false;
    toast('SASARAN TERKUNCI');
    if (isTouch && $('map-panel').classList.contains('open')) setTimeout(() => $('map-panel').classList.remove('open'), 350);
}

function fire() {
    if (!state.target) { toast('PILIH SASARAN DI PETA', true); return; }
    playUIClick(600); playFireOrder();
    const tg = scatterTargets(state.target, state.count);
    W.battery.fire(tg);
    for (const tel of W.battery.tels) if (tel.state === 'TRAVEL') playHydraulic(tel.worldPos.x, tel.worldPos.y + 2, tel.worldPos.z, 8);
    toast(`PERINTAH TEMBAK · ${state.count} RUDAL`);
}

function setTime(i) {
    todIdx = i; state.timeTarget = TOD[i].t;
    $('todLbl').textContent = TOD[i].name;
}

function bindUI() {
    $('btn-fire').addEventListener('click', fire);
    const setCount = (n) => { state.count = clamp(n, 1, CFG.MAX_SALVO); $('countLbl').textContent = state.count; playUIClick(); };
    $('btn-minus').addEventListener('click', () => setCount(state.count - 1));
    $('btn-plus').addEventListener('click', () => setCount(state.count + 1));
    $('btn-cam').addEventListener('click', () => { W.rig.cycle(); syncCamLabel(); playUIClick(); });
    $('btn-time').addEventListener('click', () => { setTime((todIdx + 1) % TOD.length); playUIClick(); });
    $('btn-q').addEventListener('click', () => { const i = QUALITY_NAMES.indexOf(Q.name); setQuality(QUALITY_NAMES[(i + 1) % QUALITY_NAMES.length]); });
    $('btn-aud').addEventListener('click', () => {
        const list = audioLayouts(), cur = getAudioLayout();
        const next = list[(list.indexOf(cur) + 1) % list.length];
        setAudioLayout(next); $('audLbl').textContent = next; playUIClick();
        const hint = { BINAURAL: 'AUDIO BINAURAL · GUNAKAN HEADPHONE (HRTF + KETINGGIAN)', STEREO: 'AUDIO STEREO · SPEAKER', '5.1': 'AUDIO 5.1 · SPEAKER SURROUND', '7.1': 'AUDIO 7.1 · SPEAKER SURROUND' }[next];
        toast(list.length <= 2 ? `${hint} · PERANGKAT INI ${maxOutputChannels()} KANAL` : hint);
    });
    $('btn-snd').addEventListener('click', () => { state.muted = !state.muted; setMuted(state.muted); $('btn-snd').classList.toggle('off', state.muted); });
    // keep the tactical map canvas sized to its box whenever the panel opens/closes or rotates
    if (window.ResizeObserver) new ResizeObserver(() => W.map.resize()).observe($('map-wrap'));
    $('btn-map').addEventListener('click', () => { $('map-panel').classList.toggle('open'); playUIClick(); requestAnimationFrame(() => W.map.resize()); });
    $('tgt-info').addEventListener('click', () => { if (isTouch) { $('map-panel').classList.add('open'); requestAnimationFrame(() => W.map.resize()); } });
    window.addEventListener('keydown', (e) => {
        if (e.repeat) return;
        if (e.code === 'KeyF' || e.code === 'Space') fire();
        if (e.code === 'KeyC') { W.rig.cycle(); syncCamLabel(); }
        if (e.code === 'KeyT') setTime((todIdx + 1) % TOD.length);
        if (e.code === 'KeyM') $('map-panel').classList.toggle('open');
        if (e.code === 'Digit1') { W.rig.setMode('FREE'); syncCamLabel(); }
        if (e.code === 'Digit2') { W.rig.setMode('FOLLOW'); syncCamLabel(); }
        if (e.code === 'Digit3') { W.rig.setMode('TEL'); syncCamLabel(); }
        if (e.code === 'Digit4') { W.rig.setMode('TARGET'); syncCamLabel(); }
        if (e.code === 'Digit5' || e.code === 'KeyV') { W.rig.setMode(W.rig.mode === 'FPV' && e.code === 'KeyV' ? 'FOLLOW' : 'FPV'); syncCamLabel(); }
    });
    setTime(0);
    syncCamLabel();
}

let hudT = 0;
function updateHUD(force) {
    const h = state.time * 24, hh = Math.floor(h), mm = Math.floor((h - hh) * 60);
    $('timeLbl').textContent = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    $('battery').innerHTML = W.battery.tels.map(t => {
        const cls = t.state === 'READY' || t.state === 'READY_LOW' || t.state === 'TRAVEL' ? 'ready' : 'busy';
        return `<div class="row"><span class="k">${t.name}</span><span class="${cls}">${t.statusText}${t.queue.length ? ' · ' + t.queue.length : ''}</span></div>`;
    }).join('');
    const st = W.targets.stats; $('killLbl').textContent = `${st.destroyed}/${st.total}`;
    const spl = getSPL();
    const sl = $('splLbl'); sl.textContent = spl > 30 ? `${spl.toFixed(0)} dB` : '— dB';
    sl.classList.toggle('warn', spl >= 120);
    const m = state.track && state.track.alive ? state.track : null;
    const tele = $('telemetry');
    if (m) {
        tele.hidden = false;
        const names = { IGNITION: 'PENGAPIAN', BOOST: 'FASE DORONG', COAST: 'MELUNCUR', RV: 'PEMISAHAN · RV', REENTRY: 'RE-ENTRY', TERMINAL: 'FASE TERMINAL' };
        const maxQ = m.phase === 'BOOST' && m.maxQAt > 0 && m.q < m.maxQ * 0.97 && m.age - m.maxQAt < 2.5;
        $('tPhase').textContent = maxQ ? 'MAX-Q · ' + (names[m.phase] || m.phase) : (names[m.phase] || m.phase);
        $('tId').textContent = `#${m.id}`;
        const agl = m.pos.y - gnd(m.pos.x, m.pos.z);
        $('tAlt').textContent = (agl * CFG.DISPLAY_SCALE / 1000).toFixed(1);
        $('tSpd').textContent = m.mach.toFixed(1);
        $('tQ').textContent = m.q.toFixed(0);
        $('tG').textContent = m.gLoad.toFixed(1);
        $('tAoa').textContent = `g · ${(m.aoa * 57.3).toFixed(1)}°`;
        $('tMass').textContent = `MASSA ${(m.mass / 1000).toFixed(2)} t`;
        $('tThr').textContent = m.thrustN > 0 ? `DORONG ${(m.thrustN / 1000).toFixed(0)} kN` : (m.phase === 'COAST' ? 'MESIN PADAM' : 'BALISTIK');
        $('tRng').textContent = (Math.hypot(m.target.x - m.pos.x, m.target.z - m.pos.z) * CFG.DISPLAY_SCALE / 1000).toFixed(0);
        $('tTof').textContent = m.age.toFixed(1);
        $('tHeat').style.width = `${clamp(m.heat / 1.6, 0, 1) * 100}%`;
    } else tele.hidden = true;
    updateFpvOverlay();
}

function updateFpvOverlay() {
    const f = W.rig.fpv, el = $('fpv');
    document.body.classList.toggle('fpv-on', f.active);
    el.hidden = !f.active;
    if (!f.active) return;
    const m = f.missile && f.missile.alive ? f.missile : null;
    $('fpvLost').hidden = !(f.lost > 0);
    const kind = { BODY: 'KAMERA BADAN · BELAKANG', NOSE: 'KAMERA HIDUNG · RV', PAD: 'KAMERA ONBOARD · SIAGA DI PELUNCUR' }[f.kind] || 'KAMERA ONBOARD';
    $('fpvTitle').textContent = m ? `${kind} · RUDAL #${m.id}` : kind;
    if (m) {
        const agl = m.pos.y - gnd(m.pos.x, m.pos.z);
        $('fpvT').textContent = `T+${m.age.toFixed(1)}`;
        $('fpvAlt').textContent = `${(agl * CFG.DISPLAY_SCALE / 1000).toFixed(2)} km`;
        $('fpvSpd').textContent = `M ${m.mach.toFixed(2)}`;
        $('fpvRng').textContent = `${(m.pos.distanceTo(m.target) * CFG.DISPLAY_SCALE / 1000).toFixed(1)} km`;
    } else { $('fpvT').textContent = 'T−'; $('fpvAlt').textContent = '—'; $('fpvSpd').textContent = '—'; $('fpvRng').textContent = '—'; }
    $('fpvRec').classList.toggle('blink', !!m);
}

// ---------------------------------------------------------------- loop
const timer = new THREE.Timer();
const env = { sunDir: new THREE.Vector3(), sunStrength: 1, skyCol: new THREE.Color(), gndCol: new THREE.Color(), moonDir: new THREE.Vector3(), moonCol: new THREE.Color() };

const _fx = { fpv: 0, lost: 0, heat: 0 };
function postFx() {
    const f = W.rig.fpv;
    // onboard body camera stares into the plume and the lit ground cloud at liftoff: stop the
    // exposure down there (a real camera's auto-exposure does the same) and open up with altitude
    let ek = 1;
    if (f.active && f.kind === 'BODY' && f.missile && f.missile.alive) {
        const agl = f.missile.pos.y - gnd(f.missile.pos.x, f.missile.pos.z);
        ek = lerp(0.2, 1, smoothstep(10, 500, agl));
    }
    if (W.sky.exposure) renderer.toneMappingExposure = W.sky.exposure * ek;
    _fx.fpv = f.active ? 1 : 0; _fx.lost = f.active ? f.lost : 0; _fx.heat = f.active ? f.heat : 0;
    return _fx;
}

function loop() {
    requestAnimationFrame(loop);
    const rawDt = timer.update().getDelta();
    if (state.paused) return;
    simulate(Math.min(rawDt, 1 / 20));
    W.post.render(Math.min(rawDt, 1 / 20), state.elapsed, clamp(W.rig.shake, 0, 1), W.sky.nightness, postFx());
    W.adapt.update(rawDt * 1000);
}

function simulate(dt) {
    state.elapsed += dt;
    const t = state.elapsed;

    // time of day: ease toward the selected preset
    if (state.timeTarget !== null) {
        let d = state.timeTarget - state.time; if (d > 0.5) d -= 1; if (d < -0.5) d += 1;
        if (Math.abs(d) < 0.0005) { state.time = state.timeTarget; state.timeTarget = null; }
        else state.time = (state.time + d * Math.min(1, dt * 1.6) + 1) % 1;
    }
    W.sky.update(state.time, camera.position, dt, t);
    const night = W.sky.nightness;

    // environment map from the sky (re-baked when time changes noticeably)
    if (Math.abs(state.time - state.envT) > 0.01) {
        state.envT = state.time;
        if (W.envRT) W.envRT.dispose();
        W.envRT = W.pmrem.fromScene(W.envScene, 0, 1, 20000);
        scene.environment = W.envRT.texture;
        scene.environmentIntensity = lerp(0.03, 0.16, W.sky.dayness) + W.sky.twilight * 0.03;
    }

    // simulation
    const track = state.track && state.track.alive ? state.track : W.missiles.flying[W.missiles.flying.length - 1] || null;
    if (track) state.track = track;
    W.battery.update(dt, t, night);
    // launcher countdown pips in the last three seconds of erection
    for (const tel of W.battery.tels) {
        if (tel.state === 'ERECT') {
            const k = Math.ceil(6 - tel.t);
            if (k >= 1 && k <= 3 && tel._pipK !== k) { tel._pipK = k; playCountdownPip(tel.worldPos.x, tel.worldPos.y + 2, tel.worldPos.z); }
        } else tel._pipK = null;
    }
    // incoming warhead audio: hypersonic roar while heating, sampled whistle timed to end on
    // impact, double sonic crack as it enters the terminal dive
    for (const m of W.missiles.list) {
        if (!m.alive) continue;
        const re = m.phase === 'REENTRY' || m.phase === 'TERMINAL';
        if (re && !m.incoming && m.heat > 0.05) m.incoming = startIncoming(m.pos.x, m.pos.y, m.pos.z);
        if (m.incoming) m.incoming.update(m.pos, m.heat);
        if (m.phase === 'TERMINAL') {
            if (!m.boomed) { m.boomed = true; playSonicBoom(m.pos.x, m.pos.y, m.pos.z); }
            const agl = m.pos.y - gnd(m.pos.x, m.pos.z);
            const tti = agl / Math.max(30, -m.vel.y);
            if (!m.whistle && tti < 1.15) m.whistle = playIncomingWhistle(m.pos.x, m.pos.y, m.pos.z, tti);
            if (m.whistle) m.whistle.update(m.pos);
        }
    }
    setAmbient(W.sky.nightness, clamp(W.rig.shake, 0, 1));
    W.missiles.update(dt, t, hooks);
    for (const m of W.missiles.list) if (m.engine) { if (m.alive && m.phase !== 'COAST' && m.thrusting) m.engine.update(m.pos); else { m.engine.stop(); m.engine = null; } }
    W.explosions.update(dt, t);
    W.debris.update(dt);
    W.targets.update(dt, t, night);
    W.terrain.update(dt, t);
    W.lights.update(dt);

    // shocks arriving at the camera
    let shock = 0;
    for (let i = shockQueue.length - 1; i >= 0; i--) {
        if (state.elapsed >= shockQueue[i].t) { W.rig.addShake(shockQueue[i].amp); shockQueue.splice(i, 1); }
    }
    shock = clamp(W.rig.shake, 0, 1);

    const padTel = W.battery.tels.find(x => x.missile);
    for (const m of W.missiles.list) m.camRide = W.rig.fpv.active && W.rig.fpv.missile === m && W.rig.fpv.kind === 'BODY';
    W.rig.update(dt, t, {
        batteryCenter: W.batteryCenter, target: state.target, lastImpact: state.lastImpact,
        trackMissile: state.track && state.track.alive ? state.track : null,
        missiles: W.missiles.list, padMissile: padTel ? padTel.missile : null,
    });
    updateListener(camera);

    env.sunDir.copy(W.sky.sunDir);
    env.sunStrength = clamp(W.sky.sunDir.y * 4 + 0.6, 0, 1.6);
    env.skyCol.copy(W.sky.hemi.color).multiplyScalar(W.sky.hemi.intensity * 0.55 + 0.012);
    env.gndCol.copy(W.sky.hemi.groundColor).multiplyScalar(W.sky.hemi.intensity * 0.55 + 0.01);
    env.moonDir.copy(W.sky.moonDir);
    env.moonCol.setRGB(0.55, 0.62, 0.8).multiplyScalar(0.22 * W.sky.nightness * clamp(W.sky.moonDir.y * 5, 0, 1));
    updateParticles(dt, t, camera, env, W.lights);

    hudT -= dt;
    if (hudT <= 0 && !$('hud').hidden) {
        hudT = 0.1; updateHUD();
        W.map.draw(0.1, {
            battery: W.batteryCenter, compounds: W.targets.compounds, missiles: W.missiles.flying, impacts: W.explosions.mapMarks,
            target: state.target, tels: W.battery.tels.map(t => t.worldPos), cam: camera.position,
            camYaw: Math.atan2(-new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).x, -new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).z),
        });
    }

}

window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    if (W) { W.post.setSize(window.innerWidth, window.innerHeight, Math.min(W.adapt.dpr, renderer.getPixelRatio())); W.map.resize(); }
});
// expose for debugging / automated checks
window.__balistik = {
    get W() { return W; }, state, fire, pickTarget, setTime,
    audio: { getSPL, setAudioLayout, audioLayouts, getAudioLayout, maxOutputChannels },
    // advance the simulation deterministically (used for automated visual checks)
    step(seconds, dt = 1 / 30) { for (let i = 0; i < seconds / dt; i++) simulate(dt); W.post.render(dt, state.elapsed, 0, W.sky.nightness, postFx()); },
    sim(seconds, dt = 1 / 30) { for (let i = 0; i < seconds / dt - 1e-9; i++) simulate(dt); },
    render() { W.post.render(1 / 60, state.elapsed, 0, W.sky.nightness, postFx()); },
};
