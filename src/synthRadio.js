// Built-In Synchronized Procedural Web Audio Radio Stations (Zero Firewall Blocks!)
// Deterministic step clock ensures every listener in the room hears the exact same chords & beat at the same second.

const STATIONS = {
  lofi: {
    id: 'lofi',
    title: 'Lo-Fi Escritório — Beats Calmos',
    subtitle: 'Rádio Interna Sincronizada • 76 BPM',
    emoji: '🌙',
    bpm: 76,
    chords: [
      [261.63, 329.63, 392.0, 493.88], // Cmaj7
      [220.0, 261.63, 329.63, 392.0],  // Am7
      [174.61, 220.0, 261.63, 329.63], // Fmaj7
      [196.0, 246.94, 293.66, 349.23]  // G7
    ],
    melody: [523.25, 0, 659.25, 587.33, 493.88, 0, 440.0, 392.0, 349.23, 0, 440.0, 523.25, 493.88, 392.0, 0, 329.63],
    wave: 'triangle',
    cutoff: 1100,
    drums: true
  },
  focus: {
    id: 'focus',
    title: 'Deep Focus — Ambient Eletrônico',
    subtitle: 'Rádio Interna Sincronizada • 66 BPM',
    emoji: '🧠',
    bpm: 66,
    chords: [
      [196.0, 293.66, 392.0, 440.0],
      [164.81, 246.94, 329.63, 392.0],
      [146.83, 220.0, 293.66, 369.99],
      [174.61, 261.63, 349.23, 440.0]
    ],
    melody: [587.33, 0, 0, 440.0, 493.88, 0, 392.0, 0, 329.63, 0, 440.0, 0, 392.0, 0, 0, 0],
    wave: 'sine',
    cutoff: 900,
    drums: false
  },
  cafe: {
    id: 'cafe',
    title: 'Café & Bossa — Acordes Mornos',
    subtitle: 'Rádio Interna Sincronizada • 88 BPM',
    emoji: '☕',
    bpm: 88,
    chords: [
      [293.66, 349.23, 440.0, 523.25], // Dm7
      [196.0, 246.94, 329.63, 349.23], // G13
      [261.63, 329.63, 392.0, 493.88], // Cmaj7
      [220.0, 277.18, 329.63, 392.0]   // A7
    ],
    melody: [659.25, 587.33, 0, 523.25, 493.88, 0, 440.0, 523.25, 587.33, 0, 523.25, 493.88, 440.0, 392.0, 0, 440.0],
    wave: 'triangle',
    cutoff: 1450,
    drums: true
  },
  synth: {
    id: 'synth',
    title: 'Synthwave 80s — Retrô Neon',
    subtitle: 'Rádio Interna Sincronizada • 104 BPM',
    emoji: '🌆',
    bpm: 104,
    chords: [
      [220.0, 261.63, 329.63],
      [174.61, 220.0, 261.63],
      [130.81, 196.0, 261.63],
      [196.0, 246.94, 293.66]
    ],
    melody: [440.0, 523.25, 659.25, 523.25, 349.23, 440.0, 523.25, 440.0, 392.0, 493.88, 587.33, 493.88, 440.0, 392.0, 329.63, 392.0],
    wave: 'sawtooth',
    cutoff: 1350,
    drums: true
  }
};

export function getStationMeta(id) {
  return STATIONS[id] || STATIONS.lofi;
}

export class SynthRadioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.analyser = null;
    this.station = STATIONS.lofi;
    this.playing = false;
    this.volume = 0.75;
    this.muted = false;
    this.timerId = null;
    this.step = 0;
    this.positionSec = 0;
    this.startedAt = 0;
  }

  _ensureCtx() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 64;
      this.master.gain.value = this.muted ? 0 : this.volume * 0.42;
      this.master.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return true;
  }

  load(stationId, startSec = 0) {
    this.station = getStationMeta(stationId);
    this.positionSec = Math.max(0, startSec);
    const stepDur = 60 / this.station.bpm / 2; // eighth-note steps
    this.step = Math.floor(this.positionSec / stepDur);
  }

  play(fromSec = null) {
    if (fromSec !== null) this.seek(fromSec);
    if (!this._ensureCtx()) return;
    this.playing = true;
    this.startedAt = performance.now() - this.positionSec * 1000;
    this._startClock();
  }

  pause() {
    if (this.playing) {
      this.positionSec = (performance.now() - this.startedAt) / 1000;
    }
    this.playing = false;
    if (this.timerId) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  stop() {
    this.pause();
    this.positionSec = 0;
    this.step = 0;
  }

  seek(sec) {
    this.positionSec = Math.max(0, sec);
    const stepDur = 60 / this.station.bpm / 2;
    this.step = Math.floor(this.positionSec / stepDur);
    if (this.playing) {
      this.startedAt = performance.now() - this.positionSec * 1000;
    }
  }

  setVolume(v, muted) {
    this.volume = v;
    this.muted = muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(muted ? 0 : v * 0.42, this.ctx.currentTime, 0.02);
    }
  }

  getPosition() {
    if (this.playing) {
      return (performance.now() - this.startedAt) / 1000;
    }
    return this.positionSec;
  }

  getAnalyser() {
    return this.analyser;
  }

  _startClock() {
    if (this.timerId) clearInterval(this.timerId);
    const stepSec = 60 / this.station.bpm / 2;
    const ms = Math.round(stepSec * 1000);
    this._triggerStep(stepSec);
    this.timerId = setInterval(() => {
      if (!this.playing) return;
      this.step++;
      this._triggerStep(stepSec);
    }, ms);
  }

  _triggerStep(stepSec) {
    if (!this.ctx || !this.master || this.ctx.state !== 'running') return;
    const st = this.station;
    const now = this.ctx.currentTime;
    const barStep = this.step % 8;
    const chordIdx = Math.floor(this.step / 8) % st.chords.length;

    // Warm Pad Chord on beat 0
    if (barStep === 0) {
      const chord = st.chords[chordIdx];
      chord.forEach((freq) => {
        const osc = this.ctx.createOscillator();
        const filt = this.ctx.createBiquadFilter();
        const g = this.ctx.createGain();
        osc.type = st.wave;
        osc.frequency.setValueAtTime(freq, now);
        filt.type = 'lowpass';
        filt.frequency.setValueAtTime(st.cutoff, now);

        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.11, now + 0.08);
        g.gain.exponentialRampToValueAtTime(0.0001, now + stepSec * 7.8);

        osc.connect(filt);
        filt.connect(g);
        g.connect(this.master);
        osc.start(now);
        osc.stop(now + stepSec * 8);
      });
    }

    // Bass pulse
    if (barStep === 0 || barStep === 4) {
      const root = st.chords[chordIdx][0] / 2;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(root, now);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.24, now + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, now + stepSec * 3.5);
      osc.connect(g);
      g.connect(this.master);
      osc.start(now);
      osc.stop(now + stepSec * 3.8);
    }

    // Gentle melody
    const mFreq = st.melody[this.step % st.melody.length];
    if (mFreq > 0) {
      const osc = this.ctx.createOscillator();
      const filt = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(mFreq, now);
      filt.type = 'lowpass';
      filt.frequency.setValueAtTime(st.cutoff * 1.4, now);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.12, now + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, now + stepSec * 1.6);
      osc.connect(filt);
      filt.connect(g);
      g.connect(this.master);
      osc.start(now);
      osc.stop(now + stepSec * 1.8);
    }

    // Soft Kick & Hat groove
    if (st.drums) {
      if (barStep === 0 || barStep === 5) {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(120, now);
        osc.frequency.exponentialRampToValueAtTime(38, now + 0.11);
        g.gain.setValueAtTime(0.32, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
        osc.connect(g);
        g.connect(this.master);
        osc.start(now);
        osc.stop(now + 0.16);
      }
      if (barStep === 2 || barStep === 6) {
        this._playHat(now, 0.07, 0.09);
      }
    }
  }

  _playHat(now, dur, vol) {
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(6500, now);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(hp);
    hp.connect(g);
    g.connect(this.master);
    src.start(now);
    src.stop(now + dur + 0.01);
  }
}
