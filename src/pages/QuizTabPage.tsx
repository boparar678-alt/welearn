import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CheckCircle2, ClipboardCheck, Lock, PlayCircle, Radio } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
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

export const QuizTabPage: React.FC = () => {
  const { firebaseUser } = useAuth();
  const navigate = useNavigate();

  const [courses, setCourses] = useState<Course[]>([]);
  const [videos, setVideos] = useState<CourseVideo[]>([]);
  const [quizzes, setQuizzes] = useState<VideoQuiz[]>([]);
  const [liveQuizzes, setLiveQuizzes] = useState<LiveQuiz[]>([]);
  const [progressMap, setProgressMap] = useState<Record<string, VideoProgress>>({});
  const [attemptMap, setAttemptMap] = useState<Record<string, QuizAttempt>>({});

  const [joinCode, setJoinCode] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [filter, setFilter] = useState<'todo' | 'locked' | 'completed'>('todo');

  useEffect(() => {
    if (!firebaseUser) return;
    const unsubs = [
      subscribeCourses(setCourses, true),
      subscribeVideos(setVideos, true),
      subscribeVideoQuizzes(setQuizzes, true),
      subscribeLiveQuizzes(setLiveQuizzes, true),
      subscribeUserVideoProgress(firebaseUser.uid, setProgressMap),
      subscribeUserQuizAttempts(firebaseUser.uid, setAttemptMap),
    ];
    return () => unsubs.forEach((u) => u());
  }, [firebaseUser]);

  const courseMap = useMemo(() => {
    const m: Record<string, Course> = {};
    for (const c of courses) m[c.id] = c;
    return m;
  }, [courses]);

  const videoMap = useMemo(() => {
    const m: Record<string, CourseVideo> = {};
    for (const v of videos) m[v.id] = v;
    return m;
  }, [videos]);

  const categorized = useMemo(() => {
    const todo: VideoQuiz[] = [];
    const locked: VideoQuiz[] = [];
    const completed: VideoQuiz[] = [];

    for (const q of quizzes) {
      if (attemptMap[q.id]) {
        completed.push(q);
      } else if (progressMap[q.videoId]?.completed) {
        todo.push(q);
      } else {
        locked.push(q);
      }
    }
    return { todo, locked, completed };
  }, [quizzes, attemptMap, progressMap]);

  const openLive = useMemo(
    () =>
      liveQuizzes.filter(
        (lq) =>
          lq.openOnQuizTab &&
          Boolean(lq.activeCode) &&
          (lq.status === 'lobby' || lq.status === 'running')
      ),
    [liveQuizzes]
  );

  async function handleJoinCode(e: React.FormEvent) {
    e.preventDefault();
    const code = joinCode.trim().toUpperCase();
    if (!code) {
      setJoinError('Enter the 6-character live quiz code.');
      return;
    }
    setJoining(true);
    setJoinError(null);
    try {
      const res = await fetch(`/api/join/${encodeURIComponent(code)}`);
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setJoinError(data.error || 'No live quiz found with that code.');
        return;
      }
      navigate(`/join/${code}`);
    } catch {
      setJoinError('Could not connect to live quiz server.');
    } finally {
      setJoining(false);
    }
  }

  const visibleList = categorized[filter];

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      <div className="space-y-1">
        <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
          Quizzes &amp; Live Sessions
        </h1>
        <p className="text-slate-600 text-sm sm:text-base">
          Complete pending post-video assessments or join an active live team quiz with a 6-character code.
        </p>
      </div>

      {/* Live Quiz Entry Panel */}
      <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5 shadow-xs">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#e71d2e]">
              <Radio className="w-3.5 h-3.5" />
              Live Quiz Session
            </div>
            <h2 className="font-display text-xl font-bold text-slate-900">
              Join a Live Quiz
            </h2>
            <p className="text-sm text-slate-600">
              Enter the 6-character session code shared by your host or select an open session below.
            </p>
          </div>

          <form onSubmit={handleJoinCode} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
            <input
              type="text"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8))}
              placeholder="CODE (e.g. K7M9P2)"
              aria-label="Live quiz code"
              className="px-4 py-2.5 rounded-xl border border-slate-300 font-mono text-sm font-bold tracking-widest uppercase w-full sm:w-48 focus:outline-none focus:ring-2 focus:ring-[#2e3890]"
            />
            <button
              type="submit"
              disabled={joining}
              className="px-5 py-2.5 rounded-xl bg-[#2e3890] hover:bg-[#232b73] text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
            >
              {joining ? 'Checking...' : 'Join Live Quiz'}
            </button>
          </form>
        </div>

        {joinError && (
          <div className="px-4 py-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-sm font-medium">
            {joinError}
          </div>
        )}

        {openLive.length > 0 && (
          <div className="border-t border-slate-100 pt-4 space-y-3">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Open Live Sessions
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {openLive.map((lq) => (
                <div
                  key={lq.id}
                  className="border border-slate-200 rounded-xl p-4 flex items-center justify-between gap-3 bg-slate-50/70"
                >
                  <div className="min-w-0">
                    <div className="font-display font-bold text-slate-900 truncate">{lq.title}</div>
                    <div className="text-xs text-slate-600 mt-0.5">
                      Code: <span className="font-mono font-bold text-[#2e3890]">{lq.activeCode}</span> ·{' '}
                      {lq.questions.length} Qs
                    </div>
                  </div>
                  <Link
                    to={`/join/${lq.activeCode}`}
                    className="px-3.5 py-2 rounded-lg bg-[#e71d2e] hover:bg-[#c81625] text-white text-xs font-semibold shrink-0 transition-colors"
                  >
                    Join Now
                  </Link>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Video Quizzes Segmented Tabs */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
          <button
            type="button"
            onClick={() => setFilter('todo')}
            className={`px-4 py-2 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${
              filter === 'todo'
                ? 'bg-[#2e3890] text-white'
                : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
            }`}
          >
            To Do ({categorized.todo.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('locked')}
            className={`px-4 py-2 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${
              filter === 'locked'
                ? 'bg-[#2e3890] text-white'
                : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
            }`}
          >
            Locked — Watch Video First ({categorized.locked.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('completed')}
            className={`px-4 py-2 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${
              filter === 'completed'
                ? 'bg-[#2e3890] text-white'
                : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
            }`}
          >
            Completed ({categorized.completed.length})
          </button>
        </div>

        {visibleList.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-slate-500 text-sm">
            {filter === 'todo' && 'No unlocked pending video quizzes right now. Watch a lesson video to unlock its quiz.'}
            {filter === 'locked' && 'All published post-video quizzes are either unlocked or completed.'}
            {filter === 'completed' && 'You have not completed any post-video quizzes yet.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {visibleList.map((q) => {
              const course = courseMap[q.courseId];
              const video = videoMap[q.videoId];
              const attempt = attemptMap[q.id];

              return (
                <div
                  key={q.id}
                  className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold text-[#2e3890]">
                      {course?.title || 'Training Course'}
                    </div>
                    <h3 className="font-display text-lg font-bold text-slate-900">
                      {q.title}
                    </h3>
                    {video && (
                      <p className="text-xs text-slate-500">Lesson: {video.title}</p>
                    )}
                    <p className="text-xs text-slate-600 pt-1">
                      {q.questions.length} questions · {q.pointsPerQuestion} pts/question · Pass {q.passPercent}%
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100">
                    {filter === 'todo' && (
                      <Link
                        to={`/quiz/take/${q.id}`}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#e71d2e] hover:bg-[#c81625] text-white text-sm font-semibold transition-colors"
                      >
                        <ClipboardCheck className="w-4 h-4" />
                        Take Quiz
                      </Link>
                    )}

                    {filter === 'locked' && (
                      <Link
                        to={`/courses/${q.courseId}/lessons/${q.videoId}`}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-sm font-semibold transition-colors"
                      >
                        <PlayCircle className="w-4 h-4 text-[#2e3890]" />
                        Watch Video to Unlock
                      </Link>
                    )}

                    {filter === 'completed' && attempt && (
                      <>
                        <div className="text-sm font-bold text-emerald-700 tabular-nums">
                          Score: {attempt.score} / {attempt.maxScore} pts
                        </div>
                        <Link
                          to={`/quiz/take/${q.id}`}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100 text-sm font-semibold transition-colors"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          Review
                        </Link>
                      </>
                    )}

                    {filter === 'locked' && (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500">
                        <Lock className="w-3.5 h-3.5" /> Locked
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
