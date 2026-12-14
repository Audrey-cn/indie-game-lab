function musicUrl() {
  const embedded = document.getElementById("lunar-music-data");
  if (embedded?.dataset.url) return embedded.dataset.url;
  const base64 = embedded?.textContent;
  if (!base64) return null;
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  const url = URL.createObjectURL(new Blob([bytes], { type: "audio/mp4" }));
  embedded.dataset.url = url;
  embedded.textContent = "";
  return url;
}

export async function decodeLunarMusic(context) {
  const url = musicUrl();
  if (!url) return null;
  const response = await fetch(url);
  return context.decodeAudioData(await response.arrayBuffer());
}

// One original suspended progression. Common tones tie the low pulse, the
// harmonic glass motif and the orbital strings together as the listener moves.
const VOICINGS = [
  [55, 110, 164.81, 246.94, 329.63],
  [43.65, 110, 174.61, 261.63, 329.63],
  [65.41, 98, 164.81, 261.63, 293.66],
  [49, 98, 146.83, 246.94, 293.66],
];

// A deterministic stereo diffusion tail, generated once per mixer. No recorded
// music, download, feedback timer or worklet is required by the playable build.
function orbitalImpulse(ctx) {
  const length = Math.floor(4.8 * ctx.sampleRate);
  const ir = ctx.createBuffer(2, length, ctx.sampleRate);
  let seed = 2089;
  for (let channel = 0; channel < 2; channel++) {
    const data = ir.getChannelData(channel);
    let filtered = 0;
    for (let i = Math.floor(0.047 * ctx.sampleRate); i < length; i++) {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      filtered += 0.38 * (seed / 2147483648 - 1 - filtered);
      data[i] = filtered * (1 - i / length) ** 3;
    }
  }
  return ir;
}

export function createLunarMusic(context, bus, buffer) {
  let enabled = true, active = false, session, impulse;
  let drilling = false, sampling = false, earth = 0, stored = 0;
  let duckUntil = 0;

  function open(at) {
    const voices = new Set();
    const gain = (level, to) => {
      const node = context.createGain();
      node.gain.value = level;
      node.connect(to);
      return node;
    };
    const output = gain(0, bus);
    const glass = gain(0.67, output);
    const resonance = gain(0, output);
    const strings = gain(0, output);
    let reverb;
    if (context.createConvolver) {
      reverb = context.createConvolver();
      reverb.buffer = impulse ??= orbitalImpulse(context);
      reverb.connect(gain(0.43, output));
      glass.connect(reverb);
      strings.connect(reverb);
    }
    const pad = context.createBiquadFilter();
    pad.type = "lowpass";
    pad.frequency.value = 660;
    pad.Q.value = 0.56;
    pad.connect(output);

    function tone(type, hz, volume, dest, cents = 0, start = at) {
      const osc = context.createOscillator();
      osc.type = type;
      osc.frequency.value = hz;
      osc.detune.value = cents;
      const env = gain(volume, dest);
      osc.connect(env);
      voices.add(osc);
      osc.onended = () => {
        voices.delete(osc);
        osc.disconnect();
        env.disconnect();
      };
      osc.start(start);
      return { osc, env };
    }

    const voicesByPitch = [];
    function layer(note, ratio, type, volume, dest, cents = 0) {
      const { osc } = tone(type, VOICINGS[0][note] * ratio, volume, dest, cents);
      voicesByPitch.push({ osc, note, ratio });
    }
    if (buffer) {
      const bed = context.createBufferSource();
      bed.buffer = buffer;
      bed.loop = true;
      bed.connect(output);
      bed.start(at);
      voices.add(bed);
    } else {
      layer(0, 1, "sine", 0.32, pad);
      layer(1, 1, "triangle", 0.18, pad, 4);
      layer(1, 1, "triangle", 0.13, pad, -5);
      layer(2, 1, "triangle", 0.17, pad, 2.5);
      layer(4, 1, "sine", 0.071, pad);
      tone("sine", 0.085, 220, pad.frequency);
    }
    for (const cents of [-7, 6]) {
      layer(3, 2, "triangle", 0.13, strings, cents);
      layer(4, 2, "sine", 0.085, strings, cents * 0.63);
    }
    const throb = gain(0.52, resonance);
    layer(0, 1, "sine", 0.34, throb);
    layer(1, 1, "triangle", 0.14, throb, -4);
    tone("sine", 1.57, 0.45, throb.gain);

    function chime(hz, start, volume) {
      for (const [ratio, decay, amplitude] of [[1, 2.7, volume], [2.008, 1.3, volume * 0.28]]) {
        const { osc, env } = tone("sine", hz * ratio, 0, glass, 0, start);
        env.gain.setValueAtTime(0.0001, start);
        env.gain.linearRampToValueAtTime(amplitude, start + 0.033);
        env.gain.exponentialRampToValueAtTime(0.0001, start + decay);
        osc.stop(start + decay + 0.04);
      }
    }

    let chord = 0, step = 0, nextGlass = at + 3.6;
    const levels = { pulse: 0, strings: 0, master: 0 };
    function glide(key, node, target, time, seconds) {
      if (levels[key] === target) return;
      levels[key] = target;
      node.gain.setTargetAtTime(target, time, seconds);
    }
    function mix(time, completed) {
      // Audio time works for both live play and pre-scheduled OfflineAudioContext.
      const index = Math.floor((time - at) / 8) % VOICINGS.length;
      if (index !== chord) {
        chord = index;
        for (const { osc, note, ratio } of voicesByPitch) {
          osc.frequency.setTargetAtTime(VOICINGS[chord][note] * ratio, time, 0.7);
        }
      }
      if (completed) {
        [2, 3, 4].forEach((pitch, i) => chime(VOICINGS[chord][pitch] * 2, time + i * 0.10, 0.18 - i * 0.026));
        nextGlass = time + 4.8;
      } else if (time >= nextGlass && !sampling && !drilling) {
        const voice = [4, 2, 3, 4, 3][step++ % 5];
        chime(VOICINGS[chord][voice] * (voice === 2 ? 4 : 2), time, 0.125);
        nextGlass = time + 4.6 + (step * 1.41) % 3;
      }
      const target = time < duckUntil ? 0.082 : drilling ? 0.15 : 0.215;
      glide("master", output, target, time, target < levels.master ? 0.06 : 0.38);
      glide("pulse", resonance, drilling ? 1 : sampling ? 0.34 : 0, time, 0.16);
      glide("strings", strings, Math.max(0, Math.min(1, earth)), time, 0.53);
    }
    function stop(time) {
      // Each session owns its wet return. Silence it at the exact pause/mute
      // boundary, including any scheduled chimes, not only the dry oscillators.
      output.gain.cancelScheduledValues(time);
      output.gain.setValueAtTime(0, time);
      for (const source of voices) source.stop(time);
      if (time <= context.currentTime) {
        output.disconnect();
        reverb?.disconnect();
      }
    }
    return { mix, stop, levels };
  }

  function update(at, completed = false) {
    if (!enabled || !active) {
      session?.stop(at);
      session = null;
      duckUntil = 0;
      return;
    }
    session ??= open(at);
    session.mix(at, completed);
  }

  function drive(isActive, isDrilling, at, isSampling = false, scene = {}) {
    const nextStored = scene.stored ?? stored;
    const completed = Boolean(session) && nextStored > stored;
    stored = nextStored;
    active = isActive;
    drilling = isDrilling;
    sampling = isSampling;
    earth = scene.earth ?? 0;
    update(at, completed);
  }

  function duck(at, seconds) {
    duckUntil = Math.max(duckUntil, at + seconds);
    update(at);
  }

  function setEnabled(value, at = context.currentTime) {
    enabled = Boolean(value);
    update(at);
  }

  return { drive, duck, setEnabled, inspect: () => ({ ...session?.levels }) };
}
