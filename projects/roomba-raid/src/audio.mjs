// Midnight heist: one transport, three beat-synchronous arrangements. All sound
// comes from Web Audio nodes, including the brushes, motor and room impulse.
const PICKUP = [587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51, 1567.98];

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.hidden = false;
    this.bgmTimer = null;
    this.bgmRunning = false;
    this.wantsMusic = false;
    this.generation = 0;
    this.voices = new Set();
    this.bgmFever = false;
    this.bgmBreather = false;
    this.roomTheme = "living";
    this.layer = this.pendingLayer = "stealth";
    this.step = 0;
    this.lastHitTime = this.lastXpTime = -Infinity;
    this.pendingXp = 0;
  }

  unlock() {
    if (this.muted || this.hidden || this.disabled) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    try {
      if (!this.ctx) {
        const ctx = this.ctx = new AudioCtx();
        // Sample data is shared; graph state (especially room tails) is not.
        const n = Math.floor(ctx.sampleRate * 1.15);
        this.impulse = ctx.createBuffer(2, n, ctx.sampleRate);
        this.noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
        let seed = 113; // Don't consume gameplay randomness.
        const noise = () => ((seed = Math.imul(seed, 16807) >>> 0) / 2147483648) - 1;
        for (let ch = 0; ch < 2; ch++) {
          const data = this.impulse.getChannelData(ch);
          for (let i = 0; i < n; i++) data[i] = noise() * (1 - i / n) ** 2.6 * .45;
        }
        const data = this.noiseBuffer.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = noise();
      }
      if (!this.master) this.connectRoom();
      if (this.ctx.state === "suspended" || this.ctx.state === "interrupted") {
        this.ctx.resume().catch(() => {}); // next pointer gesture can retry
      }
    } catch {
      // Private webviews may expose a constructor but disallow audio devices.
      this.disabled = true;
      this.release();
    }
  }

  connectRoom() {
    const ctx = this.ctx;
    const comp = this.compressor = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 18;
    comp.ratio.value = 4.5;
    comp.attack.value = .006;
    comp.release.value = .14;
    this.master = ctx.createGain();
    this.master.gain.value = .42;
    this.master.connect(comp);
    comp.connect(ctx.destination);
    this.bgmFilter = ctx.createBiquadFilter();
    this.bgmFilter.type = "lowpass";
    this.bgmFilter.frequency.value = this.bgmBreather ? 920 : 6200;
    this.bgmFilter.Q.value = .7;
    this.bgmBus = ctx.createGain();
    this.bgmBus.gain.value = .78;
    this.bgmBus.connect(this.bgmFilter);
    this.bgmFilter.connect(this.master);
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.impulse;
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = .24;
    this.reverbSend.connect(this.reverb);
    this.reverb.connect(this.master);
  }

  track(node) {
    this.voices.add(node);
    node.onended = () => {
      this.voices.delete(node);
      node.disconnect();
    };
    return node;
  }

  release() {
    this.generation++;
    clearTimeout(this.bgmTimer);
    this.bgmTimer = null;
    this.bgmRunning = false;
    // A gain change alone leaks future notes and room tails on quick resume.
    for (const name of ["compressor", "master", "reverb", "reverbSend", "bgmFilter", "bgmBus"]) {
      this[name]?.disconnect();
      this[name] = null;
    }
    for (const voice of this.voices) {
      voice.onended = null;
      voice.stop(this.ctx.currentTime);
      voice.disconnect();
    }
    this.voices.clear();
    this.motor = null;
    this.pendingXp = 0;
    this.lastXpTime = this.lastHitTime = -Infinity;
  }

  setMuted(flag) {
    if (this.muted === flag) return;
    this.muted = flag;
    this.syncOutput();
  }

  setHidden(flag) {
    if (this.hidden === flag) return;
    this.hidden = flag;
    this.syncOutput();
  }

  syncOutput() {
    if (this.hidden || this.muted) this.release();
    else if (this.wantsMusic) this.startBgm(this.roomTheme, true);
  }

  setBreather(flag) {
    this.bgmBreather = flag;
    if (this.bgmFilter && this.ctx) {
      this.bgmFilter.frequency.setTargetAtTime(flag ? 920 : 6200, this.ctx.currentTime, 0.22);
    }
  }

  // Warm FM Rhodes Electric Piano Voice (Bell attack + mellow sine body -> Reverb!)
  rhodes(freq, dur = 0.55, vol = 0.075, delay = 0, dest = null, at = this.ctx?.currentTime) {
    if (!this.master) return;
    const now = at + delay;
    const carrier = this.track(this.ctx.createOscillator());
    const mod = this.track(this.ctx.createOscillator());
    const modGain = this.ctx.createGain();
    const amp = this.ctx.createGain();

    carrier.type = "sine";
    carrier.frequency.setValueAtTime(freq, now);
    mod.type = "sine";
    mod.frequency.setValueAtTime(freq * 2.0, now);

    // Classic Rhodes bell tine transient decays rapidly leaving warm fundamental
    modGain.gain.setValueAtTime(freq * 1.15, now);
    modGain.gain.exponentialRampToValueAtTime(freq * 0.06, now + 0.14);

    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.linearRampToValueAtTime(vol, now + 0.012);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    mod.connect(modGain);
    modGain.connect(carrier.frequency);
    carrier.connect(amp);
    const out = dest || this.bgmBus;
    amp.connect(out);
    if (this.reverbSend) amp.connect(this.reverbSend);

    carrier.start(now);
    mod.start(now);
    carrier.stop(now + dur + 0.04);
    mod.stop(now + dur + 0.04);
  }

  // Warm Plucky Slap/Synth Bass (Lowpass envelope -> tight groove!)
  bassPluck(freq, dur = 0.22, vol = 0.16, delay = 0, at = this.ctx?.currentTime) {
    if (!this.master) return;
    const now = at + delay;
    const osc = this.track(this.ctx.createOscillator());
    const sub = this.track(this.ctx.createOscillator());
    const flt = this.ctx.createBiquadFilter();
    const amp = this.ctx.createGain();

    osc.type = "triangle";
    osc.frequency.setValueAtTime(freq, now);
    sub.type = "sine";
    sub.frequency.setValueAtTime(freq * 0.5, now);

    flt.type = "lowpass";
    flt.frequency.setValueAtTime(1400, now);
    flt.frequency.exponentialRampToValueAtTime(260, now + dur * 0.85);
    flt.Q.value = 1.6;

    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.linearRampToValueAtTime(vol, now + 0.008);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    osc.connect(flt);
    sub.connect(flt);
    flt.connect(amp);
    amp.connect(this.bgmBus);

    osc.start(now);
    sub.start(now);
    osc.stop(now + dur + 0.03);
    sub.stop(now + dur + 0.03);
  }

  tone(freq, endFreq, dur, type = "sine", vol = 0.14, delay = 0, filterHz = 0, sendReverb = false, at = this.ctx?.currentTime, dest = this.master) {
    if (!this.master) return;
    const now = at + delay;
    const osc = this.track(this.ctx.createOscillator());
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(22, endFreq), now + dur);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    if (filterHz > 0) {
      const flt = this.ctx.createBiquadFilter();
      flt.type = "lowpass";
      flt.frequency.setValueAtTime(filterHz, now);
      osc.connect(flt);
      flt.connect(gain);
    } else {
      osc.connect(gain);
    }
    gain.connect(dest);
    if (sendReverb && this.reverbSend) gain.connect(this.reverbSend);
    osc.start(now);
    osc.stop(now + dur + 0.03);
  }

  noise(dur, vol = 0.08, bandHz = 1800, q = 1.0, delay = 0, dest = null, at = this.ctx?.currentTime) {
    if (!this.master || !this.noiseBuffer) return;
    const now = at + delay;
    const src = this.track(this.ctx.createBufferSource());
    src.buffer = this.noiseBuffer;
    const flt = this.ctx.createBiquadFilter();
    flt.type = "bandpass";
    flt.frequency.setValueAtTime(bandHz, now);
    flt.Q.value = q;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.connect(flt);
    flt.connect(gain);
    gain.connect(dest || this.master);
    src.start(now);
    src.stop(now + dur + 0.03);
  }

  startBgm(theme = "living", resume = false) {
    this.release(); // includes delayed defeat / reward notes
    this.wantsMusic = true;
    this.roomTheme = theme;
    if (!resume) this.step = 0;
    this.unlock();
    if (!this.master) return;
    this.bgmRunning = true;
    this.layer = this.pendingLayer;
    const token = this.generation;
    const bpm = theme === "bedroom" ? 104 : theme === "kitchen" ? 116 : 110;
    const span = 60 / bpm / 4;
    let next = this.ctx.currentTime + .025;
    const pump = () => {
      if (token !== this.generation) return;
      const now = this.ctx.currentTime;
      // JS fills a lookahead window. All instruments use exact audio times.
      // Skip over a stalled frame in constant time rather than replaying it.
      if (next < now) {
        const lost = Math.ceil((now - next) / span);
        next += lost * span;
        this.step = (this.step + lost) % 128;
      }
      while (next <= now + .105) {
        if (this.step % 4 === 0) this.layer = this.pendingLayer;
        this.playBgmStep(this.step, next);
        this.step = (this.step + 1) % 128;
        next += span;
      }
      this.flushPickup(now);
      this.bgmTimer = setTimeout(pump, 25);
    };
    pump();
    this.startMotor();
  }

  stopBgm() {
    this.wantsMusic = false;
    this.release();
  }

  setFever(flag) {
    this.bgmFever = flag;
  }

  setLayer(layer) {
    this.pendingLayer = layer;
  }

  playBgmStep(s, at) {
    const bar = Math.floor(s / 16);      // 0..7
    const sub = s % 16;                  // 0..15
    const section = Math.floor(bar / 2); // 0=Groove Intro, 1=Main Funk, 2=Chorus Lift, 3=Chill Bridge

    // 1. Lush Jazz-Funk Rhodes Chords (Dm9 -> Gm9 -> C13 -> Fmaj9 -> Bbmaj7 -> Em7b5 -> A7#5 -> Dm9)
    const chords = [
      [293.66, 349.23, 440.0, 523.25],   // Dm7
      [196.0, 293.66, 349.23, 466.16],   // Gm7
      [261.63, 329.63, 466.16, 587.33],  // C9
      [261.63, 349.23, 440.0, 523.25],   // Fmaj7
      [233.08, 293.66, 349.23, 440.0],   // Bbmaj7
      [246.94, 293.66, 392.0, 493.88],   // G/B
      [220.0, 277.18, 392.0, 493.88],    // A9
      [293.66, 349.23, 440.0, 659.25],   // Dm9
    ];
    const docking = this.layer === "dock";
    const chase = this.layer === "chase";
    const piano = (freq, dur, vol, delay = 0) =>
      this.rhodes(freq, dur, docking ? vol * .48 : vol, delay, this.bgmBus, at);
    const thump = (start, end, duration, level, delay = 0) =>
      this.tone(start, end, duration, "sine", level, delay, 0, false, at, this.bgmBus);
    const brush = (dur, vol, freq, delay = 0) =>
      this.noise(dur, vol, freq, 1.1, delay, this.bgmBus, at);

    // Syncopated warm electric-piano stabs (never robotic on-beat blocks!)
    if (sub === 0 || (!this.bgmBreather && sub === 10)) {
      const ch = chords[bar];
      const dur = sub === 0 ? 1.15 : 0.42;
      const vol = sub === 0 ? 0.044 : 0.032;
      ch.forEach((f, idx) => piano(f, dur, vol, idx * 0.018));
    }

    if (docking) {
      // A muted double heart sound leaves the contact relay ticks distinct.
      if (sub % 4 === 0) {
        thump(86, 43, .16, .26);
        thump(112, 54, .095, .14, .145);
      }
      return;
    }
    if (this.bgmBreather && !chase) {
      if (sub && sub % 4 === 0) piano(chords[bar][sub / 4] * 2, .55, .038);
      return;
    }

    // Palm-muted plucks answer the bass on the swung offbeats.
    if ([2, 6, 11, 14].includes(sub)) {
      const f = chords[bar][(bar + Math.floor(sub / 4)) % 4];
      this.tone(f * 2, f * 1.98, .125, "triangle", .042, .022, 1550, true, at, this.bgmBus);
    }
    if (chase) {
      if ([0, 7, 10, 14].includes(sub)) thump(128, 38, .14, .20);
      if (sub === 4 || sub === 12) {
        brush(.17, .115, 2100);
        brush(.09, .052, 3900, .037);
      }
      if (sub % 2 === 0) brush(.04, .043, 7300, sub % 4 ? .022 : 0);
    }

    // 3. Elastic Funk Bassline
    const roots = [73.42, 98.0, 65.41, 87.31, 58.27, 61.74, 55.0, 73.42];
    const root = roots[bar];
    const bassSteps = [1, 0, 0, 1, 0, 0, 1.5, 0, 0, 1.2, 1, 0, 0, 1.5, 0, 1.33];
    const m = bassSteps[sub];
    if (m > 0) this.bassPluck(root * m, .21, chase ? .15 : .11, 0, at);

    // 4. Playful Heist Rhodes Lead Melody (only in Chorus / Main Groove, airy spacing!)
    if (this.bgmFever || section === 1 || section === 2) {
      const lead = section === 2
        ? [880, 0, 1046.5, 0, 783.99, 0, 698.46, 0, 880, 0, 1174.66, 0, 1046.5, 0, 783.99, 0]
        : [587.33, 0, 0, 698.46, 0, 880, 0, 783.99, 0, 0, 659.25, 0, 587.33, 0, 0, 0];
      const note = lead[sub];
      if (note > 0) piano(note, .34, .055);
    }
  }

  // ===== WARM FOLEY COMBAT & UNBOXING SFX (Zero harsh square/sawtooth beeps!) =====
  playHit(crit = false) {
    if (!this.master) return;
    const now = performance.now();
    if (now - this.lastHitTime < 32) return;
    this.lastHitTime = now;
    if (crit) {
      // Heavy padded sub-punch + crisp crystal chime + snappy foley crack
      this.tone(165, 42, 0.12, "sine", 0.26);
      this.rhodes(1318.5, 0.16, 0.11, 0, this.master);
      this.noise(0.05, 0.11, 3800, 1.6);
    } else {
      // Tactile muted pop + soft dust puff
      this.tone(145, 58, 0.065, "sine", 0.15);
      this.noise(0.032, 0.065, 2000 + Math.random() * 700, 1.5);
    }
  }

  playKill() {
    // Satisfying bubble-pop + sub-thump
    this.tone(240, 72, 0.085, "sine", 0.17);
    this.tone(480, 760, 0.065, "sine", 0.09, 0.015, 0, true);
    this.noise(0.045, 0.06, 3200, 1.5);
  }

  playZap() {
    // Crisp high-voltage crackle (filtered spark bursts + deep magnetic thump, zero ugly sawtooth!)
    this.tone(150, 46, 0.095, "sine", 0.18);
    this.noise(0.03, 0.14, 6400, 2.4, 0);
    this.noise(0.05, 0.11, 3800, 1.8, 0.025);
    this.rhodes(1568, 0.09, 0.06, 0.01, this.master);
  }

  playLaser() {
    // Sleek optical glass ping + airy whoosh
    this.tone(1680, 620, 0.095, "sine", 0.11, 0, 0, true);
    this.tone(2420, 1180, 0.075, "triangle", 0.055, 0.01, 3400);
    this.noise(0.04, 0.05, 5800, 2.6);
  }

  playHairdryer() {
    // Pressurized turbine air-blast whoosh
    this.tone(130, 78, 0.16, "sine", 0.13);
    this.noise(0.18, 0.14, 1250, 0.85);
    this.noise(0.14, 0.075, 2900, 1.3);
  }

  playEvolution() {
    // Warm orchestral Rhodes + sub-drop super weapon awakening!
    this.tone(125, 38, 0.45, "sine", 0.34);
    this.noise(0.24, 0.14, 2400, 0.9);
    [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98].forEach((n, i) => {
      this.rhodes(n, 0.55, 0.13, i * 0.055, this.master);
    });
  }

  playUnboxingFanfare() {
    // Crate pop + sparkling harp-like Rhodes cascade!
    this.tone(160, 46, 0.2, "sine", 0.28);
    this.noise(0.1, 0.12, 3400, 1.2);
    [587.33, 739.99, 880, 1174.66, 1479.98, 1760, 2349.32].forEach((n, i) => {
      this.rhodes(n, 0.52, 0.12, 0.04 + i * 0.048, this.master);
    });
  }

  playOverdriveBlast() {
    this.tone(180, 32, 0.44, "sine", 0.36);
    this.noise(0.32, 0.22, 1100, 0.7);
    [440, 659.25, 880, 1318.5].forEach((n, i) => this.rhodes(n, 0.4, 0.09, i * 0.03, this.master));
  }

  playPoopSplat() {
    this.tone(210, 54, 0.26, "triangle", 0.18, 0, 480);
    this.noise(0.18, 0.15, 620, 0.75);
  }

  playBossStun() {
    this.tone(140, 36, 0.32, "sine", 0.32);
    this.rhodes(440, 0.35, 0.12, 0.04, this.master);
  }

  playHordeHorn() {
    this.tone(196, 185, 0.46, "triangle", 0.18, 0, 680, true);
    this.tone(293.66, 277.18, 0.46, "triangle", 0.12, 0.05, 880, true);
  }

  playCrateTick(progress) {
    this.rhodes(420 + progress * 680, 0.14, 0.09, 0, this.master);
  }

  playCratePop() {
    this.noise(.032, .14, 860);
    this.tone(320, 111, .08, "triangle", .14);
    this.playUnboxingFanfare();
  }

  startMotor() {
    const ctx = this.ctx;
    const rotor = this.track(ctx.createOscillator());
    const air = this.track(ctx.createBufferSource());
    const intake = ctx.createBiquadFilter();
    intake.type = "bandpass";
    intake.Q.value = .88;
    air.buffer = this.noiseBuffer;
    air.loop = true;
    const level = ctx.createGain();
    level.gain.value = 0;
    rotor.frequency.value = 83;
    rotor.connect(level);
    air.connect(intake);
    intake.connect(level);
    level.connect(this.master);
    rotor.start();
    air.start();
    this.motor = { rotor, intake, level, load: 0, last: -Infinity };
  }

  updateMotor(speed, intake) {
    const m = this.motor;
    if (!m) return;
    const now = this.ctx.currentTime;
    // Keep flywheel inertia without queuing 120 parameter events/second.
    m.load = Math.min(1, m.load + intake * .16);
    if (now - m.last < .04) return;
    const rpm = Math.min(1.5, speed);
    m.rotor.frequency.setTargetAtTime(83 + rpm * 55 + m.load * 31, now, .058);
    m.intake.frequency.setTargetAtTime(450 + rpm * 360 + m.load * 720, now, .075);
    m.level.gain.setTargetAtTime(.022 * rpm + m.load * .033, now, .042);
    m.load *= .75;
    m.last = now;
  }

  playXp() {
    if (!this.master) return;
    const now = this.ctx.currentTime;
    if (now - this.lastXpTime > .48) {
      this.xpCombo = 0;
      this.pendingXp = 0;
    }
    this.pendingXp = Math.min(this.pendingXp + 1, 3);
    this.flushPickup(now);
  }

  flushPickup(now) {
    if (!this.pendingXp || now - this.lastXpTime < .056) return;
    this.pendingXp--;
    this.rhodes(PICKUP[this.xpCombo], .18, .075, 0, this.master);
    this.xpCombo = (this.xpCombo + 1) % PICKUP.length;
    this.lastXpTime = now;
  }

  playCatLock() {
    // Two rising collar bells, distinct from the low paw impact.
    this.tone(880, 1175, .096, "sine", .16);
    this.tone(1175, 1568, .115, "sine", .14, .108);
  }

  playDockEnter() {
    this.noise(.034, .1, 1450);
    this.rhodes(392, .18, .13, 0, this.master);
    this.rhodes(587, .24, .13, .072, this.master);
  }

  playDockLeave() {
    this.tone(494, 330, .155, "triangle", .125);
    this.tone(294, 196, .125, "sine", .1, .085);
  }

  playBigGold() {
    [587.33, 739.99, 880.0, 1174.66, 1479.98].forEach((n, i) => {
      this.rhodes(n, 0.42, 0.12, i * 0.05, this.master);
    });
  }

  playLevelUp() {
    [440, 554.37, 659.25, 880, 1108.73].forEach((n, i) => {
      this.rhodes(n, 0.38, 0.12, i * 0.055, this.master);
    });
  }

  playExtractTick(progress) {
    this.rhodes(520 + progress * 560, 0.16, 0.11, 0, this.master);
  }

  playExtractSuccess() {
    [523.25, 659.25, 783.99, 1046.5, 1318.51].forEach((n, i) => {
      this.rhodes(n, 0.55, 0.14, i * 0.075, this.master);
    });
  }

  playHurt() {
    this.tone(175, 52, 0.18, "sine", 0.22);
    this.noise(0.11, 0.13, 850, 1.0);
  }

  playDefeat() {
    [329.63, 293.66, 261.63, 196.0].forEach((n, i) => {
      this.rhodes(n, 0.42, 0.12, i * 0.13, this.master);
    });
  }

  playCatSlam() {
    this.tone(145, 34, 0.32, "sine", 0.34);
    this.noise(0.22, 0.18, 760, 0.8);
  }
}

export const sfx = new SoundEngine();
