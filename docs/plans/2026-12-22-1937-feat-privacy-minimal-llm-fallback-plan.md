---
title: 隐私最小化 LLM 兜底 - Plan
type: feat
date: 2026-12-22
topic: privacy-minimal-llm-fallback
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-brainstorm
execution: code
deepened: 2026-12-24
---

# 隐私最小化 LLM 兜底

## Requirements Summary

为 LLM 兜底建立隐私最小化机制：规则先行，仅低置信度且已配置 LLM 才调用模型。载荷只允许商户令牌、金额桶、月份与词表{生存,投资,浪费,未知}，不发原文、卡号、姓名或精确金额，且须过失败关闭闸门。功能需开启且用户同意协议才生效，定期执行；账单仅存文件名与 hash，处理后销毁，不留本地。

---

## Goal Capsule

- **Objective:** 用户的账单条目被分类为三个成本标签或"未知"，且在任何情况下，发给 LLM 的数据都无法还原出卡号、姓名、精确金额或原始账单内容——即使模型被投毒或闸门失效，泄露面也被压在允许字段之外。
- **Means:** 规则先行 + 令牌投影载荷 + PIIRedactor 失败关闭闸门。规则分类低置信度且用户已配置 LLM 时才调用模型；载荷是封闭清单的投影而非原始文本的裁剪。
- **Product authority:** 家庭级。该机制由家庭级开关与同意租约门控，作用于家庭级定期导入批次。
- **Open blockers:** 无。低置信度阈值、金额桶边界、商户令牌作用域已在 Planning Contract 决议（KTD2、KTD4、KTD7）。

**Product Contract preservation.** Product Contract unchanged.

---

## Product Contract

### Summary

给模型的数据要尽可能精简，不能泄露用户隐私。规则层先分类；只有低置信度且家庭已配置 LLM 的条目才投影成最小载荷（归一化商户令牌、金额桶、月份、封闭词表标签）交给模型，且载荷必须先通过 PIIRedactor 失败关闭闸门——任何卡号、姓名、精确金额或原始文本命中就整体不发送、落"未知"。功能需开启且用户同意隐私协议才生效，定期执行，账单仅存文件名与 hash，处理后销毁，不留本地。

### Problem Frame

现有导入流程把文档文本/图像交给 `import-parse` agent 解析，分类由模型完成；一旦邮件账单导入被调度化，同一批条目可能周期性地反复触发模型。若模型直接收到账单内容，卡号、姓名、精确金额、商户明细都会随载荷外泄，且模型返回的分类词表不受控——投毒提示词或幻觉输出会把条目分错类，还可能让"未知"被伪装成某个成本标签。仓库已有 `category_hint` 白名单与"无匹配即跳过"的先例（`server/tests/backend/unit/test_mcp_session.py:120`），也有 Luhn 校验的 PII 脱敏中间件（DeerFlow `pii_redaction_middleware`）。LLM 兜底因此需要一层独立的、可审计的隐私闸门，把"能发给模型什么"从实现纪律变成强制契约。

### Key Decisions

- **KD1. 规则先行、模型兜底** (Governs R4): 分类主路径是规则层；模型只处理规则低置信度且家庭已配置 LLM 的条目。任何一侧不满足即落"未知"，不调用模型。
- **KD2. 载荷是投影不是裁剪** (Governs R6, R7, R8): 载荷由封闭字段清单逐项映射生成，不是从原始文本里"抠掉敏感词"——投影从源头就不携带原文，裁剪仍会残留。
- **KD3. 失败关闭而非尽力而为** (Governs R10, R11, R12): PIIRedactor 命中即整批条目不发送、落"未知"并记录拦截事件；闸门自身异常同样按失败关闭处理。
- **KD4. 词表封闭** (Governs R9, R16, R17): 模型唯一可输出的标签空间是 {生存, 投资, 浪费, 未知}，越界输出视为无效并落"未知"。
- **KD5. 最小化生命周期** (Governs R13, R14, R15): 邮箱下载的账单仅记录文件名与 hash，处理完销毁，本机不留任何内容副本。
- **KD6. 逐族开关 + 同意前置** (Governs R1, R2): 开关默认关闭，且需用户同意隐私协议，两者同时成立才启用。

### Requirements

**开关、同意与触发**

- R1. 功能需要开启才能生效：以家庭级开关为唯一启停闸门，默认关闭；关闭时不产生任何处理或模型调用。 (Governs KD6)
- R2. 需要用户同意隐私协议：未持有有效同意时，即便开关打开也不处理任何条目。 (Governs KD6)
- R3. 定期执行：分类在既定周期批处理中发生，不在单条账单到达时按请求触发。 (Governs KD5)
- R4. 规则先行：仅当规则分类为低置信度且该家庭已配置 LLM 时才调用模型；任一条件不满足则直接落"未知"，不调用模型。 (Governs KD1)

**载荷投影**

- R5. 给模型的数据要尽可能精简，不能泄露用户隐私：载荷是模型收到的最小数据集，其字段被 R6–R9 封闭。
- R6. 载荷字段为封闭清单：归一化商户令牌、金额桶、月份、封闭标签词表；清单之外一律不得进入载荷。 (Governs KD2)
- R7. 精确金额不出本机：载荷中金额只以桶（区间/档位）表达，绝不发送精确数值。 (Governs KD2)
- R8. 商户只以归一化令牌表达：原始商户字符串、卡号、姓名不进入载荷；令牌是稳定、不可反解的映射。 (Governs KD2)
- R9. 模型可输出标签限于封闭词表 {生存, 投资, 浪费, 未知}；词表外输出视为无效。 (Governs KD4)

**失败关闭闸门**

- R10. 载荷发出前必须通过 PIIRedactor 闸门；闸门包含 Luhn 卡号校验等敏感检测。 (Governs KD3)
- R11. 失败关闭：任一检测命中、或闸门自身异常，则整批低置信度条目不发送、落"未知"，并记录一次拦截事件。 (Governs KD3)
- R12. 绝不发送原始文档内容、PDF 字节、卡号、姓名或精确金额。 (Governs KD3)

**数据生命周期**

- R13. 开启后，从用户邮箱下载的账单文件仅记录文件名和hash：不保留任何可还原账单内容的本地副本。 (Governs KD5)
- R14. 处理记录后销毁：解析与分类完成后，账单字节与中间产物即被清除，成功与失败路径皆然。 (Governs KD5)
- R15. 不要在本地留存：处理后本机不存在账单文件、渲染图或缓存副本。 (Governs KD5)

**标签体系**

- R16. 标签名逐字使用："生存成本：体面活着的底线"、"投资成本：未来能变现的种子"、"浪费成本：为情绪买单"。 (Governs KD4)
- R17. "未知"是唯一兜底状态：用于规则低置信度但未调用模型、或被闸门拦截的条目；它不产生任何成本标签，也不作为持久化标签写入。 (Governs KD4)
- R18. **短→全映射（协调决议，已定）** — 模型输出限封闭词表 `{生存, 投资, 浪费, 未知}`；系统侧确定性映射：`生存→生存成本：体面活着的底线`、`投资→投资成本：未来能变现的种子`、`浪费→浪费成本：为情绪买单`；`未知` 不产生任何成本标签（保持未分类），交规则引擎或人工兜底。不引入第 4 个全标签，三标签逐字约束（R16）完整保留。

### How This Work Fits Together

<!-- ce-section: work-relationships -->

本方案覆盖七项想法中的"隐私最小化 LLM 兜底"一项：规则先行 + 令牌投影载荷 + PIIRedactor 失败关闭闸门，门控模型的分类调用。它是邮件账单导入能力的一部分，与相邻想法的关系如下：

- 依赖：**同意租约与加密粉碎撤销**（idea-4）——本方案的"需用户同意隐私协议"与"开关默认关闭"由该想法提供的同意租约承载。
- 依赖：**零磁盘数据生命周期**（idea-2）——本方案的"仅存文件名与 hash / 处理后销毁 / 不留本地"沿用其内存处理与事务性粉碎架构。
- 使能：**多银行解析与分类**（相邻）——本方案约束该想法中模型分类的调用边界与载荷形状。
- 可独立进行：**规则层/本地模型层**与**邮箱接入与凭据**——本方案只约束"何时调用模型、发什么"，不决定规则如何编写或凭据如何存储。

上述划分是当前理解，非承诺路线图；后续想法可修订、拆分或废弃并引用本文档。

### Key Flows

- F1. 周期分类批处理
  - **Trigger:** 既定周期，家庭开关打开且持有有效同意（R1, R2, R3）。
  - **Steps:** 对每个条目先跑规则层；置信度足够 → 直接打标签；低置信度且配置 LLM → 投影载荷（R6–R9）→ 过 PIIRedactor（R10）→ 通过才发送，否则落"未知"并拦截（R11）。
  - **Outcome:** 每个条目得到三个成本标签之一，或落"未知"兜底状态（不写入任何成本标签）。
- F2. 闸门拦截路径
  - **Trigger:** 投影后的载荷命中 Luhn 卡号、姓名、精确金额或原始文本检测，或闸门异常（R11）。
  - **Steps:** 不发送任何请求；整个低置信度批次落"未知"；记录一次拦截事件；其余高置信度条目直接按规则打标签。
  - **Outcome:** 该批低置信度条目不调用模型、落"未知"兜底状态，无任何载荷离开本机。
- F3. 未启用/未同意路径
  - **Trigger:** 开关关闭或同意无效（R1, R2）。
  - **Steps:** 不读取账单内容、不产生载荷、不调用模型。
  - **Outcome:** 该家庭本轮零处理、零模型调用。

### Acceptance Examples

- **AE1 (Covers R4, R9):** 一个规则可完全分类的条目到达，置信度高。规则层直接打上对应成本标签，模型从未被调用；条目未落"未知"。
- **AE2 (Covers R4):** 一个规则低置信度条目到达，但该家庭未配置 LLM。条目落"未知"，模型未被调用。
- **AE3 (Covers R6, R7, R8):** 一个低置信度条目被投影。载荷仅含商户令牌、金额桶、月份与候选标签；其中不含原始商户名、精确金额、卡号或姓名——断言载荷字段都在封闭清单内。
- **AE4 (Covers R10, R11):** 投影后的载荷经 Luhn 校验命中一个卡号。该条目被拦截、落"未知"，无任何载荷离开本机，且记录一次拦截事件。
- **AE5 (Covers R10, R11):** 闸门在检查过程中抛出异常。按失败关闭处理：条目落"未知"、不发送、记录拦截事件。
- **AE6 (Covers R9, R17):** 模型返回的词表外标签。该输出视为无效，条目落"未知"，不采用越界标签。
- **AE7 (Covers R1, R2, R13, R14, R15):** 开关关闭或同意无效时，该家庭本轮零处理；已启用家庭处理完的账单仅留下文件名与 hash 台账行，本机无账单文件、渲染图或缓存副本。

### Scope Boundaries

Deferred for later:

- 规则层扩充、本地模型层与阈值调优（本方案只提供最小内置关键词规则表与固定 0.6 阈值，约束调用边界与载荷形状）。
- 各银行解析适配器、OCR 兜底、密码保护 PDF 处理。
- 邮箱接入与凭据存储（IMAP/OAuth、加密存储、只读邮箱）。
- 预览/确认 UX 与 `draft_imports` 回滚集成。

Outside this product's identity:

- 本方案绝不为了分类而把原始账单字节、完整文档文本或图像发送给模型——这是定位决定，不是可选优化。
- 本方案不承担同意租约的存储与撤销机制（属 idea-4）、不承担零磁盘内存处理细节（属 idea-2）。

### Dependencies / Assumptions

- **A1.** 规则层分类器存在或由相邻想法构建；本方案仅治理"低置信度 + 已配置 LLM"的升级边界。(assumption)
- **A2.** "低置信度"的判定阈值由规则层定义，具体数值属规划决定；本方案只约定"低于阈值才升级"。(assumption)
- **A3.** 商户令牌是稳定、不可反解的映射（同一商户稳定到同一令牌）；模型无需也无法反解回商户名。(assumption)
- **A4.** 金额桶的边界取值由产品决定，属规划决定；本方案只约定"只发桶、不发精确值"。(assumption)
- **A5.** LLM 提供方来自既有 per-family AI 配置；家庭未配置则永久跳过兜底，不引入隐式提供方。(assumption)
- **A6.** PIIRedactor 以 Luhn 卡号校验为核心；仓库内现有 Luhn 脱敏中间件位于 DeerFlow `pii_redaction_middleware`（`.claude/skills/deerflow-agent-dev/references/deerflow/backend/`），是否直接复用由规划决定。(unverified: 该中间件是否已接入 Numina agent 主路径未经代码确认)
- **A7.** 同意租约与开关的存储机制由 idea-4 承载；本方案只约束"必须存在且默认关闭"。(assumption)
- **A8.** "未知"标签与三个成本标签在数据模型中可共存，且越界标签不进入持久化。(assumption)

### Outstanding Questions

- **Q1. Resolved (KTD2).** 商户令牌按家庭独立：同一家庭内稳定、跨家庭不可关联。不采用全局稳定令牌——分类只需要家庭内一致身份，全局令牌会让模型侧获得跨家庭商户关联的额外泄露面。
- **Q2. Resolved (KTD4, KTD7).** 低置信度阈值 0.6；金额桶边界 `<50`、`50–<200`、`200–<1000`、`1000–<5000`、`≥5000`（按绝对值，带方向前缀）；模型提供方来自既有 per-family AI 配置，经 agent 轻量端点调用；复用既有三态断路器的状态读取，不新增断路器，后端不做重试，失败落"未知"。

### Sources

- `server/apps/agent/skills/builtin/public/import-parse/SKILL.md` — import-parse 流程、文档内容视为不可信数据。
- `server/apps/agent/routers/import_parse.py`、`server/apps/agent/services/import_parse_service.py` — 现有解析与分类调用。
- `server/tests/backend/unit/test_mcp_session.py:120` — `category_hint` 白名单、无匹配即跳过的先例。
- `server/apps/backend/app/services/ai_result_parser.py` — `json_repair` 修复模型输出（越界标签治理参考）。
- `.claude/skills/deerflow-agent-dev/references/deerflow/backend/` — `pii_redaction_middleware` 含 Luhn 卡号校验（PIIRedactor 闸门候选）。
- `docs/solutions/architecture-patterns/three-state-circuit-breaker-with-cascade-retry-2026-05-20.md` — 级联重试与瞬时/永久拆分。
- 外部先例: `Hybrid-GenAI-Transaction-Categorization`（规则 → 本地模型 → 仅低置信度走 LLM）、`bankstatementparser`（每行置信度）。
- `/tmp/compound-engineering-501/ce-ideate/04870fa8/grounding-summary.md` — 本想法采用的仓库事实汇总。

---

## Planning Contract

### Key Technical Decisions

- KTD1. **LLM 兜底复用既有家庭开关与同意租约，不新增第二个开关。** 分类只在 `collect_and_stage` 定时批处理内、经 `is_active(preference)` 与 `evaluate_gate(..., STATEMENT_PROCESSING_SCOPE)` 通过后运行；`PrivacyGate` 未开启时分类函数原样返回。关闭或同意无效时在解析前即返回，不产生任何模型调用；分类前再次 `revalidate_gate`，中途撤销同样跳过。理由：R1/R2 的家庭开关与同意已在 Wave A/B 落地，新增开关会制造双真相源。
- KTD2. **商户令牌按家庭独立 HMAC（Q1 决议）。** 令牌 = `mt_` + 用独立稳定的 `STATEMENT_MERCHANT_TOKEN_KEY`（不派生自 `SECRET_KEY`，独立配置项，与 `ALTCHA_HMAC_KEY` 同形态）与 `family_id` 做域分离派生的 HMAC-SHA256(规范化商户) 的纯字母编码截断。同家庭同商户稳定，跨家庭不同，不可反解；令牌不含数字，避免被 Luhn/卡号检测误命中。不采用全局稳定令牌：分类只需要家庭内一致身份，全局令牌会让模型侧获得跨家庭商户关联的额外泄露面。理由：R8 要求稳定、不可反解的映射，且默认按家庭隔离。
- KTD3. **载荷是封闭字段投影，不是文本裁剪（R6–R8）。** 顶层只含 `transactions` 与 `candidate_labels`（封闭词表 `["生存","投资","浪费","未知"]`）；每条 transaction 只含 `merchant_token`、`amount_bucket`、`month`。模型结果按数组位置与输入对齐。文件名、币种、哈希、原始商户、精确金额、原文、卡号、姓名一律不进载荷。理由：R6 的封闭清单与 KD2 的投影原则。
- KTD4. **金额桶与低置信度阈值（Q2 决议）。** 金额取绝对值落桶：`<50` → `lt_50`，`50 <= x < 200` → `50_200`，`200 <= x < 1000` → `200_1000`，`1000 <= x < 5000` → `1000_5000`，`>= 5000` → `gte_5000`；非负金额前缀 `in_`、负金额前缀 `out_`。`LOW_CONFIDENCE_THRESHOLD = 0.6`：规则候选最高置信度 `< 0.6` 或没有候选视为低置信度、进入 LLM 兜底；`>= 0.6` 直接采用规则标签。理由：R4/A2/A4 需要可复现的规划取值，具体调优可后续只改常量。
- KTD5. **规则层提供最小内置规则表 + 可注入协议。** 仓库当前没有规则分类器；本方案定义 `RuleClassifier` 协议，并提供一个最小内置关键词规则表作为默认实现（初始值，调优属范围外）。规则输出只能是短令牌 `{生存, 投资, 浪费, 未知}` 与 0–1 置信度；词表外令牌被丢弃。理由：R4/A1 要求规则先行，同时不把规则编写扩成独立项目。
- KTD6. **PIIRedactor 失败关闭闸门检查整个投影载荷。** 新增后端自包含 `PIIRedactor`（镜像 `apps/agent/services/pii_redactor.py` 的 Luhn 与正则，不跨 app import）：检查 Luhn 校验通过的 16–19 位卡号、身份证号、手机号、地址、原始对手方/姓名、精确金额、以及封闭 schema 越界字段/值。任一命中或闸门自身抛异常 → 整批不发送、该批低置信度条目全部落"未知"，并追加一条 `consent.statement_llm_blocked` 审计事件（只记事件类型，不含命中值）。理由：KD3、R10–R12 要求失败关闭且可审计。
- KTD7. **模型提供方与重试策略（Q2 决议）。** 通过新增 agent 轻量端点 `POST /statement/classify` 使用家庭既有 AI 配置；后端仅在家庭存在 active 且带密钥的 `AIProviderConfig` 时调用（`has_configured_llm`）。agent 侧先显式排除 `circuit_state == "open"` 的 provider（因既有 `_select_stream_run_provider` 会保留 open 作为最后手段探针），再用它读取 `half_open` 探针与 `closed` 选择；调用结果通过既有 `BackendClient.reset_circuit_success` / `report_circuit_event` 回报三态断路器，不新建断路器；后端不做重试，单次调用超时/异常/空结果 → 低置信度条目全部落"未知"。理由：复用既有 `docs/solutions/architecture-patterns/three-state-circuit-breaker-with-cascade-retry-2026-05-20.md` 的状态语义，避免在隐私兜底路径上另起熔断与重试放大。
- KTD8. **模型输出封闭词表校验与短→全映射。** 模型返回 `{"results": [{"label": token, "confidence": float}]}`；`label` 必须属于 `{生存, 投资, 浪费, 未知}`。数量不匹配、结构非法、confidence 非有限或越界 → 整个低置信度批次落"未知"（位置对齐只在等长时成立，错位不能逐条采信）；`未知` 与越界令牌不产生任何成本标签。合法令牌经既有 `constants/statement_tags.py` 的 `build_cost_tag_items` / `SHORT_TO_FULL` 映射为逐字三标签写入 `cost_tag`，并写恰好三个逐字 `COST_TAGS` 键的 `cost_tag_scores`（选中标签为 confidence，其余两个标签键为 0.0）。不引入第 4 个全标签。理由：R9/R16/R17/R18。

### High-Level Technical Design

```mermaid
flowchart TD
    S["定时任务 collect_and_stage"] --> G{"is_active(preference) 且 consent lease 通过?"}
    G -- 否 --> Z0["零处理、零模型调用 (R1,R2)"]
    G -- 是 --> P["内存解析，提取 transactions (零磁盘)"]
    P --> B{"余额/币种闸门将暂存?"}
    B -- 否 --> I["隔离复核，不调用模型"]
    B -- 是 --> RV{"revalidate_gate 仍通过?"}
    RV -- 否 --> Z0
    RV -- 是 --> R["逐条规则分类"]
    R -- "最高置信度 >= 0.6" --> T["直接写入 cost_tag (AE1)"]
    R -- "低置信度" --> L{"家庭已配置 LLM?"}
    L -- 否 --> U["落未知，不调用模型 (AE2)"]
    L -- 是 --> PR["投影封闭载荷: merchant_token / amount_bucket / month / candidate_labels"]
    PR --> PG{"PIIRedactor 闸门"}
    PG -- "命中或异常" --> BL["整批不发送 + consent.statement_llm_blocked 审计 + 落未知 (AE4,AE5)"]
    PG -- 通过 --> M["agent POST /statement/classify -> 家庭 LLM"]
    M --> V{"输出词表校验"}
    V -- "合法短令牌" --> MAP["短→全映射写入 cost_tag/cost_tag_scores"]
    V -- "未知/越界/结构非法" --> U2["落未知 (AE6)"]
    T --> ST["stage_statement -> pending 草稿"]
    MAP --> ST
    U --> ST
    U2 --> ST
    BL --> ST
    ST --> D["finally 销毁字节与中间产物"]
```

封闭载荷形状（directional，非实现规格）：

```
{
  "transactions": [
    {"merchant_token": "mt_<letters>", "amount_bucket": "out_50_200", "month": "2026-11"}
  ],
  "candidate_labels": ["生存", "投资", "浪费", "未知"]
}
```

模型响应形状（directional）：

```
{"results": [{"label": "生存", "confidence": 0.82}]}   // 与 transactions 等长、按位置对齐
```

### Assumptions

- A9. 既有隐私协议 v1 第四条列举的发送字段为"哈希值、金额、币种、商户、交易日期、分类提示"；本方案的投影载荷在字段编码上与之不同（商户令牌/金额桶/月份/封闭短词表），但披露信息严格更少（不发送哈希、精确金额、币种、原始商户或精确日期），且属于用户已同意的"只包含分类所必需的最少字段"承诺范围。因此不触发 v2 协议升级与重新同意；实现不得借机扩大字段集。
- A10. 既有 `minimize_transaction_for_model` 与 `build_minimal_classification_payload` 保持现状、不被新兜底路径调用；它们的既有测试不删除、不改写。
- A11. 最小内置关键词规则表（U3）与固定 0.6 阈值（KTD4）属于本方案范围内，用于使 R4 的规则先行可运行与可测；规则扩充、特征工程与阈值调优延后。

### System-Wide Impact

- `server/apps/backend/app/services/bank_statement/` 新增投影、PII 闸门、规则分类与兜底编排模块；`statement_import.py` 与 `statement_zero_disk.py` 接入定时批处理；`constants/statement_tags.py` 增加模型词表与阈值常量。
- `server/apps/agent/` 新增轻量分类端点并注册路由；沿用既有家庭 AI 配置读取与断路器状态选择，不改 provider 配置结构。
- `server/packages/domain/consent/audit.py` 允许新的审计事件类型 `consent.statement_llm_blocked`；不改表结构，无 Alembic 迁移。
- `server/packages/core/settings.py` 新增独立稳定 `STATEMENT_MERCHANT_TOKEN_KEY`（不派生自 `SECRET_KEY`）；生产环境必须配置，与 `ALTCHA_HMAC_KEY` 同形态。
- 不新增面向前端的 HTTP API（仅新增 agent 内部服务认证端点 `POST /statement/classify`）、不新增家庭开关、不改前端契约；`cost_tag`/`cost_tag_scores` 复用 Wave B 的存储与校验。

### Risks & Dependencies

- **令牌跨家庭关联**：采用每家庭 HMAC 后同商户跨家庭不可关联；测试覆盖跨家庭令牌不同与同家庭稳定。
- **PII 误命中导致误拦截**：纯字母令牌与封闭桶/月格式降低误命中；失败关闭优先，测试覆盖正常载荷可通过。
- **模型输出不可控**：越界/结构非法/长度不匹配一律落"未知"，不静默改写；测试覆盖每类非法输出。
- **定时路径与网络耗时**：模型调用只在余额闸门通过后、进入 DB savepoint 之前发生；不可用时快速落"未知"，不阻断草稿暂存。
- **令牌密钥轮换**：`STATEMENT_MERCHANT_TOKEN_KEY` 轮换会改变历史门商户令牌；生产部署需稳定保管该密钥，记录于运维配置。
- **依赖既有同意与零磁盘闸门**：若 Wave A/B 闸门语义变化，分类入口测试会先失败；测试覆盖未启用/未同意零调用路径。

---

## Implementation Units

### U1. 封闭载荷投影（商户令牌、金额桶、月份）

- **Goal:** 提供从交易到最小模型载荷的纯投影函数，字段严格封闭。
- **Requirements:** R5, R6, R7, R8 (also KD2)
- **Dependencies:** none
- **Files:**
  - `server/apps/backend/app/services/bank_statement/privacy_projection.py` (new)
  - `server/tests/backend/services/test_statement_privacy_projection.py` (new)
- **Approach:**
  - `normalize_merchant` 做去空白/大小写归一并保持确定性；`merchant_token(raw, family_id)` 按 KTD2 生成纯字母令牌，空商户用固定空令牌。
  - `amount_bucket(amount)` 按 KTD4 的绝对值边界与方向前缀落桶；`month_token(posting_date)` 输出 `YYYY-MM`。
  - `project_transaction` 与 `build_projected_payload(items, family_id)` 输出 KTD3 的封闭形状，不做任何抓取或裁剪原文的操作。
  - 不读取文件名、币种、哈希、notes 或任何其他字段。
- **Test scenarios:**
  - 载荷顶层键恰为 `transactions` 与 `candidate_labels`，每条 transaction 键恰为 `merchant_token`、`amount_bucket`、`month`。
  - 同一家庭同一商户（含大小写/空白变体）生成相同令牌；不同家庭同一商户生成不同令牌。
  - 令牌不含原始商户字符串且为纯字母格式，无法从令牌还原商户名。
  - 金额桶在边界值上正确：49.99→`lt_50`、50→`50_200`、199.99→`50_200`、200→`200_1000`、1000→`1000_5000`、5000→`gte_5000`；负金额带 `out_` 前缀、非负带 `in_` 前缀。
  - 月份从 posting_date 输出 `YYYY-MM`。
  - 源交易带卡号/姓名/精确金额/notes 时，序列化载荷不出现这些值。
- **Verification:** 投影单元测试通过，断言载荷字段封闭且不含敏感值。

### U2. PIIRedactor 失败关闭闸门

- **Goal:** 在载荷离开本机前执行 Luhn 等敏感检测与封闭 schema 检查，任何命中或异常一律阻断。
- **Requirements:** R10, R11, R12 (also KD3)
- **Dependencies:** U1
- **Files:**
  - `server/apps/backend/app/services/bank_statement/pii_gate.py` (new)
  - `server/tests/backend/services/test_statement_pii_gate.py` (new)
- **Approach:**
  - 自包含 `PIIRedactor` 镜像 `apps/agent/services/pii_redactor.py` 的 Luhn 卡号与身份证/手机号/地址检测（不跨 app import）。
  - `inspect(payload, sources)` 额外检查：与源交易对应的原始对手方/姓名是否出现在载荷、精确金额数值（以整字段或解析后的数值比对，避免与 `50_200` 等桶名子串误命中）是否出现在载荷、字段/取值的封闭清单是否被破坏。
  - 返回只含类别标签与 blocked 标志的结果，不含命中原文；闸门外层包 fail-closed：捕获任何异常即 blocked。
- **Test scenarios:**
  - 含 Luhn 合法卡号的载荷被阻断；卡号不进入返回原因（AE4）。
  - 检测器内部抛异常时返回 blocked 而不是放行（AE5）。
  - 载荷含原始商户/姓名或精确金额数值（整字段或解析数值）时被阻断。
  - 出现封闭清单之外的字段或非法桶/令牌格式时被阻断。
  - 合法投影载荷通过且 hits 为空；精确金额恰为 50、200、1000、5000 等桶边界时正常通过，不触发误拦截。
  - 跨家庭令牌不触发 Luhn/数字正则误判。
- **Verification:** 闸门测试通过，确认所有异常路径均为阻断。

### U3. 规则先行 + LLM 兜底编排与输出校验

- **Goal:** 在同意闸门内对交易执行规则分类，只把低置信度条目投影并送模型，校验模型输出后写入成本标签；闸门命中/异常/输出非法全部落"未知"。
- **Requirements:** R4, R9, R11, R16, R17, R18 (also AE1–AE6)
- **Dependencies:** U1, U2
- **Files:**
  - `server/apps/backend/app/services/bank_statement/rule_classifier.py` (new)
  - `server/apps/backend/app/services/bank_statement/classification.py` (new)
  - `server/apps/backend/app/constants/statement_tags.py` (modify: add model label vocabulary and threshold)
  - `server/packages/domain/consent/audit.py` (modify: add `consent.statement_llm_blocked` event type)
  - `server/tests/backend/services/test_statement_classification.py` (new)
- **Approach:**
  - `RuleClassifier` 协议 + 最小内置关键词规则表；输出短令牌与 0–1 置信度，越界令牌丢弃；按 KTD4 判定高/低置信度。
  - 编排函数接受 `PrivacyGate`、规则分类器、`has_configured_llm` 判定、模型调用可注入回调；`PrivacyGate` 未开启时原样返回。
  - 低置信度条目：家庭无配置 LLM → 落"未知"不调用；否则按 KTD3 投影，经 U2 闸门（命中/异常 → 整批不发送、记一条审计、全部落"未知"），再单次调用模型。
  - 按 KTD8 校验响应并映射为 `cost_tag`/`cost_tag_scores`；`未知`/越界/非法结构不产生标签。
- **Test scenarios:**
  - 规则高置信度条目直接得到对应成本标签，模型调用次数为 0（Covers AE1）。
  - 规则低置信度但家庭未配置 LLM：条目不产生标签，模型调用次数为 0（Covers AE2）。
  - 低置信度且配置 LLM：发送载荷字段封闭且不含原始商户/精确金额（Covers AE3）。
  - 载荷命中 Luhn：模型调用次数为 0，条目落"未知"，产生一条拦截审计事件（Covers AE4）。
  - 闸门抛异常：模型调用次数为 0，条目落"未知"，记录拦截（Covers AE5）。
  - 模型返回越界标签/数量不匹配/非法 confidence：不采用越界标签，整个低置信度批次落"未知"（Covers AE6）。
  - 短令牌映射：`生存/投资/浪费` 分别映射到三条逐字全标签，`未知` 不产生标签（R18）。
  - 模型调用异常/超时：不抛垮批处理，低置信度条目落"未知"。
  - `PrivacyGate` 关闭或同意未授予：零处理、零模型调用。
- **Verification:** 编排单元测试全部通过，覆盖 AE1–AE6 与失败关闭路径。

### U4. Agent 轻量分类端点

- **Goal:** 提供受服务认证保护的 `POST /statement/classify`，用家庭 AI 配置与既有断路器状态选择做单次 LLM 调用，不落盘、不持久化。
- **Requirements:** R4, R9, R10, R12 (also KTD7, KD1)
- **Dependencies:** U3 (contract shared)
- **Files:**
  - `server/apps/agent/routers/statement_classify.py` (new)
  - `server/apps/agent/services/statement_classify.py` (new)
  - `server/apps/agent/app/main.py` (modify: register router)
  - `server/tests/agent/unit/test_statement_classify.py` (new)
- **Approach:**
  - 路由使用 `X-Family-Id` + `verify_service_token`，请求模型字段用 `extra="forbid"` 与严格取值校验强制封闭载荷（独立防线，即使 U2 闸门失效也不放行原始值）：`merchant_token` 匹配 `^mt_[a-z]+$` 且有长度上限，`amount_bucket` 限 KTD4 的十个桶字符串，`month` 匹配 `^\d{4}-\d{2}$`，`candidate_labels` 固定为四词表，`transactions` 有长度上限。
  - 服务经 `BackendClient.get_family_ai_config()` 取 provider，先排除 `circuit_state == "open"`，再用 `_select_stream_run_provider` 复用 `half_open` 探针与 `closed` 选择；无可用 provider 返回空结果。通过 `BackendClient.reset_circuit_success` / `report_circuit_event` 回报调用结果以更新既有三态断路器。
  - 用 `_create_lightweight_llm(..., max_tokens=32 * len(transactions) + 64)` 做单次 `await llm.ainvoke`，system prompt 声明数据不可信并限定输出 JSON 与封闭词表；解析失败/无内容返回空结果。不写文件、不写日志敏感值。后端同步调用通过 `statement_zero_disk._run_agent_call` 包装，避免在事件循环内阻塞。
- **Test scenarios:**
  - 请求含封闭清单之外字段或非法取值（原始商户、卡号形状令牌、精确金额桶）时被 422 拒绝。
  - 家庭无 provider 或 provider 全为 open：返回空结果且不触发 LLM。
  - 选中 provider 时只把最小载荷传入 LLM prompt，prompt 含封闭词表约束。
  - LLM 返回非 JSON / 异常：返回空结果，端点不 500。
  - 端点不需要/不写入任何磁盘或持久化记录。
- **Verification:** agent 相关单元测试通过，确认认证、封闭 schema 与空结果兜底。

### U5. 定时批处理接入与审计

- **Goal:** 把分类接入既有定时账单导入批处理（仅对将通过余额闸门并暂存的账单），复用既有开关/同意/零磁盘闸门，并记录拦截审计。
- **Requirements:** R1, R2, R3, R13, R14, R15 (also AE7)
- **Dependencies:** U3, U4
- **Files:**
  - `server/apps/backend/app/services/statement_zero_disk.py` (modify: optional pre-stage prepare hook before DB savepoint)
  - `server/apps/backend/app/services/statement_import.py` (modify: extract balance/currency staging decision helper; wire classification in `collect_and_stage`)
  - `server/apps/backend/app/services/bank_statement/model_client.py` (new: `has_configured_llm` + agent call wrapper)
  - `server/tests/backend/test_statement_llm_fallback_flow.py` (new)
  - `server/tests/backend/test_statement_scheduler.py` (modify if needed for assertions)
- **Approach:**
  - 在 `process_attachment` 增加可选 prepare 回调，在解析后、DB savepoint 前调用；既有调用方不传时行为不变。
  - `collect_and_stage` 的 prepare 复用余额/币种判定：仅当账单会暂存时才跑分类；分类前 `revalidate_gate`；分类声明依赖 `PrivacyGate` 与家庭偏好 active。
  - `has_configured_llm` 查询 active 且带密钥的 `AIProviderConfig`；调用走 `AgentClient` 的 `/statement/classify`，不可用时落"未知"。
  - 分类结果写入交易字典的 `cost_tag`/`cost_tag_scores`，由既有 `stage_statement` 持久化到 pending 草稿；不新增 API 或单请求触发路径。
- **Test scenarios:**
  - 定时执行均衡账单且配置 LLM：草稿条目带映射后的成本标签，模型只收到封闭载荷（无原始商户/精确金额/卡号）。
  - 开关关闭或同意无效：零模型调用、零草稿（Covers AE7）。
  - 无配置 LLM：低置信度条目落"未知"，零模型调用。
  - 不均衡账单：不调用模型，进入隔离复核。
  - 闸门拦截：草稿条目落"未知"，持久化一条 `consent.statement_llm_blocked` 审计事件，无载荷外发。
  - 处理完成后内存字节被销毁、无临时文件/缓存副本留下。
  - 分类中途同意被撤销：不调用模型，已解析条目落"未知"。
- **Verification:** 定时批处理集成测试通过，既有零磁盘/余额/成本标签/调度测试不回归。

---

## Verification Contract

From `server/`:

- `uv run pytest tests/backend/services/test_statement_privacy_projection.py tests/backend/services/test_statement_pii_gate.py tests/backend/services/test_statement_classification.py tests/backend/test_statement_llm_fallback_flow.py -q`
- `uv run pytest tests/backend/test_statement_*.py tests/backend/services/test_bank_statement_*.py tests/backend/test_statement_scheduler.py tests/backend/test_statement_consent.py tests/packages/domain/test_consent_privacy_lifecycle.py tests/packages/domain/test_consent_service.py -q`
- `uv run pytest tests/agent/unit/test_statement_classify.py -q`
- `uv run ruff check <changed files>` and `uv run ruff format <changed files>`
- `uv run mypy <changed backend paths>`; for agent paths `uv run mypy <changed agent paths> --exclude vendor`

Behavioral exit criteria: AE1–AE7 each have a passing test; no model call occurs in disabled/consent-invalid/high-confidence/gate-blocked paths; no sensitive value appears in payload, logs, or audit events.

---

## Definition of Done

- R1–R18 implemented and traceable to U1–U5; AE1–AE7 covered by named tests.
- Model payload contains exactly the closed fields (merchant token, amount bucket, month, closed label vocabulary) and never raw merchant/name/card/exact amount/statement text.
- PII gate is fail-closed on hit and on internal exception; blocked batches send nothing and record one `consent.statement_llm_blocked` audit event without sensitive detail.
- Model output limited to `{生存, 投资, 浪费, 未知}`; short→full mapping yields the three verbatim labels; `未知` produces no cost tag.
- Classification runs only from the periodic batch after feature switch + consent + balance gate; no per-request trigger and no new switch or table/migration.
- Zero-disk behavior preserved: classification reads only parsed in-memory fields; bytes destroyed on all paths; no local files/cache.
- Changed files pass ruff and mypy; targeted and regression test commands above pass; no abandoned experimental code remains.
