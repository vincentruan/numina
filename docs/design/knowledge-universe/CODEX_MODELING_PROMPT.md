---
artifact_contract: "ce-handoff/v1"
created_at: "2026-12-08T09:34:33Z"
title: "Knowledge universe modeling-only Codex prompt"
summary: "A standalone Codex brief to rebuild only the Blender modeling layer for the illustrated knowledge-universe reference."
keywords: ["knowledge-universe", "blender", "codex", "modeling", "handoff"]
cwd: "/Volumes/LexarSSDNQ790/geek_space/github/numina_dev_space/numina"
resume_focus: "Rebuild the knowledge-universe Blender modeling layer toward the illustrated reference, changing modeling assets only."
repository: "numina"
repo_root_sha: "20a1613073a3215857ac13d0f5af4ec975c778e3"
branch: "fix/child-ui-audit-followups"
head: "8ecdbbc0f0f5f2f93fb8b5302ef1b3025ecabd58"
worktree_path: "/Volumes/LexarSSDNQ790/geek_space/github/numina_dev_space/numina"
---

# 给 Codex 的独立提示词：只重做知识宇宙建模层

下面是可直接复制给 Codex 的完整任务提示词。范围被刻意收窄为一个步骤：**重做 Blender 建模/离线渲染资产**。不要修前端场景、相机、布局、标签、HUD、测试或后端。

````text
# 任务：只重做“我的知识宇宙”的 Blender 建模层

## 结论与范围

当前多轮实时 3D 调参没有让建模效果接近 docs/design/knowledge-universe/reference.png。你的任务是把建模层重做成插画级、可离线渲染的分层微缩场景资产，使最终 A/B/C 画面在视觉判定中从当前约 78/76/72 提升到 >= 90。

你只负责建模资产层。禁止修改前端运行时、Three.js 场景、相机飞行、布局、标签、HUD、交互、题库/课程/评分、后端，以及现有截图判定文件。若发现这些问题，记录在报告中，不要改代码。

## 工作目录与必读文件

仓库根目录：/Volumes/LexarSSDNQ790/geek_space/github/numina_dev_space/numina
当前分支：fix/child-ui-audit-followups
当前工作区有大量未提交改动。不要 commit、stash、reset、clean、checkout 或回滚；只在既有未提交状态上新增/修改本任务明确允许的建模文件。开始前后都运行 git status --short，确认没有触碰范围外文件。

按顺序阅读：
1. docs/design/knowledge-universe/HANDOFF.md — 失败历史、硬约束、当前视觉分数、路线 A 决策。
2. docs/design/knowledge-universe/reference.png — 唯一视觉目标；重点看 A/B/C 三栏的造型语言。
3. docs/superpowers/specs/2026-12-08-knowledge-universe-prerendered-art-design.md — 路线 A 的资产清单和运行时集成约定（只读，不要实现运行时部分）。
4. docs/design/knowledge-universe/verification/comparison.md — 当前失败点与不要重做的方向。
5. frontend/apps/child/assets/knowledge-universe/build_assets.py — 当前建模单源脚本；了解命名、调色板、导出约束。
6. frontend/apps/child/assets/knowledge-universe/build_sprites.py — 当前 sprite 渲染脚本；它存在，但渲染出来的仍是低多边形玩具，不是合格成品。
7. frontend/apps/child/public/models/knowledge-universe/sprites/manifest.json — 当前 sprite ID 契约。
8. frontend/apps/child/assets/knowledge-universe/spec.json、manifest.json、check_kit.py、check_materials.py — 几何/材质检查契约。

运行项目约束：AGENTS.md、frontend/AGENTS.md、frontend/apps/child/AGENTS.md。

## 当前事实，不要重新推导

- 实时低多边形路线已经失败 7 次：组合式花园地标、近景前景重排、单纯相机缩放、hero+ring、屏幕平面星座、环形布局、放大 B/C kit。不要再尝试这些方向。
- A/B/C 当前严格视觉分数约 78/76/72，阈值 90；自动化 E2E 通过不代表视觉通过。
- reference.png 是插画级密集微缩场景；当前 GLB 和已生成 sprite 都是扁平低多边形玩具。举例：subject-chinese.png 只有简易宝塔、球状树、浅盘小岛；domain-fractions.png 只有圆柱饼块和一个写数字的方牌。
- 现有 build_sprites.py 已能生成 19 张 512x512 RGBA PNG 和 manifest，但它只是把旧几何渲染成透明图。不要把“能生成透明 PNG”当成建模达标。
- 竖屏视野宽度受限，参考的 2x4 网格布局已经确认；不要改布局。
- glTF 不支持程序化 noise/HSV 颜色节点。任何仍要导出的 GLB 材质必须把 palette 颜色烘焙到 Principled BSDF 的 Base Color，并通过 check_materials.py。
- 运行时已经按稳定的 sprite ID 加载资源。不要擅自改 ID：subject-chinese、subject-mathematics、subject-english、subject-ethics_law、subject-art、subject-pe_health、subject-personal_social、subject-information_technology、domain-fractions、domain-decimal、domain-percentage、domain-ratio、domain-geometry、domain-measurement、domain-number、closeup-cottage、closeup-dome、closeup-gate、closeup-monument。

## 唯一交付目标

在 Blender 中重做这些视觉主体的几何、材质、灯光与离线 sprite 渲染，使它们像 reference.png 中的手绘微缩景观：

A 层 8 个学科世界：
- Chinese：书、红瓦塔、樱花树、草地小岛。
- Mathematics：中心地球/几何体、三角尺、立体数字、岛屿。
- English：ABC 书本、松树、彩色字母。
- Ethics/Law：金色天平、石柱、花木。
- Art：画架、调色盘、画作、花。
- PE/Health：跑道、足球、旗帜。
- Personal/Social：钟楼、小屋、树、围墙。
- Information Technology：机器人/穹顶、太阳能板、屏幕。

B 层 7 个数学域岛：Fractions、Decimal、Percentage、Ratio、Geometry、Measurement、Number。每个都要有清晰的大型主题雕塑，而不是小牌子；参考中的 1/2、0.1、%、天平、尺子等是画面主体。

C 层 3 个近景地标 + 1 个备用地标：Cottage、Dome、Gate、FractionMonument。每个都应有建筑体量、材质层次、门窗/锁/穹顶/旗帜等细节，并放在同一座有层叠悬崖、草面、树、花、圆石小路的浮岛上。

## 具体建模要求

1. 使用可编辑脚本作为唯一真源。优先新建/改造 frontend/apps/child/assets/knowledge-universe/build_assets.py 内的建模函数，或新增一个专用建模脚本；最终必须能从脚本重建 model.blend 与精灵图。不要只交手动 .blend。
2. 使用 blender-modeler 技能的 spec -> blockout -> measured-check -> multi-view critique -> form/detail -> material -> render 循环。技能目录：/Users/vincentruan/.claude/skills/blender-modeler。写脚本前阅读 references/techniques.md。
3. 保留当前对象命名前缀和 manifest ID 契约，以便运行时继续匹配：Subject_*、Domain_*、CloseUp_*。如需新增对象，使用相同前缀；不要改现有 sprite ID 字符串。
4. 造型语言要贴近参考但不得复制专有角色或资产：
   - 悬浮岛不是扁圆盘：做多层错位岩层、倒锥岩底、草皮起伏、边缘垂落植物、外挂小石块。
   - 地标要有大轮廓和体量：建筑/雕塑占岛面主要区域，细节包括屋檐、瓦片、窗框、门、台阶、栏杆、旗杆、围栏、花丛、树冠层次。
   - 学科与数学符号要可读：ABC、1/2、0.1、%、天平、尺子、几何体必须是立体造型或清晰贴图，镜头下不能糊成一团。
   - 草面、岩壁、木材、金属、瓷釉、玻璃/水体要有材质差异；不要大片单色。
   - 所有硬边做小倒角，所有部件有可信接触，不能悬空或穿模。
5. 参考图是暖色主光 + 冷色补光 + 柔和阴影的插画感；离线渲染可用 Cycles、透明背景、AgX/Filmic、AO/接触阴影，但不要复制原图像素，不要生成假截图。
6. 保持移动端辨识度：每个 sprite 只看剪影也应区别于其他 sprite。512x512 RGBA 是默认尺寸；如需调整分辨率，必须同步 manifest 并说明原因。
7. 若选择仍保留 GLB 导出，必须保持当前 4 个 GLB 文件名、节点命名兼容性和材质烘焙约束；若新方案只依赖 sprite，也要说明如何保持现有运行时不崩，不要自行改运行时代码。

## 允许修改的文件

允许：
- frontend/apps/child/assets/knowledge-universe/build_assets.py
- frontend/apps/child/assets/knowledge-universe/build_sprites.py
- 新建 frontend/apps/child/assets/knowledge-universe/ 下的建模辅助脚本
- frontend/apps/child/assets/knowledge-universe/model.blend（由脚本生成）
- frontend/apps/child/public/models/knowledge-universe/*.glb（仅当确实需要重导出；需保持兼容）
- frontend/apps/child/public/models/knowledge-universe/sprites/*.png 与 sprites/manifest.json
- frontend/apps/child/src/components/learning/knowledgeUniverse/spriteManifest.ts（仅允许由 build_sprites.py 重新生成，不手写）

禁止修改：
- UniverseScene.vue、UniverseSceneBuilder.ts、UniverseHud.vue、UniverseAssets.ts、universeLayout.ts、universeFraming.ts 及所有前端测试
- tests/**、docs/**（可以新增一份建模迭代报告到 docs/design/knowledge-universe/verification/assets.md 吗？不可以；只把报告写在最终回答里）
- 任何 commit、branch、stash、reset、clean、rebase 操作

## 验证步骤

每次迭代都运行并保留证据：

```bash
cd /Volumes/LexarSSDNQ790/geek_space/github/numina_dev_space/numina

python3 /Users/vincentruan/.claude/skills/blender-modeler/scripts/bmod.py \
  --script frontend/apps/child/assets/knowledge-universe/build_assets.py \
  --mode none --timeout 300

python3 /Users/vincentruan/.claude/skills/blender-modeler/scripts/bmod.py \
  --script frontend/apps/child/assets/knowledge-universe/build_sprites.py \
  --blend frontend/apps/child/assets/knowledge-universe/model.blend \
  --mode none --timeout 300

python3 frontend/apps/child/assets/knowledge-universe/check_materials.py

python3 /Users/vincentruan/.claude/skills/blender-modeler/scripts/bmod.py \
  --script frontend/apps/child/assets/knowledge-universe/check_kit.py \
  --blend frontend/apps/child/assets/knowledge-universe/model.blend
```

若修改 build_assets.py 的几何，还要用 bmod.py 的 clay/shaded 多视图检查并实际查看 sheet 图。每次迭代写不超过 5 条具体 critique 到临时 notes（例如“Cottage，RIGHT 视图：屋檐过薄，厚度从 0.08 改到 0.14”），再针对性修改脚本，不要整篇重写。

几何检查要求：0 errors；若警告存在，说明为何不影响 sprite/GLB。材质检查要求：所有要导出的材质 PASS。精灵检查要求：19 个 sprite 全部存在、RGBA、非空白、剪影可区分、无黑边/白边、透明背景干净。

可以做局部视觉验证：把若干 sprite 在 2D 拼图中与 reference.png 的 A/B/C 对应区域并排观察，但不要修改 E2E 或截图文件；不要宣称自动化视觉分数。

## 完成标准

只有同时满足以下条件才报告 DONE：
1. 建模脚本可重复生成 model.blend 和 19 个 sprite；所有 ID 与 manifest 契约一致。
2. check_kit.py 0 errors，check_materials.py PASS。
3. 你已实际查看每个 sprite 和至少一轮 clay/shaded 多视图 sheet；不是只查看命令输出。
4. 与 reference.png 对比，A/B/C 的主体密度、层次、材质、剪影都明显优于当前低多边形版本；给出逐项 PASS/FAIL 和你自己的未验证项。
5. 明确说明你没有改前端运行时、相机、布局、标签、HUD、测试、文档，git status 中范围外文件与开始时一致。
6. 不得把“生成成功”写成“视觉达标”。如果仍有差距，报告 REVISE，并列出具体未解决项。

## 报告格式

最终用中文回答，结论先行，包含：
- DONE / REVISE / BLOCKED
- 修改文件清单与新增文件清单
- 每轮 critique -> 修改 -> 验证结果的简短日志
- 实际运行的命令与结果
- 与 reference.png 的逐项对比（A/B/C 分别）
- 已知风险与未验证项
- git status 对比结果

不要提交代码，不要开启 PR。
````

## 为什么这样写

这份提示词把“视觉不像”拆成了一个可交付的建模步骤：保留已有 ID/运行时契约，重做几何、材质、灯光和 sprite；并把已失败过 7 次的相机/布局调参明确排除。它只改变建模资产层，避免 Codex 顺手重写前端或误把当前未提交状态当作干净基线。

## 当前状态与警告

- 这份提示词基于 2026-12-08 的未提交工作区；HEAD 是 `8ecdbbc0f0f5f2f93fb8b5302ef1b3025ecabd58`，分支 `fix/child-ui-audit-followups`。
- 工作区已有 61 个变更/未跟踪项，包括 sprite 管线和 HANDOFF 文档本身；Codex 必须先记录 `git status --short`，再开始建模。
- `docs/design/knowledge-universe/HANDOFF.md` 说 sprite 管线仍是 planned，但实际工作区已有 `build_sprites.py`、19 张 PNG 和运行时接入测试；提示词已按真实状态纠正这个前提。
- 当前 sprite 示例已人工查看：`subject-chinese.png` 与 `domain-fractions.png` 仍是扁平低多边形玩具，不是插画级资产；这是“重做建模”的直接依据。
- 本文件只保存交接提示词，没有运行建模、E2E、单测或视觉判定；上述结果均未由本次会话验证。
