import * as THREE from "three";

export const PELT = .84, CLOTH = .82, FEATHER = .85, HIDE = .8;
/** Longest strands, in pitch units; an athlete stands about four tall. */
const FUR_LENGTH = .11;
export function isFurry(material: THREE.Material) {
  return material instanceof THREE.MeshStandardMaterial && (Math.abs(material.roughness - PELT) < .004 || Math.abs(material.roughness - FEATHER) < .004);
}
/** Stripes and spots lying on a pelt: same fur, grown a touch longer so they stay on top. */
export const PELT_MARKING = .843;
const FEATHERED = new Set(["bird", "hornbill", "hummingbird", "parrot", "penguin", "ratite", "raptor", "owl", "specialist-bird", "toucan", "wader"]);
const SMOOTH = new Set(["amphibian", "armored-mammal", "cetacean", "elephant", "fish", "frog", "hippo", "pinniped", "reptile", "sea-turtle", "tortoise"]);
/** Which surface a species' body is made of. */
export function coveringFor(family: string) {
  return FEATHERED.has(family) ? FEATHER : SMOOTH.has(family) ? HIDE : PELT;
}

/**
 * The one athlete standing between the lens and yours turns into a ghost from head to boots.
 * View-space middle of the blocker in xyz with strength in w, and of your own athlete; shared by every toy material.
 */
export const ghost = { who: null as string | null, blocker: { value: new THREE.Vector4(0, 0, -1, 0) }, mine: { value: new THREE.Vector3(0, 0, -1) } };

/**
 * Soft vinyl-and-felt look for athletes: light wraps past the terminator, shadowed sides keep
 * their hue instead of going grey, and a gentle rim lifts silhouettes off the turf.
 *
 * Roughness says what a part is made of: PELT is short combed fur with a fuzzy edge, FEATHER is
 * short down, HIDE is faintly pebbled skin, CLOTH is knitted kit with soft creases, and
 * any other value stays smooth.
 */
export function applyToyShading(material: THREE.Material, geometry?: THREE.BufferGeometry): THREE.IUniform<number> {
  const furShells = { value: 1 };
  if (!(material as THREE.MeshStandardMaterial).isMeshStandardMaterial) return furShells;
  const { roughness } = material as THREE.MeshStandardMaterial;
  geometry?.computeBoundingSphere();
  const marking = Math.abs(roughness - PELT_MARKING) < .001;
  const partSize = { value: marking ? 1 : geometry?.boundingSphere?.radius ?? 1 };
  const furReach = { value: marking ? FUR_LENGTH * 1.06 : Math.abs(roughness - FEATHER) < .004 ? FUR_LENGTH * .42 : FUR_LENGTH };
  // Hands are clipped close, or the coat closes the gaps between the fingers.
  furReach.value *= geometry?.userData.coat ?? 1;
  const surface = [PELT, CLOTH, FEATHER, HIDE].findIndex(value => Math.abs(roughness - value) < .004) + 1;
  const furry = surface === 1 || surface === 3;
  material.alphaToCoverage = true;
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, { ghostBlocker: ghost.blocker, ghostMine: ghost.mine });
    if (furry) Object.assign(shader.uniforms, { furShells, partSize, furReach });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>
      varying vec3 vToy;
      ${furry ? "attribute float furLayer;\nuniform float furShells, partSize, furReach;\nvarying float vShell;" : ""}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vToy = position * vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
      #else
        vToy = position;
      #endif${furry ? `
      {
        vShell = furLayer / furShells;
        // Longest on crown, cheeks and back; short across the face so eyes and mouth stay clear.
        float grown = 1.0;
        #ifdef USE_INSTANCING
          grown = length(instanceMatrix[0].xyz);
          vec4 furAt = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        #else
          vec4 furAt = modelViewMatrix * vec4(position, 1.0);
        #endif
        float reach = min(furReach, partSize * grown * .16) * mix(1.0, .22, smoothstep(.25, .8, objectNormal.x));
        reach *= 1.0 - smoothstep(38.0, 58.0, -furAt.z);
        transformed += (objectNormal + vec3(-.25, -.5, 0.0) * vShell) * vShell * reach / max(grown, .001);
        // Far away the layers would only cost fill, so fold them out of the picture.
        if (furLayer > .5 && reach < .002) transformed = vec3(0.0);
      }` : ""}`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
      varying vec3 vToy;
      uniform vec4 ghostBlocker;
      uniform vec3 ghostMine;
      ${furry ? "varying float vShell;\nuniform float furReach;" : ""}
      float toyHash(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
      float toyNoise(vec3 p) {
        vec3 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(toyHash(i), toyHash(i + vec3(1, 0, 0)), f.x), mix(toyHash(i + vec3(0, 1, 0)), toyHash(i + vec3(1, 1, 0)), f.x), f.y),
          mix(mix(toyHash(i + vec3(0, 0, 1)), toyHash(i + vec3(1, 0, 1)), f.x), mix(toyHash(i + vec3(0, 1, 1)), toyHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
      }`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
      // Where facing surfaces cancel out there is no direction left to normalize. Look at the lens instead:
      // one invalid pixel here is smeared over the whole picture by the bloom and blacks out the frame.
      // Compared by bits (below 1e-10, or not a number) because drivers may optimise isnan() away.
      uint facingBits = floatBitsToUint(dot(vNormal, vNormal));
      if (facingBits < 0x2edbe6ffu || facingBits >= 0x7f800000u) normal = normalize(vViewPosition);
      float toyGrain = .5;
      ${surface === 0 ? "" : `{
        float toyPixel = length(fwidth(vToy));
        ${furry ? `
        // Combed tufts: long down the body, narrow across it, bent a little by a slow swirl.
        vec3 toyAt = vToy + .05 * vec3(sin(vToy.y * 9.0), 0.0, cos(vToy.y * 8.0));
        float clump = toyNoise(toyAt * vec3(15.0, 4.5, 15.0));
        float strand = toyNoise(toyAt * vec3(46.0, 11.0, 46.0));
        toyGrain = mix(.5, clump * .6 + strand * .4, clamp(.035 / toyPixel, 0.0, 1.0));
        diffuseColor.rgb *= .91 + toyGrain * .18;
        if (vShell > .01) {
          // Coarser strands from a distance, where fine ones would fall between pixels and sparkle.
          vec3 follicle = vToy * (vViewPosition.z > 27.0 ? 17.0 : 30.0), cell = floor(follicle), inCell = fract(follicle) - .5;
          // Stripes and spots grow denser, or they fray into noise.
          float tall = toyHash(cell) * .42 + clump * .9 + step(.135, furReach) * .4;
          // Coverage instead of a hard cut: multisampling turns it into soft strand edges.
          float cover = (tall - vShell - length(inCell) * .5) * 5.0 + .5;
          if (cover < .08) discard;
          diffuseColor.a = clamp(cover, 0.0, 1.0);
        }
        diffuseColor.rgb *= mix(.92, 1.07, vShell);
        ` : surface === 4 ? `
        // Stitched felt: soft mottling, a fine nap and a faint quilted lattice up close.
        vec3 weave = abs(fract(vec3(vToy.x + vToy.y, vToy.y - vToy.x, vToy.z + vToy.y) * 4.6) - .5);
        float quilt = smoothstep(.0, .09, min(weave.x, min(weave.y, weave.z)));
        float seen = clamp(.03 / toyPixel - .3, 0.0, 1.0);
        toyGrain = toyNoise(vToy * 6.0) * .5 + toyNoise(vToy * 48.0) * .5 * seen;
        diffuseColor.rgb *= .84 + toyGrain * .3;
        diffuseColor.rgb *= 1.0 - (1.0 - quilt) * .16 * seen;
        ` : `
        // Hanging folds, plus tighter ones where the shirt bunches above the shorts.
        float bunch = 1.0 - smoothstep(.0, .45, vToy.y);
        float crease = toyNoise(vToy * vec3(5.0, 2.2, 5.0) + 3.0) * mix(1.0, .55, bunch) + toyNoise(vToy * vec3(2.6, 9.0, 2.6) + 9.0) * bunch * .5;
        toyGrain = crease;
        // Woven ribs up close, a tonal chevron from mid distance, and a stitched side seam.
        float rib = sin((vToy.x * .7 + vToy.z) * 95.0) * (.6 + .4 * sin(vToy.y * 95.0));
        float chevron = smoothstep(-.12, .12, sin((vToy.y - abs(vToy.z) * .8) * 30.0));
        float side = smoothstep(.012 + toyPixel, .004, abs(vToy.x));
        diffuseColor.rgb *= .91 + crease * .16;
        diffuseColor.rgb *= 1.0 + rib * .075 * clamp(.02 / toyPixel - .45, 0.0, 1.0) + (chevron - .5) * .07 * clamp(.05 / toyPixel - .5, 0.0, 1.0);
        diffuseColor.rgb *= 1.0 - side * .28;
        `}
        // Screen-space bump from the same field, so the relief follows the pattern exactly.
        vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
        vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
        float det = dot(sx, r1) * faceDirection;
        vec2 slope = vec2(dFdx(toyGrain), dFdy(toyGrain)) * ${furry ? ".022" : surface === 2 ? ".085" : ".016"};
        vec3 bent = abs(det) * normal - sign(det) * (slope.x * r1 + slope.y * r2);
        float bentLength = dot(bent, bent);
        if (bentLength > 1e-20) normal = bent * inversesqrt(bentLength);
      }`}`)
      .replace("#include <opaque_fragment>", `
      {
        vec3 toyView = normalize(vViewPosition);
        vec3 toyUp = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
        float facing = clamp(dot(normal, toyView), 0.0, 1.0);
        float lift = dot(normal, toyUp) * .5 + .5;
        // Backlit edges matter most in open play, where an athlete is only a few centimetres tall on screen.
        float rim = (1.0 + .8 * smoothstep(24.0, 40.0, vViewPosition.z)) * pow(1.0 - facing, ${furry ? "2.1" : "2.8"}) * (.25 + .75 * lift);
        vec3 hue = diffuseColor.rgb;
        float luma = dot(hue, vec3(.299, .587, .114));
        vec3 rich = clamp(mix(vec3(luma), hue, 1.35), 0.0, 1.0);
        // White coats keep some paper-grey and cool undersides, or they burn out and lose their shape.
        float pale = smoothstep(.55, .92, luma);
        outgoingLight *= mix(vec3(1.0), mix(vec3(.60, .68, .82), vec3(.86, .855, .84), smoothstep(.15, .85, lift)), pale);
        outgoingLight += rich * .10 * (1.0 - lift);
        outgoingLight += (hue * .6 + vec3(.13, .14, .16)) * rim * 1.45 * (1.0 - .55 * smoothstep(.4, .75, luma)) * ${furry ? "(.7 + toyGrain * .9)" : ".85"};
      }
      if (ghostBlocker.w > .01) {
        // Coverage, not blending: every layer gives up the same samples, so the body thins evenly.
        vec3 ghostUp = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
        float own = length(cross(-vViewPosition - ghostBlocker.xyz, ghostUp)), other = length(cross(-vViewPosition - ghostMine, ghostUp));
        // The middle of the body opens up; its outline stays, in its own colours, so it still reads as one solid figure.
        float gone = ghostBlocker.w * step(own, min(other, 2.7)), edge = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
        diffuseColor.a *= 1.0 - mix(.5, .25, smoothstep(.7, .9, edge)) * gone;
      }
      #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => `fluffa-toy-${furry ? "fur" : surface}`;
  return furShells;
}
