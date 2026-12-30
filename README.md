# 3SI Studio

面向室内与建筑设计师的 **实时 3D 联动 × AI 渲染工作台**（Windows Electron + React + Three.js）。

An open-source **Real-time 3D Viewport × AI Rendering Studio** for interior & architectural designers.

- **客户端协议 / Client license**：[MIT](./LICENSE) © 2026 3SI Studio。独立 [MAX 转换组件](./tools/max-converter/README.md)采用 GPL-3.0-or-later。
- **在线官网 / 免配置官方云服务**：[https://3sicloud.yiandesign.cc](https://3sicloud.yiandesign.cc)

---

## 核心特性

- **实时 3D 视口 & DCC 插件联动**：内置 SketchUp / Blender / 3ds Max 桥接插件（位于 `plugins/`），支持一键同步模型与相机视角。
- **画面空间标点 & 局部材质绑定**：直接在实时 3D 视口落点编号，配合参考图与局部材质说明，精准控制硬装与软装出图。
- **完整开放的 AI 渲染提示词引擎**：`server/three-prompt-config.mjs` 与 `server/three-render.mjs` 全量开源，可自由定制提示词与渲染管线。
- **内置 3SI Agent & 技能工作流**：支持接入本地 AI CLI（Codex / Claude / CodeBuddy / Antigravity）或自定义 OpenAI 兼容接口，驱动实时画面自动标点与提示词编写。
- **双模式模型接入（自带 Key / 官方云端自由切换）**：
  - **自带 API Key（免费直连）**：在软件「设置 → 图像服务 / Agent」中填入你自己的 Google Gemini、OpenAI 或任意 OpenAI 兼容中转 API Key，无需注册任何账号即可完整使用。
  - **3SI Cloud（可选免配置云端）**：不想折腾海外 API 与网络代理？可在软件内一键登录 [3SI Cloud](https://3sicloud.yiandesign.cc)，按次使用云端聚合模型。

---

## 目录结构

```text
3si-studio/
├── apps/desktop/          # Electron 主进程、本地后端、DCC 桥接、Agent 调度
├── three-app/             # React + TypeScript + Three.js 工作台前端
├── server/                # 客户端渲染引擎、提示词配置、GLB 优化与本地项目库
│   ├── three-prompt-config.mjs   # 开源渲染提示词体系
│   ├── three-render.mjs          # 渲染请求与出图引擎
│   ├── canvas-image-generation.js
│   ├── glb-optimizer.mjs
│   └── project-store.js          # 本地项目与资源存储（SQLite）
├── public/                # 嵌入式画布（Canvas）界面资源
├── plugins/               # SketchUp / 3ds Max / Blender 实时联动插件
└── native/skp/            # 原生 .skp 导入器 C++ 源码
```

> 注：`3SI Cloud` 的云端计费与后台管理系统未包含在本客户端开源仓库中；客户端所有核心功能均可通过自带 API Key 独立运行。

---

## 快速开始（从源码运行）

### 环境要求
- Windows 10 / 11 (x64)
- Node.js **22+**（使用了内置 `node:sqlite`）

### 安装依赖并启动开发环境

```bash
# 1. 安装根目录依赖
npm install

# 2. 安装前端工作台依赖
npm run 3d:install

# 3. 编译前端并启动 Electron 桌面端
npm run desktop:dev
```

### 打包 Windows 安装包（NSIS .exe）

```bash
npm run desktop:build
```

打包产物将输出到 `outputs/desktop/`。

---

## 说明

- **SketchUp 原生导入**：`native/skp/importer.cpp` 需要 SketchUp C++ SDK 编译，SDK 由 Trimble 提供、不能随本仓库分发。不编译它时，可以通过 `plugins/sketchup` 插件把模型发送到 3SI，或直接导入 `.glb`。
- **3SI Cloud 地址**：默认连接官方云服务 `https://3sicloud.yiandesign.cc`，用于 3SI Cloud 登录、公社内容、检查更新和用户反馈。可用环境变量 `THREE_SI_TRIAL_CLOUD_ORIGIN` 指向其他地址；只用自带 API Key 时不需要登录。
- **第三方资源**：内置的深度估计、抠图模型与 Draco 解码器的授权见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)。

---

## 开源协议

3SI Studio 客户端采用 [MIT License](./LICENSE)。独立 MAX 转换程序采用 [GPL-3.0-or-later](./tools/max-converter/COPYING)。第三方依赖与外部工具见[授权说明](./THIRD_PARTY_NOTICES.md)。
