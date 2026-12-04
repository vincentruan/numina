# 3D 知识王国融入学习平台 — 第三轮设计（已按用户详细规格定稿）

## Intent
把 `/child/learning/castle-3d` 从全屏海报恢复为 Vant4 学习平台内的一页：顶部标准标题栏、中间 3D 世界、底部原五项导航；并把学科建筑接成真实知识结构入口。

## Goals
- 复用 `ChildTabBar` 与 `van-nav-bar`，不再自造游戏导航。
- 稳定纵向 flex：`100dvh`，顶部/底部不被 Canvas 覆盖，中间 `flex:1; min-height:0`。
- 保留原 3D 世界、WebGL2 与 2D fallback、资源释放。
- 建筑点击：聚焦、选中反馈、学科详情（真实名称/等级/领域/进度）、知识图谱入口、继续学习入口。
- 知识结构：真实 `/learning/topics/index` 的 subject→domain→topic，结合 `/child/learning/map` 掌握状态；支持展开/前置/相关/进入学习。
- 学习进展用真实 API 重新读取，不伪造升级/经验。
- 浏览器真实截图 + 6 视口验收，文档落盘。

## Non-goals / Anti-goals
- 不改课程/学习记录、不新增后端接口、不改无关路由、不提交推送。
- 不增加验收评分面板或金色装饰风格。

## Approach chosen
单页内分层：公共 NavBar + `CastlePanorama`（保持挂载）+ 场景内工具条 + Vant bottom popup 学科面板 + 通用 TabBar。面板分两阶段：学科详情 → 知识树 → 知识点详情；均通过 API 数据组合。返回/关闭优先恢复摄像机全景。学习完成回到页面时重新拉取 castle/index 和 map index 刷新真实进度。

## Alternatives
- 全屏独立游戏路由：最快但违反全站框架与一票否决项。
- 每座建筑跳转现有 `/learning/map` + subject 查询：架构更简，但失去“建筑→学科详情/知识树”的页内闭环。选择页内分层以保留 3D 世界和统一导航。

## Builder decisions
- 顶部左侧文案用系统 NavBar 的返回箭头；右侧追加“导航”按钮跳 `/learning/map`，标题居中为“我的知识王国”。
- 面板用 `van-popup position=bottom round teleport=body safe-area-inset-bottom`，桌面 `min-width` 侧边样式；高度 `min(72dvh, …)` 且底部留出 tabbar，不遮挡导航。
- 保留 `?previewStage` 仅用于视觉验收，不影响数据。
- 缺失的真实接口（如逐知识点完整介绍字段不足）在验收文档记录，不用假数据补齐。
