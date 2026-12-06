import * as THREE from 'three';
import { gnd } from './config.js';

// ---------------------------------------------------------------------------
// Roads: the network that ambulances, fire engines, police, the SAR team, army trucks,
// evacuation buses and ordinary traffic drive on.
//
// A small graph of places (the battery, the villages, the military sites, the hospital, the
// evacuation camp, the police and SAR posts, the barracks, the towns in the south) joined by
// two-lane roads. Each road is a polyline sampled every few metres that follows the ground and
// bends gently; it is drawn as an asphalt ribbon with edge lines and a dashed centre line, and
// re-laid on the ground when craters change it. Vehicles ask for a route between two points:
// off-road to the nearest junction, along the shortest roads, off-road again to the end.
// ---------------------------------------------------------------------------

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const LANE = 1.9;            // metres from the centre line to the middle of a lane
const WIDTH = 7.4;

// places on the map (x, z) and what they are
export const PLACES = {
    battery: { x: -3, z: 95, name: 'BATERAI RUDAL' },
    hub: { x: 10, z: 175, name: 'SIMPANG TENGAH' },
    rsud: { x: 255, z: 265, name: 'RSUD UTARA', kind: 'hospital' },
    posko: { x: -255, z: 270, name: 'POSKO PENGUNGSIAN SELATAN', kind: 'camp' },
    polsek: { x: 130, z: 160, name: 'POLSEK SIMPANG', kind: 'police' },
    sar: { x: -125, z: 165, name: 'POS SAR GABUNGAN', kind: 'sar' },
    barak: { x: -215, z: 55, name: 'MARKAS BATALYON', kind: 'army' },
    jn: { x: 60, z: -150, name: 'SIMPANG UTARA' },
    jne: { x: 330, z: -420, name: '' },
    jnw: { x: -330, z: -380, name: '' },
    sukamaju: { x: 300, z: -760, name: 'DESA SUKAMAJU', kind: 'village' },
    karangsari: { x: 610, z: -330, name: 'DESA KARANGSARI', kind: 'village' },
    alfa: { x: 180, z: -880, name: 'DEPO ALFA' },
    charlie: { x: 720, z: -480, name: 'KILANG CHARLIE' },
    bravo: { x: -620, z: -700, name: 'PANGKALAN BRAVO' },
    foxtrot: { x: -1050, z: -260, name: 'GUDANG FOXTROT' },
    delta: { x: -260, z: -1280, name: 'RADAR DELTA' },
    echo: { x: 900, z: -1150, name: 'HANGAR ECHO' },
    js: { x: 15, z: 470, name: 'SIMPANG SELATAN' },
    garuda: { x: 30, z: 380, name: 'PANGKALAN GARUDA' },
    surya: { x: -430, z: 650, name: 'KOTA SURYA', kind: 'town' },
    bahari: { x: 470, z: 730, name: 'KOTA BAHARI', kind: 'town' },
};
const LINKS = [
    ['battery', 'hub'], ['hub', 'polsek'], ['polsek', 'rsud'], ['hub', 'sar'], ['sar', 'posko'], ['sar', 'barak'], ['barak', 'battery'],
    ['hub', 'jn'], ['jn', 'jne'], ['jn', 'jnw'], ['jne', 'sukamaju'], ['jne', 'karangsari'], ['sukamaju', 'alfa'], ['karangsari', 'charlie'],
    ['charlie', 'echo'], ['jnw', 'bravo'], ['bravo', 'foxtrot'], ['bravo', 'delta'], ['alfa', 'delta'],
    ['hub', 'garuda'], ['garuda', 'js'], ['js', 'surya'], ['js', 'bahari'], ['posko', 'surya'], ['rsud', 'bahari'],
];

// a path along a polyline: position and heading at a distance s
export class Path {
    constructor(pts) {
        this.pts = pts; this.cum = [0];
        for (let i = 1; i < pts.length; i++) this.cum.push(this.cum[i - 1] + pts[i].distanceTo(pts[i - 1]));
        this.len = this.cum[this.cum.length - 1];
    }
    at(s, out, tan) {
        const P = this.pts, C = this.cum;
        if (s <= 0 || P.length < 2) { out.copy(P[0]); if (tan && P.length > 1) tan.subVectors(P[1], P[0]).normalize(); return out; }
        if (s >= this.len) { out.copy(P[P.length - 1]); if (tan) tan.subVectors(P[P.length - 1], P[P.length - 2]).normalize(); return out; }
        let lo = 0, hi = C.length - 1;
        while (hi - lo > 1) { const m = (lo + hi) >> 1; if (C[m] <= s) lo = m; else hi = m; }
        const u = (s - C[lo]) / Math.max(1e-6, C[hi] - C[lo]);
        out.lerpVectors(P[lo], P[hi], u);
        if (tan) tan.subVectors(P[hi], P[lo]).normalize();
        return out;
    }
}

function asphalt() {
    const c = document.createElement('canvas'); c.width = 64; c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = '#3a3a3c'; g.fillRect(0, 0, 64, 256);
    for (let i = 0; i < 1400; i++) { const v = 42 + Math.random() * 34; g.fillStyle = `rgb(${v},${v},${v + 2})`; g.fillRect(Math.random() * 64, Math.random() * 256, 1.3, 1.3); }
    g.fillStyle = 'rgba(22,22,24,.22)'; g.fillRect(10, 0, 9, 256); g.fillRect(45, 0, 9, 256);
    g.fillStyle = 'rgba(232,230,220,.8)'; g.fillRect(2, 0, 2, 256); g.fillRect(60, 0, 2, 256);
    g.fillStyle = 'rgba(240,240,232,.85)'; g.fillRect(31, 0, 2, 110);
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    return t;
}

export class Roads {
    constructor(scene, terrain) {
        this.scene = scene; this.terrain = terrain || null;
        this.nodes = {};
        for (const [k, p] of Object.entries(PLACES)) this.nodes[k] = { id: k, p: V(p.x, gnd(p.x, p.z), p.z), name: p.name, kind: p.kind || '', adj: [] };
        this.edges = [];
        for (const [a, b] of LINKS) this._edge(a, b);
        this.mat = new THREE.MeshStandardMaterial({ map: asphalt(), roughness: 0.9, metalness: 0, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, side: THREE.DoubleSide });
        this.shoulder = new THREE.MeshStandardMaterial({ color: 0x7d705c, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide });
        this.group = new THREE.Group(); scene.add(this.group);
        for (const e of this.edges) this._mesh(e);
    }
    _edge(a, b) {
        const A = this.nodes[a].p, B = this.nodes[b].p;
        const d = Math.hypot(B.x - A.x, B.z - A.z), n = Math.max(2, Math.ceil(d / 3.5));
        const nx = -(B.z - A.z) / d, nz = (B.x - A.x) / d;
        // gentle bends: a smooth sideways wander that is zero at both ends
        const amp = Math.min(40, d * 0.06), ph = Math.random() * 6, k = 1 + Math.floor(Math.random() * 2);
        const pts = [];
        for (let i = 0; i <= n; i++) {
            const u = i / n, w = Math.sin(Math.PI * u) * Math.sin(Math.PI * u * k + ph) * amp;
            const x = A.x + (B.x - A.x) * u + nx * w, z = A.z + (B.z - A.z) * u + nz * w;
            pts.push(V(x, gnd(x, z), z));
        }
        const e = { a, b, pts, path: new Path(pts), closed: 0 };
        this.edges.push(e);
        this.nodes[a].adj.push({ e, to: b, fwd: true }); this.nodes[b].adj.push({ e, to: a, fwd: false });
    }
    // the height of the drawn terrain (its 14 m triangles), not the smooth height field: the
    // asphalt has to lie on the triangles or it disappears under them on every slope
    hy(x, z) {
        const T = this.terrain; if (!T || !T.geo) return gnd(x, z);
        const p = T.geo.attributes.position, seg = T.seg, S = p.getX(seg) - p.getX(0), st = S / seg, x0 = p.getX(0), z0 = p.getZ(0);
        const fx = (x - x0) / st, fz = (z - z0) / st;
        const ix = Math.min(seg - 1, Math.max(0, Math.floor(fx))), iz = Math.min(seg - 1, Math.max(0, Math.floor(fz)));
        const u = fx - ix, v = fz - iz, a = iz * (seg + 1) + ix, b = a + seg + 1, c = b + 1, d = a + 1;
        const ha = p.getY(a), hb = p.getY(b), hc = p.getY(c), hd = p.getY(d);
        return u + v <= 1 ? ha + (hd - ha) * u + (hb - ha) * v : hc + (hb - hc) * (1 - u) + (hd - hc) * (1 - v);
    }
    _ribbon(e, half, lift) {
        const P = e.pts, n = P.length, C = 3, pos = new Float32Array(n * C * 3), uv = new Float32Array(n * C * 2), idx = [];
        let along = 0;
        for (let i = 0; i < n; i++) {
            const a = P[Math.max(0, i - 1)], b = P[Math.min(n - 1, i + 1)];
            let tx = b.x - a.x, tz = b.z - a.z; const L = Math.hypot(tx, tz) || 1; tx /= L; tz /= L;
            if (i > 0) along += P[i].distanceTo(P[i - 1]);
            for (let s = 0; s < C; s++) {
                const sg = s / (C - 1) * 2 - 1, x = P[i].x - tz * half * sg, z = P[i].z + tx * half * sg;
                pos.set([x, this.hy(x, z) + lift, z], (i * C + s) * 3);
                uv.set([s / (C - 1), along / 18], (i * C + s) * 2);
            }
            if (i < n - 1) for (let s = 0; s < C - 1; s++) { const q = i * C + s; idx.push(q, q + C, q + 1, q + 1, q + C, q + C + 1); }
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
        g.setIndex(idx); g.computeVertexNormals();
        return g;
    }
    _mesh(e) {
        e.mesh = new THREE.Mesh(this._ribbon(e, WIDTH / 2, 0.22), this.mat); e.mesh.receiveShadow = true;
        e.sh = new THREE.Mesh(this._ribbon(e, WIDTH / 2 + 1.4, 0.12), this.shoulder); e.sh.receiveShadow = true;
        this.group.add(e.sh, e.mesh);
    }
    // a crater changed the ground: lay the roads near it on the new surface
    relay(p, r) {
        for (const e of this.edges) {
            if (!e.pts.some(q => Math.hypot(q.x - p.x, q.z - p.z) < r + 20)) continue;
            for (const q of e.pts) q.y = gnd(q.x, q.z);
            e.path = new Path(e.pts);
            for (const m of [e.mesh, e.sh]) { m.geometry.dispose(); this.group.remove(m); }
            this._mesh(e);
        }
    }

    // ------------------------------------------------------------ routing
    nearestNode(p, filter) {
        let best = null, bd = 1e12;
        for (const n of Object.values(this.nodes)) { if (filter && !filter(n)) continue; const d = (n.p.x - p.x) ** 2 + (n.p.z - p.z) ** 2; if (d < bd) { bd = d; best = n; } }
        return best;
    }
    // shortest node sequence (Dijkstra on a tiny graph); closed roads cost a lot
    _nodes(a, b) {
        const dist = { [a]: 0 }, prev = {}, done = new Set();
        while (true) {
            let u = null, ud = Infinity;
            for (const k in dist) if (!done.has(k) && dist[k] < ud) { ud = dist[k]; u = k; }
            if (u == null || u === b) break;
            done.add(u);
            for (const { e, to } of this.nodes[u].adj) {
                const w = ud + e.path.len * (e.closed ? 6 : 1);
                if (w < (dist[to] ?? Infinity)) { dist[to] = w; prev[to] = { u, e }; }
            }
        }
        const seq = []; let k = b;
        while (k !== a && prev[k]) { seq.unshift(prev[k]); k = prev[k].u; }
        return k === a ? seq : null;
    }
    // a drivable polyline from point A to point B, on the right-hand lane
    route(A, B, side = 1) {
        const na = this.nearestNode(A), nb = this.nearestNode(B);
        const pts = [A.clone()];
        const seq = na.id === nb.id ? [] : (this._nodes(na.id, nb.id) || []);
        let at = na.id;
        if (!seq.length) pts.push(na.p.clone());
        for (const { u, e } of seq) {
            const fwd = e.a === u, src = fwd ? e.pts : e.pts.slice().reverse();
            // keep to the lane: offset each point sideways (Indonesia drives on the left)
            for (let i = 0; i < src.length; i++) {
                const a = src[Math.max(0, i - 1)], b = src[Math.min(src.length - 1, i + 1)];
                let tx = b.x - a.x, tz = b.z - a.z; const L = Math.hypot(tx, tz) || 1; tx /= L; tz /= L;
                const x = src[i].x + tz * LANE * side, z = src[i].z - tx * LANE * side;
                pts.push(V(x, gnd(x, z), z));
            }
            at = fwd ? e.b : e.a;
        }
        pts.push(B.clone());
        // drop points that double back at the start and the end (joining the road)
        return new Path(simplify(pts));
    }
    nodeOf(id) { return this.nodes[id]; }
}
function simplify(pts) {
    const out = [pts[0]];
    for (let i = 1; i < pts.length; i++) if (pts[i].distanceTo(out[out.length - 1]) > 1.5) out.push(pts[i]);
    return out;
}
