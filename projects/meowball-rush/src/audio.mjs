// The embedded lobby and course themes remain the musical clock.
import gameBgmUrl from "./assets/bgm-bouncy.m4a";
import lobbyBgmUrl from "./assets/bgm-lobby.m4a";

const surfaceVoice = kind => kind === 'water' ? 'water'
  : kind === 'ice' || kind === 'ice_ramp' ? 'ice'
  : ['wood', 'ramp', 'trough', 'elevator'].includes(kind) ? 'wood' : 'soft';

class MeowAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.activeMode = "none";
    this.paused = this.away = this.ducked = false;
    this.voices = new Set();
    // In a restored page, pageshow may precede visibilitychange or vice versa.
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => this._sync());
      window.addEventListener('pagehide', () => { this.away = true; this._sync(); });
      window.addEventListener('pageshow', () => { this.away = false; this._sync(); });
    }
  }

  get blocked() {
    return this.muted || this.paused || this.away ||
      (typeof document !== 'undefined' && document.hidden);
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try { this.ctx = new AC(); } catch { return; }
      this.master = this.ctx.createGain();
      this.master.gain.value = .42;
      const len = Math.floor(this.ctx.sampleRate * .75);
      const ir = this.ctx.createBuffer(2, len, this.ctx.sampleRate);
      for (let c = 0; c < 2; c++) {
        const d = ir.getChannelData(c);
        for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2.7 * .4;
      }
      this.impulse = ir;
      this.reverbSend = this.ctx.createGain();
      this.reverbSend.gain.value = .25;
    }
    if (this.ctx.state === "suspended" && !this.blocked) this.ctx.resume().catch(()=>{});
  }

  _watch(source) {
    this.voices.add(source);
    source.onended = () => { source.disconnect(); this.voices.delete(source); };
  }

  // A compressor has lookahead and a convolver has a tail. Disconnecting the
  // old return as well as stopping future sources prevents either leaking
  // into an immediate restart. The AudioContext and impulse buffer are shared.
  _cut() {
    cancelAnimationFrame(this.fade);
    for (const el of [this.gameAudio, this.lobbyAudio]) {
      if (el) { el.pause(); el.volume = 0; }
    }
    for (const voice of this.voices) { voice.stop(); voice.disconnect(); }
    this.voices.clear();
    this.master?.disconnect();
    this.reverbSend?.disconnect();
    this.room?.disconnect();
    this.compressor?.disconnect();
    this.nextGrain = this.nextLanding = 0;
    this.accent = null;
  }

  _swell(target) {
    cancelAnimationFrame(this.fade);
    const el = this.activeMode === 'lobby' ? this.lobbyAudio : this.gameAudio;
    const start = performance.now(), volume = el.volume;
    const step = now => {
      const t = Math.min(1, Math.max(0, (now-start)/350));
      el.volume = volume + (target-volume) * t * (2-t);
      if (t<1) this.fade = requestAnimationFrame(step);
    };
    this.fade = requestAnimationFrame(step);
  }

  _sync() {
    this._cut();
    if (this.blocked || this.activeMode === 'none') return;
    this.unlock();
    if (this.ctx) {
      this.epoch = this.ctx.currentTime;
      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -16;
      this.compressor.ratio.value = 4;
      this.master.connect(this.compressor);
      this.compressor.connect(this.ctx.destination);
      this.room = this.ctx.createConvolver();
      this.room.buffer = this.impulse;
      this.reverbSend.connect(this.room);
      this.room.connect(this.master);
    }
    const lobby = this.activeMode === 'lobby';
    const el = lobby ? this.lobbyAudio : this.gameAudio;
    el.play().catch(()=>{});
    this._swell(lobby ? .30 : this.ducked ? .14 : .34);
  }

  setMuted(flag) {
    if (this.muted !== flag) { this.muted = flag; this._sync(); }
  }

  setPaused(flag) {
    if (this.paused !== flag) { this.paused = flag; this._sync(); }
  }

  _theme(mode) {
    if (!this.lobbyAudio) {
      this.lobbyAudio = new Audio(lobbyBgmUrl);
      this.gameAudio = new Audio(gameBgmUrl);
      this.lobbyAudio.loop = this.gameAudio.loop = true;
    }
    this.activeMode = mode;
    this.paused = this.ducked = false;
    this._sync();
  }

  playLobbyBgm() { this._theme('lobby'); }

  startBgm(trackIndex = 0) {
    this.trackIndex = trackIndex;
    this.baseRate = trackIndex >= 7 ? 1.04 : trackIndex >= 4 ? 1.02 : 1;
    this._theme('game');
    this.gameAudio.playbackRate = this.baseRate;
  }

  duckForResult() {
    this.ducked = true;
    if (this.activeMode==='game' && !this.blocked) this._swell(.14);
  }

  stopBgm() {
    this.activeMode = 'none';
    this._cut();
  }

  updateSpeed(speedRatio = 0, ball) {
    if (this.blocked || this.activeMode !== 'game' || this.ducked) return;
    const speed = Math.min(1, Math.max(0,speedRatio));
    const song = this.gameAudio;
    song.playbackRate += (this.baseRate + speed*.06 - song.playbackRate)*.08;
    if (!this.ctx || this.ctx.state !== 'running') return;
    // Bouncy's first major transient is at ~94 ms, with a 130 BPM pulse.
    // Poll only the next eighth from media time; a long frame skips missed
    // notes rather than playing a burst. If AAC is missing, synths still play.
    const now = this.ctx.currentTime;
    const pos = song.error ? now-this.epoch : song.currentTime;
    const slot = Math.floor((pos+.015)/(30/130));
    const delay = (.094 + slot*(30/130) - pos) / (song.error ? 1 : song.playbackRate);
    if (slot !== this.accent && delay >= -.035 && delay <= .11) {
      this.accent = slot;
      const beat = slot % 16;
      const pitch = [466.16, 554.37, 698.46, 830.61, 932.33][(slot*3 + (slot>>3)) % 5];
      const t = Math.max(0,delay);
      const v = .075 + speed*.05;
      if ([0,3,6].includes(this.trackIndex)) {
        if ([0,3,6,10,14].includes(beat)) {
          this.tone(pitch*1.015,pitch,.21,'triangle',v,t);
          this.tone(pitch*2,pitch*2,.055,'sine',v*.54,t);
        }
      } else if (this.trackIndex < 6) {
        if ([0,2,5,8,11,14].includes(beat)) {
          const f = beat%4 ? 680 : 405;
          this.tone(f,f*.73,.063,'triangle',v*1.3,t);
          this.tone(f*1.65,f*1.2,.032,'sine',v,t+.009);
        }
      } else if ([0,6,12].includes(beat)) {
        this.bell(pitch*2,.84,v*.68,t);
        this.bell(pitch*3,.45,v*.22,t+.071);
      }
    }
    if (!ball?.grounded || ball.fallRecovery || ball.popTimer>0 || speed<.025 || now<this.nextGrain) return;
    const tangent = ball.routeTangent;
    const slip = tangent ? Math.min(1,Math.abs(ball.vx*tangent.z - ball.vz*tangent.x)/7) : 0;
    const v = .02 + .055*speed + slip*.10;
    const material = surfaceVoice(ball.surfaceKind);
    const gap = .18 - speed*.106;
    this.nextGrain = now+gap;
    if (material === 'ice') {
      this.noiseBurst(gap*1.4, v*.57, 4100-slip*2100, true);
      if (slip>.25) this.tone(1180+470*slip,960,.12,'sine',.045*slip);
    } else if (material === 'water') {
      this.noiseBurst(gap*1.45,v,950+800*slip);
      this.tone(260,430+240*speed,.094,'sine',v*.45);
    } else if (material === 'wood') {
      this.noiseBurst(gap,v,500+900*slip);
      this.tone(168+speed*80,98,.049,'triangle',v*.66);
    } else this.noiseBurst(gap*1.35,v*.7,720+480*slip);
  }

  playLanding(kind, impact) {
    if (!this.ctx || this.blocked || !Number.isFinite(impact) || impact<.75 || this.ctx.currentTime<this.nextLanding) return;
    this.nextLanding = this.ctx.currentTime+.085;
    const v = .15 + .85*Math.min(1,impact/11);
    switch(surfaceVoice(kind)) {
      case 'wood': this.playWoodThud(impact);break;
      case 'water': this.playSplash(impact);break;
      case 'ice':
        this.noiseBurst(.12,.11*v,3600,true);
        this.bell(1490,.10+.18*v,.113*v); this.bell(2180,.18,.065*v,.022);
        break;
      default:
        this.noiseBurst(.096,.17*v,850); this.tone(112,60,.085,'sine',.168*v);
    }
  }

  bell(freq, dur = 0.55, vol = 0.08, delay = 0) {
    if (!this.ctx || this.blocked || this.activeMode === 'none') return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const mod = this.ctx.createOscillator();
    const mg = this.ctx.createGain();
    const amp = this.ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, now);
    mod.type = "sine";
    mod.frequency.setValueAtTime(freq * 3.0, now);
    mg.gain.setValueAtTime(freq * 0.9, now);
    mg.gain.exponentialRampToValueAtTime(1, now + 0.12);
    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.linearRampToValueAtTime(vol, now + 0.008);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    mod.connect(mg);
    mg.connect(osc.frequency);
    osc.connect(amp);
    amp.connect(this.master);
    if (this.reverbSend) amp.connect(this.reverbSend);
    this._watch(osc);
    osc.start(now);
    this._watch(mod);
    mod.start(now);
    osc.stop(now + dur + 0.03);
    mod.stop(now + dur + 0.03);
  }

  tone(f0, f1, dur, type = "sine", vol = 0.14, delay = 0) {
    if (!this.ctx || this.blocked || this.activeMode === 'none') return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, now);
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(24, f1), now + dur);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(vol, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(g);
    g.connect(this.master);
    this._watch(osc);
    osc.start(now);
    osc.stop(now + dur + 0.03);
  }

  // Rising Pentatonic Combo Star Chime!
  playStar(combo = 1) {
    const scale = [1046.5, 1174.66, 1318.51, 1567.98, 1760.0, 2093.0];
    const root = scale[Math.min(scale.length - 1, Math.max(0, combo - 1))];
    this.bell(root, 0.28, 0.12);
    this.bell(root * 1.25, 0.36, 0.11, 0.045);
    this.bell(root * 1.5, 0.42, 0.09, 0.09);
  }

  playBoost() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.bell(f, 0.24, 0.09, i * 0.032));
  }

  playWarp() {
    this.tone(170, 1500, .38, 'sine', .14);
    this.noiseBurst(.3, .055, 3200, true);
    [659.25, 987.77, 1318.51, 1975.53].forEach((f, i) => this.bell(f, .45, .095, i * .055));
  }

  playBoing() {
    this.tone(190, 620, 0.22, "sine", 0.24);
    this.bell(880, 0.24, 0.08, 0.06);
  }

  playHammerBonk(strength = 1) {
    const v = Math.min(1.4, Math.max(0.5, strength));
    this.tone(160 * v, 52, 0.16, "sine", 0.28 * Math.min(1, v));
    this.tone(310, 145, 0.12, "triangle", 0.16 * Math.min(1, v));
    this.bell(620, 0.18, 0.07, 0.02);
  }

  playDizzy() {
    this.tone(420, 180, 0.16, "triangle", 0.18);
    [780, 620, 820, 580].forEach((f, i) => this.bell(f, 0.18, 0.075, i * 0.07));
  }

  playPop() {
    this.tone(360, 980, 0.07, "sine", 0.28);
    this.tone(180, 52, 0.14, "sine", 0.22, 0.04);
    this.tone(860, 520, 0.18, "triangle", 0.12, 0.06);
  }

  noiseBurst(duration, volume, cutoff, highpass = false) {
    if (!this.ctx || this.blocked || this.activeMode === 'none') return;
    const buffer = this.ctx.createBuffer(1, this.ctx.sampleRate * duration, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 1.6;
    const source = this.ctx.createBufferSource(); source.buffer = buffer;
    const filter = this.ctx.createBiquadFilter(); filter.type = highpass ? 'highpass' : 'lowpass'; filter.frequency.value = cutoff;
    const gain = this.ctx.createGain(); gain.gain.value = volume;
    source.connect(filter); filter.connect(gain); gain.connect(this.master); this._watch(source); source.start();
  }

  playSplash(impact=11) {
    const v = .18+.82*Math.min(1,impact/11);
    this.noiseBurst(.26+.22*v, .32*v, 1600);
    this.tone(250, 65, 0.22, 'sine', 0.2*v);
    [660, 880, 540].forEach((f, i) => this.bell(f, 0.12, .045*v, 0.07 + i * 0.045));
  }

  playWoodThud(impact=11) {
    const v = .18+.82*Math.min(1,impact/11);
    this.tone(145, 62, .11+.07*v, 'triangle', .23*v);
    this.tone(290, 120, 0.09, 'sine', 0.12*v);
    this.noiseBurst(0.08,.08*v,780);
  }

  playLeafRustle() { this.noiseBurst(0.36, 0.16, 2200, true); }

  playCloudFall(starlight = false) {
    this.noiseBurst(0.42, 0.09, 550);
    [880, 660, starlight ? 1320 : 440].forEach((f, i) => this.bell(f, 0.36, 0.065, i * 0.08));
  }

  playCheckpoint() {
    [659.25, 880, 1174.66].forEach((f, i) => this.bell(f, 0.35, 0.1, i * 0.055));
  }

  playSpikeWarning() {
    this.noiseBurst(.12, .07, 3200, true);
    this.tone(880, 1320, .1, 'triangle', .065);
  }

  playSpikeHit() {
    this.noiseBurst(.09, .18, 2400, true);
    this.tone(980, 160, .14, 'sawtooth', .1);
    this.bell(1760, .16, .07);
  }

  playTimePenalty(seconds = 5) {
    this.tone(seconds >= 8 ? 420 : 560, 110, .23, 'triangle', .16);
    this.bell(330, .19, .08, .06);
    this.bell(220, .22, .07, .14);
  }

  playFinish() {
    [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98].forEach((f, i) => this.bell(f, 0.55, 0.12, i * 0.065));
  }

  playUrgentTick() {
    this.bell(1318.5, 0.12, 0.08);
  }
}

export const sfx = new MeowAudio();
