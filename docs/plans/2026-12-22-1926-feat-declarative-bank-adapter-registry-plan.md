---
title: 声明式银行适配器注册表与黄金夹具一致性 - Plan
type: feat
date: 2026-12-22
topic: declarative-bank-adapter-registry-fixtures
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-brainstorm
execution: code
---

# 声明式银行适配器注册表与黄金夹具一致性 - Plan

## Requirements Summary

将多银行账单解析从"每家银行一套解析代码"收敛为"每家银行一份声明式配置 + 通用解释器执行"：配置只含 From/Subject 正则、列映射、日期与数字格式、zip 嵌套、OCR、打开密码引用，新增银行 = 数据 + 黄金夹具；文件魔法字节兼作适配器路由信号。隐私是硬约束：给模型的数据尽可能精简且不泄露用户隐私；功能需开启才生效并定期执行；需用户同意隐私协议；开启后从邮箱下载的账单文件仅记录文件名与 hash，处理记录后销毁、不在本地留存。分类标签逐字使用"生存成本：体面活着的底线"、"投资成本：未来能变现的种子"、"浪费成本：为情绪买单"。

## Goal Capsule

**Objective.** 让系统能通过"一份数据 + 一份黄金夹具"新增一家银行的支持，而不必为每家银行新写解析代码；同时让解析在声明式配置驱动下可预测、可回归、可审计，并把隐私数据生命周期约束作为不可绕过的硬约束。

**Means.** 建立声明式银行适配器注册表：每家银行的识别与解析规则（From/Subject 正则、列映射、日期/数字格式、zip 嵌套、OCR、打开密码引用）以数据形式声明，由通用解释器执行；黄金夹具作为每家银行解析结果的基准与回归护栏；文件魔法字节（`%PDF-`、PK zip 头等）作为路由到正确适配器的信号。

**Product authority.** 本次聚焦"声明式适配器注册表 + 通用解释器 + 黄金夹具一致性"。邮箱接入与凭据管理、调度采集生命周期（开启/同意/定期执行/完整调度实现）、分类级联（规则→本地模型→LLM）属于相邻工作区，不在本次范围；它们以"已存在或另行规划"为前提被引用。Wave A 仍交付最小文件名+hash 记录、纯内存无本地留存不变量（U5）与三个逐字分类标签常量（U6），以便相邻工作区接入。

**Resolved blockers.** OQ1（格式复杂度边界）与 OQ2（夹具来源）已在 Planning Contract 决议：单一通用解释器按配置声明的 `content_formats ⊆ {pdf_table, csv, xlsx, zip}`（每家银行可声明多种）执行，OCR 与加密 PDF 仅声明不实装（见 KTD3/KTD6）；夹具为合成样例（Wave A 无真实/测试邮箱，见 KTD5）。

**Execution profile.** 单 PR。Wave A 仅离线/夹具验证：不接入真实 IMAP、不用测试邮箱、不连任何真实邮箱；仅合成样例与黄金夹具。

**Finish & ship.** 由 `ce-work` 实现、`ce-code-review` 复核；不提交/不合并，直到用户明确指示。

## Product Contract

### Summary

在既有导入闭环之外，新增一份声明式的银行适配器注册表与通用解释器：每家银行一份配置数据 + 一份黄金夹具，新增银行无需改解析代码；配置按银行声明 From/Subject 正则、列映射、日期/数字格式、zip 嵌套、OCR 与打开密码引用，通用解释器按配置执行，文件魔法字节用于把文件路由到对应适配器。隐私约束在采集与模型输入侧硬落地。

### Problem Frame

现有导入闭环对多银行账单的解析能力是"每家银行一个解析器"的形态：新增一家银行需要写新解析代码、改代码结构、维护一套专属逻辑，解析规则与代码耦合，难以单独回归与审计。而真实世界银行账单格式差异极大——有纯表格 PDF、有需要 OCR 的扫描件、有 zip 嵌套包、有带打开密码的加密 PDF——若解析逻辑与格式耦合在代码里，则支持银行数每增加一家，维护成本与回归风险同步上升，且解析正确性缺乏逐银行的可复现基准。同时，邮箱来源的文件比用户手动上传更不可信，若没有"按声明式配置 + 魔法字节路由"的确定性解析路径，就无法在不泄露用户隐私的前提下保证解析的可预测性与可回归性。

### Key Decisions

- **配置是数据，不是代码。** 每家银行的解析规则以声明式配置数据表达，通用解释器按配置执行；新增银行 = 新增一份配置 + 一份黄金夹具，不修改解释器代码。`Governs R1, R2, R3`
- **魔法字节兼作路由信号。** 文件路由不以扩展名、文件名或 From/Subject 文本为准，而以文件内容魔法字节（如 `%PDF-`、PK zip 头）为主信号，From/Subject 正则作为辅助路由信号。`Governs R4, R5`
- **黄金夹具是逐银行回归基准。** 每家银行至少一份黄金夹具，作为该银行解析结果的基准与回归护栏；新增银行必须先有夹具才有解析输出。`Governs R6`
- **隐私约束是硬约束而非建议。** 模型输入最小化、仅记文件名+hash、处理后销毁、不本地留存、功能需开启才生效、需用户同意隐私协议。这些不是可选项。`Governs R7, R8, R9, R10, R11, R12, R13`
- **打开密码引用而非明文。** 配置中打开密码以"引用"形式存在，不把明文密码写进配置文件或模型输入。`Governs R3`

### Requirements

**声明式适配器注册表与通用解释器**

- R1. 存在一份声明式银行适配器注册表，其中每家银行对应一条声明式配置；配置内容由数据承载，不由解析代码内联。
- R2. 每家银行的声明式配置至少声明：发件人/主题正则、列映射、日期格式、数字格式、zip 嵌套层级、是否启用 OCR、打开密码引用；通用解释器按这些配置执行解析。
- R3. 打开密码在配置中只能以引用形式存在（引用某个安全存储条目），不得在配置数据、解析日志或模型输入中出现明文密码。
- R4. 文件到适配器的路由以文件内容魔法字节为主要信号（如 `%PDF-`、PK zip 头），From/Subject 正则仅作为辅助信号；扩展名或文件名不作为路由依据。
- R5. 路由解析为"确定性"：给定同一输入文件与同一份配置，解释器始终产出同一结果；解析失败时给出可定位到配置项与银行的原因，而非静默降级。
- R6. 每家受支持银行至少持有一份黄金夹具，作为该银行解析结果正确性的基准；新增银行时黄金夹具先于或同步于其解析输出存在。

**隐私与数据生命周期（硬约束）**

- R7. 给模型的数据要尽可能精简，不能泄露用户隐私。
- R8. 功能需要开启才能生效。
- R9. 定期执行。
- R10. 需要用户同意隐私协议。
- R11. 开启后，从用户邮箱下载的账单文件仅记录文件名和hash。
- R12. 处理记录后销毁。
- R13. 不要在本地留存。

**分类标签体系**

- R14. 交易分类标签名逐字使用："生存成本：体面活着的底线"、"投资成本：未来能变现的种子"、"浪费成本：为情绪买单"；不得改写、简写、翻译或增删。

### Key Flows

**F1. 文件到适配器的路由与解析（主路径）**

- **Trigger:** 功能已开启且用户已同意隐私协议，调度按定期节奏触发票据文件采集。
- **Steps:** 采集邮箱账单文件 → 仅记录文件名与 hash（R11），不留存文件本体（R13）→ 读取文件魔法字节（R4）→ 以魔法字节为主信号、From/Subject 正则为辅信号路由到对应银行适配器（R5）→ 通用解释器按该银行声明式配置执行解析（R2）→ 解析结果与黄金夹具比对（R6）。
- **Covers R2, R4, R5, R6, R11, R13.**

**F2. 新增一家银行的支持**

- **Trigger:** 用户需要支持一家新银行。
- **Steps:** 构造该银行的合成样例文件 → 提取 From/Subject 正则与列映射、日期/数字格式、zip/OCR/打开密码引用 → 写入声明式配置（R1, R2）→ 生成并固化该银行黄金夹具（R6）→ 以夹具验证配置解析输出一致。
- **Covers R1, R2, R6.**

**F3. 打开密码的引用与解析**

- **Trigger:** 某银行账单文件为带打开密码的加密 PDF。
- **Steps:** 从配置读取打开密码引用（R3）→（Wave A 到此为止：安全存储解析与解密由 A4 延后引擎提供）→ 从安全存储解析出密码 → 用于解密该文件 → 解密后的内容进入解析；密码本身不写入配置明文、不进入模型输入（R3, R7）。
- **Covers R3, R7.**

### Acceptance Examples

- AE1. **When** 一家新银行需要支持，**then** 无需修改通用解释器代码，仅新增一份声明式配置与一份黄金夹具即完成接入（Covers R1, R2, R6）。
- AE2. **When** 一个账单文件的扩展名是 `.pdf` 但内容是 zip 包（PK 头），**then** 系统按魔法字节路由到 zip 处理适配器，而非按扩展名误判为 PDF（Covers R4）。
- AE3. **When** 解析结果需要调用模型辅助分类，**then** 送模型的内容被裁剪为完成分类所需的最小字段集，且不含打开密码或账单原文全文（Covers R7）。
- AE4. **When** 某份配置的打开密码为引用形式，**then** 配置文件、解析日志与模型输入中均不出现明文密码（Covers R3）。
- AE5. **When** 功能未开启或用户尚未同意隐私协议，**then** 采集与解析完全不执行、不产生任何解析产物（Covers R8, R10）。
- AE6. **When** 某笔交易被分类为情绪性消费，**then** 其标签文本逐字为"浪费成本：为情绪买单"（Covers R14）。

### Success Criteria

- 支持银行数每增加一家，通用解释器代码零改动（仅配置与夹具新增）。
- 每家受支持银行均存在黄金夹具，且对合成样例的解析结果与夹具一致（R6）。真实样例验证在生产启用前由相邻工作区完成。
- 采集侧不存在任何账单文件本体的本地留存，仅存文件名与 hash。
- 配置、日志与模型输入中均无明文打开密码。
- 三个标签名在库中与界面上均为逐字原文，未出现任何改写形态。

### Scope Boundaries

**Deferred for later（本工作区明确不做）**

- 邮箱接入与凭据管理：IMAP/POP3 收件、只读拉取策略、加密凭据存储、OAuth 授权流程。
- 调度采集生命周期：开启开关、隐私协议同意、定期触发、仅记文件名+hash、处理后销毁、不本地留存的完整调度实现。
- 分类级联完整实现：规则→本地模型→LLM 的三级降级、置信度阈值、低置信度上抛的完整策略。
- 余额对账自校验（期初 + 收入 − 支出 == 期末）的一致性断言。
- 逐家庭定时任务的可视化管理界面。

**Wave A 覆盖的验收项**

- AE5（功能未开启或未同意隐私协议则不解析）由 Wave A 的解析入口以 deny-by-default 闸门强制：`interpret()` 必须收到一个证明"已开启且已同意"的 `PrivacyGate`，缺省即拒绝（R8, R10）。采集侧的开启开关与隐私协议存储仍属相邻工作区；闸门只定义并校验这份证明，不实现它们。
- R9（定期执行）仍由相邻工作区的调度实现。

**Still to decide**

- 无（OQ1/OQ2 已在 Planning Contract 决议，见 KTD3/KTD5）。

### Dependencies / Assumptions

**Assumptions（标注，非用户确认）**

- A1. 假设采集侧基础设施（邮箱接入、凭据加密存储、调度触发）已由相邻工作区提供或另行规划，本方案只消费其产出的文件名与 hash。
- A2. 假设既有导入闭环（预览/确认/30 天回滚）可承载解析产物，本方案只定义"解析出什么"，不定义确认与落库路径。
- A3. 假设声明式配置以可版本化、可校验的数据形态存在（如结构化配置文档或数据库记录），而非硬编码，使配置可被黄金夹具回归测试。
- A4. 假设 OCR 与打开密码的解密能力由基础库提供，本方案只声明"是否启用"与"密码引用"，不实现解密引擎本身。

**Dependencies**

- 既有 `draft_imports` 表与预览/确认/回滚闭环。
- 既有调度轮询作业（按家庭周期触发、AI 主开关关闭时跳过）。
- 既有魔法字节校验与安全事件记录能力（内容而非扩展名校验、`%PDF-` 与 PK zip 头识别）。
- 隐私协议同意记录（当前仓库无同意记录模型，需新增或复用既有同意载体）。

### Outstanding Questions

- OQ1. **Resolved** — 边界定为单一通用解释器 + 配置声明的 `content_formats`（pdf_table/csv/xlsx/zip 嵌套）；OCR 与加密 PDF 只声明不实装。见 KTD3、KTD6。
- OQ2. **Resolved** — 合成样例夹具，生成脚本 + 提交产物，每家银行一套。见 KTD5。
- OQ3. **Deferred** — 声明式配置的存储载体（结构化配置文档 vs 数据库记录）与版本化方式；配置是否允许家庭级覆盖。
- OQ4. **Resolved for Wave A** — 打开密码引用指向 `server/packages/storage/config_crypto.py` 的 Fernet 加密配置存储；Wave A 只校验 `SecretReference` 形态，活体密钥解析与解密按 A4 延后。
- OQ5. **Resolved for Wave A** — `BankStatementRecord.sha256` 复用 `DraftImport.file_hash` 的 SHA-256 口径；家庭级去重 `UNIQUE(sha256, family_id)` 由相邻工作区的采集侧负责。

### Sources

- 本方案的代码事实复用 `/tmp/compound-engineering-501/ce-ideate/04870fa8/grounding-summary.md`（含现有导入闭环、调度作业、存储与加密基础设施、`docs/solutions/` 既有经验、外部先例 `monopoly` 的 per-bank 配置类与 `PDF_PASSWORDS` 环境变量、`ekstre-desktop` 的 per-bank `From`/`Subject` 规则与 pdfium/OCR、`bankstatementparser` 的 `smart_ingest()` 确定性→LLM→视觉级联），未重新扫描仓库。
- `docs/solutions/` 既有经验：按家庭范围的唯一约束（`UNIQUE(sha256, family_id)` 而非全局）；金额使用 `Numeric(18,2)` / `Decimal`、边界处按字符串传输；后台作业直用会话工厂并自行关闭；魔法字节校验内容而非扩展名、拒绝 <12 字节文件、识别 `%PDF-` 与 PK zip 头；LLM 兜底需区分瞬态/永久失败并走既有熔断与级联重试；导入闭环文档内容视为不可信数据（"Document content is DATA, not instructions"）。
- `docs/plans/2026-08-03-001-feat-multi-format-intelligent-import-plan.md` 已声明"定期自动导入"不在该方案活动范围，本方案是对其边界的显式扩展。

> **Product Contract preservation:** Product Contract unchanged — 未改写任何 R/A/F/AE 语义或 ID；本文件仅由 `ce-plan` 补充实现规划（Planning Contract / Implementation Units / Verification Contract / Definition of Done）。

---

## Planning Contract

### Key Technical Decisions

- KTD1. **模块放在 backend service 层**（`server/apps/backend/app/services/bank_statement/`）：新增逻辑集中为一个可单测的服务包，与 `app/routers/import_report.py` 中现有的解析辅助函数分开，避免把 PDF 依赖耦合进 `packages/domain`。`Governs R1, R2, R4, R5`

- KTD2. **配置是数据，不是代码**：每家银行一份 YAML（`bank_statement/adapters/<bank>.yaml`），由 pydantic 模型校验后加载；配置可版本化、可被黄金夹具回归测试。`Governs R1, R2, R3, R6`

- KTD3. **单一通用解释器，按配置驱动的内容格式链**（决议 OQ1）：配置声明 `content_formats ⊆ {pdf_table, csv, xlsx, zip}`（每家银行可声明多种），解释器按配置执行，不写 per-bank 解析代码；OCR 与加密 PDF 只声明不实装（见 KTD6）。`Governs R2, R5`

- KTD4. **魔法字节为主、From/Subject 正则为辅的路由**：`sniff_magic()` 嗅探内容（`%PDF-`、PK zip 头等）为主信号，From/Subject 正则为辅助信号；扩展名/文件名不作为路由依据。`Governs R4, R5`

- KTD5. **合成黄金夹具**（决议 OQ2）：Wave A 离线/夹具验证，无真实/测试邮箱；夹具由 `scripts/build_bank_statement_fixtures.py` 生成并提交，作为每家银行解析结果的回归基准；每家银行先有夹具才有解析输出。`Governs R6`

- KTD6. **OCR 与打开密码引擎按 A4 延后**：配置声明 `ocr.enabled` 与 `password_reference` 并做无明文校验；若文件确实需要未提供的引擎，解释器抛出可定位到配置项与银行的错误（R5），而非静默降级。`Governs R3, R5`

### High-Level Technical Design

```mermaid
flowchart TB
    A[文件字节 + 邮件头 From/Subject] --> B{sniff_magic 魔法字节}
    B -->|PK zip 头| C[解压 zip 按 zip_nesting 递归]
    B -->|PDF 且 ocr.enabled| K[OCR 引擎 延后 A4 抛可定位错误]
    B -->|%PDF- 且未启用 OCR| D{password_reference?}
    D -->|是| E[解密引擎 延后 A4 抛可定位错误]
    D -->|否| F[pdfplumber 提取文本表]
    B -->|CSV/XLSX| G[openpyxl/csv 提取行]
    C --> H[列映射 + 日期/数字格式规范化]
    F --> H
    G --> H
    H --> I[规范化交易行]
    I --> L[黄金夹具比对]
    L --> M[解析结果]
```

（方向性设计草稿，非实现规范。）

### Assumptions

- A1. 采集侧基础设施（邮箱接入、凭据加密、调度触发）由相邻工作区提供或另行规划，本方案只消费其产出的文件名与 hash。
- A2. 既有导入闭环（预览/确认/30 天回滚）可承载解析产物，本方案只定义"解析出什么"，不定义确认与落库路径。
- A3. 声明式配置以可版本化、可校验的数据形态（YAML 配置文档）存在，而非硬编码，使配置可被黄金夹具回归测试。
- A4. OCR 与打开密码的解密能力由基础库提供，本方案只声明"是否启用"与"密码引用"，不实现解密引擎本身。
- A5. Wave A 仅为离线/夹具验证：不接入真实 IMAP、不用测试邮箱、不连任何真实邮箱；仅用合成样例与黄金夹具。

### Implementation Constraints

- 模块只从内存 `bytes` 解析，不把账单文件或原文写入磁盘（R11, R13）。
- 配置与日志中不出现明文打开密码（R3, AE4）。
- 模型输入裁剪为分类所需最小字段集，不含账单原文全文（R7, AE3）。
- 每个受支持银行至少一份黄金夹具，夹具先于或同步于解析输出存在（R6）。

---

## Implementation Units

### U1. 声明式适配器注册表：配置 schema 与加载器

- **Goal:** 建立声明式银行适配器配置的数据模型与加载/校验逻辑，使每家银行一份配置即可被通用解释器消费，无需解析代码内联。
- **Requirements:** R1, R2, R3
- **Dependencies:** 无
- **Files:**
  - `server/apps/backend/app/services/bank_statement/registry.py`（新建）
  - `server/apps/backend/app/services/bank_statement/errors.py`（新建）
  - `server/apps/backend/app/services/bank_statement/adapters/sample_bank.yaml`（新建，示例配置）
  - `server/apps/backend/app/services/bank_statement/adapters/sample_zip_bank.yaml`、`sample_xlsx_bank.yaml`、`sample_pdf_twin_a.yaml`、`sample_pdf_twin_b.yaml`（新建，合成配置集）
  - `server/apps/backend/app/services/bank_statement/__init__.py`（新建）
  - `server/tests/backend/services/test_bank_statement_registry.py`（新建）
- **Approach:**
  - 用 pydantic v2 `BaseModel` 定义 `BankAdapterConfig`，字段按 R2：`bank_id`、`display_name`、`from_pattern`、`subject_pattern`、`column_mapping`、`date_format`、`number_format`、`zip_nesting`、`ocr`（`enabled` + 可选 `engine` 引用）、`password_reference`（仅引用）、`content_formats`（列表，每家银行可声明多种）、`magic_signatures`。
  - `load_registry(config_dir) -> list[BankAdapterConfig]` 读取目录下 YAML，`model_validate` 校验；要求 `bank_id` 唯一、必填字段非空。
  - `password_reference` 必须是 `SecretReference`（`store` + `key`）类型，`store` 限制为白名单值，禁止裸字符串/明文；含明文密码的配置在校验时抛 `AdapterConfigError`（R3, AE4）。
  - `errors.py` 定义 `AdapterError` 基类与 `AdapterConfigError`、`AdapterExecutionError`、`AdapterRoutingError`，带 `bank_id`/`config_path`/`reason` 可定位字段（R5）。
  - 随模块交付的合成适配器配置（`adapters/` 目录，均无真实银行数据）：
    - `sample_bank.yaml`（`sample_bank`）：纯表格 PDF + CSV，主夹具对象。
    - `sample_zip_bank.yaml`（`sample_zip_bank`）：`content_formats: [zip]` + `zip_nesting: 1`，供 U3/U4 嵌套夹具。
    - `sample_xlsx_bank.yaml`（`sample_xlsx_bank`）：`content_formats: [xlsx]`。
    - `sample_pdf_twin_a.yaml` / `sample_pdf_twin_b.yaml`：同声明 `pdf_table`，供 U2 的 From/Subject 消歧与 AE1 的"仅新增配置+夹具"回归。
- **Patterns to follow:** `server/apps/backend/app/services/file_validation.py` 的服务层组织；`server/apps/backend/app/constants/currency.py` 的模块级常量风格；pydantic v2 `ConfigDict`/`field_validator`（server/AGENTS.md §Patterns）。
- **Test scenarios:**
  - 合法 YAML 配置可被加载并校验通过。
  - 缺失必填字段（如 `column_mapping`）时抛 `AdapterConfigError`，原因可定位到字段。
  - `bank_id` 重复时抛 `AdapterConfigError`。
  - 配置含明文密码（`password_reference` 为裸字符串或配置含 `password` 键）时被拒绝，异常信息不含密码值（Covers AE4）。
  - `password_reference` 为 `SecretReference(store, key)` 形式时通过校验。
- **Verification:** `uv run pytest tests/backend/services/test_bank_statement_registry.py -v` 通过；`uv run ruff check apps/backend/app/services/bank_statement/registry.py` 无告警。

### U2. 魔法字节路由与适配器选择

- **Goal:** 以文件内容魔法字节为主信号、From/Subject 正则为辅信号，把文件确定性路由到对应银行适配器；扩展名不作为路由依据。
- **Requirements:** R4, R5
- **Dependencies:** U1
- **Files:**
  - `server/apps/backend/app/services/bank_statement/router.py`（新建）
  - `server/tests/backend/services/test_bank_statement_router.py`（新建）
- **Approach:**
  - `sniff_magic(data: bytes) -> MagicSignal`：识别 `%PDF-`（PDF）、PK zip 头（`PK\x03\x04`）、CSV 文本、XLSX（zip 内含 `[Content_Types].xml`）与 unknown；拒绝 `<12` 字节文件（对齐既有魔法字节校验惯例）。
  - `route_adapter(data, from_header, subject_header, configs) -> BankAdapterConfig`：先按 `magic_signatures` 匹配内容信号；若唯一命中即路由；若内容信号无法区分（如同格式多银行），再用 From/Subject 正则辅助；均不命中时抛 `AdapterRoutingError`（R5），不静默降级。
  - 路由确定性：给定同一输入与同一配置集，始终返回同一适配器。
- **Patterns to follow:** `server/apps/backend/app/services/file_validation.py` 的魔法字节嗅探（`MAGIC_BYTES`、`detect_image_format`）；`import_report.py` 的 `_validate_magic_bytes`。
- **Test scenarios:**
  - 扩展名 `.pdf` 但内容为 PK zip 头时，按魔法字节路由到 zip 适配器，不按扩展名误判为 PDF（Covers AE2）。
  - `%PDF-` 内容路由到 PDF 适配器。
  - 同格式多银行时，From/Subject 正则命中唯一银行。
  - 无法匹配任何银行时抛 `AdapterRoutingError`，原因可定位。
  - 同一输入重复调用返回同一适配器（确定性）。
  - 文件 `<12` 字节时抛 `AdapterRoutingError`。
- **Verification:** `uv run pytest tests/backend/services/test_bank_statement_router.py -v` 通过；`uv run ruff check apps/backend/app/services/bank_statement/router.py` 无告警。

### U3. 通用解释器与提取器

- **Goal:** 按银行声明式配置执行解析：把文件字节经配置声明的格式链（pdf_table / csv / xlsx / zip 嵌套）提取并规范化为交易行，产出确定性结果。
- **Requirements:** R2, R5
- **Dependencies:** U1, U2
- **Files:**
  - `server/apps/backend/app/services/bank_statement/interpreter.py`（新建）
  - `server/apps/backend/app/services/bank_statement/extractors.py`（新建）
  - `server/tests/backend/services/test_bank_statement_interpreter.py`（新建）
- **Approach:**
  - `interpret(data: bytes, adapter: BankAdapterConfig) -> ParsedStatement`：按 `content_formats` 分派到对应提取器；`zip` 格式按 `zip_nesting` 递归解包（内存 IO），解包后对内部文件继续按各自格式提取。
  - 对不可信 zip 输入施加内存预算：输入大小与累计解压字节/条目数上限，超限抛 `AdapterExecutionError`。
  - 提取器返回原始行（`list[dict]`），经 `column_mapping` 映射、`date_format`/`number_format` 规范化（`Decimal`/`datetime.strptime`）为标准化交易行（`ParsedTransaction`）。
  - 若配置声明 `password_reference` 或 `ocr.enabled` 而对应引擎未提供（Wave A 延后），抛 `AdapterExecutionError`，原因含 `bank_id` 与配置项（R5），绝不静默降级。
  - `ParsedStatement` 只含规范化交易行与 `source`，不携带原始账单字节或原文；采集侧以内存 bytes 临时传入 `interpret()`，调用结束后丢弃该 bytes（R11, R13）。
  - 结果携带 `source`（bank_id、content_formats、magic_signal、row_count）与 `parsed_at`。
- **Patterns to follow:** `import_report.py` 的 `_extract_pdf_text`（pdfplumber）、`_extract_excel_to_text`（openpyxl/csv）；server/AGENTS.md 金额 `Decimal`/字符串边界；`packages/domain` 的纯函数风格。
- **Test scenarios:**
  - 纯表格 PDF 按配置列映射解析出正确交易行（happy path）。
  - CSV 按配置解析出正确交易行；XLSX 同。
  - zip 嵌套：外层 zip 解包后，内部 PDF/CSV 按各自内容格式解析；`zip_nesting=0` 时不递归（edge case）。
  - 日期格式 `%Y-%m-%d` 与数字格式（含千分位、货币符号）正确规范化。
  - 配置声明 `password_reference` 而引擎未提供时抛 `AdapterExecutionError`，原因含 bank_id 与配置项（Covers R5）。
  - 配置声明 `ocr.enabled=true` 而引擎未提供时抛 `AdapterExecutionError`。
  - 同一输入重复调用返回相同结果（确定性，Covers R5）。
  - 高压缩嵌套 zip 夹具超出解压预算时抛 `AdapterExecutionError`。
  - 解析返回的 `ParsedStatement` 不含原始账单字节或原文（Covers R11, R13）。
- **Verification:** `uv run pytest tests/backend/services/test_bank_statement_interpreter.py -v` 通过；`uv run ruff check apps/backend/app/services/bank_statement/interpreter.py apps/backend/app/services/bank_statement/extractors.py` 无告警。

### U4. 黄金夹具一致性

- **Goal:** 为每家受支持银行建立合成黄金夹具，作为解析结果正确性的基准与回归护栏；新增银行必须先有夹具才有解析输出。
- **Requirements:** R6
- **Dependencies:** U3
- **Files:**
  - `server/tests/backend/fixtures/bank_statements/`（新建，含样例文件 + 期望 JSON）
  - `server/tests/backend/services/test_bank_statement_fixtures.py`（新建）
  - `server/scripts/build_bank_statement_fixtures.py`（新建，夹具生成器）
- **Approach:**
  - `build_bank_statement_fixtures.py` 用 `pymupdf`（生成纯表格 PDF）、`openpyxl`/`csv`（CSV/XLSX）、`zipfile`（嵌套 zip）生成确定性样例文件，并写对应期望 JSON（解析结果基准）。
  - 夹具为合成样例（Wave A 无真实/测试邮箱），每家银行至少一份；夹具文件与期望 JSON 一并提交（golden），供回归比对。
  - `test_bank_statement_fixtures.py` 加载注册表 + 生成夹具，断言 `interpret()` 输出与期望 JSON 一致（R6）；新增银行需同步新增夹具。
- **Patterns to follow:** `server/tests/agent/golden/` 的 golden 测试组织；pytest `tmp_path` 生成/比对。
- **Test scenarios:**
  - 对合成 PDF 夹具，`interpret()` 输出与期望 JSON 一致（Covers R6）。
  - 对合成 CSV 夹具，输出与期望 JSON 一致。
  - 对合成 zip 嵌套夹具，输出与期望 JSON 一致。
  - 修改期望 JSON 或样例文件导致断言失败（回归护栏生效）。
- **Verification:** `uv run pytest tests/backend/services/test_bank_statement_fixtures.py -v` 通过；`uv run python scripts/build_bank_statement_fixtures.py` 可重新生成且结果一致（幂等）。

### U5. 隐私生命周期：记录、密码引用、模型输入最小化、不本地留存

- **Goal:** 把 Wave A 可强制的隐私不变量落地：仅记文件名+hash、密码只以引用形式出现且解析路径不泄漏明文、模型输入裁剪为白名单字段、解析产物不携带账单原文。
- **Requirements:** R3, R7, R8, R10, R11, R13（R12 的"处理后销毁"由相邻工作区的采集生命周期实现，本单元不声称覆盖）
- **Dependencies:** U1, U3
- **Files:**
  - `server/apps/backend/app/services/bank_statement/record.py`（新建）
  - `server/apps/backend/app/services/bank_statement/password_resolver.py`（新建，仅协议 + 测试替身）
  - `server/apps/backend/app/services/bank_statement/model_payload.py`（新建）
  - `server/apps/backend/app/services/bank_statement/gate.py`（新建，deny-by-default 闸门）
  - `server/tests/backend/services/test_bank_statement_privacy.py`（新建）
  - `server/tests/backend/services/test_bank_statement_gate.py`（新建）
- **Approach:**
  - `record.py`：`BankStatementRecord`（dataclass）仅含 `source_filename` + `sha256`（R11）；`hash_bytes(data) -> str` 计算 SHA-256（口径与 `DraftImport.file_hash` 一致，见 OQ5）；该类是采集侧与解析侧之间传递的最小记录（R11, R13）。
  - `password_resolver.py`：定义 `PasswordResolver` 协议（`resolve(SecretReference) -> str | None`）与测试用 `StaticPasswordResolver`；生产侧 `StorePasswordResolver` 随 A4 的密钥存储一起延后，Wave A 不交付无法工作的生产实现。协议的存在只为让"解析出的明文不进入日志/载荷"这条不变量可被测试证明。
  - `gate.py`：`PrivacyGate` 只在 `PrivacyGate.enable(consent_granted=True)` 显式声明同意后可用；`interpret()` 必须收到该闸门，缺省（None）即拒绝并抛 `PrivacyGateError`，不产生任何解析产物（R8, R10, AE5）。
  - `model_payload.py`：`to_model_payload(transactions, context) -> dict` 输出为**闭合白名单**字段（`date`、`amount`、`currency`、`counterparty`）；自由文本 `notes` 与账单原文不进入载荷；`context` 中非白名单键一律丢弃（R7, AE3）。
  - 隐私不变量测试：以哨兵密码证明解析路径不泄漏明文（R3, AE4）；载荷不含账单原文（AE3）；解析产物与记录不含原始字节（R11, R13）。
- **Patterns to follow:** `server/apps/backend/app/services/ai_crypto.py` 的加密隔离；`server/packages/storage/config_crypto.py` 的 Fernet 引用模式（不写明文）；`UNIQUE(sha256, family_id)` 每家庭去重（见 docs/solutions）。
- **Test scenarios:**
  - `BankStatementRecord` 只含 `source_filename` 与 `sha256`，不含文件内容（Covers R11）。
  - `hash_bytes` 对同一输入返回同一 SHA-256，对不同输入返回不同值。
  - `to_model_payload` 输出仅含白名单字段；含完整账单原文行的 `context`/`notes` 输入只产生白名单字段（Covers AE3, R7）。
  - 用返回哨兵密码的测试 resolver 走一遍解析路径，哨兵值不出现在捕获的日志、`AdapterExecutionError` 消息或 `to_model_payload` 输出中（Covers AE4, R3）。
  - `interpret()` 返回的 `ParsedStatement` 与 `BankStatementRecord` 均不含原始账单字节（Covers R11, R13）。
  - 未传入闸门时 `interpret()` 拒绝并抛 `PrivacyGateError`，不产生解析产物（Covers AE5）。
  - 闸门存在但未开启或未同意时同样拒绝；同意缺失时 `PrivacyGate.enable(consent_granted=False)` 直接报错。
  - 闸门开启后 `interpret()` 正常返回交易行。
- **Verification:** `uv run pytest tests/backend/services/test_bank_statement_privacy.py tests/backend/services/test_bank_statement_gate.py -v` 通过；`uv run ruff check apps/backend/app/services/bank_statement/record.py apps/backend/app/services/bank_statement/password_resolver.py apps/backend/app/services/bank_statement/model_payload.py apps/backend/app/services/bank_statement/gate.py` 无告警。

### U6. 分类标签常量（逐字原文）

- **Goal:** 固化三个成本分类标签的逐字原文，防止任何改写/简写/翻译/增删。
- **Requirements:** R14
- **Dependencies:** 无
- **Files:**
  - `server/apps/backend/app/services/bank_statement/constants.py`（新建）
  - `server/tests/backend/services/test_bank_statement_constants.py`（新建）
- **Approach:**
  - 定义 `COST_TAG_SURVIVAL = "生存成本：体面活着的底线"`、`COST_TAG_INVESTMENT = "投资成本：未来能变现的种子"`、`COST_TAG_WASTE = "浪费成本：为情绪买单"`，以及 `COST_TAGS` 元组。
  - 常量集中在此模块，供分类级联（相邻工作区）引用，避免各层硬编码不同字符串。
- **Patterns to follow:** `server/apps/backend/app/constants/currency.py` 的模块级常量定义风格。
- **Test scenarios:**
  - 三个常量逐字等于"生存成本：体面活着的底线"、"投资成本：未来能变现的种子"、"浪费成本：为情绪买单"（Covers R14, AE6）。
  - `COST_TAGS` 包含且仅包含这三个字符串。
- **Verification:** `uv run pytest tests/backend/services/test_bank_statement_constants.py -v` 通过；`uv run ruff check apps/backend/app/services/bank_statement/constants.py` 无告警。

---

## Verification Contract

从 `server/` 运行。`pdfplumber` 属于 `backend` 可选依赖组，先执行 `uv sync --extra backend`（与 CI 的 `uv sync --frozen --extra backend --all-groups` 一致），否则 `pdf_table` 提取器会因缺依赖失败。

| Command | Scope | Gate |
|---------|-------|------|
| `uv run pytest tests/backend/services/test_bank_statement_registry.py tests/backend/services/test_bank_statement_router.py tests/backend/services/test_bank_statement_interpreter.py tests/backend/services/test_bank_statement_fixtures.py tests/backend/services/test_bank_statement_privacy.py tests/backend/services/test_bank_statement_gate.py tests/backend/services/test_bank_statement_constants.py -v` | Wave A 新增单元测试 | 全部通过 |
| `uv run ruff check apps/backend/app/services/bank_statement/` | 新增模块 lint | 无告警 |
| `uv run ruff format apps/backend/app/services/bank_statement/ --check` | 新增模块格式 | 无差异 |
| `uv run mypy apps/backend/app/services/bank_statement/` | 新增模块类型 | 通过（若类型配置存在） |
| `uv run pytest tests/backend/ -v` | 完整回归 | 不破坏既有测试 |

---

## Definition of Done

- **U1-U6 全部实现**，各自测试场景通过。
- 每家受支持银行均存在黄金夹具，且对样例解析结果与夹具一致（R6）。
- 配置、日志与模型输入中均无明文打开密码（R3, AE4）。
- 解析全程在内存完成，不把账单文件或原文写入磁盘，解析产物与记录不含原始字节（R11, R13）。R12 的"处理后销毁"由相邻工作区的采集生命周期实现。
- 三个标签名逐字原文，无改写（R14）。
- 通用解释器代码零改动可新增银行（仅配置 + 夹具）（AE1）。
- 解析入口为 deny-by-default：未开启或未同意隐私协议时 `interpret()` 拒绝且不产生解析产物（R8, R10, AE5）。
- 不引入任何真实 IMAP/测试邮箱/真实邮箱连接（Wave A 边界）。
