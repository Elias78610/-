// ============================================================
// main.js — Three.js 粒子圣诞树场景、照片对象与鼠标交互
// ============================================================

import * as THREE from "./vendor/three/three.module.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";

const IS_MOBILE =
  window.matchMedia("(pointer: coarse)").matches || Math.min(window.innerWidth, window.innerHeight) < 600;
const PARTICLE_COUNT = IS_MOBILE ? 18000 : 52000;
const TREE_HEIGHT = 10.5;
const TREE_BASE_Y = -4.0;
const TREE_TOP_Y = TREE_BASE_Y + TREE_HEIGHT;
const TREE_BASE_R = 5.25; // 基础半径 / 树高 = 0.5
const TIER_COUNT = 7; // 7 层轮生枝盘，顶部短、底部宽
const BOUGHS_PER_TIER = 12;
const GOLDEN_ANGLE = 2.399963; // 黄金角 137.5°
const TIER_SPACING = TREE_HEIGHT / TIER_COUNT;
const TIER_DROOP = TIER_SPACING * 0.7; // 枝盘结构占层间距 70%，其余由蓬松星尘和暗缝分配
const STAR_Y = TREE_TOP_Y + 1.05;
const DISK_R = 6.2; // 底部星盘半径（比树冠略宽，不能盖过树体）
const GROUND_Y = TREE_BASE_Y - 0.4;
const BASE_ELEVATION = 0.12;
const TREE_ROT_SPEED = (Math.PI * 2) / 20;
const BLOOM_LAYER = 1;
const RING_OPACITY = 0.5;
const TIER_TILT = 0.085; // 每层枝盘略微倾斜，避免像水平叠放的圆盘
const CAMERA_FAR = 27.2;
const CAMERA_DEFAULT = 19.8;
const CAMERA_NEAR = 4.5;
const CAMERA_ZOOM_DEFAULT = 0.55;

const photoVertexShader = /* glsl */ `
  uniform float uTime;
  uniform float uGather;
  uniform float uPixelRatio;
  uniform float uZoom;
  attribute vec3 aTree;
  attribute vec3 aScatter;
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aPhase;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    // 每颗粒子聚散进度略有先后，形成流动感
    float delay = 0.35 * (0.5 + 0.5 * sin(aPhase * 7.1));
    float g = clamp((uGather - delay * 0.55) / max(0.001, 1.0 - delay * 0.55), 0.0, 1.0);
    g = g * g * (3.0 - 2.0 * g);

    vec3 pos = mix(aScatter, aTree, g);

    // 聚散过渡时绕 Y 轴轻微旋舞
    float swirl = sin(g * 3.14159265) * 1.9;
    float ang = swirl + aPhase * 0.6;
    float c = cos(ang);
    float s = sin(ang);
    pos.xz = mat2(c, -s, s, c) * pos.xz;

    // 星尘轻微上浮（循环淡入淡出，避免循环处跳变）
    float cycle = fract(aPhase * 7.0 + uTime * 0.045);
    float rise = (cycle - 0.5) * 0.55;
    float riseFade = smoothstep(0.0, 0.2, cycle) * (1.0 - smoothstep(0.8, 1.0, cycle));
    pos.y += rise * g;

    // 轻微漂浮扰动
    pos.x += sin(uTime * 0.45 + aPhase * 12.0) * 0.03 * g;
    pos.z += cos(uTime * 0.4 + aPhase * 9.0) * 0.03 * g;

    vec4 mv = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mv;

    // 每颗粒子闪烁相位与节奏随机
    float twinkleSpeed = 1.2 + aPhase * 2.6;
    float twinkle = 0.55 + 0.45 * sin(uTime * twinkleSpeed + aPhase * 43.0);
    float sizeMix = mix(1.35, 1.0, g);
    // 镜头靠近时收一点粒子的尺寸和不透明度，避免放大后铺满屏幕
    float zoomCalm = mix(1.0, 0.76, uZoom);
    float ps = aSize * uPixelRatio * (21.0 / max(1.0, -mv.z)) * sizeMix * (0.85 + 0.25 * twinkle) * zoomCalm;
    gl_PointSize = clamp(ps, 1.0 * uPixelRatio, 6.0 * uPixelRatio);

    vColor = aColor;
    float alphaDrift = mix(0.55, 1.0, riseFade);
    vAlpha = mix(0.36, 0.48, g) * (0.45 + 0.55 * twinkle) * alphaDrift * mix(1.0, 0.84, uZoom);
  }
`;

const photoFragmentShader = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv);
    if (d > 0.5) discard;
    float a = smoothstep(0.5, 0.0, d);
    a = pow(a, 2.0);
    vec3 col = vColor * (0.9 + 0.6 * smoothstep(0.24, 0.0, d));
    gl_FragColor = vec4(col, a * vAlpha);
  }
`;

export function createScene(canvas, callbacks = {}) {
  const { onPhotoHover, onPhotoClick } = callbacks;

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: "high-performance",
  });
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);
  const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 200);
  camera.position.set(0, 1.5, CAMERA_DEFAULT);
  camera.lookAt(0, 1.0, 0);

  const glowTexture = makeGlowTexture();
  const darkOccluder = new THREE.MeshBasicMaterial({ color: 0x000000 });

  // ---------- 选择性电影级 Bloom（只作用于圣诞树发光物，不影响照片） ----------
  const bloomComposer = new EffectComposer(renderer);
  bloomComposer.renderToScreen = false;
  bloomComposer.setPixelRatio(renderer.getPixelRatio());
  bloomComposer.setSize(window.innerWidth, window.innerHeight);
  bloomComposer.addPass(new RenderPass(scene, camera));
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    0.72,
    0.5,
    0.48
  );
  bloomComposer.addPass(bloomPass);

  const mixPass = new ShaderPass(
    new THREE.ShaderMaterial({
      uniforms: {
        baseTexture: { value: null },
        bloomTexture: { value: bloomComposer.renderTarget2.texture },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D baseTexture;
        uniform sampler2D bloomTexture;
        varying vec2 vUv;
        void main() {
          gl_FragColor = texture2D(baseTexture, vUv) + texture2D(bloomTexture, vUv);
        }
      `,
    }),
    "baseTexture"
  );
  mixPass.needsSwap = true;

  const finalComposer = new EffectComposer(renderer);
  finalComposer.setPixelRatio(renderer.getPixelRatio());
  finalComposer.setSize(window.innerWidth, window.innerHeight);
  finalComposer.addPass(new RenderPass(scene, camera));
  finalComposer.addPass(mixPass);
  finalComposer.addPass(new OutputPass());

  // ---------- 稀疏星空背景 + 柔焦光斑 ----------
  const starGeo = new THREE.BufferGeometry();
  const starCount = 170;
  const starPos = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const r = 42 + Math.random() * 40;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    starPos[i * 3 + 1] = r * Math.cos(phi) * 0.7;
    starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta) - 10;
  }
  starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
  const starMat = new THREE.PointsMaterial({
    color: 0xffeeff,
    size: 1.25,
    sizeAttenuation: false,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const starField = new THREE.Points(starGeo, starMat);
  scene.add(starField);

  const bokehGroup = new THREE.Group();
  const bokehColors = [0xffb3e4, 0xffd6f0, 0xff8ad4, 0xd2a6ff];
  for (let i = 0; i < 10; i++) {
    const mat = new THREE.SpriteMaterial({
      map: glowTexture,
      color: bokehColors[i % bokehColors.length],
      transparent: true,
      opacity: 0.025 + Math.random() * 0.035,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const sp = new THREE.Sprite(mat);
    const a = Math.random() * Math.PI * 2;
    const rad = 26 + Math.random() * 22;
    sp.position.set(Math.cos(a) * rad, 2 + Math.sin(a) * rad * 0.55, -18 - Math.random() * 28);
    const s = 2.2 + Math.random() * 4.5;
    sp.scale.set(s, s, 1);
    bokehGroup.add(sp);
  }
  scene.add(bokehGroup);

  // ---------- 粉白粒子与螺旋光带圣诞树 ----------
  const treeRoot = new THREE.Group();
  scene.add(treeRoot);

  const particleGeo = buildParticleGeometry(PARTICLE_COUNT);
  const particleMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uGather: { value: 0 },
      uPixelRatio: { value: renderer.getPixelRatio() },
      uZoom: { value: 0 },
    },
    vertexShader: photoVertexShader,
    fragmentShader: photoFragmentShader,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const particles = new THREE.Points(particleGeo, particleMat);
  particles.frustumCulled = false;
  particles.layers.enable(BLOOM_LAYER);
  treeRoot.add(particles);

  // 每层枝盘外沿的细亮光环（只做层与层之间的高光边界）
  const trackLine = buildTierRings();
  trackLine.layers.enable(BLOOM_LAYER);
  treeRoot.add(trackLine);

  // 树顶高亮星（长芒/短芒/白热核心/粉紫光晕）
  const topStar = createTopStar(glowTexture);
  topStar.group.position.set(0, STAR_Y, 0);
  topStar.group.traverse((o) => o.layers.enable(BLOOM_LAYER));
  scene.add(topStar.group);

  // 树底星盘柔光（中心白粉、外缘洋红）
  const groundPool = new THREE.Group();
  const poolGeo = new THREE.PlaneGeometry(1, 1);
  const poolOuter = new THREE.Mesh(
    poolGeo,
    new THREE.MeshBasicMaterial({
      map: glowTexture,
      color: 0xe045b5,
      transparent: true,
      opacity: 0.07,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  poolOuter.rotation.x = -Math.PI / 2;
  poolOuter.position.set(0, GROUND_Y, 0);
  poolOuter.scale.set(15, 15, 1);
  const poolInner = new THREE.Mesh(
    poolGeo,
    new THREE.MeshBasicMaterial({
      map: glowTexture,
      color: 0xffc2ee,
      transparent: true,
      opacity: 0.11,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  poolInner.rotation.x = -Math.PI / 2;
  poolInner.position.set(0, GROUND_Y + 0.02, 0);
  poolInner.scale.set(9.5, 9.5, 1);
  groundPool.add(poolOuter, poolInner);
  groundPool.traverse((o) => o.layers.enable(BLOOM_LAYER));
  scene.add(groundPool);

  // ---------- 照片组 ----------
  const photosGroup = new THREE.Group();
  treeRoot.add(photosGroup);

  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2(0, 0);
  const pointerScreen = { x: 0, y: 0 };
  let hasPointer = false;

  let photos = [];
  let hoveredPhoto = null;
  let hoverEnabled = true;

  function buildPhotos(list) {
    // 清理旧照片资源
    for (const item of photos) {
      photosGroup.remove(item.group);
      item.photoMesh.geometry.dispose();
      item.frameMesh.geometry.dispose();
      item.glowMesh.geometry.dispose();
      item.photoMesh.material.dispose();
      item.frameMesh.material.dispose();
      item.glowMesh.material.dispose();
      if (item.texture) item.texture.dispose();
    }
    photos = [];
    hoveredPhoto = null;

    const count = list.length;
    if (!count) return;

    const loader = new THREE.TextureLoader();
    // 照片环绕半径：放大到最大时视角位于圆心，照片环绕在视野四周
    const ringRadius = count > 1 ? 10 : 9;
    const layout = planTreeLayout(count);

    list.forEach((meta, i) => {
      const group = new THREE.Group();

      // 初始挂在树体表面：参考分层环绕摆放，越往下层每层数量越多
      const { startAngle, endAngle, y: yBase } = layout[i];
      const treeT = THREE.MathUtils.clamp((yBase - TREE_BASE_Y) / TREE_HEIGHT, 0, 1);
      const treeRadius = coneRadius(1 - treeT);
      const startRadius = treeRadius + 0.68;
      const endRadius = ringRadius;
      group.position.set(
        Math.sin(startAngle) * startRadius,
        yBase,
        Math.cos(startAngle) * startRadius
      );
      group.rotation.y = startAngle;

      const glowMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(1, 1),
        new THREE.MeshBasicMaterial({
          map: glowTexture,
          color: 0xff8fd8,
          transparent: true,
          opacity: 0.08,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      glowMesh.position.z = -0.06;
      group.add(glowMesh);

      const frameMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(1, 1),
        new THREE.MeshBasicMaterial({ color: 0x9c8a80 })
      );
      frameMesh.position.z = -0.02;
      frameMesh.layers.enable(BLOOM_LAYER);
      group.add(frameMesh);

      const photoMat = new THREE.MeshBasicMaterial({ color: 0x9a8f86 });
      const photoMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), photoMat);
      photoMesh.position.z = 0.01;
      photoMesh.layers.enable(BLOOM_LAYER);
      group.add(photoMesh);

      const item = {
        meta,
        group,
        photoMesh,
        frameMesh,
        glowMesh,
        texture: null,
        width: 1.42,
        height: 0.98,
        startAngle,
        endAngle,
        startRadius,
        endRadius,
        baseY: yBase,
        phase: Math.random() * Math.PI * 2,
        hoverAmount: 0,
      };

      applyPhotoSize(item);
      photosGroup.add(group);
      photos.push(item);

      // 异步加载贴图，按真实宽高比调整相框尺寸
      loader.load(
        meta.src,
        (tex) => {
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
          const img = tex.image;
          const aspect = img && img.width && img.height ? img.width / img.height : 1.5;
          const maxW = 1.45;
          const maxH = 1.02;
          let w = maxW;
          let h = w / aspect;
          if (h > maxH) {
            h = maxH;
            w = h * aspect;
          }
          item.width = w;
          item.height = h;
          applyPhotoSize(item);
          item.texture = tex;
          photoMat.map = tex;
          photoMat.color.set(0xbdbdbd);
          photoMat.needsUpdate = true;
        },
        undefined,
        () => {
          photoMat.color.set(0x7a8699);
        }
      );
    });
  }

  function applyPhotoSize(item) {
    const { width: w, height: h } = item;
    item.photoMesh.scale.set(w, h, 1);
    item.frameMesh.scale.set(w + 0.12, h + 0.12, 1);
    item.glowMesh.scale.set(w * 2.1, h * 2.3, 1);
  }

  // ---------- 交互状态 ----------
  let rotY = 0;
  let rotVelocity = 0;
  let pitchTarget = 0;
  let pitchCurrent = 0;
  let pitchVelocity = 0;
  const PITCH_MIN = -0.48;
  const PITCH_MAX = 0.83;
  let dragging = false;
  let pointerDown = false;
  let downX = 0;
  let downY = 0;
  let lastX = 0;
  let lastY = 0;
  let moved = 0;

  let gatherTarget = 1;
  let gatherCurrent = 0;
  let zoomTarget = CAMERA_ZOOM_DEFAULT;
  let zoomCurrent = CAMERA_ZOOM_DEFAULT;
  let distCurrent = CAMERA_DEFAULT;
  let time = 0;

  function updatePointer(e) {
    const rect = canvas.getBoundingClientRect();
    pointerScreen.x = e.clientX;
    pointerScreen.y = e.clientY;
    pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    hasPointer = true;
  }

  function onPointerDown(e) {
    if (e.button !== 0) return;
    updatePointer(e);
    pointerDown = true;
    dragging = true;
    downX = lastX = e.clientX;
    downY = lastY = e.clientY;
    moved = 0;
    canvas.classList.add("dragging");
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  }

  function onPointerMove(e) {
    updatePointer(e);
    if (!dragging) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    moved = Math.max(moved, Math.hypot(e.clientX - downX, e.clientY - downY));
    rotY -= dx * 0.008;
    rotVelocity = THREE.MathUtils.clamp(-dx * 0.4, -4.8, 4.8);
    // 上下拖动：镜头绕圣诞树抬高/降低（俯仰视角跟随树）
    pitchTarget = THREE.MathUtils.clamp(pitchTarget + dy * 0.004, PITCH_MIN, PITCH_MAX);
    pitchVelocity = THREE.MathUtils.clamp(dy * 0.3, -3, 3);
  }

  function pickPhoto() {
    if (!photos.length || !hasPointer) return null;
    raycaster.setFromCamera(pointerNdc, camera);
    const meshes = photos.map((p) => p.photoMesh);
    const hits = raycaster.intersectObjects(meshes, false);
    if (!hits.length) return null;
    const mesh = hits[0].object;
    return photos.find((p) => p.photoMesh === mesh) || null;
  }

  function onPointerUp(e) {
    if (e.button !== undefined && e.button !== 0) return;
    updatePointer(e);
    if (dragging && moved < 5 && hoverEnabled) {
      const picked = pickPhoto();
      if (picked && onPhotoClick) onPhotoClick(picked.meta);
    }
    dragging = false;
    pointerDown = false;
    canvas.classList.remove("dragging");
    try {
      canvas.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  }

  function onPointerLeave() {
    hasPointer = false;
    pointerNdc.set(0, 0);
  }

  function onWheel(e) {
    e.preventDefault();
    const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    const dy = e.deltaY * scale;
    // 向前滚动（dy < 0）：整体放大 + 粒子扩散；向后滚动（dy > 0）：整体缩小 + 粒子聚合
    gatherTarget = THREE.MathUtils.clamp(gatherTarget + dy * 0.0018, 0, 1);
    zoomTarget = THREE.MathUtils.clamp(zoomTarget - dy * 0.0008, 0, 1);
  }

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerUp);
  canvas.addEventListener("pointerleave", onPointerLeave);
  canvas.addEventListener("wheel", onWheel, { passive: false });

  function onResize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    bloomComposer.setPixelRatio(renderer.getPixelRatio());
    bloomComposer.setSize(window.innerWidth, window.innerHeight);
    finalComposer.setPixelRatio(renderer.getPixelRatio());
    finalComposer.setSize(window.innerWidth, window.innerHeight);
    particleMat.uniforms.uPixelRatio.value = renderer.getPixelRatio();
  }
  window.addEventListener("resize", onResize);

  // ---------- 主循环 ----------
  const clock = new THREE.Clock();

  function animate() {
    const dt = Math.min(clock.getDelta(), 0.05);
    time += dt;

    // 聚散平滑过渡
    gatherCurrent += (gatherTarget - gatherCurrent) * (1 - Math.exp(-dt * 3.2));
    particleMat.uniforms.uTime.value = time;
    particleMat.uniforms.uGather.value = gatherCurrent;

    // 圣诞树缓慢绕竖轴旋转（约 20 秒一圈）
    treeRoot.rotation.y += dt * TREE_ROT_SPEED;

    // 聚散因子：散开时隐藏光轨、树顶星与地面光池
    const treeVisible = THREE.MathUtils.clamp((gatherCurrent - 0.08) / 0.5, 0, 1);
    trackLine.material.opacity = RING_OPACITY * treeVisible;
    trackLine.visible = treeVisible > 0.01;
    poolOuter.material.opacity = 0.07 * treeVisible;
    poolInner.material.opacity = 0.11 * treeVisible;
    topStar.group.visible = treeVisible > 0.01;

    // 树顶星芒缓慢呼吸脉动
    const pulse = 0.5 + 0.5 * Math.sin(time * 1.2);
    const pulseSlow = 0.5 + 0.5 * Math.sin(time * 0.7 + 0.6);
    topStar.rays.scale.setScalar(6.1 + pulse * 0.7);
    topStar.rays.material.opacity = (0.72 + 0.14 * pulse) * treeVisible;
    topStar.core.scale.setScalar(1.0 + pulseSlow * 0.24);
    topStar.halo.scale.setScalar(4.6 + pulseSlow * 0.55);
    topStar.halo.material.opacity = (0.18 + 0.07 * pulseSlow) * treeVisible;
    topStar.haloOuter.scale.setScalar(7.1 + pulse * 0.8);
    topStar.haloOuter.material.opacity = (0.055 + 0.025 * pulse) * treeVisible;

    // 散开时不额外缩放树体
    treeRoot.scale.setScalar(1);

    // 滚轮缩放：计算相机到圣诞树中心的距离；放到接近最大时镜头靠近照片环中心
    zoomCurrent += (zoomTarget - zoomCurrent) * (1 - Math.exp(-dt * 3.2));
    const zoomIn = THREE.MathUtils.clamp((zoomCurrent - CAMERA_ZOOM_DEFAULT) / 0.45, 0, 1);
    particleMat.uniforms.uZoom.value = zoomIn;
    const targetDist =
      zoomCurrent <= CAMERA_ZOOM_DEFAULT
        ? THREE.MathUtils.lerp(CAMERA_FAR, CAMERA_DEFAULT, zoomCurrent / CAMERA_ZOOM_DEFAULT)
        : THREE.MathUtils.lerp(CAMERA_DEFAULT, CAMERA_NEAR, zoomIn);
    distCurrent += (targetDist - distCurrent) * (1 - Math.exp(-dt * 3.2));

    // 视角拖动惯性（树的自动旋转由 treeRoot 自身完成）
    if (!dragging) {
      rotY += rotVelocity * dt;
      rotVelocity *= Math.exp(-dt * 2.2);
      pitchTarget = THREE.MathUtils.clamp(pitchTarget + pitchVelocity * dt, PITCH_MIN, PITCH_MAX);
      pitchVelocity *= Math.exp(-dt * 2.2);
    }
    pitchCurrent += (pitchTarget - pitchCurrent) * (1 - Math.exp(-dt * 12));

    // 相机始终围绕圣诞树中心并注视树心（类似轨道视角，视角跟着圣诞树转）
    const centerY = 1.0;
    const elev = pitchCurrent + BASE_ELEVATION;
    const cosE = Math.cos(elev);
    const orbitR = distCurrent * cosE;
    const px = hoverEnabled && hasPointer ? pointerNdc.x : 0;
    const py = hoverEnabled && hasPointer ? pointerNdc.y : 0;
    const parallax = 1 - zoomIn;
    camera.position.set(
      Math.sin(rotY) * orbitR + px * 0.3 * parallax,
      centerY + Math.sin(elev) * distCurrent + py * 0.22 * parallax,
      Math.cos(rotY) * orbitR
    );
    camera.lookAt(0, centerY, 0);

    // 照片：初始分层挂在树上，随镜头放大沿螺旋路径扩散到均匀环绕圈；呼吸浮动并始终面向镜头
    const ringT = zoomIn * zoomIn * (3 - 2 * zoomIn);
    for (const item of photos) {
      const angle = lerp(item.startAngle, item.endAngle, ringT);
      const radius = lerp(item.startRadius, item.endRadius, ringT);
      item.group.position.x = Math.sin(angle) * radius;
      item.group.position.z = Math.cos(angle) * radius;
      item.group.position.y = item.baseY + Math.sin(time * 0.9 + item.phase) * 0.1;
      item.group.lookAt(camera.position);
      const hoverTarget = hoverEnabled && hoveredPhoto === item ? 1 : 0;
      item.hoverAmount += (hoverTarget - item.hoverAmount) * (1 - Math.exp(-dt * 12));
      const scale = 1 + item.hoverAmount * 0.2;
      item.group.scale.setScalar(scale);
      item.glowMesh.material.opacity = 0.07 + item.hoverAmount * 0.3;
    }

    starField.rotation.y += dt * 0.012;

    scene.updateMatrixWorld();

    // 射线拾取照片
    const hitItem = hoverEnabled && !dragging ? pickPhoto() : null;
    if (hitItem !== hoveredPhoto) {
      hoveredPhoto = hitItem;
      canvas.classList.toggle("pointer", Boolean(hoveredPhoto));
      if (hoveredPhoto && onPhotoHover) onPhotoHover(hoveredPhoto.meta);
    }

    // 选择性 Bloom：照片在 Bloom 通道中以黑色遮挡，避免泛光糊在照片上
    const origPhotoMats = [];
    const origFrameMats = [];
    for (const item of photos) {
      origPhotoMats.push(item.photoMesh.material);
      origFrameMats.push(item.frameMesh.material);
      item.photoMesh.material = darkOccluder;
      item.frameMesh.material = darkOccluder;
    }
    camera.layers.set(BLOOM_LAYER);
    bloomComposer.render();
    camera.layers.set(0);
    for (let k = 0; k < photos.length; k++) {
      photos[k].photoMesh.material = origPhotoMats[k];
      photos[k].frameMesh.material = origFrameMats[k];
    }
    finalComposer.render();
    requestAnimationFrame(animate);
  }

  requestAnimationFrame(animate);

  // ---------- 对外接口 ----------
  return {
    setPhotos(list) {
      buildPhotos(Array.isArray(list) ? list : []);
    },
    setHoverEnabled(enabled) {
      hoverEnabled = Boolean(enabled);
      if (!hoverEnabled) {
        hoveredPhoto = null;
        canvas.classList.remove("pointer");
      }
    },
    getGather() {
      return gatherTarget;
    },
    setGather(v) {
      gatherTarget = THREE.MathUtils.clamp(v, 0, 1);
    },
    destroy() {
      window.removeEventListener("resize", onResize);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerUp);
      canvas.removeEventListener("pointerleave", onPointerLeave);
      canvas.removeEventListener("wheel", onWheel);
      renderer.dispose();
    },
  };
}

// ============================================================
// 几何数据生成
// ============================================================
function coneRadius(t) {
  const tt = THREE.MathUtils.clamp(t, 0, 1);
  // 树冠基础半径/树高约 0.5，底部再外扩 15%
  const base = 0.12 + (TREE_BASE_R - 0.12) * Math.pow(tt, 0.9);
  const flare = TREE_BASE_R * 0.15 * Math.pow(Math.max(0, (tt - 0.85) / 0.15), 2);
  return base + flare;
}

function gauss() {
  let u = 0;
  let v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

// 每层枝盘外沿的细亮光环。用 LineSegments 逐圈断开，避免不同层的首尾被连成竖线。
function buildTierRings() {
  const stepsPerTier = 128;
  const pts = [];
  for (let tier = 0; tier < TIER_COUNT; tier++) {
    const R = tierRadius(tier) * 1.025 + 0.03;
    const yC = tierAttachY(tier) - TIER_DROOP + 0.03;
    for (let s = 0; s < stepsPerTier; s++) {
      const a0 = (s / stepsPerTier) * Math.PI * 2;
      const a1 = ((s + 1) / stepsPerTier) * Math.PI * 2;
      const y0 = yC + tierTilt(a0, R, tier);
      const y1 = yC + tierTilt(a1, R, tier);
      pts.push(
        Math.cos(a0) * R, y0, Math.sin(a0) * R,
        Math.cos(a1) * R, y1, Math.sin(a1) * R
      );
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pts), 3));
  const mat = new THREE.LineBasicMaterial({
    color: new THREE.Color(0.95, 0.72, 0.87),
    transparent: true,
    opacity: RING_OPACITY,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  return new THREE.LineSegments(geo, mat);
}

function tierAttachY(tier) {
  return TREE_TOP_Y - (tier + 0.15) * TIER_SPACING;
}

function tierRadius(tier) {
  return TREE_BASE_R * Math.pow((tier + 0.75) / TIER_COUNT, 0.9);
}

function tierTilt(a, radius, tier) {
  return Math.sin(a + tier * 0.55) * radius * TIER_TILT;
}

// 树顶星芒贴图：水平光条更长，十字长芒 + 45° 短芒 + 白热中心
function makeStarTexture() {
  const size = 512;
  const cv = document.createElement("canvas");
  cv.width = cv.height = size;
  const ctx = cv.getContext("2d");
  const cx = size / 2;
  const cy = size / 2;
  ctx.globalCompositeOperation = "lighter";

  const drawRay = (angle, len, thick, alpha) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    const grad = ctx.createLinearGradient(-len / 2, 0, len / 2, 0);
    grad.addColorStop(0, "rgba(255,190,240,0)");
    grad.addColorStop(0.32, `rgba(255,205,242,${0.22 * alpha})`);
    grad.addColorStop(0.5, `rgba(255,255,255,${alpha})`);
    grad.addColorStop(0.68, `rgba(255,205,242,${0.22 * alpha})`);
    grad.addColorStop(1, "rgba(255,190,240,0)");
    ctx.fillStyle = grad;
    const layers = [
      [1.6, 0.2],
      [1.0, 0.45],
      [0.42, 0.95],
    ];
    for (const [tw, a] of layers) {
      ctx.globalAlpha = a;
      ctx.fillRect(-len / 2, -(thick * tw) / 2, len, thick * tw);
    }
    ctx.restore();
  };

  drawRay(0, 486, 12, 1.0); // 水平长芒（更长）
  drawRay(Math.PI / 2, 360, 10, 0.95); // 垂直长芒
  drawRay(Math.PI / 4, 235, 8, 0.9); // 45° 短芒
  drawRay(-Math.PI / 4, 235, 8, 0.9);

  ctx.globalAlpha = 1;
  const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, 54);
  core.addColorStop(0, "rgba(255,255,255,1)");
  core.addColorStop(0.25, "rgba(255,232,249,0.7)");
  core.addColorStop(0.6, "rgba(255,180,235,0.18)");
  core.addColorStop(1, "rgba(255,160,230,0)");
  ctx.fillStyle = core;
  ctx.fillRect(cx - 58, cy - 58, 116, 116);

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createTopStar(glowTex) {
  const group = new THREE.Group();
  const haloOuter = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTex,
      color: 0x9b6bff,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  haloOuter.scale.set(10.5, 10.5, 1);
  haloOuter.renderOrder = 1;

  const halo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTex,
      color: 0xff7bd5,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  halo.scale.set(6.4, 6.4, 1);
  halo.renderOrder = 2;

  const rays = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: makeStarTexture(),
      color: 0xffe4f6,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  rays.scale.set(7.2, 7.2, 1);
  rays.renderOrder = 3;

  const core = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTex,
      color: 0xffffff,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  core.scale.set(1.3, 1.3, 1);
  core.renderOrder = 4;

  group.add(haloOuter, halo, rays, core);
  return { group, haloOuter, halo, rays, core };
}

function buildParticleGeometry(count) {
  const tree = new Float32Array(count * 3);
  const scatter = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const phases = new Float32Array(count);

  const color = new THREE.Color();
  let i = 0;

  const push = (x, y, z, c, size, phase) => {
    tree[i * 3] = x;
    tree[i * 3 + 1] = y;
    tree[i * 3 + 2] = z;
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
    sizes[i] = size;
    phases[i] = phase;
    i++;
  };

  // 主色板：约 46% 近白/浅粉 → 38% 玫瑰粉 → 14% 洋红 → 2% 淡紫
  const pickStarColor = (allowPurple, bright = 1) => {
    const r = Math.random();
    if (r < 0.46) {
      color.setHSL(0.94 + Math.random() * 0.04, 0.22 + Math.random() * 0.24, 0.78 + Math.random() * 0.1);
    } else if (r < 0.84) {
      color.setHSL(0.93 + Math.random() * 0.04, 0.7 + Math.random() * 0.22, 0.56 + Math.random() * 0.14);
    } else if (r < 0.98 || !allowPurple) {
      color.setHSL(0.88 + Math.random() * 0.05, 0.82 + Math.random() * 0.14, 0.5 + Math.random() * 0.12);
    } else {
      color.setHSL(0.74 + Math.random() * 0.08, 0.55 + Math.random() * 0.2, 0.58 + Math.random() * 0.12);
    }
    return color.clone().multiplyScalar(bright);
  };

  const bodyCount = Math.floor(count * 0.74);
  const rimCount = Math.floor(count * 0.08);
  const interiorCount = Math.floor(count * 0.06);
  const diskCount = Math.floor(count * 0.08);
  const restCount = count - bodyCount - rimCount - interiorCount - diskCount;
  const tipCount = Math.floor(restCount * 0.34);
  const haloCount = restCount - tipCount;

  // 1. 主体：7 层轮生枝盘（每层 12 根枝条，黄金角错开；层间只留窄暗缝）
  const boughFactors = [];
  const boughDroops = [];
  for (let tier = 0; tier < TIER_COUNT; tier++) {
    const row = [];
    const dropRow = [];
    for (let b = 0; b < BOUGHS_PER_TIER; b++) {
      row.push(1 + (Math.random() * 2 - 1) * 0.16); // 枝梢半径 ±16% 抖动
      dropRow.push(1 + (Math.random() * 2 - 1) * 0.09); // 每根枝的下垂深度略有差异
    }
    boughFactors.push(row);
    boughDroops.push(dropRow);
  }

  const tierWeights = [0.92, 0.94, 0.96, 0.99, 1.02, 1.06, 1.11];
  const weightSum = tierWeights.reduce((a, b) => a + b, 0);
  let assigned = 0;

  for (let tier = 0; tier < TIER_COUNT; tier++) {
    const n =
      tier === TIER_COUNT - 1
        ? bodyCount - assigned
        : Math.round((bodyCount * tierWeights[tier]) / weightSum);
    assigned += n;
    const attachY = tierAttachY(tier);
    const R_tier = tierRadius(tier);

    for (let k = 0; k < n; k++) {
      const bough = k % BOUGHS_PER_TIER;
      const isSkirt = Math.random() < 0.3; // 30% 沿整圈铺开，保证枝盘连续；其余沿 12 根枝成束
      // 成束的枝条集中在枝梢；铺满整圈的部分覆盖更宽的内径，形成有厚度的盘面
      const u = isSkirt
        ? 0.14 + 0.86 * Math.random()
        : 0.08 + 0.92 * Math.pow(Math.random(), 0.7);
      const yaw = tier * GOLDEN_ANGLE + (bough * Math.PI * 2) / BOUGHS_PER_TIER;
      const angleSpread = 0.065 + 0.065 * u;
      const a = isSkirt ? Math.random() * Math.PI * 2 : yaw + gauss() * angleSpread;
      const tipFactor = isSkirt
        ? 1 + gauss() * 0.035
        : boughFactors[tier][bough] * (1 + gauss() * 0.035 * u);
      const r = Math.max(0.02, R_tier * tipFactor * Math.pow(u, 0.85));
      // 从树干向外、向下垂；每一层的下沿收成一条厚云带，下垂深度带一点参差
      const droop = TIER_DROOP * (isSkirt ? 1 : boughDroops[tier][bough]);
      const y = attachY - droop * Math.pow(u, 1.15) + tierTilt(a, r, tier)
        + gauss() * 0.045 + gauss() * 0.08 * Math.pow(u, 1.4);

      const sparkle = Math.random() < 0.035;
      const size = sparkle ? 3.8 + Math.random() * 1.2 : (1.25 + Math.random() * 1.65) * (0.86 + 0.28 * u);
      const bright = sparkle
        ? 0.92 + Math.random() * 0.25
        : (isSkirt ? 0.7 : 1) * (0.3 + 0.6 * u) * (0.84 + Math.random() * 0.34);
      push(Math.cos(a) * r, y, Math.sin(a) * r, pickStarColor(false, bright), size, Math.random());
    }
  }

  // 1b. 每层枝梢外沿的厚星尘环：均匀铺满 360°，让每一层有一条清晰、毛茸茸的椭圆边缘
  let rimAssigned = 0;
  for (let tier = 0; tier < TIER_COUNT; tier++) {
    const n =
      tier === TIER_COUNT - 1
        ? rimCount - rimAssigned
        : Math.round((rimCount * tierWeights[tier]) / weightSum);
    rimAssigned += n;
    const R_tier = tierRadius(tier);
    const yRim = tierAttachY(tier) - TIER_DROOP;
    for (let k = 0; k < n; k++) {
      // 枝梢的星尘主要成簇挂在 8 根枝的末端，再掺一点均匀铺开的散粒，
      // 这样每层的边缘是毛茸茸的枝梢，而不是一个光滑的圆盘
      const bough = Math.floor(Math.random() * BOUGHS_PER_TIER);
      const isSkirt = Math.random() < 0.22;
      const yaw = tier * GOLDEN_ANGLE + (bough * Math.PI * 2) / BOUGHS_PER_TIER;
      const a = isSkirt ? Math.random() * Math.PI * 2 : yaw + gauss() * 0.125;
      const ruffle = 1 + 0.055 * Math.sin(a * 3 + tier * 1.7) + 0.03 * Math.sin(a * 7 + tier * 0.9);
      const tipFactor = isSkirt ? 1 : boughFactors[tier][bough];
      const rad = R_tier * tipFactor * (0.84 + 0.22 * Math.sqrt(Math.random())) * ruffle;
      // 大部分贴着枝梢并向上蓬起，一些碎屑自然垂到层间，让层与层之间不是硬切的分界
      const hanging = Math.random() < 0.26;
      const y = (hanging
        ? yRim - Math.abs(gauss()) * 0.24
        : yRim + gauss() * 0.09 + Math.abs(gauss()) * 0.14) +
        tierTilt(a, rad, tier) + Math.sin(a * 3 + tier * 1.7) * 0.04;
      const sparkle = Math.random() < 0.04;
      push(
        Math.cos(a) * rad,
        y,
        Math.sin(a) * rad,
        pickStarColor(false, sparkle ? 0.98 + Math.random() * 0.22 : 0.66 + Math.random() * 0.34),
        sparkle ? 4.0 + Math.random() * 1.1 : 1.3 + Math.random() * 1.4,
        Math.random()
      );
    }
  }

  // 2. 内部低亮度星尘：填充中轴区域，让各层在中心连成一棵树，同时保留外沿暗缝
  for (let k = 0; k < interiorCount; k++) {
    let t = Math.random();
    for (let tries = 0; tries < 8; tries++) {
      const ratio = coneRadius(t) / coneRadius(1);
      if (Math.random() < ratio * ratio) break;
      t = Math.random();
    }
    const R = coneRadius(t);
    const rad = 0.58 * R * Math.sqrt(Math.random());
    const ang = Math.random() * Math.PI * 2;
    const y = TREE_TOP_Y - t * TREE_HEIGHT + (Math.random() - 0.5) * 0.3;
    push(
      Math.cos(ang) * rad,
      y,
      Math.sin(ang) * rad,
      pickStarColor(false, 0.22 + Math.random() * 0.18),
      1.0 + Math.random() * 1.0,
      Math.random()
    );
  }

  // 3. 底部厚的星尘盘（15%）：密集粒子由中心白粉渐变到外缘洋红 + 5 圈同心细光环
  const diskRingCount = Math.floor(diskCount * 0.28);
  const diskFillCount = diskCount - diskRingCount;
  for (let k = 0; k < diskFillCount; k++) {
    const rr = Math.sqrt(Math.random()) * DISK_R;
    const ang = Math.random() * Math.PI * 2;
    const f = rr / DISK_R;
    const rv = Math.random();
    if (f < 0.36 + rv * 0.14) {
      color.setHSL(0.93 + Math.random() * 0.04, 0.16 + Math.random() * 0.26, 0.84 + Math.random() * 0.12);
    } else if (f < 0.74) {
      color.setHSL(0.91 + Math.random() * 0.05, 0.55 + Math.random() * 0.25, 0.68 + Math.random() * 0.14);
    } else if (Math.random() < 0.72) {
      color.setHSL(0.87 + Math.random() * 0.05, 0.78 + Math.random() * 0.15, 0.56 + Math.random() * 0.12);
    } else {
      color.setHSL(0.76 + Math.random() * 0.07, 0.55 + Math.random() * 0.2, 0.56 + Math.random() * 0.12);
    }
    const c = color.clone().multiplyScalar(0.42 + Math.random() * 0.24);
    const sparkle = Math.random() < 0.03;
    push(
      Math.cos(ang) * rr,
      GROUND_Y + 0.05 + gauss() * 0.14 * (1 - f * 0.4),
      Math.sin(ang) * rr,
      c,
      sparkle ? 3.8 + Math.random() * 1.4 : 1.0 + Math.random() * 1.5,
      Math.random()
    );
  }
  const ringFracs = [0.36, 0.53, 0.7, 0.86, 1.0];
  for (let k = 0; k < diskRingCount; k++) {
    const ringIdx = k % ringFracs.length;
    const R = ringFracs[ringIdx] * DISK_R;
    const ang = Math.random() * Math.PI * 2;
    const rad = R + gauss() * 0.045;
    if (ringIdx <= 1) {
      color.setHSL(0.93 + Math.random() * 0.03, 0.25 + Math.random() * 0.25, 0.84 + Math.random() * 0.1);
    } else if (ringIdx <= 3) {
      color.setHSL(0.9 + Math.random() * 0.05, 0.62 + Math.random() * 0.2, 0.68 + Math.random() * 0.12);
    } else {
      color.setHSL(0.87 + Math.random() * 0.05, 0.82 + Math.random() * 0.12, 0.58 + Math.random() * 0.1);
    }
    const c = color.clone().multiplyScalar(0.62 + Math.random() * 0.25);
    const sparkle = Math.random() < 0.08;
    push(
      Math.cos(ang) * rad,
      GROUND_Y + 0.06 + gauss() * 0.035,
      Math.sin(ang) * rad,
      c,
      sparkle ? 3.6 + Math.random() * 1.2 : 1.2 + Math.random() * 1.4,
      Math.random()
    );
  }

  // 4. 星芒与树尖之间的一根细星尘柱（不要做成白色光柱）
  const starY = STAR_Y - 0.05;
  const tipBottom = TREE_TOP_Y - 0.15;
  for (let k = 0; k < tipCount; k++) {
    const u = Math.pow(Math.random(), 0.8); // 0 靠星，1 靠树尖
    const y = starY - u * (starY - tipBottom);
    const spread = 0.035 + u * u * 0.3;
    const rad = Math.abs(gauss()) * spread * 0.56;
    const ang = Math.random() * Math.PI * 2;
    push(
      Math.cos(ang) * rad,
      y + gauss() * 0.03,
      Math.sin(ang) * rad,
      pickStarColor(false, 0.42 + Math.random() * 0.3),
      0.95 + Math.random() * 1.25,
      Math.random()
    );
  }

  // 5. 外层薄雾（只在各层枝梢外围，不填层间暗缝）
  for (let k = 0; k < haloCount; k++) {
    const tier = Math.floor(Math.random() * TIER_COUNT);
    const R_tier = tierRadius(tier);
    const a = Math.random() * Math.PI * 2;
    const R = R_tier * (1.09 + Math.abs(gauss()) * 0.18);
    const y = tierAttachY(tier) - TIER_DROOP * (0.68 + Math.random() * 0.32) + gauss() * 0.14;
    push(
      Math.cos(a) * R,
      y,
      Math.sin(a) * R,
      pickStarColor(true, 0.08 + Math.random() * 0.1),
      0.95 + Math.random() * 1.1,
      Math.random()
    );
  }

  // 散开位置
  for (let j = 0; j < count; j++) fillScatter(scatter, j);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(tree.slice(), 3));
  geo.setAttribute("aTree", new THREE.BufferAttribute(tree, 3));
  geo.setAttribute("aScatter", new THREE.BufferAttribute(scatter, 3));
  geo.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
  geo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));
  return geo;
}

function fillScatter(arr, i) {
  // 弥散星云：每个粒子朝四面八方等概率扩散，铺满画面；球心在旋转轴上旋转不变
  const u1 = halton(i + 1, 2);
  const u2 = halton(i + 1, 3);
  const u3 = halton(i + 1, 5);
  const r = 7.5 + u1 * 9;
  const theta = u2 * Math.PI * 2;
  const cosPhi = 2 * u3 - 1;
  const sinPhi = Math.sqrt(1 - cosPhi * cosPhi);
  arr[i * 3] = r * sinPhi * Math.cos(theta);
  arr[i * 3 + 1] = 1.0 + r * cosPhi;
  arr[i * 3 + 2] = r * sinPhi * Math.sin(theta);
}

function halton(index, base) {
  let f = 1;
  let result = 0;
  let n = index;
  while (n > 0) {
    f /= base;
    result += f * (n % base);
    n = Math.floor(n / base);
  }
  return result;
}

function makeGlowTexture() {
  const size = 256;
  const cv = document.createElement("canvas");
  cv.width = cv.height = size;
  const ctx = cv.getContext("2d");
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, "rgba(255,255,255,0.9)");
  g.addColorStop(0.28, "rgba(255,255,255,0.42)");
  g.addColorStop(0.62, "rgba(255,255,255,0.12)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

// 参考各层环绕的摆放方式：按树高分成若干层，越往下层每层照片越多，
// 层内照片均匀分布在圆周上；放大后收敛为均匀的 360° 环绕圈
function planTreeLayout(count) {
  const tierCount = count <= 2 ? 1 : count <= 5 ? 2 : count <= 8 ? 3 : 4;
  const counts = new Array(tierCount).fill(Math.floor(count / tierCount));
  let rem = count % tierCount;
  for (let j = tierCount - 1; j >= 0 && rem > 0; j--, rem--) counts[j]++;

  const offsets = [0.32, -0.18, 0.55, -0.4, 0.15];
  const topFrac = 0.86;
  const bottomFrac = 0.18;
  const result = [];
  let idx = 0;
  for (let j = 0; j < tierCount; j++) {
    const frac = tierCount === 1 ? 0.5 : lerp(topFrac, bottomFrac, j / (tierCount - 1));
    const y = TREE_BASE_Y + frac * TREE_HEIGHT;
    const n = counts[j];
    for (let k = 0; k < n; k++, idx++) {
      result.push({
        startAngle: offsets[j % offsets.length] + (k / n) * Math.PI * 2,
        endAngle: (idx / count) * Math.PI * 2 + Math.PI / count + 0.18,
        y,
      });
    }
  }
  return result;
}
