import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Lock, PlayCircle, XCircle } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  submitVideoQuizAttempt,
  subscribeUserQuizAttempts,
  subscribeUserVideoProgress,
  subscribeVideoQuizzes,
} from '../lib/dbService';
import { launchCelebration, playCorrect, playFanfare, playTap, playWrong } from '../lib/sfx';
import type { AttemptAnswer, QuizAttempt, VideoProgress, VideoQuiz } from '../lib/types';

const LETTERS = 'ABCDEF';

export const TakeQuizPage: React.FC = () => {
  const { quizId = '' } = useParams();
  const { firebaseUser, profile } = useAuth();

  const [quizzes, setQuizzes] = useState<VideoQuiz[]>([]);
  const [progressMap, setProgressMap] = useState<Record<string, VideoProgress>>({});
  const [attemptMap, setAttemptMap] = useState<Record<string, QuizAttempt>>({});
  const [choices, setChoices] = useState<Record<number, number>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [justSubmitted, setJustSubmitted] = useState(false);

  useEffect(() => {
    if (!firebaseUser) return;
    const unsubs = [
      subscribeVideoQuizzes(setQuizzes, false),
      subscribeUserVideoProgress(firebaseUser.uid, setProgressMap),
      subscribeUserQuizAttempts(firebaseUser.uid, setAttemptMap),
    ];
    return () => unsubs.forEach((u) => u());
  }, [firebaseUser]);

  const quiz = quizzes.find((q) => q.id === quizId);
  const videoCompleted = quiz ? Boolean(progressMap[quiz.videoId]?.completed) : false;
  const existingAttempt = quiz ? attemptMap[quiz.id] : undefined;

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

  const allAnswered = quiz.questions.every((_, idx) => typeof choices[idx] === 'number');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!firebaseUser || !profile || !quiz || !allAnswered || submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const answers: AttemptAnswer[] = quiz.questions.map((q, idx) => {
        const choice = choices[idx];
        const ok = choice === q.answer;
        const pts = ok ? quiz.pointsPerQuestion : 0;
        return {
          qIndex: idx,
          choice,
          correctIndex: q.answer,
          ok,
          pts,
        };
      });
      const correctCount = answers.filter((a) => a.ok).length;
      const score = answers.reduce((sum, a) => sum + a.pts, 0);
      const maxScore = quiz.questions.length * quiz.pointsPerQuestion;
      const pct = maxScore > 0 ? Math.round((score / maxScore) * 100) : 0;
      const passed = pct >= quiz.passPercent;

      await submitVideoQuizAttempt({
        uid: firebaseUser.uid,
        displayName: profile.displayName,
        avatar: profile.avatar,
        quiz,
        answers,
        score,
        maxScore,
        correctCount,
        passed,
      });

      setJustSubmitted(true);
      if (passed) {
        playFanfare();
        launchCelebration();
      } else if (correctCount > 0) {
        playCorrect();
      } else {
        playWrong();
      }
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to submit quiz.');
    } finally {
      setSubmitting(false);
    }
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
                {existingAttempt.passed ? 'Assessment Passed' : 'Assessment Completed'}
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
                      <XCircle className="w-4 h-4" /> 0 pts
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

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex items-center justify-between gap-4">
        <Link
          to={`/courses/${quiz.courseId}/lessons/${quiz.videoId}`}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-[#2e3890]"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Lesson
        </Link>
        <span className="text-xs font-semibold text-slate-500">
          Single attempt · {quiz.pointsPerQuestion} pts per correct answer
        </span>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-1">
        <h1 className="font-display text-2xl font-extrabold text-slate-900">{quiz.title}</h1>
        <p className="text-sm text-slate-600">
          Answer all {quiz.questions.length} questions below and submit. Your points count immediately toward the Quarter &amp; Financial Year leaderboard.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-5">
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
                    onClick={() => {
                      playTap();
                      setChoices((prev) => ({ ...prev, [idx]: oi }));
                    }}
                    className={`text-left px-4 py-3 rounded-xl border text-sm transition-colors flex items-center gap-3 cursor-pointer ${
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
            Answered <strong>{Object.keys(choices).length}</strong> of{' '}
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
  );
};
