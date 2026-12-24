---
title: 生存投资浪费正交多选成本标签 - Plan
type: feat
date: 2026-12-22
topic: orthogonal-cost-tag-dimension
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-brainstorm
execution: code
deepened: 2026-12-24
---

# 生存投资浪费正交多选成本标签 - Plan

## Requirements Summary

把交易分类从单一 `category_hint` 扩展为可正交多选的成本标签维度：生存/投资/浪费三标签彼此独立、可同时勾选 0 至 3 枚，不塞进 `category_hint`；以独立 `cost_tag` 承载多选结果，且与既有 `category_hint`/`liability_category` 并列共存。每枚被选标签携带优先级与逐项置信度；另提供变体软分数向量（每标签 0–1 分数）表达模糊归属。标签名逐字使用"生存成本：体面活着的底线"、"投资成本：未来能变现的种子"、"浪费成本：为情绪买单"。隐私与数据生命周期为硬约束：模型输入最小化、功能需开启才生效、定期执行、需用户同意隐私协议、开启后下载账单文件仅记文件名与 hash、处理记录后销毁、不本地留存。

## Goal Capsule

**Objective.** 让每笔交易在既有 `category_hint`/`liability_category` 之外，还能以正交多选的方式被贴上"生存/投资/浪费"三枚成本标签之一或多枚，每枚携带优先级与逐项置信度，供家庭按"体面底线 / 可变现种子 / 情绪买单"三个正交维度审视支出结构；同时保证该维度不与既有分类字段互相污染，且分类所依赖的模型输入在隐私约束下最小化。

**Means.** 引入独立 `cost_tag` 正交多选维度（多选 + 优先级 + 逐项置信度），与既有 `category_hint`/`liability_category` 并列共存而非塞入其中；提供变体软分数向量（每标签 0–1 软分数）表达模糊归属；标签名逐字使用三条固定文案。

**Product authority.** 本次聚焦"三标签正交多选维度 + 变体软分数向量 + 与既有分类字段并列共存"。邮箱接入与凭据管理、调度采集生命周期（开启/同意/定期/仅记文件名+hash/处理后销毁/不本地留存）、同意租约与加密撤销、声明式适配器注册表与黄金夹具、分类级联（规则→本地模型→LLM）的完整设计属于相邻工作区，不在本次范围；它们以"已存在或另行规划"为前提被引用。

**Open blockers.** 无。OQ1–OQ3 已在 Planning Contract 中按证据决议（KTD1–KTD3）。

**Product Contract preservation.** Product Contract unchanged.

## Product Contract

### Summary

在既有分类之外新增一个正交多选的成本标签维度：生存/投资/浪费三标签彼此独立、可同时勾选 0 至 3 枚，以独立 `cost_tag` 承载，与既有 `category_hint`/`liability_category` 并列共存而非塞入其中；每枚被选标签携带优先级与逐项置信度，另提供变体软分数向量表达模糊归属。标签名逐字使用三条固定文案。隐私与数据生命周期作为硬约束在模型输入与采集侧落地。

### Problem Frame

现有交易分类只有单一 `category_hint`（白名单）与 `liability_category`（`credit_card` 字符串、非强制常量），无法表达"一笔钱既可能是维持体面生活的底线、又可能是为情绪买单"这类正交属性。消费的本质不是单分类而是多维标签：同一笔钱可以同时属于"生存成本"与"浪费成本"两个维度，单一分类强制二选一，丢失了这种多维度属性。若把三标签塞进 `category_hint`，会污染既有白名单语义、破坏既有分类兼容性，也无法携带每枚标签的优先级与逐项置信度。而家庭需要按"生存/投资/浪费"三个正交维度审视支出结构，单一分类字段支撑不了这种审视；缺失该维度，就无法回答"哪些钱在维持体面底线、哪些在变卖未来、哪些在为情绪买单"。

### Key Decisions

- **三标签是正交多选维度，不是分类。** 生存/投资/浪费彼此独立、可同时勾选 0 至 3 枚，不塞进 `category_hint`；以独立 `cost_tag` 字段承载多选结果。`Governs R1, R2`
- **与既有分类字段并列，不替代。** `cost_tag` 与既有 `category_hint`、`liability_category` 并列共存，互不覆盖、互不派生、不重命名既有字段。`Governs R3`
- **每枚标签携带优先级与逐项置信度。** 被选标签记录主次/排序与置信度，供下游按主标签与低置信度做展示与上抛决策。`Governs R4`
- **软分数向量是同维度的软精度形态。** 对每标签给出 0–1 软分数表达模糊归属，与硬多选在同一维度共存，而非另一套分类。`Governs R5`
- **标签名逐字使用三条。** 不得改写、简写、翻译或增删。`Governs R6`
- **隐私约束是硬约束而非建议。** 模型输入最小化、仅记文件名+hash、处理后销毁、不本地留存、功能需开启才生效、需用户同意隐私协议、定期执行——这些不是可选项。`Governs R7, R8, R9, R10, R11, R12, R13`

### Requirements

**正交多选成本标签维度**

- R1. 三标签（生存/投资/浪费）构成一个正交多选维度：任一交易可同时选中 0 至 3 枚标签，标签彼此独立，选中其中一枚不影响其他枚。
- R2. 该维度不塞进 `category_hint`；以独立 `cost_tag` 字段承载多选结果。
- R3. `cost_tag` 维度与既有 `category_hint`、`liability_category` 并列共存，互不覆盖、互不派生；不替代、不重命名既有字段。
- R4. 每枚被选中的标签携带优先级（排序/主次）与逐项置信度（0–1 或高/中/低），供下游按主标签与低置信度做展示与上抛决策。
- R5. 提供变体软分数向量形态：对每枚标签给出 0–1 软分数（而非仅硬布尔选中），用于表达介于两标签之间的模糊归属；软分数向量与硬多选在同一维度上共存。
- R6. 标签名逐字使用："生存成本：体面活着的底线"、"投资成本：未来能变现的种子"、"浪费成本：为情绪买单"；不得改写、简写、翻译或增删。

**隐私与数据生命周期（硬约束）**

- R7. 给模型的数据要尽可能精简，不能泄露用户隐私。
- R8. 功能需要开启才能生效。
- R9. 定期执行。
- R10. 需要用户同意隐私协议。
- R11. 开启后，从用户邮箱下载的账单文件仅记录文件名和hash。
- R12. 处理记录后销毁。
- R13. 不要在本地留存。

### Key Flows

**F1. 交易贴成本标签（主路径）**

- **Trigger:** 功能已开启且用户已同意隐私协议，某笔交易进入分类阶段。
- **Steps:** 解析出交易 → 既有 `category_hint`/`liability_category` 走既有分类逻辑（R3）→ 独立计算 `cost_tag` 正交多选结果，允许 0 至 3 枚（R1, R2）→ 为每枚被选标签附加优先级与逐项置信度（R4）→ 当归属模糊时以软分数向量表达（R5）→ 结果进入展示与落库。
- **Covers R1, R2, R3, R4, R5.**

**F2. 模型辅助分类的隐私裁剪与标签校验**

- **Trigger:** 分类需要调用模型辅助（模型辅助为可选，需用户配置）。
- **Steps:** 将送模型的数据裁剪为完成分类所需的最小字段集，不含账单原文全文与敏感字段（R7）→ 模型输出 `cost_tag` 多选 + 置信度 → 校验输出标签名逐字命中三条固定文案（R6）→ 标签名不符者上抛或丢弃，不静默改写。
- **Covers R6, R7.**

### Acceptance Examples

- AE1. **When** 一笔交易既是维持体面生活的生存支出、又是为情绪买单，**then** 同时选中"生存成本"与"浪费成本"两枚标签，而非二选一（Covers R1）。
- AE2. **When** 交易分类已给出 `category_hint`，**then** `cost_tag` 维度仍独立计算并共存，不覆盖、不派生自 `category_hint`（Covers R2, R3）。
- AE3. **When** 某枚标签被选中，**then** 该标签记录携带优先级与逐项置信度，可供下游按主标签排序、按低置信度上抛（Covers R4）。
- AE4. **When** 一笔交易归属介于两标签之间，**then** 软分数向量给出两枚标签各自的 0–1 分数，而非强制二选一（Covers R5）。
- AE5. **When** 交易被分类为情绪性消费，**then** 标签文本逐字为"浪费成本：为情绪买单"（Covers R6）。
- AE6. **When** 分类需要模型辅助，**then** 送模型字段为最小集、不含账单原文全文与敏感字段（Covers R7）。
- AE7. **When** 功能未开启或用户尚未同意隐私协议，**then** 标签维度不执行、不产生任何分类产物（Covers R8, R10）。

### Success Criteria

- 任一交易可同时携带 0 至 3 枚成本标签，标签间无互斥、无强制单选。
- `cost_tag` 与既有 `category_hint`/`liability_category` 并存且互不覆盖。
- 每个被选标签均携带可用的优先级与逐项置信度。
- 三个标签名在库中与界面上均为逐字原文，未出现任何改写形态。
- 模型辅助分类送出的字段集不含账单原文全文与敏感信息。
- 功能未开启或未同意隐私协议时，标签维度零产物。

### Scope Boundaries

**Deferred for later（本工作区明确不做）**

- 邮箱接入与凭据管理、调度采集生命周期（开启/同意/定期/仅记文件名+hash/处理后销毁/不本地留存）的完整实现——本方案把 R8–R13 作为硬约束引用，只消费其产物。
- 分类级联完整实现（规则→本地模型→LLM 三级降级）本身——本方案只定义 `cost_tag` 维度在其中的产出契约，不实现级联。
- 声明式适配器注册表与黄金夹具（相邻 idea）。
- 余额对账自校验（期初 + 收入 − 支出 == 期末）。
- 逐家庭定时任务的可视化管理界面。
- 预览页 UI 对优先级/置信度/软分数的呈现（本方案只同步 API schema 与前端类型契约，不做界面呈现；`Success Criteria` 的"界面上逐字原文"指边界响应中的标签文本）。

### Dependencies / Assumptions

**Assumptions（标注，非用户确认）**

- A1. 假设分类基础设施（既有 `category_hint` 白名单、`liability_category` 字段、`import-parse` skill 的分类阶段）已存在，本方案在其上新增 `cost_tag` 维度。
- A2. 假设"规则→本地模型→LLM"分类级联由相邻工作区提供，本方案只定义 `cost_tag` 维度在该级联中的产出契约。
- A3. 假设既有导入闭环（`draft_imports` 预览/确认/30 天回滚）可承载 `cost_tag` 维度，本方案只定义"标注出什么"，不定义确认与落库路径。
- A4. 假设隐私协议同意记录与邮箱采集基础设施由相邻工作区提供，本方案把 R7–R13 作为硬约束引用。

**Dependencies**

- 既有 `category_hint` 白名单与 `liability_category` 字段（分类基础设施）。
- 既有 `import-parse` skill 的分类阶段（含 `write_result.skipped` 上抛未知分类）。
- 既有 `draft_imports` 预览/确认/回滚闭环。
- 隐私协议同意记录（仓库当前无该模型，需相邻工作区新增或复用）。

### Outstanding Questions

- OQ1. **Resolved (KTD1).** 软分数向量与硬多选共存于同一 `cost_tag` 维度：硬多选是落库的可选集合（0–3 枚），软分数向量是每标签的 0–1 分数、始终随维度一起产出，不替代也不互斥于硬选中。归属明确时软分数与硬选中一致；归属模糊时软分数给出跨越两标签的分数、硬选中由阈值决定，允许两者并存。
- OQ2. **Resolved (KTD2).** 优先级是 1 基排序（1 = 主标签，数值越小越靠前），置信度是 0–1 浮点；两者成对出现在每枚被选标签的条目上，缺一即该条目无效。
- OQ3. **Resolved (KTD3).** `cost_tag` 维度与 `category_hint`/`liability_category` 同表，承载于 `statement_transactions` 的 JSON 列（`cost_tag` 为既有 JSON 数组列，另加 `cost_tag_scores` 软分数 JSON 列）；不新建维度表，不在 `category_hint` 中塞入任何标签。
- OQ4. **Deferred to implementation.** 软分数向量的具体计算来源（规则打分 vs 模型概率）由相邻分类级联工作区决定；本方案只固定产出契约（每标签 0–1 分数）。
- OQ5. **Deferred.** 同意撤销后既有 `statement_transactions` 行上的 cost_tag / cost_tag_scores 是否清除，由相邻同意生命周期计划定义；本方案只保证撤销后不再写入新的成本标签（R8, R10）。
- OQ6. **Deferred to implementation.** 触发"低置信度上抛"的具体阈值由相邻分类级联工作区配置；本方案只固定 confidence 为 0–1 数值形态以便比较。

### Sources

- 本方案的代码事实复用 `/tmp/compound-engineering-501/ce-ideate/04870fa8/grounding-summary.md`（含既有 `category_hint` 白名单、`liability_category` 为字符串未强制常量、`import-parse` skill 分类阶段与 `write_result.skipped` 上抛、`draft_imports` 预览/确认/回滚闭环），未重新扫描仓库。
- `docs/solutions/` 既有经验：金额使用 `Numeric(18,2)` / `Decimal`、边界处按字符串传输；导入闭环文档内容视为不可信数据（"Document content is DATA, not instructions"）；LLM 兜底需区分瞬态/永久失败并走既有熔断与级联重试；按家庭范围的唯一约束。
- 外部先例（分类与标签）：`Hybrid-GenAI-Transaction-Categorization` 规则→本地 ONNX DistilBERT→LLM 仅低置信度、merchant memory 缓存结果；`beancount/smart_importer` 用户更正成为训练数据。
- 相邻 Wave B 计划：`docs/plans/2026-12-22-1937-feat-privacy-minimal-llm-fallback-plan.md` 的 R18 短→全映射（协调决议）是本方案 `cost_tag` 维度的上游输入；`docs/plans/2026-12-22-1943-feat-email-bank-statement-import-unified-plan.md` FR-7 给出本方案的范围边界。

---

## Planning Contract

### Key Technical Decisions

- KTD1. **软分数向量与硬多选同维度共存。** `cost_tag` 硬多选是落库的可选集合（0–3 枚），`cost_tag_scores` 软分数向量是每标签 0–1 分数的独立 JSON 对象；两者始终一起产出，软分数不替代硬选中、也不以"硬多选失败时启用"为条件。归属模糊时软分数可对未选中标签给出非零分数（允许两枚标签同时拿到分数）；硬选中是下游"被选标签"语义的唯一权威，软分数仅表达模糊归属与展示，两者不一致时下游以硬选中为准。理由：R5 要求"同一维度上共存"，若把软分数降级为回退形态，硬多选永远只能表达确定归属，模糊归属的证据也就丢了。本决策即原 Outstanding Questions OQ1 的决议；Product Contract 需求未变（R5 原文即"共存"）。
- KTD2. **每枚被选标签携带 `(priority, confidence)`；priority 是 1 基排序，confidence 是 0–1 浮点，两者成对。** priority 必须从 1 连续递增且不超过被选枚数；confidence 落在 [0,1]；缺任一项则该条目无效（视为无效标签，按 F2 上抛，不静默补默认值）。priority 由上游分类产出方赋值：按 confidence 降序排列，同分按 `COST_TAGS` 顺序；校验器只校验连续性与唯一性，不重排。理由：R4 要求"主标签排序 + 低置信度上抛"，排序以数值表达比主/次二元更耐多枚选中；0–1 浮点可直接与上抛阈值比较（R4 允许"0–1 或高/中/低"，这里选定 0–1 数值形态，高/中/低只作展示分层，不在存储契约内）。未选中的标签不需要 priority/confidence。
- KTD3. **`cost_tag` 维度承载于 `statement_transactions` 同表 JSON 列，不新建维度表。** 既有 `cost_tag` Text 列存结构化被选标签条目的 JSON 数组：0–3 条 `{tag, priority, confidence}`，`tag` 为逐字全标签；新增 `cost_tag_scores` Text 可空列，只存软分数向量 JSON 对象（键为三标签逐字名，值为 0–1 浮点；NULL 表示旧行或未分类行未评分）。理由：R3 要求与 `category_hint`/`liability_category` 并列共存，维度是交易行的属性、每行最多 3 枚标签，关联表在 0–3 元素规模上只增写放大；既有 `cost_tag` 列已是 Text JSON，沿用可避免迁移改列型。
- KTD4. **短→全标签映射是系统侧确定性映射，模型载荷不变。** 模型可输出标签空间仍为 `{生存, 投资, 浪费, 未知}`；系统把 `生存→生存成本：体面活着的底线`、`投资→投资成本：未来能变现的种子`、`浪费→浪费成本：为情绪买单`，`未知` 不产生任何成本标签。反向 `全→短` 映射同时用于把库内全标签投影回模型短令牌。不引入第 4 个全标签。理由：协调决议（隐私最小化载荷只带短令牌），三标签逐字约束（R6）由映射终点保证。映射表单一来源放 `constants/statement_tags.py`。
- KTD5. **模型输出在成本标签维度上按 F2 逐字校验，不符即丢弃并上抛，不静默改写。** 模型侧输入限于短令牌词表 `{生存, 投资, 浪费, 未知}`：词表外的短令牌按"未知"处理，不产生任何成本标签；系统映射后的全标签必须逐字命中 `COST_TAGS`，从其他来源（旧数据/人工）进入的全标签同样逐字校验，任何改写、简写、翻译、增删一律视为无效输出，按既有"未知"上抛路径处理。理由：R6 逐字约束 + F2"不符者上抛或丢弃，不静默改写"。
- KTD6. **成本标签不进入 `category_hint` 与 `liability_category`，不派生、不覆盖。** 分类字段维持既有白名单与既有语义；成本标签是并列的独立维度（R2, R3）。理由：Product Key Decision 2。
- KTD7. **隐私硬约束由既有 `statement_import` 同意闸门承接，模型载荷遵循隐私最小化投影契约；本方案不新增采集基础设施。** R8/R10 复用 `is_active(preference)`（enabled + consented + 未撤销 + 当前版本）并覆盖所有 cost_tag 写入路径（含 confirm）；R7 的封闭载荷投影与 PIIRedactor 失败关闭闸门由相邻 `docs/plans/2026-12-22-1937-feat-privacy-minimal-llm-fallback-plan.md` R6–R12 定义，本方案只约束成本标签在载荷中的形态（短令牌词表、无逐字全标签、无 priority/confidence/软分数）；R12/R13 复用"仅文件名+hash、处理后销毁"约定；R9 复用既有 scheduled task。理由：相邻 Wave A 已落地这些闸门，本方案只消费其产物；新增一套开关/同意会制造双真相源。

### High-Level Technical Design

成本标签维度的产出契约（一次分类产出 = 硬多选 + 软分数 + 每枚标签的优先级/置信度）：

```mermaid
flowchart TD
    A["交易行 (counterparty/amount/date/bank)"] --> B{"同意闸门 is_active?"}
    B -- 否 --> Z["零产物: 不写 cost_tag 维度 (R8, R10)"]
    B -- 是 --> C["分类 (规则/模型, 相邻工作区)"]
    C --> D["模型短标签 {生存,投资,浪费,未知}"]
    D --> E["确定性短→全映射 (KTD4)"]
    E --> F["F2 逐字校验 (R6)"]
    F -- 命中 --> G["被选标签集合 (0-3 枚)"]
    F -- 不符 --> X["丢弃并上抛, 交规则/人工兜底"]
    G --> H["每枚被选标签: priority + confidence (KTD2)"]
    G --> I["软分数向量: 三标签各 0-1 (KTD1)"]
    H --> J["落库 cost_tag JSON (KTD3)"]
    I --> J
    J --> K["展示/下游按主标签与低置信度决策"]
```

硬选中（`items`）是下游选择的权威，`scores` 仅表达模糊归属；两者不一致时以硬选中为准（KTD1）。

词法（directional，非实现规格）：

```
cost_tag 维度 = {
  items: [ { tag: 逐字三标签之一, priority: 1..N, confidence: 0.0..1.0 }, ... ]   // 0..3 条, priority 连续从 1
  scores: { 逐字三标签之一: 0.0..1.0, ... }                                       // 软分数, 每次分类产出覆盖三标签
}
```

### Assumptions

- A5. 相邻分类级联（规则→本地模型→LLM）由 #2/#5 工作区提供，本方案只固定 `cost_tag` 维度的产出契约与校验，不实现级联本身（沿用 A2）。
- A6. 既有 `statement_transactions.cost_tag` 列为 Text JSON 数组（Wave A 已落），本方案在该列上扩展其元素为结构化条目，并新增同表 Text 列承载软分数向量，无需新表（KTD3）。
- A7. 历史已落库的行中 `cost_tag` 为纯字符串数组（旧形态），读取时按"无优先级/置信度"的旧形态兼容，不阻断读取。结构化写入路径（分类产出/新确认请求）产出结构化形态（KTD3）；为向后兼容，U4/confirm 仍接受旧纯字符串数组输入，并原样按旧形态持久化、不虚构 priority/confidence（KTD2）——这是唯一的显式 legacy 写路径例外。
- A8. R7 的封闭载荷投影（商户令牌、金额桶、月份、封闭词表）与 PIIRedactor 失败关闭闸门由相邻 `docs/plans/2026-12-22-1937-feat-privacy-minimal-llm-fallback-plan.md` 提供；既有 `minimize_transaction_for_model` 仍送精确金额与原始对手方，不能单独作为 R7 满足证据。本方案不实现投影本身，只在成本标签载荷形态上约束（短令牌、无逐字全标签、无优先级/置信度/软分数）。

### System-Wide Impact

- `statement_transactions` 行读写：`cost_tag` 元素形态从"纯标签字符串"升级为"结构化条目"，既有 `get_cost_tags()`/`validate_cost_tags()` 调用点（`statement_import.py`、`import_report.py` 的 `ImportPreviewItem`/`ConfirmItem`）需同步接受结构化条目并保持旧字符串数组可读。
- 模型载荷：`minimize_transaction_for_model` 的输出按 KTD7/A8 的隐私最小化投影契约约束；成本标签在载荷中只以短令牌 `{生存, 投资, 浪费, 未知}` 出现，不送逐字全标签、priority、confidence 或软分数（R7）。
- 前端 `frontend/apps/main/src/api/importReport.ts` 的 `ImportPreviewItem` 需新增成本标签维度字段 type 以对齐 API 契约；预览页 UI 呈现不在本方案范围。
- 迁移：新增同表 `cost_tag_scores` 列需要一条从两个当前 head（`g3c00001`、`st0103txled0`）汇合的 alembic 迁移。

### Risks & Dependencies

- **形态升级的兼容性风险**：已落库的旧纯字符串数组在读取路径按旧形态规范化返回（不拒绝）；结构化写入产出新形态，legacy 字符串输入原样按旧形态持久化（A7 例外）；测试覆盖旧行可读与 legacy 输入兼容。
- **优先级连续性**：priority 不连续（如 1,3）或重复会被视为无效。缓解：校验器显式拒绝并给出错误，不静默重排。
- **依赖相邻工作区的映射决策**：KTD4 的短→全映射必须与 #2 的 R18 逐字一致，否则模型输出映射失败。缓解：映射表单一来源放 `constants/statement_tags.py`，测试逐条断言三条映射。
- **不新建同意/开关**：R8/R10 复用 Wave A 的 `is_active(preference)`，若相邻工作区改了闸门语义，本方案的门控断言会先失败。缓解：测试用 `is_active` 既有语义断言零产物路径（collect 与 confirm 两条写入路径）。
- **硬选中与软分数可能不一致**：下游以硬选中为权威（KTD1），校验器不因两者不一致而拒绝行；测试覆盖不一致行可读写。
- **R7 依赖相邻隐私投影**：既有 `minimize_transaction_for_model` 送精确金额与原始对手方（A8）；本方案只约束成本标签在载荷中的形态（短令牌、无逐字全标签、无优先级/置信度/软分数），金额桶/商户令牌投影本身由相邻计划交付。

---

## Implementation Units

### U1. 成本标签维度契约：常量、短→全映射与校验器

**Goal.** 在 `constants/statement_tags.py` 定义成本标签维度的结构化形态与校验：短→全确定性映射、被选标签条目（tag/priority/confidence）、软分数向量（每标签 0–1 分数），并让校验器拒绝不合约束的输入。

**Requirements.** R1, R2, R4, R5, R6; KTD1, KTD2, KTD4, KTD5.

**Dependencies.** None.

**Files.** Modify `server/apps/backend/app/constants/statement_tags.py`; add `server/tests/backend/test_statement_cost_tag.py`.

**Approach.**
- 短→全 / 全→短映射表（单一来源，U5 消费）：`生存→生存成本：体面活着的底线`、`投资→投资成本：未来能变现的种子`、`浪费→浪费成本：为情绪买单`；`未知` 映射为空（不产标签）。映射终点必须是 `COST_TAGS` 中逐字常量（KTD4）。
- 维度形态：`items`（0–3 条 `{tag, priority, confidence}`，tag 逐字命中 `COST_TAGS`，priority 1 基且连续、不超过条数，confidence ∈ [0,1]）+ `scores`（三标签逐字名为键、值 ∈ [0,1] 的软分数向量）。两者互相独立——软分数可以对未被选中的标签给分（KTD1）。
- 校验入口：沿用既有 `validate_cost_tags` 作为"被选标签"入口并扩展为接受结构化条目；新增对软分数向量与短标签映射的校验。旧纯字符串数组读取时按无优先级/置信度兼容（A7）；结构化写入产出结构化条目，legacy 字符串输入按旧形态原样兼容（A7 例外）。
- 优先级赋值规则：priority 由上游分类产出方赋值（按 confidence 降序，同分按 `COST_TAGS` 顺序），校验器只校验 1 基连续唯一，不重排、不补默认值（KTD2）。
- 硬选中权威：`items` 是下游选择的权威，`scores` 仅表达模糊归属；校验器不要求两者一致，不反推硬选中（KTD1）。

**Patterns to follow.** `COST_TAGS`/`validate_cost_tags` 既有常量与校验写法；`Constants` 模块单文件、无状态纯函数。

**Test scenarios.**
- Covers AE5 逐字：三条短标签各自映射到逐字全标签（生存/投资/浪费），且映射终点属于 `COST_TAGS`。
- `未知` 短标签映射为空、不产生任何成本标签。
- Covers AE1：三枚标签同时选中（含生存+浪费）校验通过，枚数 = 3；0 枚校验通过。
- Covers AE3：每枚被选标签带 priority（1..N 连续）与 confidence（0–1）通过校验；缺 priority 或缺 confidence 的条目被拒。
- 越界：priority 重复或跳号（1,3）被拒；confidence 0.9→1.1 或 -0.1 被拒；标签名被改写/简写/翻译（如"生存成本"）被拒，不静默改写（KTD5）。
- Covers AE4：软分数向量对两枚标签各给 0–1 分（如 0.6/0.4）通过校验，即使只有一枚被硬选中；分数越界被拒；带被选标签但缺 scores 的写输入被拒（按 F2 上抛，不静默补空）。
- 硬选中 `{生存}` 与软分数 `{浪费: 0.9}` 不一致的输入校验通过，硬选中仍为权威（KTD1）。
- 旧形态兼容：`["生存成本：体面活着的底线"]` 仍可读，返回无优先级/置信度的旧形态。

**Verification.** 校验器对每条合法输入返回规范化结构，对每条非法输入抛出明确错误（不静默修正）；常量仍只定义三条逐字标签与既有 `CURRENT_CONSENT_VERSION`。

### U2. 同表存储：schema、模型与迁移

**Goal.** 把成本标签维度落到 `statement_transactions`：`cost_tag` 列继续承载结构化被选标签条目 JSON，新增同表 `cost_tag_scores` 列承载软分数向量 JSON，并提供模型级读写 helper。

**Requirements.** R2, R3; KTD3.

**Dependencies.** U1.

**Files.** Modify `server/apps/backend/app/models/statement_transaction.py`; add `server/apps/backend/alembic/versions/<rev>_add_cost_tag_scores.py`; modify `server/tests/backend/test_statement_cost_tag_storage.py` (or extend `test_statement_confirm.py`).

**Approach.**
- 在 `StatementTransaction` 上新增 `cost_tag_scores` Text 可空列；`cost_tag` 列保留。模型 helper 提供：读取结构化条目（兼容旧纯字符串数组），读取软分数向量，写入两者。
- 新增一条 alembic 迁移，`down_revision` 汇合当前两个 head（`g3c00001`、`st0103txled0`），`upgrade` 用 `op.add_column` 给 `statement_transactions` 加可空 `cost_tag_scores` Text 列（列/表存在性守卫沿用既有迁移幂等写法），`downgrade` 删列。
- 不改 `category_hint`/`liability_category` 任何语义（KTD6）。

**Patterns to follow.** `st0103txled0_add_statement_ledger_tables.py` 的列型与幂等写法；`StatementTransaction.get_cost_tags()` 的 JSON 解析 helper 模式。

**Test scenarios.**
- 迁移 upgrade 后 `statement_transactions` 有 `cost_tag_scores` 列；downgrade 后该列消失（迁移幂等可重跑）。
- 写入一条带结构化 `cost_tag` 条目与 `cost_tag_scores` 的行，读回逐字段一致。
- 旧行（`cost_tag` 为纯字符串数组、`cost_tag_scores` 为 NULL）读回为空软分数、旧形态标签（A7）。
- `category_hint`/`liability_category` 写入后与成本标签并存、互不覆盖（Covers AE2）。

**Verification.** 迁移从两个 head 汇合后 `alembic heads` 只剩一个 head；模型读写往返一致且旧数据可读。

### U3. 服务链路：stage / confirm / minimize 接受并透传成本标签维度

**Goal.** 让 `statement_import.py` 在候选构建、去重与落库全链路上接受并透传结构化的成本标签维度（被选条目 + 软分数），保持同意闸门在 collect 与 confirm 两条写入路径上都零产物，并约束模型载荷只带成本标签短令牌。

**Requirements.** R1, R2, R3, R7, R8, R10; KTD6, KTD7.

**Dependencies.** U1, U2, U5.

**Files.** Modify `server/apps/backend/app/services/statement_import.py`; modify `server/tests/backend/test_statement_import_service.py`; add/extend `server/tests/backend/test_statement_confirm.py`.

**Approach.**
- `_build_candidate` 从上游分类产出的交易 dict 读取结构化 `cost_tag` 条目（含 priority/confidence）与 `cost_tag_scores` 软分数向量；无标签时两者为空，带标签但缺 scores 按 F2 上抛（不静默补空）；`confirm_statement_items` 落库时写结构化 JSON（KTD3）。
- 同意闸门覆盖全部 cost_tag 写入路径：`collect_and_stage` 在未开启/未同意时返回 `not_enabled`；`confirm_statement_items` 用 `is_active(get_preference(db, family_id))` 判定，非活跃时不持久化任何 cost_tag / cost_tag_scores（忽略提交的标签维度、持久化为空），流水照常落库（R8, R10，Covers AE7）。
- 模型载荷：`minimize_transaction_for_model` 不再把逐字全标签放进 `cost_tag_hint`，改为经 U5 的 `全→短` 投影只送短令牌 `{生存, 投资, 浪费, 未知}`；不送 priority/confidence/软分数。精确金额/原始对手方的封闭投影属于相邻隐私最小化计划（A8），不在本方案范围。

**Patterns to follow.** 既有 `_build_candidate` / `confirm_statement_items` / `minimize_transaction_for_model` 的返回值结构与 `validate_cost_tags` 调用方式。

**Test scenarios.**
- Covers AE2 / AE7：未开启或未同意时 `collect_and_stage` 返回 `staged=False reason=not_enabled`，草稿与流水中无 cost_tag 维度产生。
- Covers AE7：非活跃家庭（disabled 与 revoked 两种）confirm 提交 `cost_tag` / `cost_tag_scores` 时，行落库但 cost_tag 维度为空（不持久化标签/分数）。
- 活跃家庭 confirm 落库后行 `cost_tag` 读回为结构化条目、`cost_tag_scores` 读回软分数向量。
- stage 一条带结构化成本标签维度的交易，`ImportPreviewItem.cost_tag` 里带 priority 与 confidence（Covers AE3）。
- stage 带被选标签但缺 `cost_tag_scores` 的交易按 F2 上抛，不落库。
- `minimize_transaction_for_model` 的输出：`cost_tag_hint` 只含短令牌（无逐字全标签），不含 priority/confidence/软分数（R7，Covers AE6）。
- 软分数向量与 `category_hint`/`liability_category` 并存：写成本标签不改变既有分类字段（Covers AE2）。

**Verification.** 既有 `test_statement_*` 套件除按新形态更新断言外全绿；新增场景通过。

### U4. HTTP 边界：preview/confirm schema 与前端类型

**Goal.** 让 `/api/v1/import` 的 preview/confirm 边界 schema（含 `GET /import/drafts/{draft_id}` 读回）接受并回传结构化成本标签维度，并同步前端 `ImportPreviewItem` 类型使契约编译通过。预览页 UI 呈现不在本方案范围。

**Requirements.** R4, R5; KTD2, KTD3.

**Dependencies.** U1, U3.

**Files.** Modify `server/apps/backend/app/routers/import_report.py`（`ImportPreviewItem`, `ConfirmItem`）；modify `frontend/apps/main/src/api/importReport.ts`；add `server/tests/backend/test_statement_cost_tag_api.py`；add `frontend/apps/main/src/api/__tests__/importReport.costTag.spec.ts` (若既有 spec 模式存在则扩展)。

**Approach.**
- 后端 schema：`cost_tag` 从 `list[str]` 升级为接受结构化条目（tag/priority/confidence）列表；新增 `cost_tag_scores` 字段。请求校验拒绝非法条目（422）：逐字命中 `COST_TAGS`、confidence/scores 在 0–1、priority 从 1 连续唯一。保持向后兼容接受纯字符串数组（A7），legacy 输入按旧形态持久化（不虚构 priority/confidence；A7 例外）。
- 读回路径：`/parse` 预览与既有 `GET /import/drafts/{draft_id}` 都经 `ImportPreviewItem` 校验，结构化条目必须可往返。
- 前端 `ImportPreviewItem` 新增对应 type（逐字标签 union 或 string，priority/confidence/scores 字段）使契约编译通过；不改 `category_hint`/`liability_category` type，不做预览页 UI 呈现。
- 不加新 endpoint，不新建维度表（KTD3）。

**Patterns to follow.** `ImportPreviewItem`/`ConfirmItem` 既有字段风格与 `SnowflakeBase` 约定；`frontend/apps/main/src/api/importReport.ts` 既有 interface 风格。

**Test scenarios.**
- preview 读回一条带结构化成本标签的行，JSON 中每枚标签带 priority 与 confidence（Covers AE3），`cost_tag_scores` 带每标签 0–1 分数（Covers AE4）。
- 经 `GET /import/drafts/{draft_id}` 读回一个 staged 草稿，结构化 `cost_tag` 条目原样往返。
- confirm 请求体带结构化 `cost_tag` + `cost_tag_scores` 被接受并落库（活跃家庭）。
- confirm 请求体带旧形态纯字符串数组仍被接受（向后兼容）。
- 非法条目（缺 confidence、标签被改写）在边界被拒（不静默改写，KTD5）。
- 前端：`ImportPreviewItem` 类型对 `cost_tag` 维度字段编译通过（类型测试或既有 vitest 断言）。

**Verification.** 后端 API 测试通过；前端 `vue-tsc`/vitest 针对 `importReport` 类型编译通过。

### U5. 模型输出转换与载荷投影（纯函数，F2 边界）

**Goal.** 在 `constants/statement_tags.py` 提供纯函数：短→全映射、全→短投影、把分类器排序后的短标签输出转成结构化条目（`{tag, priority, confidence}`）；`未知` 不产标签，不合法输入返回上抛信号，不静默改写。不实现分类级联或服务层 hook（由相邻工作区消费本契约）。

**Requirements.** R6, R7; KTD4, KTD5.

**Dependencies.** U1.

**Files.** Modify `server/apps/backend/app/constants/statement_tags.py`（映射/投影函数）；add tests in `server/tests/backend/test_statement_cost_tag.py`.

**Approach.**
- 短→全映射（消费 U1 的单一映射表）：接收模型短标签（可多枚），逐枚映射；`未知` 与词表外令牌被剔除且不产生任何成本标签；映射终点逐字命中 `COST_TAGS`（KTD4）。
- 全→短投影：把库内逐字全标签投影回短令牌，供 `minimize_transaction_for_model` 的 `cost_tag_hint` 使用；模型载荷只带短令牌词表 `{生存, 投资, 浪费, 未知}`，不含 priority/confidence/软分数（R7）。
- 分类器输出转换：接收分类器的排序短标签 + 每枚 confidence，返回结构化 `{tag, priority, confidence}` 条目（priority 沿用 KTD2 的赋值规则）；缺 confidence 或输入含改写/简写/翻译的全标签时返回需上抛信号（交规则/人工），不静默改写、不补默认值（KTD5）。

**Patterns to follow.** `write_result.skipped` 的"未知分类上抛"先例；既有 `validate_cost_tags` 的逐字校验风格。

**Test scenarios.**
- 模型输出 `生存`+`浪费` 两枚短标签 → 映射为两条逐字全标签（Covers AE1）。
- 模型输出 `未知` 或词表外令牌 → 零成本标签，回退到规则/人工（不引入第 4 个全标签）。
- 分类器输出（短标签 + confidence）→ 结构化条目 priority 1..N 与 confidence 一致（按 confidence 降序），并通过 U1 校验。
- 改写/翻译/简写的全标签（如"生存成本"、"survival"）从其他来源进入 → 校验失败并上抛/丢弃，不静默改写（KTD5）。
- 全→短投影只产出短令牌，不泄露逐字全标签、优先级/置信度/软分数（R7）。
- 端到端：U5 映射产物 → U1 校验通过 → U3 stage 可落库（Covers F2）。

**Verification.** 短→全映射三条逐条断言；`未知` 与不合法输入的上抛路径明确；全→短投影与结构化转换测试通过。

---

## Verification Contract

- 后端测试（后端模块）：`cd server && uv run pytest tests/backend/ -k "statement" -v`，新增场景全绿，既有 `test_statement_*` 套件全绿。
- 后端静态检查：`cd server && uv run ruff check apps/backend/app/constants/statement_tags.py apps/backend/app/models/statement_transaction.py apps/backend/app/services/statement_import.py apps/backend/app/routers/import_report.py` 与 `cd server && uv run mypy apps/backend/app/constants/statement_tags.py apps/backend/app/models/statement_transaction.py apps/backend/app/services/statement_import.py`。
- 迁移：`cd server && uv run alembic -c apps/backend/alembic.ini heads` 只剩单一 head；`upgrade head` 与 `downgrade -1` 可往返。
- 前端：`cd frontend && pnpm --filter frontend run typecheck` 与相关 vitest spec 通过。
- 行为门：R8/R10 的零产物断言、R6 的逐字映射断言、R7 的最小载荷断言是证明本计划的核心测试，必须有。

## Definition of Done

- 任一交易可携带 0–3 枚成本标签，每枚带 priority（1..N 连续）与 confidence（0–1），软分数向量对每标签给 0–1 分且与硬多选共存；两者不一致时以硬选中为权威（KTD1, KTD2）。
- `cost_tag` 与 `category_hint`/`liability_category` 并存、互不覆盖；成本标签不进 `category_hint`。
- 三个全标签在库中与边界响应里都是逐字原文；短→全映射确定性且 `未知` 不产标签。
- 模型载荷只含成本标签短令牌，不含逐字全标签、优先级/置信度/软分数；未开启或未同意时成本标签维度零产物（collect 与 confirm 两条写入路径均覆盖）。
- 旧形态（纯字符串 `cost_tag` 数组）行仍可读、legacy 输入仍被接受并按旧形态持久化（A7 例外）；非法结构化条目在边界以 422 拒绝；`GET /import/drafts/{draft_id}` 对结构化条目的读回可往返；迁移从两个 head 汇合为单一 head 且可往返。
- 已清理：无遗留的实验代码、TODO/占位分支或 `test.skip`；每个新增分支都有对应测试。
