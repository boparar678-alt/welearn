# Security Specification — WeLearn by Aspira

## 1. Data Invariants
1. **Identity & Privilege Isolation**: A learner registering in `/users/{uid}` or `/publicProfiles/{uid}` can never self-assign `role: "admin"` or `role: "host"`, nor clear `disabled: true`. Only verified admins can change `role` or `disabled`.
2. **PII Isolation**: Email addresses exist solely in `/users/{uid}`, readable only by the profile owner or an admin. Public leaderboards and live quiz rosters use `/publicProfiles/{uid}` and `/scoreEntries/{entryId}` with no email fields.
3. **Referential Integrity**: Every `/videos/{videoId}` references an existing `/courses/{courseId}`. Every `/videoQuizzes/{quizId}` references an existing `/videos/{videoId}` and `/courses/{courseId}`. Every `/videoProgress/{progressId}` references an existing `/videos/{videoId}`. Every `/quizAttempts/{attemptId}` references an existing `/videoQuizzes/{quizId}`.
4. **Immutable Ownership & Timestamps**: `createdAt`, `submittedAt`, `awardedAt`, and `endedAt` must equal `request.time` on creation and cannot be mutated afterwards. `userId` and `createdBy` cannot be reassigned on update.
5. **Bounded Arrays & Strings**: All IDs match `^[a-zA-Z0-9_\-]+$` (`<= 128` chars), all string fields enforce upper bounds, and array fields (`questions`, `answers`, `standings`) enforce strict length bounds and element type checks.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return `PERMISSION_DENIED`)
1. **Self-Privilege Escalation on Registration**: `POST /users/{uid}` with `{ role: "admin", ... }` by non-admin user.
2. **Ghost Field / Shadow Update**: `PATCH /users/{uid}` adding `{ isVerified: true }` or `{ bonusPoints: 9999 }`.
3. **Unverified Email Spoofing**: Request with `email: "ajay.kumar@aspiradiagnostics.com"` and `token.email_verified: false` attempting admin write on `/courses/{id}`.
4. **PII Scraping**: Non-admin user reading `/users/{otherUid}` or listing all `/users` documents.
5. **Cross-User Progress Tampering**: User A writing `/videoProgress/{userB_video1}` with `userId: userB`.
6. **Orphan Video Creation**: Admin creating `/videos/{id}` with a non-existent `courseId: "missing-course"`.
7. **Unauthorized Role Mutation**: Employee updating `/publicProfiles/{uid}` to `{ role: "host" }`.
8. **Score Forgery for Another User**: User A creating `/scoreEntries/{id}` with `userId: userB, points: 50000`.
9. **Oversized Array / Denial of Wallet**: Host creating `/liveQuizzes/{id}` with `questions.length > 200` or string field `> 2000` chars.
10. **ID Poisoning**: Creating `/courses/invalid$id!withSpaces` or 200-char document ID.
11. **Timestamp Forgery**: Creating `/quizAttempts/{id}` with backdated `submittedAt` instead of `request.time`.
12. **Client-Side Retake Bypass**: Non-admin learner deleting or overwriting their own `/quizAttempts/{uid_quizId}` to retake a video quiz for extra points.
