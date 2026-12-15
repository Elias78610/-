// ============================================================
// app.js — 页面逻辑：照片/音乐/设置/弹窗/音量控制
// ============================================================

import { createScene } from "./main.js";
import { AudioManager } from "./audio.js";
import {
  DEFAULT_SETTINGS,
  loadSettings,
  saveSettings,
  loadBlessings,
  saveBlessing,
} from "./store.js";

// ---------- DOM ----------
const canvas = document.getElementById("scene");
const settingsBtn = document.getElementById("settings-btn");
const settingsDrawer = document.getElementById("settings-drawer");
const drawerMask = document.getElementById("drawer-mask");
const drawerClose = document.getElementById("drawer-close");
const photoUpload = document.getElementById("photo-upload");
const photoList = document.getElementById("photo-list");
const musicUpload = document.getElementById("music-upload");
const musicList = document.getElementById("music-list");
const sfxToggle = document.getElementById("sfx-toggle");
const resetBtn = document.getElementById("reset-settings");

const musicVolumeInput = document.getElementById("music-volume");
const musicVolumeVal = document.getElementById("music-volume-val");
const sfxVolumeInput = document.getElementById("sfx-volume");
const sfxVolumeVal = document.getElementById("sfx-volume-val");

const modal = document.getElementById("photo-modal");
const modalPhoto = document.getElementById("modal-photo");
const modalVideo = document.getElementById("modal-video");
const modalTitle = document.getElementById("modal-title");
const blessingInput = document.getElementById("blessing-input");
const toast = document.getElementById("toast");

// ---------- 状态 ----------
let settings = loadSettings();
let blessings = loadBlessings();
let bundledPhotos = [];
let bundledMusic = [];
let tempPhotos = [];
let tempMusic = null;
let photos = [];
let activeTrackId = null;
let modalPhotoMeta = null;
let blessingTimer = null;
let toastTimer = null;

const audio = new AudioManager();
audio.onError = (msg) => showToast(msg, 3200);

const sceneApi = createScene(canvas, {
  onPhotoHover: () => audio.playHover(),
  onPhotoClick: (meta) => openPhotoModal(meta),
});

// ============================================================
// 初始化
// ============================================================
init();

async function init() {
  applySettingsToUI();

  // 并行加载资源清单与本地临时照片
  const [photoManifest, musicManifest, savedTempPhotos] = await Promise.all([
    fetchManifest("./photos/manifest.json"),
    fetchManifest("./music/manifest.json"),
    loadTempPhotosFromDB(),
  ]);

  bundledPhotos = photoManifest.map((p, idx) => ({
    id: p.id || `photo-${idx + 1}`,
    src: p.src,
    video: p.video || null,
    title: p.title || "",
    temp: false,
  }));

  bundledMusic = musicManifest.map((m, idx) => ({
    id: m.id || `track-${idx + 1}`,
    src: m.src,
    title: m.title || `曲目 ${idx + 1}`,
    temp: false,
  }));

  tempPhotos = savedTempPhotos.map((p) => ({ ...p, temp: true }));
  refreshPhotos();

  // 选择音乐：优先上次选择，其次第一首内置曲目
  let track =
    [...bundledMusic, ...(tempMusic ? [tempMusic] : [])].find((t) => t.id === settings.trackId) ||
    bundledMusic[0] ||
    null;
  if (track) {
    activeTrackId = track.id;
    audio.setTrack(track.src);
    audio.play(); // 未解锁时会挂起，首次点击后自动开始播放
  }
  renderMusicList();
  renderPhotoList();

  // 首次交互提示与解锁
  showToast("点击页面任意位置开启音乐", 4600);
  const hideHint = () => {
    hideToast();
    window.removeEventListener("pointerdown", hideHint, true);
  };
  window.addEventListener("pointerdown", hideHint, true);
}

// ============================================================
// 设置应用
// ============================================================
function applySettingsToUI() {
  setSlider(musicVolumeInput, musicVolumeVal, settings.musicVolume);
  setSlider(sfxVolumeInput, sfxVolumeVal, settings.sfxVolume);
  sfxToggle.checked = settings.sfxEnabled;

  audio.setMusicVolume(settings.musicVolume);
  audio.setSfxVolume(settings.sfxVolume);
  audio.setSfxEnabled(settings.sfxEnabled);
}

function setSlider(input, valueEl, v) {
  const pct = Math.round(v * 100);
  input.value = String(pct);
  input.style.setProperty("--fill", `${pct}%`);
  valueEl.textContent = String(pct);
}

function persistSettings() {
  saveSettings({
    musicVolume: settings.musicVolume,
    sfxVolume: settings.sfxVolume,
    sfxEnabled: settings.sfxEnabled,
    trackId: activeTrackId,
  });
}

// ============================================================
// 音量控制
// ============================================================
musicVolumeInput.addEventListener("input", () => {
  const v = Number(musicVolumeInput.value) / 100;
  settings.musicVolume = v;
  setSlider(musicVolumeInput, musicVolumeVal, v);
  audio.setMusicVolume(v);
  persistSettings();
});

sfxVolumeInput.addEventListener("input", () => {
  const v = Number(sfxVolumeInput.value) / 100;
  settings.sfxVolume = v;
  setSlider(sfxVolumeInput, sfxVolumeVal, v);
  audio.setSfxVolume(v);
  persistSettings();
});

sfxToggle.addEventListener("change", () => {
  settings.sfxEnabled = sfxToggle.checked;
  audio.setSfxEnabled(settings.sfxEnabled);
  persistSettings();
});

// ============================================================
// 照片
// ============================================================
function refreshPhotos() {
  photos = [...bundledPhotos, ...tempPhotos];
  sceneApi.setPhotos(photos);
}

function renderPhotoList() {
  photoList.innerHTML = "";
  if (!photos.length) {
    const empty = document.createElement("p");
    empty.className = "section-desc";
    empty.textContent = "暂无照片";
    photoList.appendChild(empty);
    return;
  }

  for (const photo of photos) {
    const item = document.createElement("div");
    item.className = "photo-item";

    const img = document.createElement("img");
    img.src = photo.src;
    img.alt = photo.title || "照片";
    item.appendChild(img);

    const meta = document.createElement("div");
    meta.className = "photo-item-meta";
    const name = document.createElement("div");
    name.className = "photo-item-name";
    name.textContent = photo.title || "未命名照片";
    const tag = document.createElement("span");
    tag.className = "photo-item-tag" + (photo.temp ? " temp" : "");
    tag.textContent = photo.temp ? "本机临时" : "随页面发布";
    meta.appendChild(name);
    meta.appendChild(tag);
    item.appendChild(meta);

    if (photo.temp) {
      const removeBtn = document.createElement("button");
      removeBtn.className = "photo-remove";
      removeBtn.type = "button";
      removeBtn.title = "移除这张照片";
      removeBtn.textContent = "×";
      removeBtn.addEventListener("click", () => removeTempPhoto(photo.id));
      item.appendChild(removeBtn);
    }

    photoList.appendChild(item);
  }
}

async function removeTempPhoto(id) {
  tempPhotos = tempPhotos.filter((p) => p.id !== id);
  await deleteTempPhotoFromDB(id);
  refreshPhotos();
  renderPhotoList();
}

photoUpload.addEventListener("change", async () => {
  const files = Array.from(photoUpload.files || []);
  photoUpload.value = "";
  if (!files.length) return;

  for (const file of files) {
    if (!file.type.startsWith("image/")) continue;
    try {
      // GIF 动图保留原始数据，树上显示首帧，点击弹窗时可播放动图
      const dataUrl =
        file.type === "image/gif" ? await readFileAsDataURL(file) : await compressImageFile(file);
      const id = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const record = {
        id,
        src: dataUrl,
        title: stripExt(file.name),
        temp: true,
      };
      tempPhotos.push(record);
      await putTempPhotoToDB({ id, src: dataUrl, title: record.title });
    } catch {
      showToast(`图片「${file.name}」读取失败`, 2600);
    }
  }
  refreshPhotos();
  renderPhotoList();
});

function readFileAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("read failed"));
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(file);
  });
}

function compressImageFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("read failed"));
    reader.onload = () => {
      const rawUrl = String(reader.result);
      const img = new Image();
      img.onerror = () => reject(new Error("decode failed"));
      img.onload = () => {
        const MAX = 1400;
        const scale = Math.min(1, MAX / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const cv = document.createElement("canvas");
        cv.width = w;
        cv.height = h;
        const ctx = cv.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(cv.toDataURL("image/jpeg", 0.86));
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  });
}

function stripExt(name) {
  return name.replace(/\.[^.]+$/, "") || name;
}

// ============================================================
// 音乐
// ============================================================
function renderMusicList() {
  musicList.innerHTML = "";
  const tracks = [...bundledMusic, ...(tempMusic ? [tempMusic] : [])];
  if (!tracks.length) {
    const empty = document.createElement("p");
    empty.className = "section-desc";
    empty.textContent = "暂无背景音乐，可在 music/ 目录添加曲目并登记到清单";
    musicList.appendChild(empty);
    return;
  }

  for (const track of tracks) {
    const label = document.createElement("label");
    label.className = "music-item" + (track.id === activeTrackId ? " active" : "");

    const radio = document.createElement("input");
    radio.type = "radio";
    radio.name = "bgm-track";
    radio.checked = track.id === activeTrackId;
    radio.addEventListener("change", () => selectTrack(track.id));
    label.appendChild(radio);

    const name = document.createElement("span");
    name.className = "music-item-name";
    name.textContent = track.title;
    label.appendChild(name);

    const tag = document.createElement("span");
    tag.className = "music-item-tag" + (track.temp ? " temp" : "");
    tag.textContent = track.temp ? "临时预览" : "内置";
    label.appendChild(tag);

    musicList.appendChild(label);
  }
}

function selectTrack(id) {
  const tracks = [...bundledMusic, ...(tempMusic ? [tempMusic] : [])];
  const track = tracks.find((t) => t.id === id);
  if (!track) return;
  activeTrackId = track.id;
  audio.setTrack(track.src);
  audio.play();
  persistSettings();
  renderMusicList();
}

musicUpload.addEventListener("change", () => {
  const file = (musicUpload.files || [])[0];
  musicUpload.value = "";
  if (!file) return;
  if (!file.type.startsWith("audio/") && !/\.(mp3|wav|ogg|m4a|aac|flac)$/i.test(file.name)) {
    showToast("请选择音频文件", 2200);
    return;
  }
  if (tempMusic) URL.revokeObjectURL(tempMusic.src);
  const src = URL.createObjectURL(file);
  tempMusic = {
    id: "temp-music",
    src,
    title: stripExt(file.name),
    temp: true,
  };
  activeTrackId = tempMusic.id;
  audio.setTrack(src);
  audio.play();
  persistSettings();
  renderMusicList();
});

// ============================================================
// 照片弹窗
// ============================================================
function openPhotoModal(meta) {
  modalPhotoMeta = meta;
  modalTitle.textContent = meta.title || "";
  modalTitle.style.display = meta.title ? "" : "none";
  blessingInput.value = blessings[meta.id] || "";
  if (meta.video) {
    // 有视频：弹窗里播放视频（mp4 / webm）
    modalPhoto.style.display = "none";
    modalVideo.style.display = "";
    modalVideo.src = meta.video;
    modalVideo.currentTime = 0;
    const p = modalVideo.play();
    if (p && typeof p.catch === "function") p.catch(() => {});
  } else {
    // 普通图片或 GIF：<img> 会自然播放 GIF 动图
    modalVideo.pause();
    modalVideo.removeAttribute("src");
    modalVideo.load();
    modalVideo.style.display = "none";
    modalPhoto.style.display = "";
    modalPhoto.src = meta.src;
    modalPhoto.alt = meta.title || "照片";
  }
  modal.classList.remove("hidden");
  document.body.classList.add("modal-open");
  sceneApi.setHoverEnabled(false);
  audio.playClick();
}

modalVideo.addEventListener("error", () => {
  if (modal.classList.contains("hidden") || modalVideo.style.display === "none") return;
  // 视频加载失败时退回显示封面图
  modalVideo.style.display = "none";
  modalPhoto.style.display = "";
  if (modalPhotoMeta) modalPhoto.src = modalPhotoMeta.src;
});

function closePhotoModal() {
  if (modal.classList.contains("hidden")) return;
  if (modalPhotoMeta && blessingTimer) {
    clearTimeout(blessingTimer);
    blessingTimer = null;
    saveBlessing(modalPhotoMeta.id, blessingInput.value);
  }
  if (modalVideo.style.display !== "none") {
    modalVideo.pause();
    modalVideo.removeAttribute("src");
    modalVideo.load();
  }
  modal.classList.add("hidden");
  document.body.classList.remove("modal-open");
  modalPhotoMeta = null;
  if (!settingsDrawer.classList.contains("open")) {
    sceneApi.setHoverEnabled(true);
  }
}

blessingInput.addEventListener("input", () => {
  if (!modalPhotoMeta) return;
  if (blessingTimer) clearTimeout(blessingTimer);
  const id = modalPhotoMeta.id;
  blessingTimer = setTimeout(() => {
    blessingTimer = null;
    saveBlessing(id, blessingInput.value);
    blessings = loadBlessings();
  }, 180);
});

modal.querySelectorAll("[data-close-modal]").forEach((el) => {
  el.addEventListener("click", closePhotoModal);
});

// ============================================================
// 设置抽屉
// ============================================================
function openDrawer() {
  settingsDrawer.classList.add("open");
  drawerMask.classList.remove("hidden");
  document.body.classList.add("drawer-open");
  sceneApi.setHoverEnabled(false);
  renderPhotoList();
  renderMusicList();
}

function closeDrawer() {
  if (!settingsDrawer.classList.contains("open")) return;
  settingsDrawer.classList.remove("open");
  drawerMask.classList.add("hidden");
  document.body.classList.remove("drawer-open");
  if (modal.classList.contains("hidden")) {
    sceneApi.setHoverEnabled(true);
  }
}

settingsBtn.addEventListener("click", () => {
  if (settingsDrawer.classList.contains("open")) closeDrawer();
  else openDrawer();
});
drawerClose.addEventListener("click", closeDrawer);
drawerMask.addEventListener("click", closeDrawer);

document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (!modal.classList.contains("hidden")) closePhotoModal();
  else closeDrawer();
});

// ============================================================
// 恢复默认设置
// ============================================================
resetBtn.addEventListener("click", async () => {
  if (!window.confirm("确定恢复默认设置吗？这会清空临时上传的照片和音乐。")) return;
  settings = { ...DEFAULT_SETTINGS };
  audio.setMusicVolume(settings.musicVolume);
  audio.setSfxVolume(settings.sfxVolume);
  audio.setSfxEnabled(settings.sfxEnabled);
  applySettingsToUI();

  tempPhotos = [];
  await clearTempPhotosFromDB();
  if (tempMusic) {
    URL.revokeObjectURL(tempMusic.src);
    tempMusic = null;
  }
  const firstTrack = bundledMusic[0] || null;
  activeTrackId = firstTrack ? firstTrack.id : null;
  if (firstTrack) {
    audio.setTrack(firstTrack.src);
    audio.play();
  } else {
    audio.music.pause();
  }
  persistSettings();
  refreshPhotos();
  renderPhotoList();
  renderMusicList();
  showToast("已恢复默认设置", 2200);
});

// ============================================================
// Toast
// ============================================================
function showToast(text, duration = 2400) {
  toast.textContent = text;
  toast.classList.add("show");
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.classList.remove("show");
    toastTimer = null;
  }, duration);
}

function hideToast() {
  if (toastTimer) {
    clearTimeout(toastTimer);
    toastTimer = null;
  }
  toast.classList.remove("show");
}

// ============================================================
// 清单读取与 IndexedDB
// ============================================================
async function fetchManifest(url) {
  try {
    const res = await fetch(url, { cache: "no-cache" });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data) ? data.filter((x) => x && x.src) : [];
  } catch {
    return [];
  }
}

const DB_NAME = "xmas-tree-db";
const STORE_NAME = "tempPhotos";

function openDB() {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) {
      reject(new Error("indexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function loadTempPhotosFromDB() {
  try {
    const db = await openDB();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => resolve([]);
      tx.oncomplete = () => db.close();
    });
  } catch {
    return [];
  }
}

async function putTempPhotoToDB(record) {
  try {
    const db = await openDB();
    await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    });
  } catch {
    // 存储失败时仍可在当前页面预览
  }
}

async function deleteTempPhotoFromDB(id) {
  try {
    const db = await openDB();
    await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    });
  } catch {
    // ignore
  }
}

async function clearTempPhotosFromDB() {
  try {
    const db = await openDB();
    await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    });
  } catch {
    // ignore
  }
}
