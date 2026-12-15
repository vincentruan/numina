# CC / Claude Code 实施任务：Numina Knowledge Atlas V5
## CSS 3D + HTML + SVG 全量替换旧知识宇宙实现

### 0. 用户授权、目标与边界

用户已经多次试验 Blender、Three.js、WebGPU、GLB 的知识宇宙方案，视觉效果不满意。现明确授权对该功能进行全量重构，不考虑旧视觉实现的兼容，清理 V1–V4 历史视觉代码及无引用资产。本次不再使用真正三维模型，不创建 renderer、canvas、camera、raycaster 或独立 WebGL/WebGPU 循环。

目标是将 **童话知识星图** 变成 Numina 儿童端真实功能：A 学科宇宙 → B 当前学科课程/知识结构 → C 当前知识点学习浮岛。使用 SVG 原创矢量插画表达物体体积、地形、建筑和语义道具，用 CSS 透视和小幅运动表达深度，用 HTML 原生按钮呈现真实节点、进度、锁定/解锁、选择和挑战。原始参考图及用户提供的历史运行截图仍为视觉方向。

本包已提供实际可运行的共用 JS 核心、Vue 封装、CSS、48 个原创 SVG 插画和离线 HTML 原型，并在 Chromium 中实际验证原型。**原型数据不是 Numina 数据。** 当前未读取最新本机仓库源码，未完成路由、业务适配、应用框架整合或旧文件删除；这些是本次 CC 必须完成的实施工作。不能只复制资产、打开 demo 或汇报计划。

执行前读取适用 AGENTS.md、git status、当前分支、现有子应用 package.json、路由、主题、学习 API/Pinia 与现有未提交修改。保留用户工作，不 reset/stash/clean，不擅自提交或推送。用户授权删除本功能废弃视觉实现，但不授权盲删其它功能共享代码、依赖或数据。

### 1. 新架构与交付文件

唯一视觉 feature 目录：
`frontend/apps/child/src/features/knowledge-atlas/`

- `KnowledgeAtlas.vue`：现有 Vue 应用唯一星图正文入口。创建/销毁 DOM 控制器并传递真实业务事件。没有 AppShell、标题栏、返回按钮或底部导航。
- `types.ts`：`AtlasSnapshot`、`AtlasNode`、`AtlasHandlers`、学科与教学道具 key；与业务层唯一契约。
- `runtime.mjs` / `runtime.d.mts`：原生 DOM 渲染、CSS 视口、节点点击、状态、分页、资源与监听生命周期。SVG 插入只来自本地可信 artwork 白名单；业务文本转义，ID 作为字符串匹配；无任意用户 HTML 注入。
- `layout.mjs`：纯 CSS 像素布局、空间安全区、分页、C 关卡坐标、当前页关系、准入检查。
- `art.mjs` / `art.d.mts`：由 SVG 源生成的自包含插画库，按实例重新命名 SVG 渐变 ID，避免同图多次插入冲突。
- `atlas.css`：feature 范围内的空间效果、舞台、按钮、锁定/完成状态、动画及 reduced-motion。
- `index.ts`：公共出口。

设计源及独立验收：
`docs/knowledge-atlas-v5/`
- `svg-source/*.svg`：48 个可直接编辑的原始插画。
- `build-demo.mjs`：Node 脚本，从 SVG 源重新生成 art.mjs 及同一 runtime 的原型。
- `knowledge-atlas-demo.html`：单文件、无 CDN、无外部资产、可直接打开的独立原型。仅用于视觉和交互审核，不能作为正式 route iframe 或产品实现。
- `demo-fixtures.mjs` / `demo-shell.html` / `demo-shell.css`：原型外壳和示例数据，禁止生产导入。
- `layout-smoke.mjs` / `browser-smoke.py`：独立测试。
- `browser-screenshots.png` / `screenshots/`：独立原型的实际 Chromium 截图。
- `BROWSER_VALIDATION.json`：测试记录。
- `README.md`：安装、运行与技术边界。

新功能不应 import 旧 UniverseScene、UniverseSceneBuilder、UniverseHud、AtlasEngine、renderer、旧 GLB 资源或旧视觉 store。可以按照实际仓库 Vue/TypeScript/Vite 规范调整新实现（例如将 mjs 转成 ts），但必须维持相同运行时行为及原型一致的视觉设计，不要把所有新代码重新塞进旧巨大组件。不要安装额外动画库或重建图谱引擎。

### 2. 先建立真实业务适配器，再切换页面

在本机定位儿童端学习入口、三层导航及真实 API。重点检查 `/learning`、`/learning/castle-3d` 等既有路由（名称和路径以本机实际为准）、首页学习入口、原 `LearningCastle3DPage.vue`、旧知识图谱的数据映射、进度/挑战/练习路由。
建立或重写真实 route page，建议 `KnowledgeAtlasPage.vue` 与 `useKnowledgeAtlas.ts`（遵循项目实际命名）。只负责业务请求、路由、真实节点层级、挑战准入和 AppShell 标题；不是视觉渲染器。

接入示例（名称只是示意，必须改成本机真实 handler）：

```vue
<template>
  <div class="knowledge-atlas-page">
    <KnowledgeAtlas
      :snapshot="snapshot"
      @title="setAppShellTitle"
      @activate="activateRealNode"
      @challenge="launchRealStage"
      @retry="reloadRealData"
    />
  </div>
</template>
<style scoped>
.knowledge-atlas-page {
  flex: 1 1 auto;
  min-height: 0;
  min-width: 0;
  width: 100%;
  display: flex;
  overflow: hidden;
}
</style>
```

`AtlasSnapshot` 的契约：

```ts
type Level = 'A' | 'B' | 'C'
interface AtlasSnapshot {
  key: string                 // 当前层级+真实父节点的稳定标识
  level: Level
  title: string               // 宿主唯一标题
  nodes: readonly AtlasNode[] // 当前层真实节点，不含子孙
  edges?: readonly {source:string;target:string}[]
  selectedId?: string
  subject?: SubjectKey
  topic?: TopicKey
  progress?: {done:number;total:number;label?:string}
  canChallenge?: boolean
  challengeLabel?: string
  loading?: boolean
  error?: string
}
```

所有 ID 必须来自真实业务主键（若原始为数字，可确定性转 string 并保留反向映射），禁止使用模型名、视觉索引或页码当 ID。`key` 不因进度变化而变化；切换父节点或层级时更新。`status` 从真实状态映射为 locked/available/complete。没有进度就省略 progress，不能伪造 0%、Lv 或解锁状态。分数只能由业务提供，不能由 CSS 节点位置推断。`canChallenge` 由业务授权、锁定、当前真实关卡及运行状态共同决定。模型、标签、键盘均同一个 handler；宿主应再次验证当前层、ID、权限和锁定条件，客户端视觉 gate 不能替代后端准入。
错误/请求竞态由宿主负责：取消旧请求或 generation token，避免迟到数据重新切回上一层。保留 loading/error/retry、鉴权、当前学习流程、重试和原有练习入口。点击 challenge 必须触发真实练习，不得导入 demo 的模拟完成逻辑。

### 3. A / B / C 三层场景和数据组织

A：我的知识宇宙
- 顶层仅真实学科。8 学科在 500×812 原型使用中心/侧翼星图构图；375 宽或更小采用可读双列，超出容量分页；宽屏多列。
- 学科图片：语文书本、英语 ABC、数学地球、道法天平、体育球场、美术调色盘、社会学校、科技天文台。
- 优先由稳定学科 key 选择 artwork；按名称匹配仅用于无法得到稳定 key 的情况。未知学科可使用通用发现岛，真实标签必须保留。
- 星轨为环境装饰，不声称是学科之间的前置依赖。学科等级/掌握度使用真实字段。
- 点击任意可用学科 → B 当前学科。不得递归把下级课程节点混绘进 A。

B：当前学科知识结构
- 只展示真实当前一层课程、主题或知识域，保持课程原有层级和顺序；如果原业务层级超过三级，B 可以在相同视觉层内按真实子层递进，`key` / route history 随父节点变化，只有实际可进入学习关卡的节点才转 C。不要强行压扁多层课程数据。
- 手机最多 5 个可见节点，足够高度时采用 2/1/2 中心构图；更多节点分页，短屏自动减量，桌面最多 8。
- 关系线只来自真实当前页可见边，去重并上限 8 条以控制拥挤；隐藏边不代表业务依赖被删除。若没有真实关系不画语义边。不得凭顺序制造前置关系。
- 专属数学道具：整数、小数、分数、百分数、比例、几何、测量、概率；其它科目有阅读、语言、实验、音乐、地图等资产。未知主题回退到对应学科或通用插画，不用 123 充当所有主题。
- 进度栏由真实当前学科/知识域进度决定。若业务进度语义不是“已完成/总数”，adapter 应提供正确 label/计量方式，必要时调整契约，禁止错误地将掌握率解释为已完成课程数。
- 点击知识点进入下一层或 C；locked 不能进入受限内容。

C：当前知识点学习浮岛
- 主岛 SVG 与关卡建筑、教学道具完全独立。按当前页真实关卡数量组合。只有难度 0 时一座建筑，不制造“基础/进阶/挑战”三阶段；两项两座；三项三座；超过三项分页。
- `stage-world` 插画提供岩层、草地、花草、瀑布、学习伙伴；独立 cottage/pavilion/portal 以 `stageAnchors()` 定位。
- topic prop 独立：比例天平、分数饼图、小数 0.1、百分数 % 等。当前学科若非数学，选真实语义或学科道具。不要固定分数饼图。
- 关卡按钮贴合建筑，无相机投影、拾取和标签坐标换算；选中状态为青色光圈和标签；完成/锁定使用不同图标和可访问状态。步道只是视觉连接，不声称某条是业务前置条件。
- 只有真实可用且在当前页的 `selectedId`、且 host `canChallenge=true` 时允许开始挑战。分页后不得误启动隐藏关卡。保留真实进度刷新与服务器解锁。

### 4. 应用外壳、主题及路由

AppShell 唯一管理顶部标题栏、返回按钮、全局底部五项导航、主题 token、状态栏/安全区。使用现有路由 meta、title store 或 slot，按本机真实架构完成。标题 A 为「我的知识宇宙」，B/C 为真实学科/知识点；不同时绘制 AppShell 和页面内部 header。取消旧放大缩小、指南针、全屏、reset toolbar；CSS 3D 只是小幅透视和分层，不支持任意旋转，也不需要 3D 相机控制。
返回 C→B 当前父层→A→原应用来源；按项目 router 约定支持浏览器 back/forward、深链接、刷新恢复。现有旧 URL 若仍是入口，可重定向/别名到新 page，不加载旧视觉代码。全局导航颜色、图标和选中态沿用真实应用，不复制原型外壳。组件占用 shell 分配的正文 flex 高度，min-height:0，禁止 `100vh`、重复扣 header/footer 或全屏 fixed 覆盖导航。
`atlas.css` 的局部童话配色是正文美术，不是全局主题。按钮与主题 token 接口如需适配，可在 `.nka-root` 内覆写 token，不污染其它页面。

### 5. CSS 3D/SVG 视觉与性能原则

保留 CSS perspective + preserve-3d + translateZ 的小幅分层，但不要旋转整个页面或标签。真实点击区域是 HTML button；SVG 仅作可信美术，aria-hidden。外层裁剪与背景、装饰层和透视子树分离，避免把 opacity/filter/overflow:hidden 加到 preserve-3d 祖先。参考 W3C CSS Transforms 2 / MDN transform-style。
SVG 使用渐变、软阴影、岩石分面、前后植被、暖色高光、连续草地边缘实现 2.5D。已有 48 张源图可直接修改；不要回退 Blender/GLB 或将旧 screenshot 贴成一张图。每次修改 `svg-source` 后运行 `node docs/knowledge-atlas-v5/build-demo.mjs`，同步正式 artwork 模块及原型。注意 `__P__` 渐变 ID 命名模板，禁止多实例全局 ID 碰撞。新 SVG 必须为自有/授权静态源码，不插入用户提交的 SVG/HTML 或外部 script。
动画仅 CSS transform/opacity（云、星光、岛屿漂浮、星星伙伴、选中光圈），瀑布用 SVG stroke-dashoffset。尊重 reduced-motion、页面不可见暂停。无 renderer、canvas、自建 requestAnimationFrame、逐帧全局图谱计算。状态更新应尽量复用艺术 DOM（已提供），调整视口才重新计算布局；超窄或超矮屏可回退 HTML 学习列表。避免过多滤镜、模糊、大面积持续重绘。
验收必须区分“没有 WebGPU API 依赖”与“完全不使用 GPU”：浏览器本身可能用 GPU 合成 CSS transforms，这是正常的。

### 6. 清理 V1–V4 历史实现：必须落实

先完成 V5 新 route/page/adapter 与真实功能回归，再以 `rg`、路由、import/export、测试、资源引用及 git diff 检查旧代码。候选列表不是假定存在的实际文件：
- V1/V2 `UniverseScene.vue`、`UniverseSceneBuilder.ts`、`UniverseHud.vue`、`UniverseMotion.ts`、`NuminaAssetRuntime.ts`，视觉专用 useSceneLifecycle、旧相机/拾取/特效、旧视觉数据映射和相应测试。
- V3 `components/learning/knowledgeUniverse/storybook/` 下 `Storybook*` 与旧 CSS。
- V4 `src/features/knowledge-universe/` 下 `UniverseAtlas.vue`、`AtlasEngine.ts`、`renderer.ts`、`assets.ts`、`contract.ts`、`layout.ts` 等旧实现（不要误删 V5 `knowledge-atlas/`）。
- 原 `LearningCastle3DPage.vue`：如为 canonical route，重写成新 adapter page，或由新 page 替换并删除旧 page。`universeData.ts` 若承担真实 API/数据映射，迁移必要业务逻辑后再删除旧视觉部分。
- V1–V4 `public/assets/3d/numina/`、`numina-storybook/`、`numina-universe-v4/` 及其它已无引用的 GLB/PNG/材质、旧图谱相关 feature flags、旧截图/过时说明、视觉构建脚本及测试。
- 检查 `three`、`@types/three`、WebGPU/GLTF loader、Rapier、Cytoscape 等依赖是否仍被同一 app 的其它功能或 workspace 使用。仅当确认无其它引用时才从该 package 移除并按仓库方式更新 lockfile，不能因本功能弃用而误删共享依赖。
- 不保留旧 renderer 作为 fallback。极短/窄屏使用 V5 自己的 HTML 列表。旧入口统一指向 V5。
- 不执行无范围的 `rm -rf` / `git clean`。以实际引用证据逐项清理，保留用户未提交修改。报告删除项、仍共享的文件和依赖及其理由。

### 7. 测试与验收

原型已经实际用 Chromium 测过 320×640、375×812、500×812、768×420、1024×768，验证 8 学科与 12 示例数学主题完整分页可达、C 单/三关卡、锁定、模拟完成与进度、返回、无标签重叠/裁切、零 canvas、无 JS page error；纯 JS 布局测试覆盖 4528 页级场景；48 SVG XML/渐变引用通过。正式 Numina 不能直接继承这些测试结论，必须本机实际运行。

独立测试：
```
node docs/knowledge-atlas-v5/build-demo.mjs
node docs/knowledge-atlas-v5/layout-smoke.mjs
# 可选：Python Playwright 已安装时
CHROMIUM_PATH=/path/to/chromium python docs/knowledge-atlas-v5/browser-smoke.py
```

运行项目真实 typecheck/lint/unit test/build scripts；适配 Vue SFC、mjs 声明、现有 AppShell 和路由。利用已有 Playwright/Vitest 写真实业务 integration tests：
- A/B/C 数据层级、全部节点可达、父节点返回、刷新/深链接，真实进度与练习进入；
- 当前页 edge、学科/知识道具映射；C 单/双/三/超过三关卡；locked/selected/canChallenge；服务端拒绝后正确反馈；
- 请求迟到、快速切换、组件卸载、重复 mount、ResizeObserver、多个实例 SVG ID、恶意业务标签按文本显示；
- 状态更新不重建所有 SVG，reduced-motion、键盘、触控、视口 resize、超矮屏 HTML list；
- `rg` 确认生产入口不引用旧视觉模块/GLB，生产页面没有 canvas/WebGPU 初始化或旧 RAF，真实依赖清理不影响其它页面。

视觉验收（真实 Numina 页面截图，不允许 demo 冒充）：
1. 500×812 A/B/C 单关卡、C 多关卡和选中态；320×640、375×812、768×420、桌面。
2. 单一顶栏、单一返回、底部原生应用导航；正文无第二套标题/toolbar。
3. A 星图有前后景深、不纵向堆叠子孙；B 不重复 123 模型、不标签错位；C 完整浮岛、正确教学道具和真实关卡数。
4. 浮岛颜色、轮廓和光影柔和，角色、树木、建筑与地面接触自然；选中反馈和锁定可辨识。用原参考图作视觉方向，不把原型美术质量当成最终上限。
5. 在可用真实 iOS Safari / Android Chrome 或 WebView 实测；若无法访问设备，至少做 Chromium、可用 WebKit/Firefox 桌面回归，并明确未覆盖的平台。记录设备、浏览器、性能帧时间/交互延迟与观察（没有实测不报数字）。

### 8. 输出本机执行结果

在 `docs/knowledge-atlas-v5/INTEGRATION_REPORT.md` 记录：
- 当前分支、文件变更、真实 adapter/API/Pinia/route 映射、AppShell 标题方式；
- 路由切换、旧文件/资产/依赖删除及保留理由；
- 真实测试命令及退出码、运行截图路径、性能和兼容测试；
- 与原图的剩余视觉差距、未验证项。
不要只写计划。完成实际项目改造及清理后再报告；不要自行 commit/push。
