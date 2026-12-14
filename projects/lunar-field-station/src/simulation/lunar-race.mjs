import * as THREE from "three";
import { RACE_MAPS, TRACK_HALF_W, buildTrackTable, isOpenEdgeForMap, createRaceTrackAssembly, replaceRaceTrack } from "../rendering/lunar-race-track.mjs";
import { installRaceTerminalStyle } from "../ui/lunar-race-terminal.mjs";
import { createRaceMotion } from "../rendering/lunar-race-motion.mjs";
import { softBeam } from "../world/lunar-hero-assets.mjs";
export { RACE_MAPS } from "../rendering/lunar-race-track.mjs";

import { BARRIERS, TEST_FLEET, drivePilot, resetPilot, resolveTraffic } from "./lunar-race-pilots.mjs";

const TAU = Math.PI * 2;
const HALF_PI = Math.PI * 0.5;
const TOTAL_LAPS = 3;
const DISPLAY_KMH_SCALE = 6.85;

function smoothstep(x,a,b) { return THREE.MathUtils.smoothstep(x,a,b); }

function createStuntRampMesh(type = "flat") {
  const g = new THREE.Group();
  const isBarrel = type === "barrel";
  const w = isBarrel ? 4.4 : 5.2;
  const len = 9.0;
  const h = isBarrel ? 2.15 : 1.80;
  const geo = new THREE.BufferGeometry();
  const hl = len * 0.5, hw = w * 0.5;
  const hLeft = isBarrel ? 0.35 : h;
  const hRight = h;
  const verts = new Float32Array([
    -hw, 0.05,  hl,   hw, 0.05,  hl,
    -hw, hLeft, -hl,  hw, hRight, -hl,
    -hw, 0.05, -hl,   hw, 0.05, -hl,
  ]);
  const idx = [
    0, 1, 2, 1, 3, 2,
    2, 3, 4, 3, 5, 4,
    0, 2, 4, 1, 5, 3,
  ];
  geo.setAttribute("position", new THREE.BufferAttribute(verts, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const col = isBarrel ? 0x9bb7cb : 0xc49258;
  const mat = new THREE.MeshStandardMaterial({
    color: 0x505861, emissive: col, emissiveIntensity: 0.12, roughness: 0.60, metalness: 0.59, side: THREE.DoubleSide,
  });
  const edgeMat = new THREE.MeshBasicMaterial({
    color: col, side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  const lip = new THREE.Mesh(new THREE.BoxGeometry(w + 0.16, 0.14, 0.35), edgeMat);
  lip.position.set(0, (hLeft + hRight) * 0.5, -hl);
  if (isBarrel) lip.rotation.z = Math.atan2(hRight - hLeft, w);
  g.add(mesh, lip);
  return { group: g, w, len, h };
}

// Track Obstacle Barrier: either a Central Split-Lane Bridge Pillar ("pillar") or Half-Lane Laser Chicane ("laser")
function createObstacleMesh(kind = "laser") {
  const g = new THREE.Group();
  const metalMat = new THREE.MeshStandardMaterial({ color: 0x2b323c, metalness: 0.6, roughness: 0.35 });
  const laserMat = new THREE.MeshBasicMaterial({
    color: 0xc59059, transparent: true, opacity: 0.76,
  });
  const warnMat = new THREE.MeshStandardMaterial({ color: 0xb5824b, roughness:0.65, metalness:0.46 });

  if (kind === "pillar") {
    const col = new THREE.Mesh(new THREE.BoxGeometry(1.5, 4.5, 3.2), metalMat);
    col.position.set(0, 2.25, 0);
    const bumper = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.55, 3.36), warnMat);
    bumper.position.set(0, 0.45, 0);
    g.add(col, bumper);
    return { group: g, halfW: 1.05, kind };
  }
  const w = 3.8;
  for (const sx of [-w * 0.5, w * 0.5]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 1.45, 8), metalMat);
    post.position.set(sx, 0.72, 0);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.20, 10, 8), warnMat);
    cap.position.set(sx, 1.5, 0);
    g.add(post, cap);
  }
  for (const py of [0.48, 0.88, 1.26]) {
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, w, 8), laserMat);
    beam.rotation.z = HALF_PI;
    beam.position.set(0, py, 0);
    g.add(beam);
  }
  return { group: g, halfW: w * 0.52, kind };
}

export function createOrbitalRaceMode({ scene, camera, roverRig, createRivalRover, t, onPauseChange, onJuice, onHitStop, onFinishCoins, onOpenHangar, onExitMenu, onMapBiomeChange, terrainHeight, raceLighting, getRaceQuality = () => "high", getRaceReducedMotion = () => false }) {
  installRaceTerminalStyle();
  let currentMapIdx = 0;
  let track = buildTrackTable(RACE_MAPS[currentMapIdx]);

  // --- Built-in Web Audio 136 BPM Cyber-Synthwave Racing BGM + Ridge Racer Countdown, Crash & Turbine SFX ---
  let audioCtx = null;
  let sfxEnabled = true;
  let bgmEnabled = true;
  let bgmTimer = null;
  let bgmStep = 0;
  let noiseBuf = null;
  let engineOsc = null;
  let engineGain = null;
  let driftGain = null;

  function ensureAudio() {
    const AC = window.AudioContext ?? window.webkitAudioContext;
    if (!AC) return null;
    if (!audioCtx) {
      try {
        audioCtx = new AC();
        const rate = audioCtx.sampleRate;
        noiseBuf = audioCtx.createBuffer(1, Math.round(rate * 0.45), rate);
        const d = noiseBuf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      } catch {
        return null;
      }
    }
    if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
    return audioCtx;
  }

  function playTakedownCrashSfx() {
    if (!sfxEnabled) return;
    const ctx = ensureAudio();
    if (!ctx) return;
    const now = ctx.currentTime;
    // 1. Deep physical sub-bass chassis impact thump (pure sine punch, zero electronic sawtooth buzz)
    const thump = ctx.createOscillator();
    const thumpGain = ctx.createGain();
    thump.type = "sine";
    thump.frequency.setValueAtTime(78, now);
    thump.frequency.exponentialRampToValueAtTime(24, now + 0.24);
    thumpGain.gain.setValueAtTime(0.42, now);
    thumpGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
    thump.connect(thumpGain).connect(ctx.destination);
    thump.start(now);
    thump.stop(now + 0.30);

    if (noiseBuf) {
      // 2. Heavy sheet-metal crunch & structural buckling transient
      const crunch = ctx.createBufferSource();
      crunch.buffer = noiseBuf;
      const cf = ctx.createBiquadFilter();
      cf.type = "bandpass";
      cf.Q.value = 1.6;
      cf.frequency.setValueAtTime(920, now);
      cf.frequency.exponentialRampToValueAtTime(260, now + 0.36);
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.40, now);
      cg.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);
      crunch.connect(cf).connect(cg).connect(ctx.destination);
      crunch.start(now);
      crunch.stop(now + 0.40);

      // 3. Low muffled air-pressure / debris rumble
      const rumble = ctx.createBufferSource();
      rumble.buffer = noiseBuf;
      const rf = ctx.createBiquadFilter();
      rf.type = "lowpass";
      rf.frequency.setValueAtTime(240, now);
      const rg = ctx.createGain();
      rg.gain.setValueAtTime(0.32, now);
      rg.gain.exponentialRampToValueAtTime(0.0001, now + 0.56);
      rumble.connect(rf).connect(rg).connect(ctx.destination);
      rumble.start(now);
      rumble.stop(now + 0.58);

      // 4. Staggered physical shrapnel & tire-bounce metallic clatter on asphalt
      for (const [delay, freq, vol] of [[0.035, 2200, 0.14], [0.11, 1650, 0.11], [0.21, 2600, 0.08], [0.31, 1400, 0.065]]) {
        const cl = ctx.createBufferSource();
        cl.buffer = noiseBuf;
        const clf = ctx.createBiquadFilter();
        clf.type = "bandpass";
        clf.Q.value = 3.8;
        clf.frequency.setValueAtTime(freq, now + delay);
        const clg = ctx.createGain();
        clg.gain.setValueAtTime(vol, now + delay);
        clg.gain.exponentialRampToValueAtTime(0.0001, now + delay + 0.09);
        cl.connect(clf).connect(clg).connect(ctx.destination);
        cl.start(now + delay);
        cl.stop(now + delay + 0.10);
      }
    }
  }

  function playCountdownCue(stage) {
    if (!sfxEnabled) return;
    const ctx = ensureAudio();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (stage >= 1 && stage <= 3) {
      const freqs = { 3: 440.0, 2: 554.37, 1: 659.25 };
      const f = freqs[stage] || 440;
      for (const [mult, type, peak] of [[1, "triangle", 0.22], [2, "sine", 0.11]]) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(f * mult, now);
        g.gain.setValueAtTime(0.0001, now);
        g.gain.exponentialRampToValueAtTime(peak, now + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
        osc.connect(g).connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.30);
      }
      const rev = ctx.createOscillator();
      const revFilter = ctx.createBiquadFilter();
      const revG = ctx.createGain();
      rev.type = "sawtooth";
      const baseRpm = stage === 3 ? 95 : stage === 2 ? 125 : 165;
      rev.frequency.setValueAtTime(baseRpm, now + 0.04);
      rev.frequency.exponentialRampToValueAtTime(baseRpm * 2.1, now + 0.24);
      rev.frequency.exponentialRampToValueAtTime(baseRpm * 1.1, now + 0.52);
      revFilter.type = "lowpass";
      revFilter.frequency.value = 680;
      revG.gain.setValueAtTime(0.0001, now + 0.04);
      revG.gain.linearRampToValueAtTime(0.14, now + 0.18);
      revG.gain.exponentialRampToValueAtTime(0.0001, now + 0.55);
      rev.connect(revFilter).connect(revG).connect(ctx.destination);
      rev.start(now + 0.04);
      rev.stop(now + 0.56);
    } else if (stage === 0) {
      for (const [f, peak] of [[880.0, 0.24], [1108.73, 0.15], [1318.5, 0.15], [440.0, 0.18]]) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = "sawtooth";
        const flt = ctx.createBiquadFilter();
        flt.type = "lowpass";
        flt.frequency.setValueAtTime(3200, now);
        flt.frequency.exponentialRampToValueAtTime(800, now + 0.55);
        osc.frequency.setValueAtTime(f, now);
        g.gain.setValueAtTime(0.0001, now);
        g.gain.exponentialRampToValueAtTime(peak, now + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.58);
        osc.connect(flt).connect(g).connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.60);
      }
    }
  }

  const BASS_ROOTS = [73.42, 58.27, 49.00, 55.00];
  const LEAD_NOTES = [
    587.33, 0, 698.46, 659.25, 587.33, 0, 523.25, 587.33,
    466.16, 0, 587.33, 659.25, 698.46, 0, 880.00, 698.46,
    392.00, 0, 523.25, 587.33, 698.46, 0, 659.25, 587.33,
    440.00, 523.25, 554.37, 659.25, 783.99, 659.25, 554.37, 440.00,
  ];

  function scheduleSynthStep() {
    if (!active || finished || !bgmEnabled) return;
    const ctx = ensureAudio();
    if (!ctx || ctx.state !== "running") return;
    const now = ctx.currentTime;
    const step = bgmStep++;
    const s16 = step % 16;
    const bar = Math.floor(step / 16) % 4;
    const boostExcite = shockwaveActive ? 1.0 : nitroActive ? 0.55 : 0;

    if (s16 % 4 === 0 || s16 === 14) {
      const k = ctx.createOscillator();
      const kg = ctx.createGain();
      k.type = "sine";
      k.frequency.setValueAtTime(148, now);
      k.frequency.exponentialRampToValueAtTime(38, now + 0.095);
      kg.gain.setValueAtTime(s16 === 14 ? 0.18 : 0.28, now);
      kg.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
      k.connect(kg).connect(ctx.destination);
      k.start(now);
      k.stop(now + 0.15);
    }

    if (noiseBuf) {
      if (s16 === 4 || s16 === 12) {
        const sn = ctx.createBufferSource();
        sn.buffer = noiseBuf;
        const sf = ctx.createBiquadFilter();
        sf.type = "bandpass";
        sf.frequency.value = 1650;
        sf.Q.value = 0.7;
        const sg = ctx.createGain();
        sg.gain.setValueAtTime(0.16, now);
        sg.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
        sn.connect(sf).connect(sg).connect(ctx.destination);
        sn.start(now);
        sn.stop(now + 0.14);
      }
      const hh = ctx.createBufferSource();
      hh.buffer = noiseBuf;
      const hf = ctx.createBiquadFilter();
      hf.type = "highpass";
      hf.frequency.value = 6800;
      const hg = ctx.createGain();
      const hhPeak = (s16 % 4 === 2) ? 0.065 : 0.028;
      hg.gain.setValueAtTime(hhPeak, now);
      hg.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
      hh.connect(hf).connect(hg).connect(ctx.destination);
      hh.start(now);
      hh.stop(now + 0.05);
    }

    const root = BASS_ROOTS[bar];
    const bassFreq = (s16 % 2 === 1) ? root * 2 : root;
    const bs = ctx.createOscillator();
    const bf = ctx.createBiquadFilter();
    const bg = ctx.createGain();
    bs.type = "sawtooth";
    bs.frequency.setValueAtTime(bassFreq, now);
    bf.type = "lowpass";
    bf.Q.value = 3.2;
    const cutoff = 520 + boostExcite * 1400 + (s16 % 4 === 2 ? 320 : 0);
    bf.frequency.setValueAtTime(cutoff, now);
    bf.frequency.exponentialRampToValueAtTime(160, now + 0.095);
    bg.gain.setValueAtTime(0.13, now);
    bg.gain.exponentialRampToValueAtTime(0.0001, now + 0.10);
    bs.connect(bf).connect(bg).connect(ctx.destination);
    bs.start(now);
    bs.stop(now + 0.105);

    if (countdown <= 0) {
      const note = LEAD_NOTES[step % LEAD_NOTES.length];
      if (note > 0) {
        const ld = ctx.createOscillator();
        const lf = ctx.createBiquadFilter();
        const lg = ctx.createGain();
        ld.type = shockwaveActive ? "sawtooth" : "square";
        ld.frequency.setValueAtTime(note, now);
        lf.type = "lowpass";
        lf.frequency.setValueAtTime(1850 + boostExcite * 2400, now);
        lg.gain.setValueAtTime(0.0001, now);
        lg.gain.linearRampToValueAtTime(0.068 + boostExcite * 0.025, now + 0.01);
        lg.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
        ld.connect(lf).connect(lg).connect(ctx.destination);
        ld.start(now);
        ld.stop(now + 0.19);
      }
    }
  }

  function startRaceAudio() {
    stopRaceAudio();
    bgmStep = 0;
    const ctx = ensureAudio();
    bgmTimer = setInterval(scheduleSynthStep, 110);
    if (ctx && sfxEnabled) {
      try {
        engineOsc = ctx.createOscillator();
        const flt = ctx.createBiquadFilter();
        engineGain = ctx.createGain();
        engineOsc.type = "sawtooth";
        engineOsc.frequency.value = 85;
        flt.type = "lowpass";
        flt.frequency.value = 540;
        engineGain.gain.value = 0.0001;
        engineOsc.connect(flt).connect(engineGain).connect(ctx.destination);
        engineOsc.start();

        if (noiseBuf) {
          const dSrc = ctx.createBufferSource();
          dSrc.buffer = noiseBuf;
          dSrc.loop = true;
          const df = ctx.createBiquadFilter();
          df.type = "bandpass";
          df.frequency.value = 1180;
          df.Q.value = 4.5;
          driftGain = ctx.createGain();
          driftGain.gain.value = 0.0001;
          dSrc.connect(df).connect(driftGain).connect(ctx.destination);
          dSrc.start();
          engineOsc._driftSrc = dSrc;
        }
      } catch { /* ignore */ }
    }
  }

  function playVictoryFanfare() {
    if (!sfxEnabled) return;
    const ctx = ensureAudio();
    if (!ctx || ctx.state !== "running") return;
    const now = ctx.currentTime;
    const notes = [
      [523.25, 0.00, 0.28], [659.25, 0.09, 0.28], [783.99, 0.18, 0.30],
      [1046.5, 0.28, 0.85], [1318.5, 0.34, 0.85], [1567.98, 0.40, 0.90],
    ];
    for (const [f, delay, dur] of notes) {
      const osc = ctx.createOscillator();
      const flt = ctx.createBiquadFilter();
      const g = ctx.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(f, now + delay);
      flt.type = "lowpass";
      flt.frequency.setValueAtTime(3400, now + delay);
      flt.frequency.exponentialRampToValueAtTime(1100, now + delay + dur);
      g.gain.setValueAtTime(0.0001, now + delay);
      g.gain.linearRampToValueAtTime(0.11, now + delay + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);
      osc.connect(flt).connect(g).connect(ctx.destination);
      osc.start(now + delay);
      osc.stop(now + delay + dur + 0.03);
    }
  }

  function updateRaceEngineAudio() {
    if (!audioCtx || !engineOsc || !engineGain) return;
    const now = audioCtx.currentTime;
    if (!sfxEnabled || !active || finished) {
      engineGain.gain.setTargetAtTime(0.0001, now, 0.06);
      if (driftGain) driftGain.gain.setTargetAtTime(0.0001, now, 0.05);
      return;
    }
    // Engine RPM sawtooth climbs within each gear and drops at gear shift for realistic acoustic feel!
    const gearMin = [0, 11, 16, 20.5, 24.5][currentGear - 1] || 0;
    const gearSpan = [11, 5, 4.5, 4.5, 8][currentGear - 1] || 6;
    const inGearRpm = THREE.MathUtils.clamp((playerSpeed - gearMin) / gearSpan, 0, 1.2);
    const basePitch = countdown > 0
      ? 85 + Math.sin(now * 14) * 18
      : 86 + currentGear * 22 + inGearRpm * 95 + (shockwaveActive ? 65 : nitroActive ? 34 : 0);
    engineOsc.frequency.setTargetAtTime(basePitch, now, 0.045);
    const vol = countdown > 0 ? 0.045 : 0.055 + (playerSpeed / 38) * 0.055 + (nitroActive ? 0.025 : 0);
    engineGain.gain.setTargetAtTime(vol, now, 0.06);
    if (driftGain) {
      const wantDrift = (drifting && airHeight <= 0.1 && countdown <= 0) ? 0.095 : 0.0001;
      driftGain.gain.setTargetAtTime(wantDrift, now, 0.04);
    }
  }

  function stopRaceAudio() {
    if (bgmTimer) {
      clearInterval(bgmTimer);
      bgmTimer = null;
    }
    if (engineOsc) {
      try { engineOsc._driftSrc?.stop(); } catch { /* ignore */ }
      try { engineOsc.stop(); } catch { /* ignore */ }
      try { engineOsc.disconnect(); } catch { /* ignore */ }
      engineOsc = null;
      engineGain = null;
      driftGain = null;
    }
  }

  function setAudioSettings({ sound = true, music = true } = {}) {
    sfxEnabled = Boolean(sound);
    bgmEnabled = Boolean(music);
    updateRaceEngineAudio();
  }

  const group = new THREE.Group();
  group.name = "orbital-race-track";
  group.visible = false;
  scene.add(group);

  let trackAssembly = null;
  let trackLightingTier;

  const tmpFrame = { u: 0, p: new THREE.Vector3(), T: new THREE.Vector3(), R: new THREE.Vector3(), U: new THREE.Vector3(), curv: 0, inverted: false };
  const tmpMat = new THREE.Matrix4();
  const tmpNegT = new THREE.Vector3();
  function placeOnTrack(obj, dist, lat = 0, lift = 0) {
    track.sampleAtDist(dist, tmpFrame);
    obj.position.copy(tmpFrame.p).addScaledVector(tmpFrame.R, lat).addScaledVector(tmpFrame.U, lift);
    tmpNegT.copy(tmpFrame.T).negate();
    tmpMat.makeBasis(tmpFrame.R, tmpFrame.U, tmpNegT);
    obj.quaternion.setFromRotationMatrix(tmpMat);
  }

  // 4. 8 Track Obstacles (4 Central Split-Lane Bridge Pillars + 4 Alternating Laser Chicane Barriers!)
  const obstacles = BARRIERS.map(cfg => {
    const ob = createObstacleMesh(cfg.kind);
    group.add(ob.group);
    return { ...cfg, dist: 0, ...ob, cd: 0 };
  });

  // 5. 4 Holographic Stunt Jump Ramps
  const stuntRampConfigs = [
    { u: 0.135, lat: 2.6, type: "flat" },
    { u: 0.39, lat: -2.5, type: "barrel" },
    { u: 0.615, lat: 2.2, type: "flat" },
    { u: 0.845, lat: 2.8, type: "barrel" },
  ];
  const stuntRamps = stuntRampConfigs.map(cfg => {
    const ramp = createStuntRampMesh(cfg.type);
    group.add(ramp.group);
    return { ...cfg, dist: 0, ...ramp, cd: 0 };
  });

  // 6. 16 Glowing Neon Boost Pads
  const boostPadGeo = new THREE.PlaneGeometry(3.2, 6.4);
  boostPadGeo.rotateX(-HALF_PI);
  const boostPadMat = new THREE.MeshBasicMaterial({
    color: 0x577986, transparent: true, opacity: 0.74, depthWrite: false, side: THREE.DoubleSide,
  });
  const boostPads = Array.from({ length: 16 }, (_, idx) => {
    const u = (idx + 0.35) / 16;
    const lat = ((idx % 3) - 1) * 3.1;
    const mesh = new THREE.Mesh(boostPadGeo, boostPadMat);
    group.add(mesh);
    return { u, dist: 0, lat, mesh, cd: 0 };
  });

  // 7. 36 Collectible Pressurized Helium-3 / Cryo-Nitro Energy Canisters (replacing gold coins!)
  const cellCoreGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.72, 12);
  const cellCoreMat = new THREE.MeshBasicMaterial({
    color: 0x709aaf,
  });
  const cellCapGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.13, 12);
  const cellCapMat = new THREE.MeshStandardMaterial({
    color: 0x26313d, metalness: 0.85, roughness: 0.26,
  });
  const cellRingGeo = new THREE.TorusGeometry(0.34, 0.032, 8, 20);
  const cellRingMat = new THREE.MeshBasicMaterial({
    color: 0xb08b57,
  });
  const orbs = Array.from({ length: 36 }, (_, i) => {
    const u = (i + 0.5) / 36;
    const lat = Math.sin(i * 1.35) * 4.2;
    const mesh = new THREE.Group();
    const core = new THREE.Mesh(cellCoreGeo, cellCoreMat);
    const topCap = new THREE.Mesh(cellCapGeo, cellCapMat);
    topCap.position.y = 0.40;
    const botCap = new THREE.Mesh(cellCapGeo, cellCapMat);
    botCap.position.y = -0.40;
    const ring = new THREE.Mesh(cellRingGeo, cellRingMat);
    ring.rotation.x = Math.PI * 0.32;
    mesh.add(core, topCap, botCap, ring);
    mesh.rotation.z = 0.26;
    group.add(mesh);
    return { u, dist: 0, lat, mesh, active: true, respawn: 0 };
  });

  // Rebuild & swap entire 3D Roadside Architecture + Biome Terrain + Track Shader per Map!
  function applyTrackMap(mapIdx) {
    currentMapIdx = ((mapIdx % RACE_MAPS.length) + RACE_MAPS.length) % RACE_MAPS.length;
    const mapDef = RACE_MAPS[currentMapIdx];
    // The sector must be in place before sampling the ground under the track.
    if (active) onMapBiomeChange?.(700 + currentMapIdx * 137, mapDef.biomeIdx);
    track = buildTrackTable(mapDef, terrainHeight);
    const { totalLen } = track;
    trackAssembly = replaceRaceTrack(group, trackAssembly, createRaceTrackAssembly(track,terrainHeight));
    trackLightingTier = getRaceQuality();
    trackAssembly.setTier(trackLightingTier);
    raceLighting?.setTier(trackLightingTier);
    raceLighting?.enter([roverRig.rover,...rivals.map(rv=>rv.group)],[roverRig,...rivals.map(rv=>rv.rig)]);

    for (const ob of obstacles) {
      ob.dist = ob.u * totalLen;
      ob.cd = 0;
      ob.active = currentMapIdx === 1 || (ob.kind === "pillar") || (ob.u < 0.35);
      ob.group.visible = ob.active;
      placeOnTrack(ob.group, ob.dist, ob.lat, 0.02);
    }
    for (const ramp of stuntRamps) {
      ramp.dist = ramp.u * totalLen;
      ramp.cd = 0;
      placeOnTrack(ramp.group, ramp.dist, ramp.lat, 0.02);
    }
    for (const pad of boostPads) {
      pad.dist = pad.u * totalLen;
      pad.cd = 0;
      placeOnTrack(pad.mesh, pad.dist, pad.lat, 0.09);
    }
    for (const orb of orbs) {
      orb.dist = orb.u * totalLen;
      orb.active = true;
      orb.respawn = 0;
      orb.mesh.visible = true;
      placeOnTrack(orb.mesh, orb.dist, orb.lat, 0.95);
    }
  }

  // 8. Impact sparks share one dynamic line batch with grounded tire effects.
  let raceMotion = null;
  const sparks = [];
  const sparkDummy = new THREE.Object3D();

  const debrisGeo = new THREE.TetrahedronGeometry(0.095, 0);
  const debrisMat = new THREE.MeshStandardMaterial({
    color: 0x1e2834, emissive: 0xff9438, emissiveIntensity: 0.92, metalness: 0.88, roughness: 0.18, flatShading: true,
  });
  const debrisMesh = new THREE.InstancedMesh(debrisGeo, debrisMat, 32);
  debrisMesh.count = 0;
  debrisMesh.frustumCulled = false;
  group.add(debrisMesh);
  const debrisList = [];

  // Detailed Wreck Parts: 2 Detached Spinning Tires + 4 Scorched Carbon-Titanium Hull/Spoiler Plates that bounce physically off the track!
  const wreckTireGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.17, 12);
  wreckTireGeo.rotateZ(HALF_PI);
  const wreckTireMat = new THREE.MeshStandardMaterial({ color: 0x15181e, emissive: 0x3b1808, emissiveIntensity: 0.18, roughness: 0.78, metalness: 0.22 });
  const wreckPanelGeo = new THREE.BoxGeometry(0.55, 0.06, 0.34);
  const wreckPanelMat = new THREE.MeshStandardMaterial({ color: 0x202731, emissive: 0xd9681c, emissiveIntensity: 0.38, roughness: 0.36, metalness: 0.88 });
  const wreckParts = Array.from({ length: 6 }, (_, idx) => {
    const mesh = new THREE.Mesh(idx < 2 ? wreckTireGeo : wreckPanelGeo, idx < 2 ? wreckTireMat : wreckPanelMat);
    mesh.visible = false;
    group.add(mesh);
    return { mesh, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, t: 0, dur: 0, groundY: 0 };
  });

  // Realistic Hot Spark Flash + Subtle Low-Profile Dust/Pressure Shockwave Ring (removed neon purple arcade ring!)
  const kdFlashMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color().setRGB(3.2, 1.85, 0.68), toneMapped: false, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const kdFlashCore = new THREE.Mesh(new THREE.SphereGeometry(0.42, 14, 10), kdFlashMat);
  kdFlashCore.visible = false;
  group.add(kdFlashCore);

  let contactFlashTime=0;

  // Realistic Charcoal-Slate Wreck Smoke Plume (18 instanced puffs billowing from the damaged rival!)
  const smokeGeo = new THREE.DodecahedronGeometry(0.32, 0);
  const smokeMat = new THREE.MeshBasicMaterial({
    color: 0x262930, transparent: true, opacity: 0.68, depthWrite: false,
  });
  const smokeMesh = new THREE.InstancedMesh(smokeGeo, smokeMat, 18);
  smokeMesh.count = 0;
  smokeMesh.frustumCulled = false;
  group.add(smokeMesh);
  const smokePuffs = [];

  // Two tight vacuum plumes and the line-side timing lamps acknowledge receipt.
  const finishPlume = new THREE.Group();
  finishPlume.name = "finish telemetry exhaust";
  const exhaustShape = new THREE.CylinderGeometry(0.31,0.115,1,12,1,true);
  const exhaustCore = softBeam(new THREE.Color(0xbddef5));
  const exhaustHalo = softBeam(new THREE.Color(0x517fb3));
  for(const side of [-1,1]){
    const outer = new THREE.Mesh(exhaustShape,exhaustHalo);
    const inner = new THREE.Mesh(exhaustShape,exhaustCore);
    outer.position.set(side*0.52,0.42,1.86);
    inner.position.set(side*0.52,0.42,1.66);
    outer.rotation.x = inner.rotation.x = HALF_PI;
    outer.scale.y=1.58;
    inner.scale.set(0.42,1.14,0.42);
    finishPlume.add(outer,inner);
  }
  finishPlume.visible=false;
  group.add(finishPlume);

  function emitSmokePuff(origin, upDir) {
    if (smokePuffs.length >= 18) smokePuffs.shift();
    smokePuffs.push({
      x: origin.x + (Math.random() - 0.5) * 0.7,
      y: origin.y + 0.35 + Math.random() * 0.25,
      z: origin.z + (Math.random() - 0.5) * 0.7,
      vx: upDir.x * (1.2 + Math.random() * 1.4) + (Math.random() - 0.5) * 1.2,
      vy: upDir.y * (1.5 + Math.random() * 1.8) + 0.8,
      vz: upDir.z * (1.2 + Math.random() * 1.4) + (Math.random() - 0.5) * 1.2,
      t: 0, dur: 0.85 + Math.random() * 0.35,
    });
  }

  function emitSparks(origin, forwardDir, upDir, count = 4) {
    for (let i = 0; i < count; i++) {
      if (sparks.length >= 36) sparks.shift();
      const spread = (Math.random() - 0.5) * 1.4;
      const vx = -forwardDir.x * (7 + Math.random() * 6) + upDir.x * (2.5 + Math.random() * 4) + spread;
      const vy = -forwardDir.y * (7 + Math.random() * 6) + upDir.y * (2.5 + Math.random() * 4) + spread;
      const vz = -forwardDir.z * (7 + Math.random() * 6) + upDir.z * (2.5 + Math.random() * 4) + spread;
      sparks.push({
        x: origin.x + (Math.random() - 0.5) * 0.9,
        y: origin.y + (Math.random() - 0.5) * 0.3,
        z: origin.z + (Math.random() - 0.5) * 0.9,
        vx, vy, vz, t: 0, dur: 0.26 + Math.random() * 0.20,
      });
    }
  }

  function emitShatterDebris(origin, upDir) {
    debrisList.length = 0;
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * TAU + Math.random() * 0.3;
      const outSpeed = 3.0 + Math.random() * 5.2;
      const upSpeed = 2.8 + Math.random() * 4.5;
      debrisList.push({
        x: origin.x + (Math.random() - 0.5) * 0.7,
        y: origin.y + 0.45 + Math.random() * 0.35,
        z: origin.z + (Math.random() - 0.5) * 0.7,
        vx: Math.cos(a) * outSpeed + upDir.x * upSpeed,
        vy: upDir.y * upSpeed + (Math.random() - 0.1) * 3.0,
        vz: Math.sin(a) * outSpeed + upDir.z * upSpeed,
        rx: 7 + Math.random() * 11, ry: 7 + Math.random() * 11,
        t: 0, dur: 1.25 + Math.random() * 0.40,
      });
    }
    // Launch 6 sculpted detached tires & glowing armor plates that bounce physically off the road!
    for (let i = 0; i < wreckParts.length; i++) {
      const wp = wreckParts[i];
      const a = (i / wreckParts.length) * TAU + 0.4;
      const outV = 3.2 + Math.random() * 3.8;
      wp.mesh.position.set(origin.x + (Math.random() - 0.5) * 0.5, origin.y + 0.55, origin.z + (Math.random() - 0.5) * 0.5);
      wp.mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      wp.mesh.visible = true;
      wp.vx = Math.cos(a) * outV;
      wp.vy = 4.6 + Math.random() * 3.6;
      wp.vz = Math.sin(a) * outV;
      wp.rx = 6 + Math.random() * 8;
      wp.ry = 5 + Math.random() * 8;
      wp.rz = 6 + Math.random() * 8;
      wp.groundY = origin.y + 0.14;
      wp.t = 0;
      wp.dur = 1.65;
    }
    for (let i = 0; i < 6; i++) emitSmokePuff(origin, upDir);
    kdFlashCore.position.copy(origin).addScaledVector(upDir, 0.55);
    kdFlashCore.scale.setScalar(0.5);
    kdFlashCore.visible = true;
    kdFlashMat.opacity = 0.95;

    contactFlashTime=0.15;
  }

  // 9. Orbital Tractor-Beam Rescue Cone
  const rescueBeamMat = softBeam(new THREE.Color(0x91afc4),true);
  rescueBeamMat.uniforms.gain.value=0.42;
  const rescueBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.68,0.32,6.2,14,1,true),rescueBeamMat);
  rescueBeam.visible = false;
  group.add(rescueBeam);

  const rivals = TEST_FLEET.map((cfg, idx) => {
    const rig = createRivalRover();
    rig.setChassis(cfg.chassis);
    rig.setRaceLivery?.(cfg);
    group.add(rig.rover);
    const rv = { ...cfg, idx, rig, group: rig.rover };
    resetPilot(rv);
    return rv;
  });

  function poseFleet(dt, time) {
    for (const rv of rivals) {
      if (rv.kdTimer > 0) continue;
      placeOnTrack(rv.group, rv.dist, rv.lat, 0.02);
      rv.group.rotateY(rv.headingYaw);
      rv.group.updateMatrix();
      for (const { hub, steering, treadSpin, tireRadius, z } of rv.rig.wheelHubs) {
        hub.rotation.x = dt ? hub.rotation.x - rv.speed * dt / (tireRadius || 0.275) : 0;
        if (treadSpin) treadSpin.rotation.x = hub.rotation.x;
        if (steering) steering.rotation.y = -Math.sign(z || 0) * rv.headingYaw * 0.8;
      }
      rv.rig.setRaceAttitude?.(rv);
      rv.rig.setBoostVisual?.(!rv.braking && (rv.aiBoosting || rv.pitch > 0.014), dt || 1, time);
    }

  }

  // Reuse the small instanced debris budget. No full wreck effect for a rub.
  function contactFlash(rv) {
    track.sampleAtDist(rv.dist, tmpFrame);
    const { p, R, T, U } = tmpFrame;
    p.addScaledVector(R, rv.lat).addScaledVector(U, 0.38);
    emitSparks(p, T, U, 7);
    for (let i = 0; i < 3 && debrisList.length < 32; ++i) {
      const v = tmpNegT.copy(T).multiplyScalar(-2 - i).addScaledVector(U, 1.7 + i).addScaledVector(R, 2*i - 2);
      debrisList.push({ x: p.x, y: p.y, z: p.z, vx: v.x, vy: v.y, vz: v.z,
        rx: 13 + i, ry: 17 - i, t: 0, dur: 0.27 + i * 0.07 });
    }
  }

  // HUD DOM
  const hud = document.createElement("div");
  hud.id = "race-hud";
  hud.hidden = true;
  hud.innerHTML = `
    <div class="race-top-left">
      <div class="race-pos-badge">
        <span class="race-micro-label">${t("名次", "POSITION")}</span>
        <span id="race-pos-num" class="race-pos-num">1st</span>
        <span class="race-pos-sub">/ 4</span>
      </div>
      <div class="race-lap-pill">
        <span id="race-sector-label">SELENE STARPORT / S1</span>
        <strong id="race-lap-text">LAP 1 / ${TOTAL_LAPS}</strong>
      </div>
      <button type="button" id="race-map-btn" class="race-map-switch-btn">${t("切换赛道 [M]", "Switch Track [M]")}</button>
    </div>
    <div class="race-top-right">
      <canvas id="race-minimap" class="race-minimap" width="124" height="124"></canvas>
      <button type="button" id="race-quit" class="race-quit-btn">${t("退出赛事 [Esc]", "Exit Race [Esc]")}</button>
    </div>
    <div class="race-message-lane">
      <div id="race-status-toast" class="race-status-toast"></div>
      <div id="race-live-badge" class="race-live-badge"></div>
      <div id="race-rival-alert" class="race-rival-alert"></div>
      <div id="race-shock-prompt" class="race-shock-prompt" data-show="false">${t("脉冲就绪 / [空格] 释放", "PULSE ARMED / [SPACE] RELEASE")}</div>
      <div id="race-finish-wreath" class="race-finish-wreath" data-show="false">
        <strong id="race-finish-title">${t("计时确认", "TIMING CONFIRMED")}</strong>
        <span id="race-finish-sub">SELENE RANGE / FINISH TELEMETRY</span>
      </div>
      <div id="race-center-banner" class="race-center-banner"></div>
    </div>
    <div class="race-mobile-btns">
      <button type="button" id="race-touch-drift" class="race-touch-btn drift">DRIFT<br>STUNT</button>
      <button type="button" id="race-touch-nitro" class="race-touch-btn">NITRO</button>
      <button type="button" id="race-touch-shock" class="race-touch-btn shock" disabled>SHOCK<br>WAVE</button>
    </div>
    <div class="race-bottom-dash">
      <div class="race-dash-head">
        <div class="race-speed-box">
          <span id="race-speed-val" class="race-speed-val">000</span>
          <span class="race-speed-unit">KM/H</span>
          <span id="race-gear-pill" class="race-gear-pill">G1</span>
          <span id="race-slope-tag" class="race-slope-tag"></span>
        </div>
        <span id="race-nitro-state" class="race-nitro-state">NITRO 45%</span>
      </div>
      <div class="race-nitro-track" role="meter" aria-label="${t("氮气", "Nitro")}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="45">
        <div id="race-nitro-fill" class="race-nitro-fill"></div>
        <div class="race-nitro-thresh" title="Shockwave 70%"></div>
      </div>
      <div class="race-controls-hint">
        <span>${t("[W/↑]油门 [A/D]转向 [Shift]甩尾漂移/斜坡滚筒", "[W]Gas [A/D]Steer [Shift]Drift / Ramp Barrel-Roll")}</span>
        <span>${t("[Space]推进加速 / 满额释放脉冲", "[Space]Boost / Release charged pulse")}</span>
      </div>
    </div>
  `;
  document.body.append(hud);

  const kdCinematic = document.createElement("div");
  kdCinematic.id = "race-kd-cinematic";
  kdCinematic.innerHTML = `
    <div class="race-kd-bar-top"></div>
    <div class="race-kd-stamp">
      <strong id="race-kd-title">CONTACT EVENT / 碰撞确认</strong>
      <span id="race-kd-sub">FALCON-12 SHATTERED · +40 CR &amp; +35% NITRO</span>
    </div>
    <div class="race-kd-bar-bot"></div>
  `;
  document.body.append(kdCinematic);
  const kdTitleEl = kdCinematic.querySelector("#race-kd-title");
  const kdSubEl = kdCinematic.querySelector("#race-kd-sub");

  const posNumEl = hud.querySelector("#race-pos-num");
  const sectorLabelEl = hud.querySelector("#race-sector-label");
  const lapTextEl = hud.querySelector("#race-lap-text");
  const speedValEl = hud.querySelector("#race-speed-val");
  const gearPillEl = hud.querySelector("#race-gear-pill");
  const slopeTagEl = hud.querySelector("#race-slope-tag");
  const nitroStateEl = hud.querySelector("#race-nitro-state");
  const nitroTrackEl = hud.querySelector(".race-nitro-track");
  const nitroFillEl = hud.querySelector("#race-nitro-fill");
  const shockPromptEl = hud.querySelector("#race-shock-prompt");
  const finishWreathEl = hud.querySelector("#race-finish-wreath");
  const finishTitleEl = hud.querySelector("#race-finish-title");
  const finishSubEl = hud.querySelector("#race-finish-sub");
  const centerBannerEl = hud.querySelector("#race-center-banner");
  const toastEl = hud.querySelector("#race-status-toast");
  const liveBadgeEl = hud.querySelector("#race-live-badge");
  const rivalAlertEl = hud.querySelector("#race-rival-alert");
  const minimapCanvas = hud.querySelector("#race-minimap");
  const minimapCtx = minimapCanvas.getContext("2d");
  const touchDriftBtn = hud.querySelector("#race-touch-drift");
  const touchNitroBtn = hud.querySelector("#race-touch-nitro");
  const touchShockBtn = hud.querySelector("#race-touch-shock");

  const podiumBackdrop = document.createElement("div");
  podiumBackdrop.id = "race-podium-backdrop";
  podiumBackdrop.className = "visor-dialog-scrim";
  podiumBackdrop.hidden = true;
  document.body.append(podiumBackdrop);
  podiumBackdrop.addEventListener("keydown", event => {
    if (event.key !== "Tab" || podiumBackdrop.hidden) return;
    const actions = [...podiumBackdrop.querySelectorAll("button:not([disabled]):not([hidden])")];
    const edge = event.shiftKey ? actions[0] : actions.at(-1);
    const wrap = event.shiftKey ? actions.at(-1) : actions[0];
    if (wrap && (document.activeElement === edge || !actions.includes(document.activeElement))) {
      event.preventDefault();
      wrap.focus();
    }
  });

  let active = false;
  let finishing = false;
  let finishCelebrationTimer = 0;
  let finishResult = null;
  let finished = false;
  let mapSelectOpen = false;
  let countdown = 3.2;
  let raceTime = 0;
  let playerDist = 0;
  let playerLat = 0;
  let playerSpeed = 0;
  let lateralVel = 0;
  let steerSm = 0;
  let prevLap = 1;
  let headingYaw = 0;
  let yawRate = 0;
  let slipAngle = 0;
  let frontSteer = 0;
  let drifting = false;
  let driftMeters = 0;
  let chassisPitch = 0;
  let chassisRoll = 0;
  let currentGear = 1;
  let gearShiftTimer = 0;
  let airHeight = 0;
  let airVelY = 0;
  let stuntSpinYaw = 0;
  let stuntSpinRate = 0;
  let stuntBarrelRoll = 0;
  let stuntBarrelRate = 0;
  let slipstreaming = false;
  let takedowns = 0;
  let stuntsDone = 0;
  let nitro = 45;
  let nitroActive = false;
  let boostTailTimer = 0;
  let shockwaveActive = false;
  let rescueTimer = 0;
  let rescueFromLat = 0;
  let orbsCollected = 0;
  let topSpeedKmh = 0;
  let toastTimer = 0;
  let bannerTimer=0;
  let touchDriftHeld = false;
  let touchNitroHeld = false;
  let touchShockTapped = false;
  let queuedSpaceTap = false;
  let queuedShiftTap = false;
  let lastShiftTap = -1;
  let prevShiftDown = false;
  let prevSpaceDown = false;
  window.addEventListener("keydown", e => {
    if (!active || finished || mapSelectOpen || countdown > 0) return;
    if (e.code === "Space" && !e.repeat) queuedSpaceTap = true;
    if ((e.code === "ShiftLeft" || e.code === "ShiftRight") && !e.repeat) queuedShiftTap = true;
  });
  let podiumKeyHandler = null;
  let currentChassis = "explorer";
  let camBackSm = 5.8;
  let camLatSm = 0;
  let camYawSm = 0;
  let kdCamTimer = 0;
  let kdCamRival = null;
  const wheelLoads = [1, 1, 1, 1, 1, 1];
  const dishSweepTarget = new THREE.Vector3();

  const camPos = new THREE.Vector3();
  const camUp = new THREE.Vector3(0, 1, 0);
  const camTarget = new THREE.Vector3();
  const desiredCamPos = new THREE.Vector3();
  const desiredCamTarget = new THREE.Vector3();
  const pFrame = { u: 0, p: new THREE.Vector3(), T: new THREE.Vector3(), R: new THREE.Vector3(), U: new THREE.Vector3(), curv: 0, inverted: false };
  const rFrame = { u: 0, p: new THREE.Vector3(), T: new THREE.Vector3(), R: new THREE.Vector3(), U: new THREE.Vector3(), curv: 0, inverted: false };
  const roverBasis = new THREE.Matrix4();
  const negT = new THREE.Vector3();
  const localRot = new THREE.Euler();
  const localQuat = new THREE.Quaternion();

  // Allocate race track and lighting only after the player selects a circuit.

  function showToast(msg) {
    if (kdCamTimer > 0) return;
    toastEl.textContent = msg;
    toastEl.dataset.show = "true";
    toastTimer = 1.65;
  }

  function clearPodiumKeys() {
    if (podiumKeyHandler) {
      window.removeEventListener("keydown", podiumKeyHandler);
      podiumKeyHandler = null;
    }
  }

  function triggerTakedownCutaway(rv, methodLabel) {
    const sideSign = rv.lat >= playerLat ? 1 : -1;
    rv.kdTimer = 1.75;
    rv.kdSpin = 0;
    rv.kdHeight = 0;
    rv.kdSide = sideSign;
    rv.kdStartLat = rv.lat;
    rv.kdTargetLat = THREE.MathUtils.clamp(rv.lat + sideSign * 3.5, -TRACK_HALF_W + 0.9, TRACK_HALF_W - 0.9);
    rv.aiNitroTimer = 0;
    rv.aiBoosting = false;
    rv.speed = Math.max(16, playerSpeed * 0.68);
    rv.dist = Math.max(rv.dist, playerDist + 2.8);
    placeOnTrack(rv.group, rv.dist, rv.lat, 0.05);
    takedowns += 1;
    nitro = Math.min(100, nitro + (nitroActive || shockwaveActive ? 30 : 35));
    playerSpeed = Math.min(38.5, playerSpeed + 3.0);
    emitSparks(rv.group.position, pFrame.T, pFrame.U, 26);
    emitShatterDebris(rv.group.position, pFrame.U);
    playTakedownCrashSfx();
    kdCamTimer = 1.42;
    kdCamRival = rv;
    kdTitleEl.textContent = t(`💥 KNOCKDOWN! // ${methodLabel}`, `💥 KNOCKDOWN! // ${methodLabel}`);
    kdSubEl.textContent = t(`击碎弹飞 ${rv.name} · 赏金 +40 矿币 & +35% 氮气`, `${rv.name} SHATTERED · +40 CR & +35% NITRO`);
    kdCinematic.dataset.active = "true";
    toastEl.dataset.show = "false";
    liveBadgeEl.dataset.show = "false";
    rivalAlertEl.dataset.show = "false";
    onHitStop?.(0.055);
    onJuice?.({ crit: true, tier: 3 });
  }

  touchDriftBtn.addEventListener("pointerdown", e => { e.preventDefault(); touchDriftHeld = true; });
  const endTouchDrift = () => { touchDriftHeld = false; };
  touchDriftBtn.addEventListener("pointerup", endTouchDrift);
  touchDriftBtn.addEventListener("pointercancel", endTouchDrift);

  touchNitroBtn.addEventListener("pointerdown", e => { e.preventDefault(); touchNitroHeld = true; });
  const endTouchNitro = () => { touchNitroHeld = false; };
  touchNitroBtn.addEventListener("pointerup", endTouchNitro);
  touchNitroBtn.addEventListener("pointercancel", endTouchNitro);
  touchShockBtn.addEventListener("pointerdown", e => { e.preventDefault(); touchShockTapped = true; });

  hud.querySelector("#race-map-btn").addEventListener("click", () => {
    openMapSelectModal();
  });
  hud.querySelector("#race-quit").addEventListener("click", () => {
    stop();
    onExitMenu?.();
  });

  function drawMinimap() {
    const ctx = minimapCtx;
    ctx.clearRect(0, 0, 124, 124);
    ctx.save();
    ctx.translate(62, 62);
    const scale = 0.44;
    ctx.beginPath();
    for (let i = 0; i <= track.frames.length; i += 6) {
      const fr = track.frames[i % track.frames.length];
      const mx = fr.p.x * scale;
      const my = fr.p.z * scale;
      if (i === 0) ctx.moveTo(mx, my);
      else ctx.lineTo(mx, my);
    }
    ctx.closePath();
    ctx.strokeStyle = `${track.mapDef.swatch}88`;
    ctx.lineWidth = 2.5;
    ctx.stroke();

    for (const rv of rivals) {
      track.sampleAtDist(rv.dist, rFrame);
      ctx.fillStyle = `#${rv.color.toString(16).padStart(6, "0")}`;
      ctx.beginPath();
      ctx.arc(rFrame.p.x * scale, rFrame.p.z * scale, 3.3, 0, TAU);
      ctx.fill();
    }
    track.sampleAtDist(playerDist, rFrame);
    ctx.fillStyle = shockwaveActive ? "#d7ae76" : "#ffffff";
    ctx.beginPath();
    ctx.arc(rFrame.p.x * scale, rFrame.p.z * scale, 4.5, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  function currentRank() {
    let rank = 1;
    for (const rv of rivals) {
      if (rv.dist > playerDist) rank++;
    }
    return rank;
  }

  function rankSuffix(r) {
    return r === 1 ? "1st" : r === 2 ? "2nd" : r === 3 ? "3rd" : "4th";
  }

  function openMapSelectModal() {
    clearPodiumKeys();
    mapSelectOpen = true;
    kdCinematic.dataset.active = "false";
    onPauseChange?.(true);
    let focusIdx = currentMapIdx;

    function selectMapAndStart(idx) {
      clearPodiumKeys();
      mapSelectOpen = false;
      podiumBackdrop.hidden = true;
      onPauseChange?.(false);
      launchRaceOnMap(idx);
    }

    function renderMapSelect() {
      podiumBackdrop.innerHTML = `
        <section class="race-podium-card visor-dialog" data-visor-size="race" role="dialog" aria-modal="true" aria-labelledby="race-dialog-title">
          <header class="race-terminal-heading">
            <span class="race-kicker visor-dialog-kicker">SELENE TERMINAL / MAGLEV PROVING PROGRAM</span>
            <h2 id="race-dialog-title">${t("选择赛道", "Select circuit")}</h2>
            <span class="race-terminal-help">${t("3 条测试线路 / 每场 3 圈", "3 certified circuits / 3 laps per heat")}</span>
          </header>
          <div class="race-map-grid">
            ${RACE_MAPS.map((m, idx) => `
              <button type="button" class="race-map-card" data-map-idx="${idx}" data-kb-focus="${idx === focusIdx}">
                <span>
                  <span class="race-map-index">${t(m.diff,m.diffEn)}</span>
                  <span class="race-map-title">${t(m.name,m.nameEn)}</span>
                  <span class="race-map-note">${t(m.desc,m.descEn)}</span>
                </span>
                <span class="race-map-action">${String(idx+1).padStart(2,"0")} / ${t("进入赛道","DEPLOY TO CIRCUIT")}</span>
              </button>
            `).join("")}
          </div>
          <footer class="race-map-actions">
            <span class="race-terminal-help">${t("[← / → / A / D] 选择 · [Enter / 空格] 发车 · [1 / 2 / 3] 快捷键", "[← / → / A / D] Select · [Enter / Space] Deploy · [1 / 2 / 3] Circuit")}</span>
            <button type="button" id="race-map-cancel">${t("返回首页", "Main Menu")}</button>
          </footer>
        </section>
      `;
      for (const btn of podiumBackdrop.querySelectorAll("[data-map-idx]")) {
        btn.addEventListener("mouseenter", () => {
          focusIdx = Number(btn.dataset.mapIdx);
          podiumBackdrop.querySelectorAll("[data-map-idx]").forEach((el, i) => { el.dataset.kbFocus = String(i === focusIdx); });
        });
        btn.addEventListener("click", () => selectMapAndStart(Number(btn.dataset.mapIdx)));
      }
      podiumBackdrop.querySelector('[data-kb-focus="true"]')?.focus({preventScroll:true});
      podiumBackdrop.querySelector("#race-map-cancel").addEventListener("click", () => {
        clearPodiumKeys();
        mapSelectOpen = false;
        podiumBackdrop.hidden = true;
        stop();
        onExitMenu?.();
      });
    }

    podiumKeyHandler = event => {
      if (!mapSelectOpen) return;
      if (event.code === "ArrowLeft" || event.code === "KeyA") {
        event.preventDefault();
        focusIdx = (focusIdx + RACE_MAPS.length - 1) % RACE_MAPS.length;
        renderMapSelect();
      } else if (event.code === "ArrowRight" || event.code === "KeyD") {
        event.preventDefault();
        focusIdx = (focusIdx + 1) % RACE_MAPS.length;
        renderMapSelect();
      } else if (event.code === "Enter" || event.code === "Space") {
        event.preventDefault();
        selectMapAndStart(focusIdx);
      } else if (["Digit1", "Digit2", "Digit3"].includes(event.code)) {
        event.preventDefault();
        selectMapAndStart(Number(event.code.slice(-1)) - 1);
      }
    };
    window.addEventListener("keydown", podiumKeyHandler);
    podiumBackdrop.hidden = false;
    renderMapSelect();
  }

  function openPodiumModal() {
    finished = true;
    nitroActive = false;
    shockwaveActive = false;
    drifting = false;
    kdCamTimer = 0;
    kdCinematic.dataset.active = "false";
    updateRaceEngineAudio();
    onPauseChange?.(true);
    const { rank, totalCredits, takedowns, stuntsDone, orbsCollected, raceTime, topSpeedKmh } = finishResult;
    let focusIdx = 0;
    const nextMap = RACE_MAPS[(currentMapIdx + 1) % RACE_MAPS.length];

    function doNextMap() {
      clearPodiumKeys();
      podiumBackdrop.hidden = true;
      onPauseChange?.(false);
      launchRaceOnMap((currentMapIdx + 1) % RACE_MAPS.length);
    }
    function doPickMap() {
      clearPodiumKeys();
      openMapSelectModal();
    }
    function doHangar() {
      clearPodiumKeys();
      podiumBackdrop.hidden = true;
      stop();
      onOpenHangar?.();
    }
    function doMenu() {
      clearPodiumKeys();
      podiumBackdrop.hidden = true;
      stop();
      onExitMenu?.();
    }

    function renderPodium() {
      podiumBackdrop.innerHTML = `
        <section class="race-podium-card visor-dialog" data-visor-size="race" role="dialog" aria-modal="true" aria-labelledby="race-dialog-title">
          <header class="race-terminal-heading">
            <span class="race-kicker visor-dialog-kicker">${track.mapDef.code} / TELEMETRY VERIFIED</span>
            <h2 id="race-dialog-title" class="race-podium-rank">${t(`第 ${rank} 名完赛`, `${rankSuffix(rank).toUpperCase()} PLACE`)}</h2>
            <span class="race-terminal-summary">${t(`+ ${totalCredits} CR 已入账 · 击倒 ${takedowns} 次 / 特技 ${stuntsDone} 次 / 氦-3 ${orbsCollected} 支`, `+ ${totalCredits} CR settled · ${takedowns} Knockdowns / ${stuntsDone} Stunts / ${orbsCollected} He-3 Cells`)}</span>
          </header>
          <div class="race-podium-stats">
            <div class="race-podium-stat"><span>${t("3圈总用时", "3-LAP TIME")}</span><strong>${raceTime.toFixed(1)}s</strong></div>
            <div class="race-podium-stat"><span>${t("最高表显极速", "TOP SPEED")}</span><strong>${topSpeedKmh} KM/H</strong></div>
            <div class="race-podium-stat"><span>${t("碰撞击倒", "KNOCKDOWNS")}</span><strong>${takedowns} KD</strong></div>
            <div class="race-podium-stat"><span>${t("总奖金", "CREDITS")}</span><strong>+${totalCredits} CR</strong></div>
          </div>
          <div class="race-podium-actions">
            <button type="button" class="visor-primary" id="race-next-map" data-kb-focus="${focusIdx === 0}">${t(`下一张图：${nextMap.name} [Enter]`, `Next: ${nextMap.nameEn} [Enter]`)}</button>
            <button type="button" id="race-pick-map" data-kb-focus="${focusIdx === 1}">${t("自选赛道 (3张)", "Select Circuit (3)")}</button>
            <button type="button" id="race-hangar" data-kb-focus="${focusIdx === 2}">${t("进入机库改装", "Open 3D Hangar")}</button>
            <button type="button" id="race-menu" data-kb-focus="${focusIdx === 3}">${t("返回首页", "Main Menu")}</button>
          </div>
          <div class="race-terminal-help">${t("[← / → / A / D] 切换选项 · [Enter / 空格] 确认", "[← / → / A / D] Switch · [Enter / Space] Confirm")}</div>
        </section>
      `;
      podiumBackdrop.querySelector('[data-kb-focus="true"]')?.focus({preventScroll:true});
      podiumBackdrop.querySelector("#race-next-map").addEventListener("click", doNextMap);
      podiumBackdrop.querySelector("#race-pick-map").addEventListener("click", doPickMap);
      podiumBackdrop.querySelector("#race-hangar").addEventListener("click", doHangar);
      podiumBackdrop.querySelector("#race-menu").addEventListener("click", doMenu);
    }

    podiumKeyHandler = event => {
      if (!finished || mapSelectOpen) return;
      if (event.code === "ArrowLeft" || event.code === "KeyA") {
        event.preventDefault();
        focusIdx = (focusIdx + 3) % 4;
        renderPodium();
      } else if (event.code === "ArrowRight" || event.code === "KeyD") {
        event.preventDefault();
        focusIdx = (focusIdx + 1) % 4;
        renderPodium();
      } else if (event.code === "Enter" || event.code === "Space") {
        event.preventDefault();
        if (focusIdx === 0) doNextMap();
        else if (focusIdx === 1) doPickMap();
        else if (focusIdx === 2) doHangar();
        else doMenu();
      }
    };
    window.addEventListener("keydown", podiumKeyHandler);
    podiumBackdrop.hidden = false;
    renderPodium();
  }

  function launchRaceOnMap(mapIdx = currentMapIdx) {
    clearPodiumKeys();
    active = true;
    applyTrackMap(mapIdx);
    finishing = false;
    finishCelebrationTimer = 0;
    finishResult = null;
    finished = false;
    mapSelectOpen = false;
    countdown = 3.2;
    raceTime = 0;
    playerDist = 0;
    playerLat = 0;
    playerSpeed = 0;
    lateralVel = 0;
    steerSm = 0;
    prevLap = 1;
    headingYaw = 0;
    yawRate = 0;
    slipAngle = 0;
    frontSteer = 0;
    drifting = false;
    driftMeters = 0;
    chassisPitch = 0;
    chassisRoll = 0;
    currentGear = 1;
    gearShiftTimer = 0;
    airHeight = 0;
    airVelY = 0;
    stuntSpinYaw = 0;
    stuntSpinRate = 0;
    stuntBarrelRoll = 0;
    stuntBarrelRate = 0;
    slipstreaming = false;
    takedowns = 0;
    stuntsDone = 0;
    nitro = 45;
    nitroActive = false;
    shockwaveActive = false;
    boostTailTimer = 0;
    rescueTimer = 0;
    orbsCollected = 0;
    topSpeedKmh = 0;
    toastTimer = 0;
    touchDriftHeld = false;
    touchNitroHeld = false;
    touchShockTapped = false;
    queuedSpaceTap = false;
    queuedShiftTap = false;
    prevShiftDown = false;
    prevSpaceDown = false;
    camBackSm = 5.6;
    camLatSm = 0;
    camYawSm = 0;
    kdCamTimer = 0;
    kdCamRival = null;
    kdCinematic.dataset.active = "false";
    contactFlashTime=0;
    kdFlashCore.visible = false;
    finishPlume.visible = false;
    for (const wp of wreckParts) wp.mesh.visible = false;
    sparks.length = 0;
    raceMotion?.dispose();
    raceMotion = createRaceMotion(group);
    debrisList.length = 0;
    debrisMesh.count = 0;
    smokePuffs.length = 0;
    smokeMesh.count = 0;
    bannerTimer=0;
    centerBannerEl.style.opacity="0";
    shockPromptEl.dataset.show = "false";
    finishWreathEl.dataset.show = "false";

    startRaceAudio();
    playCountdownCue(3);

    for (const rv of rivals) resetPilot(rv);
    poseFleet(0, 0);
    rescueBeam.visible = false;
    group.visible = true;
    hud.hidden = false;
    podiumBackdrop.hidden = true;
    toastEl.dataset.show = "false";
    liveBadgeEl.dataset.show = "false";
    rivalAlertEl.dataset.show = "false";

    track.sampleAtDist(0, pFrame);
    roverRig.rover.position.copy(pFrame.p).addScaledVector(pFrame.U, 0.02);
    negT.copy(pFrame.T).negate();
    roverBasis.makeBasis(pFrame.R, pFrame.U, negT);
    roverRig.rover.quaternion.setFromRotationMatrix(roverBasis);
    camPos.copy(pFrame.p).addScaledVector(pFrame.T, -6.2).addScaledVector(pFrame.U, 2.5);
    camUp.copy(pFrame.U);
    camTarget.copy(pFrame.p).addScaledVector(pFrame.T, 5.0).addScaledVector(pFrame.U, 0.9);
    camera.position.copy(camPos);
    camera.up.copy(camUp);
    camera.lookAt(camTarget);
    drawMinimap();
  }

  function start(chassisId = "explorer", mapIdx = currentMapIdx, {select=false}={}) {
    currentChassis = chassisId;
    if(select) {
      active=true; finishing=false; finished=false;
      group.visible=false; hud.hidden=true;
      openMapSelectModal();
    } else launchRaceOnMap(mapIdx);
  }

  function stop() {
    clearPodiumKeys();
    stopRaceAudio();
    raceLighting?.exit();
    if (active && trackAssembly) onMapBiomeChange?.(null);
    trackAssembly=replaceRaceTrack(group,trackAssembly,null);
    active = false;
    finishing = false;
    finishCelebrationTimer = 0;
    finished = false;
    mapSelectOpen = false;
    nitroActive = false;
    shockwaveActive = false;
    drifting = false;
    kdCamTimer = 0;
    kdCinematic.dataset.active = "false";
    shockPromptEl.dataset.show = "false";
    finishWreathEl.dataset.show = "false";
    finishPlume.visible = false;
    rescueBeam.visible = false;
    group.visible = false;
    hud.hidden = true;
    podiumBackdrop.hidden = true;
    raceMotion?.dispose();
    raceMotion = null;
    camera.up.set(0, 1, 0);
  }

  function update(rawDt, visualTime, inputs) {
    if (!active) return null;
    const { totalLen, sampleAtDist } = track;

    if (inputs.mapSelect && !mapSelectOpen && !finished) {
      openMapSelectModal();
    }
    if (mapSelectOpen) {
      return { speedFx: 0, shockwave: false, nitro: false, speedKmh: 0 };
    }

    let dt = rawDt;
    if (kdCamTimer > 0) {
      kdCamTimer = Math.max(0, kdCamTimer - rawDt);
      const slowScale = kdCamTimer > 0.55 ? 0.34 : THREE.MathUtils.lerp(1.0, 0.34, kdCamTimer / 0.55);
      dt = rawDt * slowScale;
      if (kdCamTimer === 0) {
        kdCinematic.dataset.active = "false";
        kdCamRival = null;
      }
    }

    if (bannerTimer > 0) {
      bannerTimer=Math.max(0,bannerTimer-rawDt);
      if (!bannerTimer) centerBannerEl.style.opacity="0";
    }

    if (toastTimer > 0) {
      toastTimer = Math.max(0, toastTimer - rawDt);
      if (toastTimer === 0) toastEl.dataset.show = "false";
    }

    for (const orb of orbs) {
      if (orb.active) {
        orb.mesh.rotation.y = visualTime * 3.1;
        orb.mesh.rotation.x = visualTime * 1.9;
      } else if (orb.respawn > 0) {
        orb.respawn -= dt;
        if (orb.respawn <= 0) {
          orb.active = true;
          orb.mesh.visible = true;
        }
      }
    }
    for (const pad of boostPads) {
      if (pad.cd > 0) pad.cd = Math.max(0, pad.cd - dt);
    }
    for (const ramp of stuntRamps) {
      if (ramp.cd > 0) ramp.cd = Math.max(0, ramp.cd - dt);
    }
    for (const ob of obstacles) {
      if (ob.cd > 0) ob.cd = Math.max(0, ob.cd - dt);
    }

    if (finished) {
      sampleAtDist(playerDist, pFrame);
      const a = visualTime * 0.45;
      desiredCamPos.copy(roverRig.rover.position)
        .addScaledVector(pFrame.R, Math.sin(a) * 5.8)
        .addScaledVector(pFrame.T, Math.cos(a) * 5.8)
        .addScaledVector(pFrame.U, 2.3);
      camera.position.lerp(desiredCamPos, 1 - Math.exp(-3 * rawDt));
      camera.up.lerp(pFrame.U, 1 - Math.exp(-4 * rawDt)).normalize();
      camera.lookAt(roverRig.rover.position);
      return { speedFx: 0, shockwave: false, nitro: false, speedKmh: 0 };
    }

    // Countdown 3-2-1-GO! Articulated mechanical pre-launch sequence (steering check, radar scan, rear suspension torque squat — NO rigid toy shake!)
    if (countdown > 0) {
      const prevSec = Math.ceil(countdown);
      countdown = Math.max(0, countdown - rawDt);
      const curSec = Math.ceil(countdown);

      sampleAtDist(0, pFrame);
      roverRig.rover.position.copy(pFrame.p).addScaledVector(pFrame.U, 0.02);
      negT.copy(pFrame.T).negate();
      roverBasis.makeBasis(pFrame.R, pFrame.U, negT);
      roverRig.rover.quaternion.setFromRotationMatrix(roverBasis);

      // Phase-driven mechanical subsystem animation:
      // 3 // READY: hydraulic steering knuckle sweep + radar dish pan across starting arch
      // 2 // IGNITION & 1 // LAUNCH: smooth engine torque pulses compressing rear coilover suspension & lifting nose
      const isReadyPhase = countdown >= 2.15;
      const revPulse = isReadyPhase
        ? 0
        : countdown < 1.08
          ? 0.72 + 0.28 * smoothstep(1.08 - countdown, 0, 0.95)
          : Math.pow(Math.max(0, Math.sin((2.15 - countdown) * 5.2)), 2);
      const revPitch = 0.042 * revPulse;
      const revRoll = isReadyPhase ? 0 : Math.sin(visualTime * 2.8) * 0.011 * revPulse;
      localRot.set(revPitch, 0, revRoll, "YXZ");
      localQuat.setFromEuler(localRot);
      roverRig.rover.quaternion.multiply(localQuat);

      const steerCheckAngle = isReadyPhase
        ? Math.sin(((3.2 - countdown) / 1.05) * TAU) * 0.38
        : 0;
      for (let i = 0; i < 6; i++) {
        const w = roverRig.wheelHubs[i];
        const axleZ = w.z;
        const load = axleZ < -0.2
          ? 1.0 - 0.26 * revPulse
          : axleZ > 0.2
            ? 1.0 + 0.65 * revPulse
            : 1.0 + 0.14 * revPulse;
        wheelLoads[i] = load;
        const { hub, mount = hub, steering, tireRadius = 0.275 } = w;
        const ext = THREE.MathUtils.clamp((1.0 - load) * 0.046, -0.075, 0.065);
        mount.position.y = tireRadius + ext;
        if (!isReadyPhase && axleZ > 0.15) {
          hub.rotation.x -= (1.8 * revPulse) * rawDt; // Subtle rear tire clutch tension against launch brakes
        }
        if (steering) {
          steering.rotation.y = THREE.MathUtils.damp(steering.rotation.y, -Math.sign(axleZ) * steerCheckAngle, 10, rawDt);
        }
      }
      roverRig.updateSuspension?.(wheelLoads);

      // Pan dorsal optical/radar mast smoothly across the starting gate during 3 // READY, then lock forward
      const panSweep = isReadyPhase ? Math.sin(((3.2 - countdown) / 1.05) * TAU) * 4.5 : 0;
      dishSweepTarget.copy(pFrame.p)
        .addScaledVector(pFrame.T, 9.5)
        .addScaledVector(pFrame.R, panSweep)
        .addScaledVector(pFrame.U, 2.2);
      roverRig.aimDataDish?.(dishSweepTarget, rawDt);

      const revFlame = !isReadyPhase && (countdown < 1.08 || revPulse > 0.28);
      roverRig.setBoostVisual?.(revFlame, rawDt, visualTime, countdown < 0.85);
      roverRig.setVisualEvolution?.({
        shield: 0, magnetTarget: null, stuntGlow: 0.55 + 0.35 * revPulse, fever: revFlame, shockwave: countdown < 0.8, dt: rawDt, time: visualTime,
      });
      for (const rv of rivals) {
        rv.rig.setBoostVisual?.(countdown < 1.85, rawDt, visualTime, false);
      }

      if (countdown >= 2.15) {
        const p = 1 - (countdown - 2.15) / 1.05;
        desiredCamPos.copy(pFrame.p)
          .addScaledVector(pFrame.R, 1.85 - p * 0.45)
          .addScaledVector(pFrame.T, 2.35 - p * 0.65)
          .addScaledVector(pFrame.U, 0.68 + p * 0.18);
        desiredCamTarget.copy(pFrame.p)
          .addScaledVector(pFrame.T, 0.25)
          .addScaledVector(pFrame.U, 0.56);
        camera.fov = 38;
      } else if (countdown >= 1.08) {
        const p = 1 - (countdown - 1.08) / 1.07;
        desiredCamPos.copy(pFrame.p)
          .addScaledVector(pFrame.R, -1.55 - p * 0.25)
          .addScaledVector(pFrame.T, -1.85 - p * 0.55)
          .addScaledVector(pFrame.U, 0.64 + p * 0.22);
        desiredCamTarget.copy(pFrame.p)
          .addScaledVector(pFrame.T, 1.4)
          .addScaledVector(pFrame.U, 0.62);
        camera.fov = 42;
      } else {
        const p = smoothstep(1.08 - countdown, 0, 1.08);
        const orbitA = (1 - p) * 1.15;
        const dist = THREE.MathUtils.lerp(4.4, 5.6, p);
        const h = THREE.MathUtils.lerp(1.45, 2.48, p);
        desiredCamPos.copy(pFrame.p)
          .addScaledVector(pFrame.R, Math.sin(orbitA) * dist * 0.75)
          .addScaledVector(pFrame.T, -Math.cos(orbitA) * dist)
          .addScaledVector(pFrame.U, h);
        desiredCamTarget.copy(pFrame.p)
          .addScaledVector(pFrame.T, THREE.MathUtils.lerp(1.5, 4.5, p))
          .addScaledVector(pFrame.U, 0.75);
        camera.fov = THREE.MathUtils.lerp(42, 46, p);
      }
      camera.updateProjectionMatrix();
      camPos.copy(desiredCamPos);
      camUp.copy(pFrame.U);
      camTarget.copy(desiredCamTarget);
      camera.position.copy(camPos);
      camera.up.copy(camUp);
      camera.lookAt(camTarget);
      updateRaceEngineAudio();

      if (countdown > 0) {
        const label = curSec === 3 ? "3 // READY" : curSec === 2 ? "2 // IGNITION" : "1 // LAUNCH";
        centerBannerEl.textContent = label;
        centerBannerEl.style.opacity = "1";
        if (curSec !== prevSec) {
          playCountdownCue(curSec);
          onJuice?.({ crit: false, tier: 2 });
        }
      } else {
        centerBannerEl.textContent = t("赛道放行","TRACK CLEAR");
        playCountdownCue(0);
        playerSpeed = 10.5; // Starts from a realistic launch speed and climbs progressively through 5 gears!
        chassisPitch = 0.065;
        onJuice?.({ crit: true, tier: 3 });
        bannerTimer=0.75;
      }
      return { speedFx: countdown < 0.25 ? 0.45 : 0, shockwave: false, nitro: false, speedKmh: 0 };
    }

    updateRaceEngineAudio();
    raceTime += rawDt;
    let railContact = 0;
    const gasHeld = inputs.throttle > 0.05;
    const brakeHeld = inputs.throttle < -0.05 || Boolean(inputs.brake);
    const rawSteer = kdCamTimer > 0 ? THREE.MathUtils.clamp(-playerLat * 0.18, -0.4, 0.4) : inputs.steer;
    // Shift = Drift (on ground) & 360° Barrel Roll Stunt (on ramps / mid-air)
    const shiftDown = Boolean(inputs.nitro || touchDriftHeld);
    // Space = Burn Nitro / Super Shockwave Boost (visibly drains bar to 0%)
    const spaceDown = Boolean(inputs.shockwave || touchNitroHeld || touchShockTapped);
    const spaceTapped = queuedSpaceTap || (spaceDown && !prevSpaceDown);
    const shiftTapped = queuedShiftTap || (shiftDown && !prevShiftDown);
    queuedSpaceTap = false;
    queuedShiftTap = false;
    touchShockTapped = false;
    prevShiftDown = shiftDown;
    prevSpaceDown = spaceDown;

    if (spaceTapped && rescueTimer <= 0 && !nitroActive && !shockwaveActive) {
      if (nitro >= 70) {
        shockwaveActive = true;
        nitroActive = true;
        if (drifting) {
          drifting = false;
          playerSpeed = Math.min(39.5, playerSpeed + 3.2);
        }
        camBackSm = Math.min(7.2, camBackSm + 1.25);
        chassisPitch = 0.085;
        onHitStop?.(0.036);
        onJuice?.({ crit: true, tier: 3 });
        showToast(t("💥 推进脉冲爆发！能量全速倾泻 · 撞击对手触发击毁特写!", "💥 SHOCKWAVE! BURNING NITRO — RAM RIVALS TO KNOCKDOWN!"));
      } else if (nitro >= 15) {
        nitroActive = true;
        shockwaveActive = false;
        if (drifting) {
          drifting = false;
          playerSpeed = Math.min(36.5, playerSpeed + 2.0);
        }
        camBackSm = Math.min(6.8, camBackSm + 0.72);
        chassisPitch = Math.max(chassisPitch, 0.06);
        onJuice?.({ crit: false, tier: 2 });
        showToast(t("🔥 氮气推进点火！消耗氮气能量全力提速!", "🔥 NITRO BOOST IGNITED! BURNING ENERGY!"));
      } else {
        showToast(t("氮气不足（需 ≥15%）！按 [Shift] 甩尾漂移或吃金币充能", "LOW NITRO (<15%)! DRIFT WITH [SHIFT] OR COLLECT ORBS!"));
      }
    }

    const isUfo = currentChassis === "ufo";
    const falconBonus = currentChassis === "falcon" ? 1.06 : isUfo ? 1.04 : 1.0;
    const titanBonus = currentChassis === "titan" ? 1.30 : isUfo ? 1.45 : 1.0;
    const steerAgility = isUfo ? 1.22 : currentChassis === "falcon" ? 1.10 : 1.0;
    const driftNitroMult = isUfo ? 1.55 : 1.0;

    sampleAtDist(playerDist, pFrame);

    if (rescueTimer > 0) {
      rescueTimer = Math.max(0, rescueTimer - dt);
      const p = 1 - rescueTimer;
      playerLat = THREE.MathUtils.lerp(rescueFromLat, 0, smoothstep(p, 0, 1));
      headingYaw = THREE.MathUtils.damp(headingYaw, 0, 8, dt);
      slipAngle = THREE.MathUtils.damp(slipAngle, 0, 8, dt);
      lateralVel = 0;
      playerSpeed = THREE.MathUtils.lerp(playerSpeed, 16, dt * 4);
      playerDist += playerSpeed * dt * 0.5;
      nitroActive = false;
      shockwaveActive = false;
      drifting = false;
      airHeight = 0;
      rescueBeam.visible = true;
      placeOnTrack(rescueBeam, playerDist, playerLat, 3.2);
      if (rescueTimer === 0) {
        rescueBeam.visible = false;
        playerSpeed = 22;
        // Give the player a fair 4s breather after tractor-beam respawn so AI rivals don't blast past with Nitro immediately
        for (const rv of rivals) {
          rv.aiNitroTimer = 0;
          rv.aiNitroCooldown = Math.max(rv.aiNitroCooldown, 4.5);
          rv.respawnGrace = Math.max(rv.respawnGrace || 0, 3.5);
        }
        showToast(t("轨道牵引复位完成 · 全速冲刺！", "TRACTOR BEAM RESCUE COMPLETE!"));
      }
    } else {
      rescueBeam.visible = false;

      // 1. Check Slipstream (drafting behind an AI rival within 18m!)
      slipstreaming = false;
      for (const rv of rivals) {
        if (rv.kdTimer > 0) continue;
        const ahead = rv.dist - playerDist;
        if (ahead > 2.2 && ahead < 18.5 && Math.abs(rv.lat - playerLat) < 2.0) {
          slipstreaming = true;
          break;
        }
      }

      // 2. Shift / Brake Power-Drift Initiation (Shift + Steer, OR S/Down + Steer on Ground!)
      const driftKeyHeld = shiftDown || brakeHeld;
      const sharpTurnDrift = driftKeyHeld && (Math.abs(rawSteer) > 0.10 || Math.abs(pFrame.curv) > 0.012) && playerSpeed > 10.5 && airHeight <= 0.08;
      if (sharpTurnDrift) {
        if (!drifting) {
          drifting = true;
          driftMeters = 0;
          onJuice?.({ crit: false, tier: 1 });
        }
      }
      if (drifting) {
        if (shockwaveActive || airHeight > 0.12 || playerSpeed < 9.5 || (!driftKeyHeld && Math.abs(rawSteer) < 0.08 && Math.abs(slipAngle) < 0.10)) {
          drifting = false;
          if (driftMeters > 8) {
            playerSpeed = Math.min(38.0, playerSpeed + 2.2);
          }
        } else {
          driftMeters += playerSpeed * dt;
        }
      }

      // 3. Nitro & Shockwave Energy Decay + High-Inertia Post-Boost Coast-Down Tail
      if (boostTailTimer > 0) boostTailTimer = Math.max(0, boostTailTimer - dt);
      if (shockwaveActive) {
        nitro = Math.max(0, nitro - 38 * dt);
        if (nitro <= 0.5) {
          nitro = 0;
          shockwaveActive = false;
          nitroActive = false;
          boostTailTimer = 2.6;
        }
      } else if (nitroActive) {
        nitro = Math.max(0, nitro - 34 * dt);
        if (nitro <= 0.5) {
          nitro = 0;
          nitroActive = false;
          boostTailTimer = 2.2;
        }
      } else {
        // Only charges actively via Drift, Slipstream, He-3 Cells, Boost Pads, or Ramp Jumps!
        let chargeRate = 0;
        if (drifting) chargeRate += 36.0 * driftNitroMult;
        if (slipstreaming) chargeRate += 15.0;
        if (chargeRate > 0) nitro = Math.min(100, nitro + chargeRate * dt);
      }

      // 4. REALISTIC PROGRESSIVE 5-GEAR ACCELERATION + TERRAIN SLOPE GRAVITY + AERO DRAG + CORNERING SCRUB!
      //    - Uphill (pFrame.T.y > 0) pulls speed down naturally; Downhill (pFrame.T.y < 0) surges speed up!
      //    - Quadratic aerodynamic drag creates a gradual asymptotic climb instead of an instant flatline!
      const slopeGrade = pFrame.T.y; // +0.35 on steep climb, -0.35 on steep dive
      const slopeAccel = -slopeGrade * 14.5; // Real gravity pull along the track slope!
      if (slopeGrade < -0.09) {
        slopeTagEl.textContent = t("▼下坡俯冲", "▼DOWNHILL");
        slopeTagEl.style.color = "#74ffd8";
      } else if (slopeGrade > 0.09) {
        slopeTagEl.textContent = t("▲上坡负载", "▲UPHILL");
        slopeTagEl.style.color = "#ffb366";
      } else {
        slopeTagEl.textContent = "";
      }

      // 5-Gear transmission with brief 0.12s clutch torque kick on upshifts!
      const newGear = playerSpeed < 12.5 ? 1 : playerSpeed < 17.5 ? 2 : playerSpeed < 21.8 ? 3 : playerSpeed < 25.2 ? 4 : 5;
      if (newGear > currentGear && (gasHeld || nitroActive || shockwaveActive)) {
        gearShiftTimer = 0.13;
        chassisPitch = Math.max(chassisPitch, 0.045);
      }
      currentGear = newGear;
      if (gearShiftTimer > 0) gearShiftTimer = Math.max(0, gearShiftTimer - dt);

      const throttleActive = nitroActive || shockwaveActive || gasHeld || kdCamTimer > 0;
      // Engine drive force diminishes in higher gears while quadratic aero drag (k * v^2) grows -> organic asymptotic curve!
      const gearDriveForce = [14.5, 11.2, 8.6, 6.8, 5.4][currentGear - 1] * falconBonus;
      const boostForce = shockwaveActive ? 22.0 : nitroActive ? 12.5 : slipstreaming ? 3.8 : 0;
      const clutchFactor = gearShiftTimer > 0.06 ? 0.25 : gearShiftTimer > 0 ? 1.45 : 1.0; // Brief clutch dip then surge!
      // Smooth post-boost high-inertia coast-down so speed tapers naturally instead of slamming invisible brakes!
      const tailEase = boostTailTimer > 0 && !nitroActive && !shockwaveActive
        ? 1.0 - 0.58 * Math.min(1, boostTailTimer / 2.2)
        : 1.0;
      const aeroDrag = 0.0088 * playerSpeed * playerSpeed * tailEase;
      const cornerDrag = (drifting ? Math.abs(slipAngle) * 3.8 : Math.abs(headingYaw) * 4.2)
        + Math.abs(pFrame.curv) * playerSpeed * 3.6;

      if (brakeHeld && !drifting) {
        playerSpeed = Math.max(8.5, playerSpeed + (-18.5 + slopeAccel - aeroDrag) * dt);
      } else if (throttleActive) {
        const netAccel = (gearDriveForce * clutchFactor) + boostForce + slopeAccel - aeroDrag - cornerDrag;
        playerSpeed = THREE.MathUtils.clamp(playerSpeed + netAccel * dt, 8.5, shockwaveActive ? 41.0 : 38.5);
      } else {
        // Off-throttle engine braking + slope gravity
        const coastAccel = -3.2 + slopeAccel - aeroDrag * 0.72;
        playerSpeed = THREE.MathUtils.clamp(playerSpeed + coastAccel * dt, 10.5, 36.5);
      }

      // 5. CAR-NOSE-FIRST STEERING DYNAMICS (No lateral strafing! Turn the nose first, let heading pull the car along an arc!)
      //    - Responsive turn-in (k = 11.5) builds an expressive ±23° nose heading (headingYaw) with visible body roll.
      //    - Lateral travel is driven directly by -sin(headingYaw) * speed (true car trajectory, never side-strafing!),
      //      while releasing the key smoothly self-aligns the nose (k = 5.8) and grips laterally (k = 13.5) with zero ice-skating!
      steerSm = THREE.MathUtils.damp(steerSm, rawSteer, Math.abs(rawSteer) > 0.05 ? 11.0 : 8.0, dt);
      frontSteer = THREE.MathUtils.damp(frontSteer, -steerSm * 0.56, 12, dt);

      if (!drifting) {
        const wantHeading = -steerSm * 0.40 * steerAgility - pFrame.curv * Math.cos(pFrame.roll) * 1.4;
        // Crisp turn-in when steering, smooth organic self-centering when released (~0.38s S-curve)
        headingYaw = THREE.MathUtils.damp(headingYaw, wantHeading, Math.abs(rawSteer) > 0.05 ? 10.5 : 5.8, dt);
        yawRate = (wantHeading - headingYaw) * 6.5;
        slipAngle = THREE.MathUtils.damp(slipAngle, 0, 9.5, dt);
        // True Ackermann-style lateral motion driven by the car's actual nose heading (not raw strafing!)
        const headingLatVel = -playerSpeed * Math.sin(headingYaw) * 1.08;
        const targetLatVel = Math.abs(rawSteer) > 0.05 ? headingLatVel : headingLatVel * 0.35;
        lateralVel = THREE.MathUtils.damp(lateralVel, targetLatVel, Math.abs(rawSteer) > 0.05 ? 10.5 : 13.5, dt);
      } else {
        // DRIFT MODE: Deep controllable tail kick-out!
        const targetYawRate = -steerSm * 1.95 * steerAgility;
        yawRate = THREE.MathUtils.damp(yawRate, targetYawRate, 8.5, dt);
        const selfAlign = Math.abs(rawSteer) < 0.1 ? -headingYaw * 5.2 : -headingYaw * 1.6;
        headingYaw = THREE.MathUtils.clamp(headingYaw + (yawRate + selfAlign) * dt, -0.58, 0.58);
        const targetSlip = THREE.MathUtils.clamp(-steerSm * 0.56 + Math.sign(headingYaw) * 0.16, -0.64, 0.64);
        slipAngle = THREE.MathUtils.damp(slipAngle, targetSlip, 8.5, dt);
        const travelAngle = headingYaw + slipAngle * 0.68;
        lateralVel = THREE.MathUtils.damp(lateralVel, -playerSpeed * Math.sin(travelAngle) * 0.82, 9.5, dt);
      }

      const forwardV = playerSpeed * Math.cos(Math.min(0.55, Math.abs(headingYaw + slipAngle * 0.5)));
      playerDist += forwardV * dt;
      playerLat += lateralVel * dt;

      // 6. Check Track Obstacles
      const modDistNow = ((playerDist % totalLen) + totalLen) % totalLen;
      for (const ob of obstacles) {
        if (!ob.active || ob.cd > 0 || airHeight > 1.2) continue;
        const dd = Math.min(Math.abs(modDistNow - ob.dist), totalLen - Math.abs(modDistNow - ob.dist));
        if (dd < 2.2 && Math.abs(playerLat - ob.lat) < ob.halfW + 0.75) {
          ob.cd = 1.8;
          if (shockwaveActive || currentChassis === "titan") {
            emitSparks(ob.group.position, pFrame.T, pFrame.U, 14);
            onJuice?.({ crit: true, tier: 2 });
            showToast(t("💥 重装冲破路障！无损通过!", "💥 BARRIER SMASHED!"));
          } else {
            playerSpeed *= 0.76;
            playerLat += (playerLat >= ob.lat ? 1.35 : -1.35);
            chassisPitch = -0.07;
            emitSparks(roverRig.rover.position, pFrame.T, pFrame.U, 10);
            onJuice?.({ crit: false, tier: 2 });
            showToast(t("⚠ 擦碰越障激光栏！切线走两侧安全车道!", "⚠ LASER BARRIER HIT! WEAVE AROUND!"));
          }
        }
      }

      // 7. Check Stunt Jump Ramps:
      //    - No Shift pressed: clean straight ballistic jump (直飞跃坡)!
      //    - Holding Shift on ramp (or tapping Shift mid-air): 360° Barrel Roll Stunt (滚筒特技)!
      for (const ramp of stuntRamps) {
        if (ramp.cd > 0 || airHeight > 0.25) continue;
        const dd = Math.min(Math.abs(modDistNow - ramp.dist), totalLen - Math.abs(modDistNow - ramp.dist));
        if (dd < 4.5 && Math.abs(playerLat - ramp.lat) < ramp.w * 0.56) {
          ramp.cd = 3.0;
          airVelY = Math.max(9.0, playerSpeed * 0.31);
          airHeight = 0.24;
          playerSpeed = Math.min(38.5, playerSpeed + 3.2);
          drifting = false;
          stuntsDone += 1;
          if (shiftDown) {
            stuntBarrelRoll = 0.01;
            stuntBarrelRate = (rawSteer < -0.05 ? -1 : 1) * (TAU / 0.85);
            stuntSpinYaw = 0;
            stuntSpinRate = 0;
            if (!nitroActive && !shockwaveActive) nitro = Math.min(100, nitro + 42);
            showToast(t("🌪️ Shift 斜坡滚筒特技！360° BARREL ROLL +42% 氮气!", "SHIFT BARREL ROLL! +42% NITRO!"));
            onJuice?.({ crit: true, tier: 3 });
          } else {
            stuntBarrelRoll = 0;
            stuntBarrelRate = 0;
            stuntSpinYaw = 0;
            stuntSpinRate = 0;
            if (!nitroActive && !shockwaveActive) nitro = Math.min(100, nitro + 18);
            showToast(t("坡道跃升 +18% 氮气！（斜坡/空中按 [Shift] 触发 360° 滚筒）", "🦅 CLEAN RAMP JUMP +18% NITRO! (HOLD [SHIFT] FOR BARREL ROLL)"));
            onJuice?.({ crit: false, tier: 2 });
          }
        }
      }

      if (airHeight > 0 || airVelY > 0) {
        airHeight += airVelY * dt;
        airVelY -= 19.5 * dt;
        // Late mid-air Shift press also triggers 360° Barrel Roll while still airborne!
        if (shiftTapped && airHeight > 0.55 && airVelY > -3.5 && stuntBarrelRate === 0 && stuntSpinRate === 0) {
          stuntBarrelRoll = 0.01;
          stuntBarrelRate = (rawSteer < -0.05 ? -1 : 1) * (TAU / 0.80);
          if (!nitroActive && !shockwaveActive) nitro = Math.min(100, nitro + 24);
          showToast(t("🌪️ 空中 Shift 补触发 360° 滚筒特技！+24% 氮气!", "🌪️ MID-AIR BARREL ROLL! +24% NITRO!"));
          onJuice?.({ crit: true, tier: 3 });
        }
        if (stuntBarrelRate !== 0) {
          stuntBarrelRoll += stuntBarrelRate * dt;
          if (Math.abs(stuntBarrelRoll) >= TAU) {
            stuntBarrelRoll = 0;
            stuntBarrelRate = 0;
          }
        }
        if (stuntSpinRate !== 0) {
          stuntSpinYaw += stuntSpinRate * dt;
          if (Math.abs(stuntSpinYaw) >= TAU) {
            stuntSpinYaw = 0;
            stuntSpinRate = 0;
          }
        }
        if (airHeight <= 0) {
          airHeight = 0;
          airVelY = 0;
          stuntBarrelRoll = 0;
          stuntBarrelRate = 0;
          stuntSpinYaw = 0;
          stuntSpinRate = 0;
          chassisPitch = -0.08;
          emitSparks(roverRig.rover.position, pFrame.T, pFrame.U, 10);
          onJuice?.({ crit: true, tier: 2 });
        }
      }

      // 8. 3-Layer Forgiveness Boundary
      const curU = modDistNow / totalLen;
      const openEdge = isOpenEdgeForMap(pFrame.u, track.mapDef);
      const railLimit = TRACK_HALF_W - 1.18 - 0.38*Math.abs(Math.sin(headingYaw));
      if (!openEdge && Math.abs(playerLat) > railLimit) {
        const side = Math.sign(playerLat);
        playerLat = side * railLimit;
        lateralVel = -side * 1.2;
        headingYaw = THREE.MathUtils.lerp(headingYaw, side * 0.08, 0.5);
        playerSpeed *= 0.95;
        railContact = side;
        onJuice?.({ crit: false, tier: 1 });
      } else if (openEdge && Math.abs(playerLat) > TRACK_HALF_W + 0.75 && airHeight <= 0.2) {
        rescueTimer = 1.0;
        rescueFromLat = playerLat;
        showToast(t("偏离开放星跃段 · 轨道牵引光束救援中...", "OPEN EDGE! ORBITAL TRACTOR BEAM RESCUE..."));
        onJuice?.({ crit: false, tier: 2 });
      }
    }

    // Check Boost Pads & Helium-3 Energy Canisters (refills Nitro EVEN mid-boost to extend your high-speed run!)
    const modDist = ((playerDist % totalLen) + totalLen) % totalLen;
    for (const pad of boostPads) {
      if (pad.cd > 0) continue;
      const dd = Math.min(Math.abs(modDist - pad.dist), totalLen - Math.abs(modDist - pad.dist));
      if (dd < 3.8 && Math.abs(playerLat - pad.lat) < 2.2) {
        pad.cd = 2.0;
        playerSpeed = Math.min(40.5, playerSpeed + 5.5);
        const padRefill = (nitroActive || shockwaveActive) ? 20 : 24;
        nitro = Math.min(100, nitro + padRefill);
        boostTailTimer = Math.max(boostTailTimer, 2.0);
        chassisPitch = Math.max(chassisPitch, 0.055);
        onJuice?.({ crit: true, tier: 2 });
        showToast(t(`磁轨加速带！极速冲刺 +${padRefill}% 氦氮续航`, `MAG-LEV BOOST PAD! +${padRefill}% NITRO`));
      }
    }
    for (const orb of orbs) {
      if (!orb.active) continue;
      const dd = Math.min(Math.abs(modDist - orb.dist), totalLen - Math.abs(modDist - orb.dist));
      if (dd < 2.8 && Math.abs(playerLat - orb.lat) < 2.1 * titanBonus) {
        orb.active = false;
        orb.respawn = 10.0;
        orb.mesh.visible = false;
        orbsCollected += 1;
        const boostingNow = nitroActive || shockwaveActive;
        const cellRefill = boostingNow ? 16 : 18;
        nitro = Math.min(100, nitro + cellRefill);
        onJuice?.({ crit: false, tier: 1 });
        if (boostingNow) {
          showToast(t(`🧪 吸收氦-3 能量瓶 · 加速续航 +${cellRefill}%！`, `🧪 HE-3 CELL ABSORBED · +${cellRefill}% BOOST!`));
        }
      }
    }

    // 9. Plan on the rolled racing line; solve contacts before posing the fleet.
    const playerBody = rescueTimer > 0 || airHeight > 1.2 ? null :
      { dist: playerDist, lat: playerLat, speed: playerSpeed, lateral: lateralVel };
    let closestThreat = null;
    let closestThreatGap = Infinity;
    let activeNitroRival = null;

    for (const rv of rivals) {
      if (rv.hitCooldown > 0) rv.hitCooldown -= rawDt;
      if (rv.kdTimer > 0) {
        rv.kdTimer = Math.max(0, rv.kdTimer - dt);
        const p = 1 - rv.kdTimer / 1.75;
        // Phase 1 (0 -> 0.28): Fishtail skid sideways toward the guardrail in a shower of sparks
        // Phase 2 (0.18 -> 0.90): Moderate 1.65m arc with one clean 360° longitudinal Barrel Roll (never flips 90° belly-up!)
        rv.lat = THREE.MathUtils.lerp(rv.kdStartLat, rv.kdTargetLat, smoothstep(p, 0, 0.48));
        rv.dist += Math.max(11.0, rv.speed * (0.76 - 0.48 * p)) * dt;
        rv.kdHeight = Math.sin(smoothstep(p, 0.16, 0.92) * Math.PI) * 1.65;
        const kdYaw = rv.kdSide * smoothstep(p, 0, 0.30) * 0.78 * (1 - 0.30 * smoothstep(p, 0.62, 1.0));
        const kdRoll = rv.kdSide * smoothstep(p, 0.20, 0.88) * TAU;
        const kdPitch = -0.14 * Math.sin(p * Math.PI);
        placeOnTrack(rv.group, rv.dist, rv.lat, 0.04 + rv.kdHeight);
        localRot.set(kdPitch, kdYaw, kdRoll, "YXZ");
        localQuat.setFromEuler(localRot);
        rv.group.quaternion.multiply(localQuat);
        if (Math.random() < 0.65) {
          emitSparks(rv.group.position, pFrame.T, pFrame.U, 3);
        }
        if (Math.random() < 0.42) {
          emitSmokePuff(rv.group.position, pFrame.U);
        }
        rv.rig.setBoostVisual?.(p < 0.45, dt, visualTime, true);
        if (rv.kdTimer === 0) {
          // Fair post-knockdown respawn: drop rival 28~36m behind at 68% recovery speed with 9.5s Nitro cooldown & 6s grace!
          rv.dist = Math.min(rv.dist, playerDist - 28);
          rv.dist = Math.max(rv.dist, playerDist - 36);
          rv.speed = Math.max(11, playerSpeed * 0.68);
          rv.lat = rv.aim = rv.grid;
          rv.headingYaw = rv.lateral = rv.pitch = rv.roll = 0;
          rv.braking = false;
          rv.aiNitroTimer = 0;
          rv.aiNitroCooldown = 9.5;
          rv.respawnGrace = 6.0;
        }
        continue;
      }

      if (rv.respawnGrace > 0) rv.respawnGrace = Math.max(0, rv.respawnGrace - dt);
      const gap = playerDist - rv.dist;
      let targetV = rv.baseSpeed;

      // Active AI Nitro Overtake Cycle (balanced cadence so knockdowns & overtakes feel genuinely rewarding!)
      if (rv.aiNitroTimer > 0) {
        rv.aiNitroTimer = Math.max(0, rv.aiNitroTimer - dt);
      } else {
        rv.aiNitroCooldown -= dt;
        if (rv.aiNitroCooldown <= 0 && rv.respawnGrace <= 0 && gap > -18 && gap < 26) {
          rv.aiNitroTimer = 2.1;
          rv.aiNitroCooldown = 8.5 + Math.random() * 4.0;
          if (gap > -10 && gap < 16 && kdCamTimer <= 0) {
            showToast(t(`${rv.name} 开启氮气加速强行超车！按 [Space] 加速或 [Shift] 甩尾反击!`, `${rv.name} FIRED NITRO TO OVERTAKE! COUNTER WITH [SPACE] OR [SHIFT]!`));
          }
        }
      }

      if (rv.aiNitroTimer > 0) {
        targetV = Math.max(targetV, playerSpeed + 2.8);
        rv.aiBoosting = true;
        if (gap > -6 && gap < 14) activeNitroRival = rv;
      } else if (rv.respawnGrace > 0) {
        // During post-respawn grace, rival accelerates organically without aggressive rubber-band sling-shotting
        targetV = Math.min(targetV, Math.max(19.5, playerSpeed * 1.02));
        rv.aiBoosting = false;
      } else if (gap > 12) {
        targetV = Math.max(targetV, playerSpeed * 1.06 + Math.min(3.4, (gap - 12) * 0.14));
        rv.aiBoosting = gap > 22;
      } else if (gap < -16) {
        targetV = Math.min(targetV, Math.max(13.5, playerSpeed * 0.92));
        rv.aiBoosting = false;
      } else {
        targetV = THREE.MathUtils.lerp(targetV, Math.max(22.0, playerSpeed * 0.985), 0.60);
        rv.aiBoosting = false;
      }

      drivePilot(rv, track, dt, targetV, obstacles, rivals, playerBody);

      if (gap > 1.5 && gap < 8.5 && gap < closestThreatGap) {
        closestThreatGap = gap;
        closestThreat = rv;
      }

      // Check Player <-> Rival Collision
      const relD = Math.abs(playerDist - rv.dist);
      const relL = Math.abs(playerLat - rv.lat);
      if (playerBody && relD < 2.75 && relL < 1.80 && rv.hitCooldown <= 0) {
        const pushDir = rv.lat >= playerLat ? 1 : -1;
        rv.lat = THREE.MathUtils.clamp(rv.lat + pushDir * 0.68, -TRACK_HALF_W + 1.2, TRACK_HALF_W - 1.2);
        rv.lateral = pushDir * 3.6;
        const isBoostRam = shockwaveActive || nitroActive;
        const isDriftTailWhip = drifting && Math.abs(slipAngle) > 0.16;
        const isWallCrush = Math.abs(rv.lat) >= TRACK_HALF_W - 1.55;

        if (isBoostRam || isDriftTailWhip || isWallCrush) {
          rv.hitCooldown = 2.6;
          const method = shockwaveActive
            ? t("推进脉冲粉碎", "SHOCKWAVE CRUSH")
            : isWallCrush
              ? t("护栏边缘挤压击毁", "WALL CRUSH KD")
              : isDriftTailWhip
                ? t("Shift 漂移甩尾击飞", "SHIFT DRIFT TAIL-WHIP KD")
                : t("氮气加速冲撞", "NITRO SLAM KD");
          triggerTakedownCutaway(rv, method);
        } else {
          // Ordinary door-to-door bump: sparks + lateral jostle, pushing rival closer to the wall so a 2nd squeeze crushes them!
          rv.hitCooldown = 0.42;
          playerLat = THREE.MathUtils.clamp(playerLat - pushDir * 0.34, -TRACK_HALF_W + 1.18, TRACK_HALF_W - 1.18);
          lateralVel = lateralVel * 0.32 - pushDir * 1.85;
          const impulse = THREE.MathUtils.clamp((playerSpeed - rv.speed) * 0.3, -3, 3);
          rv.speed += impulse;
          playerSpeed -= impulse;
          playerBody.lat = playerLat;
          playerBody.speed = playerSpeed;
          contactFlash(rv);
          onJuice?.({ crit: false, tier: 1 });
          showToast(t(`擦碰挤压 ${rv.name}！继续挤向护栏或按 [Shift甩尾 / Space加速] 即可击毁!`, `RUBBING ${rv.name}! SQUEEZE TO WALL, [SHIFT] DRIFT OR [SPACE] NITRO TO KD!`));
        }
      }

    }
    resolveTraffic(rivals, totalLen, obstacles, playerBody, contactFlash);
    poseFleet(dt, visualTime);

    if (activeNitroRival && kdCamTimer <= 0) {
      rivalAlertEl.textContent = t(
        `🔥 ${activeNitroRival.name} 正在喷射氮气加速超车！按 [Space] 反击或 [Shift] 甩尾拦截!`,
        `🔥 ${activeNitroRival.name} NITRO SURGE OVERTAKING! COUNTER WITH [SPACE] OR [SHIFT]!`,
      );
      rivalAlertEl.dataset.show = "true";
    } else if (closestThreat && kdCamTimer <= 0) {
      rivalAlertEl.textContent = t(
        `⚠ ${closestThreat.name} 尾流逼近 (${closestThreatGap.toFixed(1)}m)！按 [Shift甩尾 / Space加速 / 挤压护栏] 击毁!`,
        `⚠ ${closestThreat.name} CLOSING IN (${closestThreatGap.toFixed(1)}m)! [SHIFT] DRIFT, [SPACE] NITRO OR WALL-CRUSH!`,
      );
      rivalAlertEl.dataset.show = "true";
    } else {
      rivalAlertEl.dataset.show = "false";
    }

    // 10. Update 3D Chassis Pitch (including terrain slope pitch response!), Expressive Cornering Body Roll & 6-Wheel Suspension!
    const targetPitch = (shockwaveActive ? 0.068 : nitroActive ? 0.045 : gearShiftTimer > 0 ? 0.038 : brakeHeld && !drifting ? -0.055 : 0)
      + (airHeight > 0.1 ? THREE.MathUtils.clamp(airVelY * 0.02, -0.22, 0.24) : 0);
    const targetRoll = THREE.MathUtils.clamp((-headingYaw * 0.44) + (drifting ? -slipAngle * 0.24 : 0), -0.20, 0.20);
    chassisPitch = THREE.MathUtils.damp(chassisPitch, targetPitch, 8.5, dt);
    chassisRoll = THREE.MathUtils.damp(chassisRoll, targetRoll, 9.5, dt);

    for (let i = 0; i < 6; i++) {
      const w = roverRig.wheelHubs[i];
      const side = Math.sign(w.x);
      const axleZ = w.z;
      const seamBump = airHeight > 0.05 ? -0.45 : 0.16 * Math.sin((playerDist - axleZ) * 2.4);
      const rollLoad = -side * chassisRoll * 9.0;
      const pitchLoad = axleZ * chassisPitch * 8.0;
      const load = airHeight > 0.08 ? 0.05 : THREE.MathUtils.clamp(1.05 + seamBump + rollLoad + pitchLoad, 0.15, 3.2);
      wheelLoads[i] = load;
      const { hub, mount = hub, steering, tireRadius = 0.275 } = w;
      const ext = airHeight > 0.08 ? -0.09 : THREE.MathUtils.clamp((1.0 - load) * 0.042, -0.075, 0.065);
      mount.position.y = tireRadius + ext;
      hub.rotation.x -= (playerSpeed / tireRadius) * dt * (drifting ? 1.35 : 1.0);
      if (steering) {
        const counterSteer = drifting ? -slipAngle * 0.55 : frontSteer;
        steering.rotation.y = THREE.MathUtils.damp(steering.rotation.y, -Math.sign(axleZ) * counterSteer, 12, dt);
      }
    }
    roverRig.updateSuspension?.(wheelLoads);

    sampleAtDist(playerDist, pFrame);
    const rescueLift = rescueTimer > 0 ? Math.sin((1 - rescueTimer) * Math.PI) * 2.6 : 0;
    roverRig.rover.position
      .copy(pFrame.p)
      .addScaledVector(pFrame.R, playerLat)
      .addScaledVector(pFrame.U, 0.02 + airHeight + rescueLift);
    negT.copy(pFrame.T).negate();
    roverBasis.makeBasis(pFrame.R, pFrame.U, negT);
    roverRig.rover.quaternion.setFromRotationMatrix(roverBasis);

    const totalYaw = headingYaw + slipAngle + stuntSpinYaw;
    localRot.set(chassisPitch, totalYaw, chassisRoll + stuntBarrelRoll, "YXZ");
    localQuat.setFromEuler(localRot);
    roverRig.rover.quaternion.multiply(localQuat);

    roverRig.setBoostVisual?.(nitroActive || shockwaveActive, dt, visualTime, shockwaveActive);
    roverRig.setVisualEvolution?.({
      shield: 0,
      magnetTarget: null,
      stuntGlow: shockwaveActive ? 1.0 : (nitroActive || drifting || airHeight > 0.2) ? 0.85 : pFrame.inverted ? 0.65 : 0.25,
      fever: nitroActive || drifting,
      shockwave: shockwaveActive,
      dt,
      time: visualTime,
    });

    // Update 3D Tire Sparks & Knockdown Shatter Debris + Shockwave Ring!
    let aliveSparks = 0;
    for (let i = 0; i < sparks.length; i++) {
      const sp = sparks[i];
      sp.t += dt;
      if (sp.t >= sp.dur) continue;
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.z += sp.vz * dt;
      sparks[aliveSparks++] = sp;
    }
    sparks.length = aliveSparks;
    const lens = raceMotion.update(dt, track, {
      quality: getRaceQuality(), reduced: getRaceReducedMotion(),
      speed: playerSpeed, dist: playerDist, lat: playerLat, yaw: totalYaw, scale: roverRig.rover.scale,
      turn: pFrame.curv * Math.cos(pFrame.roll) - headingYaw * 0.048,
      grounded: !finishing && !rescueTimer && airHeight <= 0.08,
      rail: railContact, drift: drifting && Math.abs(slipAngle) > 0.15,
      pulse: shockwaveActive, nitro: nitroActive, draft: slipstreaming,
    }, sparks);

    let aliveDebris = 0;
    for (let i = 0; i < debrisList.length; i++) {
      const d = debrisList[i];
      d.t += dt;
      if (d.t >= d.dur) continue;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      d.vy -= 1.62 * dt;
      sparkDummy.position.set(d.x, d.y, d.z);
      sparkDummy.rotation.set(d.t * d.rx, d.t * d.ry, d.t * 9);
      sparkDummy.scale.set(1.2, 0.45, 0.85).multiplyScalar(0.45 + 0.55 * (1 - d.t / d.dur));
      sparkDummy.updateMatrix();
      debrisMesh.setMatrixAt(aliveDebris++, sparkDummy.matrix);
      debrisList[aliveDebris - 1] = d;
    }
    debrisList.length = aliveDebris;
    debrisMesh.count = aliveDebris;
    if (aliveDebris > 0) debrisMesh.instanceMatrix.needsUpdate = true;

    if(contactFlashTime>0) {
      contactFlashTime=Math.max(0,contactFlashTime-rawDt);
      const remaining=contactFlashTime/0.15;
      kdFlashCore.scale.setScalar(0.32+0.23*(1-remaining));
      kdFlashMat.opacity=0.56*remaining;
      if(!contactFlashTime) kdFlashCore.visible=false;
    }

    // Update bouncing sculpted detached wreck parts (tires & glowing armor plates)
    for (const wp of wreckParts) {
      if (!wp.mesh.visible) continue;
      wp.t += dt;
      if (wp.t >= wp.dur) {
        wp.mesh.visible = false;
        continue;
      }
      wp.vy -= 1.62 * dt;
      wp.mesh.position.x += wp.vx * dt;
      wp.mesh.position.y += wp.vy * dt;
      wp.mesh.position.z += wp.vz * dt;
      if (wp.mesh.position.y < wp.groundY) {
        wp.mesh.position.y = wp.groundY;
        wp.vy = Math.abs(wp.vy) * 0.52;
        wp.vx *= 0.84;
        wp.vz *= 0.84;
      }
      wp.mesh.rotation.x += wp.rx * dt;
      wp.mesh.rotation.y += wp.ry * dt;
      wp.mesh.rotation.z += wp.rz * dt;
      const fade = 1 - smoothstep(wp.t, wp.dur * 0.65, wp.dur);
      wp.mesh.scale.setScalar(Math.max(0.01, fade));
    }

    // Update billowing wreck smoke / ember plume
    let aliveSmoke = 0;
    for (let i = 0; i < smokePuffs.length; i++) {
      const sm = smokePuffs[i];
      sm.t += dt;
      if (sm.t >= sm.dur) continue;
      sm.x += sm.vx * dt;
      sm.y += sm.vy * dt;
      sm.z += sm.vz * dt;
      const sp = sm.t / sm.dur;
      sparkDummy.position.set(sm.x, sm.y, sm.z);
      sparkDummy.rotation.set(sp * 3.5, sp * 2.8, sp * 1.9);
      sparkDummy.scale.setScalar((0.6 + sp * 2.2) * (1 - sp * 0.55));
      sparkDummy.updateMatrix();
      smokeMesh.setMatrixAt(aliveSmoke++, sparkDummy.matrix);
      smokePuffs[aliveSmoke - 1] = sm;
    }
    smokePuffs.length = aliveSmoke;
    smokeMesh.count = aliveSmoke;
    if (aliveSmoke > 0) smokeMesh.instanceMatrix.needsUpdate = true;

    const receiptPulse = Math.max(0,finishCelebrationTimer/2.45);
    const lineSignal = receiptPulse*(0.72+0.28*Math.cos(visualTime*9.0));
    trackAssembly?.setPulse(shockwaveActive?0.77:0,lineSignal);
    finishPlume.visible=finishing && receiptPulse>0;
    if (finishPlume.visible) {
      finishPlume.position.copy(roverRig.rover.position);
      finishPlume.quaternion.copy(roverRig.rover.quaternion);
      exhaustCore.uniforms.gain.value=0.60*receiptPulse;
      exhaustHalo.uniforms.gain.value=0.27*lineSignal;
    }

    // 11. Camera System
    if (finishing) {
      // Heroic 3/4 Victory Orbit during the 2.45s Finish Line Celebration!
      finishCelebrationTimer = Math.max(0, finishCelebrationTimer - rawDt);
      const fp = 1 - finishCelebrationTimer / 2.45;
      const orbitAngle = -0.55 + fp * 2.15;
      const orbitDist = THREE.MathUtils.lerp(5.2, 6.4, fp);
      desiredCamPos
        .copy(roverRig.rover.position)
        .addScaledVector(pFrame.R, Math.sin(orbitAngle) * orbitDist)
        .addScaledVector(pFrame.T, -Math.cos(orbitAngle) * orbitDist)
        .addScaledVector(pFrame.U, 1.85 + fp * 0.65);
      desiredCamTarget
        .copy(roverRig.rover.position)
        .addScaledVector(pFrame.U, 0.65);
      camPos.lerp(desiredCamPos, 1 - Math.exp(-8 * rawDt));
      camUp.lerp(pFrame.U, 1 - Math.exp(-8 * rawDt)).normalize();
      camTarget.lerp(desiredCamTarget, 1 - Math.exp(-12 * rawDt));
      camera.position.copy(camPos);
      camera.up.copy(camUp);
      camera.lookAt(camTarget);
      camera.fov = THREE.MathUtils.damp(camera.fov, 44, 6, rawDt);
      camera.updateProjectionMatrix();
      if (finishCelebrationTimer === 0 && !finished) {
        finishWreathEl.dataset.show = "false";
        openPodiumModal();
      }
    } else if (kdCamTimer > 0.16 && kdCamRival) {
      // Crystal-clear Two-Car Action Chase Framing: shows BOTH the player's rover and the barrel-rolling rival on the road!
      track.sampleAtDist(playerDist, rFrame);
      const sideSign = -(kdCamRival.kdSide || 1);
      desiredCamPos
        .copy(pFrame.p)
        .addScaledVector(pFrame.R, THREE.MathUtils.clamp(playerLat * 0.55 + sideSign * 2.15, -TRACK_HALF_W + 1.2, TRACK_HALF_W - 1.2))
        .addScaledVector(pFrame.T, -4.55)
        .addScaledVector(pFrame.U, 2.05);
      desiredCamTarget
        .copy(roverRig.rover.position)
        .lerp(kdCamRival.group.position, 0.66)
        .addScaledVector(rFrame.U, 0.52);
      camPos.lerp(desiredCamPos, 1 - Math.exp(-14 * rawDt));
      camUp.copy(rFrame.U).addScaledVector(rFrame.R, sideSign * 0.05).normalize();
      camTarget.lerp(desiredCamTarget, 1 - Math.exp(-18 * rawDt));
      camera.position.copy(camPos);
      camera.up.copy(camUp);
      camera.lookAt(camTarget);
      camera.fov = THREE.MathUtils.damp(camera.fov, 45, 10, rawDt);
      camera.updateProjectionMatrix();
    } else {
      const targetBack = shockwaveActive ? 5.05 : nitroActive ? 5.35 : brakeHeld ? 5.0 : 5.65;
      camBackSm = THREE.MathUtils.damp(camBackSm, targetBack, 4.8, dt);
      // Slight lateral camera lag + dynamic rear-bumper swing makes car turning arcs feel unmistakable!
      camLatSm = THREE.MathUtils.damp(camLatSm, playerLat, 4.6, dt);
      camYawSm = THREE.MathUtils.damp(camYawSm, headingYaw * 0.56 + slipAngle * 0.28, 5.2, dt);
      const camHigh = 2.52 + lens.lift + airHeight * 1.18;

      desiredCamPos
        .copy(pFrame.p)
        .addScaledVector(pFrame.R, camLatSm * 0.84 + Math.sin(camYawSm) * camBackSm * 0.68 + lens.sway)
        .addScaledVector(pFrame.T, -Math.cos(camYawSm) * camBackSm)
        .addScaledVector(pFrame.U, camHigh + lens.bob);
      desiredCamTarget
        .copy(roverRig.rover.position)
        .addScaledVector(pFrame.R, -Math.sin(headingYaw) * 2.4 + lens.lead)
        .addScaledVector(pFrame.T, 4.6)
        .addScaledVector(pFrame.U, 0.75 - airHeight * 0.22);

      camPos.copy(desiredCamPos);
      camUp.copy(pFrame.U).addScaledVector(pFrame.R, lens.roll).normalize();
      camTarget.copy(desiredCamTarget);
      camera.position.copy(camPos);
      camera.up.copy(camUp);
      camera.lookAt(camTarget);

      // Blend back from launch/takedown cuts without snapping to the running lens.
      const nextFov = THREE.MathUtils.damp(camera.fov, lens.fov, 14, dt);
      if (Math.abs(nextFov - camera.fov) > 0.01) {
        camera.fov = nextFov;
        camera.updateProjectionMatrix();
      }
    }

    // 12. Check 3-Lap Counter & Big Lap Announcements!
    const lap = Math.min(TOTAL_LAPS, Math.floor(playerDist / totalLen) + 1);
    if (lap > prevLap && !finishing && playerDist < totalLen * TOTAL_LAPS) {
      prevLap = lap;
      const lapBanner = lap === TOTAL_LAPS
        ? t("最后一圈 / 03","FINAL LAP / 03")
        : t(`LAP ${lap} / ${TOTAL_LAPS}`, `LAP ${lap} / ${TOTAL_LAPS}`);
      centerBannerEl.textContent = lapBanner;
      centerBannerEl.style.opacity = "1";
      playCountdownCue(0);
      bannerTimer=1.35;
    }
    const speedKmh = Math.round(playerSpeed * DISPLAY_KMH_SCALE);
    if (speedKmh > topSpeedKmh) topSpeedKmh = speedKmh;
    if (playerDist >= totalLen * TOTAL_LAPS && !finishing && !finished) {
      // Register the timing signal immediately, before the receipt animation.
      finishing = true;
      finishCelebrationTimer = 2.45;
      // Crossing is the single settlement point, before celebration, reload or navigation.
      const finishRankLocked = currentRank();
      const baseReward = [300, 210, 145, 95][finishRankLocked - 1];
      const totalCredits = baseReward + orbsCollected * 8 + takedowns * 40 + stuntsDone * 25;
      finishResult = { rank: finishRankLocked, totalCredits, takedowns, stuntsDone, orbsCollected, raceTime, topSpeedKmh };
      onFinishCoins?.(totalCredits, "orbital_race");
      drifting = false;
      nitroActive = false;
      shockwaveActive = false;
      kdCamTimer = 0;
      kdCinematic.dataset.active = "false";
      shockPromptEl.dataset.show = "false";
      centerBannerEl.style.opacity = "0";
      finishTitleEl.textContent=t(`冲线确认 / 第 ${finishRankLocked} 名`,`TIMING CONFIRMED / ${rankSuffix(finishRankLocked).toUpperCase()}`);
      finishSubEl.textContent=t("遥测已锁定 · 奖励已入账","TELEMETRY LOCKED / CREDITS SETTLED");
      finishWreathEl.dataset.show = "true";
      trackAssembly?.setPulse(0,0.85);
      playVictoryFanfare();
      onJuice?.({ crit: true, tier: 3 });
    }

    if (kdCamTimer > 0) {
      liveBadgeEl.dataset.show = "false";
    } else if (airHeight > 0.35) {
      liveBadgeEl.textContent = stuntBarrelRate !== 0
        ? t("[Shift] 空中 360° 滚筒特技 · +42% NITRO!", "SHIFT 360° BARREL ROLL · +42% NITRO!")
        : t("坡道跃升 · 按 [Shift] 可触发 360° 滚筒!", "CLEAN AIR JUMP · TAP [SHIFT] FOR BARREL ROLL!");
      liveBadgeEl.dataset.show = "true";
    } else if (drifting) {
      liveBadgeEl.textContent = t(`漂移 ${Math.round(driftMeters)}m · 急速蓄气中 (+NITRO)!`, `DRIFT ${Math.round(driftMeters)}m · CHARGING NITRO!`);
      liveBadgeEl.dataset.show = "true";
    } else if (slipstreaming) {
      liveBadgeEl.textContent = t("🌪️ 尾流吸附 SLIPSTREAM · 极速 +25 KM/H & 蓄气中", "🌪️ SLIPSTREAM DRAFT · +25 KM/H & +NITRO");
      liveBadgeEl.dataset.show = "true";
    } else {
      liveBadgeEl.dataset.show = "false";
    }

    const rank = currentRank();
    const curU = modDist / totalLen;
    const secName = curU < 0.24 ? "S1 发车区" : curU < 0.48 ? "S2 连续弯道" : curU < 0.75 ? (pFrame.inverted ? "S3 倒置段" : "S3 高架螺旋") : "S4 计时终段";
    posNumEl.textContent = rankSuffix(rank);
    sectorLabelEl.textContent = `${t(track.mapDef.name, track.mapDef.nameEn)} // ${secName}`;
    lapTextEl.textContent = pFrame.inverted
      ? t(`LAP ${lap}/${TOTAL_LAPS} · 反重力倒立`, `LAP ${lap}/${TOTAL_LAPS} · ANTI-GRAV`)
      : `LAP ${lap} / ${TOTAL_LAPS}`;
    speedValEl.textContent = String(speedKmh).padStart(3, "0");
    gearPillEl.textContent = shockwaveActive ? "MAX" : nitroActive ? "N2O" : `G${currentGear}`;
    const nitroPercent = String(Math.round(nitro));
    nitroFillEl.style.width = `${nitroPercent}%`;
    if (nitroTrackEl.getAttribute("aria-valuenow") !== nitroPercent) nitroTrackEl.setAttribute("aria-valuenow", nitroPercent);
    touchShockBtn.disabled = nitro < 70 || shockwaveActive;
    const showShockPrompt = nitro >= 70 && !shockwaveActive && !nitroActive && !finishing && kdCamTimer <= 0;
    shockPromptEl.dataset.show = String(showShockPrompt);
    if (showShockPrompt) {
      shockPromptEl.textContent = nitro >= 98
        ? t("能量 100% 满格！立即按 [ SPACE ] 完美紫金爆发 ⚡", "100% MAX ENERGY! PRESS [ SPACE ] FOR PERFECT SHOCKWAVE ⚡")
        : t("推进脉冲已就绪！按 [ SPACE ] 完美爆发 ⚡", "SHOCKWAVE READY! PRESS [ SPACE ] NOW ⚡");
    }
    nitroTrackEl.dataset.ready = showShockPrompt ? "shock" : "";
    if (shockwaveActive) {
      nitroFillEl.dataset.tier = "shock-on";
      nitroStateEl.dataset.active = "shock";
      nitroStateEl.dataset.ready = "";
      nitroStateEl.textContent = t(`推进脉冲燃烧中 ${Math.round(nitro)}%`, `SHOCKWAVE BURNING ${Math.round(nitro)}%`);
    } else if (nitroActive) {
      nitroFillEl.dataset.tier = "";
      nitroStateEl.dataset.active = "nitro";
      nitroStateEl.dataset.ready = "";
      nitroStateEl.textContent = t(`氮气加速消耗中 ${Math.round(nitro)}%`, `NITRO BURNING ${Math.round(nitro)}%`);
    } else if (nitro >= 70) {
      nitroFillEl.dataset.tier = "shock-ready";
      nitroStateEl.dataset.active = "";
      nitroStateEl.dataset.ready = "shock";
      nitroStateEl.textContent = t("推进脉冲就绪 · 按 [SPACE] 爆发!", "SHOCKWAVE READY [SPACE]!");
    } else if (nitro >= 15) {
      nitroFillEl.dataset.tier = "";
      nitroStateEl.dataset.active = "";
      nitroStateEl.dataset.ready = "";
      nitroStateEl.textContent = t(`NITRO ${Math.round(nitro)}% · 按 [SPACE] 加速`, `NITRO ${Math.round(nitro)}% · [SPACE] BOOST`);
    } else {
      nitroFillEl.dataset.tier = "";
      nitroStateEl.dataset.active = "";
      nitroStateEl.dataset.ready = "";
      nitroStateEl.textContent = t(`NITRO ${Math.round(nitro)}% · [SHIFT]漂移蓄气`, `NITRO ${Math.round(nitro)}% · [SHIFT] DRIFT`);
    }
    drawMinimap();

    const speedFx = kdCamTimer > 0 ? 0.75 : shockwaveActive ? 1.0 : nitroActive ? 0.55 : slipstreaming ? 0.32 : THREE.MathUtils.clamp((playerSpeed - 22) / 18, 0, 0.22);
    return { speedFx, shockwave: shockwaveActive || kdCamTimer > 0, nitro: nitroActive, speedKmh, rank, lap, inverted: pFrame.inverted };
  }

  function drawRaceLighting(dt, now, braking) {
    if(!trackAssembly || !raceLighting || mapSelectOpen) return;
    const tier=getRaceQuality();
    if(tier!==trackLightingTier){ trackLightingTier=tier;trackAssembly.setTier(tier); }
    const throttleFlame=nitroActive||shockwaveActive||(countdown>0&&countdown<1.62);
    roverRig.setRaceLampState?.(braking && !drifting);
    raceLighting.update(track,[
      { rover:roverRig.rover,rig:roverRig,dist:playerDist,lat:playerLat,yaw:headingYaw+slipAngle,
        lift:rescueTimer>0?1.1:airHeight,braking:braking&&!drifting,boosting:throttleFlame },
      ...rivals.map(rv=>({rover:rv.group,rig:rv.rig,dist:rv.dist,lat:rv.lat,yaw:rv.headingYaw,
        lift:rv.kdHeight,braking:rv.braking,boosting:rv.aiBoosting||rv.pitch>0.014})),
    ],dt,now);
  }

  return {
    start,
    stop,
    update,
    drawRaceLighting,
    openMapSelectModal,
    triggerTakedownForTest: (idx = 0) => {
      if (rivals[idx]) triggerTakedownCutaway(rivals[idx], t("Shift 漂移甩尾击飞", "SHIFT DRIFT TAIL-WHIP KD"));
    },
    triggerFinishForTest: () => {
      playerDist = track.totalLen * TOTAL_LAPS + 0.5;
    },
    triggerRampJumpForTest: (withShift = false) => {
      airVelY = Math.max(9.0, playerSpeed * 0.31);
      airHeight = 0.24;
      stuntsDone += 1;
      if (withShift) {
        stuntBarrelRoll = 0.01;
        stuntBarrelRate = TAU / 0.85;
        stuntSpinYaw = 0;
        stuntSpinRate = 0;
      } else {
        stuntBarrelRoll = 0;
        stuntBarrelRate = 0;
        stuntSpinYaw = 0;
        stuntSpinRate = 0;
      }
    },
    setAudioSettings,
    get active() { return active; },
    get finished() { return finished; },
    get state() {
      return {
        active, finished, mapSelectOpen, countdown, raceTime, playerDist,
        totalLen: track.totalLen,
        mapId: track.mapDef.id,
        trackWidth: TRACK_HALF_W * 2,
        pilotTelemetry: rivals.map(({ name, dist, lat, speed, aim })=>({name,dist,lat,speed,aim})),
        trackInspection: trackAssembly ? {
          elevationAdjustment: Number(track.lift.toFixed(2)),
          roadsideCount: trackAssembly.clearances.length - 1,
          tightestClearance: Number(Math.min(...trackAssembly.clearances.map(v=>v.clearance)).toFixed(2)),
          rootedSupports: trackAssembly.supportFeet.length,
          batchedDraws: trackAssembly.group.children.filter(x=>x.isInstancedMesh).length,
        } : null,
        totalLaps: TOTAL_LAPS,
        lap: Math.min(TOTAL_LAPS, Math.floor(playerDist / track.totalLen) + 1),
        rank: currentRank(),
        gear: currentGear,
        slopeGrade: Number(pFrame.T.y.toFixed(3)),
        headingYaw: Number(headingYaw.toFixed(3)),
        nitro: Math.round(nitro),
        nitroActive,
        shockwaveActive,
        drifting,
        slipstreaming,
        airHeight: Number(airHeight.toFixed(2)),
        stuntBarrelActive: stuntBarrelRate !== 0,
        aiBoostingCount: rivals.filter(r => r.aiBoosting).length,
        aiNitroActiveCount: rivals.filter(r => r.aiNitroTimer > 0).length,
        takedowns,
        kdCamActive: kdCamTimer > 0,
        stuntsDone,
        speedKmh: Math.round(playerSpeed * DISPLAY_KMH_SCALE),
        orbsCollected,
      };
    },
  };
}
