import * as THREE from 'three';
import { gnd } from './config.js';
import { Roads, PLACES } from './roads.js';
import { Facilities } from './facilities.js';
import { Vehicle } from './vehicles.js';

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
        this.stats = { units: 0, police: 0, ambulance: 0, damkar: 0, sar: 0, army: 0, bus: 0, trips: 0, evac: 0, toHospital: 0, blocks: 0, wrecked: 0 };
        this.low = !!opts.low;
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
    onBlast(p, power = 1) {
        const near = this.nameAt(p);
        // vehicles caught in it
        for (const v of this.list) {
            const d = Math.hypot(v.pos.x - p.x, v.pos.z - p.z);
            if (d < 45 * Math.sqrt(power)) { if (!v.wrecked) { v.wreck(); this.stats.wrecked++; } }
            else if (v.civil && d < 500 && v.moving) { v.path = null; v.v = 0; v.waitT = this.t + rnd(2, 5); }
        }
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
            for (let i = 0; i < (this.low ? Math.ceil(n / 2) : n); i++) this.civ.responder(k, v.pos.clone().add(V(Math.sin(v.yaw + 1.6) * 2.5, 0, Math.cos(v.yaw + 1.6) * 2.5)), I.p);
        }
        if (v.kind === 'police') {
            v.sirens = true;
            // close the road: a roadblock just past the car, across the road
            const d = V(I.p.x - v.pos.x, 0, I.p.z - v.pos.z).normalize();
            this.fac.roadblock(v.pos.clone().addScaledVector(d, 7), d); this.stats.blocks++;
        } else if (v.kind === 'ambulance') {
            // load casualties, then drive them to the hospital and come back
            v.waitT = this.t + rnd(10, 18); v.next = () => {
                v.sirens = true;
                const h = this.fac.spots.rsud;
                v.drive(this.roads.route(v.pos, V(h.x + Math.random() * 6, gnd(h.x, h.z), h.z)), UNIT.ambulance.v, () => {
                    this.stats.trips++; this.stats.toHospital += 1 + Math.floor(Math.random() * 3);
                    v.waitT = this.t + rnd(6, 10); v.next = () => { if (this.t - I.t < 300) { const s = this._sceneSpot(I, 'ambulance', 0); v.drive(this.roads.route(v.pos, s), UNIT.ambulance.v, () => this._arrived(v)); } else this._home(v); };
                });
            };
        } else if (v.kind === 'army' || v.kind === 'jeep') { v.sirens = false; }
    }
    _home(v) {
        const b = PLACES[v.home || UNIT[v.kind].base]; v.sirens = false; v.onScene = false;
        v.drive(this.roads.route(v.pos, V(b.x + rnd(-6, 6), gnd(b.x, b.z), b.z + rnd(-6, 6))), 11, () => { v.idle = true; v.incident = null; });
    }
    _evacuate(village, I, n = 2, now = false) {
        for (let i = 0; i < n; i++) this.pending.push({ at: this.t + (now ? 0.5 + i * 2 : rnd(...UNIT.bus.delay) + i * 4), bus: village, I });
    }
    _goBus(item) {
        const v = this._take('bus'), C = item.bus;
        v.sirens = false; v.kind = 'bus'; this.stats.bus++; this.stats.units++;
        if (item.I) item.I.units.push(v);
        // the bus stops on the road at the edge of the village
        const node = this.roads.nearestNode(V(C.x, 0, C.z));
        const stop = node.p.clone().lerp(V(C.x, node.p.y, C.z), 0.6);
        v.drive(this.roads.route(v.pos, stop), UNIT.bus.v, () => {
            v.waitT = this.t + rnd(10, 16);
            // residents walk to the bus (Civilians handles who is still out)
            if (this.civ && this.civ.board) this.civ.board(C, stop);
            v.next = () => {
                const load = 25 + Math.floor(Math.random() * 20);
                const s = this.fac.spots.posko;
                v.drive(this.roads.route(v.pos, V(s.x, gnd(s.x, s.z), s.z)), UNIT.bus.v, () => { this.stats.evac += load; v.idle = true; v.waitT = 0; });
            };
        });
    }

    // ------------------------------------------------------------ per frame
    update(dt, t) {
        this.t = t;
        for (let i = this.pending.length - 1; i >= 0; i--) {
            const p = this.pending[i]; if (p.at > t) continue;
            this.pending.splice(i, 1);
            if (p.bus) this._goBus(p); else this._go(p);
        }
        for (const v of this.list) {
            if (!v.moving && !v.wrecked) {
                if (v.next && t >= v.waitT) { const f = v.next; v.next = null; f(); }
                else if (v.civil && t >= (v.waitT || 0)) this._wander(v);
                // units go home once an incident is old and quiet
                else if (v.onScene && v.kind !== 'ambulance' && this.t - v.incident.t > 240) this._home(v);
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
        this.list.length = 0; this.pending.length = 0; this.incidents.length = 0; this.fac.clearBlocks();
        for (const k in this.stats) this.stats[k] = 0;
        if (this.civ && this.civ.clearWorkers) this.civ.clearWorkers();
        this._parked(); this._traffic(this.low ? 6 : 12);
    }
}
