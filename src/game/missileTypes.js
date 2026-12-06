// Missile type specifications. Every number the flight models, model builders, launchers and the
// HUD need lives here, so a new variant is one entry. All designs are generic and original;
// values are calibrated for the compressed world (see CFG.DISPLAY_SCALE), not copied from any
// real system.
//
// launcher: which vehicle fires it  ('TEL' 8x8 erector, 'KJ' canister truck, 'RA' rocket launcher)
// stats: 1..5 for the selector UI (warhead, accuracy, speed, readiness)

export const MISSILE_TYPES = {
    // Liquid-fuelled SRBM: the original round. Long burn, big warhead, jet-vane steering.
    LIQ: {
        id: 'LIQ', kind: 'ballistic', model: 'liquid', launcher: 'TEL',
        name: 'KB-07 CAIR', short: 'CAIR', role: 'BALISTIK',
        blurb: 'Rudal balistik berbahan bakar cair. Hulu ledak terbesar, persiapan lama.',
        stats: { power: 5, acc: 2, speed: 4, prep: 2 },
        len: 11.6, r: 0.44, rvY: 7.81, rvLen: 3.8, boosterLen: 7.6,
        camY: 8.4, noseCam: 4.1,
        mass0: 6400, prop: 3400, rvMass: 650, twr: 15.5, vacGain: 1.13, burnMax: 10.5,
        kFull: 0.00011, kRV: 0.00007, kNormal: 0.00042, mRef: 3000,
        vertT: 1.6, turnRate: [0.35, 0.7], theta: [74, 68, 62],
        termN: 3.0, termAcc: 22,
        warhead: { W: 450, scale: 1.0 },
        scatter: 1.0, erectDur: 6.0,
        plume: { inner: [0.24, 0.42, 5.5], outer: [1.35, 0.4, 16], solid: 0, flare: 0xffd9a0 },
        trail: { a: 0.55, size: 1.0, r: 0.86, g: 0.86, b: 0.88 },
        light: [1.0, 0.62, 0.32],
    },
    // Solid-fuelled SRBM: short violent burn, dense white smoke, gimballed nozzle, quick to erect,
    // smaller but more accurate warhead (manoeuvring RV with a harder terminal turn).
    SOL: {
        id: 'SOL', kind: 'ballistic', model: 'solid', launcher: 'TEL',
        name: 'KB-11 PADAT', short: 'PADAT', role: 'BALISTIK',
        blurb: 'Rudal balistik berbahan bakar padat. Siap cepat, RV bermanuver, akurat.',
        stats: { power: 4, acc: 4, speed: 4, prep: 4 },
        len: 9.6, r: 0.42, rvY: 6.3, rvLen: 3.3, boosterLen: 6.2,
        camY: 7.0, noseCam: 3.6,
        mass0: 5200, prop: 3050, rvMass: 480, twr: 21, vacGain: 1.08, burnMax: 6.6,
        kFull: 0.0001, kRV: 0.000065, kNormal: 0.00040, mRef: 2200,
        vertT: 1.1, turnRate: [0.45, 0.85], theta: [72, 66, 60],
        termN: 4.0, termAcc: 34,
        warhead: { W: 360, scale: 0.9 },
        scatter: 0.5, erectDur: 3.8,
        plume: { inner: [0.26, 0.5, 6.5], outer: [1.6, 0.45, 19], solid: 1, flare: 0xfff0c8 },
        trail: { a: 0.72, size: 1.3, r: 0.93, g: 0.93, b: 0.94 },
        light: [1.0, 0.82, 0.55],
        skin: { base: '#8c8a78', fwd: '#6d6c5c', label: 'KB-11  ◆  2-4' },
    },
    // Cluster variant of the solid round: the RV is a dispenser that opens a few hundred metres
    // above the aim point and scatters bomblets over an area (soft targets, vehicle parks).
    CLU: {
        id: 'CLU', kind: 'ballistic', model: 'solid', launcher: 'TEL',
        name: 'KB-11K KLASTER', short: 'KLASTER', role: 'AREA',
        blurb: 'Kepala dispenser: membuka di udara dan menebar 20 bom kecil ke satu area.',
        stats: { power: 3, acc: 3, speed: 4, prep: 4 },
        len: 9.6, r: 0.42, rvY: 6.3, rvLen: 3.3, boosterLen: 6.2,
        camY: 7.0, noseCam: 3.6,
        mass0: 5200, prop: 3050, rvMass: 520, twr: 21, vacGain: 1.08, burnMax: 6.6,
        kFull: 0.0001, kRV: 0.00008, kNormal: 0.00040, mRef: 2200,
        vertT: 1.1, turnRate: [0.45, 0.85], theta: [72, 66, 60],
        termN: 3.0, termAcc: 20,
        warhead: { W: 40, scale: 0.35 },          // per bomblet
        cluster: { count: 20, agl: 150, spread: 9, W: 40, scale: 0.32 },
        scatter: 1.4, erectDur: 3.8,
        plume: { inner: [0.26, 0.5, 6.5], outer: [1.6, 0.45, 19], solid: 1, flare: 0xfff0c8 },
        trail: { a: 0.72, size: 1.3, r: 0.93, g: 0.93, b: 0.94 },
        light: [1.0, 0.82, 0.55],
        skin: { base: '#7f8576', fwd: '#5d6356', label: 'KB-11K ✱ KLS', band: '#d8b02a' },
    },
    // Boost-glide vehicle: a depressed boost, then a lifting wedge glider pulls out of the dive and
    // glides fast and low in a plasma sheath, weaving, before a steep terminal dive.
    HGV: {
        id: 'HGV', kind: 'glide', model: 'hgv', launcher: 'TEL',
        name: 'HV-2 HIPERSONIK', short: 'HIPERSONIK', role: 'LUNCUR',
        blurb: 'Booster + wahana luncur. Lintasan rendah, meluncur hipersonik, sulit ditebak.',
        stats: { power: 3, acc: 4, speed: 5, prep: 3 },
        len: 11.0, r: 0.46, rvY: 7.6, rvLen: 3.2, boosterLen: 7.6,
        camY: 8.0, noseCam: 3.0,
        mass0: 6000, prop: 3900, rvMass: 600, twr: 27, vacGain: 1.08, burnMax: 8.0,
        kFull: 0.0001, kRV: 0.00005, kNormal: 0.00040, mRef: 2400,
        vertT: 1.0, turnRate: [0.6, 1.0], theta: [34, 30, 27],
        termN: 4.0, termAcc: 45,
        fullBurn: true, vMax: 150,
        glide: { agl: 260, kLift: 0.006, ld: 2.6, weave: 0.2, aim: 0.45 },
        warhead: { W: 300, scale: 0.85 },
        scatter: 0.5, erectDur: 5.0,
        plume: { inner: [0.28, 0.5, 6.5], outer: [1.6, 0.45, 19], solid: 1, flare: 0xfff0c8 },
        trail: { a: 0.7, size: 1.3, r: 0.92, g: 0.92, b: 0.93 },
        light: [1.0, 0.82, 0.55],
        skin: { base: '#3b3d39', fwd: '#2a2c29', label: 'HV-2  ▶  01' },
    },
    // Subsonic cruise missile from a canister truck: rocket booster out of an inclined tube, then
    // wings and inlet deploy and a turbojet carries it low over the terrain on lift (3-DOF flight
    // with bank-to-turn), to a pop-up and dive. Slow, very precise, smallest warhead.
    CRU: {
        id: 'CRU', kind: 'cruise', model: 'cruise', launcher: 'KJ',
        name: 'KJ-3 JELAJAH', short: 'JELAJAH', role: 'JELAJAH',
        blurb: 'Rudal jelajah turbojet. Terbang rendah ikuti medan, belok miring, sangat presisi.',
        stats: { power: 2, acc: 5, speed: 1, prep: 3 },
        len: 7.6, r: 0.27, airLen: 6.0, boosterLen: 1.6,
        camY: 5.0, noseCam: 5.8,
        mass0: 1430, rvMass: 1150, boosterMass: 280, boosterProp: 140,
        boostBurn: 2.6, boostThrust: 34000,
        vCruise: 42,            // world m/s (shown as ≈ Mach 0.72; cruise is time-compressed)
        hudSpeed: 5.8,          // HUD speed factor (world m/s → displayed m/s)
        cruiseAgl: 14,          // terrain clearance (world metres; vertical scale is real)
        jetThrust: 3200,        // N, turbojet maximum
        wingS: 37, clAlpha: 5.0, clMax: 1.1, cd0: 0.028, kInd: 0.06, nMax: 5,
        bodyLift: 0.18,         // lift fraction with wings still folded
        bankMax: 1.05, bankRate: 2.2,
        warhead: { W: 260, scale: 0.75 },
        scatter: 0.2, erectDur: 4.0, maxSalvo: 4,
        plume: { inner: [0.14, 0.24, 3.2], outer: [0.8, 0.25, 8], solid: 1, flare: 0xffe8b8 },
        trail: { a: 0.6, size: 0.7, r: 0.92, g: 0.92, b: 0.93 },
        light: [1.0, 0.75, 0.45],
    },
    // Guided rocket artillery: an 8-tube launcher ripple-fires slim rockets out of inclined tubes.
    // One body (no separation), canard-steered, flat quasi-ballistic arc, small warheads.
    RKT: {
        id: 'RKT', kind: 'ballistic', model: 'rocket', launcher: 'RA',
        name: 'RA-300 ROKET', short: 'ROKET', role: 'ARTILERI',
        blurb: 'Roket artileri berpemandu. Salvo cepat 8 tabung, hulu ledak kecil.',
        stats: { power: 1, acc: 3, speed: 4, prep: 5 },
        len: 5.0, r: 0.16, rvY: 0, rvLen: 5.0, boosterLen: 5.0,
        camY: 4.3, noseCam: 4.8,
        unitary: true,
        mass0: 800, prop: 380, rvMass: 420, twr: 26, vacGain: 1.06, burnMax: 3.2,
        kFull: 0.00005, kRV: 0.00005, kNormal: 0.00030, mRef: 420,
        vertT: 0, turnRate: [0.6, 1.0], theta: [58, 52, 47],
        termN: 3.5, termAcc: 30,
        warhead: { W: 90, scale: 0.5 },
        scatter: 0.9, erectDur: 3.0, maxSalvo: 8,
        plume: { inner: [0.08, 0.16, 2.6], outer: [0.55, 0.16, 7], solid: 1, flare: 0xfff0c8 },
        trail: { a: 0.6, size: 0.55, r: 0.92, g: 0.92, b: 0.93 },
        light: [1.0, 0.8, 0.5],
    },
    // Nuclear-armed ballistic missile (fictional). The re-entry vehicle is fuzed for an airburst at
    // the height that maximises the 5 psi ground range (≈ 230 m·W^(1/3)); the guidance aims at that
    // burst point above the target. Yield is chosen in the weapon panel.
    NUK: {
        id: 'NUK', kind: 'ballistic', model: 'solid', launcher: 'TEL',
        name: 'NK-1 NUKLIR', short: 'NUKLIR', role: 'STRATEGIS',
        blurb: 'Hulu ledak nuklir ledakan udara. Bola api, gelombang kejut, panas termal, awan jamur.',
        stats: { power: 5, acc: 3, speed: 4, prep: 1 },
        len: 9.6, r: 0.42, rvY: 6.3, rvLen: 3.3, boosterLen: 6.2,
        camY: 7.0, noseCam: 3.6,
        mass0: 5200, prop: 3050, rvMass: 480, twr: 21, vacGain: 1.08, burnMax: 6.6,
        kFull: 0.0001, kRV: 0.000065, kNormal: 0.00040, mRef: 2200,
        vertT: 1.1, turnRate: [0.45, 0.85], theta: [72, 66, 60],
        termN: 3.5, termAcc: 25,
        nuclear: { yields: [0.5, 2, 10], def: 2 },
        warhead: { W: 0, scale: 1 },
        scatter: 0, erectDur: 7.5, maxSalvo: 1,
        plume: { inner: [0.26, 0.5, 6.5], outer: [1.6, 0.45, 19], solid: 1, flare: 0xfff0c8 },
        trail: { a: 0.72, size: 1.3, r: 0.93, g: 0.93, b: 0.94 },
        light: [1.0, 0.82, 0.55],
        skin: { base: '#d6d3c8', fwd: '#2c2d2a', label: 'NK-1  ◆  SPEC-A', band: '#b8262b' },
    },
    // Earth penetrator: steep, fast terminal dive; the hardened case buries itself (penetration
    // depth from Young's equation) and a delay fuze fires it underground: ground shock, heave
    // and an eruption of soil instead of an air fireball. For bunkers and hardened sites.
    PEN: {
        id: 'PEN', kind: 'ballistic', model: 'solid', launcher: 'TEL',
        name: 'PB-9 PENEMBUS', short: 'PENEMBUS', role: 'BUNKER',
        blurb: 'Hulu ledak penembus: menukik tegak, masuk ke tanah, lalu meledak di bawah permukaan.',
        stats: { power: 4, acc: 4, speed: 5, prep: 3 },
        len: 9.6, r: 0.42, rvY: 6.3, rvLen: 3.3, boosterLen: 6.2,
        camY: 7.0, noseCam: 3.6,
        mass0: 5200, prop: 3050, rvMass: 560, twr: 21, vacGain: 1.08, burnMax: 6.6,
        kFull: 0.0001, kRV: 0.00005, kNormal: 0.00040, mRef: 2200,
        vertT: 1.1, turnRate: [0.45, 0.85], theta: [80, 77, 74],
        termN: 4.5, termAcc: 45,
        penetrator: { mass: 900, dia: 0.34, S: 2.2, N: 1.1, delay: 0.035 },
        warhead: { W: 240, scale: 0.85 },
        scatter: 0.4, erectDur: 4.2,
        plume: { inner: [0.26, 0.5, 6.5], outer: [1.6, 0.45, 19], solid: 1, flare: 0xfff0c8 },
        trail: { a: 0.72, size: 1.3, r: 0.93, g: 0.93, b: 0.94 },
        light: [1.0, 0.82, 0.55],
        skin: { base: '#4b4f50', fwd: '#33373a', label: 'PB-9  ▼  HRD', band: '#9aa0a2' },
    },
    // Thermobaric rocket from the 8-tube launcher: a small burster spreads a fuel aerosol a few
    // metres above the ground, the cloud then ignites as a whole: a huge, long fireball and a
    // long-duration pressure pulse, followed by the inrush of air (negative phase).
    TBX: {
        id: 'TBX', kind: 'ballistic', model: 'rocket', launcher: 'RA',
        name: 'TB-5 TERMOBARIK', short: 'TERMOBARIK', role: 'AREA',
        blurb: 'Roket termobarik: awan bahan bakar disebar lalu disulut. Bola api raksasa, tekanan panjang.',
        stats: { power: 3, acc: 3, speed: 3, prep: 4 },
        len: 5.6, r: 0.2, rvY: 0, rvLen: 5.6, boosterLen: 5.6,
        camY: 4.8, noseCam: 5.3,
        unitary: true,
        mass0: 980, prop: 400, rvMass: 560, twr: 24, vacGain: 1.06, burnMax: 3.4,
        kFull: 0.00006, kRV: 0.00006, kNormal: 0.00030, mRef: 560,
        vertT: 0, turnRate: [0.6, 1.0], theta: [60, 54, 49],
        termN: 3.5, termAcc: 28,
        thermobaric: { burst: 7, fuel: 110, delay: 0.16 },
        warhead: { W: 110, scale: 0.7 },
        scatter: 1.0, erectDur: 3.0, maxSalvo: 8,
        plume: { inner: [0.1, 0.18, 2.8], outer: [0.6, 0.18, 7.5], solid: 1, flare: 0xfff0c8 },
        trail: { a: 0.6, size: 0.6, r: 0.92, g: 0.92, b: 0.93 },
        light: [1.0, 0.8, 0.5],
        skin: { base: '#3f4a3a', band: '#e0702a', band2: '#2a2a26', label: 'TB-5 ◈ TBX' },
    },
};

// ---------------------------------------------------------------------------
// Historical-style and future types. All names and designs are original; each one only borrows
// the feel of its era. Flight numbers are derived from the base rounds above and tuned for play.
// ---------------------------------------------------------------------------
const R0 = MISSILE_TYPES.RKT, L0 = MISSILE_TYPES.LIQ, S0 = MISSILE_TYPES.SOL, C0 = MISSILE_TYPES.CRU;
const rocket = (o) => ({ ...R0, kind: 'ballistic', model: 'rocket', unitary: true, rvY: 0, ...o, rvLen: o.len, boosterLen: o.len, camY: o.len * 0.85, noseCam: o.len * 0.95 });
const cruise = (o) => ({ ...C0, kind: 'cruise', model: 'cruise', ...o });
const dimPlume = { inner: [0.05, 0.1, 1.4], outer: [0.3, 0.1, 3.5], solid: 1, flare: 0xffc070 };
const powderTrail = { a: 0.75, size: 0.9, r: 0.82, g: 0.8, b: 0.76 };

Object.assign(MISSILE_TYPES, {
    // ---- KUNO
    ARW: rocket({ id: 'ARW', era: 'KUNO', launcher: 'HIVE', name: 'PA-1 PANAH API', short: 'PANAH API', role: 'SALVO KUNO',
        blurb: 'Puluhan panah roket bubuk mesiu dari gerobak sarang lebah. Kecil dan tidak akurat, tapi banyak.',
        stats: { power: 1, acc: 1, speed: 1, prep: 4 }, len: 1.6, r: 0.05,
        warhead: { W: 6, scale: 0.2 }, scatter: 3.5, termAcc: 0, termN: 0, maxSalvo: 30, theta: [42, 40, 38],
        plume: dimPlume, trail: powderTrail, light: [1.0, 0.6, 0.3],
        skin: { base: '#7a5a34', band: '#2a2018', label: '火', fin: [0.12, 0.3] } }),
    CGR: rocket({ id: 'CGR', era: 'KUNO', launcher: 'FRAME', name: 'TB-2 ROKET TABUNG BESI', short: 'TABUNG BESI', role: 'ROKET KUNO',
        blurb: 'Tabung besi berisi mesiu dengan tongkat pemandu panjang. Lintasan liar, sering meleset jauh.',
        stats: { power: 2, acc: 1, speed: 2, prep: 3 }, len: 2.0, r: 0.1,
        warhead: { W: 25, scale: 0.35 }, scatter: 2.8, termAcc: 0, termN: 0, maxSalvo: 6, theta: [45, 42, 40],
        plume: dimPlume, trail: { ...powderTrail, size: 1.2 }, light: [1.0, 0.6, 0.3],
        skin: { base: '#3a3632', band: '#6b5a40', label: 'BESI', fins: 0, stick: 3.2 } }),
    HAL: rocket({ id: 'HAL', era: 'KUNO', launcher: 'TRIPOD', name: 'TR-3 ROKET TRIPOD', short: 'TRIPOD', role: 'ROKET KUNO',
        blurb: 'Roket berputar dari tripod besi: berasap tebal, mendesis, kepala ledak bulat.',
        stats: { power: 2, acc: 2, speed: 2, prep: 3 }, len: 1.8, r: 0.13,
        warhead: { W: 30, scale: 0.38 }, scatter: 2.6, termAcc: 0, termN: 0, maxSalvo: 3, theta: [46, 44, 42],
        plume: dimPlume, trail: { ...powderTrail, a: 0.9, size: 1.5 }, light: [1.0, 0.6, 0.3],
        skin: { base: '#55524c', band: '#a38a52', label: 'TR-3', fins: 0 } }),
    // ---- PD I
    LPR: rocket({ id: 'LPR', era: 'PD I', launcher: 'POLE', name: 'AB-14 ROKET ANTIBALON', short: 'ANTIBALON', role: 'ROKET PD I',
        blurb: 'Roket kecil dari rak di antara tiang, ditembakkan curam ke langit lalu jatuh ke sasaran.',
        stats: { power: 1, acc: 2, speed: 2, prep: 4 }, len: 1.4, r: 0.07,
        warhead: { W: 12, scale: 0.26 }, scatter: 2.4, termAcc: 0, termN: 0, maxSalvo: 8, twr: 32, theta: [62, 58, 55],
        plume: dimPlume, trail: powderTrail, light: [1.0, 0.65, 0.35],
        skin: { base: '#6a6d5a', band: '#c8c0a0', label: 'AB-14', fin: [0.1, 0.25], stick: 1.6 } }),
    MRT: rocket({ id: 'MRT', era: 'PD I', launcher: 'MORTAR', name: 'MP-17 MORTIR PARIT', short: 'MORTIR', role: 'LENGKUNG TINGGI',
        blurb: 'Proyektil gemuk dari mortir di lubang parit. Terbang tinggi dan lambat, jatuh nyaris tegak.',
        stats: { power: 3, acc: 2, speed: 1, prep: 3 }, len: 1.3, r: 0.24,
        warhead: { W: 70, scale: 0.55 }, scatter: 1.2, termAcc: 0, termN: 0, maxSalvo: 1, twr: 34, theta: [76, 74, 72],
        plume: { ...dimPlume, inner: [0.01, 0.01, 0.1], outer: [0.01, 0.01, 0.1] }, trail: { a: 0.08, size: 0.5, r: 0.7, g: 0.7, b: 0.7 }, light: [0.4, 0.3, 0.2],
        skin: { base: '#2f3329', band: '#8a1c1c', label: 'MP-17', fin: [0.18, 0.3] } }),
    // ---- PD II
    V2L: { ...L0, id: 'V2L', era: 'PD II', launcher: 'ERECT', name: 'A-4 ROKET CAIR PERTAMA', short: 'CAIR PERTAMA', role: 'BALISTIK AWAL',
        blurb: 'Rudal cair raksasa bersirip dari meja tembak bundar. Persiapan lama, ledakan besar, tidak akurat.',
        stats: { power: 5, acc: 1, speed: 4, prep: 1 }, warhead: { W: 520, scale: 1.05 }, scatter: 2.4, termAcc: 0, termN: 0, maxSalvo: 1, erectDur: 8 },
    PJB: cruise({ id: 'PJB', era: 'PD II', launcher: 'RAMP', name: 'FZ-1 BOM TERBANG', short: 'BOM TERBANG', role: 'PULSEJET',
        blurb: 'Bom terbang pulsejet dari landasan ketapel. Lambat dan berdengung; saat mesin mati, ia menukik.',
        stats: { power: 4, acc: 2, speed: 1, prep: 3 }, pulsejet: true, vCruise: 30, cruiseAgl: 45,
        warhead: { W: 380, scale: 0.9 }, scatter: 1.4, maxSalvo: 1, tint: '#7d8160', wingScale: 1.3 }),
    KAT: rocket({ id: 'KAT', era: 'PD II', launcher: 'RAIL', name: 'RS-16 SALVO REL', short: 'SALVO REL', role: 'SALVO PD II',
        blurb: 'Enam belas roket dari rel-rel di atas truk kargo, ditembakkan beruntun dalam beberapa detik.',
        stats: { power: 2, acc: 2, speed: 3, prep: 4 }, len: 1.9, r: 0.08,
        warhead: { W: 30, scale: 0.38 }, scatter: 2.0, termAcc: 0, termN: 0, maxSalvo: 16, theta: [48, 45, 43],
        plume: dimPlume, trail: { ...powderTrail, a: 0.6 }, light: [1.0, 0.7, 0.4],
        skin: { base: '#4a5038', band: '#2b2b25', label: 'RS-16', fin: [0.14, 0.3] } }),
    NBW: rocket({ id: 'NBW', era: 'PD II', launcher: 'SIX', name: 'RW-6 MORTIR ROKET', short: 'ROKET 6 LARAS', role: 'SALVO PD II',
        blurb: 'Enam laras melingkar di kereta beroda dua. Raungannya khas, salvo cepat jarak dekat.',
        stats: { power: 3, acc: 2, speed: 2, prep: 4 }, len: 1.3, r: 0.15,
        warhead: { W: 45, scale: 0.45 }, scatter: 1.8, termAcc: 0, termN: 0, maxSalvo: 6, theta: [46, 44, 42],
        plume: dimPlume, trail: { ...powderTrail, a: 0.85, size: 1.3 }, light: [1.0, 0.7, 0.4],
        skin: { base: '#5d5a46', band: '#b8a24a', label: 'RW-6', fins: 0 } }),
    // ---- PERANG DINGIN
    TAC: { ...S0, id: 'TAC', era: 'P. DINGIN', launcher: 'TRACK', name: 'R-8 RUDAL TAKTIS', short: 'TAKTIS AWAL', role: 'BALISTIK',
        blurb: 'Rudal taktis generasi awal dari kendaraan rantai. Lintasan sederhana, presisi sedang.',
        stats: { power: 4, acc: 2, speed: 4, prep: 2 }, warhead: { W: 420, scale: 0.95 }, scatter: 1.5, termAcc: 8, maxSalvo: 1, erectDur: 6,
        skin: { base: '#5a6148', fwd: '#454b36', label: 'R-8  ★  1-1', band: '#c8c8b0' } },
    GCM: cruise({ id: 'GCM', era: 'P. DINGIN', launcher: 'TRAILER', name: 'SK-5 JELAJAH BESAR', short: 'JELAJAH BESAR', role: 'JELAJAH',
        blurb: 'Rudal jelajah besar dari rel trailer panjang. Lebih lambat dari KJ-3, hulu ledak jauh lebih besar.',
        stats: { power: 4, acc: 3, speed: 1, prep: 2 }, len: 9.4, r: 0.4, airLen: 7.6, boosterLen: 1.8, vCruise: 36, cruiseAgl: 22,
        warhead: { W: 480, scale: 1.0 }, scatter: 0.5, maxSalvo: 1, tint: '#9aa08e', wingScale: 0.85 }),
    // ---- MODERN
    PRC: rocket({ id: 'PRC', era: 'MODERN', launcher: 'PODS', name: 'GR-12 ROKET PRESISI', short: 'ROKET PRESISI', role: 'ARTILERI',
        blurb: 'Roket artileri yang mengoreksi arah di udara. Dua pod kotak berisi 12 roket, sangat akurat.',
        stats: { power: 2, acc: 5, speed: 4, prep: 4 }, len: 3.9, r: 0.12,
        warhead: { W: 90, scale: 0.5 }, scatter: 0.15, termAcc: 48, termN: 4.5, maxSalvo: 12,
        skin: { base: '#5e624c', band: '#d8d0a0', label: 'GR-12 ◆' } }),
    CTR: cruise({ id: 'CTR', era: 'MODERN', launcher: 'BOX', name: 'PK-4 RUDAL KONTAINER', short: 'KONTAINER', role: 'JELAJAH',
        blurb: 'Peti kemas biasa yang atapnya terbuka lalu menembakkan 4 rudal jelajah.',
        stats: { power: 2, acc: 5, speed: 1, prep: 3 }, warhead: { W: 260, scale: 0.75 }, scatter: 0.2, maxSalvo: 4, tint: '#8a8c84' }),
    LMU: cruise({ id: 'LMU', era: 'MODERN', launcher: 'LIGHT12', name: 'DR-12 AMUNISI MELAYANG', short: 'MELAYANG', role: 'DRONE',
        blurb: 'Dua belas amunisi kecil bersayap dari truk ringan. Terbang pelan dan rendah, lalu menukik tepat.',
        stats: { power: 1, acc: 5, speed: 1, prep: 5 }, len: 2.6, r: 0.11, airLen: 2.1, boosterLen: 0.5, vCruise: 30, cruiseAgl: 40,
        warhead: { W: 30, scale: 0.35 }, scatter: 0.3, maxSalvo: 12, wingScale: 1.5, tint: '#6f735f' }),
    LTM: rocket({ id: 'LTM', era: 'MODERN', launcher: 'LIGHT2', name: 'LR-2 RUDAL RINGAN', short: 'RUDAL RINGAN', role: 'CEPAT',
        blurb: 'Rudal ringan dari truk 4×4 dengan dua tabung. Sangat cepat siap dan lincah.',
        stats: { power: 2, acc: 4, speed: 5, prep: 5 }, len: 3.4, r: 0.15, twr: 34,
        warhead: { W: 70, scale: 0.48 }, scatter: 0.3, termAcc: 40, maxSalvo: 2,
        skin: { base: '#7d806e', band: '#2a2a26', label: 'LR-2' } }),
    // ---- MASA DEPAN
    RGN: rocket({ id: 'RGN', era: 'MASA DEPAN', launcher: 'RAILGUN', name: 'EM-1 RAILGUN', short: 'RAILGUN', role: 'KINETIK',
        blurb: 'Proyektil logam ditembakkan secara elektromagnetik. Sangat cepat, tanpa asap, hanya kilatan biru.',
        stats: { power: 3, acc: 4, speed: 5, prep: 4 }, len: 0.9, r: 0.08, twr: 34, theta: [40, 36, 33],
        warhead: { W: 160, scale: 0.6 }, scatter: 0.2, termAcc: 30, maxSalvo: 4,
        plume: { inner: [0.01, 0.01, 0.1], outer: [0.01, 0.01, 0.1], solid: 0, flare: 0x88ccff }, trail: { a: 0.05, size: 0.3, r: 0.7, g: 0.85, b: 1 }, light: [0.4, 0.7, 1.0],
        skin: { base: '#9aa0a8', band: '#3a6aa8', label: 'EM', fins: 0, noCanard: true } }),
    SWM: rocket({ id: 'SWM', era: 'MASA DEPAN', launcher: 'SWARM', name: 'KW-20 PEMBAWA KAWANAN', short: 'KAWANAN', role: 'AREA LUAS',
        blurb: 'Roket pembawa yang membuka di udara dan menebar 20 drone kecil ke area yang luas.',
        stats: { power: 3, acc: 3, speed: 3, prep: 3 }, len: 4.6, r: 0.24, theta: [72, 70, 68], twr: 32,
        warhead: { W: 30, scale: 0.32 }, cluster: { count: 20, agl: 150, spread: 15, W: 30, scale: 0.32 }, scatter: 0.6, maxSalvo: 1,
        skin: { base: '#3c4048', band: '#6ad0ff', label: 'KW-20 ✱' } }),
});
for (const k of ['LIQ', 'SOL', 'CLU', 'PEN', 'HGV', 'NUK', 'CRU', 'RKT', 'TBX']) MISSILE_TYPES[k].era = 'UTAMA';

export const ERAS = ['UTAMA', 'KUNO', 'PD I', 'PD II', 'P. DINGIN', 'MODERN', 'MASA DEPAN'];

export const TYPE_ORDER = ['LIQ', 'SOL', 'CLU', 'PEN', 'HGV', 'NUK', 'CRU', 'RKT', 'TBX', 'ARW', 'CGR', 'HAL', 'LPR', 'MRT', 'V2L', 'PJB', 'KAT', 'NBW', 'TAC', 'GCM', 'PRC', 'CTR', 'LMU', 'LTM', 'RGN', 'SWM'];
export const DEFAULT_TYPE = 'LIQ';
export function missileType(id) { return MISSILE_TYPES[id] || MISSILE_TYPES[DEFAULT_TYPE]; }

export const LAUNCHERS = {
    TEL: { id: 'TEL', name: 'TEL 8×8', desc: 'Truk penegak-peluncur' },
    KJ: { id: 'KJ', name: 'PELUNCUR TABUNG', desc: '4 tabung miring, rudal jelajah' },
    RA: { id: 'RA', name: 'PELUNCUR ROKET', desc: '8 tabung, salvo cepat (roket / termobarik)' },
    HIVE: { id: 'HIVE', name: 'GEROBAK SARANG LEBAH' }, FRAME: { id: 'FRAME', name: 'RANGKA KAYU' }, TRIPOD: { id: 'TRIPOD', name: 'TRIPOD BESI' },
    POLE: { id: 'POLE', name: 'GEROBAK RAK TIANG' }, MORTAR: { id: 'MORTAR', name: 'LUBANG MORTIR' },
    ERECT: { id: 'ERECT', name: 'TRAILER PENEGAK' }, RAMP: { id: 'RAMP', name: 'LANDASAN KETAPEL' }, RAIL: { id: 'RAIL', name: 'TRUK REL' }, SIX: { id: 'SIX', name: 'KERETA 6 LARAS' },
    TRACK: { id: 'TRACK', name: 'KENDARAAN RANTAI' }, TRAILER: { id: 'TRAILER', name: 'TRAILER REL' },
    PODS: { id: 'PODS', name: 'RANTAI DUA POD' }, BOX: { id: 'BOX', name: 'TRUK PETI KEMAS' }, LIGHT12: { id: 'LIGHT12', name: '4×4 12 TABUNG' }, LIGHT2: { id: 'LIGHT2', name: '4×4 DUA TABUNG' },
    RAILGUN: { id: 'RAILGUN', name: 'TRUK RAILGUN' }, SWARM: { id: 'SWARM', name: 'TRUK PETI LIPAT' },
};
