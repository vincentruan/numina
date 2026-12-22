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
