---
title: 同意租约与加密粉碎撤销 - Plan
type: feat
date: 2026-12-22
topic: consent-lease-crypto-shred-revocation
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-brainstorm
execution: code
---

# 同意租约与加密粉碎撤销

## Goal Capsule

**Objective:** 用户对邮件账单导入的授权是一个可治理、可撤销的租约：授权可到期、可被密码学地粉碎，且模型只收到最精简数据、账单附件不留存本地。

**Means:** 同意租约模型 + 按同意 Fernet 包裹密钥 + 撤销即删除密钥（粉碎）+ 租约门控 + 追加式审计 + 最简留存约束（KTD1–KTD6）。

**Authority:** 租约状态是邮件账单导入功能的唯一闸门（R2）；撤销删除包裹密钥使 OAuth 令牌在密码学意义上不可恢复（R10）。

**Stop conditions:** 租约不存在、已到期、已撤销、或协议文本哈希与当前版本不一致时，邮件账单导入功能整体不运行（R1、R2、R4、R5、R10、R11）。

**Execution profile:** 单 PR。本波次仅离线/固件验证（Wave A）：不连真实邮箱、不做真实 IMAP 连接、不使用测试邮箱；仅 golden 固件与合成样本。

---

## Requirements Summary

为账单导入建立同意租约 + 加密粉碎撤销机制。同意隐私协议后获得可撤销、可到期租约作闸门；OAuth 令牌以 Fernet 按同意密钥包裹，模型仅收最精简、不泄露隐私的数据。撤销即删密钥，令牌粉碎，闸门停止；同意与撤销追加审计；账单仅存文件名与 hash，处理后销毁，不留本地。

---

## Product Contract

### Summary

本方案把"同意"从一次性勾选变成一个可治理的租约对象：租约授权周期性的邮件账单导入，令牌被加密包裹并绑定到该租约，撤销时删除包裹密钥即可让令牌永久失效并停掉调度。它是邮件账单导入功能的隐私闸门，与拉取、解析、分类是相互独立但被其门控的工作。

### Problem Frame

现有仓库没有任何隐私同意模型或同意表，也没有入站邮箱通道。一旦按"邮件定期导入账单"的方式扩展导入能力，隐私与可控性是硬边界：用户必须能随时让授权彻底失效，而失效必须是真的失效——不只是"停止读邮箱"，而是加密令牌再也无法恢复。同时，用户交给模型的数据必须最小化，账单附件不能在本机长期留存。这些约束如果不前置成机制，就只能靠实现纪律维持，无法被审计和验证。

---

### Requirements

**同意租约（Consent Lease）**

- R1. 需要用户同意隐私协议：未持有有效同意租约时，邮件账单导入功能不生效。
- R2. 功能需要开启才能生效：功能以租约状态为唯一闸门，租约不存在、已到期或已撤销时，该功能整体不运行。
- R3. 一个同意租约至少记录：协议版本、同意文本哈希、作用域、到期时间、撤销状态。
- R4. 文本哈希绑定用户实际同意的那一版协议；租约记录的文本哈希与当前协议版本不一致时，租约无效，需重新同意。
- R5. 租约带到期时间；到期未续期则租约失效，功能随之停止，不产生静默续期。
- R6. 作用域界定租约授权的范围（例如邮箱来源、被授权处理的数据类别）；周期执行与解析只在该作用域内发生。

**凭据加密包裹（Credential Wrapping）**

- R7. OAuth 只读令牌使用 `encrypt_config` 提供的 Fernet，以"按同意"的数据密钥包裹后存储。
- R8. 每个同意租约拥有独立的包裹密钥；该密钥不可从应用主密钥派生，且仅在同意创建时生成。
- R9. 邮箱访问权限为只读：令牌只用于拉取账单，不得标记邮件为已读，也不得写入邮件。

**撤销即粉碎（Revocation = Shredding）**

- R10. 撤销的语义是删除该同意的包裹密钥，使包裹后的 OAuth 令牌在密码学意义上不可恢复，而非仅将租约标记为"已撤销"。
- R11. 撤销一旦执行，调度闸门立即停止：不再发起任何邮件拉取或处理任务。
- R12. 撤销不删除已通过处理产生的历史记录；历史记录本身只含文件名与 hash（见 R15）。

**审计（Audit）**

- R13. 同意授予与撤销都追加写入审计日志，记录主体、时间、协议版本、文本哈希、作用域、到期与撤销信息。
- R14. 审计条目只可追加，本功能不得原地修改或删除既有条目。

**隐私最少的数据生命周期（Privacy-Minimal Lifecycle）**

- R15. 开启后，从用户邮箱下载的账单文件仅记录文件名和hash，不保留原文、不保留附件正文。
- R16. 处理记录后销毁：账单文件在解析与分类完成后即销毁，不留存原始附件。
- R17. 不要在本地留存：本功能不把工作副本、解析中间产物或附件长期保存在本地磁盘。
- R18. 给模型的数据要尽可能精简，不能泄露用户隐私：发送到模型的报文只包含分类所必需的最少字段。

**周期执行（Periodic Execution）**

- R19. 账单导入定期执行；周期由已授权租约门控，租约失效则该周期任务停摆。

**分类标签（Category Tags）**

- R20. 支出分类标签逐字使用以下三个名称，不得改写、译写或缩写：`生存成本：体面活着的底线`、`投资成本：未来能变现的种子`、`浪费成本：为情绪买单`。

---

### Key Decisions

- **同意即租约，不是一次性勾选。** 把同意建模为带版本、哈希、作用域、到期与撤销状态的对象，才能支撑"到期失效"与"授权范围受限"这两类治理需求。Governes R3, R4, R5, R6.
- **撤销删除密钥，而不是删记录。** 只有删除包裹密钥才能让令牌真正不可恢复，避免"标记撤销但令牌仍可用"的假安全感。Governes R10, R11.
- **包裹密钥按同意隔离，不从主密钥派生。** 一次泄露影响面限于单个同意租约；派生自应用主密钥会让所有授权连带失效风险叠加。Governes R8.
- **只读邮箱访问。** 用户授权的是"读账单"，不是"读写邮箱"，越权能力本身就是隐私风险。Governes R9.
- **标签名是产品承诺的一部分。** 三个成本标签是用户对分类结果的直接理解载体，必须逐字稳定，避免改写造成语义漂移。Governes R20.

---

### Key Flows

- F1. 授予同意
  - **触发:** 用户勾选并同意当前版本的隐私协议。
  - **步骤:** 生成该同意的独立包裹密钥 → 以 Fernet 包裹 OAuth 只读令牌 → 写入同意租约（协议版本/文本哈希/作用域/到期/未撤销）→ 追加审计条目。
  - **覆盖:** R1, R3, R4, R7, R8, R13.

- F2. 周期执行
  - **触发:** 调度周期到达，且存在未到期、未撤销的租约。
  - **步骤:** 闸门检查租约 → 用包裹密钥解包令牌 → 只读拉取账单附件 → 仅记录文件名与 hash → 按最简字段交模型分类 → 销毁附件 → 追加处理审计。
  - **覆盖:** R2, R6, R9, R15, R16, R17, R18, R19, R20.

- F3. 撤销同意
  - **触发:** 用户主动撤销，或租约到期未续。
  - **步骤:** 删除该同意的包裹密钥（令牌粉碎）→ 置租约为已撤销/已到期 → 调度闸门停止该周期任务 → 追加审计条目。
  - **覆盖:** R10, R11, R12, R13, R14.

---

### Acceptance Examples

- AE1. 未开启不生效
  - **Given:** 用户从未同意隐私协议。
  - **When:** 到达调度周期。
  - **Then:** 不拉取任何邮件，不产生任何账单记录。

- AE2. 协议升版后旧同意失效
  - **Given:** 用户持有 v1 协议的同意租约，当前协议升为 v2。
  - **When:** 系统比对租约文本哈希与当前协议。
  - **Then:** 该租约判为无效，功能停止，直到用户重新同意 v2。

- AE3. 撤销即粉碎
  - **Given:** 用户持有有效租约并已授权邮箱。
  - **When:** 用户撤销同意。
  - **Then:** 包裹密钥被删除，令牌不可恢复；调度闸门停止；后续周期不拉取邮件；审计追加一条撤销记录。

- AE4. 到期与撤销同效
  - **Given:** 租约到期且未续期。
  - **When:** 到达到期时间。
  - **Then:** 租约失效，功能停止，行为等同已撤销。

- AE5. 附件不留存
  - **Given:** 周期执行拉取到一封账单邮件附件。
  - **When:** 解析与分类完成。
  - **Then:** 附件被销毁，系统中仅存文件名与 hash 记录。

- AE6. 历史不被撤销清除
  - **Given:** 撤销前已完成多次账单导入。
  - **When:** 用户撤销同意。
  - **Then:** 既有记录保留（仅文件名与 hash），但此后不再新增。

---

### Scope Boundaries

**本方案覆盖：** 同意租约的建模与状态、包裹密钥与加密令牌、撤销即粉碎、周期闸门、追加式审计、附件最简留存约束、三个成本标签的逐字约束。

**显式不在本方案内（属于被本机制门控的独立工作）：**

- 入站邮箱连接与 OAuth 授权流程本身（只读令牌的获取与交互）。
- 多银行 PDF/ZIP 解析引擎、加密 PDF 密码处理、格式适配器。
- 分类推理的具体策略（规则 → 本地模型 → LLM 回退的级联实现）。
- 账单预览、确认、导入到资产/负债表的闭环与回滚。

这些被本方案门控，但不属于本方案的交付内容。

---

### Dependencies / Assumptions

- 假设仓库现有的 `encrypt_config` Fernet 加密能力可作为令牌与包裹密钥的加密原语，且能独立于应用主密钥派生/存储一个专用密钥（仓库既往经验表明专用加密密钥应独立于 `SECRET_KEY`）。
- 假设存在可复用的周期调度通道（按家庭维度的定时任务轮询），本方案只在其上加租约闸门，不新建调度系统。
- 假设"同意隐私协议"的协议正文有稳定文本，可计算哈希以便版本比对。
- 假设模型调用侧已有报文最小化的落点（分类请求构造处），本方案以其为约束输入而非重新设计请求通道。
- 依赖其他并行工作提供：入站邮箱与令牌来源、解析与分类的实际执行能力。

---

### Outstanding Questions

**规划前已解决（记录为规划假设，见 Planning Contract `### Assumptions`）：**

- 租约粒度：按**家庭（household）**建模（A1）。与现有 import/scheduler 通道的 `family_id` 维度一致，作用域与撤销最小单位为家庭。
- 撤销级联：撤销**不级联删除**已导入历史记录（A2，R12 默认保留 + 任务说明 "history records preserved"）。

**规划期已决定（记录为规划假设）：**

- 到期策略：默认租约时长 180 天，可经 `CONSENT_LEASE_DEFAULT_DAYS` 覆盖（A3）。
- 模型最简报文字段白名单（A4）：`sha256_hash`、`amount`、`currency`、`merchant`、`transaction_date`、`category_hint`。
- 审计保留期：`consent.*` 事件不被通用 90 天清理删除（A6，R14）。

**规划期判定为其他工作（属被门控的独立工作，非本方案）：**

- 加密 PDF 密码治理（A5）：属解析引擎工作，单独治理，不与令牌同治。
- 到期前提醒时机：属入站邮箱/调度执行工作（被门控）。

---

### Sources / Research

- 仓库事实来自 `/tmp/compound-engineering-501/ce-ideate/04870fa8/grounding-summary.md`（复用，未重新全仓扫描）：现有导入链路在 `server/apps/backend/app/routers/import_report.py` 与 agent 的 `import-parse` skill；`server/packages/storage/` 提供本地/可插拔存储与加密；`server/apps/scheduler_worker/` 提供按家庭维度、`max_instances=1` 的周期任务轮询（`scheduled_task_poll_job`）。
- 关键缺口：仓库现有 SMTP 仅出站，无任何入站 IMAP/POP3；无隐私同意模型或同意表；除 `DraftImport.file_hash` 外无"仅文件名+哈希"的记录模式——这正是本方案要补齐的治理原语。
- 既往经验：专用加密密钥应独立于 `SECRET_KEY` 派生；异步作业直接持有 `SessionLocal()`；金额使用 `Numeric`/`Decimal` 并在边界序列化。

---

## Planning Contract

**Product Contract preservation:** restructured, no scope change — blocking/deferred Outstanding Questions resolved into `### Assumptions` (A1–A8); R1–R20, F1–F3, AE1–AE6, Key Decisions, and Scope Boundaries unchanged. R7's `encrypt_config` wording and the household-consent subject are flagged under `Deferred / Open Questions` rather than rewritten here.

### Assumptions

Un-validated planning bets recorded explicitly; Wave A verification tests each against golden fixtures.

- A1. Lease granularity is per household (`family_id`) — matches the existing family-scoped import and scheduler channels. (user-approved: household-level consent subject confirmed by the user on 2026-12-23)
- A2. Revocation preserves historical `ConsentStatementRecord` rows (R12); no cascade delete of imported history.
- A3. Default lease duration is 180 days, overridable via `CONSENT_LEASE_DEFAULT_DAYS`; explicit renew creates a new lease and audit entry (no silent extension, R5).
- A4. Model request whitelist for R18: `sha256_hash`, `amount`, `currency`, `merchant`, `transaction_date`, `category_hint`; no filename, email headers, sender, attachment bytes, or account identifiers.
- A5. Encrypted-PDF password handling belongs to the parser work (gated), not to this consent mechanism.
- A6. Consent audit events use `consent.granted`, `consent.revoked`, `consent.expired`, `consent.statement_processed` and are written to the dedicated append-only `consent_audit_events` table, which has no update/delete path and is never touched by the 90-day `purge_old_audit_logs` sweep (R14).
- A7. Consent credential material is deliberately excluded from the family backup payload: `export_family_data` enumerates tables explicitly, so `consent_leases` must not be added to it (or only added with `wrapped_key_ciphertext` / `wrapped_token` omitted). A restored backup therefore has no lease and the gate denies until consent is re-granted.
- A8. Read-only mailbox scope (R9) is enforced structurally in Wave A — the grant path accepts only synthetic fixture tokens and rejects `read_only_scope=false`; verifying a live provider token's issued scopes belongs to the deferred OAuth work, which must land before any real token is accepted.

### Key Technical Decisions

- KTD1. **Consent lease stored in `packages/db/models/consent_lease.py` with 3-state lifecycle (`active` / `expired` / `revoked`).** Expiry is evaluated against UTC `now` at every gate check rather than relying on a background mutator, so an expired lease stops work immediately even if no sweep has run. Governs R1, R2, R3, R4, R5, R11, AE1, AE2, AE4.
- KTD2. **Per-lease Fernet wrapping key generated by `Fernet.generate_key()` and encrypted at rest under `CONSENT_KEK` (distinct from `SECRET_KEY`, `STORAGE_ENCRYPTION_KEY`, `AI_ENCRYPTION_KEY`).** Wrapping key bytes live only in `ConsentLease.wrapped_key_ciphertext`; `revoke` sets that column to `NULL` in the same transaction as `status='revoked'`. The OAuth token ciphertext in `ConsentLease.wrapped_token` cannot be decrypted without that key — deleting the key is the cryptographic shred (R10). `packages/domain/consent/crypto.py` implements its own `_consent_fernet()` over `CONSENT_KEK` (mirroring the envelope shape of `packages/storage/config_crypto.py`, but with its own key — it must not call `decrypt_config`, whose fallback derives from `SECRET_KEY`). No key derivation from any master secret exists. R7's mention of `encrypt_config` is satisfied as an envelope shape, not by calling that function — `_consent_fernet()` is the equivalent primitive under `CONSENT_KEK`, because `config_crypto.decrypt_config` falls back to a `SECRET_KEY` derivation that would violate R8. Blast-radius scope: a leak of one lease's wrapping key affects that lease only; a `CONSENT_KEK` compromise affects every lease, so rotation is defined as re-wrapping active lease keys under a new KEK and shredding the old one (U5). Consent credential columns are excluded from family backups (A7). Governs R7, R8, R10, AE3.
- KTD3. **Domain layer `packages/domain/consent/` owns lease status, crypto wrapping, scope checks, audit append, and minimal payload construction.** It receives a `sqlalchemy.orm.Session` (per `packages/domain/AGENTS.md`) and never creates `SessionLocal()`. Backend routers and scheduler jobs own session lifecycle. Governs R1–R20.
- KTD4. **`consent_audit_events` is the single authoritative append-only audit sink for consent events.** It carries subject, timestamp, agreement version, text hash, scope, expiry, and revocation, with no update/delete code path. It is deliberately not mirrored into `SecurityAuditLog`: that table has a 90-day `purge_old_audit_logs` sweep which conflicts with R14, and `packages/domain/AGENTS.md` forbids the cross-subdomain call `consent` → `audit`. The `GET /consent/audit` endpoint reads this table. Governs R13, R14.
- KTD5. **`scheduled_task_poll_job` is the eventual periodic channel for the deferred mail-bill import task, which will call `evaluate_gate` before any fetch; this plan does not modify that job.** It adds one job of its own, `consent_lease_expire_job`, preserving the worker invariants (`max_instances=1`, `coalesce=True`, `replace_existing=True`). No new scheduler system. Governs R2, R6, R19.
- KTD6. **Deterministic privacy-minimal pipeline for Wave A fixtures:** an injected read-only attachment source (fixture/golden only) yields `(filename, bytes)` → SHA-256 + filename recorded in `ConsentStatementRecord` → whitelist payload built by `build_minimal_classification_payload()` → attachment bytes held only in memory → `finally` destroy and assert no local file written. The three cost tags (`生存成本：体面活着的底线`, `投资成本：未来能变现的种子`, `浪费成本：为情绪买单`) are an immutable constant tuple validated verbatim (R20). Governs R9, R12, R15, R16, R17, R18, R20, AE5, AE6.

### High-Level Technical Design

Lease state machine (R4, R5, R10, R11):

```mermaid
stateDiagram-v2
  [*] --> active: grant consent (F1)<br/>generate per-lease Fernet key<br/>wrap read-only OAuth token<br/>append audit
  active --> active: periodic gate passes<br/>scope valid + hash matches + not expired
  active --> expired: now >= expires_at<br/>expiry sweep deletes wrapped_key_ciphertext<br/>gate denies, no silent renewal
  active --> revoked: user revokes (F3)<br/>delete wrapped_key_ciphertext = NULL<br/>append audit
  expired --> active: explicit renew + re-consent<br/>new lease + new key + audit
  revoked --> active: explicit new consent<br/>new lease + new key + audit
  expired --> [*]: token unrecoverable without re-consent
  revoked --> [*]: token unrecoverable without re-consent
```

Cryptographic shred and periodic gate sequence (F1, F2, F3):

```mermaid
sequenceDiagram
  participant U as User
  participant API as Backend Router
  participant D as packages/domain/consent
  participant DB as Database
  participant W as scheduler_worker
  U->>API: consent to current agreement version
  API->>D: grant_lease(db, family_id, oauth_token, scope, agreement_version)
  D->>D: Fernet.generate_key() -> per-lease wrapping key
  D->>D: wrap read-only token with wrapping key
  D->>DB: insert ConsentLease (hash, scope, expires_at, wrapped_key_ciphertext, wrapped_token)
  D->>DB: append consent.granted audit
  W->>D: evaluate_gate(db, family_id, scope) at scheduled period
  D->>DB: read active lease, verify hash/scope/expiry
  D-->>W: unwrapped read-only token (or DENY)
  W->>W: fetch fixture attachment in memory -> SHA-256 + filename only
  W->>D: build_minimal_classification_payload(hash, fields)
  W->>W: destroy attachment bytes in finally
  W->>DB: insert ConsentStatementRecord (filename, hash, tag) + audit
  U->>API: revoke consent
  API->>D: revoke_lease(db, lease_id)
  D->>DB: wrapped_key_ciphertext = NULL, status = revoked
  D->>DB: append consent.revoked audit
  Note over D,DB: wrapped_token remains but is irrecoverable;<br/>historical ConsentStatementRecord rows untouched
  W->>D: evaluate_gate at next period
  D-->>W: DENY -> no fetch, no processing
```

Periodic gate decision path (R2, R4, R5, R6, R11, R19):

```mermaid
flowchart TB
  A[Periodic tick / scheduled task due] --> B{Active lease for family?}
  B -->|no| X[Deny: no fetch, no processing]
  B -->|yes| C{expires_at > now?}
  C -->|no| X
  C -->|yes| D{agreement text hash == current?}
  D -->|no| X
  D -->|yes| E{requested scope within lease scope?}
  E -->|no| X
  E -->|yes| F{Unwrap token with lease key}
  F -->|key missing / decrypt fails| X
  F -->|ok| G[Fetch read-only fixtures -> hash + filename only]
  G --> H[Whitelist payload -> classify with verbatim cost tags]
  H --> I[Destroy attachment in finally -> persist hash record + audit]
```

### Implementation Constraints

- Import direction: `packages/domain` → `packages.db` only; no `apps/` imports inside `packages/`. Domain services accept `Session`; callers own `SessionLocal()` + `finally: close()`.
- Model placement: `ConsentLease`, `ConsentStatementRecord`, `ConsentAuditEvent` in `server/packages/db/models/`, exported from `server/packages/db/models/__init__.py`, re-exported through an `apps/backend/app/models/consent_lease.py` shim registered in `apps/backend/app/models/__init__.py` (the repo's registration convention — `apps/backend/app/database.py` is a re-export of `packages.db.session`, so the metadata is shared), registered in `server/apps/backend/alembic/env.py`, with an Alembic revision under `server/apps/backend/alembic/versions/` (guard fresh-DB bootstrap with `inspect` checks, following existing migrations).
- `CONSENT_KEK` in `server/packages/core/settings.py`; production fail-fast validation alongside `AI_ENCRYPTION_KEY` / `STORAGE_ENCRYPTION_KEY`. Never derive it from `SECRET_KEY`.
- Backend responses inherit `SnowflakeBase`; router root decorators use `""` (no 307); error codes added to `ErrorCode`, `ERROR_META`, and `zh-CN.json` / `en-US.json` locales.
- Wave A hard boundary: no `imaplib`, no live mailbox connection, no test mailbox, no network IMAP dependency. Fixtures only, and the grant path accepts only synthetic fixture tokens (A8).
- Backup boundary: `consent_leases` must not enter `export_family_data` with credential columns populated (A7); add a test asserting the backup payload never contains `wrapped_key_ciphertext` or `wrapped_token`.
- One active lease per family, enforced by a partial unique index on `family_id` where `status = 'active'`, following the precedent in `packages/db/models/device_session.py` (`uq_device_sessions_user_device_active`). `grant_lease` revokes any existing active lease in the same transaction, so replacement and re-consent are atomic.
- No plaintext OAuth tokens, attachment payloads, or per-lease wrapping keys in logs (`packages/core.logging.get_logger` only, parameterized calls).

### Sequencing

U1 → U2 → U3 → U4 → U5 → U6. U1 creates the schema and settings shared by all units; U2 provides the domain API; U3 exposes it over HTTP; U4 adds the expiry sweep that also shreds; U5 handles explicit revocation, shred, and KEK rotation; U6 proves the privacy lifecycle end-to-end with golden fixtures.

---

## Implementation Units

### U1. Consent lease schema, settings, and migration

- **Goal:** Persist leases, filename+hash statement records, structured append-only consent audit events, and a dedicated `CONSENT_KEK` setting.
- **Requirements:** R3, R6, R12, R13, R14, R15, R20; A1, A3, A6.
- **Dependencies:** none.
- **Files:**
  - `server/packages/db/models/consent_lease.py` (create)
  - `server/packages/db/models/__init__.py` (modify)
  - `server/apps/backend/app/models/consent_lease.py` (create — re-export shim, matching `apps/backend/app/models/family.py`)
  - `server/apps/backend/app/models/__init__.py` (modify — register shim)
  - `server/apps/backend/alembic/env.py` (modify)
  - `server/apps/backend/alembic/versions/<rev>_add_consent_lease_tables.py` (create)
  - `server/packages/core/settings.py` (modify)
  - `server/tests/packages/db/models/test_consent_lease_model.py` (create)
  - `server/tests/backend/conftest.py` (modify — set test `CONSENT_KEK`, import the three consent models so `Base.metadata.create_all()` creates their tables)
  - `server/tests/conftest.py` (modify — set test `CONSENT_KEK` before settings import)
- **Approach:**
  1. Define `ConsentLease` (Snowflake `id`, `family_id`, `user_id`, `agreement_version`, `agreement_text_hash` SHA-256, `scope_json` Text containing `mailbox_source` + `data_categories`, `expires_at` UTCDateTime, `status` active/expired/revoked, `wrapped_key_ciphertext` nullable Text, `wrapped_token` Text, `read_only_scope` Boolean default True, timestamps).
  2. Define `ConsentStatementRecord` (`id`, `family_id`, `lease_id`, `source_filename`, `file_hash_sha256`, `cost_tag` with CHECK constraint against the three verbatim tags, `processed_at`, `destroyed_at`); no content/body/parsed_text column.
  3. Define `ConsentAuditEvent` (`id`, `family_id`, `user_id`, `lease_id`, `event_type`, `agreement_version`, `agreement_text_hash`, `scope_json`, `expires_at`, `revoked_at`, `occurred_at`) with no update/delete paths.
  4. Add `CONSENT_KEK: str = ""` and production validation in `settings.py`; set a test key in `tests/backend/conftest.py` and `tests/conftest.py`.
  5. Add a partial unique index `uq_consent_leases_family_active` on `family_id` where `status = 'active'` (following `packages/db/models/device_session.py`), so a family can hold only one active lease.
  6. Add an Alembic revision with fresh-DB idempotency guard.
- **Patterns to follow:** `server/packages/db/models/rental_contract.py` (Snowflake id + UTCDateTime), `server/packages/db/models/security_audit_log.py` (append-only docstring), `server/apps/backend/alembic/versions/z4783a86brs1_add_agent_id_to_ai_chat_sessions.py` (bootstrap guard).
- **Test scenarios:**
  - Creating a lease with version, text hash, scope, expiry, and non-null wrapping key round-trips through the session; `id`, `family_id`, and `lease_id` are `BigInteger` columns.
  - `ConsentStatementRecord` persists `source_filename` + `file_hash_sha256` with no content column in `Base.metadata`.
  - Cost-tag CHECK constraint accepts each of the three verbatim tags and rejects any paraphrase or abbreviation.
  - Missing `CONSENT_KEK` fails fast in `ENVIRONMENT=production` and never falls back to `SECRET_KEY`.
  - Inserting a second `status='active'` lease for the same family violates `uq_consent_leases_family_active`; after the first is set to `expired` or `revoked` a new active lease inserts cleanly.
  - `export_family_data(db, family_id)` payload contains no `wrapped_key_ciphertext` and no `wrapped_token` (A7).
- **Verification:** Models registered in `Base.metadata`, Alembic upgrade succeeds on both fresh and existing DB, and `uv run pytest tests/packages/db/models/test_consent_lease_model.py` passes.

### U2. Consent domain service: grant, gate, audit, minimal payload

- **Goal:** Implement the lease lifecycle, Fernet credential wrapping, append-only audit, and privacy-minimal classification payload builder.
- **Requirements:** R1–R9, R13, R14, R18, R20; A1, A3, A4, A6.
- **Dependencies:** U1.
- **Files:**
  - `server/packages/domain/consent/__init__.py` (create)
  - `server/packages/domain/consent/agreement.py` (create)
  - `server/packages/domain/consent/service.py` (create)
  - `server/packages/domain/consent/crypto.py` (create)
  - `server/packages/domain/consent/audit.py` (create — append-only `consent_audit_events` writer; no `packages/domain/audit` import)
  - `server/tests/packages/domain/test_consent_service.py` (create)
- **Approach:**
  1. `agreement.py` holds `CURRENT_AGREEMENT_VERSION`, `CURRENT_AGREEMENT_TEXT`, `current_agreement_hash()` (SHA-256 of exact UTF-8 text), and `COST_TAGS` as a frozen tuple of the three verbatim strings.
  2. `crypto.py` generates a per-lease Fernet key via `Fernet.generate_key()`, wraps it under `CONSENT_KEK` with its own `_consent_fernet()` envelope, and wraps the read-only OAuth token with the per-lease key. It must not call `config_crypto.decrypt_config`, whose `SECRET_KEY` fallback would violate R8.
  3. `service.py` exposes `grant_lease(db, ...)`, `evaluate_gate(db, family_id, scope) -> LeaseGateResult` (carrying a lease generation/`updated_at` stamp), `revalidate_gate(db, gate_result)`, `unwrap_token(db, lease)`, `record_statement_hash(db, ...)`, and `build_minimal_classification_payload(...)`. Domain functions take `Session` and never call `SessionLocal()`. `grant_lease` revokes any existing active lease in the same transaction (one active lease per family).
  4. Gate denies when no lease exists, status != active, `expires_at <= now`, agreement text hash mismatch, or requested scope exceeds `scope_json` (R1, R2, R4, R5, R6, R11, R19).
  5. `build_minimal_classification_payload` applies the A4 whitelist and asserts forbidden keys (filename, email headers, sender, raw bytes) are absent; classification maps to `COST_TAGS` verbatim.
  6. Append one row to `consent_audit_events` per event with non-secret detail only. No `write_audit_log` call (KTD4).
- **Patterns to follow:** `server/packages/domain/audit/service.py` (session-injection shape and parameterized logging — pattern only, not an import), `server/packages/storage/config_crypto.py` (Fernet envelope), `server/packages/domain/AGENTS.md` (no cross-subdomain imports).
- **Test scenarios:**
  - `Covers AE1.` Gate with no lease for the family returns DENY and invokes no token unwrap.
  - `Covers AE2.` Lease with v1 text hash fails gate when `current_agreement_hash()` reflects v2; explicit re-consent to v2 grants a new active lease.
  - `Covers AE4.` Lease with `expires_at` in the past returns DENY without any DB status mutation.
  - Gate with requested `mailbox_source` or `data_categories` outside `scope_json` returns DENY.
  - `grant_lease` revokes the prior active lease in the same transaction and leaves exactly one active lease; the replacement gets a fresh wrapping key and the prior lease's `wrapped_token` no longer unwraps.
  - `Covers AE3.` A lease revoked after `evaluate_gate` returned OK is caught by `revalidate_gate` before persist; the cycle aborts and writes no `ConsentStatementRecord`.
  - `Covers AE3 (pre-revoke).` `unwrap_token` returns the read-only OAuth token for an active lease.
  - `build_minimal_classification_payload` returns exactly the A4 whitelist keys and omits filename, email headers, sender, and attachment bytes.
  - Every grant appends exactly one `consent.granted` row to `consent_audit_events` containing version, hash, scope, expiry, and subject; no token or key appears in it and `SecurityAuditLog` receives no consent row.
- **Verification:** `uv run pytest tests/packages/domain/test_consent_service.py` passes; no `SessionLocal()` call inside `packages/domain/consent/`.

### U3. Backend consent API and error codes

- **Goal:** Expose explicit opt-in consent grant, current-agreement read, status read, and revocation over authenticated HTTP.
- **Requirements:** R1, R3, R4, R9, R11, R13, R14, R20; A1, A3.
- **Dependencies:** U2.
- **Files:**
  - `server/apps/backend/app/routers/consent.py` (create)
  - `server/apps/backend/app/schemas/consent.py` (create)
  - `server/apps/backend/app/main.py` (modify — register router under `/api/v1`)
  - `server/apps/backend/app/errors/codes.py` (modify)
  - `server/apps/backend/app/errors/locales/zh-CN.json` (modify)
  - `server/apps/backend/app/errors/locales/en-US.json` (modify)
  - `server/apps/backend/app/services/audit_log.py` (modify if re-export needed)
  - `server/tests/backend/test_consent_router.py` (create)
- **Approach:**
  1. Router prefix `/consent`; endpoints: `GET ""` (current agreement version, text, text hash, active lease status), `POST "/grant"` (requires explicit `agreed: true`, `agreement_version`, `agreement_text_hash`, `scope`, `read_only_oauth_token`; returns `200` via `SnowflakeBase` schema), `POST "/revoke"` (revokes family's active lease; returns `200`), `GET "/audit"` (owner-only, tenant-isolated append-only event list). Root decorator uses `""` to avoid 307.
  2. Require `require_adult` dependency and verify `family_id` from the caller's identity; reject cross-family access.
  3. Reject grant when `agreed` is false or `agreement_text_hash != current_agreement_hash()`; reject `read_only_scope=false`. In Wave A the grant path accepts only synthetic fixture tokens (A8); live provider-token scope verification is deferred to the OAuth work and must land before any real token is accepted (R9).
  4. Add `ErrorCode.CONSENT_NOT_GRANTED` (403), `CONSENT_AGREEMENT_VERSION_MISMATCH` (409), `CONSENT_REQUIRED` (400), `CONSENT_ALREADY_REVOKED` (409) to `ERROR_META` and locales.
- **Patterns to follow:** `server/apps/backend/app/routers/admin_audit_logs.py` (owner-only tenant isolation), `server/apps/backend/app/schemas/base.py` (`SnowflakeBase`), `server/AGENTS.md` §URL Style & API Return Codes.
- **Test scenarios:**
  - Unauthenticated / child-role calls to `/api/v1/consent/grant` and `/api/v1/consent/revoke` are rejected.
  - `POST /api/v1/consent/grant` with `agreed=true` and current version/hash returns `200`, creates an active lease, and serializes `lease.id` as str.
  - `POST /api/v1/consent/grant` with `agreed=false` returns `400` and creates no lease.
  - `POST /api/v1/consent/grant` with stale `agreement_text_hash` returns `409` and creates no lease.
  - `POST /api/v1/consent/revoke` marks the lease revoked, nulls the wrapping key, stops gate checks, and appends a revocation audit entry.
  - A second `POST /api/v1/consent/grant` for a family that already holds an active lease returns `200`, leaves exactly one active lease, and shreds the replaced lease's key.
  - `GET /api/v1/consent` returns `200` directly with no 307 redirect, and shows status after grant, expiry, and revoke.
  - `GET /api/v1/consent/audit` returns only the caller's family consent events in append order.
- **Verification:** `uv run pytest tests/backend/test_consent_router.py` passes with `TestClient`; response IDs are strings.

### U4. Periodic execution: lease expiry sweep and reusable gate

- **Goal:** Give the consent layer its periodic execution — a scheduled sweep that expires lapsed leases — and expose the reusable gate the (deferred) mail-bill import job calls before any fetch.
- **Requirements:** R2, R6, R11, R19; A1, A3.
- **Dependencies:** U2.
- **Files:**
  - `server/apps/scheduler_worker/jobs/__init__.py` (modify)
  - `server/apps/scheduler_worker/scheduler.py` (modify — register the new job)
  - `server/apps/scheduler_worker/README.md` (modify — job inventory row)
  - `server/tests/scheduler_worker/test_consent_expire_job.py` (create)
- **Approach:**
  1. Add `consent_lease_expire_job` (daily cron, lazy imports inside the body, `max_instances=1`, `coalesce=True`, `replace_existing=True`) that queries leases with `status='active'` and `expires_at <= now`, sets `status='expired'`, **sets `wrapped_key_ciphertext = NULL`** (F3 and AE4 make expiry equivalent to revocation), and appends `consent.expired` audit (R5, R13, R14). The gate already denies by timestamp (KTD1), so no race can let work through even before the sweep runs.
  2. The gate itself stays the U2 `evaluate_gate` primitive. This unit adds the scheduler job only; it does not modify `scheduled_task_poll_job`, because no mail-bill scheduled task exists yet (out of scope). The deferred import job consumes `evaluate_gate` before fetch, which is what makes revocation stop the schedule (R11).
  3. Reuse `SessionLocal()` in `finally: close()`; register nothing else.
- **Patterns to follow:** `server/apps/scheduler_worker/AGENTS.md` (lazy imports, `max_instances=1`/`coalesce=True`/`replace_existing=True`), `snapshot_job`/`reminder_job` shape in `server/apps/scheduler_worker/jobs/__init__.py`.
- **Test scenarios:**
  - `Covers AE4.` A lease with `expires_at` in the past is moved to `status='expired'` by the job, gets `wrapped_key_ciphertext = NULL`, and gets one `consent.expired` audit entry.
  - `Covers AE4.` After the sweep, `unwrap_token` for the expired lease fails, matching revocation behaviour.
  - `Covers AE4.` Re-running the job leaves already-expired leases untouched and appends no duplicate audit entry.
  - A lease with `expires_at` in the future is left `active` and gets no audit entry.
  - `Covers AE3.` A revoked lease is not re-expired by the sweep and keeps its revocation audit entry intact.
  - `evaluate_gate` returns DENY for every expired, revoked, version-mismatched, missing, and out-of-scope lease (the gate the deferred import job will call).
- **Verification:** `uv run pytest tests/scheduler_worker/test_consent_expire_job.py` passes; job registration carries all three required APScheduler flags.

### U5. Revocation = cryptographic shred

- **Goal:** Make revocation permanently destroy decryptability of the wrapped OAuth token while preserving history and appending audit.
- **Requirements:** R10, R11, R12, R13, R14; A2.
- **Dependencies:** U2, U3.
- **Files:**
  - `server/packages/domain/consent/service.py` (modify)
  - `server/tests/packages/domain/test_consent_shred.py` (create)
  - `server/tests/backend/test_consent_router.py` (modify — revocation integration)
- **Approach:**
  1. `revoke_lease(db, lease_id)` sets `wrapped_key_ciphertext = NULL`, clears any in-memory key references, sets `status='revoked'` and `revoked_at`, and appends `consent.revoked` audit in one transaction; never deletes `wrapped_token` (so ciphertext remains provably unrecoverable) and never touches `ConsentStatementRecord`.
  2. `unwrap_token` raises/denies when `wrapped_key_ciphertext is None`; with the pre-revocation key captured in a test, Fernet decryption of `wrapped_token` fails with `InvalidToken`.
  3. Add `rotate_consent_kek(db, old_kek, new_kek)` that re-wraps every live (active, not past `expires_at`) lease's wrapping key under the new `CONSENT_KEK`; the operator then discards the old KEK from the environment, so a suspected KEK leak has a containment path (KTD2). Entry point: `uv run python -m apps.backend.scripts.rotate_consent_kek --old-kek <OLD> --new-kek <NEW>`.
- **Patterns to follow:** `server/packages/domain/audit/service.py`, `server/packages/domain/consent/crypto.py`.
- **Test scenarios:**
  - `Covers AE3.` After `revoke_lease`, `wrapped_key_ciphertext` is `NULL`, `status='revoked'`, and `unwrap_token` fails.
  - `Covers AE3.` Ciphertext captured before revocation cannot be decrypted using the original per-lease Fernet key if that key is discarded — no master key or `SECRET_KEY` derivation can reconstruct it.
  - `Covers AE6.` Pre-existing `ConsentStatementRecord` rows (filename + hash only) still exist after revocation with unchanged values, and no new rows are created on subsequent gate ticks.
  - `consent.granted` and `consent.revoked` rows persist in `consent_audit_events` and are untouched by `purge_old_audit_logs(retention_days=0)` (the sweep only reads `SecurityAuditLog`).
  - After `rotate_consent_kek`, active leases unwrap under the new KEK and fail under the old one; revoked leases stay unreadable.
  - Revoking an already-revoked lease is idempotent and does not append a duplicate event.
- **Verification:** `uv run pytest tests/packages/domain/test_consent_shred.py server/tests/backend/test_consent_router.py` passes.

### U6. Privacy-minimal fixture lifecycle and verbatim cost tags

- **Goal:** Prove with golden fixtures that downloaded bytes are reduced to filename + SHA-256, destroyed after processing, never written to local disk, and sent to the model only as the A4 whitelist with verbatim cost tags.
- **Requirements:** R9, R12, R13, R14, R15, R16, R17, R18, R20; A2, A4, A6.
- **Dependencies:** U2, U4.
- **Files:**
  - `server/tests/packages/domain/fixtures/consent/` (create — golden synthetic statement samples, no real bank data)
  - `server/tests/packages/domain/test_consent_privacy_lifecycle.py` (create — also hosts `FixtureAttachmentSource` and `process_fixture_statements`, so the fixture harness does not ship as production domain code)
- **Approach:**
  1. Define `FixtureAttachmentSource` (synthetic `(filename, bytes)` only; no `imaplib` import anywhere in this feature) and `process_fixture_statements(db, lease, source, classifier)` in the test module — production `packages/domain/consent/` keeps only gate evaluation, key wrapping, audit append, hash recording, and payload construction — that:
     - verifies gate + read-only scope,
     - computes SHA-256 in memory from attachment bytes,
     - revalidates the gate immediately before persisting (`revalidate_gate`) and aborts the cycle if it fails,
     - persists `ConsentStatementRecord(source_filename, file_hash_sha256, cost_tag)` only,
     - builds the A4 whitelist payload via U2,
     - invokes an injected classifier returning one of `COST_TAGS`,
     - destroys bytes in a `finally` block and clears intermediate references,
     - appends one `consent.statement_processed` row to `consent_audit_events` (F2, A6).
  2. Golden fixture assertions: record count equals fixture count; no temporary files under the working directory or `UPLOAD_DIR`; payload bytes contain no filename/email/body; tag equals one of the three exact strings.
  3. Add a static guard test asserting `imaplib` is not imported by `packages/domain/consent/` or `apps/backend/app/routers/consent.py`.
- **Patterns to follow:** `server/packages/domain/AGENTS.md`, `server/packages/core/logging.py` (no sensitive data in logs).
- **Test scenarios:**
  - `Covers AE5.` Given a golden fixture attachment, after `process_fixture_statements` the `ConsentStatementRecord` contains only filename + SHA-256 + verbatim cost tag; the bytes buffer and any temp artifacts are destroyed.
  - `Covers AE5.` No new file is created under `UPLOAD_DIR`, `/tmp` scratch, or the package directory during a full fixture cycle.
  - `Covers R18.` The recorded/replayed model payload contains exactly `sha256_hash`, `amount`, `currency`, `merchant`, `transaction_date`, `category_hint`, with no filename, sender, email headers, or attachment body.
  - `Covers R20.` For two distinct golden fixtures, output tags are exactly `生存成本：体面活着的底线` and `投资成本：未来能变现的种子` (and the third tag is exercised by a third fixture) with exact string equality, no translation or abbreviation.
  - `Covers AE6.` Revoking after fixture processing preserves all `ConsentStatementRecord` rows and a subsequent fixture cycle refuses to add new rows.
  - `Covers A6.` One `consent.statement_processed` audit row is appended per processed fixture, carrying no filename content, token, or bytes.
  - Static check: no `imaplib` / IMAP connection import in Wave A consent code.
- **Verification:** `uv run pytest tests/packages/domain/test_consent_privacy_lifecycle.py` passes; filesystem assertions show zero retained attachment bytes.

---

## Verification Contract

Wave A is offline/fixture verification only: no live mailbox, no real IMAP connection, no test mailbox. The hard gate requires both the consent-lease-plus-crypto-shred mechanism (this plan) and the zero-disk guarantee (a separate plan) to have landed before any real mailbox is connected.

| Gate | Command | Pass criterion |
|------|---------|----------------|
| Domain unit + privacy lifecycle | `cd server && uv run pytest tests/packages/domain/test_consent_service.py tests/packages/domain/test_consent_shred.py tests/packages/domain/test_consent_privacy_lifecycle.py -v` | All pass, zero disk artifacts |
| DB/model tests | `cd server && uv run pytest tests/packages/db/models/test_consent_lease_model.py -v` | All pass |
| Router tests | `cd server && uv run pytest tests/backend/test_consent_router.py -v` | All pass, no 307, IDs as str |
| Expiry sweep tests | `cd server && uv run pytest tests/scheduler_worker/test_consent_expire_job.py -v` | All pass |
| Backup exclusion | `cd server && uv run pytest tests/packages/domain/test_backup_export.py -v` | Payload contains no consent credential columns |
| Regression | `cd server && uv run pytest tests/backend/ tests/packages/db/ tests/packages/domain/ tests/scheduler_worker/ -q` | No regressions |
| Lint / format / types | `cd server && uv run ruff check packages/domain/consent/ packages/db/models/consent_lease.py apps/backend/app/routers/consent.py apps/scheduler_worker/jobs/ && uv run ruff format --check <touched files> && uv run mypy packages/domain/consent/ --explicit-package-bases` | Clean |
| Migration | `cd server/apps/backend && uv run alembic upgrade head` | Clean on fresh and existing DB |

Quality signal: every acceptance example AE1–AE6 has a named test scenario in U2, U4, U5, or U6.

---

## Definition of Done

- R1–R18 and R20 are implemented and covered by the test scenarios named in U1–U6. R19 is delivered as the lease-gate predicate (`evaluate_gate`) plus the expiry sweep; the mail-bill scheduled import task that consumes the gate is deferred gated work and is not part of this wave.
- `wrapped_key_ciphertext` deletion is the sole revocation mechanism; `unwrap_token` cannot succeed after revocation; no key derivation from `SECRET_KEY`.
- `evaluate_gate` denies missing / expired / revoked / version-mismatched / out-of-scope leases, and the deferred mail-bill import job calls it (plus `revalidate_gate`) before any fetch and before persisting a statement.
- Consent audit has one authoritative append-only sink (`consent_audit_events`) that the 90-day retention purge never touches; no token, wrapping key, or attachment content appears in logs or audit rows.
- Only `source_filename`, `file_hash_sha256`, and verbatim `cost_tag` are persisted for statements; attachment bytes are destroyed after processing and never written to local disk.
- Cost tags appear verbatim: `生存成本：体面活着的底线`, `投资成本：未来能变现的种子`, `浪费成本：为情绪买单`.
- Zero `imaplib` / live-mailbox code in this wave; Wave A verification is fully offline/fixture-based.
- Consent credential columns (`wrapped_key_ciphertext`, `wrapped_token`) never appear in the family backup payload, and a family holds at most one active lease.
- No abandoned experimental code or TODO/stub tests left in the diff; all Verification Contract commands pass.

---

## Deferred / Open Questions

- **Consent subject: household or individual? — RESOLVED (2026-12-23): household-level.** The user confirmed A1 stands: the household (`family_id`) is the unit of consent. Any adult member can grant or revoke for the whole household, and two adults cannot hold independent consents under one family. Recorded as settled; no schema change.
- **Product Contract wording on R7.** R7 names `encrypt_config`, but that function's `SECRET_KEY` fallback would violate R8. The implementation-side resolution is recorded in KTD2; the Product Contract text was deliberately left unchanged by this review.
- **Read-only scope verification for live tokens (A8).** Wave A accepts only synthetic fixture tokens; provider-issued scope verification must land with the deferred OAuth work before any real token is accepted.
