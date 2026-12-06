// ---------------------------------------------------------------------------
// Blast-wave physics shared by every explosion (conventional, thermobaric, nuclear).
//  - peak side-on overpressure Δp(R, W) from the scaled-distance fit already used for damage
//    (config.overpressure, Mills 1987; W = kg TNT, surface-burst / reflected equivalent)
//  - Rankine–Hugoniot for an ideal gas (γ = 1.4): shock Mach number Ms = √(1 + 6Δp / 7P₀),
//    front speed U = c₀·Ms, air (particle) velocity behind the front u = (5Δp / 7P₀)·c₀ / Ms
//  - front radius vs. time integrated numerically from dR/dt = U(R) → arrival time ta(R)
//  - positive-phase duration t⁺ ≈ 1.2 ms · W^(1/3) · √Z (fit to Kingery–Bulmash data in the
//    range that matters here), Friedlander decay (1 − τ)·e^(−τ) behind the front
//  - negative phase: weaker, longer inward flow (stronger for fuel-air explosions)
// Each front adds its air velocity to the wind field (config.windAt), so smoke, dust, rain,
// bomblets and even missiles are pushed by the passing shock.
// ---------------------------------------------------------------------------
import { CFG, ENV, overpressure, addField, removeField } from './config.js';

const SAMPLES = 160;

export function ambientKPa() { return 101.325 * (ENV.w ? ENV.w.p / 1013.25 : 1); }

export function shockSpeed(dp, c0 = CFG.SOUND_SPEED, P0 = ambientKPa()) {
    return c0 * Math.sqrt(1 + 6 * dp / (7 * P0));
}
export function particleVelocity(dp, c0 = CFG.SOUND_SPEED, P0 = ambientKPa()) {
    const Ms = Math.sqrt(1 + 6 * dp / (7 * P0));
    return (5 * dp / (7 * P0)) * c0 / Ms;
}
// slant distance at which Δp falls to `kPa` (bisection on the monotonic fit)
export function rangeForPressure(kPa, W) {
    let a = 0.3, b = 400 * Math.cbrt(W);
    for (let i = 0; i < 60; i++) { const m = (a + b) / 2; if (overpressure(m, W) > kPa) a = m; else b = m; }
    return (a + b) / 2;
}

export class ShockFront {
    // p: burst point, W: kg TNT equivalent; opts: { neg (negative-phase strength), minKPa }
    constructor(p, W, opts = {}) {
        this.p = p.clone(); this.W = W; this.cw = Math.cbrt(W);
        this.neg = opts.neg !== undefined ? opts.neg : 0.12;
        this.t0 = ENV.now;
        const c0 = CFG.SOUND_SPEED, P0 = ambientKPa();
        // radius table from near the charge out to where the wave is a faint 0.7 kPa
        const R0 = 0.4 * this.cw, R1 = rangeForPressure(opts.minKPa || 0.7, W);
        this.R = new Float32Array(SAMPLES); this.T = new Float32Array(SAMPLES);
        let t = 0, prevR = R0, prevU = shockSpeed(Math.min(overpressure(R0, W), 5e4), c0, P0);
        // log-spaced radii (the front decelerates fastest close in)
        for (let i = 0; i < SAMPLES; i++) {
            const r = R0 * Math.pow(R1 / R0, i / (SAMPLES - 1));
            const U = shockSpeed(Math.min(overpressure(r, W), 5e4), c0, P0);
            if (i > 0) t += (r - prevR) * 0.5 * (1 / U + 1 / prevU);
            this.R[i] = r; this.T[i] = t; prevR = r; prevU = U;
        }
        this.Rmax = R1;
        this.tEnd = t + 4 * this.posDur(R1);
        this.c0 = c0; this.P0 = P0;
        addField(this);
    }
    get age() { return ENV.now - this.t0; }
    // front radius at time `age`
    radius(age = this.age) {
        const T = this.T, R = this.R;
        if (age <= 0) return 0;
        if (age >= T[SAMPLES - 1]) return R[SAMPLES - 1] + (age - T[SAMPLES - 1]) * this.c0;
        let lo = 0, hi = SAMPLES - 1;
        while (hi - lo > 1) { const m = (lo + hi) >> 1; if (T[m] < age) lo = m; else hi = m; }
        const f = (age - T[lo]) / Math.max(1e-6, T[hi] - T[lo]);
        return R[lo] + (R[hi] - R[lo]) * f;
    }
    // time the front reaches radius r
    arrival(r) {
        const T = this.T, R = this.R;
        if (r <= R[0]) return 0;
        if (r >= R[SAMPLES - 1]) return T[SAMPLES - 1] + (r - R[SAMPLES - 1]) / this.c0;
        let lo = 0, hi = SAMPLES - 1;
        while (hi - lo > 1) { const m = (lo + hi) >> 1; if (R[m] < r) lo = m; else hi = m; }
        const f = (r - R[lo]) / Math.max(1e-6, R[hi] - R[lo]);
        return T[lo] + (T[hi] - T[lo]) * f;
    }
    posDur(r) { return 0.0012 * this.cw * Math.sqrt(Math.max(0.5, r / this.cw)); }
    dp(r) { return overpressure(Math.max(0.3, r), this.W); }

    // wind-field contribution (adds into out)
    add(x, y, z, out) {
        const age = this.age;
        if (age > this.tEnd) { removeField(this); return; }
        const dx = x - this.p.x, dy = y - this.p.y, dz = z - this.p.z;
        const r2 = dx * dx + dy * dy + dz * dz;
        const Rs = this.radius(age);
        if (r2 > Rs * Rs || r2 < 0.01) return;
        const r = Math.sqrt(r2);
        const td = this.posDur(r), tau = (age - this.arrival(r)) / td;
        if (tau < 0 || tau > 3.5) return;
        const u = particleVelocity(this.dp(r), this.c0, this.P0);
        let v;
        if (tau < 1) v = u * (1 - tau) * Math.exp(-tau);
        else v = -this.neg * u * Math.sin(Math.PI * (tau - 1) / 2.5);
        v = Math.max(-120, Math.min(600, v)) / r;
        out.x += dx * v; out.y += dy * v; out.z += dz * v;
    }
}
