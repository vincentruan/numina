---
title: 指纹去重的家庭账单交易流水账 - Plan
type: feat
date: 2026-12-22
topic: statement-transaction-ledger
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-brainstorm
execution: code
---

# 指纹去重的家庭账单交易流水账 - Plan

## Requirements Summary

新增家庭范围的 `statement_transactions` 交易流水账，以 `UNIQUE(family_id, fingerprint)` 作为跨家庭、跨批次导入的去重闸门；`fingerprint = hash(bank, 记账日, 金额, 规范化对手方)`。邮箱定时任务只创建 `pending` 状态的 `DraftImport`，不直接落交易，从而复用现有预览 / 确认 / 30 天回滚闭环。功能必须由用户显式开启并同意隐私协议后才能生效，定期执行；开启后从邮箱下载的账单文件仅记录文件名和 hash，处理记录后销毁，不在本地留存；给模型的数据尽可能精简且不能泄露隐私。分类标签逐字使用"生存成本：体面活着的底线"、"投资成本：未来能变现的种子"、"浪费成本：为情绪买单"。邮箱导入取"持续流水账"语义（OQ1 已解析），指纹去重跨批次幂等。

## Goal Capsule

**Objective.** 让一个家庭能在不开着电脑、不手动上传的前提下，持续获得来自邮箱账单的交易流水，并且重复导入的同一笔交易永远只入库一次。

**Means.** 新增家庭范围的 `statement_transactions` 表与交易指纹；把邮箱导入调度改造为"余额门 + 只产出待确认草稿"的薄层，下游完全复用现有 `draft_imports` 流水线。

**Product authority.** 本次只做"家庭账单交易流水账 + 复用导入闭环"。邮箱接入与凭据管理、多银行 PDF/zip 解析工程、分类级联（规则→本地模型→LLM）的完整设计属于相邻工作区，不在本次范围；它们以"已存在或另行规划"为前提被引用。

**Execution profile.** 一次 PR 交付；按 U1→U7 依赖顺序实施。本波次（Wave A）仅做离线 / 金标准夹具（golden fixture）与合成样本验证：**不连接真实邮箱、不建立 IMAP 连接、不使用测试邮箱**。任何真实邮箱运行均以 #4（同意租约 + crypto-shred）与 #2（零磁盘）两个硬门同时落地为前提，二者不在本工作区范围。

**Who finishes and ships.** 实施 agent 完成 U1–U7 与离线验证；人工审阅者决定合并与后续波次放行。

## Product Contract

### Summary

在现有手工上传导入之外，补一条由调度驱动的家庭账单交易通道：交易落到一张带家庭级指纹唯一约束的表上，导入动作全部以 `DraftImport` 草稿形态进入既有确认闭环，隐私约束（仅记文件名+hash、处理后销毁、不本地留存、模型输入精简）在采集与销毁环节硬落地。

### Problem Frame

现有导入闭环只支持用户主动上传单个文件，导入结果直接写入资产/负债，没有"交易流水"这一层级，也没有跨批次的去重记忆——同一张账单被再次导入会再次产生数据。邮箱定时导入天然是周期性、多批次的，若不引入跨批次身份标识，去重只能靠用户上传时的文件名 hash，覆盖不到"同一笔交易出现在两张不同账单里"的真实重复。

### Key Decisions

- **调度层保持薄：只产出 `pending` 草稿或隔离复核记录。** 调度对通过余额不变量的账单只创建 `pending` `DraftImport`，不平整单进入隔离复核区，不直接写 `statement_transactions`，所有确认与撤销都走既有 `DraftImport` 生命周期。`Governs R5, R6, R10`
- **去重落在数据库唯一约束上，不靠应用层判断。** 指纹约束放在表上，任何写入路径（手动上传、邮箱调度、导入代理）都被同一条约束保护。`Governs R1, R3`
- **指纹输入项必须先归一化再哈希。** 对手方名称需做规范化处理，否则字符串差异会让同一笔交易产生不同指纹、去重失效。`Governs R2`
- **隐私约束是硬约束而非建议。** 采集侧只记录文件名+hash、不保存文件内容；处理后的记录销毁；模型输入最小化。这些不是可选项。`Governs R8, R12, R13, R14`
- **邮箱导入语义为"持续流水账"。** 指纹去重跨批次幂等，`UNIQUE(family_id, fingerprint)` 天然成立，无需时间窗归并。`Governs R1, R3`

### Requirements

**交易数据模型与去重**

- R1. 存在家庭范围的交易流水账表 `statement_transactions`，其唯一约束为 `UNIQUE(family_id, fingerprint)`，使同一家庭内相同指纹的交易只能存在一条。
- R2. 交易指纹按 `fingerprint = hash(bank, 记账日, 金额, 规范化对手方)` 计算，四个输入项在哈希前均按既定规则归一化。
- R3. 去重边界是家庭而非全局：同一指纹在不同家庭互不影响，可由各自独立持有。
- R4. 金额以精确十进制语义承载，避免二进制浮点误差破坏指纹一致性。

**复用既有导入闭环**

- R5. 调度触发的邮箱导入只创建状态为 `pending` 的 `DraftImport`，且该 `pending` 仅针对通过余额不变量校验（对平）的账单（见 FR-6 / idea-6 R3）；不平整单不产生 `pending`，进入隔离复核区并置顶。不直接写入 `statement_transactions`。
- R6. 交易在用户于既有预览界面确认后才落库，复用既有预览、确认与 30 天回滚能力，不另建平行确认或撤销路径。
- R7. 确认落库时若指纹与已有记录冲突，该条被识别为重复并跳过，不产生重复数据，也不中断同批次其余条目。

**隐私与数据生命周期（硬约束）**

- R8. 给模型的数据要尽可能精简，不能泄露用户隐私。
- R9. 功能需要开启才能生效。
- R10. 定期执行。
- R11. 需要用户同意隐私协议。
- R12. 开启后，从用户邮箱下载的账单文件仅记录文件名和hash。
- R13. 处理记录后销毁。
- R14. 不要在本地留存。

**分类标签体系**

- R15. 交易分类标签名逐字使用："生存成本：体面活着的底线"、"投资成本：未来能变现的种子"、"浪费成本：为情绪买单"；不得改写、简写、翻译或增删。

### Key Flows

**F1. 定期采集到确认落库（主路径）**

- **Trigger:** 功能已开启且用户已同意隐私协议，调度按定期节奏触发。
- **Steps:** 采集邮箱账单文件 → 仅记录文件名与 hash（R12），不留存文件本体（R14）→ 解析为交易候选 → 按 KTD3 校验余额不变量；对平才创建 `pending` 的 `DraftImport`，不平写入 `statement_isolation_reviews` 且不产生 `pending`（R5）→ 用户在既有预览界面审阅、编辑、删除 → 确认（R6）→ 逐条按 R2 计算指纹写入 `statement_transactions`，命中 R1 唯一约束的条目按 R7 判为重复跳过。
- **Covers R1, R2, R5, R6, R7, R12.**

**F2. 重复交易的幂等处理**

- **Trigger:** 同一笔交易因出现在两张账单、或被重复导入而再次进入解析结果。
- **Steps:** 按 R2 归一化并计算指纹 → 与既有 `statement_transactions` 比对 → 指纹相同即视为重复，不产生新记录 → 后端在候选上置 `is_duplicate` 供预览消费（Wave A 仅后端标记；用户可见的预览 UI 属相邻工作区，R7）。
- **Covers R2, R3, R7.**

**F3. 关闭与撤销**

- **Trigger:** 用户关闭功能，或对已确认导入发起回滚。
- **Steps:** 功能关闭后不再执行采集（R9）；已确认导入在 30 天窗口内可撤销，撤销范围与既有回滚语义一致（R6）。
- **Covers R6, R9.**

### Acceptance Examples

- AE1. **When** 功能未开启或用户尚未同意隐私协议，**then** 采集完全不执行、不产生任何 `DraftImport`（Covers R9, R11）。
- AE2. **When** 采集下载一张账单文件，**then** 系统仅持久化文件名与 hash，账单文件本体不出现在本地留存中（Covers R12, R14）。
- AE3. **When** 同一张已导入过的账单再次进入候选，**then** 其中与库中指纹相同的交易在后端候选上 `is_duplicate=True` 且确认时不重复入库（Covers R7；Wave A 验证后端标记，前端预览展示属相邻工作区）。
- AE4. **When** 家庭 A 与家庭 B 各自导入同一笔完全相同的交易，**then** 两笔记录都保留，去重约束不跨家庭触发（Covers R3）。
- AE5. **When** 两笔交易金额与记账日相同、仅对手方名称书写形式不同，**then** 归一化后二者产生相同指纹，判为同一笔（Covers R2）。
- AE6. **When** 解析结果需要调用模型辅助分类，**then** 送模型的内容被裁剪为完成分类所需的最小字段集（Covers R8）。
- AE7. **When** 某笔交易被分类为情绪性消费，**then** 其标签文本逐字为"浪费成本：为情绪买单"（Covers R15）。

### Success Criteria

- 同一笔交易在任意批次、任意入口被导入 N 次，`statement_transactions` 中始终只有一条对应记录。
- 关闭功能后不再产生新的邮箱采集活动；未同意隐私协议的家庭不出现任何采集侧产物。
- 采集侧不存在任何账单文件本体的本地留存，仅存文件名与 hash。
- 三个标签名在库中与界面上均为逐字原文，未出现任何改写形态。

### Scope Boundaries

**Deferred for later（本工作区明确不做）**

- 邮箱接入与凭据管理：IMAP/POP3 收件、只读拉取策略、加密凭据存储、OAuth 授权流程。
- 多银行解析工程：银行专属解析器、PDF/zip 包处理、带密码 PDF 的用户配置、魔法字节校验、OCR 兜底。
- 分类级联完整实现：规则→本地模型→LLM 的三级降级、置信度阈值、低置信度上抛的完整策略。
- 余额对账自校验的完整一致性断言（跨账单期初/期末勾稽、差异容差策略、异常归因）：本波次只实现 KTD3 的单账单余额门（`opening + sum(amount) == closing`），更完整的自校验归相邻工作区。
- 逐家庭定时任务的可视化管理界面。

### Dependencies / Assumptions

**Assumptions（标注，非用户确认）**

- A1. 假设采集侧基础设施（邮箱接入、凭据加密存储）已由相邻工作区提供或另行规划，本方案只消费其输出文件名与 hash。
- A2. 假设解析能力（多格式转文本、代理解析）已可用；本方案假定交易候选已具备 `bank`、记账日、金额、对手方四项原始值。
- A3. 假设既有 `DraftImport` 的预览/确认/30 天回滚语义可直接承载交易级草稿，无需新增生命周期状态。
- A4. 邮箱导入取"持续流水账"语义（OQ1 已解析，见 Key Decisions 最后一条）。

**Dependencies**

- 既有 `draft_imports` 表与预览/确认/回滚闭环。
- 既有调度轮询作业（按家庭周期触发、AI 主开关关闭时跳过）。
- 隐私协议同意记录（当前仓库无同意记录模型，需新增或复用既有同意载体）。

### Outstanding Questions

- OQ1. **Resolved（持续流水账）** — 采用**持续流水账**：指纹去重跨批次幂等，`UNIQUE(family_id, fingerprint)` 天然成立，跨批次同一交易只落一行；无需「记账日」时间窗口归并。
- OQ2. **Resolved（规划期）** — 三个成本标签是叠加在 `statement_transactions` 之上的**附加维度**（可空 `cost_tag` 列），不替换既有资产/负债 `Category` 体系；二者独立并存。见 KTD5。
- OQ3. **Resolved（规划期）** — 对手方与银行的规范化规则为：NFKC 统一全半角 → `casefold` 统一大小写 → 折叠连续空白为单空格 → 剥离常见标点（`（）()·-_.，,。"'`）→ 静态别名表（银行与常见商户，非家庭自定义）。Wave A 不允许家庭自定义别名。见 KTD2。
- OQ4. **Resolved（规划期）** — 指纹哈希取 **SHA-256**（hex，64 字符），与 `DraftImport.file_hash` 一致；哈希输入为规范化后的四项 JSON 数组。文件 hash 复用同一 SHA-256。见 KTD2。
- OQ5. **Resolved（规划期）** — 隐私同意载体为新增每家庭一行的 `statement_import_preference`（`enabled` + `consent_version` + `consented_at` + `revoked_at`），版本化；撤回仅置 `revoked_at` 停止后续采集，**不回滚已落库交易**（撤回 ≠ 数据回滚，撤销数据走既有 30 天回滚闭环）。见 KTD4。

### Sources

- 本方案的代码事实复用 `/tmp/compound-engineering-501/ce-ideate/04870fa8/grounding-summary.md`（含现有导入闭环、调度作业、存储与加密基础设施、`docs/solutions/` 既有经验），未重新扫描仓库。
- `docs/solutions/` 既有经验：按家庭范围的唯一约束（`UNIQUE(sha256, family_id)` 而非全局）；金额使用 `Numeric(18,2)` / `Decimal`、边界处按字符串传输；后台作业直用会话工厂并自行关闭；LLM 兜底需区分瞬态/永久失败并走既有熔断与级联重试。
- `docs/plans/2026-08-03-001-feat-multi-format-intelligent-import-plan.md` 已声明"定期自动导入"不在该方案活动范围，本方案是对其边界的显式扩展。

---

## Planning Contract

**Product Contract preservation note:** restructured, no scope change — OQ1 已解析为「持续流水账」，据此统一 Requirements Summary / Goal Capsule / Key Decisions / Scope Boundaries / A4 的措辞；F1 增补余额门步骤、F2/AE3 标注 Wave A 后端验证面；Key Decisions 的 `Governs` 标签按 R 文本修正。R/A/F/AE 稳定 ID 未变；OQ2–OQ5 于规划期解析（见 Outstanding Questions）。

### Key Technical Decisions

- KTD1. **去重落在数据库唯一约束上，回滚硬删交易行。** `statement_transactions` 上建 `UNIQUE(family_id, fingerprint)`（R1、R3）。确认写入时逐条在 `db.begin_nested()` 保存点内 `flush()`，捕获 `IntegrityError` 即判重跳过且**不中断同批次其余条目**（R7），跨批次幂等（FR-1，无时间窗归并）。因唯一键在回滚后仍会阻塞"修正版重导"，回滚对 `statement_transactions` 行采用**硬删除**（而非资产/负债的 `is_archived` 软删），使被撤销导入可重新确认。Governs R1, R3, R7.
- KTD2. **指纹 = SHA-256(规范化四项 JSON 数组)。** `fingerprint = sha256(json.dumps([bank, posting_date, amount_canonical, counterparty], ensure_ascii=False, separators=(",", ":")).encode("utf-8")).hexdigest()`。四项均先规范化：`bank` 取 NFKC→`casefold`→折叠空白→剥离常见标点→别名表；`posting_date` 解析为 `date` 后输出 `YYYY-MM-DD`；`amount` 用 `Decimal(str(v)).quantize(Decimal("0.01"), ROUND_HALF_UP)` 后 `format(x, "f")` 输出（R4，避免二进制浮点破坏指纹一致性）；`counterparty` 取 NFKC→`casefold`→折叠空白→剥离常见标点→别名表。哈希输入用 JSON 数组而非分隔符拼接，避免定界符碰撞。Governs R2, R4.
- KTD3. **余额门先于待确认暂存（FR-6）。** 金额一律**带符号**承载（正=收入/入账，负=支出/出账），故校验 `Decimal(opening) + sum(Decimal(amount)) == Decimal(closing)`，等价于 `opening + income − expense`（`income`=正金额合计，`expense`=负金额绝对值合计）；精确 Decimal 比较，无容差。对平 → 创建 `DraftImport(status="pending")`，仅记 `source_filename` + `file_hash`（R12、R14），`parsed_items` 为交易候选；不平 → **不产生 pending**，写入 `statement_isolation_reviews`（进入隔离复核区并置顶，R5）。Governs R5, R12, R14.
- KTD4. **同意与开关为每家庭一行的偏好记录，版本化校验。** 新增 `statement_import_preference`（`family_id` UNIQUE + `enabled` + `consent_version` + `consented_at` + `consented_by` + `revoked_at`），仅 owner 可写。采集执行条件为 `enabled=True` 且 `consented_at` 已置且 `consented_by` 已置且 `revoked_at` 为空且 `consent_version == CURRENT_CONSENT_VERSION`（R9、R11）；不满足则 `_execute_statement_import` 直接返回 0，不产生任何 `DraftImport`（AE1）。`CURRENT_CONSENT_VERSION` 为本波次常量；**#4 同意租约落地后成为唯一同意权威**，本表须改为读取/迁移到租约的 active 状态，不得长期并存两套同意载体。Governs R9, R11.
- KTD5. **成本标签为附加维度，按 0–3 枚正交多选承载。** `statement_transactions.cost_tag` 为 JSON 数组（0–3 枚逐字标签），独立于既有资产/负债 `Category`，不替换、不互斥于既有分类体系。承载结构取多选而非单值，是因为相邻工作区 #7（正交多选成本标签，`#7 ← #1`）依赖本表骨架；落库后再改属存储格式迁移，代价高。常量 `COST_TAG_SURVIVAL` / `COST_TAG_INVESTMENT` / `COST_TAG_WASTE` 与 `COST_TAGS` 列表逐字定义为：`生存成本：体面活着的底线`、`投资成本：未来能变现的种子`、`浪费成本：为情绪买单`。Governs R15.
- KTD6. **调度复用既有 `scheduled_tasks` 轮询与内部执行端点。** 在 `ai_internal.py` 的 `execute_scheduled_task` 中新增 `statement-import` skill_id 分支（`_execute_statement_import`），复用 `scheduler_worker` 的 `scheduled_task_poll_job`（已按家庭轮询、AI 主开关关闭时跳过）。Wave A 采集侧用金标准/合成夹具而非 IMAP（离线验证边界）；真实 IMAP 采集属相邻工作区。Governs R5, R9, R10.

### High-Level Technical Design

```mermaid
flowchart TB
  subgraph Sched["scheduler_worker (existing)"]
    Poll["scheduled_task_poll_job (60s, per-family)"]
  end
  subgraph Backend["backend"]
    Exec["execute_scheduled_task (ai_internal)"]
    SI["_execute_statement_import (new, Wave A: golden fixture)"]
    Pref["statement_import_preference<br/>(enabled + consent)"]
    Gate{"balance gate<br/>opening + income - expense == closing"}
    Pending["DraftImport(status=pending)<br/>filename + hash only"]
    Iso["statement_isolation_reviews<br/>(unbalanced, pinned)"]
    Confirm["/import/confirm (existing)<br/>+ statement_transaction items"]
    Tx["statement_transactions<br/>UNIQUE(family_id, fingerprint)"]
    RB["/import/rollback (existing)<br/>hard-delete tx rows"]
  end
  Poll -->|"POST /internal/ai/scheduled-tasks/execute"| Exec
  Exec -->|"skill_id=statement-import"| SI
  SI -->|"enabled AND consented?"| Pref
  Pref -->|"no"| Skip["return 0 (no DraftImport, AE1)"]
  Pref -->|"yes"| SI
  SI -->|"parse (fixture)"| Gate
  Gate -->|"balanced"| Pending
  Gate -->|"unbalanced"| Iso
  Pending -->|"user confirms"| Confirm
  Confirm -->|"per-item savepoint + IntegrityError"| Tx
  Confirm -->|"committed"| RB
```

### Assumptions

- **Wave A 用金标准/合成夹具而非真实邮箱采集。** 离线验证边界由用户明确限定；`collect_statement` 的采集源在 Wave A 返回固定合成账单，真实 IMAP 采集在相邻工作区。若后续波次接入真实邮箱，须先落地 #4（同意租约 + crypto-shred）与 #2（零磁盘）两个硬门。
- **余额校验无容差。** 金额以 `Numeric(18,2)`/`Decimal` 精确承载（R4），平衡判定用精确 Decimal 相等；不引入舍入容差。若真实数据暴露银行四舍五入差异，将作为相邻工作区（余额对账自校验一致性断言）的输入，不在此波次扩展。
- **银行/日期解析接受常见书写形式。** 记账日接受 `YYYY-MM-DD` / `YYYY/MM/DD` / `YYYY.MM.DD`；银行名经静态别名表归一，非家庭自定义（Wave A）。
- **前端预览/确认 UI 对交易项在 Wave A 之外，F2/AE3/R6 的本波次验证面为后端。** 后端 `/import/confirm`、`/import/rollback`、`GET /import/drafts/{draft_id}` 支持 `statement_transaction` 项并作为本波次验证面，F2/AE3 的 `is_duplicate` 仅在后端候选上计算与存储；`ImportPreviewItem`/`ConfirmItem` 新增可选交易字段（后端 schema），前端 TS 类型 `target_model` 保持 `asset|liability`，不改前端代码。交易项的可视化预览属相邻工作区（逐家庭定时任务可视化管理界面）。
- **文件本体零磁盘。** 采集侧不持久化账单文件本体，仅 `DraftImport.source_filename` + `file_hash`（R12、R14）；`_destroy_statement_file` 在 Wave A 为对临时路径的安全清理（无实文件时 no-op）。

### Risks & Dependencies

- **跨币种指纹未纳入 currency。** 按 R2 指纹仅含 bank/记账日/金额/对手方四项；若同一账户存在多币种且金额恰好相同，会判重。已作为相邻工作区（多币种账单解析）的已知限制，不在本波次扩展。
- **依赖既有 `draft_imports` 预览/确认/30 天回滚闭环**（A3）与 `scheduled_tasks` 轮询（A1 的调度侧）；本波次不改 `scheduler_worker` 的轮询作业，仅在后端新增 skill 分支。
- **与 #4 同意租约的协调。** 本波次的 `statement_import_preference` 是 Wave A 的临时同意闸门；#4（同意租约 + crypto-shred）落地后必须成为唯一同意权威，本表改为读取/迁移到租约，避免两套载体在撤回时分歧。真实邮箱放行前必须完成该协调。
- **Alembic 迁移 head 为 `f2k00002`**（实测 `uv run alembic -c apps/backend/alembic.ini heads`）；新迁移 `down_revision="f2k00002"`，采用 fresh-DB 幂等守卫（`has_table` 判断），与既有迁移一致。

---

## Implementation Units

### U1. 交易流水账与同意/隔离模型 + 迁移

- **Goal:** 新增 `statement_transactions`、`statement_import_preference`、`statement_isolation_reviews` 三张表及 ORM 模型，并注册到 `Base.metadata`。
- **Requirements:** R1, R3, R4, R9, R11, R15（表承载）。
- **Dependencies:** 无。
- **Files:**
  - `server/apps/backend/app/models/statement_transaction.py`（新建）
  - `server/apps/backend/app/models/statement_import.py`（新建，含 `StatementImportPreference`、`StatementIsolationReview`）
  - `server/apps/backend/app/models/__init__.py`（修改，注册三个模型）
  - `server/apps/backend/alembic/versions/<rev>_add_statement_transaction_tables.py`（新建，`down_revision="f2k00002"`）
- **Approach:**
  1. `StatementTransaction`：`id`(BigInteger PK, `next_id`)、`family_id`(BigInteger NOT NULL)、`draft_import_id`(BigInteger nullable)、`bank`(String(64) NOT NULL)、`posting_date`(Date NOT NULL)、`amount`(Numeric(18,2) NOT NULL)、`currency`(String(10) NOT NULL default `CNY`)、`counterparty`(String(200) NOT NULL)、`fingerprint`(String(64) NOT NULL)、`cost_tag`(Text nullable JSON，逐字标签数组，见 KTD5)、`created_at`/`updated_at`(UTCDateTime)。`UniqueConstraint("family_id","fingerprint")` + `Index("ix_statement_tx_family_date","family_id","posting_date")`。
  2. `StatementImportPreference`：`id`、`family_id`(BigInteger UNIQUE NOT NULL)、`enabled`(Boolean NOT NULL default False)、`consent_version`(String(20) nullable)、`consented_at`(UTCDateTime nullable)、`consented_by`(BigInteger nullable，记录同意的用户 ID)、`revoked_at`(UTCDateTime nullable)、`created_at`/`updated_at`。
  3. `StatementIsolationReview`：`id`、`family_id`(BigInteger NOT NULL)、`source_filename`(String(500) NOT NULL)、`file_hash`(String(64) NOT NULL)、`bank`(String(64) nullable)、`statement_date`(Date nullable)、`opening_balance`(Numeric(18,2) nullable)、`closing_balance`(Numeric(18,2) nullable)、`computed_balance`(Numeric(18,2) nullable)、`diagnostic`(Text nullable JSON，仅允许非识别性余额差值字段 opening/closing/computed/deviation，不得含原始账单文本或交易行；见 R12/R14)、`status`(String(20) NOT NULL default `open`)、`created_at`。`Index("ix_statement_isolation_family_created","family_id","created_at")`。
  4. 迁移用 `bind.dialect.has_table` 守卫创建三表（fresh-DB 幂等），沿用 `b1c2d3e4f5g6` 模式；`down_revision="f2k00002"`。
- **Patterns to follow:** `server/apps/backend/app/models/draft_import.py`（BigInteger + `next_id` + UTCDateTime + JSON-as-Text helpers）、`server/packages/db/models/liability.py`（`Numeric(18,2)` + `Decimal`）、`server/apps/backend/alembic/versions/b1c2d3e4f5g6_add_draft_imports_table.py`（fresh-DB 守卫）。
- **Test scenarios:**
  - `Test expectation: none -- 纯 schema 单元；行为由 U2–U6 测试覆盖。`
- **Verification:** `uv run alembic -c apps/backend/alembic.ini upgrade head` 在空 SQLite 上成功且三表存在；`Base.metadata.create_all()` 无重复表错误；模型可在测试会话中查询。

### U2. 指纹规范化与成本标签常量

- **Goal:** 纯函数指纹计算与三个逐字成本标签常量，供 U3/U5 复用。
- **Requirements:** R2, R4, R7, R15。
- **Dependencies:** 无。
- **Files:**
  - `server/apps/backend/app/services/statement_fingerprint.py`（新建）
  - `server/apps/backend/app/constants/statement_tags.py`（新建）
  - `server/tests/backend/test_statement_fingerprint.py`（新建）
- **Approach:**
  1. `normalize_bank` / `normalize_counterparty` / `normalize_posting_date` / `normalize_amount` 四个纯函数 + `compute_fingerprint(bank, posting_date, amount, counterparty)`（KTD2）。
  2. `_BANK_ALIASES` / `_MERCHANT_ALIASES` 静态字典（Wave A 非家庭自定义）。
  3. `COST_TAG_SURVIVAL`、`COST_TAG_INVESTMENT`、`COST_TAG_WASTE`、`COST_TAGS` 逐字定义（KTD5）；`validate_cost_tags(values: list[str]) -> list[str]` 校验 0–3 枚、去重、逐字匹配 `COST_TAGS`，拒绝改写/简写/翻译；`CURRENT_CONSENT_VERSION` 常量（KTD4）。
- **Patterns to follow:** 纯函数无 DB/IO；常量文件 `server/apps/backend/app/constants/` 既有风格。
- **Test scenarios:**
  - `Covers AE5.` 同金额同记账日、对手方大小写/全半角/空格/标点不同 → 指纹相同。
  - 不同金额或不同记账日 → 指纹不同。
  - 金额 `1.1` 与 `1.10`（Decimal 归一）→ 指纹相同；`1.005` 与 `1.01`（ROUND_HALF_UP）→ 相同。
  - 记账日 `2026-12-01` / `2026/12/01` / `2026.12.01` → 相同。
  - 非法金额（`NaN`、`Infinity`、非数值）→ 抛异常/返回明确错误。
  - `Covers AE7.` 三个标签常量逐字等于原文；`validate_cost_tags` 接受 0–3 枚、拒绝第 4 枚、拒绝改写/简写/翻译。
  - 指纹为 64 位 hex（SHA-256 长度）。
- **Verification:** `uv run pytest tests/backend/test_statement_fingerprint.py -v` 全绿。

### U3. 邮箱导入编排服务（采集→余额门→暂存/隔离）

- **Goal:** `collect_and_stage` 编排：检查偏好 → 采集（Wave A 夹具）→ 解析 → 余额门 → 对平暂存 pending `DraftImport` / 不平写入隔离；隐私处理（filename+hash only、destroy、最小模型输入、重复标记）。
- **Requirements:** R5, R8, R9, R11, R12, R13, R14（FR-6）。
- **Dependencies:** U1, U2。
- **Files:**
  - `server/apps/backend/app/services/statement_import.py`（新建）
  - `server/apps/backend/app/services/statement_fixtures.py`（新建，Wave A 金标准/合成账单）
  - `server/tests/backend/test_statement_import_service.py`（新建）
- **Approach:**
  1. `get_preference(db, family_id)` / `is_active(pref)`：`enabled and consented_at and consented_by and not revoked_at and consent_version == CURRENT_CONSENT_VERSION`（KTD4）。
  2. `collect_statement(...)`：Wave A 从 `statement_fixtures.py` 返回合成账单（`{source_filename, file_hash, bank, statement_date, opening_balance, closing_balance, transactions:[{posting_date, amount(带符号), counterparty, currency, notes}]}`），无 IMAP。夹具金额按 KTD3 带符号（支出为负）。
  3. `validate_balance(opening, transactions, closing)` → `(bool, computed, deviation)`（KTD3，精确 Decimal）。
  4. `stage_statement(db, family_id, statement)`：余额门通过 → 创建 `DraftImport(status="pending", source_filename, source_format="statement", file_hash)`，`parsed_items` 为交易候选 dict（含 `target_model="statement_transaction"`、`temp_id`、`name=counterparty`、`bank`、`posting_date`、`amount`、`currency`、`cost_tag`、`notes`、`is_duplicate`）；不平 → 创建 `StatementIsolationReview(status="open")`。
  5. `_minimize_transaction_for_model(tx)`：仅返回 `{bank, posting_date, amount, counterparty, currency, cost_tag_hint}`（R8/AE6，不含账号/邮箱/完整备注/文件名）。
  6. `_destroy_statement_file(path)`：安全删除临时文件（Wave A 无实文件 → no-op；R13）。
  7. `_mark_duplicates(db, family_id, items)`：对每个候选按指纹查重，置 `is_duplicate`（F2/AE3 预览可感知）。
- **Patterns to follow:** `server/apps/backend/app/routers/import_report.py`（`DraftImport` 创建与 `set_parsed_items`）、`server/apps/backend/app/services/*`（服务层无 router 依赖）。
- **Test scenarios:**
  - `Covers AE1.` 未开启或未同意 → `stage_statement` 返回 `{staged:False, reason:"not_enabled"}`，零 `DraftImport`。
  - `Covers FR-6.` 平衡账单 → 一条 `DraftImport(status="pending")`，`source_format="statement"`，仅 `source_filename`+`file_hash` 持久化，无文件本体。
  - `Covers FR-6.` 不平衡账单（`opening+income−expense != closing`）→ 零 pending `DraftImport`，一条 `StatementIsolationReview(status="open")`。
  - `Covers AE2/R14.` 采集不把账单文件内容写入任何本地路径；仅 `source_filename`+`file_hash` 落库。
  - `Covers AE6/R8.` `_minimize_transaction_for_model` 输出仅含最小字段集，不含账号/邮箱/完整备注。
  - `Covers AE3/F2.` 与既有 `statement_transactions` 指纹冲突的候选 → `is_duplicate=True`。
  - 撤回（`revoked_at` 置位）→ `is_active` 为 False，不再采集。
- **Verification:** `uv run pytest tests/backend/test_statement_import_service.py -v` 全绿。

### U4. 调度集成（statement-import skill 分支）

- **Goal:** 在既有内部调度执行端点新增 `statement-import` 分支，周期性触达 `collect_and_stage`。
- **Requirements:** R5, R9, R10, R11。
- **Dependencies:** U3。
- **Files:**
  - `server/apps/backend/app/routers/ai_internal.py`（修改：`execute_scheduled_task` 增 `statement-import` 分支 + `_execute_statement_import`）
  - `server/apps/backend/app/schemas/scheduled_task.py`（修改：`ALLOWED_SCHEDULABLE_SKILLS` 增 `statement-import`）
  - `server/tests/backend/test_statement_scheduler.py`（新建）
- **Approach:**
  1. `execute_scheduled_task` 中 `skill_id == "statement-import"` → `_execute_statement_import(db, family_id, owner)`。
  2. `_execute_statement_import`：加载偏好；不活跃 → `return 0`（AE1）；活跃 → `collect_and_stage`；返回 `1`（对平暂存）或 `0`（隔离/跳过）。
  3. `ALLOWED_SCHEDULABLE_SKILLS` 增 `statement-import`，否则 `POST/PUT /ai/scheduled-tasks` 的 `_validate_skill` 会拒绝创建该任务，R10 无触达路径；存量家庭由 owner 经该端点创建任务。
  4. 不修改 `scheduler_worker` 轮询；家庭 `ai_enabled` 门控沿用既有逻辑。
- **Patterns to follow:** `server/apps/backend/app/routers/ai_internal.py:1452`（`execute_scheduled_task`）与 `:1505`（`_execute_asset_report`）。
- **Test scenarios:**
  - `POST /ai/scheduled-tasks` 以 `skill_id="statement-import"` 创建任务成功（allowlist 生效），随后 execute 触达分支。
  - `skill_id="statement-import"` 且偏好开启+同意 → 触发采集，返回 `triggered=1`，存在一条 pending `DraftImport`。
  - 偏好未开启/未同意 → 返回 `triggered=0`，零 `DraftImport`（`Covers AE1`）。
  - `skill_id` 非 `statement-import`/`asset-report`/`literacy-weekly-report` → `SCHEDULED_TASK_SKILL_INVALID`（既有行为不回归）。
  - 家庭 `ai_enabled=False` → `AI_NOT_ENABLED`（既有行为不回归）。
- **Verification:** `uv run pytest tests/backend/test_statement_scheduler.py -v` 全绿。

### U5. 确认与回滚集成（写交易 + 判重跳过 + 硬删回滚）

- **Goal:** 既有 `/import/confirm` 支持 `statement_transaction` 项：逐条计算指纹写入 `statement_transactions`，命中唯一约束判重跳过且不中断批次（R7）；`/import/rollback` 对交易行硬删（KTD1）。
- **Requirements:** R1, R6, R7。
- **Dependencies:** U1, U2。
- **Files:**
  - `server/apps/backend/app/routers/import_report.py`（修改：`ImportPreviewItem`/`ConfirmItem`/`ConfirmResultItem` 增可选交易字段；`confirm_import` 增交易写入；`rollback_import` 增交易硬删）
  - `server/tests/backend/test_statement_confirm.py`（新建）
- **Approach:**
  1. `ConfirmItem` 增可选 `bank`、`posting_date`、`amount`、`counterparty`、`cost_tag: list[str]`（0–3 枚，`validate_cost_tags`）、`currency`、`notes`；`ConfirmResultItem.status` 增 `"duplicate"`。
  2. `confirm_import` 中 `target_model=="statement_transaction"` 项：`bank/date/amount/counterparty` 规范化→`compute_fingerprint`；`db.begin_nested()` 保存点内 `db.add(StatementTransaction)`+`flush()`；`IntegrityError` → 回滚保存点，结果 `status="duplicate"`（R7），继续下一条；成功 → `created+=1`，id 入 `committed_record_ids`。
  3. `rollback_import`：对 `committed_record_ids` 逐个先试 Asset/Liability（既有），再试 `StatementTransaction` → `db.delete(row)`（硬删，KTD1）。
  4. 若 `amount`/`counterparty` 缺失或非法 → 该项结果 `status="error"`，不中断批次。
- **Patterns to follow:** `server/apps/backend/app/routers/import_report.py:600`（`confirm_import`）与 `:938`（`rollback_import`）。
- **Test scenarios:**
  - `Covers R7/AE3.` 同指纹已存在 → 二次确认该项 `status="duplicate"`，`created=0`，`statement_transactions` 仍只有一条。
  - 同批次内两条相同指纹 → 一条 created、一条 duplicate（不中断）。
  - 家庭 A/B 相同交易 → 各自一条（`Covers AE4/R3`）。
  - 正常确认 → `created+=1`，id 写入 `committed_record_ids`，`DraftImport.status="committed"`。
  - 回滚 → 对应 `statement_transactions` 行被删除，可重新确认同指纹（`Covers KTD1`）。
  - 混合 draft（asset + statement_transaction）回滚 → 资产软删、交易硬删，二者互不影响。
  - 非法金额/缺失对手方 → 该项 `status="error"`，批次继续。
- **Verification:** `uv run pytest tests/backend/test_statement_confirm.py -v` 全绿。

### U6. 隔离复核读端点

- **Goal:** 提供隔离复核读端点与草稿读回端点：不平整单置顶可复核；调度产生的 `pending` 草稿可读回为预览候选供确认。
- **Requirements:** R5（FR-6 隔离复核区）、R6（复用预览/确认闭环）。
- **Dependencies:** U1, U3。
- **Files:**
  - `server/apps/backend/app/routers/import_report.py`（修改：新增 `GET /import/isolation` 与 `GET /import/drafts/{draft_id}`）
  - `server/tests/backend/test_statement_isolation.py`（新建）
- **Approach:**
  1. `GET /import/isolation`（`require_adult`）返回该家庭 `StatementIsolationReview`，`status=="open"` 优先，按 `created_at` 倒序；响应仅含 `id`、`source_filename`、`file_hash`、`bank`、`statement_date`、`opening_balance`、`closing_balance`、`computed_balance`、`diagnostic`（非识别性余额差值）、`status`、`created_at`，不含原始账单行；`SnowflakeBase` 输出（`id` 序列化为 str）。
  2. `GET /import/drafts/{draft_id}`（`require_adult`，按 `family_id` 过滤）从 `DraftImport.parsed_items` 还原 `ImportPreview`（含 `statement_transaction` 字段），供调度产生的 `pending` 草稿进入既有确认闭环（R6/A3）；不存在或跨家庭 → `IMPORT_DRAFT_NOT_FOUND`。
  3. 不改 `GET /import/history` 的 `HistoryItem.status` 联合类型，避免破坏前端（前端 UI 属相邻工作区）。
- **Patterns to follow:** `server/apps/backend/app/routers/import_report.py:899`（`import_history`）。
- **Test scenarios:**
  - 不平衡单写入后，`GET /import/isolation` 返回该记录（open 置顶）。
  - 家庭隔离：A 的隔离记录不返回给 B（`Covers R3` 家庭范围）。
  - 空 → 返回 `[]`。
  - 调度产生的 pending 草稿 → `GET /import/drafts/{id}` 返回含 `statement_transaction` 候选的预览，可直接提交 `/import/confirm`（`Covers R6`）。
  - 跨家庭读取他人草稿 → `IMPORT_DRAFT_NOT_FOUND`。
- **Verification:** `uv run pytest tests/backend/test_statement_isolation.py -v` 全绿。

### U7. 同意偏好读写端点

- **Goal:** 提供 owner 级端点读写 `statement_import_preference`：查询、开启并记录同意版本、撤回；使 R9/R11 的闸门有真实可达的写入路径。
- **Requirements:** R9, R11。
- **Dependencies:** U1, U2（`CURRENT_CONSENT_VERSION`）。
- **Files:**
  - `server/apps/backend/app/routers/import_report.py`（修改：新增 `GET/PUT /import/preference`）
  - `server/tests/backend/test_statement_consent.py`（新建）
- **Approach:**
  1. `GET /import/preference`（`require_adult`）返回本家庭偏好（无记录时返回 `enabled=False`）。
  2. `PUT /import/preference`（`require_owner`）接受 `{enabled: bool, consent_version: str}`：开启时校验 `consent_version == CURRENT_CONSENT_VERSION` 并写 `enabled=True`、`consented_at=now`、`consented_by=current_user.id`、`revoked_at=None`；关闭时置 `revoked_at=now` 且 `enabled=False`。撤回不回滚已落库交易（OQ5）。
  3. 端点仅写偏好，不触发采集。
- **Patterns to follow:** `server/apps/backend/app/routers/ai_scheduled_tasks.py`（`require_owner` 用法）、`import_report.py` 既有 schema 风格。
- **Test scenarios:**
  - 开启+同意 → 偏好 `enabled=True`、`consented_at`/`consented_by` 已置；随后 `is_active` 为 True。
  - 撤回 → `revoked_at` 置位、`enabled=False`；`is_active` 为 False，采集返回 0（`Covers AE1/R9`）。
  - 旧 `consent_version` → 拒绝或 `is_active` 为 False（版本化同意生效）。
  - 非 owner 写入 → 403（权限不变式）。
- **Verification:** `uv run pytest tests/backend/test_statement_consent.py -v` 全绿。

---

## Verification Contract

在 `server/` 下运行（Alembic 用 `-c apps/backend/alembic.ini`）：

| Command | Scope | Gate |
|---------|-------|------|
| `uv run pytest tests/backend/test_statement_fingerprint.py tests/backend/test_statement_import_service.py tests/backend/test_statement_scheduler.py tests/backend/test_statement_confirm.py tests/backend/test_statement_isolation.py tests/backend/test_statement_consent.py -v` | 新增 U2–U6 测试 | 全绿 |
| `uv run pytest tests/backend/ -v` | 后端全量回归（含既有 `test_import_*.py`） | 全绿，无回归 |
| `uv run ruff check apps/backend/app/models/statement_transaction.py apps/backend/app/models/statement_import.py apps/backend/app/services/statement_fingerprint.py apps/backend/app/services/statement_import.py apps/backend/app/services/statement_fixtures.py apps/backend/app/constants/statement_tags.py apps/backend/app/routers/import_report.py apps/backend/app/routers/ai_internal.py apps/backend/app/schemas/scheduled_task.py` | 新增/修改文件 lint | 0 error |
| `uv run ruff format --check <同上>` | 格式化 | 通过 |
| `uv run alembic -c apps/backend/alembic.ini upgrade head`（空 SQLite） | 迁移 | 成功，三表存在 |
| `uv run alembic -c apps/backend/alembic.ini downgrade -1` | 迁移可逆 | 成功 |

---

## Definition of Done

- `statement_transactions` 存在且 `UNIQUE(family_id, fingerprint)` 生效；同一笔交易跨批次、跨入口导入 N 次仅一条记录（R1、R7）。
- 指纹按 KTD2 归一化计算；同金额同日期、对手方书写形式不同 → 同指纹（AE5）。
- 余额门先于 pending 暂存：仅对平账单产生 `pending` `DraftImport`，不平整单写入隔离复核且不产生 pending（FR-6、R5）。
- 未开启或未同意 → 零采集侧产物（AE1）；关闭功能后不再产生新采集（R9）。
- 采集侧仅持久化 `source_filename`+`file_hash`，无文件本体本地留存（R12、R14）；处理后销毁（R13）。
- 模型输入被裁剪为最小字段集（R8、AE6）。
- 三个成本标签逐字原文，无改写/简写/翻译（R15、AE7）。
- 确认落库遇指纹冲突 → 该项判重跳过且不中断批次（R7）；回滚 → 交易行硬删（KTD1）。
- 成本标签以 0–3 枚正交多选落库，逐字原文（R15、AE7；KTD5）。
- 同意偏好有 owner 级读写端点，采集闸门校验 `enabled`/`consented_at`/`consented_by`/`revoked_at`/`consent_version`（R9、R11、AE1）。
- 调度产物可读回：`GET /import/drafts/{draft_id}` 返回 `pending` 草稿的预览候选，可提交既有 `/import/confirm`（R6）。
- `ALLOWED_SCHEDULABLE_SKILLS` 含 `statement-import`，owner 可经既有调度任务 API 创建周期任务（R10）。
- 隔离复核记录只含非识别性余额差值，不含原始账单行（R12、R14）。
- U2–U7 测试全绿，后端全量回归无失败，lint/format/migrate 通过；无被弃实验代码残留。