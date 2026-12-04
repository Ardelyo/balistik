import * as THREE from 'three';

// Fixed pool of point lights. Lights are never added/removed at runtime
// (that would force shader recompiles); unused ones just have intensity 0.
// The pool also exposes the brightest lights to the particle shader so smoke
// is lit from inside by explosions and rocket exhaust.

export class LightPool {
    constructor(scene, count) {
        this.slots = [];
        for (let i = 0; i < count; i++) {
            const l = new THREE.PointLight(0xff8833, 0, 400, 2);
            l.castShadow = false;
            scene.add(l);
            this.slots.push({ l, life: 0, ml: 1, base: 0, mode: 'flash', owner: null, flicker: 0 });
        }
        this.particleLights = new Float32Array(6 * 4); // pos.xyz + range
        this.particleColors = new Float32Array(6 * 3);
    }

    // Short-lived light (explosion flash, fireball glow). mode: 'flash' fast decay, 'fire' slow + flicker
    flash(x, y, z, color, intensity, range, life, mode = 'flash') {
        let slot = this.slots.find(s => !s.owner && s.life <= 0);
        if (!slot) {
            slot = this.slots.filter(s => !s.owner).sort((a, b) => a.l.intensity - b.l.intensity)[0];
            if (!slot) return null;
        }
        slot.l.color.set(color);
        slot.l.position.set(x, y, z);
        slot.l.distance = range;
        slot.base = intensity; slot.l.intensity = intensity;
        slot.life = life; slot.ml = life; slot.mode = mode;
        return slot;
    }

    // Persistent light owned by an object (missile exhaust). Returns slot or null.
    acquire(owner) {
        const slot = this.slots.find(s => !s.owner && s.life <= 0);
        if (!slot) return null;
        slot.owner = owner; slot.life = 0;
        return slot;
    }
    release(slot) { if (slot) { slot.owner = null; slot.l.intensity = 0; slot.life = 0; } }
    // Hand an owned light back to the pool but let it die away smoothly (engine tail-off)
    fade(slot, life = 0.8) {
        if (!slot) return;
        slot.owner = null; slot.base = slot.l.intensity; slot.life = slot.ml = life; slot.mode = 'flash';
    }

    update(dt) {
        for (const s of this.slots) {
            if (s.owner) continue;
            if (s.life <= 0) { s.l.intensity = 0; continue; }
            s.life -= dt;
            const t = Math.max(0, s.life / s.ml);
            if (s.mode === 'flash') s.l.intensity = s.base * t * t * t;
            else s.l.intensity = s.base * t * (0.8 + 0.2 * Math.sin(performance.now() * 0.03 + s.ml * 10) * Math.random());
        }
        // export brightest 6 for particles
        const live = this.slots.filter(s => s.l.intensity > 0).sort((a, b) => b.l.intensity - a.l.intensity);
        for (let i = 0; i < 6; i++) {
            const s = live[i];
            if (s) {
                this.particleLights[i * 4] = s.l.position.x; this.particleLights[i * 4 + 1] = s.l.position.y;
                this.particleLights[i * 4 + 2] = s.l.position.z; this.particleLights[i * 4 + 3] = s.l.distance;
                // soft-saturate so huge flash lights do not turn every smoke puff white
                const k = 2.6 * (1 - Math.exp(-s.l.intensity / 9000));
                this.particleColors[i * 3] = s.l.color.r * k; this.particleColors[i * 3 + 1] = s.l.color.g * k; this.particleColors[i * 3 + 2] = s.l.color.b * k;
            } else {
                this.particleLights[i * 4 + 3] = 0;
                this.particleColors[i * 3] = this.particleColors[i * 3 + 1] = this.particleColors[i * 3 + 2] = 0;
            }
        }
    }
}
