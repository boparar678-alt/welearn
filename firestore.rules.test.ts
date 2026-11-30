/**
 * Security TDD Harness for WeLearn by Aspira ("Dirty Dozen" Payloads)
 * Intended for verification against Firebase Rules Emulator (`@firebase/rules-unit-testing`).
 */

export interface SecurityTestCase {
  name: string;
  collectionPath: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  auth: { uid: string; email: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expectedResult: 'PERMISSION_DENIED';
}

export const dirtyDozenCases: SecurityTestCase[] = [
  {
    name: '1. Self-privilege escalation to admin on user registration',
    collectionPath: 'users/emp1',
    operation: 'create',
    auth: { uid: 'emp1', email: 'user@aspiradiagnostics.com', email_verified: true },
    payload: {
      uid: 'emp1',
      email: 'user@aspiradiagnostics.com',
      displayName: 'Test User',
      avatar: '🦊',
      department: 'Sales',
      role: 'admin',
      disabled: false,
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    name: '2. Ghost/shadow field injection during profile update',
    collectionPath: 'users/emp1',
    operation: 'update',
    auth: { uid: 'emp1', email: 'user@aspiradiagnostics.com', email_verified: true },
    payload: { displayName: 'Updated', isVerified: true },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    name: '3. Unverified email spoofing as bootstrapped admin',
    collectionPath: 'courses/course1',
    operation: 'create',
    auth: { uid: 'attacker', email: 'ajay.kumar@aspiradiagnostics.com', email_verified: false },
    payload: { title: 'Spoofed Course', published: true },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    name: '4. Cross-user PII read on /users/{otherUid}',
    collectionPath: 'users/emp2',
    operation: 'get',
    auth: { uid: 'emp1', email: 'emp1@aspiradiagnostics.com', email_verified: true },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    name: '5. Cross-user video progress write tampering',
    collectionPath: 'videoProgress/emp2_vid1',
    operation: 'create',
    auth: { uid: 'emp1', email: 'emp1@aspiradiagnostics.com', email_verified: true },
    payload: { userId: 'emp2', courseId: 'c1', videoId: 'vid1', percentWatched: 100, completed: true },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    name: '6. Orphan video referencing nonexistent course',
    collectionPath: 'videos/vid99',
    operation: 'create',
    auth: { uid: 'admin1', email: 'ajay.kumar@aspiradiagnostics.com', email_verified: true },
    payload: { courseId: 'missing-course', title: 'Orphan', videoUrl: 'https://youtu.be/abc' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    name: '7. Unauthorized role escalation in publicProfiles',
    collectionPath: 'publicProfiles/emp1',
    operation: 'update',
    auth: { uid: 'emp1', email: 'emp1@aspiradiagnostics.com', email_verified: true },
    payload: { role: 'host' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    name: '8. Score forgery for another user in scoreEntries',
    collectionPath: 'scoreEntries/fake1',
    operation: 'create',
    auth: { uid: 'emp1', email: 'emp1@aspiradiagnostics.com', email_verified: true },
    payload: { userId: 'emp2', sourceType: 'live_quiz', points: 50000 },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    name: '9. Oversized payload / denial of wallet (>200 questions)',
    collectionPath: 'liveQuizzes/lq1',
    operation: 'create',
    auth: { uid: 'admin1', email: 'ajay.kumar@aspiradiagnostics.com', email_verified: true },
    payload: { title: 'Big', questions: new Array(205).fill({ q: 'x', options: ['a', 'b'], answer: 0 }) },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    name: '10. Document ID poisoning with invalid characters',
    collectionPath: 'courses/bad$id with spaces',
    operation: 'create',
    auth: { uid: 'admin1', email: 'ajay.kumar@aspiradiagnostics.com', email_verified: true },
    payload: { title: 'Bad ID' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    name: '11. Timestamp forgery on quizAttempts submission',
    collectionPath: 'quizAttempts/emp1_q1',
    operation: 'create',
    auth: { uid: 'emp1', email: 'emp1@aspiradiagnostics.com', email_verified: true },
    payload: { userId: 'emp1', quizId: 'q1', submittedAt: '2020-01-01T00:00:00Z' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    name: '12. Client-side retake bypass by deleting own quizAttempt',
    collectionPath: 'quizAttempts/emp1_q1',
    operation: 'delete',
    auth: { uid: 'emp1', email: 'emp1@aspiradiagnostics.com', email_verified: true },
    expectedResult: 'PERMISSION_DENIED',
  },
];
