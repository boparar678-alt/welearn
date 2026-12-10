import React, { useEffect, useMemo, useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { NotificationBell } from './NotificationBell';
import {
  subscribeCourses,
  subscribeLiveQuizzes,
  subscribeUserQuizAttempts,
  subscribeUserVideoProgress,
  subscribeVideoQuizzes,
  subscribeVideos,
} from '../lib/dbService';
import type {
  Course,
  CourseVideo,
  LiveQuiz,
  QuizAttempt,
  VideoProgress,
  VideoQuiz,
} from '../lib/types';

export const Navbar: React.FC = () => {
  const { user, profile, isAdmin } = useAuth();

  const [courses, setCourses] = useState<Course[]>([]);
  const [videos, setVideos] = useState<CourseVideo[]>([]);
  const [videoQuizzes, setVideoQuizzes] = useState<VideoQuiz[]>([]);
  const [liveQuizzes, setLiveQuizzes] = useState<LiveQuiz[]>([]);
  const [progressMap, setProgressMap] = useState<Record<string, VideoProgress>>({});
  const [attemptMap, setAttemptMap] = useState<Record<string, QuizAttempt>>({});
  const [examLocked, setExamLocked] = useState(false);

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ locked?: boolean }>).detail;
      setExamLocked(Boolean(detail?.locked));
    };
    window.addEventListener('welearn:exam-lock', handler);
    return () => window.removeEventListener('welearn:exam-lock', handler);
  }, []);

  useEffect(() => {
    if (!user || !profile) {
      setCourses([]);
      setVideos([]);
      setVideoQuizzes([]);
      setLiveQuizzes([]);
      setProgressMap({});
      setAttemptMap({});
      return;
    }
    const unsubs = [
      subscribeCourses(setCourses, true),
      subscribeVideos(setVideos, true),
      subscribeVideoQuizzes(setVideoQuizzes, true),
      subscribeLiveQuizzes(setLiveQuizzes, true),
      subscribeUserVideoProgress(user.uid, setProgressMap),
      subscribeUserQuizAttempts(user.uid, setAttemptMap),
    ];
    return () => unsubs.forEach((u) => u());
  }, [user, profile]);

  const pendingCoursesCount = useMemo(() => {
    if (!profile) return 0;
    const videosByCourse = new Map<string, CourseVideo[]>();
    for (const v of videos) {
      const list = videosByCourse.get(v.courseId) || [];
      list.push(v);
      videosByCourse.set(v.courseId, list);
    }
    let count = 0;
    for (const c of courses) {
      const list = videosByCourse.get(c.id) || [];
      if (list.length > 0 && list.some((v) => !progressMap[v.id]?.completed)) {
        count += 1;
      }
    }
    return count;
  }, [profile, courses, videos, progressMap]);

  const pendingQuizzesCount = useMemo(() => {
    if (!profile) return 0;
    const publishedCourseIds = new Set(courses.map((c) => c.id));
    const videoById = new Map<string, CourseVideo>();
    for (const v of videos) {
      if (publishedCourseIds.has(v.courseId)) videoById.set(v.id, v);
    }
    const pendingAssessments = videoQuizzes.filter((q) => {
      const vid = videoById.get(q.videoId);
      return Boolean(vid && publishedCourseIds.has(vid.courseId) && !attemptMap[q.id]);
    }).length;
    const openLiveCount = liveQuizzes.filter(
      (lq) =>
        lq.openOnQuizTab &&
        Boolean(lq.activeCode) &&
        (lq.status === 'lobby' || lq.status === 'running')
    ).length;
    return pendingAssessments + openLiveCount;
  }, [profile, courses, videos, videoQuizzes, attemptMap, liveQuizzes]);

  const linkClass = ({ isActive }: { isActive: boolean }) =>
    `inline-flex items-center gap-1.5 px-1 py-1 text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors ${
      isActive
        ? 'text-[#2e3890] border-[#e71d2e] font-semibold'
        : 'text-slate-600 border-transparent hover:text-slate-900'
    }`;

  const renderPendingBadge = (count: number, label: string) =>
    count > 0 ? (
      <span
        aria-label={`${count} ${label}`}
        className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-[#e71d2e] text-white text-[11px] font-bold leading-none tabular-nums shrink-0"
      >
        {count > 99 ? '99+' : count}
      </span>
    ) : null;

  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-4 sm:gap-8">
        {examLocked ? (
          <div className="shrink-0 flex items-center">
            <img
              src="/assets/aistudio/welearn-logo-wide_2104f581.svg"
              alt="WeLearn by Aspira"
              className="h-8 sm:h-10 w-auto block"
            />
          </div>
        ) : (
          <Link to="/courses" className="shrink-0 flex items-center">
            <img
              src="/assets/aistudio/welearn-logo-wide_2104f581.svg"
              alt="WeLearn by Aspira"
              className="h-8 sm:h-10 w-auto block"
            />
          </Link>
        )}

        {profile && !examLocked && (
          <nav className="hidden md:flex items-center gap-6" aria-label="Primary navigation">
            <NavLink to="/courses" className={linkClass}>
              <span>Courses</span>
              {renderPendingBadge(pendingCoursesCount, 'pending courses')}
            </NavLink>
            <NavLink to="/quiz" className={linkClass}>
              <span>Quiz</span>
              {renderPendingBadge(pendingQuizzesCount, 'pending quizzes')}
            </NavLink>
            <NavLink to="/leaderboard" className={linkClass}>
              Leaderboard
            </NavLink>
            {isAdmin && (
              <NavLink to="/admin" className={linkClass}>
                Admin
              </NavLink>
            )}
          </nav>
        )}

        {profile && examLocked && (
          <div className="text-xs font-bold uppercase tracking-wider text-amber-800 bg-amber-50 border border-amber-200 px-3 py-1 rounded-lg">
            Assessment Locked · Complete Quiz to Navigate
          </div>
        )}

        <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
          {user && profile && !examLocked && <NotificationBell userUid={user.uid} />}
          {profile ? (
            examLocked ? (
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 whitespace-nowrap shrink-0">
                <span className="text-lg leading-none" aria-hidden="true">
                  {profile.avatar}
                </span>
                <span className="text-sm font-semibold text-slate-800 max-w-[130px] truncate">
                  {profile.displayName}
                </span>
              </div>
            ) : (
              <Link
                to="/profile"
                className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
              >
                <span className="text-lg leading-none" aria-hidden="true">
                  {profile.avatar}
                </span>
                <span className="text-sm font-semibold text-slate-800 max-w-[130px] truncate">
                  {profile.displayName}
                </span>
              </Link>
            )
          ) : (
            <Link
              to="/courses"
              className="px-4 py-2 text-sm font-semibold text-white bg-[#2e3890] hover:bg-[#232b73] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Sign In
            </Link>
          )}
        </div>
      </div>

      {profile && !examLocked && (
        <nav
          className="md:hidden flex items-center justify-around border-t border-slate-100 px-2 py-1.5 bg-white"
          aria-label="Mobile navigation"
        >
          <NavLink to="/courses" className={linkClass}>
            <span>Courses</span>
            {renderPendingBadge(pendingCoursesCount, 'pending courses')}
          </NavLink>
          <NavLink to="/quiz" className={linkClass}>
            <span>Quiz</span>
            {renderPendingBadge(pendingQuizzesCount, 'pending quizzes')}
          </NavLink>
          <NavLink to="/leaderboard" className={linkClass}>
            Leaderboard
          </NavLink>
          {isAdmin && (
            <NavLink to="/admin" className={linkClass}>
              Admin
            </NavLink>
          )}
        </nav>
      )}
    </header>
  );
};
