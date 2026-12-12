const option = (label, injectText = label) => ({ label, injectText });

const spaceList = [
  ['living_room', '客厅'],
  ['dining_room', '餐厅'],
  ['kitchen', '厨房'],
  ['living_dining_room', '客餐厅'],
  ['bedroom', '卧室'],
  ['secondary_bedroom', '次卧'],
  ['kids_room', '儿童房'],
  ['bright_bathroom', '明卫生间'],
  ['dark_bathroom', '暗卫生间'],
  ['tea_room', '茶室'],
  ['multi_entertainment_room', '多功能娱乐空间'],
  ['study_room', '书房'],
];

const styleList = [
  ['modern_minimal', '现代极简', '强调简洁的空间秩序与利落线条，弱化多余装饰，整体克制纯粹，空间干净高级。'],
  ['cream_style', '奶油风', '整体柔和温润，色彩轻盈舒适，细节自然细腻，空间温暖治愈。'],
  ['natural_wood', '原木风', '强调自然温润的空间气质，保留朴素舒适的生活感，细节轻松松弛，空间清新耐看。'],
  ['italian_minimal', '意式极简', '强调高级比例与克制表达，线条简洁利落，空间精致大气，整体低调高级。'],
  ['wabi_sabi', '侘寂风', '强调朴素自然与留白感，弱化装饰性表达，保留安静克制的空间气质，空间松弛宁静。'],
  ['mid_century', '中古风', '保留复古气质与艺术感，强调温暖沉稳的空间表达，细节具有生活品味，空间耐看有层次。'],
  ['modern_luxury', '轻奢现代', '强调精致感与都市气质，整体优雅利落，细节高级但不过度繁复，空间时尚大气。'],
  ['new_chinese', '新中式', '保留东方气韵与雅致秩序，表达含蓄克制的空间美感，细节素雅安静，空间沉稳端正。'],
  ['modern_light_french', '现代轻法式', '保留法式优雅比例与柔和弧线，弱化繁复装饰，细节精致轻盈，空间干净优雅。'],
];

const spaceStylePrompts = Object.fromEntries(spaceList.map(([, spaceLabel]) => [
  spaceLabel,
  Object.fromEntries(styleList.map(([, styleLabel, stylePrompt]) => [
    styleLabel,
    `${styleLabel}${spaceLabel}，${stylePrompt}`,
  ])),
]));

spaceStylePrompts['客厅']['现代轻法式'] = '现代轻法式客厅，保留法式优雅比例与柔和弧线，弱化繁复装饰，精致的艺术摆件，空间干净精致。';
spaceStylePrompts['卧室']['奶油风'] = '奶油风卧室，整体柔和温润，色彩轻盈舒适，细节细腻自然，空间温暖治愈。';

export const promptConfig = {
  spaces: Object.fromEntries(spaceList.map(([key, label]) => [key, option(label)])),
  styles: Object.fromEntries(styleList.map(([key, label, injectText]) => [key, option(label, injectText)])),
  spaceStylePrompts,
  aliases: {
    generationModes: {
      space_with_material_board: 'normal_render',
      material_board_only: 'normal_render',
    },
    spaces: {
      bathroom: 'bright_bathroom',
      closed_cinema_room: 'multi_entertainment_room',
    },
    styles: {
      quiet_luxury: 'modern_luxury',
      high_contrast_hotel: 'modern_luxury',
    },
    lighting: {
      overcast_diffuse: 'soft_warm',
      north_window_light: 'transparent_bright',
      sheer_curtain_sunlight: 'warm_healing',
      direct_sunlight: 'transparent_bright',
      mixed_warm_accent: 'warm_healing',
      full_artificial: 'refined_restrained',
    },
    exteriorViews: {
      urban_highrise: 'city_skyline',
      street_view: 'street_trees',
    },
  },
  lighting: {
    warm_healing: option('温暖治愈', '整体氛围温暖治愈，光线柔和，色彩低饱和，空间充满舒适安心感。'),
    quiet_relaxed: option('安静松弛', '空间氛围安静松弛，设计克制自然，留白充足，没有压迫感。'),
    transparent_bright: option('通透明亮', '空间通透明亮，大面积采光，浅色材质增强开阔感。'),
    refined_restrained: option('高级克制', '整体氛围高级克制，弱化复杂装饰，通过材质、比例和光影塑造高级感。'),
    lifestyle: option('生活方式感', '空间具有生活方式感，有书籍、绿植、软装摆件和自然居住细节。'),
    cool_refined: option('清冷高级', '空间氛围清冷高级，冷灰色调为主，线条利落，整体干净理性。'),
    soft_warm: option('柔和温润', '空间氛围柔和温润，材质细腻，光线自然，色彩过渡舒适。'),
    quiet_zen: option('静谧禅意', '空间静谧禅意，低饱和色彩，自然材质，整体安静克制。'),
    delicate_elegant: option('精致优雅', '空间精致优雅，软装细节考究，色彩柔和，比例协调。'),
    natural_comfort: option('自然舒适', '空间自然舒适，浅木色、柔软织物与自然光结合，居住感强。'),
  },
  exteriorViews: {
    none: option('不指定外景', ''),
    city_skyline: option('城市天际线', '窗外可见城市天际线，远处高楼轮廓清晰，增强都市高级感。'),
    garden_greenery: option('庭院绿植景观', '窗外可见庭院绿植景观，树影自然映入室内，室内外衔接柔和。'),
    mountain_view: option('山景', '落地窗外可见远处山景，山体轮廓柔和，空间充满自然静谧感。'),
    lake_view: option('湖景', '窗外可见平静湖面，柔和天光反射进室内，空间安静开阔。'),
    sea_view: option('海景', '窗外可见开阔海景，海面与天空自然衔接，空间通透高级。'),
    city_night: option('城市夜景', '窗外可见城市夜景灯光，室内暖光与窗外灯火形成层次对比。'),
    rainy_window: option('雨天窗景', '窗外是雨天朦胧景色，玻璃上有轻微雨痕，室内氛围安静而有情绪感。'),
    forest_view: option('森林景观', '窗外可见自然森林景观，绿意包围空间，室内氛围自然治愈。'),
    bamboo_view: option('竹林景观', '窗外可见安静竹林，光影透过竹叶洒入室内，空间清雅安静。'),
    street_trees: option('街道树影', '窗外可见街道树影，阳光透过树叶进入室内，增加自然生活感。'),
  },
  generationModes: {
    normal_render: option('首张效果图', '输出一张完整的实景空间摄影照片。以当前结构图组锁定空间关系、透视关系、画面构图和主要体块关系；以用户的渲染提示词控制风格、光影、外景与画面完成度；以局部 Mask 模块精准控制材质。'),
    same_space_angles: option('同空间不同角度', '为同一个空间生成当前新机位的效果图。以当前 3D 构图参考和结构图锁定机位、透视、画面裁切、空间结构和物件位置。保持同一空间的设计、材质与灯光连续；依据当前机位重新表现遮挡、阴影和反射。用户明确提出的调整按其指定范围执行。'),
    same_style_spaces: option('同风格不同空间', '当前任务为：同一个风格下的不同空间生成。以当前结构图组锁定目标空间的结构关系、透视关系、镜头方向、画面构图和主要体块关系；以用户的渲染提示词统一整体设计语言、审美方向、色彩气质、自然光影和摄影完成度。当前目标空间可以与风格参考图不是同一个功能空间，但不得复制风格参考图中的户型结构、家具布局或具体装饰内容。'),
    custom_prompt: option('自定义提示词', '使用用户自填提示词作为主提示词，不拼接空间、风格、氛围等预设词库；仍保持 3D 结构锁定和全局负面约束。'),
  },
  hardMaterials: {
    paint: option('涂料类', '硬装材质以涂料类为主，保持参考图的整体材质方向和空间视觉关系。'),
    wood: option('木质类', '硬装材质以木质类为主，保持参考图的整体材质方向和空间视觉关系。'),
    stone: option('石材类', '硬装材质以石材类为主，保持参考图的整体材质方向和空间视觉关系。'),
    tile: option('瓷砖类', '硬装材质以瓷砖类为主，保持参考图的整体材质方向和空间视觉关系。'),
    cement_texture: option('水泥肌理类', '硬装材质以水泥肌理类为主，保持参考图的整体材质方向和空间视觉关系。'),
    metal: option('金属类', '硬装材质以金属类为主，保持参考图的整体材质方向和空间视觉关系。'),
    glass: option('玻璃类', '硬装材质以玻璃类为主，保持参考图的整体材质方向和空间视觉关系。'),
    upholstered_wall: option('软包壁布类', '硬装材质以软包壁布类为主，保持参考图的整体材质方向和空间视觉关系。'),
    special_material: option('特殊材质', '硬装材质以特殊材质为主，保持参考图的整体材质方向和空间视觉关系。'),
  },
  hardFinishes: {
    matte: option('哑光', '表面呈现哑光效果，控制材质反光程度和表面触感表现。'),
    soft_sheen: option('柔光', '表面呈现柔光效果，控制材质反光程度和表面触感表现。'),
    semi_gloss: option('半亮光', '表面呈现半亮光效果，控制材质反光程度和表面触感表现。'),
    gloss: option('亮光', '表面呈现亮光效果，控制材质反光程度和表面触感表现。'),
    mirror: option('镜面', '表面呈现镜面效果，控制材质反光程度和表面触感表现。'),
    frosted: option('磨砂', '表面呈现磨砂效果，控制材质反光程度和表面触感表现。'),
    fine_texture: option('细腻肌理', '表面呈现细腻肌理效果，控制材质反光程度和表面触感表现。'),
    rough_texture: option('粗粝肌理', '表面呈现粗粝肌理效果，控制材质反光程度和表面触感表现。'),
    brushed: option('拉丝质感', '表面呈现拉丝质感效果，控制材质反光程度和表面触感表现。'),
    translucent: option('半透明', '表面呈现半透明效果，控制材质反光程度和表面触感表现。'),
  },
  hardTextures: {
    no_visible_texture: option('无明显纹理', '纹理表现为无明显纹理，保持材质纹理自然协调，不要出现过度夸张或失真的纹理效果。'),
    fine_grain: option('细腻纹理', '纹理表现为细腻纹理，保持材质纹理自然协调，不要出现过度夸张或失真的纹理效果。'),
    natural_grain: option('自然纹理', '纹理表现为自然纹理，保持材质纹理自然协调，不要出现过度夸张或失真的纹理效果。'),
    visible_grain: option('明显纹理', '纹理表现为明显纹理，保持材质纹理自然协调，不要出现过度夸张或失真的纹理效果。'),
    rugged_grain: option('粗犷纹理', '纹理表现为粗犷纹理，保持材质纹理自然协调，不要出现过度夸张或失真的纹理效果。'),
    reduce_texture: option('弱化纹理', '纹理表现为弱化纹理，保持材质纹理自然协调，不要出现过度夸张或失真的纹理效果。'),
    enhance_texture: option('增强纹理', '纹理表现为增强纹理，保持材质纹理自然协调，不要出现过度夸张或失真的纹理效果。'),
    finer_texture: option('纹理更细', '纹理表现为纹理更细，保持材质纹理自然协调，不要出现过度夸张或失真的纹理效果。'),
    even_texture: option('纹理更均匀', '纹理表现为纹理更均匀，保持材质纹理自然协调，不要出现过度夸张或失真的纹理效果。'),
  },
  weatherTime: {},
  artificialLights: {},
  cameraQualities: {},
  suffixPolicies: {},
  globalNegative: '不要改变原始空间结构、主要布局、空间比例、透视方向和主要体块关系；不要逐件复制参考图中的家具、硬装、软装或装饰物；不要出现材质失真、强反光、粗大纹理、不合理拼接、过曝、死黑、低清晰度、卡通化或塑料感。',
  sameSpaceNegative: '不要改变当前 3D 机位、空间结构、布局或原有物件位置。不要把仅出现在旧图、当前模型没有的家具或装饰物搬入新画面。避免材质失真、不自然的高光、粗大纹理、不合理拼接、过曝、死黑、低清晰度、卡通化或塑料感。',
};

export const DEFAULT_PROMPT_SELECTIONS = {
  generationMode: 'normal_render',
  space: 'living_room',
  style: 'modern_light_french',
  lighting: 'warm_healing',
  weatherTime: '',
  exteriorView: 'none',
  artificialLight: '',
  cameraQuality: '',
  suffixPolicies: [],
};
