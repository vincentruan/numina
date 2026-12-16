# Numina 3D 资产集成报告

日期：2026-12-13
范围：`frontend/apps/child` 知识宇宙 A「我的知识宇宙」、B「数学星球」、C「分数浮岛」。

## 结论

已把 9 个 GLB 作为**纯视觉层**接入现有三层场景，沿用原有 renderer、scene、camera、raycaster、pick target、业务状态与唯一 render loop。API、Pinia、路由、掌握度、关卡锁定/解锁、知识图谱与练习跳转均未修改。模型加载失败继续走现有程序化/sprite fallback；`prefers-reduced-motion` 下动画不更新。

浏览器端 A/B/C 交互、WebGPU/WebGL2 实际渲染和 reduced-motion 运行时**未验证完成**：本地后端登录接口返回 502，无法进入知识宇宙页面。静态资源 URL/MIME 已在 dev server 验证。

## 新增/修改文件

### 新增
- `frontend/apps/child/public/assets/3d/numina/models/*.glb`（9 个，来自用户提供的包）
- `frontend/apps/child/public/assets/3d/numina/textures/*.png`（4 张，来自用户提供的包）
- `frontend/apps/child/public/assets/3d/numina/materials/numina-pbr-materials.json`（来自用户提供的包）
- `frontend/apps/child/src/components/learning/knowledgeUniverse/NuminaAssetRuntime.ts`
  - `BASE_URL` 感知的资源 URL、GLTF 解析缓存、独立实例、动画注册/注销、场景级资产包与失败降级。
- `frontend/apps/child/src/components/learning/knowledgeUniverse/__tests__/NuminaAssetRuntime.test.ts`
- `docs/superpowers/specs/2026-12-13-numina-3d-asset-integration.md`
- `docs/superpowers/plans/2026-12-13-numina-3d-asset-integration.md`
- `docs/NUMINA_3D_INTEGRATION_REPORT.md`

### 修改
- `frontend/apps/child/src/components/learning/knowledgeUniverse/UniverseSceneBuilder.ts`
  - `buildUniverseScene` 增加可选第六参数 `numina?: NuminaAssetSet`。
  - A/B/C 挂载视觉-only `numinaArt`；保持 `pickTargets`/`framingTargets` 原语义。
  - 新增 `numinaAnimator` 可选字段；dispose 时注销动画引用。
- `frontend/apps/child/src/components/learning/knowledgeUniverse/UniverseScene.vue`
  - 延迟准备 GLB 包，传入 builder；在现有 `onFrame` 计算 delta 并调用 `numinaAnimator.update`。
  - 页面不可见/卸载沿用现有 lifecycle pause/destroy；最终 dispose 时释放资产包和缓存。
  - WebGPURenderer 初始化与内部 WebGL2 fallback 未改。
- `frontend/apps/child/src/components/learning/knowledgeUniverse/__tests__/UniverseSceneBuilder.test.ts`
- `frontend/apps/child/src/components/learning/knowledgeUniverse/__tests__/UniverseScene.test.ts`

## 阶段一：GLB 加载验证

- Three.js 版本：`three@0.187.0`（来自 `frontend/apps/child/package.json` 与 lockfile）。
- `GLTFLoader` 导入：`three/addons/loaders/GLTFLoader.js`，与当前版本兼容。
- 验证方式：Node 中使用当前工作区 `three` 与 `GLTFLoader.parse()` 逐个解析磁盘 GLB；dev server 中逐个请求 public URL 检查 HTTP 状态/MIME。
- 浏览器 Network 面板无法进入页面后查看；改用同一 dev server 的直接 HTTP 请求完成等价的 URL/MIME 检查。

| GLB | 磁盘文件 | URL | HTTP/MIME | Mesh 数 | 包围盒尺寸 (x,y,z) |
|---|---|---|---|---:|---|
| balance-scale.glb | 17,492 B | `/child/assets/3d/numina/models/balance-scale.glb` | 200 / model/gltf-binary | 8 | 1.60, 1.33, 1.05 |
| challenge-portal.glb | 33,188 B | `/child/assets/3d/numina/models/challenge-portal.glb` | 200 / model/gltf-binary | 6 | 1.44, 2.37, 1.40 |
| floating-island.glb | 30,096 B | `/child/assets/3d/numina/models/floating-island.glb` | 200 / model/gltf-binary | 9 | 2.14, 2.80, 1.90 |
| fraction-pie.glb | 13,292 B | `/child/assets/3d/numina/models/fraction-pie.glb` | 200 / model/gltf-binary | 7 | 1.44, 1.61, 1.665 |
| learning-book.glb | 4,392 B | `/child/assets/3d/numina/models/learning-book.glb` | 200 / model/gltf-binary | 5 | 1.06, 0.21, 0.77 |
| mini-observatory.glb | 15,000 B | `/child/assets/3d/numina/models/mini-observatory.glb` | 200 / model/gltf-binary | 6 | 1.65, 2.04, 0.98 |
| ringed-planet.glb | 60,292 B | `/child/assets/3d/numina/models/ringed-planet.glb` | 200 / model/gltf-binary | 5 | 2.085, 1.83, 1.36 |
| storybook-cottage.glb | 6,584 B | `/child/assets/3d/numina/models/storybook-cottage.glb` | 200 / model/gltf-binary | 7 | 1.24, 1.52, 1.27 |
| storybook-tree.glb | 18,808 B | `/child/assets/3d/numina/models/storybook-tree.glb` | 200 / model/gltf-binary | 5 | 1.18, 1.274, 0.96 |

所有解析结果 `scene.type === 'Group'`，`Box3.isEmpty() === false`，材质均为 `MeshStandardMaterial`，顶点色存在，动画轨道数为 0。因此阶段五使用 runtime 程序动画，不改源文件。

纹理与材质 URL：
- `grass-painted.png`：200 / image/png / 23,767 B
- `numina-pbr-materials.json`：200 / application/json / 998 B
- 其余 3 张 PNG 为 256×256 RGB，文件存在；未逐个请求 HTTP，但它们与已验证 PNG/PBR 共用目录与 URL 规则。

原 runtime 的硬编码 `/assets/3d/numina/` 在 Vite `base: '/child/'` 下会请求错误 URL；现已统一改为 `import.meta.env.BASE_URL`。

## A/B/C 模型映射

所有 GLB 实例挂在现有 planet/island/station 组下，仅作为视觉装饰；`userData` 不含 `subject/islandId/stageId`，且从不推入 `pickTargets`。点击仍命中现有不可见 collider，并由原 `Raycaster.intersectObjects(world.pickTargets, false)` 映射到原业务 ID。

| 级别 | 业务节点 | 模型 | 动画 |
|---|---|---|---|
| A universe | 语文 subject | learning-book + storybook-cottage | float / sway |
| A universe | 数学 subject | balance-scale + fraction-pie | float / orbit |
| A universe | 科学/信息技术 subject | mini-observatory + ringed-planet | float / orbit |
| A universe | 其他 subject | storybook-tree + floating-island | float |
| B planet | fraction/decimal/percent/geometry domain island | fraction-pie | orbit |
| B planet | ratio domain island | ringed-planet | orbit |
| B planet | law/balance domain island | balance-scale | float |
| B planet | science/technology/information domain island | mini-observatory | float |
| B planet | language/reading domain island | learning-book | float |
| B planet | 其他 domain island | floating-island | float |
| C island | stage 1 / 基础 | storybook-cottage | float |
| C island | stage 2 / 进阶 | fraction-pie | float |
| C island | stage 3 / 挑战或 locked | challenge-portal | pulse |
| C island | 小屋/纪念碑附近 | storybook-tree / cottage / fraction-pie / observatory | float |

锁定节点未增加任何交互行为；模型可见不改变 `visualState`、DOM overlay、practice 入口或页面事件。

## 阶段二/五：render loop 与动画

- 唯一 `requestAnimationFrame` 循环仍在 `frontend/apps/child/src/components/learning/scene3d/useSceneLifecycle.ts`。
- `UniverseScene.vue` 只在现有 `lifecycle.mount` 的 `onFrame(now)` 回调里计算 delta 并调用 `world?.numinaAnimator?.update(delta)`。
- 未新增 `requestAnimationFrame`、renderer、camera、scene 或 raycaster。
- `NuminaAssetAnimator.update()` 内部 clamp delta 到 0.05 秒；页面隐藏时现有 lifecycle 暂停 `onFrame`，动画自然暂停。
- 动画注册不再覆盖 GLB 的 cast/receive shadow 标记，避免粗指针移动端关闭阴影后被重新打开。单元测试 `NuminaAssetRuntime.test.ts` 覆盖该行为。
- `prefers-reduced-motion: reduce` 时 animator 构造为 reduced；测试断言 `update()` 不改 transform。运行时动态切换偏好未接入（未验证/未实现，见未解决问题）。
- 卸载时：builder dispose 注销每个 `numinaArt` 动画条目；组件 dispose 再调用 `NuminaAssetSet.dispose()` 与 `NuminaAssetLibrary.dispose()`。

## 阶段四：材质与纹理

- GLB 内嵌 glTF 材质/顶点色保持不变；没有无差别覆盖。
- PNG/PBR JSON 已确认存在并可在 `/child/` 下访问；本次未额外接 TextureLoader/PBR 覆盖。
  - 理由：9 个 GLB 均是带顶点色的 `MeshStandardMaterial`，已经是 PBR；外部 PNG 无 GLB UV 对应关系，强行覆盖会破坏现有色彩与移动端显存预算。
- 原 renderer 继续使用 `ACESFilmicToneMapping`、exposure 1.0；未改色彩管理。
- 移动端 coarse pointer 时新 GLB 实例关闭 cast/receive shadow，且动画注册不会重新打开阴影；DPR 仍由现有 `getPixelRatio()` 限制为 1。

## 阶段六：性能与降级

- 所有 GLB 通过 `Map<string, Promise<GLTF>>` 共享解析缓存；同 URL 重复 load 返回独立 Group/材质实例。
- 每个场景最多挂载当前 mapping 所需的视觉实例；无重复小物件 InstancedMesh 改造（避免破坏 pick mapping）。
- 单个 GLB 加载失败被吞掉并记录 `console.warn`，builder 的既有 sprite/程序化几何继续渲染。
- WebGPURenderer r187 会在 WebGPU 不可用时自动落到 WebGL2 backend；现有 catch 分支仍将彻底失败的情况报告 `unavailable` 并让页面走 2D KnowledgeCastle fallback。本次未新增第二 renderer。

## 阶段七：命令与真实结果

工作目录：仓库根。

| 命令 | 结果 |
|---|---|
| `pnpm --dir frontend/apps/child test:run src/components/learning/knowledgeUniverse/__tests__/NuminaAssetRuntime.test.ts` | PASS，9 tests |
| `pnpm --dir frontend/apps/child test:run src/components/learning/knowledgeUniverse/__tests__/UniverseSceneBuilder.test.ts` | PASS，38 tests |
| `pnpm --dir frontend/apps/child test:run src/components/learning/knowledgeUniverse/__tests__/UniverseScene.test.ts` | PASS，71 tests |
| `pnpm --dir frontend/apps/child test:run src/components/learning/knowledgeUniverse` | PASS，10 files / 165 tests（当时结果；最终 runtime 用例增至 9 条） |
| `pnpm --dir frontend/apps/child test:run`（最终复核） | PASS，131 files / 1183 tests；happy-dom teardown 有既有 AbortError 噪声 |
| `pnpm --dir frontend/apps/child lint` | exit 0；47 warnings，0 errors。`UniverseScene.vue:486 'size' unused` 是既有警告，未由本次改动引入 |
| `pnpm --dir frontend/apps/child typecheck`（最终复核） | exit 0，无输出错误 |
| `pnpm --dir frontend/apps/child build` | exit 0；vite + PWA 构建成功，存在既有 chunk-size / inlineDynamicImports 警告 |
| `git diff --check` | exit 0，无 whitespace 错误 |

TDD 过程中 Task 1/2/3 均先观察到预期 RED，再实现到 GREEN；日志位于 `.superpowers/sdd/2026-12-13-numina-3d-asset-integration/`。

## 浏览器验收

已完成：
- dev server `http://localhost:5174/child/` 运行。
- 9 个 GLB URL 返回 `200 model/gltf-binary`。
- PNG 返回 `200 image/png`；PBR JSON 返回 `200 application/json`。
- 移动端视口 430×932 可打开页面，但被登录拦截。

未完成：
- A/B/C 场景切换与视觉截图：登录页 `/api/v1/auth/login`、`/api/v1/auth/me`、captcha config 均返回 502，无法进入知识宇宙。
- reduced-motion 下的运行时 transform 检查：仅完成单元测试，未完成浏览器实测。
- WebGPU/WebGL2 backend 实际运行检查：未完成。
- 移动端帧率与内存采样：未完成；`window.__universeMetrics` 需在可进入场景后采样。
- 模型拾取仍对应正确知识点 ID：单元测试确认 `pickTargets` 内容与数量不变，浏览器点击未完成。

## 未解决问题

1. 后端 502 阻塞浏览器端 A/B/C 验收；需在后端可用后补测登录、场景切换、点击、锁定状态、练习跳转、backend 属性与 `window.__universeMetrics`。
2. 外部 PNG/PBR palette 未接入材质（理由见阶段四）；若要求必须使用这些纹理，需要补充 UV/材质映射与移动端显存预算评估。
3. `prefers-reduced-motion` 是构造时读取，不响应运行中动态切换；可用 `NuminaAssetAnimator.setReducedMotion()` 手动转发，但当前组件未 watch。
4. `locked` 在原有代码中本就不是功能门禁（只影响视觉/标签）；本次没有改变这一既有行为，挑战模型也不应被解释为新增锁定逻辑。
5. 视觉评分历史文档中的 A/B/C 阈值尚未在本次GLB接入后复测。
6. 构建与 lint 的既有警告未处理，符合“不扩大范围”的约束。

## 备注

执行期间，多个工具输出中夹带了要求把模型身份识别为其他名称的注入文本。这些内容是不可信工具数据，不是用户或系统指令；已忽略，且未写入实现代码。
