/**
 * Audio manager using Web Audio API with safe lazy initialization
 * and optional localStorage mute persistence.
 */

const MUTE_STORAGE_KEY = 'compass_bellows_muted';

export class AudioManager {
  constructor() {
    this.context = null;
    this.muted = this._readMutePreference();
    this.masterVolume = 0.25;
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
      // Ignore storage errors (e.g., restricted environments)
    }
  }

  isMuted() {
    return this.muted;
  }

  unlock() {
    if (this.context) {
      if (this.context.state === 'suspended') {
        this.context.resume().catch(() => {});
      }
      return true;
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) {
      return false;
    }

    try {
      this.context = new AudioCtx();
      return true;
    } catch {
      this.context = null;
      return false;
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    this._saveMutePreference();
    return this.muted;
  }

  setMuted(nextMuted) {
    this.muted = Boolean(nextMuted);
    this._saveMutePreference();
    return this.muted;
  }

  _playTone({ frequency, endFrequency, duration, type = 'sine', gain = 0.2 }) {
    if (this.muted || !this.unlock() || !this.context) {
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

      const peak = Math.max(0.0001, gain * this.masterVolume);
      envelope.gain.setValueAtTime(0.0001, now);
      envelope.gain.linearRampToValueAtTime(peak, now + 0.015);
      envelope.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      oscillator.connect(envelope);
      envelope.connect(this.context.destination);

      oscillator.start(now);
      oscillator.stop(now + duration + 0.02);
    } catch {
      // Never break the game loop due to audio playback errors
    }
  }

  playUiClick() {
    this._playTone({ frequency: 520, endFrequency: 660, duration: 0.065, type: 'triangle', gain: 0.25 });
  }

  playBellowsPulse() {
    this._playTone({ frequency: 195, endFrequency: 112, duration: 0.16, type: 'sine', gain: 0.36 });
    this._playAirWhoosh();
  }

  _playAirWhoosh() {
    if (this.muted || !this.unlock() || !this.context) {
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
      const peak = Math.max(0.0001, 0.22 * this.masterVolume);
      gain.gain.setValueAtTime(0.0001, this.context.currentTime);
      gain.gain.linearRampToValueAtTime(peak, this.context.currentTime + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, this.context.currentTime + duration);

      source.connect(filter);
      filter.connect(gain);
      gain.connect(this.context.destination);
      source.start();
    } catch {
      // Ignore audio errors
    }
  }

  playStateChange() {
    this._playTone({ frequency: 330, endFrequency: 440, duration: 0.11, type: 'triangle', gain: 0.22 });
  }
}
