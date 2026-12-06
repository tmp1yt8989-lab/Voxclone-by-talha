# Firestore Security Specification (`security_spec.md`)

## 1. Data Invariants
1. **Owner-Only PII Isolation**: A user's private profile document (`/users/{userId}/private/profile`) contains verified Gmail (`email`) and can only be read, created, or updated by `request.auth.uid == userId` with `request.auth.token.email_verified == true`.
2. **PII-Free Username Reservation**: `/usernames/{usernameLower}` contains only `uid`, `username`, and `createdAt` (never email or credentials), cannot be listed globally, and can only be created when the target document does not already exist and `uid == request.auth.uid`.
3. **Immutable Ownership & Timestamps**: `uid`, `email`, and `createdAt` cannot be modified after creation; `createdAt` and `updatedAt` must equal `request.time`.
4. **No Self-Assigned Privileges**: No `role` or `isAdmin` fields exist on user documents; extra shadow keys are blocked via `keys().hasOnly(...)`.

## 2. Dirty Dozen Adversarial Payloads
1. Unauthenticated read of `/users/userA/private/profile` -> `PERMISSION_DENIED`.
2. Authenticated `userB` reading `/users/userA/private/profile` -> `PERMISSION_DENIED`.
3. Unverified email (`email_verified: false`) writing `/users/userA/private/profile` -> `PERMISSION_DENIED`.
4. Spoofed `uid` (`uid: "userB"` by `userA`) on create -> `PERMISSION_DENIED`.
5. Shadow field injection (`{ ..., isAdmin: true }`) on profile create -> `PERMISSION_DENIED`.
6. Oversized username (> 24 chars) or invalid symbols (`admin$`) -> `PERMISSION_DENIED`.
7. Client-forged `createdAt` timestamp not equal to `request.time` -> `PERMISSION_DENIED`.
8. Mutating `email` or `uid` on profile update -> `PERMISSION_DENIED`.
9. Blanket `list` query on `/usernames` -> `PERMISSION_DENIED`.
10. Overwriting an existing `/usernames/taken_name` reservation owned by `userA` as `userB` -> `PERMISSION_DENIED`.
11. Deleting `/usernames/taken_name` owned by `userA` as `userB` -> `PERMISSION_DENIED`.
12. Writing to any undefined collection `/arbitrary/doc` -> `PERMISSION_DENIED`.
