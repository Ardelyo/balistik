import * as THREE from 'three';
import { windAt } from './config.js';

// Instanced camera-facing billboards with a CPU simulation in typed arrays.
//  - SmokePool: alpha-blended, lit (sun with altitude-dependent visibility for the
//    twilight effect, hemisphere ambient, up to 6 point lights) + blackbody heat
//  - FirePool: additive, blackbody colour from temperature
// Particles are compacted every frame so the GPU draws only live instances.

const BLACKBODY = /* glsl */`
vec3 blackbody(float t){
    t = clamp(t, 0.0, 1.0);
    vec3 c = mix(vec3(0.25,0.015,0.0), vec3(1.0,0.22,0.02), smoothstep(0.0,0.35,t));
    c = mix(c, vec3(1.0,0.55,0.12), smoothstep(0.3,0.6,t));
    c = mix(c, vec3(1.0,0.86,0.55), smoothstep(0.55,0.85,t));
    c = mix(c, vec3(1.0,0.98,0.92), smoothstep(0.85,1.0,t));
    return c;
}`;

const VERT = /* glsl */`
attribute vec3 iPos; attribute vec4 iCol; attribute vec4 iMisc; // misc: size, rot, frame, heat
uniform vec3 sunDir; uniform vec3 sunCol; uniform vec3 skyCol; uniform vec3 gndCol;
uniform vec4 pl[6]; uniform vec3 plc[6]; uniform float lit; uniform float heatGain; uniform float atlas; uniform vec3 moonDir; uniform vec3 moonCol;
varying vec2 vUv; varying vec2 vUv2; varying float vMix; varying vec4 vCol; varying vec3 vEmit; varying float vFade;
#include <fog_pars_vertex>
${BLACKBODY}
void main(){
    float size = iMisc.x, rot = iMisc.y, frame = iMisc.z, heat = iMisc.w;
    vec4 mvPosition = viewMatrix * vec4(iPos, 1.0);
    float c = cos(rot), s = sin(rot);
    vec2 corner = position.xy;
    mvPosition.xy += vec2(c*corner.x - s*corner.y, s*corner.x + c*corner.y) * size;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
    // flipbooks pass a fractional frame: sample it and the next one and crossfade
    float f0 = floor(frame), f1 = min(f0 + 1.0, atlas * atlas - 1.0);
    vMix = frame - f0;
    float fx = mod(f0, atlas), fy = mod(floor(f0 / atlas), atlas);
    vUv = (uv + vec2(fx, atlas - 1.0 - fy)) / atlas;
    float gx = mod(f1, atlas), gy = mod(floor(f1 / atlas), atlas);
    vUv2 = (uv + vec2(gx, atlas - 1.0 - gy)) / atlas;
    vec3 col = iCol.rgb;
    if (lit > 0.5) {
        // sun visibility rises with altitude: high plumes stay sunlit after sunset
        float sunVis = smoothstep(-0.03, 0.05, sunDir.y + iPos.y * 0.00024);
        vec3 sun = sunCol * sunVis * mix(vec3(1.0,0.55,0.3), vec3(0.95,1.0,1.1), smoothstep(0.0, 0.25, sunDir.y + iPos.y * 0.0002));
        vec3 light = mix(gndCol, skyCol, 0.65) + sun * 0.85 + moonCol * (0.55 + 0.45 * clamp(moonDir.y * 2.0, 0.0, 1.0));
        for (int i = 0; i < 6; i++) {
            if (pl[i].w <= 0.0) continue;
            vec3 d = pl[i].xyz - iPos;
            float dist = length(d);
            float att = clamp(1.0 - dist / pl[i].w, 0.0, 1.0);
            light += plc[i] * att * att / (1.0 + dist * dist * 0.0006);
        }
        col *= light;
        vEmit = blackbody(heat) * heat * heat * heatGain;
    } else {
        vEmit = blackbody(heat) * (0.15 + heat * heat * heatGain) * iCol.rgb;
    }
    vCol = vec4(col, iCol.a);
    vFade = smoothstep(0.4, 5.0, -mvPosition.z);
}`;

const FRAG_SMOKE = /* glsl */`
#include <fog_pars_fragment>
uniform sampler2D map; varying vec2 vUv; varying vec4 vCol; varying vec3 vEmit; varying float vFade;
void main(){
    vec4 t = texture2D(map, vUv);
    float a = t.a * vCol.a * vFade;
    if (a < 0.004) discard;
    vec3 c = vCol.rgb * (0.55 + 0.45 * t.r) + vEmit * (0.6 + 0.8 * t.a);
    gl_FragColor = vec4(c, a);
    #include <fog_fragment>
}`;

const FRAG_FIRE = /* glsl */`
uniform sampler2D map; varying vec2 vUv; varying vec4 vCol; varying vec3 vEmit; varying float vFade;
void main(){
    vec4 t = texture2D(map, vUv);
    float a = t.a * vCol.a * vFade;
    if (a < 0.003) discard;
    gl_FragColor = vec4(vEmit * a, 1.0);
}`;

// Pre-rendered flipbook (Unity Labs VFX, CC0): the texture carries its own colour and alpha.
// 'flip' blends normally (explosion: fireball turning into black smoke), 'flipAdd' adds (fire).
const FRAG_FLIP = /* glsl */`
#include <fog_pars_fragment>
uniform sampler2D map; uniform float glow;
varying vec2 vUv; varying vec2 vUv2; varying float vMix; varying vec4 vCol; varying float vFade;
void main(){
    vec4 t = mix(texture2D(map, vUv), texture2D(map, vUv2), vMix);
    float a = t.a * vCol.a * vFade;
    if (a < 0.004) discard;
    float lum = dot(t.rgb, vec3(0.3, 0.5, 0.2));
    // the hot core glows past 1.0 so the bloom picks it up
    vec3 c = t.rgb * vCol.rgb * (1.0 + glow * lum * lum * lum);
    gl_FragColor = vec4(c, a);
    #include <fog_fragment>
}`;
const FRAG_FLIP_ADD = /* glsl */`
uniform sampler2D map; uniform float glow;
varying vec2 vUv; varying vec2 vUv2; varying float vMix; varying vec4 vCol; varying float vFade;
void main(){
    vec3 t = mix(texture2D(map, vUv).rgb, texture2D(map, vUv2).rgb, vMix);
    float a = vCol.a * vFade;
    gl_FragColor = vec4(t * vCol.rgb * a * (1.0 + glow * dot(t, vec3(0.3, 0.5, 0.2))), 1.0);
}`;

export class ParticlePool {
    // flip: { frames, fps } animates the atlas over the particle's life (fps 0) or loops it (fps > 0)
    constructor(scene, max, texture, kind, atlas = 4, flip = null) {
        this.flip = flip;
        this.max = max; this.kind = kind; this.n = 0;
        const F = (k) => new Float32Array(max * k);
        this.pos = F(3); this.vel = F(3);
        this.age = F(1); this.life = F(1);
        this.size0 = F(1); this.size1 = F(1); this.grow = F(1);
        this.rot = F(1); this.rotV = F(1);
        this.drag = F(1); this.buoy = F(1); this.windK = F(1); this.grav = F(1);
        this.col = F(3); this.alpha = F(1); this.fadeIn = F(1);
        this.heat = F(1); this.cool = F(1); this.frame = F(1);

        const quad = new THREE.PlaneGeometry(1, 1);
        const g = new THREE.InstancedBufferGeometry();
        g.index = quad.index;
        g.setAttribute('position', quad.attributes.position);
        g.setAttribute('uv', quad.attributes.uv);
        this.aPos = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
        this.aCol = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
        this.aMisc = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
        g.setAttribute('iPos', this.aPos); g.setAttribute('iCol', this.aCol); g.setAttribute('iMisc', this.aMisc);
        g.instanceCount = 0;
        this.geo = g;

        const smoke = kind === 'smoke' || kind === 'flip';
        const frag = kind === 'flip' ? FRAG_FLIP : kind === 'flipAdd' ? FRAG_FLIP_ADD : smoke ? FRAG_SMOKE : FRAG_FIRE;
        this.uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
            map: { value: texture },
            sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunCol: { value: new THREE.Color(1, 1, 1) },
            skyCol: { value: new THREE.Color(0.3, 0.35, 0.4) }, gndCol: { value: new THREE.Color(0.2, 0.17, 0.12) },
            pl: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) },
            plc: { value: Array.from({ length: 6 }, () => new THREE.Color(0, 0, 0)) },
            lit: { value: smoke ? 1 : 0 }, heatGain: { value: smoke ? 2.2 : 3.2 }, atlas: { value: atlas },
            moonDir: { value: new THREE.Vector3(0, 1, 0) }, moonCol: { value: new THREE.Color(0, 0, 0) },
            glow: { value: kind === 'flip' ? 3.0 : 1.5 },
        }]);
        this.uniforms.map.value = texture;
        this.material = new THREE.ShaderMaterial({
            uniforms: this.uniforms, vertexShader: VERT, fragmentShader: frag,
            transparent: true, depthWrite: false, fog: smoke,
            blending: smoke ? THREE.NormalBlending : THREE.AdditiveBlending,
        });
        this.mesh = new THREE.Mesh(g, this.material);
        this.mesh.frustumCulled = false;
        this.mesh.renderOrder = smoke ? 5 : 6;
        scene.add(this.mesh);
        this._w = { x: 0, y: 0, z: 0 };
        this._order = new Uint32Array(max); this._depth = new Float32Array(max);
        this.frameNo = 0;
    }

    // o: {x,y,z, vx,vy,vz, life, size, size1, r,g,b, a, drag, buoy, wind, grav, heat, cool, rotV, fadeIn}
    emit(o) {
        let i = this.n;
        if (i >= this.max) i = Math.floor(Math.random() * this.max); // overwrite random old one
        else this.n++;
        const i3 = i * 3;
        this.pos[i3] = o.x; this.pos[i3 + 1] = o.y; this.pos[i3 + 2] = o.z;
        this.vel[i3] = o.vx || 0; this.vel[i3 + 1] = o.vy || 0; this.vel[i3 + 2] = o.vz || 0;
        this.age[i] = 0; this.life[i] = o.life || 1;
        this.size0[i] = o.size || 1; this.size1[i] = o.size1 !== undefined ? o.size1 : (o.size || 1) * 3;
        this.grow[i] = o.grow || 1.0;
        this.rot[i] = Math.random() * 6.283; this.rotV[i] = o.rotV !== undefined ? o.rotV : (Math.random() - 0.5) * 0.6;
        this.drag[i] = o.drag !== undefined ? o.drag : 0.8;
        this.buoy[i] = o.buoy || 0; this.windK[i] = o.wind !== undefined ? o.wind : 0.6;
        this.grav[i] = o.grav || 0;
        this.col[i3] = o.r !== undefined ? o.r : 0.6; this.col[i3 + 1] = o.g !== undefined ? o.g : 0.6; this.col[i3 + 2] = o.b !== undefined ? o.b : 0.6;
        this.alpha[i] = o.a !== undefined ? o.a : 0.8;
        this.fadeIn[i] = o.fadeIn !== undefined ? o.fadeIn : 0.08;
        this.heat[i] = o.heat || 0; this.cool[i] = o.cool !== undefined ? o.cool : 2.0;
        this.frame[i] = this.flip ? Math.random() * this.flip.frames : Math.floor(Math.random() * 16);
        return i;
    }

    _kill(i) {
        const j = --this.n;
        if (i === j) return;
        const i3 = i * 3, j3 = j * 3;
        for (let k = 0; k < 3; k++) { this.pos[i3 + k] = this.pos[j3 + k]; this.vel[i3 + k] = this.vel[j3 + k]; this.col[i3 + k] = this.col[j3 + k]; }
        this.age[i] = this.age[j]; this.life[i] = this.life[j]; this.size0[i] = this.size0[j]; this.size1[i] = this.size1[j];
        this.grow[i] = this.grow[j]; this.rot[i] = this.rot[j]; this.rotV[i] = this.rotV[j]; this.drag[i] = this.drag[j];
        this.buoy[i] = this.buoy[j]; this.windK[i] = this.windK[j]; this.grav[i] = this.grav[j]; this.alpha[i] = this.alpha[j];
        this.fadeIn[i] = this.fadeIn[j]; this.heat[i] = this.heat[j]; this.cool[i] = this.cool[j]; this.frame[i] = this.frame[j];
    }

    update(dt, t, camera, env, lights) {
        const P = this.pos, V = this.vel, w = this._w;
        for (let i = this.n - 1; i >= 0; i--) {
            this.age[i] += dt;
            if (this.age[i] >= this.life[i]) { this._kill(i); continue; }
            const i3 = i * 3;
            windAt(P[i3 + 1], t, w, P[i3], P[i3 + 2]);
            const dr = Math.exp(-this.drag[i] * dt);
            const wk = 1 - Math.exp(-this.windK[i] * dt);
            V[i3] = V[i3] * dr + (w.x - V[i3]) * wk;
            V[i3 + 2] = V[i3 + 2] * dr + (w.z - V[i3 + 2]) * wk;
            V[i3 + 1] = V[i3 + 1] * dr + (this.buoy[i] * (this.heat[i] + 0.15) - this.grav[i]) * dt + (w.y - V[i3 + 1]) * wk * 0.6;
            P[i3] += V[i3] * dt; P[i3 + 1] += V[i3 + 1] * dt; P[i3 + 2] += V[i3 + 2] * dt;
            this.rot[i] += this.rotV[i] * dt;
            this.heat[i] *= Math.exp(-this.cool[i] * dt);
        }
        // camera-depth sort for alpha smoke
        const n = this.n, order = this._order;
        for (let i = 0; i < n; i++) order[i] = i;
        if ((this.kind === 'smoke' || this.kind === 'flip') && (n < 3500 || (this.frameNo++ & 3) === 0)) {
            const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z, D = this._depth;
            for (let i = 0; i < n; i++) { const dx = P[i * 3] - cx, dy = P[i * 3 + 1] - cy, dz = P[i * 3 + 2] - cz; D[i] = dx * dx + dy * dy + dz * dz; }
            const sub = order.subarray(0, n);
            sub.sort((a, b) => D[b] - D[a]);
            this._sorted = true;
        }
        const ap = this.aPos.array, ac = this.aCol.array, am = this.aMisc.array;
        for (let k = 0; k < n; k++) {
            const i = order[k], i3 = i * 3;
            const u = this.age[i] / this.life[i];
            const g = 1 - Math.pow(1 - u, 2.2 * this.grow[i]);
            const size = this.size0[i] + (this.size1[i] - this.size0[i]) * g;
            const fin = Math.min(1, this.age[i] / this.fadeIn[i]);
            const fout = 1 - u * u;
            ap[k * 3] = P[i3]; ap[k * 3 + 1] = P[i3 + 1]; ap[k * 3 + 2] = P[i3 + 2];
            ac[k * 4] = this.col[i3]; ac[k * 4 + 1] = this.col[i3 + 1]; ac[k * 4 + 2] = this.col[i3 + 2];
            ac[k * 4 + 3] = this.alpha[i] * fin * fout;
            let fr = this.frame[i];
            if (this.flip) {
                const F = this.flip.frames;
                fr = this.flip.fps > 0 ? (fr + this.age[i] * this.flip.fps) % (F - 1) : Math.min(F - 1.001, u * (F - 1));
            }
            am[k * 4] = size; am[k * 4 + 1] = this.rot[i]; am[k * 4 + 2] = fr; am[k * 4 + 3] = this.heat[i];
        }
        this.geo.instanceCount = n;
        this.aPos.addUpdateRange(0, n * 3); this.aPos.needsUpdate = true;
        this.aCol.addUpdateRange(0, n * 4); this.aCol.needsUpdate = true;
        this.aMisc.addUpdateRange(0, n * 4); this.aMisc.needsUpdate = true;

        if (env) {
            const U = this.uniforms;
            U.sunDir.value.copy(env.sunDir);
            U.sunCol.value.setRGB(1, 0.95, 0.88).multiplyScalar(env.sunStrength);
            U.skyCol.value.copy(env.skyCol); U.gndCol.value.copy(env.gndCol);
            if (env.moonDir) { U.moonDir.value.copy(env.moonDir); U.moonCol.value.copy(env.moonCol); }
        }
        if (lights) {
            for (let i = 0; i < 6; i++) {
                this.uniforms.pl.value[i].set(lights.particleLights[i * 4], lights.particleLights[i * 4 + 1], lights.particleLights[i * 4 + 2], lights.particleLights[i * 4 + 3]);
                this.uniforms.plc.value[i].setRGB(lights.particleColors[i * 3], lights.particleColors[i * 3 + 1], lights.particleColors[i * 3 + 2]);
            }
        }
    }
}

export const FX = { smoke: null, fire: null, spark: null, cloud: null, blast: null, flame: null };

export function initParticles(scene, quality, TEX) {
    FX.smoke = new ParticlePool(scene, quality.smokeMax, TEX.smoke, 'smoke');
    FX.fire = new ParticlePool(scene, quality.fireMax, TEX.fire, 'fire');
    FX.spark = new ParticlePool(scene, Math.floor(quality.fireMax / 2), TEX.glow, 'fire', 1);
    FX.spark.mesh.renderOrder = 7;
    // tall clouds (nuclear mushroom, stem): own pool without the scene's ground-haze fog, which is
    // tuned for the low-level view and would erase a cloud several kilometres high
    FX.cloud = new ParticlePool(scene, Math.floor(quality.smokeMax * 0.35), TEX.smoke, 'smoke');
    FX.cloud.material.fog = false; FX.cloud.material.needsUpdate = true;
    FX.cloud.mesh.renderOrder = 4;
    // pre-rendered explosion (25 frames: white flash → fireball → black smoke) and a looping fireball
    FX.blast = new ParticlePool(scene, 64, TEX.vfxExplosion, 'flip', 5, { frames: 25, fps: 0 });
    FX.blast.mesh.renderOrder = 6;
    FX.flame = new ParticlePool(scene, 160, TEX.vfxFireball, 'flipAdd', 8, { frames: 64, fps: 24 });
    FX.flame.mesh.renderOrder = 6;
    return FX;
}

export function updateParticles(dt, t, camera, env, lights) {
    FX.smoke.update(dt, t, camera, env, lights);
    FX.fire.update(dt, t, camera, env, lights);
    FX.spark.update(dt, t, camera, env, lights);
    FX.cloud.update(dt, t, camera, env, lights);
    FX.blast.update(dt, t, camera, env, lights);
    FX.flame.update(dt, t, camera, env, lights);
}
