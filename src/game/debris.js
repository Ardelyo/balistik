import * as THREE from 'three';
import { CFG, gnd, rand } from './config.js';
import { FX } from './particles.js';

// Rigid-body-ish debris: ballistic flight, quadratic drag, tumbling,
// ground contact with restitution + friction, sleeping. One InstancedMesh per
// material, so even hundreds of chunks cost only a few draw calls.

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();

class DebrisPool {
    constructor(scene, geo, mat, max, shadows) {
        this.mesh = new THREE.InstancedMesh(geo, mat, max);
        this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.mesh.castShadow = shadows; this.mesh.receiveShadow = shadows;
        this.mesh.frustumCulled = false;
        this.max = max; this.cursor = 0;
        this.items = Array.from({ length: max }, () => ({
            alive: false, sleep: false, p: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion(),
            w: new THREE.Vector3(), s: new THREE.Vector3(1, 1, 1), hot: 0, half: 0.5, smokeT: 0,
        }));
        _m.makeScale(0, 0, 0);
        for (let i = 0; i < max; i++) this.mesh.setMatrixAt(i, _m);
        this.mesh.count = max;
        if (mat.vertexColors === false && this.mesh.instanceColor === null) { /* optional colours */ }
        scene.add(this.mesh);
    }
    spawn(p, v, s, hot = 0, color) {
        const it = this.items[this.cursor];
        const idx = this.cursor;
        this.cursor = (this.cursor + 1) % this.max;
        it.alive = true; it.sleep = false; it.p.copy(p); it.v.copy(v); it.s.copy(s);
        it.q.setFromEuler(_e.set(rand(0, 6.3), rand(0, 6.3), rand(0, 6.3)));
        it.w.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(4 + v.length() * 0.15);
        it.hot = hot; it.half = Math.min(s.x, s.y, s.z) * 0.5; it.smokeT = 0;
        if (color) this.mesh.setColorAt(idx, color);
        if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
        return it;
    }
    update(dt) {
        let any = false;
        for (let i = 0; i < this.max; i++) {
            const it = this.items[i];
            if (!it.alive || it.sleep) continue;
            any = true;
            const sp = it.v.length();
            it.v.multiplyScalar(Math.max(0, 1 - 0.0025 * sp * dt / Math.max(0.2, it.half)));
            it.v.y -= CFG.GRAVITY * dt;
            it.p.addScaledVector(it.v, dt);
            _q.setFromEuler(_e.set(it.w.x * dt, it.w.y * dt, it.w.z * dt));
            it.q.multiply(_q);
            const gy = gnd(it.p.x, it.p.z) + it.half;
            if (it.p.y < gy) {
                it.p.y = gy;
                if (it.v.y < 0) it.v.y = -it.v.y * 0.28;
                it.v.x *= 0.55; it.v.z *= 0.55; it.w.multiplyScalar(0.55);
                if (it.v.lengthSq() < 0.6) { it.sleep = true; it.v.set(0, 0, 0); }
                if (sp > 8 && Math.random() < 0.5) FX.smoke.emit({ x: it.p.x, y: it.p.y, z: it.p.z, size: 0.8, size1: 3 + it.half * 4, life: rand(2, 4), a: 0.35, r: 0.55, g: 0.48, b: 0.38, drag: 2, wind: 0.3 });
            }
            if (it.hot > 0) {
                it.hot -= dt;
                it.smokeT += dt;
                if (it.smokeT > 0.05) {
                    it.smokeT = 0;
                    FX.smoke.emit({ x: it.p.x, y: it.p.y, z: it.p.z, size: 0.4 + it.half, size1: 2.5 + it.half * 3, life: rand(2, 5), a: 0.45, r: 0.25, g: 0.23, b: 0.21, drag: 1.5, wind: 0.3, heat: 0.7, cool: 3 });
                    if (Math.random() < 0.5) FX.fire.emit({ x: it.p.x, y: it.p.y, z: it.p.z, size: 0.8 + it.half, size1: 0.2, life: 0.25, heat: 0.9, cool: 3, r: 1, g: 1, b: 1, a: 0.8, drag: 2, wind: 0 });
                }
            }
            _m.compose(it.p, it.q, it.s);
            this.mesh.setMatrixAt(i, _m);
        }
        if (any) this.mesh.instanceMatrix.needsUpdate = true;
    }
}

export class Debris {
    constructor(scene, quality, mats) {
        const sh = quality.shadows;
        const rockGeo = new THREE.IcosahedronGeometry(0.5, 0);
        const boxGeo = new THREE.BoxGeometry(1, 1, 1);
        this.rock = new DebrisPool(scene, rockGeo, mats.rock, Math.floor(quality.debrisMax * 0.45), sh);
        this.concrete = new DebrisPool(scene, boxGeo, mats.concrete, Math.floor(quality.debrisMax * 0.4), sh);
        this.metal = new DebrisPool(scene, boxGeo, mats.metal, Math.floor(quality.debrisMax * 0.25), sh);
    }
    update(dt) { this.rock.update(dt); this.concrete.update(dt); this.metal.update(dt); }
}
