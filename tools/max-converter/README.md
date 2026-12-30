# 3SI MAX Converter

独立的本机转换程序，适用于 Windows x64。桌面端在“项目 → 导入 MAX”或拖入单个 .max 后提供安装和转换入口。也可以在“MCP 工具 → MAX 模型转换”安装。安装需联网，转换只使用本机，无需登录三维软件或开启 MCP。先解压模型及贴图，尽量保留原目录结构。

## 使用方法

从仓库根目录执行以下 PowerShell 命令。首次安装会从上游下载约 385 MB 的依赖，验证 SHA-256 后解压到 runtime。也可以给安装脚本传入 -Archives 和存有脚本所列三个原始文件的目录。运行时与安装包均不随源码分发。

```powershell
./tools/max-converter/install.ps1
& ./tools/max-converter/runtime/blender-4.5.18-windows-x64/blender.exe -b --factory-startup --disable-autoexec --offline-mode -t 4 --python-exit-code 13 --python ./tools/max-converter/convert.py -- ./input/example.max ./output/scene.glb ./input/maps
```

输入和输出目录必须已存在，输出请使用空目录。最后一个贴图目录可省略。程序输出 GLB 和同名 JSON 报告，拒绝覆盖已有 GLB。桌面端在独立工作线程压缩和验证模型，用户确认后将 GLB 保存到新的本地项目。取消时不改动 MAX。组件没有常驻服务、启动项或 MCP 连接。

## 转换范围

- 读取普通场景和部分 Zstandard 压缩场景。对重复顶点形成的多边形按文件中保存的对角线重新三角化，同时复制材质索引、平滑组和每个角的 UV。
- 只在模型目录和用户选择的贴图目录中搜索，包含子目录。优先按文件名匹配，扩展名变化时尝试同名图片。重名文件和相对路径变化仍可能产生歧义。独立目录有助于避免错配。
- 预览图最长边限制为 1024 像素。尽可能保留基础色、UV、可用贴图和相机。材质网络按 glTF 能力简化。缺失的原图需用户提供，不能从引用路径还原。
- 不导出动画和灯光。部分布尔运算只保留基础物体，开孔和代理、第三方修改器、程序贴图及专用相机需人工核对。报告中的物体、网格节点、材质、贴图引用和内嵌图片各有独立口径，不能据此计算完整率。
- 本机批处理禁用自动脚本和在线模式。仍应仅处理可信文件。桌面端单次任务限时 20 分钟，优化后上限为 480 MiB。

## 著作权及来源

© 2026 3SI Studio。本目录中的转换逻辑、兼容代码和安装脚本采用 [GNU GPL 第 3 版或更新版本](./COPYING)，SPDX 标识为 GPL-3.0-or-later。3SI 客户端通过命令行调用该程序，用 GLB 与 JSON 交换数据。客户端的 MIT 声明不覆盖本程序和第三方依赖。

- [MaxDrop 1.4.0](https://github.com/jsiovn/maxdrop/tree/v1.4.0) 采用 GPL-3.0-or-later，源自 io_scene_max。按该版清单保留署名 © 2023–2024 Sebastian Schrand、2017–2022 Jens M. Plonka、2005–2018 Philippe Lagadec、2026 jsiovn。本程序在运行时增加了解压、几何修复、材质和路径处理，未改动其发布包。
- [Blender 4.5.18](https://www.blender.org/about/license/) 由 Blender Foundation 和贡献者提供，遵循 GNU GPL，其附带组件按各自条款使用。[Blender 源码](https://projects.blender.org/blender/blender)
- [python-zstandard 0.25.0](https://github.com/indygreg/python-zstandard/tree/0.25.0) © 2016 Gregory Szorc，BSD-3-Clause。底层 [Zstandard](https://github.com/facebook/zstd) 及原生依赖按随附声明使用。

若改变交付方式并分发依赖或二进制文件，应逐项复核对应版本的许可、署名、源码提供要求和附带声明。
