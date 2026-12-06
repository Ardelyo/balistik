import * as THREE from 'three';
import { Q } from './quality.js';

const BASE = (import.meta.env.BASE_URL || '/') + 'assets/textures/';
export const TEX = {};

export function loadAssets(renderer, onProgress) {
    const mgr = new THREE.LoadingManager();
    const loader = new THREE.TextureLoader(mgr);
    const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const list = [
        ['stars', Q.starTex, true, false],
        ['moon', 'moon.jpg', true, false],
        ['groundDiff', 'dry_ground_rocks_diff_1k.jpg', true, true],
        ['groundNor', 'dry_ground_rocks_nor_gl_1k.jpg', false, true],
        ['groundRough', 'dry_ground_rocks_rough_1k.jpg', false, true],
        ['sandDiff', 'aerial_sand_diff_1k.jpg', true, true],
        ['sandNor', 'aerial_sand_nor_gl_1k.jpg', false, true],
        ['burnDiff', 'burned_ground_01_diff_1k.jpg', true, true],
        ['smoke', 'smoke_atlas.png', true, false],
        ['fire', 'fire_atlas.png', true, false],
        ['glow', 'glow.png', true, false],
        ['flare', 'flare.png', true, false],
        ['scorch', 'scorch.png', true, false],
        // Unity Labs VFX flipbooks (CC0); phones get the 1k explosion sheet
        ['vfxExplosion', Q.name === 'low' ? 'vfx_explosion_5x5_1k.webp' : 'vfx_explosion_5x5.webp', true, false],
        ['vfxFireball', 'vfx_fireball_8x8.webp', true, false],
    ];
    return new Promise((resolve) => {
        let done = 0;
        mgr.onLoad = () => resolve(TEX);
        mgr.onError = (url) => console.warn('asset failed', url);
        for (const [key, file, srgb, repeat] of list) {
            TEX[key] = loader.load(BASE + file, (t) => {
                done++; onProgress && onProgress(done / list.length, file);
            });
            if (srgb) TEX[key].colorSpace = THREE.SRGBColorSpace;
            if (repeat) { TEX[key].wrapS = TEX[key].wrapT = THREE.RepeatWrapping; TEX[key].anisotropy = aniso; }
        }
    });
}
