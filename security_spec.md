# DocuMind AI Security Specification (Payload-First TDD)

## 1. Data Invariants
1. **Strict Ownership**: Every document, chunk, conversation, message, summary, extraction, and comparison belongs to a single `ownerUid` matching `request.auth.uid`.
2. **Email Verification Gate**: Write mutations require `request.auth.token.email_verified == true`.
3. **PII Isolation**: `/users/{userId}` can only be read (`get`), created, or updated by the owning user (`userId == request.auth.uid`). Listing `/users` is denied.
4. **Master Gate on Subcollections**: `/conversations/{conversationId}/messages/{messageId}` verifies via `get()` that the parent `/conversations/{conversationId}` document exists and belongs to `request.auth.uid`.
5. **Relational Integrity on Chunks & Summaries**: Creating a `documentChunk`, `summary`, or `extraction` requires `exists()` and ownership check on the parent `/documents/{documentId}`.
6. **Terminal State Locking**: Once a `/documents/{documentId}` has `processingStatus` equal to `'ready'` or `'failed'`, `processingStatus` cannot be mutated again.
7. **Temporal & Immutable Integrity**: `createdAt` must equal `request.time` on create and remain immutable on update; `ownerUid` and entity IDs are immutable.
8. **Size & Type Hardening**: All path IDs match `^[a-zA-Z0-9_-]+$` and length `<= 160`. Every string and list has explicit upper bounds.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Read**: `GET /documents/doc1` with `auth: null` -> `PERMISSION_DENIED`.
2. **Cross-User Document Access**: `GET /documents/doc_alice` as Bob -> `PERMISSION_DENIED`.
3. **Unscoped List Query**: `LIST /documents` without `where('ownerUid', '==', uid)` -> `PERMISSION_DENIED`.
4. **Identity Spoofing on Create**: `CREATE /documents/doc_new` with `ownerUid: "alice"` signed in as Bob -> `PERMISSION_DENIED`.
5. **Shadow / Ghost Field Injection**: `CREATE /users/bob` with extra key `isAdmin: true` -> `PERMISSION_DENIED`.
6. **Unverified Email Write**: `CREATE /documents/doc_new` with `email_verified: false` -> `PERMISSION_DENIED`.
7. **Path ID Poisoning**: `CREATE /documents/../../etc/passwd` or 500-char ID -> `PERMISSION_DENIED`.
8. **Orphan Chunk Creation**: `CREATE /documentChunks/c1` referencing non-existent `documentId: "missing"` -> `PERMISSION_DENIED`.
9. **Cross-Tenant Message Injection**: `CREATE /conversations/conv_alice/messages/m1` as Bob -> `PERMISSION_DENIED`.
10. **Terminal State Bypass**: `UPDATE /documents/doc_ready` changing `processingStatus` from `'ready'` to `'processing'` -> `PERMISSION_DENIED`.
11. **Backdated Timestamp Attack**: `CREATE /summaries/s1` with `createdAt` set to a client-chosen past date instead of server `request.time` -> `PERMISSION_DENIED`.
12. **PII Directory Enumeration**: `LIST /users` as an authenticated user -> `PERMISSION_DENIED`.
