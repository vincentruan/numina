# Numina Knowledge Atlas V5 · CSS 3D / HTML / SVG

## 快速体验与安装

- 直接打开 `docs/knowledge-atlas-v5/knowledge-atlas-demo.html`：单文件独立原型，无 CDN、模型或运行时安装。点击学科、主题、关卡及分页；C 的模拟完成仅是 demo fixture。
- 将整个 ZIP 解压到 Numina 仓库根目录（ZIP 内无额外顶层目录），用 CC / Claude Code 执行根目录 `CC_NUMINA_KNOWLEDGE_ATLAS_V5.md`。
- V5 不需要安装任何 V1–V4 包，不依赖旧视觉引擎。原页面、路由、真实 API/Pinia 和 AppShell 未在本包中覆盖；CC 本机重写适配并清理历史实现。

## 方案

SVG 绘制等距童话浮岛、道具和建筑；CSS perspective / preserve-3d / translateZ 表现小幅景深与浮动；原生 HTML button 管理点击、进度、选择、锁定、分页、键盘。
正式入口：`frontend/apps/child/src/features/knowledge-atlas/KnowledgeAtlas.vue`。
Vue 封装与独立 HTML 使用同一个 `runtime.mjs`、`layout.mjs`、`art.mjs`、`atlas.css`。无 canvas、GLB、WebGPU、Three.js、Blender 或新增生产依赖。CSS 合成仍可能使用浏览器 GPU；不是真三维自由旋转世界。

### 美术

48 张可编辑 SVG 原始插画：8 个学科岛、14 个知识主题岛、22 个独立教学道具、3 个关卡建筑、1 个主岛。所有美术为原创程序化矢量插画，不使用外部图片、字体下载或模型。SVG 渐变/分面表达体积，建筑与标签动态组合。
源文件：`svg-source/`；保留 `__P__` ID 前缀。修改后：
```bash
node docs/knowledge-atlas-v5/build-demo.mjs
node docs/knowledge-atlas-v5/layout-smoke.mjs
```
脚本同步更新生成的 art.mjs 和可离线打开的 HTML。原型外壳、示例进度和模拟完成都只在 docs，不得导入生产代码。

## 已验证

- 48 个 SVG XML、渐变引用及 ID 检查通过。
- PASS: 4528 paginated layout cases + stage counts, edge filters, challenge gates, SVG scope
- 实际 Chromium 独立原型五个尺寸：320×640、375×812、500×812、768×420、1024×768；8 学科和 12 数学主题均可访问，标签不重叠/越界，无 canvas、无 JS page error。C 单/三关卡、锁定、模拟完成与返回均通过。
- 浏览器状态更新复用美术 DOM、业务文本转义、单次点击、卸载及 reduced-motion 通过。
- 动画按 0/25/50/75% 浏览器帧检查。
- `browser-screenshots.png` 和 `screenshots/` 是独立原型真实浏览器截图，不是 Numina 本机运行截图。浏览器测试环境限制 file:// 跳转，使用 Playwright set_content 注入相同完整 HTML，不改变其 CSS/JS。
- 未验证：Numina 完整 Vue/TS 编译、真实 API/路由和主题整合、旧文件实际清理、iOS Safari/Android WebView 实机性能。由 CC 执行任务后确认。

可选浏览器 smoke：
```bash
# 本机已有 Python Playwright/Chromium，或使用项目已有 E2E 工具
CHROMIUM_PATH=/path/to/chromium python docs/knowledge-atlas-v5/browser-smoke.py
```

设计限制：采用固定/小幅透视插画而非真正三维网格，不能 360° 任意旋转观察；美术为原创矢量童话风，仍可继续打磨，不承诺与原始参考图像素级一致。
