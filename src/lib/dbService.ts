import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from './firebase';
import { handleFirestoreError, OperationType } from './firestoreError';
import { getCurrentPeriod } from './periods';
import type {
  AttemptAnswer,
  Course,
  CourseVideo,
  LiveQuiz,
  LiveQuizRun,
  LiveStanding,
  PublicProfile,
  QuizAttempt,
  QuizQuestion,
  ScoreEntry,
  UserPrivate,
  UserRole,
  VideoProgress,
  VideoQuiz,
} from './types';

function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function subscribeCourses(
  onData: (courses: Course[]) => void,
  onlyPublished = true
): Unsubscribe {
  const path = 'courses';
  const q = onlyPublished
    ? query(collection(db, path), where('published', '==', true))
    : query(collection(db, path), where('published', 'in', [true, false]));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<Course, 'id'>) }))
        .sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0));
      onData(list);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeVideos(
  onData: (videos: CourseVideo[]) => void,
  onlyPublished = true
): Unsubscribe {
  const path = 'videos';
  const q = onlyPublished
    ? query(collection(db, path), where('published', '==', true))
    : query(collection(db, path), where('published', 'in', [true, false]));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<CourseVideo, 'id'>) }))
        .sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0));
      onData(list);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeVideoQuizzes(
  onData: (quizzes: VideoQuiz[]) => void,
  onlyPublished = true
): Unsubscribe {
  const path = 'videoQuizzes';
  const q = onlyPublished
    ? query(collection(db, path), where('published', '==', true))
    : query(collection(db, path), where('published', 'in', [true, false]));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<VideoQuiz, 'id'>) }));
      onData(list);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeUserVideoProgress(
  uid: string,
  onData: (progressMap: Record<string, VideoProgress>) => void
): Unsubscribe {
  const path = 'videoProgress';
  const q = query(collection(db, path), where('userId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const map: Record<string, VideoProgress> = {};
      for (const d of snap.docs) {
        const data = d.data() as Omit<VideoProgress, 'id'>;
        map[data.videoId] = { id: d.id, ...data };
      }
      onData(map);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeUserQuizAttempts(
  uid: string,
  onData: (attemptMap: Record<string, QuizAttempt>) => void
): Unsubscribe {
  const path = 'quizAttempts';
  const q = query(collection(db, path), where('userId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const map: Record<string, QuizAttempt> = {};
      for (const d of snap.docs) {
        const data = d.data() as Omit<QuizAttempt, 'id'>;
        map[data.quizId] = { id: d.id, ...data };
      }
      onData(map);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeScoreEntries(onData: (entries: ScoreEntry[]) => void): Unsubscribe {
  const path = 'scoreEntries';
  const q = query(collection(db, path), where('sourceType', 'in', ['video_quiz', 'live_quiz']));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ScoreEntry, 'id'>) }));
      onData(list);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeUserScoreEntries(
  uid: string,
  onData: (entries: ScoreEntry[]) => void
): Unsubscribe {
  const path = 'scoreEntries';
  const q = query(collection(db, path), where('userId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ScoreEntry, 'id'>) }));
      onData(list);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeLiveQuizzes(
  onData: (items: LiveQuiz[]) => void,
  onlyActive = false
): Unsubscribe {
  const path = 'liveQuizzes';
  const q = onlyActive
    ? query(collection(db, path), where('status', 'in', ['lobby', 'running']))
    : query(collection(db, path), where('status', 'in', ['draft', 'lobby', 'running', 'ended']));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LiveQuiz, 'id'>) }));
      onData(list);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

function tsSeconds(v: unknown): number {
  if (v && typeof v === 'object' && 'seconds' in v) {
    return Number((v as { seconds?: number }).seconds || 0);
  }
  return 0;
}

export function subscribeLiveQuizRuns(onData: (runs: LiveQuizRun[]) => void): Unsubscribe {
  const path = 'liveQuizRuns';
  const q = query(collection(db, path), where('countsTowardLeaderboard', 'in', [true, false]));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<LiveQuizRun, 'id'>) }))
        .sort((a, b) => tsSeconds(b.endedAt) - tsSeconds(a.endedAt));
      onData(list);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribePublicProfiles(onData: (profiles: PublicProfile[]) => void): Unsubscribe {
  const path = 'publicProfiles';
  const q = query(collection(db, path), where('role', 'in', ['employee', 'host', 'admin']));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as PublicProfile);
      onData(list);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export async function saveVideoProgress(params: {
  uid: string;
  courseId: string;
  videoId: string;
  watchedSeconds: number;
  durationSeconds: number;
  percentWatched: number;
  completed: boolean;
}) {
  const progressId = `${params.uid}_${params.videoId}`;
  const path = `videoProgress/${progressId}`;
  try {
    const ref = doc(db, 'videoProgress', progressId);
    const existingSnap = await getDoc(ref);
    const alreadyDone = existingSnap.exists() && Boolean(existingSnap.data().completed);
    const prevPercent = existingSnap.exists() ? Number(existingSnap.data().percentWatched || 0) : 0;
    const prevWatched = existingSnap.exists() ? Number(existingSnap.data().watchedSeconds || 0) : 0;

    const payload = {
      userId: params.uid,
      courseId: params.courseId,
      videoId: params.videoId,
      watchedSeconds: Math.max(prevWatched, Math.round(params.watchedSeconds)),
      durationSeconds: Math.max(0, Math.round(params.durationSeconds)),
      percentWatched: Math.min(100, Math.max(prevPercent, Math.round(params.percentWatched))),
      completed: alreadyDone || params.completed,
      updatedAt: serverTimestamp(),
    };

    if (existingSnap.exists()) {
      await updateDoc(ref, {
        watchedSeconds: payload.watchedSeconds,
        durationSeconds: payload.durationSeconds,
        percentWatched: payload.percentWatched,
        completed: payload.completed,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, payload);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function submitVideoQuizAttempt(params: {
  uid: string;
  displayName: string;
  avatar: string;
  quiz: VideoQuiz;
  answers: AttemptAnswer[];
  score: number;
  maxScore: number;
  correctCount: number;
  passed: boolean;
}) {
  const attemptId = `${params.uid}_${params.quiz.id}`;
  const scoreEntryId = `vq_${params.uid}_${params.quiz.id}`;
  const period = getCurrentPeriod();
  const path = `quizAttempts/${attemptId}`;
  try {
    const batch = writeBatch(db);
    const now = serverTimestamp();

    batch.set(doc(db, 'quizAttempts', attemptId), {
      userId: params.uid,
      quizId: params.quiz.id,
      videoId: params.quiz.videoId,
      courseId: params.quiz.courseId,
      quizTitle: params.quiz.title.slice(0, 160),
      score: Math.round(params.score),
      maxScore: Math.max(1, Math.round(params.maxScore)),
      correctCount: params.correctCount,
      totalQuestions: params.quiz.questions.length,
      passed: params.passed,
      answers: params.answers,
      quarterKey: period.quarterKey,
      fyKey: period.fyKey,
      submittedAt: now,
    });

    batch.set(doc(db, 'scoreEntries', scoreEntryId), {
      userId: params.uid,
      displayName: params.displayName.slice(0, 80),
      avatar: params.avatar.slice(0, 16),
      sourceType: 'video_quiz',
      sourceId: params.quiz.id,
      sourceTitle: params.quiz.title.slice(0, 160),
      points: Math.round(params.score),
      correctCount: params.correctCount,
      totalQuestions: params.quiz.questions.length,
      quarterKey: period.quarterKey,
      fyKey: period.fyKey,
      awardedAt: now,
    });

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function recordLiveScoreForPlayer(params: {
  uid: string;
  displayName: string;
  avatar: string;
  runId: string;
  quizTitle: string;
  score: number;
  correctCount: number;
  totalQuestions: number;
}) {
  const safeRun = params.runId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const entryId = `lq_${safeRun}_${params.uid}`.slice(0, 128);
  const path = `scoreEntries/${entryId}`;
  try {
    const ref = doc(db, 'scoreEntries', entryId);
    const snap = await getDoc(ref);
    if (snap.exists()) return;
    const period = getCurrentPeriod();
    await setDoc(ref, {
      userId: params.uid,
      displayName: params.displayName.slice(0, 80),
      avatar: params.avatar.slice(0, 16),
      sourceType: 'live_quiz',
      sourceId: safeRun.slice(0, 128),
      sourceTitle: params.quizTitle.slice(0, 160),
      points: Math.max(0, Math.round(params.score)),
      correctCount: Math.max(0, Math.round(params.correctCount)),
      totalQuestions: Math.max(1, Math.round(params.totalQuestions)),
      quarterKey: period.quarterKey,
      fyKey: period.fyKey,
      awardedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function recordLiveQuizRunByHost(params: {
  runId: string;
  liveQuizId: string;
  code: string;
  title: string;
  countsTowardLeaderboard: boolean;
  hostUid: string;
  totalQuestions: number;
  standings: LiveStanding[];
}) {
  const safeRunId = params.runId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  const runPath = `liveQuizRuns/${safeRunId}`;
  const period = getCurrentPeriod();
  try {
    const runRef = doc(db, 'liveQuizRuns', safeRunId);
    const existingRun = await getDoc(runRef);
    if (!existingRun.exists()) {
      await setDoc(runRef, {
        liveQuizId: params.liveQuizId || '',
        code: params.code.slice(0, 12),
        title: params.title.slice(0, 150),
        countsTowardLeaderboard: params.countsTowardLeaderboard,
        quarterKey: period.quarterKey,
        fyKey: period.fyKey,
        hostUid: params.hostUid,
        playerCount: params.standings.length,
        standings: params.standings.slice(0, 500),
        endedAt: serverTimestamp(),
      });
    }

    if (params.countsTowardLeaderboard) {
      for (const s of params.standings) {
        if (!s.uid || s.answered <= 0) continue;
        const entryId = `lq_${safeRunId}_${s.uid}`.slice(0, 128);
        const entryRef = doc(db, 'scoreEntries', entryId);
        const snap = await getDoc(entryRef);
        if (!snap.exists()) {
          await setDoc(entryRef, {
            userId: s.uid,
            displayName: (s.name || 'Player').slice(0, 80),
            avatar: (s.avatar || '🦊').slice(0, 16),
            sourceType: 'live_quiz',
            sourceId: safeRunId,
            sourceTitle: params.title.slice(0, 160),
            points: Math.max(0, Math.round(s.score)),
            correctCount: Math.max(0, Math.round(s.correct)),
            totalQuestions: Math.max(1, Math.round(params.totalQuestions)),
            quarterKey: period.quarterKey,
            fyKey: period.fyKey,
            awardedAt: serverTimestamp(),
          });
        }
      }
    }

    if (params.liveQuizId) {
      const lqRef = doc(db, 'liveQuizzes', params.liveQuizId);
      const lqSnap = await getDoc(lqRef);
      if (lqSnap.exists()) {
        await updateDoc(lqRef, { status: 'ended', updatedAt: serverTimestamp() });
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, runPath);
  }
}

/* ---------- Admin / Host Mutations ---------- */

export async function createCourse(uid: string, data: {
  title: string;
  description: string;
  category: string;
  published: boolean;
  orderIndex: number;
}): Promise<string> {
  const id = makeId('course');
  const path = `courses/${id}`;
  try {
    await setDoc(doc(db, 'courses', id), {
      title: data.title.trim().slice(0, 150),
      description: data.description.trim().slice(0, 1000),
      category: data.category.trim().slice(0, 80) || 'General',
      published: data.published,
      orderIndex: Math.max(0, Math.round(data.orderIndex)),
      createdBy: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateCourse(courseId: string, data: {
  title: string;
  description: string;
  category: string;
  published: boolean;
  orderIndex: number;
}) {
  const path = `courses/${courseId}`;
  try {
    await updateDoc(doc(db, 'courses', courseId), {
      title: data.title.trim().slice(0, 150),
      description: data.description.trim().slice(0, 1000),
      category: data.category.trim().slice(0, 80) || 'General',
      published: data.published,
      orderIndex: Math.max(0, Math.round(data.orderIndex)),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteCourse(courseId: string) {
  const path = `courses/${courseId}`;
  try {
    await deleteDoc(doc(db, 'courses', courseId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function createVideo(uid: string, data: {
  courseId: string;
  title: string;
  description: string;
  videoUrl: string;
  durationLabel: string;
  orderIndex: number;
  published: boolean;
}): Promise<string> {
  const id = makeId('video');
  const path = `videos/${id}`;
  try {
    await setDoc(doc(db, 'videos', id), {
      courseId: data.courseId,
      title: data.title.trim().slice(0, 150),
      description: data.description.trim().slice(0, 1000),
      videoUrl: data.videoUrl.trim().slice(0, 500),
      durationLabel: data.durationLabel.trim().slice(0, 30),
      orderIndex: Math.max(0, Math.round(data.orderIndex)),
      published: data.published,
      quizId: '',
      createdBy: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateVideo(videoId: string, data: Partial<{
  courseId: string;
  title: string;
  description: string;
  videoUrl: string;
  durationLabel: string;
  orderIndex: number;
  published: boolean;
  quizId: string;
}>) {
  const path = `videos/${videoId}`;
  try {
    await updateDoc(doc(db, 'videos', videoId), {
      ...data,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteVideo(videoId: string) {
  const path = `videos/${videoId}`;
  try {
    await deleteDoc(doc(db, 'videos', videoId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function saveVideoQuiz(uid: string, params: {
  existingQuizId?: string;
  courseId: string;
  videoId: string;
  title: string;
  pointsPerQuestion: number;
  passPercent: number;
  published: boolean;
  questions: QuizQuestion[];
}): Promise<string> {
  const quizId = params.existingQuizId || makeId('vq');
  const path = `videoQuizzes/${quizId}`;
  try {
    const cleanQ = params.questions.slice(0, 100).map((q) => ({
      q: q.q.trim().slice(0, 2000),
      options: q.options.slice(0, 6).map((o) => o.trim().slice(0, 500)),
      answer: q.answer,
      explanation: (q.explanation || '').trim().slice(0, 1000),
    }));

    const ref = doc(db, 'videoQuizzes', quizId);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        title: params.title.trim().slice(0, 150),
        pointsPerQuestion: Math.max(10, Math.min(1000, Math.round(params.pointsPerQuestion))),
        passPercent: Math.max(0, Math.min(100, Math.round(params.passPercent))),
        published: params.published,
        questions: cleanQ,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        courseId: params.courseId,
        videoId: params.videoId,
        title: params.title.trim().slice(0, 150),
        pointsPerQuestion: Math.max(10, Math.min(1000, Math.round(params.pointsPerQuestion))),
        passPercent: Math.max(0, Math.min(100, Math.round(params.passPercent))),
        published: params.published,
        questions: cleanQ,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'videos', params.videoId), {
        quizId,
        updatedAt: serverTimestamp(),
      });
    }
    return quizId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function createOrUpdateLiveQuiz(uid: string, params: {
  id?: string;
  title: string;
  defaultTime: number;
  revealTime: number;
  speedBonus: boolean;
  shuffleQuestions: boolean;
  countsTowardLeaderboard: boolean;
  openOnQuizTab: boolean;
  activeCode?: string;
  activeServerId?: string;
  status?: 'draft' | 'lobby' | 'running' | 'ended';
  questions: QuizQuestion[];
}): Promise<string> {
  const id = params.id || makeId('lq');
  const path = `liveQuizzes/${id}`;
  try {
    const cleanQ = params.questions.slice(0, 200).map((q) => ({
      q: q.q.trim().slice(0, 2000),
      options: q.options.slice(0, 6).map((o) => o.trim().slice(0, 500)),
      answer: q.answer,
      time: q.time || null,
      image: (q.image || '').trim().slice(0, 1000),
      explanation: (q.explanation || '').trim().slice(0, 1000),
    }));
    const ref = doc(db, 'liveQuizzes', id);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        title: params.title.trim().slice(0, 150),
        defaultTime: Math.max(5, Math.min(600, Math.round(params.defaultTime))),
        revealTime: Math.max(3, Math.min(120, Math.round(params.revealTime))),
        speedBonus: params.speedBonus,
        shuffleQuestions: params.shuffleQuestions,
        countsTowardLeaderboard: params.countsTowardLeaderboard,
        openOnQuizTab: params.openOnQuizTab,
        activeCode: params.activeCode ?? snap.data().activeCode ?? '',
        activeServerId: params.activeServerId ?? snap.data().activeServerId ?? '',
        status: params.status ?? snap.data().status ?? 'draft',
        questions: cleanQ,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        title: params.title.trim().slice(0, 150),
        defaultTime: Math.max(5, Math.min(600, Math.round(params.defaultTime))),
        revealTime: Math.max(3, Math.min(120, Math.round(params.revealTime))),
        speedBonus: params.speedBonus,
        shuffleQuestions: params.shuffleQuestions,
        countsTowardLeaderboard: params.countsTowardLeaderboard,
        openOnQuizTab: params.openOnQuizTab,
        activeCode: params.activeCode || '',
        activeServerId: params.activeServerId || '',
        status: params.status || 'draft',
        questions: cleanQ,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateLiveQuizSession(liveQuizId: string, params: {
  activeCode: string;
  activeServerId: string;
  status: 'draft' | 'lobby' | 'running' | 'ended';
}) {
  const path = `liveQuizzes/${liveQuizId}`;
  try {
    await updateDoc(doc(db, 'liveQuizzes', liveQuizId), {
      activeCode: params.activeCode,
      activeServerId: params.activeServerId,
      status: params.status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteLiveQuiz(liveQuizId: string) {
  const path = `liveQuizzes/${liveQuizId}`;
  try {
    await deleteDoc(doc(db, 'liveQuizzes', liveQuizId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function allowVideoQuizRetake(userId: string, quizId: string) {
  const attemptId = `${userId}_${quizId}`;
  const scoreEntryId = `vq_${userId}_${quizId}`;
  try {
    await deleteDoc(doc(db, 'quizAttempts', attemptId));
    await deleteDoc(doc(db, 'scoreEntries', scoreEntryId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `quizAttempts/${attemptId}`);
  }
}

export async function updateUserRoleAndStatus(
  adminUid: string,
  targetUid: string,
  role: UserRole,
  disabled: boolean
) {
  const path = `users/${targetUid}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', targetUid), {
      role,
      disabled,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'publicProfiles', targetUid), {
      role,
      disabled,
      updatedAt: serverTimestamp(),
    });
    if (role === 'admin') {
      batch.set(doc(db, 'admins', targetUid), {
        uid: targetUid,
        grantedBy: adminUid,
        createdAt: serverTimestamp(),
      });
    } else if (targetUid !== adminUid) {
      batch.delete(doc(db, 'admins', targetUid));
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function fetchUsersForAdmin(): Promise<UserPrivate[]> {
  const path = 'users';
  try {
    const snap = await getDocs(collection(db, path));
    return snap.docs.map((d) => d.data() as UserPrivate);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}
