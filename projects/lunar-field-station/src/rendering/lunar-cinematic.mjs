import * as THREE from "three";

// Keep this a material/light pass: no displacement, collider, new render target,
// or per-object light is needed to sell the polar surface.
export const LUNAR_LENS = Object.freeze({
  exposure: 1.00,
  keyColor: 0xffffff, // sRGB/D65 daylight white point (about 6500 K)
  key: 4.55,
  earthColor: 0x9bbaf3,
  earthshine: 0.48,
  skyColor: 0xabbad7,
  groundBounce: 0xb8a495,
  hemisphere: 0.37,
  solarRadius: 0.00465,
});

const optics = /* glsl */ `
  varying vec3 lunarSurfaceWorld;
  uniform float lunarCryo;
  uniform float lunarOpticsTier;
  uniform vec3 lunarSunDirection;
  float lunarOpticalHash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    q += dot(q, q.yzx + 19.19);
    return fract((q.x + q.y) * q.z);
  }
  float lunarOpticalNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(lunarOpticalHash(i), lunarOpticalHash(i + vec2(1.0,0.0)), f.x),
               mix(lunarOpticalHash(i + vec2(0.0,1.0)), lunarOpticalHash(i + vec2(1.0,1.0)), f.x), f.y);
  }
  float lunarCrack(vec2 p, float width) {
    // Three rotated lattice families, irregular width & offset from world noise.
    vec3 s = vec3(p.x, dot(p, vec2(0.50,0.866)), dot(p, vec2(-0.50,0.866)));
    vec3 d = abs(fract(s) - 0.5);
    float edge = min(d.x, min(d.y, d.z));
    return 1.0 - smoothstep(width, width + max(0.008, fwidth(edge) * 0.55), edge);
  }
  float lunarPit(vec2 q) {
    vec2 i = floor(q), f = fract(q) - 0.5;
    f -= vec2(lunarOpticalHash(i + 3.7), lunarOpticalHash(i - 7.3)) * 0.27 - 0.135;
    float radius = 0.14 + lunarOpticalHash(i) * 0.20;
    float d = length(f * vec2(1.0, 1.17));
    return -0.68 * (1.0-smoothstep(radius * 0.20, radius * 0.85, d))
      + 0.34 * (smoothstep(radius * 0.72, radius, d) - smoothstep(radius, radius * 1.22, d));
  }
  vec3 lunarRegolithDiffuse(vec3 n, vec3 v, vec3 l, vec3 diffuse) {
    // Bounded rough-plaster diffuse with a backscatter lobe. Reuse the existing
    // geometric irradiance so the horizon and shadow solution do not change.
    float nl = max(0.0, dot(n,l)), nv = max(0.0, dot(n,v));
    float retro = max(0.0, dot(v,l) - nl*nv) / max(0.32, max(nl,nv));
    return BRDF_Lambert(diffuse) * (0.79 + 0.21 * min(retro, 1.0) + 0.13 * dot(v,l) * dot(v,l));
  }
`;

export function installRegolithOptics(material, { distant = false, sunDirection = new THREE.Vector3(-0.75, 0.087, 0.65).normalize() } = {}) {
  const oldCompile = material.onBeforeCompile;
  const oldKey = material.customProgramCacheKey();
  const cryo = { value: 0 }, tier = { value: 2 };
  material.onBeforeCompile = function (shader, renderer) {
    oldCompile.call(this, shader, renderer);
    shader.uniforms.lunarCryo = cryo;
    shader.uniforms.lunarOpticsTier = tier;
    shader.uniforms.lunarSunDirection = { value: sunDirection };
    shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 lunarSurfaceWorld;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nlunarSurfaceWorld = (modelMatrix * vec4(transformed,1.0)).xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <lights_physical_pars_fragment>", optics + THREE.ShaderChunk.lights_physical_pars_fragment.replace(
        "reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseContribution );",
        "reflectedLight.directDiffuse += irradiance * lunarRegolithDiffuse(geometryNormal,geometryViewDir,directLight.direction,material.diffuseContribution);",
      ))
      .replace("#include <color_fragment>", /* glsl */ `
        #include <color_fragment>
        vec2 lunarP = lunarSurfaceWorld.xz;
        float lunarFrost = 0.0, lunarSeam = 0.0, lunarFrostRelief = 0.0;
        float lunarFocus = 1.0 - smoothstep(12.0, 28.0, length(vViewPosition));
        ${distant ? /* glsl */ `
          // Sediment direction bends around the massifs. Derivative filtering
          // keeps the compressed relief from crawling at the horizon.
          float basin = lunarOpticalNoise(lunarP * 0.055);
          vec2 travel = vec2(0.53,0.848);
          float axis = dot(lunarP,travel) + (basin-0.5)*2.8;
          float lunarDunePhase = axis * 3.8 + 1.15*sin(dot(lunarP,vec2(-0.20,0.125)));
          float duneAA = 1.0-smoothstep(0.62,2.30,fwidth(lunarDunePhase));
          float dune = sin(lunarDunePhase)*duneAA;
          if (lunarOpticsTier > 0.5) {
            float micro = lunarDunePhase*2.37+lunarOpticalNoise(lunarP*0.19)*1.51;
            dune += 0.34*sin(micro)*(1.0-smoothstep(0.68,2.0,fwidth(micro)));
          }
          float struck = lunarSurfaceWorld.y*2.05 + basin*2.7 + dot(lunarP,vec2(0.12,-0.107));
          float shelf = sin(struck);
          float terraceEdge = smoothstep(0.21,0.74,shelf) * (1.0-smoothstep(0.28,1.50,fwidth(struck)));
          vec3 smoothNormal = normalize(vNormal);
          vec3 worldUp = normalize(mat3(viewMatrix)*vec3(0,1,0));
          float wall = 1.0-smoothstep(0.65,0.965,max(0.0,dot(smoothNormal,worldUp)));
          float dustApron = (1.0-wall)*smoothstep(0.18,0.86,basin);
          float cliffChip = lunarOpticalNoise(lunarP * 0.69);
          diffuseColor.rgb *= 0.94 + wall*(0.10*terraceEdge + 0.21*(cliffChip-0.5))
            + dustApron*(0.117*dune + 0.048*(basin-0.5));
          lunarFrostRelief = wall*(0.063*terraceEdge + 0.041*(cliffChip-0.5)) + dustApron*(0.061*dune);
          if (lunarOpticsTier > 1.5) {
            float cuts = lunarSurfaceWorld.y*5.72 + (cliffChip-0.5)*2.9 + lunarP.y*0.31;
            float grating = sin(cuts)*(1.0-smoothstep(0.72,2.10,fwidth(cuts)));
            lunarFrostRelief += 0.013*wall*grating;
          }
        ` : /* glsl */ `
          float smear = lunarOpticalNoise(lunarP * 0.83);
          float islands = lunarOpticalNoise(lunarP*0.24 + smear*0.59);
          float bank1 = 1.0 - smoothstep(0.30, 1.0, length((lunarP-vec2(3.9,-1.8))*vec2(0.29,0.49)));
          float bank2 = 1.0 - smoothstep(0.24, 1.0, length((lunarP-vec2(-4.4,1.3))*vec2(0.43,0.22)));
          float coverage = max((islands*0.61 + (bank1+bank2)*0.52), lunarCryo*(islands*0.70+0.23));
          lunarFrost = smoothstep(0.52, 0.76, coverage + (smear-0.5)*0.25);
          lunarFrost *= clamp(0.20 + 0.76*smear, 0.0, 0.67);
          float microPits = 0.0;
          if (lunarFocus > 0.0) {
            microPits = lunarPit(lunarP*3.50);
            if (lunarOpticsTier > 0.5) microPits += 0.44*lunarPit(lunarP*8.13 + 5.31);
            if (lunarOpticsTier > 1.5) microPits += 0.19*lunarPit(lunarP*19.41 - 11.42);
            if (lunarFrost > 0.015) {
              vec2 warped = lunarP*(1.7 + lunarCryo*0.50) + vec2(smear, islands)*1.28;
              lunarSeam = lunarCrack(warped, 0.020);
              if (lunarOpticsTier > 0.5) lunarSeam += 0.43*lunarCrack(warped*2.65+vec2(3.4,7.1),0.010);
            }
          }
          float groundLuminance = dot(diffuseColor.rgb, vec3(0.2126,0.7152,0.0722));
          vec3 bareRegolith = mix(diffuseColor.rgb, groundLuminance*vec3(0.97,0.99,1.025), lunarCryo*0.79);
          vec3 dust = bareRegolith * (1.0 + 0.23*microPits*lunarFocus);
          float crystalTone = 0.85 + 0.32 * smear - 0.16 * lunarSeam;
          vec3 rime = dust * vec3(1.03,1.13,1.23) * crystalTone + vec3(0.014,0.020,0.028);
          diffuseColor.rgb = mix(dust, rime, lunarFrost);
          lunarFrostRelief = (0.006*microPits - 0.009*lunarSeam*lunarFrost + 0.002*smear*lunarFrost) * lunarFocus;
        `}
      `).replace("#include <roughnessmap_fragment>", /* glsl */ `
        #include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, clamp(0.41 + 0.22*lunarSeam,0.39,0.72), lunarFrost*0.86);
      `).replace("#include <normal_fragment_maps>", /* glsl */ `
        #include <normal_fragment_maps>
        normal = normalize(mix(normal, nonPerturbedNormal, lunarFrost * 0.54));
        vec3 lunarAx = dFdx(-vViewPosition), lunarAy = dFdy(-vViewPosition);
        vec3 lunarRx = cross(lunarAy, normal), lunarRy = cross(normal, lunarAx);
        float lunarDet = dot(lunarAx,lunarRx);
        vec2 lunarSlope = vec2(dFdx(lunarFrostRelief), dFdy(lunarFrostRelief));
        if (abs(lunarDet)>1e-9) {
          vec3 grad = sign(lunarDet) * (lunarRx*lunarSlope.x + lunarRy*lunarSlope.y);
          normal = normalize(abs(lunarDet)*normal - grad);
        }
      `).replace("#include <emissivemap_fragment>", /* glsl */ `
        #include <emissivemap_fragment>
        float iceFresnel = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 4.8);
        totalEmissiveRadiance += vec3(0.013,0.022,0.034)*iceFresnel*lunarFrost*(1.0-0.36*lunarSeam);
        ${distant ? /* glsl */ `
          vec3 lowSun = normalize(mat3(viewMatrix)*lunarSunDirection);
          float litPlane = max(0.0,dot(normal,lowSun));
          float edgeResponse = smoothstep(0.016,0.22,litPlane)*(1.0-smoothstep(0.34,0.81,litPlane));
          float horizonSide = 1.0-smoothstep(0.15,0.75, max(0.0,dot(normal,normalize(vViewPosition))));
          float lunarGrazingRim = horizonSide*edgeResponse*distantSunlight;
          totalEmissiveRadiance += diffuseColor.rgb*(vec3(0.15,0.145,0.13)*lunarGrazingRim
            + vec3(0.016,0.027,0.052)*(1.0-distantSunlight)*(0.43+0.57*wall));
        ` : ""}
      `);
  };
  material.customProgramCacheKey = () => oldKey + (distant ? ":lunar-strata" : ":lunar-rime");
  return {
    setBiome(id) { cryo.value = Number(id === "cryo"); },
    setTier(value) { tier.value = value === "low" ? 0 : value === "balanced" ? 1 : 2; },
  };
}
