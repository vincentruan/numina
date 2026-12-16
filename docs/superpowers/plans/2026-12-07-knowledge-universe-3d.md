# 我的知识宇宙 3D 改造 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 `/child/learning/castle-3d` 交付由真实学习数据驱动的 Universe → Planet → Island → Stage 四层可探索 3D 学习空间，并留存可复现的视觉、功能与性能验收证据。

**Architecture:** 新增 `knowledgeUniverse/` 模块：数据适配层生成不可变层级模型，确定性布局层计算稳定坐标，Three.js 场景层用共享 `useSceneLifecycle` / `OrbitCameraController` 渲染球体星球、浮岛和岛内阶段，Vue 层只保留轻量 HUD 与 2D 降级。原 `CastlePanorama` 不删除，作为回滚路径保留。

**Tech Stack:** Vue 3 `<script setup>` + TypeScript + Vant 4 + Three.js r187 WebGPURenderer（自动 WebGL2 fallback）+ Vitest + Playwright/Chrome DevTools + Blender 5.2.3。

**Spec:** `docs/superpowers/specs/2026-12-07-knowledge-universe-3d-design.md`

## Global Constraints

- 工作目录：`frontend/apps/child`；保持 `/child/learning/castle-3d` 原 URL 兼容。
- 产品名：我的知识宇宙（My Knowledge Universe）。
- 真实数据：只用现有 API；Snowflake ID 保持字符串；不伪造掌握度、XP、题目或截图。
- 阶段只按真实题目 `difficulty` 分组；缺数据时只显示单一“探索”站，不猜基础/进阶/挑战。
- 五态必须同时有形状/图标和光效区分；连线必须来自真实 `bridges` 或 `prerequisite/dependent`。
- 不隐藏儿童端底部导航；场景占可用内容区 ≥80%；触控命中区 ≥44×44 CSS px；飞入 700ms，reduced-motion 时瞬时。
- WebGPU 优先，沿用 Three.js r187 `WebGPURenderer` 自动 WebGL2 fallback；两者都失败时进 2D `KnowledgeCastle`。
- `pnpm` workspace；禁 `any`/`@ts-ignore`；只格式化/改本任务涉及文件；不提交 `.env`、密钥或测试生成的临时报告。

## Review Focus

- 空 subject / 空 domain / 空 topic：星球、浮岛、阶段都不崩，HUD 可返回；测试见 Task 2。
- 慢网或并发切层：过期响应不能覆盖新层；同 key 请求只发一次；测试见 Task 2。
- 快速连点星球/浮岛：generation 计数阻止串场；测试见 Task 5。
- 返回/复习/完成练习：恢复 subject/island/stage 并重新读服务端进度；测试见 Task 6。
- 无 WebGPU/WebGL2：自动 WebGL2 或 2D 降级，且 `data-renderer` 反映真实后端；测试见 Task 7。
- +1000 同类题、+知识族、+难度、+学科：岛数/阶段数/星球数按规则变化，旧节点位置不变；测试见 Task 2。

---

### Task 1: Blender 可复用资产与清单

**Files:**
- Create: `frontend/apps/child/assets/knowledge-universe/build_assets.py`
- Create: `frontend/apps/child/assets/knowledge-universe/spec.json`
- Create: `frontend/apps/child/assets/knowledge-universe/notes.md`
- Create: `frontend/apps/child/public/models/knowledge-universe/planet-decor.glb`
- Create: `frontend/apps/child/public/models/knowledge-universe/island-landmarks.glb`
- Create: `frontend/apps/child/public/models/knowledge-universe/stage-stations.glb`
- Create: `docs/design/knowledge-universe/verification/assets.md`

**Interfaces:**
- Consumes: Blender 5.2.3 + `blender-modeler` skill scripts at `/Users/vincentruan/.claude/skills/blender-modeler/scripts`.
- Produces: three GLB URLs under `/child/models/knowledge-universe/`, shared material names, source `model.blend`, `check_geometry` report, asset manifest for `UniverseAssets.ts`.

- [ ] **Step 1: Write `spec.json` and `notes.md`** with real dimensions and named parts: planet decor (book, tree, geometric block, letter, balance, palette, track, house, robot), floating-island landmarks (rock strata, grass cap, themed prop), stage stations (basic/advanced/challenge signposts on one island). Use mint/lake/cream/coral/lavender palette; no proprietary reference props.
- [ ] **Step 2: Implement `build_assets.py`** with `import modelkit as mk`; one editable script, parameters at top, three GLB exports with shared materials, ground anchors and checked contacts. Run `python3 /Users/vincentruan/.claude/skills/blender-modeler/scripts/bmod.py --model ... --spec ... --out .../renders/iter_01 --mode clay`; expected 0 geometry errors; inspect sheet image.
- [ ] **Step 3: Iterate up to six targeted edits** in `build_assets.py` based on numbered critiques in `notes.md`; never rewrite from scratch. Re-run shaded mode and final render; expected 0 geometry errors and recognizable silhouettes in fixed views.
- [ ] **Step 4: Write `assets.md`** with generated file sizes, triangle counts, material list, generation command, `.blend` path, and check report path.
- [ ] **Step 5: Commit** only source scripts, GLBs, notes/spec/report assets and manifest.

### Task 2: Universe data adapter and deterministic layout

**Files:**
- Create: `frontend/apps/child/src/components/learning/knowledgeUniverse/universeData.ts`
- Create: `frontend/apps/child/src/components/learning/knowledgeUniverse/universeLayout.ts`
- Create: `frontend/apps/child/src/components/learning/knowledgeUniverse/subjectLandmarks.ts`
- Test: `frontend/apps/child/src/components/learning/knowledgeUniverse/__tests__/universeData.test.ts`
- Test: `frontend/apps/child/src/components/learning/knowledgeUniverse/__tests__/universeLayout.test.ts`

**Interfaces:**
- Consumes: `fetchCastle`, `getTopicIndex`, `getMyLearningMapIndex`, `getSubjectDependencies`, `getTopicGraph`, `getClusters`, `getBridges`, `fetchRecommendationPath`, `listPracticeQuestions`.
- Produces:
  - `buildUniverseModel(input: UniverseInput): UniverseModel` where `UniverseModel.subjects: SubjectNode[]`, `SubjectNode.domains: DomainNode[]`, `DomainNode.families: FamilyNode[]`, `FamilyNode.stages: StageNode[]`, `StageNode.topicIds: string[]`.
  - `loadUniverseSummary(signal?: AbortSignal)`, `loadPlanet(subject, signal?)`, `loadIsland(familyId, signal?)` with in-flight dedupe and generation guard.
  - `layoutUniverse(model)`, `layoutPlanet(subject)`, `layoutIsland(family)` returning stable `{id,x,y,z}` coordinates derived from string ids.
  - `statusFor(topicId, input): 'mastered'|'learning'|'available'|'review'|'locked'`.

- [ ] **Step 1: Write failing tests** for: dynamic subjects from `castle.towers` (not hardcoded 8); domain grouping from `TopicIndexRow.domain`; topic ids untouched as strings; locked from unmet dependencies; review from `next_review_at`; stable positions under input reorder and +1000 duplicate-family topics; +new domain adds one island; +new difficulty adds one stage; +new subject adds one planet; concurrent `loadPlanet` dedupes; stale response discarded when generation changes.
- [ ] **Step 2: Run** `pnpm --dir frontend/apps/child test:run src/components/learning/knowledgeUniverse/__tests__/universeData.test.ts src/components/learning/knowledgeUniverse/__tests__/universeLayout.test.ts`; expected FAIL (modules absent).
- [ ] **Step 3: Implement adapter and layout** with explicit subject landmark config, no title-similarity or age merge; stage from question difficulty; caching keyed by subject/family; `AbortController` and generation tokens.
- [ ] **Step 4: Run same command**; expected PASS.
- [ ] **Step 5: Commit** data/layout/tests.

### Task 3: Three.js scene builder with four levels

**Files:**
- Create: `frontend/apps/child/src/components/learning/knowledgeUniverse/UniverseSceneBuilder.ts`
- Create: `frontend/apps/child/src/components/learning/knowledgeUniverse/UniverseAssets.ts`
- Test: `frontend/apps/child/src/components/learning/knowledgeUniverse/__tests__/UniverseSceneBuilder.test.ts`

**Interfaces:**
- Consumes: Task 2 layout results and GLB URLs; `applyCastleMaterialFinish` from `castle3d/CastleModelAssets.ts` for shared TSL finish.
- Produces: `buildUniverseScene(level, model): UniverseScene` with `root: Group`, `pickTargets: Object3D[]`, `dispose(): void`, `getBounds(): Box3`; `loadUniverseAssets()` with lazy GLTFLoader and disposal.

- [ ] **Step 1: Write failing tests** asserting builders create one sphere per subject with landmark metadata, 4–6 main islands per planet viewport with offscreen islands reachable, stage stations on one island, no shared base platform, five visual states emit distinct `userData.visualState` and `userData.shape`, and `dispose()` releases geometries/materials/textures.
- [ ] **Step 2: Run** `pnpm --dir frontend/apps/child test:run src/components/learning/knowledgeUniverse/__tests__/UniverseSceneBuilder.test.ts`; expected FAIL.
- [ ] **Step 3: Implement builders** using Sphere/Cylinder/Cone/Lathe/Torus geometry, instanced decor, realistic rock strata, warm key + blue fill, restrained bloom, star/nebula background. No Emoji, no white floating cards, no dense labels.
- [ ] **Step 4: Run same command**; expected PASS. Run `pnpm --dir frontend/apps/child lint src/components/learning/knowledgeUniverse` and fix touched files only.
- [ ] **Step 5: Commit** scene builder and tests.

### Task 4: Scene component, camera and HUD

**Files:**
- Create: `frontend/apps/child/src/components/learning/knowledgeUniverse/UniverseScene.vue`
- Create: `frontend/apps/child/src/components/learning/knowledgeUniverse/UniverseHud.vue`
- Create: `frontend/apps/child/src/components/learning/knowledgeUniverse/UniverseNodeOverlay.vue`
- Test: `frontend/apps/child/src/components/learning/knowledgeUniverse/__tests__/UniverseScene.test.ts`

**Interfaces:**
- Consumes: `useSceneLifecycle`, `OrbitCameraController`, `projectSceneLabels`, `useReducedMotion`, Task 3 scene builder.
- Produces: component emits `select-subject`, `select-island`, `select-stage`, `start-topic`, `back`, `renderer-state`; exposes `focus`, `reset`, `restore`, `dispose`.

- [ ] **Step 1: Write failing tests** asserting 44px hit areas, keyboard Enter/Space activation, drag threshold suppress click, 700ms flight generation guard, back restores previous camera/selection, HUD has only back/title/progress/reset and one bottom action.
- [ ] **Step 2: Run** `pnpm --dir frontend/apps/child test:run src/components/learning/knowledgeUniverse/__tests__/UniverseScene.test.ts`; expected FAIL.
- [ ] **Step 3: Implement component** with WebGPURenderer init, rendered backend detection, pointer raycast, camera transitions, visibility/deactivate pause, context loss fallback, reduced-motion instant transitions, and accessible overlay.
- [ ] **Step 4: Run same command**; expected PASS.
- [ ] **Step 5: Commit** component/tests.

### Task 5: Page integration and learning loop

**Files:**
- Modify: `frontend/apps/child/src/pages/learning/LearningCastle3DPage.vue`
- Modify: `frontend/apps/child/src/i18n/locales/zh-CN.ts`
- Modify: `frontend/apps/child/src/i18n/locales/en-US.ts`
- Test: `frontend/apps/child/src/pages/learning/__tests__/LearningCastle3DPage.test.ts`
- Test: `frontend/apps/child/src/components/learning/__tests__/PracticeResultSummary.castle.spec.ts`

**Interfaces:**
- Consumes: Task 4 component; existing `fetchCastle`, `getTopicDetail`, router; ChildLayout tabbar.
- Produces: state `{level, subject, domain, family, stage, topicId}`; `/learning/practice/:topicId?mode=practice|review`; return restores state and refreshes mastery; `?new=` celebration preserved.

- [ ] **Step 1: Write failing tests** for title product name, tabbar/shell unchanged, level navigation state, practice mode from review/mastery, return with `?new=` topic restores stage and calls `fetchCastle`, and no bottom popup list.
- [ ] **Step 2: Run** `pnpm --dir frontend/apps/child test:run src/pages/learning/__tests__/LearningCastle3DPage.test.ts src/components/learning/__tests__/PracticeResultSummary.castle.spec.ts`; expected FAIL.
- [ ] **Step 3: Implement integration**; keep `KnowledgeCastle` fallback path; no changes to scoring or question APIs.
- [ ] **Step 4: Run same command**; expected PASS.
- [ ] **Step 5: Commit** integration/i18n/tests.

### Task 6: Visual acceptance harness and A/B/C comparison

**Files:**
- Create: `tests/e2e/knowledge-universe-visual.spec.ts`
- Create: `docs/design/knowledge-universe/verification/screenshots/` (generated PNGs, gitignored per tests AGENTS)
- Create: `docs/design/knowledge-universe/verification/comparison.md`

**Interfaces:**
- Consumes: DEV-only `?preview=universe-fixture` deterministic fixture and real authenticated child session.
- Produces: A/B/C screenshots at 390×844, 430×932 and tablet viewport; side-by-side comparison report with PASS/FAIL per item.

- [ ] **Step 1: Add Playwright spec** that boots child app with fixture data, captures A/B/C at required viewports, asserts no bottom popup mask, scene canvas ratio ≥80%, labels not overlapping, and `data-renderer` recorded.
- [ ] **Step 2: Run** `pnpm exec playwright test tests/e2e/knowledge-universe-visual.spec.ts --project=chromium`; expected FAIL before implementation wiring.
- [ ] **Step 3: Wire DEV-only fixture** and rerun; expected PASS.
- [ ] **Step 4: Capture real production-data A/B/C** through authorized child session; if unavailable, mark “unverified” and state exact blocker; do not use fixture as production evidence.
- [ ] **Step 5: Write `comparison.md`** with per-item screenshot paths and PASS/FAIL for reference composition, color, model, light, depth, density, touch and occlusion.
- [ ] **Step 6: Commit** spec/report; screenshots remain ignored.

### Task 7: Functional/extension/performance verification and gates

**Files:**
- Create: `docs/design/knowledge-universe/verification/performance.md`
- Create: `docs/design/knowledge-universe/verification/logs/`
- Modify: `docs/design/knowledge-universe/verification/comparison.md` (link final results)

**Interfaces:**
- Consumes: all previous tasks; Chrome DevTools MCP or Playwright for real browser metrics; child lint/typecheck/test:run/build.
- Produces: measured FPS, first-interactive time, draw calls, triangles, asset bytes, frame time, 20x enter/exit leak log, and gate results.

- [ ] **Step 1: Run** `pnpm --dir frontend/apps/child lint && pnpm --dir frontend/apps/child typecheck && pnpm --dir frontend/apps/child test:run && pnpm --dir frontend/apps/child build`; record outputs.
- [ ] **Step 2: Run E2E** `pnpm exec playwright test tests/e2e/knowledge-universe-visual.spec.ts --project=chromium`; record output.
- [ ] **Step 3: Measure** stable scene FPS ≥30, first interactive ≤3s on named device/network/cache, draw calls, triangles, frame time, asset bytes; 20x enter/exit and check renderer info/listeners; record actual values or "not verified".
- [ ] **Step 4: Verify** empty/error/slow network/cross-subject bridges/rapid clicks/back restore/review mode/no-GPU fallback and scalability cases; each with logged evidence.
- [ ] **Step 5: Write final report** including unverified items, rollback steps (`git revert` task commits; route fallback flag to `KnowledgeCastle`), and do not claim done unless all gates pass.
- [ ] **Step 6: Commit** verification docs/logs.
