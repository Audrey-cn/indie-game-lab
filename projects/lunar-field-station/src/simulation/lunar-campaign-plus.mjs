import { groundDustFan, surveyTicks } from "../rendering/lunar-field-optics.mjs";
import { createCaptionMux } from "../ui/lunar-terminal.mjs";
import * as THREE from "three";
import { goldBlanket } from "../rendering/lunar-trim-sheet.mjs";
import { dressLaunchSite, serviceSkin, softBeam } from "../world/lunar-hero-assets.mjs";

const TAU = Math.PI * 2;
const HALF_PI = Math.PI * 0.5;

// Spaced cleanly across the expanded 64m×64m (ARENA_LIMIT = 32m) lunar basin with zero bottlenecks!
const RELIC_DEFS = [
  {
    id: "blackbox",
    x: -16.5,
    z: -17.5,
    code: "RELIC-01 // APOLLO-X BLACK BOX",
    name: "静海前哨黑匣子",
    nameEn: "Tranquility Outpost Black Box",
    reward: 85,
    speaker: "林指挥官 // 轨道空间站 SELENE-HQ",
    speakerEn: "CMDR. LIN // ORBITAL STATION SELENE-HQ",
    log: "「7 号车，我们终于捕获到黑匣子残波！三年前的 X 级耀斑切断了静海电网……你的中继站正在重新点亮这片环形山。」",
    logEn: "\"Rover-07, we locked the black-box telemetry! The X-class flare killed the grid 3 years ago... your relay is bringing the crater back online.\"",
  },
  {
    id: "satellite",
    x: 22.5,
    z: 9.8,
    code: "RELIC-02 // ORBITAL SAT-04",
    name: "坠毁轨道卫星残骸",
    nameEn: "Crashed Orbital Satellite Core",
    reward: 110,
    speaker: "林指挥官 // 轨道空间站 SELENE-HQ",
    speakerEn: "CMDR. LIN // ORBITAL STATION SELENE-HQ",
    log: "「惊人的发现！卫星陀螺仪记录了深层氦-3 矿脉坐标，已将 110 矿币研究奖金同步汇入你的月面机库账户。」",
    logEn: "\"Remarkable! The gyro logs pinpoint deep Helium-3 pockets. Syncing +110 CR research bounty to your Hangar account.\"",
  },
  {
    id: "cryopod",
    x: -21.5,
    z: 19.5,
    code: "RELIC-03 // HELIUM-3 CRYO POD",
    name: "远古氦-3 低温结晶舱",
    nameEn: "Helium-3 Cryogenic Core Pod",
    reward: 150,
    speaker: "林指挥官 // 轨道空间站 SELENE-HQ",
    speakerEn: "CMDR. LIN // ORBITAL STATION SELENE-HQ",
    log: "「全部 3 处前代科考遗迹已破译完毕！这批超高纯度氦-3 样本足以支撑基地一整年运转，返航火箭已就绪！」",
    logEn: "\"All 3 predecessor relics decoded! This ultra-pure Helium-3 core can power the outpost for a full year. Ascent rocket standing by!\"",
  },
];

export function createCampaignPlus({
  scene,
  height,
  sun,
  roverRig,
  dataDestination,
  t,
  qaMode = false,
  onAwardCoins,
  onJuice,
  onRocketFinished,
}) {
  const group = new THREE.Group();
  group.name = "campaign-plus-world";
  scene.add(group);

  // --- Procedural Web Audio SFX ---
  let audioCtx = null;
  function ensureAudio() {
    if (qaMode) return null;
    const AC = window.AudioContext ?? window.webkitAudioContext;
    if (!AC) return null;
    if (!audioCtx) audioCtx = new AC();
    if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
    return audioCtx;
  }

  function playSonarSfx() {
    const ctx = ensureAudio();
    if (!ctx || ctx.state !== "running") return;
    const now = ctx.currentTime;
    for (const [freq, delay, gainPeak] of [[680, 0, 0.14], [1020, 0.12, 0.09], [1360, 0.24, 0.05]]) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + delay);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.18, now + delay + 0.45);
      g.gain.setValueAtTime(0.0001, now + delay);
      g.gain.exponentialRampToValueAtTime(gainPeak, now + delay + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + delay + 0.52);
      osc.connect(g).connect(ctx.destination);
      osc.start(now + delay);
      osc.stop(now + delay + 0.54);
    }
  }

  function playFlareAlarmSfx() {
    const ctx = ensureAudio();
    if (!ctx || ctx.state !== "running") return;
    const now = ctx.currentTime;
    for (let i = 0; i < 3; i++) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(420, now + i * 0.28);
      osc.frequency.linearRampToValueAtTime(640, now + i * 0.28 + 0.18);
      g.gain.setValueAtTime(0.0001, now + i * 0.28);
      g.gain.linearRampToValueAtTime(0.075, now + i * 0.28 + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.28 + 0.24);
      osc.connect(g).connect(ctx.destination);
      osc.start(now + i * 0.28);
      osc.stop(now + i * 0.28 + 0.26);
    }
  }

  function playImpactBoomSfx(vol = 0.24) {
    const ctx = ensureAudio();
    if (!ctx || ctx.state !== "running") return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(135, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.55);
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.58);
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.60);
  }

  function playRocketLiftoffSfx() {
    const ctx = ensureAudio();
    if (!ctx || ctx.state !== "running") return;
    const now = ctx.currentTime;
    const buf = ctx.createBuffer(1, ctx.sampleRate * 3.8, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < ch.length; i++) ch[i] = (Math.random() * 2 - 1);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const flt = ctx.createBiquadFilter();
    flt.type = "lowpass";
    flt.frequency.setValueAtTime(160, now);
    flt.frequency.exponentialRampToValueAtTime(1050, now + 1.5);
    flt.frequency.exponentialRampToValueAtTime(280, now + 3.7);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.24, now + 0.9);
    g.gain.exponentialRampToValueAtTime(0.001, now + 3.75);
    src.connect(flt).connect(g).connect(ctx.destination);
    src.start(now);
    src.stop(now + 3.8);
  }

  // =========================================================================
  // 1. LIVING BASE 3D STRUCTURES (Physically Hardware-Anchored!)
  // =========================================================================

  // 1A. Relay Laser Power Tether — Anchored EXACTLY from Relay Dish (ry + 1.48) to Base Receiver Mast (dataDestination)!
  const tetherGroup = new THREE.Group();
  tetherGroup.visible = false;
  const tetherMat = softBeam(new THREE.Color().setRGB(0.39, 0.66, 0.76), true);
  tetherMat.uniforms.gain.value = 0.32;
  const tetherBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 1, 8, 1, true), tetherMat);
  const relaySkyBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.14, 42, 10, 1, true), tetherMat);
  const nodeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(0.53, 0.75, 0.79), toneMapped: false });
  const startCouplerNode = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), nodeMat);
  const endCouplerNode = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), nodeMat);
  const pulseOrbs = Array.from({ length: 4 }, () => new THREE.Mesh(
    new THREE.SphereGeometry(0.034, 8, 6),
    new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(0.79, 0.60, 0.34), toneMapped: false }),
  ));
  tetherGroup.add(tetherBeam, relaySkyBeam, startCouplerNode, endCouplerNode, ...pulseOrbs);
  group.add(tetherGroup);

  // 1B. Observatory Hexagonal Sanctuary Dome (11.2m radius Solar Flare & Shield Recharge Safe Zone!)
  const domeUniforms = { uTime: { value: 0 }, uFlare: { value: 0 } };
  const domeMat = new THREE.ShaderMaterial({
    uniforms: domeUniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      varying vec3 vNormalW;
      varying vec3 vPosW;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vPosW = wp.xyz;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uFlare;
      varying vec3 vNormalW;
      varying vec3 vPosW;
      varying vec2 vUv;
      void main() {
        vec3 V = normalize(cameraPosition - vPosW);
        float fres = pow(1.0 - abs(dot(normalize(vNormalW), V)), 2.2);
        float gridX = smoothstep(0.90, 0.99, abs(sin(vUv.x * 62.83 + uTime * 0.4)));
        float gridY = smoothstep(0.90, 0.99, abs(sin(vUv.y * 31.41 - uTime * 0.8)));
        float pulse = 0.55 + 0.45 * sin(uTime * 3.0 - vUv.y * 10.0);
        vec3 baseCol = mix(vec3(0.43, 0.61, 0.70), vec3(0.89, 0.70, 0.47), uFlare * 0.51);
        float alpha = (fres * 0.094 + max(gridX, gridY) * 0.018) * (0.70 + 0.30 * pulse);
        gl_FragColor = vec4(baseCol * (1.2 + uFlare * 0.8), clamp(alpha, 0.0, 0.82));
      }
    `,
  });
  const obsDomeGroup = new THREE.Group();
  obsDomeGroup.visible = false;
  const obsDomeMesh = new THREE.Mesh(new THREE.SphereGeometry(11.2, 28, 18, 0, TAU, 0, HALF_PI), domeMat);
  const obsGroundRing = surveyTicks(11.2, { count:40, span:0.24, color:0xa5aaa7, opacity:0.61 });
  obsGroundRing.rotation.x = -HALF_PI;
  obsGroundRing.position.y = 0.08;
  obsDomeGroup.add(obsDomeMesh, obsGroundRing);
  group.add(obsDomeGroup);

  // 1C. Solar Charging Speedway
  const solarConduitGroup = new THREE.Group();
  solarConduitGroup.visible = false;
  const solarChevrons = Array.from({ length: 7 }, () => {
    const geo = new THREE.BufferGeometry().setAttribute("position",new THREE.Float32BufferAttribute([-0.14,0,0, 0.14,0,0, 0,0,0, 0,0.25,0],3));
    const m = new THREE.LineSegments(geo,new THREE.LineBasicMaterial({color:0xb1b6a5,transparent:true,opacity:0.64,depthWrite:false}));
    m.rotation.x = -HALF_PI;
    solarConduitGroup.add(m);
    return m;
  });
  group.add(solarConduitGroup);

  // =========================================================================
  // 2. [Q] GEOLOGICAL SONAR RING + 3 HIDDEN EXPEDITION RELICS
  // =========================================================================
  const sonarRing = surveyTicks(1,{count:32,span:0.11,color:0xa4bac0,opacity:0});
  const sonarRingMat = sonarRing.material;
  sonarRing.rotation.x = -HALF_PI;
  sonarRing.visible = false;
  group.add(sonarRing);

  const metalBodyMat = new THREE.MeshStandardMaterial({ color: 0x2c3948, metalness: 0.85, roughness: 0.25 });
  const darkTitaniumMat = new THREE.MeshStandardMaterial({ color: 0x454b52, metalness: 0.57, roughness: 0.53 });
  const goldFoilMat = goldBlanket();
  const aeroOrangeMat = new THREE.MeshStandardMaterial({ color: 0xd95b2b, metalness: 0.35, roughness: 0.38 });
  const bodyWhiteMat = new THREE.MeshStandardMaterial({ color: 0xe8eef3, metalness: 0.32, roughness: 0.26 });
  const relicBeaconMat = new THREE.MeshStandardMaterial({color:0xbb9c67, roughness:0.46, metalness:0.28, emissive:0x614523, emissiveIntensity:0.18});

  const relics = RELIC_DEFS.map(def => {
    const g = new THREE.Group();
    const gy = height(def.x, def.z);
    g.position.set(def.x, gy - 0.55, def.z);
    const hull = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.55, 0.72), goldFoilMat);
    hull.position.y = 0.28;
    hull.rotation.z = 0.14;
    const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.10, 0.22, 12), metalBodyMat);
    dish.position.set(0.15, 0.68, 0);
    dish.rotation.z = -0.35;
    const beacon = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.25, 0.06), relicBeaconMat);
    beacon.position.set(-0.28, 0.61, 0.28);
    beacon.visible = false;
    const ring = surveyTicks(1.61,{count:24,span:0.12,color:0xc1a274,opacity:0.58});
    ring.rotation.x = -HALF_PI;
    ring.position.y = 0.12;
    ring.visible = false;
    g.add(hull, dish, beacon, ring);
    group.add(g);
    return { ...def, group: g, beacon, ring, groundY: gy, revealed: false, collected: false };
  });

  // =========================================================================
  // 3. MICRO-METEORITE + HELIUM-3 IMPACT CORE
  // =========================================================================
  const meteorGroup = new THREE.Group();
  meteorGroup.visible = false;
  const meteorRock = new THREE.Mesh(
    new THREE.DodecahedronGeometry(0.52, 0),
    new THREE.MeshStandardMaterial({ color: 0x3b2820, emissive: 0xff621a, emissiveIntensity: 2.2, roughness: 0.45, metalness: 0.5 }),
  );
  const meteorTail = new THREE.Mesh(new THREE.CylinderGeometry(0.09,0.32,4.3,14,1,true),softBeam(new THREE.Color().setRGB(1.21,0.65,0.27)));
  meteorTail.position.y = 2.4;
  meteorGroup.add(meteorRock, meteorTail);
  group.add(meteorGroup);

  const meteorWarnRing = surveyTicks(2.1,{count:20,span:0.16,color:0xe3a086,opacity:0.72});
  meteorWarnRing.rotation.x = -HALF_PI;
  meteorWarnRing.visible = false;
  group.add(meteorWarnRing);

  const heliumCoreGroup = new THREE.Group();
  heliumCoreGroup.visible = false;
  const heliumCrystal = new THREE.Mesh(
    new THREE.DodecahedronGeometry(0.33, 0),
    new THREE.MeshStandardMaterial({color:0x89a5a1,roughness:0.36,metalness:0.26}),
  );
  heliumCrystal.position.y = 0.31;
  const heliumRing = surveyTicks(1.4,{count:16,span:0.09,opacity:0.47});
  heliumRing.rotation.x = -HALF_PI;
  heliumRing.position.y = 0.12;
  heliumCoreGroup.add(heliumCrystal, heliumRing);
  group.add(heliumCoreGroup);

  // =========================================================================
  // 4. HIGH-DETAIL AEROSPACE 3D ORBITAL CARGO ROCKET COMPLEX (Zero Clipping!)
  //    Placed at (13.8, -2.2): 8.8m+ away from every crystal & facility!
  // =========================================================================
  const rocketSite = { x: 13.8, z: -2.2 };
  const rocketBaseY = height(rocketSite.x, rocketSite.z);
  const rocketPadGroup = new THREE.Group();
  rocketPadGroup.position.set(rocketSite.x, rocketBaseY, rocketSite.z);

  // Octagonal Launch Concrete/Titanium Blast Deflector Deck + 4 Corner Beacons
  const padBase = new THREE.Mesh(new THREE.CylinderGeometry(2.55, 3.05, 0.28, 8), darkTitaniumMat);
  padBase.position.y = 0.14;
  const blastRing = new THREE.Mesh(new THREE.CylinderGeometry(1.38, 1.55, 0.34, 16), metalBodyMat);
  blastRing.position.y = 0.18;
  const blastPit = new THREE.Mesh(
    new THREE.CircleGeometry(1.18, 16),
    new THREE.MeshBasicMaterial({ color: 0x0b0f16 }),
  );
  blastPit.rotation.x = -HALF_PI;
  blastPit.position.y = 0.36;
  rocketPadGroup.add(padBase, blastRing, blastPit);

  const padBeaconMat = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(3.2, 1.6, 0.45), toneMapped: false });

  // Detailed Red/White Aerospace Lattice Umbilical Gantry Tower
  const towerGroup = new THREE.Group();
  towerGroup.position.set(-2.05, 0.24, 0);
  const towerBeacon = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), padBeaconMat);
  towerBeacon.position.y = 5.55;
  towerGroup.add(towerBeacon);

  // Two Retractable Cryogenic Fuel Umbilical Arms (pivot smoothly away on ignition!)
  const upperArmPivot = new THREE.Group();
  upperArmPivot.position.set(0.28, 4.15, 0);
  const upperArmBeam = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.14, 0.16), bodyWhiteMat);
  upperArmBeam.position.x = 0.68;
  const upperArmPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.32, 8), goldFoilMat);
  upperArmPipe.rotation.z = HALF_PI;
  upperArmPipe.position.set(0.66, -0.10, 0);
  upperArmPivot.add(upperArmBeam, upperArmPipe);

  const lowerArmPivot = new THREE.Group();
  lowerArmPivot.position.set(0.28, 2.25, 0);
  const lowerArmBeam = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.14, 0.18), aeroOrangeMat);
  lowerArmBeam.position.x = 0.62;
  lowerArmPivot.add(lowerArmBeam);
  towerGroup.add(upperArmPivot, lowerArmPivot);
  rocketPadGroup.add(towerGroup);

  // Multi-Stage Sculpted Orbital Ascent Vehicle (SLN-07)
  const rocketVessel = new THREE.Group();
  rocketVessel.position.y = 0.42;

  // Lower Propellant Stage + Structural Tank Ribs
  const tiles = serviceSkin();
  const stage1 = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.68, 2.55, 22), tiles);
  stage1.position.y = 1.65;
  rocketVessel.add(stage1);
  dressLaunchSite(rocketPadGroup, rocketVessel, towerGroup, darkTitaniumMat, aeroOrangeMat, padBeaconMat);
  // Gold MLI Thermal Interstage Collar + Aero Accent Stripe
  const interstage = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.62, 0.62, 22), goldFoilMat);
  interstage.position.y = 3.22;
  const upperCabin = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.58, 1.12, 22), tiles);
  upperCabin.position.y = 4.08;
  const cockpitViewport = new THREE.Mesh(
    new THREE.BoxGeometry(0.38, 0.16, 0.12),
    new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(0.45, 2.2, 2.8), toneMapped: false }),
  );
  cockpitViewport.position.set(0, 4.18, 0.53);
  const noseFairing = new THREE.Mesh(new THREE.ConeGeometry(0.54, 1.38, 22), bodyWhiteMat);
  noseFairing.position.y = 5.33;
  const noseTip = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.42, 12), darkTitaniumMat);
  noseTip.position.y = 6.18;
  rocketVessel.add(interstage, upperCabin, cockpitViewport, noseFairing, noseTip);

  // A narrow hot spine inside an expanding, feathered vacuum plume.
  const rocketPlumeGroup = new THREE.Group();
  rocketPlumeGroup.visible = false;
  const outerPlumeMat = softBeam(new THREE.Color().setRGB(1.38, 0.83, 0.52));
  const outerPlume = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.94, 6.4, 20, 1, true), outerPlumeMat);
  outerPlume.position.y = -3.1;
  const innerCoreMat = softBeam(new THREE.Color().setRGB(1.88, 1.56, 1.24));
  const innerCore = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.29, 3.8, 16, 1, true), innerCoreMat);
  innerCore.position.y = -1.85;
  rocketPlumeGroup.add(outerPlume, innerCore);
  rocketVessel.add(rocketPlumeGroup);
  rocketPadGroup.add(rocketVessel);

  const blastDust = groundDustFan({count:124,spread:1.42});
  blastDust.mesh.position.y = 0.058;
  rocketPadGroup.add(blastDust.mesh);

  const steamGeo = new THREE.DodecahedronGeometry(0.32, 0);
  const steamMat = new THREE.MeshBasicMaterial({ color: 0xdceeff, transparent: true, opacity: 0.52, depthWrite: false });
  const steamMesh = new THREE.InstancedMesh(steamGeo, steamMat, 14);
  steamMesh.count = 0;
  steamMesh.frustumCulled = false;
  group.add(steamMesh);
  const steamPuffs = [];
  const steamDummy = new THREE.Object3D();

  group.add(rocketPadGroup);

  // =========================================================================
  // 5. DESCENT: sparse ballistic ejecta and optically thin retro engines.
  const dropDust = groundDustFan({count:96,spread:1.05});
  group.add(dropDust.mesh);

  const retroMat = softBeam(new THREE.Color().setRGB(0.71, 1.26, 1.63));
  const retroPlumes = new THREE.Group();
  retroPlumes.visible = false;
  for (const [rx, rz] of [[-0.62, -0.75], [0.62, -0.75], [-0.62, 0.75], [0.62, 0.75]]) {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.16, 1.35, 10), retroMat);
    cone.rotation.x = Math.PI;
    cone.position.set(rx, -0.62, rz);
    retroPlumes.add(cone);
  }
  group.add(retroPlumes);

  // =========================================================================
  // 6. HUD DOM OVERLAYS (Sonar + Shield Bar + Relic Pill + Unified Subtitle)
  // =========================================================================
  const hud = document.createElement("div");
  hud.id = "camp-plus-hud";
  hud.hidden = true;
  hud.innerHTML = `
    <div id="camp-crisis-banner" class="camp-crisis-banner" data-show="false"></div>
    <div id="camp-radio-card" class="camp-radio-card" data-show="false">
      <div class="camp-radio-head">
        <span id="camp-radio-speaker">SELENE-HQ // ORBITAL COMMS</span>
        <span class="camp-radio-wave"><i></i><i></i><i></i><i></i></span>
      </div>
      <div id="camp-radio-body" class="camp-radio-body"></div>
    </div>
    <div class="camp-sonar-bar">
      <button type="button" id="camp-sonar-btn" class="camp-sonar-btn">${t("[Q] 地质声呐", "[Q] SONAR")}</button>
      <span id="camp-relic-pill" class="camp-relic-pill">${t("遗迹 0 / 3", "RELICS 0 / 3")}</span>
      <button type="button" id="camp-earth-pill" class="camp-earth-pill" data-done="false">${t("拍摄地球", "EARTH PHOTO")}</button>
    </div>
    <div class="visor-drive">
      <dl class="visor-speed"></dl>
      <div class="visor-power">
        <div id="camp-shield-box" class="camp-shield-box" data-state="ok">
          <span id="camp-shield-label" class="camp-shield-label">${t("车载护盾", "SHIELD")}</span>
          <div class="camp-shield-track"><div id="camp-shield-fill" class="camp-shield-fill"></div></div>
          <span id="camp-shield-val" class="camp-shield-val">100%</span>
        </div>
      </div>
      <div class="visor-keys">
        <span><b>WASD</b> ${t("驾驶", "Drive")}</span>
        <span><b>SHIFT</b> ${t("推进", "Boost")}</span>
        <span><b>SPACE</b> ${t("刹车", "Brake")}</span>
        <span><b>E / R</b> ${t("交互", "Use")}</span>
      </div>
    </div>
  `;
  document.body.append(hud);
  // Move the two live readouts, never clone or poll them. Restore their original
  // containers on exit so the other modes keep their own independent layout.
  const speedMetric = document.querySelector("#speed").closest(".metric");
  const battery = document.querySelector(".energy-readout");
  const metrics = speedMetric.parentElement, telemetry = battery.parentElement;
  const visorSpeed = hud.querySelector(".visor-speed"), visorPower = hud.querySelector(".visor-power");

  const cineBars = document.createElement("div");
  cineBars.className = "camp-cine-bars";
  cineBars.dataset.active = "false";
  cineBars.innerHTML = `
    <div class="camp-cine-top"></div>
    <div class="camp-cine-stamp">
      <strong id="camp-cine-title"></strong>
      <span id="camp-cine-sub"></span>
    </div>
    <div class="camp-cine-bot"></div>
  `;
  document.body.append(cineBars);

  const flareVignette = document.createElement("div");
  flareVignette.className = "camp-flare-vignette";
  document.body.append(flareVignette);

  const crisisEl = hud.querySelector("#camp-crisis-banner");
  const radioCard = hud.querySelector("#camp-radio-card");
  const radioSpeakerEl = hud.querySelector("#camp-radio-speaker");
  const radioBodyEl = hud.querySelector("#camp-radio-body");
  const sonarBtn = hud.querySelector("#camp-sonar-btn");
  const shieldBoxEl = hud.querySelector("#camp-shield-box");
  const shieldLabelEl = hud.querySelector("#camp-shield-label");
  const shieldFillEl = hud.querySelector("#camp-shield-fill");
  const shieldValEl = hud.querySelector("#camp-shield-val");
  const relicPillEl = hud.querySelector("#camp-relic-pill");
  const earthPillEl = hud.querySelector("#camp-earth-pill");
  const cineTitleEl = cineBars.querySelector("#camp-cine-title");
  const cineSubEl = cineBars.querySelector("#camp-cine-sub");
  const selectCaption = createCaptionMux(document.body, radioCard, cineBars);
  selectCaption(false, false);

  // =========================================================================
  // 7. STATE & CINEMATIC DIRECTOR
  // =========================================================================
  let active = false;
  let sonarTimer = 0;
  let sonarCooldown = 0;
  let radioTimer = 0;
  let shieldEnergy = 100;
  let shieldRecharging = false;
  let prevHits = 0;
  let prevRelay = false;
  let prevObs = false;
  let prevPower = false;
  let obsSitePos = null;
  let solarSitePos = null;
  let relaySitePos = null;
  let earthHintShown = false;
  let earthObserved = false;
  let earthArchived = false;
  let earthPlayElapsed = 0;

  earthPillEl?.addEventListener("click", () => {
    if (!active || qaMode) return;
    showRadio(
      t("林指挥官 // 地球光学观测彩蛋", "CMDR. LIN // EARTH TELESCOPE EASTER EGG"),
      earthArchived
        ? t("「地球观测档案已永久保存在你的任务日志中，随时可以再回望远镜欣赏实时云层流转！」", "\"Your Earth photo archive is saved! Visit the telescope north of the pad anytime to watch the live cloud bands.\"")
        : t("「着陆坪北侧约 9 米处（钛灰反光标桩）架设着地球光学望远镜——驶近停稳按 [E] 即可进入取景器拍摄地出彩蛋照！」", "\"An optical telescope stands ~9m north of the Landing Pad (marked by the reflective survey stakes) — pull up and press [E] to photograph Earth!\""),
      6.2,
    );
  });

  // Orbital Drop-In Intro State (2.4s smooth descent from orbit onto Landing Pad!)
  let dropIntroActive = false;
  let dropIntroElapsed = 0;
  let dropTouchdownFired = false;
  let dropLiftOffset = 0;

  // Dynamic Micro-Crises State
  let flareState = "idle";
  let flareTimer = 0;
  let flareNextCooldown = 36;
  const origSunColor = sun ? sun.color.clone() : new THREE.Color(0xffffff);
  const flareSunColor = new THREE.Color(0xff7744);

  let meteorState = "idle";
  let meteorTimer = 0;
  let meteorNextCooldown = 26;
  const meteorPos = new THREE.Vector3();

  // Cinematic Close-Up Director
  let cine = null;
  let rocketLaunching = false;
  let rocketElapsed = 0;
  let rocketDoneCalled = false;
  const camPos = new THREE.Vector3();
  const camLook = new THREE.Vector3();
  const tmpStart = new THREE.Vector3();
  const tmpEnd = new THREE.Vector3();

  function showRadio(speaker, body, dur = 5.6) {
    if (qaMode) return;
    radioSpeakerEl.textContent = speaker;
    radioBodyEl.textContent = body;
    radioTimer = dur;
    selectCaption(true, Boolean(cine));
  }

  function startCloseUp({ kind, title, sub, target, dur = 2.3, radius = 6.2, lift = 2.6, angleStart = 0.4, angleSpan = 1.2, onDone = null }) {
    if (qaMode) {
      onDone?.();
      return;
    }
    cine = { kind, elapsed: 0, dur, target: target.clone(), radius, lift, angleStart, angleSpan, onDone };
    cineTitleEl.textContent = title;
    cineSubEl.textContent = sub;
    selectCaption(radioTimer > 0, true);
  }

  function emitSteamPuff(origin) {
    if (steamPuffs.length >= 14) steamPuffs.shift();
    const a = Math.random() * TAU;
    const spd = 2.2 + Math.random() * 2.8;
    steamPuffs.push({
      x: origin.x + (Math.random() - 0.5) * 0.6,
      y: origin.y + 0.35,
      z: origin.z + (Math.random() - 0.5) * 0.6,
      vx: Math.cos(a) * spd,
      vy: 0.9 + Math.random() * 1.4,
      vz: Math.sin(a) * spd,
      t: 0, dur: 1.05 + Math.random() * 0.35,
    });
  }

  function triggerSonar(roverPos) {
    if (!active || sonarCooldown > 0 || rocketLaunching || dropIntroActive) return false;
    sonarTimer = 1.85;
    sonarCooldown = 5.0;
    sonarRing.position.set(roverPos.x, height(roverPos.x, roverPos.z) + 0.18, roverPos.z);
    sonarRing.scale.setScalar(1);
    sonarRing.visible = true;
    sonarRingMat.opacity = 0.66;
    playSonarSfx();
    onJuice?.({ crit: false, tier: 1 });
    return true;
  }

  sonarBtn.addEventListener("click", () => {
    if (lastRoverPos) triggerSonar(lastRoverPos);
  });

  let lastRoverPos = null;
  window.addEventListener("keydown", e => {
    if (!active || qaMode) return;
    if (e.code === "KeyQ" && !e.repeat && lastRoverPos) {
      triggerSonar(lastRoverPos);
    }
  });

  function triggerSolarFlare() {
    if (qaMode || flareState !== "idle" || rocketLaunching) return;
    flareState = "warn";
    flareTimer = 7.5;
    playFlareAlarmSfx();
    showRadio(
      t("林指挥官 // 轨道空间站 SELENE-HQ", "CMDR. LIN // SELENE-HQ"),
      t("「警报！监测到 X 级太阳耀斑正扑向静海区！7 秒内驶入着陆坪或观测站全息护盾罩避险！」", "\"ALERT! X-class solar flare inbound! Shelter at the Landing Pad or Observatory Dome within 7 seconds!\""),
      5.2,
    );
  }

  function triggerMeteorEvent(roverPos) {
    if (qaMode || meteorState !== "idle" || rocketLaunching) return;
    const ang = Math.random() * TAU;
    const dist = 13 + Math.random() * 7;
    const mx = THREE.MathUtils.clamp(roverPos.x + Math.cos(ang) * dist, -26, 26);
    const mz = THREE.MathUtils.clamp(roverPos.z + Math.sin(ang) * dist, -26, 26);
    const my = height(mx, mz);
    meteorPos.set(mx, my, mz);
    meteorWarnRing.position.set(mx, my + 0.14, mz);
    meteorWarnRing.visible = true;
    meteorGroup.position.set(mx + 6, my + 48, mz - 6);
    meteorGroup.visible = true;
    meteorState = "falling";
    meteorTimer = 2.6;
    crisisEl.dataset.tone = "meteor";
    crisisEl.textContent = t("☄ 微陨石坠落预警！即将撞击附近地表并暴露高纯度氦-3 陨石核！", "☄ MICRO-METEORITE INBOUND! HELIUM-3 CORE IMPACT DETECTED!");
    crisisEl.dataset.show = "true";
  }

  function triggerRocketFinale() {
    if (rocketLaunching) return;
    rocketLaunching = true;
    rocketElapsed = 0;
    rocketDoneCalled = false;
    flareState = "idle";
    flareVignette.style.opacity = "0";
    crisisEl.dataset.show = "false";
    if (sun) sun.color.copy(origSunColor);
    if (qaMode) {
      onRocketFinished?.();
      return;
    }
    playRocketLiftoffSfx();
    onAwardCoins?.(350, "campaign_complete");
    showRadio(
      t("林指挥官 // 轨道空间站 SELENE-HQ", "CMDR. LIN // SELENE-HQ"),
      t("「所有设施在线，月面电网已全线贯通！SLN-07 轨道货舱主引擎点火，+350 机库通用矿币已入账！」", "\"All facilities online! SLN-07 Orbital Ascent Engine ignited — +350 Hangar Credits awarded!\""),
      4.5,
    );
    startCloseUp({
      kind: "rocket",
      title: t("MISSION COMPLETE // 轨道物资舱点火升空！", "MISSION COMPLETE // ORBITAL ASCENT LIFTOFF!"),
      sub: t("月面采集站全面竣工 · 奖励 +350 机库通用矿币", "LUNAR FIELD STATION ONLINE · +350 HANGAR CREDITS"),
      target: new THREE.Vector3(rocketSite.x, rocketBaseY + 2.8, rocketSite.z),
      dur: 4.5,
      radius: 10.6,
      lift: 2.4,
      angleStart: -0.75,
      angleSpan: 1.05,
      onDone: () => {
        if (!rocketDoneCalled) {
          rocketDoneCalled = true;
          onRocketFinished?.();
        }
      },
    });
  }

  function reset(enableCampaign = false) {
    active = enableCampaign;
    group.visible = enableCampaign;
    hud.hidden = !enableCampaign || qaMode;
    document.body.dataset.campPlus = String(!hud.hidden);
    if (!hud.hidden) {
      visorSpeed.append(speedMetric);
      visorPower.prepend(battery);
    } else if (speedMetric.parentElement === visorSpeed) {
      metrics.append(speedMetric);
      telemetry.append(battery);
    }
    sonarBtn.disabled = false;
    sonarBtn.textContent = t("[Q] 地质声呐", "[Q] SONAR");
    sonarTimer = 0;
    sonarCooldown = 0;
    sonarRing.visible = false;
    earthHintShown = false;
    earthObserved = false;
    earthArchived = false;
    earthPlayElapsed = 0;
    if (earthPillEl) {
      earthPillEl.dataset.done = "false";
      earthPillEl.textContent = t("拍摄地球", "EARTH PHOTO");
    }
    radioTimer = 0;
    crisisEl.dataset.show = "false";
    flareVignette.style.opacity = "0";
    cine = null;
    selectCaption(false, false);
    shieldEnergy = 100;
    shieldRecharging = false;
    prevHits = 0;
    prevRelay = false;
    prevObs = false;
    prevPower = false;
    tetherGroup.visible = false;
    obsDomeGroup.visible = false;
    solarConduitGroup.visible = false;
    flareState = "idle";
    flareTimer = 0;
    flareNextCooldown = 36;
    meteorState = "idle";
    meteorTimer = 0;
    meteorNextCooldown = 26;
    meteorGroup.visible = false;
    meteorWarnRing.visible = false;
    heliumCoreGroup.visible = false;
    rocketLaunching = false;
    rocketElapsed = 0;
    rocketDoneCalled = false;
    rocketVessel.position.y = 0.42;
    rocketPlumeGroup.visible = false;
    blastDust.mesh.visible = false;
    upperArmPivot.rotation.z = 0;
    lowerArmPivot.rotation.z = 0;
    steamPuffs.length = 0;
    steamMesh.count = 0;
    dropDust.mesh.visible = false;
    retroPlumes.visible = false;
    dropIntroActive = enableCampaign && !qaMode;
    dropIntroElapsed = 0;
    dropTouchdownFired = false;
    dropLiftOffset = dropIntroActive ? 10.5 : 0;
    if (sun) sun.color.copy(origSunColor);
    for (const r of relics) {
      r.revealed = false;
      r.collected = false;
      r.group.position.y = r.groundY - 0.55;
      r.beacon.visible = false;
      r.ring.visible = false;
    }
    relicPillEl.textContent = t("遗迹 0 / 3", "RELICS 0 / 3");
    if (dropIntroActive) {
      // Dramatic 2.4s Orbital Sky-Crane Drop-In Intro Cutscene!
      startCloseUp({
        kind: "drop",
        title: t("SELENE-07 // 月面采样车轨道空降着陆", "SELENE-07 // ORBITAL DROP-IN TOUCHDOWN"),
        sub: t("静海盆地 64m 扩建勘探区 · 反推引擎减速着陆中", "TRANQUILITY BASIN · RETRO-THRUSTER DESCENT"),
        target: new THREE.Vector3(0, height(0, 0) + 2.4, 0),
        dur: 2.35,
        radius: 6.8,
        lift: 1.85,
        angleStart: -0.95,
        angleSpan: 0.95,
        onDone: () => {
          dropIntroActive = false;
          dropLiftOffset = 0;
          retroPlumes.visible = false;
          dropDust.mesh.visible = false;
          showRadio(
            t("林指挥官 // 轨道空间站 SELENE-HQ", "CMDR. LIN // SELENE-HQ"),
            t("「着陆平稳！7 号车，按 [Q] 可发射地质声呐搜寻 3 处前代科考遗迹，进安全护盾可恢复车载护盾能量。」", "\"Clean touchdown! Rover-07, press [Q] for Geological Sonar to find 3 lost relics, and shelter inside domes to recharge your Shield.\""),
            6.0,
          );
        },
      });
    }
  }

  function update({ state, dt, rawDt, visualTime, roverPos, relaySite, observatorySite, powerSite }) {
    if (!active) return;
    lastRoverPos = roverPos;
    relaySitePos = relaySite;
    obsSitePos = observatorySite;
    solarSitePos = powerSite;

    // 0. Orbital Drop-In Intro Animation (Rover descends from 10.5m skyward onto Landing Pad!)
    if (dropIntroActive) {
      dropIntroElapsed += rawDt;
      const descentP = THREE.MathUtils.clamp(dropIntroElapsed / 1.65, 0, 1);
      // Smooth ease-out braking curve with slight touchdown suspension bounce
      const easeOut = 1 - Math.pow(1 - descentP, 3);
      const bounce = descentP >= 1
        ? Math.sin((dropIntroElapsed - 1.65) * 14) * Math.exp(-(dropIntroElapsed - 1.65) * 6.5) * 0.14
        : 0;
      dropLiftOffset = (1 - easeOut) * 10.5 + Math.max(0, bounce);
      roverRig.rover.position.y += dropLiftOffset;
      if (descentP < 1) {
        retroPlumes.visible = true;
        retroPlumes.position.copy(roverRig.rover.position);
        retroPlumes.quaternion.copy(roverRig.rover.quaternion);
        retroPlumes.scale.set(1, 0.85 + 0.25 * Math.sin(visualTime * 48), 1);
        dropDust.mesh.visible = descentP > 0.35;
        if (dropDust.mesh.visible) {
          const dp = (descentP - 0.35) / 0.65;
          dropDust.mesh.position.set(roverPos.x, height(roverPos.x, roverPos.z) + 0.12, roverPos.z);
          dropDust.update(dp * 0.67, (1 - dp * 0.33) * 0.79);
        }
      } else {
        retroPlumes.visible = false;
        if (!dropTouchdownFired) {
          dropTouchdownFired = true;
          playImpactBoomSfx(0.18);
          onJuice?.({ crit: false, tier: 2 });
        }
        const fade = Math.max(0, 1 - (dropIntroElapsed - 1.65) / 0.65);
        dropDust.update(0.67+(1-fade)*0.48, fade * 0.66);
        if (fade <= 0) dropDust.mesh.visible = false;
      }
      if (cine && cine.kind === "drop") {
        cine.target.set(roverPos.x, roverRig.rover.position.y + 0.65, roverPos.z);
      }
    }

    // 1. Living Base Facility Activations — Physically Anchored Laser Tether!
    if (state.relayDeployed && !prevRelay && relaySite) {
      prevRelay = true;
      tetherGroup.visible = true;
      const ry = height(relaySite.x, relaySite.z);
      // Exact physical dish height = ry + 1.48; exact Landing Pad Receiver tip = dataDestination!
      tmpStart.set(relaySite.x, ry + 1.48, relaySite.z);
      tmpEnd.copy(dataDestination || new THREE.Vector3(2.86, height(2.86, 0.85) + 1.0, 0.85));
      const dist = tmpStart.distanceTo(tmpEnd);
      tetherBeam.position.copy(tmpStart).lerp(tmpEnd, 0.5);
      tetherBeam.scale.set(1, dist, 1);
      tetherBeam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tmpEnd.clone().sub(tmpStart).normalize());
      // Skyward beam base starts flush on the Relay Dish (ry + 1.48), ZERO floating gap!
      relaySkyBeam.position.set(relaySite.x, ry + 1.48 + 21, relaySite.z);
      startCouplerNode.position.copy(tmpStart);
      endCouplerNode.position.copy(tmpEnd);
      showRadio(
        t("林指挥官 // 轨道空间站 SELENE-HQ", "CMDR. LIN // SELENE-HQ"),
        t("「中继站激光链路已精准对接基地接收塔！全图信号恢复，但太阳活动正在加剧，请留意耀斑警报。」", "\"Relay laser tether locked directly to the Base Receiver! Watch for rising solar flare activity.\""),
        5.5,
      );
      startCloseUp({
        kind: "facility",
        title: t("RELAY ONLINE // 月面激光信号网已接通", "RELAY ONLINE // LASER TETHER ACTIVATED"),
        sub: t("中继天线 ⇄ 基地接收塔物理链路建立 · 电网 1/3", "ANTENNA-TO-RECEIVER LOCKED · GRID PHASE 1/3"),
        target: new THREE.Vector3(relaySite.x, ry + 1.5, relaySite.z),
        dur: 2.3,
        radius: 6.4,
        lift: 2.5,
      });
    }

    if (state.observatoryDeployed && !prevObs && observatorySite) {
      prevObs = true;
      const oy = height(observatorySite.x, observatorySite.z);
      obsDomeGroup.position.set(observatorySite.x, oy, observatorySite.z);
      obsDomeGroup.visible = true;
      showRadio(
        t("林指挥官 // 轨道空间站 SELENE-HQ", "CMDR. LIN // SELENE-HQ"),
        t("「观测站全息星穹护盾已展开！驶入这片 11 米护盾罩即可抵御太阳耀斑，并快速恢复车载护盾能量。」", "\"Observatory Sanctuary Dome deployed! Drive inside to block solar flares and rapidly recharge your Rover Shield.\""),
        5.6,
      );
      startCloseUp({
        kind: "facility",
        title: t("SANCTUARY DOME // 观测站全息护盾展开", "SANCTUARY DOME // SOLAR SHIELD ONLINE"),
        sub: t("太阳耀斑安全庇护所 & 护盾充能区启用 · 电网 2/3", "SAFE ZONE & SHIELD RECHARGE ACTIVE · GRID 2/3"),
        target: new THREE.Vector3(observatorySite.x, oy + 2.0, observatorySite.z),
        dur: 2.4,
        radius: 13.5,
        lift: 4.8,
      });
    }

    if (state.powerOnline && !prevPower && powerSite) {
      prevPower = true;
      solarConduitGroup.visible = true;
      const start = new THREE.Vector3(powerSite.x, 0, powerSite.z);
      const end = new THREE.Vector3(0, 0, 0);
      const dir = end.clone().sub(start).normalize();
      const yaw = Math.atan2(dir.x, dir.z);
      for (let i = 0; i < solarChevrons.length; i++) {
        const f = (i + 0.5) / solarChevrons.length;
        const cx = THREE.MathUtils.lerp(powerSite.x, 0, f);
        const cz = THREE.MathUtils.lerp(powerSite.z, 0, f);
        solarChevrons[i].position.set(cx, height(cx, cz) + 0.14, cz);
        solarChevrons[i].rotation.z = -yaw;
      }
      startCloseUp({
        kind: "facility",
        title: t("⚡ SOLAR GRID // 太阳能磁力补给大道贯通", "⚡ SOLAR GRID // MAG-LEV CHARGING CONDUIT"),
        sub: t("驶过光带即瞬满推进与护盾 · 东方 SLN-07 火箭待命！", "INSTANT BOOST & SHIELD RECHARGE · ROCKET ARMED!"),
        target: new THREE.Vector3(powerSite.x * 0.5, height(powerSite.x * 0.5, powerSite.z * 0.5) + 1.2, powerSite.z * 0.5),
        dur: 2.3,
        radius: 8.5,
        lift: 3.4,
      });
    }

    // Animate Living Base VFX
    if (tetherGroup.visible && relaySitePos) {
      const ry = height(relaySitePos.x, relaySitePos.z);
      tmpStart.set(relaySitePos.x, ry + 1.48, relaySitePos.z);
      tmpEnd.copy(dataDestination || new THREE.Vector3(2.86, height(2.86, 0.85) + 1.0, 0.85));
      for (let i = 0; i < pulseOrbs.length; i++) {
        const f = (visualTime * 0.45 + i / pulseOrbs.length) % 1;
        pulseOrbs[i].position.lerpVectors(tmpStart, tmpEnd, f);
      }
    }
    if (obsDomeGroup.visible) {
      domeUniforms.uTime.value = visualTime;
      domeUniforms.uFlare.value = THREE.MathUtils.damp(domeUniforms.uFlare.value, flareState === "active" ? 1 : 0, 4, rawDt);
    }
    if (solarConduitGroup.visible && solarSitePos) {
      for (let i = 0; i < solarChevrons.length; i++) {
        const pulse = 0.78 + 0.28 * Math.sin(visualTime * 6 - i * 0.9);
        solarChevrons[i].scale.setScalar(pulse);
      }
    }

    // 2. Rover Shield Energy Bar (HP/Shield Gauge + Recharge VFX inside Sanctuary Dome / Landing Pad / Solar Speedway!)
    if (!qaMode && state.phase === "playing" && !rocketLaunching) {
      if (state.hits > prevHits) {
        prevHits = state.hits;
        shieldEnergy = Math.max(0, shieldEnergy - 28);
      }
      const inPad = Math.hypot(roverPos.x, roverPos.z) < 5.5;
      const inDome = obsDomeGroup.visible && obsSitePos && Math.hypot(roverPos.x - obsSitePos.x, roverPos.z - obsSitePos.z) < 11.4;
      const onSolar = solarConduitGroup.visible && solarSitePos && Math.hypot(roverPos.x - solarSitePos.x * 0.5, roverPos.z - solarSitePos.z * 0.5) < 5.8;
      const sheltered = inPad || inDome || onSolar;

      shieldRecharging = false;
      if (sheltered && shieldEnergy < 100) {
        shieldEnergy = Math.min(100, shieldEnergy + 18.0 * dt);
        shieldRecharging = true;
      }
      if (onSolar) {
        state.boostCharge = Math.min(1, state.boostCharge + dt * 0.45);
      }

      // Show shimmering 3D Hexagonal Shield Dome on the Rover whenever recharging or absorbing solar flare!
      const show3DShield = shieldRecharging || (flareState === "active" && shieldEnergy > 0);
      roverRig.setVisualEvolution?.({
        shield: show3DShield ? 1 : 0,
        stuntGlow: shieldRecharging ? 0.65 : 0,
        dt,
        time: visualTime,
      });

      const pct = Math.round(shieldEnergy);
      shieldFillEl.style.width = `${pct}%`;
      shieldValEl.textContent = `${pct}%`;
      if (shieldRecharging) {
        shieldBoxEl.dataset.state = "recharging";
        shieldLabelEl.textContent = t("护盾充能", "CHARGING");
      } else if (pct <= 35) {
        shieldBoxEl.dataset.state = "low";
        shieldLabelEl.textContent = t("护盾告急", "SHIELD LOW");
      } else {
        shieldBoxEl.dataset.state = "ok";
        shieldLabelEl.textContent = t("车载护盾", "SHIELD");
      }
    }

    // 3. [Q] Geological Sonar Ring & 3 Hidden Expedition Relics
    if (sonarCooldown > 0) {
      sonarCooldown = Math.max(0, sonarCooldown - rawDt);
      sonarBtn.disabled = sonarCooldown > 0;
      sonarBtn.textContent = sonarCooldown > 0
        ? t(`声呐 (${sonarCooldown.toFixed(1)}s)`, `SONAR (${sonarCooldown.toFixed(1)}s)`)
        : t("[Q] 地质声呐", "[Q] SONAR");
    }
    if (sonarTimer > 0) {
      sonarTimer = Math.max(0, sonarTimer - rawDt);
      const p = 1 - sonarTimer / 1.85;
      const curRadius = 1.0 + p * 56.0;
      sonarRing.scale.setScalar(curRadius);
      sonarRingMat.opacity = (1 - p) * 0.55;
      for (const r of relics) {
        if (!r.revealed && !r.collected) {
          const d = Math.hypot(r.x - sonarRing.position.x, r.z - sonarRing.position.z);
          if (d <= curRadius + 1.5) {
            r.revealed = true;
            r.beacon.visible = true;
            r.ring.visible = true;
          }
        }
      }
      if (sonarTimer === 0) sonarRing.visible = false;
    }

    let collectedCount = 0;
    for (const r of relics) {
      if (r.collected) {
        collectedCount++;
        continue;
      }
      if (r.revealed) {
        r.group.position.y = THREE.MathUtils.damp(r.group.position.y, r.groundY + 0.04, 5, rawDt);
        r.ring.rotation.z = visualTime * 1.4;
        if (!qaMode && Math.hypot(roverPos.x - r.x, roverPos.z - r.z) < 2.95) {
          r.collected = true;
          r.beacon.visible = false;
          r.ring.visible = false;
          collectedCount++;
          onAwardCoins?.(r.reward, `relic_${r.id}`);
          onJuice?.({ crit: true, tier: 3 });
          showRadio(t(r.speaker, r.speakerEn), t(r.log, r.logEn), 6.5);
          startCloseUp({
            kind: "relic",
            title: `${t(r.name, r.nameEn)}`,
            sub: t(`遗迹破译成功 (${collectedCount}/3) · 赏金 +${r.reward} 机库矿币`, `RELIC DECODED (${collectedCount}/3) · +${r.reward} CR`),
            target: new THREE.Vector3(r.x, r.groundY + 0.65, r.z),
            dur: 1.9,
            radius: 4.5,
            lift: 1.8,
          });
        }
      }
    }
    relicPillEl.textContent = t(`遗迹 ${collectedCount} / 3`, `RELICS ${collectedCount} / 3`);

    // 3B. Earth Telescope Easter-Egg Guidance (live distance badge + gentle 16s Orbital Radio tip!)
    if (!qaMode && state.phase === "playing" && !rocketLaunching && !dropIntroActive) {
      earthPlayElapsed += dt;
      const distToEarthTelescope = Math.round(Math.hypot(roverPos.x - 2.75, roverPos.z + 8.35));
      if (earthPillEl) {
        if (earthArchived) {
          earthPillEl.dataset.done = "true";
          earthPillEl.textContent = t("已留影 ✓", "SAVED ✓");
        } else {
          earthPillEl.dataset.done = "false";
          earthPillEl.textContent = distToEarthTelescope <= 4
            ? t("[E] 拍地球", "[E] PHOTO")
            : t(`地球 · ${distToEarthTelescope}m`, `EARTH · ${distToEarthTelescope}m`);
        }
      }
      if (!earthHintShown && !earthObserved && radioTimer <= 0 && !cine && (earthPlayElapsed >= 16 || state.collected >= 1)) {
        earthHintShown = true;
        showRadio(
          t("林指挥官 // 轨道空间站 SELENE-HQ", "CMDR. LIN // SELENE-HQ"),
          t("「7 号车，着陆坪北侧发光标记处有一架对准地球的望远镜——路过停稳按 [E]，就能透过取景器拍一张地球彩蛋照哦！」", "\"Rover-07, spotted the glowing optical telescope north of the pad? Pull up and press [E] to photograph Earth through the viewfinder!\""),
          6.4,
        );
      }
    }

    // 4. Dynamic Micro-Crises (Solar Flare + Micro-Meteorite Helium-3 Core)
    if (!qaMode && state.phase === "playing" && !rocketLaunching && !dropIntroActive) {
      if (flareState === "idle" && state.relayDeployed) {
        flareNextCooldown -= dt;
        if (flareNextCooldown <= 0) {
          triggerSolarFlare();
          flareNextCooldown = 52;
        }
      } else if (flareState === "warn") {
        flareTimer = Math.max(0, flareTimer - dt);
        if (sun) sun.color.lerp(flareSunColor, Math.min(1, dt * 1.8));
        flareVignette.style.opacity = String((0.35 + 0.25 * Math.sin(visualTime * 10)).toFixed(2));
        crisisEl.dataset.tone = "";
        crisisEl.textContent = t(
          `☀ 太阳耀斑辐射预警 ${flareTimer.toFixed(1)}s！速驶入 [着陆坪 / 观测站护盾罩] 避险！`,
          `☀ SOLAR FLARE IN ${flareTimer.toFixed(1)}s! SHELTER AT LANDING PAD OR OBSERVATORY DOME!`,
        );
        crisisEl.dataset.show = "true";
        if (flareTimer === 0) {
          flareState = "active";
          flareTimer = 6.2;
        }
      } else if (flareState === "active") {
        flareTimer = Math.max(0, flareTimer - dt);
        const inPad = Math.hypot(roverPos.x, roverPos.z) < 5.5;
        const inDome = obsDomeGroup.visible && obsSitePos && Math.hypot(roverPos.x - obsSitePos.x, roverPos.z - obsSitePos.z) < 11.4;
        const sheltered = inPad || inDome;
        if (sheltered) {
          flareVignette.style.opacity = "0.10";
          crisisEl.dataset.tone = "safe";
          crisisEl.textContent = t(
            `护盾庇护中 (${flareTimer.toFixed(1)}s) · 正在快速恢复车载护盾与推进！`,
            `SHELTERED (${flareTimer.toFixed(1)}s) · RECHARGING ROVER SHIELD & BOOST!`,
          );
          state.boostCharge = Math.min(1, state.boostCharge + dt * 0.4);
        } else {
          flareVignette.style.opacity = String((0.68 + 0.24 * Math.sin(visualTime * 14)).toFixed(2));
          crisisEl.dataset.tone = "";
          if (shieldEnergy > 0) {
            shieldEnergy = Math.max(0, shieldEnergy - 15.0 * dt);
            crisisEl.textContent = t(
              `⚠ 太阳耀斑爆发中 (${flareTimer.toFixed(1)}s) · 车载护盾正在吸收辐射 (${Math.round(shieldEnergy)}%)！`,
              `⚠ SOLAR FLARE PEAK (${flareTimer.toFixed(1)}s) · SHIELD ABSORBING (${Math.round(shieldEnergy)}%)!`,
            );
          } else {
            state.time = Math.max(8, state.time - dt * 1.4);
            crisisEl.textContent = t(
              `⚠ 护盾已耗尽！(${flareTimer.toFixed(1)}s) 速进安全区恢复护盾能量！`,
              `⚠ SHIELD DEPLETED! (${flareTimer.toFixed(1)}s) SEEK SHELTER TO RECHARGE!`,
            );
          }
        }
        crisisEl.dataset.show = "true";
        if (flareTimer === 0) {
          flareState = "idle";
          flareVignette.style.opacity = "0";
          crisisEl.dataset.show = "false";
        }
      } else if (sun) {
        sun.color.lerp(origSunColor, Math.min(1, dt * 2.5));
      }

      if (meteorState === "idle") {
        meteorNextCooldown -= dt;
        if (meteorNextCooldown <= 0) {
          triggerMeteorEvent(roverPos);
          meteorNextCooldown = 48;
        }
      } else if (meteorState === "falling") {
        meteorTimer = Math.max(0, meteorTimer - dt);
        const p = 1 - meteorTimer / 2.6;
        meteorGroup.position.set(
          THREE.MathUtils.lerp(meteorPos.x + 6, meteorPos.x, p),
          THREE.MathUtils.lerp(meteorPos.y + 48, meteorPos.y + 0.4, p * p),
          THREE.MathUtils.lerp(meteorPos.z - 6, meteorPos.z, p),
        );
        meteorRock.rotation.x += dt * 7;
        meteorRock.rotation.y += dt * 5;
        meteorWarnRing.scale.setScalar(0.75 + 0.35 * Math.sin(visualTime * 14));
        if (meteorTimer === 0) {
          meteorGroup.visible = false;
          meteorWarnRing.visible = false;
          heliumCoreGroup.position.copy(meteorPos);
          heliumCoreGroup.visible = true;
          meteorState = "core";
          meteorTimer = 28;
          playImpactBoomSfx();
          onJuice?.({ crit: true, tier: 3 });
          if (flareState === "idle") {
            crisisEl.dataset.tone = "meteor";
            crisisEl.textContent = t("★ 微陨石撞击完成！前往发光青色落点采集【稀有氦-3 陨石核】(+120 矿币)", "★ METEOR IMPACT! COLLECT GLOWING HELIUM-3 CORE (+120 CR)");
            crisisEl.dataset.show = "true";
          }
        }
      } else if (meteorState === "core") {
        meteorTimer = Math.max(0, meteorTimer - dt);
        heliumCrystal.rotation.y = visualTime * 2.8;
        heliumCrystal.position.y = 0.31;
        heliumRing.rotation.z = -visualTime * 1.8;
        if (Math.hypot(roverPos.x - meteorPos.x, roverPos.z - meteorPos.z) < 2.85) {
          heliumCoreGroup.visible = false;
          meteorState = "idle";
          if (flareState === "idle") crisisEl.dataset.show = "false";
          state.time += 15;
          state.boostCharge = 1;
          shieldEnergy = Math.min(100, shieldEnergy + 35);
          onAwardCoins?.(120, "meteor_helium3");
          onJuice?.({ crit: true, tier: 3 });
          showRadio(
            t("林指挥官 // 轨道空间站 SELENE-HQ", "CMDR. LIN // SELENE-HQ"),
            t("「漂亮！高纯度氦-3 陨石核已装车：护盾 +35%、续航 +15 秒，额外奖励 +120 机库矿币！」", "\"Nice grab! Pure Helium-3 Core secured: +35% Shield, +15s battery & +120 Hangar Credits!\""),
            4.8,
          );
        } else if (meteorTimer === 0) {
          heliumCoreGroup.visible = false;
          meteorState = "idle";
          if (flareState === "idle") crisisEl.dataset.show = "false";
        }
      }
    }

    // 5. Radio Comms Auto-Hide
    if (radioTimer > 0 && !cine) {
      radioTimer = Math.max(0, radioTimer - rawDt);
      if (radioTimer === 0) {
        selectCaption(false, false);
      }
    }

    // 6. High-Detail Multi-Stage Rocket Launch Animation + Cryogenic Steam Puffs
    towerBeacon.scale.setScalar(0.85 + 0.35 * Math.sin(visualTime * 5.2));
    if (rocketLaunching) {
      rocketElapsed += rawDt;
      const armP = THREE.MathUtils.clamp(rocketElapsed / 0.9, 0, 1);
      upperArmPivot.rotation.z = armP * 1.15;
      lowerArmPivot.rotation.z = armP * 1.05;
      rocketPlumeGroup.visible = true;
      const ignRamp = THREE.MathUtils.clamp(rocketElapsed / 0.65, 0, 1);
      outerPlumeMat.uniforms.gain.value = ignRamp * 0.68;
      innerCoreMat.uniforms.gain.value = ignRamp * 0.78;
      rocketPlumeGroup.scale.set(
        0.92 + 0.16 * Math.sin(visualTime * 46),
        0.75 + Math.min(1.85, rocketElapsed * 0.72),
        0.92 + 0.16 * Math.cos(visualTime * 41),
      );
      if (rocketElapsed < 2.2 && Math.random() < 0.65) {
        emitSteamPuff(rocketPadGroup.position);
      }
      blastDust.mesh.visible = rocketElapsed < 3.0;
      if (blastDust.mesh.visible) {
        const dp = rocketElapsed / 3.0;
        blastDust.update(dp*1.25,(1-dp)*0.78);
      }
      if (rocketElapsed > 0.95) {
        const liftT = rocketElapsed - 0.95;
        rocketVessel.position.y = 0.42 + liftT * liftT * 6.2;
        rocketVessel.rotation.z = -Math.min(0.18, liftT * 0.045); // Subtle aerospace gravity turn!
        if (cine && cine.kind === "rocket") {
          cine.target.set(rocketSite.x, rocketBaseY + 2.8 + Math.min(38, liftT * liftT * 4.0), rocketSite.z);
        }
      } else {
        // Subtle hold-down ignition vibration on the pad
        rocketVessel.position.x = Math.sin(visualTime * 75) * 0.025 * ignRamp;
      }
    }

    let aliveSteam = 0;
    for (let i = 0; i < steamPuffs.length; i++) {
      const sm = steamPuffs[i];
      sm.t += rawDt;
      if (sm.t >= sm.dur) continue;
      sm.x += sm.vx * rawDt;
      sm.y += sm.vy * rawDt;
      sm.z += sm.vz * rawDt;
      const sp = sm.t / sm.dur;
      steamDummy.position.set(sm.x, sm.y, sm.z);
      steamDummy.rotation.set(sp * 3, sp * 2.4, sp * 1.8);
      steamDummy.scale.setScalar((0.75 + sp * 2.6) * (1 - sp * 0.55));
      steamDummy.updateMatrix();
      steamMesh.setMatrixAt(aliveSteam++, steamDummy.matrix);
      steamPuffs[aliveSteam - 1] = sm;
    }
    steamPuffs.length = aliveSteam;
    steamMesh.count = aliveSteam;
    if (aliveSteam > 0) steamMesh.instanceMatrix.needsUpdate = true;

    // 7. Advance Cinematic Close-Up Timer
    if (cine) {
      cine.elapsed += rawDt;
      if (cine.elapsed >= cine.dur) {
        const cb = cine.onDone;
        cine = null;
        selectCaption(radioTimer > 0, false);
        cb?.();
      }
    }
  }

  function applyCamera(camera, rawDt) {
    if (!cine) return false;
    const p = THREE.MathUtils.clamp(cine.elapsed / cine.dur, 0, 1);
    const angle = cine.angleStart + p * cine.angleSpan;
    const targetPos = new THREE.Vector3(
      cine.target.x + Math.sin(angle) * cine.radius,
      cine.target.y + cine.lift + (cine.kind === "rocket" ? p * 2.6 : 0),
      cine.target.z + Math.cos(angle) * cine.radius,
    );
    if (cine.elapsed <= rawDt * 1.5) {
      camPos.copy(targetPos);
      camLook.copy(cine.target);
    } else {
      camPos.lerp(targetPos, 1 - Math.exp(-7 * rawDt));
      camLook.lerp(cine.target, 1 - Math.exp(-10 * rawDt));
    }
    camera.position.copy(camPos);
    camera.up.set(0, 1, 0);
    camera.lookAt(camLook);
    return true;
  }

  return {
    reset,
    update,
    applyCamera,
    triggerSonar,
    triggerSolarFlare,
    triggerMeteorEvent,
    triggerRocketFinale,
    markEarthObserved: () => { earthObserved = true; earthHintShown = true; },
    markEarthArchived: () => {
      if (earthArchived) return;
      earthObserved = true;
      earthHintShown = true;
      earthArchived = true;
      onAwardCoins?.(60, "earth_photo_easter_egg");
      showRadio(
        t("林指挥官 // 轨道空间站 SELENE-HQ", "CMDR. LIN // SELENE-HQ"),
        t("「太美了！地出科研影像已归档保存，特批 +60 机库矿币作为彩蛋探索奖励！」", "\"Breathtaking Earthrise capture! Archived to mission logs with +60 Hangar Credits Easter-egg bonus!\""),
        5.4,
      );
    },
    setShieldForTest: val => { shieldEnergy = THREE.MathUtils.clamp(val, 0, 100); },
    get active() { return active; },
    get compassRelics() { return relics.filter(r => r.revealed && !r.collected).map(({ x, z }) => ({ x, z, revealed: true })); },
    get isCameraActive() { return Boolean(cine); },
    get rocketLaunching() { return rocketLaunching; },
    get state() {
      return {
        active,
        dropIntroActive,
        shieldEnergy: Math.round(shieldEnergy),
        shieldRecharging,
        sonarActive: sonarTimer > 0,
        relicsRevealed: relics.filter(r => r.revealed).length,
        relicsCollected: relics.filter(r => r.collected).length,
        flareState,
        meteorState,
        rocketLaunching,
        cineKind: cine ? cine.kind : null,
      };
    },
  };
}
