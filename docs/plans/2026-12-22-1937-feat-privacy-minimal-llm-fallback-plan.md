---
title: 隐私最小化 LLM 兜底 - Plan
type: feat
date: 2026-12-22
topic: privacy-minimal-llm-fallback
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-brainstorm
execution: code
---

# 隐私最小化 LLM 兜底

## Requirements Summary

为 LLM 兜底建立隐私最小化机制：规则先行，仅低置信度且已配置 LLM 才调用模型。载荷只允许商户令牌、金额桶、月份与词表{生存,投资,浪费,未知}，不发原文、卡号、姓名或精确金额，且须过失败关闭闸门。功能需开启且用户同意协议才生效，定期执行；账单仅存文件名与 hash，处理后销毁，不留本地。

---

## Goal Capsule

- **Objective:** 用户的账单条目被分类为三个成本标签或"未知"，且在任何情况下，发给 LLM 的数据都无法还原出卡号、姓名、精确金额或原始账单内容——即使模型被投毒或闸门失效，泄露面也被压在允许字段之外。
- **Means:** 规则先行 + 令牌投影载荷 + PIIRedactor 失败关闭闸门。规则分类低置信度且用户已配置 LLM 时才调用模型；载荷是封闭清单的投影而非原始文本的裁剪。
- **Product authority:** 家庭级。该机制由家庭级开关与同意租约门控，作用于家庭级定期导入批次。
- **Open blockers:** 无。低置信度阈值、金额桶边界、商户令牌作用域的具体取值属规划决定（见 Outstanding Questions）。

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
- R11. 失败关闭：任一检测命中、或闸门自身异常，则相关条目不发送、落"未知"，并记录一次拦截事件。 (Governs KD3)
- R12. 绝不发送原始文档内容、PDF 字节、卡号、姓名或精确金额。 (Governs KD3)

**数据生命周期**

- R13. 开启后，从用户邮箱下载的账单文件仅记录文件名和hash：不保留任何可还原账单内容的本地副本。 (Governs KD5)
- R14. 处理记录后销毁：解析与分类完成后，账单字节与中间产物即被清除，成功与失败路径皆然。 (Governs KD5)
- R15. 不要在本地留存：处理后本机不存在账单文件、渲染图或缓存副本。 (Governs KD5)

**标签体系**

- R16. 标签名逐字使用："生存成本：体面活着的底线"、"投资成本：未来能变现的种子"、"浪费成本：为情绪买单"。 (Governs KD4)
- R17. "未知"是唯一兜底标签：用于规则低置信度但未调用模型、或被闸门拦截的条目；它不属于三个成本标签。 (Governs KD4)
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
  - **Outcome:** 每个条目得到三个成本标签之一或"未知"。
- F2. 闸门拦截路径
  - **Trigger:** 投影后的载荷命中 Luhn 卡号、姓名、精确金额或原始文本检测，或闸门异常（R11）。
  - **Steps:** 不发送请求；条目落"未知"；记录一次拦截事件；继续处理其余条目。
  - **Outcome:** 该条目不调用模型，无任何载荷离开本机。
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

- 规则层/本地模型层的具体编写与阈值调优（本方案只约束调用边界与载荷形状）。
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

- **Q1. Resolve Before Planning:** 商户令牌的作用域是每家庭独立还是全局稳定？本方案默认按每家庭独立令牌（避免跨家庭商户关联泄露）；若需跨家庭一致性，须由规划显式决定并评估泄露面。
- **Q2. Deferred to Planning:** 低置信度阈值、金额桶边界、模型提供方与重试策略（是否复用既有三态断路器 `docs/solutions/architecture-patterns/three-state-circuit-breaker-with-cascade-retry-2026-05-20.md`）的具体取值。

### Sources

- `server/apps/agent/skills/builtin/public/import-parse/SKILL.md` — import-parse 流程、文档内容视为不可信数据。
- `server/apps/agent/routers/import_parse.py`、`server/apps/agent/services/import_parse_service.py` — 现有解析与分类调用。
- `server/tests/backend/unit/test_mcp_session.py:120` — `category_hint` 白名单、无匹配即跳过的先例。
- `server/apps/backend/app/services/ai_result_parser.py` — `json_repair` 修复模型输出（越界标签治理参考）。
- `.claude/skills/deerflow-agent-dev/references/deerflow/backend/` — `pii_redaction_middleware` 含 Luhn 卡号校验（PIIRedactor 闸门候选）。
- `docs/solutions/architecture-patterns/three-state-circuit-breaker-with-cascade-retry-2026-05-20.md` — 级联重试与瞬时/永久拆分。
- 外部先例: `Hybrid-GenAI-Transaction-Categorization`（规则 → 本地模型 → 仅低置信度走 LLM）、`bankstatementparser`（每行置信度）。
- `/tmp/compound-engineering-501/ce-ideate/04870fa8/grounding-summary.md` — 本想法采用的仓库事实汇总。
