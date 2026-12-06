import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

// Film-like grade: vignette, slight chromatic fringe, sensor grain, heat haze
// Guards the bloom chain: one NaN/Inf pixel (e.g. a degenerate normalize in a shader) would be
// smeared over the whole screen by the bloom mips and show up as a black frame. Also clamps
// pathological HDR peaks so a single hot pixel cannot white out the frame.
const SanitizeShader = {
    uniforms: { tDiffuse: { value: null } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `
        uniform sampler2D tDiffuse; varying vec2 vUv;
        void main(){
            vec4 c = texture2D(tDiffuse, vUv);
            if (any(isnan(c)) || any(isinf(c))) c = vec4(0.0, 0.0, 0.0, 1.0);
            gl_FragColor = vec4(clamp(c.rgb, 0.0, 60.0), 1.0);
        }`,
};

const GradeShader = {
    uniforms: {
        tDiffuse: { value: null }, time: { value: 0 }, vignette: { value: 0.9 }, grain: { value: 0.035 }, shock: { value: 0 },
        fpv: { value: 0 }, lost: { value: 0 }, heat: { value: 0 }, aspect: { value: 1 },
        cine: { value: 0 }, mono: { value: 0 }, fade: { value: 0 }, bars: { value: 0 }, news: { value: 0 }, dash: { value: 0 }, cctv: { value: 0 }, glitch: { value: 0 }, nosig: { value: 0 }, phone: { value: 0 },
        blur: { value: 0 }, expo: { value: 1 },
    },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `
        uniform sampler2D tDiffuse; uniform float time, vignette, grain, shock, fpv, lost, heat, aspect, cine, mono, fade, bars, news, dash, cctv, glitch, nosig, phone, blur, expo; varying vec2 vUv;
        float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)) + time*13.1) * 43758.5453); }
        float h1(float x){ return fract(sin(x * 91.17 + floor(time * 24.0) * 7.31) * 43758.5453); }
        void main(){
            vec2 uv = vUv;
            vec2 c = uv - 0.5;
            // onboard camera: wide-angle barrel distortion
            float r2 = dot(c * vec2(aspect, 1.0), c * vec2(aspect, 1.0));
            uv = 0.5 + c * (1.0 - fpv * 0.10 * r2 - dash * 0.2 * r2 - cctv * 0.28 * r2) * (1.0 - dash * 0.06 - cctv * 0.08);
            // feed switch / signal trouble: torn horizontal bands
            if (glitch > 0.0) {
                float band = floor(vUv.y * 24.0);
                float tear = step(1.0 - glitch * 0.6, h1(band));
                uv.x += (h1(band + 3.0) - 0.5) * 0.12 * glitch * tear;
                uv.y += (h1(band + 7.0) - 0.5) * 0.01 * glitch;
            }
            // broadcast feed: a faint horizontal jitter of the video lines
            uv.x += news * 0.0007 * sin(vUv.y * 400.0 + time * 90.0) * step(0.985, h1(floor(vUv.y * 60.0)));
            // re-entry plasma: heat shimmer in the nose-camera image
            uv += heat * 0.004 * vec2(sin(uv.y * 90.0 + time * 40.0), cos(uv.x * 70.0 + time * 33.0));
            uv += c * shock * 0.012 * sin(time * 60.0);
            float ca = 0.0012 + shock * 0.004 + fpv * 0.0018 + dash * 0.004 + news * 0.0008 + glitch * 0.02;
            vec3 col;
            col.r = texture2D(tDiffuse, uv + c * ca).r;
            col.g = texture2D(tDiffuse, uv).g;
            col.b = texture2D(tDiffuse, uv - c * ca).b;
            // a camera operator hunting for focus: the picture goes soft, then snaps back
            if (blur > 0.001) {
                vec3 acc = col; float rr = blur * 0.007;
                for (int i = 0; i < 8; i++) { float a = float(i) * 0.785398; acc += texture2D(tDiffuse, uv + vec2(cos(a) / aspect, sin(a)) * rr).rgb; acc += texture2D(tDiffuse, uv + vec2(cos(a + 0.39) / aspect, sin(a + 0.39)) * rr * 0.5).rgb; }
                col = acc / 17.0;
            }
            // auto-exposure pumping after a flash
            col *= expo;
            // vertical phone footage in a horizontal broadcast: the sides are a blurred, darkened
            // blow-up of the picture itself
            float wph = (9.0 / 16.0) / aspect;
            if (phone > 0.0 && abs(vUv.x - 0.5) > wph * 0.5) {
                vec2 bu = vec2(0.5 + (vUv.x - 0.5) * wph * 0.9, 0.5 + (vUv.y - 0.5) * 0.55);
                vec3 acc = vec3(0.0);
                for (int i = -2; i <= 2; i++) for (int j = -2; j <= 2; j++) acc += texture2D(tDiffuse, bu + vec2(float(i), float(j)) * vec2(0.012, 0.02)).rgb;
                col = acc / 25.0 * 0.42;
            }
            float v = smoothstep(0.95, 0.25, length(c) * (vignette + fpv * 0.25));
            col *= mix(0.55, 1.0, v);
            // plasma sheath glow creeping in from the frame edges
            col += heat * vec3(1.0, 0.45, 0.15) * smoothstep(0.25, 0.75, length(c)) * (0.55 + 0.25 * sin(time * 23.0));
            // cinema grade: filmic contrast, cool shadows and warm highlights, a little less
            // saturation; black & white for the quiet moments (a silver, slightly warm print)
            if (cine > 0.0) {
                float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
                vec3 g = col;
                g = mix(g, g * vec3(0.9, 1.0, 1.1), (1.0 - smoothstep(0.0, 0.45, l)) * 0.55);
                g = mix(g, g * vec3(1.08, 1.0, 0.88), smoothstep(0.35, 1.0, l) * 0.5);
                g = mix(vec3(l), g, 0.86);
                g = (g - 0.5) * 1.07 + 0.5;
                vec3 bw = vec3(pow(max(l, 0.0), 1.15)) * vec3(1.03, 1.0, 0.94);
                bw = (bw - 0.5) * 1.3 + 0.5;
                g = mix(g, bw, mono);
                col = mix(col, max(g, vec3(0.0)), cine);
                col *= mix(1.0, 0.82 + 0.18 * v, cine);
            }
            // news camera: punchy video, clipped highlights, a touch of sharpness and saturation
            if (news > 0.0) {
                float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
                vec3 g = mix(vec3(l), col, 1.18);
                g = (g - 0.45) * 1.12 + 0.47;
                g = min(g, vec3(0.96));
                col = mix(col, max(g, vec3(0.0)), news);
            }
            // dashcam: cheap sensor, flat and greenish, blooming highlights, heavy corners
            if (dash > 0.0) {
                float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
                vec3 g = mix(vec3(l), col, 0.72) * vec3(0.96, 1.03, 0.95);
                g = 0.06 + g * 0.88 + smoothstep(0.75, 1.1, l) * 0.25;
                g *= mix(0.5, 1.0, smoothstep(0.85, 0.3, length(c * vec2(1.0, 1.1))));
                col = mix(col, g, dash);
            }
            // security camera: cheap sensor, washed-out colour, crushed blacks, interlaced lines,
            // blocky compression; a dropped signal leaves only noise
            if (cctv > 0.0) {
                float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
                vec3 g = mix(vec3(l), col, 0.28) * vec3(0.95, 1.02, 0.98);
                g = smoothstep(0.04, 0.95, g);
                g *= mix(0.62, 1.0, smoothstep(0.9, 0.35, length(c * vec2(1.0, 1.2))));
                g *= 0.94 + 0.06 * step(0.5, fract(vUv.y * 240.0));
                vec2 blk = floor(uv * vec2(160.0, 90.0));
                g += (fract(sin(dot(blk, vec2(12.9898, 78.233)) + floor(time * 12.0)) * 43758.5453) - 0.5) * 0.025;
                col = mix(col, g, cctv);
            }
            if (nosig > 0.0) {
                float n = h(floor(vUv * vec2(320.0, 180.0)));
                col = mix(col, vec3(n * 0.55 + 0.1), nosig);
            }
            // compressed video feed: faint scanlines + extra noise
            col *= 1.0 - fpv * 0.05 * (0.5 + 0.5 * sin(vUv.y * 900.0));
            col += (h(uv * 1000.0) - 0.5) * (grain + fpv * 0.03 + cine * 0.012 + mono * 0.03 + dash * 0.035 + news * 0.015 + cctv * 0.07 + glitch * 0.15);
            col *= 1.0 - news * 0.03 * (0.5 + 0.5 * sin(vUv.y * 1100.0));
            // fade to black and the 2.39:1 letterbox (capped on tall phone screens)
            col *= 1.0 - fade;
            float bar = min(max(0.0, (1.0 - aspect / 2.39) * 0.5), 0.11) * bars;
            if (vUv.y < bar || vUv.y > 1.0 - bar) col = vec3(0.0);
            // signal lost: torn, rolling static
            if (lost > 0.0) {
                float line = floor(vUv.y * 180.0);
                float tear = (h1(line) - 0.5) * 0.08;
                float n = h(vec2(vUv.x + tear, line * 0.01) * 700.0);
                float bar = smoothstep(0.0, 0.08, abs(fract(vUv.y - time * 0.7) - 0.5));
                vec3 st = vec3(n) * (0.35 + 0.65 * bar);
                col = mix(col, st, lost);
            }
            gl_FragColor = vec4(col, 1.0);
        }`,
};

export class Post {
    constructor(renderer, scene, camera, quality) {
        this.renderer = renderer;
        this.enabled = quality.bloom;
        const size = renderer.getSize(new THREE.Vector2());
        this.composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: quality.antialias ? 4 : 0 }));
        this.composer.addPass(new RenderPass(scene, camera));
        this.composer.addPass(new ShaderPass(SanitizeShader));
        this.bloomScale = quality.bloomScale;
        this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x * this.bloomScale, size.y * this.bloomScale), 0.55, 0.38, 0.95);
        this.composer.addPass(this.bloom);
        this.composer.addPass(new OutputPass());
        this.grade = new ShaderPass(GradeShader);
        this.composer.addPass(this.grade);
    }
    setSize(w, h, dpr) {
        this.composer.setPixelRatio(dpr);
        this.composer.setSize(w, h);
        this.bloom.resolution.set(w * dpr * this.bloomScale, h * dpr * this.bloomScale);
    }
    render(dt, t, shock, night, fx = null) {
        const g = this.grade.uniforms;
        g.fpv.value = fx ? fx.fpv : 0; g.lost.value = fx ? fx.lost : 0; g.heat.value = fx ? fx.heat : 0;
        g.cine.value = fx && fx.cine ? 1 : 0; g.mono.value = fx ? fx.mono || 0 : 0; g.fade.value = fx ? fx.fade || 0 : 0; g.bars.value = fx ? fx.bars || 0 : 0;
        g.news.value = fx ? fx.news || 0 : 0; g.dash.value = fx ? fx.dash || 0 : 0;
        g.phone.value = fx ? fx.phone || 0 : 0;
        g.cctv.value = fx ? fx.cctv || 0 : 0; g.glitch.value = fx ? fx.glitch || 0 : 0; g.nosig.value = fx ? fx.nosig || 0 : 0;
        g.blur.value = fx ? fx.blur || 0 : 0; g.expo.value = fx && fx.expo != null ? fx.expo : 1;
        const sz = this.renderer.getSize(this._sz || (this._sz = new THREE.Vector2())); g.aspect.value = sz.x / Math.max(1, sz.y);
        this.grade.uniforms.time.value = t;
        this.grade.uniforms.shock.value = shock;
        this.grade.uniforms.grain.value = 0.02 + night * 0.03;
        this.bloom.strength = 0.22 + night * 0.38;
        // bloom thresholds the linear HDR buffer before exposure is applied, so keep the
        // threshold in display terms: only things brighter than ~white after exposure glow
        const exp = this.renderer.toneMappingExposure || 1;
        // by day the sky itself is bright: raise the knee so only fireballs and the sun glow
        this.bloom.threshold = (0.95 + (1 - night) * 4.0) / exp;
        if (this.enabled === false) { this.renderer.render(this.composer.passes[0].scene, this.composer.passes[0].camera); return; }
        this.composer.render(dt);
    }
}
