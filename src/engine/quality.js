// Device-aware quality presets + adaptive resolution.

export const isTouch = (('ontouchstart' in window) || navigator.maxTouchPoints > 0)
    && window.matchMedia('(pointer: coarse)').matches;
export const isMobile = isTouch || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);

const PRESETS = {
    low: {
        name: 'low', dprMax: 1.0, dprMin: 0.6, terrainSeg: 160, shadows: false, shadowSize: 512,
        bloom: true, bloomScale: 0.35, smokeMax: 2600, fireMax: 1600, debrisMax: 120,
        starTex: 'stars_milky_way_2k.jpg', lights: 4, antialias: false,
    },
    medium: {
        name: 'medium', dprMax: 1.5, dprMin: 0.75, terrainSeg: 224, shadows: true, shadowSize: 1024,
        bloom: true, bloomScale: 0.5, smokeMax: 5000, fireMax: 3000, debrisMax: 220,
        starTex: 'stars_milky_way_4k.jpg', lights: 6, antialias: false,
    },
    high: {
        name: 'high', dprMax: 2.0, dprMin: 1.0, terrainSeg: 300, shadows: true, shadowSize: 2048,
        bloom: true, bloomScale: 0.5, smokeMax: 9000, fireMax: 5000, debrisMax: 360,
        starTex: 'stars_milky_way_4k.jpg', lights: 8, antialias: true,
    },
};

function pickPreset() {
    const saved = localStorage.getItem('balistik.quality');
    if (saved && PRESETS[saved]) return saved;
    const cores = navigator.hardwareConcurrency || 4;
    const mem = navigator.deviceMemory || 4;
    if (isMobile) return (cores >= 8 && mem >= 6) ? 'medium' : 'low';
    return (cores >= 8) ? 'high' : 'medium';
}

export const Q = { ...PRESETS[pickPreset()] };

export function setQuality(name) {
    localStorage.setItem('balistik.quality', name);
    location.reload();
}
export const QUALITY_NAMES = Object.keys(PRESETS);

// Adaptive DPR: watch the smoothed frame time and nudge the pixel ratio.
export class AdaptiveResolution {
    // Scales only the internal render resolution (the canvas keeps its size, so it is never
    // cleared mid-flight), with hysteresis so the image does not pop back and forth.
    constructor(renderer, onChange) {
        this.r = renderer; this.onChange = onChange;
        this.dpr = Math.min(window.devicePixelRatio || 1, Q.dprMax);
        this.avg = 16; this.cool = 3; this.slow = 0; this.fast = 0;
    }
    update(dtMs) {
        if (dtMs > 120) return; // tab switch / one-off hitch: not a performance signal
        this.avg += (dtMs - this.avg) * 0.04;
        this.cool -= dtMs / 1000;
        this.slow = this.avg > 26 ? this.slow + dtMs / 1000 : 0;
        this.fast = this.avg < 13 ? this.fast + dtMs / 1000 : 0;
        if (this.cool > 0) return;
        const maxDpr = Math.min(window.devicePixelRatio || 1, Q.dprMax);
        let next = this.dpr;
        if (this.slow > 1.2 && this.dpr > Q.dprMin) next = Math.max(Q.dprMin, this.dpr - 0.15);
        else if (this.fast > 5 && this.dpr < maxDpr) next = Math.min(maxDpr, this.dpr + 0.1);
        if (next !== this.dpr) { this.dpr = next; this.onChange(next); this.cool = 4; this.slow = this.fast = 0; }
    }
}
