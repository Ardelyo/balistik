import * as THREE from 'three';
import { CFG, ENV, gnd, airDensity, windAt, addCoriolis, clamp, smoothstep, rand } from './config.js';
import { FX } from './particles.js';
import { TEX } from '../engine/assets.js';
import { Missile, SUBSTEP } from './missile.js';

// ---------------------------------------------------------------------------
// Subsonic cruise missile (original design). Local +Y is the nose, +Z the top of the airframe.
// It leaves an inclined canister on a short solid booster; after burnout the booster drops away,
// the wings, tail fins and ventral inlet deploy, and a small turbojet spools up.
// ---------------------------------------------------------------------------
function cruiseSkin(label) {
    const c = document.createElement('canvas'); c.width = 512; c.height = 1024;
    const g = c.getContext('2d');
    g.fillStyle = '#7d8178'; g.fillRect(0, 0, 512, 1024);
    for (let i = 0; i < 4000; i++) {
        g.fillStyle = `rgba(${Math.random() < 0.5 ? '25,27,24' : '160,165,155'},${Math.random() * 0.04})`;
        g.fillRect(Math.random() * 512, Math.random() * 1024, 1 + Math.random() * 12, 1 + Math.random() * 30);
    }
    // panel lines, access panels, stencils
    g.strokeStyle = 'rgba(15,16,14,0.55)'; g.lineWidth = 2;
    for (const f of [0.12, 0.3, 0.55, 0.78]) { g.beginPath(); g.moveTo(0, 1024 * f); g.lineTo(512, 1024 * f); g.stroke(); }
    for (const [x, y, w, h] of [[60, 380, 90, 60], [300, 640, 70, 90], [180, 860, 110, 50]]) g.strokeRect(x, y, w, h);
    g.fillStyle = 'rgba(20,22,18,0.85)'; g.font = 'bold 34px monospace';
    g.save(); g.translate(250, 600); g.rotate(-Math.PI / 2); g.fillText(label, 0, 0); g.restore();
    g.font = 'bold 18px monospace'; g.fillText('SAYAP · JANGAN DORONG', 50, 300);
    g.fillStyle = '#c23a20'; g.fillRect(400, 160, 40, 40);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return t;
}

const SHM = new Map();   // one shared geometry set per cruise type (sizes come from the spec)
function sharedCruise(spec) {
    if (SHM.has(spec.id)) return SHM.get(spec.id);
    let SH;
    const R = spec.r, seg = 28, L = spec.airLen;
    // every fitting is sized from the base round (r 0.27, airframe 6.0 m): k scales section, kl length
    const k = R / 0.27, kl = L / 6.0;
    const body = new THREE.MeshStandardMaterial({ map: cruiseSkin(`${spec.name.split(' ')[0]}  ✦  07`), roughness: 0.5, metalness: 0.3 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x2b2c29, roughness: 0.55, metalness: 0.5 });
    const wing = new THREE.MeshStandardMaterial({ color: 0x737770, roughness: 0.5, metalness: 0.35, side: THREE.DoubleSide });
    const boost = new THREE.MeshStandardMaterial({ color: 0x4f5242, roughness: 0.65, metalness: 0.3 });
    const nozzle = new THREE.MeshStandardMaterial({ color: 0x1b1a18, roughness: 0.45, metalness: 0.8, side: THREE.DoubleSide });
    // fuselage: tail cone, straight body, ogive nose
    const pts = [new THREE.Vector2(0, 0), new THREE.Vector2(R * 0.55, 0), new THREE.Vector2(R * 0.92, 0.35), new THREE.Vector2(R, 0.6)];
    const nl = Math.min(0.95 * k * 1.2, L * 0.3), noseStart = L - nl;
    pts[2].y = 0.35 * kl; pts[3].y = 0.6 * kl;
    pts.push(new THREE.Vector2(R, noseStart));
    for (let i = 1; i <= 10; i++) { const t = i / 10; pts.push(new THREE.Vector2(R * Math.cos(t * Math.PI / 2) ** 0.8, noseStart + t * nl)); }
    const bodyGeo = new THREE.LatheGeometry(pts, seg);
    // ventral air intake (on -Z) and jet nozzle at the tail
    const intakeGeo = new THREE.BoxGeometry(0.22 * k, 0.75 * kl, 0.16 * k); intakeGeo.translate(0, 1.55 * kl, -R - 0.05 * k);
    const lipGeo = new THREE.BoxGeometry(0.24 * k, 0.04, 0.18 * k); lipGeo.translate(0, 1.93 * kl, -R - 0.05 * k);
    const jetGeo = new THREE.CylinderGeometry(0.11 * k, 0.13 * k, 0.12 * k, 16, 1, true); jetGeo.translate(0, -0.04 * k, 0);
    // seeker window
    const winGeo = new THREE.SphereGeometry(0.07 * k, 12, 8); winGeo.translate(0, L - 0.05 * k, 0);
    // wing: root at the pivot, span along ±X, thin (Z) with a swept leading edge
    const ws = new THREE.Shape();
    ws.moveTo(0, 0.2); ws.lineTo(1.45, 0.05); ws.lineTo(1.45, -0.12); ws.lineTo(0, -0.2); ws.closePath();
    const wingR = new THREE.ExtrudeGeometry(ws, { depth: 0.03, bevelEnabled: false });
    wingR.translate(0, 0, -0.015); // span along X, chord along Y (forward), thickness Z
    const ws_ = k * (spec.wingScale || 1); wingR.scale(ws_, ws_, 1);
    const wingL = wingR.clone(); wingL.scale(-1, 1, 1);
    // tail fin (cruciform, X arrangement)
    const fs = new THREE.Shape();
    fs.moveTo(0, 0.3); fs.lineTo(0.42, 0.05); fs.lineTo(0.42, -0.08); fs.lineTo(0, -0.12); fs.closePath();
    const finGeo = new THREE.ExtrudeGeometry(fs, { depth: 0.02, bevelEnabled: false }); finGeo.scale(k, k, 1); finGeo.translate(R * 0.9, 0, -0.01);
    // booster under the tail
    const bL = spec.boosterLen;
    const bGeo = new THREE.CylinderGeometry(R * 1.05, R * 1.05, bL - 0.25, seg); bGeo.translate(0, (bL - 0.25) / 2 + 0.25, 0);
    const bNozPts = []; for (let i = 0; i <= 10; i++) { const t = i / 10; bNozPts.push(new THREE.Vector2((0.1 + t * t * 0.14) * k, (0.3 - t * 0.35) * k)); }
    const bNozGeo = new THREE.LatheGeometry(bNozPts, 20);
    const bFin = new THREE.Shape(); bFin.moveTo(0, 0); bFin.lineTo(0.26, 0.05); bFin.lineTo(0.26, 0.4); bFin.lineTo(0, 0.6); bFin.closePath();
    const bFinGeo = new THREE.ExtrudeGeometry(bFin, { depth: 0.02, bevelEnabled: false }); bFinGeo.scale(k, k, 1); bFinGeo.translate(R * 1.05, 0.25, -0.01);
    // pulsejet: a long open duct carried above the tail on a forward pylon and a rear fin
    let duct = null;
    if (spec.pulsejet) {
        const dl = L * 0.5, dr = R * 0.62;
        const dp = [new THREE.Vector2(dr * 0.7, 0), new THREE.Vector2(dr * 0.8, dl * 0.55), new THREE.Vector2(dr, dl * 0.8), new THREE.Vector2(dr * 1.05, dl * 0.95), new THREE.Vector2(dr * 0.75, dl)];
        const tube = new THREE.LatheGeometry(dp, 20).translate(0, -L * 0.1, R + dr + 0.08);
        const pyl = new THREE.BoxGeometry(0.06, 0.5 * kl, dr + 0.1).translate(0, L * 0.36, R + (dr + 0.1) / 2);
        const rfin = new THREE.BoxGeometry(0.05, 0.6 * kl, dr + 0.1).translate(0, L * 0.02, R + (dr + 0.1) / 2);
        duct = { tube, pyl, rfin };
    }
    SH = { body, dark, wing, boost, nozzle, bodyGeo, intakeGeo, lipGeo, jetGeo, winGeo, wingR, wingL, finGeo, bGeo, bNozGeo, bFinGeo, duct, kl };
    if (spec.tint) body.color.set(spec.tint);
    SHM.set(spec.id, SH);
    return SH;
}

export function buildCruiseModel(spec) {
    const S = sharedCruise(spec);
    const add = (geo, mat, parent, shadow = true) => { const m = new THREE.Mesh(geo, mat); m.castShadow = shadow; parent.add(m); return m; };
    const root = new THREE.Group();
    // booster (origin = base of the whole round)
    const booster = new THREE.Group();
    add(S.bGeo, S.boost, booster);
    add(S.bNozGeo, S.nozzle, booster, false);
    for (let i = 0; i < 4; i++) { const p = new THREE.Group(); p.rotation.y = i * Math.PI / 2 + Math.PI / 4; booster.add(p); add(S.bFinGeo, S.boost, p, false); }
    // airframe (the part that flies on: plays the role of the "RV" for the shared code)
    const air = new THREE.Group();
    const bodyMat = S.body;
    add(S.bodyGeo, bodyMat, air);
    // the ventral inlet is stowed flush in the canister and drops out after launch
    const inlet = new THREE.Group(); inlet.position.set(0, 0, -spec.r * 0.6); air.add(inlet);
    const in1 = add(S.intakeGeo, S.dark, inlet, false), in2 = add(S.lipGeo, S.dark, inlet, false);
    in1.position.z = in2.position.z = spec.r * 0.6;
    add(S.jetGeo, S.nozzle, air, false);
    add(S.winGeo, S.dark, air, false);
    const wings = [];
    for (const side of [1, -1]) {
        const piv = new THREE.Group(); piv.position.set(0, 3.0 * S.kl, spec.r * 0.9); air.add(piv);
        add(side > 0 ? S.wingR : S.wingL, S.wing, piv);
        piv.userData.side = side;
        wings.push(piv);
    }
    const fins = [];
    for (let i = 0; i < 4; i++) {
        const p = new THREE.Group(); p.rotation.y = i * Math.PI / 2 + Math.PI / 4; p.position.y = 0.32 * S.kl; air.add(p);
        const f = new THREE.Group(); p.add(f); add(S.finGeo, S.wing, f, false);
        fins.push(f);
    }
    air.position.y = spec.boosterLen;
    root.add(booster); root.add(air);
    const m = { spec, root, booster, rv: air, rvMat: bodyMat, vanes: null, rudders: [], nozzle: null, wings, fins, inlet };
    if (S.duct) {
        // catapult-launched: fixed straight wings, no inlet, no visible booster; the duct is the engine
        add(S.duct.tube, S.nozzle, air); add(S.duct.pyl, S.dark, air, false); add(S.duct.rfin, S.wing, air, false);
        inlet.visible = false;
        booster.traverse(o => { if (o.isMesh) o.visible = false; });
        m.fixedWings = true;
    }
    setDeploy(m, 0);
    return m;
}

// 0 = wings folded along the body, fins retracted; 1 = fully deployed
function setDeploy(m, k) {
    const e = 1 - (1 - k) ** 3;
    if (m.fixedWings) return;
    for (const w of m.wings) w.rotation.z = -w.userData.side * (Math.PI / 2) * (1 - e);
    for (const f of m.fins) f.scale.set(0.15 + 0.85 * e, 1, 1);
    if (m.inlet) m.inlet.scale.set(1, 1, 0.25 + 0.75 * e);
}

// ---------------------------------------------------------------------------
// Flight: 3-DOF point mass on lift.
//  - forces: thrust along the body axis, lift from angle of attack (CL = CLα·α ≤ CLmax),
//    drag = q·S·(CD0 + k·CL²), gravity. Air density from the world atmosphere.
//  - control by lift vector: guidance asks for an acceleration across the flight path; the lift
//    needed is that minus the cross-path part of gravity. Its direction sets the bank angle
//    (bank-to-turn, rate-limited), its size sets α (limited by CLmax and the g limit).
//  - boost: the folded airframe gets only body lift, the booster's jet tabs add steering.
//  - cruise: heading hold through waypoints, terrain following that looks ahead along the
//    track for the highest ground or roof, speed hold by throttle.
//  - terminal: pop-up, then a proportional-navigation dive.
// World units are compressed: the aerodynamic reference area is calibrated so cruise needs a
// realistic CL ≈ 0.25 at the world cruise speed; the HUD converts speed with spec.hudSpeed.
// ---------------------------------------------------------------------------
const UP = new THREE.Vector3(0, 1, 0);
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _e = new THREE.Vector3(), _f = new THREE.Vector3(), _w = { x: 0, y: 0, z: 0 };
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion();
const _g1 = new THREE.Vector3(), _g2 = new THREE.Vector3(), _g3 = new THREE.Vector3();
const _tipPrev = new THREE.Vector3();
const RHO0 = 1.225;

export class CruiseMissile extends Missile {
    constructor(scene, model, worldMatrix, target, lights, launcherPos) {
        super(scene, model, worldMatrix, target, lights, launcherPos);
        const S = this.spec;
        this.burnMax = S.boostBurn;
        this.deploy = 0; this.bank = 0; this.bankErr = 0; this.alpha = 0; this.spool = 0; this.thrI = 0;
        // rough air: the mission planner raises the set clearance so gusts cannot push it into the
        // ground (≈ 3σ of the vertical gust plus the height-hold error in bumpy air)
        this.turbPad = ENV.w.turb * (0.22 * ENV.w.wind + 0.4) * 2.2;
        this.liftDir = new THREE.Vector3(0, 0, 1).applyQuaternion(this.att);
        this.fuel = 1;
        this.hCmd = null;
        this.mode = 'BOOST';
        this.elev0 = Math.asin(clamp(this.dir.y, -1, 1));   // canister elevation
        // offset waypoint: swing out to one side so the approach is not a straight line and a
        // salvo arrives from different directions
        const L = this.launchPos, T = this.target;
        const dx = T.x - L.x, dz = T.z - L.z, R = Math.max(1, Math.hypot(dx, dz));
        const side = (this.id % 2 ? 1 : -1) * rand(0.14, 0.26);
        const wx = L.x + dx * 0.45 + (-dz / R) * R * side, wz = L.z + dz * 0.45 + (dx / R) * R * side;
        this.waypoints = [new THREE.Vector3(wx, 0, wz), new THREE.Vector3(T.x, 0, T.z)];
        this.wpIdx = 0;
        this.jetGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.flare, color: 0xffb070, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
        this.jetGlow.scale.setScalar(2.5);
        scene.add(this.jetGlow);
    }

    get bodyLen() { return this.phase === 'IGNITION' || this.phase === 'BOOST' ? this.spec.len : this.spec.airLen; }
    get rocketBurning() { return this.phase === 'IGNITION' || this.phase === 'BOOST'; }
    get label() {
        if (this.phase === 'CRUISE') return this.spool < 0.95 ? 'TURBOJET MENYALA' : 'JELAJAH · IKUTI MEDAN';
        if (this.phase === 'TERMINAL') return this.mode === 'DIVE' ? 'TERMINAL · MENUKIK' : 'TERMINAL · POP-UP';
        return null;
    }

    update(dt, t, hooks) {
        this.age += dt;
        if (this.phase === 'IGNITION') {
            this.throttle = Math.min(0.4, this.age * 2);
            this._exhaust(dt, t, 0.4 + this.age * 2, true);
            if (this.age > 0.2) { this.phase = 'BOOST'; hooks.onLiftoff && hooks.onLiftoff(this); }
            return;
        }
        this.simAcc = Math.min(this.simAcc + dt, 0.25);
        while (this.simAcc >= SUBSTEP && this.alive) { this.simAcc -= SUBSTEP; this._step(SUBSTEP, t, hooks); }
        if (!this.alive) return;
        this.model.root.quaternion.copy(this.att);
        if (this.phase === 'BOOST') this._exhaust(dt, t, this.throttle, false);
        else this.plume.grp.visible = false;
        if (this.phase !== 'BOOST') {
            this.deploy = Math.min(1, this.deploy + dt / 0.6);
            setDeploy(this.model, this.deploy);
            // tail fins: roll command on the X-tail, pitch with α
            for (let i = 0; i < 4; i++) this.model.fins[i].rotation.x = clamp((i % 2 ? 1 : -1) * this.bankErr * 0.6 + this.alpha * (i < 2 ? 1 : -1) * 0.8, -0.25, 0.25);
            this._jetFX(dt, t);
        }
        if (this.booster) this._updateBooster(dt, t, hooks);
    }

    // highest ground (or roof) along the next few seconds of track
    _clearance(hx, hz, sp, hooks) {
        let top = -Infinity;
        const look = Math.max(60, sp * 3.2);
        for (let i = 0; i <= 8; i++) {
            const d = (i / 8) * look;
            const x = this.pos.x + hx * d, z = this.pos.z + hz * d;
            let y = gnd(x, z);
            if (hooks.obstacleTop) y = Math.max(y, hooks.obstacleTop(x, z, 8));
            top = Math.max(top, y);
        }
        return top;
    }

    _step(h, t, hooks) {
        const S = this.spec;
        _tipPrev.copy(this.dir).multiplyScalar(this.bodyLen).add(this.pos);
        const agl = this.pos.y - gnd(this.pos.x, this.pos.z);
        const rho = RHO0 * airDensity(this.pos.y);
        // air-relative velocity (wind matters for a slow airframe)
        windAt(this.pos.y, t, _w, this.pos.x, this.pos.z);
        const va = _a.set(this.vel.x - _w.x, this.vel.y - _w.y, this.vel.z - _w.z);
        const sp = Math.max(0.5, va.length());
        const vh = _b.copy(va).divideScalar(sp);
        const q = 0.5 * rho * sp * sp;
        const boost = this.phase === 'BOOST';
        const m = this.mass;

        // thrust
        if (boost) {
            this.burnT += h;
            this.throttle = 0.5 + 0.5 * smoothstep(0, 0.25, this.burnT);
            this.mass = S.mass0 - S.boosterProp * clamp(this.burnT / S.boostBurn, 0, 1);
            this.thrustN = S.boostThrust * this.throttle;
        } else {
            this.spool = Math.min(1, this.spool + h / 1.4);
            this.fuel = Math.max(0, this.fuel - h * this.throttle / 260);
            this.mass = S.rvMass - 220 * (1 - this.fuel);
        }

        if (boost) { this._boostStep(h, t, hooks, vh, sp, q); return; }

        // perpendicular frame around the air-relative velocity
        const upP = _c.copy(UP).addScaledVector(vh, -vh.y);
        if (upP.lengthSq() < 1e-6) upP.set(1, 0, 0); else upP.normalize();
        const right = _d.crossVectors(vh, upP).normalize();

        // ---- guidance: commanded acceleration across the flight path
        const aCmd = this._guidance(h, hooks, vh, upP, sp, agl, _e.set(0, 0, 0));
        if (!boost) this._throttle(h, sp);

        // lift needed = command − cross-path gravity
        const gPerp = _f.set(0, -CFG.GRAVITY, 0).addScaledVector(vh, CFG.GRAVITY * vh.y);
        const Lreq = aCmd.sub(gPerp);
        const wingK = boost ? S.bodyLift : S.bodyLift + (1 - S.bodyLift) * this.deploy;
        const Sref = S.wingS * wingK;
        let Lmax = Math.min(S.clMax * q * Sref, S.nMax * CFG.GRAVITY * m) / m;
        if (boost) Lmax += this.thrustN / m * 0.14;          // jet tabs: ~8° of thrust deflection
        // bank toward the required lift direction (rate-limited, ±bankMax). When the command needs
        // the lift to point downward (push-over into the dive) the airframe bunts with negative
        // lift instead of rolling inverted.
        const lr = Lreq.length();
        const vert = Lreq.dot(upP), lat = Lreq.dot(right);
        const bunt = vert < 0;
        if (lr > 0.05) {
            const want = clamp(bunt ? Math.atan2(-lat, -vert) : Math.atan2(lat, vert), -S.bankMax, S.bankMax);
            const err = want - this.bank;
            this.bankErr = clamp(err, -1, 1);
            this.bank += clamp(err, -S.bankRate * h, S.bankRate * h);
        }
        const ld = this.liftDir.copy(upP).multiplyScalar(Math.cos(this.bank)).addScaledVector(right, Math.sin(this.bank));
        const negMax = this.mode === 'DIVE' ? 0.6 : 0.3;
        const L = clamp(Lreq.dot(ld), -negMax * Lmax, Lmax);
        const CL = Sref > 0 ? L * m / Math.max(1, q * Sref) : 0;
        this.alpha = clamp(CL / S.clAlpha, this.mode === 'DIVE' ? -0.2 : -0.08, 0.24);
        const D = q * S.wingS * (S.cd0 * (boost ? 0.6 : 1) + S.kInd * CL * CL * wingK) / m;
        const Tm = this.thrustN / m;
        const ca = Math.cos(this.alpha), sa = Math.sin(this.alpha);
        // acceleration
        const acc = _a.copy(vh).multiplyScalar(Tm * ca - D).addScaledVector(ld, L + Tm * sa);
        this.gLoad += (acc.length() / CFG.GRAVITY - this.gLoad) * Math.min(1, h * 8);
        addCoriolis(this.vel, acc);
        acc.y -= CFG.GRAVITY;
        this.vel.addScaledVector(acc, h);
        if (boost && this.burnT < 0.25) { /* still guided by the canister rails */ const ax = this.dir; const s0 = this.vel.dot(ax); this.vel.copy(ax).multiplyScalar(Math.max(0, s0)); }
        this.pos.addScaledVector(this.vel, h);
        if (boost && this.burnT >= S.boostBurn) this._separate(hooks);

        // attitude: body axis = velocity pitched up by α in the lift plane, top toward the lift
        const fwd = _b.copy(vh).multiplyScalar(ca).addScaledVector(ld, sa).normalize();
        const z = _c.copy(ld).addScaledVector(fwd, -ld.dot(fwd)).normalize();
        const x = _d.crossVectors(fwd, z).normalize();
        _m.makeBasis(x, fwd, z);
        _q.setFromRotationMatrix(_m);
        if (boost && this.burnT < 0.25) { /* rail */ } else this.att.slerp(_q, 1 - Math.exp(-h * 12));
        this.dir.copy(UP).applyQuaternion(this.att).normalize();

        // telemetry (HUD speed is converted: cruise is time-compressed more than the map)
        this.aoa = this.alpha;
        this.mach = sp * S.hudSpeed / 340;
        const vd = sp * S.hudSpeed;
        this.q = 0.5 * rho * vd * vd / 1000;
        this.apogee = Math.max(this.apogee, this.pos.y);
        this._collide(hooks);
    }

    // Boost: the body attitude is flown by the booster's jet tabs (thrust-vector control) along a
    // pitch programme from the canister angle down to a shallow climb, turning toward the first
    // waypoint; thrust acts along the body axis, so the round climbs away even at zero airspeed.
    _boostStep(h, t, hooks, vh, sp, q) {
        const S = this.spec;
        const m = this.mass;
        if (this.burnT > 0.25) {
            const wp = this.waypoints[0];
            const hd = _c.set(wp.x - this.pos.x, 0, wp.z - this.pos.z);
            if (hd.lengthSq() < 1e-6) hd.set(this.dir.x, 0, this.dir.z);
            hd.normalize();
            // pitch programme: from the canister angle down to a shallow climb at burnout
            const e = this.elev0 + (0.2 - this.elev0) * smoothstep(0.3, S.boostBurn, this.burnT);
            const des = hd.multiplyScalar(Math.cos(e)).addScaledVector(UP, Math.sin(e)).normalize();
            const ang = this._turnToward(des, 0.55 * h);
            if (ang > 1e-6) this.steer.crossVectors(this.dir, des).normalize();
        }
        const D = q * S.wingS * S.cd0 * 0.6 / m;
        const acc = _a.copy(this.dir).multiplyScalar(this.thrustN / m).addScaledVector(vh, -D);
        this.gLoad += (acc.length() / CFG.GRAVITY - this.gLoad) * Math.min(1, h * 8);
        addCoriolis(this.vel, acc);
        acc.y -= CFG.GRAVITY;
        this.vel.addScaledVector(acc, h);
        if (this.burnT < 0.25) { const s0 = this.vel.dot(this.dir); this.vel.copy(this.dir).multiplyScalar(Math.max(0, s0)); }  // canister rails
        this.pos.addScaledVector(this.vel, h);
        this.aoa = this.vel.lengthSq() > 1 ? this.dir.angleTo(this.vel) : 0;
        this.mach = sp * S.hudSpeed / 340;
        const vd = sp * S.hudSpeed;
        this.q = 0.5 * 1.225 * airDensity(this.pos.y) * vd * vd / 1000;
        this.apogee = Math.max(this.apogee, this.pos.y);
        if (this.burnT >= S.boostBurn) {
            this._separate(hooks);
            // hand over to the aerodynamic model in level-ish flight, wings level
            this.bank = 0; this.alpha = 0;
        }
        this._collide(hooks);
    }

    _guidance(h, hooks, vh, upP, sp, agl, out) {
        const S = this.spec, T = this.target;
        const hdist = Math.hypot(T.x - this.pos.x, T.z - this.pos.z);
        const gamma = Math.asin(clamp(vh.y, -1, 1));
        if (this.phase === 'BOOST') {
            // pitch over from the canister angle toward a shallow climb on the first leg
            const wp = this.waypoints[0];
            const gCmd = 0.14;
            out.copy(upP).multiplyScalar(sp * 1.6 * (gCmd - gamma));
            out.add(this._lateral(wp, vh, sp, 0.6));
            return out;
        }
        // waypoint sequencing and terminal entry
        let wp = this.waypoints[this.wpIdx];
        if (this.wpIdx === 0 && Math.hypot(wp.x - this.pos.x, wp.z - this.pos.z) < Math.max(60, sp * 2)) { this.wpIdx = 1; wp = this.waypoints[1]; }
        if (this.phase === 'CRUISE' && this.wpIdx === 1 && hdist < Math.max(170, sp * 4)) { this.phase = 'TERMINAL'; this.mode = 'POPUP'; }
        const tgY = gnd(T.x, T.z);
        if (this.mode === 'POPUP' && ((this.pos.y - tgY) > hdist * 0.5 || hdist < 35)) this.mode = 'DIVE';
        if (this.mode === 'DIVE') {
            // proportional navigation (N = 4) toward the target
            const r = _g1.set(T.x - this.pos.x, tgY + 0.5 - this.pos.y, T.z - this.pos.z);
            const dist = Math.max(1, r.length());
            const vRel = _g2.copy(this.vel).negate();
            const w = _g3.copy(r).cross(vRel).divideScalar(dist * dist);
            out.copy(w.cross(this.vel).multiplyScalar(4));
            // plus a bias that pulls the nose down onto the line of sight early in the dive
            const los = r.divideScalar(dist);
            out.addScaledVector(los.addScaledVector(vh, -los.dot(vh)), sp * 1.5);
            return out;
        }
        // vertical: terrain following (or the pop-up height), climbing faster than descending
        const hx = vh.x, hz = vh.z, hl = Math.hypot(hx, hz) || 1;
        const raw = this.mode === 'POPUP' ? tgY + 60 : this._clearance(hx / hl, hz / hl, sp, hooks) + S.cruiseAgl + this.turbPad;
        if (this.hCmd === null) this.hCmd = Math.max(raw, this.pos.y);
        this.hCmd += clamp(raw - this.hCmd, -5 * h, (this.mode === 'POPUP' ? 30 : 14) * h);
        const vs = clamp((this.hCmd - this.pos.y) * 0.9, -7, this.mode === 'POPUP' ? 20 : 11);
        const gCmd = Math.asin(clamp(vs / sp, -0.45, 0.45));
        out.copy(upP).multiplyScalar(sp * 2.4 * (gCmd - gamma));
        out.add(this._lateral(wp, vh, sp, 1.4));
        return out;
    }

    // horizontal acceleration that turns the track toward point p (coordinated-turn limited)
    _lateral(p, vh, sp, gain) {
        const want = _g1.set(p.x - this.pos.x, 0, p.z - this.pos.z);
        const hv = _g2.set(vh.x, 0, vh.z);
        const out = new THREE.Vector3();
        if (want.lengthSq() < 1 || hv.lengthSq() < 1e-6) return out;
        want.normalize(); hv.normalize();
        const err = Math.acos(clamp(want.dot(hv), -1, 1));
        const side = out.copy(want).addScaledVector(hv, -want.dot(hv));
        if (side.lengthSq() < 1e-8) return out.set(0, 0, 0);
        side.normalize();
        const wMax = CFG.GRAVITY * Math.tan(this.spec.bankMax) / sp;
        return side.multiplyScalar(sp * Math.min(wMax, gain * err));
    }

    _throttle(h, sp) {
        const S = this.spec;
        const want = this.mode === 'DIVE' ? S.vCruise * 1.3 : S.vCruise;
        const e = want - sp;
        this.thrI = clamp(this.thrI + e * h * 0.05, -0.3, 0.6);
        this.throttle = clamp(0.45 + e * 0.12 + this.thrI, 0.15, 1);
        this.thrustN = S.jetThrust * this.throttle * this.spool * (this.fuel > 0 ? 1 : 0);
    }

    _separate(hooks) {
        this.phase = 'CRUISE';
        this.thrusting = true;
        const M = this.model;
        M.root.quaternion.copy(this.att);
        M.root.updateMatrixWorld(true);
        this.scene.attach(M.booster);
        this.booster = {
            mesh: M.booster, pos: M.booster.position, q: M.booster.quaternion, smokeT: 0, acc: 0,
            vel: this.vel.clone().addScaledVector(this.dir, -1.5),
            w: new THREE.Vector3(rand(-1.2, 1.2), rand(-0.3, 0.3), rand(-1.2, 1.2)),
            rudders: [], len: this.spec.boosterLen, small: true,
        };
        const p = new THREE.Vector3(); M.rv.getWorldPosition(p);
        this.scene.attach(M.rv);
        this.scene.remove(M.root);
        M.root = M.rv;
        this.pos = M.rv.position;
        this.att.copy(M.rv.quaternion);
        this.mass = this.spec.rvMass;
        this.thrustN = 0;
        if (this.light) { this.lights.fade(this.light, 0.5); this.light = null; }
        for (let i = 0; i < 8; i++) FX.smoke.emit({ x: p.x, y: p.y, z: p.z, vx: rand(-3, 3), vy: rand(-3, 3), vz: rand(-3, 3), size: 0.4, size1: 2.5, life: rand(2, 4), a: 0.45, r: 0.88, g: 0.88, b: 0.9, drag: 1.5, wind: 0.2 });
        hooks.onSeparation && hooks.onSeparation(p, this);
    }

    // turbojet: a small hot glow at the tail and faint heat-tinted exhaust, no smoke trail
    _jetFX(dt, t) {
        const k = this.spool * (0.4 + 0.6 * this.throttle);
        const tail = _a.copy(this.dir).multiplyScalar(-0.15).add(this.pos);
        this.jetGlow.position.copy(tail);
        const fl = 0.85 + Math.random() * 0.3;
        this.jetGlow.scale.setScalar((this.camRide ? 0.6 : 2.2) * fl * (0.5 + k));
        this.jetGlow.material.opacity = 0.55 * fl * k;
        if (Math.random() < 0.5 * k) FX.fire.emit({
            x: tail.x, y: tail.y, z: tail.z,
            vx: -this.dir.x * 14 + this.vel.x * 0.7, vy: -this.dir.y * 14 + this.vel.y * 0.7, vz: -this.dir.z * 14 + this.vel.z * 0.7,
            size: 0.35, size1: 0.9, life: 0.1, heat: 0.7, cool: 6, r: 1, g: 0.9, b: 0.8, a: 0.22, drag: 3, wind: 0,
        });
    }

    dispose() {
        super.dispose();
        this.scene.remove(this.jetGlow);
    }
}
