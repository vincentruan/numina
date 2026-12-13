# CC / Claude Code — Numina Knowledge Universe V4 全量重构任务

## 任务授权与最终目标

用户已经明确授权：**大胆重构整个儿童知识宇宙 3D 交互涉及的代码模块，不为历史实现保留兼容层，后续清理历史遗留代码。** 不再执行 V2/V3 的“最小接线、尽量复用原场景引擎”策略。

本包是新架构的实现起点，不是旧 Builder 的补丁。交付目标：在 Numina 儿童应用内实际启用 V4，完成 A/B/C 的视觉与交互、真实业务数据适配、应用外壳统一及历史代码清理。禁止仅启动独立 Demo、仅复制资产或仅给出迁移建议。

以本机真实仓库为准。先读取仓库根目录及子目录 AGENTS.md、git status、当前 branch、workspace package scripts、真实学习 API/Pinia/路由/应用主题。已有用户未提交改动不得覆盖、reset、stash 或删除。不要擅自提交、推送、执行破坏性的 git clean。无需先询问是否可以重构本功能；其他无关功能不在删除授权范围。

## 1. 架构：彻底替换交互实现，只保留业务契约

唯一新功能目录：
`frontend/apps/child/src/features/knowledge-universe/`

本包完整提供：
- `UniverseAtlas.vue`：唯一 3D 正文，负责可访问标签、选择、翻页、进度、挑战和 GPU 降级 UI；没有页面 header/nav；
- `AtlasEngine.ts`：独立 scene、orthographic camera、lights、raycast、一次 RAF、场景 revision、GLB 动画、实际投影和资源生命周期；
- `renderer.ts`：WebGPURenderer 初始化及 WebGL2 后备；
- `assets.ts`：GLB loader/cache、实例、fallback 与资源释放；
- `contract.ts`：干净的数据契约 `LearningSnapshot`、`LearningNode`、业务准入保护；
- `layout.ts`：视口安全区、分页、C 关卡坐标、标签避让、边过滤；
- `index.ts`：功能公共出口。

**不要**把这些模块反向嵌入旧 UniverseScene/Builder/HUD，也不要复用旧布局坐标、旧 WebGPU 初始化、旧相机/动画/拾取系统；不要建立兼容 facade 让旧场景继续运行。旧实现不再是设计约束。
V4 自己拥有该功能唯一 renderer / camera / scene / raycaster / RAF；切换 A/B/C 不创建第二套 renderer，销毁页面释放整个 V4 owner；不与旧渲染循环并行。可调整 V4 源码以满足本机 Three.js/Vue/TypeScript 版本与规范，不需要保留任何旧的视觉 API。
保留的只有既有**业务契约**：真实学习 API、鉴权、Pinia 数据、真实学科与知识点 ID、进度、锁定状态、挑战路由、用户主题和 AppShell。可重构旧页面的业务编排代码，抽取新的业务 adapter；不要重做后端或改变学习状态含义。公共 URL 可保留为新页面入口/路由别名，不保留旧页面作为视觉 fallback。

## 2. AppShell 及路由：只出现一个标题、一个返回、一个底部导航

建立或彻底重写承载 V4 的 route page，按本机路由真实结构命名。新 page 只负责：
1. 读取真实业务数据/当前层、父节点与选择，映射成 `LearningSnapshot`；
2. 将标题同步到现有 AppShell（项目实际 route meta/title store/slot）；
3. 把节点 activate/challenge 事件转为原业务操作；
4. 处理返回栈、加载/业务错误。
页面必须放进现有应用 layout，顶部栏/底部导航/主题 token/安全区由 AppShell 独占。禁止在 UniverseAtlas、页面正文或旧 HUD 再显示标题和返回按钮；禁止制作另一套全局导航。
标题：A「我的知识宇宙」；B 真实学科；C 真实知识点。返回 C→B→A→应用来源，兼顾浏览器 back/前进与 deep link（按真实路由规范）。底部导航仍是应用原有组件，遵循当前主题和选中态。
正文使用真实 flex 容器 `flex:1; min-height:0; position:relative; overflow:hidden`；其高度由 app shell 分配，不写 `100vh` 或重复扣除 header/footer。`UniverseAtlas.vue` 内部 ResizeObserver 使用正文 CSS 像素；DPR 只影响 renderer backing buffer。
删去旧的两套 zoom/compass/reset toolbar。V4 默认采用可阅读的固定 3/4 视角与点击探索、分页、关卡选择，不再做可自由翻转的轨道相机。如果产品确需受限旋转/缩放，先完成当前布局验收，再增加不破坏标签对齐/完整取景的操作；不要顺手恢复旧控件。

## 3. 业务适配：真实数据是唯一来源

`contract.ts` 是 V4 与宿主的边界。新 page 或 `useKnowledgeUniverse.ts` adapter 从本机真实类型映射，不从 V4 sample 填数据：
```
<UniverseAtlas
  :snapshot="snapshot"
  @title="syncAppShellTitle"
  @activate="activateRealNode"
  @challenge="launchRealStage"
  @retry="handleRetry"
/>
```
示例名称不是已有 API；请用本机真实代码实现这些 handlers。`snapshot.key` 对每个层级+真实父节点稳定且唯一；`snapshot.nodes` 仅为当前层数据；`selectedId` 是真实当前选中的 stage；`canChallenge` 由业务准入条件计算。任何模型/标签都不得绕过锁定校验。模型 raycast 和标签点击调用同一个 host handler；host 仍需再次验证准入、权限、节点属于当前层。不得把模型名称、分页位置或序号当作业务 ID。
- A 只显示真实顶层学科，不递归拉平子孙；优先使用稳定 subject key 映射 `asset`，中文名称仅作为 fallback；真实数量可能不是八。
- B 只显示该学科当前一层真实主题，保留真实关系（仅当前页可见 edge）、进度、所有节点的可达性。普通手机每页最多 5，短屏减量。不得把 12 个真实主题改为截图示例的 5 个。
- C 一个主岛 + 与当前页真实 stages 一一对应的独立建筑。仅 1 个难度就显示 1 座建筑、真实标签（例如难度 0）；2 个就是 2 座；超过 3 按页展示。选择/解锁/挑战状态不能由建筑类型或位置决定，禁止虚构基础/进阶/挑战三阶段。真实 topic 决定独立知识道具，比例是天平，分数是饼图，小数、整数、测量、概率等使用各自模型。
- 真实节点为空、API 加载/异常、GPU 初始化失败、单个模型加载失败都要可恢复。GPU 不可用时保留当前真实节点按钮与学习入口；不要回退到历史 3D 实现。

## 4. V4 美术资产：新的独立资源目录

`frontend/apps/child/public/assets/3d/numina-universe-v4/`
内含 `catalog.json`、`models/*.glb`、`textures/*`，全是离线可加载资产。无需网络下载模型或 CDN。

资产说明：
- 8 个学科岛、9 个主题岛，原有语义道具经 V4 新的连续地形、花草/石层和材质组合重新制作；
- `stage-world.glb`（无关卡建筑的主岛）、3 个独立 `landmark-*`（cottage/pavilion/portal），模型原点在脚底，允许按真实数量自由组合；
- 9 个 `prop-*` 教学道具，涵盖当前数学主题；独立星星、火箭、云朵、发现星标可作美术扩展；
- 18 个含原生 glTF `StorybookIdle` 轨道；星星伙伴、泡沫与浮岛微动，选中态星标；柔光星云 WebP、透明云及星光精灵 PNG；
- PBR 材质已在 GLB 内嵌，线性顶点色和法线已提供。不要将旧粗糙岩石纹理或高反差线框覆盖 V4。保持圆润童话玩具风格、暖主光和柔和紫粉色岩层。
- 资产路径从 Vite `BASE_URL` 解析；运行时必须从 V4 目录加载，不再使用旧 `numina` / `numina-storybook` 资源。

参考 `docs/knowledge-universe-v4/visual-preview.png` 与 `single-stage-preview.png`。它们是实际 GLB 网格的离线合成排布，不是浏览器截图；示例进度/关卡不得写进应用。最初用户的三张参考图和实际问题截图仍为美术目标；若离线预览不够精致，应在本机实际渲染后继续改善材质、灯光、取景，不要仅凭离线图宣布完成。

## 5. 新渲染生命周期与交互质量

V4 renderer 默认 WebGPU 优先，Three.js WebGPURenderer 本身支持 WebGL2 backend fallback，初始化拒绝时释放失败实例再尝试传统 WebGLRenderer；forceWebGL 仅作为测试开关。禁止同时保留两个活动 renderer。检查本机 Three.js 的实际导出与 typings，必要时修改本模块；不盲目升级仓库依赖。
- `AtlasEngine` 以实际 mesh 顶点投影取景，当前页面模型彼此分离，不把图谱世界坐标直接投影成手机布局；
- 固定视角、层级独立、B 2/1/2 中心构图（足够空间的 5 项页面）；分页使用真实数量，不是只展示前几项；
- C 组合独立模型、步道与真实 topic prop，标签贴近建筑，必要时降级到互不重叠的安全标签区。检查地形、建筑脚底、瀑布与边缘，必要时细调 transform；
- labels/canvas/edges 都在同一 CSS 像素视口；有滚动容器时 raycast 必须使用真实 client rect；避免同一点击触发两次；
- 保持 loading revision token，快速切换/返回不能插入迟到的模型，单一 RAF，隐藏页面暂停，reduced-motion 停止非必要动画；
- renderer clear alpha=0，让星云/柔光背景与低对比关系线透出；不添加灰色云盘、密集直线或边缘黑线；glTF 内嵌 PBR 不需要二次颜色转换；
- 缓存 GLB 解析结果，所有克隆共享只读几何/材质，独立动画 mixer 和 transform。卸载仅释放本功能拥有的资源。避免将同一个 GLB cache 释放两次或每帧重建 geometry；
- 使用原应用可访问组件规范，所有真实节点可键盘/触控操作，锁定节点不会进入挑战。必要时为超长标签/极窄屏增加 accessible tooltip/列表视图，保证大字号。
- 当前 V4 不声称商业游戏级画质或实时流体；瀑布是实体网格+泡沫动画。不要擅自添加付费素材、网络依赖或修改后端。

## 6. 切换并清理历史代码（必须完成）

1. 先确定当前 3D 路由、旧组件/场景模块的真实引用图和资源引用。完成新 page/adapter/路由切换后，用 `rg`、TypeScript 引用、路由和测试清单检查旧文件。
2. 删除已无其他业务引用的旧视觉实现。候选（以实际仓库为准）：`UniverseScene.vue`、`UniverseSceneBuilder.ts`、`UniverseHud.vue`、`UniverseMotion.ts`、`NuminaAssetRuntime.ts`、旧生命周期/旧拾取/旧场景测试、V3 `storybook/` 目录，以及已替换的旧 `LearningCastle3DPage.vue` 实现。如果旧 page 仍是 canonical route，直接重写为新 adapter page，而不是同时保留新旧两份。`universeData.ts` 若含真实业务适配逻辑，迁移必要契约到新 adapter，再删只服务旧视觉的代码。
3. 只删除确认无其他功能使用的 V1/V2/V3 美术目录（例如旧 `public/assets/3d/numina/`、`numina-storybook/`）、旧 CSS、旧导出、旧 feature flags 和未使用依赖。不要删其它页面共享的 three、业务 store、API、通用学习组件或用户新改动。
4. 删掉旧 visual fallback、旧入口的双渲染、旧 header/toolbar 和旧布局配置。旧路由别名若对用户入口有必要，全部指向 V4 页面，不继续加载旧实现。
5. 更新相关 README、测试、import/export、构建和路由清单。使用 `git diff --stat`、`git status --short`、`rg` 复查，并报告每个删除项和保留项的理由；没有引用的旧视觉代码不应为了“保险”继续留在仓库。

不允许以“兼容风险”为由恢复旧场景。若发现共享文件承担其他业务功能，拆出必要公共业务逻辑、清理旧视觉部分，而不是盲删共享文件。

## 7. 验收与真实截图

本包只完成 GLB 二进制/重新载入检查、纯 TypeScript layout/contract 严格编译与独立测试、TS syntax transpile；未在本机完整 Numina/Vue/Three.js 编译和运行。CC 必须实际完成本机检查。
运行项目真实 package scripts：typecheck、lint、相关单测、production build、项目已有 E2E；不要假定脚本名称。纯布局 smoke 在 docs README 给出复跑命令。新增或更新仓库测试覆盖：A/B/C 真数据分层、所有节点分页可达、主题 asset mapping、锁定/挑战 gate、快速切换 race、resize、GPU fallback、组件卸载、单/双/多关卡、路由标题与返回。
浏览器实际打开 320×640、375×812、500×812、768×420、桌面。至少保存 500×812 的 A、B、C 单关卡、C 多关卡/选中态、WebGL2 fallback 实际截图。没有测试数据就用已有合法 fixtures / mock server 测试，不把假数据写进生产代码；记录所用真实/测试数据。

验收门槛：
- [ ] 任意层只有一个应用顶部标题栏与返回入口、一个原应用底部导航，跟主题一致；正文没有旧 HUD/重复 toolbar。
- [ ] A 当前层学科完整可达，不出现子孙节点或竖直叠塔。B 当前层主题有区别，5 项布局适当居中、真实分页可达，无标签漂移与密集直线。
- [ ] C 一座主岛、真实关卡数量、正确教学道具，建筑/瀑布完全进入安全区，标签贴近或在清楚的安全区显示；没有假关卡。
- [ ] 材质不过暗/过曝，无高对比黑边、重复纹理、悬空建筑；少儿角色动画与选择反馈自然，reduced-motion 有效。
- [ ] raycast/标签/键盘选择与真实 node ID 对应，锁定/挑战准入正确，进度无回归。
- [ ] 资源请求无 404；V4 只有一个活动 renderer/RAF；快速切层、缩放窗口、离开页面无旧节点、监听或 GPU 资源泄漏。
- [ ] WebGPU 和 WebGL2 fallback 均尽可能实测，记录实际 backend、设备、帧时和 console；未支持/未测试必须标明，不编造性能数字。
- [ ] 旧视觉代码与无引用旧资产完成清理，`rg` 证实生产入口不再引用旧实现；其他业务不受影响。
- [ ] 对真实运行截图逐一视觉验收，先解决截图暴露的问题再提交最终报告。不要用离线预览冒充应用截图。

## 8. 最终交付报告

在 `docs/knowledge-universe-v4/INTEGRATION_REPORT.md` 写明：
实际分支、代码变更、adapter 与真实 API/Pinia 对应、路由与 AppShell 标题机制、V4 asset mapping、渲染生命周期、已删除历史文件与保留共享文件、各实际测试命令与结果、真实截图路径、GPU backend 与性能观察、未验证项和剩余美术问题。
完成本机执行，而非仅给计划。不要自行 commit/push。
