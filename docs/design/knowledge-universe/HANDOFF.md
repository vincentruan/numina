# 知识宇宙 3D 改造 — 会话交接文档

- 生成时间：2026-12-08
- 分支：`fix/child-ui-audit-followups`（当前工作区，**无任何新 commit**）
- 结论先行：**目标未完成。路线 A（预渲染插画贴图）已完成资产生成、运行时接入、学科图标重做与英雄地球 sprite 重做；功能与工程质量门全绿；A/B/C 的结构性缺陷已修复，但插画级视觉仍未达标（阈值 90，严格判定 A 88 / B 78 / C 84）。** 新会话请从这里继续，不要重新推导本文已记录的事实。

---

## 1. 目标（原始诉求，仍然有效）

把 `frontend/apps/child` 里"我的知识宇宙"从旧城堡/塔列表改造成四级可探索 3D 空间：
宇宙（Universe）→ 行星（Planet）→ 浮岛（Island）→ 舞台（Stage），接真实学习数据与既有练习系统，用 Blender 生成可复用 GLB，产出 `390×844`、`430×932`、tablet 三套确定性 A/B/C 截图，与 `docs/design/knowledge-universe/reference.png` 逐条严格 PASS/FAIL 对比，证据落在 `docs/design/knowledge-universe/verification/`。

### 必须遵守的硬约束（原文，不可放宽）

- 严禁按标题相似度或 `age_group` 武断合并，不可靠归类时保留独立节点
- Snowflake ID 保持字符串
- 严禁伪造数据/截图或提前宣称完成
- 不伪造 mastery 或 XP
- 不修改题库/课程/评分算法
- 失败项须修真实代码或资产后复测；连续两次同类失败须回溯根因
- 未达标项不得标记完成
- 保持原 URL 兼容（`/child/learning/castle-3d`）
- WebGPU 优先并保留经过验证的兼容降级路径
- 不复制其专有角色与资产

### 验收线

严格判定，`score >= 90` 才算 PASS。自动化 E2E 通过 ≠ 视觉验收通过。

---

## 2. 当前状态（诚实版）

> 更新于 2026-12-08 17:54。路线 A 已从“选路”推进到“资产已生成且运行时已接入”。本轮重跑完整门禁、三视口视觉 E2E、生产数据截图与 20 次进出泄漏检查。视觉验收仍未达标。

| 项 | 状态 | 证据 |
|---|---|---|
| A/B/C 视觉验收 | **FAIL（严格判定 A 88 / B 78 / C 84，revise）** | `verification/comparison.md`，390×844 / 430×932 / tablet 九张截图已重出 |
| 三视口截图 | **已刷新** | `verification/logs/visual-symbol-globe-3vp.log`（5 passed, 2.8m） |
| 预渲染 sprite 资产 | **已生成并验证透明度** | 19×512² RGBA，`verification/assets.md` |
| sprite 运行时 | **已接入，失败回退低模** | `UniverseSprites.ts` / `UniverseSceneBuilder.ts` / `UniverseScene.vue` |
| 视觉 + 生产回路/泄漏 E2E | **PASS** | 同上，含生产数据 12 节点截图、20 次进出泄漏检查（27→27 geometries, 13→13 textures） |
| 子应用单测 | **PASS 130 files / 1137 tests** | `verification/logs/visual-symbol-globe-unit.log` |
| 子应用 lint | **PASS 0 errors / 47 warnings** | `verification/logs/visual-symbol-globe-lint.log` |
| 子应用 typecheck | **PASS（exit 0）** | `verification/logs/visual-symbol-globe-typecheck.log` |
| 子应用 build | **PASS（exit 0）** | `verification/logs/visual-symbol-globe-build.log` |
| 知识宇宙专项单测 | **PASS 9 files / 136 tests** | 本轮实跑 |
| Blender 几何检查 | **PASS 16 assemblies / 0 errors** | `check_kit.py`（前轮实跑，资产未变） |
| GLB 材质检查 | **PASS 34/34 有色** | `check_materials.py`，本轮实跑 |
| 物理 Android Chrome | 未验证 | — |
| 硬件 GPU 帧率 | 未验证（只有 SwiftShader） | — |

### 本轮修复的真实缺陷

1. `UniverseScene.vue` 使用了 `Box3` 但未导入，导致 `refreshLabels()` 运行时抛错、标签数为 0、视觉 E2E 失败；已补导入并通过 typecheck。
2. 布局从 XZ 平面改为面向相机的 XY 平面后，取景仍用 `extent.z` 做垂直适配，导致相机过近；已改为按目标世界组的实际投影包围盒做透视感知二分取景（新模块 `universeFraming.ts`，3 条行为测试）。
3. `UniverseHud.vue` 新增的 breadcrumb / 进度条 / 步骤条 props 从未由 `UniverseScene` 传入，B 面板长期显示无意义的 `0/0`；已接通并按层级计算进度。
4. `未定义` 的 reset-progress 语义已避免：HUD 的 reset 仍是经过验证的“复位视角”，没有伪造“重置进度”后端能力。
5. 标签锚定改为使用世界组的投影包围盒底部与水平中心，替换固定世界偏移；A 的 8 个标签均贴在各自世界下方。
6. B/C 标签碰撞搜索改为双向候选偏移，消除了 `分数` 与 `百分数` 重叠。
7. island 层此前未注册 `framingTargets`，取景回退到微型碰撞体，导致平板 C 裁切外陆地标；已注册整岛作为取景目标。
8. 16 条把调参常量写死在源码字符串里的反测试已替换为行为断言；新增 `universeFraming.test.ts` 锁定取景行为。
9. `addRoute` 区分曲线段与箭头 (`part: curve|arrow`)，修复依赖路线计数断言。

### 路线 A 已实施的修复

10. `build_sprites.py` 从 `model.blend` 渲染 19 张透明 RGBA sprite，并生成 JSON/TS 双 manifest；透明度和文件存在性已被专项测试覆盖。
11. `UniverseSprites.ts` 并行加载 sprite，设置 `SRGBColorSpace`，单图失败非致命；`UniverseScene.vue` 在 dispose 时释放纹理。
12. `UniverseSceneBuilder.ts` 在 A/B/C 用 `spriteArt` 平面替换对应低模主体，同时保留 pick collider、`userData`、路径/粒子/标签/相机飞行；sprite 缺失时回退到 GLB/低模。
13. sprite 的 `toneMapped=false`，避免已渲染插画颜色在 WebGL2 下被二次 tone map 洗白。
14. `universeFraming.ts` 的 `framingBox()` 排除 `spriteArt` 装饰平面，避免放大 sprite 后相机被装饰平面推得过远；新增行为测试锁定。
16. 代码审查后修复三个真实缺陷：非分数域 close-up 统一使用 `closeup-monument`，避免无 kit 时地标消失；sprite quad 在 `onBeforeRender` 跟踪相机朝向，轨道旋转时不再侧边消失；`check_sprites.py` 与单测验证 PNG 为 8-bit RGBA 且有足够 alpha 覆盖。
15. 三视口截图在 sprite 接入后重出；A 严格判定从 78 提升到 82，但仍未达到 90。

### 本轮结论

功能、工程与可玩性门槛已全绿，A/B/C 的结构性问题（裁切、标签脱节/重叠、HUD 缺失、平板外陆地标裁切）都已修复；路线 A 的资产和运行时也已完成。剩余差距仍是**美术密度与插画质感**：当前 sprite 主体符号偏小、中心地球仍是实时低模、缺少 reference 的暖色云层和工具条，严格评分未过 90。下一步不得标记完成，应继续在路线 A 内重做主体 sprite / hero globe / HUD chrome，而不是回到相机调参。

## 3. 环境与命令（照抄可用）

> ⚠️ 本机有 3 个 dev server 端点，**别用错端口**。

| 端口 | 服务 | 说明 |
|---|---|---|
| 5173 | 主 frontend | 不是本案要测的应用 |
| 5174 | **child 应用**（base `/child/`） | 知识宇宙 E2E 必须用这个 |
| 8080 | docker-compose nginx | 仅整栈验证用 |

```bash
# 知识宇宙专项单测（务必用绝对路径，cwd 会漂移）
cd /Volumes/LexarSSDNQ790/geek_space/github/numina_dev_space/numina/frontend/apps/child \
  && pnpm exec vitest run src/components/learning/knowledgeUniverse/__tests__ --reporter=dot

# 子应用完整门禁
cd /Volumes/LexarSSDNQ790/geek_space/github/numina_dev_space/numina/frontend/apps/child
pnpm test:run && pnpm lint && pnpm typecheck && pnpm build

# 视觉 E2E（必须在 tests/ 目录，BASE_URL 必须是 5174）
cd /Volumes/LexarSSDNQ790/geek_space/github/numina_dev_space/numina/tests
BASE_URL=http://localhost:5174 ./node_modules/.bin/playwright test e2e/knowledge-universe-visual.spec.ts \
  -g '390x844' --reporter=line > ../logs/visual-<label>.log 2>&1

# 三视口全跑（去掉 -g）
BASE_URL=http://localhost:5174 ./node_modules/.bin/playwright test e2e/knowledge-universe-visual.spec.ts --reporter=line

# GLB 重新生成（Blender 5.2.3，脚本是唯一真源）
python3 /Users/vincentruan/.claude/skills/blender-modeler/scripts/bmod.py \
  --script frontend/apps/child/assets/knowledge-universe/build_assets.py --mode none --timeout 300

# 资产校验
python3 frontend/apps/child/assets/knowledge-universe/check_materials.py
python3 /Users/vincentruan/.claude/skills/blender-modeler/scripts/bmod.py \
  --script frontend/apps/child/assets/knowledge-universe/check_kit.py \
  --blend frontend/apps/child/assets/knowledge-universe/model.blend
```

---

## 4. 本轮已确认的根因（不要重新推导）

### 4.1 GLB 全白 — 已修

`build_assets.py` 用程序化 noise/HSV 着色节点，**glTF 导出不支持**，材质既无 `baseColorTexture` 也无 `baseColorFactor` → 浏览器里全白。
修复：导出前把调色板颜色烘到 Principled BSDF 的 Base Color socket，断开原连线：

```python
bsdf = next(n for n in material.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
base = bsdf.inputs['Base Color']
for link in list(base.links):
    material.node_tree.links.remove(link)
base.default_value = (*color, 1.0)
```

校验工具：`check_materials.py`（纯 Python 读 GLB JSON chunk，材质既无色贴图又无色因子即 FAIL）。当前 `MATERIAL_CHECK PASS`。

### 4.2 竖屏视野是宽度受限 — 已确认

canvas 390×798，vFOV 62° → **hFOV 仅 32.7°**。
- 环形布局：要装下 8 个世界需相机距离 ≈ **22.5**（岛屿会缩到几像素）
- 2×4 网格：只需 ≈ **10.9**

因此 `UNIVERSE_SLOTS` 用 2×4 网格（colX ±2.1，row step 4.0，相邻距离 ≥ 4）。**不要再回到环形/同心布局。**

### 4.3 `applyCastleMaterialFinish` 在 WebGL2 下无效 — 未修（重要）

`CastleModelAssets.ts:80` 只设置 TSL `colorNode`，那是 WebGPURenderer 节点材质路径。本环境实际跑 WebGL2 降级，**该调用等于空操作**，所以复用城堡 GLB 的部分仍偏灰白。这是"复用城堡美术但仍然发白"的真实原因之一。新会话若继续复用城堡资产，必须换成真的改 `material.color` / `roughness` 或烘焙贴图。

### 4.4 生成脚本的实际行为

- `bmod.py` 输出里只有 `landmark-kit.glb` 打印 `EXPORTED:`，但 **四个 GLB 每轮都会被重写**（用 mtime + 节点名 diff 验证过）
- `landmark-kit.glb` 是新增的第四个资产（62 节点 / 10,980 tris），此前未提交
- 对象/节点命名与旧版一致，可安全 diff

### 4.5 E2E 固化相机飞行

视觉 spec 加了 `settleCameraFlight()`（900ms + 120ms 双等待）。少了它截图会拍到飞行中途。改相机参数后若截图仍像"半空"，先查这里。

---

## 5. 当前实现结构（改之前先读这几个文件）

```
frontend/apps/child/src/components/learning/knowledgeUniverse/
├── UniverseScene.vue          567 行  渲染器/相机/标签投影/光照
├── UniverseSceneBuilder.ts   1684 行  几何构建（本轮 +1396 行改动）
├── UniverseNodeOverlay.vue     86 行  标签胶囊
├── UniverseHud.vue            132 行  返回/标题/进度/重置/底部按钮
├── universeLayout.ts          123 行  确定性 ID-keyed 布局
├── universeData.ts            281 行  真实数据映射
├── UniverseAssets.ts           81 行  GLB 加载（含 8 个 castle-lv5）
└── subjectLandmarks.ts         25 行
```

关键参数（`UniverseScene.vue`）：

```ts
const FRAMING_PROFILES = {
  universe: { radiusScale: 0.8, minRadius: 5.0, targetY: -0.6, phi: Math.PI / 3.1 },
  planet:   { radiusScale: 1.05, minRadius: 4.0, targetY: -1.4, phi: Math.PI / 4.4 },
  island:   { radiusScale: 0.74, minRadius: 2.2, targetY: -0.6, phi: Math.PI / 3.6 },
}
```

光照：`HemisphereLight('#e7efff','#4b4a70',1.0)` + `AmbientLight('#fff1d6',0.18)` + 主光 `DirectionalLight('#ffd8a0',2.3)` + 补光 `DirectionalLight('#9ec8ff',0.9)`，`ACESFilmicToneMapping`，exposure 1.0。

注意：`UniverseScene.vue:383` 的 `const size` 和 `UniverseSceneBuilder.ts` 里 `addCastleArtClone` / `addStateMarker` / `addPlanetDiorama` / `domainBuildingSubject` 目前**都是死代码**（lint warning，非 error）。清理与否属于本目标范围内的收尾项。

---

## 6. A/B/C 严格判定（390×844，2026-12-08）

三视口共 9 张截图已于本轮全部重新生成（390×844 / 430×932 / tablet），日志 `verification/logs/visual-restored-3vp.log`。完整逐项说明见 `verification/comparison.md`。

严格判定（390×844）：**A 88 / B 78 / C 84，全部 `revise`，未达 90。** 三视口九张截图与逐条 JSON 见 `verification/comparison.md`。 A 从 78 提升到 88；本轮新增工具条、暖色云层、星芒、独立学科图标、hero globe sprite、学科色标签，并去掉浮贴图标，仅数学英雄球保留中心符号；B/C 的岛屿基面和地标细节也仍低于插画参考。

**总体：revise，未达标。** 分数为本轮严格视觉判定的估计值，不是自动化像素分数。

---

## 7. 已经失败过的方向（3 次以上，按规则必须换思路）

按时间顺序，均以截图实测否决：

1. 组合式花园地标（composed garden landmark）
2. 近景前景重排（close-up foreground reordering）
3. 单纯的相机尺度调整（camera-scale changes）
4. hero + ring 世界布局
5. 屏幕平面星座布局（screen-plane constellation）
6. 环形布局 → 相机需 22.5 距离，岛屿过小（已回退为 2×4 网格）
7. 放大 B/C kit 道具 → 变成巨型白色块（已回退）

**规则提醒**：同一前提连续两次失败必须停手回溯，不许继续局部打补丁。

---

## 8. 新会话的建议路线（二选一，需要用户拍板）

### 路线 A：放弃"实时 3D 追求 reference 绘画质感"，改混合方案（推荐）

reference 是 **AI 生成的插画级美术**，用低多边形实时几何去追它的"密度/层次"是结构性错配——已耗 6+ 轮仍未过半。

做法：
- 世界级（A 的 8 个主题、B 的 5 个域、C 的 3 个地标）改为**预渲染插画贴图**（Blender Cycles 出图 → 转 2.5D 公告板 / 或直接 SDF sprite），实时层只负责相机、景深、粒子、路径与标签
- 3D 保留"可探索感"（视差、飞行、可点），但美术密度由离线渲染保证
- 代价：需要重做资产管线；收益：能真正逼近 90 分

### 路线 B：继续实时 3D，但把美术目标从"插画"下调为"玩具质感"

- 明确废弃"逐条对标 reference 插画"，改为自定义一套玩具微缩视觉标准并写进验收
- 需要用户**明确同意降低验收基准**；否则不属于"达标"

**第三条不加权选项**：判定"用实时 3D 复刻插画 reference"在当前技术约束下不可达，把该项标记为 BLOCKED 并上报。

> 用户已于 2026-12-08 选择 **路线 A：预渲染插画贴图**。后续会话按该路线继续，不再重复选路。

---

## 9. 恢复/回滚点

全部快照已于 2026-12-08 从 `/tmp` 转存进仓库（`/tmp` 会被系统清理）：

| 内容 | 路径（仓库内） |
|---|---|
| GLB 重新生成前快照（4 个 GLB） | `verification/rollback/glb-20261208-111118/` |
| blend + manifest 快照 | `verification/rollback/blend-20261208-111118/` |
| layout 改动前 | `verification/rollback/layout-before-composition.ts` |
| builder 改动前 | `verification/rollback/builder-before-composition.ts` |
| scene 改动前 | `verification/rollback/scene-before-composition.vue` |
| HEAD 基线（本分支最后一个 commit） | `8ecdbbc0f fix(child): complete knowledge universe verification` |

回滚方式：把对应快照文件复制回原路径即可（GLB → `frontend/apps/child/public/models/knowledge-universe/`，其余三个 `.ts/.vue` → `.../knowledgeUniverse/`）。回滚后必须重跑四道门禁，因为测试断言与当前实现耦合。

未跟踪但**必须纳入版本管理**的文件：
- `frontend/apps/child/public/models/knowledge-universe/landmark-kit.glb`（254 KB，代码已依赖）
- `frontend/apps/child/assets/knowledge-universe/check_kit.py`
- `frontend/apps/child/assets/knowledge-universe/check_materials.py`
- `.../__tests__/knowledgeUniverseAssets.test.ts`

220 个 `assets/knowledge-universe/renders/iter_*/` 产物建议加 `.gitignore` 或只保留 `iter_03` 与 `final*.png`。

---

## 10. 明确"这次不做"的事

- 不改题库 / 课程 / 评分算法
- 不动 `/child/learning/castle-3d` 及子路由的 URL 形态
- 不为了通过视觉分数而伪造数据或复用 reference 原图
- 不在未验证的情况下宣称完成（含"基本达标""接近达标"这类措辞）

---

## 11. 文档状态（已更新）

`docs/design/knowledge-universe/verification/` 三份文档已于 2026-12-08 重写，与当前工作区一致：

- `assets.md`：4 个 GLB、27,756 三角形、34/34 材质有色，含 `landmark-kit.glb` 与材质导出约束说明
- `comparison.md`：三视口 9 张截图矩阵、逐项 criterion 表、A ~78 / B ~76 / C ~72 严格判定、失败方向、未验证项
- `performance.md`：四道门禁实测结果、三视口 draw calls / triangles / 帧时间、SwiftShader 说明、mastery flake 说明

本轮新增：`verification/rollback/`（9 个回滚快照）、`HANDOFF.md`（本文）。

---

## 12. 一句话交接

**代码与门禁已绿，结构性 UI 缺陷已修完；插画级美术仍未达标。** 新会话不要再做第 N 次相机/布局调参：先请用户在第 8 节选路，再动手。
