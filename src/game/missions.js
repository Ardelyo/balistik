import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Mission mode: objectives, limited missiles, time limits, civilian protection,
// stars, score and saved progress.
// ---------------------------------------------------------------------------

export const TYPE_NAME = { building: 'GEDUNG', hangar: 'HANGAR', tank: 'TANGKI BBM', radar: 'RADAR', vehicle: 'KENDARAAN' };

// tod: 0 MALAM, 1 FAJAR, 2 SIANG, 3 SENJA
// objective: { compound, type, count: number | 'all' }
// par: thresholds for the 2nd (missiles) and 3rd (time) star
// timeLimit: seconds, 0 = none. civLimit: civilian buildings that may be lost before the
// mission fails (undefined = no limit, but any loss caps the result at one star)
export const MISSIONS = [
    {
        id: 'm1', name: 'LATIHAN TEMBAK', area: 'DEPO ALFA', tod: 2, tutorial: true,
        brief: 'Kenali sistem senjata. Depo Alfa menyimpan bahan bakar untuk konvoi lawan. Hancurkan kedua tangki BBM-nya. Tangki berdiri berdekatan: satu hulu ledak yang tepat bisa menghancurkan keduanya.',
        objectives: [{ compound: 'DEPO ALFA', type: 'tank', count: 'all' }],
        missiles: 4, salvo: 1, par: { missiles: 1, time: 75 }, timeLimit: 0,
    },
    {
        id: 'm2', name: 'BUTAKAN MATA', area: 'RADAR DELTA', tod: 0,
        brief: 'Radar peringatan dini di Radar Delta memantau seluruh sektor. Matikan radar itu sebelum serangan utama. Sasarannya kecil: tembak satu rudal tepat ke radar.',
        objectives: [{ compound: 'RADAR DELTA', type: 'radar', count: 1 }],
        missiles: 3, salvo: 1, par: { missiles: 1, time: 60 }, timeLimit: 0,
    },
    {
        id: 'm3', name: 'SAYAP PATAH', area: 'HANGAR ECHO', tod: 1,
        brief: 'Skuadron lawan bersiap di Hangar Echo. Hancurkan hangar dan tiga kendaraan pendukung sebelum mereka bubar. Kendaraan tersebar: pilih titik bidik dengan cermat.',
        objectives: [{ compound: 'HANGAR ECHO', type: 'hangar', count: 1 }, { compound: 'HANGAR ECHO', type: 'vehicle', count: 3 }],
        missiles: 6, salvo: 1, par: { missiles: 3, time: 90 }, timeLimit: 180,
    },
    {
        id: 'm4', name: 'PRESISI', area: 'DEPO ALFA', tod: 3, civLimit: 0,
        brief: 'Komando lawan bersembunyi di gedung-gedung Depo Alfa. Desa Sukamaju berada tepat di sebelahnya (hijau di peta). Hancurkan dua gedung tanpa merobohkan satu pun rumah warga, atau misi gagal.',
        objectives: [{ compound: 'DEPO ALFA', type: 'building', count: 2 }],
        missiles: 5, salvo: 1, par: { missiles: 2, time: 100 }, timeLimit: 0,
    },
    {
        id: 'm5', name: 'API DI KILANG', area: 'KILANG CHARLIE', tod: 0, civLimit: 1,
        brief: 'Kilang Charlie memasok bahan bakar seluruh front. Hancurkan keempat tangki dan radar pelindungnya dalam empat menit. Desa Karangsari berada di dekat kilang: lindungi warga.',
        objectives: [{ compound: 'KILANG CHARLIE', type: 'tank', count: 'all' }, { compound: 'KILANG CHARLIE', type: 'radar', count: 1 }],
        missiles: 8, salvo: 1, par: { missiles: 3, time: 110 }, timeLimit: 240,
    },
    {
        id: 'm6', name: 'BADAI BAJA', area: 'TIGA SEKTOR', tod: 0,
        brief: 'Serangan terkoordinasi. Dalam lima menit, hancurkan hangar Pangkalan Bravo, radar Gudang Foxtrot, dan dua gedung di Radar Delta. Bagi peluncur Anda: pilih sasaran baru selagi rudal sebelumnya masih terbang.',
        objectives: [
            { compound: 'PANGKALAN BRAVO', type: 'hangar', count: 1 },
            { compound: 'GUDANG FOXTROT', type: 'radar', count: 1 },
            { compound: 'RADAR DELTA', type: 'building', count: 2 },
        ],
        missiles: 9, salvo: 1, par: { missiles: 5, time: 140 }, timeLimit: 300,
    },
];

// ---------------------------------------------------------------- saved progress
const KEY = 'balistik.missions';
export function loadProgress() {
    try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
}
function saveProgress(p) { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* storage full or blocked */ } }
export function isUnlocked(i, prog = loadProgress()) { return i === 0 || (prog[MISSIONS[i - 1].id] && prog[MISSIONS[i - 1].id].stars > 0); }
export function totalStars(prog = loadProgress()) { return MISSIONS.reduce((a, m) => a + ((prog[m.id] && prog[m.id].stars) || 0), 0); }

export function objectiveLabel(o, need) {
    const n = o.count === 'all' ? 'SEMUA' : need;
    return `${n} ${TYPE_NAME[o.type]} · ${o.compound}`;
}
export function fmtTime(s) { s = Math.max(0, Math.floor(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }

// ---------------------------------------------------------------- a running mission
export class MissionRun {
    constructor(def, targets, now) {
        this.def = def;
        this.index = MISSIONS.indexOf(def);
        this.t0 = now; this.time = 0;
        this.used = 0;
        this.status = 'RUNNING'; this.reason = '';
        this.endT = null;      // time the outcome was decided
        this.idleT = 0;        // time with no missiles left and nothing in the air
        this.objectives = def.objectives.map(o => {
            const comp = targets.compounds.find(c => c.name === o.compound);
            const list = comp ? comp.structures.filter(s => s.type === o.type) : [];
            const need = o.count === 'all' ? list.length : Math.min(o.count, list.length);
            return { ...o, list, need, label: objectiveLabel(o, need), done: 0 };
        });
        this.targetSet = new Set(this.objectives.flatMap(o => o.list));
        this.civilian = targets.structures.filter(s => s.civilian);
        this.civLost = 0;
    }

    get ammo() { return this.def.missiles - this.used; }
    get complete() { return this.objectives.every(o => o.done >= o.need); }
    isObjective(s) { return this.targetSet.has(s); }
    // an objective structure that still has to go
    isOpenTarget(s) { return s.alive && this.objectives.some(o => o.done < o.need && o.list.includes(s)); }

    spend(n) { this.used += n; }

    // ctx: { now, inFlight, queued, lastImpactT }
    update(ctx) {
        for (const o of this.objectives) o.done = o.list.filter(s => !s.alive).length;
        this.civLost = this.civilian.filter(s => !s.alive).length;
        if (this.status !== 'RUNNING') return this.status;
        this.time = ctx.now - this.t0;
        const d = this.def;
        if (this.complete) return this._end('SUCCESS', 'SEMUA SASARAN HANCUR', ctx.now);
        if (d.civLimit !== undefined && this.civLost > d.civLimit) return this._end('FAIL', 'KORBAN SIPIL MELEBIHI BATAS', ctx.now);
        if (d.timeLimit && this.time > d.timeLimit) return this._end('FAIL', 'WAKTU HABIS', ctx.now);
        // out of missiles: give the last impacts a few seconds to finish collapsing buildings
        if (this.ammo <= 0 && ctx.inFlight === 0 && ctx.queued === 0) {
            this.idleT = ctx.lastImpactT !== null ? ctx.now - ctx.lastImpactT : this.idleT + 0.1;
            if (this.idleT > 7) return this._end('FAIL', 'RUDAL HABIS', ctx.now);
        }
        return this.status;
    }

    _end(status, reason, now) {
        this.status = status; this.reason = reason; this.endT = now;
        if (status === 'SUCCESS') this.result = this._score();
        return status;
    }

    _score() {
        const d = this.def;
        const stars = [true, this.used <= d.par.missiles, this.time <= d.par.time];
        let n = stars.filter(Boolean).length;
        if (this.civLost > 0) n = 1;  // civilian losses cap the grade
        const score = Math.max(0, Math.round(1000 + 200 * this.ammo + Math.max(0, d.par.time * 1.5 - this.time) * 4 - 500 * this.civLost));
        const prog = loadProgress();
        const prev = prog[d.id] || { stars: 0, score: 0, time: null };
        const best = { stars: Math.max(prev.stars, n), score: Math.max(prev.score, score), time: prev.time === null ? this.time : Math.min(prev.time, this.time) };
        prog[d.id] = best;
        saveProgress(prog);
        return { stars: n, criteria: stars, score, record: score > prev.score, prevBest: prev.score };
    }
}

// ---------------------------------------------------------------- 3D objective markers
// A chevron that floats above every objective still standing, readable at any range.
function chevronTexture() {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d');
    g.strokeStyle = '#ff3b1f'; g.lineWidth = 6; g.lineJoin = 'miter';
    g.shadowColor = 'rgba(0,0,0,0.8)'; g.shadowBlur = 4;
    g.beginPath(); g.moveTo(12, 14); g.lineTo(32, 40); g.lineTo(52, 14); g.stroke();
    g.beginPath(); g.moveTo(20, 30); g.lineTo(32, 46); g.lineTo(44, 30); g.stroke();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    return t;
}

export class ObjectiveMarkers {
    constructor(scene) {
        this.scene = scene;
        this.mat = new THREE.SpriteMaterial({ map: chevronTexture(), depthTest: false, depthWrite: false, transparent: true, sizeAttenuation: false, toneMapped: false });
        this.items = [];
    }
    set(run) {
        this.clear();
        if (!run) return;
        for (const s of run.targetSet) {
            const sp = new THREE.Sprite(this.mat);
            sp.renderOrder = 999;
            sp.scale.set(0.032, 0.032, 1);
            this.scene.add(sp);
            this.items.push({ s, sp });
        }
        this.run = run;
    }
    clear() { for (const it of this.items) this.scene.remove(it.sp); this.items = []; this.run = null; }
    update(t) {
        for (const it of this.items) {
            const open = this.run.isOpenTarget(it.s);
            it.sp.visible = open;
            if (open) it.sp.position.set(it.s.center.x, it.s.box.max.y + 7 + Math.sin(t * 3) * 1.2, it.s.center.z);
        }
    }
}
