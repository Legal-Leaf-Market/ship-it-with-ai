# Document reading primitives

The current site is static and has no private processing service. The document-reading helpers are browser-side utilities only. They do not upload, persist, or auto-post extracted financial data.

`public/assets/document-verification.mjs` provides:

- Signature checks used by the project attachment picker. These are a convenience for visitors, not a security boundary. A receiving service must validate file content and enforce size and archive limits independently.
- `routePdfPage(page, text)`, which marks pages with little or garbled native text as `ocr_required`. It makes no OCR request and does not claim that a page was read.
- `sha256Hex(bytes)`, which fingerprints the original bytes with Web Crypto.
- `parseMoneyToCents(value)`, which accepts exact decimal strings and returns safe integer cents.
- `reconcileStatement(statement)` and `createVerificationEnvelope(document, statement)`, which compute the ending balance from opening balance plus credits less debits and return `PASSED` only for an exact tie-out.

OCR execution, PDF page extraction, financial-document storage, and ledger posting remain out of scope until a private processing architecture and its retention, authorization, and visitor-disclosure rules are defined.

Run the focused checks with:

```sh
node --test scripts/document-verification.test.mjs
```
