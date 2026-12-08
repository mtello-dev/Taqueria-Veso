/**
 * ============================================================================
 * Taquería VESO — Alertas Sonoras Sintéticas (Web Audio API)
 * ============================================================================
 * Cero archivos MP3 externos: genera timbre de cocina y tonos POS al vuelo.
 */

const MUTE_KEY = 'veso_kds_sound_muted';

class AudioAlerts {
  constructor() {
    this.ctx = null;
    this.muted = localStorage.getItem(MUTE_KEY) === 'true';
    this._bindUnlock();
  }

  _bindUnlock() {
    const unlock = () => {
      this._ensureContext();
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    };
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
  }

  _ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    return this.ctx;
  }

  isMuted() {
    return this.muted;
  }

  toggleMute() {
    this.muted = !this.muted;
    localStorage.setItem(MUTE_KEY, String(this.muted));
    if (!this.muted) {
      this.playStatusChime();
    }
    return this.muted;
  }

  _playTone(freq, startOffset, duration, type = 'sine', peakGain = 0.22) {
    if (this.muted) return;
    const ctx = this._ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime + startOffset;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(peakGain, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  /**
   * Timbre doble estilo campana de cocina cuando entra un pedido nuevo.
   */
  playNewOrderAlert() {
    this._playTone(880, 0, 0.24, 'triangle', 0.28);
    this._playTone(1318.5, 0.14, 0.35, 'sine', 0.28);
    this._playTone(1760, 0.14, 0.42, 'sine', 0.12);
    this._playTone(1318.5, 0.46, 0.4, 'triangle', 0.24);
  }

  /**
   * Tono corto de confirmación al avanzar estado en KDS.
   */
  playStatusChime() {
    this._playTone(659.25, 0, 0.12, 'sine', 0.16);
    this._playTone(987.77, 0.08, 0.18, 'sine', 0.16);
  }

  /**
   * Alerta sutil de tecla para teclado PIN POS.
   */
  playPinTone(isError = false) {
    if (isError) {
      this._playTone(220, 0, 0.18, 'sawtooth', 0.14);
      this._playTone(185, 0.14, 0.22, 'sawtooth', 0.14);
      return;
    }
    this._playTone(720, 0, 0.06, 'sine', 0.1);
  }

  /**
   * Alerta de SLA crítico (comanda > 15 min).
   */
  playSlaAlert() {
    this._playTone(587.33, 0, 0.18, 'square', 0.12);
    this._playTone(440, 0.2, 0.25, 'square', 0.12);
  }
}

export const audioAlerts = new AudioAlerts();
