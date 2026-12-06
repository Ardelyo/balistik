import * as THREE from 'three';
import { CFG, gnd, rand, clamp, lerp } from './config.js';
import { FX } from './particles.js';
import { ShockFront, updateGroundRings } from './blast.js';

// ---------------------------------------------------------------------------------------
// Explosion system: every detonation is built from a RECIPE (ground burst, structure hit,
// fuel BLEVE, vehicle, booster crash) and plays out as a timed sequence:
//   0 ms        flash: white-hot core, scene light, bloom, screen flash
//   0–1 s       fireball: turbulent lumps stalled by drag, cooling along a blackbody ramp;
//               a soot shell appears exactly where the flame dies (fire → smoke)
//   0–0.35 s    shock: visible shell + dust skirt racing along the ground
//   0–4 s       ejecta crown (dirt jets), rocks and burning fragments trailing smoke
//   0.2–6 s     buoyant column; big blasts roll into a mushroom cap (a vortex ring whose
//               top rolls outward and underside inward), then drift with altitude wind
//   0.4 s+      base surge: a low dust cloud spreading out and settling
//   long        crater, scorch, ejecta rays, smouldering crater and lingering fires
// Damage (targets.js) uses the blast overpressure at each structural cell.
// ---------------------------------------------------------------------------------------

const shellVert = `varying vec3 vN; varying vec3 vV; void main(){ vec4 wp = modelMatrix * vec4(position,1.0); vN = normalize(mat3(modelMatrix)*normal); vV = normalize(cameraPosition - wp.xyz); gl_Position = projectionMatrix * viewMatrix * wp; }`;
const shellFrag = `uniform float op; varying vec3 vN; varying vec3 vV; void main(){ float r = 1.0 - abs(dot(normalize(vN), vV)); float a = max(0.0, pow(r, 8.0) - 0.03) * op; gl_FragColor = vec4(vec3(0.9,0.93,1.0) * a, 1.0); }`;

const RECIPES = {
    // warhead on open ground: brown dust, big crater, mushroom of dust and smoke
    ground: { fire: 1.0, fireLife: 1.0, soot: [0.17, 0.15, 0.13], sootK: 0.85, dust: [0.62, 0.53, 0.41], dustK: 1.0, ejecta: 1.0, rocks: 1.0, crater: 1.0, column: 1.0, cap: 1.0, capH: 34, streamers: 8, sparks: 1.0, haze: 1.0, light: 0xff8a3a, lightDur: 2.2 },
    // warhead inside a building: pale concrete dust, more fragments, shallower crater
    structure: { fire: 0.9, fireLife: 1.0, soot: [0.21, 0.2, 0.19], sootK: 1.0, dust: [0.68, 0.66, 0.62], dustK: 1.5, ejecta: 0.4, rocks: 0.25, crater: 0.35, column: 1.2, cap: 0.9, capH: 30, streamers: 12, sparks: 1.3, haze: 1.5, light: 0xff9045, lightDur: 2.2 },
    // fuel tank BLEVE: slow rolling orange fireball, jet-black smoke, tall mushroom
    fuel: { fire: 2.4, fireLife: 2.6, soot: [0.06, 0.055, 0.05], sootK: 1.8, dust: [0.5, 0.45, 0.38], dustK: 0.35, ejecta: 0.1, rocks: 0.15, crater: 0.15, column: 1.6, cap: 1.5, capH: 62, streamers: 5, sparks: 0.6, haze: 0.4, light: 0xff7a22, lightDur: 6.5, rolling: true },
    // vehicle: small fireball, black smoke, ammunition cooking off for a few seconds
    vehicle: { fire: 0.7, fireLife: 1.2, soot: [0.08, 0.075, 0.07], sootK: 1.2, dust: [0.55, 0.48, 0.38], dustK: 0.4, ejecta: 0.2, rocks: 0.2, crater: 0.1, column: 0.8, cap: 0, capH: 0, streamers: 6, sparks: 1.4, haze: 0.3, light: 0xff8a3a, lightDur: 2.5, cookoff: true },
    // cluster bomblet: sharp small burst, sparks and a dust puff, no crater or mushroom
    bomblet: { fire: 0.55, fireLife: 0.7, soot: [0.2, 0.18, 0.16], sootK: 0.5, dust: [0.62, 0.53, 0.41], dustK: 0.6, ejecta: 0.5, rocks: 0.3, crater: 0, column: 0, cap: 0, capH: 0, streamers: 2, sparks: 1.4, haze: 0.2, light: 0xffa050, lightDur: 0.7 },
    // spent booster crash: residual hypergolic propellant → orange-brown nitrogen dioxide cloud
    // fuel-air explosive: the whole aerosol cloud burns at once → a wide, long, rolling fireball,
    // no crater, scorched area; strong negative phase (air rushing back)
    thermobaric: { fire: 3.0, fireLife: 2.3, soot: [0.09, 0.08, 0.07], sootK: 1.4, dust: [0.6, 0.52, 0.4], dustK: 1.5, ejecta: 0.15, rocks: 0.3, crater: 0, column: 1.8, cap: 1.6, capH: 70, streamers: 2, sparks: 0.5, haze: 1.2, light: 0xff8a2a, lightDur: 3.8, rolling: true, neg: 0.4 },
    // buried detonation of a penetrator: little flame reaches the air, a heaving eruption of soil,
    // a big crater, rocks thrown out
    buried: { fire: 0.12, fireLife: 0.6, soot: [0.32, 0.26, 0.2], sootK: 0.6, dust: [0.42, 0.33, 0.24], dustK: 2.4, ejecta: 3.0, rocks: 3.0, crater: 2.6, column: 1.3, cap: 0.5, capH: 24, streamers: 0, sparks: 0.15, haze: 1.6, light: 0xff9a50, lightDur: 0.5, neg: 0.08 },
    booster: { fire: 0.8, fireLife: 1.4, soot: [0.45, 0.25, 0.11], sootK: 1.3, dust: [0.6, 0.5, 0.38], dustK: 0.6, ejecta: 0.4, rocks: 0.5, crater: 0.4, column: 0.9, cap: 0, capH: 0, streamers: 4, sparks: 0.8, haze: 0.4, light: 0xff9a40, lightDur: 2.2 },
};

const _v = new THREE.Vector3(), _s = new THREE.Vector3(), _p = new THREE.Vector3();

export class Explosions {
    constructor(scene, ctx) {
        this.scene = scene;
        this.ctx = ctx; // { lights, terrain, targets, debris, sky, onShock(p, S, loud), onFlash(p, S) }
        this.active = [];
        this.fires = [];
        this.smoulders = [];
        this.pending = [];
        this.shellGeo = new THREE.SphereGeometry(1, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2);
        this.mapMarks = [];
    }

    get budget() { return clamp((FX.smoke ? FX.smoke.max : 5000) / 5000, 0.45, 1.5); }

    // S ≈ 1 for a missile warhead; opts: { kind, W (kg TNT for damage), direct }
    detonate(p, S = 1, opts = {}) {
        const { lights, terrain, targets, debris } = this.ctx;
        const kind = opts.kind || (opts.fuel ? 'fuel' : 'ground');
        const R = RECIPES[kind] || RECIPES.ground;
        const B = this.budget;
        const gy = gnd(p.x, p.z);
        const onGround = p.y - gy < 3;
        const W = opts.W || 450 * S * S * S;
        const sq = Math.sqrt(S);

        // 1. flash
        lights.flash(p.x, p.y + 2, p.z, 0xfff6e8, 7e5 * S * (R.rolling ? 0.6 : 1), 800 * sq, 0.25, 'flash');
        lights.flash(p.x, p.y + 4 * S, p.z, R.light, 5e4 * S * (R.rolling ? 1.6 : 1), 360 * sq, R.lightDur, 'fire');
        this.ctx.onFlash && this.ctx.onFlash(p, S * (R.rolling ? 1.3 : 1));
        FX.fire.emit({ x: p.x, y: p.y + 1.5 * S, z: p.z, size: 18 * S, size1: 34 * S, life: 0.16, heat: 1, cool: 2, r: 1, g: 1, b: 1, a: 1, drag: 0, wind: 0 });
        FX.fire.emit({ x: p.x, y: p.y + 3 * S, z: p.z, size: 22 * S, size1: 30 * S, life: 0.5, heat: 0.9, cool: 2.5, r: 1, g: 1, b: 1, a: 0.6, drag: 0, wind: 0, buoy: 6 });

        // 2a. pre-rendered fireball (flipbook): a main burst and two offset lobes for an
        // irregular silhouette; it plays white flash → fire → black smoke on its own
        if (FX.blast && kind !== 'booster') {
            const lift = onGround ? 0.55 : 0;
            const life = 1.5 + 1.1 * Math.sqrt(S);
            FX.blast.emit({ x: p.x, y: p.y + 9 * S * lift + 1, z: p.z, size: 20 * S, size1: 44 * S, grow: 1.6, life, a: 1, r: 1, g: 1, b: 1, drag: 1.5, buoy: 3, wind: 0.12, fadeIn: 0.02, rotV: rand(-0.25, 0.25) });
            for (let i = 0; i < 2; i++) {
                const a = rand(0, Math.PI * 2), o = 7 * S;
                FX.blast.emit({ x: p.x + Math.cos(a) * o, y: p.y + (5 + i * 6) * S * lift + 1, z: p.z + Math.sin(a) * o, size: 13 * S, size1: 30 * S, grow: 1.5, life: life * rand(0.8, 1.05), a: 0.9, r: 1, g: 0.97, b: 0.94, drag: 1.8, buoy: 3.5, wind: 0.15, fadeIn: 0.03, rotV: rand(-0.3, 0.3) });
            }
        }
        // 2b. fireball particles with their soot shell (fewer now that the flipbook carries the core)
        const nf = Math.round(42 * R.fire * Math.pow(S, 0.7) * B * (FX.blast ? 0.6 : 1));
        for (let i = 0; i < nf; i++) {
            const th = Math.random() * Math.PI * 2, ph = Math.acos(rand(onGround ? 0.05 : -1, 1));
            _v.set(Math.sin(ph) * Math.cos(th), Math.cos(ph), Math.sin(ph) * Math.sin(th));
            const sp = rand(22, 62) * sq * (R.rolling ? 0.5 : 1);
            const life = rand(0.7, 1.4) * R.fireLife;
            const s0 = rand(4, 7) * S * (R.rolling ? 1.3 : 1), s1 = rand(10, 18) * S * (R.fire > 1 ? 1.35 : 1);
            const buoy = R.rolling ? 18 : 10;
            FX.fire.emit({
                x: p.x + _v.x, y: p.y + _v.y + 0.5, z: p.z + _v.z,
                vx: _v.x * sp, vy: _v.y * sp * (R.rolling ? 0.7 : 1), vz: _v.z * sp,
                size: s0, size1: s1, grow: 1.4, life, heat: 1, cool: 1.0 / R.fireLife, r: 1, g: 1, b: 1, a: 0.9,
                drag: 4.5, buoy, wind: 0.15,
            });
            if (Math.random() < R.sootK * 0.8) FX.smoke.emit({
                x: p.x + _v.x, y: p.y + _v.y + 0.5, z: p.z + _v.z,
                vx: _v.x * sp, vy: _v.y * sp * (R.rolling ? 0.7 : 1), vz: _v.z * sp,
                size: s1 * 0.7, size1: s1 * 1.7, grow: 0.8, life: rand(12, 22), a: 0.78,
                r: R.soot[0], g: R.soot[1], b: R.soot[2], heat: 0.55, cool: 0.9,
                drag: 4.0, buoy: buoy * 0.55, wind: 0.2, fadeIn: life * 0.65,
            });
        }

        // 3. shock shell (visible ~0.35 s) + ground dust skirt
        const shell = new THREE.Mesh(this.shellGeo, new THREE.ShaderMaterial({ uniforms: { op: { value: 1 } }, vertexShader: shellVert, fragmentShader: shellFrag, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
        shell.position.set(p.x, gy, p.z);
        this.scene.add(shell);
        const D = R.dust;
        if (onGround) {
            const ns = Math.round(38 * R.dustK * S * B);
            for (let i = 0; i < ns; i++) {
                const a = (i / ns) * Math.PI * 2 + rand(-0.05, 0.05), sp = rand(45, 85) * sq;
                FX.smoke.emit({
                    x: p.x + Math.cos(a) * 3, y: gy + 1, z: p.z + Math.sin(a) * 3,
                    vx: Math.cos(a) * sp, vy: rand(1, 4), vz: Math.sin(a) * sp,
                    size: 3 * S, size1: rand(12, 20) * S, grow: 0.5, life: rand(7, 13),
                    a: 0.55, r: D[0], g: D[1], b: D[2], drag: 2.6, buoy: 0.6, wind: 0.25, heat: 0.15, cool: 2, fadeIn: 0.05,
                });
            }
        }

        // 4. ejecta crown, rocks and burning fragments
        if (onGround) {
            const nj = Math.round(26 * R.ejecta * S * B);
            for (let i = 0; i < nj; i++) {
                const a = Math.random() * Math.PI * 2, el = rand(0.9, 1.45), sp = rand(25, 55) * sq;
                const vx = Math.cos(a) * Math.cos(el) * sp, vy = Math.sin(el) * sp, vz = Math.sin(a) * Math.cos(el) * sp;
                for (let k = 0; k < 3; k++) FX.smoke.emit({
                    x: p.x, y: gy + 0.5, z: p.z, vx: vx * (1 - k * 0.15), vy: vy * (1 - k * 0.15), vz: vz * (1 - k * 0.15),
                    size: 1.6 * S, size1: rand(5, 9) * S, life: rand(2.2, 4), a: 0.75, r: D[0] * 0.55, g: D[1] * 0.55, b: D[2] * 0.55,
                    drag: 0.35, grav: 9.8, wind: 0.05, fadeIn: 0.02,
                });
            }
            const pos = _p.set(p.x, gy + 1, p.z);
            const nr = Math.round(16 * R.rocks * S);
            for (let i = 0; i < nr; i++) {
                const a = Math.random() * Math.PI * 2, el = rand(0.5, 1.4), sp = rand(18, 48) * sq;
                _v.set(Math.cos(a) * Math.cos(el) * sp, Math.sin(el) * sp, Math.sin(a) * Math.cos(el) * sp);
                const k = rand(0.25, 1.1) * sq;
                _s.set(k * rand(0.7, 1.4), k * rand(0.6, 1.1), k * rand(0.7, 1.4));
                debris.rock.spawn(pos, _v, _s, Math.random() < 0.2 ? 1.5 : 0);
            }
            if (kind === 'structure') {
                // pulverised concrete and twisted metal from the hit structure
                for (let i = 0; i < Math.round(12 * S); i++) {
                    const a = Math.random() * Math.PI * 2, el = rand(0.3, 1.2), sp = rand(20, 55) * sq;
                    _v.set(Math.cos(a) * Math.cos(el) * sp, Math.sin(el) * sp, Math.sin(a) * Math.cos(el) * sp);
                    const k = rand(0.4, 1.3);
                    debris.concrete.spawn(_p.set(p.x, p.y + 1, p.z), _v, _s.set(k * rand(0.6, 1.3), k * rand(0.3, 0.8), k * rand(0.6, 1.3)), Math.random() < 0.3 ? 2 : 0);
                }
            }
        }
        // fragments that streak out trailing dark smoke (the classic HE "fingers")
        const nst = Math.round(R.streamers * sq * Math.min(1.2, B));
        for (let i = 0; i < nst; i++) {
            const a = Math.random() * Math.PI * 2, el = rand(0.55, 1.25), sp = rand(40, 70) * sq;
            _v.set(Math.cos(a) * Math.cos(el) * sp, Math.sin(el) * sp, Math.sin(a) * Math.cos(el) * sp);
            const k = rand(0.3, 0.6);
            debris.metal.spawn(_p.set(p.x, p.y + 1.5, p.z), _v, _s.set(k, k * 0.5, k * 0.8), rand(2.2, 3.8));
        }
        // sparks / hot fragments
        const nk = Math.round(70 * R.sparks * S * Math.min(1.2, B));
        for (let i = 0; i < nk; i++) {
            const th = Math.random() * Math.PI * 2, ph = Math.acos(rand(onGround ? 0.1 : -1, 1));
            const sp = rand(40, 130) * sq;
            FX.spark.emit({
                x: p.x, y: p.y + 1, z: p.z,
                vx: Math.sin(ph) * Math.cos(th) * sp, vy: Math.cos(ph) * sp, vz: Math.sin(ph) * Math.sin(th) * sp,
                size: rand(0.4, 0.9), size1: 0.15, life: rand(0.6, 2.0), heat: 1, cool: 1.1, r: 1, g: 1, b: 1, a: 1,
                drag: 0.25, grav: 9.8, wind: 0,
            });
        }

        // 5. ground: crater, scorch, ejecta rays, landscape damage (rocks thrown, scrub flattened)
        if (onGround) {
            if (R.crater > 0) terrain.addCrater(p.x, p.z, 4.2 * S * Math.cbrt(R.crater), 1.7 * S * R.crater);
            terrain.paintDamage(p.x, p.z, 16 * S * (R.rolling ? 1.4 : 1), 1, R.ejecta, 1);
            if (R.ejecta > 0.3) terrain.paintRays && terrain.paintRays(p.x, p.z, 34 * S * R.ejecta, 14);
            terrain.blast && terrain.blast(p.x, p.z, W, (rp, rv, rs) => debris.rock.spawn(rp, rv, rs, 0), (fp, r) => this.addFire(fp, r, rand(8, 20), 0.45));
        }

        // 6. damage
        const destroyed = targets ? targets.applyBlast(p, W, opts.direct) : [];

        // physical blast wave: Rankine–Hugoniot front that pushes smoke, dust and debris outward
        if (!opts.quiet && !opts.noShock && W >= 5) new ShockFront(p, W, { neg: R.neg !== undefined ? R.neg : 0.12 });

        // shock arrival → camera + sound (handled by host)
        // quiet: part of a ripple (cluster bomblets) whose sound another burst already carries
        if (!opts.quiet) this.ctx.onShock && this.ctx.onShock(p, S, R.rolling ? 1.5 : 1, kind);

        this.active.push({ p: p.clone(), gy, S, t: 0, shell, R, kind, smokeT: 0, capT: 0, fireT: 0, hazed: false, onGround, popT: rand(0.4, 1.0) });
        // lingering fires and a smouldering crater
        if (onGround && kind === 'bomblet') { if (Math.random() < 0.5) this.addFire(new THREE.Vector3(p.x, gy, p.z), 1.2, rand(4, 9), 0.4); }
        else if (onGround) {
            const nFire = kind === 'fuel' ? 5 : kind === 'structure' ? 3 : Math.round(2 + S * 2);
            for (let i = 0; i < nFire; i++) this.addFire(new THREE.Vector3(p.x + rand(-5, 5) * S, gy, p.z + rand(-5, 5) * S), 2.5 * S * (R.rolling ? 1.5 : 1), rand(6, 18) * (R.rolling ? 2.5 : 1), R.rolling ? 1.2 : 0.5);
            this.smoulders.push({ p: new THREE.Vector3(p.x, gy, p.z), t: 0, dur: rand(40, 70) * Math.min(1.5, S), r: 3 * S, acc: 0, col: kind === 'fuel' ? 0.1 : 0.32 });
        }
        this.mapMarks.push({ x: p.x, z: p.z, life: 4, S });
        return destroyed;
    }

    secondary(p, delay, S, kind = 'fuel') { this.pending.push({ p, delay, S, kind }); }

    // Thermobaric warhead, stage 1: the burster ruptures the case and throws the fuel out into an
    // aerosol cloud (radius ~ 2.6·m^(1/3) m for m kg of fuel); stage 2 (after `delay`) ignites it.
    thermobaric(p, C, direct) {
        const B = this.budget;
        const Rc = 2.6 * Math.cbrt(C.fuel);
        this.ctx.lights.flash(p.x, p.y, p.z, 0xfff0d0, 6e4, 140, 0.12, 'flash');
        for (let i = 0; i < Math.round(70 * B); i++) {
            const th = Math.random() * Math.PI * 2, ph = Math.acos(rand(-0.3, 1));
            const sp = rand(0.5, 1.0) * Rc / 0.12;
            FX.smoke.emit({ x: p.x, y: p.y, z: p.z,
                vx: Math.sin(ph) * Math.cos(th) * sp, vy: Math.cos(ph) * sp * 0.6 - 10, vz: Math.sin(ph) * Math.sin(th) * sp,
                size: 1.2, size1: Rc * rand(0.35, 0.55), grow: 0.4, life: rand(0.5, 0.9), a: 0.42,
                r: 0.84, g: 0.82, b: 0.74, drag: 9, buoy: 0, wind: 0.4, heat: 0, cool: 1, fadeIn: 0.02 });
        }
        for (let i = 0; i < 16; i++) FX.spark.emit({ x: p.x, y: p.y, z: p.z, vx: rand(-40, 40), vy: rand(-20, 30), vz: rand(-40, 40), size: 0.35, size1: 0.08, life: rand(0.2, 0.5), heat: 1, cool: 2, r: 1, g: 1, b: 1, a: 1, drag: 1, wind: 0 });
        this.pending.push({ thermo: true, p: p.clone(), delay: C.delay, Rc, C, direct });
    }

    _thermoIgnite(e) {
        const { p, Rc, C } = e, B = this.budget;
        // the cloud has settled toward the ground: ignite at its centre
        const gy = gnd(p.x, p.z);
        const c = new THREE.Vector3(p.x, Math.max(gy + Rc * 0.35, p.y - Rc * 0.3), p.z);
        // TNT equivalence of a fuel-air explosive ≈ 3 per kg of fuel (heat of combustion with
        // atmospheric oxygen) — but spread over the cloud, so the near-field peak is lower and
        // the pressure lasts longer
        this.detonate(c.clone().setY(gy + 0.5), 1.6, { kind: 'thermobaric', W: C.fuel * 3, direct: e.direct });
        for (let i = 0; i < Math.round(110 * B); i++) {
            const th = Math.random() * Math.PI * 2, r = Math.cbrt(Math.random()) * Rc, ph = Math.acos(rand(-0.4, 1));
            const x = c.x + Math.sin(ph) * Math.cos(th) * r, y = Math.max(gy + 1, c.y + Math.cos(ph) * r * 0.6), z = c.z + Math.sin(ph) * Math.sin(th) * r;
            FX.fire.emit({ x, y, z, vx: (x - c.x) * 2.5, vy: rand(4, 14), vz: (z - c.z) * 2.5,
                size: rand(3, 6), size1: rand(9, 16), grow: 1.3, life: rand(0.9, 2.0), heat: 1, cool: 0.6, r: 1, g: 1, b: 1, a: 0.9, drag: 2.5, buoy: 14, wind: 0.2 });
        }
        this.ctx.terrain.paintDamage(c.x, c.z, Rc * 1.6, 1, 0.3, 0.8);
        for (let i = 0; i < 6; i++) this.addFire(new THREE.Vector3(c.x + rand(-1, 1) * Rc, gy, c.z + rand(-1, 1) * Rc), rand(2, 4), rand(10, 25), 0.8);
    }

    // Penetrator detonating `depth` metres underground. Scaled depth λ = depth / W^(1/3) sets how
    // much of the energy vents to the air and the crater size (optimum cratering near λ ≈ 0.5–1;
    // beyond ≈ 2 the charge only heaves the ground: a camouflet).
    buried(p, depth, W, S, direct) {
        const lam = depth / Math.cbrt(W);
        const vent = clamp(Math.exp(-1.3 * lam), 0.12, 1);
        const craterK = lam < 0.25 ? 1 : lam < 1.4 ? 1.35 : lam < 2.2 ? 0.7 : 0.25;
        const q = p.clone(); q.y = gnd(q.x, q.z);
        this.detonate(q, S * craterK, { kind: 'buried', W: W * vent, direct });
        // ground shock: soil heave and a ring of rising dust around the crater
        const B = this.budget, r0 = 6 * S * craterK;
        for (let i = 0; i < Math.round(40 * B); i++) {
            const a = Math.random() * Math.PI * 2, rr = r0 * rand(0.8, 2.5);
            const x = q.x + Math.cos(a) * rr, z = q.z + Math.sin(a) * rr;
            FX.smoke.emit({ x, y: gnd(x, z) + 0.5, z, vx: Math.cos(a) * 6, vy: rand(3, 9), vz: Math.sin(a) * 6,
                size: 2, size1: rand(8, 14), grow: 0.6, life: rand(8, 14), a: 0.55, r: 0.45, g: 0.37, b: 0.28, drag: 1.2, wind: 0.3, heat: 0, cool: 1, fadeIn: 0.1 });
        }
        return lam;
    }

    addFire(p, radius, duration, intensity = 1) {
        this.fires.push({ p, r: radius, t: 0, dur: duration, k: intensity, acc: 0, lightT: 0, slot: null });
    }

    _column(e, dt) {
        const R = e.R, S = e.S, B = this.budget, t = e.t;
        const colDur = (R.rolling ? 7 : 4.6) * Math.min(1.3, R.column);
        if (t > colDur || R.column <= 0) return;
        const sq = Math.sqrt(S);
        const capH = R.capH * sq;
        const capY = e.gy + 4 + capH * (1 - Math.exp(-t / (R.rolling ? 2.2 : 1.6)));
        const capV = capH * Math.exp(-t / 1.6) / 1.6;
        const capR = (4 + 5 * (1 - Math.exp(-t / 2))) * Math.pow(S, 0.6) * Math.max(0.6, R.cap);
        e.smokeT += dt;
        const rate = 0.04 / (B * R.column);
        const D = R.dust, K = R.soot;
        while (e.smokeT > rate) {
            e.smokeT -= rate;
            // stem: dust low, smoke high, drawn upward into the cap
            const yf = Math.pow(Math.random(), 1.4);
            const top = R.cap > 0 ? capY : e.gy + 6 + Math.min(t * 9, 40) * S;
            const y = e.gy + 2 + (top - e.gy - 2) * yf * 0.92;
            const jr = (2.5 + 2.5 * (1 - yf)) * S;
            const a = Math.random() * Math.PI * 2;
            FX.smoke.emit({
                x: e.p.x + Math.cos(a) * jr * Math.random(), y, z: e.p.z + Math.sin(a) * jr * Math.random(),
                vx: -Math.cos(a) * 1.2, vy: rand(4, 9) * sq * (1 - t / (colDur * 1.4)), vz: -Math.sin(a) * 1.2,
                size: rand(3.5, 6) * S, size1: rand(12, 20) * S, grow: 0.7, life: rand(18, 30),
                a: 0.7, r: lerp(D[0], K[0], yf), g: lerp(D[1], K[1], yf), b: lerp(D[2], K[2], yf),
                drag: 0.9, buoy: 2.6, wind: 0.22, heat: Math.max(0, 0.75 - t * 0.25), cool: 0.7, fadeIn: 0.4,
            });
            // mushroom cap: a rising vortex ring (top rolls outward, underside inward)
            if (R.cap > 0 && t > 0.25) {
                const phi = Math.random() * Math.PI * 2, psi = Math.random() * Math.PI * 2;
                const rm = capR * 0.45, cr = Math.cos(phi), sr = Math.sin(phi);
                const rr = capR + rm * Math.cos(psi);
                const roll = 4.2 * sq * R.cap;
                const vr = Math.sin(psi) * roll, vu = -Math.cos(psi) * roll;
                FX.smoke.emit({
                    x: e.p.x + cr * rr, y: capY + rm * Math.sin(psi), z: e.p.z + sr * rr,
                    vx: cr * vr, vy: vu + capV * 0.85, vz: sr * vr,
                    size: rand(5, 8) * S, size1: rand(15, 24) * S * R.cap, grow: 0.8, life: rand(22, 36),
                    a: 0.72, r: K[0] * (0.9 + 0.2 * Math.random()), g: K[1], b: K[2],
                    drag: 1.2, buoy: 1.4, wind: 0.26, heat: Math.max(0, 0.65 - t * 0.35) * (R.rolling ? 1.4 : 1), cool: 0.8, fadeIn: 0.5,
                });
            }
        }
        // fuel fireball keeps rolling upward with the cap for a couple of seconds
        if (R.rolling && t < R.fireLife * 0.9) {
            e.fireT += dt;
            while (e.fireT > 0.03 / B) {
                e.fireT -= 0.03 / B;
                const a = Math.random() * Math.PI * 2, rr = capR * rand(0.2, 1.0);
                FX.fire.emit({
                    x: e.p.x + Math.cos(a) * rr, y: capY + rand(-0.4, 0.4) * capR, z: e.p.z + Math.sin(a) * rr,
                    vx: Math.cos(a) * 3, vy: capV + rand(2, 6), vz: Math.sin(a) * 3,
                    size: rand(6, 10) * S, size1: rand(12, 18) * S, life: rand(0.8, 1.5), heat: 1, cool: 0.9, r: 1, g: 1, b: 1, a: 0.85, drag: 2, buoy: 8, wind: 0.2,
                });
            }
        }
        // base surge: a low dust cloud spreading out and settling
        if (!e.hazed && t > 0.4 && e.onGround) {
            e.hazed = true;
            const n = Math.round(14 * R.haze * B);
            for (let i = 0; i < n; i++) {
                const a = Math.random() * Math.PI * 2, r0 = rand(8, 26) * S, sp = rand(3, 7) * sq;
                FX.smoke.emit({
                    x: e.p.x + Math.cos(a) * r0, y: e.gy + rand(1.5, 4) * S, z: e.p.z + Math.sin(a) * r0,
                    vx: Math.cos(a) * sp, vy: rand(0.2, 0.8), vz: Math.sin(a) * sp,
                    size: 14 * S, size1: rand(32, 46) * S, grow: 0.6, life: rand(30, 50),
                    a: 0.22, r: D[0], g: D[1], b: D[2], drag: 0.5, buoy: 0.15, wind: 0.3, fadeIn: 1.2,
                });
            }
        }
    }

    _cookoff(e, dt) {
        // ammunition cooking off in a burning vehicle: irregular pops with tracer sparks
        if (e.t > 5) return;
        e.popT -= dt;
        if (e.popT > 0) return;
        e.popT = rand(0.15, 0.9);
        const { lights } = this.ctx;
        const p = _p.set(e.p.x + rand(-1.5, 1.5), e.gy + 1.2, e.p.z + rand(-1.5, 1.5));
        lights.flash(p.x, p.y + 1, p.z, 0xffb060, 1.2e4, 70, 0.25, 'flash');
        FX.fire.emit({ x: p.x, y: p.y, z: p.z, size: 2.5, size1: 5, life: 0.25, heat: 1, cool: 4, r: 1, g: 1, b: 1, a: 1, drag: 2, wind: 0 });
        for (let i = 0; i < 8; i++) {
            const th = Math.random() * Math.PI * 2, el = rand(0.2, 1.4), sp = rand(25, 60);
            FX.spark.emit({ x: p.x, y: p.y, z: p.z, vx: Math.cos(th) * Math.cos(el) * sp, vy: Math.sin(el) * sp, vz: Math.sin(th) * Math.cos(el) * sp, size: 0.5, size1: 0.2, life: rand(0.6, 1.4), heat: 1, cool: 0.9, r: 1, g: 1, b: 1, a: 1, drag: 0.3, grav: 9.8, wind: 0 });
        }
        this.ctx.onShock && this.ctx.onShock(p.clone(), 0.12, 0.6);
    }

    update(dt, t) {
        updateGroundRings(dt);
        const { lights } = this.ctx;
        for (let i = this.pending.length - 1; i >= 0; i--) {
            const e = this.pending[i];
            e.delay -= dt;
            if (e.delay <= 0) { this.pending.splice(i, 1); if (e.fn) e.fn(); else if (e.thermo) this._thermoIgnite(e); else this.detonate(e.p, e.S, { kind: e.kind, W: 300 * e.S }); }
        }
        for (let i = this.active.length - 1; i >= 0; i--) {
            const e = this.active[i];
            e.t += dt;
            // shock shell expands at ~c, fades quickly
            if (e.shell) {
                const r = 8 + CFG.SOUND_SPEED * e.t * 0.9;
                e.shell.scale.setScalar(r);
                e.shell.material.uniforms.op.value = (1 - e.t / 0.35) ** 2 * 0.14 * (1 - 0.85 * (this.ctx.sky ? this.ctx.sky.nightness : 0));
                if (e.t > 0.35) { this.scene.remove(e.shell); e.shell.material.dispose(); e.shell = null; }
            }
            this._column(e, dt);
            if (e.R.cookoff) this._cookoff(e, dt);
            if (e.t > 9 && !e.shell) this.active.splice(i, 1);
        }
        // smouldering craters: thin grey wisps for a minute
        const B = this.budget;
        for (let i = this.smoulders.length - 1; i >= 0; i--) {
            const s = this.smoulders[i];
            s.t += dt;
            if (s.t > s.dur) { this.smoulders.splice(i, 1); continue; }
            s.acc += dt * 2.2 * B * (1 - s.t / s.dur);
            while (s.acc > 1) {
                s.acc -= 1;
                FX.smoke.emit({ x: s.p.x + rand(-1, 1) * s.r, y: s.p.y + 0.5, z: s.p.z + rand(-1, 1) * s.r, vx: 0, vy: rand(1.5, 3), vz: 0, size: 1.5, size1: rand(8, 13), life: rand(12, 20), a: 0.22, r: s.col, g: s.col * 0.95, b: s.col * 0.9, drag: 0.8, buoy: 1.2, wind: 0.4, heat: 0.15, cool: 1 });
            }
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
                // a rolling tongue of pre-rendered flame now and then
                if (FX.flame && Math.random() < 0.12 + 0.1 * k) FX.flame.emit({ x: f.p.x + ox * 0.6, y: y0 + 1 + f.r * 0.35, z: f.p.z + oz * 0.6, vx: 0, vy: rand(1, 2.5), vz: 0, size: (1.6 + f.r * 0.7) * (0.6 + k), size1: (2.6 + f.r * 1.1) * (0.6 + k), grow: 1, life: rand(0.7, 1.2), a: 0.75 * k, r: 1, g: 0.9, b: 0.8, drag: 1, buoy: 2, wind: 0.4, fadeIn: 0.15 });
                if (Math.random() < 0.35) FX.smoke.emit({ x: f.p.x + ox, y: y0 + 2, z: f.p.z + oz, vx: 0, vy: rand(2, 5), vz: 0, size: 1.5 + f.r * 0.3, size1: 6 + f.r * 1.5, life: rand(8, 16), a: 0.5 * k, r: 0.12, g: 0.11, b: 0.1, drag: 0.8, buoy: 1.6, wind: 0.35, heat: 0.4, cool: 1.5 });
            }
            f.lightT -= dt;
            if (f.lightT <= 0 && k > 0.3) { f.lightT = 0.45; lights.flash(f.p.x, f.p.y + 2.5, f.p.z, 0xff7a2a, 4500 * k * (1 + f.r * 0.2), 60 + f.r * 8, 0.6, 'fire'); }
        }
        for (let i = this.mapMarks.length - 1; i >= 0; i--) { this.mapMarks[i].life -= dt; if (this.mapMarks[i].life <= 0) this.mapMarks.splice(i, 1); }
    }
}
