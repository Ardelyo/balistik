import * as THREE from 'three';
import { CFG, gnd, baseHeight, craters, clamp } from '../game/config.js';
import { TEX } from './assets.js';

// PBR desert terrain (Poly Haven textures) with:
//  - de-tiled ground + macro sand variation + slope darkening
//  - a CPU-painted damage texture: R = scorch, G = disturbed soil, B = heat (embers)
//  - real-time crater deformation of the mesh (and of gnd() for physics)

const DMG_RES = 512;

// Keep the launch-observation sight line clear: the follow camera films liftoff from a
// fixed point ~(-43, 170) behind the battery (~(-3, 50)); a boulder there blocks the shot.
function blocksLaunchView(x, z) {
    const ax = -43, az = 170, bx = -3, bz = 50;
    const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
    const k = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
    const px = ax + dx * k - x, pz = az + dz * k - z;
    return px * px + pz * pz < 22 * 22 || (x - ax) ** 2 + (z - az) ** 2 < 45 * 45;
}

export class Terrain {
    constructor(scene, quality) {
        const S = CFG.TERRAIN_SZ, seg = quality.terrainSeg;
        const geo = new THREE.PlaneGeometry(S, S, seg, seg);
        geo.rotateX(-Math.PI / 2);
        const p = geo.attributes.position;
        for (let i = 0; i < p.count; i++) p.setY(i, gnd(p.getX(i), p.getZ(i)));
        geo.computeVertexNormals();
        this.geo = geo; this.seg = seg;

        this.dmgData = new Uint8Array(DMG_RES * DMG_RES * 4);
        this.dmgTex = new THREE.DataTexture(this.dmgData, DMG_RES, DMG_RES, THREE.RGBAFormat);
        this.dmgTex.magFilter = THREE.LinearFilter; this.dmgTex.minFilter = THREE.LinearFilter;
        this.dmgTex.needsUpdate = true;
        this.hot = []; // {x0,y0,x1,y1}

        const rep = S / 9;
        const nor = TEX.groundNor; nor.repeat.set(rep, rep);
        const rough = TEX.groundRough; rough.repeat.set(rep, rep);

        const mat = new THREE.MeshStandardMaterial({
            color: 0xffffff, roughness: 1.0, metalness: 0.0,
            normalMap: nor, normalScale: new THREE.Vector2(1.1, 1.1), roughnessMap: rough,
        });
        this.uniforms = {
            gDiff: { value: TEX.groundDiff }, sDiff: { value: TEX.sandDiff }, bDiff: { value: TEX.burnDiff },
            dmgMap: { value: this.dmgTex }, uTime: { value: 0 },
        };
        mat.onBeforeCompile = (sh) => {
            Object.assign(sh.uniforms, this.uniforms);
            sh.vertexShader = sh.vertexShader
                .replace('#include <common>', '#include <common>\nvarying vec3 vWPos; varying vec3 vWNorm; varying vec2 vTUv;')
                .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = (modelMatrix * vec4(transformed,1.0)).xyz; vWNorm = normal; vTUv = uv;');
            sh.fragmentShader = sh.fragmentShader
                .replace('#include <common>', `#include <common>
                    uniform sampler2D gDiff, sDiff, bDiff, dmgMap; uniform float uTime;
                    varying vec3 vWPos; varying vec3 vWNorm; varying vec2 vTUv;
                    float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }`)
                .replace('#include <map_fragment>', `
                    vec2 wuv = vWPos.xz;
                    vec3 g1 = texture2D(gDiff, wuv / 9.0).rgb;
                    vec2 ruv = mat2(0.8, -0.6, 0.6, 0.8) * wuv;
                    vec3 g2 = texture2D(gDiff, ruv / 23.0 + vec2(0.37, 0.71)).rgb;
                    vec3 g3 = texture2D(gDiff, wuv / 83.0).rgb;
                    vec3 sand = texture2D(sDiff, wuv / 21.0).rgb;
                    float macro = texture2D(sDiff, wuv / 900.0 + 0.2).r;
                    float macro2 = texture2D(gDiff, wuv / 2400.0).g;
                    float dt = smoothstep(0.35, 0.65, texture2D(sDiff, wuv / 160.0).g);
                    vec3 ground = mix(mix(g1, g2, 0.25 + 0.5 * dt), g3, 0.25);
                    float sandMix = smoothstep(0.32, 0.62, macro * 0.7 + macro2 * 0.6 - vWPos.y * 0.004);
                    vec3 col = mix(ground, sand * vec3(1.02, 0.95, 0.86), sandMix);
                    float slope = 1.0 - clamp(normalize(vWNorm).y, 0.0, 1.0);
                    col *= mix(1.0, 0.72, smoothstep(0.12, 0.45, slope));
                    col *= 0.85 + 0.3 * macro2;
                    vec4 dmg = texture2D(dmgMap, vTUv);
                    vec3 burnt = texture2D(bDiff, wuv / 7.0).rgb;
                    col = mix(col, col * 1.18 + vec3(0.03, 0.025, 0.015), dmg.g * (1.0 - dmg.r));
                    col = mix(col, burnt * 0.32, smoothstep(0.0, 0.9, dmg.r));
                    diffuseColor.rgb *= col;
                    float dmgHeat = dmg.b;`)
                .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
                    float flick = 0.75 + 0.25 * sin(uTime * 7.0 + hash12(floor(wuv * 1.5)) * 40.0);
                    float ember = smoothstep(0.55, 1.0, hash12(floor(wuv * 3.0))) * dmgHeat;
                    totalEmissiveRadiance += vec3(1.0, 0.32, 0.06) * (dmgHeat * dmgHeat * 0.6 + ember * 6.0) * flick;`);
        };
        this.material = mat;
        this.mesh = new THREE.Mesh(geo, mat);
        this.mesh.receiveShadow = quality.shadows;
        scene.add(this.mesh);

        this._buildFarRing(scene, mat);
        this._scatter(scene, quality);
    }

    _buildFarRing(scene, mat) {
        // Coarse ring that carries the terrain to the horizon (hidden by fog)
        const g = new THREE.RingGeometry(1500, 9000, 96, 18);
        g.rotateX(-Math.PI / 2);
        const p = g.attributes.position;
        const uv = g.attributes.uv;
        for (let i = 0; i < p.count; i++) {
            const x = p.getX(i), z = p.getZ(i);
            const r = Math.hypot(x, z);
            p.setY(i, baseHeight(x, z) - 3.0 - Math.max(0, r - 2400) * 0.012);
            uv.setXY(i, 0.5 + x / CFG.TERRAIN_SZ, 0.5 - z / CFG.TERRAIN_SZ); // damage map lookups fall outside → clamp edge (zero)
        }
        g.computeVertexNormals();
        const far = new THREE.Mesh(g, mat);
        scene.add(far);
    }

    _scatter(scene, quality) {
        // Rocks and dry scrub as instanced meshes (scale cues)
        const rockGeo = new THREE.IcosahedronGeometry(1, 1);
        const rp = rockGeo.attributes.position;
        for (let i = 0; i < rp.count; i++) {
            const x = rp.getX(i), y = rp.getY(i), z = rp.getZ(i);
            const n = 0.75 + 0.35 * Math.sin(x * 5.1 + y * 3.7) * Math.cos(z * 4.3);
            rp.setXYZ(i, x * n, y * n * 0.6, z * n);
        }
        rockGeo.computeVertexNormals();
        const rockMat = new THREE.MeshStandardMaterial({ map: TEX.groundDiff, color: 0x9a8a78, roughness: 0.95 });
        const nRocks = quality.name === 'low' ? 160 : 420;
        const rocks = new THREE.InstancedMesh(rockGeo, rockMat, nRocks);
        const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3();
        this.rockData = [];
        for (let i = 0; i < nRocks; i++) {
            let x, z;
            do {
                const a = Math.random() * Math.PI * 2, r = 70 + Math.pow(Math.random(), 0.7) * 1400;
                x = Math.cos(a) * r; z = Math.sin(a) * r;
            } while (blocksLaunchView(x, z));
            const sc = 0.3 + Math.pow(Math.random(), 3) * 3.5;
            v.set(x, gnd(x, z) + sc * 0.15, z);
            q.setFromEuler(new THREE.Euler(Math.random() * 0.4, Math.random() * 6.28, Math.random() * 0.4));
            s.set(sc * (0.8 + Math.random() * 0.6), sc, sc * (0.8 + Math.random() * 0.6));
            m.compose(v, q, s); rocks.setMatrixAt(i, m);
            this.rockData.push({ x, z, sc });
        }
        rocks.castShadow = quality.shadows; rocks.receiveShadow = quality.shadows;
        scene.add(rocks);
        this.rocks = rocks;

        const bushGeo = new THREE.IcosahedronGeometry(1, 0);
        const bushMat = new THREE.MeshStandardMaterial({ color: 0x4a4a2a, roughness: 1, flatShading: true });
        const nB = quality.name === 'low' ? 250 : 700;
        const bushes = new THREE.InstancedMesh(bushGeo, bushMat, nB);
        const col = new THREE.Color();
        for (let i = 0; i < nB; i++) {
            const a = Math.random() * Math.PI * 2, r = 40 + Math.pow(Math.random(), 0.6) * 1300;
            const x = Math.cos(a) * r, z = Math.sin(a) * r;
            const sc = 0.35 + Math.random() * 0.8;
            v.set(x, gnd(x, z) + sc * 0.3, z);
            q.setFromEuler(new THREE.Euler(0, Math.random() * 6.28, 0));
            s.set(sc * 1.4, sc * 0.7, sc * 1.4);
            m.compose(v, q, s); bushes.setMatrixAt(i, m);
            bushes.setColorAt(i, col.setHSL(0.13 + Math.random() * 0.06, 0.35, 0.18 + Math.random() * 0.1));
        }
        scene.add(bushes);
    }

    worldToDmg(x, z) {
        return [(x / CFG.TERRAIN_SZ + 0.5) * DMG_RES, (0.5 - z / CFG.TERRAIN_SZ) * DMG_RES];
    }

    // Paint a stamp into the damage texture. kind: scorch radius r (m), heat 0..1
    paintDamage(x, z, r, scorch = 1, disturb = 1, heat = 1) {
        const [cx, cy] = this.worldToDmg(x, z);
        const pr = (r / CFG.TERRAIN_SZ) * DMG_RES;
        const x0 = Math.max(0, Math.floor(cx - pr * 1.8)), x1 = Math.min(DMG_RES - 1, Math.ceil(cx + pr * 1.8));
        const y0 = Math.max(0, Math.floor(cy - pr * 1.8)), y1 = Math.min(DMG_RES - 1, Math.ceil(cy + pr * 1.8));
        const d = this.dmgData;
        const seed = Math.random() * 100;
        for (let y = y0; y <= y1; y++) for (let xx = x0; xx <= x1; xx++) {
            const dx = xx - cx, dy = y - cy;
            const ang = Math.atan2(dy, dx);
            const wob = 1 + 0.22 * Math.sin(ang * 7 + seed) + 0.12 * Math.sin(ang * 13 + seed * 2);
            const dd = Math.sqrt(dx * dx + dy * dy) / (pr * wob);
            const i = (y * DMG_RES + xx) * 4;
            const sc = clamp(1.25 - dd, 0, 1);
            const ds = clamp(1.8 - dd, 0, 1);
            const ht = clamp(0.8 - dd, 0, 1);
            d[i] = Math.min(255, d[i] + sc * sc * 255 * scorch);
            d[i + 1] = Math.min(255, d[i + 1] + ds * 200 * disturb);
            d[i + 2] = Math.min(255, Math.max(d[i + 2], ht * 255 * heat));
        }
        this.dmgTex.needsUpdate = true;
        if (heat > 0) this.hot.push({ x0, y0, x1, y1 });
    }

    // Deform the terrain mesh for a crater. Physics uses gnd() which already includes it.
    addCrater(x, z, r, depth) {
        craters.push({ x, z, r, depth });
        const S = CFG.TERRAIN_SZ, seg = this.seg, step = S / seg;
        const R = r * 2.0;
        const p = this.geo.attributes.position, n = this.geo.attributes.normal;
        const c0 = Math.max(0, Math.floor((x - R + S / 2) / step)), c1 = Math.min(seg, Math.ceil((x + R + S / 2) / step));
        const r0 = Math.max(0, Math.floor((z - R + S / 2) / step)), r1 = Math.min(seg, Math.ceil((z + R + S / 2) / step));
        const e = 0.6;
        for (let row = r0; row <= r1; row++) for (let col = c0; col <= c1; col++) {
            const i = row * (seg + 1) + col;
            const vx = p.getX(i), vz = p.getZ(i);
            p.setY(i, gnd(vx, vz));
            const hx = gnd(vx + e, vz) - gnd(vx - e, vz), hz = gnd(vx, vz + e) - gnd(vx, vz - e);
            const nx = -hx, ny = 2 * e, nz = -hz, l = Math.hypot(nx, ny, nz);
            n.setXYZ(i, nx / l, ny / l, nz / l);
        }
        p.needsUpdate = true; n.needsUpdate = true;
        this.geo.computeBoundingSphere();
    }

    update(dt, t) {
        this.uniforms.uTime.value = t;
        // cool embers
        this._coolT = (this._coolT || 0) + dt;
        if (this._coolT > 0.2 && this.hot.length) {
            const k = this._coolT; this._coolT = 0;
            const d = this.dmgData, dec = Math.max(1, Math.round(255 * k / 26));
            let any = false;
            for (let h = this.hot.length - 1; h >= 0; h--) {
                const b = this.hot[h]; let live = false;
                for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) {
                    const i = (y * DMG_RES + x) * 4 + 2;
                    if (d[i] > 0) { d[i] = Math.max(0, d[i] - dec); live = true; }
                }
                if (!live) this.hot.splice(h, 1);
                any = true;
            }
            if (any) this.dmgTex.needsUpdate = true;
        }
    }
}
