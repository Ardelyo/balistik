import * as THREE from 'three';
import { gnd } from '../game/config.js';

// The car around the cinematic dashcam: the hood, the top of the dashboard, the parked wipers and
// the A-pillars at the edges of a wide lens, plus the road it drives on. Only shown while the
// director films in its dashcam style. The interior follows the camera every frame; the road is
// rebuilt for each dashcam shot.

function asphaltTexture() {
    const c = document.createElement('canvas'); c.width = 128; c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = '#3b3b3d'; g.fillRect(0, 0, 128, 256);
    for (let i = 0; i < 2600; i++) {
        const v = 40 + Math.random() * 40;
        g.fillStyle = `rgb(${v},${v},${v + 2})`; g.fillRect(Math.random() * 128, Math.random() * 256, 1.5, 1.5);
    }
    // worn tyre tracks
    g.fillStyle = 'rgba(20,20,22,.18)'; g.fillRect(22, 0, 18, 256); g.fillRect(88, 0, 18, 256);
    // edge lines and the dashed centre line
    g.fillStyle = 'rgba(235,232,220,.85)'; g.fillRect(5, 0, 3, 256); g.fillRect(120, 0, 3, 256);
    g.fillStyle = 'rgba(240,210,90,.9)'; g.fillRect(62.5, 0, 3, 120);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    return t;
}

export class DashCar {
    constructor(scene) {
        this.scene = scene;
        this.roadId = null; this.road = null;
        this.roadMat = new THREE.MeshStandardMaterial({ map: asphaltTexture(), roughness: 0.92, metalness: 0, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, side: THREE.DoubleSide });
        this.shoulderMat = new THREE.MeshStandardMaterial({ color: 0x8a7a62, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide });

        // ---- interior, in camera space (the camera looks down -Z)
        const G = this.car = new THREE.Group();
        const paint = new THREE.MeshStandardMaterial({ color: 0x4a5058, metalness: 0.65, roughness: 0.32 });
        const black = new THREE.MeshStandardMaterial({ color: 0x0d0e10, roughness: 0.95 });
        const trim = new THREE.MeshStandardMaterial({ color: 0x1a1b1e, roughness: 0.7 });
        const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => {
            const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.frustumCulled = false; m.renderOrder = 10; G.add(m); return m;
        };
        // hood: two slightly angled panels so a crease catches the light
        add(new THREE.BoxGeometry(1.0, 0.06, 2.4), paint, -0.49, -0.98, -2.35, 0.05, 0, 0.03);
        add(new THREE.BoxGeometry(1.0, 0.06, 2.4), paint, 0.49, -0.98, -2.35, 0.05, 0, -0.03);
        // the cowl under the windscreen and the parked wipers
        add(new THREE.BoxGeometry(1.9, 0.08, 0.28), trim, 0, -0.74, -1.12, 0.1);
        add(new THREE.BoxGeometry(0.62, 0.018, 0.025), black, -0.38, -0.69, -1.07, 0, 0.12, 0.05);
        add(new THREE.BoxGeometry(0.62, 0.018, 0.025), black, 0.28, -0.69, -1.07, 0, 0.12, 0.05);
        // dashboard top and the defroster grille
        add(new THREE.BoxGeometry(2.0, 0.22, 0.75), black, 0, -0.6, -0.58);
        add(new THREE.BoxGeometry(1.1, 0.01, 0.05), trim, 0, -0.485, -0.82);
        // A-pillars, leaning back toward the roof
        add(new THREE.BoxGeometry(0.09, 1.7, 0.12), black, -0.95, 0.05, -0.62, -0.55, 0, 0.18);
        add(new THREE.BoxGeometry(0.09, 1.7, 0.12), black, 0.95, 0.05, -0.62, -0.55, 0, -0.18);
        // roof header at the very top of the windscreen
        add(new THREE.BoxGeometry(2.0, 0.08, 0.3), black, 0, 0.62, -0.25);
        G.visible = false;
        scene.add(G);
    }

    _buildRoad(R) {
        if (this.road) { this.scene.remove(this.road); this.road.traverse(o => o.geometry && o.geometry.dispose()); }
        const grp = new THREE.Group();
        const side = new THREE.Vector3(-R.h.z, 0, R.h.x);
        const mk = (w0, w1, mat, lift, uvScale) => {
            const pos = [], uv = [], idx = [];
            const step = 5, from = -120, to = R.len;
            let row = 0;
            for (let d = from; d <= to; d += step, row++) {
                for (const [k, w] of [[0, w0], [1, w1]]) {
                    const x = R.start.x + R.h.x * d + side.x * w, z = R.start.z + R.h.z * d + side.z * w;
                    pos.push(x, gnd(x, z) + lift, z);
                    uv.push(k, d / uvScale);
                }
                if (row > 0) { const a = (row - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
            }
            const g = new THREE.BufferGeometry();
            g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
            g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
            g.setIndex(idx); g.computeVertexNormals();
            const m = new THREE.Mesh(g, mat); m.receiveShadow = true; grp.add(m);
        };
        // the car keeps to the right lane: the road runs from 5.3 m left of the camera to 1.9 m
        // right of it (the centre line 1.7 m to the left), with gravel shoulders on both sides
        mk(-5.3, 1.9, this.roadMat, 0.07, 14);
        mk(-7.3, -5.3, this.shoulderMat, 0.05, 10);
        mk(1.9, 3.9, this.shoulderMat, 0.05, 10);
        this.road = grp; this.scene.add(grp);
    }

    update(director, camera, on) {
        const show = on && director.style === 'dash' && director.cur && director.cur.subj && director.cur.subj._road;
        this.car.visible = !!show;
        if (!show) { if (this.road) this.road.visible = false; return; }
        const R = director.cur.subj._road;
        if (R.id !== this.roadId) { this.roadId = R.id; this._buildRoad(R); }
        this.road.visible = true;
        this.car.position.copy(camera.position);
        this.car.quaternion.copy(camera.quaternion);
    }
}
