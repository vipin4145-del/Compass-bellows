/**
 * Audio manager using Web Audio API with independent music/SFX toggles,
 * master volume control, and subtle nautical ambient drone bed.
 */

const MUTE_STORAGE_KEY = 'compass_bellows_muted';

export class AudioManager {
  constructor() {
    this.context = null;
    this.masterGain = null;
    this.musicGain = null;
    this.musicNodes = null;

    this.muted = this._readMutePreference();
    this.musicEnabled = true;
    this.sfxEnabled = true;
    this.masterVolume = 0.7;
  }

  _readMutePreference() {
    try {
      return window.localStorage.getItem(MUTE_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  }

  _saveMutePreference() {
    try {
      window.localStorage.setItem(MUTE_STORAGE_KEY, String(this.muted));
    } catch {
      // Ignore storage errors
    }
  }

  isMuted() {
    return this.muted;
  }

  applySettings({ musicEnabled, sfxEnabled, masterVolume } = {}) {
    if (typeof musicEnabled === 'boolean') this.musicEnabled = musicEnabled;
    if (typeof sfxEnabled === 'boolean') this.sfxEnabled = sfxEnabled;
    if (Number.isFinite(masterVolume)) {
      this.masterVolume = Math.max(0, Math.min(1, masterVolume));
    }
    this._syncGains();
  }

  _syncGains() {
    if (!this.context || !this.masterGain || !this.musicGain) {
      return;
    }
    const now = this.context.currentTime;
    const effectiveMaster = this.muted ? 0.0001 : Math.max(0.0001, this.masterVolume * 0.42);
    this.masterGain.gain.setTargetAtTime(effectiveMaster, now, 0.06);

    const targetMusic = !this.muted && this.musicEnabled ? 0.28 : 0.0001;
    this.musicGain.gain.setTargetAtTime(targetMusic, now, 0.14);
  }

  unlock() {
    if (this.context) {
      if (this.context.state === 'suspended') {
        this.context.resume().catch(() => {});
      }
      this._syncGains();
      return true;
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) {
      return false;
    }

    try {
      this.context = new AudioCtx();
      this.masterGain = this.context.createGain();
      this.masterGain.gain.value = this.muted ? 0.0001 : Math.max(0.0001, this.masterVolume * 0.42);
      this.masterGain.connect(this.context.destination);

      this.musicGain = this.context.createGain();
      this.musicGain.gain.value = 0.0001;
      this.musicGain.connect(this.masterGain);

      this._startAmbientBed();
      this._syncGains();
      return true;
    } catch {
      this.context = null;
      this.masterGain = null;
      this.musicGain = null;
      return false;
    }
  }

  _startAmbientBed() {
    if (!this.context || !this.musicGain || this.musicNodes) {
      return;
    }

    // Soft nautical sea-fifth harmonic drone (D2 + A2 + soft lowpass swell)
    try {
      const filter = this.context.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 340;
      filter.Q.value = 0.9;
      filter.connect(this.musicGain);

      const osc1 = this.context.createOscillator();
      osc1.type = 'sine';
      osc1.frequency.value = 146.83; // D3

      const osc2 = this.context.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.value = 220.0; // A3

      const lfo = this.context.createOscillator();
      const lfoGain = this.context.createGain();
      lfo.type = 'sine';
      lfo.frequency.value = 0.14;
      lfoGain.gain.value = 75;
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);

      const g1 = this.context.createGain();
      g1.gain.value = 0.35;
      const g2 = this.context.createGain();
      g2.gain.value = 0.14;

      osc1.connect(g1);
      osc2.connect(g2);
      g1.connect(filter);
      g2.connect(filter);

      osc1.start();
      osc2.start();
      lfo.start();

      this.musicNodes = { osc1, osc2, lfo, filter };
    } catch {
      this.musicNodes = null;
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    this._saveMutePreference();
    this._syncGains();
    return this.muted;
  }

  setMuted(nextMuted) {
    this.muted = Boolean(nextMuted);
    this._saveMutePreference();
    this._syncGains();
    return this.muted;
  }

  _canPlaySfx() {
    return !this.muted && this.sfxEnabled && this.unlock() && Boolean(this.context && this.masterGain);
  }

  _playTone({ frequency, endFrequency, duration, type = 'sine', gain = 0.2 }) {
    if (!this._canPlaySfx()) {
      return;
    }

    try {
      const now = this.context.currentTime;
      const oscillator = this.context.createOscillator();
      const envelope = this.context.createGain();

      oscillator.type = type;
      oscillator.frequency.setValueAtTime(frequency, now);
      if (typeof endFrequency === 'number') {
        oscillator.frequency.exponentialRampToValueAtTime(
          Math.max(20, endFrequency),
          now + duration
        );
      }

      const peak = Math.max(0.0001, gain);
      envelope.gain.setValueAtTime(0.0001, now);
      envelope.gain.linearRampToValueAtTime(peak, now + 0.014);
      envelope.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      oscillator.connect(envelope);
      envelope.connect(this.masterGain);

      oscillator.start(now);
      oscillator.stop(now + duration + 0.02);
    } catch {
      // Never disrupt gameplay loop due to audio issues
    }
  }

  playUiHover() {
    this._playTone({ frequency: 640, endFrequency: 720, duration: 0.035, type: 'sine', gain: 0.08 });
  }

  playUiClick() {
    this._playTone({ frequency: 520, endFrequency: 660, duration: 0.065, type: 'triangle', gain: 0.22 });
  }

  playBellowsPulse() {
    this._playTone({ frequency: 195, endFrequency: 112, duration: 0.16, type: 'sine', gain: 0.34 });
    this._playAirWhoosh();
  }

  _playAirWhoosh() {
    if (!this._canPlaySfx()) {
      return;
    }

    try {
      const duration = 0.18;
      const sampleCount = Math.floor(this.context.sampleRate * duration);
      const buffer = this.context.createBuffer(1, sampleCount, this.context.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < sampleCount; i += 1) {
        data[i] = (Math.random() * 2 - 1) * (1 - i / sampleCount);
      }

      const source = this.context.createBufferSource();
      source.buffer = buffer;

      const filter = this.context.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(520, this.context.currentTime);
      filter.frequency.exponentialRampToValueAtTime(1180, this.context.currentTime + duration);
      filter.Q.value = 1.2;

      const gain = this.context.createGain();
      gain.gain.setValueAtTime(0.0001, this.context.currentTime);
      gain.gain.linearRampToValueAtTime(0.24, this.context.currentTime + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, this.context.currentTime + duration);

      source.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      source.start();
    } catch {
      // Ignore audio errors
    }
  }

  playStateChange() {
    this._playTone({ frequency: 330, endFrequency: 440, duration: 0.11, type: 'triangle', gain: 0.18 });
  }

  playLockedBump() {
    this._playTone({ frequency: 190, endFrequency: 140, duration: 0.09, type: 'sawtooth', gain: 0.12 });
  }
}
