import * as THREE from 'three';
import { CFG, gnd, rand } from './config.js';
import { FX } from './particles.js';

// Physically-motivated detonation sequence:
//  0 ms   flash (very bright, short) → lights scene, sky, bloom
//  0-0.3s fireball: hemispherical, decelerated by drag, cools along a blackbody ramp
//  shock: visible shell + ground dust skirt; reaches the camera at R / c (shake + sound)
//  ejecta: rocks on ballistic arcs, dirt jets, sparks
//  later: buoyant fireball rises into a dark smoke column advected by altitude wind
//  ground: crater deformation, scorch + ember heat painted into the terrain
//  damage: structures within scaled distance fracture (targets.js)

const shellVert = `varying vec3 vN; varying vec3 vV; void main(){ vec4 wp = modelMatrix * vec4(position,1.0); vN = normalize(mat3(modelMatrix)*normal); vV = normalize(cameraPosition - wp.xyz); gl_Position = projectionMatrix * viewMatrix * wp; }`;
const shellFrag = `uniform float op; varying vec3 vN; varying vec3 vV; void main(){ float r = 1.0 - abs(dot(normalize(vN), vV)); float a = pow(r, 3.0) * op; gl_FragColor = vec4(vec3(0.9,0.93,1.0) * a, 1.0); }`;

export class Explosions {
    constructor(scene, ctx) {
        this.scene = scene;
        this.ctx = ctx; // { lights, terrain, targets, debris, sky, onShock(p, S), onFlash(p, S) }
        this.active = [];
        this.fires = [];
        this.pending = [];
        this.shellGeo = new THREE.SphereGeometry(1, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2);
        this.mapMarks = [];
    }

    // scale S ≈ 1 for a missile warhead, W kg TNT for damage
    detonate(p, S = 1, opts = {}) {
        const { lights, terrain, targets, debris } = this.ctx;
        const gy = gnd(p.x, p.z);
        const onGround = p.y - gy < 3;
        const fuel = !!opts.fuel;
        const W = opts.W || 450 * S * S * S;

        // 1. flash
        lights.flash(p.x, p.y + 2, p.z, 0xfff6e8, 7e5 * S, 800 * Math.sqrt(S), 0.25, 'flash');
        lights.flash(p.x, p.y + 4 * S, p.z, fuel ? 0xff7a22 : 0xff8a3a, 9e4 * S, 360 * Math.sqrt(S), fuel ? 6 : 3.2, 'fire');
        this.ctx.onFlash && this.ctx.onFlash(p, S);
        FX.fire.emit({ x: p.x, y: p.y + 1.5 * S, z: p.z, size: 18 * S, size1: 34 * S, life: 0.16, heat: 1, cool: 2, r: 1, g: 1, b: 1, a: 1, drag: 0, wind: 0 });

        // 2. fireball
        const nf = Math.round((fuel ? 70 : 46) * S);
        for (let i = 0; i < nf; i++) {
            const th = Math.random() * Math.PI * 2, ph = Math.acos(rand(onGround ? 0.05 : -1, 1));
            const dir = new THREE.Vector3(Math.sin(ph) * Math.cos(th), Math.cos(ph), Math.sin(ph) * Math.sin(th));
            const sp = rand(25, 70) * Math.sqrt(S) * (fuel ? 0.7 : 1);
            FX.fire.emit({
                x: p.x + dir.x, y: p.y + dir.y + 0.5, z: p.z + dir.z,
                vx: dir.x * sp, vy: dir.y * sp * (fuel ? 0.7 : 1), vz: dir.z * sp,
                size: rand(4, 7) * S, size1: rand(9, 16) * S * (fuel ? 1.4 : 1), grow: 1.4,
                life: rand(1.1, fuel ? 3.6 : 2.4), heat: 1, cool: fuel ? 0.55 : 0.9, r: 1, g: 1, b: 1, a: 0.9,
                drag: 4.0, buoy: fuel ? 16 : 10, wind: 0.15,
            });
        }
        // 3. shock shell (visible ~0.35 s)
        const shell = new THREE.Mesh(this.shellGeo, new THREE.ShaderMaterial({ uniforms: { op: { value: 1 } }, vertexShader: shellVert, fragmentShader: shellFrag, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
        shell.position.set(p.x, gy, p.z);
        this.scene.add(shell);

        // 4. ground dust skirt + dirt jets + ejecta
        if (onGround) {
            const ns = Math.round(38 * S);
            for (let i = 0; i < ns; i++) {
                const a = (i / ns) * Math.PI * 2 + rand(-0.05, 0.05), sp = rand(45, 85) * Math.sqrt(S);
                FX.smoke.emit({
                    x: p.x + Math.cos(a) * 3, y: gy + 1, z: p.z + Math.sin(a) * 3,
                    vx: Math.cos(a) * sp, vy: rand(1, 4), vz: Math.sin(a) * sp,
                    size: 3 * S, size1: rand(12, 20) * S, grow: 0.5, life: rand(7, 13),
                    a: 0.55, r: 0.66, g: 0.56, b: 0.43, drag: 2.6, buoy: 0.6, wind: 0.25, heat: 0.15, cool: 2, fadeIn: 0.05,
                });
            }
            const nj = Math.round(26 * S);
            for (let i = 0; i < nj; i++) {
                const a = Math.random() * Math.PI * 2, el = rand(0.9, 1.45), sp = rand(25, 55) * Math.sqrt(S);
                const vx = Math.cos(a) * Math.cos(el) * sp, vy = Math.sin(el) * sp, vz = Math.sin(a) * Math.cos(el) * sp;
                // dirt jets: dark heavy particles following ballistic arcs
                for (let k = 0; k < 3; k++) FX.smoke.emit({
                    x: p.x, y: gy + 0.5, z: p.z, vx: vx * (1 - k * 0.15), vy: vy * (1 - k * 0.15), vz: vz * (1 - k * 0.15),
                    size: 1.6 * S, size1: rand(5, 9) * S, life: rand(2.2, 4), a: 0.75, r: 0.35, g: 0.29, b: 0.22,
                    drag: 0.35, grav: 9.8, wind: 0.05, fadeIn: 0.02,
                });
            }
            const nr = Math.round(16 * S);
            const v = new THREE.Vector3(), s = new THREE.Vector3(), pos = new THREE.Vector3(p.x, gy + 1, p.z);
            for (let i = 0; i < nr; i++) {
                const a = Math.random() * Math.PI * 2, el = rand(0.5, 1.4), sp = rand(18, 48) * Math.sqrt(S);
                v.set(Math.cos(a) * Math.cos(el) * sp, Math.sin(el) * sp, Math.sin(a) * Math.cos(el) * sp);
                const k = rand(0.25, 1.1) * Math.sqrt(S);
                s.set(k * rand(0.7, 1.4), k * rand(0.6, 1.1), k * rand(0.7, 1.4));
                debris.rock.spawn(pos, v, s, Math.random() < 0.3 ? 1.5 : 0);
            }
            // crater + scorch + embers
            terrain.addCrater(p.x, p.z, 4.2 * S, 1.7 * S);
            terrain.paintDamage(p.x, p.z, 16 * S, 1, 1, 1);
        }
        // sparks / hot fragments
        const nk = Math.round(70 * S);
        for (let i = 0; i < nk; i++) {
            const th = Math.random() * Math.PI * 2, ph = Math.acos(rand(onGround ? 0.1 : -1, 1));
            const sp = rand(40, 130) * Math.sqrt(S);
            FX.spark.emit({
                x: p.x, y: p.y + 1, z: p.z,
                vx: Math.sin(ph) * Math.cos(th) * sp, vy: Math.cos(ph) * sp, vz: Math.sin(ph) * Math.sin(th) * sp,
                size: rand(0.4, 0.9), size1: 0.15, life: rand(0.6, 2.0), heat: 1, cool: 1.1, r: 1, g: 1, b: 1, a: 1,
                drag: 0.25, grav: 9.8, wind: 0,
            });
        }

        // damage
        const destroyed = targets ? targets.applyBlast(p, W, opts.direct) : [];

        // shock arrival → camera + sound (handled by host)
        this.ctx.onShock && this.ctx.onShock(p, S, fuel);

        this.active.push({ p: p.clone(), gy, S, t: 0, shell, fuel, smokeT: 0, onGround });
        // lingering fires in the crater
        if (onGround) for (let i = 0; i < Math.round(2 + S * 2); i++) this.addFire(new THREE.Vector3(p.x + rand(-5, 5) * S, gy, p.z + rand(-5, 5) * S), 2.5 * S, rand(6, 18), 0.5);
        this.mapMarks.push({ x: p.x, z: p.z, life: 4, S });
        return destroyed;
    }

    secondary(p, delay, S) { this.pending.push({ p, delay, S }); }

    addFire(p, radius, duration, intensity = 1) {
        this.fires.push({ p, r: radius, t: 0, dur: duration, k: intensity, acc: 0, lightT: 0, slot: null });
    }

    update(dt, t) {
        const { lights } = this.ctx;
        for (let i = this.pending.length - 1; i >= 0; i--) {
            const e = this.pending[i];
            e.delay -= dt;
            if (e.delay <= 0) { this.pending.splice(i, 1); this.detonate(e.p, e.S, { fuel: e.S > 1, W: 300 * e.S }); }
        }
        for (let i = this.active.length - 1; i >= 0; i--) {
            const e = this.active[i];
            e.t += dt;
            // shock shell expands at ~c, fades quickly
            if (e.shell) {
                const r = 8 + CFG.SOUND_SPEED * e.t * 0.9;
                e.shell.scale.setScalar(r);
                e.shell.material.uniforms.op.value = Math.max(0, 1 - e.t / 0.35) * 0.9;
                if (e.t > 0.35) { this.scene.remove(e.shell); e.shell.material.dispose(); e.shell = null; }
            }
            // buoyant fireball turns into a rising smoke column
            if (e.t < (e.fuel ? 7 : 4.5)) {
                e.smokeT += dt;
                const rate = e.fuel ? 0.03 : 0.045;
                while (e.smokeT > rate) {
                    e.smokeT -= rate;
                    const rise = Math.min(e.t * 9, 40) * e.S;
                    const sp = rand(0, 1);
                    FX.smoke.emit({
                        x: e.p.x + rand(-4, 4) * e.S, y: e.gy + 2 + rise * sp, z: e.p.z + rand(-4, 4) * e.S,
                        vx: rand(-2, 2), vy: rand(6, 14) * Math.sqrt(e.S) * (1 - e.t / 8), vz: rand(-2, 2),
                        size: rand(4, 7) * e.S, size1: rand(14, 24) * e.S, grow: 0.7, life: rand(20, 38),
                        a: 0.7, r: e.fuel ? 0.11 : 0.24, g: e.fuel ? 0.1 : 0.21, b: e.fuel ? 0.09 : 0.18,
                        drag: 0.9, buoy: 3.0, wind: 0.22, heat: Math.max(0, 0.8 - e.t * 0.2), cool: 0.7, fadeIn: 0.4,
                    });
                }
            } else if (!e.shell) this.active.splice(i, 1);
        }
        // fires: flickering flames + smoke, with a shared flickering light
        for (let i = this.fires.length - 1; i >= 0; i--) {
            const f = this.fires[i];
            f.t += dt;
            if (f.t > f.dur) { this.fires.splice(i, 1); continue; }
            const life = 1 - f.t / f.dur;
            const k = f.k * Math.min(1, life * 3);
            f.acc += dt * (10 + 30 * k);
            while (f.acc > 1) {
                f.acc -= 1;
                const ox = rand(-1, 1) * f.r, oz = rand(-1, 1) * f.r;
                const gy = gnd(f.p.x + ox, f.p.z + oz);
                const y0 = Math.max(gy, f.p.y);
                FX.fire.emit({ x: f.p.x + ox, y: y0 + 0.3, z: f.p.z + oz, vx: rand(-0.5, 0.5), vy: rand(2, 5), vz: rand(-0.5, 0.5), size: rand(1.0, 2.5) * (0.5 + k), size1: 0.4, grow: 1, life: rand(0.5, 1.1), heat: rand(0.7, 0.95), cool: 1.2, r: 1, g: 1, b: 1, a: 0.85, drag: 1.2, buoy: 4, wind: 0.6 });
                if (Math.random() < 0.35) FX.smoke.emit({ x: f.p.x + ox, y: y0 + 2, z: f.p.z + oz, vx: 0, vy: rand(2, 5), vz: 0, size: 1.5 + f.r * 0.3, size1: 6 + f.r * 1.5, life: rand(8, 16), a: 0.5 * k, r: 0.12, g: 0.11, b: 0.1, drag: 0.8, buoy: 1.6, wind: 0.35, heat: 0.4, cool: 1.5 });
            }
            f.lightT -= dt;
            if (f.lightT <= 0 && k > 0.3) { f.lightT = 0.45; lights.flash(f.p.x, f.p.y + 2.5, f.p.z, 0xff7a2a, 9000 * k * (1 + f.r * 0.2), 60 + f.r * 8, 0.6, 'fire'); }
        }
        for (let i = this.mapMarks.length - 1; i >= 0; i--) { this.mapMarks[i].life -= dt; if (this.mapMarks[i].life <= 0) this.mapMarks.splice(i, 1); }
    }
}
