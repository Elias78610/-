// ============================================================
// main.js — Three.js 粒子圣诞树场景、照片对象与鼠标交互
// ============================================================

import * as THREE from "./vendor/three/three.module.js";

const PARTICLE_COUNT = 28000;
const TREE_HEIGHT = 10.5;
const TREE_BASE_Y = -4.3;
const TREE_BASE_R = 4.5;
const HEART_Y = TREE_BASE_Y + TREE_HEIGHT + 1.15;

const photoVertexShader = /* glsl */ `
  uniform float uTime;
  uniform float uGather;
  uniform float uPixelRatio;
  attribute vec3 aTree;
  attribute vec3 aScatter;
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aPhase;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    // 每颗粒子汇聚进度略有先后，形成流动感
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

    // 成树后的呼吸与漂浮
    pos.y += sin(uTime * 0.7 + aPhase * 6.2831) * 0.04 * g;
    pos.x += sin(uTime * 0.5 + aPhase * 12.0) * 0.025 * g;
    pos.z += cos(uTime * 0.45 + aPhase * 9.0) * 0.025 * g;

    vec4 mv = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mv;

    float twinkle = 0.72 + 0.28 * sin(uTime * 2.4 + aPhase * 41.0);
    float sizeMix = mix(1.85, 1.0, g);
    gl_PointSize = aSize * uPixelRatio * (21.0 / max(1.0, -mv.z)) * sizeMix * (0.8 + 0.3 * twinkle);
    gl_PointSize = min(gl_PointSize, 12.0 * uPixelRatio);

    vColor = aColor;
    vAlpha = mix(0.42, 1.0, g) * (0.55 + 0.45 * twinkle);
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
    a = pow(a, 1.9);
    vec3 col = vColor * (0.85 + 0.55 * smoothstep(0.26, 0.0, d));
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

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 200);
  camera.position.set(0, 1.5, 24.45);
  camera.lookAt(0, 1.0, 0);

  // ---------- 星空背景 ----------
  const starGeo = new THREE.BufferGeometry();
  const starCount = 1100;
  const starPos = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const r = 38 + Math.random() * 38;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    starPos[i * 3 + 1] = r * Math.cos(phi) * 0.7;
    starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta) - 10;
  }
  starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
  const starMat = new THREE.PointsMaterial({
    color: 0xcfe2ff,
    size: 1.5,
    sizeAttenuation: false,
    transparent: true,
    opacity: 0.7,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const starField = new THREE.Points(starGeo, starMat);
  scene.add(starField);

  // ---------- 圣诞树粒子 ----------
  const treeRoot = new THREE.Group();
  scene.add(treeRoot);

  const particleGeo = buildParticleGeometry(PARTICLE_COUNT);
  const particleMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uGather: { value: 0 },
      uPixelRatio: { value: renderer.getPixelRatio() },
    },
    vertexShader: photoVertexShader,
    fragmentShader: photoFragmentShader,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const particles = new THREE.Points(particleGeo, particleMat);
  particles.frustumCulled = false;
  treeRoot.add(particles);

  // ---------- 树顶心形光晕 ----------
  const glowTexture = makeGlowTexture();
  const heartGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTexture,
      color: 0xff86ad,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  heartGlow.position.set(0, HEART_Y, 0);
  heartGlow.scale.set(6.2, 6.2, 1);
  treeRoot.add(heartGlow);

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

    list.forEach((meta, i) => {
      const group = new THREE.Group();

      // 环绕树的初始角度：让正面几张朝向镜头
      const angle = (i / count) * Math.PI * 2 + Math.PI / count + 0.18;
      const yBase = count === 1 ? 1.4 : lerp(3.4, -0.6, i / (count - 1));
      // 初始挂在树体表面，随放大沿径向向外扩散到环绕半径
      const treeT = THREE.MathUtils.clamp((yBase - TREE_BASE_Y) / TREE_HEIGHT, 0, 1);
      const treeRadius = TREE_BASE_R * Math.pow(1 - treeT, 0.9) + 0.1;
      const dirX = Math.sin(angle);
      const dirZ = Math.cos(angle);
      const startRadius = treeRadius + 0.95;
      const endRadius = ringRadius;
      group.position.set(dirX * startRadius, yBase, dirZ * startRadius);
      group.rotation.y = angle;

      const glowMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(1, 1),
        new THREE.MeshBasicMaterial({
          map: glowTexture,
          color: 0xffcf8a,
          transparent: true,
          opacity: 0.38,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      glowMesh.position.z = -0.06;
      group.add(glowMesh);

      const frameMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(1, 1),
        new THREE.MeshBasicMaterial({ color: 0xffe9c4 })
      );
      frameMesh.position.z = -0.02;
      group.add(frameMesh);

      const photoMat = new THREE.MeshBasicMaterial({ color: 0xd8d2c4 });
      const photoMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), photoMat);
      photoMesh.position.z = 0.01;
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
        dirX,
        dirZ,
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
          photoMat.color.set(0xffffff);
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
  let zoomTarget = 0.55;
  let zoomCurrent = 0.55;
  let distCurrent = 24.45;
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
    heartGlow.material.opacity = 0.5 * Math.max(0, gatherCurrent);

    // 散开时不额外缩放树体，保证星云呈现规整的圆形
    treeRoot.scale.setScalar(1);

    // 滚轮缩放：计算相机到圣诞树中心的距离；放到接近最大时镜头靠近照片环中心
    zoomCurrent += (zoomTarget - zoomCurrent) * (1 - Math.exp(-dt * 3.2));
    const zoomIn = THREE.MathUtils.clamp((zoomCurrent - 0.55) / 0.45, 0, 1);
    const targetDist =
      zoomCurrent <= 0.55
        ? THREE.MathUtils.lerp(30.5, 24.45, zoomCurrent / 0.55)
        : THREE.MathUtils.lerp(24.45, 4.5, zoomIn);
    distCurrent += (targetDist - distCurrent) * (1 - Math.exp(-dt * 3.2));

    // 视角绕圣诞树旋转：自动缓慢环绕 + 拖动惯性
    if (!dragging) {
      rotY += (rotVelocity - 0.1) * dt;
      rotVelocity *= Math.exp(-dt * 2.2);
      pitchTarget = THREE.MathUtils.clamp(pitchTarget + pitchVelocity * dt, PITCH_MIN, PITCH_MAX);
      pitchVelocity *= Math.exp(-dt * 2.2);
    }
    pitchCurrent += (pitchTarget - pitchCurrent) * (1 - Math.exp(-dt * 12));

    // 相机始终围绕圣诞树中心并注视树心（类似轨道视角，视角跟着圣诞树转）
    const centerY = 1.0;
    const elev = pitchCurrent + 0.02;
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

    // 照片：初始挂在树上，随镜头放大沿径向扩散到环绕圈；呼吸浮动并始终面向镜头
    const ringT = zoomIn * zoomIn * (3 - 2 * zoomIn);
    for (const item of photos) {
      const radius = lerp(item.startRadius, item.endRadius, ringT);
      item.group.position.x = item.dirX * radius;
      item.group.position.z = item.dirZ * radius;
      item.group.position.y = item.baseY + Math.sin(time * 0.9 + item.phase) * 0.1;
      item.group.lookAt(camera.position);
      const hoverTarget = hoverEnabled && hoveredPhoto === item ? 1 : 0;
      item.hoverAmount += (hoverTarget - item.hoverAmount) * (1 - Math.exp(-dt * 12));
      const scale = 1 + item.hoverAmount * 0.2;
      item.group.scale.setScalar(scale);
      item.glowMesh.material.opacity = 0.38 + item.hoverAmount * 0.5;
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

    renderer.render(scene, camera);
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
function buildParticleGeometry(count) {
  const tree = new Float32Array(count * 3);
  const scatter = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const phases = new Float32Array(count);

  const heartCount = Math.floor(count * 0.045);
  const ringCount = Math.floor(count * 0.03);
  const treeCount = count - heartCount - ringCount;

  const color = new THREE.Color();
  let i = 0;

  // 1. 树体粒子：螺旋光带 + 内部填充
  for (let k = 0; k < treeCount; k++, i++) {
    const t = Math.random();
    const y = TREE_BASE_Y + t * TREE_HEIGHT;
    const rMax = TREE_BASE_R * Math.pow(1 - t, 0.9) + 0.1;

    let angle;
    let radius;
    if (Math.random() < 0.78) {
      // 螺旋光带：3 条主螺旋
      const arm = Math.floor(Math.random() * 3) * ((Math.PI * 2) / 3);
      angle = t * Math.PI * 2 * 5.2 + arm + (Math.random() - 0.5) * 0.34;
      radius = rMax * (0.88 + Math.random() * 0.12);
    } else {
      // 内部散点填充
      angle = Math.random() * Math.PI * 2;
      radius = rMax * (0.28 + Math.random() * 0.62);
    }

    tree[i * 3] = Math.cos(angle) * radius;
    tree[i * 3 + 1] = y + (Math.random() - 0.5) * 0.1;
    tree[i * 3 + 2] = Math.sin(angle) * radius;

    // 配色：翠绿为主，点缀金、红装饰灯
    const roll = Math.random();
    let size = 1.35 + Math.random() * 1.35;
    if (roll < 0.085) {
      color.setHSL(0.11 + Math.random() * 0.03, 0.9, 0.62 + Math.random() * 0.14);
      size *= 1.6;
    } else if (roll < 0.125) {
      color.setHSL(0.98 + Math.random() * 0.05, 0.88, 0.6 + Math.random() * 0.1);
      size *= 1.5;
    } else {
      const hue = 0.39 + Math.random() * 0.09;
      const light = 0.48 + Math.random() * 0.22 + t * 0.05;
      color.setHSL(hue, 0.66 + Math.random() * 0.3, Math.min(0.76, light));
    }
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
    sizes[i] = size;
    phases[i] = Math.random();

    fillScatter(scatter, i);
  }

  // 2. 树顶心形
  for (let k = 0; k < heartCount; k++, i++) {
    const theta = Math.random() * Math.PI * 2;
    const hx = 16 * Math.pow(Math.sin(theta), 3);
    const hy =
      13 * Math.cos(theta) -
      5 * Math.cos(2 * theta) -
      2 * Math.cos(3 * theta) -
      Math.cos(4 * theta);
    const fill = 0.7 + 0.3 * Math.sqrt(Math.random());
    const scale = 0.088 * fill;
    tree[i * 3] = hx * scale;
    tree[i * 3 + 1] = HEART_Y + hy * scale;
    tree[i * 3 + 2] = (Math.random() - 0.5) * 0.16;

    if (Math.random() < 0.3) {
      color.setHSL(0.12, 0.85, 0.68);
    } else {
      color.setHSL(0.96 + Math.random() * 0.05, 0.85, 0.6 + Math.random() * 0.15);
    }
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
    sizes[i] = 2.0 + Math.random() * 1.6;
    phases[i] = Math.random();

    fillScatter(scatter, i);
  }

  // 3. 树底环形光晕
  for (let k = 0; k < ringCount; k++, i++) {
    const angle = Math.random() * Math.PI * 2;
    const radius = 5.0 + Math.random() * 1.6;
    tree[i * 3] = Math.cos(angle) * radius;
    tree[i * 3 + 1] = TREE_BASE_Y - 0.15 + Math.sin(angle * 3) * 0.12 + (Math.random() - 0.5) * 0.2;
    tree[i * 3 + 2] = Math.sin(angle) * radius;

    color.setHSL(0.57 + Math.random() * 0.06, 0.62, 0.56);
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
    sizes[i] = 1.1 + Math.random() * 1.0;
    phases[i] = Math.random();

    fillScatter(scatter, i);
  }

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
  // 与第一版一致的弥散星云：每个粒子朝四面八方等概率扩散出去，
  // 半径分布在较宽的区间内，最终铺满整个画面而不是收成一个球/圆
  const u1 = halton(i + 1, 2);
  const u2 = halton(i + 1, 3);
  const u3 = halton(i + 1, 5);
  const r = 7.5 + u1 * 9; // 7.5 ~ 16.5
  const theta = u2 * Math.PI * 2;
  const cosPhi = 2 * u3 - 1; // 各方向等概率
  const sinPhi = Math.sqrt(1 - cosPhi * cosPhi);
  arr[i * 3] = r * sinPhi * Math.cos(theta);
  arr[i * 3 + 1] = 1.0 + r * cosPhi;
  arr[i * 3 + 2] = -1.5 + r * sinPhi * Math.sin(theta);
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
