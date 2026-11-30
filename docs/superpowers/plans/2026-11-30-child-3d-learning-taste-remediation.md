# Child 3D Learning Taste Remediation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the child 3D ocean and castle from decorative scenes into readable, navigable learning maps with explicit progress, and replace the castle cylinder bars with a real castle metaphor children want to explore.

**Architecture:** Keep the existing `scene3d` lifecycle and camera framework. Move labels from WebGL sprites / raw projected text into bounded, keyboard-accessible HTML overlays driven by one shared projection helper. Add explicit progress and next-step HUD copy on the page layer. Rebuild castle tower geometry as castellated towers with gates, banners, facade bricks and windows while preserving the public camera and selection APIs.

**Tech Stack:** Vue 3 + TypeScript + Vite, three.js 0.187, existing `animeDriver` timelines, Vitest 4 + happy-dom, Vant/Clay design tokens, pnpm workspace commands.

**Spec:** [`tests/reports/ui-audit-2026-11-27.md`](../../reports/ui-audit-2026-11-27.md) and [`docs/superpowers/specs/2026-11-26-knowledge-ocean-3d-design.md`](../specs/2026-11-26-knowledge-ocean-3d-design.md)

## 优先级与合并项

- **P0 / Task 1 — 看得清、点得到：** 合并海洋 L0 标签重叠/裁切、L1 领域瓦片无标签、城堡塔标签聚团、键盘不可达问题；统一用 HTML overlay + 投影/碰撞/数量上限解决。
- **P0 / Task 2 — 看得懂学习状态：** 合并掌握度只有雾层/圆环编码、缺少图例、缺少下一步 CTA 问题；在 HUD 中给出精确 `已掌握 x/y`、图例和继续学习目标。
- **P0 / Task 3 — 城堡不是圆柱：** 按用户要求把儿童 3D 城堡从丑陋圆柱柱体重构为有塔身、城垛、门、旗帜、立面砖块的真实城堡，同时保持相机/拾取 API。
- **P1 / Task 4–5 — 反馈、可达性与家长端一致性：** 合并选中反馈、城堡标签可达、中文领域名泄漏、家长端城堡矩阵/裁切问题。
- **P2 / Task 6 — 可信任的证据：** 合并重复截图、缺少 L2 证据、缺少多宽度复验问题；同一 HEAD 重新截图并记录 pass/fail。

本分支已完成的入口跳转、推荐卡学科本地化、海洋层级 breadcrumb、家长端空态压缩与展开滚动，不再重复实现；Task 6 负责回归复验。

## Global Constraints

- 用户语言为中文；计划与交付说明使用中文。
- 不新增依赖；继续使用已安装的 `three`、`animejs`、`@types/three`。
- 单时钟：原有约束为 “only the render loop calls `tickDriver(now)`; every camera/island animation is a `createChildTimeline()` child. No direct `animejs` imports”。
- 懒加载：原有约束为 “dynamically `import('three')` (and any anime-dependent module) only after WebGL detection succeeds; no static three.js imports in the page or component that would pull three into the main bundle.”
- 生命周期：保留 `onDeactivated` / `visibilitychange` 暂停、`onActivated` 恢复、`onBeforeUnmount` dispose。
- 公共 API 冻结：`KnowledgeOcean3D` emits `previewSubject|selectSubject|previewDomain|selectDomain|zoomOut|fallback|interacted|oceanNavigation`；`CastlePanorama` exposes `focusTower(subject: string): Promise<void>` 与 `resetCamera(): Promise<void>`；`CameraController` / `frameCastle` 行为保持兼容。
- 移动优先验收视口为 390×844；所有新增交互元素最小 44×44px；不得出现横向滚动。
- 中文本地化不得泄漏 taxonomy slug；领域名统一通过 `domainLabel()`，学科名通过对应 `subjectLabel` / `t()` 路径。
- `prefers-reduced-motion` 下场景与 HUD 不得依赖动画才能读清。
- 增量格式化：只格式化本计划修改过的文件。

## Review Focus

- 390px 宽下 21 个学科标签互相遮挡或被裁切时，must 只显示可贴在对象上的少量标签，且键盘可 focus；测试见 Task 1 Step 1–4。
- L0/L1/L2 掌握度只有雾层/圆环/砖块编码，儿童无法解释时，must 同时显示明确 `已掌握 x/y` 与图例；测试见 Task 2 Step 1–4。
- WebGL 不可用、context lost 或零进度时，must 显示可见 fallback / 空结构而不是空白画布或 NaN；测试见 Task 1 Step 7、Task 3 Step 7、Task 6 Step 2。
- 21 座塔在手机窄屏下 must 保持紧凑 bounds、可见城堡主体、可点中且不裁切；测试见 Task 3 Step 1–4、Task 4 Step 1–4。
- 中文界面出现 `mathematics` / `Plant Life` 等原始 slug 时，must 走本地化并保留英文 locale 回退；测试见 Task 5 Step 1–4。

---

## File Structure

### New files

- `frontend/apps/child/src/components/learning/scene3d/projectSceneLabels.ts` — 通用世界坐标 → 屏幕坐标、边界剔除、碰撞剔除与可见数量上限。
- `frontend/apps/child/src/components/learning/scene3d/__tests__/projectSceneLabels.test.ts` — 上述纯函数测试。
- `frontend/apps/child/src/components/learning/ocean3d/OceanNodeOverlay.vue` — 海洋 L0/L1 的 HTML 标签按钮层。
- `frontend/apps/child/src/components/learning/ocean3d/__tests__/OceanNodeOverlay.test.ts` — 标签层渲染、a11y、点击测试。
- `frontend/apps/child/src/components/learning/castle3d/CastleTowerOverlay.vue` — 城堡塔楼 HTML 标签按钮层。
- `frontend/apps/child/src/components/learning/castle3d/__tests__/CastleTowerOverlay.test.ts` — 城堡标签层测试。
- `docs/superpowers/plans/2026-11-30-child-3d-learning-taste-remediation.md` — 本计划。

### Modified files

- `frontend/apps/child/src/components/learning/ocean3d/KnowledgeOcean3D.vue` — 移除 sprite 标签，接入共享投影与 HTML overlay。
- `frontend/apps/child/src/components/learning/ocean3d/OceanLabels.ts` — 删除；职责迁入 `projectSceneLabels.ts` 与 overlay。
- `frontend/apps/child/src/components/learning/ocean3d/__tests__/OceanLabels.test.ts` — 删除并替换为新测试。
- `frontend/apps/child/src/components/learning/ocean3d/__tests__/OceanLabelViewport.test.ts` — 删除并替换为新测试。
- `frontend/apps/child/src/components/learning/ocean3d/oceanGeometry.ts` — 节点透传 `topicCount` / `masteredCount`。
- `frontend/apps/child/src/components/learning/ocean3d/types.ts` — 新增 overlay label 类型。
- `frontend/apps/child/src/pages/learning/LearningOcean3DPage.vue` — 构建精确掌握度、图例、下一步 CTA。
- `frontend/apps/child/src/pages/learning/__tests__/LearningOcean3DPage.test.ts` — HUD/进度/CTA 测试。
- `frontend/apps/child/src/components/learning/KnowledgeOcean.vue` — `OceanSubject` / `OceanDomain` 增加可选 `masteredCount`。
- `frontend/apps/child/src/i18n/locales/zh-CN.ts` / `en-US.ts` — 新增 ocean3d、castle 图例/a11y 文案。
- `frontend/apps/child/src/components/learning/castle3d/CastleSceneBuilder.ts` — 塔楼从圆柱改为城堡几何。
- `frontend/apps/child/src/components/learning/castle3d/__tests__/CastleSceneBuilder.test.ts` — 城堡几何测试。
- `frontend/apps/child/src/components/learning/castle3d/CastlePanorama.vue` — 接入 HTML 塔标签与 a11y canvas 名称。
- `frontend/apps/child/src/components/learning/castle3d/TowerInterior.vue` — `domainLabel()` 本地化。
- `frontend/apps/child/src/components/learning/castle3d/__tests__/TowerInterior.test.ts` — 领域名本地化测试。
- `frontend/apps/main/src/components/learning/ParentKnowledgeCastle.vue` — 家长端城堡视觉语言、领域名本地化。
- `frontend/apps/main/src/components/learning/__tests__/ParentKnowledgeCastleLayout.test.ts` — 家长端城堡视觉与本地化测试。
- `frontend/apps/main/src/i18n/locales/zh-CN.ts` / `en-US.ts` — 家长端城堡新增文案（如需）。

---

### Task 1: Ocean readable labels and keyboard-navigable overlay

**Files:**
- Create: `frontend/apps/child/src/components/learning/scene3d/projectSceneLabels.ts`
- Create: `frontend/apps/child/src/components/learning/scene3d/__tests__/projectSceneLabels.test.ts`
- Create: `frontend/apps/child/src/components/learning/ocean3d/OceanNodeOverlay.vue`
- Create: `frontend/apps/child/src/components/learning/ocean3d/__tests__/OceanNodeOverlay.test.ts`
- Modify: `frontend/apps/child/src/components/learning/ocean3d/KnowledgeOcean3D.vue`
- Modify: `frontend/apps/child/src/components/learning/ocean3d/oceanGeometry.ts`
- Modify: `frontend/apps/child/src/components/learning/ocean3d/types.ts`
- Delete: `frontend/apps/child/src/components/learning/ocean3d/OceanLabels.ts`
- Delete: `frontend/apps/child/src/components/learning/ocean3d/__tests__/OceanLabels.test.ts`
- Delete: `frontend/apps/child/src/components/learning/ocean3d/__tests__/OceanLabelViewport.test.ts`

**Interfaces:**
- Consumes: `OceanSubject` / `OceanDomain` from `KnowledgeOcean.vue`; `OceanCameraNode`, `composeDomainId`, `parseDomainId` from `ocean3d/types.ts`.
- Produces:
  - `projectSceneLabels<T>(items: SceneLabelInput<T>[], camera: PerspectiveCamera, viewport: { width: number; height: number }): SceneProjectedLabel<T>[]`
  - `resolveSceneLabelVisibility<T>(labels: SceneProjectedLabel<T>[], viewport: { width: number; height: number }, maxVisible: number): Set<string>`
  - `OceanRenderNode` in `ocean3d/types.ts`: extends `OceanCameraNode` with `displayName: string; icon: string; topicCount: number; masteredCount: number`.
  - `OceanLabels.ts` is deleted; no sprite-label API remains.
  - `OceanOverlayLabel` in `ocean3d/types.ts`: `{ id: string; screenX: number; screenY: number; displayName: string; icon: string; masteredCount: number; topicCount: number; selected: boolean }`.
  - `OceanNodeOverlay` emits `select: [id: string]`.
  - L1 entry reframes on the active domain cluster via the existing `getActiveCluster()` / `diveTo()` path; extend `LearningOcean3DFraming.test.ts` with an assertion that `getActiveCluster()` computes the centroid of `activeNodes`, not a raw L0 island.

- [ ] **Step 1: Write failing tests for shared projection and collision rules**

Create `scene3d/__tests__/projectSceneLabels.test.ts` with these cases:

```ts
import { PerspectiveCamera, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { projectSceneLabels, resolveSceneLabelVisibility } from '../projectSceneLabels'

const camera = new PerspectiveCamera(55, 390 / 844, 0.1, 200)
camera.position.set(0, 10, 20)
camera.lookAt(new Vector3(0, 0, 0))
camera.updateProjectionMatrix()
camera.updateMatrixWorld()

function label(id: string, x: number, y: number, z: number, priority = 1) {
  return { id, worldPosition: new Vector3(x, y, z), width: 120, height: 40, priority }
}

it('projects world positions into viewport pixels', () => {
  const projected = projectSceneLabels([label('center', 0, 2, 0)], camera, { width: 390, height: 844 })
  expect(projected[0].x).toBeGreaterThan(0)
  expect(projected[0].x).toBeLessThan(390)
  expect(projected[0].y).toBeGreaterThan(0)
  expect(projected[0].y).toBeLessThan(844)
})

it('hides labels whose full pill would leave the viewport', () => {
  const projected = projectSceneLabels(
    [label('left', -100, 2, 0), label('right', 100, 2, 0)],
    camera,
    { width: 390, height: 844 },
  )
  const visible = resolveSceneLabelVisibility(projected, { width: 390, height: 844 }, 10)
  expect(visible.has('left')).toBe(false)
  expect(visible.has('right')).toBe(true)
})

it('keeps the higher-priority label and hides colliding labels', () => {
  const projected = projectSceneLabels(
    [label('selected', 0, 2, 0, 0), label('other', 0.1, 2, 0.1, 5)],
    camera,
    { width: 390, height: 844 },
  )
  const visible = resolveSceneLabelVisibility(projected, { width: 390, height: 844 }, 10)
  expect([...visible]).toEqual(['selected'])
})

it('caps visible labels at the provided maximum', () => {
  const projected = projectSceneLabels(
    [0, 1, 2, 3].map((i) => label(`l${i}`, i - 2, 2, 0, i)),
    camera,
    { width: 390, height: 844 },
  )
  const visible = resolveSceneLabelVisibility(projected, { width: 390, height: 844 }, 2)
  expect(visible.size).toBe(2)
})
```

- [ ] **Step 2: Run the projection tests to verify they fail**

Run: `cd frontend/apps/child && pnpm test:run -- src/components/learning/scene3d/__tests__/projectSceneLabels.test.ts`
Expected: FAIL because `projectSceneLabels` / `resolveSceneLabelVisibility` do not exist.

- [ ] **Step 3: Implement `projectSceneLabels.ts`**

Implement the two exported functions with these exact behaviors:
- `projectSceneLabels` clones each `worldPosition`, calls `project(camera)`, converts NDC to pixels, and marks `visible: false` when projected z is outside `[-1, 1]`.
- `resolveSceneLabelVisibility` sorts by ascending `priority`, rejects candidates whose pill box would cross the viewport edge, rejects candidates overlapping an already placed pill by more than 4px, and stops after `maxVisible`.
- Use `width` / `height` as already-measured pill dimensions; do not import `three` statically in the page component.

- [ ] **Step 4: Run the projection tests to verify they pass**

Run: `cd frontend/apps/child && pnpm test:run -- src/components/learning/scene3d/__tests__/projectSceneLabels.test.ts`
Expected: PASS, 4 tests.

- [ ] **Step 5: Write failing overlay component tests**

Create `ocean3d/__tests__/OceanNodeOverlay.test.ts`:

```ts
it('renders only given labels as 44px buttons with localized text', async () => {
  const wrapper = mount(OceanNodeOverlay, {
    props: {
      labels: [{
        id: 'math', screenX: 120, screenY: 300, displayName: '数学',
        icon: '📐', masteredCount: 2, topicCount: 5, selected: false,
      }],
    },
  })
  const button = wrapper.get('[data-test="ocean-overlay-label"]')
  expect(button.text()).toContain('数学')
  expect(button.text()).toContain('2/5')
  expect(button.attributes('aria-label')).toContain('数学')
  expect(button.attributes('style')).toContain('120px')
})

it('emits select when a label is activated by keyboard click', async () => {
  const wrapper = mount(OceanNodeOverlay, { props: { labels: [...] } })
  await wrapper.get('[data-test="ocean-overlay-label"]').trigger('click')
  expect(wrapper.emitted('select')?.[0]).toEqual(['math'])
})
```

- [ ] **Step 6: Implement `OceanNodeOverlay.vue`**

Use `<button type="button" class="ocean-node-label" data-test="ocean-overlay-label">`; style with `left: ${screenX}px; top: ${screenY}px; transform: translate(-50%, -100%)`; min-height 44px; selected labels use `--color-primary` border. Do not add a caption under the visual.

- [ ] **Step 7: Replace sprite labels inside `KnowledgeOcean3D.vue`**

Remove `createOceanLabels` import, label sprites creation, `labels.sprites` add/remove, and sprite update calls. Add:
- `overlayLabels = ref<OceanOverlayLabel[]>([])`
- In `onFrame`, after camera updates, project `activeNodes` with `projectSceneLabels`, apply `resolveSceneLabelVisibility` with `maxVisible = container.clientWidth < 640 ? 6 : 10`, and write the visible subset to `overlayLabels`.
- Derive priority: selected node = 0, others = distance from camera; selected id is `selectedDomain` at L1 or `selectedSubject` at L0.
- Render `<OceanNodeOverlay :labels="overlayLabels" @select="onOverlaySelect" />` inside the container.
- `onOverlaySelect(id: string)` dispatches `selectSubject` at L0 and `selectDomain` at L1 using the existing `dispatchPick` payload shape.

- [ ] **Step 8: Add an L1 framing regression**

Extend `ocean3d/__tests__/LearningOcean3DFraming.test.ts`:

```ts
it('frames L1 on the centroid of the active domain nodes', () => {
  const source = readFileSync(sourcePath, 'utf8')
  expect(source).toContain('const x = nodes.reduce((sum, node) => sum + node.x, 0) / nodes.length')
  expect(source).toContain('const z = nodes.reduce((sum, node) => sum + node.z, 0) / nodes.length')
})
```

- [ ] **Step 9: Run all ocean label tests to verify they pass**

Run: `cd frontend/apps/child && pnpm test:run -- src/components/learning/scene3d/__tests__/projectSceneLabels.test.ts src/components/learning/ocean3d/__tests__/OceanNodeOverlay.test.ts src/components/learning/ocean3d/__tests__/KnowledgeOcean3D.test.ts src/components/learning/ocean3d/__tests__/LearningOcean3DFraming.test.ts`
Expected: PASS. Update stale sprite assertions in `KnowledgeOcean3D.test.ts` to assert the overlay instead of sprites.

- [ ] **Step 10: Commit**

```bash
git add frontend/apps/child/src/components/learning/scene3d frontend/apps/child/src/components/learning/ocean3d frontend/apps/child/src/components/learning/KnowledgeOcean.vue
git commit -m "fix(child): make 3D ocean labels readable and selectable" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 2: Explicit mastery, legend and next action in the ocean HUD

**Files:**
- Modify: `frontend/apps/child/src/components/learning/KnowledgeOcean.vue`
- Modify: `frontend/apps/child/src/pages/learning/LearningOcean3DPage.vue`
- Modify: `frontend/apps/child/src/pages/learning/__tests__/LearningOcean3DPage.test.ts`
- Modify: `frontend/apps/child/src/i18n/locales/zh-CN.ts`
- Modify: `frontend/apps/child/src/i18n/locales/en-US.ts`

**Interfaces:**
- Consumes: `levelLabel` from current page; `reduceMastery()` in `LearningOcean3DPage.vue`; `OceanSubject` / `OceanDomain` types.
- Produces:
  - `masterySummary: ComputedRef<string>`
  - `nextTopic: ComputedRef<{ id: string; label: string } | null>`
  - i18n keys under `learning.ocean3d`: `mastered`, `legendFog`, `legendRing`, `next`, `allMastered`.

- [ ] **Step 1: Write failing page tests for HUD progress and next action**

Add to `LearningOcean3DPage.test.ts`:

```ts
it('shows exact mastered/total counts for the current ocean level', async () => {
  const { wrapper } = await mountPage()
  await settled(wrapper)
  expect(wrapper.get('[data-test="ocean3d-mastery"]').text()).toContain('已掌握 1/6')

  wrapper.findComponent({ name: 'KnowledgeOcean3D' }).vm.$emit('selectSubject', 'mathematics')
  await wrapper.vm.$nextTick()
  expect(wrapper.get('[data-test="ocean3d-mastery"]').text()).toContain('已掌握 1/3')
})

it('shows a legend and a next topic button', async () => {
  const { wrapper, router } = await mountPage()
  await settled(wrapper)
  expect(wrapper.text()).toContain('雾越淡，掌握越多')
  expect(wrapper.text()).toContain('金色圆环表示已掌握的比例')
  const next = wrapper.get('[data-test="ocean3d-next"]')
  expect(next.text()).toContain('继续学习')
  await next.trigger('click')
  expect(router.currentRoute.value.path).toMatch(/\/learning\/topic\//)
})
```

Use the existing fixture rows so L0 total is 6 mastered 1 and mathematics is 3 total mastered 1. If the fixture differs, adjust the fixture once, not the assertion style.

- [ ] **Step 2: Run the new tests to verify they fail**

Run: `cd frontend/apps/child && pnpm test:run -- src/pages/learning/__tests__/LearningOcean3DPage.test.ts`
Expected: FAIL because `[data-test="ocean3d-mastery"]` and `[data-test="ocean3d-next"]` do not exist.

- [ ] **Step 3: Add i18n copy**

Add to both locales under `learning.ocean3d`:
- zh-CN: `mastered: '已掌握 {mastered}/{total}'`, `legendFog: '雾越淡，掌握越多'`, `legendRing: '金色圆环表示已掌握的比例'`, `next: '继续学习：{name}'`, `allMastered: '都学会了，真棒！'`
- en-US: `mastered: '{mastered}/{total} mastered'`, `legendFog: 'Less fog means more mastery'`, `legendRing: 'The gold ring shows what you know'`, `next: 'Continue: {name}'`, `allMastered: 'All done — great job!'`

- [ ] **Step 4: Implement HUD derivation**

In `LearningOcean3DPage.vue`:
- Extend `subjects` / `domains` with `masteredCount: stats.mastered`.
- Add optional `masteredCount?: number` to `OceanSubject` / `OceanDomain` in `KnowledgeOcean.vue`.
- `masterySummary` chooses: topic level → selected domain rows; subject selected → all domains of subject; L0 → all topic rows. Uses `reduceMastery` so no rounding is needed.
- `nextTopic` returns the first `topicIndex` row whose `progressByTopicId` value is not `mastered`, with label `row.name_zh || row.name || row.id`, scoped to selected subject/domain when one is active.
- Render a `p data-test="ocean3d-mastery"`, a two-item legend row, and a `button data-test="ocean3d-next"` with `router.push('/learning/topic/' + nextTopic.value.id)`; when there is no next topic, render `allMastered` text instead of a disabled button.

- [ ] **Step 5: Run the page test to verify it passes**

Run: `cd frontend/apps/child && pnpm test:run -- src/pages/learning/__tests__/LearningOcean3DPage.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add frontend/apps/child/src/components/learning/KnowledgeOcean.vue frontend/apps/child/src/pages/learning/LearningOcean3DPage.vue frontend/apps/child/src/pages/learning/__tests__/LearningOcean3DPage.test.ts frontend/apps/child/src/i18n/locales
git commit -m "fix(child): explain ocean mastery and next step" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 3: Rebuild the child 3D castle as an actual castle

**Files:**
- Modify: `frontend/apps/child/src/components/learning/castle3d/CastleSceneBuilder.ts`
- Modify: `frontend/apps/child/src/components/learning/castle3d/__tests__/CastleSceneBuilder.test.ts`
- Modify: `frontend/apps/child/src/i18n/locales/zh-CN.ts`
- Modify: `frontend/apps/child/src/i18n/locales/en-US.ts`

**Interfaces:**
- Consumes: `CastleIndex`, `CastleTower`, `CastleFloor`, `CastleWindow` from `@/api/learning`; `resolveThemeColor` from `scene3d/resolveThemeColor`.
- Produces: same exports as before: `buildCastleScene`, `buildTower`, `buildFloor`, `buildBrick`, `buildWindows`, `calcBrickCount`, `getTowerCenter`, `getCastleBounds`, `disposeScene`, `CastleScene`.
- New `userData.type` values: `tower-shell`, `battlement`, `castle-gate`, `banner`, `tower-door`.

- [ ] **Step 1: Write failing geometry tests**

Add to `CastleSceneBuilder.test.ts`:

```ts
it('renders a castellated tower shell instead of a cylinder', () => {
  const tower = buildTower(mockTower, 0)
  const types = collectUserDataType(tower)
  expect(types).toContain('tower-shell')
  expect(types.filter((t) => t === 'battlement').length).toBeGreaterThanOrEqual(4)
  expect(types).toContain('tower-door')
  expect(types).toContain('banner')
})

it('places progress bricks on the tower facade', () => {
  const floor = buildFloor(mockFloor, 0)
  expect(floor.children.length).toBeGreaterThan(0)
  for (const brick of floor.children as Mesh[]) {
    expect(brick.position.z).toBeGreaterThan(0)
  }
})

it('keeps a compact castle footprint on a phone', () => {
  const towers = Array.from({ length: 21 }, (_, i) => ({ ...mockTower, subject: `subject-${i}` }))
  const scene = buildCastleScene({ towers, windows: [], streak_days: 0 })
  const bounds = getCastleBounds(scene)
  expect(bounds.size.x).toBeLessThan(30)
  expect(bounds.size.z).toBeLessThan(30)
  expect(bounds.size.y).toBeGreaterThan(2)
  expect(collectUserDataType(scene.root)).toContain('castle-gate')
})
```

Add a source assertion in the same test file: `expect(builderSource).not.toContain('new CylinderGeometry')`.

- [ ] **Step 2: Run the geometry tests to verify they fail**

Run: `cd frontend/apps/child && pnpm test:run -- src/components/learning/castle3d/__tests__/CastleSceneBuilder.test.ts`
Expected: FAIL because the current tower uses `CylinderGeometry` and has no battlements/door/banner.

- [ ] **Step 3: Implement castle geometry**

In `CastleSceneBuilder.ts`:
- Replace the tower body with a square or octagonal `BoxGeometry` / `ExtrudeGeometry` shell; keep `userData = { subject, type: 'tower' }` on the pickable body mesh.
- Add battlement blocks around the top, a door mesh on the front face, and a banner or pennant above the tower; all use resolved theme colors and are disposed by the existing `disposeScene`.
- Change `buildFloor` so each brick is positioned on the front facade (`z > 0`) instead of inside the tower; keep `userData.type === 'brick'` and cap count at 8.
- Change `buildWindows` so windows sit on the front/side facade and remain raycast targets with `userData.type === 'window'`.
- Add a low central gate/wall group between tower rows with `userData.type === 'castle-gate'` so the overview reads as one castle, not isolated columns.
- Do not change `frameCastle` or public function signatures.

- [ ] **Step 4: Run the geometry tests to verify they pass**

Run: `cd frontend/apps/child && pnpm test:run -- src/components/learning/castle3d/__tests__/CastleSceneBuilder.test.ts src/components/learning/castle3d/__tests__/integration.test.ts src/components/learning/scene3d/__tests__/OrbitCameraController.test.ts`
Expected: PASS, including 20 mount/unmount cycles with no timeline or physics leaks.

- [ ] **Step 5: Add castle HUD a11y copy**

Add `learning.castle.a11yLabel` / `learning.castle3d.legend` copy in both locales:
- zh-CN: `a11yLabel: '知识城堡地图'`, `legend: '每层是一个领域，每块砖都是学会的知识点'`
- en-US: `a11yLabel: 'Knowledge castle map'`, `legend: 'Each floor is a domain; each brick is a topic you learned'`

Render the legend under `.castle3d-hud__subtitle` in `LearningCastle3DPage.vue`.

- [ ] **Step 6: Commit**

```bash
git add frontend/apps/child/src/components/learning/castle3d frontend/apps/child/src/pages/learning/LearningCastle3DPage.vue frontend/apps/child/src/i18n/locales
git commit -m "fix(child): rebuild 3D castle as a castellated learning world" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 4: Castle tower labels, selection feedback and keyboard access

**Files:**
- Create: `frontend/apps/child/src/components/learning/castle3d/CastleTowerOverlay.vue`
- Create: `frontend/apps/child/src/components/learning/castle3d/__tests__/CastleTowerOverlay.test.ts`
- Modify: `frontend/apps/child/src/components/learning/castle3d/CastlePanorama.vue`

**Interfaces:**
- Consumes: `projectSceneLabels`, `resolveSceneLabelVisibility` from Task 1; `getTowerCenter` and `getCastleBounds` from `CastleSceneBuilder`; `CastlePanorama` props / emits.
- Produces: `CastleTowerOverlay` props `{ labels: CastleTowerLabel[] }`, emits `select: [subject: string]`; `CastleTowerLabel` is local to the component file and contains `{ id, screenX, screenY, name, icon, mastered, total, selected }`.

- [ ] **Step 1: Write failing overlay tests**

```ts
it('renders tower buttons with localized names and progress', () => {
  const wrapper = mount(CastleTowerOverlay, {
    props: {
      labels: [{ id: 'math', screenX: 100, screenY: 250, name: '数学', icon: '📐', mastered: 4, total: 10, selected: false }],
    },
  })
  const button = wrapper.get('[data-test="castle-tower-label"]')
  expect(button.text()).toContain('数学')
  expect(button.text()).toContain('4/10')
  expect(button.attributes('aria-label')).toContain('数学塔')
})

it('emits select for keyboard-accessible tower labels', async () => {
  const wrapper = mount(CastleTowerOverlay, { props: { labels: [...] } })
  await wrapper.get('[data-test="castle-tower-label"]').trigger('click')
  expect(wrapper.emitted('select')?.[0]).toEqual(['math'])
})
```

- [ ] **Step 2: Run the overlay tests to verify they fail**

Run: `cd frontend/apps/child && pnpm test:run -- src/components/learning/castle3d/__tests__/CastleTowerOverlay.test.ts`
Expected: FAIL because `CastleTowerOverlay` does not exist.

- [ ] **Step 3: Implement `CastleTowerOverlay.vue`**

Use `<button type="button" data-test="castle-tower-label">`, min-height 44px, `role` native button, and `:aria-label="$t('learning.castle.towerA11y', { subject: label.name, mastered: label.mastered, total: label.total })"`. Keep the pill within 160px width and use `overflow: hidden; text-overflow: ellipsis` for long names.

- [ ] **Step 4: Replace staggered raw labels in `CastlePanorama.vue`**

- Remove `aria-hidden="true"` label div and the `index % 2` stagger logic.
- In `onFrame`, project tower centers via `projectSceneLabels` and filter with `resolveSceneLabelVisibility` (`maxVisible = width < 640 ? 8 : 12`).
- Add `:aria-label="t('learning.castle.a11yLabel')"` to the canvas.
- Render `<CastleTowerOverlay :labels="towerLabels" @select="emit('towerSelect', $event)" />`.
- Keep `focusTower` / `resetCamera` expose unchanged.

- [ ] **Step 5: Run castle label and panorama tests**

Run: `cd frontend/apps/child && pnpm test:run -- src/components/learning/castle3d/__tests__/CastleTowerOverlay.test.ts src/components/learning/castle3d/__tests__/integration.test.ts src/pages/learning/__tests__/LearningCastle3DPage.test.ts`
Expected: PASS. Update any stale `aria-hidden` assertions in `LearningCastle3DPage.test.ts`.

- [ ] **Step 6: Commit**

```bash
git add frontend/apps/child/src/components/learning/castle3d
git commit -m "fix(child): make 3D castle towers readable and keyboard selectable" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 5: Localization and parent-side castle taste fixes

**Files:**
- Modify: `frontend/apps/child/src/components/learning/castle3d/TowerInterior.vue`
- Modify: `frontend/apps/child/src/components/learning/castle3d/__tests__/TowerInterior.test.ts`
- Modify: `frontend/apps/main/src/components/learning/ParentKnowledgeCastle.vue`
- Modify: `frontend/apps/main/src/components/learning/__tests__/ParentKnowledgeCastleLayout.test.ts`
- Modify: `frontend/apps/main/src/utils/domainLabel.ts` only if a shared root-floor fallback is needed.
- Modify: `frontend/apps/main/src/i18n/locales/zh-CN.ts` / `en-US.ts` if new copy is added.

**Interfaces:**
- Consumes: `domainLabel(t, domain)` from both apps; `subjectLabel(t, subject)` from main app.
- Produces: `floorLabel(floor: CastleFloor): string` in `TowerInterior.vue` and `ParentKnowledgeCastle.vue`, both returning localized domain labels and `learning.castle.rootFloor` for empty domain.

- [ ] **Step 1: Write failing localization tests**

In `TowerInterior.test.ts`:

```ts
it('localizes domain names in Chinese', () => {
  const wrapper = mountInterior()
  const domains = wrapper.findAll('.tower-floor__domain').map((n) => n.text())
  expect(domains).toContain('分数')
  expect(domains).toContain('几何')
  expect(domains.join(' ')).not.toContain('Fractions')
})
```

In `ParentKnowledgeCastleLayout.test.ts`:

```ts
it('renders localized floor names and castle battlements', () => {
  expect(source).toContain('domainLabel(t,')
  expect(source).toContain('tower__battlement')
  expect(source).not.toMatch(/\.castle-strip\s*\{[^}]*overflow-x:\s*auto/s)
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run:
`cd frontend/apps/child && pnpm test:run -- src/components/learning/castle3d/__tests__/TowerInterior.test.ts`
`cd frontend/apps/main && pnpm test:run -- src/components/learning/__tests__/ParentKnowledgeCastleLayout.test.ts`
Expected: FAIL because raw `floor.domain` is rendered and parent castle has no battlements.

- [ ] **Step 3: Implement localized floor labels**

In both `TowerInterior.vue` and `ParentKnowledgeCastle.vue`:
- Add `floorLabel(floor: CastleFloor): string` returning `floor.domain ? domainLabel(t, floor.domain) : t('learning.castle.rootFloor')`.
- Replace visible and `aria-label` uses of raw `floor.domain` with `floorLabel(floor)`.
- Keep `subjectLabel(t, tower.subject)` in parent tower headers and preserve the current two-column mobile grid.

- [ ] **Step 4: Improve parent castle visual language**

In `ParentKnowledgeCastle.vue`:
- Add a `.tower__battlement` row above `.tower__cap`; use CSS blocks with `background: var(--tower-color)`.
- Give `.floor` a brick-wall border style and `.window` a castle-window shape (rounded top, darker inner line) without changing event behavior.
- Keep the existing compact `.module-empty` / `scrollIntoView` behavior in `BabyLearningPage.vue`; do not reintroduce tall empty cards or a horizontal scroll strip.

- [ ] **Step 5: Run both test suites**

Run:
`cd frontend/apps/child && pnpm test:run -- src/components/learning/castle3d/__tests__/TowerInterior.test.ts src/components/learning/__tests__/LearningRecommendationCard.test.ts`
`cd frontend/apps/main && pnpm test:run -- src/components/learning/__tests__/ParentKnowledgeCastleLayout.test.ts src/pages/__tests__/BabyLearningLayoutRegression.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add frontend/apps/child/src/components/learning/castle3d frontend/apps/main/src/components/learning frontend/apps/main/src/i18n/locales frontend/apps/child/src/i18n/locales
git commit -m "fix(learning): localize castle floors and polish parent skyline" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 6: Full verification and trustworthy screenshot evidence

**Files:**
- Create: `tests/reports/child-3d-taste-remediation-2026-11-30.md`
- Screenshots: `dogfood-output/3d-child-ocean-l0-verified.png`, `dogfood-output/3d-child-ocean-l1-verified.png`, `dogfood-output/3d-child-ocean-l2-verified.png`, `dogfood-output/3d-child-castle-l0-verified.png`, `dogfood-output/3d-child-castle-l1-verified.png`, `dogfood-output/3d-parent-castle-verified.png`

**Interfaces:**
- Consumes: all changed frontend code from Tasks 1–5.
- Produces: one report with distinct screenshots and explicit pass/fail evidence.

- [ ] **Step 1: Run module verification commands**

Run:

```bash
cd frontend/apps/child && pnpm test:run && pnpm typecheck && pnpm lint
cd frontend/apps/main && pnpm test:run && pnpm typecheck && pnpm lint
```

Expected: PASS, including existing WebGL fallback / context-loss tests. If lint fails only on untouched files, fix only files changed by this plan and state the untouched failures explicitly.

- [ ] **Step 2: Verify no blank or duplicated evidence**

Run:

```bash
shasum -a 256 dogfood-output/3d-child-ocean-l0-verified.png dogfood-output/3d-child-ocean-l1-verified.png dogfood-output/3d-child-ocean-l2-verified.png dogfood-output/3d-child-castle-l0-verified.png dogfood-output/3d-child-castle-l1-verified.png dogfood-output/3d-parent-castle-verified.png
```

Expected: six different hashes. `3d-child-castle-l0-verified.png` must show towers, battlements and labels; `3d-child-ocean-l1-verified.png` must show labeled domain tiles; `3d-child-ocean-l2-verified.png` must show the topic layer.

- [ ] **Step 3: Capture screenshots at four widths**

Using `numina-sim-test` taste workflow at 390×844, 768×1024, 1024×768 and 1440×900, capture:
- `/learning/ocean-3d` L0, L1, L2
- `/learning/castle-3d` panorama and one tower interior
- parent learning castle expanded

Expected: no horizontal scroll, no blank canvas, no clipped long labels, all new controls ≥44px.

- [ ] **Step 4: Write the verification report**

Create `tests/reports/child-3d-taste-remediation-2026-11-30.md` with sections:
- 测试环境
- 测试命令与结果（含 child/main 的 test、typecheck、lint）
- 截图证据（相对路径 + 每张截图的一句话结论）
- 未解决项（如有，必须写明“未验证”而非推断）

- [ ] **Step 5: Commit**

```bash
git add tests/reports/child-3d-taste-remediation-2026-11-30.md
git commit -m "test(child): document verified 3D learning fixes" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```
