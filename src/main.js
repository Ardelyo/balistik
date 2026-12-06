import * as THREE from 'three';
import { CFG, gnd, clamp, lerp, rand, smoothstep, soundDelay, ENV, WEATHER_ORDER, setWeather, windAt } from './game/config.js';
import { Q, isTouch, AdaptiveResolution, setQuality, QUALITY_NAMES } from './engine/quality.js';
import { loadAssets, TEX } from './engine/assets.js';
import { SkySystem } from './engine/sky.js';
import { Terrain } from './engine/terrain.js';
import { Post } from './engine/post.js';
import { LightPool } from './engine/lightPool.js';
import { initAudio, updateListener, playExplosion, playUIClick, startEngine, playSeparation, playHydraulic, setMuted, startIncoming, playIncomingWhistle, playSonicBoom, startTurbojet, startBuzz, playFireOrder, playCountdownPip, setAmbient, playSiren, playThreatBeep, setAudioLayout, audioLayouts, getAudioLayout, getSPL, maxOutputChannels, setCineDuck, setCineScore, cineCue } from './engine/audio.js';
import { initParticles, updateParticles, FX } from './game/particles.js';
import { MissileManager } from './game/arsenal.js';
import { MISSILE_TYPES, TYPE_ORDER, DEFAULT_TYPE, missileType } from './game/missileTypes.js';
import { Rain } from './engine/rain.js';
import { Nukes, nukeHOB, nukeRings } from './game/nuclear.js';
import { Submunitions } from './game/submunitions.js';
import { Player, J as SKEL } from './game/player.js';
import { Civilians } from './game/civilians.js';
import { Newsroom } from './ui/newsroom.js';
import { Response } from './game/response.js';
import { WeaponPanel } from './ui/weaponPanel.js';
import { Battery, scatterTargets } from './game/launcher.js';
import { Debris } from './game/debris.js';
import { Targets } from './game/targets.js';
import { Explosions } from './game/explosions.js';
import { CameraRig } from './ui/controls.js';
import { DashCar } from './ui/dashcar.js';
import { TacticalMap } from './ui/tacticalMap.js';
import { WarRun, WAR, loadWarBest } from './game/war.js';
import { Props } from './game/props.js';
import { laserWeather } from './game/warplus.js';
import { MISSIONS, MissionRun, ObjectiveMarkers, loadProgress, isUnlocked, totalStars, fmtTime, objectiveLabel, TYPE_NAME } from './game/missions.js';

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
    mission: null, war: null, inGame: false, menuPaused: false, impacts: 0,
    mtype: (() => { const v = localStorage.getItem('balistik.mtype'); return MISSILE_TYPES[v] ? v : DEFAULT_TYPE; })(),
    yieldKt: (() => { const v = parseFloat(localStorage.getItem('balistik.yield')); return [0.5, 2, 10].includes(v) ? v : 2; })(),
};

// a restart (new mission, retry) reloads the page so the world is rebuilt from scratch;
// the choice survives the reload in sessionStorage
const LAUNCH_KEY = 'balistik.launch';
const PENDING = (() => { try { const v = JSON.parse(sessionStorage.getItem(LAUNCH_KEY)); sessionStorage.removeItem(LAUNCH_KEY); return v; } catch { return null; } })();
function relaunch(v) { sessionStorage.setItem(LAUNCH_KEY, JSON.stringify(v)); location.reload(); }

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
        bootBtn.disabled = false; $('boot-mission').disabled = false; $('boot-war').disabled = false;
        const st = totalStars();
        $('boot-progress').textContent = st ? `PROGRES MISI · ★ ${st}/${MISSIONS.length * 3}` : '';
        requestAnimationFrame(loop);
        if (PENDING && PENDING.mode === 'mission' && MISSIONS[PENDING.id]) { $('boot').classList.add('gone'); openBrief(PENDING.id); }
        else if (PENDING && PENDING.mode === 'free') startFree();
        else if (PENDING && PENDING.mode === 'war') startWar();
        else if (PENDING && PENDING.mode === 'list') { $('boot').classList.add('gone'); openList(); }
    });

// the audio context needs a user gesture: the first tap anywhere starts it
let audioOn = false;
function ensureAudio() {
    if (audioOn) return;
    audioOn = true; initAudio(); $('audLbl').textContent = getAudioLayout();
}
window.addEventListener('pointerdown', ensureAudio, { capture: true });
window.addEventListener('keydown', ensureAudio, { capture: true });

bootBtn.addEventListener('click', () => { ensureAudio(); startFree(); });
$('boot-mission').addEventListener('click', () => { ensureAudio(); $('boot').classList.add('gone'); openList(); });
$('boot-war').addEventListener('click', () => { ensureAudio(); startWar(); });

function enterGame() {
    $('boot').classList.add('gone');
    $('hud').hidden = false;
    state.inGame = true;
    requestAnimationFrame(() => W.map.resize());
}
// a world that has seen any shot is rebuilt before a new run starts
const worldDirty = () => !!state.war || state.fired > 0 || W.targets.stats.destroyed > 0 || W.targets.stats.civilianLost > 0;

function startFree() {
    closeMenu();
    if (state.inGame && worldDirty()) { relaunch({ mode: 'free' }); return; }
    state.mission = null; W.markers.clear();
    enterGame();
    $('mhud').hidden = true; $('killRow').hidden = false; $('menuLbl').textContent = 'MISI';
    setHint(null);
    toast(isTouch ? 'KETUK PETA UNTUK MEMILIH SASARAN' : 'KLIK PETA UNTUK MEMILIH SASARAN');
}

// ---------------------------------------------------------------- war mode
function startWar() {
    closeMenu();
    if (state.inGame && worldDirty()) { relaunch({ mode: 'war' }); return; }
    state.mission = null; W.markers.clear();
    enterGame();
    const war = new WarRun({
        scene, targets: W.targets, explosions: W.explosions, lights: W.lights, missiles: W.missiles, battery: W.battery, Q,
        now: () => state.elapsed,
        onEnemyLaunch: launchEnemy,
        onShock: (p, S) => onShock(p, S),
    });
    state.war = war; resultShown = false;
    W.civ.populate();
    // fortifications: sandbag walls on the threat side (north) of every defended position, fuel drums
    const props = new Props(scene, { shadows: Q.shadows, low: Q.name === 'low' });
    for (const s of war.defense.sites) props.revetment(s.pos.x, s.pos.z, 7.5, Math.PI * 1.15, -Math.PI / 2, 3);
    for (const g of war.defense.guns) props.revetment(g.pos.x, g.pos.z, 4.2, Math.PI * 1.3, -Math.PI / 2, 2);
    for (const t of W.battery.tels.filter(t => !t.extra)) props.revetment(t.worldPos.x, t.worldPos.z, 11, Math.PI * 0.9, -Math.PI / 2, 2);
    props.drums(WAR.base.x - 48, WAR.base.z + 10, 9); props.drums(WAR.base.x + 50, WAR.base.z - 20, 6);
    props.drums(W.batteryCenter.x - 20, W.batteryCenter.z + 40, 8);
    props.build();
    war.defense.burst = (p) => onShock(p, 0.32);
    war.defense.onKill = (m, how) => war.killThreat(m, how);
    war.defense.onMiss = () => war.say('PENCEGAT MELESET', true);
    // every blast also feeds the war damage model (launchers, air-defence sites)
    const det = W.explosions.detonate.bind(W.explosions);
    W.explosions.detonate = (p, S = 1, opts = {}) => { const r = det(p, S, opts); if (state.war && opts.kind !== 'booster') state.war.onBlast(p, opts.W || 450 * S * S * S); return r; };
    const nd = W.nukes.detonate.bind(W.nukes);
    W.nukes.detonate = (p, kt) => { const r = nd(p, kt); if (state.war) state.war.onBlast(p, kt * 1e6); return r; };
    state.time = TOD[0].t; state.envT = -1; setTime(0); state.timeTarget = null;
    state.target = null; $('tgtLbl').textContent = 'BELUM DIPILIH'; $('btn-fire').disabled = false;
    setCount(1);
    $('whud').hidden = false; $('mhud').hidden = true; $('killRow').hidden = true; $('war-def').hidden = false; $('war-def2').hidden = false;
    $('menuLbl').textContent = 'PERANG';
    setAuto(true);
    warUI.beeped = 0; warUI.evT = 0; warUI.step = 0;
    setHint(1, 'MUSUH DI UTARA AKAN MENYERANG WILAYAH KITA DI SELATAN (BIRU DI PETA). PENCEGAT OTOMATIS SUDAH AKTIF');
    toast('MODE PERANG · LINDUNGI KOTA, HANCURKAN PELUNCUR MUSUH');
}

// an enemy launcher fired: same flight model, flagged as a threat
function launchEnemy(tel, model, target) {
    const base = new THREE.Vector3(); model.root.getWorldPosition(base);
    const m = W.missiles.launch(model, null, target, base);
    m.engine = startEngine(base.x, base.y, base.z, m.spec.model);
    if (state.war) state.war.onEnemyLaunch(tel, m);
}

function setAuto(on) {
    if (!state.war) return;
    state.war.defense.auto = on;
    $('autoLbl').textContent = on ? 'AUTO' : 'MANUAL';
    $('btn-auto').classList.toggle('on', on);
}
function manualIntercept() {
    const war = state.war;
    if (!war || war.status !== 'RUNNING') return;
    const r = war.defense.manual(war.threats);
    playUIClick(r === 'OK' ? 700 : 300);
    if (r === 'NONE') toast('TIDAK ADA ANCAMAN YANG BISA DICEGAT');
    else if (r === 'EMPTY') toast('PENCEGAT KOSONG · TUNGGU ISI ULANG', true);
    else toast(war.radar.alive ? 'PENCEGAT DILUNCURKAN' : 'PENCEGAT DILUNCURKAN · TANPA RADAR', !war.radar.alive);
}

const warUI = { beeped: 0, evT: 0, step: 0, siren: -99 };
// the extra war systems: radar switch, jammer, loitering drone, EMP
function warAction(kind) {
    const war = state.war;
    if (!war || war.status !== 'RUNNING') return;
    const P = war.plus;
    if (kind === 'radar') { const on = P.toggleRadar(); playUIClick(on ? 900 : 400); toast(on ? 'RADAR MENYALA · PERTAHANAN AKTIF' : 'RADAR MATI · AMAN DARI PEMBURU RADAR, PERTAHANAN BUTA', !on); }
    else if (kind === 'jam') { const on = P.toggleJammer(); if (on === null) { toast('JAMMER BELUM TERISI', true); return; } playUIClick(on ? 900 : 400); toast(on ? 'JAMMER AKTIF · DRONE BERPEMANDU SATELIT MELENCENG' : 'JAMMER MATI'); }
    else if (kind === 'drone') {
        if (!state.target) { toast('PILIH AREA DI PETA DULU', true); return; }
        if (!P.launchLoiterer(state.target)) { toast('DRONE PEMBURU HABIS · TUNGGU', true); return; }
        playUIClick(800); toast('DRONE PEMBURU DILUNCURKAN KE AREA SASARAN');
    } else if (kind === 'emp') {
        if (!state.target) { toast('PILIH AREA DI PETA DULU', true); return; }
        if (!P.fireEMP(state.target)) { toast('EMP SUDAH DIPAKAI', true); return; }
    }
    syncWarButtons();
}
function syncWarButtons() {
    const war = state.war; if (!war) return;
    const P = war.plus;
    $('radarLbl').textContent = P.radarOn ? 'ON' : 'OFF'; $('btn-radar').classList.toggle('on', P.radarOn); $('btn-radar').classList.toggle('off', !P.radarOn);
    $('jamLbl').textContent = `${Math.round(P.jammer.energy * 100)}%`; $('btn-jam').classList.toggle('hot', P.jammer.on);
    $('droneLbl').textContent = `${P.loiterers}`; $('btn-drone').disabled = P.loiterers <= 0;
    $('empLbl').textContent = `${P.emp}`; $('btn-emp').disabled = P.emp <= 0;
}
function updateWarHUD() {
    const war = state.war;
    if (!war) return;
    $('whClock').textContent = fmtTime(war.time);
    const ch = war.cities.map(c => {
        const k = war.cityPct(c);
        return `<div class="city${k < 0.6 ? ' low' : ''}"><span class="k">${c.name}</span><span class="bar"><i style="width:${(k * 100).toFixed(0)}%"></i></span><b>${(k * 100).toFixed(0)}%</b></div>`;
    }).join('');
    if ($('whCities').innerHTML !== ch) $('whCities').innerHTML = ch;
    const rl = $('whRadar'); rl.textContent = !war.radar.alive ? 'HANCUR · BUTA' : war.plus.radarOn ? 'AKTIF' : 'DIMATIKAN'; rl.classList.toggle('warn', !war.radarActive);
    $('whUpper').textContent = `${war.defense.upperReady} SIAP · CADANGAN ${war.defense.upperReserve}`;
    const ls = war.plus.lasers, lz = $('whLaser');
    const lw = Math.round(laserWeather() * 100);
    lz.textContent = ls.every(l => !l.alive) ? 'HANCUR' : ls.some(l => l.over) ? 'PANAS · PENDINGINAN' : `${ls.filter(l => l.alive).length} SIAP · DAYA ${lw}%`;
    lz.classList.toggle('warn', lw < 60 || ls.every(l => !l.alive));
    syncWarButtons();
    const d = war.defense;
    const sam = $('whSam'); sam.textContent = `${d.ready} SIAP · CADANGAN ${d.reserve}${d.sitesAlive < 3 ? ` · ${d.sitesAlive}/3 SITUS` : ''}`;
    sam.classList.toggle('warn', d.ready === 0);
    $('whEnemy').textContent = `${war.enemyAlive}/${war.enemy.tels.length}`;
    const am = $('whAmmo'); am.textContent = war.ammo < WAR.strikeAmmo ? `${war.ammo} · +1 DALAM ${Math.ceil(WAR.strikeRegen - war.regenT)}s` : `${war.ammo}`;
    am.classList.toggle('warn', war.ammo <= 1);
    // threat banner
    const a = war.status === 'RUNNING' ? war.alert() : null;
    const box = $('war-alert');
    if (a) {
        box.hidden = false;
        box.classList.toggle('safe', a.defended === 0 && a.radarOn);
        $('waTitle').textContent = a.radarOn ? `⚠ ${a.n} ANCAMAN DATANG` : `⚠ ${a.n} ANCAMAN DATANG · ${a.radarDead ? 'RADAR HANCUR' : 'RADAR DIMATIKAN'}`;
        $('waSub').textContent = a.radarOn
            ? (a.place ? `KE ${a.place} · ${Math.max(0, a.tti).toFixed(0)} DETIK` : (a.defended ? `${Math.max(0, a.tti).toFixed(0)} DETIK` : `JATUH DI LUAR WILAYAH · ${Math.max(0, a.tti).toFixed(0)} DETIK`))
            : 'TITIK JATUH TIDAK DIKETAHUI';
        if (a.n > warUI.beeped) playThreatBeep();
        if (a.defended > 0 && state.elapsed - warUI.siren > 28) { warUI.siren = state.elapsed; playSiren(7); }
        warUI.beeped = a.n;
    } else { box.hidden = true; warUI.beeped = 0; }
    // messages from the war (one at a time so they can be read)
    warUI.evT -= 0.1;
    if (war.events.length && warUI.evT <= 0) { const e = war.events.shift(); toast(e.text, e.warn); warUI.evT = 1.4; }
    // coaching for the first minutes
    if (warUI.step === 0 && war.detections.length) { warUI.step = 1; setHint(2, (isTouch ? 'KETUK' : 'KLIK') + ' ◆ MERAH DI PETA: PELUNCUR MUSUH YANG BARU MENEMBAK. BALAS SEKARANG SEBELUM MEREKA PINDAH'); }
    else if (warUI.step === 1 && war.used > 0) { warUI.step = 2; setHint(3, 'RUDAL SERANG TERBATAS DAN TERISI PELAN. PENCEGAT: AUTO MENEMBAK SENDIRI, MANUAL HEMAT · TOMBOL CEGAT' + (isTouch ? '' : ' (I)')); hintT = 10; }
}

function updateWar(dt) {
    const war = state.war;
    if (!war) return;
    const before = war.status;
    war.update(dt);
    if (before === 'RUNNING' && war.status !== 'RUNNING') {
        setHint(null);
        $('btn-fire').disabled = true;
        toast(war.status === 'WIN' ? 'MENANG · ' + war.reason : 'KALAH · ' + war.reason, war.status !== 'WIN');
    }
    if (war.status !== 'RUNNING' && !resultShown && state.elapsed - war.endT > 5) { resultShown = true; openWarResult(); }
}

function openWarResult() {
    const war = state.war, ok = war.status === 'WIN';
    $('rTitle').textContent = 'MODE PERANG';
    $('rName').textContent = `${war.enemyKills} PELUNCUR MUSUH · ${war.intercepts} INTERSEPSI`;
    const out = $('rOutcome'); out.textContent = ok ? 'MENANG' : 'KALAH'; out.classList.toggle('fail', !ok);
    $('rReason').textContent = war.reason;
    const n = ok ? war.result.stars : 0;
    $('rStars').innerHTML = [0, 1, 2].map(k => k < n ? '★' : '<span class="off">★</span>').join('');
    $('rAmmo').textContent = `${war.used}`;
    $('rTime').textContent = fmtTime(war.time);
    $('rCiv').textContent = war.civLost;
    $('rScore').textContent = ok ? war.result.score : '—';
    $('rRecord').textContent = ok && war.result.record ? (war.result.prevBest > 0 ? 'REKOR BARU' : 'SKOR TERSIMPAN') : '';
    $('r-next').hidden = true;
    $('r-retry').classList.remove('alt');
    showCard('mresult');
}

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
    const battery = new Battery(scene, { shadows: Q.shadows, type: state.mtype });
    const missiles = new MissileManager(scene, lights);
    battery.onLaunch = (tel, model, target) => {
        const base = new THREE.Vector3(); model.root.getWorldPosition(base);
        const m = missiles.launch(model, null, target, base);
        const sp = model.spec;
        if (sp.nuclear) {
            // airburst at the optimum height for the 5 psi range: aim the trajectory through it
            m.yieldKt = state.yieldKt;
            const hob = nukeHOB(m.yieldKt);
            m.target.y = gnd(m.target.x, m.target.z) + hob;
            m.burstAlt = m.target.y;
        }
        if (sp.thermobaric) m.burstAgl = sp.thermobaric.burst;
        m.engine = startEngine(base.x, base.y, base.z, m.spec.model);
        playCountdownPip(base.x, base.y + 2, base.z, true);
        state.fired++;
        state.track = m;
        if (W.rig.mode !== 'FOLLOW' && W.rig.mode !== 'FPV' && W.rig.mode !== 'PLAYER' && W.rig.mode !== 'CINE' && W.rig.mode !== 'NEWS' && state.fired === 1) { W.rig.setMode('FOLLOW'); syncCamLabel(); }
    };
    const rig = new CameraRig(camera, canvas);
    const post = new Post(renderer, scene, camera, Q);
    const adapt = new AdaptiveResolution(renderer, (dpr) => { post.setSize(window.innerWidth, window.innerHeight, dpr); });
    const map = new TacticalMap($('map-canvas'), pickTarget);
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    const envSky = new THREE.Mesh(sky.sky.geometry, sky.sky.material); envSky.scale.setScalar(9000); envScene.add(envSky);
    const batteryCenter = new THREE.Vector3(-3, gnd(0, 40) + 1, 40);
    const markers = new ObjectiveMarkers(scene);
    const subs = new Submunitions(scene, (p, b, hit) => {
        const inside = hit && hit.structure && (hit.structure.type === 'building' || hit.structure.type === 'hangar');
        // only every fourth bomblet gets its own sound object: the ripple still crackles, but
        // twenty simultaneous spatialised voices would cost more than they add
        subs.n = (subs.n || 0) + 1;
        explosions.detonate(p, b.S, { direct: hit, W: b.W, kind: inside ? 'structure' : 'bomblet', quiet: subs.n % 4 !== 1 });
    });
    const nukes = new Nukes({ scene, lights, terrain, targets, explosions, camera, onFlash, onShockArrive });
    W = { subs, nukes, player: new Player(scene, { targets }), rain: new Rain(scene), sky, terrain, lights, debris, explosions, targets, battery, missiles, rig, post, adapt, map, pmrem, envScene, envRT: null, batteryCenter, markers, dashcar: new DashCar(scene), civ: new Civilians(scene, targets) };
    // residents feel every detonation (panic now; the shock itself arrives through the air-flow field)
    for (const k of ['detonate', 'buried', 'thermobaric']) {
        const f = explosions[k].bind(explosions);
        explosions[k] = (p, ...a) => { const r = f(p, ...a); const o = a.find(x => x && typeof x === 'object' && x.W) || {}; const pw = clamp(Math.cbrt((o.W || 200) / 200), 0.6, 3); W.civ.onBlast(p, pw); const ok = a.find(x => x && typeof x === 'object' && !x.isVector3) || {}; W.response.onBlast(p, pw, o.W || 200, ok.kind !== 'booster' && ok.kind !== 'bomblet' && (o.W || 200) > 60); return r; };
    }
    { const f = nukes.detonate.bind(nukes); nukes.detonate = (p, kt, ...a) => { const r = f(p, kt, ...a); W.civ.onBlast(p, 12); W.response.onBlast(p, 12, kt * 1e6); return r; }; }
    W.response = new Response(scene, targets, W.civ, { low: Q.name === 'low', explosions });
    W.civ.populate();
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
// a nuclear shock front reached the camera: the sound arrives with it (true propagation)
function onShockArrive(p, kPa, kt) {
    shockQueue.push({ t: state.elapsed, amp: clamp(kPa * 0.9, 0.8, 12) });
    playExplosion(p.x, p.y, p.z, 2.5 + 2.2 * Math.pow(kt, 0.3));
    if (kPa > 3) toast(`GELOMBANG KEJUT · ${(kPa / 6.895).toFixed(1)} psi`, kPa > 20);
}
function onShock(p, S, loud = 1, kind = '') {
    const k = typeof loud === 'number' ? loud : (loud ? 1.5 : 1);
    const d = camera.position.distanceTo(p);
    shockQueue.push({ t: state.elapsed + soundDelay(d), amp: S * k * 90 / (d + 40) });
    playExplosion(p.x, p.y, p.z, S * k, kind);
}

const hooks = {
    hitTest: (a, b, base) => W.targets.hitTest(a, b, base),
    onImpact: (p, m, hit) => {
        if (m.engine) { m.engine.stop(); m.engine = null; }
        if (m.incoming) { m.incoming.stop(true); m.incoming = null; }
        if (m.whistle) { m.whistle.stop(); m.whistle = null; }
        if (m.jet) { m.jet.stop(); m.jet = null; }
        const inside = hit && hit.structure && (hit.structure.type === 'building' || hit.structure.type === 'hangar');
        const wh = m.spec.warhead;
        if (m.spec.penetrator) {
            // Young's penetration equation (metric): D = 1.8e-5 · S · N · (m/A)^0.7 · (V − 30.5).
            // S: target penetrability (hard dry soil ≈ 1.6–2.2, reinforced concrete ≈ 0.9),
            // N: nose shape factor. Above ~450 m/s a steel case starts to deform and erode, so
            // the useful impact speed is capped there.
            const P = m.spec.penetrator;
            const V = Math.min(450, m.vel.length() * CFG.DISPLAY_SCALE / 2.2);
            const A = Math.PI * (P.dia / 2) ** 2;
            const Sx = inside ? 0.9 : P.S;
            const depth = clamp(1.8e-5 * Sx * P.N * Math.pow(P.mass / A, 0.7) * Math.max(0, V - 30.5), 0.5, 15);
            const q = p.clone();
            W.explosions.pending.push({ delay: P.delay, fn: () => {
                const lam = W.explosions.buried(q, depth, wh.W, wh.scale, hit);
                toast(`PENETRASI ${depth.toFixed(1)} m · λ ${lam.toFixed(2)}`);
            } });
        } else W.explosions.detonate(p, wh.scale, { direct: hit, W: wh.W, kind: inside ? 'structure' : 'ground' });
        state.lastImpact = { p: p.clone(), t: state.elapsed };
        state.impacts++;
        if (m.enemy && state.war) state.war.onEnemyImpact(p);
    },
    // airburst fuze fired (nuclear RV at its burst height, thermobaric rocket above the ground)
    onAirburst: (p, m) => {
        for (const k of ['engine', 'incoming', 'whistle', 'jet']) if (m[k]) { m[k].stop(true); m[k] = null; }
        if (m.spec.nuclear) {
            const n = W.nukes.detonate(p, m.yieldKt || 1);
            state.lastNuke = n;
            toast(`DETONASI NUKLIR · ${m.yieldKt} kt · ketinggian ${n.hob.toFixed(0)} m`, true);
        } else if (m.spec.thermobaric) {
            W.explosions.thermobaric(p, m.spec.thermobaric, null);
        }
        state.lastImpact = { p: m.target.clone().setY(gnd(m.target.x, m.target.z)), t: state.elapsed };
        state.impacts++;
    },
    // cluster dispenser opened: hand the bomblets to the submunition system
    onDispense: (p, v, m) => {
        for (const k of ['engine', 'incoming', 'whistle']) if (m[k]) { m[k].stop(true); m[k] = null; }
        playSeparation(p.x, p.y, p.z);
        W.lights.flash(p.x, p.y, p.z, 0xffe2b8, 9000, 160, 0.25, 'flash');
        W.subs.dispense(p, v, m.spec.cluster, (a, b) => W.targets.hitTest(a, b, null));
        if (m.enemy && state.war) state.war.onEnemyImpact(m.target);
        state.lastImpact = { p: m.target.clone(), t: state.elapsed + 2 };
        state.impacts++;
    },
    onBoosterImpact: (p, v, m) => {
        // a cruise missile's small booster case just thumps into the ground
        if (m && m.spec.kind === 'cruise') W.explosions.detonate(p, 0.12, { W: 1.5, kind: 'booster' });
        else W.explosions.detonate(p, 0.35, { W: 15, kind: 'booster' });
    },
    // highest standing structure top around (x, z): lets the cruise autopilot fly over buildings
    obstacleTop: (x, z, pad) => {
        let top = -Infinity;
        for (const s of W.targets.structures) {
            if (!s.alive && !s.B) continue;
            const b = s.box;
            if (x > b.min.x - pad && x < b.max.x + pad && z > b.min.z - pad && z < b.max.z + pad) top = Math.max(top, b.max.y);
        }
        return top;
    },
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
// posts: 0 = 120 m from the target, 1 = 400 m, 2 = by the battery
const POSTS = ['120 M DARI SASARAN', '400 M DARI SASARAN', 'DI DEKAT BATERAI'];
function spawnPlayer(post) {
    const r = W.player.spawn(post, state.target, W.batteryCenter, W.rig.yaw);
    W.rig.yaw = r.yaw; W.rig.pitch = 0;
    toast(`PEMAIN · ${POSTS[post]}`);
}
// switch camera from the keyboard, the picker or the cinema bar
function pickCam(mode) {
    W.rig.setMode(mode); syncCamLabel();
    if (mode === 'NEWS') toast(isTouch ? 'SIARAN BERITA LANGSUNG · KETUK ✕ UNTUK KELUAR' : 'SIARAN BERITA LANGSUNG · 8 UNTUK KELUAR · B SUARA PENYIAR');
}
function toggleVoice() {
    if (!W.news) return;
    W.news.speakOn = !W.news.speakOn; if (!W.news.speakOn) W.news.silence();
    $('cbVoiceLbl').textContent = W.news.speakOn ? 'PENYIAR' : 'BISU';
    $('cb-voice').classList.toggle('off', !W.news.speakOn);
    toast(W.news.speakOn ? 'SUARA PENYIAR · NYALA' : 'SUARA PENYIAR · MATI');
}
function toggleHud() {
    const off = document.body.classList.toggle('hud-off');
    toast(off ? (isTouch ? 'HUD DISEMBUNYIKAN · KETUK ◉ UNTUK MENAMPILKAN' : 'HUD DISEMBUNYIKAN · H') : 'HUD TAMPIL');
}
function syncCamLabel() {
    $('camLbl').textContent = ({ FREE: 'BEBAS', FOLLOW: 'IKUTI', FPV: 'FPV', TEL: 'PELUNCUR', TARGET: 'SASARAN', PLAYER: 'PEMAIN', CINE: 'SINEMATIK', NEWS: 'BERITA' })[W.rig.mode];
    const on = W.rig.mode === 'CINE' || W.rig.mode === 'NEWS';
    document.body.classList.toggle('cam-news', W.rig.mode === 'NEWS');
    if (!on) document.body.classList.remove('cine-map');
    if (on !== document.body.classList.contains('cinema')) {
        document.body.classList.toggle('cinema', on);
        if (on && W.rig.mode === 'CINE') toast('SINEMATIK · SUTRADARA OTOMATIS · 7');
        else { setCineDuck(1); setCineScore(false); delete document.body.dataset.cstyle; }
    }
}

function pickTarget(x, z) {
    playUIClick(1800);
    // in a mission, prefer the open objective under the cursor over anything else nearby
    const run = state.mission;
    const det = state.war ? state.war.detectionNear(x, z, 70) : null;
    let s = run ? W.targets.nearest(x, z, 26, (c) => run.isOpenTarget(c)) : null;
    if (!s && !det) s = W.targets.nearest(x, z, 70);
    if (det) { x = det.x; z = det.z; s = null; state.targetName = `${det.tel.name} · TERDETEKSI ${Math.round(state.war.time - det.t)} s LALU`; }
    else if (s) { x = s.center.x; z = s.center.z; state.targetName = `${s.compound.name} · ${s.civilian ? 'RUMAH WARGA' : TYPE_NAME[s.type]}`; }
    else state.targetName = `GRID ${Math.round(x * CFG.DISPLAY_SCALE / 1000)} / ${Math.round(-z * CFG.DISPLAY_SCALE / 1000)}`;
    const R = Math.hypot(x - W.batteryCenter.x, z - W.batteryCenter.z);
    if (R < 140) { toast('SASARAN TERLALU DEKAT DENGAN BATERAI', true); return; }
    state.target = new THREE.Vector3(x, gnd(x, z), z);
    state.targetCivilian = !!(s && s.civilian);
    $('tgtLbl').textContent = `${state.targetName} · ${(R * CFG.DISPLAY_SCALE / 1000).toFixed(0)} km`;
    $('tgtLbl').classList.toggle('civ', state.targetCivilian);
    $('btn-fire').disabled = !!(run && run.status !== 'RUNNING') || !!(state.war && state.war.status !== 'RUNNING');
    if (state.war && state.war.isDefended(state.target)) toast('PERINGATAN · WILAYAH SENDIRI', true);
    else if (det) toast('PELUNCUR MUSUH TERKUNCI · TEMBAK SEKARANG');
    else if (state.targetCivilian) toast('PERINGATAN · SASARAN SIPIL', true);
    else toast(run && s && run.isOpenTarget(s) ? 'SASARAN MISI TERKUNCI' : 'SASARAN TERKUNCI');
    if (isTouch && $('map-panel').classList.contains('open')) setTimeout(() => $('map-panel').classList.remove('open'), 350);
}

function fire() {
    if (!state.target) { toast('PILIH SASARAN DI PETA', true); return; }
    const run = state.mission;
    if (run) {
        if (run.status !== 'RUNNING') return;
        if (run.ammo <= 0) { toast('RUDAL HABIS', true); return; }
        if (state.count > run.ammo) setCount(run.ammo);
        run.spend(state.count);
    }
    const war = state.war;
    if (war) {
        if (war.status !== 'RUNNING') return;
        if (war.ammo <= 0) { toast('RUDAL SERANG HABIS · TUNGGU ISI ULANG', true); return; }
        if (state.count > war.ammo) setCount(war.ammo);
    }
    playUIClick(600); playFireOrder();
    const spec = missileType(state.mtype);
    let warn = null;
    if (spec.nuclear) {
        const info = nukeRings(state.yieldKt);
        const db = Math.hypot(W.batteryCenter.x - state.target.x, W.batteryCenter.z - state.target.z);
        if (db < info.rings[1].r) warn = `BAHAYA: BATERAI DI DALAM RADIUS 5 psi (${info.rings[1].r.toFixed(0)} m)`;
        else if (db < info.rings[3].r) warn = `PERINGATAN: BATERAI DALAM RADIUS 1 psi · ${state.yieldKt} kt`;
    }
    const tg = scatterTargets(state.target, state.count, spec.scatter);
    if (!W.battery.fire(tg, spec.id)) { toast('PELUNCUR UNTUK RUDAL INI SUDAH HANCUR · GANTI TIPE', true); return; }
    if (war) war.spend(state.count);
    for (const tel of W.battery.tels) if (tel.state === 'TRAVEL' && tel.queue.length) playHydraulic(tel.worldPos.x, tel.worldPos.y + 2, tel.worldPos.z, 8);
    toast(warn || `PERINTAH TEMBAK · ${state.count} × ${spec.short}${spec.nuclear ? ' · ' + state.yieldKt + ' kt' : ''}`, !!warn);
    if (run && run.ammo > 0 && state.count > run.ammo) setCount(run.ammo);
}

function setCount(n) {
    const lim = missileType(state.mtype).maxSalvo || CFG.MAX_SALVO;
    const max = Math.min(lim, state.mission ? Math.max(1, state.mission.ammo) : state.war ? Math.max(1, state.war.ammo) : CFG.MAX_SALVO);
    state.count = clamp(n, 1, Math.min(CFG.MAX_SALVO, max));
    $('countLbl').textContent = state.count;
}

function setType(id) {
    state.mtype = missileType(id).id;
    localStorage.setItem('balistik.mtype', state.mtype);
    W.weapons.set(state.mtype, state.yieldKt);
    setCount(state.count);
    syncBatteryFocus();
}
// the launchers that carry the selected type stand out in the status panel
function syncBatteryFocus() { state.focusFam = missileType(state.mtype).launcher; }

// weather: atmosphere, wind and visibility (persists between visits)
const _wind = { x: 0, y: 0, z: 0 };
function setWx(id) {
    setWeather(id);
    localStorage.setItem('balistik.wx', ENV.id);
    $('wxChip').textContent = ENV.w.name;
}
function windText(h) {
    // mean wind at height h (averaged over a few samples so the readout is not jittering with gusts)
    let x = 0, z = 0;
    for (let i = 0; i < 4; i++) { windAt(h, state.elapsed - i * 0.7, _wind, 0, 0); x += _wind.x / 4; z += _wind.z / 4; }
    const sp = Math.hypot(x, z), from = (Math.atan2(-x, z) * 180 / Math.PI + 360) % 360;
    return [sp, from];
}

function setTime(i) {
    todIdx = i; state.timeTarget = TOD[i].t;
    $('todLbl').textContent = TOD[i].name;
}

function bindUI() {
    $('btn-fire').addEventListener('click', fire);
    $('btn-minus').addEventListener('click', () => { setCount(state.count - 1); playUIClick(); });
    $('btn-plus').addEventListener('click', () => { setCount(state.count + 1); playUIClick(); });
    bindMissionUI();
    $('btn-auto').addEventListener('click', () => { if (!state.war) return; setAuto(!state.war.defense.auto); playUIClick(); toast(state.war.defense.auto ? 'PENCEGAT OTOMATIS' : 'PENCEGAT MANUAL · TEKAN CEGAT'); });
    $('btn-intercept').addEventListener('click', manualIntercept);
    $('btn-radar').addEventListener('click', () => warAction('radar'));
    $('btn-jam').addEventListener('click', () => warAction('jam'));
    $('btn-drone').addEventListener('click', () => warAction('drone'));
    $('btn-emp').addEventListener('click', () => warAction('emp'));
    W.weapons = new WeaponPanel($('wpn-box'), (id) => { setType(id); playUIClick(1200); toast(`RUDAL · ${missileType(id).name}`); },
        (y) => { state.yieldKt = y; localStorage.setItem('balistik.yield', y); W.weapons.set(state.mtype, y); playUIClick(900); toast(`DAYA LEDAK · ${y} kt`); });
    // compact HUD: the status panel folds to a few lines, the map folds to its header, H hides
    // everything; while a round flies under a cinematic camera the panels fade back
    const fold = (el, key, on) => { el.classList.toggle('folded', on); localStorage.setItem(key, on ? '1' : '0'); };
    fold($('hud-tl'), 'balistik.fold.tl', localStorage.getItem('balistik.fold.tl') !== '0');
    fold($('map-panel'), 'balistik.fold.map', localStorage.getItem('balistik.fold.map') === '1');
    $('hud-tl').querySelector('.brand').addEventListener('click', () => { fold($('hud-tl'), 'balistik.fold.tl', !$('hud-tl').classList.contains('folded')); playUIClick(); });
    $('btn-mapfold').addEventListener('click', (e) => { e.stopPropagation(); fold($('map-panel'), 'balistik.fold.map', !$('map-panel').classList.contains('folded')); playUIClick(); requestAnimationFrame(() => W.map.resize()); });
    setType(state.mtype);
    // the camera chip opens a picker with every view (C still cycles on a keyboard)
    const sheet = $('cam-sheet');
    const openSheet = (on) => {
        sheet.hidden = !on;
        if (on) for (const b of sheet.querySelectorAll('[data-mode]')) b.classList.toggle('on', b.dataset.mode === W.rig.mode);
    };
    $('btn-cam').addEventListener('click', (e) => { e.stopPropagation(); openSheet(sheet.hidden); playUIClick(); });
    sheet.querySelector('.cs-x').addEventListener('click', () => openSheet(false));
    for (const b of sheet.querySelectorAll('[data-mode]')) b.addEventListener('click', () => { pickCam(b.dataset.mode); openSheet(false); playUIClick(); });
    canvas.addEventListener('pointerdown', () => { if (!sheet.hidden) openSheet(false); });
    // controls over a cinematic or news picture
    $('cb-exit').addEventListener('click', () => { pickCam('FOLLOW'); playUIClick(); });
    $('cb-cam').addEventListener('click', (e) => { e.stopPropagation(); openSheet(sheet.hidden); playUIClick(); });
    $('cb-voice').addEventListener('click', () => { toggleVoice(); playUIClick(); });
    $('cb-map').addEventListener('click', () => { const on = !document.body.classList.contains('cine-map'); document.body.classList.toggle('cine-map', on); if (on) { $('map-panel').classList.remove('folded'); requestAnimationFrame(() => W.map.resize()); } playUIClick(); });
    $('cb-fire').addEventListener('click', () => { if (!state.target) { document.body.classList.add('cine-map'); $('map-panel').classList.remove('folded'); requestAnimationFrame(() => W.map.resize()); } fire(); });
    $('btn-hud').addEventListener('click', () => { toggleHud(); playUIClick(); });
    $('hud-back').addEventListener('click', () => { toggleHud(); playUIClick(); });
    $('btn-time').addEventListener('click', () => { setTime((todIdx + 1) % TOD.length); playUIClick(); });
    const cycleWx = () => { setWx(WEATHER_ORDER[(WEATHER_ORDER.indexOf(ENV.id) + 1) % WEATHER_ORDER.length]); toast(`CUACA · ${ENV.w.name} · ${ENV.w.T}°C · ANGIN ${ENV.w.wind} m/s`); };
    $('btn-wx').addEventListener('click', () => { cycleWx(); playUIClick(); });
    setWx(ENV.id);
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
    // ⚙ folds the secondary chips on phones and tablets
    const more = $('hud-more'), moreBtn = $('btn-more');
    const setMore = (on) => { more.classList.toggle('open', on); moreBtn.classList.toggle('on', on); moreBtn.setAttribute('aria-expanded', on); };
    moreBtn.addEventListener('click', (e) => { e.stopPropagation(); setMore(!more.classList.contains('open')); playUIClick(); });
    canvas.addEventListener('pointerdown', () => setMore(false));
    $('map-panel').addEventListener('pointerdown', () => setMore(false));
    $('btn-map').addEventListener('click', () => { $('map-panel').classList.toggle('open'); playUIClick(); requestAnimationFrame(() => W.map.resize()); });
    $('tgt-info').addEventListener('click', () => { if (isTouch) { $('map-panel').classList.add('open'); requestAnimationFrame(() => W.map.resize()); } });
    // touch buttons for the soldier
    const hold = (id, code) => {
        const b = $(id), up = () => { W.rig.keys[code] = false; };
        b.addEventListener('pointerdown', (e) => { e.preventDefault(); W.rig.keys[code] = true; });
        b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('pointerleave', up);
    };
    hold('pl-jump', 'Space'); hold('pl-crouch', 'KeyZ');
    $('pl-dead').addEventListener('click', () => { if (!W.player.alive) spawnPlayer(W.player.postIdx); });
    window.addEventListener('keydown', (e) => {
        if (e.repeat) return;
        if (e.code === 'Escape') { if (!$('mission-ui').hidden && state.inGame) closeMenu(); else if (state.inGame) openList(); return; }
        if (!$('mission-ui').hidden) return;
        if (e.code === 'KeyF' || (e.code === 'Space' && W.rig.mode !== 'PLAYER')) fire();
        if (e.code === 'KeyC') { W.rig.cycle(); syncCamLabel(); }
        if (e.code === 'KeyI') manualIntercept();
        if (e.code === 'KeyK') warAction('radar');
        if (e.code === 'KeyJ') warAction('jam');
        if (e.code === 'KeyU') warAction('drone');
        if (e.code === 'KeyY') warAction('emp');
        if (e.code === 'KeyO' && state.war) { setAuto(!state.war.defense.auto); toast(state.war.defense.auto ? 'PENCEGAT OTOMATIS' : 'PENCEGAT MANUAL · TEKAN I / CEGAT'); }
        if (e.code === 'KeyT') setTime((todIdx + 1) % TOD.length);
        if (e.code === 'KeyH') toggleHud();
        if (e.code === 'KeyN') { setWx(WEATHER_ORDER[(WEATHER_ORDER.indexOf(ENV.id) + 1) % WEATHER_ORDER.length]); toast(`CUACA · ${ENV.w.name} · ${ENV.w.T}°C · ANGIN ${ENV.w.wind} m/s`); }
        if (e.code === 'KeyR') { setType(TYPE_ORDER[(TYPE_ORDER.indexOf(state.mtype) + 1) % TYPE_ORDER.length]); toast(`RUDAL · ${missileType(state.mtype).name}`); }
        if (e.code === 'KeyM') $('map-panel').classList.toggle('open');
        if (e.code === 'Digit1') { W.rig.setMode('FREE'); syncCamLabel(); }
        if (e.code === 'Digit2') { W.rig.setMode('FOLLOW'); syncCamLabel(); }
        if (e.code === 'Digit3') { W.rig.setMode('TEL'); syncCamLabel(); }
        if (e.code === 'Digit4') { W.rig.setMode('TARGET'); syncCamLabel(); }
        if (e.code === 'Digit6' || e.code === 'KeyP') { W.rig.setMode('PLAYER'); syncCamLabel(); }
        if (e.code === 'Digit8') pickCam(W.rig.mode === 'NEWS' ? 'FOLLOW' : 'NEWS');
        if (e.code === 'KeyB' && W.rig.mode === 'NEWS') toggleVoice();
        if (e.code === 'Digit7') { W.rig.setMode(W.rig.mode === 'CINE' ? 'FOLLOW' : 'CINE'); syncCamLabel(); }
        if (W.rig.mode === 'PLAYER') {
            if (e.code === 'KeyB') { W.player.thirdPerson = !W.player.thirdPerson; toast(W.player.thirdPerson ? 'KAMERA · ORANG KETIGA' : 'KAMERA · ORANG PERTAMA'); }
            if (e.code === 'KeyX') { W.player.knock(new THREE.Vector3(Math.sin(W.rig.yaw) * 3, 2, Math.cos(W.rig.yaw) * 3)); }
            if (e.code === 'KeyG') { spawnPlayer((W.player.postIdx + 1) % 3); }
            if (e.code === 'Enter' && !W.player.alive) spawnPlayer(W.player.postIdx);
        }
        if (e.code === 'Digit5' || e.code === 'KeyV') { W.rig.setMode(W.rig.mode === 'FPV' && e.code === 'KeyV' ? 'FOLLOW' : 'FPV'); syncCamLabel(); }
    });
    setTime(0);
    syncCamLabel();
}

let hudT = 0;
function updateHUD(force) {
    const h = state.time * 24, hh = Math.floor(h), mm = Math.floor((h - hh) * 60);
    $('timeLbl').textContent = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    // the main five, plus the era launcher of the selected weapon (the rest stay out of the list)
    const shown = W.battery.tels.filter(t => !t.extra || t.family === state.focusFam);
    const bh = shown.map(t => {
        const cls = t.dead ? 'dead' : t.state === 'READY' || t.state === 'READY_LOW' || t.state === 'TRAVEL' ? 'ready' : 'busy';
        const typ = t.family === 'TEL' ? (t.missile ? missileType(t.missile.spec.id).short : '—') : missileType(t.type).short;
        return `<div class="row ${t.family === state.focusFam ? 'focus' : 'dim'}"><span class="k">${t.name}<em>${typ}</em></span><span class="${cls}">${t.dead ? 'HANCUR' : t.statusText + (t.queue.length ? ' · ' + t.queue.length : '')}</span></div>`;
    }).join('');
    if ($('battery').innerHTML !== bh) $('battery').innerHTML = bh;
    W.weapons.update(W.battery);
    document.body.classList.toggle('cine', W.rig.mode === 'CINE' || ((W.missiles.flying.length > 0 || W.nukes.active > 0) && (W.rig.mode === 'FOLLOW' || W.rig.mode === 'FPV' || W.rig.mode === 'TARGET')));
    const wtxt = `${ENV.w.name} · ${ENV.w.T}°C · ${ENV.w.p} hPa · ρ ${(ENV.rhoRatio * 1.225).toFixed(3)}`;
    if ($('wxLbl').textContent !== wtxt) $('wxLbl').textContent = wtxt;
    const [s0, d0] = windText(10), [s1, d1] = windText(700);
    $('windLbl').textContent = `${s0.toFixed(1)} m/s ↓${d0.toFixed(0).padStart(3, '0')}° · ATAS ${s1.toFixed(0)} m/s ↓${d1.toFixed(0).padStart(3, '0')}°`;
    // phones: one compact launcher row (a square per TEL) instead of three status lines
    const ready = shown.filter(t => !t.dead && (t.state === 'READY' || t.state === 'READY_LOW' || t.state === 'TRAVEL')).length;
    $('telDots').innerHTML = shown.map(t => `<i class="${t.dead ? 'dead' : t.state === 'READY' || t.state === 'READY_LOW' || t.state === 'TRAVEL' ? 'ready' : 'busy'}${t.family === state.focusFam ? '' : ' dim'}"></i>`).join('') + `<b>${ready}/${shown.length} SIAP</b>`;
    const st = W.targets.stats; $('killLbl').textContent = `${st.destroyed}/${st.total}`;
    updateMissionHUD();
    updateWarHUD();
    // telemetry always sits under the status panel, whose height changes with the mission
    const tl = $('hud-tl');
    $('telemetry').style.top = `${tl.offsetTop + tl.offsetHeight + 8}px`;
    const spl = getSPL();
    const sl = $('splLbl'); sl.textContent = spl > 30 ? `${spl.toFixed(0)} dB` : '— dB';
    sl.classList.toggle('warn', spl >= 120);
    const m = state.track && state.track.alive ? state.track : null;
    const tele = $('telemetry');
    if (m) {
        tele.hidden = false;
        const names = { IGNITION: 'PENGAPIAN', BOOST: 'FASE DORONG', COAST: 'MELUNCUR', RV: m.spec.unitary ? 'BALISTIK · TERPANDU' : 'PEMISAHAN · RV', REENTRY: 'RE-ENTRY', TERMINAL: 'FASE TERMINAL', CRUISE: 'JELAJAH', GLIDE: 'LUNCUR HIPERSONIK' };
        const maxQ = m.phase === 'BOOST' && m.maxQAt > 0 && m.q < m.maxQ * 0.97 && m.age - m.maxQAt < 2.5;
        const pn = m.label || names[m.phase] || m.phase;
        $('tPhase').textContent = maxQ ? 'MAX-Q · ' + pn : pn;
        $('tId').textContent = `#${m.id} · ${m.spec.short}`;
        const agl = m.pos.y - gnd(m.pos.x, m.pos.z);
        // a cruise missile flies at real (uncompressed) heights: show metres
        const cru = m.spec.kind === 'cruise';
        $('tAlt').textContent = cru ? Math.max(0, agl).toFixed(0) : (agl * CFG.DISPLAY_SCALE / 1000).toFixed(1);
        $('tAlt').nextElementSibling.textContent = cru ? 'm' : 'km';
        $('tSpd').textContent = m.mach.toFixed(1);
        $('tQ').textContent = m.q.toFixed(0);
        $('tG').textContent = m.gLoad.toFixed(1);
        $('tAoa').textContent = `g · ${(m.aoa * 57.3).toFixed(1)}°`;
        $('tMass').textContent = `MASSA ${(m.mass / 1000).toFixed(2)} t`;
        $('tThr').textContent = m.spec.kind === 'cruise' && m.phase !== 'BOOST' ? `TURBOJET ${(m.thrustN / 1000).toFixed(1)} kN`
            : m.thrustN > 0 ? `DORONG ${(m.thrustN / 1000).toFixed(0)} kN` : (m.phase === 'COAST' ? 'MESIN PADAM' : 'BALISTIK');
        const gT = m.goal || m.target;
        $('tRng').textContent = (Math.hypot(gT.x - m.pos.x, gT.z - m.pos.z) * CFG.DISPLAY_SCALE / 1000).toFixed(0);
        $('tTof').textContent = m.age.toFixed(1);
        $('tHeat').style.width = `${clamp(m.heat / 1.6, 0, 1) * 100}%`;
        // no re-entry heating on an air-breathing cruise missile
        for (const el of [$('tHeat').parentElement, $('tHeat').parentElement.nextElementSibling]) if (el) el.hidden = m.spec.kind === 'cruise';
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

// ---------------------------------------------------------------- mission mode
const TOD_NAMES = ['MALAM', 'FAJAR', 'SIANG', 'SENJA'];
let resultShown = false, hintStep = 0, hintT = 0;

function startMission(i) {
    const def = MISSIONS[i];
    if (!def) return;
    if (state.inGame && worldDirty()) { relaunch({ mode: 'mission', id: i }); return; }
    closeMenu();
    enterGame();
    const run = new MissionRun(def, W.targets, state.elapsed);
    state.mission = run; resultShown = false;
    state.time = TOD[def.tod].t; state.envT = -1; setTime(def.tod); state.timeTarget = null;
    state.target = null; $('tgtLbl').textContent = 'BELUM DIPILIH'; $('btn-fire').disabled = true;
    setCount(def.salvo || 1);
    W.markers.set(run);
    $('mhud').hidden = false; $('killRow').hidden = true;
    $('mhName').textContent = `${i + 1} · ${def.name}`;
    $('menuLbl').textContent = `MISI ${i + 1}`;
    $('mhCivRow').hidden = run.civilian.length === 0;
    hintStep = 0; hintT = 0;
    if (def.tutorial) setHint(1, isTouch ? 'BUKA PETA TAKTIS, LALU KETUK TANGKI BBM DI DEPO ALFA (KOTAK MERAH BERKEDIP)' : 'KLIK TANGKI BBM DI DEPO ALFA PADA PETA TAKTIS (KOTAK MERAH BERKEDIP)');
    else { setHint(0, 'SASARAN MISI DITANDAI ▼ MERAH DI LAYAR DAN KOTAK MERAH DI PETA'); hintT = 7; }
    toast(`MISI ${i + 1} · ${def.name}`);
}

function setHint(step, text) {
    const h = $('hint');
    if (step === null) { h.hidden = true; return; }
    $('hintStep').textContent = step ? `LANGKAH ${step}` : 'INFO';
    $('hintStep').hidden = false;
    $('hintText').textContent = text;
    h.hidden = false;
    h.style.animation = 'none'; void h.offsetWidth; h.style.animation = '';
}

// tutorial steps for the first mission advance on what the player has done
function updateHints() {
    const run = state.mission;
    if (hintT > 0) { hintT -= 0.1; if (hintT <= 0) setHint(null); }
    if (!run || !run.def.tutorial || run.status !== 'RUNNING') return;
    if (hintStep === 0 && state.target) { hintStep = 1; setHint(2, 'SATU RUDAL SUDAH CUKUP. TEKAN TEMBAK' + (isTouch ? '' : ' (ATAU F / SPASI)')); }
    else if (hintStep === 1 && run.used > 0) { hintStep = 2; setHint(3, isTouch ? 'RUDAL DIPERINTAHKAN · KETUK KAM UNTUK GANTI KAMERA' : 'RUDAL DIPERINTAHKAN · C GANTI KAMERA · V KAMERA ONBOARD'); }
    else if (hintStep === 2 && state.impacts > 0) { hintStep = 3; setHint(4, 'SASARAN HANCUR BERUBAH MERAH DI PETA · TEMBAK LAGI BILA MASIH ADA'); hintT = 9; }
}

function updateMission() {
    const run = state.mission;
    if (!run) return;
    const before = run.status;
    run.update({ now: state.elapsed, inFlight: W.missiles.flying.length + W.subs.active + W.nukes.active, queued: W.battery.queued, lastImpactT: state.lastImpact ? state.lastImpact.t : null });
    updateHints();
    if (before === 'RUNNING' && run.status !== 'RUNNING') {
        $('btn-fire').disabled = true;
        setHint(null);
        toast(run.status === 'SUCCESS' ? 'MISI BERHASIL' : `MISI GAGAL · ${run.reason}`, run.status !== 'SUCCESS');
    }
    // let the last explosion play out before the debrief
    if (run.status !== 'RUNNING' && !resultShown && state.elapsed - run.endT > (run.status === 'SUCCESS' ? 4.5 : 3)) { resultShown = true; openResult(); }
}

function updateMissionHUD() {
    const run = state.mission;
    if (!run) return;
    $('mhObj').innerHTML = run.objectives.map(o => {
        const done = o.done >= o.need;
        return `<div class="obj${done ? ' done' : ''}"><i>${done ? '✓' : '◆'}</i><span>${TYPE_NAME[o.type]} · ${o.compound}</span><span>${Math.min(o.done, o.need)}/${o.need}</span></div>`;
    }).join('');
    const d = run.def;
    const clock = $('mhClock');
    if (d.timeLimit) { const left = d.timeLimit - run.time; clock.textContent = fmtTime(left); clock.classList.toggle('warn', run.status === 'RUNNING' && left < 30); }
    else { clock.textContent = fmtTime(run.time); clock.classList.remove('warn'); }
    $('mhAmmo').textContent = `${run.ammo}/${d.missiles}`;
    $('mhAmmo').classList.toggle('warn', run.ammo <= 1 && run.status === 'RUNNING');
    $('mhCiv').textContent = d.civLimit !== undefined ? `${run.civLost} / MAKS ${d.civLimit}` : `${run.civLost}`;
    $('mhCiv').classList.toggle('warn', run.civLost > 0);
}

function showCard(id) {
    const ui = $('mission-ui'); ui.hidden = false;
    for (const c of ['mlist', 'mbrief', 'mresult']) $(c).hidden = c !== id;
}
function closeMenu() {
    $('mission-ui').hidden = true;
    if (state.menuPaused) { state.menuPaused = false; state.paused = false; }
}
function pauseForMenu() {
    // pause a running mission while its menu is open so the clock does not run
    const run = state.mission || state.war;
    if (state.inGame && run && run.status === 'RUNNING' && !state.paused) { state.menuPaused = true; state.paused = true; }
}

function openList() {
    pauseForMenu();
    const prog = loadProgress();
    $('mStars').textContent = `★ ${totalStars(prog)}/${MISSIONS.length * 3}`;
    $('mGrid').innerHTML = MISSIONS.map((m, i) => {
        const p = prog[m.id], st = p ? p.stars : 0, open = isUnlocked(i, prog);
        const stars = [0, 1, 2].map(k => k < st ? '★' : '<span class="off">★</span>').join('');
        return `<button class="m-mission" data-i="${i}" ${open ? '' : 'disabled'}><span class="n">MISI ${i + 1}${open ? '' : ' · TERKUNCI'}</span><span class="t">${m.name}</span><span class="a">${m.area} · ${TOD_NAMES[m.tod]}</span><span class="s">${stars}</span></button>`;
    }).join('');
    $('m-close').hidden = !state.inGame;
    const cur = state.mission || state.war;
    $('m-close').textContent = cur && cur.status === 'RUNNING' ? 'LANJUTKAN' : 'TUTUP';
    const wb = loadWarBest();
    $('m-war').textContent = wb ? `MODE PERANG · ★ ${wb.stars}` : 'MODE PERANG';
    showCard('mlist');
}

function openBrief(i) {
    pauseForMenu();
    const d = MISSIONS[i];
    state.briefIdx = i;
    $('bTitle').textContent = `MISI ${i + 1} · ${d.name}`;
    $('bArea').textContent = d.area;
    $('bText').textContent = d.brief;
    const comps = W.targets.compounds;
    const items = d.objectives.map(o => {
        const c = comps.find(x => x.name === o.compound);
        const n = c ? c.structures.filter(s => s.type === o.type).length : 0;
        return `<li>HANCURKAN ${objectiveLabel(o, o.count === 'all' ? n : Math.min(o.count, n))}</li>`;
    });
    if (d.civLimit !== undefined) items.push(`<li class="civ">${d.civLimit === 0 ? 'JANGAN ROBOHKAN RUMAH WARGA' : `KORBAN SIPIL MAKSIMAL ${d.civLimit} RUMAH`}</li>`);
    $('bObj').innerHTML = items.join('');
    $('bAmmo').textContent = d.missiles;
    $('bTime').textContent = d.timeLimit ? fmtTime(d.timeLimit) : 'TIDAK ADA';
    $('bTod').textContent = TOD_NAMES[d.tod];
    $('bStars').innerHTML = [`SELESAIKAN MISI`, `PAKAI MAKSIMAL ${d.par.missiles} RUDAL`, `SELESAI DALAM ${fmtTime(d.par.time)}`].map(x => `<li>${x}</li>`).join('') + '<li class="civ">RUMAH WARGA ROBOH = MAKSIMAL 1 BINTANG</li>';
    showCard('mbrief');
}

function openResult() {
    const run = state.mission, d = run.def, ok = run.status === 'SUCCESS';
    $('rTitle').textContent = `MISI ${run.index + 1}`;
    $('rName').textContent = d.name;
    const out = $('rOutcome'); out.textContent = ok ? 'MISI BERHASIL' : 'MISI GAGAL'; out.classList.toggle('fail', !ok);
    $('rReason').textContent = run.reason;
    const n = ok ? run.result.stars : 0;
    $('rStars').innerHTML = [0, 1, 2].map(k => k < n ? '★' : '<span class="off">★</span>').join('');
    $('rAmmo').textContent = `${run.used}/${d.missiles}`;
    $('rTime').textContent = fmtTime(run.time);
    $('rCiv').textContent = run.civLost;
    $('rScore').textContent = ok ? run.result.score : '—';
    $('rRecord').textContent = ok && run.result.record && run.result.prevBest > 0 ? 'REKOR BARU' : (ok && run.result.record ? 'SKOR TERSIMPAN' : '');
    const next = run.index + 1;
    $('r-next').hidden = !(ok && next < MISSIONS.length);
    $('r-retry').classList.toggle('alt', ok && next < MISSIONS.length);
    showCard('mresult');
}

function bindMissionUI() {
    $('btn-menu').addEventListener('click', () => { playUIClick(); openList(); });
    $('mGrid').addEventListener('click', (e) => { const b = e.target.closest('.m-mission'); if (b && !b.disabled) { playUIClick(1400); openBrief(+b.dataset.i); } });
    $('m-free').addEventListener('click', () => { playUIClick(); startFree(); });
    $('m-war').addEventListener('click', () => { playUIClick(); startWar(); });
    $('m-close').addEventListener('click', () => { playUIClick(); closeMenu(); });
    $('b-back').addEventListener('click', () => { playUIClick(); openList(); });
    $('b-start').addEventListener('click', () => { ensureAudio(); playUIClick(600); startMission(state.briefIdx); });
    $('r-list').addEventListener('click', () => { playUIClick(); openList(); });
    $('r-view').addEventListener('click', () => { playUIClick(); closeMenu(); });
    $('r-retry').addEventListener('click', () => { playUIClick(); if (state.war) startWar(); else startMission(state.mission.index); });
    $('r-next').addEventListener('click', () => { playUIClick(); startMission(state.mission.index + 1); });
}

// ---------------------------------------------------------------- loop
const timer = new THREE.Timer();
const env = { sunDir: new THREE.Vector3(), sunStrength: 1, skyCol: new THREE.Color(), gndCol: new THREE.Color(), moonDir: new THREE.Vector3(), moonCol: new THREE.Color() };

const _fx = { fpv: 0, lost: 0, heat: 0, cine: 0, mono: 0, fade: 0, bars: 0, news: 0, dash: 0, cctv: 0, glitch: 0, nosig: 0, phone: 0 };
// cinematic camera: caption under the letterbox and the audio duck it asks for
let _capTxt = null, _capLive = null, _tickT = 0;
// the object whose look and audio requests apply: the Director, or the news desk (which hands over to the Director for field footage)
function activeView() { return W.rig.mode === 'NEWS' ? W.rig.desk.view : W.rig.director; }
function cineFrame() {
    const D = activeView();
    setCineDuck(D.fx.duck);
    setCineScore(!state.paused, D.score.tension, D.score.riser, D.style === 'dash' && D.cur && D.cur.subj._car ? clamp(D.cur.subj._car.v / 18, 0.15, 1) : 0);
    while (D.events.length) { const e = D.events.shift(); cineCue(e.n, e.d); }
    if (document.body.dataset.cstyle !== D.style) document.body.dataset.cstyle = D.style;
    document.body.classList.toggle('news-sting', (D.style === 'news' || D.style === 'studio') && D.newsSting != null && state.elapsed - D.newsSting < 1.7);
    document.body.style.setProperty('--lt-delay', D.newsSting != null && state.elapsed - D.newsSting < 1.7 ? '1.5s' : '.1s');
    document.body.classList.toggle('cctv-lost', D.style === 'cctv' && D.signalLost);
    const ov = $('cine-ov');
    if (ov) {
        const sh = D.cur, subj = sh && sh.subj || {};
        // a wall clock from the in-game time of day
        const tod = ((state.time ?? 0.5) * 24 + 24) % 24, sec = Math.floor(state.elapsed) % 60;
        const clk = `${String(Math.floor(tod)).padStart(2, '0')}:${String(Math.floor((tod % 1) * 60)).padStart(2, '0')}`;
        if (D.style === 'news' || D.style === 'phone' || D.style === 'interview' || D.style === 'studio') {
            const hl = ov.querySelector('.hl'); if (hl.textContent !== D.headline) hl.textContent = D.headline;
            const tg = ov.querySelector('.tag'), tgt = D.tag || 'BERITA TERKINI'; if (tg.textContent !== tgt) tg.textContent = tgt;
            ov.querySelector('.src').textContent = D.style === 'studio' ? (D.src || '') : D.style === 'phone' ? '' : D.style === 'interview' ? 'WAWANCARA · KAMERA KBN' : 'KAMERA KBN · TELE';
            const iv = D.interview;
            if (iv) {
                ov.querySelector('.iv-name').textContent = iv.name; ov.querySelector('.iv-role').textContent = iv.role; ov.querySelector('.iv-tag').textContent = iv.tag || 'WAWANCARA';
                ov.querySelector('.iv-plate').style.display = iv.plate === false || !iv.name ? 'none' : '';
                const q = ov.querySelector('.iv-quote'), txt = iv.line ? (iv.q === false ? iv.line : `“${iv.line}”`) : '';
                if (q.textContent !== txt) { q.textContent = txt; q.style.animationDuration = `${iv.dur || 3.6}s`; q.classList.remove('in'); void q.offsetWidth; if (txt) q.classList.add('in'); }
            } else { const q = ov.querySelector('.iv-quote'); if (q.textContent) { q.textContent = ''; q.classList.remove('in'); } }
            document.body.classList.toggle('cine-warn', D.style === 'phone' && D.warnT != null && state.elapsed - D.warnT < 3.5);
            // ticker: live figures
            if (D.style === 'studio' && D.src === undefined) { /* nothing */ }
            if (!_tickT || state.elapsed - _tickT > 4) {
                _tickT = state.elapsed;
                const S = W.civ.stats, items = [];
                if (S.dead > 0) items.push(`${S.dead} WARGA DILAPORKAN TEWAS DAN ${S.hurt} LUKA-LUKA`);
                if (S.fled > 0) items.push(`SEDIKITNYA ${S.fled * 37} WARGA MENGUNGSI DARI PERMUKIMAN TERDAMPAK`);
                items.push('WARGA DIMINTA MENJAUHI AREA TERBUKA DAN MENCARI TEMPAT BERLINDUNG', 'TIM SAR DAN AMBULANS DIKERAHKAN KE LOKASI', `${state.impacts || 0} LEDAKAN TERCATAT HARI INI`, 'PEMANTAUAN WILAYAH UDARA TERUS BERLANJUT');
                ov.querySelector('.tk-in').innerHTML = items.join(' &nbsp;■&nbsp; ') + ' &nbsp;■&nbsp;';
            }
            const loc = ov.querySelector('.loc'), lt = D.act === 'IMPACT' && D.liveCaption ? `HANTAMAN DIPERKIRAKAN ${D.liveCaption.replace('T − ', '')}` : (D.subline || '');
            if (loc.textContent !== lt) loc.textContent = lt;
            ov.querySelector('.clk').textContent = `${clk} WIB`;
        } else if (D.style === 'dash') {
            ov.querySelector('.ts').textContent = `2026/12/06 ${clk}:${String(sec).padStart(2, '0')}`;
            ov.querySelector('.gps').textContent = `${String(Math.round((subj._speed || 0) * 3.6)).padStart(3, ' ')} KM/H   GPS ●`;
        } else if (D.style === 'cctv') {
            ov.querySelector('.cam').textContent = D.cctvName || 'CAM 01';
            ov.querySelector('.ts').textContent = `06-12-2026  ${clk}:${String(sec).padStart(2, '0')}`;
            ov.querySelector('.ch').textContent = D.cctvCh || 'CH01';
            const ns = ov.querySelector('.nosig span'); if (ns) ns.textContent = D.cctvCh || '';
        } else if (D.style === 'onboard' && subj.m) {
            const m = subj.m, agl = Math.max(0, m.pos.y - gnd(m.pos.x, m.pos.z));
            ov.querySelector('.alt').textContent = `ALT ${Math.round(agl)} M
SPD ${Math.round(m.vel ? m.vel.length() : 0)} M/S
${m.phase || ''}`;
        }
    }
    const el = $('cine-cap');
    if (!el) return;
    if (D.capFresh) {
        D.capFresh = false;
        if (D.caption !== _capTxt) {
            _capTxt = D.caption;
            el.querySelector('.cap').textContent = D.caption;
            el.classList.remove('show'); void el.offsetWidth; if (D.caption) el.classList.add('show');
        }
    }
    const live = D.liveCaption || '';
    if (live !== _capLive) { _capLive = live; el.querySelector('.live').textContent = live; }
}
// ---------------------------------------------------------------- KBN broadcast graphics (camera BERITA)
let _kbn = {}, _kbnTick = -99;
function kbnSet(el, key, v) { if (_kbn[key] !== v) { _kbn[key] = v; el.textContent = v; return true; } return false; }
function kbnFrame() {
    const D = W.rig.desk, root = $('kbn');
    setCineDuck(1);
    setCineScore(!state.paused, D.score.tension, 0, 0);
    while (D.events.length) { const e = D.events.shift(); cineCue(e.n, e.d); }
    if (document.body.dataset.cstyle !== 'kbn') document.body.dataset.cstyle = 'kbn';
    if (!root) return;
    const B = document.body.classList;
    const sting = D.newsSting != null && state.elapsed - D.newsSting < 2.2;
    B.toggle('kbn-sting', sting);
    B.toggle('kbn-call', !!D.call);
    B.toggle('kbn-replay', D.mode === 'REPLAY' && !!D.replayPlaying);
    B.toggle('kbn-field', D.mode === 'FIELD');
    B.toggle('kbn-breaking', D.flag === 'BERITA TERKINI');
    B.toggle('kbn-phone', !!D.phoneOn && D.mode === 'FIELD');
    if (D.phoneOn) { const pn = root.querySelector('.k-phone b'); const nm = D.frk === 'sari' ? 'SARI WULANDARI' : 'ANDI PRASETYO'; if (pn && pn.textContent !== nm) pn.textContent = nm; }
    // data boards: full screen over the programme, or on the studio wall
    const gOn = !!D.gfxOn;
    if (gOn) D.gfx.draw(state.elapsed, D.gfxFull ? $('kbn-gfx') : null);
    if (_kbn.gfx !== (D.gfxFull ? D.gfxOn.type + D.gfxOn.t0 : '')) { _kbn.gfx = D.gfxFull ? D.gfxOn.type + D.gfxOn.t0 : ''; const el = $('kbn-gfx'); el.classList.remove('in'); if (D.gfxFull) { void el.offsetWidth; el.classList.add('in'); } }
    B.toggle('kbn-gfx', D.gfxFull);
    const q = (s) => root.querySelector(s);
    // clock from the in-game time of day
    const tod = ((state.time ?? 0.5) * 24 + 24) % 24;
    const clk = `${String(Math.floor(tod)).padStart(2, '0')}:${String(Math.floor((tod % 1) * 60)).padStart(2, '0')}`;
    kbnSet(q('.k-clock b'), 'clk', clk); kbnSet(q('.k-tclk'), 'tclk', `${clk} WIB`);
    kbnSet(q('.k-live b'), 'live', D.live || '');
    q('.k-live').style.visibility = D.live ? '' : 'hidden';
    kbnSet(q('.k-src'), 'src', D.src || '');
    kbnSet(q('.k-flag'), 'flag', D.flag || '');
    if (kbnSet(q('.k-hl'), 'hl', D.headline || '')) { const h = q('.k-main'); h.classList.remove('in'); void h.offsetWidth; h.classList.add('in'); }
    kbnSet(q('.k-loc'), 'loc', D.loc || '');
    // name super
    const pl = D.plate, plKey = pl ? pl.name + pl.t0 : '';
    if (_kbn.plate !== plKey) {
        _kbn.plate = plKey;
        const el = q('.k-name');
        if (pl) { q('.k-name b').textContent = pl.name; q('.k-name span').textContent = pl.role; el.classList.remove('in'); void el.offsetWidth; el.classList.add('in'); }
        else el.classList.remove('in');
    }
    // closed captions
    const cc = D.cc, ccKey = cc ? cc.text : '';
    if (_kbn.cc !== ccKey) {
        _kbn.cc = ccKey;
        const el = q('.k-cc');
        el.innerHTML = '';
        if (cc) { if (cc.label) { const b = document.createElement('b'); b.textContent = cc.label + ': '; el.appendChild(b); } el.appendChild(document.createTextNode(cc.text)); }
        el.classList.toggle('on', !!cc);
    }
    // ticker: live figures, refreshed every few seconds
    if (state.elapsed - _kbnTick > 6) {
        _kbnTick = state.elapsed;
        const S = W.civ.stats, R = W.response, RS = R.stats, sc = R.sceneCount(), items = [];
        if (S.dead > 0) items.push(`KORBAN: ${S.dead} WARGA MENINGGAL DUNIA, ${S.hurt} LUKA-LUKA (DATA SEMENTARA)`);
        const evac = (RS.evac || 0) + S.fled * 23;
        if (evac > 0) items.push(`SEDIKITNYA ${evac.toLocaleString('id-ID')} WARGA MENGUNGSI KE POSKO PENGUNGSIAN SELATAN, ${RS.bus} BUS EVAKUASI DIKERAHKAN`);
        if (sc.total > 0) items.push(`DI LOKASI: ${sc.ambulance} AMBULANS, ${sc.police} MOBIL POLISI, ${sc.damkar} DAMKAR, ${sc.sar} TIM SAR, ${sc.army} KENDARAAN TNI`);
        if (RS.toHosp > 0) items.push(`RSUD UTARA TERIMA ${RS.toHosp} PASIEN, WARGA DIMINTA DONOR DARAH GOLONGAN O`);
        if (RS.blocks > 0) items.push(`${RS.blocks} RUAS JALAN MENUJU LOKASI DITUTUP POLISI, HANYA PETUGAS YANG BOLEH MELINTAS`);
        if (state.impacts) items.push(`${state.impacts} LEDAKAN TERCATAT HARI INI`);
        items.push('BMKG: ANGIN DARI BARAT LAUT 12 KM/JAM, JARAK PANDANG 8 KM', 'WARGA DIMINTA MENJAUHI AREA TERBUKA SAAT SIRENE BERBUNYI',
            'PENERBANGAN SIPIL JALUR UTARA DIALIHKAN SEMENTARA', 'POSKO INFORMASI KELUARGA: HUBUNGI 112', 'IHSG DITUTUP MELEMAH 1,8%  ·  RUPIAH 16.420 PER DOLAR AS',
            'JANGAN SEBARKAN INFORMASI YANG BELUM TERVERIFIKASI');
        const html = items.map(t => `<span>${t}</span>`).join('<i></i>');
        const ti = q('.k-ti'); ti.innerHTML = html + '<i></i>' + html;
    }
}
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
    if (W.rig.mode === 'NEWS') {
        // a news channel: broadcast video, nothing filmic; a short glitch on a feed change
        const D = W.rig.desk.fx;
        Object.assign(_fx, { cine: 0, mono: 0, bars: 0, dash: 0, phone: 0, cctv: 0, nosig: D.lost || 0, news: 1, fade: D.fade, glitch: D.glitch, blur: D.blur || 0, expo: D.expo || 1 });
        return _fx;
    }
    _fx.blur = 0; _fx.expo = 1;
    const cineOn = W.rig.mode === 'CINE', V = activeView(), D = V.fx;
    const st = cineOn ? V.style : '';
    const filmic = st === 'film' || st === 'hand';
    _fx.cine = filmic ? 1 : 0; _fx.mono = cineOn ? D.mono : 0; _fx.fade = cineOn ? D.fade : 0; _fx.bars = filmic ? D.bars : 0;
    _fx.news = st === 'news' || st === 'interview' || st === 'phone' || st === 'studio' ? 1 : 0; _fx.dash = st === 'dash' ? 1 : 0; _fx.phone = st === 'phone' ? 1 : 0;
    if (st === 'onboard') { _fx.fpv = 0.85; }
    _fx.cctv = st === 'cctv' ? 1 : 0; _fx.glitch = cineOn ? D.glitch : 0; _fx.nosig = cineOn && st === 'cctv' && V.signalLost ? 1 : 0;
    return _fx;
}

function renderFrame(dt, rawDt) {
    const NW = W.rig.mode === 'NEWS' && W.news ? W.news : null, desk = W.rig.desk;
    // the studio's video wall shows a live picture of the battlefield
    if (NW) { const m = desk.wallGfx ? desk.gfx.tex : NW.wallRT.texture; if (NW.wall.material.map !== m) { NW.wall.material.map = m; NW.wall.material.needsUpdate = true; } }
    if (NW && desk.wallOn && !desk.wallGfx) NW.renderWall(renderer, scene, desk.wallPose);
    W.post.render(dt, state.elapsed, clamp(W.rig.shake, 0, 1), W.sky.nightness, postFx());
    // the channel keeps what it broadcast from the field, so it can run the detonation again
    if (NW && desk.mode === 'FIELD') NW.replay.capture(renderer.domElement, state.elapsed, rawDt, camera, desk.src);
    const rcv = $('kbn-replay');
    if (rcv) { const on = !!(NW && desk.replayPlaying); if (on) NW.replay.draw(rcv); document.body.classList.toggle('replaying', on); }
}
let _cctvAcc = 0;
// KIRIM BANTUAN: the player sends extra units to the latest incident
let _aidT = -9;
const AID_NAME = { ambulance: 'AMBULANS', police: 'MOBIL POLISI', damkar: 'MOBIL DAMKAR', sar: 'TIM SAR', army: 'TRUK TNI', bus: 'BUS EVAKUASI' };
document.getElementById('aid')?.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-k]'); if (!b || !W || !W.response) return;
    const k = b.dataset.k;
    if (W.response.dispatch(k)) toast(`${AID_NAME[k]} DIBERANGKATKAN KE ${W.response.latest().name}`);
    else toast('BELUM ADA LOKASI YANG PERLU BANTUAN');
});
function aidPanel(t) {
    const I = W.response.latest(), on = !!I && t - I.t < 420 && state.inGame;
    document.body.classList.toggle('has-incident', on);
    if (!on || t - _aidT < 1) return;
    _aidT = t;
    const c = W.response.sceneCount();
    for (const b of document.querySelectorAll('#aid button[data-k]')) { const n = c[b.dataset.k] || 0; b.querySelector('.aid-n').textContent = `${n} di lokasi`; }
}
function loop() {
    requestAnimationFrame(loop);
    const rawDt = timer.update().getDelta();
    if (state.paused) return;
    // the director's slow motion at a detonation
    const slow = W.rig.mode === 'CINE' || W.rig.mode === 'NEWS' ? activeView().fx.slow : 1;
    simulate(Math.min(rawDt, 1 / 20) * slow);
    // a security camera records at a low frame rate: hold frames in between
    if ((W.rig.mode === 'CINE' || W.rig.mode === 'NEWS') && activeView().style === 'cctv') {
        _cctvAcc += rawDt;
        if (_cctvAcc < 1 / 12) { W.adapt.update(rawDt * 1000); return; }
        _cctvAcc = 0;
    }
    renderFrame(Math.min(rawDt, 1 / 20), rawDt);
    W.adapt.update(rawDt * 1000);
}

function simulate(dt) {
    state.elapsed += dt;
    const t = state.elapsed;
    ENV.now = t;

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
            const k = Math.ceil(tel.erectDur - tel.t);
            if (k >= 1 && k <= 3 && tel._pipK !== k) { tel._pipK = k; playCountdownPip(tel.worldPos.x, tel.worldPos.y + 2, tel.worldPos.z); }
        } else tel._pipK = null;
    }
    // incoming warhead audio: hypersonic roar while heating, sampled whistle timed to end on
    // impact, double sonic crack as it enters the terminal dive
    for (const m of W.missiles.list) {
        if (!m.alive) continue;
        if (m.spec.kind === 'cruise') {
            // turbojet whine once the booster drops away
            if (m.spec.pulsejet) {
                // the pulsejet rattles until the dive begins, then goes silent
                if (m.phase === 'CRUISE' && !m.jet && !m.jetCut) m.jet = startBuzz(m.pos.x, m.pos.y, m.pos.z, 'pulse');
                if (m.phase === 'TERMINAL' && m.jet) { m.jet.stop(); m.jet = null; m.jetCut = true; }
                if (m.jet) m.jet.update(m.pos);
                continue;
            }
            if (m.phase !== 'BOOST' && m.phase !== 'IGNITION' && !m.jet) m.jet = startTurbojet(m.pos.x, m.pos.y, m.pos.z);
            if (m.jet) m.jet.update(m.pos, 0.8 + 0.45 * m.throttle * m.spool);
            continue;
        }
        const re = m.phase === 'REENTRY' || m.phase === 'TERMINAL' || m.phase === 'GLIDE';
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
    if (state.war) { state.war.enemy.update(dt, t, night); updateWar(dt); }
    for (const m of W.missiles.list) if (m.engine) { if (m.alive && m.rocketBurning) m.engine.update(m.pos); else { m.engine.stop(); m.engine = null; } }
    W.subs.update(dt, t);
    W.nukes.update(dt);
    W.rain.update(dt, t, camera, W.sky.dayness);
    W.explosions.update(dt, t);
    W.debris.update(dt);
    W.targets.update(dt, t, night);
    W.terrain.update(dt, t);
    W.lights.update(dt);
    if (state.mission) W.markers.update(t);

    // shocks arriving at the camera
    let shock = 0;
    for (let i = shockQueue.length - 1; i >= 0; i--) {
        if (state.elapsed >= shockQueue[i].t) { W.rig.addShake(shockQueue[i].amp); shockQueue.splice(i, 1); }
    }
    shock = clamp(W.rig.shake, 0, 1);

    const padTel = W.battery.tels.find(x => x.missile);
    for (const m of W.missiles.list) m.camRide = W.rig.fpv.active && W.rig.fpv.missile === m && W.rig.fpv.kind === 'BODY';
    // the soldier lives in the world whichever camera is active, and is thrown around by any blast
    const inPl = W.rig.mode === 'PLAYER';
    if (inPl && !W.player.spawned) spawnPlayer(0);
    // residents: a warhead heard screaming in sends them running before it lands
    for (const m of W.missiles.list) {
        if (!m.alive || m._civWarned || !m.target || !m.vel || m.vel.y > -5 || m.phase === 'BOOST') continue;
        const sp = m.vel.length(); if (sp < 1 || m.pos.distanceTo(m.target) / sp > 7) continue;
        m._civWarned = true; W.civ.warn(m.target, 650); W.response.warn(m.target);
    }
    W.response.update(dt, t);
    aidPanel(t);
    W.civ.update(dt, t, camera);
    W.player.update(dt, t, { keys: inPl ? W.rig.keys : null, move: inPl ? W.rig.move : null, yaw: inPl ? W.rig.yaw : W.player.yaw, pitch: inPl ? W.rig.pitch : 0, fp: inPl && !W.player.thirdPerson });
    document.body.classList.toggle('pl-on', inPl);
    W.rig.update(dt, t, {
        player: W.player,
        batteryCenter: W.batteryCenter, target: state.target, lastImpact: state.lastImpact,
        trackMissile: state.track && state.track.alive ? state.track : null,
        missiles: W.missiles.list, padMissile: padTel ? padTel.missile : null,
        tels: W.battery.tels, war: state.war, interceptors: state.war && state.war.defense ? state.war.defense.rounds : null,
        targetName: state.targetName, structures: W.targets.structures, civ: W.civ, civJ: SKEL, response: W.response,
        news: W.rig.mode === 'NEWS' && !W.news ? (W.news = new Newsroom(scene, W.civ)) : W.news, tod: state.time,
    });
    W.dashcar.update(activeView(), camera, W.rig.mode === 'CINE' || W.rig.mode === 'NEWS');
    if (W.rig.mode === 'NEWS') kbnFrame(); else if (W.rig.mode === 'CINE') cineFrame();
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
        hudT = 0.1;
        updateMission();
        updateHUD();
        W.map.draw(0.1, {
            battery: W.batteryCenter, compounds: W.targets.compounds, missiles: W.missiles.flying, impacts: W.explosions.mapMarks,
            target: state.target, tels: W.battery.tels.map(t => ({ x: t.worldPos.x, z: t.worldPos.z, dead: !!t.dead })), cam: camera.position, mission: state.mission,
            war: state.war ? state.war.mapInfo() : null,
            nukes: W.nukes.list.map(n => ({ x: n.p.x, z: n.p.z, info: n.info, t: n.t, front: Math.sqrt(Math.max(0, n.shock.radius() ** 2 - n.hob ** 2)) })),
            nukePreview: missileType(state.mtype).nuclear && state.target ? { x: state.target.x, z: state.target.z, info: nukeRings(state.yieldKt) } : null,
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
    get W() { return W; }, state, fire, pickTarget, setTime, startMission, startFree, startWar, manualIntercept, openList, MISSIONS,
    audio: { getSPL, setAudioLayout, audioLayouts, getAudioLayout, maxOutputChannels },
    // advance the simulation deterministically (used for automated visual checks)
    step(seconds, dt = 1 / 30) { for (let i = 0; i < seconds / dt; i++) simulate(dt); renderFrame(dt, dt); },
    sim(seconds, dt = 1 / 30) { for (let i = 0; i < seconds / dt - 1e-9; i++) simulate(dt); },
    render() { renderFrame(1 / 60, 1 / 60); },
};
