# InkNote Security Specification

## Data Invariants
1. All cloud backup notebooks live strictly under `/users/{userId}/notebooks/{notebookId}` where `userId == request.auth.uid` and `email_verified == true`.
2. Every notebook, page, and chunk document requires `ownerId == request.auth.uid`. `ownerId`, `notebookId`, `pageId`, and `createdAt` are immutable on update.
3. No shadow fields are allowed on create (`hasAll` + `hasOnly`) or update (`affectedKeys().hasOnly(...)`).
4. Pages require their parent notebook to exist and belong to the authenticated user. Chunks require their parent page to exist and belong to the authenticated user.
5. `elements` inside a chunk are native maps (never JSON strings) capped at 250 elements per chunk.

## Red Team Dirty Dozen Test Payloads (All Rejected)
1. Unauthenticated read of `/users/u1/notebooks/nb1`
2. Unverified email user write to `/users/u1/notebooks/nb1`
3. Cross-user get/list of `/users/victim/notebooks` by attacker `u2`
4. Identity spoofing: `ownerId: "victim"` created under `/users/u1/notebooks/nb1`
5. Shadow field injection: `isAdmin: true` added on notebook create
6. Oversized title (> 120 chars) on notebook create/update
7. Invalid ID path variable (`nb/../../bad` or > 128 chars)
8. Invalid paperStyle (`"parchment"`)
9. Client-forged `updatedAt` timestamp != `request.time`
10. Mutating immutable `createdAt` or `ownerId` on update
11. Orphaned page write referencing a non-existent parent notebook
12. Value poisoning on chunk: `elements` exceeding 250 items or containing a non-map first item
