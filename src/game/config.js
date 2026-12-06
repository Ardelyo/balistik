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
    DISPLAY_SCALE: 40,           // HUD: 1 world metre = 40 m displayed
    MAX_SALVO: 9,
    BATTERY_SPACING: 34,
};

// ---------------------------------------------------------------------------
// Environment: a real-world atmosphere and wind field
//  - weather presets (tropical lowland site, ~7° S): surface wind at the 10 m anemometer height,
//    temperature, station pressure, humidity, turbulence intensity
//  - density from the gas law with virtual temperature (humid air is lighter), relative to the
//    ISA sea-level value the flight constants are calibrated at; scale height grows with T
//  - speed of sound from temperature with the standard lapse rate to the tropopause
//  - mean wind: log-law surface layer over rough terrain (z0), Ekman turning through the boundary
//    layer, speed rising aloft toward the jet level, direction veering with height
//  - turbulence: frozen eddies (several wavelengths, random headings) advected by the mean wind,
//    strongest near the ground; storm gust surges; convective thermals on a hot afternoon
//  - gravity from latitude (WGS-84 normal gravity), Coriolis from Earth's rotation
// World heights are metres; the flight model's time is compressed ≈ 5x against the displayed
// flight, so Earth's rotation rate is scaled by the same factor to keep the deflection in
// proportion to the range.
// ---------------------------------------------------------------------------
export const WEATHER = {
    CERAH:    { name: 'CERAH',    wind: 3.5, dir: 115, T: 29, p: 1010, rh: 0.70, turb: 0.30, jet: 8, z0: 0.25, gust: 0,   thermal: 0.2 , cloud: 0.25, cdens: 0.35, fog: 1.0, haze: 3.2 },
    BERANGIN: { name: 'BERANGIN', wind: 9,   dir: 245, T: 27, p: 1006, rh: 0.75, turb: 0.55, jet: 12, z0: 0.25, gust: 0.4, thermal: 0.1 , rain: 0, cloud: 0.5, cdens: 0.45, fog: 1.1, haze: 4.0 },
    BADAI:    { name: 'BADAI',    wind: 15,  dir: 230, T: 24, p: 997,  rh: 0.95, turb: 1.00, jet: 16, z0: 0.3,  gust: 1.0, thermal: 0 , rain: 1, cloud: 0.92, cdens: 0.85, fog: 2.6, haze: 9.0 },
    PANAS:    { name: 'PANAS',    wind: 2,   dir: 80,  T: 38, p: 1004, rh: 0.45, turb: 0.60, jet: 6, z0: 0.25, gust: 0,   thermal: 1.0 , cloud: 0.12, cdens: 0.3, fog: 1.5, haze: 6.5 },
    DINGIN:   { name: 'DINGIN',   wind: 5,   dir: 160, T: 9,  p: 1021, rh: 0.60, turb: 0.15, jet: 10, z0: 0.2,  gust: 0,   thermal: 0 , cloud: 0.08, cdens: 0.25, fog: 0.7, haze: 2.0 },
};
export const WEATHER_ORDER = ['CERAH', 'BERANGIN', 'BADAI', 'PANAS', 'DINGIN'];

const OMEGA_EARTH = 7.2921e-5, TIME_COMPRESSION = 5;
const BL_TOP = 150;            // boundary layer top (world m)
export const ENV = {
    id: 'CERAH', lat: -6.9, now: 0,
    rhoRatio: 1, scaleH: CFG.ATMOS_SCALE_HEIGHT, T0K: 302, sound: 343,
    mean: { x: 0, z: 0 },      // 10 m wind vector
    omega: { x: 0, y: 0, z: 0 },
    modes: [],
};

function makeModes(seed) {
    // deterministic pseudo-random eddies per weather (same sky every time it is chosen)
    let r = seed * 9301 + 49297;
    const rnd = () => { r = (r * 9301 + 49297) % 233280; return r / 233280; };
    const modes = [];
    const waves = [420, 230, 130, 70, 38];
    for (let i = 0; i < waves.length; i++) {
        const k = Math.PI * 2 / waves[i], hd = rnd() * Math.PI * 2;
        // energy falls with wavenumber (roughly Kolmogorov: amplitude ∝ λ^(1/3))
        const a = Math.cbrt(waves[i] / 420);
        modes.push({ kx: Math.cos(hd) * k, kz: Math.sin(hd) * k, ky: k * 0.6, w: (0.15 + rnd() * 0.25) * 2 * Math.PI / Math.sqrt(waves[i]), p: rnd() * 6.283, q: rnd() * 6.283, a });
    }
    const norm = Math.sqrt(modes.reduce((s, m) => s + m.a * m.a, 0) / 2);
    for (const m of modes) m.a /= norm;            // unit RMS per component
    return modes;
}

export function setWeather(id) {
    const W = WEATHER[id] || WEATHER.CERAH;
    ENV.id = WEATHER[id] ? id : 'CERAH';
    ENV.w = W;
    const TK = W.T + 273.15;
    // vapour pressure (Magnus) → specific humidity → virtual temperature
    const es = 6.112 * Math.exp(17.62 * W.T / (243.12 + W.T));
    const q = 0.622 * W.rh * es / W.p;
    const Tv = TK * (1 + 0.608 * q);
    ENV.T0K = TK;
    ENV.rhoRatio = (W.p / 1013.25) * (288.15 / Tv);
    ENV.scaleH = CFG.ATMOS_SCALE_HEIGHT * Tv / 288.15;
    ENV.sound = 20.05 * Math.sqrt(TK);
    CFG.SOUND_SPEED = ENV.sound;
    const d = W.dir * Math.PI / 180;               // meteorological: direction the wind blows FROM
    ENV.mean.x = -Math.sin(d) * W.wind;            // east = +x, north = −z
    ENV.mean.z = Math.cos(d) * W.wind;
    ENV.modes = makeModes(WEATHER_ORDER.indexOf(ENV.id) + 3);
    const la = ENV.lat * Math.PI / 180, s2 = Math.sin(la) ** 2;
    CFG.GRAVITY = 9.780327 * (1 + 0.0053024 * s2 - 0.0000058 * Math.sin(2 * la) ** 2);
    const om = OMEGA_EARTH * TIME_COMPRESSION;
    ENV.omega.x = 0; ENV.omega.y = om * Math.sin(la); ENV.omega.z = -om * Math.cos(la);
}

// mean wind speed factor relative to the 10 m value, and the turning angle, at height h (AGL-ish)
function profile(h) {
    const z0 = ENV.w.z0, ref = Math.log((10 + z0) / z0);
    const hh = Math.max(0, h);
    if (hh < BL_TOP) return Math.max(0.3, Math.log((hh + z0) / z0) / ref);
    const top = Math.log((BL_TOP + z0) / z0) / ref;
    // free atmosphere: speed rises toward the jet level (ENV.w.jet is the extra m/s gained aloft)
    return top + ENV.w.jet / Math.max(1, ENV.w.wind) * (1 - Math.exp(-(hh - BL_TOP) / 900));
}

// Transient flow fields (blast waves, a nuclear cloud's vortex and afterwinds) add to the wind.
// A field is an object with add(x, y, z, out); it removes itself when spent. ENV.now is the
// simulation clock, set by the game loop.
const FIELDS = [];
export function addField(f) { FIELDS.push(f); }
export function removeField(f) { const i = FIELDS.indexOf(f); if (i >= 0) FIELDS.splice(i, 1); }
export function activeFields() { return FIELDS.length; }

// Wind velocity (m/s, including the vertical component) at a point, ambient weather plus any
// blast / cloud flow. x/z are optional; without them the turbulence is sampled at the origin column.
export function windAt(y, t, out, x = 0, z = 0) {
    windBase(y, t, out, x, z);
    for (let i = FIELDS.length - 1; i >= 0; i--) if (FIELDS[i]) FIELDS[i].add(x, y, z, out);
    return out;
}

// ambient wind only (weather), without transient fields
export function windBase(y, t, out, x = 0, z = 0) {
    const W = ENV.w;
    const h = Math.max(0, y);
    const f = profile(h);
    // Ekman turning across the boundary layer, then a slow veer aloft
    const turn = 0.35 * Math.min(1, h / BL_TOP) + (h / 1500) * 0.5 + Math.sin(h * 0.004 + t * 0.03) * 0.08;
    const c = Math.cos(turn), s = Math.sin(turn);
    let ux = (ENV.mean.x * c - ENV.mean.z * s) * f;
    let uz = (ENV.mean.x * s + ENV.mean.z * c) * f;
    // turbulence: σu ≈ 2.4 u* ≈ 0.2·U10 over rough land, decaying above the boundary layer
    const bl = 1 / (1 + h / BL_TOP);
    // gust surges: peak gust factor ≈ 1.5 in a storm (WMO gust factor over rough land 1.4–1.6)
    const surge = W.gust ? 1 + W.gust * 0.5 * Math.pow(Math.max(0, Math.sin(t * 0.23 + 1.3) * Math.sin(t * 0.071)), 0.5) : 1;
    const sig = W.turb * (0.22 * W.wind + 0.4) * (0.35 + 0.65 * bl);
    let tu = 0, tv = 0, tw = 0;
    if (sig > 0.01) {
        const ax = x - ENV.mean.x * f * t, az = z - ENV.mean.z * f * t;   // frozen eddies advected downwind
        for (const m of ENV.modes) {
            const arg = m.kx * ax + m.kz * az + m.ky * h + m.w * t;
            tu += m.a * Math.sin(arg + m.p);
            tv += m.a * Math.sin(arg + m.q);
            tw += m.a * Math.cos(arg + m.p - m.q);
        }
        ux += tu * sig; uz += tv * sig;
        tw *= sig * (0.25 + 0.35 * (1 - bl));      // vertical gusts suppressed near the ground
    }
    // thermals: rising cells over sun-heated ground, compensating sink between them
    if (W.thermal && h < 900) {
        const cell = Math.sin(x * 0.0045 + 0.7) * Math.sin(z * 0.0052 - 0.4);
        tw += W.thermal * 2.6 * (cell > 0.35 ? (cell - 0.35) * 2.5 : -0.25) * Math.sin(Math.PI * Math.min(1, h / 900));
    }
    out.x = ux * surge; out.y = tw; out.z = uz * surge;
    return out;
}

// Density relative to the ISA sea-level value the drag constants were calibrated at
export function airDensity(y) {
    return ENV.rhoRatio * Math.exp(-Math.max(0, y) / ENV.scaleH);
}

// Temperature (K) at a displayed altitude (m): standard lapse rate to the tropopause
export function tempAt(hd) { return Math.max(216.65, ENV.T0K - 0.0065 * hd); }

// Coriolis acceleration −2Ω×v (adds into out)
export function addCoriolis(v, out) {
    const o = ENV.omega;
    out.x -= 2 * (o.y * v.z - o.z * v.y);
    out.y -= 2 * (o.z * v.x - o.x * v.z);
    out.z -= 2 * (o.x * v.y - o.y * v.x);
    return out;
}

setWeather((typeof localStorage !== 'undefined' && localStorage.getItem('balistik.wx')) || 'CERAH');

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
