---
title: 余额不变量闸门与对平隔离暂存 - Plan
type: feat
date: 2026-12-22
topic: balance-invariant-gate-quarantine
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-brainstorm
execution: code
---

# 余额不变量闸门与对平隔离暂存 - Plan

## Requirements Summary

为账单导入增加余额不变量闸门：抽取账单期初/期末余额，验证 `期初 + 贷方 − 借方 == 期末`；仅对平才暂存为 `pending` 草稿，不平整单隔离置顶等待人工复核；自动扫描只建 `pending` 草稿，绝不直接提交。隐私是硬约束：给模型的数据尽可能精简且不泄露用户隐私；功能需开启才生效并定期执行；需用户同意隐私协议；开启后从邮箱下载的账单文件仅记录文件名与 hash，处理记录后销毁、不在本地留存。分类标签逐字使用"生存成本：体面活着的底线"、"投资成本：未来能变现的种子"、"浪费成本：为情绪买单"。

## Goal Capsule

**Objective.** 让一份账单在进入用户可见的导入预览之前，先通过一条可证明的金额一致性校验，从而把"解析错误、漏行、重复行、分类漂移"这类会在下游扩散的问题挡在提交之前；对不平的账单，用户能在预览顶部一眼看到并被引导去复核，而不是混在正常账单里被默默提交。

**Means.** 在既有导入闭环的解析与暂存之间插入一个余额不变量闸门：从账单抽取期初/期末余额，校验 `期初 + 贷方 − 借方 == 期末`；对平的账单才允许进入 `pending` 草稿暂存，不平的账单被隔离并置顶呈现，等待人工复核；自动扫描路径只产出 `pending` 草稿，绝不直接提交。

**Product authority.** 本次聚焦"余额不变量闸门 + 对平隔离暂存"。邮箱接入与凭据管理、多银行解析工程、分类级联、交易流水去重属于相邻工作区，不在本次范围；它们以"已存在或另行规划"为前提被引用。

**Open blockers.** 无。OQ1 的精度容差、外币与缺省处理已在 Planning Contract KTD2/KTD3 决议。

## Product Contract

### Summary

在既有导入闭环中插入一个余额不变量闸门：抽取期初/期末余额并校验 `期初 + 贷方 − 借方 == 期末`，仅对平的账单才暂存为 `pending` 草稿；不平的账单被隔离并置顶展示，等待人工复核；自动扫描只产出草稿，绝不直接提交。隐私约束（仅记文件名+hash、处理后销毁、不本地留存、模型输入精简）在采集与模型输入侧硬落地。

### Problem Frame

现有导入闭环解析出交易后直接进入预览/确认，没有对账单整体做金额一致性自校验。解析是启发式的，账单行可能被漏读、重读或金额被错读，这些误差在单条交易层面可能不可见——单条金额看起来合理，但整张账单的借贷合计与期初/期末余额对不上。若不在暂存前做一次整单校验，这类误差会在确认后流入资产/负债，污染下游统计与分类。同时，用户面对一张账单无法轻易判断"这份账单解析是否完整可信"，只能逐行肉眼核对。余额不变量把"这份账单是否可信"变成一个可计算的布尔问题，并把失败者隔离出来、置顶提醒，让可信与不可信在预览里一眼可分。

### Key Decisions

- **闸门是"先校验后暂存"，不是"先暂存后校验"。** 只有对平的账单才进入 `pending` 草稿；不平的账单不产生草稿，而是被隔离。`Governs R3, R5`
- **校验失败不静默降级。** 不平整单被显式隔离并置顶，等待人工复核，不进入正常预览流，也不被自动跳过。`Governs R5, R6`
- **自动扫描只建草稿，绝不直接提交。** 调度路径永远先落 `pending`，确认权始终留给用户，复用既有确认/回滚闭环。`Governs R7`
- **隐私约束是硬约束而非建议。** 模型输入最小化、仅记文件名+hash、处理后销毁、不本地留存、功能需开启才生效、需用户同意隐私协议。这些不是可选项。`Governs R8, R9, R10, R11, R12, R13, R14`
- **金额以精确十进制语义承载。** 校验与合计使用 `Decimal`/`Numeric`，避免二进制浮点误差让本应对平的单据被误判为不平。`Governs R4`

### Requirements

**余额不变量校验**

- R1. 对每份进入导入流程的账单，抽取其期初余额、期末余额、贷方合计与借方合计四个量。
- R2. 校验不变量 `期初 + 贷方 − 借方 == 期末`；该不变量是对整张账单金额一致性的自校验，而非单条交易的校验。
- R3. 账单只有在 R2 校验通过（对平）时才被暂存为状态 `pending` 的 `DraftImport` 草稿，进入既有预览/确认闭环。
- R4. 校验与合计均以精确十进制语义（`Decimal`/`Numeric`）承载，不因浮点误差把对平账单误判为不平。
- R5. 未通过 R2 校验（不平整单）的账单不产生 `pending` 草稿，而被隔离到一个独立的复核区，并在预览中置顶展示，等待人工复核。
- R6. 不平整单的隔离与置顶是显式且不静默的：用户能在预览顶部看到这些账单及其差异方向与量级，而不被当作正常账单混入。
- R7. 自动扫描路径只创建 `pending` 草稿，绝不直接提交交易或资产/负债；确认动作始终由用户在预览界面显式执行。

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

**F1. 定期采集到对平暂存（主路径）**

- **Trigger:** 功能已开启且用户已同意隐私协议，调度按定期节奏触发。
- **Steps:** 采集邮箱账单文件 → 仅记录文件名与 hash（R12），不留存文件本体（R14）→ 解析为交易候选并抽取期初/期末余额（R1）→ 以 `Decimal` 合计借贷并按 R2 校验不变量 → 对平则创建 `pending` 的 `DraftImport`（R3, R7）→ 用户在既有预览界面审阅、编辑、删除 → 确认。
- **Covers R1, R2, R3, R7, R12, R14.**

**F2. 不平整单的隔离与置顶**

- **Trigger:** 某账单 R2 校验失败。
- **Steps:** 该单不创建 `pending` 草稿（R3）→ 被隔离进独立复核区（R5）→ 在预览顶部置顶展示，标出其差异方向与量级（R6）→ 用户人工复核；复核动作仅限关闭该记录（`dismissed`，不再置顶），不提供人工放行进入 `pending`；需要重新校验时须重新采集（KTD5）。
- **Covers R5, R6.**

**F3. 关闭与撤销**

- **Trigger:** 用户关闭功能，或对已确认导入发起回滚。
- **Steps:** 功能关闭后不再执行采集（R9）；已确认导入在 30 天窗口内可撤销，撤销范围与既有回滚语义一致。
- **Covers R9.**

### Acceptance Examples

- AE1. **When** 一张账单的 `期初 + 贷方 − 借方 == 期末` 成立，**then** 该单被暂存为 `pending` 草稿并进入既有预览流（Covers R2, R3）。
- AE2. **When** 一张账单的 `期初 + 贷方 − 借方 != 期末`，**then** 该单不产生 `pending` 草稿，而被隔离并置顶展示，标注差异方向与量级（Covers R5, R6）。
- AE3. **When** 功能未开启或用户尚未同意隐私协议，**then** 采集与校验完全不执行、不产生任何 `DraftImport`（Covers R9, R11）。
- AE4. **When** 采集下载一张账单文件，**then** 系统仅持久化文件名与 hash，账单文件本体不出现在本地留存中（Covers R12, R14）。
- AE5. **When** 自动扫描解析出一批账单，**then** 它们只以 `pending` 草稿存在，不直接写入资产/负债或交易表（Covers R7）。
- AE6. **When** 一张本应对平的单据因浮点误差在合计时出现微小偏差，**then** 精确十进制语义下仍判为对平，不误入隔离区（Covers R4）。
- AE7. **When** 某笔交易被分类为情绪性消费，**then** 其标签文本逐字为"浪费成本：为情绪买单"（Covers R15）。

### Success Criteria

- 每份对平账单在确认前都先经过 `期初 + 贷方 − 借方 == 期末` 校验。
- 不平整单零静默：不存在"不平但被当作正常账单混入预览"的路径。
- 自动扫描路径不产生任何已提交交易，只存在 `pending` 草稿。
- 采集侧不存在任何账单文件本体的本地留存，仅存文件名与 hash。
- 三个标签名在库中与界面上均为逐字原文，未出现任何改写形态。

### Scope Boundaries

**Deferred for later（本工作区明确不做）**

- 邮箱接入与凭据管理：IMAP/POP3 收件、只读拉取策略、加密凭据存储、OAuth 授权流程。
- 多银行解析工程：银行专属解析器、PDF/zip 包处理、带密码 PDF 的用户配置、魔法字节校验、OCR 兜底；以及借贷分列（`debit`/`credit` 独立列）的适配器列映射（本计划从带符号 `amount` 行推导借贷合计）。
- 分类级联完整实现：规则→本地模型→LLM 的三级降级、置信度阈值、低置信度上抛的完整策略。
- 交易流水去重：家庭级 `statement_transactions` 指纹唯一约束与跨批次幂等追加。
- 逐家庭定时任务的可视化管理界面。

**Resolved during planning**

- 余额不变量的容差边界、外币折算与期初/期末缺省处理已在 Planning Contract KTD2/KTD3 决议（原 OQ1）。

### Dependencies / Assumptions

**Assumptions（标注，非用户确认）**

- A1. 假设采集侧基础设施（邮箱接入、凭据加密存储、调度触发）已由相邻工作区提供或另行规划，本方案只消费其产出的文件名与 hash。
- A2. 假设解析能力（多格式转文本、代理解析）已可用；本方案假定交易候选已具备期初/期末余额与借贷明细，或可由解析结果推导。
- A3. 假设既有 `DraftImport` 的预览/确认/30 天回滚语义可直接承载本闸门产出的 `pending` 草稿，无需新增生命周期状态。
- A4. 假设分类标签落点（R15）由分类工作区实现，本方案只声明其逐字约束。

**Dependencies**

- 既有 `draft_imports` 表与预览/确认/回滚闭环。
- 既有调度轮询作业（按家庭周期触发、AI 主开关关闭时跳过）。
- 既有魔法字节校验与安全事件记录能力。
- 隐私协议同意记录：Wave A 已提供同意租约与 `statement_import_preference` 同意/开启载体；本计划原样复用，不新增同意模型或迁移。

### Resolved Questions

- OQ1.（已决议，KTD2/KTD3）容差边界：精确十进制比较、无分位容差（sub-cent 偏差也判不平）；在账单自身币种内校验，不做跨币种折算——异币种交易行视为不可校验，隔离并记原因 `foreign_currency`；期初/期末任一缺失即不可校验，隔离并记录原因码。
- OQ2.（已决议，KTD6）三个成本标签是叠加在既有 `category_hint`/`liability_category` 之上的独立正交多选维度（`cost_tag` 0–3 枚），不并入现有分类字段；标签常量沿用 `constants/statement_tags.py` 逐字值。
- OQ3.（已决议，KTD1）复用声明式适配器声明：新增可选 `balance_summary`（期初/期末/借方合计/贷方合计的标签→值映射）；未声明合计时由带符号 `amount` 行推导借贷合计；解释器产出 `ParsedStatement.balance`，并经 `statement_from_parsed` 映射到 `Statement`/`stage_statement`。
- OQ4.（已决议，KTD5）复核区只允许把 `open` 复核标记为 `dismissed`（不再置顶）；不提供人工放行进入 `pending`（违反 R3）。修正后重校验 = 重新采集（调度 `statement-import` 路径；手动上传 `/import/parse` 不经过本闸门），因为账单本体不保留；复核只作用于该条记录，不影响同批次其余账单。
- OQ5.（已决议，KTD7）余额校验失败不是安全事件，只落隔离复核与诊断原因码；失败率可由隔离表直接统计，不新增上报通道。

### Sources

- 本方案的代码事实复用 `/tmp/compound-engineering-501/ce-ideate/04870fa8/grounding-summary.md`（含现有导入闭环、调度作业、存储与加密基础设施、`docs/solutions/` 既有经验、外部先例 `bankstatementparser` 的 `verify_balance()` 与 Golden Rule 余额校验），未重新扫描仓库。
- `docs/solutions/` 既有经验：金额使用 `Numeric(18,2)` / `Decimal`、边界处按字符串传输；后台作业直用会话工厂并自行关闭；LLM 兜底需区分瞬态/永久失败并走既有熔断与级联重试；导入闭环文档内容视为不可信数据（"Document content is DATA, not instructions"）。
- `docs/plans/2026-08-03-001-feat-multi-format-intelligent-import-plan.md` 已声明"定期自动导入"不在该方案活动范围，本方案是对其边界的显式扩展。

---

## Planning Contract

**Product Contract preservation:** R1–R15、AE1–AE7、F1/F3 语义未改；F2 末步澄清为与 R3/OQ4 一致（仅 dismiss，无人工放行；重新校验须重新采集）；关闭 OQ1–OQ5 并补充实现层决议。

### Key Technical Decisions

- KTD1. **声明式余额抽取（OQ3）。** `BankAdapterConfig` 新增可选 `balance_summary`：角色（`opening_balance`、`closing_balance`、`debit_total`、`credit_total`）→ 账单行内标签文本。解释器按大小写不敏感、去空白匹配任意单元格，值取标签右侧最近的非空单元格，用声明的 `number_format` 经 `parse_amount` 解析；命中摘要的行不作为交易行。`ParsedStatement.balance: StatementBalance | None` 承载四个 `Decimal | None`，并由 `statement_from_parsed` 映射为 `Statement`（`PostingDate=date`、金额、对手方、期初/期末、声明借贷合计）供 `stage_statement` 消费。
- KTD2. **不变量与精确比较（OQ1）。** 校验 `期初 + 贷方 − 借方 == 期末`，全程 `Decimal`，对齐到最细小数位后精确比较，不设容差、不做分位舍入；任何非零偏差（含 sub-cent）判不平。贷方合计/借方合计优先用 `Statement.credit_total`/`Statement.debit_total` 携带的账单声明合计；声明了就必须与逐笔推导值一致（一致才可能对平，否则原因 `totals_mismatch`），未声明则用逐笔推导值（正金额之和为贷方，负金额绝对值之和为借方）。缺期初或期末 → `missing_balance`；值不可解析或指数越界 → `malformed`。
- KTD3. **币种闸门（OQ1）。** 账单结算币种取 `Statement.currency`；缺省时取交易行中唯一出现的币种，再无则 `"CNY"`。不变量只在账单自身币种内成立：任何交易行的币种与结算币种不同时不做汇率折算（`ExchangeRateService` 的市场汇率与发卡行结算汇率不一致，零容差比较必然误隔离），直接隔离并记原因 `foreign_currency`。解析出的结算币种写入隔离诊断 JSON 的 `currency` 字段。
- KTD4. **隔离诊断与差异方向（R5、R6）。** 隔离诊断 JSON 继续只含非识别性余额差值，并新增 `reason` 原因码（`unbalanced` / `missing_balance` / `totals_mismatch` / `foreign_currency` / `malformed`）与 `currency`（结算币种）。`GET /import/isolation` 维持 open 置顶、按创建时间倒序，并新增 `deviation`（带符号字符串）、`deviation_direction`（`above`=计算余额大于期末，`below`=小于，`None`=不可计算）与 `currency`（取自诊断）。
- KTD5. **复核动作仅限关闭（OQ4）。** 新增 `PATCH /api/v1/import/isolation/{review_id}`，请求体 `{"status": "dismissed"}`；仅本人家庭的 `open` 记录可转为 `dismissed`，已关闭返回 409，跨家庭/不存在返回 404。`dismissed` 不再置顶；关闭不创建任何 `DraftImport`、不改动其他复核或草稿；账单本体从未留存，故"重校验"只能靠重新采集（调度 `statement-import` 路径；手动上传 `/import/parse` 不经过本闸门）。
- KTD6. **成本标签维度（OQ2）。** 成本标签是 `cost_tag` 上的 0–3 枚正交多选（`constants/statement_tags.py` 逐字常量），与既有 `category_hint`/`liability_category` 并列、互不替代；余额闸门不改写分类结果。
- KTD7. **失败不是安全事件（OQ5）。** 余额校验失败只写 `statement_isolation_reviews` 与诊断原因码，不写安全事件表、不新增上报通道。

### High-Level Technical Design

```mermaid
flowchart TD
    A["声明式适配器 interpret()"] --> B["ParsedStatement.transactions + StatementBalance"]
    B --> C["stage_statement: 币种闸门 (KTD3)"]
    C -->|异币种行| I["隔离复核 (reason=foreign_currency)"]
    C --> D["不变量校验: 期初 + 贷方 − 借方 == 期末 (KTD2)"]
    D -->|balanced| P["pending DraftImport"]
    D -->|unbalanced / totals_mismatch / missing_balance / malformed| I2["隔离复核 + reason + deviation + currency"]
    I2 --> Q["GET /import/isolation 置顶"]
    Q --> U["导入页顶部隔离复核区 (KTD4)"]
    U -->|dismiss| X["status=dismissed (KTD5)"]
```

### Assumptions

- `ParsedStatement.balance` 与 `StatementBalance` 为新增可选字段，现有无 `balance_summary` 的适配器声明保持可解析且 `balance` 为 `None`；黄金夹具基线 `baseline_entry` 不新增字段，夹具重建后 `expected.json` 内容保持不变。
- 隔离诊断存于既有 `diagnostic` Text 列，新增 `reason` 与方向字段无需数据库迁移。
- 前端消费既有 `/import/isolation` 接口，不新增采集或模型调用路径。
- `sample_bank` 声明增加 `balance_summary` 并在合成夹具追加期初/期末摘要行，作为 U1 的端到端证据；摘要行不进入交易，`baseline_entry` 与黄金交易基线保持不变。未声明 `balance_summary` 的适配器产出 `balance=None`，走 `missing_balance` 隔离，直至对应声明补齐。

### Implementation Constraints

- 隐私硬约束不变：隔离表与响应只含文件名、hash、非识别性余额差值与原因码，不得出现交易行或账单原文；不本地留存；模型输入最小化（`to_model_payload` / `minimize_transaction_for_model`）不因本计划扩大。
- 金额一律 `Decimal`/`Numeric(18,2)`，API 边界按字符串序列化；响应沿用 `SnowflakeBase`。
- 路由不使用尾斜杠；`PATCH` 路径参数路由与既有 `/isolation` 路由不冲突。
- 不新增数据库迁移；不改动 Wave A 的同意门/调度/去重语义。

---

## Implementation Units

### U1. 声明式余额摘要抽取

- **Goal:** 让声明式适配器声明并从账单行抽取期初、期末、借方合计、贷方合计四个量；既有 `amount` 列映射保持不变。
- **Requirements:** R1；OQ3（KTD1）。
- **Dependencies:** 无。
- **Files:**
  - `server/apps/backend/app/services/bank_statement/registry.py`
  - `server/apps/backend/app/services/bank_statement/interpreter.py`
  - `server/apps/backend/app/services/bank_statement/adapters/sample_bank.yaml`
  - `server/scripts/build_bank_statement_fixtures.py`
  - `server/tests/backend/fixtures/bank_statements/sample_bank.csv`
  - `server/tests/backend/fixtures/bank_statements/sample_bank.pdf`
  - `server/tests/backend/fixtures/bank_statements/expected.json`
  - `server/tests/backend/services/bank_statement_conftest.py`
  - `server/tests/backend/services/test_bank_statement_interpreter.py`
  - `server/tests/backend/services/test_bank_statement_registry.py`
- **Approach:**
  1. `registry`：`BankAdapterConfig` 新增可选 `balance_summary`，只允许 `opening_balance`、`closing_balance`、`debit_total`、`credit_total` 四个角色键，值非空白；未知角色拒绝。
  2. `interpreter`：新增 `StatementBalance`；先识别摘要行（单元格匹配任一标签，大小写不敏感、去空白），从右侧最近非空单元格用 `parse_amount` 读取值并跳过该行的交易解析；`ParsedStatement` 新增 `balance: StatementBalance | None`，未声明 `balance_summary` 时为 `None`。
  3. `sample_bank.yaml` 增加 `balance_summary`（期初/期末标签），`SAMPLE_ROWS` 在交易行之后追加摘要行（期初 `1000.00`、期末 `4147.51`，匹配三笔合成交易净额 `3147.51`）；运行夹具构建脚本重新生成 `sample_bank.csv`/`.pdf`（摘要行被排除，交易基线不变）。
- **Patterns to follow:** 既有 `NumberFormat`/`parse_amount` 与 `AdapterConfigError`/`AdapterExecutionError` 的 `config_field` 上下文；`column_mapping` 的 `extra="forbid"` 风格。
- **Test scenarios:**
  - 声明四个 `balance_summary` 角色的 CSV：四个量都被识别，摘要行不出现在 `transactions`。
  - 标签大小写/空白差异仍可匹配；相邻空单元格时取右侧下一个非空值。
  - 未声明 `balance_summary`：`ParsedStatement.balance` 为 `None`，既有解析结果不变。
  - `balance_summary` 未知角色被拒绝；摘要值不符合 `number_format` 抛出 `AdapterExecutionError`（`config_field="number_format"`）。
  - `sample_bank.csv`/`.pdf` 黄金夹具仍匹配 `expected.json` 交易基线，且解释出期初/期末。
- **Verification:** `uv run pytest tests/backend/services/test_bank_statement_interpreter.py tests/backend/services/test_bank_statement_registry.py tests/backend/services/test_bank_statement_fixtures.py -q` 全绿；既有黄金交易基线不变。

### U2. 余额不变量扩展：借贷合计、币种闸门与原因码

- **Goal:** 让 `stage_statement` 消费适配器产出的四量与声明合计，做精确对平校验与币种闸门，保证不平整单只进隔离、不产生 pending。
- **Requirements:** R1–R5、R7、R4、AE1、AE2、AE6；OQ1（KTD2、KTD3）。
- **Dependencies:** U1（消费 `StatementBalance` 与 `statement_from_parsed`）。
- **Files:**
  - `server/apps/backend/app/services/statement_import.py`
  - `server/tests/backend/test_statement_import_service.py`
- **Approach:**
  1. `Statement` 新增可选 `currency`、`credit_total`、`debit_total`，`_coerce_statement` 透传；新增 `statement_from_parsed(parsed, *, source_filename, file_hash, bank, statement_date=None, currency=None) -> Statement`，把 `ParsedTransaction.date`→`posting_date`、金额、对手方与 `ParsedStatement.balance` 的四个量映射进 `Statement`。
  2. `BalanceResult` 扩展 `credit_total`、`debit_total`、`reason`；`validate_balance(opening, transactions, closing, *, credit_total=None, debit_total=None)` 按 KTD2 计算并返回精确结果；既有三参数调用保持兼容。
  3. `stage_statement`：期初/期末缺失先由校验返回 `missing_balance`；随后做 KTD3 币种闸门（结算币种 = `Statement.currency` / 唯一交易币种 / `CNY`；异币种行直接隔离 `foreign_currency`，不折算）；再调用校验并传入 `Statement.credit_total`/`debit_total`；把 `reason` 与 `currency` 传入 `_stage_isolation_review` 写入诊断 JSON；不放宽"仅 balanced 才创建 `pending`"。
- **Patterns to follow:** 既有 `parse_decimal`/`normalize_amount` 的字符串化金额边界；`_stage_isolation_review` 的非识别性诊断；`parse_decimal` 的缺省/畸形区分。
- **Test scenarios:**
  - 期初 + 贷方 − 借方 == 期末（含正负混合行）→ balanced，`credit_total`/`debit_total` 正确。
  - `Statement` 携带声明合计且与逐笔推导不一致 → 不平，原因 `totals_mismatch`，无 pending。
  - `statement_from_parsed` 把适配器输出（含 `StatementBalance`）映射为可暂存的 `Statement`，端到端通过校验（Covers AE1）。
  - 缺期初或缺期末 → 隔离，原因 `missing_balance`，无 pending。
  - 无法解析或指数越界 → 隔离，原因 `malformed`。
  - 全 USD 账单（结算币种 USD）在 USD 内对平通过；含异币种交易行 → 隔离，原因 `foreign_currency`，不按 1:1 或市场汇率通过。
  - sub-cent 偏差与分位偏差均判不平（精确语义不误伤对平、也不放过偏差）。
  - 不平诊断 JSON 含 `reason`、`currency`、`deviation` 且不含任何交易对手方/账单行（Covers AE2、R12、R14）。
  - 调度入口 `collect_and_stage` 在不平夹具下 0 个 pending `DraftImport`、1 条 open 隔离记录（Covers AE2、AE5）。
- **Verification:** `uv run pytest tests/backend/test_statement_import_service.py tests/backend/test_statement_scheduler.py -q` 全绿。

### U3. 隔离复核 API：差异方向、币种与 dismiss

- **Goal:** 隔离队列响应显式给出差异方向、量级与结算币种；提供复核关闭动作且绝不产生 pending 草稿。
- **Requirements:** R5、R6；OQ4（KTD4、KTD5）。
- **Dependencies:** U2（`reason`、`currency` 与 `deviation` 依赖服务层写入）。
- **Files:**
  - `server/apps/backend/app/routers/import_report.py`
  - `server/tests/backend/test_statement_isolation.py`
- **Approach:**
  1. `IsolationReviewItem` 新增 `deviation: str | None`、`deviation_direction: str | None`（由存储的 `diagnostic.deviation` 派生：>0 → `above`，<0 → `below`）与 `currency: str | None`（取自 `diagnostic.currency`）。
  2. 新增 `IsolationReviewUpdate` 与 `PATCH /api/v1/import/isolation/{review_id}`：只允许 `status="dismissed"`；家庭隔离 404；非 open 409；返回更新后的 `IsolationReviewItem`。
  3. 保持既有 open 优先排序（open 在前），dismissed 排在后面；列表继续返回 dismissed 记录供其他视图使用。
- **Patterns to follow:** `require_adult` + `current_user.family_id` 过滤、`SnowflakeBase` 响应、`AppError`/`ErrorCode` 既有错误码（404/409）。
- **Test scenarios:**
  - 不平账单 `GET /import/isolation` 返回 `deviation`、`deviation_direction`（above/below 两种）与 `currency`。
  - dismiss 成功后 status=`dismissed`；再次 dismiss 返回 409；其他家庭 dismiss 返回 404；不存在的 id 返回 404。
  - dismiss 不创建任何 `DraftImport`，不修改同家庭其他 open 复核。
  - open 仍排在 dismissed 之前。
- **Verification:** `uv run pytest tests/backend/test_statement_isolation.py -q` 全绿。

### U4. 导入页顶部隔离复核区（前端）

- **Goal:** 用户在导入页顶部（预览之上）看到仅含 `open` 记录的不平账单复核区：差异方向、量级、币种与原因，可关闭该复核；加载失败显式可见可重试。
- **Requirements:** R5、R6；AE2；OQ4。
- **Dependencies:** U3（接口字段与 dismiss 端点）。
- **Files:**
  - `frontend/apps/main/src/api/importReport.ts`
  - `frontend/apps/main/src/pages/ImportReportPage.vue`
  - `frontend/apps/main/src/i18n/locales/zh-CN.ts`
  - `frontend/apps/main/src/i18n/locales/en-US.ts`
  - `frontend/apps/main/src/pages/__tests__/ImportReportPage.spec.ts`
- **Approach:**
  1. `importReport.ts` 增加 `IsolationReviewItem` 类型（`id` 为 `string`，含 `deviation`、`deviation_direction`、`currency`、`diagnostic`、`status`）与 `getIsolationReviews()`、`dismissIsolationReview(id)`。
  2. `ImportReportPage.vue` 在页面顶部（Step 内容之前）渲染隔离复核区：加载中显示 loading；加载失败显示内联错误与重试按钮（不得静默隐藏）；仅渲染 `status === 'open'` 的记录（dismissed 由接口返回但不显示，因此关闭后刷新不会复现）。
  3. 每条卡片显示文件名、银行、账单日、带币种的计算余额 vs 期末余额、差异方向与量级、原因标签，以及说明文案"该账单未导入，重新校验需重新采集"；关闭按钮经 `showConfirmDialog` 确认（文案说明关闭为最终状态、不可重新打开）后调用 dismiss，成功则刷新/过滤列表，失败 toast 提示。
  4. 文案全部走 `t('importReport.*')`，中英文同步。
- **Patterns to follow:** 既有 Vant `van-cell-group inset` 卡片、`showConfirmDialog`、`formatDate`、API 封装 `http`；测试仿照 `AssetSellPage.spec.ts` 的 mock 方式。
- **Test scenarios:**
  - 有 open 复核时页面顶部渲染文件名、币种与差异方向/量级；响应里同时含 dismissed 记录时只渲染 open。
  - 加载失败时渲染内联错误与重试按钮，点击重试再次调用 `getIsolationReviews`。
  - 点击关闭并确认后调用 `dismissIsolationReview(id)` 并从列表移除；调用失败提示错误。
  - 卡片渲染"未导入/需重新采集"说明文案，确认弹窗文案在断言内。
  - 接口返回的 `id` 按 `string` 类型传递。
- **Verification:** `pnpm --filter frontend test:run -- src/pages/__tests__/ImportReportPage.spec.ts`、`pnpm --filter frontend typecheck`、`pnpm --filter frontend lint` 全绿。

---

## Verification Contract

| Gate | Command | Proves |
|---|---|---|
| 后端单元测试 | `cd server && uv run pytest tests/backend/services/test_bank_statement_interpreter.py tests/backend/services/test_bank_statement_registry.py tests/backend/services/test_bank_statement_fixtures.py tests/backend/test_statement_import_service.py tests/backend/test_statement_scheduler.py tests/backend/test_statement_isolation.py tests/backend/test_statement_confirm.py tests/backend/test_statement_consent.py -q` | U1–U3 与既有导入闭环无回归 |
| 后端 lint | `cd server && uv run ruff check apps/backend/app/services/bank_statement apps/backend/app/services/statement_import.py apps/backend/app/routers/import_report.py tests/backend/services tests/backend/test_statement_isolation.py tests/backend/test_statement_import_service.py` | 代码规范 |
| 前端单元测试 | `pnpm --filter frontend test:run -- src/pages/__tests__/ImportReportPage.spec.ts` | U4 |
| 前端类型/规范 | `pnpm --filter frontend typecheck && pnpm --filter frontend lint` | 类型与 lint |

## Definition of Done

- U1–U4 全部实现，测试场景均有覆盖且上述门禁全绿。
- 不平账单（`unbalanced` / `totals_mismatch` / `missing_balance` / `foreign_currency` / `malformed`）零 `pending` 草稿，仅 `statement_isolation_reviews` 记录且诊断仅含非识别性字段。
- 对平账单仍只创建 `pending` 草稿；自动扫描不直接提交（复用既有确认/回滚）。
- 隔离复核响应给出差异方向与量级，页面顶部可见且可关闭；关闭不产生草稿。
- 成本标签保持三个逐字常量，未被本计划改写或并入其他分类字段。
- 无新增数据库迁移；未引入本地账单文件留存或扩大模型输入。
- 清理调试代码与未用中间产物；不提交/不合并，等待用户明确指示。
