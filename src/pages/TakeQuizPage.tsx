import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowDown,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Clock,
  Lock,
  PlayCircle,
  Rocket,
  ShieldCheck,
  Sparkles,
  Trophy,
  XCircle,
} from 'lucide-react';
import {
  ExamShieldOverlay,
  ExamWatermark,
  exitFullscreenSafely,
  useExamGuard,
} from '../components/ExamGuard';
import { useAuth } from '../contexts/AuthContext';
import {
  submitVideoQuizAttempt,
  subscribeUserQuizAttempts,
  subscribeUserVideoProgress,
  subscribeVideoQuizzes,
} from '../lib/dbService';
import {
  launchCelebration,
  playFanfare,
  playMotivate,
  playTap,
  unlockAudio,
} from '../lib/sfx';
import type { QuizAttempt, VideoProgress, VideoQuiz } from '../lib/types';

const LETTERS = 'ABCDEF';

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const TakeQuizPage: React.FC = () => {
  const { quizId = '' } = useParams();
  const { user, profile } = useAuth();

  const [quizzes, setQuizzes] = useState<VideoQuiz[]>([]);
  const [progressMap, setProgressMap] = useState<Record<string, VideoProgress>>({});
  const [attemptMap, setAttemptMap] = useState<Record<string, QuizAttempt>>({});
  const [choices, setChoices] = useState<Record<number, number>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [justSubmitted, setJustSubmitted] = useState(false);
  const [submittedAttempt, setSubmittedAttempt] = useState<QuizAttempt | null>(null);
  const [animatedScore, setAnimatedScore] = useState<number | null>(null);
  const [animatedPct, setAnimatedPct] = useState<number | null>(null);
  const [startedAtMs, setStartedAtMs] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const choicesRef = useRef<Record<number, number>>({});
  const submittingRef = useRef(false);
  const autoSubmitTimerRef = useRef<number | null>(null);
  const resultTopRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    choicesRef.current = choices;
  }, [choices]);

  useEffect(() => {
    if (!user) return;
    const unsubs = [
      subscribeVideoQuizzes(setQuizzes, false),
      subscribeUserVideoProgress(user.uid, setProgressMap),
      subscribeUserQuizAttempts(user.uid, setAttemptMap),
    ];
    return () => unsubs.forEach((u) => u());
  }, [user]);

  const quiz = quizzes.find((q) => q.id === quizId);
  const videoCompleted = quiz ? Boolean(progressMap[quiz.videoId]?.completed) : false;
  const existingAttempt = quiz ? attemptMap[quiz.id] : undefined;
  const displayAttempt = existingAttempt || submittedAttempt;
  const sessionKey = user && quiz ? `welearn_vq_session_${user.uid}_${quiz.id}` : '';
  const violationKey = user && quiz ? `welearn_vq_viol_${user.uid}_${quiz.id}` : '';
  const isEligible = Boolean(
    user && quiz && videoCompleted && !displayAttempt && quiz.questions.length > 0
  );
  const isActiveAttempt = Boolean(isEligible && startedAtMs !== null);

  const secPerQuestion =
    quiz?.secondsPerQuestion && quiz.secondsPerQuestion > 0 ? quiz.secondsPerQuestion : 30;
  const totalSeconds = quiz ? Math.max(10, quiz.questions.length * secPerQuestion) : 0;

  // Clear saved draft and exit fullscreen once an attempt exists
  useEffect(() => {
    if (displayAttempt) {
      exitFullscreenSafely();
      if (sessionKey) {
        try {
          localStorage.removeItem(sessionKey);
        } catch {
          // ignore storage errors
        }
      }
      if (violationKey) {
        try {
          localStorage.removeItem(violationKey);
        } catch {
          // ignore storage errors
        }
      }
    }
  }, [displayAttempt, sessionKey, violationKey]);

  // Smoothly scroll page to the top & animate score count-up right after submitting
  useEffect(() => {
    if (!justSubmitted || !displayAttempt) return;

    const scrollToResultTop = () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      resultTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };

    const rafScroll = window.requestAnimationFrame(scrollToResultTop);
    const settleScroll = window.setTimeout(() => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }, 220);

    const targetScore = displayAttempt.score;
    const targetPct =
      displayAttempt.maxScore > 0
        ? Math.round((displayAttempt.score / displayAttempt.maxScore) * 100)
        : 0;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      setAnimatedScore(targetScore);
      setAnimatedPct(targetPct);
      return () => {
        window.cancelAnimationFrame(rafScroll);
        window.clearTimeout(settleScroll);
      };
    }

    let animFrame = 0;
    const duration = 680;
    const start = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setAnimatedScore(Math.round(targetScore * eased));
      setAnimatedPct(Math.round(targetPct * eased));
      if (progress < 1) {
        animFrame = window.requestAnimationFrame(tick);
      }
    };
    animFrame = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafScroll);
      window.clearTimeout(settleScroll);
      window.cancelAnimationFrame(animFrame);
    };
  }, [justSubmitted, displayAttempt]);

  // Restore active quiz session if already started previously (e.g. accidental refresh)
  useEffect(() => {
    if (!isEligible || !sessionKey) return;
    try {
      const raw = localStorage.getItem(sessionKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as {
        startedAt?: number;
        choices?: Record<string, number>;
      };
      if (typeof parsed.startedAt === 'number' && Number.isFinite(parsed.startedAt)) {
        setStartedAtMs(parsed.startedAt);
        setNowMs(Date.now());
      }
      if (parsed.choices && typeof parsed.choices === 'object') {
        const restoredChoices: Record<number, number> = {};
        for (const [k, v] of Object.entries(parsed.choices)) {
          const idx = Number(k);
          if (Number.isInteger(idx) && typeof v === 'number') {
            restoredChoices[idx] = v;
          }
        }
        if (Object.keys(restoredChoices).length > 0) {
          choicesRef.current = restoredChoices;
          setChoices(restoredChoices);
        }
      }
    } catch {
      // ignore storage errors
    }
  }, [isEligible, sessionKey]);

  // Smooth countdown tick without timer drift
  useEffect(() => {
    if (!isActiveAttempt || startedAtMs === null) return;
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 250);
    return () => window.clearInterval(id);
  }, [isActiveAttempt, startedAtMs]);

  useEffect(() => {
    return () => {
      if (autoSubmitTimerRef.current !== null) {
        window.clearTimeout(autoSubmitTimerRef.current);
      }
    };
  }, []);

  const performSubmit = useCallback(
    async (targetChoices: Record<number, number>, timedOut: boolean) => {
      if (!user || !profile || !quiz || submittingRef.current) return;
      if (autoSubmitTimerRef.current !== null) {
        window.clearTimeout(autoSubmitTimerRef.current);
        autoSubmitTimerRef.current = null;
      }
      submittingRef.current = true;
      setSubmitting(true);
      setSubmitError(null);
      try {
        const { attempt } = await submitVideoQuizAttempt({
          quizId: quiz.id,
          choices: targetChoices,
          timedOut,
        });

        exitFullscreenSafely();

        if (sessionKey) {
          try {
            localStorage.removeItem(sessionKey);
          } catch {
            // ignore storage errors
          }
        }
        if (violationKey) {
          try {
            localStorage.removeItem(violationKey);
          } catch {
            // ignore storage errors
          }
        }

        setSubmittedAttempt(attempt);
        setJustSubmitted(true);
        window.scrollTo({ top: 0, behavior: 'smooth' });

        if (attempt.passed) {
          playFanfare();
          launchCelebration();
        } else {
          playMotivate();
        }
      } catch (err) {
        submittingRef.current = false;
        setSubmitError(err instanceof Error ? err.message : 'Failed to submit quiz.');
      } finally {
        setSubmitting(false);
      }
    },
    [user, profile, quiz, sessionKey, violationKey]
  );

  const {
    shieldReason,
    violations,
    navWarning,
    enterFullscreen,
    resumeExam,
  } = useExamGuard({
    active: isActiveAttempt && !submitting,
    lockNavigation: isActiveAttempt,
    maxViolations: 2,
    sessionViolationKey: violationKey,
    broadcastNavLock: true,
    onMaxViolations: () => {
      void performSubmit(choicesRef.current, true);
    },
  });

  const elapsedSeconds =
    startedAtMs !== null ? Math.max(0, Math.floor((nowMs - startedAtMs) / 1000)) : 0;
  const remainingSeconds = Math.max(0, totalSeconds - elapsedSeconds);

  // Auto-submit when timer expires
  useEffect(() => {
    if (
      isActiveAttempt &&
      startedAtMs !== null &&
      remainingSeconds <= 0 &&
      !submittingRef.current
    ) {
      void performSubmit(choicesRef.current, true);
    }
  }, [isActiveAttempt, startedAtMs, remainingSeconds, performSubmit]);

  function handleStartQuiz() {
    if (!sessionKey) return;
    unlockAudio();
    const now = Date.now();
    try {
      localStorage.setItem(sessionKey, JSON.stringify({ startedAt: now, choices: {} }));
    } catch {
      // ignore storage errors
    }
    void enterFullscreen();
    setStartedAtMs(now);
    setNowMs(now);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  if (!quiz) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-4">
          <h1 className="font-display text-xl font-bold text-slate-900">Quiz not found</h1>
          <Link
            to="/quiz"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#2e3890] text-white text-sm font-semibold"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Quiz Tab
          </Link>
        </div>
      </div>
    );
  }

  if (!videoCompleted && !displayAttempt) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-5">
          <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h1 className="font-display text-2xl font-bold text-slate-900">{quiz.title}</h1>
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              You must watch at least 90% of the linked training video before taking this quiz.
            </p>
          </div>
          <div className="flex items-center justify-center gap-3">
            <Link
              to={`/courses/${quiz.courseId}/lessons/${quiz.videoId}`}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#2e3890] text-white text-sm font-semibold hover:bg-[#232b73] transition-colors"
            >
              <PlayCircle className="w-4 h-4" />
              Watch Lesson Video
            </Link>
            <Link
              to="/quiz"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Back to Quiz Tab
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (displayAttempt) {
    const pct =
      displayAttempt.maxScore > 0
        ? Math.round((displayAttempt.score / displayAttempt.maxScore) * 100)
        : 0;
    const shownScore = justSubmitted && animatedScore !== null ? animatedScore : displayAttempt.score;
    const shownPct = justSubmitted && animatedPct !== null ? animatedPct : pct;
    const isPassed = displayAttempt.passed;
    const gapToPass = Math.max(0, quiz.passPercent - pct);
    const isCloseMiss = !isPassed && gapToPass <= 15;

    return (
      <div ref={resultTopRef} className="max-w-4xl mx-auto px-3.5 sm:px-6 py-5 sm:py-8 space-y-5 sm:space-y-6">
        <div className="flex items-center justify-between gap-4">
          <Link
            to="/quiz"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-[#2e3890] min-h-[40px]"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Quiz Tab
          </Link>
          <Link
            to="/leaderboard"
            className="text-sm font-semibold text-[#2e3890] hover:underline min-h-[40px] inline-flex items-center"
          >
            View Master Leaderboard
          </Link>
        </div>

        <div
          className={`relative overflow-hidden rounded-2xl border p-5 sm:p-8 space-y-5 shadow-sm ${
            isPassed
              ? 'border-emerald-200 bg-gradient-to-br from-emerald-50/90 via-white to-teal-50/70'
              : 'border-amber-200 bg-gradient-to-br from-amber-50/80 via-white to-indigo-50/70'
          } ${justSubmitted ? 'animate-winner-pop' : ''}`}
        >
          {/* Subtle celebratory light sheen */}
          {justSubmitted && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/70 to-transparent animate-sheen-sweep"
            />
          )}

          <div className="relative flex flex-col sm:flex-row sm:items-center justify-between gap-5">
            <div className="flex items-start gap-4">
              {/* Animated Pass / Motivate Emblem */}
              <div className="relative shrink-0 mt-0.5">
                <span
                  aria-hidden="true"
                  className={`absolute inset-0 rounded-2xl ${
                    isPassed ? 'bg-emerald-400/35' : 'bg-amber-400/35'
                  } animate-reward-ring`}
                />
                <div
                  className={`relative w-14 h-14 sm:w-16 sm:h-16 rounded-2xl flex items-center justify-center text-white shadow-md ${
                    isPassed
                      ? 'bg-gradient-to-br from-emerald-500 to-teal-600 animate-reward-medallion'
                      : 'bg-gradient-to-br from-[#2e3890] to-amber-500 animate-motivate-climb'
                  }`}
                >
                  {isPassed ? (
                    <Trophy className="w-7 h-7 sm:w-8 sm:h-8" />
                  ) : (
                    <Rocket className="w-7 h-7 sm:w-8 sm:h-8" />
                  )}
                </div>
                {isPassed && (
                  <Sparkles
                    aria-hidden="true"
                    className="w-4 h-4 text-amber-500 absolute -top-1.5 -right-1.5 drop-shadow-xs animate-winner-pop"
                  />
                )}
              </div>

              <div className="space-y-1.5 min-w-0">
                <div
                  className={`text-xs font-bold uppercase tracking-wider ${
                    isPassed ? 'text-emerald-700' : 'text-amber-800'
                  }`}
                >
                  {isPassed
                    ? 'Assessment Passed'
                    : displayAttempt.timedOut
                      ? 'Time Completed · Keep Rising'
                      : 'Keep Going · Review & Grow'}
                </div>
                <h1 className="font-display text-xl sm:text-2xl font-extrabold text-slate-900 leading-tight text-balance">
                  {isPassed
                    ? pct === 100
                      ? 'Outstanding! Perfect 100% Score!'
                      : 'Congratulations! You Passed!'
                    : isCloseMiss
                      ? "So Close! Keep Going — You're Almost There!"
                      : 'Keep Rising! Every Lesson Builds Mastery'}
                </h1>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  {isPassed ? (
                    <>
                      <strong className="text-slate-900 tabular-nums">
                        {displayAttempt.correctCount}/{displayAttempt.totalQuestions}
                      </strong>{' '}
                      correct ({shownPct}%) · Pass threshold {quiz.passPercent}% cleared.
                    </>
                  ) : isCloseMiss ? (
                    <>
                      You scored <strong className="text-slate-900 tabular-nums">{shownPct}%</strong> (
                      <span className="tabular-nums">
                        {displayAttempt.correctCount}/{displayAttempt.totalQuestions}
                      </span>{' '}
                      correct) — just <strong className="tabular-nums">{gapToPass}%</strong> shy of the{' '}
                      {quiz.passPercent}% pass mark. Review the explanations below to lock in every concept!
                    </>
                  ) : (
                    <>
                      You scored <strong className="text-slate-900 tabular-nums">{shownPct}%</strong> (
                      <span className="tabular-nums">
                        {displayAttempt.correctCount}/{displayAttempt.totalQuestions}
                      </span>{' '}
                      correct · pass target {quiz.passPercent}%). Review the highlighted answers below — you&apos;ve got this on the next one!
                    </>
                  )}
                </p>
              </div>
            </div>

            <div
              className={`rounded-xl px-5 py-3 text-center shrink-0 border ${
                isPassed
                  ? 'bg-white border-emerald-200'
                  : 'bg-white border-amber-200'
              }`}
            >
              <div className="text-xs font-medium text-slate-500">Points Added</div>
              <div
                className={`font-display text-2xl sm:text-3xl font-extrabold tabular-nums ${
                  isPassed ? 'text-emerald-700' : 'text-[#2e3890]'
                }`}
              >
                +{shownScore}
              </div>
            </div>
          </div>

          {/* Score vs Pass Threshold Progress Bar */}
          <div className="space-y-1.5 pt-1">
            <div className="flex items-center justify-between text-xs font-semibold tabular-nums">
              <span className={isPassed ? 'text-emerald-800' : 'text-slate-700'}>
                Your Score: {shownPct}%
              </span>
              <span className="text-slate-500">Pass Mark: {quiz.passPercent}%</span>
            </div>
            <div className="relative h-2.5 w-full rounded-full bg-slate-200/80 overflow-hidden">
              <div
                className={`h-full rounded-full animate-bar-reveal ${
                  isPassed
                    ? 'bg-gradient-to-r from-emerald-500 to-teal-500'
                    : 'bg-gradient-to-r from-amber-500 to-[#2e3890]'
                }`}
                style={{ width: `${Math.max(4, pct)}%` }}
              />
              {!isPassed && quiz.passPercent > 0 && quiz.passPercent < 100 && (
                <div
                  aria-hidden="true"
                  className="absolute top-0 bottom-0 w-0.5 bg-slate-700/75"
                  style={{ left: `${quiz.passPercent}%` }}
                />
              )}
            </div>
          </div>

          {/* Quick Next-Step Actions */}
          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <Link
              to="/courses"
              className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl text-sm font-semibold text-white transition-colors ${
                isPassed
                  ? 'bg-emerald-600 hover:bg-emerald-700'
                  : 'bg-[#2e3890] hover:bg-[#232b73]'
              }`}
            >
              <BookOpen className="w-4 h-4" />
              Back to Video Courses
            </Link>
            <button
              type="button"
              onClick={() => {
                document.getElementById('answer-review')?.scrollIntoView({
                  behavior: 'smooth',
                  block: 'start',
                });
              }}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700 transition-colors cursor-pointer"
            >
              <ArrowDown className="w-4 h-4" />
              Review Answers
            </button>
          </div>
        </div>

        <div id="answer-review" className="space-y-4 scroll-mt-4">
          {quiz.questions.map((q, idx) => {
            const ans = displayAttempt.answers.find((a) => a.qIndex === idx);
            const unanswered = !ans || ans.choice < 0;
            return (
              <div
                key={idx}
                className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <h2 className="font-display font-bold text-slate-900">
                    {idx + 1}. {q.q}
                  </h2>
                  {ans?.ok ? (
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 shrink-0 tabular-nums">
                      <CheckCircle2 className="w-4 h-4" /> +{ans.pts} pts
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-rose-700 shrink-0 tabular-nums">
                      <XCircle className="w-4 h-4" />{' '}
                      {unanswered ? 'Unanswered · 0 pts' : '0 pts'}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {q.options.map((opt, oi) => {
                    const isCorrect = oi === q.answer;
                    const isPicked = ans?.choice === oi;
                    let cls = 'border-slate-200 bg-slate-50 text-slate-700';
                    if (isCorrect) {
                      cls = 'border-emerald-300 bg-emerald-50 text-emerald-900 font-semibold';
                    } else if (isPicked && !isCorrect) {
                      cls = 'border-rose-300 bg-rose-50 text-rose-900';
                    }
                    return (
                      <div key={oi} className={`px-3.5 py-2.5 rounded-xl border text-sm flex items-center gap-2 ${cls}`}>
                        <span className="font-mono font-bold text-xs">{LETTERS[oi]}.</span>
                        <span>{opt}</span>
                      </div>
                    );
                  })}
                </div>

                {q.explanation && (
                  <p className="text-xs text-slate-600 bg-slate-50 rounded-lg px-3.5 py-2.5 border border-slate-100">
                    <strong className="text-slate-800">Explanation:</strong> {q.explanation}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // Pre-start fair-quiz gate (starts fullscreen + timer cleanly on click)
  if (startedAtMs === null) {
    return (
      <div className="max-w-2xl mx-auto px-4 sm:px-6 py-10">
        <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6 shadow-sm">
          <div className="space-y-2 text-center">
            <div className="w-12 h-12 rounded-xl bg-[#2e3890]/10 text-[#2e3890] flex items-center justify-center mx-auto">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <h1 className="font-display text-2xl font-extrabold text-slate-900">{quiz.title}</h1>
            <p className="text-sm text-slate-600 tabular-nums">
              {quiz.questions.length} questions · {formatCountdown(totalSeconds)} total timer ({secPerQuestion}s/question) · Pass {quiz.passPercent}%
            </p>
          </div>

          <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-2 text-sm text-slate-700">
            <div className="font-bold text-slate-900 text-xs uppercase tracking-wider">
              Fair Quiz Rules
            </div>
            <ul className="space-y-1.5 text-xs sm:text-sm list-disc pl-4 text-slate-600">
              <li>Quiz opens in locked mode — going back or navigating away is disabled until submitted.</li>
              <li>Do not minimize or switch tabs/apps (leaving twice auto-submits your quiz).</li>
              <li>Screenshots, printing, and copying questions are blocked.</li>
              <li>Auto-submits automatically when the timer ends or once you answer all questions.</li>
            </ul>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2">
            <Link
              to={`/courses/${quiz.courseId}/lessons/${quiz.videoId}`}
              className="inline-flex items-center justify-center gap-1.5 w-full sm:w-auto px-4 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft className="w-4 h-4" />
              Back to Lesson
            </Link>
            <button
              type="button"
              onClick={handleStartQuiz}
              className="w-full sm:w-auto px-6 py-3 rounded-xl bg-[#e71d2e] hover:bg-[#c81625] text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              Start Timed Quiz
            </button>
          </div>
        </div>
      </div>
    );
  }

  const allAnswered = quiz.questions.every((_, idx) => typeof choices[idx] === 'number');
  const answeredCount = quiz.questions.filter((_, idx) => typeof choices[idx] === 'number').length;
  const timePct = totalSeconds > 0 ? Math.max(0, Math.min(100, (remainingSeconds / totalSeconds) * 100)) : 0;
  const isCriticalTime = remainingSeconds <= 15;
  const isLowTime = !isCriticalTime && (remainingSeconds <= 60 || timePct <= 25);

  function handleSelectOption(qIndex: number, optIndex: number) {
    if (submittingRef.current || remainingSeconds <= 0) return;
    playTap();
    const nextChoices = { ...choicesRef.current, [qIndex]: optIndex };
    choicesRef.current = nextChoices;
    setChoices(nextChoices);

    if (sessionKey) {
      try {
        localStorage.setItem(
          sessionKey,
          JSON.stringify({
            startedAt: startedAtMs ?? Date.now(),
            choices: nextChoices,
          })
        );
      } catch {
        // ignore storage errors
      }
    }

    const nowAllAnswered = quiz!.questions.every(
      (_, idx) => typeof nextChoices[idx] === 'number'
    );
    if (nowAllAnswered) {
      if (autoSubmitTimerRef.current !== null) {
        window.clearTimeout(autoSubmitTimerRef.current);
      }
      autoSubmitTimerRef.current = window.setTimeout(() => {
        void performSubmit(choicesRef.current, false);
      }, 250);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!allAnswered && remainingSeconds > 0) return;
    await performSubmit(choicesRef.current, remainingSeconds <= 0);
  }

  const watermarkLabel = `${profile?.displayName || ''} · ${profile?.email || ''}`;

  return (
    <>
      <div className="hidden print:block max-w-xl mx-auto p-12 text-center font-bold text-slate-900">
        Printing or capturing quiz screens is disabled.
      </div>

      <div
        className={`exam-protected relative max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-5 ${
          shieldReason ? 'blur-xl opacity-0 pointer-events-none' : ''
        }`}
        onContextMenu={(e) => e.preventDefault()}
        onDragStart={(e) => e.preventDefault()}
      >
        <ExamWatermark label={watermarkLabel} />

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-slate-500">
          <span className="inline-flex items-center gap-1.5 text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-lg">
            <Lock className="w-3.5 h-3.5" />
            Protected Mode · Back Navigation Disabled
          </span>
          <span>
            Single attempt · {secPerQuestion}s/question · {quiz.pointsPerQuestion} pts each
          </span>
        </div>

        {navWarning && (
          <div
            role="alert"
            className="px-4 py-3 rounded-xl bg-rose-600 border border-rose-700 text-white text-xs sm:text-sm font-bold shadow-sm animate-pulse"
          >
            {navWarning}
          </div>
        )}

        {/* Sticky Countdown Timer Bar */}
        <div
          className={`sticky top-2 z-20 rounded-2xl border p-4 shadow-sm transition-colors ${
            isCriticalTime
              ? 'bg-rose-50 border-rose-300'
              : isLowTime
                ? 'bg-amber-50 border-amber-300'
                : 'bg-white border-slate-200'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <h1 className="font-display text-lg sm:text-xl font-extrabold text-slate-900">
                {quiz.title}
              </h1>
              <p className="text-xs text-slate-600">
                Answered <strong className="tabular-nums">{answeredCount}</strong> of{' '}
                <strong className="tabular-nums">{quiz.questions.length}</strong> · Auto-submits when time ends or all questions are answered
              </p>
            </div>

            <div
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border font-mono text-base sm:text-lg font-extrabold tabular-nums shrink-0 ${
                isCriticalTime
                  ? 'bg-rose-600 border-rose-700 text-white animate-pulse'
                  : isLowTime
                    ? 'bg-amber-100 border-amber-300 text-amber-900'
                    : 'bg-[#2e3890]/8 border-[#2e3890]/20 text-[#2e3890]'
              }`}
              aria-live="polite"
              aria-label={`Time remaining ${formatCountdown(remainingSeconds)}`}
            >
              <Clock className="w-4 h-4 sm:w-5 sm:h-5" />
              <span>{formatCountdown(remainingSeconds)}</span>
            </div>
          </div>

          <div className="mt-3 h-2 w-full rounded-full bg-slate-200/80 overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${
                isCriticalTime
                  ? 'bg-rose-600'
                  : isLowTime
                    ? 'bg-amber-500'
                    : 'bg-[#2e3890]'
              }`}
              style={{ width: `${timePct}%` }}
            />
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5 relative z-10">
          {quiz.questions.map((q, idx) => (
            <div key={idx} className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
              <h2 className="font-display text-base sm:text-lg font-bold text-slate-900">
                {idx + 1}. {q.q}
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {q.options.map((opt, oi) => {
                  const selected = choices[idx] === oi;
                  return (
                    <button
                      key={oi}
                      type="button"
                      disabled={submitting || remainingSeconds <= 0}
                      onClick={() => handleSelectOption(idx, oi)}
                      className={`text-left px-4 py-3 rounded-xl border text-sm transition-colors flex items-center gap-3 cursor-pointer disabled:opacity-70 ${
                        selected
                          ? 'border-[#2e3890] bg-[#2e3890]/8 text-[#2e3890] font-semibold'
                          : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      <span
                        className={`w-6 h-6 rounded-md font-mono text-xs font-bold flex items-center justify-center shrink-0 ${
                          selected
                            ? 'bg-[#2e3890] text-white'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {LETTERS[oi]}
                      </span>
                      <span>{opt}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}

          {submitError && (
            <div className="px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm font-medium">
              {submitError}
            </div>
          )}

          <div className="flex items-center justify-between gap-4 bg-white border border-slate-200 rounded-2xl p-5">
            <div className="text-sm text-slate-600 tabular-nums">
              Answered <strong>{answeredCount}</strong> of{' '}
              <strong>{quiz.questions.length}</strong> questions
            </div>
            <button
              type="submit"
              disabled={!allAnswered || submitting}
              className="px-6 py-3 rounded-xl text-sm font-semibold text-white bg-[#e71d2e] hover:bg-[#c81625] disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              {submitting ? 'Submitting...' : 'Submit Quiz'}
            </button>
          </div>
        </form>
      </div>

      <ExamShieldOverlay
        reason={shieldReason}
        violations={violations}
        maxViolations={2}
        onResume={() => void resumeExam()}
      />
    </>
  );
};
