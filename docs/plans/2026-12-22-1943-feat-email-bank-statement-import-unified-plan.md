# 2026-12-22 邮箱银行账单导入 — 统一需求（Unified Requirements）

> 本文件由 7 个 brainstorm idea 的 `## Requirements Summary` 汇总合成，是后续实现计划的**唯一需求来源**。
> 性质：**需求级**文档 — 不含实现计划、代码或测试计划。

---

## 1. 背景 / 目标 / 非目标

### 背景

基于邮箱（IMAP）的银行 / 信用卡账单自动导入，是家庭资产管理中"交易流水自动化采集"的核心缺口。7 个 brainstorm idea 分别从不同切面切入同一能力：

| Idea | 切面 |
|------|------|
| #1 | 指纹去重的家庭账单交易流水账 |
| #2 | 零磁盘足迹的邮箱账单导入流水线 |
| #3 | 隐私最小化 LLM 兜底 |
| #4 | 同意租约与加密粉碎撤销 |
| #5 | 声明式银行适配器注册表与黄金夹具一致性 |
| #6 | 余额不变量闸门与对平隔离暂存 |
| #7 | 生存/投资/浪费正交多选成本标签 |

### 目标

把 7 份 idea 的 `## Requirements Summary` 合并为一套可追溯、无重复、硬约束显式化的统一需求，作为后续实现与验收的唯一基线。

### 非目标

- **不**实现计划（implementation plan）。
- **不**写代码（code）。
- **不**写测试（tests / test plan）。
- **不**重跑 brainstorm。
- **不**读取 ideation HTML / 各 idea 文件的非 Summary 内容。

---

## 2. 7 个 idea 的需求段

### FR-1 · 指纹去重的家庭账单交易流水账

新增家庭范围的 `statement_transactions` 交易流水账，以 `UNIQUE(family_id, fingerprint)` 作为跨家庭、跨批次导入的去重闸门；`fingerprint = hash(bank, 记账日, 金额, 规范化对手方)`。邮箱定时任务只创建 `pending` 状态的 `DraftImport`，不直接落交易，从而复用现有预览 / 确认 / 30 天回滚闭环。功能必须由用户显式开启并同意隐私协议后才能生效，定期执行；开启后从邮箱下载的账单文件仅记录文件名和 hash，处理记录后销毁，不在本地留存；给模型的数据尽可能精简且不能泄露隐私。分类标签逐字使用"生存成本：体面活着的底线"、"投资成本：未来能变现的种子"、"浪费成本：为情绪买单"。邮箱导入是"一次性快照"还是"持续流水账"语义尚待确认。

### FR-2 · 零磁盘足迹的邮箱账单导入流水线

The email bank-statement import pipeline processes statement attachments with a zero local disk footprint. Attachment bytes are fetched from IMAP and held in memory for magic-byte validation and parsing; the only durable record per file is a minimal ledger entry — filename, SHA-256, MIME type, IMAP uidvalidity/uid, and the privacy-consent version — deduplicated per family. Bytes are destroyed in a try/finally on every path, and no sandbox render, temp file, or cached copy survives. Data sent to the model for classification is minimized so it cannot leak user privacy. The feature is opt-in, gated behind consent to a privacy agreement, and runs periodically. Classification uses the three mandated cost tags verbatim.

### FR-3 · 隐私最小化 LLM 兜底

为 LLM 兜底建立隐私最小化机制：规则先行，仅低置信度且已配置 LLM 才调用模型。载荷只允许商户令牌、金额桶、月份与词表{生存,投资,浪费,未知}，不发原文、卡号、姓名或精确金额，且须过失败关闭闸门。功能需开启且用户同意协议才生效，定期执行；账单仅存文件名与 hash，处理后销毁，不留本地。

### FR-4 · 同意租约与加密粉碎撤销

为账单导入建立同意租约 + 加密粉碎撤销机制。同意隐私协议后获得可撤销、可到期租约作闸门；OAuth 令牌以 Fernet 按同意密钥包裹，模型仅收最精简、不泄露隐私的数据。撤销即删密钥，令牌粉碎，闸门停止；同意与撤销追加审计；账单仅存文件名与 hash，处理后销毁，不留本地。

### FR-5 · 声明式银行适配器注册表与黄金夹具一致性

将多银行账单解析从"每家银行一套解析代码"收敛为"每家银行一份声明式配置 + 通用解释器执行"：配置只含 From/Subject 正则、列映射、日期与数字格式、zip 嵌套、OCR、打开密码引用，新增银行 = 数据 + 黄金夹具；文件魔法字节兼作适配器路由信号。隐私是硬约束：给模型的数据尽可能精简且不泄露用户隐私；功能需开启才生效并定期执行；需用户同意隐私协议；开启后从邮箱下载的账单文件仅记录文件名与 hash，处理记录后销毁、不在本地留存。分类标签逐字使用"生存成本：体面活着的底线"、"投资成本：未来能变现的种子"、"浪费成本：为情绪买单"。

### FR-6 · 余额不变量闸门与对平隔离暂存

为账单导入增加余额不变量闸门：抽取账单期初/期末余额，验证 `期初 + 贷方 − 借方 == 期末`；仅对平才暂存为 `pending` 草稿，不平整单隔离置顶等待人工复核；自动扫描只建 `pending` 草稿，绝不直接提交。隐私是硬约束：给模型的数据尽可能精简且不泄露用户隐私；功能需开启才生效并定期执行；需用户同意隐私协议；开启后从邮箱下载的账单文件仅记录文件名与 hash，处理记录后销毁、不在本地留存。分类标签逐字使用"生存成本：体面活着的底线"、"投资成本：未来能变现的种子"、"浪费成本：为情绪买单"。

### FR-7 · 生存/投资/浪费正交多选成本标签

把交易分类从单一 `category_hint` 扩展为可正交多选的成本标签维度：生存/投资/浪费三标签彼此独立、可同时勾选 0 至 3 枚，不塞进 `category_hint`；以独立 `cost_tag` 承载多选结果，且与既有 `category_hint`/`liability_category` 并列共存。每枚被选标签携带优先级与逐项置信度；另提供变体软分数向量（每标签 0–1 分数）表达模糊归属。标签名逐字使用"生存成本：体面活着的底线"、"投资成本：未来能变现的种子"、"浪费成本：为情绪买单"。隐私与数据生命周期为硬约束：模型输入最小化、功能需开启才生效、定期执行、需用户同意隐私协议、开启后下载账单文件仅记文件名与 hash、处理记录后销毁、不本地留存。

---

## 3. 跨 idea 依赖与波形

### 波形（Wave）

| Wave | Ideas | 说明 |
|------|-------|------|
| **Wave A** | #1, #5, #4 | 先行落地：流水账骨架、声明式适配器、同意租约+加密粉碎撤销 |
| **Wave B** | #2, #7, #6 | 依赖 Wave A 之后：零磁盘足迹流水线、正交多选标签、余额不变量闸门 |
| **Wave C** | #3 | 依赖 Wave B 之后：隐私最小化 LLM 兜底 |

### 依赖（Dependencies）

- **#2 ← #4**：零磁盘足迹流水线依赖同意租约与加密粉碎撤销（授权闸门前置）。
- **#7 ← #1**：正交多选成本标签依赖家庭流水账骨架（分类作用于 `statement_transactions`）。
- **#6 ← #5 + #1**：余额不变量闸门依赖声明式适配器（抽取期初/期末余额）与流水账骨架。
- **#3 ← #7 + #5 + #1**：LLM 兜底依赖多选标签、声明式适配器与流水账骨架（低置信度兜底作用于已建立分类/解析之上）。

> 注意：`#2 ← #4`、`#7 ← #1`、`#6 ← #5 + #1`、`#3 ← #7 + #5 + #1` 构成波形闭合。Wave 顺序与此依赖集一致。

---

## 4. 隐私硬约束与硬闸门

### 8 条硬约束（逐字引自各 Summary，不可协商）

1. **显式开启（opt-in）** — 逐字来源：
   - #1：「功能必须由用户显式开启并同意隐私协议后才能生效」
   - #5/#6/#7：「功能需开启才生效并定期执行」
   - #2：「The feature is opt-in, gated behind consent to a privacy agreement, and runs periodically.」
2. **同意隐私协议（consent-gated）** — 逐字来源：
   - #5/#6：「需用户同意隐私协议」
   - #7：「需用户同意隐私协议」
   - #3：「功能需开启且用户同意协议才生效，定期执行」
   - #4：「同意隐私协议后获得可撤销、可到期租约作闸门」
3. **定期执行（periodic）** — 逐字来源：
   - #5/#6/#7：「功能需开启才生效并定期执行」
   - #3：「定期执行」
4. **仅记录文件名与 hash** — 逐字来源：
   - #1：「从邮箱下载的账单文件仅记录文件名和 hash」
   - #5/#6：「开启后从邮箱下载的账单文件仅记录文件名与 hash」
   - #7：「开启后下载账单文件仅记文件名与 hash」
   - #3/#4：「账单仅存文件名与 hash」
5. **处理后销毁、不留本地** — 逐字来源：
   - #1/#5/#6：「处理记录后销毁，不在本地留存」
   - #3/#4：「处理后销毁，不留本地」
   - #7：「处理记录后销毁、不本地留存」
6. **模型数据最小化 / 不泄露隐私** — 逐字来源：
   - #1/#5/#6：「给模型的数据尽可能精简且不能泄露隐私」「给模型的数据尽可能精简且不泄露用户隐私」
   - #7：「模型输入最小化」
   - #2：「Data sent to the model for classification is minimized so it cannot leak user privacy.」
   - #4：「模型仅收最精简、不泄露隐私的数据」
7. **零本地磁盘足迹** — 逐字来源（#2）：「The email bank-statement import pipeline processes statement attachments with a zero local disk footprint. Attachment bytes are fetched from IMAP and held in memory for magic-byte validation and parsing; the only durable record per file is a minimal ledger entry — filename, SHA-256, MIME type, IMAP uidvalidity/uid, and the privacy-consent version — deduplicated per family. Bytes are destroyed in a try/finally on every path, and no sandbox render, temp file, or cached copy survives.」
8. **分类标签逐字** — 逐字来源（#1/#5/#6/#7）：「生存成本：体面活着的底线」「投资成本：未来能变现的种子」「浪费成本：为情绪买单」；#2：「Classification uses the three mandated cost tags verbatim.」

### 8 条硬约束字面量（verbatim，逐字未改动）

> 以下 8 条为逐字字符串，作为硬约束的精确字面量（unmodified），与上方逐条 prose 并存。

1. 给模型的数据要尽可能精简，不能泄露用户隐私
2. 功能需要开启才能生效
3. 定期执行
4. 需要用户同意隐私协议
5. 开启后，从用户邮箱下载的账单文件仅记录文件名和hash
6. 处理记录后销毁
7. 不要在本地留存
8. 标签名逐字使用："生存成本：体面活着的底线"、"投资成本：未来能变现的种子"、"浪费成本：为情绪买单"

#### 三标签字面量（verbatim）

- 「生存成本：体面活着的底线」
- 「投资成本：未来能变现的种子」
- 「浪费成本：为情绪买单」

### 硬闸门（Hard Gate）

> **非目标 / 前置闸门**：在以下两项要求**落地之前**，任何连接真实邮箱（live mailbox）的工作均为**禁止/非目标**。

- **#2（hash-only + transactional shred）**：每文件仅持久化最小账目项（filename、SHA-256、MIME、uidvalidity/uid、consent_version），字节在 try/finally 中全路径销毁。
- **#4（consent lease + crypto-shred revocation）**：同意租约 + 加密粉碎撤销；撤销即删密钥、令牌粉碎、闸门停止。

即：**真实邮箱连接必须晚于 #2 与 #4 落地**，否则隐私硬约束 4/5/6/7 无法满足。

---

## 5. 开放问题与假设

> 本清单仅从 7 份 `## Requirements Summary` 中聚合；未在各 Summary 中出现的开放问题不在此列（避免虚构）。

### 开放问题（按 idea 分组）

- **FR-1（idea #1）**：~~一次性快照 vs 持续流水账~~ → **已解决（见下方协调决议 1）**：采用**持续流水账**，指纹去重跨批次幂等，`UNIQUE(family_id, fingerprint)` 天然成立，无需时间窗口归并。
- **FR-2 / FR-3 / FR-4 / FR-5 / FR-6 / FR-7**：各 Summary 段未显式列出额外的待解问题；相关"是否调用 LLM / LLM 供应商 / 置信度阈值"等细节属 Deferred，未在 Summary 中给出，故不在此列。

### 协调决议（规划前已解决）

> 以下 4 项为本次协调确认的决议，均关闭对应「Resolve Before Planning」开放问题；与各 idea 的 Outstanding Questions 保持一致。

1. **FR-1 快照 vs 持续流水账** → **持续流水账**。指纹去重跨批次幂等；`UNIQUE(family_id, fingerprint)` 天然成立，跨批次同一交易只落一行；无需「记账日」时间窗口归并。
2. **FR-3 模型短标签 → 展示全标签** → **短→三全标签，`未知`留空**。载荷保持 `{生存,投资,浪费,未知}` 短令牌（最小化）；系统侧确定性映射：`生存→生存成本：体面活着的底线`、`投资→投资成本：未来能变现的种子`、`浪费→浪费成本：为情绪买单`；`未知` 不产生成本标签（保持未分类），交规则引擎或人工兜底。不引入第 4 个全标签，三标签逐字约束完整保留。
3. **FR-6 余额闸门 vs FR-1 暂存次序** → **闸门前置于暂存**。解析→余额校验→仅对平才落 `pending` 草稿（idea-1 R5 前置条件「且经余额校验对平」）；不平整单不产生 `pending`，直接进隔离复核区并置顶。idea-6 R3/R5 与 idea-1 R5 字面闭合，无矛盾。
4. **Wave A 验证范围** → **离线/夹具验证**。Wave A（#1/#5/#4）仅用黄金夹具 + 合成样例离线验证，不连接任何 IMAP（含专用测试邮箱）；因 Wave A 含 #4 但不含 #2，`#2+#4` 未同时落地，硬闸门未满足，真实/测试/沙箱邮箱一律禁止。

### 假设（跨 idea 共享，未逐一验证）

- 隐私硬约束 1–8 为**共享、不可协商**假设，跨所有 idea 一致。
- "零磁盘足迹"（#2）与"文件名+hash 仅记录、处理后销毁"（#1/#3/#4/#5/#6/#7）在语义上兼容：前者更严格（内存-only + try/finally 销毁），后者为其子集。
- "三标签逐字"（#8）在 #1/#5/#6/#7 中逐字一致，#2/#3/#4 以 "verbatim / mandated cost tags" 引用同一组标签。

---

## 6. 验收标准（需求级）

> 需求级验收，非实现/测试级。以下为"当且仅当"成立即认为本统一需求文档合格。

1. **可追溯性**：FR-1..FR-7 各需求段可直接追溯至对应 idea 源文件的 `## Requirements Summary`，无改写、无遗漏（逐字保留硬约束字符串）。
2. **硬约束完整**：第 4 节 8 条硬约束全部逐字列出且标记为不可协商；三处标签字面量逐字一致。
3. **依赖与波形闭合**：Wave A/B/C 顺序与 5 条依赖关系（#2←#4、#7←#1、#6←#5+#1、#3←#7+#5+#1）无缺失、无自相矛盾。
4. **硬闸门显式**：第 4 节明确写出"#2 与 #4 落地前，任何真实邮箱连接为禁止/非目标"。
5. **开放问题被记录**：至少 FR-1 的"快照 vs 流水账"问题被记录为"规划前须解决"。
6. **文档性质合规**：本文件不含实现计划、不含代码、不含测试计划；且未重跑 brainstorm、未读取非 Summary 内容。

---

## 附：源文件

| Idea | 源文件 |
|------|--------|
| #1 | `docs/plans/2026-12-22-1924-feat-statement-transaction-fingerprint-dedup-plan.md` |
| #2 | `docs/plans/2026-12-22-1931-feat-hash-only-statement-zero-disk-plan.md` |
| #3 | `docs/plans/2026-12-22-1937-feat-privacy-minimal-llm-fallback-plan.md` |
| #4 | `docs/plans/2026-12-22-1926-feat-consent-lease-crypto-shred-plan.md` |
| #5 | `docs/plans/2026-12-22-1926-feat-declarative-bank-adapter-registry-plan.md` |
| #6 | `docs/plans/2026-12-22-1929-feat-balance-invariant-gate-plan.md` |
| #7 | `docs/plans/2026-12-22-1932-feat-cost-tag-orthogonal-multiselect-plan.md` |
