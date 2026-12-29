# AegisQuant Trader Security Specification

## Data Invariants
1. Every document under `/users/{userId}` and its subcollections (`settings`, `brokerProfiles`, `closedTrades`) belongs exclusively to `request.auth.uid == userId` and requires `request.auth.token.email_verified == true` on writes.
2. Zero brokerage passwords, MT5 trading credentials, API keys, or bearer secrets may ever be stored in Firestore.
3. All `ownerId` fields must equal `request.auth.uid` on create and remain immutable on update.
4. All document IDs (`userId`, `settingId`, `profileId`, `tradeId`) must match `^[a-zA-Z0-9_\-]+$` with length `<= 128`.
5. All string fields enforce explicit `.size()` upper bounds matching `firebase-blueprint.json`.
6. All timestamps (`createdAt`, `updatedAt`) must equal `request.time` on write.
7. All `create` operations enforce `hasAll` + `hasOnly` (no shadow fields), and all `update` operations validate via `isValid*()` plus `affectedKeys().hasOnly(...)`.
8. All `list` operations explicitly enforce `resource.data.ownerId == request.auth.uid`.

## Dirty Dozen Payloads (Must All Return PERMISSION_DENIED)
1. Unauthenticated read of `/users/alice/settings/trading`
2. Cross-user read of `/users/bob/brokerProfiles/fxpro_1` while signed in as `alice`
3. Unverified email write to `/users/alice` (`email_verified: false`)
4. Shadow field injection on `/users/alice/brokerProfiles/fxpro_1` adding `{ "password": "secret" }`
5. Identity spoofing on `/users/alice/brokerProfiles/fxpro_1` with `{ "ownerId": "bob" }`
6. Oversized document ID `/users/alice/closedTrades/<150-char-id>`
7. Oversized `brokerName` string (length 200 > max 64) on `/users/alice/brokerProfiles/fxpro_1`
8. Client-spoofed `createdAt` timestamp not equal to `request.time`
9. Mutating immutable `ownerId` or `createdAt` on `/users/alice/brokerProfiles/fxpro_1` update
10. Invalid `accountType` enum value `"SuperLive"` on `/users/alice/brokerProfiles/fxpro_1`
11. Unbounded `list` query on `/users/bob/closedTrades` as `alice`
12. Creating `/users/alice/closedTrades/t1` with invalid `direction: "HEDGE"` or negative `lots: -5`
