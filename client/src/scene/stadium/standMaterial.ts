import * as THREE from "three";

/**
 * Terrace concrete and seats. Tones sit below the athletes' whites, risers fall into shade so
 * every row reads, and coloured seats get painted bays instead of one flat sheet.
 */
export function createStandMaterial() {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .9, side: THREE.DoubleSide });
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vStand;\nvarying vec3 vStandNormal;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvStand = (modelMatrix * vec4(position, 1.0)).xyz;\nvStandNormal = normal;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vStand;\nvarying vec3 vStandNormal;")
      .replace("#include <color_fragment>", `#include <color_fragment>
      {
        float bright = dot(diffuseColor.rgb, vec3(.2126, .7152, .0722));
        // White ends stay light grey-blue; anything already mid-toned is left alone.
        diffuseColor.rgb *= mix(vec3(1.0), vec3(.40, .43, .48) / max(bright, .43), smoothstep(.34, .8, bright));
        float tread = abs(normalize(vStandNormal).y);
        diffuseColor.rgb *= mix(.62, 1.0, smoothstep(.2, .8, tread));
        float around = atan(vStand.z, vStand.x) * 5.0929;
        diffuseColor.rgb *= 1.0 - .16 * step(.5, fract(around * .5)) * smoothstep(.6, .9, tread);
      }`);
  };
  material.customProgramCacheKey = () => "fluffa-stand";
  return material;
}
