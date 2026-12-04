import * as THREE from 'three';
import { CFG, gnd, windAt, airDensity, clamp, smoothstep, rand } from './config.js';
import { FX } from './particles.js';
import { TEX } from '../engine/assets.js';

// ---------------------------------------------------------------------------
// Model (metres). Local +Y is the nose direction, origin at the nozzle exit.
// ---------------------------------------------------------------------------
const M_LEN = 11.6, M_R = 0.44;

function missileSkin() {
    const c = document.createElement('canvas'); c.width = 512; c.height = 1024;
    const g = c.getContext('2d');
    // olive-drab body with subtle panel lines and grime
    g.fillStyle = '#5b6045'; g.fillRect(0, 0, 512, 1024);
    for (let i = 0; i < 2600; i++) {
        g.fillStyle = `rgba(${Math.random() < 0.5 ? '20,20,10' : '120,120,95'},${Math.random() * 0.05})`;
        g.fillRect(Math.random() * 512, Math.random() * 1024, 2 + Math.random() * 16, 1 + Math.random() * 40);
    }
    g.strokeStyle = 'rgba(15,15,8,0.55)'; g.lineWidth = 2;
    [120, 380, 640, 900].forEach(y => { g.beginPath(); g.moveTo(0, y); g.lineTo(512, y); g.stroke(); });
    for (let x = 0; x < 512; x += 128) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 1024); g.stroke(); }
    // roll-pattern quadrants (black/white) used for tracking cameras
    for (let q = 0; q < 4; q++) {
        g.fillStyle = q % 2 ? '#e8e6dc' : '#151510';
        g.fillRect(q * 128, 930, 128, 70);
        g.fillStyle = q % 2 ? '#151510' : '#e8e6dc';
        g.fillRect(q * 128, 60, 128, 40);
    }
    // stencil marks
    g.fillStyle = 'rgba(230,228,215,0.85)'; g.font = 'bold 34px monospace';
    g.save(); g.translate(300, 820); g.rotate(-Math.PI / 2); g.fillText('KB-07  ▲  1-2', 0, 0); g.restore();
    g.fillStyle = '#b52a1c'; g.fillRect(40, 700, 50, 14);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return t;
}

let SHARED = null;
function shared() {
    if (SHARED) return SHARED;
    const skin = missileSkin();
    const body = new THREE.MeshStandardMaterial({ map: skin, roughness: 0.55, metalness: 0.25 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x23241d, roughness: 0.6, metalness: 0.5 });
    const nozzle = new THREE.MeshStandardMaterial({ color: 0x1a1816, roughness: 0.4, metalness: 0.85, side: THREE.DoubleSide });
    const fin = new THREE.MeshStandardMaterial({ color: 0x4d523a, roughness: 0.6, metalness: 0.3, side: THREE.DoubleSide });

    const bodyGeo = new THREE.CylinderGeometry(M_R, M_R, 6.6, 28, 1, true); bodyGeo.translate(0, 1.0 + 3.3, 0);
    const skirtGeo = new THREE.CylinderGeometry(M_R, M_R * 1.12, 0.6, 28, 1, true); skirtGeo.translate(0, 0.7, 0);
    const baseGeo = new THREE.CircleGeometry(M_R * 1.12, 28); baseGeo.rotateX(Math.PI / 2); baseGeo.translate(0, 0.4, 0);
    const bandGeo = new THREE.CylinderGeometry(M_R * 1.01, M_R * 1.01, 0.22, 28); bandGeo.translate(0, 7.7, 0);
    const pts = []; for (let i = 0; i <= 12; i++) { const t = i / 12; pts.push(new THREE.Vector2(0.17 + Math.pow(t, 1.6) * 0.17, 0.42 - t * 0.5)); }
    const nozGeo = new THREE.LatheGeometry(pts, 24);
    const finShape = new THREE.Shape();
    finShape.moveTo(0, 0); finShape.lineTo(0.62, -0.25); finShape.lineTo(0.62, 0.45); finShape.lineTo(0, 1.6); finShape.closePath();
    const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.035, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.01, bevelSegments: 1 });
    finGeo.translate(M_R * 1.05, 0.55, -0.0175);
    // RV: blunt ogive heat-shield cone
    const rvPts = [new THREE.Vector2(0, 0)];
    for (let i = 0; i <= 20; i++) {
        const t = i / 20; const y = t * 3.8;
        const r = M_R * Math.pow(1 - t, 0.62) * (1 - 0.06 * t);
        rvPts.push(new THREE.Vector2(Math.max(r, t > 0.97 ? 0.0 : 0.05), y));
    }
    rvPts.push(new THREE.Vector2(0, 3.82));
    const rvGeo = new THREE.LatheGeometry(rvPts, 28);
    SHARED = { body, dark, nozzle, fin, bodyGeo, skirtGeo, baseGeo, bandGeo, nozGeo, finGeo, rvGeo };
    return SHARED;
}

export function buildMissileModel() {
    const S = shared();
    const root = new THREE.Group();
    const booster = new THREE.Group();
    const add = (geo, mat, parent) => { const m = new THREE.Mesh(geo, mat); m.castShadow = true; parent.add(m); return m; };
    add(S.bodyGeo, S.body, booster);
    add(S.skirtGeo, S.dark, booster);
    add(S.baseGeo, S.dark, booster);
    add(S.bandGeo, S.dark, booster);
    add(S.nozGeo, S.nozzle, booster);
    for (let i = 0; i < 4; i++) { const f = add(S.finGeo, S.fin, booster); f.rotation.y = i * Math.PI / 2 + Math.PI / 4; }
    const rv = new THREE.Group();
    const rvMat = new THREE.MeshStandardMaterial({ color: 0x36322c, roughness: 0.75, metalness: 0.1, emissive: 0x000000 });
    add(S.rvGeo, rvMat, rv);
    rv.position.y = 7.81;
    root.add(booster); root.add(rv);
    return { root, booster, rv, rvMat };
}

// ---------------------------------------------------------------------------
// Exhaust plume: two nested additive cones with shock diamonds & flicker
// ---------------------------------------------------------------------------
const plumeVert = /* glsl */`
varying vec2 vUv; varying vec3 vN; varying vec3 vV;
void main(){ vUv = uv; vec4 wp = modelMatrix * vec4(position,1.0); vN = normalize(mat3(modelMatrix) * normal);
  vV = normalize(cameraPosition - wp.xyz); gl_Position = projectionMatrix * viewMatrix * wp; }`;
const plumeFrag = /* glsl */`
uniform float time, intensity, core, thin; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
float h(float n){ return fract(sin(n) * 43758.5453); }
void main(){
  float v = 1.0 - vUv.y;                // 0 at nozzle, 1 at tail
  float rim = abs(dot(normalize(vN), vV));
  float body = pow(rim, mix(1.6, 3.5, core));
  float along = pow(1.0 - v, mix(1.2, 2.8, core));
  float diamonds = mix(1.0, 0.65 + 0.35 * cos(v * 46.0 - time * 3.0), core * (1.0 - smoothstep(0.0, 0.45, v)) * (1.0 - thin));
  float flick = 0.85 + 0.15 * sin(time * 63.0 + v * 20.0) * sin(time * 37.0);
  vec3 hot = vec3(1.0, 0.97, 0.9), mid = vec3(1.0, 0.62, 0.22), cool = vec3(0.95, 0.28, 0.06);
  vec3 col = mix(hot, mid, smoothstep(0.0, mix(0.35, 0.12, core), v));
  col = mix(col, cool, smoothstep(0.3, 0.9, v));
  col = mix(col, vec3(0.55, 0.7, 1.0), thin * 0.5 * smoothstep(0.2, 1.0, v));
  float a = body * along * diamonds * flick * intensity;
  gl_FragColor = vec4(col * a * mix(0.55, 2.4, core), 1.0);
}`;

function makePlume() {
    const grp = new THREE.Group();
    const mk = (r0, r1, len, core) => {
        const g = new THREE.CylinderGeometry(r1, r0, len, 20, 8, true);
        g.translate(0, -len / 2, 0);
        const m = new THREE.ShaderMaterial({
            uniforms: { time: { value: 0 }, intensity: { value: 1 }, core: { value: core }, thin: { value: 0 } },
            vertexShader: plumeVert, fragmentShader: plumeFrag,
            transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
        });
        const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; return mesh;
    };
    const inner = mk(0.24, 0.42, 5.5, 1.0);
    // outer envelope widens downstream (narrow at the nozzle exit, wide at the tail), as a real
    // under-expanded plume does; seen end-on from the body camera it no longer forms a hard disc
    const outer = mk(1.35, 0.4, 16, 0.0);
    grp.add(outer); grp.add(inner);
    const flare = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.flare, color: 0xffd9a0, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    flare.scale.setScalar(14);
    grp.add(flare);
    return { grp, inner, outer, flare };
}

// ---------------------------------------------------------------------------
// Ballistics helpers
// ---------------------------------------------------------------------------
const _w = { x: 0, y: 0, z: 0 };
const K_DRAG_FULL = 0.00011, K_DRAG_RV = 0.00007, K_DRAG_TUMBLE = 0.0016;

function dragAccel(pos, vel, k, t, out) {
    windAt(pos.y, t, _w);
    const rx = vel.x - _w.x, ry = vel.y, rz = vel.z - _w.z;
    const sp = Math.sqrt(rx * rx + ry * ry + rz * rz);
    const f = -k * airDensity(pos.y) * sp;
    out.set(rx * f, ry * f, rz * f);
    return out;
}

// Required launch velocity to reach `to` from `from` at flight path angle theta (vacuum)
function solveVel(from, to, theta, out) {
    const dx = to.x - from.x, dz = to.z - from.z;
    const R = Math.hypot(dx, dz) + 0.01, dh = to.y - from.y;
    const c = Math.cos(theta), s = Math.sin(theta);
    const den = 2 * c * c * (R * (s / c) - dh);
    if (den <= 0) return null;
    const v = Math.sqrt(CFG.GRAVITY * R * R / den);
    out.set(dx / R * v * c, v * s, dz / R * v * c);
    return out;
}

const _pp = new THREE.Vector3(), _pv = new THREE.Vector3(), _pa = new THREE.Vector3();
// Forward-integrate a coast with drag + wind to predict the impact point.
function predictImpact(p0, v0, k, t0, out) {
    _pp.copy(p0); _pv.copy(v0);
    const dt = 0.1;
    for (let i = 0; i < 900; i++) {
        dragAccel(_pp, _pv, k, t0, _pa);
        _pv.x += _pa.x * dt; _pv.y += (_pa.y - CFG.GRAVITY) * dt; _pv.z += _pa.z * dt;
        _pp.addScaledVector(_pv, dt);
        if (_pv.y < 0 && _pp.y < gnd(_pp.x, _pp.z)) break;
    }
    return out.copy(_pp);
}

// ---------------------------------------------------------------------------
// Missile
// ---------------------------------------------------------------------------
const UP = new THREE.Vector3(0, 1, 0);
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _q = new THREE.Quaternion();
let NEXT_ID = 1;

export class Missile {
    constructor(scene, model, worldMatrix, target, lights, launcherPos) {
        this.id = NEXT_ID++;
        this.scene = scene; this.lights = lights;
        this.model = model;
        // take ownership of the model in world space
        scene.attach(model.root);
        model.root.matrixWorld.decompose(model.root.position, model.root.quaternion, model.root.scale);
        this.pos = model.root.position;               // shared reference: base of the missile
        this.dir = new THREE.Vector3(0, 1, 0).applyQuaternion(model.root.quaternion).normalize();
        this.vel = new THREE.Vector3();
        this.target = target.clone();
        this.aimOffset = new THREE.Vector3();
        this.launchPos = this.pos.clone();
        this.age = 0; this.phase = 'IGNITION'; this.alive = true;
        this.burnMax = 10.5; this.burnT = 0; this.thrusting = true;
        const R = Math.hypot(target.x - this.pos.x, target.z - this.pos.z);
        this.theta = THREE.MathUtils.degToRad(R < 400 ? 74 : R < 900 ? 68 : 62);
        this.predT = 0; this.vReq = new THREE.Vector3();
        this.apogee = 0; this.heat = 0;
        this.plume = makePlume();
        scene.add(this.plume.grp);
        this.light = lights.acquire(this);
        this.lastNozzle = this.pos.clone();
        this.trailAcc = 0;
        this.booster = null; // separated booster debris
        this.rvGlow = null;
        this.onGroundBlast = true;
        this.launcherPos = launcherPos ? launcherPos.clone() : this.pos.clone();
    }

    get alt() { return this.pos.y; }
    get speed() { return this.vel.length(); }

    thrustAccel() {
        // mass decreases as propellant burns: a = a0 / (1 - k t)
        const ramp = smoothstep(0, 0.9, this.burnT);
        return (15.5 / (1 - 0.5 * this.burnT / this.burnMax)) * (0.35 + 0.65 * ramp);
    }

    update(dt, t, hooks) {
        this.age += dt;
        if (this.phase === 'IGNITION') {
            // engine spools up on the pad, missile held by the launch table
                this._exhaust(dt, t, 0.5 + this.age * 0.8, true);
            if (this.age > 0.55) { this.phase = 'BOOST'; hooks.onLiftoff && hooks.onLiftoff(this); }
            this._orient(dt);
            return;
        }
        if (this.phase === 'BOOST') this._boost(dt, t);
        else this._coast(dt, t, hooks);

        // integrate
        if (this.phase !== 'BOOST') {
            const k = this.phase === 'RV' || this.phase === 'REENTRY' || this.phase === 'TERMINAL' ? K_DRAG_RV : K_DRAG_FULL;
            dragAccel(this.pos, this.vel, k, t, _a);
            this.vel.addScaledVector(_a, dt);
            this.vel.y -= CFG.GRAVITY * dt;
        }
        this.pos.addScaledVector(this.vel, dt);
        this.apogee = Math.max(this.apogee, this.pos.y);
        this._orient(dt);

        if (this.booster) this._updateBooster(dt, t, hooks);

        // impact
        const tip = _b.copy(this.dir).multiplyScalar(this.phase === 'BOOST' || this.phase === 'COAST' ? M_LEN : 3.8).add(this.pos);
        const gy = gnd(this.pos.x, this.pos.z);
        const hit = hooks.hitTest ? hooks.hitTest(tip, this.pos) : null;
        if ((this.vel.y < 0 && (tip.y <= gnd(tip.x, tip.z) || this.pos.y <= gy)) || hit) {
            const p = hit ? hit.point : _c.set(tip.x, gnd(tip.x, tip.z), tip.z);
            this.alive = false;
            hooks.onImpact(p.clone(), this, hit);
            this.dispose();
        }
    }

    _boost(dt, t) {
        this.burnT += dt;
        const aT = this.thrustAccel();
        let desired = _a;
        if (this.burnT < 1.6) {
            desired.set(0, 1, 0); // vertical rise off the erector
        } else {
            // Velocity-to-be-gained steering with predictive drag correction
            this.predT -= dt;
            const aim = _c.copy(this.target).add(this.aimOffset);
            if (!solveVel(this.pos, aim, this.theta, this.vReq)) this.vReq.copy(this.dir).multiplyScalar(this.vel.length() + 5);
            if (this.predT <= 0) {
                this.predT = 0.2;
                const imp = predictImpact(this.pos, this.vReq, K_DRAG_FULL, t, _b);
                this.aimOffset.x += (this.target.x - imp.x) * 0.85;
                this.aimOffset.z += (this.target.z - imp.z) * 0.85;
            }
            const vg = _b.copy(this.vReq).sub(this.vel);
            const vgLen = vg.length();
            if ((vgLen < aT * dt * 1.5 && this.burnT > 2) || this.burnT >= this.burnMax || (vg.dot(this.dir) < 0 && this.burnT > 3)) {
                this.thrusting = false; this.phase = 'COAST'; this.coastT = 0;
                // thrust tail-off: the light dies away instead of snapping off (no sudden black frame)
                if (this.light) { this.lights.fade(this.light, 0.9); this.light = null; }
                return this._coastGravity(dt, t);
            }
            desired.copy(vg).normalize().multiplyScalar(aT).add(_c.set(0, CFG.GRAVITY, 0)).normalize();
        }
        // turn-rate limited thrust vectoring
        const maxTurn = (this.burnT < 3 ? 0.35 : 0.7) * dt;
        const ang = this.dir.angleTo(desired);
        if (ang > 1e-5) {
            const k = Math.min(1, maxTurn / ang);
            this.dir.lerp(desired, k).normalize();
        }
        dragAccel(this.pos, this.vel, K_DRAG_FULL, t, _c);
        this.vel.addScaledVector(this.dir, aT * dt).addScaledVector(_c, dt);
        this.vel.y -= CFG.GRAVITY * dt;
        if (this.burnT < 0.3 && this.vel.y < 0) this.vel.y = 0; // still on the table
        this._exhaust(dt, t, 1, false);
    }

    _coastGravity() { /* integration happens in update() */ }

    _coast(dt, t, hooks) {
        if (this.phase === 'COAST') {
            this.coastT += dt;
            // motor tail-off: the plume shrinks and sputters for half a second
            const TAIL = 0.55;
            if (this.coastT < TAIL) {
                const k = 1 - this.coastT / TAIL;
                this._exhaust(dt, t, 0.15 + 0.85 * k * k * (0.75 + 0.25 * Math.random()), false);
            } else this.plume.grp.visible = false;
            if (this.coastT > 1.2) this._separate(hooks);
        } else this.plume.grp.visible = false;
        if (this.phase === 'RV' && this.vel.y < 0) this.phase = 'REENTRY';
        if (this.phase === 'REENTRY' || this.phase === 'TERMINAL') {
            const rho = airDensity(this.pos.y), v = this.vel.length();
            const target = clamp(Math.sqrt(rho) * Math.pow(v / 80, 3) - 0.3, 0, 2.2);
            this.heat += (target - this.heat) * Math.min(1, dt * 2);
            this._reentryFX(dt, t);
            const agl = this.pos.y - gnd(this.pos.x, this.pos.z);
            if (agl < 380 && this.phase === 'REENTRY') this.phase = 'TERMINAL';
            if (this.phase === 'TERMINAL') this._terminalGuidance(dt);
        }
    }

    _terminalGuidance(dt) {
        // Proportional navigation (N=3) with a g-limit: manoeuvring RV
        const r = _a.copy(this.target).sub(this.pos);
        const dist = r.length(); if (dist < 5) return;
        const vRel = _b.copy(this.vel).negate();
        const losRate = _c.copy(r).cross(vRel).divideScalar(dist * dist); // ω = r×v / |r|²
        const acc = losRate.cross(this.vel).multiplyScalar(3.0);           // a = N (ω × v): steers toward the target
        const lim = 22;
        if (acc.length() > lim) acc.setLength(lim);
        this.vel.addScaledVector(acc, dt);
    }

    _separate(hooks) {
        this.phase = 'RV';
        const M = this.model;
        // booster becomes free debris
        const bq = M.root.quaternion.clone();
        const bPos = this.pos.clone();
        this.scene.attach(M.booster);
        this.booster = {
            mesh: M.booster, pos: M.booster.position, vel: this.vel.clone().addScaledVector(this.dir, -2.0),
            ang: new THREE.Vector3(rand(-0.6, 0.6), rand(-0.3, 0.3), rand(-0.6, 0.6)), q: M.booster.quaternion, smokeT: 0,
        };
        // RV keeps flying: re-root the model at the RV
        const rvWorld = new THREE.Vector3(); M.rv.getWorldPosition(rvWorld);
        this.scene.attach(M.rv);
        this.scene.remove(M.root);
        M.root = M.rv;
        this.pos = M.rv.position;
        this.vel.addScaledVector(this.dir, 1.6);
        // separation puff (retro / spring)
        for (let i = 0; i < 14; i++) FX.smoke.emit({ x: rvWorld.x, y: rvWorld.y, z: rvWorld.z, vx: rand(-4, 4), vy: rand(-4, 4), vz: rand(-4, 4), size: 0.6, size1: 4, life: rand(3, 6), a: 0.5, r: 0.85, g: 0.85, b: 0.88, drag: 1.5, wind: 0.2 });
        for (let i = 0; i < 10; i++) FX.spark.emit({ x: rvWorld.x, y: rvWorld.y, z: rvWorld.z, vx: rand(-14, 14), vy: rand(-14, 14), vz: rand(-14, 14), size: 0.35, size1: 0.05, life: rand(0.3, 0.7), heat: 1, cool: 2, r: 1, g: 1, b: 1, a: 1, drag: 1.5, wind: 0 });
        hooks.onSeparation && hooks.onSeparation(rvWorld, this);
        void bq; void bPos;
    }

    _updateBooster(dt, t, hooks) {
        const b = this.booster;
        dragAccel(b.pos, b.vel, K_DRAG_TUMBLE, t, _a);
        b.vel.addScaledVector(_a, dt); b.vel.y -= CFG.GRAVITY * dt;
        b.pos.addScaledVector(b.vel, dt);
        _q.setFromEuler(new THREE.Euler(b.ang.x * dt, b.ang.y * dt, b.ang.z * dt));
        b.q.multiply(_q);
        b.smokeT += dt;
        if (b.smokeT > 0.12) {
            b.smokeT = 0;
            FX.smoke.emit({ x: b.pos.x, y: b.pos.y + 3, z: b.pos.z, size: 0.8, size1: 3.5, life: rand(4, 7), a: 0.25, r: 0.5, g: 0.5, b: 0.52, drag: 1, wind: 0.4 });
        }
        if (b.pos.y < gnd(b.pos.x, b.pos.z) + 0.5) {
            hooks.onBoosterImpact && hooks.onBoosterImpact(b.pos.clone(), b.vel.clone());
            this.scene.remove(b.mesh);
            this.booster = null;
        }
    }

    _orient(dt) {
        if (this.phase === 'BOOST' || this.phase === 'IGNITION') {
            _q.setFromUnitVectors(UP, this.dir);
            this.model.root.quaternion.copy(_q);
        } else {
            // aerodynamically stable: weathervanes into the relative wind
            const v = _a.copy(this.vel).normalize();
            const rate = this.phase === 'COAST' ? 0.6 : 2.0 * Math.max(0.15, airDensity(this.pos.y));
            this.dir.lerp(v, Math.min(1, rate * dt)).normalize();
            _q.setFromUnitVectors(UP, this.dir);
            this.model.root.quaternion.copy(_q);
        }
    }

    _exhaust(dt, t, power, onPad) {
        const P = this.plume;
        const rho = airDensity(this.pos.y);
        const thin = 1 - rho;
        const agl = this.pos.y - gnd(this.pos.x, this.pos.z);
        P.grp.visible = true;
        P.grp.position.copy(this.pos);
        P.grp.quaternion.copy(this.model.root.quaternion);
        // plume expands in thin air (under-expanded nozzle)
        const exp = 1 + thin * 4.5;
        P.outer.scale.set(exp, 1 + thin * 1.2, exp);
        P.inner.scale.set(1 + thin * 0.8, 1, 1 + thin * 0.8);
        const flick = 0.9 + Math.random() * 0.2;
        for (const m of [P.inner, P.outer]) {
            m.material.uniforms.time.value = t;
            m.material.uniforms.intensity.value = power * flick;
            m.material.uniforms.thin.value = thin;
        }
        P.flare.position.set(0, -0.6, 0);
        // seen from the onboard body camera a few metres away, the glare sprite would fill the
        // frame as a hard disc: keep it small and faint for the rider
        const ride = this.camRide ? 0.3 : 1;
        P.flare.scale.setScalar((5 + 2.5 * Math.random()) * power * (1 + thin * 1.5) * ride);
        P.flare.material.opacity = 0.55 * ride;

        // nozzle position (world)
        const noz = _a.copy(this.dir).multiplyScalar(-0.3).add(this.pos);
        const back = _b.copy(this.dir).negate();

        if (this.light) {
            this.light.l.position.copy(noz).addScaledVector(back, 3);
            this.light.l.color.setRGB(1.0, 0.62, 0.32);
            this.light.l.distance = 340;
            this.light.l.intensity = 9000 * power * flick;
        }

        // trail: interpolate along the path so fast motion leaves no gaps
        const seg = _c.copy(noz).sub(this.lastNozzle);
        const len = seg.length();
        const spacing = FX.smoke.max < 4000 ? 1.1 : 0.6;
        this.trailAcc += len;
        const n = Math.min(18, Math.floor(this.trailAcc / spacing));
        const sizeK = 1 + thin * 3.0;
        for (let i = 0; i < n; i++) {
            const f = (i + Math.random()) / Math.max(1, n);
            const x = this.lastNozzle.x + seg.x * f, y = this.lastNozzle.y + seg.y * f, z = this.lastNozzle.z + seg.z * f;
            const ev = 6 + Math.random() * 8;
            // dense white Al2O3 smoke, hot (lit orange by the plume) near the nozzle
            FX.smoke.emit({
                x: x + back.x * 2.5, y: y + back.y * 2.5, z: z + back.z * 2.5,
                vx: back.x * ev + rand(-1.5, 1.5), vy: back.y * ev + rand(-1.5, 1.5), vz: back.z * ev + rand(-1.5, 1.5),
                size: 1.4 * sizeK, size1: (7 + Math.random() * 5) * sizeK, grow: 0.6,
                life: (FX.smoke.max < 4000 ? 16 : 34) + Math.random() * 12,
                a: 0.55 * (0.6 + rho * 0.4), r: 0.86, g: 0.86, b: 0.88,
                drag: 1.2, wind: 0.08 + thin * 0.05, heat: 0.55, cool: 2.4, rotV: rand(-0.2, 0.2), fadeIn: 0.12,
            });
        }
        if (n > 0) { this.trailAcc -= n * spacing; this.lastNozzle.copy(noz); }
        if (len > spacing * 18) this.lastNozzle.copy(noz);
        // hot exhaust core particles, spread along this frame's path segment
        for (let i = 0; i < 3; i++) {
            const ev = 30 + Math.random() * 25, f = Math.random();
            FX.fire.emit({
                x: noz.x + back.x * 1.5 - seg.x * f, y: noz.y + back.y * 1.5 - seg.y * f, z: noz.z + back.z * 1.5 - seg.z * f,
                vx: back.x * ev + this.vel.x * 0.6 + rand(-2, 2), vy: back.y * ev + this.vel.y * 0.6 + rand(-2, 2), vz: back.z * ev + this.vel.z * 0.6 + rand(-2, 2),
                size: 1.0 * power, size1: 2.6 * sizeK, life: 0.14 + Math.random() * 0.1, heat: 1, cool: 6, r: 1, g: 0.9, b: 0.8, a: 0.45, drag: 3, wind: 0,
            });
        }
        // ground blast: exhaust deflected along the ground → billowing dust/smoke clouds
        if (agl < 45) {
            const k = 1 - agl / 45;
            const cnt = Math.ceil(5 * k * power);
            const gx = this.launcherPos.x, gz = this.launcherPos.z, gy = gnd(gx, gz);
            for (let i = 0; i < cnt; i++) {
                const a = Math.random() * Math.PI * 2, sp = (18 + Math.random() * 26) * k;
                FX.smoke.emit({
                    x: gx + Math.cos(a) * 2, y: gy + 0.8, z: gz + Math.sin(a) * 2,
                    vx: Math.cos(a) * sp, vy: 1.5 + Math.random() * 3, vz: Math.sin(a) * sp,
                    size: 2.5, size1: 14 + Math.random() * 10, grow: 0.5, life: 12 + Math.random() * 14,
                    a: 0.6, r: 0.62, g: 0.55, b: 0.46, drag: 0.9, buoy: 2.0, wind: 0.15, heat: onPad ? 0.28 : 0.18, cool: 2.2, fadeIn: 0.2,
                });
            }
            if (Math.random() < 0.6 * k) FX.spark.emit({ x: gx, y: gy + 0.5, z: gz, vx: rand(-25, 25), vy: rand(2, 14), vz: rand(-25, 25), size: 0.3, size1: 0.1, life: rand(0.4, 1.0), heat: 1, cool: 1.5, r: 1, g: 1, b: 1, a: 1, drag: 0.8, wind: 0, grav: 9.8 });
        }
    }

    _reentryFX(dt, t) {
        const h = this.heat;
        const M = this.model;
        M.rvMat.emissive.setRGB(1.0, 0.45 + h * 0.2, 0.15 + h * 0.12);
        M.rvMat.emissiveIntensity = h * 5;
        if (!this.rvGlow) {
            this.rvGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.flare, color: 0xffb070, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
            this.scene.add(this.rvGlow);
        }
        const tip = _a.copy(this.dir).multiplyScalar(3.2).add(this.pos);
        this.rvGlow.position.copy(tip);
        this.rvGlow.scale.setScalar(12 + h * 40);
        this.rvGlow.material.opacity = Math.min(1, 0.4 + h * 0.8);
        this.rvGlow.material.color.setRGB(1, 0.6 + h * 0.15, 0.35 + h * 0.2);
        if (h > 0.05) {
            // ionised plasma wake (a meteor-like streak) + ablation smoke
            const n = Math.ceil(4 + h * 10);
            for (let i = 0; i < n; i++) {
                const f = Math.random() * 1.5;
                FX.fire.emit({
                    x: this.pos.x - this.vel.x * dt * f, y: this.pos.y + 1.2 - this.vel.y * dt * f, z: this.pos.z - this.vel.z * dt * f,
                    vx: this.vel.x * 0.2, vy: this.vel.y * 0.2, vz: this.vel.z * 0.2,
                    size: 2.2 + h * 3.5, size1: 0.4, life: 0.45 + h * 0.6, heat: Math.min(1, 0.55 + h * 0.3), cool: 2.2, r: 1, g: 1, b: 1, a: 0.85, drag: 2.5, wind: 0,
                });
            }
            if (Math.random() < 0.3 + h * 0.6) FX.smoke.emit({
                x: this.pos.x, y: this.pos.y + 1, z: this.pos.z, size: 0.8, size1: 3 + h * 4, life: 8 + Math.random() * 8,
                a: 0.3 * Math.min(1, 0.3 + h), r: 0.62, g: 0.6, b: 0.58, drag: 1.5, wind: 0.2, heat: 0.6, cool: 3,
            });
        }
    }

    dispose() {
        this.scene.remove(this.plume.grp);
        this.scene.remove(this.model.root);
        if (this.rvGlow) this.scene.remove(this.rvGlow);
        if (this.light) { this.lights.release(this.light); this.light = null; }
    }
}

export class MissileManager {
    constructor(scene, lights) { this.scene = scene; this.lights = lights; this.list = []; }
    launch(model, worldMatrix, target, launcherPos) {
        const m = new Missile(this.scene, model, worldMatrix, target, this.lights, launcherPos);
        this.list.push(m);
        return m;
    }
    update(dt, t, hooks) {
        for (const m of this.list) if (m.alive || m.booster) {
            if (m.alive) m.update(dt, t, hooks);
            else if (m.booster) m._updateBooster(dt, t, hooks);
        }
        this.list = this.list.filter(m => m.alive || m.booster);
    }
    get flying() { return this.list.filter(m => m.alive); }
}
