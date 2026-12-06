import * as THREE from 'three';
import { CFG, ENV, gnd, clamp, rand, smoothstep, windBase, addField, removeField } from './config.js';
import { FX } from './particles.js';
import { ShockFront, rangeForPressure } from './blast.js';

// ---------------------------------------------------------------------------
// Nuclear airburst (fictional weapon, effects from the open scaling laws of Glasstone & Dolan,
// "The Effects of Nuclear Weapons", 1977). World distances here are true metres (objects are
// built at real size); only the cloud's rise is time-compressed like the rest of the flight model.
//  - blast: half of the yield; W_eq ≈ 1e6 kg TNT per kt (0.5 blast fraction × ~2 for the Mach
//    reflection of an airburst) fed to the same overpressure fit and Rankine–Hugoniot shock model
//    as every other explosion → overpressure rings, a damage wave that sweeps outward at the
//    real shock speed, the dust skirt of the Mach stem, the shock wind and the negative phase
//  - optimum height of burst for the 5 psi range ≈ 230 m · W^(1/3)
//  - fireball: maximum radius ≈ 66 m · W^0.4, the double thermal pulse (a short first flash, a
//    minimum, then the main pulse peaking at t₂ ≈ 0.032 s · W^0.5), blackbody cooling
//  - thermal radiation: 35 % of the yield; fluence Q = 0.35·W·τ / (4πR²), atmospheric
//    transmittance τ = e^(−R/V) with the weather's visibility → ignition and burns radius
//  - mushroom cloud: the hot fireball rises as a buoyant vortex ring (Hill's spherical vortex:
//    the toroidal circulation that rolls the cap), entraining air; afterwinds draw dust up the
//    stem; stabilisation height interpolated from Glasstone fig. 2.16; the cap spreads and is
//    sheared by the wind at its height
//  - condensation (Wilson) cloud: in humid air the rarefaction behind the shock briefly
//    condenses a shell of fog
// ---------------------------------------------------------------------------
export function nukeHOB(kt) { return 230 * Math.cbrt(kt); }
const WEQ = (kt) => 1e6 * kt;

// cloud-top height (m) vs yield (kt), log-log interpolation of Glasstone fig. 2.16
const TOP = [[0.1, 2200], [1, 4400], [10, 7600], [20, 9500], [100, 12500], [1000, 19000]];
function cloudTop(kt) {
    const lk = Math.log10(kt);
    for (let i = 1; i < TOP.length; i++) {
        if (kt <= TOP[i][0] || i === TOP.length - 1) {
            const a = TOP[i - 1], b = TOP[i], f = (lk - Math.log10(a[0])) / (Math.log10(b[0]) - Math.log10(a[0]));
            return Math.pow(10, Math.log10(a[1]) + f * (Math.log10(b[1]) - Math.log10(a[1])));
        }
    }
    return 4400;
}
function visibility() { return 22000 / (ENV.w.fog || 1) / (1 + (ENV.w.rain || 0) * 1.5); }
// thermal fluence (cal/cm²) at slant range R (m)
export function thermalFluence(kt, R) { return 0.35 * kt * 1e12 * Math.exp(-R / visibility()) / (4 * Math.PI * R * R * 1e4); }
function rangeForFluence(kt, Q) {
    let a = 1, b = 60000;
    for (let i = 0; i < 60; i++) { const m = (a + b) / 2; if (thermalFluence(kt, m) > Q) a = m; else b = m; }
    return (a + b) / 2;
}

// ground ranges of the classic damage rings for a yield and burst height
export function nukeRings(kt, hob = nukeHOB(kt)) {
    const W = WEQ(kt);
    const ground = (slant) => Math.sqrt(Math.max(0, slant * slant - hob * hob));
    return {
        fireball: 66 * Math.pow(kt, 0.4),
        hob,
        rings: [
            { id: 'psi20', label: '20 psi · beton hancur', kPa: 138, r: ground(rangeForPressure(138, W)), col: '255,70,40' },
            { id: 'psi5', label: '5 psi · bangunan runtuh', kPa: 34.5, r: ground(rangeForPressure(34.5, W)), col: '255,150,40' },
            { id: 'thermal', label: 'luka bakar tingkat 3', Q: 8, r: ground(rangeForFluence(kt, 8)), col: '255,220,90' },
            { id: 'psi1', label: '1 psi · kaca pecah', kPa: 6.9, r: ground(rangeForPressure(6.9, W)), col: '150,200,255' },
        ],
        cloudTop: cloudTop(kt),
    };
}

// ---------------------------------------------------------------- fireball shader
const fbVert = /* glsl */`
varying vec3 vP; varying vec3 vN; varying vec3 vV;
void main(){ vP = position; vec4 wp = modelMatrix * vec4(position, 1.0);
  vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - wp.xyz);
  gl_Position = projectionMatrix * viewMatrix * wp; }`;
const fbFrag = /* glsl */`
uniform float time, temp, inten, alpha, churn; varying vec3 vP; varying vec3 vN; varying vec3 vV;
float hash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x){ vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z); }
float fbm(vec3 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++){ s += a * noise(p); p = p * 2.03 + vec3(1.7, 9.2, 3.1); a *= 0.5; } return s; }
// blackbody colour (approximation of the Planck locus, 1000–12000 K)
vec3 blackbody(float T){
  T = clamp(T, 1000.0, 12000.0) / 100.0;
  float r = T <= 66.0 ? 1.0 : clamp(1.29293618 * pow(T - 60.0, -0.1332047592), 0.0, 1.0);
  float g = T <= 66.0 ? clamp(0.39008157 * log(T) - 0.63184144, 0.0, 1.0) : clamp(1.12989086 * pow(T - 60.0, -0.0755148492), 0.0, 1.0);
  float b = T >= 66.0 ? 1.0 : (T <= 19.0 ? 0.0 : clamp(0.54320678 * log(T - 10.0) - 1.19625408, 0.0, 1.0));
  return vec3(r, g, b);
}
void main(){
  vec3 p = normalize(vP);
  float n = fbm(p * 3.2 + vec3(0.0, -time * 0.35, time * 0.12));
  float n2 = fbm(p * 7.0 - vec3(time * 0.2));
  float mu = clamp(dot(normalize(vN), vV), 0.0, 1.0);
  // hot cells and darker, cooler sooty billows grow as the fireball cools (churn 0 → 1)
  float cells = mix(1.0, 0.45 + 0.9 * n * (0.7 + 0.6 * n2), churn);
  float T = temp * mix(0.92 + 0.12 * n, cells, churn * 0.8) * mix(0.82, 1.0, mu);
  vec3 col = blackbody(T) * inten * (0.6 + 0.6 * cells);
  // optically thick early fireball: hard edge; later the rim frays
  float edge = smoothstep(0.0, mix(0.08, 0.5, churn), mu + (n - 0.5) * 0.4 * churn);
  gl_FragColor = vec4(col, alpha * edge);
}`;

// condensation shell: thin fog that is densest where the line of sight grazes the shell (rim),
// broken up into cells, lit from above, fading from its lower edge where the ground reflection
// heats the air
const wilVert = /* glsl */`
varying vec3 vP; varying vec3 vN; varying vec3 vV; varying vec3 vW;
void main(){ vP = position; vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xyz;
  vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - wp.xyz);
  gl_Position = projectionMatrix * viewMatrix * wp; }`;
const wilFrag = /* glsl */`
uniform float op, t, groundY; uniform vec3 sunDir; varying vec3 vP; varying vec3 vN; varying vec3 vV; varying vec3 vW;
float hash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x){ vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z); }
void main(){
  vec3 n = normalize(vN);
  float mu = abs(dot(n, vV));
  float rim = pow(1.0 - mu, 2.2);
  vec3 q = normalize(vP) * 6.0;
  float cell = noise(q + t * 0.3) * 0.6 + noise(q * 2.3) * 0.4;
  float a = op * (0.12 + 0.88 * rim) * smoothstep(0.25, 0.75, cell);
  a *= smoothstep(groundY, groundY + 60.0, vW.y);
  float lit = 0.75 + 0.35 * max(0.0, dot(n, sunDir));
  gl_FragColor = vec4(vec3(0.93, 0.95, 0.97) * lit, a);
}`;
const _w = { x: 0, y: 0, z: 0 };
const _v = new THREE.Vector3();

export class NuclearDetonation {
    // ctx: { scene, lights, terrain, targets, explosions, onFlash(p, S), onShockArrive(p, kPa), camera }
    constructor(ctx, p, kt) {
        this.ctx = ctx; this.kt = kt; this.t = 0; this.alive = true;
        this.p = p.clone();
        this.gy = gnd(p.x, p.z);
        this.hob = Math.max(0, p.y - this.gy);
        this.W = WEQ(kt);
        const info = nukeRings(kt, this.hob);
        this.info = info;
        this.Rmax = info.fireball;
        this.t2 = 0.032 * Math.sqrt(kt);                  // time of the main thermal maximum
        this.tGrow = 0.25 * Math.pow(kt, 0.3);             // fireball reaches its maximum size
        this.tCool = 2.2 * Math.pow(kt, 0.3);              // luminous cooling time constant
        // cloud
        const top = info.cloudTop;
        this.av = 0.14 * top; this.ah = 0.26 * top;        // final cap half-height / radius
        this.zcF = this.gy + top - this.av;                // final cap centre height
        this.tauR = clamp(22 * Math.sqrt(top / 7600), 10, 32);
        this.c = this.p.clone();                           // cap centre (drifts with the wind)
        this.U = 0; this.a = this.Rmax * 0.8; this.aH = this.a;
        this.budget = FX.cloud ? FX.cloud.max : 1500;
        this.emitted = { hot: 0, cond: 0, stem: 0, skirt: 0 };
        this.thermalDone = false; this.cameraHit = false;
        // shock front (also a wind field) and the cap's flow field
        this.shock = new ShockFront(p, this.W, { neg: 0.18, minKPa: 1.2 });
        addField(this);
        // structures in distance order for the outward damage wave
        this.pendingS = ctx.targets ? ctx.targets.structures.filter(s => s.alive || s.B)
            .map(s => ({ s, d: s.box.distanceToPoint(p) })).filter(o => o.d < info.rings[3].r * 1.2 + this.hob).sort((a, b) => a.d - b.d) : [];
        this.terrainR = 0;

        // fireball mesh
        this.fbMat = new THREE.ShaderMaterial({
            uniforms: { time: { value: 0 }, temp: { value: 9000 }, inten: { value: 40 }, alpha: { value: 1 }, churn: { value: 0 } },
            vertexShader: fbVert, fragmentShader: fbFrag, transparent: true, depthWrite: false,
        });
        this.fb = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 32), this.fbMat);
        this.fb.position.copy(p); this.fb.scale.setScalar(1); this.fb.renderOrder = 3;
        this.fb.frustumCulled = false;
        ctx.scene.add(this.fb);
        // condensation (Wilson) shell
        this.wilsonMat = new THREE.ShaderMaterial({ uniforms: { op: { value: 0 }, t: { value: 0 }, groundY: { value: this.gy }, sunDir: { value: new THREE.Vector3(0.3, 0.9, 0.2).normalize() } },
            vertexShader: wilVert, fragmentShader: wilFrag, transparent: true, depthWrite: false, side: THREE.DoubleSide });
        this.wilson = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), this.wilsonMat);
        this.wilson.position.copy(p); this.wilson.visible = false;
        ctx.scene.add(this.wilson);

        // the flash: one light for the prompt pulse, one that follows the glowing fireball
        const L = ctx.lights;
        L.flash(p.x, p.y, p.z, 0xffffff, 4e8 * Math.pow(kt, 0.5), 9000, 0.35, 'flash');
        L.flash(p.x, p.y, p.z, 0xffc070, 6e7 * Math.pow(kt, 0.4), 7000, this.tCool * 3, 'fire');
        ctx.onFlash && ctx.onFlash(p, 60 * Math.pow(kt, 0.4));
    }

    // luminosity of the double thermal pulse (0..1)
    _pulse(t) {
        const spike = Math.exp(-t / Math.max(0.004, this.t2 * 0.12));
        const main = t < this.t2 ? Math.pow(t / this.t2, 2) : Math.exp(-(t - this.t2) / this.tCool);
        return Math.max(spike, main);
    }

    // cap flow: Hill's spherical vortex inside the (oblate) cap, potential flow around it, a stem
    // updraft below and the inflow along the ground (afterwinds)
    add(x, y, z, out) {
        if (!this.alive) { removeField(this); return; }
        const c = this.c, a = this.a, kH = this.aH / a;
        const dx = x - c.x, dz = z - c.z, rho = Math.sqrt(dx * dx + dz * dz), dy = y - c.y;
        const rn = rho / kH;                          // squash horizontally → sphere of radius a
        const R2 = rn * rn + dy * dy;
        const U = this.U, Uc = Math.max(U, this.circ);
        let uz = 0, ur = 0;
        if (R2 < a * a) {
            uz = U + 1.5 * Uc * (1 - (2 * rn * rn + dy * dy) / (a * a));
            ur = 1.5 * Uc * rn * dy / (a * a);
        } else if (R2 < 36 * a * a) {
            const R = Math.sqrt(R2), a3 = a * a * a, R3 = R2 * R;
            uz = U * a3 / R3 * (1 - 1.5 * rn * rn / R2);
            ur = 1.5 * U * a3 * rn * dy / (R3 * R2);
        }
        // stem: a rising column under the cap, fed by inflow near the ground
        const rs = this.rs;
        if (y < c.y && rho < rs * 6) {
            const k = this.stemK;
            const col = Math.exp(-(rho * rho) / (rs * rs));
            uz += k * col * smoothstep(this.gy, this.gy + 60, y);
            const hgt = y - this.gy;
            if (hgt < 200) ur -= 0.55 * k * (rho / rs) * Math.exp(-(rho * rho) / (4 * rs * rs)) * Math.exp(-hgt / 70);
        }
        ur *= kH;
        if (rho > 1e-3) { out.x += ur * dx / rho; out.z += ur * dz / rho; }
        out.y += uz;
    }

    update(dt) {
        if (!this.alive) return;
        this.t += dt;
        const t = this.t, ctx = this.ctx;
        const I = this._pulse(t);

        // ---- cap rise (buoyant thermal approaching its stabilisation height) and growth
        const e = Math.exp(-t / this.tauR);
        const zc = this.p.y + (this.zcF - this.p.y) * (1 - e);
        this.U = (this.zcF - this.p.y) / this.tauR * e;
        const g = 1 - Math.exp(-t / (this.tauR * 0.8));
        this.a = Math.max(this.Rmax * 0.85, this.Rmax * 0.85 + (this.av - this.Rmax * 0.85) * g);
        // the cap flattens into a pancake as it stops rising
        this.aH = this.a * (1 + (this.ah / this.av - 1) * smoothstep(0.2, 1, g));
        this.circ = 6 + 0.8 * this.a / this.tauR * (1 - 0.6 * g);
        this.rs = 0.22 * this.aH;
        this.stemK = (this.U + this.circ) * 0.7 * smoothstep(1.5, 6, t);
        windBase(zc, ENV.now, _w, this.c.x, this.c.z);
        this.c.x += _w.x * dt; this.c.z += _w.z * dt; this.c.y = zc;

        // ---- fireball: grows (Sedov-like R ∝ t^0.4) and then rides up as the cap's hot core
        const Rf = this.Rmax * Math.min(1, Math.pow(t / this.tGrow, 0.4));
        const T = 2400 + 6800 * Math.pow(I, 0.45);
        const lum = clamp((T - 2200) / 1800, 0, 1);
        this.fb.visible = lum > 0.01;
        if (this.fb.visible) {
            this.fb.position.set(this.c.x, Math.max(this.c.y, this.gy + Rf * 0.6), this.c.z);
            this.fb.scale.set(Rf * (1 + 0.15 * smoothstep(1, 8, t)), Rf, Rf * (1 + 0.15 * smoothstep(1, 8, t)));
            const u = this.fbMat.uniforms;
            u.time.value = t; u.temp.value = T;
            u.inten.value = 2 + 60 * I;
            u.alpha.value = lum;
            u.churn.value = smoothstep(0.1, 2.5, t / Math.max(0.3, this.tCool * 0.6));
        }

        // ---- thermal pulse: ignition and charring out to the fluence ranges (once, at the peak)
        if (!this.thermalDone && t >= this.t2) {
            this.thermalDone = true;
            this._thermal();
        }

        // ---- shock: damage wave, dust skirt of the Mach stem, Wilson cloud, arrival at the camera
        const Rs = this.shock.radius();
        while (this.pendingS.length && this.pendingS[0].d <= Rs) {
            const { s } = this.pendingS.shift();
            if (ctx.targets) ctx.targets.applyBlast(this.p, this.W, null, (x) => x === s);
        }
        const rg = Math.sqrt(Math.max(0, Rs * Rs - this.hob * this.hob));
        if (rg > this.terrainR && ctx.terrain && ctx.terrain.blast) {
            ctx.terrain.blast(this.p.x, this.p.z, this.W, null, (fp, r) => ctx.explosions.addFire(fp, r, rand(20, 50), 0.5), this.terrainR, rg);
            this.terrainR = rg;
        }
        this._skirt(rg, dt);
        this._wilson(Rs);
        if (!this.cameraHit && ctx.camera && Rs >= ctx.camera.position.distanceTo(this.p)) {
            this.cameraHit = true;
            ctx.onShockArrive && ctx.onShockArrive(this.p, this.shock.dp(Rs), this.kt);
        }

        // ---- cloud material: hot fireball gases, then condensation in the rising cap, stem dust
        this._emit(t, dt, Rf);

        if (t > this.tauR * 6 + 30) this.dispose();
    }

    _thermal() {
        const ctx = this.ctx, kt = this.kt;
        const rIgn = this.info.rings[2].r;                       // ~8 cal/cm²
        const rChar = Math.sqrt(Math.max(0, rangeForFluence(kt, 25) ** 2 - this.hob ** 2));
        if (ctx.terrain) {
            ctx.terrain.paintDamage(this.p.x, this.p.z, rIgn * 0.8, 0.55, 0, 0.12);
            if (rChar > 5) ctx.terrain.paintDamage(this.p.x, this.p.z, rChar, 0.9, 0.2, 0.5);
        }
        // fires: structures that receive igniting fluence burn, and scattered ground fires
        if (ctx.targets) for (const s of ctx.targets.structures) {
            const c = s.center || s.box.getCenter(_v);
            const d = Math.hypot(c.x - this.p.x, c.y - this.p.y, c.z - this.p.z);
            if (thermalFluence(kt, d) > 12) ctx.explosions.addFire(new THREE.Vector3(c.x, gnd(c.x, c.z), c.z), 3 + Math.random() * 3, rand(40, 90), 0.9);
        }
        const nf = Math.min(40, Math.round(rIgn / 25));
        for (let i = 0; i < nf; i++) {
            const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * rIgn;
            const x = this.p.x + Math.cos(a) * r, z = this.p.z + Math.sin(a) * r;
            ctx.explosions.addFire(new THREE.Vector3(x, gnd(x, z), z), rand(1.5, 4), rand(25, 70), 0.6);
        }
    }

    _skirt(rg, dt) {
        // the Mach stem scours dust off the ground as it runs outward
        if (rg <= 0 || rg > this.info.rings[3].r) return;
        const dp = this.shock.dp(Math.hypot(rg, this.hob));
        if (dp < 7) return;
        const want = Math.min(this.budget * 0.16, 700);
        const n = Math.min(40, Math.ceil(want * dt * 1.2));
        for (let i = 0; i < n && this.emitted.skirt < want; i++, this.emitted.skirt++) {
            const a = Math.random() * Math.PI * 2;
            const x = this.p.x + Math.cos(a) * rg, z = this.p.z + Math.sin(a) * rg;
            const sz = clamp(rg * 0.06, 8, 120);
            FX.cloud.emit({ x, y: gnd(x, z) + sz * 0.3, z, vx: Math.cos(a) * 30, vy: rand(2, 8), vz: Math.sin(a) * 30,
                size: sz, size1: sz * 2.6, grow: 3, life: rand(25, 55), a: 0.5 * clamp(dp / 30, 0.3, 1), r: 0.58, g: 0.5, b: 0.4,
                drag: 0.4, wind: 0.6, heat: 0, cool: 1, fadeIn: 0.15 });
        }
    }

    _wilson(Rs) {
        const rh = ENV.w.rh || 0.5;
        const dp = this.shock.dp(Rs);
        const k = rh > 0.55 && dp < 40 && dp > 4 && this.t < 4 ? (rh - 0.55) * 2.2 * smoothstep(4, 9, dp) * smoothstep(40, 20, dp) : 0;
        this.wilson.visible = k > 0.01;
        if (this.wilson.visible) {
            this.wilson.scale.setScalar(Rs * 0.97);
            this.wilsonMat.uniforms.op.value = Math.min(0.6, k * 0.7);
            this.wilsonMat.uniforms.t.value = this.t;
        }
    }

    _emit(t, dt, Rf) {
        const B = this.budget, c = this.c;
        const sizeCap = Math.cbrt((4 / 3) * Math.PI * this.ah * this.ah * this.av / (B * 0.55)) * 2.2;
        // 1) fireball gases (t < 3 s): red-brown with nitrogen dioxide, glowing, then cooling
        const nHot = Math.round(B * 0.3);
        if (t < 3) {
            const n = Math.min(nHot - this.emitted.hot, Math.ceil(nHot * dt / 3) + 1);
            for (let i = 0; i < n; i++, this.emitted.hot++) {
                const v = randInSphere();
                const k = rand(0.85, 1.1);
                FX.cloud.emit({ x: c.x + v.x * Rf, y: c.y + v.y * Rf, z: c.z + v.z * Rf,
                    size: Rf * 0.7, size1: sizeCap * rand(0.9, 1.3), grow: 11, life: rand(110, 170), a: 0.95,
                    r: 0.42 * k, g: 0.24 * k, b: 0.14 * k, heat: 1, cool: rand(0.05, 0.12), drag: 0, buoy: 0, wind: 3.5, fadeIn: 0.05 });
            }
        }
        // 2) condensation in the rising, cooling cap (white-grey), keeps the cap dense as it grows
        const nCond = Math.round(B * 0.36);
        if (t > 2 && t < 2 + this.tauR * 1.4) {
            const n = Math.min(nCond - this.emitted.cond, Math.ceil(nCond * dt / (this.tauR * 1.4)) + 1);
            for (let i = 0; i < n; i++, this.emitted.cond++) {
                const v = randInSphere();
                const ring = 0.25 + 0.75 * Math.sqrt(v.x * v.x + v.z * v.z);
                const shade = rand(0.7, 0.86);
                FX.cloud.emit({ x: c.x + v.x * this.aH * ring, y: c.y + v.y * this.a * 0.8, z: c.z + v.z * this.aH * ring,
                    size: sizeCap * 0.6, size1: sizeCap * rand(1.0, 1.4), grow: 10, life: rand(120, 180), a: 0.85,
                    r: shade, g: shade * 0.98, b: shade * 0.96, heat: 0, cool: 1, drag: 0, buoy: 0, wind: 3, fadeIn: 1.2 });
            }
        }
        // 3) stem: dust and debris drawn up from around ground zero by the afterwinds
        const nStem = Math.round(B * 0.22);
        if (t > 1.5 && t < 70) {
            const n = Math.min(nStem - this.emitted.stem, Math.ceil(nStem * dt / 50) + 1);
            for (let i = 0; i < n; i++, this.emitted.stem++) {
                const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * this.rs * 2.2;
                // half start at the ground, half are drawn out along the column up to the cap's
                // underside (the afterwind keeps the stem connected to the cap as it climbs)
                const col = Math.random() < 0.5;
                const rr = col ? r * 0.45 : r;
                const x = c.x + Math.cos(a) * rr, z = c.z + Math.sin(a) * rr;
                const sz = this.rs * rand(0.6, 1.0);
                const g0 = gnd(x, z), top = Math.max(g0 + sz, c.y - this.a * 0.9);
                const y = col ? g0 + sz + Math.random() * (top - g0 - sz) : g0 + sz * 0.5;
                FX.cloud.emit({ x, y, z, vy: 5,
                    size: sz, size1: sz * rand(1.8, 2.6), grow: 8, life: rand(90, 140), a: 0.8,
                    r: 0.52, g: 0.44, b: 0.34, heat: 0, cool: 1, drag: 0, buoy: 0, wind: 2.5, fadeIn: 1 });
            }
        }
    }

    dispose() {
        if (!this.alive) return;
        this.alive = false;
        removeField(this);
        this.ctx.scene.remove(this.fb); this.fb.geometry.dispose(); this.fbMat.dispose();
        this.ctx.scene.remove(this.wilson); this.wilson.geometry.dispose(); this.wilsonMat.dispose();
    }
}

const _r = new THREE.Vector3();
function randInSphere() {
    do { _r.set(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1); } while (_r.lengthSq() > 1);
    return _r;
}

// owns the active detonations
export class Nukes {
    constructor(ctx) { this.ctx = ctx; this.list = []; }
    detonate(p, kt) { const n = new NuclearDetonation(this.ctx, p, kt); this.list.push(n); return n; }
    update(dt) { for (const n of this.list) n.update(dt); this.list = this.list.filter(n => n.alive); }
    get active() { return this.list.length; }
}
