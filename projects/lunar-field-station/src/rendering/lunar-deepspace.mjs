// Exposure-compressed synthetic catalogue: temperature bins approximate
// stellar chromaticity in linear sRGB. This is not an ephemeris or star map.
export const STAR_DENSITY = Object.freeze({ low: 1, balanced: 2, high: 3 });
const plane = [-0.52, 0.788, 0.329];
const length = Math.hypot(...plane);
export const stellarBandNormal = Object.freeze(plane.map(component => component / length));
const normalized = stellarBandNormal.map(n => n.toFixed(7)).join(", ");

export const spaceShader = /* glsl */ `
  uniform float skyLayers;

  float stellarHash(vec3 p) {
    p = fract(p * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yzx + 19.19);
    return fract((p.x + p.y) * p.z);
  }

  float dustNoise(vec2 uv) {
    vec2 cell = floor(uv), f = fract(uv);
    f = f*f*(3.0-2.0*f);
    return mix(mix(stellarHash(vec3(cell,11.3)),stellarHash(vec3(cell+vec2(1,0),11.3)),f.x),
               mix(stellarHash(vec3(cell+vec2(0,1),11.3)),stellarHash(vec3(cell+vec2(1,1),11.3)),f.x),f.y);
  }

  vec3 stellarTemperature(float t) {
    // Most detected stars are neutral; the small hot/cool minorities give color.
    if (t < 0.09) return mix(vec3(0.60,0.75,1), vec3(0.81,0.88,1), t / 0.09); // O/B
    if (t < 0.43) return mix(vec3(0.83,0.90,1), vec3(1,0.98,0.94), (t-0.09)/0.34); // A/F
    if (t < 0.84) return mix(vec3(1,0.97,0.87), vec3(1,0.79,0.55), (t-0.43)/0.41); // G/K
    return mix(vec3(1,0.78,0.58),vec3(1,0.60,0.40),(t-0.84)/0.16); // M
  }

  vec3 starLayer(vec2 angles, vec2 px, vec2 lattice, float salt, vec2 magRange, float occupancy) {
    vec2 latticePos = angles*lattice;
    vec2 cell = floor(latticePos);
    vec3 key = vec3(mod(cell.x,lattice.x),cell.y,salt);
    if (stellarHash(key) > occupancy) return vec3(0);
    vec2 point = 0.18+0.64*vec2(stellarHash(key+3.17),stellarHash(key+8.49));
    float magnitude = mix(magRange.x, magRange.y, sqrt(stellarHash(key+6.82)));
    // Pogson's magnitude law, compressed for a long-exposure game camera.
    float flux = exp2(-1.32877 * magnitude);
    float distancePx = length((fract(latticePos)-point)/max(px*lattice, vec2(0.012)));
    float bright = 1.0-smoothstep(0.6,3.0,magnitude);
    float airyCore = 1.0-smoothstep(0.16, 0.91+bright*0.28, distancePx);
    float airyWing = 0.057*bright * exp(-0.72*distancePx*distancePx);
    return stellarTemperature(stellarHash(key+18.37)) * (airyCore+airyWing)*flux;
  }

  vec3 spaceRadiance(vec3 ray, float exposure, float solarClear) {
    vec2 uv = vec2(fract(0.5+atan(ray.x,-ray.z)*0.15915494),0.5+asin(clamp(ray.y,-1.0,1.0))*0.31830989);
    // Angular differentials from the ray, not the wrapping longitude.
    float radPixel = clamp(max(length(dFdx(ray)),length(dFdy(ray))),0.00018,0.012);
    vec2 px = radPixel*vec2(0.15915494/max(0.44,length(ray.xz)),0.31830989);
    vec3 galacticNorth = vec3(${normalized});
    float galacticLat = dot(ray,galacticNorth)-0.017;
    float galacticLong = dot(ray,vec3(0.61,0.25,0.75));
    float solarWeight = mix(0.36,1.0,solarClear);
    vec3 sky = vec3(0.00032,0.00040,0.00055);
    if (abs(galacticLat) < 0.27) {
      vec2 dustCoord = vec2(galacticLong*9.0,galacticLat*23.0);
      float shape = dustNoise(dustCoord*0.48+1.3);
      float fold = galacticLat+0.031*(shape-0.5);
      float cloud = exp(-fold*fold*127.0);
      float laneA = exp(-abs(fold+0.011+0.026*(shape-0.5)+0.012*sin(galacticLong*18.0))*81.0);
      float laneB = exp(-abs(fold-0.034+0.015*sin(galacticLong*14.0+1.7))*98.0);
      float darkLane = 1.0-0.59*laneA-0.30*laneB;
      float filament = dustNoise(dustCoord+vec2(shape*1.15,0));
      if (skyLayers > 1.5) filament = 0.73*filament+0.27*dustNoise(dustCoord*2.7+2.13);
      float galacticCenter = galacticLong-0.39;
      float silver = smoothstep(0.15,0.9,shape)*exp(-3.4*galacticCenter*galacticCenter);
      vec3 dustTint = mix(vec3(0.67,0.76,0.89),vec3(0.96,0.88,0.77),silver*0.70);
      sky += dustTint*cloud*darkLane*(0.0034+0.021*filament)*solarWeight*mix(0.67,1.20,exposure);
    }
    float horizon = smoothstep(-0.027,0.064,ray.y);
    if (horizon > 0.0 && solarClear > 0.01) {
      vec3 starlight = starLayer(uv,px,vec2(96.,48.),2.7,vec2(-0.45,3.0),0.095)*0.26;
      if (skyLayers > 1.5) starlight += starLayer(uv,px,vec2(198.,99.),7.3,vec2(1.8,5.3),0.23)*0.37;
      if (skyLayers > 2.5) starlight += starLayer(uv,px,vec2(294.,147.),8.1,vec2(3.4,7.3),0.31)*0.42;
      sky += starlight*horizon*solarClear*mix(0.40,1.0,exposure);
    }
    return sky;
  }
`;

const smooth = (x, min, max) => {
  const t = Math.max(0, Math.min(1, (x - min) / (max - min)));
  return t*t*(3-2*t);
};

// Offset broken terrace scarps within the upper wall only. Add to the backdrop
// height, never to the drivable heightfield or physics support index.
export function terraceRelief(radial, bearing, seed) {
  const mask = smooth(radial, 0.38, 0.49) * (1 - smooth(radial, 0.88, 1.01));
  if (!mask) return 0;
  const buckle = 0.022 * Math.sin(bearing * 5 + seed * 1.40)
    + 0.015 * Math.sin(bearing * 11 - seed * 0.72);
  const r = radial + buckle;
  const shelf = (start, end) => smooth(r, start - 0.011, start + 0.012)
    * (1 - smooth(r, end - 0.024, end + 0.021));
  const falloff = 0.69 + 0.31 * Math.cos(bearing * 4 - seed);
  return mask * falloff * (0.023 * shelf(0.53, 0.625)
    - 0.021 * shelf(0.645, 0.73) + 0.033 * shelf(0.755, 0.85));
}
