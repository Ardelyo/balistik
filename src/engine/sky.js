import { ENV } from '../game/config.js';
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { TEX } from './assets.js';
import { smoothstep, lerp } from '../game/config.js';

// Physically based daytime sky (Preetham) + real star map (Milky Way) + moon.
// The directional light follows the sun by day and the moon by night.

export class SkySystem {
    constructor(scene, renderer, quality) {
        this.scene = scene;
        this.renderer = renderer;
        this.sky = new Sky();
        this.sky.scale.setScalar(9000);
        this.sky.renderOrder = -10;
        this.sky.frustumCulled = false;
        const u = this.sky.material.uniforms;
        u.turbidity.value = 3.2; u.rayleigh.value = 1.6;
        u.mieCoefficient.value = 0.006; u.mieDirectionalG.value = 0.86;
        if (u.cloudCoverage) { u.cloudCoverage.value = 0.22; u.cloudDensity.value = 0.35; u.cloudScale.value = 0.00018; }
        this.sky.material.fog = false;
        scene.add(this.sky);

        // Star dome sampling the equirectangular star map
        TEX.stars.colorSpace = THREE.SRGBColorSpace;
        this.starMat = new THREE.ShaderMaterial({
            uniforms: {
                map: { value: TEX.stars }, intensity: { value: 1 }, rot: { value: new THREE.Matrix3() },
                airglow: { value: 1 }, flash: { value: 0 },
            },
            vertexShader: /* glsl */`
                varying vec3 vDir;
                void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }`,
            fragmentShader: /* glsl */`
                uniform sampler2D map; uniform float intensity; uniform mat3 rot; uniform float airglow; uniform float flash;
                varying vec3 vDir;
                #define PI 3.14159265
                void main(){
                    vec3 d = normalize(vDir);
                    vec3 c = rot * d;
                    vec2 uv = vec2(atan(c.z, c.x) / (2.0*PI) + 0.5, asin(clamp(c.y,-1.0,1.0)) / PI + 0.5);
                    vec3 s = texture2D(map, uv).rgb;
                    // boost contrast: faint background down, stars & Milky Way core up
                    float l = dot(s, vec3(0.3,0.59,0.11));
                    vec3 col = s * (1.1 + 3.0 * l) * 1.5;
                    // atmospheric extinction near the horizon
                    float h = max(d.y, 0.0);
                    float ext = smoothstep(0.0, 0.25, h);
                    col *= ext;
                    // airglow + faint horizon light dome (night)
                    vec3 glow = vec3(0.010, 0.016, 0.030) * pow(1.0 - h, 6.0) * airglow
                              + vec3(0.020, 0.012, 0.006) * pow(1.0 - h, 18.0) * airglow;
                    col = (col + glow) * intensity * (1.0 - flash);
                    if (d.y < -0.02) col = glow * intensity * 0.6;
                    gl_FragColor = vec4(col, 1.0);
                }`,
            side: THREE.BackSide, depthWrite: false, depthTest: true, transparent: true,
            blending: THREE.AdditiveBlending, fog: false,
        });
        this.stars = new THREE.Mesh(new THREE.SphereGeometry(4000, 48, 24), this.starMat);
        this.stars.renderOrder = -9; this.stars.frustumCulled = false;
        scene.add(this.stars);

        // Moon: textured sphere, phase-lit in shader + glow sprite
        this.moonMat = new THREE.ShaderMaterial({
            uniforms: { map: { value: TEX.moon }, lightDir: { value: new THREE.Vector3(1, 0.2, 0.3).normalize() }, intensity: { value: 1 } },
            vertexShader: /* glsl */`varying vec2 vUv; varying vec3 vN;
                void main(){ vUv = uv; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
            fragmentShader: /* glsl */`uniform sampler2D map; uniform vec3 lightDir; uniform float intensity; varying vec2 vUv; varying vec3 vN;
                void main(){ vec3 t = texture2D(map, vUv).rgb; float l = smoothstep(-0.05, 0.25, dot(normalize(vN), lightDir));
                    gl_FragColor = vec4(t * (0.015 + 2.4 * l) * intensity, 1.0); }`,
            fog: false, depthWrite: false,
        });
        this.moon = new THREE.Mesh(new THREE.SphereGeometry(32, 32, 16), this.moonMat);
        this.moon.renderOrder = -8;
        scene.add(this.moon);
        const glowMat = new THREE.SpriteMaterial({ map: TEX.glow, color: 0x8899bb, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
        this.moonGlow = new THREE.Sprite(glowMat); this.moonGlow.scale.setScalar(560); this.moonGlow.renderOrder = -8;
        scene.add(this.moonGlow);

        // Lights
        this.dirLight = new THREE.DirectionalLight(0xffffff, 2);
        this.dirLight.castShadow = quality.shadows;
        if (quality.shadows) {
            const s = this.dirLight.shadow;
            s.mapSize.set(quality.shadowSize, quality.shadowSize);
            s.camera.left = -90; s.camera.right = 90; s.camera.top = 90; s.camera.bottom = -90;
            s.camera.near = 10; s.camera.far = 900; s.bias = -0.0004; s.normalBias = 0.04;
        }
        scene.add(this.dirLight); scene.add(this.dirLight.target);
        this.hemi = new THREE.HemisphereLight(0x8fb0ff, 0x6b5238, 0.4);
        scene.add(this.hemi);

        scene.fog = new THREE.FogExp2(0x000000, 0.00035);

        this.sunDir = new THREE.Vector3();
        this.moonDir = new THREE.Vector3();
        this.dayness = 0; this.nightness = 1; this.twilight = 0;
        this.flash = 0;
        this._c1 = new THREE.Color(); this._c2 = new THREE.Color();
        this.starRot = new THREE.Matrix4();
    }

    // t: time of day 0..1 (0 = midnight)
    update(t, camPos, dt, elapsed) {
        const a = (t - 0.25) * Math.PI * 2;
        this.sunDir.set(Math.cos(a) * 0.62, Math.sin(a) * 0.92, 0.42).normalize();
        // moon roughly opposite the sun, offset so it stands high at night
        this.moonDir.set(-Math.cos(a) * 0.55, -Math.sin(a) * 0.75 + 0.32, -0.5).normalize();

        const sy = this.sunDir.y;
        this.dayness = smoothstep(-0.04, 0.28, sy);
        this.nightness = 1 - smoothstep(-0.16, 0.02, sy);
        this.twilight = smoothstep(-0.2, -0.02, sy) * (1 - smoothstep(0.0, 0.12, sy));

        const u = this.sky.material.uniforms;
        u.sunPosition.value.copy(this.sunDir);
        if (u.time) u.time.value = elapsed;
        this.sky.position.copy(camPos);
        this.stars.position.copy(camPos);

        // sidereal rotation of the star field (slow) + fixed tilt
        this.starRot.makeRotationAxis(new THREE.Vector3(0.0, 0.92, 0.39).normalize(), t * Math.PI * 2 + 1.2);
        this.starMat.uniforms.rot.value.setFromMatrix4(this.starRot);
        this.flash *= Math.exp(-dt * 6);
        this.starMat.uniforms.intensity.value = this.nightness * Math.max(0, 1 - ENV.w.cloud * 1.05);   // overcast hides the stars
        this.starMat.uniforms.flash.value = Math.min(0.9, this.flash);

        const moonUp = smoothstep(-0.05, 0.1, this.moonDir.y);
        this.moon.position.copy(camPos).addScaledVector(this.moonDir, 3300);
        this.moon.lookAt(camPos);
        this.moonGlow.position.copy(this.moon.position);
        this.moonMat.uniforms.lightDir.value.copy(this.sunDir).lerp(this.moonDir, 0.35).normalize();
        this.moonMat.uniforms.intensity.value = moonUp * (0.25 + 0.75 * this.nightness) * Math.max(0.05, 1 - ENV.w.cloud * 0.95);
        this.moonGlow.material.opacity = 0.25 * this.nightness * moonUp;

        // directional light: sun by day, moon by night
        const useSun = sy > -0.03;
        const L = useSun ? this.sunDir : this.moonDir;
        this.dirLight.position.copy(camPos).addScaledVector(L, 450);
        this.dirLight.target.position.copy(camPos);
        if (useSun) {
            const warm = 1 - smoothstep(0.0, 0.35, sy);
            this.dirLight.color.setRGB(1.0, lerp(0.96, 0.62, warm), lerp(0.9, 0.38, warm));
            this.dirLight.intensity = 3.2 * smoothstep(-0.03, 0.12, sy);
        } else {
            this.dirLight.color.setRGB(0.62, 0.72, 1.0);
            this.dirLight.intensity = 0.6 * moonUp + 0.05;
        }
        this.hemi.intensity = lerp(0.16, 1.1, this.dayness) + this.twilight * 0.15;
        this.hemi.color.setRGB(lerp(0.30, 0.55, this.dayness), lerp(0.38, 0.68, this.dayness), lerp(0.62, 0.95, this.dayness));
        this.hemi.groundColor.setRGB(lerp(0.06, 0.42, this.dayness), lerp(0.05, 0.33, this.dayness), lerp(0.05, 0.24, this.dayness));

        // fog follows the horizon colour
        const day = this._c1.setRGB(0.55, 0.62, 0.72);
        const dusk = this._c2.setRGB(0.42, 0.26, 0.18);
        day.lerp(dusk, this.twilight * 0.8 * (1 - this.dayness * 0.6));
        // darken faster than `nightness`: the horizon goes dark soon after sunset, and
        // night exposure is ~3x the day exposure, which would otherwise lift fogged ground to grey
        day.lerp(new THREE.Color(0.006, 0.009, 0.018), 1 - smoothstep(-0.11, 0.07, sy));
        this.scene.fog.color.copy(day);
        // weather: overcast and haze thicken the air, storms darken the sky
        const wx = ENV.w;
        this.scene.fog.density = lerp(0.00042, 0.00028, this.nightness) * wx.fog;
        const su = this.sky.material.uniforms;
        su.turbidity.value = wx.haze;
        if (su.cloudCoverage) { su.cloudCoverage.value = wx.cloud; su.cloudDensity.value = wx.cdens; }
        if (wx.cloud > 0.6) { const dim = 1 - (wx.cloud - 0.6) * 1.6; this.dirLight.intensity *= dim; this.hemi.intensity *= 0.6 + 0.4 * dim; }

        this.exposure = lerp(1.25, 0.42, this.dayness);
        this.renderer.toneMappingExposure = this.exposure;
    }
}
