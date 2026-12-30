# Third-Party Notices

本仓库随附以下第三方资源，它们遵循各自的授权协议，不受本项目 MIT 协议约束。

| 文件 | 来源 | 协议 |
| --- | --- | --- |
| `three-app/public/models/depth-anything-v2-small.onnx` | Depth Anything V2 Small（https://github.com/DepthAnything/Depth-Anything-V2） | Apache-2.0 |
| `three-app/public/models/u2netp.onnx` | U²-Net（https://github.com/xuebinqin/U-2-Net），ONNX 版本来自 rembg | Apache-2.0 |
| `three-app/public/draco/gltf/*` | Draco（https://github.com/google/draco） | Apache-2.0 |

Apache-2.0 全文：https://www.apache.org/licenses/LICENSE-2.0

npm 依赖的授权见各依赖包自带的 LICENSE 文件。

## MAX 模型转换和外部建模工具

3SI MAX Converter © 2026 3SI Studio，作为独立程序采用 GPL-3.0-or-later。源码目录 tools/max-converter 包含 GPL 全文及组件说明。程序按需使用 [MaxDrop 1.4.0](https://github.com/jsiovn/maxdrop/tree/v1.4.0)（GPL-3.0-or-later）、[Blender](https://www.blender.org/about/license/)（GNU GPL）和 [python-zstandard](https://github.com/indygreg/python-zstandard)（BSD-3-Clause）。这些依赖由用户从原发布方获取，保留各自授权。

[Max Ultra MCP 1.7.1](https://github.com/maxpkg-dev/max-ultra-mcp/tree/v1.7.1) 由 3DGROUND 提供。[发布包](https://github.com/maxpkg-dev/max-ultra-mcp/releases/tag/v1.7.1)中的 manifest.ini 标为 Free，[核心包声明](https://github.com/maxpkg-dev/max-ultra-mcp/blob/v1.7.1/core/package.json)标为 UNLICENSED。未找到授予该版本整体开源再分发权的许可。3SI 仅提供与用户独立安装的程序连接的接口及原项目链接。3SI 的 MIT 和转换组件的 GPL 声明均不涵盖 Max Ultra MCP。
