# 🎄 A Christmas Wish · 粒子圣诞树

**用鼠标滚轮与一树星光，把照片和祝福挂上圣诞树。**

纯原生 JavaScript + Three.js 实现的粒子圣诞树页面：28000 粒子组成会呼吸发光的圣诞树，支持照片上树、点击照片写祝福、背景音乐与悬停/点击音效，并可通过 GitHub Pages 生成链接分享给好友（桌面端浏览器使用）。

## ✨ 功能

- 🌲 **28000 粒子圣诞树**：GPU 着色器实时插值，螺旋光带 + 树顶心形灯 + 底部环形光晕，开场由散落的星光聚成树。
- 🖱️ **鼠标交互**：
  - **滚轮向前（向上）** → 整体放大，粒子扩散成星云
  - **滚轮向后（向下）** → 整体缩小，粒子聚合为圣诞树
  - **按住左键拖动** → 旋转圣诞树（松手有惯性）
  - **悬停照片** → 照片放大高亮 + 悬停音效（仅电脑鼠标）
  - **点击照片** → 弹出大图与祝福语输入框
- 🖼️ **照片上树 / 相册**：
  - 随页面发布的照片放在 `photos/` 目录并在 `photos/manifest.json` 登记，所有访客可见；
  - 右上角「设置」可临时上传照片预览（保存在本机浏览器，可删除）。
- 💌 **照片祝福语**：好友点开照片后可填写自己的祝福，保存在其本机浏览器（localStorage），不会同步给其他人。
- 🎵 **音乐与音效**：
  - 底部滑条分别调节「音乐音量」和「悬停/点击音效音量」；
  - 背景音乐支持设置面板临时上传预览，或把音频文件放入 `music/` 并登记到 `music/manifest.json` 随页面发布；
  - 悬停/点击音效由 Web Audio 实时合成，无需额外音频文件，可在设置中开关。
- ⚙️ **设置面板**：添加临时照片、切换/临时上传背景音乐、开关音效、恢复默认设置。
- 🔒 **零依赖、完全离线**：Three.js 已本地化在 `vendor/three/`，不依赖 CDN，无需 `npm install`。
- 🖥️ **桌面端浏览器**：适配 Chrome / Edge 等现代浏览器；不支持移动端触屏操作。

## 🚀 本地运行

环境要求：Node.js 16+，支持 WebGL 的现代浏览器。

```bash
cd 项目目录
node server.js
# 或：npm start
```

浏览器打开 <http://127.0.0.1:5173>。

Windows 也可以直接双击 `start.bat`。

> 不要直接双击 `index.html` 打开——ES Module 需要通过 `http://` 访问。

> 浏览器禁止自动播放音频：进入页面后**点击任意位置**，背景音乐才会开始播放。

## 🖼️ 添加随页面发布的照片

1. 把图片放进 `photos/` 目录（建议 6–12 张，单张不超过 2 MB）；
2. 编辑 `photos/manifest.json`：

```json
[
  {
    "id": "p1",
    "src": "photos/photo-1.jpg",
    "title": "初雪"
  }
]
```

- `id`：唯一标识，用于保存对应祝福语，不要重复；
- `src`：相对于项目根目录的图片路径；
- `title`：照片标题，显示在照片弹窗中。

## 🎵 添加背景音乐

1. 把音频文件（mp3 / wav / ogg / m4a）放进 `music/` 目录（建议小于 5 MB）；
2. 编辑 `music/manifest.json`：

```json
[
  {
    "id": "m1",
    "src": "music/christmas-loop.wav",
    "title": "Christmas Bells"
  }
]
```

## 🌐 发布到 GitHub Pages（分享链接）

1. 将项目提交并推送到 GitHub 仓库 `main` 分支；
2. 打开仓库 **Settings → Pages**；
3. **Source** 选择 `Deploy from a branch`，**Branch** 选择 `main` / `(root)`，点击 Save；
4. 等待 1–2 分钟，访问 `https://<用户名>.github.io/<仓库名>/` 即可（本仓库为 `https://elias78610.github.io/-/`）；
5. 把这个链接发到微信，好友用电脑浏览器打开即可使用。

> 想让好友看到照片和听到音乐，请把文件放进 `photos/`、`music/` 并登记到清单后提交推送。设置面板里的临时上传只保存在当前浏览器，不会同步给好友。

## 📁 目录结构

```
index.html            页面结构与 UI
styles.css            样式与动效
main.js               Three.js 场景、粒子着色器、照片对象与鼠标交互
app.js                页面逻辑：照片/音乐/设置/弹窗/音量控制
audio.js              背景音乐 + Web Audio 合成音效
store.js              设置与祝福语的本地存储
server.js             零依赖本地静态服务器
start.bat             Windows 一键启动脚本
favicon.svg           页面图标
vendor/three/         Three.js r160 本地依赖
photos/               随页面发布的照片 + manifest.json
music/                背景音乐 + manifest.json
```
