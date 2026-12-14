// ============================================================
// audio.js — 背景音乐 + Web Audio 合成音效
// ============================================================

export class AudioManager {
  constructor() {
    this.musicVolume = 0.6;
    this.sfxVolume = 0.6;
    this.sfxEnabled = true;

    this.ctx = null;
    this.unlocked = false;
    this.pendingPlay = false;

    this.music = new Audio();
    this.music.loop = true;
    this.music.preload = "auto";
    this.music.volume = this.musicVolume;
    this.music.addEventListener("error", () => {
      if (this.onError) this.onError("背景音乐加载失败，请检查 music/ 目录中的音频文件");
    });

    this._lastHoverAt = 0;
    // 浏览器自动播放策略：任意用户手势后解锁音频
    this._unlockHandler = () => this.unlock();
    window.addEventListener("pointerdown", this._unlockHandler, { capture: true });
    window.addEventListener("keydown", this._unlockHandler, { capture: true });
  }

  async unlock() {
    if (this.unlocked) {
      if (this.ctx && this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    this.unlocked = true;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) this.ctx = new Ctx();
      if (this.ctx && this.ctx.state === "suspended") await this.ctx.resume();
    } catch {
      this.ctx = null;
    }
    if (this.pendingPlay) {
      this.pendingPlay = false;
      this.play();
    }
  }

  setTrack(src) {
    if (!src) return;
    const resolved = new URL(src, document.baseURI).href;
    if (this.music.src === resolved) return;
    const wasPlaying = !this.music.paused;
    this.music.src = src;
    this.music.currentTime = 0;
    if (wasPlaying || this.unlocked) this.play();
  }

  play() {
    if (!this.music.src) return;
    if (!this.unlocked) {
      this.pendingPlay = true;
      return;
    }
    const p = this.music.play();
    if (p && typeof p.catch === "function") {
      p.catch(() => {
        this.pendingPlay = true;
      });
    }
  }

  setMusicVolume(v) {
    this.musicVolume = clamp01(v);
    this.music.volume = this.musicVolume;
  }

  setSfxVolume(v) {
    this.sfxVolume = clamp01(v);
  }

  setSfxEnabled(enabled) {
    this.sfxEnabled = Boolean(enabled);
  }

  playHover() {
    if (!this.sfxEnabled || this.sfxVolume <= 0.001) return;
    const now = performance.now();
    if (now - this._lastHoverAt < 70) return;
    this._lastHoverAt = now;
    this._blip([880, 1320], 0.085, 0.1, 0.005);
  }

  playClick() {
    if (!this.sfxEnabled || this.sfxVolume <= 0.001) return;
    this._blip([660, 990, 1320], 0.16, 0.16, 0.008, 0.055);
  }

  // 用振荡器合成轻柔的铃音
  _blip(freqs, duration, peakGain, attack, stagger = 0) {
    if (!this.ctx) return;
    if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
    const t0 = this.ctx.currentTime + 0.01;
    freqs.forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, t0 + i * stagger);
      gain.gain.setValueAtTime(0.0001, t0 + i * stagger);
      gain.gain.exponentialRampToValueAtTime(
        peakGain * this.sfxVolume,
        t0 + i * stagger + attack
      );
      gain.gain.exponentialRampToValueAtTime(
        0.0001,
        t0 + i * stagger + duration + attack
      );
      osc.connect(gain).connect(this.ctx.destination);
      osc.start(t0 + i * stagger);
      osc.stop(t0 + i * stagger + duration + attack + 0.03);
    });
  }

  destroy() {
    window.removeEventListener("pointerdown", this._unlockHandler, { capture: true });
    window.removeEventListener("keydown", this._unlockHandler, { capture: true });
    this.music.pause();
    if (this.ctx && this.ctx.close) this.ctx.close().catch(() => {});
  }
}

function clamp01(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.min(1, Math.max(0, n));
}
