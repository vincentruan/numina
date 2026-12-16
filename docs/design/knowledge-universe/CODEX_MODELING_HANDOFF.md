# Codex 建模交接提示词

本文件是给 Codex 的独立提示词，交接范围仅包含 Blender 建模/离线渲染资产层，不包含前端运行时、相机、布局、标签、HUD 或测试修改。

完整提示词见同目录的 `CODEX_MODELING_PROMPT.md`。

## 使用方式

将 `CODEX_MODELING_PROMPT.md` 中 ` ````text ` 到 ` ```` ` 之间的内容完整复制给 Codex。不要只复制摘要，否则“只改建模层”和“保留现有 ID/运行时契约”的关键约束会丢失。

## 状态提醒

- 基于 2026-12-08 未提交工作区；HEAD `8ecdbbc0f0f5f2f93fb8b5302ef1b3025ecabd58`，分支 `fix/child-ui-audit-followups`。
- 工作区已有未提交资产改动与 sprite 管线：已有 `build_sprites.py`、19 张 PNG、运行时接入测试；这与 `HANDOFF.md` 中 “sprite pipeline planned” 的描述不一致。
- 已人工查看 `subject-chinese.png` 与 `domain-fractions.png`：仍是扁平低多边形玩具，不是插画级资产。
- 本文件未执行建模、E2E、单测或视觉判定；任何视觉达标说法均未验证。
