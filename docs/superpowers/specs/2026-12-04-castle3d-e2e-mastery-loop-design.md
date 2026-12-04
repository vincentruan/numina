# 3D 知识王国端到端掌握闭环设计（补充轮）

## Intent
验证并修复“从 3D 建筑进入知识点 → 完成练习 → 真实 mastery/XP 更新 → 返回知识王国时建筑成长反馈”的完整路径。用户要求端到端模拟完成一节课；此前验收明确未完成该路径。

## Goals
- 端到端真实调用练习 API：创建 session、提交答案、finish。
- 用一个真实但适合验收的知识点，确认服务端结果 `mastery_changed/new_mastery_level/xp_earned`。
- 确认返回城堡后 castle/index 与 learning/map 重新读取，建筑等级/掌握数同步。
- 修复 Castle CTA 当前指向 2D `/learning/castle?new=` 而与本轮 3D 页面不一致的问题：在首次掌握场景下进入 `/learning/castle-3d?new=<topicId>`，触发 3D 砖块掉落动画。
- 截图和文档记录真实结果；不直接污染真实儿童学习记录，除非使用明确授权的测试会话。

## Non-goals
- 不改题库/课程/评分算法。
- 不伪造 mastery 或 XP；不绕过 API。
- 不扩展全局导航或新增页面框架。

## Approach
1. 先通过已有授权的 child session 在浏览器/API 中验证练习流程；如会写入真实学习记录，优先选择已有测试账号或已有可重练知识点，并在文档标注写操作。
2. 结果页首次掌握 CTA 改为 3D 城堡路由。
3. 3D 页面已有 `?new=` 解析、砖块掉落与 onActivated 刷新；确认其与新 CTA 对齐。
4. 增加单测覆盖 CTA 路由；浏览器完成一节课并截图。

## Alternatives
- 仅用 mock API 做前端单测：安全但不能证明“真实学习记录/成长闭环”。
- 直接在数据库改 mastery：最快但属于伪造业务结果，否决。
