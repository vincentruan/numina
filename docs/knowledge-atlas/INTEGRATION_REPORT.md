# Knowledge Atlas V5 集成报告

日期：2026-12-14
分支：`fix/child-ui-audit-followups`（2 commits ahead of `origin/fix/child-ui-audit-followups`）

## 结论

儿童端知识宇宙已全量切换为 V5 CSS 3D + HTML + SVG 童话知识星图（`knowledge-atlas` feature）。统一学习入口 `/learning` 通过 `view=atlas|ocean|list|graph` 承载星图与原有地图视图；旧 `/learning/castle`、`/learning/castle-3d`、`/learning/universe`、`/learning/ocean-3d` 均重定向到该 shell。仅 `view=atlas` 加载 `KnowledgeAtlas.vue`，真实业务数据 A → B → C 全链路可走通；V1–V4 旧视觉代码、GLB 美术、构建脚本与失效 i18n 已按引用证据清理；typecheck / lint / 953 个单元测试 / build 均通过；真实 Numina 页面截图已产出。

## 当前分支与变更文件

| 类别 | 文件 |
|------|------|
| 新增 V5 视觉 feature | `frontend/apps/child/src/features/knowledge-atlas/`（`KnowledgeAtlas.vue`、`types.ts`、`runtime.mjs`、`runtime.d.mts`、`layout.mjs`、`art.mjs`、`art.d.mts`、`atlas.css`、`index.ts`，以及新业务层 `adapter.ts`、`useKnowledgeAtlas.ts`、`knowledgeAtlas.test.ts`） |
| 统一入口 | `frontend/apps/child/src/pages/learning/LearningMapPage.vue`：在 `view=atlas` 时挂载 `KnowledgeAtlas.vue`，其它 view 使用原 ocean/list/graph |
| 路由 | `frontend/apps/child/src/router/index.ts`：`learning` → `name: 'LearningMap'` → `LearningMapPage.vue`；旧 castle / castle-3d / universe / ocean-3d URL 重定向到 `/learning?view=...` |
| AppShell 共享组件 | `frontend/apps/child/src/components/common/PageHeader.vue`：新增可选 `@back` 事件（`useAttrs().onBack`），默认仍 `router.back()`；26 个既有页面不受影响，atlas 用它做 C→B→A 降级返回 |
| i18n | `frontend/apps/child/src/i18n/locales/zh-CN.ts` / `en-US.ts`：新增根级 `knowledgeAtlas`（20 键，两种语言一致）；移除失效的 `knowledgeUniverse` 与 `learning.universe` |
| ESLint | `frontend/apps/child/eslint.config.js`：为 `src/**/*.mjs` 增加浏览器 globals 块（V5 runtime 是原生 ESM） |
| 测试 | `frontend/apps/child/src/pages/learning/__tests__/LearningOcean3DPage.test.ts`：路由名断言 `KnowledgeCastle3D` → `KnowledgeAtlas` |
| 真实浏览器验收脚本 | `tests/e2e/scripts/knowledge-atlas-accept.js` |
| 规格文档 | `docs/knowledge-atlas/`（原 V5 包 + 本报告 + `screenshots/real-numina/`） |

## 真实 adapter / API / route 映射

业务层位于 `frontend/apps/child/src/features/knowledge-atlas/{adapter.ts,useKnowledgeAtlas.ts}`：

| 层 | 真实数据 | 映射 |
|----|----------|------|
| A 我的知识宇宙 | `getTopicIndex()` + `getMyLearningMapIndex()` 汇总顶层 subject（真实分类索引 3598 行、21 个 subject） | 每 subject 一个节点 `subject:<key>`；`subjectName()` 用 `learning.castle3d.landmark.<subject>` 翻译；`subjectKey()` 先按稳定 taxonomy key（`mathematics`→`math`、`ethics_law`→`ethics`、`pe_health`→`sports`…）选美术，未知 key 再用名称匹配；仍未知则**省略 artwork**（保留真实标签），不冒用其它学科插画；真实掌握比 `mastered/total` 进入 `node.progress`（chip 迷你进度条），不伪造聚合进度 |
| B 当前学科知识结构 | `getTopicsBatch`（按 100 分片）+ `getSubjectDependencies` | 保持 taxonomy 顺序；节点 `topic:<真实topicId>`；`locked/mastered/learning` → `locked/complete/available`；`progress = mastered / 总 topic 数`（“已掌握 x/N”，label 为「知识点掌握进度」）；边仅取当前可见节点的真实依赖，去重 + 上限 8 条 |
| C 学习浮岛 | `getTopicDetail(id, sourceTaxonomyForLocale(locale))` + `listPracticeQuestions(topicId)` | 每个真实题库 difficulty（1–5 整数）一座建筑 `stage:<topicId>:<difficulty>`；不造三阶段；未传 `stage` 时默认选中**最低可用** difficulty（真实关卡）；`canChallenge` = 非锁定 且有真实关卡；点击挑战走真实 `PracticeSession`（`mode`: review / difficulty≥4 challenge / 其它 practice） |

- 竞态：`reload()` 用 generation token，加载器写入前校验 generation（迟到数据不会覆盖当前层）。
- 准入：`activate()` / `challenge()` 在 host 侧再次校验当前层、ID、锁定状态与 `canChallenge`，不依赖视觉 gate。
- 进度/解锁权威仍在服务端；前端不做本地解锁。

## AppShell 标题方式

统一入口使用 `LearningMapPage.vue` 顶部的现有 `PageHeader`（`van-nav-bar`，固定 + placeholder）：A 显示 `knowledgeAtlas.title`（我的知识宇宙），B/C 显示真实学科/知识点名。底部是原生 `ChildTabBar`（5 项）。页面内部无第二套 header / 返回 / toolbar。正文高度用 `fitAtlas()` 按 shell 实测高度（`van-nav-bar` 高度 + `.child-layout` 的 tabbar padding）设置，不用 `100vh`。

## 路由切换与返回

- A：点击学科 → `/learning?view=atlas&subject=<key>`；B：点击知识点 → `?view=atlas&subject=…&topic=<id>`；C：点击关卡 → `?stage=<difficulty>`（`router.replace`）。
- 返回（`PageHeader @back` / Escape）：C → 当前 subject 的 B → A → 历史返回（A 时 `router.back()`）。
- 刷新 / 深链接恢复：已验证 `?subject=…&topic=…` 刷新后恢复 C 并显示 2 座建筑。
- 旧入口 `/learning/castle-3d`、`/learning/universe`、`/learning/castle`、`/learning/ocean-3d` 均重定向到统一 `/learning` shell；首页 castle 卡片与 `PracticeResultSummary` 的 CTA 也指向该 shell；`?renderer=webgl` 已无读取方。

## 清理项（依据引用证据）

| 删除 | 数量 | 证据 |
|------|------|------|
| `src/features/knowledge-universe/`（V4：`AtlasEngine.ts`、`renderer.ts`、`assets.ts`、`contract.ts`、`layout.ts`、`UniverseAtlas.vue`、`adapter*.ts`、`useKnowledgeUniverse*.ts` 等） | 10 | 唯一引用方是旧 page；业务逻辑已迁入 V5 adapter/composable |
| `src/pages/learning/KnowledgeUniverse3DPage.vue` | 1 | 路由已换新 page，无其它引用 |
| `public/assets/3d/numina-universe-v4/`（38 GLB/PNG/WebP/catalog） | 38 | 生产源码 0 引用（仅剩文档/清单） |
| `public/models/knowledge-universe/`（V1 sprites，13 MB） | 33 | 生产源码 0 引用 |
| `assets/knowledge-universe/`（V1 Blender 脚本与源美术，62 MB） | 66 | 生产源码 0 引用 |
| `src/components/learning/castle3d/`（旧 Three.js/WebGPU 3D 城堡：`CastlePanorama.vue`、`CastleSceneBuilder.ts`、`CastleModelAssets.ts`、14 个测试等） | 26 | 全仓 0 import（仅自身测试 + 自动生成的 `components.d.ts`）；2D `LearningCastlePage.vue`（`/learning/castle`）不依赖它 |
| `public/models/castle/`（49 个城堡 GLB）与 `assets/castle-models/`（Blender 生成脚本） | 56 | 唯一读取方是 `castle3d/CastleModelAssets.ts` |
| `tests/e2e/knowledge-universe-*.spec.ts` | 5 | 本次会话之前已由用户 staged 删除（沿用其状态） |
| 更早 V1/V2 视觉与 3D 资产（`knowledgeUniverse/*`、`public/assets/3d/numina/`、`LearningCastle3DPage.vue`） | — | 本次会话开始前已 staged 删除（沿用） |
| i18n：`knowledgeUniverse`、`learning.universe`；`learning.castle3d` 除 `landmark` 外的 46 个键 | — | 全仓无消费方；`landmark.*` 仍被 `useKnowledgeAtlas.ts` 用于学科名翻译（保留） |
| `docs/knowledge-universe-v4/`（V4 GLB 方案交付包，已放弃）与根目录 `CC_NUMINA_UNIVERSE_V4.md` | — | 已被本方案取代，无任何生产引用 |

### 保留项与理由

- `three` / `@types/three`：仍被 `ocean3d`、`scene3d`、`challenges`、`motion` 使用（`src/components/learning/**`），**不可**移除。
- `@dimforge/rapier3d-compat`（`src/physics/`、`challenges/*3D.vue`、`motion/useSpikeScene.ts`）、`animejs`（`src/motion/`、`ocean3d`、`scene3d`）、`cytoscape`（`GraphMap.vue`）：均被非知识宇宙功能使用，保留。
- `src/components/learning/ocean3d/`、`scene3d/`、`LearningCastlePage.vue`（2D 城堡，`/learning/castle`）：独立功能，不在本次范围。
- `tests/e2e/scripts/knowledge-atlas-accept.js`：真实浏览器验收脚本（新增）。
- 未动用户未提交的 `frontend/apps/child/src/api/learning.ts` 改动（`getTopicDetail` 签名）。

## 真实测试命令与结果

在 `frontend/apps/child` 目录：

| 命令 | 退出码 | 结果 |
|------|--------|------|
| `pnpm typecheck` | 0 | `vue-tsc --noEmit -p tsconfig.app.json` 通过 |
| `pnpm lint` | 0 | 0 errors，36 warnings（历史遗留，未新增） |
| `pnpm test:run` | 0 | **107 files / 953 tests passed**（含 `knowledgeAtlas.test.ts` 19 tests；移除 `castle3d/` 的 14 个测试文件与 1 个 `castle3d.legend` i18n 断言后：−14 files / −84 tests） |
| `pnpm build` | 0 | 构建成功，`dist/assets/LearningMapPage-*.js` 含 V5 runtime `nka-root`；`dist` 中无 `UniverseAtlas`/`WebGPU` 旧 atlas/fragment；无 `castle3d` chunk、无 `dist/models/castle` |

在仓库根：

| 命令 | 退出码 | 结果 |
|------|--------|------|
| `node docs/knowledge-atlas/build-demo.mjs` | 0 | `Built 48 SVG illustrations and knowledge-atlas-demo.html` |
| `node docs/knowledge-atlas/layout-smoke.mjs` | 0 | `PASS: 4528 paginated layout cases + stage counts, edge filters, challenge gates, SVG scope` |

`knowledgeAtlas.test.ts` 覆盖：subject 稳定 key / 未知 subject 省略 artwork / A 真实掌握比 / B 锁定与已掌握、顺序、掌握计数 / C 单关卡、多关卡、锁定与空题库 / prop 语义映射（含 `百分数`→percent、`乘法和除法`→integer）/ 路由竞态（迟到响应不覆盖）/ 错题重试 / 1100 条分批 / DOM 恶意标签按文本渲染、状态更新复用 SVG、挑战仅对选中可用关卡触发一次、loading/error 无挑战、多实例 SVG ID 唯一与销毁清理。

## 真实浏览器视觉验收

脚本：`tests/e2e/scripts/knowledge-atlas-accept.js`（Playwright + Chromium，真实 `xiaobao` 子账号双步登录，本地栈 `localhost:5174` + `localhost:8000`）。

截图：`docs/knowledge-atlas/screenshots/real-numina/`（`acceptance.json` 为同一次运行的原始断言数据）

| 截图 | 内容 |
|------|------|
| `A-500x812.png` `A-320x640.png` `A-375x812.png` `A-768x420.png` `A-1024x768.png` | A 我的知识宇宙（真实 21 学科，分页 1/3） |
| `B-mathematics-500x812.png` `B-mathematics-375x812.png` | B 数学（真实 693 主题，进度 0/693，分页 1/139） |
| `C-single-500x812.png` | C 单关卡（真实题库仅 difficulty 1：加法和减法（7岁以上），pavilion） |
| `C-multi-500x812.png` `C-multi-selected-500x812.png` `C-multi-selected-320x640/375x812/768x420/1024x768.png` | C 双关卡（乘法和除法应用题，diffs [2,4]），选中难度 4 青色光圈 |
| `contact-500x812.png` | A/B/C 拼接总览 |

实测断言（`acceptance.json`）：所有 500×812 / 320×640 / 375×812 / 768×420 / 1024×768 运行中：
- `canvas = 0`；`van-nav-bar = 1`（单一标题栏）；`van-tabbar = 1`（原生底部导航）；chip `overlap = 0`、`outOfBounds = 0`。
- 点击 A（道法）→ B（`?subject=ethics_law`，标题「道法」）；点击 B 主题 → C。
- C 双关卡选中后 `开始练习` enabled；点击 → `/child/learning/practice/<topicId>?mode=practice`（真实练习路由，题干 topic 为「乘法和除法应用题」）。
- 返回：C→B（`?subject=mathematics`）、B→A；刷新恢复 C（2 座建筑）。
- `pageerror = []`，`console error = []`。

### 关于真实数据事实（非 bug）

- 部分真实 topic 无 approved 题库（例如道法「青春期的身体发育」），C 显示「这里还没有可探索的学习节点。」且无挑战按钮——正确业务状态（V4 报告同样记录过）。
- 真实 taxonomy 中 `ethics_law` 与 `politics` 都被既有 `learning.castle3d.landmark` 映射为「道法」，因此 A 第 1 页出现两个「道法」；这是既有业务命名，本次不改业务数据。
- B 375 窄屏下超长主题名（如「加法和减法（7岁以上）」）在 chip 内按设计省略号截断，aria 保留完整名称。
- 布局测量：`.child-layout` 为 `min-height:100vh` + `padding-bottom`（既有 shell 行为），文档高比视口多 50px（所有子页共有）；本页正文 `fit()` 正好止于 tabbar 顶部，未在 feature 内造成溢出，未改动共享 layout。

## 性能与兼容

- 新 feature 无 `requestAnimationFrame`、无 `canvas`、无 WebGPU/WebGL/three 引用（grep 证实）。动画仅 CSS transform/opacity、SVG stroke-dashoffset；`prefers-reduced-motion` 与 `document.hidden` 暂停规则保留在 `atlas.css` / runtime。
- 未测真实帧时间/交互延迟数值（未用性能探针实测，不报数字）。
- 浏览器：仅 Chromium（Playwright 1.59.1 headless，macOS）实测；**未验证** iOS Safari / Android Chrome / WebView / Firefox / WebKit 真机或桌面。

## 与原 demo / 原图的剩余视觉差距与未验证项

- 视觉基线为 `docs/knowledge-atlas/knowledge-atlas-demo.html` 的 V5 设计（与 demo 截图 `browser-screenshots.png` 结构一致），非最初参考图像素级还原。
- C 岛在 768×420 等宽矮屏下 `world` 居中、留白较大（保持不裁切）。
- 未知/未匹配主题回退为学科插画或 `topic-generic`；真实 B 页大量主题显示 123/0.1 等数学道具，符合映射规则但多样性受真实 topic 名限制。
- 真实 B 页在 500px 只显示 5 个节点/页（分页 1/139），与 V5 设计一致。
- 未验证：真机触控、Safari/WebKit、Firefox、离线 PWA、同步多实例（仅单元测试覆盖多实例 SVG ID）。
- 本分支尚未合并到 main；2 commits ahead of `origin/fix/child-ui-audit-followups`。


## 2026-12-15 清理收尾（第二轮）

确认 Blender/GLB/Three.js/WebGPU 方案已全量切换为 CSS 3D + HTML + SVG 后，做了一次残留清查与目录**去版本号**改名：

- **文件夹改名**（业务含义命名，版本交给 git）：`docs/knowledge-atlas-v5/` → `docs/knowledge-atlas/`；`CC_NUMINA_KNOWLEDGE_ATLAS_V5.md` → `CC_NUMINA_KNOWLEDGE_ATLAS.md`；`tests/e2e/scripts/knowledge-atlas-v5-accept.js` → `knowledge-atlas-accept.js`。同步更新 README / MANIFEST / build-demo / browser-smoke / 验收脚本 / `art.mjs` 生成注释 / demo HTML 内联注释里的路径；`node docs/knowledge-atlas/build-demo.mjs` 重跑，demo 仅注释行不同（其余字节一致），`layout-smoke.mjs` PASS 4528。
- **删除死代码**（全仓 0 import，逐项 grep + 构建产物验证）：
  - `frontend/apps/child/src/components/learning/castle3d/`（26 文件，旧 Three.js/WebGPU 3D 城堡）
  - `frontend/apps/child/public/models/castle/`（49 GLB）与 `frontend/apps/child/assets/castle-models/`（7 文件，Blender 脚本）
  - `docs/knowledge-universe-v4/`（含未跟踪的 `INTEGRATION_REPORT.md` 与 `screenshots/`）与根目录 `CC_NUMINA_UNIVERSE_V4.md`
  - `src/components/learning/knowledgeUniverse/` 空目录（仅剩被 ignore 的 `.omc` 状态）
  - `.gitignore` 中 `frontend/apps/child/assets/knowledge-universe/renders/iter_*/` 规则
- **i18n**：`learning.castle3d` 块只保留 `landmark`（22 个学科名，atlas 在用），其余 46 键删除；同步删掉断言 `castle3d.legend` 的测试。
- **保留**：`three` / `@dimforge/rapier3d-compat` / `animejs` / `cytoscape`（仍被 ocean3d、challenges、physics、motion、GraphMap 使用）；`ocean3d/`、`scene3d/`、2D `LearningCastlePage.vue`；`docs/knowledge-castle-review/`（本地 ignore 的评审截图，2 个 Blender 脚本硬编码其路径）；`components.d.ts`（构建自动重新生成，castle3d 条目已消失）；`frontend/apps/android/.../mipmap-anydpi-v26`（Android 资源限定符，非版本号）。
- **复测**（`frontend/apps/child`）：`pnpm typecheck` 0；`pnpm lint` 0 errors（36 warnings，历史遗留）；`pnpm test:run` **107 files / 953 tests passed**；`pnpm build` 0，`dist` 无 `castle3d`/`models/castle`/`UniverseAtlas`，`LearningMapPage-*.js` 存在；`node docs/knowledge-atlas/layout-smoke.mjs` PASS 4528。
- 未复跑真实浏览器验收（代码路径未变，但目录改名后验收脚本的 `OUT` 路径已更新为 `docs/knowledge-atlas/screenshots/real-numina`；下次运行会覆盖同名截图）。
