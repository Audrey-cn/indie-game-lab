import { createHardwareBatch } from "./lunar-field-details.mjs";
import { cautionTape } from "../rendering/lunar-trim-sheet.mjs";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";

/**
 * Optional Hero Asset Pipeline (GLTF/GLB + Draco) for 80/20 hybrid web production:
 * Keeps procedural terrain/rocks/tracks lightweight while allowing any artist or TA
 * to hot-swap Hero models (Rover chassis, Hero Crystals) via URL params or console API:
 *   ?heroRover=./assets/hero-rover.glb&dracoDecoder=./draco/
 *   window.__lunarHeroAssets.loadInto(targetGroup, "./rover.glb", { targetHeight: 1.05 })
 */
export function createHeroAssetPipeline({ dracoDecoderPath = null } = {}) {
  const loader = new GLTFLoader();
  let draco = null;
  if (dracoDecoderPath) {
    draco = new DRACOLoader();
    draco.setDecoderPath(dracoDecoderPath);
    loader.setDRACOLoader(draco);
  }

  async function loadNormalized(url, { targetHeight = 1.0, castShadow = true, receiveShadow = true } = {}) {
    const gltf = await loader.loadAsync(url);
    const root = gltf.scene || gltf.scenes?.[0];
    if (!root) throw new Error(`Empty GLB scene: ${url}`);
    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const maxDim = Math.max(size.y, 0.0001);
    const scale = targetHeight / maxDim;
    root.scale.setScalar(scale);
    root.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
    root.traverse(obj => {
      if (!obj.isMesh) return;
      obj.castShadow = castShadow;
      obj.receiveShadow = receiveShadow;
    });
    const wrapper = new THREE.Group();
    wrapper.name = `hero-asset:${url}`;
    wrapper.add(root);
    return { wrapper, gltf, originalSize: size };
  }

  async function attachFromUrlParams({ rover, onLoaded } = {}) {
    const params = new URLSearchParams(location.search);
    const dracoPath = params.get("dracoDecoder");
    if (dracoPath && !draco) {
      draco = new DRACOLoader();
      draco.setDecoderPath(dracoPath);
      loader.setDRACOLoader(draco);
    }
    const roverUrl = params.get("heroRover");
    if (roverUrl && rover) {
      try {
        const { wrapper } = await loadNormalized(roverUrl, { targetHeight: 1.02 });
        wrapper.position.y = 0.24;
        rover.add(wrapper);
        onLoaded?.("rover", wrapper);
      } catch (err) {
        console.warn("[lunar-hero-assets] Failed to load heroRover GLB; keeping procedural rover.", err);
      }
    }
  }

  return { loadNormalized, attachFromUrlParams };
}

// Static pole fittings are baked by finish with the rest of the fixture.
// The terminal is separate from the lamp so the cage silhouettes against it.
export function addCagedLamp(batch, shell, alloy, emitter, scale = 1) {
  const { place, box } = batch;
  const cylinder = (mat, y, rt, rb, h, n = 8) =>
    place(new THREE.CylinderGeometry(rt * scale, rb * scale, h * scale, n), mat, 0, y * scale, 0);
  cylinder(shell, 0.076, 0.26, 0.316, 0.16);
  cylinder(alloy, 0.175, 0.102, 0.145, 0.08);
  cylinder(shell, 0.49, 0.054, 0.077, 0.60);
  cylinder(alloy, 0.64, 0.058, 0.068, 0.23);
  box(alloy, 0, 0.35 * scale, 0.083 * scale, 0.18 * scale, 0.226 * scale, 0.113 * scale);
  box(shell, 0, 0.35 * scale, 0.144 * scale, 0.14 * scale, 0.175 * scale, 0.013 * scale);
  box(emitter, 0, 0.39 * scale, 0.154 * scale, 0.076 * scale, 0.018 * scale, 0.008 * scale);
  cylinder(shell, 0.775, 0.158, 0.092, 0.082);
  cylinder(emitter, 0.891, 0.097, 0.105, 0.172, 12);
  cylinder(shell, 0.988, 0.12, 0.176, 0.055);
  cylinder(alloy, 1.027, 0.077, 0.111, 0.033);
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4, x = Math.sin(a) * scale, z = Math.cos(a) * scale;
    place(new THREE.CylinderGeometry(0.019 * scale, 0.022 * scale, 0.028 * scale, 6),
      alloy, x * 0.213, 0.169 * scale, z * 0.213);
    box(shell, x * 0.134, 0.888 * scale, z * 0.134, 0.013 * scale, 0.169 * scale, 0.013 * scale);
  }
  for (const y of [0.85, 0.921]) {
    place(new THREE.TorusGeometry(0.132 * scale, 0.006 * scale, 4, 8), shell, 0, y * scale, 0, Math.PI / 2);
  }
}

// The two banks articulate independently. Keeping the truss, sleeve and
// polished piston in hinge space means zero extra per-frame matrix updates.
export function addArrayTruss(batch, alloy, x, width, depth, y) {
  const { box, strut } = batch;
  const reach = width * 0.44, span = depth * 0.41;
  const r = Math.min(0.019, width * 0.021);
  for (const sign of [-1, 1]) {
    box(alloy, x + sign * reach, y, 0, r * 2, r * 2, span * 2);
    box(alloy, x, y, sign * span, 2 * reach, r * 2, r * 2);
    strut(alloy, [x - reach, y, sign * span], [x + reach, y, -sign * span], r * 0.52);
  }
  const root = [x, y - 0.14 * width, 0], end = [x, y, span];
  const midpoint = [x, y - 0.054 * width, span * 0.61];
  strut(alloy, [x, y, -span], root, r * 0.78);
  strut(alloy, root, midpoint, r * 1.61);
  strut(alloy, midpoint, end, r * 0.77);
  strut(alloy, [x - r * 3, root[1], 0], [x + r * 3, root[1], 0], r * 1.4);
}

// Tiled ceramic cladding, oxide grit and alignment stencils. The stage UVs
// wrap once; avoiding a sticker mesh keeps the markings stable at a distance.
export function serviceSkin() {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  const ceramic = ctx.createLinearGradient(0, 0, 0, 256);
  ceramic.addColorStop(0, "#c6c4bd");
  ceramic.addColorStop(0.16, "#f0f0e6");
  ceramic.addColorStop(0.78, "#dbdad5");
  ceramic.addColorStop(1, "#867b72");
  ctx.fillStyle = ceramic;
  ctx.fillRect(0, 0, 512, 256);
  for (let y = 0; y < 256; y += 32) {
    for (let x = y % 64 ? -32 : 0; x < 512; x += 64) {
      ctx.strokeStyle = "#29282c69";
      ctx.strokeRect(x, y, 64, 32);
      ctx.fillStyle = "#42362587";
      for (const dx of [3, 59]) for (const dy of [3, 27]) ctx.fillRect(x + dx, y + dy, 2, 2);
    }
  }
  for (const x of [0, 128, 256, 384]) {
    ctx.fillStyle = "#343b44";
    ctx.fillRect(x, 32, 59, 29);
    ctx.fillStyle = "#c95826";
    ctx.fillRect(x, 61, 121, 5);
    ctx.fillStyle = "#e9e5dc";
    ctx.font = "bold 17px monospace";
    ctx.fillText("SLN07", x + 4, 53);
    ctx.fillStyle = "#29262b";
    for (let i = 0; i < 6; i++) ctx.fillRect(x + 77, 165 + 4 * i, 35, 2);
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return new THREE.MeshStandardMaterial({ map, roughness: 0.53, metalness: 0.24, bumpMap: map, bumpScale: 0.003 });
}

function heatStainedBell() {
  // Revolved closed lip with baked heat colours instead of another texture.
  const profile = [
    [0.105, 0.38, 0x191920], [0.113, 0.22, 0x241e26], [0.233, -0.035, 0x332931],
    [0.244, -0.038, 0x29262e], [0.249, -0.026, 0x372e34], [0.227, 0.029, 0x764433],
    [0.193, 0.094, 0xb5704a], [0.154, 0.167, 0x774b67], [0.127, 0.231, 0x455b94],
    [0.121, 0.297, 0x7888a5], [0.150, 0.390, 0x907b63],
  ];
  const shell = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 20);
  const colors = [];
  for (let i = 0; i < shell.attributes.position.count; i++) {
    const color = new THREE.Color(profile[i % profile.length][2]);
    colors.push(...color.multiplyScalar(Math.floor(i / profile.length) % 2 ? 0.84 : 1).toArray());
  }
  shell.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  return shell;
}

export function dressLaunchSite(pad, vessel, tower, shell, orange, emitter) {
  const alloy = new THREE.MeshStandardMaterial({ color: 0xb4afaa, metalness: 0.69, roughness: 0.41 });
  const scorched = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.43, metalness: 0.54 });
  const deck = createHardwareBatch(pad);
  const vehicle = createHardwareBatch(vessel);
  const gantry = createHardwareBatch(tower);
  // Stance marks stay on the deck at liftoff. Only rigid vehicle parts move.
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2, phi = a + Math.PI / 4;
    deck.anchor(Math.cos(phi) * 2.45, 0.28, Math.sin(phi) * 2.45, a);
    addCagedLamp(deck, shell, alloy, emitter, 0.50);
    deck.anchor(0, 0, 0, a);
    deck.place(new THREE.CircleGeometry(0.196, 16), shell, 0, 0.362, 1.08, -Math.PI / 2);
    deck.place(new THREE.TorusGeometry(0.159, 0.011, 4, 16), alloy, 0, 0.368, 1.08, Math.PI / 2);
    deck.box(cautionTape(), 0, 0.289, 1.86, 0.74, 0.019, 0.142);
    for (const side of [-1, 1]) deck.box(alloy, side * 0.54, 0.292, 1.86, 0.034, 0.019, 0.85);
    vehicle.anchor(0, 0, 0, a);
    vehicle.place(new THREE.BoxGeometry(0.08, 1.25, 0.68), shell, 0, 0.92, 0.82, 0.24);
    vehicle.place(new THREE.BoxGeometry(0.10, 0.72, 0.12), orange, 0, 0.96, 1.12, 0.24);
    vehicle.place(new THREE.CylinderGeometry(0.093, 0.146, 0.052, 12), alloy, 0, -0.031, 1.08);
    vehicle.strut(alloy, [0, -0.006, 1.08], [0, 0.43, 0.83], 0.046);
    vehicle.strut(shell, [0, 0.296, 0.9], [0, 0.79, 0.625], 0.071);
    vehicle.strut(orange, [0, 0.28, 0.914], [0, 0.344, 0.878], 0.076);
    for (const side of [-1, 1]) {
      vehicle.strut(alloy, [0, 0.04, 1.05], [side * 0.24, 0.51, 0.615], 0.021);
    }
    gantry.anchor(0, 0, 0, a);
    gantry.box(orange, 0.28, 2.70, 0.28, 0.08, 5.4, 0.08);
    for (let lv = 0; lv < 5; lv++) {
      const y = 0.7 + lv * 1.1;
      gantry.box(alloy, 0, y, 0.28, 0.66, 0.07, 0.09);
      gantry.strut(orange, [-0.28, y - 0.67, 0.28], [0.28, y, 0.28], 0.023);
      gantry.strut(alloy, [0.28, y, 0.28], [-0.28, y + 0.37, 0.28], 0.019);
    }
  }
  vehicle.anchor(0, 0, 0, 0);
  for (const y of [0.55, 1.25, 2.15, 2.88]) {
    vehicle.place(new THREE.TorusGeometry(0.68 - (y - 0.375) * 0.0235, 0.029, 5, 24), shell, 0, y, 0, Math.PI / 2);
  }
  for (let i = 0; i < 3; i++) {
    const a = i * 2 * Math.PI / 3;
    const x = Math.cos(a) * 0.26, z = Math.sin(a) * 0.26;
    vehicle.place(heatStainedBell(), scorched, x, 0, z);
    for (const [y, radius] of [[-0.018, 0.241], [0.076, 0.203], [0.215, 0.132], [0.309, 0.13]]) {
      vehicle.place(new THREE.TorusGeometry(radius, 0.011, 4, 20), alloy, x, y, z, Math.PI / 2);
    }
  }
  gantry.finish();
  vehicle.finish();
  deck.finish();
}

// One additive shell: the inverse Fresnel term gives a soft central shaft
// plus a wider penumbra. No screen or depth texture and no second draw.
export function softBeam(color, scan = false) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { beamColor: { value: color }, pulseTime: { value: 0 }, gain: { value: 1 }, scan: { value: Number(scan) } },
    vertexShader: /* glsl */ `
      varying vec3 beamNormal;
      varying vec3 beamEye;
      varying float axial;
      void main() {
        vec4 p = modelViewMatrix * vec4(position, 1.0);
        beamEye = -p.xyz;
        beamNormal = normalMatrix * normal;
        axial = uv.y;
        gl_Position = projectionMatrix * p;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 beamNormal;
      varying vec3 beamEye;
      varying float axial;
      uniform vec3 beamColor;
      uniform float pulseTime, gain, scan;
      void main() {
        float facing = clamp(dot(normalize(beamNormal), normalize(beamEye)), 0.0, 1.0);
        float depth = mix(axial, 1.0 - axial, scan);
        float pulse = pow(0.5 + 0.5 * cos(19.0 * depth - pulseTime * 7.0), 10.0);
        float shaft = facing * facing;
        float halo = 0.18 * facing + 0.32 * shaft + 0.43 * shaft * shaft * shaft;
        float fade = 1.0 - smoothstep(0.02, 1.0, depth);
        float power = mix(0.73, 0.40 + 0.53 * pulse, scan) * fade;
        gl_FragColor = vec4(beamColor, gain * halo * power);
        #include <colorspace_fragment>
      }
    `,
  });
}

// Feather the animated landing ring with dusty broken edges, not a blue disc.
export function landingPowderMask() {
  const size = 96, data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = (x + 0.5) / 48 - 1, v = (y + 0.5) / 48 - 1;
    const radius = Math.hypot(u, v);
    const grain = Math.sin(Math.atan2(v, u) * 21 + Math.cos(v * 28)) * 0.17 + Math.cos(41 * u - v * 8) * 0.12;
    const alpha = THREE.MathUtils.smoothstep(radius, 0.42, 0.64) * (1 - THREE.MathUtils.smoothstep(radius, 0.64, 0.99));
    data[(y * size + x) * 4 + 1] = Math.round(alpha * (0.46 + grain) * 255);
  }
  const mask = new THREE.DataTexture(data, size, size);
  mask.needsUpdate = true;
  mask.minFilter = mask.magFilter = THREE.LinearFilter;
  return mask;
}
