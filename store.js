// ============================================================
// store.js — 轻量状态存储（localStorage 持久化）
// ============================================================

const SETTINGS_KEY = "xmas-settings";
const BLESSINGS_KEY = "xmas-blessings";

export const DEFAULT_SETTINGS = {
  musicVolume: 0.6,
  sfxVolume: 0.6,
  sfxEnabled: true,
  trackId: null,
};

function readJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const data = JSON.parse(raw);
    return data && typeof data === "object" ? data : fallback;
  } catch {
    return fallback;
  }
}

function writeJSON(key, data) {
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch {
    // 存储满或被禁用时静默降级为内存状态
  }
}

export function loadSettings() {
  const saved = readJSON(SETTINGS_KEY, {});
  const merged = { ...DEFAULT_SETTINGS, ...saved };
  merged.musicVolume = clamp01(merged.musicVolume);
  merged.sfxVolume = clamp01(merged.sfxVolume);
  merged.sfxEnabled = Boolean(merged.sfxEnabled);
  return merged;
}

export function saveSettings(settings) {
  writeJSON(SETTINGS_KEY, settings);
}

export function loadBlessings() {
  return readJSON(BLESSINGS_KEY, {});
}

export function saveBlessing(photoId, text) {
  const all = loadBlessings();
  if (text.trim()) {
    all[photoId] = text;
  } else {
    delete all[photoId];
  }
  writeJSON(BLESSINGS_KEY, all);
}

function clamp01(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.min(1, Math.max(0, n));
}
