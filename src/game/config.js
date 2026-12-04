// Global constants and terrain height field.
// World units are metres for objects. Distances are compressed: the map is
// 3 km across, and the HUD multiplies by DISPLAY_SCALE so telemetry reads like
// an MRBM flight.

export const CFG = {
    TERRAIN_SZ: 3200,
    MAP_WORLD: 3000,
    GRAVITY: 9.81,
    SOUND_SPEED: 343,            // m/s, used for audio delay and shock arrival
    ATMOS_SCALE_HEIGHT: 420,     // compressed scale height (exp. atmosphere)
    WIND: { x: 3.2, z: -1.6, shearAlt: 260, shearScale: 4.0, veer: 1.1 },
    DISPLAY_SCALE: 40,           // HUD: 1 world metre = 40 m displayed
    MAX_SALVO: 9,
    BATTERY_SPACING: 34,
};

// Wind as a function of altitude. Speed grows with height and the direction
// veers (rotates), which twists persistent smoke trails into corkscrews.
export function windAt(y, t, out) {
    const h = Math.max(0, y);
    const k = 1 + (h / CFG.WIND.shearAlt) * CFG.WIND.shearScale / (1 + h / 1500);
    const veer = (h / 900) * CFG.WIND.veer + Math.sin(h * 0.011 + t * 0.05) * 0.35;
    const c = Math.cos(veer), s = Math.sin(veer);
    const gust = 1 + Math.sin(t * 0.37 + h * 0.02) * 0.15;
    out.x = (CFG.WIND.x * c - CFG.WIND.z * s) * k * gust;
    out.y = 0;
    out.z = (CFG.WIND.x * s + CFG.WIND.z * c) * k * gust;
    return out;
}

export function airDensity(y) {
    return Math.exp(-Math.max(0, y) / CFG.ATMOS_SCALE_HEIGHT);
}

// ---------------------------------------------------------------------------
// Terrain height: smooth base field + dynamic craters
// ---------------------------------------------------------------------------
function baseNoise(x, z) {
    return Math.sin(x * 0.0021 + 0.4) * Math.cos(z * 0.0017) * 34
        + Math.sin(x * 0.007) * Math.cos(z * 0.0058) * 11
        + Math.sin(x * 0.018 + 1.3) * Math.cos(z * 0.016) * 4.0
        + Math.sin(x * 0.044 + z * 0.01) * Math.cos(z * 0.038) * 1.4
        + Math.sin((x + z) * 0.09) * 0.35;
}

// Flat pad around the launch battery
const PAD = { x: 0, z: 40, r: 120 };
export function baseHeight(x, z) {
    const dx = x - PAD.x, dz = z - PAD.z;
    const flat = 1 - Math.exp(-(dx * dx + dz * dz) / (PAD.r * PAD.r));
    return baseNoise(x, z) * flat;
}

export const craters = []; // {x,z,r,depth}

export function craterOffset(x, z) {
    let o = 0;
    for (let i = 0; i < craters.length; i++) {
        const c = craters[i];
        const dx = x - c.x, dz = z - c.z;
        const d2 = dx * dx + dz * dz, R = c.r * 1.9;
        if (d2 > R * R) continue;
        const d = Math.sqrt(d2) / c.r;
        // bowl + raised rim (ejecta lip), smooth to zero at 1.9r
        const bowl = d < 1 ? -(1 - d * d) * c.depth : 0;
        const rim = Math.exp(-((d - 1.05) ** 2) / 0.09) * c.depth * 0.32;
        o += bowl + rim * (d < 1.9 ? 1 - (d / 1.9) ** 4 : 0);
    }
    return o;
}

export function gnd(x, z) {
    return baseHeight(x, z) + (craters.length ? craterOffset(x, z) : 0);
}

export function lerp(a, b, t) { return a + (b - a) * t; }
export function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
// Delay between seeing and hearing an event. Distances in this world are compressed (the HUD
// shows them x40), so true 343 m/s timing on world metres matches neither the map nor what a
// player expects; a short, distance-scaled delay keeps the "see first, hear after" cue
// without the impact sound feeling late.
// The curve saturates smoothly (no kink) so that the delay line that carries every audio
// object glides continuously, which also yields a natural Doppler shift for moving sources.
export function soundDelay(d) { return 0.32 * (1 - Math.exp(-d / 576)); }

// Peak side-on overpressure (kPa) of a surface burst of W kg TNT at distance d (Mills 1987):
// Ps = 1772/Z³ − 114/Z² + 108/Z, with Z = d / W^(1/3). Glass breaks around 3 kPa, light
// structures fail at 30–50 kPa, reinforced concrete at ~100 kPa and above.
export function overpressure(d, W) {
    const Z = Math.max(0.35, d) / Math.cbrt(Math.max(1e-3, W));
    return 1772 / (Z * Z * Z) - 114 / (Z * Z) + 108 / Z;
}

export function smoothstep(a, b, v) { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
export function rand(a = 0, b = 1) { return a + Math.random() * (b - a); }
