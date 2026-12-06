import * as THREE from 'three';
import { CFG, gnd, airDensity, windAt, rand } from './config.js';
import { FX } from './particles.js';

// ---------------------------------------------------------------------------
// Cluster bomblets. The dispenser RV opens above the aim point; each bomblet leaves with the
// carrier's velocity plus an ejection kick, a ribbon stabiliser gives it high drag so the
// pattern spreads and the bomblets fall steeply. They detonate on contact with the ground or a
// structure (one InstancedMesh for all of them).
// ---------------------------------------------------------------------------
const MAX = 96;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(1, 1, 1), _p = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const _w = { x: 0, y: 0, z: 0 };

export class Submunitions {
    constructor(scene, onDetonate) {
        const geo = new THREE.CylinderGeometry(0.09, 0.09, 0.32, 8);
        const mat = new THREE.MeshStandardMaterial({ color: 0x8a7a2a, roughness: 0.6, metalness: 0.4 });
        this.mesh = new THREE.InstancedMesh(geo, mat, MAX);
        this.mesh.count = 0; this.mesh.frustumCulled = false; this.mesh.castShadow = true;
        scene.add(this.mesh);
        this.list = [];
        this.onDetonate = onDetonate;   // (point, bomblet, hit) => void
    }

    get active() { return this.list.length; }

    // carrier position/velocity, spec.cluster: { count, spread, W, scale }
    dispense(p, v, C, hitTest) {
        this.hitTest = hitTest;
        // fairing pop: a puff and a few bright fragments
        for (let i = 0; i < 12; i++) FX.smoke.emit({ x: p.x, y: p.y, z: p.z, vx: v.x * 0.3 + rand(-6, 6), vy: v.y * 0.3 + rand(-6, 6), vz: v.z * 0.3 + rand(-6, 6), size: 0.8, size1: 5, life: rand(3, 6), a: 0.5, r: 0.8, g: 0.79, b: 0.76, drag: 1.5, wind: 0.3 });
        for (let i = 0; i < 14; i++) FX.spark.emit({ x: p.x, y: p.y, z: p.z, vx: rand(-20, 20), vy: rand(-20, 20), vz: rand(-20, 20), size: 0.3, size1: 0.05, life: rand(0.2, 0.5), heat: 1, cool: 2, r: 1, g: 1, b: 1, a: 1, drag: 1.5, wind: 0 });
        for (let i = 0; i < C.count && this.list.length < MAX; i++) {
            const th = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * C.spread;
            this.list.push({
                p: new THREE.Vector3(p.x, p.y, p.z),
                v: new THREE.Vector3(v.x * 0.85 + Math.cos(th) * r, v.y * 0.85 + rand(-2, 2), v.z * 0.85 + Math.sin(th) * r),
                spin: rand(8, 20), ang: rand(0, 6), W: C.W, S: C.scale, delay: rand(0, 0.08),
            });
        }
    }

    update(dt, t) {
        let n = 0;
        for (let i = this.list.length - 1; i >= 0; i--) {
            const b = this.list[i];
            // high-drag ribbon: terminal velocity of a few tens of m/s
            // drag acts on the velocity relative to the air: the pattern drifts downwind
            windAt(b.p.y, t, _w, b.p.x, b.p.z);
            const rx = b.v.x - _w.x, ry = b.v.y - _w.y, rz = b.v.z - _w.z;
            const k = 0.012 * airDensity(b.p.y) * Math.sqrt(rx * rx + ry * ry + rz * rz);
            b.v.x -= rx * k * dt; b.v.z -= rz * k * dt;
            b.v.y -= (CFG.GRAVITY + ry * k) * dt;
            _a.copy(b.p);
            b.p.addScaledVector(b.v, dt);
            b.ang += b.spin * dt;
            const hit = this.hitTest ? this.hitTest(_a, b.p, null) : null;
            if (hit || b.p.y <= gnd(b.p.x, b.p.z)) {
                const pt = hit ? hit.point.clone() : b.p.clone().setY(gnd(b.p.x, b.p.z));
                this.list.splice(i, 1);
                this.onDetonate(pt, b, hit);
                continue;
            }
        }
        for (const b of this.list) {
            _q.setFromUnitVectors(UP, _b.copy(b.v).normalize());
            _m.compose(b.p, _q, _s);
            this.mesh.setMatrixAt(n++, _m);
        }
        this.mesh.count = n;
        this.mesh.instanceMatrix.needsUpdate = true;
    }
}
