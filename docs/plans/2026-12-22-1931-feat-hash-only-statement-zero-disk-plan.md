## Requirements Summary

The email bank-statement import pipeline processes statement attachments with a zero local disk footprint. Attachment bytes are fetched from IMAP and held in memory for magic-byte validation and parsing; the only durable record per file is a minimal ledger entry — filename, SHA-256, MIME type, IMAP uidvalidity/uid, and the privacy-consent version — deduplicated per family. Bytes are destroyed in a try/finally on every path, and no sandbox render, temp file, or cached copy survives. Data sent to the model for classification is minimized so it cannot leak user privacy. The feature is opt-in, gated behind consent to a privacy agreement, and runs periodically. Classification uses the three mandated cost tags verbatim.

## Problem Frame

Today's import flow renders image-based PDFs into a family-scoped sandbox (`uploads_dir.mkdir` / `pix.save`, verified at `server/apps/backend/app/routers/import_report.py:263`) and depends on `DraftImport.file_hash` plus committed records for dedup. Email-sourced bank statements are more sensitive than a user's own uploads: they arrive automatically, carry account and financial data, and can arrive many times per month. Persisting them — even transiently to a sandbox or a staging record — expands attack surface, leaves forensic residue, and cuts against the product's privacy-first identity. The zero-disk architecture removes the storage vector outright rather than merely guarding it.

## Key Decisions

- **KD1. In-memory-only processing** (Governs R4, R8): email-sourced attachments never reach the family sandbox; the PDF-render-to-sandbox path at `import_report.py:263` is bypassed for email-sourced files.
- **KD2. Hash-only ledger** (Governs R5, R6): the only durable record is `(filename, sha256, mime, uidvalidity/uid, consent_version)`; no statement content is persisted.
- **KD3. Per-family dedup** (Governs R6): dedup is by `UNIQUE(sha256, family_id)`, never global.
- **KD4. Transactional shredding** (Governs R7): attachment bytes are cleared in a `try/finally` on both success and failure paths.
- **KD5. Privacy-minimal model payload** (Governs R9): classification receives minimal structured data, never raw statement bytes or full document text.

## Requirements

**Processing and storage lifecycle**

- **R1.** The feature processes email attachments only after the user has consented to a privacy agreement; without consent it does not run. (需要用户同意隐私协议)
- **R2.** The feature is gated behind an explicit opt-in toggle that is off by default; only families with it enabled are processed. (功能需要开启才能生效)
- **R3.** Processing runs periodically on a schedule, not on a per-email on-demand trigger. (定期执行)
- **R4.** IMAP attachment bytes are fetched and held in memory for validation and parsing; they are never written to a local filesystem file. (构造上零磁盘)
- **R5.** The only durable record per processed statement is the minimal ledger: filename, sha256, mime, uidvalidity/uid, consent_version. No statement content is persisted. (开启后，从用户邮箱下载的账单文件仅记录文件名和hash)
- **R6.** The ledger is deduplicated per family by `UNIQUE(sha256, family_id)`. (仅存哈希的账单台账)
- **R7.** Attachment bytes are destroyed in a `try/finally` after processing, on both success and failure paths. (处理记录后销毁 / 事务性粉碎)
- **R8.** After processing, nothing remains locally: no temp file, no sandbox render, no cached copy of the attachment. (不要在本地留存 / 不留本地)

**Privacy and classification**

- **R9.** Data sent to the model for classification is minimized and must not leak user privacy beyond what classification requires. (给模型的数据要尽可能精简，不能泄露用户隐私)
- **R10.** Classification tags use exactly: "生存成本：体面活着的底线", "投资成本：未来能变现的种子", "浪费成本：为情绪买单". (标签名逐字使用)

## Acceptance Examples

- **AE1 (Covers R4, R8):** A password-free PDF statement arrives via IMAP. Bytes are parsed in memory; after processing, no file exists under the family's `DATA_ROOT` subtree and no temp path was ever created.
- **AE2 (Covers R5, R6):** The same statement arrives twice across two sweeps. The second occurrence is recognized by sha256 within the family and deduped; exactly one ledger row exists.
- **AE3 (Covers R7):** Parsing throws mid-way on an unexpected format. The in-memory buffer is cleared in `finally`; no partial file or content-bearing ledger row remains.
- **AE4 (Covers R9):** When the LLM fallback is invoked, the payload carries only the minimal fields needed for classification, never the raw statement bytes or full document text.

## Scope Boundaries

Deferred to adjacent ideas / later:

- Per-bank parsing adapters, OCR fallback, and password-protected PDF handling.
- IMAP credential storage/encryption and read-only mailbox handling.
- Classification rules / local model / three-tag taxonomy engine and the preview/confirm UX.
- The broader periodic scheduling infrastructure (assumed reused from the existing per-family scheduled-task poll).

Not this idea's identity: this brainstorm scopes the zero-disk data lifecycle for email-sourced statements, not the parsing or classification engines.

## Dependencies / Assumptions

- **A1.** The broader email-based bank statement import feature is planned separately; this brainstorm scopes only the zero-disk data lifecycle within it. (assumption)
- **A2.** IMAP attachments can be fetched fully into memory within the existing size limits (25MB image/PDF, 10MB Excel/CSV). (assumption)
- **A3.** No privacy-consent model currently exists in the repo (verified by grep: no consent model found); consent tracking and `consent_version` are introduced with the broader feature. (assumption)
- **A4.** A new hash-only ledger table/model is introduced; the exact schema shape is planning's decision. (assumption)
- **A5.** Scheduled execution reuses the existing per-family scheduled-task poll mechanism. (assumption)
- **A6.** "Destroy" means clearing the in-memory buffer and any decrypt/parse intermediates; since nothing is written to disk, no file deletion is required — the guarantee is that no file was ever created. (assumption)

## Outstanding Questions

- **Q1 (Resolve Before Planning):** For image-based PDFs that need rendering to pixels, how does the zero-disk guarantee coexist with a parse that needs image data? The existing agent path reads images via a sandbox `view_image`, which conflicts with R4/R8 for email-sourced files. Two arms: (a) render to an in-memory pixel buffer and pass to the agent without a sandbox file, or (b) accept a transient sandbox write that is guaranteed deleted in `finally`. This is the one genuine tension between "zero disk" and the image-PDF path.
- **Q2 (Deferred to Planning):** Whether the hash-only ledger is a new table or an extension of `draft_imports`. Planning decides.

---

## Product Contract

### Summary

零磁盘足迹的邮箱账单导入流水线：附件字节从邮箱取得到内存后只做内存内的魔数校验与解析，唯一持久化的是最小台账行（文件名、SHA-256、MIME、IMAP uidvalidity/uid、同意版本），按家庭去重；字节在 try/finally 中全路径销毁，不留任何沙盒渲染、临时文件或缓存；送模型的数据最小化，不泄露用户隐私；功能显式开启 + 同意隐私协议 + 定期执行；分类标签逐字使用三个成本标签。

### Problem Frame

现状：`import_report.py:263` 把图片型 PDF 逐页渲染进家庭作用域沙盒（`uploads_dir.mkdir` / `pix.save`），去重依赖 `DraftImport.file_hash` 与已提交记录。邮箱来源的账单比用户主动上传更敏感——自动到达、携带账户与财务数据、每月多次。持久化它们（哪怕只是瞬时落到沙盒或暂存记录）会扩大攻击面、留下取证残留，并削弱产品隐私优先的定位。零磁盘架构直接移除存储向量，而不是"看着它"。

### Requirements

（原文 R1–R10 见上方 Requirements / Processing and storage lifecycle / Privacy and classification，逐字保留。）

### Key Decisions（逐字保留）

- KD1 内存内处理
- KD2 仅哈希台账
- KD3 按家庭去重 `UNIQUE(sha256, family_id)`
- KD4 事务性粉碎（try/finally）
- KD5 隐私最小模型载荷

### Acceptance Examples（逐字保留 AE1–AE4）

### Scope Boundaries（逐字保留）

Not this idea's identity: 本 brainstorm 只界定邮箱来源账单的零磁盘数据生命周期，不含解析引擎与分类引擎本身。

## Planning Contract

**Product Contract preservation:** restructured, no scope change — Q1 resolved (arm (a), see KTD1/KTD8); Q2 resolved (new table, see KTD3); the brainstorm's A3 (no consent model) is superseded by Wave A #4 `consent_leases` + `ConsentStatementRecord` now merged on main; R1–R10, AE1–AE4, Key Decisions and Scope Boundaries are unchanged. Doc review (ce-doc-review) findings C1–C3, I1–I11 addressed below.

### Assumptions

- **A1'.** 真实 IMAP 取件是相邻工作区（邮箱 OAuth/IMAP）的交付物；本波次用注入的只读 `AttachmentSource`（仅夹具/合成样本）替代邮箱读取器，绝不连接真实/测试邮箱（硬闸门：离线/夹具验证）。`Attachment` 携带 `uidvalidity`/`uid` 以真实形状承载 R5 字段（夹具用合成值）。
- **A2'.** 现有 25MB 图/PDF、10MB Excel/CSV 限额沿用 `import_report` 常量；取件端按同一限额拒绝超限附件。
- **A3'.** 同意来源统一到 Wave A #4：`consent_leases`（租约状态是邮箱来源处理的隐私闸门），Wave A #1 的 `StatementImportPreference` 是产品开关。邮箱来源处理要求**两者同时有效**：`preference.enabled && consented && consent_version==当前版本 && !revoked` **AND** `evaluate_gate(db, family_id, {"data_categories": ["statements"]}).allowed`。缺任一即不取件、不解析、不写台账。
- **A4'.** 新增 `statement_hash_ledger` 表（KD2、R5、R6）：一行即一个已处理附件的持久化台账，不含任何账单正文/文本列。`ConsentStatementRecord`（Wave A #4 的审计记录）继续保留为既有审计通路，但本波次**不**调用 `record_statement_hash`——`statement_hash_ledger` 是去重与"仅文件名+hash"的唯一权威台账，避免双写。R5 的"仅文件名+hash"约束的对象是**下载的附件文件本身**（不被持久化、不落内容）；解析后的交易候选仅进入既有 Wave A #1 的 `pending` 草稿预览（用户确认后才入账），不是附件内容的留存。
- **A5'.** 定期执行复用既有 `scheduled_tasks` + `_execute_statement_import` 通道（该通道是 backend 特判，不是 agent skill）。`SYSTEM_SCHEDULED_TASK_DEFAULTS` 不含 `statement-import`，因此开启开关时（`PUT /import/preference` enabled=true）确保为该家庭 upsert 一个 `statement-import` 定时任务（cron 默认 `0 9 * * *`，`is_enabled=True`），关闭时禁用该任务；未开启的家庭立即被闸门拒绝（no-op）。`create_default_tasks_if_missing` 的"已有任务即不改"语义保持不变。
- **A6'.** "销毁"= 清零/解除内存缓冲与解析中间产物的引用；由于从不写盘，无需删文件——保证是"文件从未被创建"。`bytearray.clear()` 是尽力而为的内存卫生，不作为密码学擦除声明。
- **A7'.** 零磁盘边界包含 agent 侧的 LangGraph checkpoint：`import_parse` 每次生成唯一 `thread_id` 且不再续用，因此该端点必须在 `finally` 中 `adelete_thread(thread_id)` 清掉本次运行的 checkpoint 行（防止 user message 成为 `deerflow-checkpoints.db` 的持久副本）。

### Key Technical Decisions

- **KTD1（Q1 决议：arm (a) 内存像素缓冲 → agent inline）。** 图片型 PDF 在内存内用 PyMuPDF 渲染为 **JPEG 字节**（`page.get_pixmap(matrix=Matrix(2,2)).tobytes("jpeg")`），仅内存持有 ≤`_MAX_RENDERED_PAGES` 页；以 base64 列表经 `POST /import/parse` 的 `images_b64` 字段发给 agent。agent 用 `get_llm_client(...).complete_vision(prompt, image_data)` 走**内联数据 URL** 的视觉模型 OCR（不写沙盒、不调用 `view_image`、不产生 `image_paths`），OCR 文本再进入既有文本解析流程。**不启用** arm (b)（任何瞬时沙盒写）；若未来要回退，必须由用户重新批准并改本计划。
  **与 R9/AE4 的边界（回应 C1）：** 页面栅格是"解析图片型 PDF 所需的最小输入"（等同于现有上传路径的 vision 解析），属于**解析**路径而非**分类**模型兜底路径；它不携带 filename、邮件头、发件人/主题、原始 PDF 字节或令牌，且不进入分类载荷。分类载荷仍只由 KTD5 的闭集 allowlist 构造；R9/AE4 的"模型载荷最小化"约束分类调用，不被解释为禁止 vision 解析。真实邮箱域名的页面图像发送到配置的视觉模型属于已同意的隐私协议范围。Governs R4, R8, R9, AE1, AE4.
- **KTD2（零磁盘边界由构造保证）。** 零磁盘流水线模块只接收 `bytes`/`bytearray` 并返回不可变结果；它不得包含任何写盘调用（`Path.write_*`、`Path.mkdir`、`open(..., "wb"/"ab"/"w")`、`pix.save`、`shutil.copy` 等）。测试用 AST 断言 + `tmp_path`/`DATA_ROOT`/checkpoint 行快照断言"无文件被创建、无 checkpoint 残留"。Governs R4, R8, AE1.
- **KTD3（Q2 决议：新表 `statement_hash_ledger`，不是扩展 `draft_imports`）。** `draft_imports.file_hash` 是通用草稿字段且没有 `UNIQUE(sha256, family_id)`；把去重闸门塞进草稿表会让"仅文件名+hash 台账"与草稿生命周期（可删/可回滚）耦合。新表只含最小列，唯一约束 `UNIQUE(family_id, file_hash_sha256)`。Governs R5, R6, AE2.
- **KTD4（事务性粉碎 = `try/finally` + 清零 + 释放引用）。** 附件字节以 `bytearray` 持有；处理结束（成功/异常/取消）的 `finally` 中调用 `bytearray.clear()` 并 `del` 局部引用；页面 JPEG/base64 中间产物同样在 `finally` 中清空（`list.clear()`）；解析中间产物不逃逸出函数。解析抛错时不出台账行、不入草稿（AE3）。Governs R7, AE3.
- **KTD5（隐私最小模型载荷，单一构造器）。** 分类载荷统一由 `apps/backend/app/services/bank_statement/model_payload.py::to_model_payload` 构造（闭集：`date`、`amount`、可选 `counterparty`、允许的 context `currency`），并在 egress 前过 `packages/domain/consent/service.py::build_minimal_classification_payload` 的禁止字段守卫（拒绝 `FORBIDDEN_MODEL_FIELDS`）。`to_model_payload` 不输出 `sha256_hash`（稳定关联标识不必要，最小化）；不发原始字节、全文、文件名、发件人/主题/头、令牌。本波次不调用真实分类 LLM（分类级联属相邻工作区），但载荷构造器及其测试落地。Governs R9, AE4.
- **KTD6（闸门：开关 AND 租约 AND 定时）。** 处理前必须同时满足：`StatementImportPreference`（enabled + consented 当前版本 + 未撤销）且 `evaluate_gate(db, family_id, {"data_categories": ["statements"]}).allowed`；并只在 `scheduled_tasks` 到期的执行入口被触发（不要额外的运行时"必须存在 task"参数，入口本身由 task 驱动）。请求 scope 只声明稳定维度 `data_categories: ["statements"]`，不硬编码 `mailbox_source`（否则 `["gmail"]` 授权会被误判 out_of_scope）。Governs R1, R2, R3.
- **KTD7（三个成本标签逐字）。** 复用 `apps/backend/app/constants/statement_tags.py::COST_TAGS`（与 `packages/db/models/consent_lease.py::COST_TAGS` 一致），不得改写/翻译/缩写；台账不存 cost_tag。Governs R10.
- **KTD8（agent checkpoint 清理 + 内联视觉 OCR）。** `import_parse` 路由在 `finally` 中调用 `get_checkpointer().adelete_thread(thread_id)`（有则调用，best-effort）删除本次运行 checkpoint；`images_b64` 非空时先内联 OCR（`complete_vision`，无沙盒写），再把 OCR 文本并入 `body.text` 走既有文本解析；不注入 `view_image`/`image_paths` 提示。Governs R4, R8, AE1.
- **KTD9（台账写入次序与事务边界）。** 单附件处理顺序：内存校验（size + magic）→ 查重（ledger 存在即 dedup 返回，不解析）→ 内存解析 → 显式余额/暂存（既有 `stage_statement`，写草稿或隔离）→ 台账插入。台账插入与暂存处于同一数据库事务；台账用 `db.begin_nested()` 保存点插入，`IntegrityError` 仅回滚保存点并视为并发重复。解析/校验抛错 → 不写台账、不写草稿、回滚。对平（pending 草稿）与不平（隔离复核）都算"已处理"，均写台账行；重复到达不再产生新草稿。Governs R5, R6, R7, AE2, AE3.
- **KTD10（定期任务由开关管理）。** 见 A5'：开启开关时 upsert + 启用 `statement-import` 任务，关闭/撤销时禁用；现有 Wave A 测试若只建 preference 不建租约，需要同步更新为"同时授租约"（见 U3/U6），因为这些测试描述的是邮箱来源采集行为。Governs R2, R3.

### High-Level Technical Design

```mermaid
flowchart TB
  S[scheduled_tasks: statement-import due] --> G1{Preference enabled + consented + current + !revoked?}
  G1 -->|no| X[skip: not_enabled]
  G1 -->|yes| G2{consent lease evaluate_gate allowed?}
  G2 -->|no| X[skip: gate_denied]
  G2 -->|yes| F[AttachmentSource.fetch: in-memory bytearray + uidvalidity/uid/mime/filename]
  F --> M{size + magic valid?}
  M -->|no| FIN
  M -->|yes| D{ledger has (family_id, sha256)?}
  D -->|yes| DUP[return duplicate; no parse, no new row]
  D -->|no| P{text PDF/CSV/XLSX?}
  P -->|yes| I[interpret in memory via declarative adapter]
  P -->|image PDF| IMG[render pages in-memory to JPEG bytes -> agent images_b64 inline vision OCR]
  I --> ST[stage_statement: balance gate -> pending draft / isolation]
  IMG --> ST
  ST --> L[insert statement_hash_ledger in same tx, savepoint]
  L --> FIN[finally: bytearray.clear + drop intermediates + agent checkpoint purge]
  M -. no .-> FIN
  I -. exception .-> FIN
  ST -. exception .-> RB[rollback tx: no ledger row] --> FIN
```

### Implementation Constraints

- 导入方向：`packages/` 不导入 `apps/`；domain 服务接收 `Session`，调用方拥有 `SessionLocal()` 与 `finally: close()`。
- 模型放 `packages/db/models/statement_hash_ledger.py`，经 `packages/db/models/__init__.py`、`apps/backend/app/models/__init__.py` 注册，`apps/backend/alembic/env.py` 注册；Alembic 迁移放 `server/apps/backend/alembic/versions/`，带 `has_table` 守卫；**单个 merge revision** 的 `down_revision = ("g3c00001", "st0103txled0")` 同时合并现有两个 head 并创建表，保证 `consent_leases` 先存在（FK 可建），`alembic heads` 必须单行。
- 后端响应继承 `SnowflakeBase`；路由根路径用 `""`（无 307）；错误码加入 `ErrorCode`、`ERROR_META` 与中英文 locale。
- 不日志化附件字节、令牌、明文密码、账单正文、页面 base64；用 `get_logger` 参数化日志。
- Wave B 硬边界：不引入 `imaplib`/真实 IMAP/测试邮箱；仅离线夹具与合成样本。
- 已核对（本worktree实际运行）：`cd server && uv run pytest tests/backend/test_statement_consent.py -q -p no:warnings` 通过（8 passed）；`uv sync` 后 venv 可用；`cd server && uv run alembic -c apps/backend/alembic.ini heads` 输出 `g3c00001 (head)` 与 `st0103txled0 (head)` 两行；仓库 AGENTS 中 `cd server/apps/backend && uv run alembic` 因 ini 相对路径失效，验证统一用 `-c apps/backend/alembic.ini`。

### Sequencing

U1（台账模型 + 单一 head merge 迁移）→ U2（in-memory 零磁盘流水线核心 + try/finally 粉碎 + 去重 + 事务次序）→ U3（闸门整合 Preference + lease gate + 默认定时任务开关 + 既有测试迁移）→ U4（图片型 PDF arm(a) 内存像素缓冲 + agent inline OCR + checkpoint 清理）→ U5（`collect_and_stage` 接入零磁盘夹具取件与台账）→ U6（测试：AE1–AE4、AST 无写盘断言、隐私载荷、迁移、回归）。

---

## Implementation Units

### U1. 仅哈希台账模型 + 单一 head 迁移

- **Goal:** 新增 `statement_hash_ledger` 表并解决现有两 head；列为最小集合：`id`（Snowflake BigInteger PK）、`family_id`（BigInteger NOT NULL，FK `families.id`）、`source_filename`（String(500) NOT NULL）、`file_hash_sha256`（String(64) NOT NULL）、`mime`（String(100) NOT NULL）、`imap_uidvalidity`（Integer NOT NULL）、`imap_uid`（BigInteger NOT NULL）、`consent_version`（String(20) NOT NULL，取自 `StatementImportPreference.consent_version` / `CURRENT_CONSENT_VERSION`）、`created_at`（UTCDateTime server_default now）。无任何内容/正文/解析文本列。
- **Requirements:** R5, R6, AE2。
- **Files:** `server/packages/db/models/statement_hash_ledger.py`（新建）；`server/packages/db/models/__init__.py`（注册）；`server/apps/backend/app/models/__init__.py`（注册）；`server/apps/backend/alembic/env.py`（注册）；`server/apps/backend/alembic/versions/w2h00001_statement_hash_ledger.py`（新建，revision `w2h00001`，`down_revision = ("g3c00001", "st0103txled0")`）；`server/tests/packages/db/models/test_statement_hash_ledger_model.py`（新建）。
- **Approach:** `UniqueConstraint("family_id", "file_hash_sha256", name="uq_statement_hash_ledger_family_sha")`；`Index("ix_statement_hash_ledger_family_created", "family_id", "created_at")`；迁移用 `if not bind.dialect.has_table(bind, "statement_hash_ledger")` 守卫建表/索引；downgrade 对称 drop（有表才 drop）。SQLite 测试用 `Base.metadata.create_all()` 建立在 `tests/backend/conftest.py` 导入模型之后。
- **Patterns:** `server/apps/backend/alembic/versions/st0103txled0_add_statement_ledger_tables.py`（fresh-DB 守卫）、`packages/db/models/consent_lease.py`（Snowflake id + UTCDateTime + docstring）。

### U2. 零磁盘流水线核心（in-memory + try/finally 粉碎 + 去重 + 事务次序）

- **Goal:** `server/apps/backend/app/services/statement_zero_disk.py` 提供：
  - `@dataclass Attachment`: `filename: str`, `content: bytearray`, `mime: str`, `uidvalidity: int`, `uid: int`（`destroy()` 负责 `content.clear()`）。
  - `AttachmentSource` Protocol：`fetch() -> list[Attachment]`（生产实现留待邮箱工作区；本波次仅夹具实现）。
  - `LedgerEntry`（family_id, filename, sha256, mime, uidvalidity, uid, consent_version；不含 lease_id，R5 最小列）。
  - `process_attachment(db, family_id, consent_version, attachment, gate, stage, ...) -> ProcessOutcome`：校验 size（25MB/10MB 复用常量，抽到中性模块）与魔数（`sniff_magic`）→ sha256（`hashlib.sha256(attachment.content)`）→ 查重 `statement_hash_ledger`（存在即 `duplicate=True` 返回，不解析）→ 内存解析（`bank_statement.interpreter.interpret`；图片 PDF 走 U4 内存渲染）→ 返回不含字节的 `ParsedStatement`/结果。`finally` 中 `attachment.destroy()` 并清空页面缓冲。
  - `record_ledger_entry(db, ...) -> bool`：`begin_nested()` + `IntegrityError` 回滚保存点返回 False（重复）。
- **Requirements:** R4, R5, R6, R7, R8, AE1, AE2, AE3。
- **Files:** `server/apps/backend/app/services/statement_zero_disk.py`（新建）；`server/apps/backend/app/services/statement_limits.py` 或复用现有常量（中性模块，避免 service→router 依赖）；`server/tests/backend/test_statement_zero_disk.py`（新建）。
- **Approach:** 解析失败/魔数不符/超限：`finally` 清零，不写台账不写草稿；`process_attachment` 不吞异常，由调用方决定 skip/记录（测试断言无内容型行）。AST 测试断言模块内无 `write_bytes`/`write_text`/`mkdir`/`save(`/`open(` 写模式/`shutil.copy`。
- **Patterns:** `statement_import.collect_and_stage` 的 try/finally；`bank_statement.gate.PrivacyGate`；`statement_import.insert_statement_transaction` 的 `begin_nested` 模式。

### U3. 闸门整合 + 默认定时任务开关 + 既有测试迁移

- **Goal:** 邮箱来源处理要求 preference AND lease gate；开启开关时 upsert/启用 `statement-import` 定时任务，关闭时禁用。
- **Requirements:** R1, R2, R3。
- **Files:** `server/apps/backend/app/routers/ai_internal.py`（`_execute_statement_import` 不变，仍调 `collect_and_stage`）；`server/apps/backend/app/services/statement_import.py`（`collect_and_stage` 内新增 lease gate 检查，返回 reason `gate_denied:<why>`）；`server/apps/backend/app/routers/import_report.py`（`PUT /import/preference` 开启时 upsert `statement-import` ScheduledTask 并启用；关闭时禁用）；`server/apps/backend/app/services/scheduled_task.py`（新增 `ensure_statement_import_task(db, family_id, enabled)` 辅助）；`server/tests/backend/test_statement_zero_disk_gate.py`（新建）；既有测试更新：`server/tests/backend/test_statement_scheduler.py`、`test_statement_consent.py`、`test_statement_import_service.py`（测试辅助同时 grant lease 或断言 gate_denied）。
- **Approach:** `evaluate_gate(db, family_id, {"data_categories": ["statements"]})`；拒绝时返回 `{"staged": False, "reason": f"gate_denied:{gate.reason}"}`，不取件不解析不写台账。租约失效（revoked/expired/shredded/agreement_mismatch/out_of_scope）一律拒绝。测试覆盖：仅 preference → denied；仅 lease → denied；两者齐备 → allowed；gmail 授权 lease + `data_categories:["statements"]` 请求 → allowed（I1 回归）；`mailbox_source` 不匹配不影响。
- **Patterns:** `packages/domain/consent/service.py::evaluate_gate`、`revalidate_gate`、`ScheduledTask` 模型。

### U4. 图片型 PDF：arm (a) 内存像素缓冲 → agent inline OCR + checkpoint 清理

- **Goal:** 图片型 PDF 全程不落盘：后端内存渲染 JPEG → base64 → agent `images_b64` → 内联 vision OCR → 文本解析；`import_parse` 清理本次 checkpoint。
- **Requirements:** R4, R8, Q1(KTD1), AE1；KTD8。
- **Files:** `server/apps/backend/app/services/statement_zero_disk.py`（`render_pdf_pages_in_memory` / `render_pdf_pages_base64` / `parse_image_pdf_via_agent`，`tobytes("jpeg")`，≤`MAX_RENDERED_PAGES`，页面上限常量移到 `statement_limits.py`）；零磁盘图片 PDF 不经过上传路由的沙盒渲染（`import_report.py` 的 `_render_pdf_pages_to_sandbox` 上传路径保持原行为不变）；`server/apps/agent/routers/import_parse.py`（`ImportParseRequest.images_b64: list[str] | None`；内联 OCR + `finally` checkpoint 清理）；`server/tests/backend/test_statement_zero_disk_image_pdf.py`（新建）；`server/tests/agent/unit/test_import_parse.py`（增补）。
- **Approach:** agent 内 `_ocr_inline_images(images_b64, family_id)`：通过既有 `BackendClient(family_id).get_family_ai_config()` 取 providers，选有 `ai_vision_model_id`（或 `ai_model_id`）且 `circuit_state != "open"` 的首个；`get_llm_client(...).complete_vision(OCR_PROMPT, image_b64, max_tokens=...)` 逐页 OCR；OCR 文本并入 `body.text`；不注入 `image_paths`/view_image 提示；OCR 不可用或失败时返回空结果（不落盘、不回退沙盒）。`finally` 中 `get_checkpointer()` → 若 `hasattr(..., "adelete_thread")` 则 `await` 并抑制异常。测试用 monkeypatch 假 vision 客户端断言只收 base64、不调 view_image，断言 `tmp_path`/`DATA_ROOT` 无文件、checkpoint 调用发生。
- **Patterns:** `apps/agent/core/llm.py::complete_vision`（`data:image/jpeg;base64` 内联）；`apps/agent/routers/threads.py::delete_thread` 的 `adelete_thread` 用法；`import_report.py::_render_pdf_pages_to_sandbox`。

### U5. `collect_and_stage` 接入零磁盘取件与台账

- **Goal:** 调度执行走零磁盘流水线：夹具 `AttachmentSource` 提供合成附件字节（含 uidvalidity/uid/mime）→ 校验/去重/解析 → `stage_statement` → 同事务写台账。
- **Requirements:** R5, R6, R7, AE2, AE3。
- **Files:** `server/apps/backend/app/services/statement_import.py`（改 `collect_and_stage`，保留 `collect_statement` 供既有测试/夹具路径或迁移）；`server/apps/backend/app/services/statement_fixtures.py`（新增 `golden_balanced_attachment()` 等返回合成 CSV/文本字节 + `uidvalidity/uid/mime` 的附件夹具——真实 sha256、可被 `sniff_magic` 识别）；`server/tests/backend/test_statement_zero_disk_flow.py`（新建）；既有测试更新：`test_statement_scheduler.py`（`_grant_consent` 同时授租约；`test_repeated_scheduler_runs_do_not_suppress_candidates` 改为第二次用**不同字节、相同交易指纹**的附件夹具，保留指纹去重语义；`test_confirmed_transactions_flag_the_next_run_as_duplicate` 同理用不同字节的同类账单；新增 AE2 同字节第二次到达被台账去重）、`test_statement_import_service.py`、`test_statement_isolation.py` 按新签名/闸门更新。
- **Approach:** `collect_and_stage`：
  1. `preference` gate（`is_active`）→ 否则 `not_enabled`；
  2. `evaluate_gate` → 否则 `gate_denied:<reason>`；
  3. 从注入的 `AttachmentSource`（默认夹具 `FixtureAttachmentSource`）取附件；
  4. 对每个附件：`process_attachment` 内存处理并暂存；成功且非重复 → `stage_statement` + `record_ledger_entry`（同事务）；重复 → skip；异常 → 清理并计入失败（不写台账/草稿）；
  5. 返回 `{"staged": bool, "reason": ..., ...}` 与现有 `commit_stage_result` 兼容。
  不调用 `record_statement_hash`（A4'）；cost_tag 仍逐字使用 `COST_TAGS`。
- **Patterns:** `statement_import.collect_and_stage` / `stage_statement` / `commit_stage_result`。

### U6. 测试与验证

- **Goal:** AE1–AE4 全部有命名测试；AST 断言零磁盘模块不含写盘调用；checkpoint 无残留；隐私载荷最小化；单一 alembic head 且 fresh upgrade 成功；回归通过。
- **Requirements:** R1–R10, AE1–AE4。
- **Files:** 上述各测试文件。
- **Approach:** 离线夹具；断言 `DATA_ROOT` 子树与 `tmp_path` 无新文件；断言 `bytearray` 被清零；断言模型载荷键集合 ⊆ allowlist 且不含 `FORBIDDEN_MODEL_FIELDS`；断言 `alembic heads` 单行，并在临时 SQLite 上 `alembic upgrade head` 成功；断言 checkpoint `adelete_thread` 被调用。

---

## Verification Contract

| Gate | Command | Pass criterion |
|------|---------|----------------|
| 零磁盘单元 + AE1–AE3 | `cd server && uv run pytest tests/backend/test_statement_zero_disk.py -v` | All pass, no file created |
| 闸门 + 定期 | `cd server && uv run pytest tests/backend/test_statement_zero_disk_gate.py -v` | All pass |
| 图片 PDF arm(a) 后端 | `cd server && uv run pytest tests/backend/test_statement_zero_disk_image_pdf.py -v` | All pass, no sandbox/checkpoint file |
| agent inline OCR/checkpoint | `cd server && uv run pytest tests/agent/unit/test_import_parse.py -q` | All pass |
| 台账模型/迁移 | `cd server && uv run pytest tests/packages/db/models/test_statement_hash_ledger_model.py -v`；`cd server && uv run alembic -c apps/backend/alembic.ini heads`；临时库 `alembic stamp f2k00002` 后 `upgrade head`（覆盖 g3c00001/st0103txled0/w2h00001 分支） | All pass, single head；SQLite 全量 fresh `upgrade head` 在既有 `c7d2e1f8a3b5`（SQLite 不支持 ALTER 约束）失败，与本次迁移无关，fresh PostgreSQL 升级未在本环境验证 |
| 调度接入/流程 | `cd server && uv run pytest tests/backend/test_statement_zero_disk_flow.py tests/backend/test_statement_scheduler.py tests/backend/test_statement_import_service.py tests/backend/test_statement_consent.py tests/backend/test_statement_isolation.py -q` | No regressions |
| 回归 | `cd server && uv run pytest tests/backend/ tests/packages/db/ tests/packages/domain/ tests/scheduler_worker/ tests/agent/ -q` | No regressions |
| Lint/format/types | `cd server && uv run ruff check apps/backend/app/services/statement_zero_disk.py apps/backend/app/services/statement_import.py apps/backend/app/services/statement_fixtures.py apps/backend/app/services/scheduled_task.py apps/backend/app/routers/import_report.py apps/backend/app/routers/ai_internal.py apps/agent/routers/import_parse.py packages/db/models/statement_hash_ledger.py && uv run ruff format --check <同一组文件>` | Clean |

## Definition of Done

- R1–R10 有实现与命名测试；AE1–AE4 各有测试。
- 台账只含最小列；`UNIQUE(family_id, file_hash_sha256)` 由 DB 约束保证；同一 sha 二次到达被去重且只留一行（AE2）。
- 邮箱来源处理路径全程内存内完成；`finally` 清零字节与中间产物；失败路径同样清理且不写台账/草稿；测试证明 `DATA_ROOT`/`tmp_path` 无文件被创建、agent checkpoint 被删除。
- 图片型 PDF 走 arm (a)：`is_image_based_pdf` 识别 → `render_pdf_pages_in_memory` 内存 JPEG → base64 → agent `images_b64` inline vision OCR（`scanned_pdf_handler` 为流水线注入钩子），不产生沙盒文件，不调用 `view_image`；OCR 文本→交易行的银行级结构化抽取属相邻解析工作区（Scope Boundaries 已声明 Deferred）。
- 分类载荷只含 allowlist 字段；不含原始字节/全文/文件名/头/令牌。
- 三标签逐字使用（`生存成本：体面活着的底线`、`投资成本：未来能变现的种子`、`浪费成本：为情绪买单`），无改写。
- `alembic heads` 单行；迁移 fresh/upgrade 幂等；开启开关自动启用 `statement-import` 定时任务（定期执行）。
- 无 TODO/stub 测试；Verification Contract 全绿。

## Deferred / Open Questions

- **Q1 RESOLVED:** arm (a) 内存像素缓冲 + agent inline OCR（KTD1/KTD8）；arm (b) 不启用。
- **Q2 RESOLVED:** 新表 `statement_hash_ledger`，不是扩展 `draft_imports`（KTD3）。
- 真实 IMAP 取件、OAuth scope 校验、打开密码/OCR 引擎、分类级联（规则→本地模型→LLM）与预览/确认 UX 仍属相邻工作区；本波次不做。
- 本地 OCR 引擎落地后可替换 vision-OCR 出口，进一步收紧 R9（当前 vision 解析页面图像是图片型 PDF 的最小解析输入）。
- **Code review 已处理（2026-12-24）：** 闸门 mid-run `revalidate_gate`、stage+ledger 同 savepoint 原子化、`IntegrityError` 仅按已存在重复归类、文件名长度/控制字符校验、`repr=False` 防字节泄露、附件邮件头（From/Subject，仅本地路由用）与文本 PDF AE1 夹具、agent inline OCR 超时/大小/页数/JPEG 校验与视觉 provider 选择、checkpoint 仅清理 server 生成单次 thread、`finally` 嵌套保证 sandbox ContextVar 复位、撤销/到期时禁用定时任务。
