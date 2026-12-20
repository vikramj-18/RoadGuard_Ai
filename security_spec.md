# ROADGUARD AI — Security Specification & Data Invariants

## 1. Core Data Invariants
- Every user profile under `/users/{userId}` contains PII (`email`) and is readable strictly by the owner (`request.auth.uid == userId`) or a verified `super_admin`.
- Every RBAC role assignment under `/userRoles/{userId}` prevents self-elevation: non-admins may only initialize their own record with `role == 'viewer'`.
- All write operations require `request.auth != null` and `request.auth.token.email_verified == true`.
- All document IDs match `^[a-zA-Z0-9_\-]+$` and are at most 128 characters.
- All timestamps (`createdAt`, `updatedAt`) are validated against `request.time`.
- Incidents follow lifecycle integrity and cannot be modified after reaching terminal status `closed` except by a verified `super_admin`.
- Audit logs are append-only (`update` and `delete` denied for all non-admins).
- All operational list queries check `resource.data.orgId == 'roadguard-default'` alongside `hasOrgAccess()` or `isAdmin()` or `resource.data.createdBy == request.auth.uid`.

## 2. Adversarial "Dirty Dozen" Payloads (All Expected: PERMISSION_DENIED)
1. Unauthenticated read of `/roadSegments/seg-1`
2. Unverified admin email spoof (`email: "vikram.j2025aids@sece.ac.in"`, `email_verified: false`) writing to `/riskConfig/default`
3. Non-owner reading `/users/other-uid` (PII leak attempt)
4. Viewer self-elevating `/userRoles/{uid}` from `viewer` to `super_admin`
5. Shadow field injection (`isVerified: true`) on `/incidents/inc-1` creation
6. Oversized ID string (>128 chars) on `/incidents/{longId}`
7. Client-forged `createdAt` timestamp on `/nearMissEvents/nm-1`
8. Spoofed `createdBy` UID not matching `request.auth.uid` on `/behaviourEvents/bh-1`
9. Updating a `closed` incident as a non-admin analyst
10. Deleting an immutable `/auditLogs/log-1` entry
11. Unbounded string (>2000 chars) in `/incidents/inc-1.description`
12. Non-admin modifying `/riskConfig/default` factor weights
