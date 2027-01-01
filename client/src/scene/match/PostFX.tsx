"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { FXAAPass } from "three/addons/postprocessing/FXAAPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { QUALITY, reportSlowFrames, SlowFrameMonitor } from "@/state/quality";
import { lensBlur, lightGrade } from "./cameraFollow";
import { useQuality } from "./useQuality";

/** Replaces invalid numbers, tested by their bits because drivers may optimise isnan() away. */
const VALID = `
bool broken(float v) { return (floatBitsToUint(v) & 0x7fffffffu) >= 0x7f800000u; }
vec3 valid(vec3 c) { return broken(c.r) || broken(c.g) || broken(c.b) ? vec3(0.0) : c; }`;

/** Bloom that one invalid pixel cannot spread across the picture, whichever material drew it. */
function createBloom() {
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), .2, .5, 1.3), material = bloom.materialHighPassFilter;
  const guarded = material.fragmentShader.replace("void main() {", `${VALID}\nvoid main() {`).replace("float v = luminance", "texel = vec4(valid(texel.rgb), 1.0);\nfloat v = luminance");
  if (!guarded.includes("valid(texel.rgb)") || !guarded.includes("bool broken")) throw new Error("The bloom shader changed; fit the invalid-pixel guard to it again.");
  material.fragmentShader = guarded;
  return bloom;
}

/** Far-only lens blur for posed shots, then tone map, gentle contrast and saturation, and a soft vignette in one pass. */
const FINISH = {
  name: "FluffaFinish",
  uniforms: { tDiffuse: { value: null }, tDepth: { value: null }, blur: { value: 0 }, focus: { value: 20 }, hush: { value: 0 }, near: { value: 1 }, far: { value: 1000 }, texel: { value: new THREE.Vector2(1, 1) }, toneMappingExposure: { value: 1 }, vignette: { value: .2 }, saturation: { value: 1.08 }, warmth: { value: 0 } },
  vertexShader: `
precision highp float;
uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
in vec3 position;
in vec2 uv;
out vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
precision highp float;
uniform sampler2D tDiffuse;
uniform float vignette;
uniform float saturation, warmth;
uniform sampler2D tDepth;
uniform float blur, focus, near, far, hush;
uniform vec2 texel;
in vec2 vUv;
out vec4 finished;
#include <tonemapping_pars_fragment>
#include <colorspace_pars_fragment>
${VALID}
// Blur radius in screen heights / 1000: nothing until well behind the subject, then easing to a cap.
float circle(vec2 at) {
  float depth = texture(tDepth, at).x;
  float away = near * far / (far - depth * (far - near)) - focus;
  return blur * 5.5 * smoothstep(focus * .55, focus * 3.2, away);
}
// In open play the stand steps back behind the athletes: a little darker and quieter, sky excepted.
float backdrop() {
  float depth = texture(tDepth, vUv).x;
  float away = near * far / (far - depth * (far - near)) - focus;
  return hush * smoothstep(focus * .5, focus * 1.15, away) * step(depth, .9999);
}
vec3 lens() {
  vec3 sum = valid(texture(tDiffuse, vUv).rgb);
  if (blur < .01) return sum;
  float own = circle(vUv), total = 1.0;
  if (own < .15) return sum;
  for (int i = 1; i < 28; i++) {
    float r = sqrt(float(i) / 28.0), a = float(i) * 2.39996;
    vec2 at = vUv + vec2(cos(a), sin(a)) * r * own * texel;
    // Sharp neighbours keep their colour to themselves, so the subject never smears.
    float weight = smoothstep(.1, .6, circle(at) / own);
    sum += min(valid(texture(tDiffuse, at).rgb), vec3(4.0)) * weight;
    total += weight;
  }
  return sum / total;
}
void main() {
  vec3 color = NeutralToneMapping(lens());
  color = sRGBTransferOETF(vec4(clamp(color, 0.0, 1.0), 1.0)).rgb;
  color = mix(vec3(dot(color, vec3(.2126, .7152, .0722))), color, saturation);
  color = mix(color, color * color * (3.0 - 2.0 * color), .22);
  // Split grade: shade leans blue, light leans gold in the evening and white-blue under floodlights.
  float tone = dot(color, vec3(.2126, .7152, .0722));
  color *= mix(vec3(.955, .99, 1.06), vec3(1.0), smoothstep(.05, .5, tone));
  color *= mix(vec3(1.0), warmth > 0.0 ? vec3(1.05, 1.015, .95) : vec3(.96, 1.0, 1.06), abs(warmth) * smoothstep(.25, .8, tone));
  float quiet = backdrop();
  color = mix(color, mix(vec3(dot(color, vec3(.2126, .7152, .0722))), color, .76) * mix(.98, .87, smoothstep(.12, .4, tone)), quiet);
  vec2 centered = vUv - .5;
  color *= 1.0 - vignette * smoothstep(.28, .85, dot(centered, centered) * 2.0);
  finished = vec4(color, 1.0);
}`,
};

/** Owns the final render on capable devices; low tier falls through to R3F's own render. */
function Composer({ samples }: { samples: number }) {
  const gl = useThree(state => state.gl), scene = useThree(state => state.scene), camera = useThree(state => state.camera);
  const size = useThree(state => state.size), dpr = useThree(state => state.viewport.dpr);
  const smooth = dpr < 1.5;
  const composer = useMemo(() => {
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples, depthTexture: new THREE.DepthTexture(1, 1) });
    const next = new EffectComposer(gl, target);
    next.addPass(new RenderPass(scene, camera));
    next.addPass(createBloom());
    const finish = new ShaderPass(new THREE.RawShaderMaterial({ ...FINISH, glslVersion: THREE.GLSL3, uniforms: THREE.UniformsUtils.clone(FINISH.uniforms) }));
    next.addPass(finish);
    // Multisampling resolves before tone mapping, so white boots and lines against dark grass keep a
    // stair-step. One pass on the finished picture smooths it; dense screens hide it by themselves.
    if (smooth) next.addPass(new FXAAPass());
    const render = next.render.bind(next);
    next.render = delta => {
      const lens = camera as THREE.PerspectiveCamera, uniforms = finish.uniforms, size = gl.getDrawingBufferSize(new THREE.Vector2());
      // The composer swaps its two targets every frame; the scene is drawn into the one it reads next.
      uniforms.tDepth.value = next.readBuffer.depthTexture;
      uniforms.blur.value = lensBlur.strength;
      uniforms.focus.value = lensBlur.focus;
      uniforms.hush.value = lensBlur.hush;
      uniforms.warmth.value = lightGrade.warmth;
      uniforms.near.value = lens.near;
      uniforms.far.value = lens.far;
      uniforms.texel.value.set(size.y / size.x / 1000, 1 / 1000);
      render(delta);
    };
    return next;
  }, [gl, scene, camera, samples, smooth]);
  useEffect(() => { composer.setPixelRatio(dpr); composer.setSize(size.width, size.height); }, [composer, size, dpr]);
  useEffect(() => () => { composer.passes.forEach(pass => pass.dispose()); composer.dispose(); }, [composer]);
  useFrame(() => { composer.render(); }, 1);
  return null;
}

export function PostFX() {
  const quality = QUALITY[useQuality()];
  const monitor = useRef(new SlowFrameMonitor());
  useFrame((_, dt) => { if (monitor.current.sample(dt)) reportSlowFrames(); }, -20);
  return quality.post ? <Composer samples={quality.samples} /> : null;
}
