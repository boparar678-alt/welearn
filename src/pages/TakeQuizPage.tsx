import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Lock,
  PlayCircle,
  ShieldCheck,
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
  playCorrect,
  playFanfare,
  playTap,
  playWrong,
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
  const [startedAtMs, setStartedAtMs] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const choicesRef = useRef<Record<number, number>>({});
  const submittingRef = useRef(false);
  const autoSubmitTimerRef = useRef<number | null>(null);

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
  const sessionKey = user && quiz ? `welearn_vq_session_${user.uid}_${quiz.id}` : '';
  const violationKey = user && quiz ? `welearn_vq_viol_${user.uid}_${quiz.id}` : '';
  const isEligible = Boolean(
    user && quiz && videoCompleted && !existingAttempt && quiz.questions.length > 0
  );
  const isActiveAttempt = Boolean(isEligible && startedAtMs !== null);

  const secPerQuestion =
    quiz?.secondsPerQuestion && quiz.secondsPerQuestion > 0 ? quiz.secondsPerQuestion : 30;
  const totalSeconds = quiz ? Math.max(10, quiz.questions.length * secPerQuestion) : 0;

  // Clear saved draft and exit fullscreen once an attempt exists
  useEffect(() => {
    if (existingAttempt) {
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
  }, [existingAttempt, sessionKey, violationKey]);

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

        setJustSubmitted(true);
        if (attempt.passed) {
          playFanfare();
          launchCelebration();
        } else if (attempt.correctCount > 0) {
          playCorrect();
        } else {
          playWrong();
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

  if (!videoCompleted && !existingAttempt) {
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

  if (existingAttempt) {
    const pct =
      existingAttempt.maxScore > 0
        ? Math.round((existingAttempt.score / existingAttempt.maxScore) * 100)
        : 0;

    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="flex items-center justify-between gap-4">
          <Link
            to="/quiz"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-[#2e3890]"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Quiz Tab
          </Link>
          <Link
            to="/leaderboard"
            className="text-sm font-semibold text-[#2e3890] hover:underline"
          >
            View Master Leaderboard
          </Link>
        </div>

        <div
          className={`bg-white border rounded-2xl p-6 sm:p-8 space-y-4 ${
            existingAttempt.passed ? 'border-emerald-200' : 'border-amber-200'
          } ${justSubmitted ? 'animate-winner-pop' : ''}`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div
                className={`text-xs font-bold uppercase tracking-wider ${
                  existingAttempt.passed ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {existingAttempt.passed
                  ? 'Assessment Passed'
                  : existingAttempt.timedOut
                    ? 'Auto-Submitted'
                    : 'Assessment Completed'}
              </div>
              <h1 className="font-display text-2xl font-extrabold text-slate-900">
                {quiz.title}
              </h1>
              <p className="text-sm text-slate-600">
                {existingAttempt.correctCount} of {existingAttempt.totalQuestions} questions correct ({pct}%) · Pass threshold {quiz.passPercent}%
              </p>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl px-5 py-3 text-center shrink-0">
              <div className="text-xs font-medium text-slate-500">Points Added</div>
              <div className="font-display text-2xl font-extrabold text-[#2e3890] tabular-nums">
                +{existingAttempt.score}
              </div>
            </div>
          </div>
        </div>

        <div className="space-y-4">
          {quiz.questions.map((q, idx) => {
            const ans = existingAttempt.answers.find((a) => a.qIndex === idx);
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
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 shrink-0">
                      <CheckCircle2 className="w-4 h-4" /> +{ans.pts} pts
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-rose-700 shrink-0">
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
