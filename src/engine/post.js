import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

// Film-like grade: vignette, slight chromatic fringe, sensor grain, heat haze
const GradeShader = {
    uniforms: { tDiffuse: { value: null }, time: { value: 0 }, vignette: { value: 0.9 }, grain: { value: 0.035 }, shock: { value: 0 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `
        uniform sampler2D tDiffuse; uniform float time, vignette, grain, shock; varying vec2 vUv;
        float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)) + time*13.1) * 43758.5453); }
        void main(){
            vec2 uv = vUv;
            vec2 c = uv - 0.5;
            uv += c * shock * 0.012 * sin(time * 60.0);
            float ca = 0.0012 + shock * 0.004;
            vec3 col;
            col.r = texture2D(tDiffuse, uv + c * ca).r;
            col.g = texture2D(tDiffuse, uv).g;
            col.b = texture2D(tDiffuse, uv - c * ca).b;
            float v = smoothstep(0.95, 0.25, length(c) * vignette);
            col *= mix(0.55, 1.0, v);
            col += (h(uv * 1000.0) - 0.5) * grain;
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
        this.bloomScale = quality.bloomScale;
        this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x * this.bloomScale, size.y * this.bloomScale), 0.55, 0.55, 0.92);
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
    render(dt, t, shock, night) {
        this.grade.uniforms.time.value = t;
        this.grade.uniforms.shock.value = shock;
        this.grade.uniforms.grain.value = 0.02 + night * 0.03;
        this.bloom.strength = 0.45 + night * 0.35;
        this.composer.render(dt);
    }
}
