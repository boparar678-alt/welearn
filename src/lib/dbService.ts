import { apiFetch } from './apiClient';
import { createSocket, type ClientSocket } from './socket';
import type {
  AdminPendingSummary,
  Course,
  CourseVideo,
  LeaderboardHiddenEntry,
  LiveQuiz,
  LiveQuizRun,
  LiveStanding,
  NotificationsFeed,
  PublicProfile,
  QuizAttempt,
  QuizQuestion,
  ScoreEntry,
  UserPrivate,
  UserRole,
  VideoProgress,
  VideoQuiz,
} from './types';

type Unsubscribe = () => void;

let syncSocket: ClientSocket | null = null;
let subscriberCount = 0;
const collectionListeners = new Map<string, Set<() => void>>();

function ensureSyncSocket() {
  if (typeof window === 'undefined' || typeof window.io !== 'function') return;
  if (syncSocket) return;
  try {
    syncSocket = createSocket();
    syncSocket.on('db:changed', (payload: { collections?: string[] }) => {
      const cols = Array.isArray(payload?.collections) ? payload.collections : [];
      for (const col of cols) {
        const set = collectionListeners.get(col);
        if (set) {
          for (const fn of set) fn();
        }
      }
    });
  } catch {
    // Ignore if socket unavailable during SSR/startup
  }
}

function subscribeCollection(
  collections: string[],
  refreshFn: () => void
): Unsubscribe {
  subscriberCount += 1;
  ensureSyncSocket();
  for (const col of collections) {
    let set = collectionListeners.get(col);
    if (!set) {
      set = new Set();
      collectionListeners.set(col, set);
    }
    set.add(refreshFn);
  }
  refreshFn();

  return () => {
    for (const col of collections) {
      const set = collectionListeners.get(col);
      if (set) {
        set.delete(refreshFn);
        if (set.size === 0) collectionListeners.delete(col);
      }
    }
    subscriberCount = Math.max(0, subscriberCount - 1);
    if (subscriberCount === 0 && syncSocket) {
      syncSocket.disconnect();
      syncSocket = null;
    }
  };
}

function notifyLocalCollections(collections: string[]) {
  for (const col of collections) {
    const set = collectionListeners.get(col);
    if (set) {
      for (const fn of set) fn();
    }
  }
}

export function subscribeCourses(
  onData: (courses: Course[]) => void,
  onlyPublished = true
): Unsubscribe {
  let active = true;
  const load = () => {
    const qs = onlyPublished ? '' : '?all=1';
    void apiFetch<{ items: Course[] }>(`/api/data/courses${qs}`)
      .then((res) => {
        if (active) onData(res.items || []);
      })
      .catch(() => {});
  };
  const unsub = subscribeCollection(['courses'], load);
  return () => {
    active = false;
    unsub();
  };
}

export function subscribeVideos(
  onData: (videos: CourseVideo[]) => void,
  onlyPublished = true
): Unsubscribe {
  let active = true;
  const load = () => {
    const qs = onlyPublished ? '' : '?all=1';
    void apiFetch<{ items: CourseVideo[] }>(`/api/data/videos${qs}`)
      .then((res) => {
        if (active) onData(res.items || []);
      })
      .catch(() => {});
  };
  const unsub = subscribeCollection(['videos'], load);
  return () => {
    active = false;
    unsub();
  };
}

export function subscribeVideoQuizzes(
  onData: (quizzes: VideoQuiz[]) => void,
  onlyPublished = true
): Unsubscribe {
  let active = true;
  const load = () => {
    const qs = onlyPublished ? '' : '?all=1';
    void apiFetch<{ items: VideoQuiz[] }>(`/api/data/video-quizzes${qs}`)
      .then((res) => {
        if (active) onData(res.items || []);
      })
      .catch(() => {});
  };
  const unsub = subscribeCollection(['videoQuizzes'], load);
  return () => {
    active = false;
    unsub();
  };
}

export function subscribeUserVideoProgress(
  _uid: string,
  onData: (progressMap: Record<string, VideoProgress>) => void
): Unsubscribe {
  let active = true;
  const load = () => {
    void apiFetch<{ map: Record<string, VideoProgress> }>('/api/data/progress')
      .then((res) => {
        if (active) onData(res.map || {});
      })
      .catch(() => {});
  };
  const unsub = subscribeCollection(['videoProgress'], load);
  return () => {
    active = false;
    unsub();
  };
}

export function subscribeUserQuizAttempts(
  _uid: string,
  onData: (attemptMap: Record<string, QuizAttempt>) => void
): Unsubscribe {
  let active = true;
  const load = () => {
    void apiFetch<{ map: Record<string, QuizAttempt> }>('/api/data/attempts')
      .then((res) => {
        if (active) onData(res.map || {});
      })
      .catch(() => {});
  };
  const unsub = subscribeCollection(['quizAttempts'], load);
  return () => {
    active = false;
    unsub();
  };
}

export function subscribeScoreEntries(
  onData: (entries: ScoreEntry[]) => void,
  includeHidden = false
): Unsubscribe {
  let active = true;
  const load = () => {
    const qs = includeHidden ? '?includeHidden=1' : '';
    void apiFetch<{ items: ScoreEntry[] }>(`/api/data/scores${qs}`)
      .then((res) => {
        if (active) onData(res.items || []);
      })
      .catch(() => {});
  };
  const unsub = subscribeCollection(['scoreEntries', 'leaderboardHidden'], load);
  return () => {
    active = false;
    unsub();
  };
}

export function subscribeUserScoreEntries(
  _uid: string,
  onData: (entries: ScoreEntry[]) => void
): Unsubscribe {
  let active = true;
  const load = () => {
    void apiFetch<{ items: ScoreEntry[] }>('/api/data/scores?mine=1')
      .then((res) => {
        if (active) onData(res.items || []);
      })
      .catch(() => {});
  };
  const unsub = subscribeCollection(['scoreEntries'], load);
  return () => {
    active = false;
    unsub();
  };
}

export function subscribeLiveQuizzes(
  onData: (items: LiveQuiz[]) => void,
  onlyActive = false
): Unsubscribe {
  let active = true;
  const load = () => {
    const qs = onlyActive ? '?active=1' : '';
    void apiFetch<{ items: LiveQuiz[] }>(`/api/data/live-quizzes${qs}`)
      .then((res) => {
        if (active) onData(res.items || []);
      })
      .catch(() => {});
  };
  const unsub = subscribeCollection(['liveQuizzes'], load);
  return () => {
    active = false;
    unsub();
  };
}

export function subscribeLiveQuizRuns(
  onData: (runs: LiveQuizRun[]) => void,
  includeHidden = false
): Unsubscribe {
  let active = true;
  const load = () => {
    const qs = includeHidden ? '?includeHidden=1' : '';
    void apiFetch<{ items: LiveQuizRun[] }>(`/api/data/live-runs${qs}`)
      .then((res) => {
        if (active) onData(res.items || []);
      })
      .catch(() => {});
  };
  const unsub = subscribeCollection(['liveQuizRuns', 'leaderboardHidden'], load);
  return () => {
    active = false;
    unsub();
  };
}

export function subscribePublicProfiles(onData: (profiles: PublicProfile[]) => void): Unsubscribe {
  let active = true;
  const load = () => {
    void apiFetch<{ items: PublicProfile[] }>('/api/data/profiles')
      .then((res) => {
        if (active) onData(res.items || []);
      })
      .catch(() => {});
  };
  const unsub = subscribeCollection(['publicProfiles'], load);
  return () => {
    active = false;
    unsub();
  };
}

export function subscribeLeaderboardHidden(
  onData: (items: LeaderboardHiddenEntry[]) => void
): Unsubscribe {
  let active = true;
  const load = () => {
    void apiFetch<{ items: LeaderboardHiddenEntry[] }>('/api/data/leaderboard-hidden')
      .then((res) => {
        if (active) onData(res.items || []);
      })
      .catch(() => {});
  };
  const unsub = subscribeCollection(['leaderboardHidden'], load);
  return () => {
    active = false;
    unsub();
  };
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
  await apiFetch('/api/data/progress', {
    method: 'POST',
    body: JSON.stringify({
      courseId: params.courseId,
      videoId: params.videoId,
      watchedSeconds: params.watchedSeconds,
      durationSeconds: params.durationSeconds,
      percentWatched: params.percentWatched,
      completed: params.completed,
    }),
  });
  notifyLocalCollections(['videoProgress']);
}

export async function submitVideoQuizAttempt(params: {
  quizId: string;
  choices: Record<number, number>;
  timedOut?: boolean;
}): Promise<{ attempt: QuizAttempt; scoreEntry: ScoreEntry }> {
  const res = await apiFetch<{ attempt: QuizAttempt; scoreEntry: ScoreEntry }>(
    '/api/data/quiz-attempts',
    {
      method: 'POST',
      body: JSON.stringify(params),
    }
  );
  notifyLocalCollections(['quizAttempts', 'scoreEntries']);
  return res;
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
  await apiFetch('/api/data/live-scores', {
    method: 'POST',
    body: JSON.stringify({
      runId: params.runId,
      quizTitle: params.quizTitle,
      score: params.score,
      correctCount: params.correctCount,
      totalQuestions: params.totalQuestions,
    }),
  });
  notifyLocalCollections(['scoreEntries']);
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
  await apiFetch('/api/data/live-runs', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  notifyLocalCollections(['liveQuizRuns', 'scoreEntries', 'liveQuizzes']);
}

/* ---------- Admin / Host Mutations ---------- */

export async function createCourse(
  _uid: string,
  data: {
    title: string;
    description: string;
    category: string;
    published: boolean;
    orderIndex: number;
  }
): Promise<string> {
  const res = await apiFetch<{ id: string }>('/api/data/courses', {
    method: 'POST',
    body: JSON.stringify(data),
  });
  notifyLocalCollections(['courses']);
  return res.id;
}

export async function updateCourse(
  courseId: string,
  data: {
    title: string;
    description: string;
    category: string;
    published: boolean;
    orderIndex: number;
  }
) {
  await apiFetch(`/api/data/courses/${encodeURIComponent(courseId)}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
  notifyLocalCollections(['courses']);
}

export async function deleteCourse(courseId: string) {
  await apiFetch(`/api/data/courses/${encodeURIComponent(courseId)}`, {
    method: 'DELETE',
  });
  notifyLocalCollections(['courses', 'videos', 'videoQuizzes', 'videoProgress']);
}

export async function createVideo(
  _uid: string,
  data: {
    courseId: string;
    title: string;
    description: string;
    videoUrl: string;
    durationLabel: string;
    orderIndex: number;
    published: boolean;
  }
): Promise<string> {
  const res = await apiFetch<{ id: string }>('/api/data/videos', {
    method: 'POST',
    body: JSON.stringify(data),
  });
  notifyLocalCollections(['videos']);
  return res.id;
}

export async function updateVideo(
  videoId: string,
  data: Partial<{
    courseId: string;
    title: string;
    description: string;
    videoUrl: string;
    durationLabel: string;
    orderIndex: number;
    published: boolean;
    quizId: string;
  }>
) {
  await apiFetch(`/api/data/videos/${encodeURIComponent(videoId)}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
  notifyLocalCollections(['videos']);
}

export async function deleteVideo(videoId: string) {
  await apiFetch(`/api/data/videos/${encodeURIComponent(videoId)}`, {
    method: 'DELETE',
  });
  notifyLocalCollections(['videos', 'videoQuizzes', 'videoProgress']);
}

export async function saveVideoQuiz(
  _uid: string,
  params: {
    existingQuizId?: string;
    courseId: string;
    videoId: string;
    title: string;
    pointsPerQuestion: number;
    passPercent: number;
    secondsPerQuestion?: number;
    published: boolean;
    questions: QuizQuestion[];
  }
): Promise<string> {
  const res = await apiFetch<{ id: string }>('/api/data/video-quizzes', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  notifyLocalCollections(['videoQuizzes', 'videos']);
  return res.id;
}

export async function createOrUpdateLiveQuiz(
  _uid: string,
  params: {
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
  }
): Promise<string> {
  const res = await apiFetch<{ id: string }>('/api/data/live-quizzes', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  notifyLocalCollections(['liveQuizzes']);
  return res.id;
}

export async function updateLiveQuizSession(
  liveQuizId: string,
  params: {
    activeCode: string;
    activeServerId: string;
    status: 'draft' | 'lobby' | 'running' | 'ended';
  }
) {
  await apiFetch(`/api/data/live-quizzes/${encodeURIComponent(liveQuizId)}/session`, {
    method: 'PATCH',
    body: JSON.stringify(params),
  });
  notifyLocalCollections(['liveQuizzes']);
}

export async function deleteLiveQuiz(liveQuizId: string) {
  await apiFetch(`/api/data/live-quizzes/${encodeURIComponent(liveQuizId)}`, {
    method: 'DELETE',
  });
  notifyLocalCollections(['liveQuizzes']);
}

export async function allowVideoQuizRetake(userId: string, quizId: string) {
  await apiFetch(
    `/api/admin/retakes/${encodeURIComponent(userId)}/${encodeURIComponent(quizId)}`,
    { method: 'DELETE' }
  );
  notifyLocalCollections(['quizAttempts', 'scoreEntries']);
}

export async function updateUserRoleAndStatus(
  _adminUid: string,
  targetUid: string,
  role: UserRole,
  disabled: boolean
) {
  await apiFetch(`/api/admin/users/${encodeURIComponent(targetUid)}`, {
    method: 'PATCH',
    body: JSON.stringify({ role, disabled }),
  });
  notifyLocalCollections(['publicProfiles', 'users']);
}

export async function updateUserProfileByAdmin(
  targetUid: string,
  updates: { displayName: string; department: string; avatar: string }
) {
  await apiFetch(`/api/admin/users/${encodeURIComponent(targetUid)}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  });
  notifyLocalCollections(['publicProfiles', 'users']);
}

export async function resetUserPasswordByAdmin(targetUid: string, newPassword: string) {
  await apiFetch(`/api/admin/users/${encodeURIComponent(targetUid)}/reset-password`, {
    method: 'POST',
    body: JSON.stringify({ newPassword }),
  });
}

export async function fetchUsersForAdmin(): Promise<UserPrivate[]> {
  const res = await apiFetch<{ items: UserPrivate[] }>('/api/admin/users');
  return res.items || [];
}

export function subscribeAdminPendingSummary(
  onData: (summary: AdminPendingSummary) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  let active = true;
  const load = () => {
    void apiFetch<AdminPendingSummary>('/api/admin/pending-summary')
      .then((res) => {
        if (active) {
          onData({
            totals: res.totals || { totalCourses: 0, totalVideos: 0, totalQuizzes: 0 },
            categories: res.categories || [],
            items: res.items || [],
          });
        }
      })
      .catch((err) => {
        if (active && onError) {
          onError(err instanceof Error ? err : new Error(String(err)));
        }
      });
  };
  const unsub = subscribeCollection(
    [
      'users',
      'courses',
      'videos',
      'videoQuizzes',
      'videoProgress',
      'quizAttempts',
      'leaderboardHidden',
    ],
    load
  );
  return () => {
    active = false;
    unsub();
  };
}

export async function setLeaderboardHidden(params: {
  key?: string;
  displayName: string;
  userId?: string;
  hidden: boolean;
}) {
  await apiFetch('/api/admin/leaderboard-hidden', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  notifyLocalCollections(['leaderboardHidden']);
}

export async function exportServerBackup(): Promise<string> {
  const data = await apiFetch<Record<string, unknown>>('/api/admin/backup');
  return JSON.stringify(data, null, 2);
}

export async function importServerBackup(backupJson: Record<string, unknown>) {
  await apiFetch('/api/admin/backup', {
    method: 'POST',
    body: JSON.stringify(backupJson),
  });
  notifyLocalCollections([
    'courses',
    'videos',
    'videoQuizzes',
    'videoProgress',
    'quizAttempts',
    'liveQuizzes',
    'liveQuizRuns',
    'scoreEntries',
    'leaderboardHidden',
  ]);
}

export function subscribeNotifications(onData: (feed: NotificationsFeed) => void): Unsubscribe {
  let active = true;
  const load = () => {
    void apiFetch<NotificationsFeed>('/api/data/notifications')
      .then((res) => {
        if (active) {
          onData({
            items: res.items || [],
            lastReadAt: Number(res.lastReadAt) || 0,
            unreadCount: Number(res.unreadCount) || 0,
          });
        }
      })
      .catch(() => {});
  };
  const unsub = subscribeCollection(['notifications'], load);
  return () => {
    active = false;
    unsub();
  };
}

export async function markNotificationsRead(params: { markAll?: boolean; dismissId?: string }) {
  await apiFetch('/api/data/notifications/read', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  notifyLocalCollections(['notifications']);
}

export async function sendAdminReminder(params?: {
  targetUid?: string;
  customMessage?: string;
}): Promise<{ sentCount: number; message?: string }> {
  const res = await apiFetch<{ ok: boolean; sentCount: number; message?: string }>(
    '/api/admin/reminders',
    {
      method: 'POST',
      body: JSON.stringify(params || {}),
    }
  );
  notifyLocalCollections(['notifications']);
  return { sentCount: res.sentCount || 0, message: res.message };
}
