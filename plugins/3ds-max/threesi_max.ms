-- 3SI Studio · 3ds Max 插件（模型发送 + 手动视口同步 + 可选 AI 建模，兼容 3ds Max 2020 - 2027）
-- 一键安装：2020–2024 使用 scripts\startup，2025–2027 通过 PackageContents.xml 提前注册菜单。
-- 也可直接拖入视口运行。宏分类和标识保持不变。

macroScript ThreeSI_SendToStudio
category:"3SI"
buttonText:"发送模型到 3SI"
toolTip:"发送当前 3ds Max 场景到 3SI（支持 V-Ray / Corona / Physical / Standard 材质防发黑转换）"
(
    fn jsonString value = (
        local escaped = substituteString value "\\" "\\\\"
        "\"" + (substituteString escaped "\"" "\\\"") + "\""
    )

    fn restoreSelection previous = (
        if previous.count == 0 then clearSelection() else select previous
    )

    fn resolveFilePath filename = (
        if filename == undefined or filename == "" do return undefined
        if doesFileExist filename do return filename
        local resolved = mapPaths.getFullFilePath filename
        if resolved != undefined and resolved != "" and doesFileExist resolved do return resolved
        resolved = maxFilePath + filename
        if doesFileExist resolved then resolved else undefined
    )

    fn bitmapPath tex = (
        local filename = undefined
        if isProperty tex #filename then filename = tex.filename
        else if isProperty tex #HDRIMapName then filename = tex.HDRIMapName
        resolveFilePath filename
    )

    fn previewBitmap filename folder files = (
        if folder == undefined do return filename
        for entry in files where entry[1] == filename do return entry[2]
        local input = undefined
        local scaled = undefined
        local output = filename
        local target = folder + "\\" + ((files.count + 1) as string) + ".png"
        try (
            input = dotNetObject "System.Drawing.Bitmap" filename
            local longEdge = amax input.Width input.Height
            if longEdge > 1024 do (
                local scale = 1024.0 / longEdge
                local width = amax 1 ((input.Width * scale + 0.5) as integer)
                local height = amax 1 ((input.Height * scale + 0.5) as integer)
                scaled = dotNetObject "System.Drawing.Bitmap" input width height
                scaled.Save target (dotNetClass "System.Drawing.Imaging.ImageFormat").Png
                output = target
            )
        ) catch (
            if doesFileExist target do deleteFile target
        )
        if scaled != undefined do scaled.Dispose()
        if input != undefined do input.Dispose()
        append files #(filename, output)
        output
    )

    -- 递归穿透常见程序贴图节点（ColorCorrection / CoronaColorCorrect / Mix / Composite / Output / Falloff / VRayBitmap 等）
    -- 是否为位图类贴图。按属性判断而不是类名：中文版 3ds Max 的类名是本地化的（如「Corona位图」）。
    fn isBitmapMap tex = (
        if tex == undefined do return false
        if classOf tex == BitmapTexture do return true
        for p in #(#filename, #HDRIMapName) where isProperty tex p do (
            local v = try (getProperty tex p) catch (undefined)
            if classOf v == String and v != "" do return true
        )
        false
    )

    fn unwrapBitmap tex depth:0 = (
        if tex == undefined or depth > 6 do return undefined
        if isBitmapMap tex do return tex
        local candidateProps = #(
            #map, #inputTexmap, #texmap, #map1, #map2,
            #texmapTop, #texmapBottom, #texmapBase,
            #occludedMap, #unoccludedMap, #texmapOccluded, #texmapUnoccluded,
            #texmapFront, #texmapBack
        )
        for prop in candidateProps do (
            if isProperty tex prop do (
                local sub = try (getProperty tex prop) catch (undefined)
                if sub != undefined do (
                    local found = unwrapBitmap sub depth:(depth + 1)
                    if found != undefined do return found
                )
            )
        )
        -- CompositeTexturemap 的 mapList
        if isProperty tex #mapList do (
            local list = try (tex.mapList) catch (#())
            for i = 1 to list.count do (
                if list[i] != undefined do (
                    local found = unwrapBitmap list[i] depth:(depth + 1)
                    if found != undefined do return found
                )
            )
        )
        undefined
    )

    fn exportBitmap rawMap previewFolder previewFiles = (
        local tex = unwrapBitmap rawMap
        if tex == undefined do return undefined
        local filename = bitmapPath tex
        if filename == undefined do return undefined
        filename = previewBitmap filename previewFolder previewFiles

        if classOf tex == BitmapTexture then (
            if filename == tex.filename do return tex
            local resolved = copy tex
            resolved.filename = filename
            return resolved
        )

        local result = bitmapTexture filename:filename name:tex.name
        if isProperty tex #uvwScale then (
            -- Corona 位图
            try (
                result.coords.mapChannel = tex.uvwChannel
                result.coords.realWorldScale = tex.realWorldScale
                if tex.realWorldScale then (
                    result.coords.realWorldWidth = tex.uvwScale.x
                    result.coords.realWorldHeight = tex.uvwScale.y
                ) else (
                    result.coords.U_Tiling = tex.uvwScale.x
                    result.coords.V_Tiling = tex.uvwScale.y
                )
                result.coords.U_Offset = tex.uvwOffset.x
                result.coords.V_Offset = tex.uvwOffset.y
                result.coords.W_Angle = tex.wAngle
            ) catch ()
        ) else if isProperty tex #coords then (
            -- VRay 位图 / HDRI 等带标准贴图坐标的位图
            try (
                if isProperty tex #coords and tex.coords != undefined do (
                    result.coords.mapChannel = tex.coords.mapChannel
                    result.coords.U_Tiling = tex.coords.U_Tiling
                    result.coords.V_Tiling = tex.coords.V_Tiling
                    result.coords.U_Offset = tex.coords.U_Offset
                    result.coords.V_Offset = tex.coords.V_Offset
                    result.coords.W_Angle = tex.coords.W_Angle
                )
            ) catch ()
        )
        result
    )

    -- 材质/贴图是否同时具备这些属性（用于在任何语言版本的 3ds Max 里识别类型）
    fn hasProps m names = (
        local ok = true
        for n in names while ok do ok = isProperty m n
        ok
    )

    -- 底色贴图只是一个纯色（如 Corona颜色）时，取出这个颜色
    fn solidMapColor tex = (
        if tex == undefined or isBitmapMap tex do return undefined
        if isProperty tex #color do (
            local c = try (tex.color) catch (undefined)
            if classOf c == Color do return c
        )
        undefined
    )

    fn safeNonBlackColor col = (
        if col == undefined do return (color 170 170 170)
        if col.r < 6 and col.g < 6 and col.b < 6 then (color 48 50 54) else col
    )

    fn resolveGltfExporter = (
        for cls in exporterPlugin.classes do (
            local cname = toLower (cls as string)
            if (findString cname "gltf") != undefined do return cls
        )
        undefined
    )

    fn makeGltfMat matName baseCol level bitmap rough metal alphaVal:1.0 emissiveCol:undefined = (
        local factor = if bitmap == undefined then (safeNonBlackColor baseCol) else (color 255 255 255)
        local lv = if level != undefined and level > 0.05 then level else 1.0
        local finalCol = color (amin 255 (factor.r * lv)) (amin 255 (factor.g * lv)) (amin 255 (factor.b * lv))
        local result = undefined
        if glTFMaterial != undefined do (
            result = try (glTFMaterial name:matName) catch (undefined)
        )
        if result != undefined then (
            result.baseColor = finalCol
            result.baseColorMap = bitmap
            -- 和 SketchUp 导入保持一致：只保留颜色、贴图、透明与自发光，统一哑光、无金属感，
            -- 避免实时视口里出现大片白色反光（rough / metal 参数保留但不再使用）。
            try (result.roughness = 1.0) catch ()
            try (result.metalness = 0.0) catch ()
            try (result.doubleSided = true) catch ()
            if alphaVal < 0.98 do (
                try (
                    result.alphaMode = 3 -- Blend
                    result.alpha = amax 0.08 alphaVal
                ) catch ()
            )
            if emissiveCol != undefined do (
                try (result.emissionColor = emissiveCol) catch ()
            )
            return result
        )
        if PhysicalMaterial != undefined do (
            result = try (PhysicalMaterial name:matName) catch (undefined)
        )
        if result != undefined then (
            try (result.base_color = finalCol) catch ()
            if bitmap != undefined do (
                try (result.base_color_map = bitmap) catch ()
                try (result.base_color_map_on = true) catch ()
            )
            try (result.roughness = 1.0) catch ()
            try (result.metalness = 0.0) catch ()
            try (result.reflectivity = 0.0) catch ()
            try (result.twoSided = true) catch ()
            if alphaVal < 0.98 do (
                try (result.transparency = amin 0.92 (1.0 - (amax 0.08 alphaVal))) catch ()
            )
            if emissiveCol != undefined do (
                try (result.emission_color = emissiveCol) catch ()
                try (result.emission = 1.0) catch ()
            )
            return result
        )
        result = Standardmaterial name:matName
        try (result.diffuse = finalCol) catch ()
        if bitmap != undefined do (
            try (result.diffuseMap = bitmap) catch ()
            try (result.diffuseMapEnable = true) catch ()
        )
        try (result.twoSided = true) catch ()
        try (result.specularLevel = 0) catch ()
        try (result.glossiness = 0) catch ()
        if alphaVal < 0.98 do (
            try (result.opacity = amax 8.0 (alphaVal * 100.0)) catch ()
        )
        if emissiveCol != undefined do (
            try (result.selfIllumColor = emissiveCol) catch ()
            try (result.useSelfIllumColor = true) catch ()
        )
        result
    )

    fn convertMaterial source originals converted warnings previewFolder previewFiles depth:0 = (
        if source == undefined or depth > 8 do return undefined
        local index = findItem originals source
        if index > 0 do return converted[index]
        append originals source
        append converted source
        index = originals.count

        local kind = classOf source
        local kindName = kind as string
        local result = source
        -- 材质类型按属性判断（中文版 3ds Max 的类名是本地化的，如「_Corona物理材质」「Corona传统材质」）
        local isCoronaPhysical = hasProps source #(#baseTexmap, #baseRoughness, #metalnessMode)
        local isCoronaLegacy = (not isCoronaPhysical) and hasProps source #(#texmapDiffuse, #colorDiffuse, #reflectGlossiness)
        local isCoronaLight = hasProps source #(#emitlight, #texmap, #color)
        local isRaySwitch = hasProps source #(#gimtl, #directMtl)
        local isVRayMtl = hasProps source #(#texmap_diffuse, #reflection_glossiness)
        local isPhysicalMtl = hasProps source #(#base_color_map, #base_color)
        local isStandardMtl = classOf source == Standardmaterial

        if kind == MultiMaterial then (
            local slots = for material in source.materialList collect (convertMaterial material originals converted warnings previewFolder previewFiles depth:(depth + 1))
            local changed = false
            for slot = 1 to slots.count while not changed do changed = slots[slot] != source.materialList[slot]
            if changed do (
                local ids = source.materialIDList
                local usesSlotOrder = true
                for slot = 1 to ids.count while usesSlotOrder do usesSlotOrder = ids[slot] == slot
                result = copy source
                if usesSlotOrder then result.materialList = slots
                else (
                    -- The glTF exporter indexes the slot list directly, including for sparse face IDs.
                    local lastId = 1
                    for id in ids do lastId = amax lastId id
                    local fallback = slots[1]
                    for material in slots where material != undefined do (
                        fallback = material
                        exit
                    )
                    local byId = for id = 1 to lastId collect fallback
                    local names = for id = 1 to lastId collect ""
                    local enabled = for id = 1 to lastId collect true
                    for slot = 1 to ids.count where ids[slot] > 0 do (
                        byId[ids[slot]] = slots[slot]
                        names[ids[slot]] = source.names[slot]
                        enabled[ids[slot]] = source.mapEnabled[slot]
                    )
                    result.materialList = byId
                    result.materialIDList = for id = 1 to lastId collect id
                    result.names = names
                    result.mapEnabled = enabled
                )
            )
        ) else if kindName == "glTFMaterial" or hasProps source #(#baseColorMap, #alphaMode, #metalness) then (
            result = copy source
            result.doubleSided = true
        ) else if isRaySwitch then (
            -- Corona光线切换材质：优先用「直接可见」材质，否则用 GI 材质
            local inner = undefined
            try (if source.directMtlOn and source.directMtl != undefined do inner = source.directMtl) catch ()
            if inner == undefined do inner = try (source.gimtl) catch (undefined)
            if inner != undefined then result = convertMaterial inner originals converted warnings previewFolder previewFiles depth:(depth + 1)
        ) else if isProperty source #baseMtl then (
            local inner = if isProperty source #baseMtl then source.baseMtl else undefined
            if inner != undefined then result = convertMaterial inner originals converted warnings previewFolder previewFiles depth:(depth + 1)
        ) else if isProperty source #frontMtl or hasProps source #(#material1, #material2, #translucency) then (
            local inner = if isProperty source #frontMtl then source.frontMtl else (if isProperty source #material1 then source.material1 else undefined)
            if inner != undefined then result = convertMaterial inner originals converted warnings previewFolder previewFiles depth:(depth + 1)
        ) else if isProperty source #originalMaterial then (
            local inner = if isProperty source #originalMaterial then source.originalMaterial else undefined
            if inner != undefined then result = convertMaterial inner originals converted warnings previewFolder previewFiles depth:(depth + 1)
        ) else if isCoronaPhysical or isCoronaLegacy then (
            local physical = isCoronaPhysical
            local base = if physical then source.baseColor else source.colorDiffuse
            local level = if physical then source.baseLevel else source.levelDiffuse
            local mapEnabled = if physical then source.baseTexmapOn else source.texmapOnDiffuse
            local mapAmount = if physical then source.baseMapAmount else source.mapamountDiffuse
            local map = if physical then source.baseTexmap else source.texmapDiffuse
            local bitmap = undefined
            if mapEnabled and mapAmount > 0 and map != undefined do (
                bitmap = try (exportBitmap map previewFolder previewFiles) catch (undefined)
                if bitmap == undefined do (
                    local solid = solidMapColor map
                    if solid != undefined then base = solid else append warnings source.name
                )
            )
            local rough = if physical then (
                if source.roughnessMode == 0 then source.baseRoughness else (1.0 - source.baseRoughness)
            ) else (1.0 - source.reflectGlossiness)
            local metal = if physical then (if source.metalnessMode == 1 then 0.85 else 0.0) else 0.0
            local alphaVal = 1.0
            try (
                if physical and source.refractionAmount > 0.5 then alphaVal = amax 0.15 (1.0 - source.refractionAmount * 0.85)
                else if (not physical) and source.levelRefract > 0.5 then alphaVal = amax 0.15 (1.0 - source.levelRefract * 0.85)
            ) catch ()
            result = makeGltfMat source.name base level bitmap rough metal alphaVal:alphaVal
        ) else if isCoronaLight or kindName == "VRayLightMtl" then (
            local col = if isProperty source #color then source.color else (color 245 245 240)
            local tex = if isProperty source #texmap then source.texmap else undefined
            local bitmap = if tex != undefined then (try (exportBitmap tex previewFolder previewFiles) catch (undefined)) else undefined
            result = makeGltfMat source.name col 1.0 bitmap 0.5 0.0 emissiveCol:col
        ) else if isVRayMtl then (
            local base = try (source.diffuse) catch (color 170 170 170)
            local mapEnabled = try (source.texmap_diffuse_on) catch (true)
            local mapAmount = try (source.texmap_diffuse_multiplier) catch (100.0)
            local map = try (source.texmap_diffuse) catch (undefined)
            local bitmap = undefined
            if mapEnabled and mapAmount > 0 and map != undefined do (
                bitmap = try (exportBitmap map previewFolder previewFiles) catch (undefined)
                if bitmap == undefined do append warnings source.name
            )
            local gloss = try (source.reflection_glossiness) catch (0.5)
            local rough = 1.0 - gloss
            local metal = try (source.reflection_metalness) catch (0.0)
            local alphaVal = 1.0
            try (
                local refr = source.refraction
                local refrLum = (refr.r + refr.g + refr.b) / (3.0 * 255.0)
                if refrLum > 0.45 do alphaVal = amax 0.15 (1.0 - refrLum * 0.85)
            ) catch ()
            result = makeGltfMat source.name base 1.0 bitmap rough metal alphaVal:alphaVal
        ) else if isPhysicalMtl then (
            local base = try (source.base_color) catch (color 170 170 170)
            local mapEnabled = try (source.base_color_map_on) catch (true)
            local map = try (source.base_color_map) catch (undefined)
            local bitmap = undefined
            if mapEnabled and map != undefined do (
                bitmap = try (exportBitmap map previewFolder previewFiles) catch (undefined)
                if bitmap == undefined do append warnings source.name
            )
            local rough = try (source.roughness) catch (0.5)
            if isProperty source #roughness_inv and source.roughness_inv do rough = 1.0 - rough
            local metal = try (source.metalness) catch (0.0)
            local alphaVal = 1.0
            try (
                if source.transparency > 0.4 do alphaVal = amax 0.15 (1.0 - source.transparency * 0.85)
            ) catch ()
            result = makeGltfMat source.name base 1.0 bitmap rough metal alphaVal:alphaVal
        ) else if isStandardMtl then (
            local base = try (source.diffuse) catch (color 170 170 170)
            local mapEnabled = try (source.diffuseMapEnable) catch (true)
            local map = try (source.diffuseMap) catch (undefined)
            local bitmap = undefined
            if mapEnabled and map != undefined do (
                bitmap = try (exportBitmap map previewFolder previewFiles) catch (undefined)
                if bitmap == undefined do append warnings source.name
            )
            local rough = try (1.0 - (source.glossiness / 100.0)) catch (0.6)
            local alphaVal = try (source.opacity / 100.0) catch (1.0)
            result = makeGltfMat source.name base 1.0 bitmap rough 0.0 alphaVal:alphaVal
        ) else (
            -- 兜底转换其他未知第三方渲染器材质（如 Arnold / Redshift / Octane），避免 GLTF_Export 导出纯黑
            local base = color 165 168 172
            local bitmap = undefined
            for prop in #(#base_color, #baseColor, #diffuse, #diffuse_color, #colorDiffuse, #color) do (
                if isProperty source prop do (
                    local val = try (getProperty source prop) catch (undefined)
                    if classOf val == Color do (base = val; exit)
                )
            )
            for mprop in #(#base_color_shader, #base_color_map, #baseTexmap, #texmapDiffuse, #texmap_diffuse, #diffuseMap, #diffuse_map) do (
                if isProperty source mprop do (
                    local mval = try (getProperty source mprop) catch (undefined)
                    if mval != undefined do (
                        bitmap = try (exportBitmap mval previewFolder previewFiles) catch (undefined)
                        if bitmap != undefined do exit
                    )
                )
            )
            result = makeGltfMat source.name base 1.0 bitmap 0.65 0.0
        )

        converted[index] = result
        result
    )

    fn restoreExportState assignments previous saveRequired = (
        for assignment in assignments do assignment[1].material = assignment[2]
        restoreSelection previous
        setSaveRequired saveRequired
    )

    fn exportGeometry model warnings previewFolder previewFiles = (
        local meshes = for node in geometry where not node.isHiddenInVpt collect node
        if meshes.count == 0 do throw "当前场景没有可发送的可见模型。"
        local gltfExp = resolveGltfExporter()
        if gltfExp == undefined do throw "当前 3ds Max 缺少内置 glTF 导出器（需 3ds Max 2023 及以上版本）。您可以先保存场景，再直接把 .max 文件拖入 3SI 导入。"
        local previous = selection as array
        local saveRequired = getSaveRequired()
        local assignments = #()
        local originals = #()
        local converted = #()
        with undo off with redraw off (
            try (
                for node in meshes where node.material != undefined do (
                    local original = node.material
                    local replacement = convertMaterial original originals converted warnings previewFolder previewFiles
                    if replacement != original do (
                        append assignments #(node, original)
                        node.material = replacement
                    )
                )
                select meshes
                exportFile model #noPrompt selectedOnly:true using:gltfExp
            ) catch (
                restoreExportState assignments previous saveRequired
                throw()
            )
            restoreExportState assignments previous saveRequired
        )
    )

    fn removePreviewFiles folder model files = (
        if doesFileExist model do deleteFile model
        local log = model + ".log"
        if doesFileExist log do deleteFile log
        for entry in files where entry[2] != entry[1] do deleteFile entry[2]
        local directory = dotNetClass "System.IO.Directory"
        if directory.Exists folder do directory.Delete folder false
    )

    fn sendCurrentScene = (
        if maxFileName == "" or maxFilePath == "" do throw "请先保存一次 MAX 场景，再发送到 3SI。"

        local environment = dotNetClass "System.Environment"
        local file = dotNetClass "System.IO.File"
        local folder = environment.GetEnvironmentVariable "THREE_SI_3DS_MAX_INBOX"
        if folder == undefined or folder == "" do (
            local appData = environment.GetEnvironmentVariable "LOCALAPPDATA"
            if appData == undefined or appData == "" do throw "无法找到当前用户的本地应用数据目录。"
            folder = appData + "\\3SI-Bridge\\3dsMaxBridge"
        )
        (dotNetClass "System.IO.Directory").CreateDirectory folder
        local guid = (dotNetClass "System.Guid").NewGuid()
        local job = folder + "\\" + (guid.ToString "D")
        local model = job + ".glb"
        local previewModel = job + ".preview.glb"
        local previewFolder = job + ".textures"
        local manifest = job + ".json"
        local pending = manifest + ".pending"
        local original = maxFilePath + maxFileName
        local warnings = #()
        local previewFiles = #()
        local resized = 0

        try (
            exportGeometry model warnings undefined previewFiles
            if not doesFileExist model do throw "3ds Max 没有生成同步缓存，请检查场景和导出插件。"
            if getFileSize model < 20 do throw "3ds Max 生成了空的同步缓存。"
            if getFileSize model > (512 * 1024 * 1024) do (
                (dotNetClass "System.IO.Directory").CreateDirectory previewFolder
                warnings = #()
                exportGeometry previewModel warnings previewFolder previewFiles
                if not doesFileExist previewModel or getFileSize previewModel < 20 do throw "3ds Max 未能生成较小的同步缓存。"
                if getFileSize previewModel > (512 * 1024 * 1024) do throw "同步缓存超过 512 MiB。请在 Max 隐藏无需同步的楼层或物体后重试。"
                resized = (for entry in previewFiles where entry[1] != entry[2] collect entry).count
                file.Delete model
                file.Move previewModel model
                removePreviewFiles previewFolder previewModel previewFiles
            )

            local json = "{\"version\":1,\"source\":" + (jsonString original) + ",\"name\":" + (jsonString (getFilenameFile maxFileName)) + "}"
            file.WriteAllText pending json
            file.Move pending manifest
        ) catch (
            try (removePreviewFiles previewFolder previewModel previewFiles) catch ()
            if doesFileExist pending do deleteFile pending
            if doesFileExist model do deleteFile model
            throw()
        )
        #(warnings, resized)
    )

    on execute do (
        try (
            local outcome = sendCurrentScene()
            local warnings = outcome[1]
            local message = "场景已发送。3SI 打开后会自动接收。"
            if outcome[2] > 0 do message += "\n\n为控制同步大小，已将 " + (outcome[2] as string) + " 张预览贴图缩小至最长边 1024 像素。"
            if warnings.count > 0 do (
                message += "\n\n" + (warnings.count as string) + " 个材质的基础贴图缺失或为程序纹理，已自动使用安全基础色防发黑："
                for i = 1 to (amin warnings.count 6) do message += "\n• " + warnings[i]
                if warnings.count > 6 do message += "\n……"
            )
            messageBox message title:"3SI"
        ) catch (
            messageBox (getCurrentException()) title:"3SI · 发送失败"
        )
    )
)


-- 手动发送视口与 AI 建模是两个独立入口。默认不启动定时器、不读取连接配置。
global ThreeSI_Live
global ThreeSI_ViewTransfer
global ThreeSI_ViewTimer
global ThreeSI_BgCmdTimer
global ThreeSI_BgBusy = false
global ThreeSI_PluginFile = getSourceFileName()
global ThreeSI_LiveBridgeRollout
try (destroyDialog ThreeSI_LiveBridgeRollout) catch ()
try (dotNet.loadAssembly "System.Net.Http") catch ()

struct ThreeSI_LiveBridgeImpl
(
    utf8 = (dotNetClass "System.Text.Encoding").UTF8,
    regexClass = dotNetClass "System.Text.RegularExpressions.Regex",
    fileClass = dotNetClass "System.IO.File",
    pathClass = dotNetClass "System.IO.Path",
    convertClass = dotNetClass "System.Convert",
    envClass = dotNetClass "System.Environment",
    fn jsonEscape str = (
        if str == undefined do return ""
        local s = str as string
        s = substituteString s "\\" "\\\\"
        s = substituteString s "\"" "\\\""
        s = substituteString s "\r" "\\r"
        s = substituteString s "\n" "\\n"
        s = substituteString s "\t" "\\t"
        s
    ),

    fn jsonQuote str = ("\"" + (jsonEscape str) + "\""),
    fn readBridgeConfig = (
        local bridgeDir = envClass.GetEnvironmentVariable "THREE_SI_DCC_BRIDGE_DIR"
        if bridgeDir == undefined or bridgeDir == "" do (
            local localAppData = envClass.GetEnvironmentVariable "LOCALAPPDATA"
            if localAppData == undefined or localAppData == "" do return undefined
            bridgeDir = localAppData + "\\3SI-Bridge"
        )
        local configPath = bridgeDir + "\\dcc-bridge.json"
        if not (fileClass.Exists configPath) do return undefined
        local raw = fileClass.ReadAllText configPath utf8
        local portMatch = regexClass.Match raw "\"port\"\\s*:\\s*(\\d+)"
        local tokenMatch = regexClass.Match raw "\"token\"\\s*:\\s*\"([^\"]+)\""
        local pidMatch = regexClass.Match raw "\"pid\"\\s*:\\s*(\\d+)"
        if not (portMatch.Success and tokenMatch.Success and pidMatch.Success) do return undefined
        local bridgePort = portMatch.Groups.Item[1].Value as integer
        if bridgePort < 1 or bridgePort > 65535 do return undefined
        -- 进程已退出时，即使异常退出留下了配置，也不要连接旧端口。
        local ownerProcess = try ((dotNetClass "System.Diagnostics.Process").GetProcessById (pidMatch.Groups.Item[1].Value as integer)) catch (undefined)
        if ownerProcess == undefined do return undefined
        ownerProcess.Dispose()
        #("http://127.0.0.1:" + (bridgePort as string), tokenMatch.Groups.Item[1].Value)
    ),

    fn computeSafeCropRect w h = (
        local x = 0
        local y = 0
        local cw = w
        local ch = h
        if displaySafeFrames and renderWidth > 0 and renderHeight > 0 do (
            local targetAspect = (renderWidth as float) / (renderHeight as float)
            local vpAspect = (w as float) / (h as float)
            if vpAspect > targetAspect + 0.002 then (
                cw = amax 1 ((h * targetAspect + 0.5) as integer)
                x = amax 0 (((w - cw) / 2) as integer)
            ) else if vpAspect < targetAspect - 0.002 then (
                ch = amax 1 ((w / targetAspect + 0.5) as integer)
                y = amax 0 (((h - ch) / 2) as integer)
            )
        )
        #(x, y, cw, ch)
    ),

    fn captureViewportBase64 maxEdge:3840 = (
        local dib = gw.getViewportDib()
        if dib == undefined do throw "无法截取当前 3ds Max 视口画面。"
        local tempDir = pathClass.GetTempPath()
        local captureId = ((dotNetClass "System.Guid").NewGuid()).ToString "N"
        local rawPng = tempDir + "threesi_vp_" + captureId + ".png"
        local outFile = tempDir + "threesi_vp_" + captureId + ".jpg"
        local srcBmp = undefined
        local croppedBmp = undefined
        local scaledBmp = undefined
        local b64 = ""
        local finalW = dib.width
        local finalH = dib.height
        try (
            dib.filename = rawPng
            save dib
            close dib
            dib = undefined
    
            srcBmp = dotNetObject "System.Drawing.Bitmap" rawPng
            local w = srcBmp.Width
            local h = srcBmp.Height
            local rect = computeSafeCropRect w h
            local cx = rect[1]
            local cy = rect[2]
            local cw = rect[3]
            local ch = rect[4]
    
            local workBmp = srcBmp
            if cx > 0 or cy > 0 or cw < w or ch < h do (
                local cropRect = dotNetObject "System.Drawing.Rectangle" cx cy cw ch
                croppedBmp = srcBmp.Clone cropRect srcBmp.PixelFormat
                workBmp = croppedBmp
            )
            finalW = workBmp.Width
            finalH = workBmp.Height
    
            local longEdge = amax finalW finalH
            local targetBmp = workBmp
            if longEdge > maxEdge do (
                local scale = (maxEdge as float) / longEdge
                local nw = amax 1 ((finalW * scale + 0.5) as integer)
                local nh = amax 1 ((finalH * scale + 0.5) as integer)
                scaledBmp = dotNetObject "System.Drawing.Bitmap" workBmp nw nh
                targetBmp = scaledBmp
                finalW = nw
                finalH = nh
            )
    
            targetBmp.Save outFile (dotNetClass "System.Drawing.Imaging.ImageFormat").Jpeg
            local bytes = fileClass.ReadAllBytes outFile
            b64 = convertClass.ToBase64String bytes
        ) catch (
            if dib != undefined do try (close dib) catch ()
            if scaledBmp != undefined do scaledBmp.Dispose()
            if croppedBmp != undefined do croppedBmp.Dispose()
            if srcBmp != undefined do srcBmp.Dispose()
            if fileClass.Exists rawPng do fileClass.Delete rawPng
            if fileClass.Exists outFile do fileClass.Delete outFile
            throw()
        )
        if scaledBmp != undefined do scaledBmp.Dispose()
        if croppedBmp != undefined do croppedBmp.Dispose()
        if srcBmp != undefined do srcBmp.Dispose()
        if fileClass.Exists rawPng do fileClass.Delete rawPng
        if fileClass.Exists outFile do fileClass.Delete outFile
        #("data:image/jpeg;base64," + b64, finalW, finalH)
    ),

    fn getCameraJson width height = (
        local camNode = viewport.getCamera()
        local camName = if camNode != undefined then camNode.name else (viewport.getType() as string)
        local fov = try (viewport.getFOV()) catch (45.0)
        local invTM = inverse (viewport.getTM())
        local pos = invTM.row4
        local forward = -invTM.row3
        local target = pos + forward * 100.0
        "{" + \
            "\"name\":" + (jsonQuote camName) + "," + \
            "\"fov\":" + (fov as string) + "," + \
            "\"position\":[" + (pos.x as string) + "," + (pos.y as string) + "," + (pos.z as string) + "]," + \
            "\"target\":[" + (target.x as string) + "," + (target.y as string) + "," + (target.z as string) + "]," + \
            "\"width\":" + (width as string) + "," + \
            "\"height\":" + (height as string) + \
        "}"
    ),

    fn viewportPayload = (
        local captured = captureViewportBase64 maxEdge:3840
        local dataUrl = captured[1]
        local w = captured[2]
        local h = captured[3]
        local sceneName = if maxFileName != "" then (getFilenameFile maxFileName) else "未保存场景"
        local sourcePath = if maxFileName != "" then (maxFilePath + maxFileName) else ""
        local maxVer = ((maxVersion())[1] / 1000 + 1998) as string
        local payload = "{" + \
            "\"provider\":\"3ds-max\"," + \
            "\"version\":" + (jsonQuote ("3ds Max " + maxVer)) + "," + \
            "\"sceneName\":" + (jsonQuote sceneName) + "," + \
            "\"sourcePath\":" + (jsonQuote sourcePath) + "," + \
            "\"capabilities\":[\"manual-viewport\"]," + \
            "\"camera\":" + (getCameraJson w h) + "," + \
            "\"image\":" + (jsonQuote dataUrl) + \
        "}"
        payload
    ),

    fn handleCommand resp = (
        local idMatch = regexClass.Match resp "\"id\"\\s*:\\s*\"([a-f0-9-]{36})\""
        local actionMatch = regexClass.Match resp "\"action\"\\s*:\\s*\"([^\"]+)\""
        if (not idMatch.Success) or (not actionMatch.Success) do return false
        local cmdId = idMatch.Groups.Item[1].Value
        local action = actionMatch.Groups.Item[1].Value
        local resultJson = "{\"ok\":true,\"data\":null}"
        try (
            case action of (
                "get_scene_info": (
                    local items = ""
                    local count = amin objects.count 100
                    for i = 1 to count do (
                        local obj = objects[i]
                        if i > 1 do items += ","
                        local sz = [0, 0, 0]
                        try (sz = obj.max - obj.min) catch ()
                        local pos = [0, 0, 0]
                        try (pos = obj.pos) catch ()
                        local matName = if obj.material != undefined then obj.material.name else ""
                        items += "{" + \
                            "\"name\":" + (jsonQuote obj.name) + "," + \
                            "\"type\":" + (jsonQuote ((classOf obj) as string)) + "," + \
                            "\"size\":[" + (sz.x as string) + "," + (sz.y as string) + "," + (sz.z as string) + "]," + \
                            "\"position\":[" + (pos.x as string) + "," + (pos.y as string) + "," + (pos.z as string) + "]," + \
                            "\"material\":" + (jsonQuote matName) + \
                        "}"
                    )
                    local sceneName = if maxFileName != "" then (getFilenameFile maxFileName) else "未保存场景"
                    resultJson = "{\"ok\":true,\"data\":{\"sceneName\":" + (jsonQuote sceneName) + ",\"unitHint\":\"3ds Max MAXScript 使用当前系统单位(通常为mm或cm)\",\"objectCount\":" + (objects.count as string) + ",\"objects\":[" + items + "]}}"
                )
                "run_script": (
                    local b64Match = regexClass.Match resp "\"scriptB64\"\\s*:\\s*\"([A-Za-z0-9+/=]+)\""
                    if (not b64Match.Success) do throw "缺少建模脚本内容 (scriptB64)。"
                    local convertClass = dotNetClass "System.Convert"
                    local encodingClass = dotNetClass "System.Text.Encoding"
                    local scriptBytes = convertClass.FromBase64String b64Match.Groups.Item[1].Value
                    local scriptText = encodingClass.UTF8.GetString scriptBytes
                    local dangerMatch = regexClass.Match scriptText "(?i)\\b(DOSCommand|ShellLaunch|HiddenDOSCommand|deleteFile|removeDir|sysInfo)\\b"
                    if dangerMatch.Success do throw "脚本包含被禁止的系统命令。"
                    local execResult = undefined
                    undo "3SI Agent 建模" on (
                        execResult = execute scriptText
                    )
                    redrawViews()
                    local outStr = if execResult == undefined then "ok" else (execResult as string)
                    if outStr.count > 1500 do outStr = substring outStr 1 1500
                    resultJson = "{\"ok\":true,\"data\":{\"output\":" + (jsonQuote outStr) + ",\"objectCount\":" + (objects.count as string) + "}}"
                )
                default: (
                    resultJson = "{\"ok\":false,\"error\":\"暂不支持的指令：" + (jsonEscape action) + "\"}"
                )
            )
        ) catch (
            resultJson = "{\"ok\":false,\"error\":" + (jsonQuote (getCurrentException())) + "}"
        )
        #("/v1/dcc/commands/" + cmdId + "/result", resultJson)
    ),

    -- HttpClient 只负责网络传输。Max 场景、控件、脚本都留在界面定时器内操作。
    client = undefined,
    endpoint = "",
    sessionToken = "",
    job = undefined,
    jobKind = #idle,
    postContent = undefined,
    sessionId = ((dotNetClass "System.Guid").NewGuid()).ToString "D",
    clock = (dotNetClass "System.Diagnostics.Stopwatch").StartNew(),
    nextPoll = 0,
    retryAt = 0,
    retryDelay = 1000,

    fn releaseRequest = (
        if postContent != undefined do postContent.Dispose()
        postContent = undefined
        job = undefined
        jobKind = #idle
    ),

    fn disconnect = (
        if client != undefined do client.Dispose()
        client = undefined
        releaseRequest()
    ),

    fn connectClient = (
        if client == undefined do (
            local handler = dotNetObject "System.Net.Http.HttpClientHandler"
            handler.UseProxy = false
            handler.AllowAutoRedirect = false
            client = dotNetObject "System.Net.Http.HttpClient" handler
            client.Timeout = (dotNetClass "System.TimeSpan").FromSeconds 3.0
            client.DefaultRequestHeaders.Add "X-3SI-Bridge-Token" sessionToken
        )
    ),

    fn startPost route body kind = (
        postContent = dotNetObject "System.Net.Http.StringContent" body utf8 "application/json"
        jobKind = kind
        job = client.PostAsync (endpoint + route) postContent
    ),

    fn finishRequest = (
        -- 调用方已检查 IsCompleted。切勿在任务完成前读取 Result 或调用 Wait。
        if job.IsCanceled do throw "连接超时"
        if job.IsFaulted do (
            local failure = job.Exception
            throw "无法连接 3SI"
        )
        if jobKind == #poll then (
            local resp = job.Result
            releaseRequest()
            local reply = handleCommand resp
            if reply != false do startPost reply[1] reply[2] #reply
        ) else (
            local response = job.Result
            local succeeded = response.IsSuccessStatusCode
            response.Dispose()
            if not succeeded do throw "3SI 未接收数据"
            releaseRequest()
        )
        retryDelay = 1000
    ),

    fn pump = (
        if job != undefined and not job.IsCompleted do return ()
        local cfg = readBridgeConfig()
        if cfg == undefined do (
            disconnect()
            endpoint = ""
            sessionToken = ""
            return ()
        )
        -- 丢弃旧会话返回的命令。新进程无需等待上一轮的退避时间。
        if endpoint != cfg[1] or sessionToken != cfg[2] do (
            disconnect()
            endpoint = cfg[1]
            sessionToken = cfg[2]
            nextPoll = 0
            retryAt = 0
            retryDelay = 1000
        )
        local nowMs = clock.Elapsed.TotalMilliseconds
        if nowMs < retryAt do return ()
        connectClient()
        if job != undefined do finishRequest()
        if job != undefined do return ()

        if nowMs >= nextPoll do (
            nextPoll = nowMs + 800
            jobKind = #poll
            job = client.GetStringAsync (endpoint + "/v1/dcc/commands/next?provider=3ds-max&session=" + sessionId)
        )
    ),

    fn failed msg = (
        disconnect()
        retryAt = clock.Elapsed.TotalMilliseconds + retryDelay
        retryDelay = amin 16000 (retryDelay * 2)
        if retryDelay == 2000 do format "3SI: AI 建模连接失败，稍后重试 %\n" msg
    )
)

-- 只在点“同步当前视口”时截取一次，异步发送后立刻释放，不排队重发。
fn ThreeSI_EndTransfer = (
    if ThreeSI_ViewTimer != undefined do (
        ThreeSI_ViewTimer.Stop()
        ThreeSI_ViewTimer.Dispose()
        ThreeSI_ViewTimer = undefined
    )
    if ThreeSI_ViewTransfer != undefined do ThreeSI_ViewTransfer.disconnect()
    ThreeSI_ViewTransfer = undefined
)

fn ThreeSI_ViewTick sender args = (
    if ThreeSI_ViewTransfer == undefined or not ThreeSI_ViewTransfer.job.IsCompleted do return ()
    local err = undefined
    try (ThreeSI_ViewTransfer.finishRequest()) catch (err = getCurrentException())
    ThreeSI_EndTransfer()
    if err == undefined then (
        try (displayTempPrompt "已同步当前视口到 3SI" 2500) catch (format "3SI: 视口已同步。\n")
    ) else messageBox (err as string) title:"3SI · 视口同步失败"
)

fn ThreeSI_SendViewport = (
    if ThreeSI_ViewTransfer != undefined do return false
    try (
        ThreeSI_ViewTransfer = ThreeSI_LiveBridgeImpl()
        local cfg = ThreeSI_ViewTransfer.readBridgeConfig()
        if cfg == undefined do throw "请先打开 3SI Studio，再同步当前视口。"
        ThreeSI_ViewTransfer.endpoint = cfg[1]
        ThreeSI_ViewTransfer.sessionToken = cfg[2]
        ThreeSI_ViewTransfer.connectClient()
        ThreeSI_ViewTransfer.startPost "/v1/dcc/viewport" (ThreeSI_ViewTransfer.viewportPayload()) #sync
        ThreeSI_ViewTimer = dotNetObject "System.Windows.Forms.Timer"
        ThreeSI_ViewTimer.Interval = 100
        dotNet.addEventHandler ThreeSI_ViewTimer "Tick" ThreeSI_ViewTick
        ThreeSI_ViewTimer.Start()
    ) catch (
        local err = getCurrentException()
        ThreeSI_EndTransfer()
        messageBox (err as string) title:"3SI · 视口同步失败"
    )
)

fn ThreeSI_StopBridge = (
    if ThreeSI_BgCmdTimer != undefined do (
        ThreeSI_BgCmdTimer.Stop()
        ThreeSI_BgCmdTimer.Dispose()
        ThreeSI_BgCmdTimer = undefined
    )
    try (ThreeSI_Live.disconnect()) catch ()
    ThreeSI_Live = undefined
)

fn ThreeSI_BgPollTick sender args = (
    if ThreeSI_BgBusy or ThreeSI_BgCmdTimer == undefined do return ()
    ThreeSI_BgBusy = true
    try (
        if ThreeSI_PluginFile != undefined and ThreeSI_PluginFile != "" and not (ThreeSI_Live.fileClass.Exists ThreeSI_PluginFile) then (
            ThreeSI_StopBridge()
        ) else (
            ThreeSI_Live.pump()
            sender.Interval = if ThreeSI_Live.job != undefined then 100 else 800
        )
    ) catch (
        local msg = getCurrentException()
        sender.Interval = 800
        ThreeSI_Live.failed msg
    )
    ThreeSI_BgBusy = false
)

fn ThreeSI_ToggleModeling = (
    if ThreeSI_BgCmdTimer != undefined then (
        ThreeSI_StopBridge()
        messageBox "已关闭 AI 建模连接。" title:"3SI"
    ) else (
        ThreeSI_Live = ThreeSI_LiveBridgeImpl()
        ThreeSI_BgCmdTimer = dotNetObject "System.Windows.Forms.Timer"
        ThreeSI_BgCmdTimer.Interval = 800
        dotNet.addEventHandler ThreeSI_BgCmdTimer "Tick" ThreeSI_BgPollTick
        ThreeSI_BgCmdTimer.Start()
        messageBox "本次会话允许 3SI 读取场景信息并执行建模指令。再次点击可关闭。视口画面仍需手动同步。" title:"3SI · 已开启 AI 建模连接"
    )
)

-- 重新加载脚本时也关闭上一版残留的轮询。
ThreeSI_StopBridge()
ThreeSI_EndTransfer()

macroScript ThreeSI_LiveViewport
category:"3SI"
buttonText:"同步当前视口"
toolTip:"只发送当前视口画面到 3SI，不导出模型"
(
    on execute do ThreeSI_SendViewport()
)

macroScript ThreeSI_AIModeling
category:"3SI"
buttonText:"AI 建模连接"
toolTip:"开启或关闭 3SI 的 AI 建模指令，本次会话有效"
(
    on isChecked return (ThreeSI_BgCmdTimer != undefined)
    on execute do ThreeSI_ToggleModeling()
)

-- 2025+ CUI：宏表要求「宏名`分类」。各 ID 固定，用户改名或移动后仍可识别。
global ThreeSI_MenuId = "f2d69cf1-f770-4e8d-bcb2-765aace9889f"
global ThreeSI_SendId = "7e5a04d6-28f4-4725-84dd-cf0b414d130a"
global ThreeSI_LiveId = "bbcb04df-35cc-47e0-8cbd-407640544041"
global ThreeSI_AIId = "89da197e-a174-4dc8-8d31-c81e773c81b1"

fn ThreeSI_RegisterMenus = (
    local mgr = callbacks.notificationParam()
    local sub = mgr.GetMenuById ThreeSI_MenuId
    if sub == undefined do sub = mgr.mainMenuBar.CreateSubMenu ThreeSI_MenuId "3SI"
    if (mgr.GetMenuItemById ThreeSI_SendId) == undefined do (
        sub.CreateAction ThreeSI_SendId 647394 "ThreeSI_SendToStudio`3SI" title:"发送模型到 3SI"
    )
    if (mgr.GetMenuItemById ThreeSI_LiveId) == undefined do (
        sub.CreateAction ThreeSI_LiveId 647394 "ThreeSI_LiveViewport`3SI" title:"同步当前视口"
    )
    if (mgr.GetMenuItemById ThreeSI_AIId) == undefined do (
        sub.CreateAction ThreeSI_AIId 647394 "ThreeSI_AIModeling`3SI" title:"AI 建模连接"
    )
)

fn ThreeSI_InstallLegacyMenu = (
    if menuMan.registerMenuContext 0x3519a189 do (
        -- 升级旧版时只给已注册的插件菜单增加开关，不删用户项目。
        local existing = menuMan.findMenu "3SI"
        if existing != undefined do (
            existing.addItem (menuMan.createActionItem "ThreeSI_AIModeling" "3SI") -1
            menuMan.updateMenuBar()
            return true
        )
        local mainMenu = menuMan.getMainMenuBar()
        local threesiMenu = menuMan.createMenu "3SI"
        threesiMenu.addItem (menuMan.createActionItem "ThreeSI_SendToStudio" "3SI") -1
        threesiMenu.addItem (menuMan.createActionItem "ThreeSI_LiveViewport" "3SI") -1
        threesiMenu.addItem (menuMan.createActionItem "ThreeSI_AIModeling" "3SI") -1
        mainMenu.addItem (menuMan.createSubMenuItem "3SI" threesiMenu) (mainMenu.numItems() - 1)
        menuMan.updateMenuBar()
    )
)

callbacks.removeScripts id:#ThreeSI_StudioBridge
callbacks.addScript #preSystemShutdown "ThreeSI_StopBridge(); ThreeSI_EndTransfer()" id:#ThreeSI_StudioBridge
if (maxVersion())[1] >= 27000 then (
    callbacks.addScript #cuiRegisterMenus ThreeSI_RegisterMenus id:#ThreeSI_StudioBridge
    if (getMaxscriptStartupState #startupScriptsLoading) or (getMaxscriptStartupState #startupScriptsLoaded) then (
        -- 手动运行或单文件旧安装位置才可能错过注册事件，仅在缺入口时重载当前配置。
        try (
            local mgr = maxOps.GetICuiMenuMgr()
            if (mgr.GetMenuById ThreeSI_MenuId) == undefined or (mgr.GetMenuItemById ThreeSI_SendId) == undefined or (mgr.GetMenuItemById ThreeSI_LiveId) == undefined or (mgr.GetMenuItemById ThreeSI_AIId) == undefined do (
                if not (mgr.LoadConfiguration (mgr.GetCurrentConfiguration())) do format "3SI: 请重新加载当前菜单配置。\n"
            )
        ) catch (format "3SI: 菜单加载失败 %\n" (getCurrentException()))
    )
) else (
    ThreeSI_InstallLegacyMenu()
)
