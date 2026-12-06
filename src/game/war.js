import * as THREE from 'three';
import { gnd, clamp, rand, lerp } from './config.js';
import { Battery } from './launcher.js';
import { AirDefense, charModel, engageable, timeToImpact, impactPoint, threatClass } from './defense.js';
import { FX } from './particles.js';
import { WarPlus, PLUS } from './warplus.js';

// ---------------------------------------------------------------------------
// War mode: a real-time duel. The enemy battery in the north fires the same missiles at our
// territory in the south; our radar tracks them, the air defence intercepts, and we fire back
// at the launchers it reveals before they drive off to a new hide.
// ---------------------------------------------------------------------------

export const WAR = {
    cities: [
        { x: -430, z: 650, name: 'KOTA SURYA' },
        { x: 470, z: 730, name: 'KOTA BAHARI' },
    ],
    base: { x: 30, z: 380, name: 'PANGKALAN GARUDA' },
    sams: [
        { x: -240, z: 270, name: 'SAM-1' },
        { x: 270, z: 300, name: 'SAM-2' },
        { x: 20, z: 600, name: 'SAM-3' },
    ],
    guns: [
        { x: -385, z: 600, name: 'CIWS SURYA' },
        { x: 425, z: 680, name: 'CIWS BAHARI' },
        { x: 0, z: 96, name: 'CIWS BATERAI' },
    ],
    // enemy hides in the north, away from the target compounds
    hides: [
        { x: -380, z: -1050 }, { x: -80, z: -1180 }, { x: 250, z: -1050 }, { x: 560, z: -1250 },
        { x: -700, z: -1100 }, { x: 780, z: -950 }, { x: 60, z: -960 }, { x: -520, z: -1310 },
    ],
    enemyLaunchers: [
        { kind: 'TEL', hide: 0, name: 'TEL MUSUH A', type: 'SOL' },
        { kind: 'TEL', hide: 2, name: 'TEL MUSUH B', type: 'LIQ' },
        { kind: 'TEL', hide: 5, name: 'TEL MUSUH C', type: 'SOL' },
        { kind: 'RA', hide: 6, name: 'ROKET MUSUH', type: 'RKT' },
    ],
    strikeAmmo: 14, strikeRegen: 40,        // our missiles: stock and seconds per new round
    enemyMissiles: 34, enemyRockets: 24,    // enemy stocks
    interceptorReserve: 12,                 // spare interceptors beside the 3 × 4 in canisters
    cityLoss: 0.5,                          // more than this share of the towns destroyed = defeat
    grace: 22,                              // seconds before the first enemy strike
    parTime: 480,
};

const KEY = 'balistik.war';
export function loadWarBest() { try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch { return null; } }

// scaled-distance damage to a point target (vehicle, launcher): Z = R / W^(1/3)
// Z < ~1.6 destroys a truck outright, Z ≈ 3 damages it, past ~4.2 nothing
function blastDamage(R, Wkg) {
    if (Wkg <= 0) return 0;
    const Z = R / Math.cbrt(Wkg);
    return clamp((4.2 - Z) / 2.6, 0, 1.2);
}

export class WarRun {
    constructor(ctx) {
        // ctx: { scene, targets, explosions, lights, missiles, battery, Q, onEnemyLaunch(tel, model, target), now, ui }
        this.ctx = ctx;
        this.startT = ctx.now();
        this.time = 0;
        this.status = 'RUNNING'; this.reason = ''; this.endT = 0;
        const { scene, targets } = ctx;
        // our territory
        const own = targets.buildOwn(WAR.cities, WAR.base);
        this.cities = own.cities; this.base = own.base; this.radar = own.radar;
        this.cityTotal = this.cities.reduce((a, c) => a + c.structures.length, 0);
        this.defense = new AirDefense(scene, { lights: ctx.lights, shadows: ctx.Q.shadows, sites: WAR.sams, guns: WAR.guns, reserve: WAR.interceptorReserve, upper: PLUS.upper, upperReserve: 2 });
        this.plus = new WarPlus(this, ctx);
        this.defense.radarAlive = () => this.radarActive;
        this.defense.defended = (p) => this.isDefended(p);
        // the enemy battery
        this.hideUsed = new Set();
        const layout = WAR.enemyLaunchers.map(l => {
            const h = WAR.hides[l.hide]; this.hideUsed.add(l.hide);
            return { kind: l.kind, x: h.x, z: h.z, yaw: Math.PI / 2 + rand(-0.4, 0.4), name: l.name, type: l.type };
        });
        this.enemy = new Battery(scene, { shadows: ctx.Q.shadows, layout });
        this.enemy.tels.forEach((t, i) => { t.enemy = true; t.ai = { hide: WAR.enemyLaunchers[i].hide, scootAt: null, drive: null, shots: 0 }; t.hp = 1; });
        this.enemy.onLaunch = (tel, model, target) => ctx.onEnemyLaunch(tel, model, target);
        for (const t of this.ownTels) t.hp = 1;
        // the enemy's own radar (RADAR DELTA): without it their aim gets worse
        const rd = targets.compounds.find(c => c.name === 'RADAR DELTA');
        this.enemyRadar = rd ? rd.structures.find(s => s.type === 'radar') : null;
        // resources
        this.ammo = WAR.strikeAmmo; this.regenT = 0; this.used = 0;
        this.enemyStock = { TEL: WAR.enemyMissiles, RA: WAR.enemyRockets };
        this.nextStrike = WAR.grace;
        this.detections = [];       // { tel, x, z, t }
        this.enemyKills = 0;
        this.lastSiren = -99;
        this.radarWasAlive = true;
        this.events = [];           // UI messages: { text, warn }
        this.intercepts = 0;
    }

    // ---------------------------------------------------------------- queries
    // how much of a town still stands: the share of building cells (floors, rooms) not destroyed
    _standing(s) {
        if (!s.alive) return 0;
        const B = s.B; if (!B) return 1;
        let a = 0; for (const c of B.cells) a += c ? 1 : 0;
        return a / B.cells.length;
    }
    get cityIntegrity() {
        let sum = 0;
        for (const c of this.cities) for (const s of c.structures) sum += this._standing(s);
        return this.cityTotal ? sum / this.cityTotal : 1;
    }
    cityPct(c) { const n = c.structures.length; return n ? c.structures.reduce((a, s) => a + this._standing(s), 0) / n : 1; }
    get civLost() { let n = 0; for (const c of this.cities) for (const s of c.structures) if (!s.alive) n++; return n; }
    // the war is fought with the main battery only (the era launchers stay parked out of it)
    get ownTels() { return this.ctx.battery.tels.filter(t => !t.extra); }
    get enemyAlive() { return this.enemy.tels.filter(t => !t.dead).length; }
    get ownAlive() { return this.ownTels.filter(t => !t.dead).length; }
    get threats() { const a = this.ctx.missiles.list.filter(m => m.alive && m.enemy); for (const t of this.plus.list) if (t.alive) a.push(t); return a; }
    // the radar is up and emitting (the player can switch it off to hide from radar hunters)
    get radarActive() { return this.radar.alive && this.plus.radarOn; }
    stunned(tel) { return (tel.ai && tel.ai.stunUntil || 0) > this.time; }

    isDefended(p) {
        for (const c of this.cities) if (Math.hypot(p.x - c.x, p.z - c.z) < 120) return true;
        if (Math.hypot(p.x - this.base.x, p.z - this.base.z) < 80) return true;
        for (const t of this.ownTels) if (!t.dead && Math.hypot(p.x - t.worldPos.x, p.z - t.worldPos.z) < 45) return true;
        for (const s of this.defense.sites) if (s.alive && Math.hypot(p.x - s.pos.x, p.z - s.pos.z) < 40) return true;
        for (const g of this.defense.guns) if (g.alive && Math.hypot(p.x - g.pos.x, p.z - g.pos.z) < 30) return true;
        for (const L of this.plus.lasers) if (L.alive && Math.hypot(p.x - L.pos.x, p.z - L.pos.z) < 30) return true;
        return false;
    }
    // the name of whatever is near a point (for warnings)
    placeName(p) {
        for (const c of this.cities) if (Math.hypot(p.x - c.x, p.z - c.z) < 140) return c.name;
        if (Math.hypot(p.x - this.base.x, p.z - this.base.z) < 100) return this.base.name;
        for (const s of this.defense.sites) if (Math.hypot(p.x - s.pos.x, p.z - s.pos.z) < 60) return s.name;
        for (const t of this.ownTels) if (Math.hypot(p.x - t.worldPos.x, p.z - t.worldPos.z) < 60) return 'BATERAI ' + t.name;
        return null;
    }
    say(text, warn = false) { this.events.push({ text, warn }); }

    // ---------------------------------------------------------------- player resources
    spend(n) { this.ammo -= n; this.used += n; }

    // ---------------------------------------------------------------- damage
    onBlast(p, Wkg) {
        const hit = (unit, kill) => {
            if (unit.dead || unit.alive === false) return;
            const pos = unit.worldPos || unit.pos;
            const R = Math.hypot(p.x - pos.x, p.y - (pos.y + 1.5), p.z - pos.z);
            const d = blastDamage(R, Wkg);
            if (d <= 0.02) return;
            unit.hp = (unit.hp ?? 1) - d;
            if (unit.hp <= 0) kill(unit, pos);
        };
        for (const t of this.enemy.tels) hit(t, (u, pos) => this._killLauncher(u, pos, true));
        for (const t of this.ownTels) hit(t, (u, pos) => this._killLauncher(u, pos, false));
        for (const s of this.defense.sites) hit(s, (u, pos) => { u.kill(); this._wreckFire(pos); this.say(`${u.name} HANCUR`, true); });
        for (const g of this.defense.guns) hit(g, (u, pos) => { u.kill(); this._wreckFire(pos); this.say(`${u.name} HANCUR`, true); });
        this.plus.onBlast(p, hit);
    }

    _wreckFire(pos) {
        this.ctx.explosions.addFire(pos.clone().setY(gnd(pos.x, pos.z) + 1.5), 4, 90, 0.8);
    }

    _killLauncher(tel, pos, enemy) {
        tel.dead = true; tel.hp = 0;
        tel.queue.length = 0;
        if (tel.unloadMissile) tel.unloadMissile();
        charModel(tel.root);
        this._wreckFire(pos);
        this.ctx.explosions.secondary && this.ctx.explosions.secondary(pos.clone().setY(gnd(pos.x, pos.z) + 2), 0.4, 0.5, 'fuel');
        if (enemy) {
            this.enemyKills++;
            this.say(`${tel.name} HANCUR · ${this.enemyAlive} TERSISA`);
        } else this.say(`${tel.name} KITA HANCUR`, true);
    }

    // an interceptor or the gun got it
    killThreat(m, how) {
        if (!m.alive) return;
        for (const k of ['engine', 'incoming', 'whistle', 'jet']) if (m[k]) { m[k].stop(true); m[k] = null; }
        m.alive = false;
        m.dispose();
        // fragments rain down
        for (let i = 0; i < 16; i++) FX.spark.emit({ x: m.pos.x, y: m.pos.y, z: m.pos.z, vx: m.vel.x * 0.3 + rand(-25, 25), vy: m.vel.y * 0.3 + rand(-10, 25), vz: m.vel.z * 0.3 + rand(-25, 25), size: 0.6, size1: 0.15, life: rand(1.5, 3), heat: 1, cool: 0.6, r: 1, g: 1, b: 1, a: 1, drag: 0.4, wind: 0.1, grav: 9.8 });
        this.intercepts++;
        const what = m.kind === 'drone' ? 'DRONE' : m.kind === 'debris' ? 'SERPIHAN' : m.kind === 'buzz' ? 'BOM TERBANG' : 'RUDAL';
        if (m.kind === 'drone' && this.time - (this._droneSaid || -9) < 3) return;   // swarms: do not flood the messages
        if (m.kind === 'drone') this._droneSaid = this.time;
        this.say(how === 'CIWS' ? `CIWS MENGHANCURKAN ${what}` : how === 'LASER' ? `LASER MEMBAKAR ${what}` : 'INTERSEPSI BERHASIL');
    }

    // ---------------------------------------------------------------- enemy launches and impacts
    onEnemyLaunch(tel, m) {
        m.enemy = true;
        this.plus.tagMissile(m, this.intensity);
        this.detections = this.detections.filter(d => d.tel !== tel);
        this.detections.push({ tel, x: tel.worldPos.x, z: tel.worldPos.z, t: this.time });
        // shoot and scoot: after a while the launcher drives to a new hide
        if (tel.ai.scootAt === null) tel.ai.scootAt = this.time + rand(26, 42) * lerp(1, 0.75, this.intensity);
        tel.ai.shots++;
    }
    onEnemyImpact(p) {
        const name = this.placeName(p);
        if (name) this.say(`${name} TERKENA`, true);
    }

    get intensity() { return clamp(this.time / 300, 0, 1); }

    // ---------------------------------------------------------------- enemy AI
    _available(tel) {
        if (tel.dead || tel.ai.drive || tel.queue.length || this.stunned(tel)) return false;
        if (tel.family === 'TEL') return tel.state === 'TRAVEL' || tel.state === 'READY_LOW' || tel.state === 'READY';
        return tel.state === 'TRAVEL' || tel.state === 'READY';
    }

    _targets() {
        // weighted list of what to shoot at: the radar and the air defence first, then launchers,
        // and the towns more and more as the war drags on
        const L = [];
        const I = this.intensity;
        if (this.radar.alive) L.push({ w: 4 - I * 2, p: this.radar.center, name: 'RADAR' });
        for (const l of this.plus.lasers) if (l.alive) L.push({ w: 1.6, p: l.pos, name: l.name });
        for (const s of this.defense.sites) if (s.alive) L.push({ w: 2.6, p: s.pos, name: s.name });
        for (const t of this.ownTels) if (!t.dead) L.push({ w: 2.2, p: t.worldPos, name: t.name });
        for (const g of this.defense.guns) if (g.alive) L.push({ w: 0.6, p: g.pos, name: g.name });
        for (const c of this.cities) {
            const alive = c.structures.filter(s => s.alive);
            if (!alive.length) continue;
            const s = alive[Math.floor(Math.random() * alive.length)];
            L.push({ w: 1.2 + I * 2.6, p: s.center, name: c.name, city: true });
        }
        return L;
    }
    _pick(L, filter) {
        const C = filter ? L.filter(filter) : L;
        const sum = C.reduce((a, x) => a + x.w, 0);
        let r = Math.random() * sum;
        for (const x of C) { r -= x.w; if (r <= 0) return x; }
        return C[C.length - 1] || null;
    }
    _aim(p) {
        // circular error: a few tens of metres, doubled once their radar is gone
        const blind = (this.enemyRadar && !this.enemyRadar.alive) || this.plus.enemyRadarStun > this.time;
        const cep = blind ? 30 : 14;
        const r = cep * Math.sqrt(-2 * Math.log(Math.max(1e-6, Math.random()))) * 0.85, a = rand(0, Math.PI * 2);
        const x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
        return new THREE.Vector3(x, gnd(x, z), z);
    }

    _strike() {
        const I = this.intensity;
        const tels = this.enemy.tels.filter(t => t.family === 'TEL' && this._available(t));
        const rockets = this.enemy.tels.filter(t => t.family === 'RA' && this._available(t));
        const L = this._targets();
        if (!L.length) return;
        let n = 1 + (I > 0.15 ? 1 : 0) + (I > 0.5 && Math.random() < 0.7 ? 1 : 0);
        n = Math.min(n, tels.length, this.enemyStock.TEL);
        // a coordinated salvo goes at one target to saturate its defence
        const shared = n > 1 && Math.random() < 0.55 ? this._pick(L) : null;
        let fired = 0;
        for (let i = 0; i < n; i++) {
            const tg = shared || this._pick(L);
            if (!tg) break;
            let type = 'SOL';
            const r = Math.random();
            if (tg.city && r < 0.3) type = 'CLU';
            else if (r < 0.12 + I * 0.22) type = 'HGV';
            else if (r < 0.45) type = 'LIQ';
            tels[i].order(this._aim(tg.p), i * rand(0.8, 2.5), type);
            this.enemyStock.TEL--; fired++;
        }
        // the rocket launcher joins in against close targets (its range does not reach the towns)
        for (const ra of rockets) {
            if (this.enemyStock.RA <= 0 || Math.random() > 0.35 + I * 0.4) continue;
            const tg = this._pick(L, x => !x.city && Math.hypot(x.p.x - ra.worldPos.x, x.p.z - ra.worldPos.z) < 1400);
            if (!tg) continue;
            const k = Math.min(this.enemyStock.RA, 2 + Math.floor(I * 4));
            const c = this._aim(tg.p);
            for (let j = 0; j < k; j++) {
                const a = rand(0, Math.PI * 2), rr = rand(0, 14);
                const x = c.x + Math.cos(a) * rr, z = c.z + Math.sin(a) * rr;
                ra.order(new THREE.Vector3(x, gnd(x, z), z), 0, 'RKT');
            }
            this.enemyStock.RA -= k; fired++;
        }
        if (fired) this.strikes = (this.strikes || 0) + 1;
        this.plus.enemyTurn(I, L, p => this._aim(p));
    }

    _drive(tel, dt) {
        const ai = tel.ai;
        if (this.stunned(tel)) return;
        if (!ai.drive) {
            if (ai.scootAt === null || this.time < ai.scootAt || !this._available(tel)) return;
            if (tel.family === 'TEL' && tel.state === 'READY') return;   // still erected
            // pick a free hide some distance away
            const cur = WAR.hides[ai.hide];
            const free = WAR.hides.map((h, i) => ({ h, i })).filter(o => !this.hideUsed.has(o.i) && Math.hypot(o.h.x - cur.x, o.h.z - cur.z) > 180);
            if (!free.length) { ai.scootAt = null; return; }
            const pick = free[Math.floor(Math.random() * free.length)];
            this.hideUsed.delete(ai.hide); this.hideUsed.add(pick.i);
            ai.hide = pick.i;
            ai.drive = { to: new THREE.Vector3(pick.h.x, 0, pick.h.z) };
            ai.scootAt = null;
            // TEL: jacks up, table stowed, ready to roll
            if (tel.family === 'TEL') { tel.jackDown = 0; tel.tableAngle = Math.PI / 2; tel.state = 'TRAVEL'; }
        }
        const p = tel.root.position, to = ai.drive.to;
        const dx = to.x - p.x, dz = to.z - p.z, d = Math.hypot(dx, dz);
        if (d < 2) { ai.drive = null; return; }
        const yaw = Math.atan2(-dz, dx);
        let dy = yaw - tel.root.rotation.y; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
        tel.root.rotation.y += clamp(dy, -0.8 * dt, 0.8 * dt);
        tel.yaw = tel.root.rotation.y;
        const v = Math.abs(dy) > 0.6 ? 2.5 : 8.5;
        const step = Math.min(d, v * dt);
        // drive along the current heading (so it turns like a vehicle)
        p.x += Math.cos(tel.root.rotation.y) * step;
        p.z -= Math.sin(tel.root.rotation.y) * step;
        p.y = gnd(p.x, p.z);
        // dust behind the wheels
        if (Math.random() < dt * 6) FX.smoke.emit({ x: p.x + rand(-2, 2), y: p.y + 0.6, z: p.z + rand(-2, 2), vx: rand(-1, 1), vy: rand(0.3, 1.2), vz: rand(-1, 1), size: 1.5, size1: 6, life: rand(4, 7), a: 0.35, r: 0.62, g: 0.55, b: 0.45, drag: 1.5, wind: 0.4, heat: 0.1, cool: 2 });
    }

    // ---------------------------------------------------------------- tick
    update(dt) {
        if (this.status !== 'RUNNING') {
            // the world keeps running after the end (interceptors finish, fires burn)
            this.plus.update(dt);
            this.defense.update(dt, 0, this.threats);
            return;
        }
        this.time += dt;
        // our missile stock trickles back
        if (this.ammo < WAR.strikeAmmo) { this.regenT += dt; if (this.regenT > WAR.strikeRegen) { this.regenT = 0; this.ammo++; } }
        else this.regenT = 0;
        // enemy AI
        this.nextStrike -= dt;
        if (this.nextStrike <= 0) {
            this._strike();
            this.nextStrike = lerp(26, 11, this.intensity) + rand(-3, 4);
        }
        for (const t of this.enemy.tels) if (!t.dead) this._drive(t, dt);
        // radar lost
        if (this.radarWasAlive && !this.radar.alive) { this.radarWasAlive = false; this.say('RADAR HANCUR · PERTAHANAN BUTA', true); }
        if (this.enemyRadar && !this.enemyRadar.alive && !this.enemyRadarDown) { this.enemyRadarDown = true; this.say('RADAR MUSUH HANCUR · AKURASI MUSUH TURUN'); }
        // defence
        this.plus.update(dt);
        const threats = this.threats;
        this.defense.update(dt, this.time, threats);
        // end conditions
        const flying = threats.length;
        if (this.enemyAlive === 0) this._end('WIN', 'SEMUA PELUNCUR MUSUH HANCUR');
        else if (this.enemyStock.TEL <= 0 && this.enemyStock.RA <= 0 && flying === 0 && this.enemy.queued === 0) this._end('WIN', 'MUSUH KEHABISAN RUDAL · WILAYAH BERTAHAN');
        else if (this.cityIntegrity < 1 - WAR.cityLoss) this._end('LOSE', 'KOTA-KOTA KITA HANCUR');
        else if (this.ownAlive === 0) this._end('LOSE', 'SEMUA PELUNCUR KITA HANCUR');
    }

    _end(status, reason) {
        this.status = status; this.reason = reason; this.endT = this.ctx.now();
        if (status === 'WIN') {
            const integ = this.cityIntegrity;
            const stars = 1 + (integ >= 0.85 ? 1 : 0) + (this.time <= WAR.parTime ? 1 : 0);
            const score = Math.round(integ * 6000 + this.enemyKills * 800 + this.intercepts * 120 + Math.max(0, WAR.parTime * 3 - this.time) * 2);
            const prev = loadWarBest();
            const record = !prev || score > prev.score;
            if (record) localStorage.setItem(KEY, JSON.stringify({ score, stars: Math.max(stars, prev ? prev.stars : 0), time: this.time }));
            this.result = { stars, score, record, prevBest: prev ? prev.score : 0 };
        }
    }

    // ---------------------------------------------------------------- map overlay
    mapInfo() {
        const threats = this.threats;
        const radarOn = this.radarActive;
        return {
            radarOn, radarDead: !this.radar.alive,
            threats: threats.filter(m => !m.decoyKnown).map(m => {
                const ip = impactPoint(m);
                return { x: m.pos.x, z: m.pos.z, ix: ip.x, iz: ip.z, defended: this.isDefended(ip), tti: timeToImpact(m), cls: threatClass(m), engaged: !!(m._ad && m._ad.assigned), unknown: m.kind === 'debris' || m.kind === 'rv', jammed: !!m.jammed };
            }),
            plus: this.plus.mapInfo(),
            rounds: this.defense.rounds.map(r => ({ x: r.pos.x, z: r.pos.z })),
            sites: this.defense.sites.map(s => ({ x: s.pos.x, z: s.pos.z, alive: s.alive, n: s.loaded, name: s.name })),
            guns: this.defense.guns.map(g => ({ x: g.pos.x, z: g.pos.z, alive: g.alive, firing: !!g.target })),
            detections: this.detections.map(d => ({ x: d.x, z: d.z, age: this.time - d.t, dead: !!d.tel.dead, moved: Math.hypot(d.tel.worldPos.x - d.x, d.tel.worldPos.z - d.z) > 25, name: d.tel.name })),
            deadEnemy: this.enemy.tels.filter(t => t.dead).map(t => ({ x: t.worldPos.x, z: t.worldPos.z })),
        };
    }

    // a fresh detection of a launcher near (x, z), for snapping the aim point
    detectionNear(x, z, r = 60) {
        let best = null, bd = r;
        for (const d of this.detections) {
            if (d.tel.dead) continue;
            const dd = Math.hypot(d.x - x, d.z - z);
            if (dd < bd) { bd = dd; best = d; }
        }
        return best;
    }

    // the most urgent inbound threat (for the alert banner)
    alert() {
        const list = this.threats.filter(m => m.phase !== 'IGNITION' && !m.decoyKnown && !(m.harmless && m.kind !== 'debris')).map(m => ({ m, tti: timeToImpact(m), ip: impactPoint(m) }));
        if (!list.length) return null;
        list.sort((a, b) => a.tti - b.tti);
        const top = list[0];
        return { n: list.length, tti: top.tti, place: this.radarActive ? this.placeName(top.ip) : null, radarOn: this.radarActive, radarDead: !this.radar.alive, defended: list.filter(x => this.isDefended(x.ip)).length };
    }
}

export { engageable };
