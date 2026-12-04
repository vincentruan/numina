# 3D 知识王国平台化集成 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 恢复 `/child/learning/castle-3d` 的全站顶部栏/底部五项导航，并让 3D 学科建筑进入真实知识领域/知识点/学习任务。

**Architecture:** `ChildLayout` 统一渲染 `ChildTabBar`；3D 页以 `van-nav-bar` + 中间 flex 场景 + `van-popup` 学科面板构成。面板消费 castle/index、topics/index、learning/map、topic graph 的真实数据，学习入口复用 `/learning/practice/:topicId`。

**Tech Stack:** Vue 3.5 + TypeScript + Vant 4 + Vitest + Chrome DevTools MCP + Three.js/WebGL2。

**Spec:** `docs/superpowers/specs/2026-12-04-castle3d-platform-integration-design.md`

## Global Constraints
- 必须复用 `ChildTabBar` 与 `van-nav-bar`，不得隐藏/自造底部导航。
- 页面纵向 flex：`100dvh`，头部固定，中间 `flex:1; min-height:0`，底部固定并兼容 safe-area。
- Canvas 仅占中间区域，不覆盖头部/底部；3D 资源需释放；WebGL2 异常走现有 2D fallback。
- 禁止模拟学习进度；真实数据来自现有 API；不修改课程数据/学习记录；不提交推送。

## Review Focus
- 796×1318 及 390/430/768/1024/1440 下导航可见、无横向滚动、面板不遮挡导航 — 浏览器截图验收。
- 学科建筑点击必须聚焦且打开真实学科详情/知识树 — 页面测试 + 浏览器交互。
- 知识点详情需显示前置/相关知识并从真实 topic id 进入 practice — 页面测试 + 浏览器交互。
- 学习返回后 castle 数据需从服务端重读而非本地伪造 — 组件激活测试。
- WebGL2 不可用时仍可进入普通学习列表 — fallback 测试。

---

### Task 1: 恢复全站页面骨架

**Files:**
- Modify: `frontend/apps/child/src/layouts/ChildLayout.vue`
- Modify: `frontend/apps/child/src/pages/learning/LearningCastle3DPage.vue`
- Test: `frontend/apps/child/src/pages/learning/__tests__/LearningCastle3DPage.test.ts`

**Interfaces:**
- Consumes: `ChildTabBar`（现有 5 项路由组件）、`PageHeader`/`van-nav-bar`、`fetchCastle`。
- Produces: `LearningCastle3DPage` 顶部标题“我的知识王国”，返回按钮，右侧“导航”入口 `/learning/map`；场景/面板位于中间区域。

- [ ] **Step 1: 写失败测试** — 断言布局不再有 `isCastle3DPoster`/`v-if` 隐藏 tabbar；断言 3D 页源码含 `van-nav-bar`、标题 key 与 `ChildTabBar` 由 layout 提供；断言页面高度样式使用 `100dvh` 且中间 flex。
- [ ] **Step 2: 运行测试确认失败** — `pnpm --dir frontend/apps/child test:run src/pages/learning/__tests__/LearningCastle3DPage.test.ts src/layouts/__tests__/ChildLayout.test.ts`（若后者不存在，扩展前者读取 layout 源码）。
- [ ] **Step 3: 修改布局与页面模板** — 删除 `ChildLayout` route 特判；`LearningCastle3DPage` 根模板首位放 `van-nav-bar`；中间 `.castle3d-stage` 保留 `CastlePanorama`；移除旧 HUD/自造学科 dock；底部不再造导航。
- [ ] **Step 4: 补齐 i18n 文案** — 在 zh-CN/en-US 的 `learning.castle3d` 新增 `myKingdom`、`navigation` 等键。
- [ ] **Step 5: 运行测试确认通过** — 同 Step 2 命令。
- [ ] **Step 6: 提交本任务原子变更** — `git add` 上述文件，`git commit -m "fix(child): restore castle 3d platform shell"`。

### Task 2: 学科详情与真实知识树

**Files:**
- Create: `frontend/apps/child/src/components/learning/castle3d/CastleKnowledgePanel.vue`
- Create: `frontend/apps/child/src/components/learning/castle3d/__tests__/CastleKnowledgePanel.test.ts`
- Modify: `frontend/apps/child/src/pages/learning/LearningCastle3DPage.vue`
- Modify: `frontend/apps/child/src/i18n/locales/zh-CN.ts`, `en-US.ts`

**Interfaces:**
- Consumes: `CastleTower`, `CastleWindow`, `getTopicIndex(): Promise<TopicIndexRow[]>`, `getMyLearningMap(): Promise<ProgressResponse[]>`, `getTopicGraph(topicId): Promise<TopicGraphResponse>`, `getTopicDetail(topicId): Promise<TopicResponse>`.
- Produces: `CastleKnowledgePanel` props `{ subject: string; tower: CastleTower | null; windows: CastleWindow[]; open: boolean }`；events `close`, `start-topic(topicId: string, mode: 'practice'|'review')`；内部 stage `subject | topic`。

- [ ] **Step 1: 写失败测试** — mock API；断言面板显示真实学科名、floors/domain、进度与掌握状态；断言展开 domain 后显示 topic；点击 topic 显示 `getTopicDetail`/`getTopicGraph` 返回的名称、前置/相关；点击学习发出 `start-topic` 且 topic id 与 mode 正确。
- [ ] **Step 2: 运行测试确认失败** — `pnpm --dir frontend/apps/child test:run src/components/learning/castle3d/__tests__/CastleKnowledgePanel.test.ts`。
- [ ] **Step 3: 实现面板组件** — `van-popup position=bottom round teleport=body`；阶段导航；Vant collapse/cell/progress/button；真实 index/progress/graph 聚合；空态和加载态。
- [ ] **Step 4: 接入页面** — 建筑点击设置 `selectedSubject` + `panelOpen` 并调用 `focusTower`；关闭恢复 selected=null 与 `resetCamera`；学习按钮 router.push `/learning/practice/:id?mode=...`。
- [ ] **Step 5: 运行测试确认通过** — Step 2 + 页面测试。
- [ ] **Step 6: 提交原子变更** — `git commit -m "feat(child): add real knowledge tree to 3d castle"`。

### Task 3: 成长闭环、生命周期与文档

**Files:**
- Modify: `frontend/apps/child/src/pages/learning/LearningCastle3DPage.vue`
- Create: `docs/knowledge-castle-review/PRODUCT-INTERACTION-ACCEPTANCE.md`
- Modify: `docs/knowledge-castle-review/ACCEPTANCE.md`

**Interfaces:**
- Consumes: `fetchCastle`, `CastlePanorama.resetCamera/focusTower`, `route.query.new`。
- Produces: `onActivated` 重读 castle；`?new=` 保留砖块掉落；`previewStage` 仅 DEV。

- [ ] **Step 1: 写测试/文档断言** — 页面测试断言 `onActivated` 调用 fetchCastle；断言 `new` 参数解析不伪造成长；文档模板包含六评分项、一票否决、6 视口清单和遗留接口清单。
- [ ] **Step 2: 运行测试确认失败** — 页面测试。
- [ ] **Step 3: 实现生命周期刷新** — `onActivated` 调用 `load()`（已有 castle 时 silent refresh）；保留 `?new=` 处理。
- [ ] **Step 4: 运行测试确认通过** — 页面 + 面板测试。
- [ ] **Step 5: 写文档并附浏览器证据路径** — 截图保存在 `docs/knowledge-castle-review/round3/`。
- [ ] **Step 6: 提交原子变更** — `git commit -m "docs(child): record castle round3 acceptance"`。

### Task 4: 真实浏览器验收

**Files:**
- Create: `docs/knowledge-castle-review/round3/*.png`
- Modify: `docs/knowledge-castle-review/ACCEPTANCE.md`

**Interfaces:**
- Consumes: 已有 5174 dev server 与已授权 child session。
- Produces: 6 视口截图、5 项导航测试记录、建筑→知识树→学习页交互记录、遗留问题清单。

- [ ] **Step 1: 六视口逐项截图** — 390×844、430×932、768×1024、796×1318、1024×768、1440×900。
- [ ] **Step 2: 交互验收** — 顶部返回、5 个导航入口、建筑点击、学科详情、知识树展开、知识点详情、学习入口、返回城堡与状态恢复。
- [ ] **Step 3: DOM 断言** — 每视口检查 header/tabbar/canvas bounding box、水平滚动、面板打开关闭。
- [ ] **Step 4: 文档回填** — 真实结果（含失败项）写入 ACCEPTANCE.md，不伪造通过。
