# 3D 知识王国端到端掌握闭环 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 完成一节课并验证真实 mastery/XP 与 3D 城堡成长反馈闭环。

**Architecture:** 复用现有 practice session API 与结果页 CTA，将首次掌握入口指向 3D 城堡；浏览器/API 端到端执行并截图。

**Tech Stack:** Vue 3, Vant 4, Vitest, Chrome DevTools MCP, existing backend APIs.

**Spec:** `docs/superpowers/specs/2026-12-04-castle3d-e2e-mastery-loop-design.md`

## Global Constraints
- 不伪造学习记录；API 写操作只在授权测试会话执行。
- 不修改评分算法、题库或全局路由。
- 所有结果写入验收文档；未执行项标注。

## Tasks
- [ ] Task 1: 写测试断言 PracticeResultSummary 首次掌握 CTA 指向 `/learning/castle-3d?new=<topicId>`；运行失败。
- [ ] Task 2: 修改 `goToCastle()` 使用 3D 路由；运行测试通过。
- [ ] Task 3: 用已有 child session 获取一个可做练习的真实 topic 与题目答案，创建 session、提交答案、finish，记录服务端 `mastery_changed/new_mastery_level/xp_earned`。
- [ ] Task 4: 通过结果 CTA 或手动 URL 返回 `/learning/castle-3d?new=<topicId>`，确认 castle/index 重读、砖块掉落动画与面板/知识点恢复；截图。
- [ ] Task 5: 更新 `docs/knowledge-castle-review/ACCEPTANCE.md`，写明真实写操作、前后数据与遗留问题。
