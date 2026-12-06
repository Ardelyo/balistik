// Missile type specifications. Every number the flight model, the model builder, the launcher
// and the HUD need lives here, so a new type is one entry (plus a model builder if its shape
// is new). All designs are generic and original; values are tuned for the compressed world
// (see CFG.DISPLAY_SCALE), not copied from any real system.

export const MISSILE_TYPES = {
    // Liquid-fuelled SRBM: the original round. Long burn, big warhead, jet-vane steering.
    LIQ: {
        id: 'LIQ', kind: 'ballistic', model: 'liquid',
        name: 'KB-07 CAIR', short: 'CAIR',
        blurb: 'Hulu ledak besar · persiapan lama',
        // geometry (metres): total length, body radius, RV base height and length
        len: 11.6, r: 0.44, rvY: 7.81, rvLen: 3.8, boosterLen: 7.6,
        camY: 8.4, noseCam: 4.1,
        // mass budget (kg) and propulsion
        mass0: 6400, prop: 3400, rvMass: 650, twr: 15.5, vacGain: 1.13, burnMax: 10.5,
        // aerodynamics: drag constants of the full stack and the RV, normal-force slope,
        // and the mass the full-stack drag constant was tuned for (≈ burnout mass)
        kFull: 0.00011, kRV: 0.00007, kNormal: 0.00042, mRef: 3000,
        // guidance: vertical rise time, turn rate (early, late), flight path angle by range
        vertT: 1.6, turnRate: [0.35, 0.7], theta: [74, 68, 62],
        termN: 3.0, termAcc: 22,
        warhead: { W: 450, scale: 1.0 },
        scatter: 1.0,          // salvo spread multiplier
        erectDur: 6.0,
        plume: { inner: [0.24, 0.42, 5.5], outer: [1.35, 0.4, 16], solid: 0, flare: 0xffd9a0 },
        trail: { a: 0.55, size: 1.0, r: 0.86, g: 0.86, b: 0.88 },
        light: [1.0, 0.62, 0.32],
    },
    // Solid-fuelled SRBM: short violent burn, dense white smoke, gimballed nozzle, quick to
    // erect, smaller but more accurate warhead (manoeuvring RV with a harder terminal turn).
    SOL: {
        id: 'SOL', kind: 'ballistic', model: 'solid',
        name: 'KB-11 PADAT', short: 'PADAT',
        blurb: 'Siap cepat · akurat · hulu ledak sedang',
        len: 9.6, r: 0.42, rvY: 6.3, rvLen: 3.3, boosterLen: 6.2,
        camY: 7.0, noseCam: 3.6,
        mass0: 5200, prop: 3050, rvMass: 480, twr: 21, vacGain: 1.08, burnMax: 6.6,
        kFull: 0.0001, kRV: 0.000065, kNormal: 0.00040, mRef: 2200,
        vertT: 1.1, turnRate: [0.45, 0.85], theta: [72, 66, 60],
        termN: 4.0, termAcc: 34,
        warhead: { W: 360, scale: 0.9 },
        scatter: 0.5,
        erectDur: 3.8,
        plume: { inner: [0.26, 0.5, 6.5], outer: [1.6, 0.45, 19], solid: 1, flare: 0xfff0c8 },
        trail: { a: 0.72, size: 1.3, r: 0.93, g: 0.93, b: 0.94 },
        light: [1.0, 0.82, 0.55],
    },
    // Subsonic cruise missile: solid rocket booster to get airborne, then a turbojet carries
    // it at treetop height, following the terrain and swinging wide to come in from the side.
    // Slow, but very precise; the warhead is the smallest.
    CRU: {
        id: 'CRU', kind: 'cruise', model: 'cruise',
        name: 'KJ-3 JELAJAH', short: 'JELAJAH',
        blurb: 'Terbang rendah · sangat presisi · lambat',
        len: 7.9, r: 0.27, airLen: 6.2, boosterLen: 1.7,
        camY: 5.2, noseCam: 6.0,
        mass0: 1650, rvMass: 1150, boosterMass: 500, boosterProp: 300,
        boostBurn: 2.4, boostAcc: 16,
        vCruise: 16,           // world m/s ≈ Mach 0.8 on the HUD
        cruiseAgl: 13,         // terrain-following height (world metres)
        jetThrust: 4200,       // N, shown on the HUD
        kFull: 0.00011, kNormal: 0.00042, mRef: 1150,
        turnRate: 0.45,        // rad/s heading change limit
        warhead: { W: 260, scale: 0.75 },
        scatter: 0.2,
        erectDur: 5.0,
        plume: { inner: [0.14, 0.24, 3.2], outer: [0.8, 0.25, 8], solid: 1, flare: 0xffe8b8 },
        trail: { a: 0.6, size: 0.7, r: 0.92, g: 0.92, b: 0.93 },
        light: [1.0, 0.75, 0.45],
    },
};

export const TYPE_ORDER = ['LIQ', 'SOL', 'CRU'];
export const DEFAULT_TYPE = 'LIQ';
export function missileType(id) { return MISSILE_TYPES[id] || MISSILE_TYPES[DEFAULT_TYPE]; }
