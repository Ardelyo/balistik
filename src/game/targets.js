import * as THREE from 'three';
import { gnd, rand, clamp } from './config.js';
import { TEX } from '../engine/assets.js';

// Destructible target compounds. Damage uses Hopkinson-Cranz scaled distance
// Z = R / W^(1/3): every structure has a kill threshold; inside it the structure
// fractures into rigid chunks thrown away from the burst. Fuel tanks cause
// secondary explosions; wrecks keep burning.

function concreteMat() {
    const m = new THREE.MeshStandardMaterial({ color: 0xb9b2a4, roughness: 0.92, metalness: 0.02, map: TEX.groundDiff });
    m.userData.uWin = { value: 0 };
    m.onBeforeCompile = (sh) => {
        sh.uniforms.uWin = m.userData.uWin;
        sh.vertexShader = sh.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN;')
            .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP = (modelMatrix * vec4(transformed,1.0)).xyz; vWN = normalize(mat3(modelMatrix) * normal);');
        sh.fragmentShader = sh.fragmentShader
            .replace('#include <common>', `#include <common>
                uniform float uWin; varying vec3 vWP; varying vec3 vWN;
                float hh(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }`)
            .replace('#include <map_fragment>', `
                vec3 an = abs(vWN);
                vec2 tuv = an.y > 0.5 ? vWP.xz : (an.x > an.z ? vWP.zy : vWP.xy);
                vec3 tex = texture2D(map, tuv * 0.11).rgb;
                float g = dot(tex, vec3(0.33));
                diffuseColor.rgb *= mix(vec3(0.75), vec3(1.15), g) * (0.85 + 0.15 * smoothstep(0.0, 3.0, vWP.y - 0.0));
                // streaks of grime under windows
                float streak = smoothstep(0.6, 1.0, hh(vec2(floor(dot(vWP.xz, vec2(-vWN.z, vWN.x)) * 2.0), 3.0))) * 0.15;
                diffuseColor.rgb *= 1.0 - streak * (an.y < 0.5 ? 1.0 : 0.0);
                float winMask = 0.0; float winLit = 0.0;
                if (an.y < 0.5) {
                    float u = dot(vWP.xz, normalize(vec2(-vWN.z, vWN.x)));
                    vec2 cell = floor(vec2(u / 3.4, (vWP.y - 0.6) / 3.3));
                    vec2 f = fract(vec2(u / 3.4, (vWP.y - 0.6) / 3.3));
                    winMask = step(0.25, f.x) * step(f.x, 0.75) * step(0.3, f.y) * step(f.y, 0.75) * step(0.0, cell.y);
                    winLit = step(0.58, hh(cell + floor(vWP.xz / 40.0)));
                    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.06, 0.07), winMask * 0.9);
                }`)
            .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
                totalEmissiveRadiance += vec3(1.0, 0.72, 0.4) * winMask * winLit * uWin * 1.6;`);
    };
    return m;
}

function corrugatedTex() {
    const c = document.createElement('canvas'); c.width = 256; c.height = 64;
    const g = c.getContext('2d');
    for (let x = 0; x < 256; x++) { const v = 120 + 40 * Math.sin(x * 0.5); g.fillStyle = `rgb(${v},${v + 4},${v - 6})`; g.fillRect(x, 0, 1, 64); }
    for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(90,60,30,${Math.random() * 0.12})`; g.fillRect(Math.random() * 256, Math.random() * 64, 3, 10); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
}

export class Targets {
    constructor(scene, quality, debris, terrain, fx) {
        this.scene = scene; this.debris = debris; this.terrain = terrain; this.fx = fx;
        this.shadows = quality.shadows;
        this.mats = {
            concrete: concreteMat(),
            metal: new THREE.MeshStandardMaterial({ color: 0xa8aaa6, roughness: 0.45, metalness: 0.75, map: corrugatedTex() }),
            tank: new THREE.MeshStandardMaterial({ color: 0xd8d6cc, roughness: 0.4, metalness: 0.5 }),
            dark: new THREE.MeshStandardMaterial({ color: 0x33352e, roughness: 0.7, metalness: 0.5 }),
            olive: new THREE.MeshStandardMaterial({ color: 0x4f5238, roughness: 0.8, metalness: 0.3 }),
            rubble: new THREE.MeshStandardMaterial({ color: 0x5a5650, roughness: 1, metalness: 0, map: TEX.burnDiff }),
            dish: new THREE.MeshStandardMaterial({ color: 0xe0e0dc, roughness: 0.35, metalness: 0.6, side: THREE.DoubleSide }),
        };
        this.mats.metal.map.repeat.set(6, 1);
        this.structures = [];
        this.compounds = [];
        this.radars = [];
        const sites = [
            { x: 180, z: -880, name: 'DEPO ALFA' },
            { x: -620, z: -700, name: 'PANGKALAN BRAVO' },
            { x: 720, z: -480, name: 'KILANG CHARLIE' },
            { x: -260, z: -1280, name: 'RADAR DELTA' },
            { x: 900, z: -1150, name: 'HANGAR ECHO' },
            { x: -1050, z: -260, name: 'GUDANG FOXTROT' },
        ];
        sites.forEach((s, i) => this._compound(s, i));
    }

    _add(mesh, type, opts = {}) {
        mesh.castShadow = this.shadows; mesh.receiveShadow = this.shadows;
        this.scene.add(mesh);
        mesh.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(mesh);
        const s = { mesh, type, box, alive: true, hp: 1, center: box.getCenter(new THREE.Vector3()), size: box.getSize(new THREE.Vector3()), kill: opts.kill || 2.6, fuel: !!opts.fuel, mat: opts.debrisMat || 'concrete', compound: opts.compound };
        this.structures.push(s);
        return s;
    }

    _compound(site, idx) {
        const { x: cx, z: cz } = site;
        const comp = { ...site, structures: [] };
        const rot = rand(0, Math.PI);
        const place = (lx, lz) => { const c = Math.cos(rot), s = Math.sin(rot); const x = cx + lx * c - lz * s, z = cz + lx * s + lz * c; return [x, z]; };
        const ground = (x, z, w, d) => Math.min(gnd(x - w / 2, z - d / 2), gnd(x + w / 2, z - d / 2), gnd(x - w / 2, z + d / 2), gnd(x + w / 2, z + d / 2), gnd(x, z));
        const kind = idx % 3;
        // buildings
        const nB = 3 + (idx % 3);
        for (let i = 0; i < nB; i++) {
            const w = rand(9, 22), d = rand(8, 16), h = [3.6, 7, 10.5, 14][Math.floor(rand(0, 4))];
            const [x, z] = place(rand(-60, 60), rand(-50, 50));
            const y0 = ground(x, z, w, d) - 0.4;
            const m = new THREE.Mesh(new THREE.BoxGeometry(w, h + 0.4, d), this.mats.concrete);
            m.position.set(x, y0 + (h + 0.4) / 2, z); m.rotation.y = rot;
            comp.structures.push(this._add(m, 'building', { kill: 2.4, compound: comp }));
            // rooftop units
            const r = new THREE.Mesh(new THREE.BoxGeometry(2, 1.2, 2), this.mats.dark);
            r.position.set(x, y0 + h + 1.0, z); r.rotation.y = rot; this.scene.add(r);
            m.userData.attached = [r];
        }
        // hangar
        if (kind === 1 || idx === 4) {
            const [x, z] = place(rand(-20, 20), rand(60, 80));
            const g = new THREE.CylinderGeometry(11, 11, 34, 24, 1, false, -Math.PI / 2, Math.PI);
            g.rotateX(Math.PI / 2);
            const m = new THREE.Mesh(g, this.mats.metal);
            m.position.set(x, ground(x, z, 22, 34) - 0.2, z); m.rotation.y = rot;
            comp.structures.push(this._add(m, 'hangar', { kill: 2.2, debrisMat: 'metal', compound: comp }));
        }
        // fuel tanks
        if (kind !== 1 || idx === 2) {
            const n = 2 + (idx % 3);
            for (let i = 0; i < n; i++) {
                const r = rand(3.5, 6), h = rand(6, 9);
                const [x, z] = place(-80 + i * 15, rand(-75, -60));
                const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 28), this.mats.tank);
                m.position.set(x, ground(x, z, r * 2, r * 2) + h / 2, z);
                const cap = new THREE.Mesh(new THREE.SphereGeometry(r, 28, 8, 0, Math.PI * 2, 0, 0.35), this.mats.tank);
                cap.position.y = h / 2 - r * Math.cos(0.35); m.add(cap);
                comp.structures.push(this._add(m, 'tank', { kill: 3.2, fuel: true, debrisMat: 'metal', compound: comp }));
            }
        }
        // radar tower
        if (kind === 2 || idx === 3) {
            const [x, z] = place(rand(60, 80), rand(-10, 10));
            const grp = new THREE.Group();
            const leg = new THREE.CylinderGeometry(0.12, 0.18, 16, 6);
            for (let i = 0; i < 4; i++) { const l = new THREE.Mesh(leg, this.mats.dark); const a = i * Math.PI / 2 + Math.PI / 4; l.position.set(Math.cos(a) * 1.6, 8, Math.sin(a) * 1.6); l.rotation.set(Math.sin(a) * 0.1, 0, -Math.cos(a) * 0.1); grp.add(l); }
            for (let k = 1; k < 5; k++) { const b = new THREE.Mesh(new THREE.BoxGeometry(3.4 - k * 0.3, 0.12, 3.4 - k * 0.3), this.mats.dark); b.position.y = k * 3.3; grp.add(b); }
            const head = new THREE.Group(); head.position.y = 16.5;
            const dish = new THREE.Mesh(new THREE.SphereGeometry(4.2, 24, 10, 0, Math.PI * 2, 0, 0.7), this.mats.dish);
            dish.rotation.x = -Math.PI / 2 + 0.35; dish.position.z = -1; head.add(dish);
            head.add(new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.2, 1.6), this.mats.dark));
            grp.add(head);
            grp.position.set(x, ground(x, z, 4, 4), z);
            const s = this._add(grp, 'radar', { kill: 2.0, debrisMat: 'metal', compound: comp });
            this.radars.push({ head, s });
            comp.structures.push(s);
            const light = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff2200 }));
            light.position.y = 18.3; grp.add(light);
        }
        // parked vehicles
        for (let i = 0; i < 3 + idx % 3; i++) {
            const [x, z] = place(rand(-40, 40), rand(-30, 30) + 55 * (i % 2 ? 1 : -1));
            const grp = new THREE.Group();
            const box = new THREE.Mesh(new THREE.BoxGeometry(5.5, 2.2, 2.3), this.mats.olive); box.position.set(-0.8, 1.7, 0); grp.add(box);
            const cab = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.8, 2.3), this.mats.olive); cab.position.set(2.8, 1.5, 0); grp.add(cab);
            for (const wx of [-2.5, 0.2, 2.8]) for (const wz of [-1.1, 1.1]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.35, 10), this.mats.dark); w.rotation.x = Math.PI / 2; w.position.set(wx, 0.5, wz); grp.add(w); }
            grp.position.set(x, gnd(x, z), z); grp.rotation.y = rot + rand(-0.3, 0.3);
            comp.structures.push(this._add(grp, 'vehicle', { kill: 3.4, debrisMat: 'metal', compound: comp }));
        }
        // concrete pad (paint) under compound
        this.terrain.paintDamage(cx, cz, 70, 0, 1.2, 0);
        this.compounds.push(comp);
    }

    // Did a missile (segment base→tip) hit a structure?
    hitTest(tip, base) {
        for (const s of this.structures) {
            if (!s.alive) continue;
            if (s.box.containsPoint(tip) || s.box.containsPoint(base)) {
                const p = tip.clone(); s.box.clampPoint(p, p);
                return { point: p, structure: s };
            }
        }
        return null;
    }

    nearest(x, z, maxD = 60) {
        let best = null, bd = maxD;
        for (const c of this.compounds) for (const s of c.structures) {
            if (!s.alive) continue;
            const d = Math.hypot(s.center.x - x, s.center.z - z);
            if (d < bd) { bd = d; best = s; }
        }
        return best;
    }

    // W in kg TNT-equivalent
    applyBlast(p, W, direct) {
        const w3 = Math.cbrt(W);
        const destroyed = [];
        for (const s of this.structures) {
            if (!s.alive) continue;
            const d = direct && direct.structure === s ? 0 : s.box.distanceToPoint(p);
            const Z = d / w3;
            if (Z < s.kill) { this.destroy(s, p, W, d); destroyed.push(s); }
            else if (Z < s.kill * 2.2) {
                s.hp -= (s.kill * 2.2 - Z) / (s.kill * 2.2) * 0.8;
                if (s.hp <= 0) { this.destroy(s, p, W, d); destroyed.push(s); }
                else this._damage(s, p);
            }
        }
        return destroyed;
    }

    _damage(s, p) {
        if (s.damaged) return;
        s.damaged = true;
        s.mesh.traverse((o) => {
            if (o.isMesh) {
                o.material = o.material.clone();
                o.material.color.multiplyScalar(0.55);
                if (o.material.userData.uWin) { o.material.userData = {}; o.material.onBeforeCompile = () => {}; o.material.needsUpdate = true; }
            }
        });
        // tilt a little away from the blast
        const away = s.center.clone().sub(p).setY(0).normalize();
        s.mesh.rotation.x += away.z * 0.03; s.mesh.rotation.z -= away.x * 0.03;
        this.fx.addFire(s.center.clone().setY(s.box.max.y - 0.5), Math.max(s.size.x, s.size.z) * 0.25, rand(10, 25), 0.6);
    }

    destroy(s, p, W, d) {
        s.alive = false;
        this.scene.remove(s.mesh);
        if (s.mesh.userData.attached) for (const a of s.mesh.userData.attached) this.scene.remove(a);
        const pool = s.mat === 'metal' ? this.debris.metal : this.debris.concrete;
        const sz = s.size;
        const n = s.type === 'vehicle' ? [3, 2, 2] : s.type === 'radar' ? [2, 5, 2] : [clamp(Math.round(sz.x / 4), 2, 5), clamp(Math.round(sz.y / 3.5), 1, 4), clamp(Math.round(sz.z / 4), 2, 5)];
        const cell = new THREE.Vector3(sz.x / n[0], sz.y / n[1], sz.z / n[2]);
        const pos = new THREE.Vector3(), vel = new THREE.Vector3(), scl = new THREE.Vector3();
        const w3 = Math.cbrt(W);
        const col = new THREE.Color();
        for (let ix = 0; ix < n[0]; ix++) for (let iy = 0; iy < n[1]; iy++) for (let iz = 0; iz < n[2]; iz++) {
            pos.set(s.box.min.x + (ix + 0.5) * cell.x, s.box.min.y + (iy + 0.5) * cell.y, s.box.min.z + (iz + 0.5) * cell.z);
            const away = pos.clone().sub(p); const dist = Math.max(2, away.length()); away.normalize();
            const imp = (w3 * 26) / (1 + dist * 0.12);
            vel.copy(away).multiplyScalar(imp * rand(0.5, 1.2)); vel.y = Math.abs(vel.y) + rand(2, 9) * (iy + 1) * 0.6;
            const k = s.mat === 'metal' ? rand(0.2, 0.5) : rand(0.45, 0.9);
            scl.set(cell.x * k * rand(0.5, 1.1), cell.y * (s.mat === 'metal' ? rand(0.08, 0.2) : k * rand(0.35, 1.0)), cell.z * k * rand(0.5, 1.1));
            pool.spawn(pos, vel, scl, Math.random() < 0.35 ? rand(1, 3) : 0, col.setHSL(0, 0, rand(0.35, 0.8)));
        }
        // rubble pile left behind
        if (s.type !== 'vehicle') {
            const g = new THREE.IcosahedronGeometry(1, 2);
            const pp = g.attributes.position;
            for (let i = 0; i < pp.count; i++) { const y = pp.getY(i); pp.setY(i, Math.max(-0.2, y) * (0.6 + Math.random() * 0.5)); pp.setX(i, pp.getX(i) * (0.85 + Math.random() * 0.3)); pp.setZ(i, pp.getZ(i) * (0.85 + Math.random() * 0.3)); }
            g.computeVertexNormals();
            const rub = new THREE.Mesh(g, this.mats.rubble);
            rub.scale.set(sz.x * 0.55, Math.min(4, sz.y * 0.22), sz.z * 0.55);
            rub.position.set(s.center.x, s.box.min.y, s.center.z);
            rub.receiveShadow = this.shadows; rub.castShadow = this.shadows;
            this.scene.add(rub);
        }
        this.terrain.paintDamage(s.center.x, s.center.z, Math.max(sz.x, sz.z) * 0.8, 0.9, 0.5, 0.8);
        // fires in the wreck
        const fires = s.type === 'tank' ? 3 : s.type === 'vehicle' ? 1 : 2;
        for (let i = 0; i < fires; i++) {
            const fp = new THREE.Vector3(s.center.x + rand(-sz.x, sz.x) * 0.3, s.box.min.y + 0.5, s.center.z + rand(-sz.z, sz.z) * 0.3);
            this.fx.addFire(fp, Math.max(sz.x, sz.z) * (s.type === 'tank' ? 0.5 : 0.3), rand(25, 60), s.type === 'tank' ? 1.4 : 0.9);
        }
        if (s.fuel) this.fx.secondary(s.center.clone(), rand(0.15, 0.6), 2.4);
        else if (s.type === 'vehicle') this.fx.secondary(s.center.clone(), rand(0.2, 0.8), 0.5);
    }

    update(dt, t, night) {
        this.mats.concrete.userData.uWin.value = night;
        for (const r of this.radars) if (r.s.alive) r.head.rotation.y += dt * 0.8;
    }

    get stats() {
        const total = this.structures.length, alive = this.structures.filter(s => s.alive).length;
        return { total, destroyed: total - alive };
    }
}
