import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, ClipboardCheck, Download, Lock, PlayCircle, Radio } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { computeCourseCertificate, downloadCourseCertificatePdf } from '../lib/certificates';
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

type QuizPrimaryTab = 'assessments' | 'live';
type AssessmentFilter = 'pending' | 'completed';

export const QuizTabPage: React.FC = () => {
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialTab: QuizPrimaryTab =
    searchParams.get('tab') === 'live' ? 'live' : 'assessments';
  const [activeTab, setActiveTab] = useState<QuizPrimaryTab>(initialTab);
  const [assessmentFilter, setAssessmentFilter] = useState<AssessmentFilter>('pending');

  const [courses, setCourses] = useState<Course[]>([]);
  const [videos, setVideos] = useState<CourseVideo[]>([]);
  const [quizzes, setQuizzes] = useState<VideoQuiz[]>([]);
  const [liveQuizzes, setLiveQuizzes] = useState<LiveQuiz[]>([]);
  const [progressMap, setProgressMap] = useState<Record<string, VideoProgress>>({});
  const [attemptMap, setAttemptMap] = useState<Record<string, QuizAttempt>>({});

  const [joinCode, setJoinCode] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [downloadingQuizId, setDownloadingQuizId] = useState<string | null>(null);

  useEffect(() => {
    const paramTab = searchParams.get('tab');
    setActiveTab(paramTab === 'live' ? 'live' : 'assessments');
  }, [searchParams]);

  function selectTab(next: QuizPrimaryTab) {
    setActiveTab(next);
    setSearchParams({ tab: next });
  }

  useEffect(() => {
    if (!user) return;
    const unsubs = [
      subscribeCourses(setCourses, true),
      subscribeVideos(setVideos, true),
      subscribeVideoQuizzes(setQuizzes, true),
      subscribeLiveQuizzes(setLiveQuizzes, true),
      subscribeUserVideoProgress(user.uid, setProgressMap),
      subscribeUserQuizAttempts(user.uid, setAttemptMap),
    ];
    return () => unsubs.forEach((u) => u());
  }, [user]);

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

  const { pendingAssessments, completedAssessments } = useMemo(() => {
    const unlocked: VideoQuiz[] = [];
    const locked: VideoQuiz[] = [];
    const completed: VideoQuiz[] = [];

    for (const q of quizzes) {
      const vid = videoMap[q.videoId];
      const cid = vid?.courseId || q.courseId;
      if (!vid || !courseMap[cid]) continue;
      if (attemptMap[q.id]) {
        completed.push(q);
      } else if (progressMap[q.videoId]?.completed) {
        unlocked.push(q);
      } else {
        locked.push(q);
      }
    }
    return {
      pendingAssessments: [...unlocked, ...locked],
      completedAssessments: completed,
    };
  }, [quizzes, courseMap, videoMap, attemptMap, progressMap]);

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

  return (
    <div className="max-w-5xl mx-auto px-3 sm:px-6 py-4 sm:py-8 space-y-4 sm:space-y-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-display text-xl sm:text-3xl font-extrabold text-slate-900 tracking-tight text-balance">
          Quizzes
        </h1>
        <p className="hidden sm:block text-slate-600 text-sm">
          Complete your Post-Video Assessments or join a Live Quiz.
        </p>
      </div>

      {/* Two Clear Primary Tabs side-by-side on mobile & desktop */}
      <div
        role="tablist"
        aria-label="Quiz type"
        className="grid grid-cols-[1.18fr_0.82fr] sm:grid-cols-2 gap-1.5 sm:gap-3 p-1 sm:p-1.5 bg-slate-100 rounded-xl sm:rounded-2xl border border-slate-200"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'assessments'}
          onClick={() => selectTab('assessments')}
          className={`flex items-center justify-center gap-1.5 sm:gap-2.5 px-2.5 sm:px-4 py-2.5 sm:py-3.5 rounded-lg sm:rounded-xl text-xs sm:text-sm font-bold transition-colors cursor-pointer whitespace-nowrap min-h-[44px] ${
            activeTab === 'assessments'
              ? 'bg-[#2e3890] text-white shadow-xs'
              : 'text-slate-700 hover:bg-white/80'
          }`}
        >
          <ClipboardCheck className="hidden sm:inline w-4 h-4 shrink-0" />
          <span>Post-Video Assessment</span>
          {pendingAssessments.length > 0 && (
            <span
              aria-label={`${pendingAssessments.length} pending assessments`}
              className={`inline-flex items-center justify-center min-w-[18px] sm:min-w-[20px] h-[18px] sm:h-[20px] px-1 sm:px-1.5 rounded-full bg-[#e71d2e] text-white text-[11px] sm:text-xs font-bold leading-none tabular-nums ${
                activeTab === 'assessments' ? 'ring-2 ring-white/90' : ''
              }`}
            >
              {pendingAssessments.length}
            </span>
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'live'}
          onClick={() => selectTab('live')}
          className={`flex items-center justify-center gap-1.5 sm:gap-2.5 px-2.5 sm:px-4 py-2.5 sm:py-3.5 rounded-lg sm:rounded-xl text-xs sm:text-sm font-bold transition-colors cursor-pointer whitespace-nowrap min-h-[44px] ${
            activeTab === 'live'
              ? 'bg-[#2e3890] text-white shadow-xs'
              : 'text-slate-700 hover:bg-white/80'
          }`}
        >
          <Radio className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
          <span>Live Quiz</span>
          {openLive.length > 0 && (
            <span
              aria-label={`${openLive.length} live sessions`}
              className={`inline-flex items-center justify-center min-w-[18px] sm:min-w-[20px] h-[18px] sm:h-[20px] px-1 sm:px-1.5 rounded-full bg-[#e71d2e] text-white text-[11px] sm:text-xs font-bold leading-none tabular-nums ${
                activeTab === 'live' ? 'ring-2 ring-white/90' : ''
              }`}
            >
              {openLive.length}
            </span>
          )}
        </button>
      </div>

      {/* TAB 1: LIVE QUIZ */}
      {activeTab === 'live' && (
        <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-8 space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 sm:gap-4">
            <div className="space-y-0.5">
              <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900">
                Join a Live Quiz
              </h2>
              <p className="text-xs sm:text-sm text-slate-600">
                Enter the 6-character code shared by your host or join below.
              </p>
            </div>

            <form
              onSubmit={handleJoinCode}
              className="flex items-center gap-2 shrink-0"
            >
              <input
                type="text"
                value={joinCode}
                onChange={(e) =>
                  setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8))
                }
                placeholder="CODE (e.g. K7M9P2)"
                aria-label="Live quiz code"
                className="flex-1 min-w-0 px-3 sm:px-4 py-2.5 rounded-xl border border-slate-300 font-mono text-sm font-bold tracking-widest uppercase sm:w-48 focus:outline-none focus:ring-2 focus:ring-[#2e3890]"
              />
              <button
                type="submit"
                disabled={joining}
                className="px-4 sm:px-5 py-2.5 rounded-xl bg-[#2e3890] hover:bg-[#232b73] text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0 min-h-[44px]"
              >
                {joining ? 'Checking...' : 'Join'}
              </button>
            </form>
          </div>

          {joinError && (
            <div className="px-4 py-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-sm font-medium">
              {joinError}
            </div>
          )}

          <div className="border-t border-slate-100 pt-5 space-y-3">
            <div className="text-xs font-semibold text-slate-500">
              Open Live Sessions
            </div>
            {openLive.length === 0 ? (
              <p className="text-sm text-slate-500 py-4">
                No live sessions are open right now. Enter a session code above when your host shares one.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {openLive.map((lq) => (
                  <div
                    key={lq.id}
                    className="border border-slate-200 rounded-xl p-4 flex items-center justify-between gap-3 bg-slate-50/70"
                  >
                    <div className="min-w-0">
                      <div className="font-display font-bold text-slate-900 truncate">{lq.title}</div>
                      <div className="text-xs text-slate-600 mt-0.5 tabular-nums">
                        Code: <span className="font-mono font-bold text-[#2e3890]">{lq.activeCode}</span>
                        <span aria-hidden="true"> · </span>
                        {lq.questions.length} Qs
                      </div>
                    </div>
                    <Link
                      to={`/join/${lq.activeCode}`}
                      className="px-4 py-2 rounded-lg bg-[#e71d2e] hover:bg-[#c81625] text-white text-xs font-semibold shrink-0 transition-colors whitespace-nowrap"
                    >
                      Join Now
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* TAB 2: POST-VIDEO ASSESSMENT */}
      {activeTab === 'assessments' && (
        <section className="space-y-4">
          <div className="grid grid-cols-2 sm:inline-flex items-center gap-2">
            <button
              type="button"
              onClick={() => setAssessmentFilter('pending')}
              className={`inline-flex items-center justify-center gap-2 px-3 sm:px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap min-h-[40px] ${
                assessmentFilter === 'pending'
                  ? 'bg-[#2e3890] text-white'
                  : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
              }`}
            >
              <span>Pending</span>
              {pendingAssessments.length > 0 ? (
                <span
                  className={`inline-flex items-center justify-center min-w-[20px] h-[20px] px-1.5 rounded-full bg-[#e71d2e] text-white text-xs font-bold leading-none tabular-nums ${
                    assessmentFilter === 'pending' ? 'ring-2 ring-white/90' : ''
                  }`}
                >
                  {pendingAssessments.length}
                </span>
              ) : (
                <span className="tabular-nums opacity-75">(0)</span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setAssessmentFilter('completed')}
              className={`inline-flex items-center justify-center gap-2 px-3 sm:px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap min-h-[40px] ${
                assessmentFilter === 'completed'
                  ? 'bg-[#2e3890] text-white'
                  : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
              }`}
            >
              <span>Completed</span>
              <span className="tabular-nums">({completedAssessments.length})</span>
            </button>
          </div>

          {assessmentFilter === 'pending' ? (
            pendingAssessments.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-slate-500 text-sm">
                You have completed all published post-video assessments.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {pendingAssessments.map((q) => {
                  const course = courseMap[q.courseId];
                  const video = videoMap[q.videoId];
                  const videoDone = Boolean(progressMap[q.videoId]?.completed);
                  const watchedPct = progressMap[q.videoId]?.percentWatched ?? 0;

                  return (
                    <div
                      key={q.id}
                      className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between gap-4"
                    >
                      <div className="space-y-1.5">
                        <div className="text-xs font-medium text-slate-500">
                          <span className="font-semibold text-[#2e3890]">
                            {course?.title || 'Training Course'}
                          </span>
                          {video && (
                            <>
                              <span aria-hidden="true"> · </span>
                              <span>{video.title}</span>
                            </>
                          )}
                        </div>
                        <h3 className="font-display text-lg font-bold text-slate-900">
                          {q.title}
                        </h3>
                        <p className="text-xs text-slate-600 tabular-nums">
                          {q.questions.length} questions ·{' '}
                          {(() => {
                            const sec =
                              (q.secondsPerQuestion && q.secondsPerQuestion > 0
                                ? q.secondsPerQuestion
                                : 30) * q.questions.length;
                            const m = Math.floor(sec / 60);
                            const s = sec % 60;
                            return `${m}m ${String(s).padStart(2, '0')}s timer`;
                          })()}{' '}
                          · {q.pointsPerQuestion} pts/question · Pass {q.passPercent}%
                        </p>
                      </div>

                      <div className="flex items-center justify-between gap-3 pt-3 border-t border-slate-100">
                        {videoDone ? (
                          <>
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                              <CheckCircle2 className="w-4 h-4" />
                              Video Watched · Ready
                            </span>
                            <Link
                              to={`/quiz/take/${q.id}`}
                              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#e71d2e] hover:bg-[#c81625] text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
                            >
                              <ClipboardCheck className="w-4 h-4" />
                              Take Quiz
                            </Link>
                          </>
                        ) : (
                          <>
                            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 tabular-nums">
                              <Lock className="w-3.5 h-3.5" />
                              {watchedPct}% watched · Watch 90% to unlock
                            </span>
                            <Link
                              to={`/courses/${q.courseId}/lessons/${q.videoId}`}
                              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#2e3890] hover:bg-[#232b73] text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
                            >
                              <PlayCircle className="w-4 h-4" />
                              Watch Video
                            </Link>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : completedAssessments.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-slate-500 text-sm">
              You have not completed any post-video assessments yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {completedAssessments.map((q) => {
                const course = courseMap[q.courseId] || (videoMap[q.videoId] ? courseMap[videoMap[q.videoId].courseId] : undefined);
                const video = videoMap[q.videoId];
                const attempt = attemptMap[q.id];
                const certInfo =
                  course && user
                    ? computeCourseCertificate(
                        course,
                        videos,
                        quizzes,
                        progressMap,
                        attemptMap,
                        user.uid
                      )
                    : null;

                return (
                  <div
                    key={q.id}
                    className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-1.5">
                      <div className="text-xs font-medium text-slate-500">
                        <span className="font-semibold text-[#2e3890]">
                          {course?.title || 'Training Course'}
                        </span>
                        {video && (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span>{video.title}</span>
                          </>
                        )}
                      </div>
                      <h3 className="font-display text-lg font-bold text-slate-900">
                        {q.title}
                      </h3>
                      <p className="text-xs text-slate-600 tabular-nums">
                        {q.questions.length} questions · Pass {q.passPercent}%
                      </p>
                    </div>

                    {attempt && (() => {
                      const passThreshold =
                        q.passPercent && q.passPercent > 0 ? q.passPercent : 60;
                      const attemptPct =
                        attempt.maxScore > 0
                          ? Math.round((attempt.score / attempt.maxScore) * 100)
                          : 0;
                      const quizPassed = Boolean(attempt.passed) && attemptPct >= passThreshold;

                      return (
                        <div className="space-y-2 pt-3 border-t border-slate-100">
                          <div className="flex flex-wrap items-center justify-between gap-2.5">
                            <div
                              className={`text-sm font-bold tabular-nums ${
                                quizPassed ? 'text-emerald-700' : 'text-amber-700'
                              }`}
                            >
                              Score: {attempt.score} / {attempt.maxScore} pts ({attemptPct}%)
                            </div>
                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              {quizPassed && certInfo?.eligible && profile && (
                                <button
                                  type="button"
                                  disabled={downloadingQuizId === q.id}
                                  onClick={async () => {
                                    setDownloadingQuizId(q.id);
                                    try {
                                      await downloadCourseCertificatePdf(certInfo, profile);
                                    } finally {
                                      setDownloadingQuizId(null);
                                    }
                                  }}
                                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#2e3890] hover:bg-[#232b73] text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                                >
                                  <Download className="w-4 h-4" />
                                  {downloadingQuizId === q.id
                                    ? 'Generating...'
                                    : 'Download Certificate'}
                                </button>
                              )}
                              <Link
                                to={`/quiz/take/${q.id}`}
                                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                                  quizPassed
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                                }`}
                              >
                                <CheckCircle2 className="w-4 h-4" />
                                Review
                              </Link>
                            </div>
                          </div>
                          {!quizPassed && (
                            <p className="text-[11px] font-medium text-amber-700 tabular-nums">
                              Certificate locked — score at least {passThreshold}% to unlock
                            </p>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
