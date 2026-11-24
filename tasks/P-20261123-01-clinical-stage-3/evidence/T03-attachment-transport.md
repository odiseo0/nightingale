# T03 · Attachment transport design and loopback probes

**Date:** 2026-11-23
**Status:** Frozen for C01
**Code:** `APITransport::attachment_content` + shared `send_raw` pipeline in `src-tauri/src/platform/http.rs`; probes in the same file's test module.

## 1. Design (frozen)

- **Explicit byte path:** `attachment_content(path, token)` performs a bounded GET (`Accept: */*`) and returns `AttachmentContent { bytes, content_type }` plus the correlation ID. The JSON pipeline (`request/request_with_query`) is unchanged in behavior after the `send_raw` extraction.
- **Ceilings (from the fixed contract, not invented):** per-operation 64 KiB (`maxOperationBytes=65536`) and per-batch 1 MiB (`maxBodyBytes=1048576`) bound *upload* operations; the client also refuses request bodies over 1 MiB before sending. *Download* bodies are bounded by the existing transport `response_limit` (8 MiB) with both `Content-Length` and chunked-read guards; OpenAPI pins no download size, so no new limit was invented.
- **No redirects:** the client builder keeps `redirect(Policy::none())`; any 3xx now maps to `INVALID_RESPONSE` (previously `UNKNOWN`) so a storage redirect can never be followed silently. This changed one existing loopback expectation (302 → `INVALID_RESPONSE`), recorded here.
- **Privacy:** bytes never enter snapshots, deltas, SSE, observability events, logs, or error strings (`APIFailure` carries only status/code/correlation). Error bodies from the server are parsed for the code and dropped; the message never surfaces. No public/signed URL, `storageKey`, prefetch, cache, or offline fabrication.
- **Upload side:** the exact contractual payload (`patientId`, `fileName`, `contentType`, `byteSize`, lowercase `sha256`, `contentBase64`, optional `reportId`) is persisted in `clinical_local` and Outbox in one transaction (T09/T20). Encoded operation size is validated against the 64 KiB ceiling **before persistence** with a controlled error and no intention write; server 413 maps to `PAYLOAD_TOO_LARGE`.
- **Download side (T21 consumer):** the clinical layer reauthorizes `diagnosticReports:read` immediately before calling `attachment_content`, verifies length and SHA-256 against accepted metadata, and returns bytes plus permitted metadata through the specific IPC command. Byte lifetime/presentation belongs to the later UI plan.

## 2. Loopback probe results (recorded 2026-11-23)

Executed against the in-process loopback server (`127.0.0.1:0`, one request per server):

| Probe | Wire behavior observed | Client outcome |
|---|---|---|
| Success, binary body | `200`, `Content-Type: application/pdf`, `Content-Length: 18`, raw `%PDF-1.4 synthetic` bytes, `X-Correlation-ID` present | Exact 18 bytes returned verbatim; `content_type = "application/pdf"`; correlation ID captured; request carried `Authorization: Bearer <synthetic>` and correct path |
| Success, JSON body form | `200`, `Content-Type: application/json`, body `{"contentBase64":"U3ludGhldGljIQ=="}` | Raw JSON body returned verbatim as bytes (`content_type = "application/json"`). OpenAPI's 200 schema is empty, so both wire forms must be handled; the clinical layer (T21) validates content against metadata and decides |
| Redirect | `302` + `Location: https://storage.example/…` | `INVALID_RESPONSE`; not followed; the storage host never appears in the error |
| Forbidden | `403` + `RemoteError PERMISSION_DENIED` | `PERMISSION_DENIED`; server message (`synthetic-secret`) absent from the error |
| Not found | `404` + `RemoteError NOT_FOUND` | `NOT_FOUND`; message absent from the error |
| Oversized (declared) | `200` + `Content-Length: 99999999` | `RESPONSE_TOO_LARGE` before body read |
| Upload 413 | `413` + `RemoteError PAYLOAD_TOO_LARGE` on the operations route | `PAYLOAD_TOO_LARGE` (existing JSON path, reconfirmed) |

Probes are fictional (`synthetic` bytes/tokens); no real data, no real storage.

## 3. Open items for T21

- The **real** success body/content type must be confirmed against the development API (the loopback records handling, not the production wire form).
- Hash/length mismatch, revoked-between-metadata-and-download, and chunked-without-length oversized bodies get dedicated tests with the clinical consumer.
