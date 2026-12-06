import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { gnd, rand } from './config.js';

// ---------------------------------------------------------------------------
// Scanned props from Poly Haven (CC0): sandbags (cement_bag) and fuel drums (Barrel_01).
// Each model becomes one InstancedMesh, so a few hundred bags cost one draw call.
//  - revetment(x, z, r, arc, facing, layers): a curved sandbag wall around a position, its
//    open side facing away from the threat
//  - drums(x, z, n): a cluster of fuel drums
// ---------------------------------------------------------------------------

const BASE = (import.meta.env.BASE_URL || '/') + 'assets/models/';
const BAG_SCALE = 1.6;     // bulk sandbags (~0.75 × 1.1 m) rather than hand-filled ones

function loadModel(url) {
    return new Promise((res, rej) => new GLTFLoader().load(url, (g) => {
        // one mesh per model: bake its node transform into the geometry
        let mesh = null;
        g.scene.updateMatrixWorld(true);
        g.scene.traverse(o => { if (o.isMesh && !mesh) mesh = o; });
        const geo = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
        res({ geo, mat: mesh.material });
    }, undefined, rej));
}

export class Props {
    constructor(scene, opts = {}) {
        this.scene = scene;
        this.shadows = !!opts.shadows;
        this.layersMax = opts.low ? 1 : 3;
        this.bags = []; this.drumList = [];
        this.ready = Promise.all([
            loadModel(BASE + 'cement_bag/cement_bag_1k.gltf'),
            loadModel(BASE + 'Barrel_01/Barrel_01_1k.gltf'),
        ]).then(([bag, drum]) => { this.bag = bag; this.drum = drum; }).catch(e => { console.warn('props failed', e); });
    }

    revetment(x, z, r, arc = Math.PI * 1.2, facing = -Math.PI / 2, layers = 2) {
        layers = Math.min(layers, this.layersMax);
        const len = 0.7 * BAG_SCALE * 0.95;
        const n = Math.max(3, Math.round(arc * r / len));
        for (let L = 0; L < layers; L++) {
            const off = L % 2 ? 0.5 : 0;   // running bond: each course offset by half a bag
            for (let i = 0; i < n - (L % 2); i++) {
                const a = facing - arc / 2 + (i + 0.5 + off) / n * arc;
                const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
                this.bags.push({ x: px, z: pz, y: L * 0.17 * BAG_SCALE, yaw: -a + rand(-0.05, 0.05), tilt: rand(-0.04, 0.04) });
            }
        }
    }

    drums(x, z, n = 6) {
        for (let i = 0; i < n; i++) {
            const a = i * 2.39996, r = 0.62 * Math.sqrt(i + 0.5);
            this.drumList.push({ x: x + Math.cos(a) * r, z: z + Math.sin(a) * r, yaw: rand(0, 6.28), tilt: Math.random() < 0.15 ? rand(0.05, 0.12) : 0 });
        }
    }

    // build the instanced meshes once every placement is queued
    async build() {
        await this.ready;
        if (!this.bag) return;
        const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();
        const make = (model, list, scale, place) => {
            if (!list.length) return null;
            const im = new THREE.InstancedMesh(model.geo, model.mat, list.length);
            list.forEach((o, i) => {
                place(o, p, e);
                q.setFromEuler(e); s.setScalar(scale);
                im.setMatrixAt(i, m4.compose(p, q, s));
            });
            im.castShadow = this.shadows; im.receiveShadow = this.shadows;
            im.computeBoundingSphere();
            this.scene.add(im);
            return im;
        };
        this.bagMesh = make(this.bag, this.bags, BAG_SCALE, (o, P, E) => { P.set(o.x, gnd(o.x, o.z) - 0.05 + o.y, o.z); E.set(o.tilt, o.yaw, 0); });
        this.drumMesh = make(this.drum, this.drumList, 1, (o, P, E) => { P.set(o.x, gnd(o.x, o.z) - 0.02, o.z); E.set(o.tilt, o.yaw, 0); });
    }
}
