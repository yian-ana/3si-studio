(function () {
  "use strict";

  const STORAGE_KEY = "3si_locale";

  function detectLocale() {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved === "zh" || saved === "en") return saved;
    } catch {}
    const nav = String((navigator && (navigator.language || (navigator.languages && navigator.languages[0]))) || "").toLowerCase();
    return nav.startsWith("zh") ? "zh" : "en";
  }

  let currentLocale = detectLocale();

  const EXACT_EN = {
    // Document & Top Header
    "我的无限画布": "Infinite Canvas",
    "未命名项目": "Untitled Project",
    "本地已保存": "Saved locally",
    "本地保存": "Saved locally",
    "本地保存失败": "Local save failed",
    "保存中": "Saving…",
    "保存失败": "Save failed",
    "已保存": "Saved",
    "服务设置": "Services",
    "返回": "Back",
    "返回 3D 视口": "Back to 3D Viewport",
    "切换主题": "Toggle Theme",
    "项目管理": "Project Manager",
    "管理你的 AI Canvas 工作流项目。": "Manage your AI Canvas workflow projects.",
    "后台": "Admin",
    "退出": "Sign Out",
    "导入 JSON": "Import JSON",
    "新建项目": "New Project",

    // Left Floating Toolbar & Node Menu
    "工具栏": "Toolbar",
    "AI 工作流无限画布": "AI Workflow Infinite Canvas",
    "添加节点": "Add Node",
    "工作流模板": "Workflow Templates",
    "文本节点": "Text Node",
    "图片节点": "Image Node",
    "图片对比": "Image Compare",
    "文生图": "Text-to-Image",
    "文生图配置": "Text-to-Image",
    "图生图配置": "Image-to-Image",
    "请选择模型": "Select a model",
    "复制图片": "Copy image",
    "适应窗口": "Fit to window",
    "请先选择生图模型": "Select an image model first",
    "请先选择文本模型": "Select a text model first",
    "请先选择视频模型": "Select a video model first",
    "请连接参考图": "Connect an image",
    "请先连接参考图": "Connect a reference image first",
    "请先加载参考图": "Load the reference image first",
    "视频时长": "Video duration",
    "视频生成": "Video Generation",
    "视频生成配置": "Video Generation",
    "图生视频配置": "Img2Video Config",
    "视频节点": "Video Node",
    "LLM 文本生成": "LLM Text Gen",
    "撤销": "Undo",
    "重做": "Redo",
    "公社": "Community",
    "资源库": "Asset Library",
    "适应视图": "Fit View",
    "适配视图": "Fit View",
    "缩小": "Zoom Out",
    "放大": "Zoom In",

    // Node Titles, Badges & Edges
    "3D 效果图": "3D Render",
    "提示词": "Prompt",
    "提示词 1": "Prompt 1",
    "提示词 2": "Prompt 2",
    "参考图": "Reference",
    "参考图 1": "Reference 1",
    "参考图 2": "Reference 2",
    "参考图 3": "Reference 3",
    "参考图 4": "Reference 4",
    "输入参考图": "Input Reference",
    "首帧": "First Frame",
    "尾帧": "Last Frame",
    "首尾帧": "First / Last Frame",
    "全能参考": "Omni Reference",
    "运镜视频": "Motion Video",
    "白模/参考视频": "White-Model / Ref Video",
    "运镜参考": "Motion Ref",
    "输出": "Output",
    "连接": "Link",
    "输入": "Input",
    "润色提示词": "Polished Prompt",
    "运动提示词": "Motion Prompt",
    "用户输入": "User Input",
    "AI 提示词润色": "AI Prompt Polish",
    "图像生成结果": "Generated Image",
    "视频生成结果": "Generated Video",
    "视频生成中...": "Generating Video…",
    "图片结果": "Image Output",
    "视频结果": "Video Output",
    "改图结果": "Edited Image",
    "生图结果": "Generated Image",
    "生成失败": "Generation Failed",
    "查询暂停": "Polling Paused",
    "图片": "Image",
    "画布图片": "Canvas Image",
    "图片 A": "Image A",
    "图片 B": "Image B",

    // Node Controls & Buttons
    "图生图": "Img2Img",
    "图生视频": "Img2Video",
    "拆图层": "Split Layers",
    "上传本地视频": "Upload Local Video",
    "释放以添加视频节点": "Drop to Add Video Node",
    "模式": "Mode",
    "模型": "Model",
    "画质": "Quality",
    "尺寸": "Size / Ratio",
    "比例": "Aspect Ratio",
    "分辨率": "Resolution",
    "时长": "Duration",
    "自动": "Auto",
    "跟随首帧": "Match First Frame",
    "跟随原图": "Match Source",
    "跟随默认设置": "Use Default Model",
    "原模型不可用": "Model Unavailable",
    "配置文本模型": "Configure Text Model",
    "可选": "Optional",
    "生成图片": "Generate Image",
    "重新生成": "Regenerate",
    "生成视频": "Generate Video",
    "生成文本": "Generate Text",
    "下载视频": "Download Video",
    "继续查询": "Resume Polling",
    "生成中": "Generating…",
    "创作中": "Rendering…",
    "思考中...": "Thinking…",
    "思考过程": "Reasoning",
    "正在等待模型返回 reasoning_content。": "Waiting for model reasoning output…",
    "等待执行后输出优化后的提示词。": "Run node to generate polished prompt.",
    "等待视频输出": "Waiting for video output",
    "等待图片输出": "Waiting for image output",
    "暂无参考图": "No reference images connected",
    "已连接参考图": "Connected References",
    "打开原图": "Open Original",
    "图片加载失败": "Failed to Load Image",
    "模拟结果": "Preview Placeholder",
    "模拟视频结果，可接入真实任务轮询。": "Video output node ready.",

    // Node Action Tooltips & Ports
    "播放 / 暂停": "Play / Pause",
    "全屏播放": "Fullscreen",
    "播放进度": "Seek",
    "复制": "Duplicate",
    "删除": "Delete",
    "拖拽调整节点尺寸": "Drag to resize node",
    "调整节点尺寸": "Resize Node",
    "输入连接点": "Input Port",
    "输出连接点": "Output Port",
    "连接到这里": "Connect here",
    "从这里连线": "Drag to connect",
    "删除连接线": "Delete Connection",
    "图片工具": "Image Tools",
    "全屏": "Fullscreen",
    "编辑图片": "Edit / Annotate Image",
    "裁切": "Crop",

    // Image Compare Node
    "交换": "Swap",
    "交换图片 A/B": "Swap Image A / B",
    "重置": "Reset",
    "重置位置与分界线": "Reset Pan & Split",
    "对比分界线": "Comparison Slider",
    "等待连接": "Waiting for image",
    "拖动中间分界线直接对比；拖动画面可同步移动两张图。": "Drag center divider to compare; drag canvas to pan both images.",

    // Context Menus
    "新建节点": "Add Node",
    "预览图片": "Preview Image",
    "保存图片": "Save Image",
    "设为 3D 风格参考图": "Set as 3D Style Reference",
    "创建图生图": "Create Img2Img Workflow",
    "创建生视频": "Create Img2Video Workflow",
    "一键拆透明图层 (PNG)": "Split into Transparent Layers (PNG)",
    "刷新节点": "Refresh Node",
    "复制节点": "Duplicate Node",
    "删除节点": "Delete Node",
    "群组化": "Group Selection",
    "刷新群组节点": "Refresh Group Nodes",
    "重命名群组": "Rename Group",
    "解散群组": "Ungroup",
    "删除所选节点": "Delete Selected Nodes",
    "删除群组节点": "Delete Group Nodes",
    "取消选择": "Clear Selection",
    "未命名群组": "Untitled Group",

    // Image Preview, Text Preview, Crop & Annotate Modals
    "图片预览": "Image Preview",
    "文本预览": "Text Preview",
    "放大编辑文本": "Expanded Text Editor",
    "关闭": "Close",
    "取消": "Cancel",
    "裁切图片": "Crop Image",
    "裁切模式": "Crop Mode",
    "自由裁切": "Free Crop",
    "分镜裁切": "Grid / Storyboard Split",
    "生成裁切节点": "Create Cropped Nodes",
    "左上调整": "Resize Top-Left",
    "右上调整": "Resize Top-Right",
    "左下调整": "Resize Bottom-Left",
    "右下调整": "Resize Bottom-Right",
    "图片编辑工具": "Image Annotation Tools",
    "画笔": "Brush",
    "直线": "Line",
    "矩形": "Rectangle",
    "圆形": "Circle",
    "箭头": "Arrow",
    "马赛克": "Mosaic",
    "文字": "Text",
    "保存为新图片": "Save as New Image Node",
    "颜色": "Color",
    "原图": "Original",

    // ComfyUI & Workflow Templates Panel
    "模板库": "Templates",
    "保存当前": "Save Current",
    "导出 JSON": "Export JSON",
    "拖入 JSON": "Drop JSON",
    "加载工作流": "Load Workflow",
    "模板分组": "Categories",
    "新建分组": "New Category",
    "模板": "Templates",
    "暂无模板": "No templates yet",
    "加载": "Load",
    "导出": "Export",
    "释放以导入工作流 JSON": "Drop to import workflow JSON",
    "释放以添加图片节点": "Drop to add image node(s)",
    "释放以导入项目 JSON": "Drop to import project JSON",
    "本地工作流": "Local Workflows",
    "刷新目录": "Refresh Folder",
    "去公社获取": "Browse Community",
    "添加到画布": "Add to Canvas",
    "正在读取本地 workflows/ ...": "Reading local workflows/…",
    "读取本地工作流失败。": "Failed to read local workflows.",
    "正在读取积分明细...": "Loading credit history…",
    "正在读取充值订单...": "Loading top-up orders…",
    "暂无积分明细": "No credit history yet",
    "暂无充值订单": "No top-up orders yet",
    "把 ComfyUI .json 文件放进该目录，或点上方「去公社获取」保存到本地后即可在此一键导入画布。": "Drop ComfyUI .json files into that folder, or save workflows from Community to import onto the canvas in one click.",
    "· 提示词": "· Prompt",
    "· 输入参考图": "· Input Reference",
    "内置工作流": "Built-in Workflows",
    "彩平图快捷工作流": "Colored Floor Plan Workflow",
    "平面布局图（锁结构）+ 风格参考图 → AI 自动拆解可编辑 JSON → 高清彩平图生成": "Floor Plan (Lock Layout) + Style Ref → Editable JSON Analysis → HD Colored Floor Plan",
    "平面布局图（锁结构）": "Floor Plan (Lock Layout)",
    "风格参考图（提风格）": "Style Reference",
    "补充要求（可选）": "Extra Notes (Optional)",
    "彩平图参考分析": "Floor Plan Style Analyzer",
    "彩平图生成": "Colored Floor Plan Gen",
    "平面图": "Floor Plan",
    "补充要求": "Notes",
    "结构锁定图": "Layout Lock",
    "风格参考图": "Style Ref",
    "彩平 JSON 参数": "Floor Plan JSON",
    "分析并生成 JSON": "Analyze & Generate JSON",
    "点击下方按钮分析两张参考图，将在此生成可编辑的彩平 JSON 参数…": "Click below to analyze both images and generate editable floor plan JSON parameters…",
    "等待执行后输出优化后的提示词（可直接编辑）。": "Run node to generate editable prompt output.",
    "请先在左侧两张图片节点中分别放入「平面布局图」和「风格参考图」": "Please drop both a Floor Plan image and a Style Reference image into the two left nodes first",
    "正在分析平面图与参考图风格...": "Analyzing floor plan and style reference…",
    "彩平 JSON 参数已生成，可检查微调后出图": "Floor plan JSON ready — review/edit and click Generate Image",
    "已添加「彩平图快捷工作流」，请分别拖入平面图和参考图": "Added Colored Floor Plan Workflow — drop your floor plan & style reference images",
    "未识别到有效的 ComfyUI 工作流节点。": "No valid ComfyUI workflow nodes detected.",

    // Default Sample Prompt Content & Common Toasts
    "保持主体一致，改成更强的电影光影。": "Preserve exact structure and subject; upgrade to dramatic cinematic lighting.",
    "镜头缓慢推进，主体轻微动作，背景有空间纵深。": "Slow cinematic dolly push-in, subtle natural lighting motion, deep spatial parallax.",
    "已创建图生图工作流": "Created Image-to-Image workflow",
    "已创建视频生成工作流": "Created Image-to-Video workflow",
    "已连接节点": "Nodes connected",
    "这两个节点已经连接过了": "These two nodes are already connected",
    "连线已断开": "Connection removed",
    "连线已删除": "Connection deleted",
    "图片已复制": "Image copied to clipboard",
    "至少选择两个节点才能群组化": "Select at least 2 nodes to group",
    "已创建群组": "Group created",
    "群组已解散": "Group dissolved",
    "对比节点只能连接图片节点": "Compare node only accepts Image nodes",
    "对比节点最多连接两张图片": "Compare node accepts up to 2 images",
    "连接两张图片后才能交换": "Connect 2 images before swapping",
    "请先配置并选择模型。": "Please configure and select a model first.",
    "请先连接一张图片作为首帧，或连接一段参考视频。": "Connect a First Frame image or a Motion Reference video first.",
    "请连接一张首帧，或各连接一张首帧和尾帧。": "Connect 1 First Frame image, or 1 First Frame + 1 Last Frame.",
    "无法读取首帧或尾帧，请重新连接图片。": "Unable to read frame image. Please reconnect the image node.",
    "无法读取参考图片。": "Unable to read reference image.",
    "无法读取参考视频。": "Unable to read reference video.",
    "图片生成成功": "Image generated",
    "视频任务已完成": "Video generated",
    "视频文件暂时无法下载": "Video file is temporarily unavailable for download",
    "图片资源不可用": "Image asset unavailable",

    // Legacy Dock / Auth / Settings Modal
    "AI 输入": "AI Composer",
    "正在分析工作流...": "Analyzing workflow…",
    "✨ AI 润色": "✨ AI Polish",
    "读取积分...": "Loading credits…",
    "自动执行": "Auto-Run",
    "发送": "Send",
    "登录": "Sign In",
    "注册": "Register",
    "点击登录账号": "Click to sign in",
    "关闭登录": "Close",
    "用户名": "Username",
    "密码": "Password",
    "保存设置": "Save Settings",
    "推荐：": "Try:",
    "像个魔法森林": "Enchanted forest",
    "像个魔法森林，生成角色参考图": "Enchanted forest, generate character reference sheet",
    "三只不同的小猫": "Three distinct kittens",
    "三只不同的小猫，生成一组图片": "Three distinct kittens, generate an image set",
    "生成多角度分镜": "Multi-angle storyboard",
    "生成多角度分镜，并把第一张图转成视频": "Generate multi-angle storyboard and animate the first frame",
    "夏日田野环绕漫步": "Summer meadow orbit shot",
    "夏日田野环绕漫步，图生视频": "Summer meadow orbit walkthrough, image-to-video",
    "后端 API 状态": "Backend API Status",
    "密钥只从后端环境变量读取。基础设置用于选择新节点默认模型；高级设置用于查看文本、图像、视频是否接入了独立 API。": "API keys are read from backend environment variables. Basic settings choose default models for new nodes; Advanced settings inspect separate Text, Image, and Video endpoints.",
    "共享 API Base URL": "Shared API Base URL",
    "默认聊天模型": "Default Chat Model",
    "默认图像模型": "Default Image Model",
    "默认视频模型": "Default Video Model",
    "Key 状态": "Key Status",
    "高级设置": "Advanced Settings",
    "文本 API": "Text API",
    "图像 API": "Image API",
    "视频 API": "Video API",
    "你可以试着说“帮我生成一个二次元卡通角色，并做成视频”": "Try: \"Generate an architectural daylight render and turn it into an orbit video\"",
    "留空保持已有 Key": "Leave blank to keep existing key",

    // Additional app.js UI / Toast / Workflow / ComfyUI strings
    "图片预览": "Image Preview",
    "项目模式": "Project Mode",
    "已退出登录": "Signed out",
    "请求失败": "Request failed",
    "登录后才能继续操作": "Please sign in to continue",
    "账单读取失败": "Failed to load billing",
    "积分读取失败": "Failed to load credits",
    "积分不足，请联系管理员充值": "Insufficient credits — please top up",
    "无说明": "No description",
    "充值": "Top Up",
    "管理员扣除": "Admin Adjustment",
    "AI 扣费": "AI Usage",
    "失败退款": "Refund",
    "流水": "Transactions",
    "一只穿着雨衣的白色小猫，站在霓虹街角，电影感灯光，细节丰富。": "A white kitten in a raincoat on a neon-lit street corner, cinematic lighting, rich detail.",
    "默认模型已更新": "Default models updated",
    "高清": "HD",
    "文本/图像/视频均已配置": "Text / Image / Video configured",
    "后端未配置 API Key": "Backend API Key not configured",
    "API 设置已保存到后端": "API settings saved",
    "通用模板": "General",
    "未命名分组": "Untitled Group",
    "未命名模板": "Untitled Template",
    "JSON 中没有可加载的节点": "No loadable nodes found in JSON",
    "重命名项目": "Rename Project",
    "项目不存在": "Project not found",
    "3D 项目已删除": "3D project deleted",
    "登录后才能打开项目": "Please sign in to open projects",
    "登录后才能保存项目": "Please sign in to save projects",
    "登录后才能新建项目": "Please sign in to create projects",
    "由管理员在后台按类型统一配置": "Configured centrally by admin per project type",
    "3D AI 项目区还未加载完成": "3D AI workspace is still loading",
    "项目已复制": "Project duplicated",
    "项目已删除": "Project deleted",
    "项目 JSON 已导出": "Project JSON exported",
    "请选择 JSON 文件": "Please select a JSON file",
    "项目已导入": "Project imported",
    "登录后才能管理项目": "Please sign in to manage projects",
    "当前工作流": "Current Workflow",
    "已导出工作流 JSON": "Workflow JSON exported",
    "已加载工作流": "Workflow loaded",
    "请拖入 JSON 文件": "Please drop a JSON file",
    "已导入工作流": "Workflow imported",
    "没有可用的图片": "No available image",
    "请拖入图片文件": "Please drop an image file",
    "新建模板分组": "New Template Group",
    "文生图工作流": "Text-to-Image Workflow",
    "模板名称": "Template Name",
    "已保存为模板": "Saved as template",
    "已加载模板": "Template loaded",
    "已导出模板 JSON": "Template JSON exported",
    "删除这个模板？": "Delete this template?",
    "模板已删除": "Template deleted",
    "尾帧 -": "Last Frame -",
    "图像接口未返回可显示的图片地址或 base64 数据": "Image endpoint did not return a displayable URL or base64 data",
    "MAGI-2 不支持首帧的画幅，请手动选择视频比例。": "MAGI-2 does not support the first frame's aspect ratio; please choose a video ratio manually.",
    "正在调用项目图像 API...": "Calling Image API…",
    "图片节点没有上游生成配置": "Image node has no upstream generation config",
    "视频节点没有上游生成配置": "Video node has no upstream generation config",
    "文本节点无需刷新": "Text node does not require refresh",
    "创意提示词": "Creative Prompt",
    "正在调用项目文本 API...": "Calling Text API…",
    "文本生成完成": "Text generation complete",
    "正在调用项目视频 API...": "Calling Video API…",
    "视频接口未返回任务 ID": "Video endpoint did not return a task ID",
    "任务仍在生成中，请稍后通过任务 ID 查询": "Task is still generating; resume polling shortly",
    "正在分析并自动编排工作流...": "Analyzing and orchestrating workflow…",
    "正在创建节点...": "Creating nodes…",
    "工作流已自动创建": "Workflow created automatically",
    "节点已创建": "Node created",
    "图片加载失败，无法编辑": "Failed to load image for editing",
    "输入文字": "Enter text",
    "当前图形环境无法导出此尺寸的图片。": "Cannot export an image at this resolution in the current graphics context.",
    "保存失败，请重试。": "Save failed, please try again.",
    "图片下载失败": "Failed to download image",
    "保存图片失败": "Failed to save image",
    "图片读取失败": "Failed to read image",
    "无法设为风格参考图": "Cannot set as style reference",
    "当前浏览器不支持复制图片到剪贴板": "Clipboard image copy is not supported in this browser",
    "复制图片失败": "Failed to copy image",
    "图片导出失败": "Failed to export image",
    "裁切失败": "Crop failed",
    "登录后才能导入项目或素材": "Please sign in to import projects or assets",
    "注册成功，请等待管理员启用并充值。": "Registered — awaiting activation.",
    "已登录": "Signed in",
    "登录后才能调用 AI 服务": "Please sign in to call AI services",
    "生成视频.webm": "generated-video.webm",
    "生成视频.mp4": "generated-video.mp4",
    "一个高质量 AI 创作提示词": "High-quality AI creative prompt",
    "正在调用项目文本 API 润色提示词...": "Polishing prompt via Text API…",
    "提示词已润色": "Prompt polished",
    "ComfyUI 工作流": "ComfyUI Workflow",
    "正在读取本地 workflows/ ...": "Reading local workflows/…",
    "读取本地工作流失败。": "Failed to read local workflows.",
    "正在读取积分明细...": "Loading credit history…",
    "正在读取充值订单...": "Loading top-up orders…",
    "暂无积分明细": "No credit history yet",
    "暂无充值订单": "No top-up orders yet",
    "把 ComfyUI .json 文件放进该目录，或点上方「去公社获取」保存到本地后即可在此一键导入画布。": "Drop ComfyUI .json files into that folder, or save workflows from Community to import onto the canvas in one click.",
    "· 提示词": "· Prompt",
    "· 输入参考图": "· Input Reference",
    "内置工作流": "Built-in Workflows",
    "彩平图快捷工作流": "Colored Floor Plan Workflow",
    "平面布局图（锁结构）+ 风格参考图 → AI 自动拆解可编辑 JSON → 高清彩平图生成": "Floor Plan (Lock Layout) + Style Ref → Editable JSON Analysis → HD Colored Floor Plan",
    "平面布局图（锁结构）": "Floor Plan (Lock Layout)",
    "风格参考图（提风格）": "Style Reference",
    "补充要求（可选）": "Extra Notes (Optional)",
    "彩平图参考分析": "Floor Plan Style Analyzer",
    "彩平图生成": "Colored Floor Plan Gen",
    "平面图": "Floor Plan",
    "补充要求": "Notes",
    "结构锁定图": "Layout Lock",
    "风格参考图": "Style Ref",
    "彩平 JSON 参数": "Floor Plan JSON",
    "分析并生成 JSON": "Analyze & Generate JSON",
    "点击下方按钮分析两张参考图，将在此生成可编辑的彩平 JSON 参数…": "Click below to analyze both images and generate editable floor plan JSON parameters…",
    "等待执行后输出优化后的提示词（可直接编辑）。": "Run node to generate editable prompt output.",
    "请先在左侧两张图片节点中分别放入「平面布局图」和「风格参考图」": "Please drop both a Floor Plan image and a Style Reference image into the two left nodes first",
    "正在分析平面图与参考图风格...": "Analyzing floor plan and style reference…",
    "彩平 JSON 参数已生成，可检查微调后出图": "Floor plan JSON ready — review/edit and click Generate Image",
    "已添加「彩平图快捷工作流」，请分别拖入平面图和参考图": "Added Colored Floor Plan Workflow — drop your floor plan & style reference images",
    "已添加「彩平图工作流」面板": "Added Colored Floor Plan panel",
    "彩平图工作流": "Colored Floor Plan",
    "彩平图成品": "Colored Floor Plan Output",
    "+ 平面布局图": "+ Floor Plan",
    "+ 风格参考图": "+ Style Reference",
    "点击或拖入（锁结构）": "Click or drop (Lock Layout)",
    "点击或拖入（提风格）": "Click or drop (Style Ref)",
    "平面图": "Plan",
    "生图模型": "Image Model",
    "补充要求（可选，如：客厅偏暖木、去掉浴缸）": "Optional notes (e.g. warm oak living room, remove bathtub)",
    "① 分析风格提示词": "① Analyze Style Prompt",
    "① 分析生成提示词": "① Analyze & Build Prompt",
    "分析中...": "Analyzing…",
    "② 生成彩平图": "② Generate Floor Plan",
    "生成中...": "Generating…",
    "点击上方「① 分析风格提示词」后，可在此检查或微调再出图…": "Click '① Analyze Style Prompt' above, review or edit here, then generate…",
    "首尾帧模式不支持连接视频，请先切换为「全能参考」模式": "First / Last Frame mode does not accept video input — switch to Omni Reference first",
    "请先连接一张图片作为首帧。": "Please connect an image as the first frame first.",
  };

  const PATTERN_RULES = [
    [/^3SI Studio\s*·\s*(.+)$/, (_, name) => `3SI Studio · ${translateText(name)}`],
    [/^默认\s*·\s*(.+)$/, (_, rest) => `Default · ${translateText(rest)}`],
    [/^(.+?)\s*·\s*(\d+)\s*积分$/, (_, prefix, pts) => `${translateText(prefix)} · ${pts} pts`],
    [/^生成图片\s*·\s*(\d+)\s*积分$/, (_, pts) => `Generate Image · ${pts} pts`],
    [/^重新生成\s*·\s*(\d+)\s*积分$/, (_, pts) => `Regenerate · ${pts} pts`],
    [/^生成视频\s*·\s*(\d+)\s*积分$/, (_, pts) => `Generate Video · ${pts} pts`],
    [/^提示词\s+(.+)$/, (_, v) => `Prompt ${v === "可选" ? "Opt" : v}`],
    [/^参考图\s+([✓\-0-9/]+)$/, (_, v) => `Refs ${v}`],
    [/^已连接参考图[：:]\s*(\d+)\/(\d+)$/, (_, a, b) => `Refs: ${a}/${b}`],
    [/^首帧\s+([✓\-0-9]+)$/, (_, v) => `First Frame ${v}`],
    [/^尾帧\s+(.+)$/, (_, v) => `Last Frame ${v === "可选" ? "Opt" : v}`],
    [/^白模\/参考视频\s+(.+)$/, (_, v) => `White-Model / Ref Video ${v === "可选" ? "Opt" : v}`],
    [/^运镜视频\s+(.+)$/, (_, v) => `Motion Video ${v === "可选" ? "Opt" : v}`],
    [/^连接图片\s*([AB])$/, (_, s) => `Connect Image ${s}`],
    [/^图片\s*([AB])$/, (_, s) => `Image ${s}`],
    [/^([AB])\s*·\s*等待连接$/, (_, s) => `${s} · Waiting for image`],
    [/^参考图\s*(\d+)$/, (_, n) => `Reference ${n}`],
    [/^提示词\s*(\d+)$/, (_, n) => `Prompt ${n}`],
    [/^群组\s*(\d+)$/, (_, n) => `Group ${n}`],
    [/^已选\s*(\d+)\s*个节点$/, (_, n) => `${n} Nodes Selected`],
    [/^已添加\s*(\d+)\s*张图片$/, (_, n) => `Added ${n} image(s)`],
    [/^已粘贴\s*(\d+)\s*张图片$/, (_, n) => `Pasted ${n} image(s)`],
    [/^已生成\s*(\d+)\s*个裁切节点$/, (_, n) => `Created ${n} cropped node(s)`],
    [/^已保存\s*(\d+\s*×\s*\d+)\s*的新图片$/, (_, dim) => `Saved new ${dim} image`],
    [/^(.+)（已编辑）$/, (_, base) => `${translateText(base)} (Edited)`],
    [/^(.+)\s+裁切$/, (_, base) => `${translateText(base)} Crop`],
    [/^(.+)\s+分镜\s*(\d+)$/, (_, base, n) => `${translateText(base)} Panel ${n}`],
    [/^(\d+)\s*个节点\s*·\s*(.+)$/, (_, n, f) => `${n} nodes · ${f}`],
    [/^(\d+)\s*个项目$/, (_, n) => `${n} project(s)`],
    [/^积分\s*(\d+)$/, (_, n) => `Credits ${n}`],
    [/^余额\s*(\d+)$/, (_, n) => `Balance ${n}`],
    [/^需\s*(\d+)\s*积分$/, (_, n) => `${n} pts`],
    [/^余额不足，需\s*(\d+)\s*积分$/, (_, n) => `Insufficient (${n} pts)`],
    [/^生成失败[：:]\s*(.+)$/, (_, msg) => `Failed: ${translateText(msg)}`],
    [/^图片生成失败[：:]\s*(.+)$/, (_, msg) => `Image generation failed: ${translateText(msg)}`],
    [/^视频生成失败[：:]\s*(.+)$/, (_, msg) => `Video generation failed: ${translateText(msg)}`],
    [/^查询暂停[：:]\s*(.+)$/, (_, msg) => `Polling paused: ${translateText(msg)}`],
    [/^保存失败[：:]\s*(.+)$/, (_, msg) => `Save failed: ${translateText(msg)}`],
    [/^导入失败[：:]\s*(.+)$/, (_, msg) => `Import failed: ${translateText(msg)}`],
    [/^·\s*保存为相同尺寸的新图片$/, () => "· Saves as a new image node at original resolution"],
    [/^未配置\s*(.*)$/, (_, env) => `Not configured${env ? ` (${env})` : ""}`],
    [/^ComfyUI 工作流[：:]\s*(.+?)(?:（共\s*(\d+)\s*个节点）)?$/, (_, name, count) => count ? `ComfyUI Workflow: ${name} (${count} nodes)` : `ComfyUI Workflow: ${name}`],
    [/^已连图片\s*(\d+)(?:\/(\d+))?$/, (_, n, total) => total ? `Images ${n}/${total}` : `Images ${n}`],
    [/^已导入 ComfyUI 工作流「(.+?)」（识别\s*(.+?)）$/, (_, name, detail) => `Imported ComfyUI workflow "${name}" (${detail})`],
    [/^已配置\s*(\d+)\/(\d+)\s*个服务$/, (_, a, b) => `${a}/${b} services configured`],
    [/^已配置\s*(.+)$/, (_, rest) => `Configured ${translateText(rest)}`],
    [/^重命名失败[：:]\s*(.+)$/, (_, msg) => `Rename failed: ${translateText(msg)}`],
    [/^删除失败[：:]\s*(.+)$/, (_, msg) => `Delete failed: ${translateText(msg)}`],
    [/^保存项目失败[：:]\s*(.+)$/, (_, msg) => `Failed to save project: ${translateText(msg)}`],
    [/^文本生成失败[：:]\s*(.+)$/, (_, msg) => `Text generation failed: ${translateText(msg)}`],
    [/^润色失败[：:]\s*(.+)$/, (_, msg) => `Polish failed: ${translateText(msg)}`],
    [/^初始化失败[：:]\s*(.+)$/, (_, msg) => `Initialization failed: ${translateText(msg)}`],
    [/^删除 3D 项目「(.+?)」？.*$/, (_, name) => `Delete 3D project "${name}"? Local GLB, images, and render history will also be removed.`],
    [/^删除项目「(.+?)」？.*$/, (_, name) => `Delete project "${name}"? This removes the local project record.`],
    [/^已在下方创建 3D AI 项目[：:]\s*(.+)$/, (_, name) => `Created 3D AI project below: ${name}`],
    [/^(.+)\s+副本$/, (_, name) => `${name} Copy`],
    [/^(.+)模板$/, (_, name) => `${translateText(name)} Template`],
    [/^·\s*(\d+)\s*积分$/, (_, pts) => `· ${pts} pts`],
    [/^视频生成中，正在查询任务\.\.\.\s*(.+)$/, (_, p) => `Generating video, polling task… ${p}`],
    [/^任务状态[：:]\s*(.+)$/, (_, st) => `Task status: ${translateText(st)}`],
    [/^无法连接本地后端服务，请确认\s*(.+?)\s*正在运行。原始错误[：:]\s*(.+)$/, (_, url, err) => `Cannot reach local backend (${url}): ${err}`],
  ];

  function translateText(raw) {
    if (typeof raw !== "string" || !raw) return raw;
    if (currentLocale !== "en") return raw;
    const trimmed = raw.trim();
    if (!trimmed) return raw;
    const lead = raw.slice(0, raw.indexOf(trimmed));
    const tail = raw.slice(raw.indexOf(trimmed) + trimmed.length);
    if (Object.prototype.hasOwnProperty.call(EXACT_EN, trimmed)) {
      return lead + EXACT_EN[trimmed] + tail;
    }
    for (let i = 0; i < PATTERN_RULES.length; i += 1) {
      const rule = PATTERN_RULES[i];
      const match = trimmed.match(rule[0]);
      if (match) return lead + rule[1].apply(null, match) + tail;
    }
    if (/[\u4e00-\u9fff]/.test(trimmed)) {
      // Polish cloud model display names inside <option>
      if (/3SI|Gemini|Seedance|Kling|Hailuo|Vidu|Wan|Sora|Veo|Flux|GPT|即梦|可灵|海螺/i.test(trimmed)) {
        return lead + trimmed
          .replace(/3SI 官方云服务/g, "3SI Cloud")
          .replace(/即梦/g, "Jimeng")
          .replace(/可灵/g, "Kling")
          .replace(/海螺/g, "Hailuo")
          .replace(/标准版/g, "Standard")
          .replace(/专业版/g, "Pro")
          .replace(/极速版/g, "Fast")
          .replace(/控结构主力[^)）]*/g, "Primary Structural")
          .replace(/高稳控结构[^)）]*/g, "High-Stability")
          .replace(/建筑透视旗舰[^)）]*/g, "ArchViz Flagship")
          .replace(/（/g, " (")
          .replace(/）/g, ")") + tail;
      }
      if (trimmed.indexOf("本地 workflows/ 目录为空") !== -1) {
        return lead + "Local workflows/ folder is empty. Drop ComfyUI .json files there or browse Community to import." + tail;
      }
    }
    return raw;
  }

  // Track original Chinese values so EN <-> ZH switching is 100% lossless
  const origTextMap = new WeakMap();
  const lastRenderedMap = new WeakMap();
  const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "TEXTAREA", "CODE", "PRE"]);
  const ATTRS = ["title", "aria-label", "placeholder", "data-suggestion"];

  function isUserEditable(node) {
    const el = node.nodeType === 1 ? node : node.parentElement;
    if (!el) return false;
    if (SKIP_TAGS.has(el.tagName)) return true;
    if (el.isContentEditable || (el.closest && el.closest('[contenteditable="true"], textarea'))) return true;
    return false;
  }

  function processTextNode(textNode) {
    if (isUserEditable(textNode)) return;
    const currentVal = textNode.nodeValue || "";
    if (!currentVal.trim()) return;

    // If DOM updated underneath with a brand-new Chinese string, update origTextMap
    const lastRendered = lastRenderedMap.get(textNode);
    if (lastRendered === undefined || (currentVal !== lastRendered && /[\u4e00-\u9fff]/.test(currentVal))) {
      origTextMap.set(textNode, currentVal);
    }

    const orig = origTextMap.get(textNode);
    if (orig === undefined) return;

    const target = currentLocale === "en" ? translateText(orig) : orig;
    lastRenderedMap.set(textNode, target);
    if (textNode.nodeValue !== target) {
      textNode.nodeValue = target;
    }
  }

  function processElementAttrs(el) {
    if (!el || el.nodeType !== 1) return;
    if (el.id === "canvasLangToggle") {
      updateLangToggleButton(el);
      return;
    }
    for (let i = 0; i < ATTRS.length; i += 1) {
      const attr = ATTRS[i];
      if (!el.hasAttribute(attr)) continue;
      const val = el.getAttribute(attr) || "";
      if (!val) continue;
      const dataKey = "data-i18n-orig-" + attr;
      const prevRenderedKey = "data-i18n-last-" + attr;
      const lastRendered = el.getAttribute(prevRenderedKey);
      if (lastRendered === null || (val !== lastRendered && /[\u4e00-\u9fff]/.test(val))) {
        el.setAttribute(dataKey, val);
      }
      const orig = el.getAttribute(dataKey);
      if (!orig) continue;
      const target = currentLocale === "en" ? translateText(orig) : orig;
      el.setAttribute(prevRenderedKey, target);
      if (val !== target) {
        el.setAttribute(attr, target);
      }
    }
  }

  function translateSubtree(root) {
    if (!root) return;
    if (root.nodeType === 3) {
      processTextNode(root);
      return;
    }
    if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
    if (root.nodeType === 1) {
      if (SKIP_TAGS.has(root.tagName)) return;
      processElementAttrs(root);
    }
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node) {
      if (node.nodeType === 3) processTextNode(node);
      else if (node.nodeType === 1) processElementAttrs(node);
      node = walker.nextNode();
    }
  }

  let scheduled = false;
  let applying = false;
  let activeObserver = null;
  let hasTranslatedToEn = currentLocale === "en";
  const pendingRoots = new Set();

  function flushTranslations() {
    scheduled = false;
    if (applying) return;
    if (currentLocale !== "en" && !hasTranslatedToEn) {
      pendingRoots.clear();
      return;
    }
    applying = true;
    try {
      if (currentLocale === "en") hasTranslatedToEn = true;
      if (pendingRoots.has(document.body) || pendingRoots.size > 40) {
        pendingRoots.clear();
        if (document.body) translateSubtree(document.body);
      } else {
        const roots = Array.from(pendingRoots);
        pendingRoots.clear();
        for (let i = 0; i < roots.length; i += 1) {
          translateSubtree(roots[i]);
        }
      }
      if (document.title) {
        if (!document.__origTitle || (/[\u4e00-\u9fff]/.test(document.title) && document.title !== document.__lastTitle)) {
          document.__origTitle = document.title;
        }
        const nextTitle = currentLocale === "en" ? translateText(document.__origTitle) : document.__origTitle;
        document.__lastTitle = nextTitle;
        if (document.title !== nextTitle) document.title = nextTitle;
      }
    } finally {
      if (activeObserver) activeObserver.takeRecords();
      applying = false;
    }
  }

  function scheduleTranslate(target) {
    if (applying) return;
    if (currentLocale !== "en" && !hasTranslatedToEn) return;
    pendingRoots.add(target || document.body);
    if (!scheduled) {
      scheduled = true;
      queueMicrotask(flushTranslations);
    }
  }

  function updateLangToggleButton(btn) {
    if (!btn) return;
    const isEn = currentLocale === "en";
    const nextLabel = isEn ? "中文" : "EN";
    const labelSpan = btn.querySelector("[data-lang-label]");
    if (labelSpan && labelSpan.textContent !== nextLabel) labelSpan.textContent = nextLabel;
    const tip = isEn ? "Switch to Chinese (切换为中文)" : "Switch to English";
    if (btn.getAttribute("title") !== tip) btn.setAttribute("title", tip);
    if (btn.getAttribute("aria-label") !== tip) btn.setAttribute("aria-label", tip);
  }

  function setLocale(next, opts) {
    const normalized = next === "en" ? "en" : "zh";
    const changed = currentLocale !== normalized;
    currentLocale = normalized;
    document.documentElement.lang = normalized === "en" ? "en" : "zh-CN";
    try {
      window.localStorage.setItem(STORAGE_KEY, normalized);
    } catch {}
    updateLangToggleButton(document.getElementById("canvasLangToggle"));
    scheduleTranslate(document.body);
    if (changed && !(opts && opts.silentParent)) {
      try {
        if (window.parent && window.parent !== window) {
          window.parent.dispatchEvent(new CustomEvent("3si-locale-change", { detail: normalized }));
        }
      } catch {}
    }
  }

  function toggleLocale() {
    const next = currentLocale === "en" ? "zh" : "en";
    setLocale(next);
    return next;
  }

  // Wrap native prompt/confirm strings when in English mode
  const origPrompt = window.prompt ? window.prompt.bind(window) : null;
  if (origPrompt) {
    window.prompt = function (msg, def) {
      return origPrompt(currentLocale === "en" ? translateText(String(msg || "")) : msg, currentLocale === "en" && typeof def === "string" ? translateText(def) : def);
    };
  }
  const origConfirm = window.confirm ? window.confirm.bind(window) : null;
  if (origConfirm) {
    window.confirm = function (msg) {
      return origConfirm(currentLocale === "en" ? translateText(String(msg || "")) : msg);
    };
  }

  function startObserver() {
    document.documentElement.lang = currentLocale === "en" ? "en" : "zh-CN";
    if (currentLocale === "en") {
      hasTranslatedToEn = true;
      translateSubtree(document.body);
    }
    const observer = new MutationObserver((mutations) => {
      if (applying) return;
      if (currentLocale !== "en" && !hasTranslatedToEn) return;
      for (let i = 0; i < mutations.length; i += 1) {
        const m = mutations[i];
        if (m.type === "characterData") {
          scheduleTranslate(m.target);
        } else if (m.type === "attributes") {
          scheduleTranslate(m.target);
        } else if (m.type === "childList") {
          for (let j = 0; j < m.addedNodes.length; j += 1) {
            scheduleTranslate(m.addedNodes[j]);
          }
        }
      }
    });
    activeObserver = observer;
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ATTRS,
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", startObserver, { once: true });
  } else {
    startObserver();
  }

  window.addEventListener("storage", (e) => {
    if (e.key === STORAGE_KEY && (e.newValue === "zh" || e.newValue === "en")) {
      setLocale(e.newValue, { silentParent: true });
    }
  });

  window.__3siCanvasI18n = {
    getLocale: () => currentLocale,
    setLocale,
    toggleLocale,
    tr: translateText,
    refresh: () => scheduleTranslate(document.body),
    updateButton: updateLangToggleButton,
  };
})();
