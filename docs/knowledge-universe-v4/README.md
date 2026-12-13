# Numina Knowledge Universe V4 · Clean-room rebuild

## 直接安装
1. 将 ZIP 解压至 Numina 仓库根目录。ZIP 内路径直接从仓库根目录开始，无额外外层目录。
2. 用 CC / Claude Code 执行根目录 `CC_NUMINA_UNIVERSE_V4.md`。
3. CC 重写实际 route page/adapter、切换路由至新 `UniverseAtlas.vue`、清理历史视觉代码和旧资产、运行完整测试并保存真实截图。

V4 不依赖 V2/V3 源码。无需先安装上一版。为避免覆盖未知本机改动，本包未直接覆盖原路由、旧 Vue 页面、API/Pinia 文件；该部分由 CC 按提示词重写。所有新增代码位于 `src/features/knowledge-universe/`。

## 新架构
AppShell + 真实业务 adapter → `LearningSnapshot` → `UniverseAtlas.vue` → `AtlasEngine` → 自有 renderer / GLB。
V4 不保留旧 SceneBuilder、HUD、相机、渲染循环等兼容层；业务 API、真实 ID、进度、锁定/挑战契约与全局应用主题必须保留。
默认固定 3/4 视角；A 每页至多 8，B 至多 5，C 每页至多 3 个真实关卡，短屏自适应。取消重复缩放/返回/标题条。

## 美术交付
- 34 个 GLB（18 个含原生动画）；V3 的原创语义道具/部分资产复用，17 个 A/B 岛重新构建地形与 rim garden；C 拆分为主岛、独立建筑和真实主题道具；新独立火箭、发现星标及其余数学 prop。
- 3 个新天空/精灵纹理；GLB 内嵌 PBR + 线性顶点色/法线；无需在线 CDN。
- `visual-preview.png` 和 `single-stage-preview.png` 是实际 GLB 几何离线渲染/排布预览。示例数据与外壳样式不代表真实业务，不是浏览器截图。风格是原创程序化低/中多边形童话玩具，不是商业游戏级雕刻/烘焙美术；瀑布不是实时流体。

## 独立验证
- 34 个 GLB 二进制、有效网格、法线/颜色/索引、动画轨道及 trimesh 重新载入：通过。
- PASS: 1844 paginated layout scenarios, business gates and edge rules
- C 标签避让碰撞测试：通过。
- 7 个 TS/Vue script 部分 syntax-only transpile：通过（不是 vue-tsc 或完整依赖类型检查）。
- 完整 Numina 编译、Three.js 浏览器实际渲染、Vue 模板编译、业务接线、主题、设备性能与旧代码清理尚待 CC 本机执行。本环境未读取当前本机源码，不能声称已完成这些操作。

复跑独立纯 TS 测试（需要 tsc / Node）：
```bash
mkdir -p /tmp/numina-v4-check
cp frontend/apps/child/src/features/knowledge-universe/{layout,contract}.ts /tmp/numina-v4-check/
cp docs/knowledge-universe-v4/layout-contract-smoke.ts /tmp/numina-v4-check/
tsc --strict --target ES2020 --module commonjs --outDir /tmp/numina-v4-check/out /tmp/numina-v4-check/*.ts
node /tmp/numina-v4-check/out/layout-contract-smoke.js
```

Three.js 官方 WebGPU 初始化与 fallback 参考：https://threejs.org/manual/pages/webgpurenderer
