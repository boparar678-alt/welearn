export type UserRole = 'employee' | 'host' | 'admin';

export interface UserPrivate {
  uid: string;
  email: string;
  displayName: string;
  avatar: string;
  department: string;
  role: UserRole;
  disabled: boolean;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface PublicProfile {
  uid: string;
  displayName: string;
  avatar: string;
  department: string;
  role: UserRole;
  disabled: boolean;
  updatedAt: unknown;
}

export interface QuizQuestion {
  q: string;
  options: string[];
  answer: number;
  time?: number | null;
  image?: string;
  explanation?: string;
}

export interface Course {
  id: string;
  title: string;
  description: string;
  category: string;
  published: boolean;
  orderIndex: number;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CourseVideo {
  id: string;
  courseId: string;
  title: string;
  description: string;
  videoUrl: string;
  durationLabel: string;
  orderIndex: number;
  published: boolean;
  quizId: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface VideoQuiz {
  id: string;
  courseId: string;
  videoId: string;
  title: string;
  pointsPerQuestion: number;
  passPercent: number;
  secondsPerQuestion?: number;
  published: boolean;
  questions: QuizQuestion[];
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface VideoProgress {
  id: string;
  userId: string;
  courseId: string;
  videoId: string;
  watchedSeconds: number;
  durationSeconds: number;
  percentWatched: number;
  completed: boolean;
  updatedAt?: unknown;
}

export interface AttemptAnswer {
  qIndex: number;
  choice: number;
  correctIndex: number;
  ok: boolean;
  pts: number;
}

export interface QuizAttempt {
  id: string;
  userId: string;
  quizId: string;
  videoId: string;
  courseId: string;
  quizTitle: string;
  score: number;
  maxScore: number;
  correctCount: number;
  totalQuestions: number;
  passed: boolean;
  answers: AttemptAnswer[];
  timedOut?: boolean;
  quarterKey: string;
  fyKey: string;
  submittedAt?: unknown;
}

export interface LiveQuiz {
  id: string;
  title: string;
  defaultTime: number;
  revealTime: number;
  speedBonus: boolean;
  shuffleQuestions: boolean;
  countsTowardLeaderboard: boolean;
  openOnQuizTab: boolean;
  activeCode: string;
  activeServerId: string;
  status: 'draft' | 'lobby' | 'running' | 'ended';
  questions: QuizQuestion[];
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LiveStanding {
  rank: number;
  uid: string;
  name: string;
  avatar: string;
  score: number;
  correct: number;
  answered: number;
}

export interface LiveQuizRun {
  id: string;
  liveQuizId: string;
  code: string;
  title: string;
  countsTowardLeaderboard: boolean;
  quarterKey: string;
  fyKey: string;
  hostUid: string;
  playerCount: number;
  standings: LiveStanding[];
  endedAt?: unknown;
}

export interface ScoreEntry {
  id: string;
  userId: string;
  displayName: string;
  avatar: string;
  sourceType: 'video_quiz' | 'live_quiz';
  sourceId: string;
  sourceTitle: string;
  points: number;
  correctCount: number;
  totalQuestions: number;
  quarterKey: string;
  fyKey: string;
  awardedAt?: unknown;
}

export interface LeaderboardHiddenEntry {
  key: string;
  displayName: string;
  userId?: string;
  hiddenAt: number;
  hiddenBy: string;
}

export interface UserCategoryPendingItem {
  category: string;
  totalCourses: number;
  completedCourses: number;
  pendingCourses: number;
  totalVideos: number;
  completedVideos: number;
  pendingVideos: number;
  totalQuizzes: number;
  completedQuizzes: number;
  pendingQuizzes: number;
}

export interface UserPendingSummaryItem {
  uid: string;
  displayName: string;
  avatar: string;
  department: string;
  role: UserRole;
  pendingCourses: number;
  completedCourses: number;
  pendingVideos: number;
  completedVideos: number;
  pendingQuizzes: number;
  completedQuizzes: number;
  byCategory?: UserCategoryPendingItem[];
}

export interface AdminPendingSummary {
  totals: {
    totalCourses: number;
    totalVideos: number;
    totalQuizzes: number;
  };
  categories?: string[];
  items: UserPendingSummaryItem[];
}

export interface AppNotification {
  id: string;
  type: 'new_course' | 'admin_reminder';
  title: string;
  message: string;
  courseId?: string;
  link: string;
  createdByName: string;
  createdAt: number;
  unread: boolean;
}

export interface NotificationsFeed {
  items: AppNotification[];
  lastReadAt: number;
  unreadCount: number;
}

export const AVATAR_OPTIONS = [
  '🦊', '🐼', '🦁', '🐯', '🐸', '🦉', '🦄', '🐙',
  '🐝', '🦋', '🚀', '⚡', '🎯', '🌟', '🔥', '🧠',
];

export const ALLOWED_EMAIL_DOMAIN = 'aspiradiagnostics.com';

export function isAllowedAspiraEmail(email?: string | null): boolean {
  if (!email) return false;
  const clean = email.trim().toLowerCase();
  return /^[^@]+@aspiradiagnostics\.com$/.test(clean);
}

export const SOLE_ADMIN_EMAIL = 'ajay.kumar@aspiradiagnostics.com';

export function isSoleAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  return email.trim().toLowerCase() === SOLE_ADMIN_EMAIL;
}

export const BOOTSTRAPPED_ADMIN_EMAILS = [SOLE_ADMIN_EMAIL];
