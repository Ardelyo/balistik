import * as THREE from 'three';
import { gnd, overpressure } from './config.js';
import { Roads, PLACES } from './roads.js';
import { Facilities } from './facilities.js';
import { Vehicle } from './vehicles.js';
import { J } from './player.js';

// ---------------------------------------------------------------------------
// The emergency response of the world: traffic on the roads, and after every detonation the
// services that drive out to it, the way a real district would respond.
//
//   minute 0      the blast. Traffic near it is wrecked, cars further off stop and turn back.
//   +5..15 s      police cars race out and close the road with a roadblock on each side.
//   +10..25 s     ambulances from RSUD Utara, a fire engine, the SAR truck.
//   +20..40 s     army trucks and a jeep from the battalion secure the area.
//   evacuation    buses drive from the camp to the village nearest the blast (or to the village
//                 under a warning), load residents and bring them back to the camp; ambulances
//                 shuttle between the scene and the hospital.
//
// The player can send more (dispatch(kind)). Everything is counted (stats) so the news can
// quote the real numbers: units on the scene, ambulance trips, people evacuated.
// ---------------------------------------------------------------------------

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const rnd = (a, b) => a + Math.random() * (b - a);
const CAR_COLORS = [0xd8d8d8, 0x202326, 0x7b1d1d, 0x2c3e66, 0x9aa1a8, 0xe9e4d4, 0x3b5d3b, 0x5a4632];
export const UNIT = {
    police: { type: 'police', base: 'polsek', v: 31, name: 'POLISI', delay: [5, 12] },
    ambulance: { type: 'ambulance', base: 'rsud', v: 27, name: 'AMBULANS', delay: [9, 18] },
    damkar: { type: 'damkar', base: 'polsek', v: 22, name: 'DAMKAR', delay: [12, 24] },
    sar: { type: 'sar', base: 'sar', v: 25, name: 'TIM SAR', delay: [14, 26] },
    army: { type: 'army', base: 'barak', v: 21, name: 'TNI', delay: [20, 36] },
    jeep: { type: 'jeep', base: 'barak', v: 26, name: 'TNI', delay: [18, 30] },
    bus: { type: 'bus', base: 'posko', v: 20, name: 'BUS EVAKUASI', delay: [8, 16] },
};

export class Response {
    constructor(scene, targets, civ, opts = {}) {
        this.scene = scene; this.targets = targets; this.civ = civ;
        this.roads = new Roads(scene, targets.terrain);
        this.fac = new Facilities(scene);
        this.list = []; this.pending = []; this.incidents = []; this.t = 0;
        this.stats = { units: 0, police: 0, ambulance: 0, damkar: 0, sar: 0, army: 0, bus: 0, trips: 0, evac: 0, toHospital: 0, toHosp: 0, blocks: 0, wrecked: 0, byCar: 0, busTrips: 0 };
        this.low = !!opts.low; this.fx = opts.explosions || null; this.hits = []; this.evacs = new Map(); this.SCALE = 4; this._tickT = 0;
        this._parked();
        this._traffic(this.low ? 6 : 12);
    }
    // vehicles waiting at their bases, so the world has them before anything happens
    _parked() {
        const at = (k, type, n, dx = 0, dz = 0) => {
            const p = PLACES[k];
            for (let i = 0; i < n; i++) { const v = new Vehicle(this, type); v.place(V(p.x + dx + i * 3.4, 0, p.z + dz), Math.PI / 2); v.home = k; v.idle = true; this.list.push(v); }
        };
        at('rsud', 'ambulance', 3, -5, -6);
        at('polsek', 'police', 2, -4, -6);
        at('polsek', 'damkar', 1, 8, -8);
        at('sar', 'sar', 2, -4, -6);
        at('barak', 'army', 2, -6, -8); at('barak', 'jeep', 1, 6, -8);
        at('posko', 'bus', 3, -8, 4);
    }
    // ordinary traffic between places
    _traffic(n) {
        const keys = Object.keys(PLACES).filter(k => !['alfa', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot', 'garuda', 'barak'].includes(k));
        for (let i = 0; i < n; i++) {
            const v = new Vehicle(this, 'car', CAR_COLORS[i % CAR_COLORS.length]);
            v.civil = true;
            const a = PLACES[keys[Math.floor(Math.random() * keys.length)]];
            v.place(V(a.x, 0, a.z), Math.random() * 6);
            this._wander(v, true);
            this.list.push(v);
        }
    }
    _wander(v, midway) {
        const keys = Object.keys(PLACES).filter(k => !['alfa', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot', 'garuda', 'barak'].includes(k));
        let to = PLACES[keys[Math.floor(Math.random() * keys.length)]];
        // avoid fresh incidents: traffic stays away from the scenes
        for (let k = 0; k < 4 && this._danger(V(to.x, 0, to.z)); k++) to = PLACES[keys[Math.floor(Math.random() * keys.length)]];
        const path = this.roads.route(v.pos, V(to.x, gnd(to.x, to.z), to.z));
        v.drive(path, rnd(11, 16), () => { v.waitT = this.t + rnd(3, 12); });
        if (midway) { v.s = Math.random() * path.len * 0.8; }
    }
    _danger(p) { return this.incidents.some(I => this.t - I.t < 120 && Math.hypot(I.p.x - p.x, I.p.z - p.z) < 450); }

    // ------------------------------------------------------------ incidents
    nameAt(p) {
        let best = null, bd = 1e12;
        for (const c of this.targets.compounds) { if (!c.name) continue; const d = (c.x - p.x) ** 2 + (c.z - p.z) ** 2; if (d < bd) { bd = d; best = c; } }
        return best;
    }
    onBlast(p, power = 1, Wkg = 450 * power * power * power, incident = true) {
        const near = this.nameAt(p);
        // the blast wave reaches everything at the speed of sound: vehicles, facilities, roadblocks
        for (const v of this.list) {
            const d = Math.hypot(v.pos.x - p.x, v.pos.z - p.z), ps = overpressure(Math.max(2, d), Wkg);
            if (ps > 3) this.hits.push({ at: this.t + d / 343, v, ps, p: p.clone() });
            else if (v.civil && d < 600 && v.moving) { v.path = null; v.v = 0; v.waitT = this.t + rnd(3, 8); }
        }
        this.fac.blast(p, Wkg, this.t, this.fx);
        if (!incident) return null;
        // a blast close to an earlier incident joins it
        let I = this.incidents.find(x => Math.hypot(x.p.x - p.x, x.p.z - p.z) < 250 && this.t - x.t < 240);
        if (I) { I.blasts++; I.power = Math.max(I.power, power); return I; }
        I = { p: p.clone(), t: this.t, blasts: 1, power, name: near ? near.name : 'LOKASI LEDAKAN', civilian: !!(near && near.civilian), units: [] };
        this.incidents.push(I);
        this.roads.relay(p, 60 * Math.sqrt(power));
        const village = this._villageNear(p);
        I.village = village;
        // the standard response, staggered like real dispatch
        this._send(I, 'police', 2); this._send(I, 'ambulance', village ? 3 : 2); this._send(I, 'damkar', 1); this._send(I, 'sar', village ? 2 : 1);
        this._send(I, 'army', 1); this._send(I, 'jeep', 1);
        if (village) this._evacuate(village, I);
        return I;
    }
    // a warning before a strike: buses go to the village under the threat
    warn(target) {
        const v = this._villageNear(target, 700);
        if (v && (!v.warnT || this.t - v.warnT > 60)) { v.warnT = this.t; this._evacuate(v, null); return v; }
        return null;
    }
    _villageNear(p, r = 600) {
        let best = null, bd = r;
        for (const c of this.targets.compounds) { if (!c.civilian) continue; const d = Math.hypot(c.x - p.x, c.z - p.z); if (d < bd) { bd = d; best = c; } }
        return best;
    }
    // the player sends another unit to the latest incident
    dispatch(kind) {
        const I = this.incidents[this.incidents.length - 1];
        if (!I || !UNIT[kind]) return false;
        if (kind === 'bus') { const v = I.village || this._villageNear(I.p, 900); if (!v) return false; this._evacuate(v, I, 1, true); return true; }
        this._send(I, kind, 1, true);
        return true;
    }
    _send(I, kind, n, now = false) {
        const U = UNIT[kind];
        for (let i = 0; i < n; i++) this.pending.push({ at: this.t + (now ? 0.5 + i * 1.5 : rnd(...U.delay) + i * 2.5), I, kind });
    }
    _take(kind) {
        const U = UNIT[kind];
        let v = this.list.find(x => x.type === U.type && x.idle && !x.wrecked);
        if (!v) { const b = PLACES[U.base]; v = new Vehicle(this, U.type); v.place(V(b.x + rnd(-6, 6), 0, b.z + rnd(-6, 6)), 0); v.home = U.base; this.list.push(v); }
        v.idle = false; v.kind = kind;
        return v;
    }
    // where a unit parks at a scene: around it, back from the fire, along the road towards its base
    _sceneSpot(I, kind, k) {
        const P = I.p, home = PLACES[UNIT[kind].base];
        const d = V(home.x - P.x, 0, home.z - P.z).normalize();
        const back = { police: 150, ambulance: 70, damkar: 55, sar: 62, army: 95, jeep: 90, bus: 80 }[kind] || 80;
        const side = V(-d.z, 0, d.x), off = (k % 2 ? 1 : -1) * (6 + (k >> 1) * 7);
        const p = P.clone().addScaledVector(d, back + Math.random() * 15).addScaledVector(side, off);
        p.y = gnd(p.x, p.z);
        return p;
    }
    _go(item) {
        const { I, kind } = item, v = this._take(kind);
        const k = I.units.filter(u => u.kind === kind).length;
        const spot = this._sceneSpot(I, kind, k);
        v.sirens = kind !== 'army'; v.incident = I; I.units.push(v);
        this.stats.units++; this.stats[kind] = (this.stats[kind] || 0) + 1;
        v.drive(this.roads.route(v.pos, spot), UNIT[kind].v, () => this._arrived(v));
    }
    _arrived(v) {
        const I = v.incident; v.onScene = true;
        // the crew gets out (once per vehicle per incident)
        if (this.civ && this.civ.responder && v.crewAt !== I) {
            v.crewAt = I;
            const n = { police: 2, ambulance: 2, damkar: 2, sar: 3, army: 3, jeep: 1 }[v.kind] || 0;
            const k = v.kind === 'jeep' ? 'army' : v.kind;
            v.crew = [];
            for (let i = 0; i < (this.low ? Math.max(v.kind === 'ambulance' ? 2 : 1, Math.ceil(n / 2)) : n); i++) { const c = this.civ.responder(k, v.pos.clone().add(V(Math.sin(v.yaw + 1.6) * 2.5, 0, Math.cos(v.yaw + 1.6) * 2.5)), I.p); if (c) v.crew.push(c); }
        } else if (v.crew) this._crewOut(v);
        if (v.kind === 'police') {
            v.sirens = true;
            // close the road: a roadblock just past the car, across the road
            const d = V(I.p.x - v.pos.x, 0, I.p.z - v.pos.z).normalize();
            this.fac.roadblock(v.pos.clone().addScaledVector(d, 7), d); this.stats.blocks++;
        } else if (v.kind === 'ambulance') {
            // the paramedics bring the casualties (stretchers, walking wounded); see _tick
            v.load = 0; v.arriveT = this.t; v.sirens = true;
        } else if (v.kind === 'army' || v.kind === 'jeep') { v.sirens = false; }
    }
    _home(v) {
        const b = PLACES[v.home || UNIT[v.kind].base]; v.sirens = false; v.onScene = false;
        v.drive(this.roads.route(v.pos, V(b.x + rnd(-6, 6), gnd(b.x, b.z), b.z + rnd(-6, 6))), 11, () => { v.idle = true; v.incident = null; });
    }
    // ------------------------------------------------------------ evacuation
    // One evacuation per village: the order goes out, residents pack and walk to the assembly
    // point (a green TITIK KUMPUL sign by the road), police marshal them, families with a car
    // drive off south, buses come and load in turn, and at the camp the passengers step off,
    // register at the desk and go to the tents, the kitchen or the medics.
    _evacuate(village, I, n = 2, now = false) {
        let E = this.evacs.get(village);
        if (!E) {
            const node = this.roads.nearestNode(V(village.x, 0, village.z));
            const stop = node.p.clone().lerp(V(village.x, node.p.y, village.z), 0.55); stop.y = gnd(stop.x, stop.z);
            const toV = V(village.x - stop.x, 0, village.z - stop.z).normalize();
            const gather = stop.clone().addScaledVector(toV, 12); gather.y = gnd(gather.x, gather.z);
            E = { comp: village, name: village.name, stop, gather, t0: this.t, buses: 0, trips: 0, byCar: 0, arrived: 0, ordered: 0, I };
            this.evacs.set(village, E);
            this.fac.assembly(gather.clone().add(V(toV.z * 4, 0, -toV.x * 4)), village.name);
            E.ordered = this.civ && this.civ.evacOrder ? this.civ.evacOrder(village, gather) : 0;
            this.stats.evacOrders = (this.stats.evacOrders || 0) + 1;
            // marshals: a police car to the assembly point
            const m = this._take('police'); m.sirens = true; m.kind = 'police'; m.marshal = E; m.incident = null; m.crew = null; m.crewAt = null;
            m.drive(this.roads.route(m.pos, stop.clone().addScaledVector(toV.clone().negate(), 0).add(V(-toV.z * 9, 0, toV.x * 9))), UNIT.police.v, () => {
                m.sirens = true; m.onScene = true;
                for (let i = 0; i < 2; i++) { const c = this.civ.responder(i ? 'army' : 'police', m.pos.clone(), gather); if (c) { c.state = 'MARSHAL'; c.goal = gather.clone().add(V((i ? 1 : -1) * 6, 0, 3)); c.face = gather.clone(); } }
            });
            // families with a car leave on their own, south, away from the danger
            const away = [PLACES.surya, PLACES.bahari].sort((a, b) => Math.hypot(b.x - village.x, b.z - village.z) - Math.hypot(a.x - village.x, a.z - village.z))[0];
            const nCars = this.low ? 2 : 3;
            for (let i = 0; i < nCars; i++) this.pending.push({ at: this.t + rnd(4, 20) + i * 5, car: E, to: away });
        }
        E.I = E.I || I;
        for (let i = 0; i < n; i++) this.pending.push({ at: this.t + (now ? 0.5 + i * 2 : rnd(...UNIT.bus.delay) + i * 6), bus: E });
        return E;
    }
    _goCar(item) {
        const E = item.car, v = new Vehicle(this, 'car', CAR_COLORS[Math.floor(Math.random() * CAR_COLORS.length)]);
        v.civil = true; v.evacCar = true; v.sirens = false;
        const a = Math.random() * 6.28, p0 = V(E.comp.x + Math.cos(a) * 15, 0, E.comp.z + Math.sin(a) * 15);
        v.place(p0, 0); this.list.push(v);
        const to = V(item.to.x + rnd(-15, 15), 0, item.to.z + rnd(-15, 15)); to.y = gnd(to.x, to.z);
        v.drive(this.roads.route(v.pos, to), 17, () => { this.stats.byCar += 5; E.byCar += 5; v.waitT = this.t + 9999; v.parked = true; });
        // people leaving by car are no longer in the village
        if (this.civ) { const left = this.civ.list.filter(c => c.comp === E.comp && c.state === 'GATHER').slice(0, 2); for (const c of left) { c.gone = true; c.frozen = true; c.byCar = true; } }
    }
    _goBus(item) {
        const E = item.bus, v = this._take('bus');
        v.sirens = false; v.kind = 'bus'; v.evac = E; v.riders = []; this.stats.bus++; this.stats.units++; E.buses++;
        if (E.I) E.I.units.push(v);
        v.phase = 'TO_STOP';
        v.drive(this.roads.route(v.pos, E.stop.clone().add(V(rnd(-4, 4), 0, rnd(-4, 4)))), UNIT.bus.v, () => { v.phase = 'LOADING'; v.arriveT = this.t; v.door = this._door(v, E.gather); });
    }
    // the bus door: front of the bus, on the side facing where the people are
    _door(v, toward) {
        const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw), rx = fz, rz = -fx;
        const side = (toward.x - v.pos.x) * rx + (toward.z - v.pos.z) * rz > 0 ? 1 : -1;
        const d = V(v.pos.x + fx * (v.L / 2 - 1.5) + rx * side * 2.0, 0, v.pos.z + fz * (v.L / 2 - 1.5) + rz * side * 2.0); d.y = gnd(d.x, d.z);
        return d;
    }
    _back(v) { const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw); const d = V(v.pos.x - fx * (v.L / 2 + 1.2), 0, v.pos.z - fz * (v.L / 2 + 1.2)); d.y = gnd(d.x, d.z); return d; }
    _crewOut(v) { const d = this._back(v); for (const c of v.crew) { if (c.state === 'DEAD' || c.state === 'DOWN') continue; c.gone = false; c.frozen = false; c.pos.copy(d).add(V(rnd(-1, 1), 0, rnd(-1, 1))); c.state = 'WORK'; c.stateT = 0; c.scene = v.incident ? v.incident.p.clone() : c.scene; c.base = v.pos.clone(); c.goal = this.civ._workGoal(c); for (const j of c.joints) j.set(c.pos.x, c.pos.y + 1, c.pos.z); for (let k = 0; k < c.prev.length; k++) c.prev[k].copy(c.joints[k]); } }
    _crewIn(v) { for (const c of v.crew || []) if (c.state !== 'DEAD' && c.state !== 'DOWN' && c.state !== 'RAGDOLL') { c.gone = true; c.frozen = true; c.carry = null; } }

    // every half second: buses load and unload, paramedics fetch casualties, SAR covers the dead
    _tick() {
        const civ = this.civ; if (!civ || !civ.list) return;
        const SC = this.SCALE;
        for (const v of this.list) {
            if (v.wrecked || v.moving) continue;
            if (v.kind === 'bus' && v.phase === 'LOADING') {
                const E = v.evac, walking = civ.list.filter(c => c.state === 'BOARD' && c.bus === v && !c.gone).length;
                if (v.riders.length + walking < 11) civ.boardNext(E.gather, v.door, 2, v);
                const waiting = civ.list.filter(c => !c.gone && c.evac && c.evac.stop.distanceTo(E.gather) < 1 && (c.state === 'GATHER' || c.state === 'EVAC')).length;
                const full = v.riders.length >= 11, done = !walking && (full || (!waiting && this.t - v.arriveT > 14)) || this.t - v.arriveT > 90;
                if (done && (v.riders.length || this.t - v.arriveT > 30)) {
                    v.phase = 'TO_CAMP'; E.trips++; this.stats.busTrips = (this.stats.busTrips || 0) + 1;
                    const s = this.fac.spots.posko;
                    v.drive(this.roads.route(v.pos, V(s.x + rnd(-5, 5), gnd(s.x, s.z), s.z + rnd(-3, 3))), UNIT.bus.v, () => { v.phase = 'UNLOAD'; v.door = this._door(v, this.fac.spots.register); v.unloadT = this.t; });
                }
            } else if (v.kind === 'bus' && v.phase === 'UNLOAD') {
                if (this.t >= v.unloadT && v.riders.length) {
                    const c = v.riders.shift(); civ.alight(c, v.door, this.fac.spots);
                    this.stats.evac += SC; v.evac.arrived += SC; v.unloadT = this.t + 0.7;
                } else if (!v.riders.length) {
                    // more people still waiting: go back for them
                    const E = v.evac, left = civ.list.filter(c => !c.gone && c.evac && c.evac.stop.distanceTo(E.gather) < 1 && (c.state === 'GATHER' || c.state === 'EVAC')).length;
                    if (left > 0) { v.phase = 'TO_STOP'; v.drive(this.roads.route(v.pos, E.stop), UNIT.bus.v, () => { v.phase = 'LOADING'; v.arriveT = this.t; v.door = this._door(v, E.gather); }); }
                    else { v.phase = null; v.idle = true; }
                }
            } else if (v.kind === 'ambulance' && v.onScene && v.incident) {
                const I = v.incident, door = this._back(v), crew = (v.crew || []).filter(c => !c.gone && c.state !== 'DEAD' && c.state !== 'DOWN');
                const free = crew.filter(c => c.state === 'WORK' || c.state === 'COWER');
                const busy = crew.some(c => c.state === 'STRETCHER');
                // the badly hurt: on a stretcher
                if (free.length >= 2 && !busy) {
                    const vic = civ.list.find(c => c.state === 'DOWN' && !c.claimed && !c.gone && c.pos.distanceTo(I.p) < 320);
                    if (vic) { civ.stretcher(free[0], free[1], vic, door); free[0].carry.amb = v; }
                }
                // the walking wounded: they come to the ambulance themselves
                for (const c of civ.list) {
                    if (c.claimed || c.gone || c.worker || c.studio || c.hp >= 75 || c.hp <= 0) continue;
                    if (c.state !== 'IDLE' && c.state !== 'COWER' && c.state !== 'WALK' && c.state !== 'PANIC') continue;
                    if (c.pos.distanceTo(I.p) < 300 && (v.load || 0) < 3) { c.claimed = true; civ.toAmbulance(c, door, v); }
                }
                const loading = civ.list.some(c => (c.state === 'TOAMB' && c.amb === v) || (c.carry && c.carry.amb === v && !c.carry.done));
                if (v.load > 0 && !loading && (v.load >= 2 || this.t - v.arriveT > 25)) {
                    // to the hospital, lights and siren
                    const load = v.load; v.load = 0; v.onScene = false; v.sirens = true; this._crewIn(v);
                    const h = this.fac.spots.rsud;
                    v.drive(this.roads.route(v.pos, V(h.x + rnd(-4, 4), gnd(h.x, h.z), h.z)), UNIT.ambulance.v, () => {
                        this.stats.trips++; this.stats.toHosp += load; this.stats.toHospital += load;
                        v.waitT = this.t + rnd(5, 9);
                        v.next = () => {
                            const more = civ.list.some(c => c.state === 'DOWN' && !c.claimed && c.pos.distanceTo(I.p) < 320) || this.t - I.t < 120;
                            if (more) { const s2 = this._sceneSpot(I, 'ambulance', 0); v.drive(this.roads.route(v.pos, s2), UNIT.ambulance.v, () => this._arrived(v)); } else this._home(v);
                        };
                    });
                }
            } else if (v.kind === 'sar' && v.onScene && v.incident) {
                // SAR covers the dead with a cloth and marks them for the forensic team
                for (const w of v.crew || []) {
                    if (w.gone || w.state !== 'WORK') continue;
                    if (w.coverT) { if (w.coverT.c.covered) w.coverT = null; else if (w.pos.distanceTo(w.coverT.c.joints[J.PELVIS]) < 1.6) { civ.cover(w.coverT.c); this.stats.covered = (this.stats.covered || 0) + 1; w.coverT = null; } else w.goal = w.coverT.c.joints[J.PELVIS].clone(); continue; }
                    const dead = civ.list.find(c => c.state === 'DEAD' && !c.covered && !c.coverBy && c.pos.distanceTo(v.incident.p) < 300);
                    if (dead) { dead.coverBy = w; w.coverT = { c: dead }; w.goal = dead.joints[J.PELVIS].clone(); }
                }
            }
        }
    }
    // the state of every evacuation, for the news and the graphics
    evacStats() {
        const civ = this.civ, SC = this.SCALE, out = { gathering: 0, onBus: 0, atCamp: 0, registered: 0, byCar: this.stats.byCar || 0, buses: this.stats.bus || 0, trips: this.stats.busTrips || 0, villages: [] };
        if (!civ) return out;
        for (const c of civ.list) {
            if (!c.evac) continue;
            if (!c.gone && (c.state === 'GATHER' || c.state === 'EVAC' || c.state === 'BOARD')) out.gathering += SC;
            else if (c.gone && !c.byCar && c.bus) out.onBus += SC;
            if (c.camp) out.atCamp += SC;
            if (c.registered) out.registered += SC;
        }
        for (const E of this.evacs.values()) out.villages.push({ name: E.name, buses: E.buses, trips: E.trips, arrived: E.arrived, byCar: E.byCar });
        return out;
    }

    // ------------------------------------------------------------ per frame
    _hit(h) {
        const v = h.v, lvl = v.hit(h.p, h.ps, this.t, this.fx);
        if (lvl >= 3) { this.stats.wrecked++; if (v.incident) v.incident.units = v.incident.units.filter(u => u !== v); }
        else if (lvl === 2) this.stats.damaged = (this.stats.damaged || 0) + 1;
        // people in a civilian car: they get out and run, or are hurt
        if (v.civil && lvl >= 2 && !v.emptied && this.civ && this.civ.spawnPerson) {
            v.emptied = true;
            const n = 1 + (Math.random() < 0.5 ? 1 : 0);
            for (let i = 0; i < n; i++) this.civ.spawnPerson(v.pos.clone().add(V(Math.sin(v.yaw + 1.57) * 2, 0, Math.cos(v.yaw + 1.57) * 2)), h.p, lvl >= 3 ? (Math.random() < 0.6 ? 'hurt' : 'dead') : 'flee', this.nameAt(v.pos));
        }
    }
    update(dt, t) {
        this.t = t;
        for (let i = this.hits.length - 1; i >= 0; i--) if (this.hits[i].at <= t) { this._hit(this.hits[i]); this.hits.splice(i, 1); }
        this.fac.update(dt, t);
        if (t - this._tickT > 0.5) { this._tickT = t; this._tick(); }
        for (let i = this.pending.length - 1; i >= 0; i--) {
            const p = this.pending[i]; if (p.at > t) continue;
            this.pending.splice(i, 1);
            if (p.bus) this._goBus(p); else if (p.car) this._goCar(p); else this._go(p);
        }
        for (const v of this.list) {
            if (!v.moving && !v.wrecked) {
                if (v.next && t >= v.waitT) { const f = v.next; v.next = null; f(); }
                else if (v.civil && t >= (v.waitT || 0)) this._wander(v);
                // units go home once an incident is old and quiet
                else if (v.onScene && v.kind !== 'ambulance' && (v.incident ? this.t - v.incident.t > 240 : v.marshal && this.t - v.marshal.t0 > 300)) { v.marshal = null; this._home(v); }
            }
            v.update(dt, t, this.list);
        }
    }
    // what is on the scene of the latest incident, for the news and the HUD
    sceneCount() {
        const I = this.incidents[this.incidents.length - 1], c = { police: 0, ambulance: 0, damkar: 0, sar: 0, army: 0, bus: 0, total: 0 };
        if (!I) return c;
        for (const v of I.units) if (!v.wrecked && v.kind) { const k = v.kind === 'jeep' ? 'army' : v.kind; c[k] = (c[k] || 0) + 1; c.total++; }
        return c;
    }
    latest() { return this.incidents[this.incidents.length - 1] || null; }
    // the vehicle nearest to a point that is on the move with its lights on (for the crews to film)
    busiest(p, r = 700) {
        let best = null, bd = r;
        for (const v of this.list) { if (v.wrecked || v.civil || v.idle) continue; const d = Math.hypot(v.pos.x - p.x, v.pos.z - p.z); if (d < bd) { bd = d; best = v; } }
        return best;
    }
    reset() {
        for (const v of this.list) v.dispose();
        this.list.length = 0; this.pending.length = 0; this.incidents.length = 0; this.hits.length = 0; this.evacs.clear(); this.fac.clearBlocks();
        for (const k in this.stats) this.stats[k] = 0;
        if (this.civ && this.civ.clearWorkers) this.civ.clearWorkers();
        this._parked(); this._traffic(this.low ? 6 : 12);
    }
}
