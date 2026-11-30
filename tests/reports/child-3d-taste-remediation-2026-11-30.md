# 儿童 3D 学习体验整改验证报告 — 2026-11-30

分支：`fix/3d-learning-interaction-taste`；验证基线：`c45c5c47`（Tasks 1–5 已提交）。本报告只记录实际执行结果；未完成的验证一律标注“未验证”。

## 测试环境

- 日期：2026-11-30（本地时间）
- 仓库根：`/Volumes/LexarSSDNQ790/geek_space/github/numina_dev_space/numina`
- 系统：Darwin 25.6.0；Node/pnpm 工作区；`pnpm` 命令在 `frontend/apps/child` 与 `frontend/apps/main` 下分别执行。
- 服务探测：child dev server `http://localhost:5174/child/` 返回 200；main dev server `http://localhost:5173/` 返回 200；`http://localhost:8000/health` 返回 404（健康端点路径本身未验证）；`http://localhost/` 返回 000，docker 入口不可用。
- 浏览器驱动探测：`browser-use --doctor` 退出码 1（daemon 未运行、无活动连接）；`bsk doctor` 退出码 0（daemon 与 1 个扩展连接正常）。曾建立隔离 child dev server（临时端口 5184）与临时 bsk 会话用于截图尝试；会话与临时服务在报告前已停止。
- 代码范围：`git diff --stat main...HEAD` 显示 38 个文件变更（child/main 的 3D 场景、覆盖层、i18n、单测与布局回归测试）。

## 测试命令与结果

所有命令均按 brief 原样运行，原始输出留存于 `/tmp/task6-child-verification.log` 与 `/tmp/task6-main-verification.log`（本地临时文件，不属于仓库证据）。

### child（`frontend/apps/child`）

| 命令 | 退出码 | 结果 |
|---|---:|---|
| `pnpm test:run` | 0 | 102 个测试文件通过，922 个测试通过，耗时 8.63s |
| `pnpm typecheck` | 0 | 通过，无输出 |
| `pnpm lint` | 0 | 通过；0 errors、38 warnings（均为既有警告级别问题） |

child 结果：PASS。WebGL fallback / context-loss 相关测试包含在 102 个测试文件中并通过。

### main（`frontend/apps/main`）

| 命令 | 退出码 | 结果 |
|---|---:|---|
| `pnpm test:run` | 0 | 119 个测试文件通过，1392 个测试通过，耗时 22.16s |
| `pnpm typecheck` | 0 | 通过，无输出 |
| `pnpm lint` | 1 | 失败：54 problems（6 errors、48 warnings） |

main 的 6 个 lint errors 均位于本分支未改动文件，按 brief 不修复：

| 文件 | 行 | 规则 |
|---|---:|---|
| `src/components/dashboard/__tests__/DashboardNarrativeCard.spec.ts` | 67、101、134 | `@typescript-eslint/no-explicit-any` |
| `src/pages/AboutPage.vue` | 9 | `no-undef`（`__APP_VERSION__`） |
| `src/pages/ExpenseFormPage.vue` | 229 | `@typescript-eslint/no-unused-expressions` |
| `src/utils/aiEventNormalizer.ts` | 199 | `no-case-declarations` |

`git diff --name-only main...HEAD` 已确认上述文件未在本分支修改。main test 与 typecheck PASS；main lint 失败属于未触碰文件的既有问题。

## 截图证据

- 目标路径：`dogfood-output/3d-child-ocean-l0-verified.png`、`dogfood-output/3d-child-ocean-l1-verified.png`、`dogfood-output/3d-child-ocean-l2-verified.png`、`dogfood-output/3d-child-castle-l0-verified.png`、`dogfood-output/3d-child-castle-l1-verified.png`、`dogfood-output/3d-parent-castle-verified.png`。
- 最终状态：**未验证**。上述六个文件均不存在，未生成、未提交，也未计算或声明任何 SHA-256 hash；brief Step 2 的“六个不同 hash”要求因此**未验证**。
- `shasum -a 256` 未对不存在的目标文件执行；任何声称这些截图已通过视觉检查（塔楼/城垛/标签、L1 领域标签、L2 topic 层）的结论均**未验证**。
- 四个视口（390×844、768×1024、1024×768、1440×900）的目标截图捕获**未验证**。浏览器会话曾成功渲染临时探针截图（非上述六个目标文件、未纳入证据、未提交），但按收敛裁定不再继续浏览器恢复与状态切换，因此不据此宣称任何目标页面状态通过。
- “无横向滚动、无空白 canvas、长标签不裁切、新控件 ≥44px”四项视觉验收：**未验证**。临时探针曾在四个视口测得 `document.documentElement.scrollWidth === innerWidth`，但它不是目标截图证据，也不能覆盖其余三项与所有目标状态。
- 截图驱动的子项判定：child L0/L1/L2 ocean 截图**未验证**；castle panorama 与 tower interior 截图**未验证**；parent castle expanded 截图**未验证**；六张截图互相去重**未验证**。

## 未解决项

1. **截图证据未验证**：六个指定截图文件不存在；未产出可审查的最终视觉证据，未计算 hash，未做视觉验收。
2. **四视口完整视觉验收未验证**：未对全部目标状态/路由完成 390×844、768×1024、1024×768、1440×900 的截图审查；控件尺寸、长标签裁切、canvas 空白判定均未在目标状态下验证。
3. **main lint 未通过**：6 errors 位于未改动文件；按 brief 未修复，状态维持失败。
4. **child 端口 5174 的既有 dev server 状态不用于截图证据**：初次探测时该 server 暴露了过期 Vite 编译错误浮层（`CastlePanorama.vue` 中 `updateOverlayLabels` 重复声明）；当前源文件只有一处声明，但该现象的恢复与回归未纳入本报告验证结论。
5. **API health 探测路径未验证**：`http://localhost:8000/health` 返回 404；本报告未对后端健康接口做进一步断言。

## 提交范围

仅提交本报告文件。六个目标截图未生成、未跟踪、未提交；临时浏览器会话与临时 dev server 已停止。
