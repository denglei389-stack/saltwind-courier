// Saltwind Courier — synthesized sound. No audio files: the radial
// engine, wind rush, gate chime, splash and hull thumps are all built
// from oscillators and filtered noise with the Web Audio API.

export class CourierAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engineOsc = null;
    this.engineGain = null;
    this.windGain = null;
    this.propOsc = null;
  }

  // Must be called from a user gesture; safe to call repeatedly.
  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return true;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    this.ctx = new AC();
    const ctx = this.ctx;

    // Radial engine: two detuned saws through a lowpass, pitch follows RPM.
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = 520; filter.Q.value = 2;
    this.engineOsc = ctx.createOscillator();
    this.engineOsc.type = 'sawtooth'; this.engineOsc.frequency.value = 55;
    this.propOsc = ctx.createOscillator();
    this.propOsc.type = 'square'; this.propOsc.frequency.value = 110;
    const propGain = ctx.createGain(); propGain.gain.value = 0.35;
    this.engineOsc.connect(filter);
    this.propOsc.connect(propGain); propGain.connect(filter);
    filter.connect(this.engineGain); this.engineGain.connect(ctx.destination);
    this.engineOsc.start(); this.propOsc.start();

    // Wind: looping filtered noise, gain follows airspeed.
    const len = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = last * 0.72 + white * 0.28;
      data[i] = last * 2.2;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer; noise.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass'; band.frequency.value = 900; band.Q.value = 0.6;
    this.windGain = ctx.createGain(); this.windGain.gain.value = 0;
    noise.connect(band); band.connect(this.windGain);
    this.windGain.connect(ctx.destination);
    noise.start();
    return true;
  }

  update(plane, playing) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const rpm = playing ? 0.16 + plane.throttle * 0.84 : 0;
    const freq = 42 + rpm * 96;
    this.engineOsc.frequency.setTargetAtTime(freq, t, 0.08);
    this.propOsc.frequency.setTargetAtTime(freq * 2.02, t, 0.08);
    const eg = this.muted ? 0 : (playing ? 0.028 + plane.throttle * 0.075 : 0);
    this.engineGain.gain.setTargetAtTime(eg, t, 0.12);
    const wg = this.muted ? 0 : Math.min(0.11, Math.pow(plane.speed / 74, 2) * 0.12);
    this.windGain.gain.setTargetAtTime(playing ? wg : 0, t, 0.2);
  }

  tone(freq, dur, type = 'sine', gain = 0.14, when = 0, slideTo = null) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx, t0 = ctx.currentTime + when;
    const osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = type; osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g); g.connect(ctx.destination);
    osc.start(t0); osc.stop(t0 + dur + 0.05);
  }

  noiseBurst(dur, freq, gain = 0.2, type = 'lowpass') {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx, t0 = ctx.currentTime;
    const len = Math.floor(ctx.sampleRate * dur);
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource(); src.buffer = buffer;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    const g = ctx.createGain(); g.gain.value = gain;
    src.connect(f); f.connect(g); g.connect(ctx.destination);
    src.start(t0);
  }

  gateChime() { this.tone(880, 0.35, 'sine', 0.13); this.tone(1318, 0.5, 'sine', 0.11, 0.09); }
  dropWhistle() { this.tone(1400, 0.7, 'sine', 0.05, 0, 620); }
  splash(big) {
    this.noiseBurst(big ? 0.65 : 0.4, 1400, big ? 0.3 : 0.18, 'bandpass');
    if (big) this.tone(523, 0.4, 'triangle', 0.12, 0.08);
  }
  thump(hard) {
    this.noiseBurst(0.35, 240, hard ? 0.42 : 0.2);
    this.tone(hard ? 64 : 88, 0.4, 'sine', hard ? 0.3 : 0.16, 0, 40);
  }
  liftoff() { this.noiseBurst(0.5, 2600, 0.1, 'highpass'); }
  stallHorn() { this.tone(392, 0.22, 'square', 0.045); }
  fanfare() {
    [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.55, 'triangle', 0.13, i * 0.13));
  }
  toggleMute() { this.muted = !this.muted; return this.muted; }
}
