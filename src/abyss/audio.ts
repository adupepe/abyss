export type AbyssAudio = {
  unlock: () => void;
  chargeStart: () => void;
  setCharge: (amount: number) => void;
  chargeStop: () => void;
  pulse: (charge: number) => void;
  reply: () => void;
  resonance: () => void;
  silence: () => void;
  setMuted: (muted: boolean) => void;
  setDepth: (depth: number) => void;
  destroy: () => void;
};

export function createAudio(): AbyssAudio {
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let bedGain: GainNode | null = null;
  let bedFilter: BiquadFilterNode | null = null;
  let chargeOsc: OscillatorNode | null = null;
  let chargeGain: GainNode | null = null;
  let muted = false;
  let silenced = false;
  let depth = 42;

  function ac(): AudioContext | null {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    if (!ctx) {
      ctx = new Ctx({ latencyHint: "interactive" });
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.9;
      master.connect(ctx.destination);
      const noise = brownNoise(ctx);
      const source = ctx.createBufferSource();
      source.buffer = noise;
      source.loop = true;
      bedFilter = ctx.createBiquadFilter();
      bedFilter.type = "lowpass";
      bedFilter.frequency.value = 420;
      bedGain = ctx.createGain();
      bedGain.gain.value = 0.02;
      source.connect(bedFilter);
      bedFilter.connect(bedGain);
      bedGain.connect(master);
      source.start();
    }
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  }

  function envGain(parent: AudioNode, peak: number, attack: number, release: number, when: number) {
    if (!ctx) return null;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), when + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + attack + release);
    gain.connect(parent);
    return gain;
  }

  return {
    unlock() {
      ac();
    },
    chargeStart() {
      const audio = ac();
      if (!audio || !master || chargeOsc) return;
      chargeOsc = audio.createOscillator();
      chargeOsc.type = "sine";
      chargeOsc.frequency.value = 196;
      chargeGain = audio.createGain();
      chargeGain.gain.value = 0.0001;
      chargeOsc.connect(chargeGain);
      chargeGain.connect(master);
      chargeOsc.start();
      chargeGain.gain.setTargetAtTime(silenced ? 0.0001 : 0.035, audio.currentTime, 0.05);
    },
    setCharge(amount: number) {
      if (!chargeOsc || !ctx) return;
      const freq = 196 + amount * 520;
      chargeOsc.frequency.setTargetAtTime(freq, ctx.currentTime, 0.03);
    },
    chargeStop() {
      if (!ctx || !chargeGain || !chargeOsc) return;
      const osc = chargeOsc;
      const gain = chargeGain;
      chargeOsc = null;
      chargeGain = null;
      const now = ctx.currentTime;
      gain.gain.cancelScheduledValues(now);
      gain.gain.setTargetAtTime(0.0001, now, 0.03);
      osc.stop(now + 0.12);
      osc.onended = () => {
        osc.disconnect();
        gain.disconnect();
      };
    },
    pulse(charge: number) {
      const audio = ac();
      if (!audio || !master) return;
      const now = audio.currentTime;
      const peak = 0.11 * (0.75 + charge * 0.4);
      const tone = audio.createOscillator();
      tone.type = "sine";
      tone.frequency.value = 860;
      const gain = envGain(master, peak, 0.008, 0.11, now);
      if (!gain) return;
      tone.connect(gain);
      tone.start(now);
      tone.stop(now + 0.18);
      tone.onended = () => {
        tone.disconnect();
        gain.disconnect();
      };
      const click = audio.createBufferSource();
      click.buffer = brownNoise(audio);
      const clickGain = envGain(master, peak * 0.45, 0.002, 0.04, now);
      if (!clickGain) return;
      const hp = audio.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 1400;
      click.connect(hp);
      hp.connect(clickGain);
      click.start(now);
      click.stop(now + 0.08);
      window.setTimeout(() => {
        if (!ctx || !master || silenced) return;
        const echoAt = ctx.currentTime;
        const echo = ctx.createOscillator();
        echo.type = "sine";
        echo.frequency.value = 480;
        const echoGain = envGain(master, peak * 0.38, 0.01, 0.22, echoAt);
        if (!echoGain) return;
        echo.connect(echoGain);
        echo.start(echoAt);
        echo.stop(echoAt + 0.28);
        echo.onended = () => {
          echo.disconnect();
          echoGain.disconnect();
        };
      }, 460);
    },
    reply() {
      const audio = ac();
      if (!audio || !master || silenced) return;
      const now = audio.currentTime + 0.02;
      const a = audio.createOscillator();
      const b = audio.createOscillator();
      a.type = "sine";
      b.type = "sine";
      a.frequency.value = 168;
      b.frequency.value = 174;
      const gain = envGain(master, 0.07, 0.04, 0.55, now);
      if (!gain) return;
      a.connect(gain);
      b.connect(gain);
      a.start(now);
      b.start(now);
      a.stop(now + 0.7);
      b.stop(now + 0.7);
      a.onended = () => {
        a.disconnect();
        b.disconnect();
        gain.disconnect();
      };
    },
    resonance() {
      const audio = ac();
      if (!audio || !master) return;
      silenced = false;
      if (bedGain) bedGain.gain.setTargetAtTime(0.015, audio.currentTime, 0.2);
      const now = audio.currentTime;
      const low = audio.createOscillator();
      const mid = audio.createOscillator();
      low.type = "sine";
      mid.type = "sine";
      low.frequency.value = 46;
      mid.frequency.value = 69;
      const gain = audio.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.12, now + 0.45);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 3.1);
      gain.connect(master);
      low.connect(gain);
      mid.connect(gain);
      low.start(now);
      mid.start(now);
      low.stop(now + 3.2);
      mid.stop(now + 3.2);
      low.onended = () => {
        low.disconnect();
        mid.disconnect();
        gain.disconnect();
      };
    },
    silence() {
      silenced = true;
      if (!ctx || !master || !bedGain) return;
      const now = ctx.currentTime;
      master.gain.setTargetAtTime(muted ? 0 : 0.9, now, 0.05);
      bedGain.gain.setTargetAtTime(0.0001, now, 0.4);
    },
    setMuted(next: boolean) {
      muted = next;
      if (!ctx || !master) return;
      master.gain.setTargetAtTime(next ? 0 : 0.9, ctx.currentTime, 0.04);
    },
    setDepth(next: number) {
      depth = next;
      if (!ctx || !bedFilter || !bedGain || silenced) return;
      const cutoff = 520 - Math.min(480, depth * 0.32);
      bedFilter.frequency.setTargetAtTime(Math.max(70, cutoff), ctx.currentTime, 0.2);
      bedGain.gain.setTargetAtTime(0.012 + Math.min(0.02, depth / 8000), ctx.currentTime, 0.3);
    },
    destroy() {
      chargeOsc?.stop();
      void ctx?.close();
      ctx = null;
    },
  };
}

const noiseCache = new WeakMap<AudioContext, AudioBuffer>();

function brownNoise(ctx: AudioContext): AudioBuffer {
  const cached = noiseCache.get(ctx);
  if (cached) return cached;
  const length = ctx.sampleRate * 2;
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    last = (last + 0.02 * white) / 1.02;
    data[i] = last * 3.2;
  }
  noiseCache.set(ctx, buffer);
  return buffer;
}
