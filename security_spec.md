# Security Specification — Recipe AI (RAG + Admin Dashboard)

## 1. Data Invariants
1. User private data lives strictly under `/users/{userId}` and is accessible only by `request.auth.uid == userId` with `request.auth.token.email_verified == true`.
2. Administrator authority is derived solely from `isBootstrappedAdmin()` (verified email matching `baleshmelavanki49@gmail.com`) or existence of `/admins/{request.auth.uid}` with verified email — never from client claims or user profile fields.
3. Ordinary users (and unauthenticated RAG queries) can only read/list `/recipes/{recipeId}` documents where `published == true`. Unpublished drafts are strictly admin-only.
4. Only administrators can create, update, or delete `/recipes/{recipeId}`, `/categories/{categoryId}`, or `/admins/{adminUid}`.
5. Every document ID path variable must satisfy `^[a-zA-Z0-9_\-]+$` and length `<= 128`.
6. Strict key allowlists (`hasAll` + `hasOnly` on create; `diff().affectedKeys().hasOnly(...)` on update) block shadow fields.
7. All string fields enforce explicit `.size()` bounds; all array fields enforce `.size()` bounds and first-element type validation when non-empty.
8. All timestamps (`createdAt`, `updatedAt`, `viewedAt`) are validated against `request.time`. Immutable owner/creator/timestamp fields cannot be modified on update.
9. The bootstrapped administrator record cannot be deleted by an admin action to prevent accidental lockout.

## 2. The "Dirty Dozen" Payloads (All Must Fail with PERMISSION_DENIED)
1. **Cross-user profile read**: User B reads `/users/userA`.
2. **Ordinary user recipe creation**: Non-admin creates `/recipes/maggi-1`.
3. **Ordinary user reading unpublished draft**: Non-admin gets `/recipes/draft-1` where `published: false`.
4. **Blanket unpublished recipe listing**: Non-admin queries `/recipes` without `where('published', '==', true)`.
5. **Admin self-escalation**: Non-admin creates `/admins/myUid` with `role: "admin"`.
6. **Unverified email admin spoofing**: Unverified account (`email: "baleshmelavanki49@gmail.com"`, `email_verified: false`) writes `/recipes/r1`.
7. **Shadow field injection on recipe**: Admin creates `/recipes/r1` with extra field `internalSecret: "abc"`.
8. **Ordinary user category edit**: Non-admin updates `/categories/noodles`.
9. **Immutable creator hijack**: Admin updates `/recipes/r1` changing `createdBy` to another UID.
10. **Client timestamp forgery**: Admin creates `/recipes/r1` with `createdAt: "2020-01-01T00:00:00Z"`.
11. **Oversized ingredients / array poisoning**: Admin creates `/recipes/r1` with `ingredients: [12345]`.
12. **ID poisoning attack**: Admin creates `/recipes/${'x'.repeat(300)}`.
