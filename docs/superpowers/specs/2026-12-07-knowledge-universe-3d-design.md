# 2026-12-07 我的知识宇宙 3D 改造设计

## 意图

把儿童端 `/child/learning/castle-3d` 从共享底盘上的城堡/塔楼与底部浮窗，改为可探索的「宇宙 → 星球 → 浮岛 → 阶段」四层空间。用户看到的世界必须由真实学习数据生成；视觉基准是 `docs/design/knowledge-universe/reference.png` 的温暖微缩星球，不复制参考图专有角色或资产。

## 目标

- 动态学科球形星球、学科域浮岛、岛屿内阶段站点；点击逐层深入，返回恢复。
- 五态（掌握/学习中/可学/待复习/锁定）同时用形状、标记和光效区分。
- 真实 `bridges` 与 `prerequisite/dependent` 才画连线；导航轨迹不伪装成依赖。
- 可测试的 `Subject → Domain → Family → Stage → Topic` 适配层；Snowflake ID 保持字符串。
- Blender 生成可复用 GLB，保留脚本、源文件和资产清单。
- 提供 A/B/C 截图、逐项 PASS/FAIL、功能/扩展/性能证据与回滚说明。

## 非目标

- 不改题库、评价、AI 导师、积分、家长系统或掌握度算法。
- 不按标题相似度或 `age_group` 猜测知识族；不可靠归类保留独立节点。
- 不把静态概念图当交互场景；不用 Emoji 替代核心模型。
- 不新增无关玩法；不隐藏儿童端底部导航。

## 约束与现状

- 当前页面是 `LearningCastle3DPage.vue` + `CastlePanorama.vue`；使用 Three.js r187 `WebGPURenderer`。已验证源码：`WebGPURenderer.init()` 在 WebGPU 失败时自动切换 `WebGLBackend`；后端都失败才走 2D `KnowledgeCastle`。
- `useSceneLifecycle.ts` 已提供单 rAF、可见性暂停、deactivate 暂停、上下文丢失和 destroy；`OrbitCameraController.ts` 已提供触摸旋转/平移/捏合/飞入过渡。复用，不重建。
- `fetchCastle`、`getTopicIndex`、`getMyLearningMapIndex`、`getSubjectDependencies`、`getTopicGraph`、`getClusters`、`getBridges`、`fetchRecommendationPath` 均已在 `src/api/learning.ts`。
- 后端 `/learning/topics/index` 当前只返回 id/subject/domain/name/name_zh/age_group；topic 详情有 `topic_type` 但无可靠 difficulty。阶段优先用题目真实 difficulty（按 topic 批量查题目统计），没有题目时降级为单一“探索”阶段，绝不虚构基础/进阶/挑战。
- 新增同类题不改变岛数；新增域仅新增岛；新增难度/阶段仅改变岛内站点；新学科自动新增星球。稳定 ID 用字符串哈希决定位置，不依赖数组顺序。
- Vue 3 `<script setup>` + TS；禁 `any`/`@ts-ignore`；Vant 4/Clay；`pnpm` workspace；增量格式化。

## 方案

1. **替换现有城堡组件（选择）**：保持路由和 2D fallback，新增 `knowledgeUniverse/` 场景模块，页面按层渲染。复用渲染、生命周期、相机、标签投影和测试基建；旧城堡代码保留作回滚。
2. **新建平行路由再迁移 URL**：可减少当前页面风险，但会分裂入口/测试，且目标明确要求原 URL，否决。
3. **在原 CastleSceneBuilder 上继续改造**：文件已很大且城堡隐喻与球体/浮岛拓扑不同，容易留下底盘和塔楼残留，否决。

## 实现形状

```text
frontend/apps/child/src/components/learning/knowledgeUniverse/
├── UniverseScene.vue              # canvas/HUD/拾取/降级，唯一渲染入口
├── UniverseSceneBuilder.ts        # 星球、浮岛、阶段、光效、dispose
├── UniverseAssets.ts              # 按需 GLB 加载/共享材质/释放
├── universeLayout.ts              # 确定性布局、分层裁剪、五态样式
├── universeData.ts                # 数据适配、缓存、去重、竞态防护
├── subjectLandmarks.ts            # 显式学科主题映射与扩展兜底
├── UniverseHud.vue                # 顶部返回/标题/进度/复位、底部单按钮
├── UniverseNodeOverlay.vue        # 44px 命中区、键盘入口、标签投影
└── __tests__/                     # 数据/布局/视觉契约/交互测试
frontend/apps/child/assets/knowledge-universe/
├── build_assets.py                # Blender 可复现生成脚本
├── spec.json / notes.md
└── renders/                       # 几何检查与多视图
frontend/apps/child/public/models/knowledge-universe/*.glb
docs/design/knowledge-universe/verification/
├── A-universe/ B-planet/ C-island/  # 浏览器真实截图
├── comparison.md                  # 逐项 PASS/FAIL
├── logs/ performance.md assets.md
```

页面：`LearningCastle3DPage.vue` 保持路由、数据加载、`?new=`、导航；在 3D 可用时渲染 `UniverseScene`，无 GPU 时继续 `KnowledgeCastle`。练习结果页继续返回 `/learning/castle-3d?new=...`；页面记住 subject/domain/topic/stage，返回时恢复。

## 数据契约

- `buildUniverseModel(input): UniverseModel`：`SubjectNode[]`，每个含 `domains: DomainNode[]`；域含 `families: FamilyNode[]`；族含 `stages: StageNode[]`；阶段含真实 `topicIds: string[]`。
- 状态优先级：锁定（前置未掌握）→ 待复习（review due）→ 学习中 → 已掌握 → 可学；`fetchCastle` 的 floors/windows 保留原有等级和复习口径。
- 分层加载：`loadUniverseSummary()` → `loadPlanet(subject)` → `loadIsland(familyId)`；同 key 请求去重，响应带 generation/AbortController，过期响应丢弃，失败可重试。
- 学科地标用显式配置：语文书/树林、数学几何/数字、英语字母/书屋、道法天平、美术调色板、体育运动场、社会社区、科技机器人/实验室；未知学科用通用发光星球，不硬编码数量。

## 场景与美术

- A：深靛蓝→紫蓝渐变、稀疏星光；独立球体星球悬浮，无共同底盘；真实 `bridges` 用短促星桥，导航轨迹用更暗的环轨；只显学科名与等级。
- B：按 `domain` 生成 4–6 座主浮岛；其余通过相机平移/星门进入，不是列表。岩层用圆润分层几何；真实依赖生成有向发光航道。
- C：同一浮岛上按真实 difficulty 排布基础/进阶/挑战站；每站是路旁小场景而非独立岛；聚焦当前可学/待复习站，底部唯一主按钮。
- 材质与模型：Blender 生成模块 GLB（星球生态装饰、浮岛地标、阶段站标），Three.js 共享材质/实例化；暖主光和蓝辅光、克制辉光。

## 交互与降级

- 单指旋转、双指缩放/平移、点拾取；按下位移阈值防误触；点击对象与文字命中区 ≥44×44 CSS px。
- 飞入 700ms（reduced-motion 时瞬时）；导航 generation 计数防连击；返回恢复相机与选中态。
- 无 WebGPU/WebGL2：2D `KnowledgeCastle`；WebGPU 初始化失败由 Three.js 自动 WebGL2 降级；`data-renderer` 暴露实际后端，验收分别记录。

## Builder check 后的定稿

- 阶段不从标题或 `age_group` 推断：只使用题目真实 `difficulty` 分组；没有题目元数据时显示单一“探索”站，并在验收报告中标注该数据限制。
- A 图“八科”按当前儿童有效学科动态生成；参考图只是视觉基准。当前 taxonomy 中 `Fractions` 是 `domain`，C 图用真实数学分数域数据，不伪造题库。
- 自动化截图用 `?preview=universe-fixture` 的 DEV-only 固定数据入口；生产截图必须用真实 API 会话，两者分开标注，不混用。

## 验收口径

逐图对照 A/B/C 在 390×844、430×932、平板视口截图并逐项 PASS/FAIL；跑通真实学习闭环（授权测试会话，不伪造记录）；验证空数据/异常/慢网/快速点击/返回恢复/复习模式/扩展场景；记录 FPS、draw calls、三角面、包体、20 次进出资源；通过 child lint/typecheck/test:run/build 与 E2E。未跑项明确标“未验证”。
