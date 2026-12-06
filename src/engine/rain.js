import * as THREE from 'three';
import { ENV, windAt, gnd } from '../game/config.js';

// Rain around the camera: streaks fall at the terminal velocity of heavy-rain drops (~9 m/s for
// 2–3 mm drops) and drift with the local wind, so a storm's rain slants and swirls in the gusts.
// One LineSegments mesh; drops wrap around a box that follows the camera.
const N = 2600, BOX = 70, VT = 9;
const _w = { x: 0, y: 0, z: 0 };

export class Rain {
    constructor(scene) {
        this.pos = new Float32Array(N * 3);
        for (let i = 0; i < N; i++) {
            this.pos[i * 3] = (Math.random() - 0.5) * BOX * 2;
            this.pos[i * 3 + 1] = Math.random() * BOX;
            this.pos[i * 3 + 2] = (Math.random() - 0.5) * BOX * 2;
        }
        this.geo = new THREE.BufferGeometry();
        this.lines = new Float32Array(N * 6);
        this.geo.setAttribute('position', new THREE.BufferAttribute(this.lines, 3));
        this.mat = new THREE.LineBasicMaterial({ color: 0xaab4c4, transparent: true, opacity: 0.35, depthWrite: false });
        this.mesh = new THREE.LineSegments(this.geo, this.mat);
        this.mesh.frustumCulled = false;
        this.mesh.visible = false;
        scene.add(this.mesh);
    }

    update(dt, t, camera, dayness = 1) {
        const k = ENV.w.rain || 0;
        this.mesh.visible = k > 0;
        if (!k) return;
        const c = camera.position, P = this.pos, L = this.lines;
        this.mat.opacity = (0.12 + 0.28 * dayness) * k;
        const n = Math.floor(N * k);
        this.geo.setDrawRange(0, n * 2);
        // the wind barely changes across the small box: sample it at a few heights
        const wl = windAt(Math.max(0, c.y - 20), t, { x: 0, y: 0, z: 0 }, c.x, c.z);
        const wh = windAt(c.y + 30, t, _w, c.x, c.z);
        for (let i = 0; i < n; i++) {
            const i3 = i * 3;
            // drops are positions relative to the camera box, wrapped to keep the box full
            const f = P[i3 + 1] / BOX;
            const vx = wl.x + (wh.x - wl.x) * f, vz = wl.z + (wh.z - wl.z) * f, vy = -VT + wl.y * 0.3;
            P[i3] += vx * dt; P[i3 + 1] += vy * dt; P[i3 + 2] += vz * dt;
            let x = c.x + P[i3], y = c.y - BOX * 0.4 + P[i3 + 1], z = c.z + P[i3 + 2];
            if (P[i3 + 1] < 0 || y < gnd(x, z)) { P[i3 + 1] += BOX; P[i3] = (Math.random() - 0.5) * BOX * 2; P[i3 + 2] = (Math.random() - 0.5) * BOX * 2; }
            if (P[i3] > BOX) P[i3] -= BOX * 2; else if (P[i3] < -BOX) P[i3] += BOX * 2;
            if (P[i3 + 2] > BOX) P[i3 + 2] -= BOX * 2; else if (P[i3 + 2] < -BOX) P[i3 + 2] += BOX * 2;
            x = c.x + P[i3]; y = c.y - BOX * 0.4 + P[i3 + 1]; z = c.z + P[i3 + 2];
            // streak = distance travelled in ~1/30 s of exposure
            const j = i * 6, s = 0.045;
            L[j] = x; L[j + 1] = y; L[j + 2] = z;
            L[j + 3] = x - vx * s; L[j + 4] = y - vy * s; L[j + 5] = z - vz * s;
        }
        this.geo.attributes.position.needsUpdate = true;
    }
}
