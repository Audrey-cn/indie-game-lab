import * as THREE from "three";
import { LUNAR_GRAVITY } from "../simulation/lunar-rules.mjs";

export const CUT_START = 0.33;
export const CUT_END = 0.78;
const DEPTH = 0.12;
const SIDES = 18;
const PRECISION_RADIUS = 0.054;
const RAPID_RADIUS = 0.084;

const cutWall = new THREE.MeshStandardMaterial({
  color: 0x455952, roughness: 0.91, side: THREE.DoubleSide, vertexColors: true,
});
const coreMaterial = new THREE.MeshPhysicalMaterial({
  color: 0xaef6de, emissive: 0x4ae8c2, emissiveIntensity: 1.15, roughness: 0.22,
  clearcoat: 0.85, clearcoatRoughness: 0.12, envMapIntensity: 1.45, flatShading: true, toneMapped: false,
});
const fragmentGeometry = new THREE.DodecahedronGeometry(1, 0);
const coreGeometry = new THREE.CylinderGeometry(1, 0.78, 1, 10);
const clamp01 = value => THREE.MathUtils.clamp(value, 0, 1);

function buildWall(center, radius, topAt) {
  const positions = [];
  const colors = [];
  const color = new THREE.Color();
  const rings = [];
  for (let side = 0; side < SIDES; side++) {
    const angle = side / SIDES * Math.PI * 2;
    const x = radius * Math.cos(angle), z = radius * Math.sin(angle);
    const nick = Math.sin(side * 4.17) * radius * 0.06;
    const y = (topAt(center.x + x, center.z + z) ?? center.y - 0.07) - center.y;
    rings.push([x, y, z, nick]);
  }
  function add(x, y, z, gray) {
    positions.push(x, y, z);
    color.setRGB(gray * 0.82, gray, gray * 0.94);
    colors.push(color.r, color.g, color.b);
  }
  for (let side = 0; side < SIDES; side++) {
    const [ax, ay, az, aNick] = rings[side];
    const [bx, by, bz, bNick] = rings[(side + 1) % SIDES];
    const lip = 0.70 + Math.sin(side * 5.2) * 0.16;
    const topA = Math.max(-DEPTH + 0.014, ay + aNick);
    const topB = Math.max(-DEPTH + 0.014, by + bNick);
    add(ax * 1.055, topA, az * 1.055, lip);
    add(bx * 1.055, topB, bz * 1.055, lip);
    add(bx * 0.92, -DEPTH, bz * 0.92, 0.16);
    add(ax * 1.055, topA, az * 1.055, lip);
    add(bx * 0.92, -DEPTH, bz * 0.92, 0.16);
    add(ax * 0.92, -DEPTH, az * 0.92, 0.16);
    add(ax * 0.92, -DEPTH, az * 0.92, 0.19);
    add(bx * 0.92, -DEPTH, bz * 0.92, 0.19);
    add(0, -DEPTH * 1.06, 0, 0.13);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

// A small fixed budget per site, shared across replays. None of these meshes are
// raycast targets or collision fixtures. The local terrain may slope under the tailings.
function buildResidue(marker, tint, height) {
  const residue = new THREE.Group();
  residue.name = "spent-vein";
  residue.visible = false;
  marker.add(residue);
  const origin = marker.position;
  const ground = (x, z) => height(origin.x + x, origin.z + z) - origin.y;
  const face = [], colors = [];
  const dark = new THREE.Color(tint).multiplyScalar(0.26);
  const gray = new THREE.Color(0x34353a);
  function vertex(point, color) {
    face.push(...point);
    colors.push(color.r, color.g, color.b);
  }
  // Uneven, oblique break planes. Leave the centre open so the bore is readable.
  for (let j = 0; j < 9; j++) {
    const a = j * 2.39996 + origin.x;
    const distance = 0.164 + (j % 3) * 0.048;
    const x = distance * Math.cos(a), z = distance * Math.sin(a);
    const y = ground(x, z), rise = 0.115 + 0.075 * (1 + Math.sin(4.15 * j));
    const crown = [x * 1.13, y + rise, z * 1.13];
    const ends = [];
    for (let k = 0; k < 5; k++) {
      const phase = a + k * 2 * Math.PI / 5;
      const dx = 0.063 * Math.cos(phase), dz = 0.063 * Math.sin(phase);
      ends.push([[x + dx, y - 0.027, z + dz],
        [crown[0] + dx * 0.72, crown[1] - 0.055 + Math.sin(phase * 3.3) * 0.041, crown[2] + dz * 0.72]]);
    }
    for (let k = 0; k < ends.length; k++) {
      const [low, high] = ends[k], [next, crest] = ends[(k + 1) % ends.length];
      vertex(low, gray); vertex(high, dark); vertex(next, gray);
      vertex(next, gray); vertex(high, dark); vertex(crest, dark);
      vertex(crest, dark); vertex(high, dark); vertex(crown, dark);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(face, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const roots = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.72, flatShading: true, emissive: 0xb02e11, emissiveIntensity: 0,
  }));
  roots.name = "cleaved-roots";
  roots.receiveShadow = true;
  const pit = new THREE.Mesh(new THREE.CylinderGeometry(0.132, 0.060, 0.063, 15, 1, true),
    new THREE.MeshStandardMaterial({ color: 0x272632, roughness: 0.99, side: THREE.BackSide }));
  pit.name = "core-socket";
  pit.position.y = 0.041;
  const floor = new THREE.Mesh(new THREE.CircleGeometry(0.067, 15), new THREE.MeshBasicMaterial({color:0x0e0e15}));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.031;
  pit.add(floor);
  const spill = new THREE.InstancedMesh(fragmentGeometry, new THREE.MeshStandardMaterial({
    roughness: 0.94, flatShading: true,
  }), 44);
  spill.name = "spent-talus";
  spill.receiveShadow = true;
  const pose = new THREE.Object3D();
  for (let j = 0; j < spill.count; j++) {
    const a = j * 2.39996 + origin.z;
    const r = j < 22 ? 0.141 + (j % 4) * 0.009 : 0.31 + 0.19 * (1 + Math.sin(j * 13.16));
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const size = 0.021 + (j % 5) * 0.007;
    pose.position.set(x, ground(x, z) + (j < 22 ? 0.05 : size * 0.33), z);
    pose.scale.set(size * 1.35, size * 0.73, size);
    pose.rotation.set(0.2, Math.PI / 2 - a, 0.31 * Math.sin(a));
    pose.updateMatrix();
    spill.setMatrixAt(j, pose.matrix);
    spill.setColorAt(j, j % 3 === 0 ? dark : gray);
  }
  residue.add(roots, pit, spill);
  return { residue, roots };
}

export function createBore(scene, material, edge, surface, topAt, { marker, shards, tint, height }) {
  const heat = { value: 0 };
  const radius = { value: 0 };
  material.onBeforeCompile = shader => {
    shader.uniforms.borePosition = { value: surface };
    shader.uniforms.boreRadius = radius;
    shader.uniforms.fractureHeat = heat;
    shader.vertexShader = "varying vec3 boreWorld;\n" + shader.vertexShader.replace("#include <begin_vertex>",
      "#include <begin_vertex>\nboreWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    shader.fragmentShader = `uniform vec3 borePosition;
      uniform float boreRadius;
      uniform float fractureHeat;
      varying vec3 boreWorld;
      ${shader.fragmentShader.replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>
        vec3 rockFromBore = boreWorld - borePosition;
        if (rockFromBore.y > -${DEPTH.toFixed(2)} && length(rockFromBore.xz) < boreRadius) discard;`)}`;
    // Emission follows the baked growth gradient rather than a uniform neon
    // wash. Keep the existing scan/bit intensity and hole clipping uniforms.
    shader.fragmentShader = shader.fragmentShader.replace("#include <emissivemap_fragment>", `
      #include <emissivemap_fragment>
      totalEmissiveRadiance *= smoothstep(0.18, 1.04, vColor.r) * 1.14;
      if (fractureHeat > 0.002) {
        vec3 q = boreWorld - borePosition;
        vec2 fault = vec2(q.x + q.z * 0.45, q.z - q.x * 0.61);
        fault += 0.019 * sin(q.y * vec2(36., 63.)) + 0.005 * sin(q.y * vec2(134., 169.));
        float d = min(abs(fault.x), abs(fault.y));
        float seam = 1. - smoothstep(0.0025, 0.007 + fwidth(d), d);
        float front = 1. - smoothstep(0.0, 0.15, length(q) - fractureHeat * 0.84);
        totalEmissiveRadiance += vec3(1.94, 0.71, 0.23) * seam * front * min(1., fractureHeat * 5.);
      }
    `);
  };
  material.customProgramCacheKey = () => "lunar-bore-zoned";
  edge.uniforms.borePosition = { value: surface };
  edge.uniforms.boreRadius = radius;
  edge.vertexShader = "varying vec3 boreWorld;\n" + edge.vertexShader.replace("void main() {", `void main() {
    boreWorld = (modelMatrix * vec4(position, 1.0)).xyz;`);
  edge.fragmentShader = `uniform vec3 borePosition;
    uniform float boreRadius;
    varying vec3 boreWorld;
    ${edge.fragmentShader.replace("void main() {", `void main() {
      vec3 rockFromBore = boreWorld - borePosition;
      if (rockFromBore.y > -${DEPTH.toFixed(2)} && length(rockFromBore.xz) < boreRadius) discard;`)}`;
  const wall = new THREE.Mesh(buildWall(surface, RAPID_RADIUS, topAt), cutWall);
  wall.position.copy(surface);
  wall.visible = false;
  wall.receiveShadow = true;
  scene.add(wall);

  const { residue, roots } = buildResidue(marker, tint, height);
  const pieces = shards.map(shard => ({ shard, y: shard.position.y, scale: shard.scale.y, bank: shard.rotation.z }));
  let targetRadius = 0, fracture = 0, release = 0, segment = 0, cooldown = 0;
  function record(progress, mode) {
    const fraction = clamp01((progress - CUT_START) / (CUT_END - CUT_START));
    const maximum = mode === "rapid" ? RAPID_RADIUS : PRECISION_RADIUS;
    targetRadius = Math.max(targetRadius, maximum * Math.pow(fraction, 0.55));
    fracture = Math.max(fracture, fraction);
    release = Math.max(release, clamp01((progress - CUT_END) / (1 - CUT_END)));
    const next = Number(fracture > 0.24) + Number(fracture > 0.5) + Number(fracture > 0.83);
    if (next > segment) {
      segment = next;
      return segment;
    }
    return 0;
  }
  function update(dt, recovered = false, cutting = false) {
    radius.value = THREE.MathUtils.damp(radius.value, targetRadius, 15, dt);
    wall.visible = !recovered && radius.value > 0.006 && release < 0.22;
    const ratio = radius.value / RAPID_RADIUS;
    wall.scale.set(ratio, Math.min(1, 0.4 + ratio), ratio);
    heat.value = THREE.MathUtils.damp(heat.value, cutting ? fracture : 0, cutting ? 18 : 3, dt);
    if (recovered) {
      if (!residue.visible) {
        for (const { shard } of pieces) shard.visible = false;
        residue.visible = true;
        cooldown = 4.6;
      }
      cooldown = Math.max(0, cooldown - dt);
      roots.material.emissiveIntensity = 1.65 * (cooldown / 4.6) ** 2;
      return;
    }
    if (!fracture) return;
    // Shoulders cleave outwards in groups. Keep the bit seated in the central
    // column until the core is secure; only then can its two remaining slabs fall.
    for (const [i, {shard, y, scale, bank}] of pieces.entries()) {
      const tier = (i % 3) * 0.29;
      const loss = i ? 0.72 * THREE.MathUtils.smootherstep(fracture, 0.17 + tier, 0.3 + tier)
        : segment * 0.023 + 0.33 * THREE.MathUtils.smootherstep(release, 0.16, 0.4)
          + 0.43 * THREE.MathUtils.smootherstep(release, 0.52, 0.81);
      shard.scale.y = scale * (1 - loss);
      shard.position.y = y - 0.319 * scale * loss;
      shard.rotation.z = bank + (i ? Math.sign(bank) * loss * 0.54 : release * 0.19);
    }
  }
  function reset() {
    targetRadius = radius.value = heat.value = fracture = release = segment = cooldown = 0;
    roots.material.emissiveIntensity = 0;
    residue.visible = wall.visible = false;
    for (const {shard, y, scale, bank} of pieces) {
      shard.visible = true;
      shard.scale.y = scale;
      shard.position.y = y;
      shard.rotation.z = bank;
    }
  }
  function warm(visible) {
    wall.visible = visible;
    wall.frustumCulled = !visible;
  }
  return { record, update, reset, warm, residue, get fracture() { return fracture; }, get radius() { return radius.value; } };
}

export function createMiningEffects(scene, height) {
  const chunks = new THREE.InstancedMesh(fragmentGeometry, new THREE.MeshStandardMaterial({
    color: 0xb5b7a4, roughness: 0.82, flatShading: true,
  }), 108);
  chunks.name = "cutting-chips";
  chunks.count = 0;
  chunks.setColorAt(0, new THREE.Color(0xffffff));
  chunks.frustumCulled = false;
  chunks.receiveShadow = true;
  chunks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(chunks);
  // Hot carbide-bit cutting sparks in HDR space (triggers selective Bloom pass).
  const sparkGeometry = new THREE.BoxGeometry(0.006, 0.006, 0.042);
  const sparks = new THREE.InstancedMesh(sparkGeometry, new THREE.MeshBasicMaterial({
    color: new THREE.Color().setRGB(1.82, 1.29, 0.67), toneMapped: false,
  }), 48);
  sparks.count = 0;
  sparks.frustumCulled = false;
  sparks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(sparks);
  const core = new THREE.Group();
  core.visible = false;
  scene.add(core);
  const intact = new THREE.Mesh(coreGeometry, coreMaterial);
  intact.scale.set(0.038, 0.118, 0.038);
  const broken = new THREE.Group();
  for (const [x, y, z, size] of [[-0.020, -0.032, 0, 0.030], [0.017, -0.025, 0.008, 0.021], [0.007, 0.014, -0.012, 0.026]]) {
    const piece = new THREE.Mesh(fragmentGeometry, coreMaterial);
    piece.scale.set(size, size * 1.32, size * 0.86);
    piece.position.set(x, y, z);
    broken.add(piece);
  }
  core.add(intact, broken);
  // Dynamic flickering HDR cutting-arc PointLight + soft feathered vapor puffs & crisp thin resonance rings at the drill bite
  const arcLight = new THREE.PointLight(0xffb464, 0, 2.6, 2);
  scene.add(arcLight);
  const puffCanvas = document.createElement("canvas");
  puffCanvas.width = puffCanvas.height = 64;
  const pCtx = puffCanvas.getContext("2d");
  const pGrad = pCtx.createRadialGradient(32, 32, 3, 32, 32, 30);
  pGrad.addColorStop(0, "rgba(215, 192, 162, 0.48)");
  pGrad.addColorStop(0.38, "rgba(161, 155, 144, 0.22)");
  pGrad.addColorStop(0.75, "rgba(133, 128, 123, 0.04)");
  pGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
  pCtx.fillStyle = pGrad;
  pCtx.fillRect(0, 0, 64, 64);
  const puffTex = new THREE.CanvasTexture(puffCanvas);
  const dustRings = Array.from({ length: 3 }, () => {
    const mat = new THREE.MeshBasicMaterial({
      map: puffTex, transparent: true, opacity: 0, side: THREE.DoubleSide,
      depthWrite: false, blending: THREE.NormalBlending, toneMapped: true,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.22), mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.visible = false;
    scene.add(mesh);
    return { mesh, mat };
  });
  let arcIntensity = 0;
  let cutClock = 0;
  const arcPos = new THREE.Vector3();
  const transform = new THREE.Object3D();
  const sparkDir = new THREE.Vector3();
  const sparkForward = new THREE.Vector3(0, 0, 1);
  const tint = new THREE.Color();
  const chipList = [];
  const sparkList = [];
  let emission = 0;
  let sparkEmission = 0;
  let sequence = 0;
  function shed(position, segment, color) {
    for (let i = 0; i < 6; i++) {
      const angle = (segment * 6 + i) * 2.399963;
      const speed = 0.24 + 0.35 * (i % 4) / 3;
      if (chipList.length === chunks.instanceMatrix.count) chipList.shift();
      chipList.push({
        x: position.x + Math.cos(angle) * 0.11, y: position.y - 0.08 * segment,
        z: position.z + Math.sin(angle) * 0.11,
        vx: Math.cos(angle) * speed, vy: 0.41 + 0.11 * i, vz: Math.sin(angle) * speed,
        size: 0.024 + (i % 3) * 0.011, turn: angle, color,
      });
    }
  }
  function emit(position, rapid, dt) {
    arcPos.copy(position);
    arcIntensity = Math.min(1, arcIntensity + dt * 14);
    cutClock += dt * (rapid ? 2.8 : 1.9);
    emission += dt * (rapid ? 40 : 25);
    while (emission >= 1) {
      emission--;
      const i = sequence++;
      const angle = i * 2.399963;
      const jitter = 0.5 + 0.5 * Math.sin(i * 81.713);
      const speed = (0.27 + jitter * 0.63) * (rapid ? 1.34 : 1);
      if (chipList.length === chunks.instanceMatrix.count) chipList.shift();
      chipList.push({
        x: position.x + Math.cos(angle) * 0.045, y: position.y + 0.019, z: position.z + Math.sin(angle) * 0.045,
        vx: Math.cos(angle) * speed, vy: 0.28 + jitter * 0.86, vz: Math.sin(angle) * speed,
        size: (0.0037 + jitter ** 2 * 0.013) * (rapid ? 1.26 : 1),
        turn: angle, tint: 0.42 + jitter * 0.52,
      });
    }
    sparkEmission += dt * (rapid ? 58 : 34);
    while (sparkEmission >= 1) {
      sparkEmission--;
      const i = sequence++;
      const angle = i * 2.399963 + 0.7;
      const jitter = 0.5 + 0.5 * Math.cos(i * 53.17);
      const speed = (0.72 + jitter * 1.35) * (rapid ? 1.28 : 1);
      if (sparkList.length === sparks.instanceMatrix.count) sparkList.shift();
      sparkList.push({
        x: position.x + Math.cos(angle) * 0.025, y: position.y + 0.028, z: position.z + Math.sin(angle) * 0.025,
        vx: Math.cos(angle) * speed, vy: 0.56 + jitter * 1.05, vz: Math.sin(angle) * speed,
        life: 0, maxLife: 0.20 + jitter * 0.26,
      });
    }
  }
  function update(dt) {
    arcIntensity = Math.max(0, arcIntensity - dt * 6.5);
    if (arcIntensity > 0.02) {
      arcLight.position.set(arcPos.x, arcPos.y + 0.08, arcPos.z);
      arcLight.intensity = arcIntensity * (1.38 + Math.sin(cutClock * 38) * 0.51);
      for (let i = 0; i < dustRings.length; i++) {
        const phase = (cutClock + i / dustRings.length) % 1;
        const { mesh, mat } = dustRings[i];
        mesh.visible = true;
        mesh.position.set(arcPos.x + phase*0.12*Math.cos(i*2.4), arcPos.y + 0.020 + phase * 0.070, arcPos.z + phase*0.12*Math.sin(i*2.4));
        mesh.scale.setScalar(0.47 + phase * 1.4);
        mat.opacity = arcIntensity * Math.sin(phase * Math.PI) * 0.24;
      }
    } else {
      arcLight.intensity = 0;
      for (const { mesh } of dustRings) mesh.visible = false;
    }
    for (const [i, chip] of chipList.entries()) {
      if (chip.vy || chip.vx || chip.vz) {
        chip.vy -= LUNAR_GRAVITY * dt;
        chip.x += chip.vx * dt;
        chip.y += chip.vy * dt;
        chip.z += chip.vz * dt;
        chip.turn += dt * (5 + chip.size * 70);
        const ground = height(chip.x, chip.z) + chip.size * 0.72;
        if (chip.y <= ground) {
          chip.y = ground;
          if (chip.vy < -0.66) {
            chip.vy *= -0.23;
            chip.vx *= 0.55;
            chip.vz *= 0.55;
          } else {
            chip.vx = chip.vy = chip.vz = 0;
          }
        }
      }
      transform.position.set(chip.x, chip.y, chip.z);
      transform.rotation.set(chip.turn, chip.turn * 0.62, 0.42);
      transform.scale.set(chip.size, chip.size * 0.62, chip.size * 0.85);
      transform.updateMatrix();
      chunks.setMatrixAt(i, transform.matrix);
      if (chip.color !== undefined) tint.setHex(chip.color);
      else tint.setScalar(chip.tint);
      chunks.setColorAt(i, tint);
    }
    chunks.count = chipList.length;
    if (chunks.count) {
      chunks.instanceMatrix.needsUpdate = true;
      chunks.instanceColor.needsUpdate = true;
    }
    let alive = 0;
    for (let i = 0; i < sparkList.length; i++) {
      const s = sparkList[i];
      s.life += dt;
      if (s.life >= s.maxLife) continue;
      s.vy -= LUNAR_GRAVITY * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      const fade = 1 - s.life / s.maxLife;
      transform.position.set(s.x, s.y, s.z);
      sparkDir.set(s.vx, s.vy, s.vz);
      if (sparkDir.lengthSq() > 0.0001) {
        sparkDir.normalize();
        transform.quaternion.setFromUnitVectors(sparkForward, sparkDir);
      }
      transform.scale.set(fade, fade, 0.65 + fade * 1.25);
      transform.updateMatrix();
      sparks.setMatrixAt(alive, transform.matrix);
      sparkList[alive++] = s;
    }
    sparkList.length = alive;
    sparks.count = alive;
    if (alive) sparks.instanceMatrix.needsUpdate = true;
  }
  function showCore(position, rapid, fraction) {
    core.visible = true;
    intact.visible = !rapid;
    broken.visible = rapid;
    core.scale.setScalar(THREE.MathUtils.lerp(0.46, 1, clamp01(fraction)));
    core.position.copy(position);
    core.position.y -= 0.054 * core.scale.y;
  }
  function reset() {
    core.visible = false;
    arcIntensity = 0;
    arcLight.intensity = 0;
    for (const { mesh } of dustRings) mesh.visible = false;
    chipList.length = chunks.count = sparkList.length = sparks.count = sequence = 0;
    emission = sparkEmission = 0;
  }
  function warm(visible) {
    chunks.count = visible ? 1 : 0;
    sparks.count = visible ? 1 : 0;
    core.visible = visible;
    intact.frustumCulled = !visible;
  }
  return { core, emit, shed, update, showCore, reset, warm, get chipCount() { return chipList.length; } };
}
