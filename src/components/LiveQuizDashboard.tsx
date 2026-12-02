import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  History,
  Play,
  Radio,
  Trash2,
  Trophy,
  Upload,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { apiFetch } from '../lib/apiClient';
import {
  createOrUpdateLiveQuiz,
  deleteLiveQuiz,
  subscribeLiveQuizRuns,
  subscribeLiveQuizzes,
  updateLiveQuizSession,
} from '../lib/dbService';
import {
  parseFile,
  parseText,
  rowsToQuestions,
  type ParsedQuizQuestion,
} from '../lib/parseQuestions';
import type { LiveQuiz, LiveQuizRun, QuizQuestion } from '../lib/types';
import { BLANK_QUESTION, QuestionEditorList } from './QuestionEditorList';

const LETTERS = 'ABCDEF';

export const LiveQuizDashboard: React.FC<{
  showHeading?: boolean;
}> = ({ showHeading = true }) => {
  const { user, isAdmin } = useAuth();
  const navigate = useNavigate();
  const builderRef = useRef<HTMLFormElement | null>(null);

  const [liveQuizzes, setLiveQuizzes] = useState<LiveQuiz[]>([]);
  const [liveRuns, setLiveRuns] = useState<LiveQuizRun[]>([]);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Join by code state
  const [joinCode, setJoinCode] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);

  // Builder state
  const [editingLiveId, setEditingLiveId] = useState<string | undefined>(undefined);
  const [liveTitle, setLiveTitle] = useState('');
  const [liveDefaultTime, setLiveDefaultTime] = useState(20);
  const [liveRevealTime, setLiveRevealTime] = useState(6);
  const [liveSpeedBonus, setLiveSpeedBonus] = useState(true);
  const [liveShuffle, setLiveShuffle] = useState(false);
  const [liveLeaderboard, setLiveLeaderboard] = useState(true);
  const [liveOpenOnTab, setLiveOpenOnTab] = useState(true);
  const [liveQuestions, setLiveQuestions] = useState<QuizQuestion[]>([BLANK_QUESTION()]);

  // Bulk import + answer key override + preview state
  const [livePasteText, setLivePasteText] = useState('');
  const [answerKeyOverride, setAnswerKeyOverride] = useState('');
  const [lastRawRows, setLastRawRows] = useState<unknown[][] | null>(null);
  const [lastRawText, setLastRawText] = useState<string | null>(null);
  const [previewRows, setPreviewRows] = useState<ParsedQuizQuestion[]>([]);
  const [previewErrors, setPreviewErrors] = useState<string[]>([]);
  const [showPreview, setShowPreview] = useState(false);

  const [liveSaving, setLiveSaving] = useState(false);
  const [launchingId, setLaunchingId] = useState<string | null>(null);
  const [confirmDeleteLiveId, setConfirmDeleteLiveId] = useState<string | null>(null);
  const [expandedRunId, setExpandedRunId] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    const unsubs = [
      subscribeLiveQuizzes(setLiveQuizzes, false),
      subscribeLiveQuizRuns(setLiveRuns),
    ];
    return () => unsubs.forEach((u) => u());
  }, [user]);

  const openSessions = useMemo(
    () =>
      liveQuizzes.filter(
        (lq) =>
          Boolean(lq.activeCode) &&
          (lq.status === 'lobby' || lq.status === 'running') &&
          (lq.openOnQuizTab || isAdmin || lq.createdBy === user?.uid)
      ),
    [liveQuizzes, isAdmin, user?.uid]
  );

  const mySavedQuizzes = useMemo(
    () =>
      liveQuizzes.filter((lq) => isAdmin || lq.createdBy === user?.uid),
    [liveQuizzes, isAdmin, user?.uid]
  );

  function notify(msg: string) {
    setErrorBanner(null);
    setStatusBanner(msg);
  }

  function fail(err: unknown) {
    setStatusBanner(null);
    setErrorBanner(err instanceof Error ? err.message : String(err));
  }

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

  function applyParsedResult(
    questions: ParsedQuizQuestion[],
    errors: string[],
    sourceLabel: string
  ) {
    setPreviewRows(questions);
    setPreviewErrors(errors);
    setShowPreview(true);

    if (questions.length === 0) {
      fail('No valid questions detected in the imported data.');
      return;
    }

    const validOrMapped = questions.map((q) => ({
      q: q.q,
      options: q.options.length >= 2 ? q.options : ['', ''],
      answer: q.answer >= 0 && q.answer < q.options.length ? q.answer : 0,
      time: q.time || null,
      image: q.image || '',
      explanation: q.explanation || '',
    }));

    setLiveQuestions(validOrMapped);
    if (errors.length > 0) {
      fail(
        `Imported ${questions.length} rows from ${sourceLabel}, but ${errors.length} issue(s) need attention in the preview below.`
      );
    } else {
      notify(`Imported and verified ${questions.length} questions from ${sourceLabel}.`);
    }
  }

  async function handleLiveFileImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const res = await parseFile(file, answerKeyOverride);
      setLastRawRows(res.rawRows || null);
      setLastRawText(res.rawText || null);
      applyParsedResult(res.questions, res.errors, file.name);
    } catch (err) {
      fail(err);
    } finally {
      e.target.value = '';
    }
  }

  function handleLivePasteImport() {
    if (!livePasteText.trim()) {
      fail('Paste CSV or Excel/Sheets rows first.');
      return;
    }
    const res = parseText(livePasteText, answerKeyOverride);
    setLastRawRows(null);
    setLastRawText(livePasteText);
    applyParsedResult(res.questions, res.errors, 'pasted text');
  }

  function handleReapplyAnswerKey() {
    if (lastRawRows) {
      const res = rowsToQuestions(lastRawRows, answerKeyOverride);
      applyParsedResult(res.questions, res.errors, 'uploaded spreadsheet');
      return;
    }
    if (lastRawText) {
      const res = parseText(lastRawText, answerKeyOverride);
      applyParsedResult(res.questions, res.errors, 'pasted text');
      return;
    }
    if (!answerKeyOverride.trim()) {
      fail('Enter an answer key like "1-B, 2-A, 3-D" first.');
      return;
    }
    // Apply directly to current liveQuestions
    const rawRows = liveQuestions.map((q) => [
      q.q,
      q.options[0] || '',
      q.options[1] || '',
      q.options[2] || '',
      q.options[3] || '',
      LETTERS[q.answer] || 'A',
      q.time || '',
      q.image || '',
      q.explanation || '',
    ]);
    const res = rowsToQuestions(rawRows, answerKeyOverride);
    applyParsedResult(res.questions, res.errors, 'answer key override');
  }

  function validateQuestions(list: QuizQuestion[]): QuizQuestion[] {
    const cleaned = list
      .map((item) => ({
        ...item,
        q: item.q.trim(),
        options: item.options.map((o) => o.trim()).filter(Boolean),
      }))
      .filter((item) => item.q.length > 0);
    if (cleaned.length === 0) throw new Error('Add at least one complete question.');
    for (let i = 0; i < cleaned.length; i++) {
      if (cleaned[i].options.length < 2) {
        throw new Error(`Question ${i + 1} needs at least 2 options.`);
      }
      if (cleaned[i].answer < 0 || cleaned[i].answer >= cleaned[i].options.length) {
        throw new Error(`Question ${i + 1} has an invalid correct answer index.`);
      }
    }
    return cleaned;
  }

  async function saveCurrentLiveQuiz(): Promise<LiveQuiz> {
    if (!user) throw new Error('Please sign in first.');
    if (previewErrors.length > 0) {
      throw new Error('Fix the row errors highlighted in the Question Preview before saving.');
    }
    const qs = validateQuestions(liveQuestions);
    if (!liveTitle.trim()) throw new Error('Enter a live quiz title.');
    const savedId = await createOrUpdateLiveQuiz(user.uid, {
      id: editingLiveId,
      title: liveTitle,
      defaultTime: liveDefaultTime,
      revealTime: liveRevealTime,
      speedBonus: liveSpeedBonus,
      shuffleQuestions: liveShuffle,
      countsTowardLeaderboard: liveLeaderboard,
      openOnQuizTab: liveOpenOnTab,
      questions: qs,
    });
    return {
      id: savedId,
      title: liveTitle.trim(),
      defaultTime: liveDefaultTime,
      revealTime: liveRevealTime,
      speedBonus: liveSpeedBonus,
      shuffleQuestions: liveShuffle,
      countsTowardLeaderboard: liveLeaderboard,
      openOnQuizTab: liveOpenOnTab,
      activeCode: '',
      activeServerId: '',
      status: 'draft',
      questions: qs,
      createdBy: user.uid,
    };
  }

  function resetForm() {
    setEditingLiveId(undefined);
    setLiveTitle('');
    setLiveDefaultTime(20);
    setLiveRevealTime(6);
    setLiveSpeedBonus(true);
    setLiveShuffle(false);
    setLiveLeaderboard(true);
    setLiveOpenOnTab(true);
    setLiveQuestions([BLANK_QUESTION()]);
    setLivePasteText('');
    setAnswerKeyOverride('');
    setLastRawRows(null);
    setLastRawText(null);
    setPreviewRows([]);
    setPreviewErrors([]);
    setShowPreview(false);
  }

  async function handleSaveLiveQuiz(e: React.FormEvent) {
    e.preventDefault();
    setLiveSaving(true);
    try {
      await saveCurrentLiveQuiz();
      resetForm();
      notify('Live quiz saved.');
    } catch (err) {
      fail(err);
    } finally {
      setLiveSaving(false);
    }
  }

  async function handleSaveAndLaunch(e: React.FormEvent) {
    e.preventDefault();
    setLiveSaving(true);
    try {
      const lq = await saveCurrentLiveQuiz();
      await handleLaunchLiveQuiz(lq);
    } catch (err) {
      fail(err);
    } finally {
      setLiveSaving(false);
    }
  }

  async function handleLaunchLiveQuiz(lq: LiveQuiz) {
    setLaunchingId(lq.id);
    try {
      const data = await apiFetch<{ id?: string; code?: string; hostKey?: string }>(
        '/api/quizzes',
        {
          method: 'POST',
          body: JSON.stringify({
            liveQuizId: lq.id,
            title: lq.title,
            defaultTime: lq.defaultTime,
            revealTime: lq.revealTime,
            speedBonus: lq.speedBonus,
            shuffleQuestions: lq.shuffleQuestions,
            countsTowardLeaderboard: lq.countsTowardLeaderboard,
            questions: lq.questions,
          }),
        }
      );
      if (!data.id || !data.code || !data.hostKey) {
        throw new Error('Could not create live quiz session.');
      }
      await updateLiveQuizSession(lq.id, {
        activeCode: data.code,
        activeServerId: data.id,
        status: 'lobby',
      });
      sessionStorage.setItem(`welearn_host_key_${data.id}`, data.hostKey);
      navigate(`/host/${data.id}#key=${encodeURIComponent(data.hostKey)}`);
    } catch (err) {
      fail(err);
    } finally {
      setLaunchingId(null);
    }
  }

  return (
    <div className="space-y-8">
      {showHeading && (
        <div className="space-y-1">
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
            Live Quizzes Dashboard
          </h1>
          <p className="text-slate-600 text-sm sm:text-base">
            Join an active live quiz, upload CSV/Excel questions with an answer key, or host a live team session.
          </p>
        </div>
      )}

      {statusBanner && (
        <div className="px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-medium">
          {statusBanner}
        </div>
      )}
      {errorBanner && (
        <div className="px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm font-medium">
          {errorBanner}
        </div>
      )}

      {/* Join & Open Live Sessions */}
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
              Enter the 6-character code shared by your host or select an open session below.
            </p>
          </div>

          <form onSubmit={handleJoinCode} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
            <input
              type="text"
              value={joinCode}
              onChange={(e) =>
                setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8))
              }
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

        {openSessions.length > 0 && (
          <div className="border-t border-slate-100 pt-4 space-y-3">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Open Live Sessions ({openSessions.length})
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {openSessions.map((lq) => {
                const storedKey =
                  lq.activeServerId &&
                  typeof window !== 'undefined' &&
                  sessionStorage.getItem(`welearn_host_key_${lq.activeServerId}`);
                return (
                  <div
                    key={lq.id}
                    className="border border-slate-200 rounded-xl p-4 flex items-center justify-between gap-3 bg-slate-50/70"
                  >
                    <div className="min-w-0">
                      <div className="font-display font-bold text-slate-900 truncate">{lq.title}</div>
                      <div className="text-xs text-slate-600 mt-0.5">
                        Code: <span className="font-mono font-bold text-[#2e3890]">{lq.activeCode}</span> ·{' '}
                        {lq.questions.length} Qs ·{' '}
                        <span className={lq.status === 'lobby' ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                          {lq.status === 'lobby' ? 'Lobby Open' : 'In Progress'}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {(isAdmin || lq.createdBy === user?.uid || storedKey) && lq.activeServerId && (
                        <Link
                          to={
                            storedKey
                              ? `/host/${lq.activeServerId}#key=${encodeURIComponent(storedKey)}`
                              : `/host/${lq.activeServerId}`
                          }
                          className="px-3 py-2 rounded-lg border border-[#2e3890]/30 bg-white hover:bg-slate-100 text-[#2e3890] text-xs font-semibold transition-colors"
                        >
                          Host Console
                        </Link>
                      )}
                      <Link
                        to={`/join/${lq.activeCode}`}
                        className="px-3.5 py-2 rounded-lg bg-[#e71d2e] hover:bg-[#c81625] text-white text-xs font-semibold transition-colors"
                      >
                        Join Now
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Saved Live Quizzes */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-lg font-bold text-slate-900">
            {isAdmin ? 'Saved Live Quizzes' : 'My Saved Live Quizzes'} ({mySavedQuizzes.length})
          </h2>
        </div>

        {mySavedQuizzes.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-6 text-sm text-slate-500">
            No saved live quizzes yet. Create one below or bulk import questions from CSV/Excel.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {mySavedQuizzes.map((lq) => {
              const canManage = isAdmin || lq.createdBy === user?.uid;
              return (
                <div
                  key={lq.id}
                  className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-1.5">
                    <div className="font-display text-lg font-bold text-slate-900">{lq.title}</div>
                    <div className="text-xs text-slate-600 flex flex-wrap gap-x-2 gap-y-1">
                      <span>{lq.questions.length} Qs</span>
                      <span>· {lq.defaultTime}s/Q</span>
                      <span>· {lq.speedBonus ? 'Speed Bonus' : 'Flat 1000 pts'}</span>
                      <span>· {lq.countsTowardLeaderboard ? 'Leaderboard' : 'Practice'}</span>
                      {lq.activeCode && <span>· Last code: {lq.activeCode}</span>}
                    </div>
                  </div>

                  {canManage && (
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                      <button
                        type="button"
                        disabled={launchingId === lq.id}
                        onClick={() => void handleLaunchLiveQuiz(lq)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#e71d2e] hover:bg-[#c81625] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        {launchingId === lq.id ? 'Launching...' : 'Launch Live Host'}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setEditingLiveId(lq.id);
                          setLiveTitle(lq.title);
                          setLiveDefaultTime(lq.defaultTime);
                          setLiveRevealTime(lq.revealTime);
                          setLiveSpeedBonus(lq.speedBonus);
                          setLiveShuffle(lq.shuffleQuestions);
                          setLiveLeaderboard(lq.countsTowardLeaderboard);
                          setLiveOpenOnTab(lq.openOnQuizTab);
                          setLiveQuestions(lq.questions.length ? lq.questions : [BLANK_QUESTION()]);
                          setPreviewRows([]);
                          setPreviewErrors([]);
                          setShowPreview(false);
                          builderRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        }}
                        className="px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                      >
                        Edit
                      </button>

                      {confirmDeleteLiveId === lq.id ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              void deleteLiveQuiz(lq.id);
                              setConfirmDeleteLiveId(null);
                              notify('Live quiz deleted.');
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold cursor-pointer"
                          >
                            Confirm Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteLiveId(null)}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteLiveId(lq.id)}
                          className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer ml-auto"
                          aria-label="Delete live quiz"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Create / Edit Live Quiz Form */}
      <form
        ref={builderRef}
        onSubmit={handleSaveLiveQuiz}
        className="bg-white border border-slate-200 rounded-2xl p-6 space-y-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-lg font-bold text-slate-900">
            {editingLiveId ? 'Edit Live Quiz' : 'Create New Live Quiz'}
          </h2>
          <a
            href="/sample-questions.csv"
            download
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2e3890] hover:underline"
          >
            <Download className="w-3.5 h-3.5" /> Download CSV Template
          </a>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <label className="block space-y-1 sm:col-span-1">
            <span className="text-xs font-semibold text-slate-700">Quiz Title</span>
            <input
              type="text"
              required
              value={liveTitle}
              onChange={(e) => setLiveTitle(e.target.value)}
              placeholder="e.g. Q3 Lab Quality Sprint"
              className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-slate-700">Seconds / Question</span>
            <input
              type="number"
              min={5}
              max={600}
              value={liveDefaultTime}
              onChange={(e) => setLiveDefaultTime(Number(e.target.value) || 20)}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-slate-700">Reveal Seconds</span>
            <input
              type="number"
              min={3}
              max={120}
              value={liveRevealTime}
              onChange={(e) => setLiveRevealTime(Number(e.target.value) || 6)}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-sm">
          <label className="flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={liveSpeedBonus}
              onChange={(e) => setLiveSpeedBonus(e.target.checked)}
            />
            Speed Bonus Points (500–1000)
          </label>
          <label className="flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={liveShuffle}
              onChange={(e) => setLiveShuffle(e.target.checked)}
            />
            Shuffle Questions
          </label>
          <label className="flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={liveLeaderboard}
              onChange={(e) => setLiveLeaderboard(e.target.checked)}
            />
            Counts Toward Leaderboard
          </label>
          <label className="flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={liveOpenOnTab}
              onChange={(e) => setLiveOpenOnTab(e.target.checked)}
            />
            List Open Session in Portal
          </label>
        </div>

        {/* Bulk Import + Separate Answer Key Override + Preview */}
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                <Upload className="w-3.5 h-3.5 text-[#2e3890]" />
                Bulk Upload (CSV / Excel .xlsx) or Paste from Excel / Google Sheets
              </span>
              <p className="text-xs text-slate-500 mt-0.5">
                Columns: Question, Option A..F, Answer, Time (opt), Image URL (opt), Explanation (opt)
              </p>
            </div>
            <input
              type="file"
              accept=".csv,.tsv,.txt,.xlsx,.xls"
              onChange={(e) => void handleLiveFileImport(e)}
              className="text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-slate-300 file:bg-white file:text-xs file:font-semibold file:text-slate-700 hover:file:bg-slate-100 cursor-pointer"
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            <div className="lg:col-span-2 space-y-2">
              <textarea
                rows={3}
                value={livePasteText}
                onChange={(e) => setLivePasteText(e.target.value)}
                placeholder="Paste CSV or tab-separated rows copied from Excel / Google Sheets..."
                className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono"
              />
              <button
                type="button"
                onClick={handleLivePasteImport}
                className="px-3.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-800 cursor-pointer"
              >
                Parse &amp; Preview Pasted Text
              </button>
            </div>

            <div className="space-y-2">
              <textarea
                rows={3}
                value={answerKeyOverride}
                onChange={(e) => setAnswerKeyOverride(e.target.value)}
                placeholder={'Optional separate answer key:\n1-B, 2-A, 3-D (or one letter per line)'}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono"
              />
              <button
                type="button"
                onClick={handleReapplyAnswerKey}
                className="px-3.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-800 cursor-pointer"
              >
                Apply Answer Key Override
              </button>
            </div>
          </div>

          {/* Question Preview & Row Error Table */}
          {showPreview && previewRows.length > 0 && (
            <div className="border-t border-slate-200 pt-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold">
                  {previewErrors.length === 0 ? (
                    <span className="inline-flex items-center gap-1 text-emerald-700">
                      <CheckCircle2 className="w-4 h-4" />
                      Preview Ready: {previewRows.length} valid questions
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-rose-700">
                      <AlertTriangle className="w-4 h-4" />
                      {previewErrors.length} error(s) found — fix before saving
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setShowPreview(false)}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  Hide Preview
                </button>
              </div>

              <div className="overflow-x-auto border border-slate-200 rounded-xl bg-white max-h-72 overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 bg-slate-100 border-b border-slate-200 text-slate-600 uppercase font-bold">
                    <tr>
                      <th className="py-2 px-3">#</th>
                      <th className="py-2 px-3">Question</th>
                      <th className="py-2 px-3">Options (Correct Highlighted)</th>
                      <th className="py-2 px-3">Meta</th>
                      <th className="py-2 px-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {previewRows.map((row, idx) => (
                      <tr key={idx} className={row._errors.length > 0 ? 'bg-rose-50/60' : ''}>
                        <td className="py-2 px-3 font-mono font-bold text-slate-500">{idx + 1}</td>
                        <td className="py-2 px-3 font-medium text-slate-900 min-w-[200px]">
                          {row.q || <span className="text-rose-600 italic">Empty question</span>}
                        </td>
                        <td className="py-2 px-3">
                          <div className="flex flex-wrap gap-1.5">
                            {row.options.map((opt, oi) => (
                              <span
                                key={oi}
                                className={`px-2 py-0.5 rounded border ${
                                  row.answer === oi
                                    ? 'bg-emerald-100 border-emerald-300 text-emerald-900 font-bold'
                                    : 'bg-slate-50 border-slate-200 text-slate-700'
                                }`}
                              >
                                {LETTERS[oi]}. {opt}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="py-2 px-3 text-slate-500 whitespace-nowrap">
                          {row.time ? `${row.time}s` : `${liveDefaultTime}s`}
                          {row.image ? ' · Img' : ''}
                          {row.explanation ? ' · Note' : ''}
                        </td>
                        <td className="py-2 px-3">
                          {row._errors.length === 0 ? (
                            <span className="text-emerald-700 font-semibold">OK</span>
                          ) : (
                            <span className="text-rose-700 font-semibold">
                              {row._errors.join('; ')}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        <QuestionEditorList questions={liveQuestions} onChange={setLiveQuestions} showLiveFields />

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={liveSaving || previewErrors.length > 0}
            className="px-5 py-2.5 rounded-xl bg-[#2e3890] hover:bg-[#232b73] text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
          >
            {liveSaving ? 'Saving...' : editingLiveId ? 'Update Live Quiz' : 'Save Live Quiz'}
          </button>

          <button
            type="button"
            disabled={liveSaving || previewErrors.length > 0}
            onClick={(e) => void handleSaveAndLaunch(e)}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#e71d2e] hover:bg-[#c81625] text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
          >
            <Play className="w-4 h-4" /> Save &amp; Launch Live Quiz
          </button>

          {editingLiveId && (
            <button
              type="button"
              onClick={resetForm}
              className="px-4 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700 cursor-pointer"
            >
              Cancel Edit
            </button>
          )}
        </div>
      </form>

      {/* Past Live Quiz Runs / Results History */}
      {liveRuns.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-display text-lg font-bold text-slate-900 flex items-center gap-2">
            <History className="w-5 h-5 text-[#2e3890]" />
            Recent Live Quiz Runs ({liveRuns.length})
          </h2>
          <div className="space-y-3">
            {liveRuns.slice(0, 12).map((run) => {
              const isOpen = expandedRunId === run.id;
              return (
                <div
                  key={run.id}
                  className="bg-white border border-slate-200 rounded-2xl overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => setExpandedRunId(isOpen ? null : run.id)}
                    className="w-full px-5 py-4 flex flex-wrap items-center justify-between gap-3 text-left hover:bg-slate-50 cursor-pointer"
                  >
                    <div className="space-y-0.5">
                      <div className="font-display font-bold text-slate-900">{run.title}</div>
                      <div className="text-xs text-slate-500">
                        Code <span className="font-mono font-bold text-[#2e3890]">{run.code}</span> ·{' '}
                        {run.playerCount} players · {run.quarterKey} ·{' '}
                        {run.endedAt ? new Date(Number(run.endedAt)).toLocaleString('en-IN') : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-3 text-xs font-semibold text-slate-600">
                      {run.standings[0] && (
                        <span className="inline-flex items-center gap-1 text-amber-700">
                          <Trophy className="w-3.5 h-3.5" />
                          {run.standings[0].avatar} {run.standings[0].name} ({run.standings[0].score.toLocaleString()} pts)
                        </span>
                      )}
                      {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </div>
                  </button>

                  {isOpen && run.standings.length > 0 && (
                    <div className="border-t border-slate-100 px-5 py-3 overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 text-slate-500 uppercase font-bold">
                            <th className="py-2 pr-3">Rank</th>
                            <th className="py-2 pr-3">Player</th>
                            <th className="py-2 pr-3 text-right">Correct</th>
                            <th className="py-2 text-right">Score</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {run.standings.map((s, idx) => (
                            <tr key={`${run.id}_${idx}`}>
                              <td className="py-2 pr-3 font-bold tabular-nums">#{s.rank}</td>
                              <td className="py-2 pr-3 font-semibold text-slate-800">
                                {s.avatar} {s.name}
                              </td>
                              <td className="py-2 pr-3 text-right tabular-nums text-slate-600">
                                {s.correct}/{s.answered}
                              </td>
                              <td className="py-2 text-right font-mono font-bold text-[#2e3890] tabular-nums">
                                {s.score.toLocaleString()}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
};
