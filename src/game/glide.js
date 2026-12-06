import * as THREE from 'three';
import { CFG, gnd, airDensity, clamp, rand } from './config.js';
import { FX } from './particles.js';
import { Missile } from './missile.js';

// ---------------------------------------------------------------------------
// Boost-glide vehicle. The booster flies a depressed trajectory toward a point short of the
// target; after separation the shroud is thrown off and the wedge glider re-enters, then uses
// aerodynamic lift to pull out of the dive and glide fast and low (lift-vector control: the
// commanded acceleration minus gravity gives the lift vector, limited by k·ρ·v²; induced drag
// follows from the lift-to-drag ratio). It weaves laterally, then dives with proportional
// navigation. Heating continues through the glide, so the plasma sheath stays lit.
// ---------------------------------------------------------------------------
const UP = new THREE.Vector3(0, 1, 0);
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _e = new THREE.Vector3();
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion();

export class GlideMissile extends Missile {
    constructor(scene, model, worldMatrix, target, lights, launcherPos) {
        super(scene, model, worldMatrix, target, lights, launcherPos);
        // the boost aims at a point short of the target; the glide covers the rest
        this.goal = this.target.clone();
        const L = this.launchPos;
        this.target = new THREE.Vector3().lerpVectors(L, this.goal, this.spec.glide.aim);
        this.target.y = gnd(this.target.x, this.target.z);
        // energy management: ballistic range grows with v², so the burnout speed is chosen from the
        // distance (the glide begins a little past halfway and covers the rest)
        const R = Math.hypot(this.goal.x - L.x, this.goal.z - L.z);
        this.vMax = clamp(3.1 * Math.sqrt(R), 75, 165);
        this.shrouds = [];
        this.liftDir = new THREE.Vector3(0, 1, 0);
        this.weaveT = rand(0, 6);
    }

    _separate(hooks) {
        super._separate(hooks);
        this.target.copy(this.goal);
        this.rollRate = 0;                    // a glider is not spin-stabilised
        // throw the two shroud halves off sideways
        const sh = this.model.shroud || [];
        for (let i = 0; i < sh.length; i++) {
            const s = sh[i];
            this.scene.attach(s);
            const out = new THREE.Vector3(i ? -1 : 1, 0, 0).applyQuaternion(this.att);
            this.shrouds.push({ mesh: s, vel: this.vel.clone().addScaledVector(out, 6).addScaledVector(this.dir, -1), w: new THREE.Vector3(rand(-3, 3), rand(-1, 1), rand(-3, 3)), life: 6 });
        }
    }

    _updateShrouds(dt) {
        for (let i = this.shrouds.length - 1; i >= 0; i--) {
            const s = this.shrouds[i];
            s.life -= dt;
            s.vel.multiplyScalar(Math.exp(-dt * 0.6 * airDensity(s.mesh.position.y) * 4));
            s.vel.y -= CFG.GRAVITY * dt;
            s.mesh.position.addScaledVector(s.vel, dt);
            const wl = s.w.length();
            if (wl > 1e-5) { _q.setFromAxisAngle(_a.copy(s.w).divideScalar(wl), wl * dt); s.mesh.quaternion.premultiply(_q); }
            if (s.life <= 0 || s.mesh.position.y < gnd(s.mesh.position.x, s.mesh.position.z)) { this.scene.remove(s.mesh); this.shrouds.splice(i, 1); }
        }
    }

    update(dt, t, hooks) {
        super.update(dt, t, hooks);
        if (this.shrouds.length) this._updateShrouds(dt);
    }

    _unpowered(h, t, hooks, rho, agl, acc) {
        const G = this.spec.glide;
        if (this.phase === 'COAST') {
            this.coastT += h;
            this.rollRate *= Math.exp(-h * 2);
            if (this.coastT > 1.2) this._separate(hooks);
        }
        // past apogee the glider takes over at once (no unguided ballistic arc)
        if (this.phase === 'RV' && this.vel.y < 0) this.phase = 'GLIDE';
        const v = this.vel.length();
        if (this.phase === 'REENTRY' || this.phase === 'GLIDE' || this.phase === 'TERMINAL') {
            const target = clamp(Math.sqrt(rho) * Math.pow(v / 80, 3) - 0.3, 0, 2.2);
            this.heat += (target - this.heat) * Math.min(1, h * 2);
            this.heatLoad += this.heat * h;
            this.char = 1 - Math.exp(-this.heatLoad / 4);
        }
        const T = this.target;
        const hdist = Math.hypot(T.x - this.pos.x, T.z - this.pos.z);
        // dive when close enough, or when (low down) it no longer has the speed to hold itself up
        const canHold = G.kLift * rho * v * v > CFG.GRAVITY * 0.9;
        if (this.phase === 'GLIDE' && (hdist < agl * 0.9 + 40 || (!canHold && agl < 200))) this.phase = 'TERMINAL';

        if (v < 1) return;
        const vh = _a.copy(this.vel).divideScalar(v);
        // perpendicular frame around the velocity
        const upP = _b.copy(UP).addScaledVector(vh, -vh.y);
        if (upP.lengthSq() < 1e-6) upP.set(1, 0, 0); else upP.normalize();
        const right = _c.crossVectors(vh, upP).normalize();
        let liftMag = 0;
        if (this.phase === 'GLIDE') {
            // vertical: fly the glide slope that ends just short of the target at low altitude
            // (shallow while far, steeper as it closes); lateral: steer to the target with a weave
            const gamma = Math.asin(clamp(vh.y, -1, 1));
            const gCmd = clamp(-Math.atan2(Math.max(0, agl - 60), Math.max(60, hdist - 60)), -0.6, 0.04);
            this.weaveT += h;
            const want = Math.atan2(T.x - this.pos.x, T.z - this.pos.z) + G.weave * Math.sin(this.weaveT * 0.9) * clamp(hdist / 400, 0, 1);
            let err = want - Math.atan2(vh.x, vh.z);
            while (err > Math.PI) err -= Math.PI * 2; while (err < -Math.PI) err += Math.PI * 2;
            const aCmd = _d.copy(upP).multiplyScalar(v * 1.8 * (gCmd - gamma)).addScaledVector(right, -v * clamp(err * 1.2, -0.5, 0.5));
            // lift = commanded acceleration minus the part of gravity across the flight path
            const gPerp = _e.set(0, -CFG.GRAVITY, 0).addScaledVector(vh, CFG.GRAVITY * vh.y);
            const L = aCmd.sub(gPerp);
            const lmax = G.kLift * rho * v * v;
            liftMag = Math.min(L.length(), lmax);
            if (liftMag > 1e-3) { L.setLength(liftMag); acc.add(L); this.liftDir.lerp(_e.copy(L).normalize(), Math.min(1, h * 6)).normalize(); }
            acc.addScaledVector(vh, -liftMag / G.ld);   // induced drag
        } else if (this.phase === 'TERMINAL') {
            this._terminalGuidance(acc);
            this.liftDir.lerp(upP, Math.min(1, h * 2)).normalize();
        } else {
            this.liftDir.lerp(upP, Math.min(1, h * 2)).normalize();
        }
        // attitude: nose along the velocity (plus a little angle of attack while lifting), flat
        // bottom facing away from the lift vector
        if (this.phase !== 'COAST') {
            const aoa = clamp(liftMag / Math.max(1, G.kLift * rho * v * v) * 0.12, 0, 0.12);
            const fwd = _d.copy(vh).addScaledVector(this.liftDir, aoa).normalize();
            const z = _e.copy(this.liftDir).addScaledVector(fwd, -this.liftDir.dot(fwd)).normalize();
            const x = _b.crossVectors(fwd, z).normalize();
            _m.makeBasis(x, fwd, z);
            _q.setFromRotationMatrix(_m);
            this.att.slerp(_q, 1 - Math.exp(-h * 4));
            this.dir.copy(UP).applyQuaternion(this.att).normalize();
        }
    }

    dispose() {
        super.dispose();
        for (const s of this.shrouds) this.scene.remove(s.mesh);
        this.shrouds.length = 0;
    }
}
