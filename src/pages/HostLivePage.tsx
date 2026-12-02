import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Eye,
  Play,
  QrCode,
  RotateCcw,
  Search,
  Settings,
  SkipForward,
  Square,
  Trash2,
  UserX,
  Volume2,
  VolumeX,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { recordLiveQuizRunByHost, updateLiveQuizSession } from '../lib/dbService';
import {
  copyText,
  formatWhatsAppLeaderboard,
  isSfxMuted,
  launchCelebration,
  playFanfare,
  playLeaderboardChange,
  setSfxMuted,
  unlockAudio,
} from '../lib/sfx';
import { createSocket } from '../lib/socket';
import type { LiveStanding, QuizQuestion } from '../lib/types';

interface HostAttemptRow {
  pid: string;
  name: string;
  avatar: string;
  c: number;
  ok: boolean;
  ms: number;
  pts: number;
}

interface HostNotAttemptedRow {
  pid: string;
  name: string;
  avatar: string;
  online: boolean;
}

interface HostLeaderboardRow {
  pid: string;
  uid: string;
  rank: number;
  name: string;
  avatar: string;
  score: number;
  correct: number;
  answered: number;
  totalMs?: number;
  online: boolean;
}

interface HostSettings {
  defaultTime: number;
  revealTime: number;
  speedBonus: boolean;
  shuffleQuestions: boolean;
  countsTowardLeaderboard: boolean;
}

interface HostState {
  id: string;
  liveQuizId: string;
  runId: string;
  countsTowardLeaderboard: boolean;
  status: 'lobby' | 'running' | 'ended';
  title: string;
  code: string;
  total: number;
  qIndex: number;
  phase: 'countdown' | 'question' | 'reveal' | null;
  endsAt: number;
  now: number;
  players: number;
  online: number;
  settings?: HostSettings;
  questions: QuizQuestion[];
  question?: { text: string; options: string[]; image?: string; time: number };
  answer?: number;
  explanation?: string;
  dist?: number[];
  attempted?: number;
  correctCount?: number;
  perQuestion?: Array<{ attempted: number; correct: number }>;
  leaderboard: HostLeaderboardRow[];
  current?: {
    qIndex: number;
    attempts: HostAttemptRow[];
    notAttempted: HostNotAttemptedRow[];
  };
}

interface PastQuestionInspection {
  qIndex: number;
  attempts: HostAttemptRow[];
  notAttempted: HostNotAttemptedRow[];
  question: QuizQuestion;
}

const LETTERS = 'ABCDEF';

export const HostLivePage: React.FC = () => {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { user, isHost, getIdToken } = useAuth();

  const initialHostKey = useMemo(() => {
    const hash = typeof window !== 'undefined' ? window.location.hash : '';
    const match = /key=([^&]+)/.exec(hash);
    if (match && match[1]) {
      sessionStorage.setItem(`welearn_host_key_${id}`, match[1]);
      return match[1];
    }
    return sessionStorage.getItem(`welearn_host_key_${id}`) || '';
  }, [id]);

  const [hostKey, setHostKey] = useState(initialHostKey);
  const [state, setState] = useState<HostState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [muted, setMuted] = useState(isSfxMuted());
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedWa, setCopiedWa] = useState(false);

  const [inspectorTab, setInspectorTab] = useState<'attempts' | 'questions'>('attempts');
  const [attemptFilter, setAttemptFilter] = useState<'all' | 'correct' | 'wrong' | 'pending'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(0);

  const [showQrModal, setShowQrModal] = useState(false);
  const [showLobbyQuestions, setShowLobbyQuestions] = useState(false);
  const [showLobbySettings, setShowLobbySettings] = useState(false);
  const [confirmDeleteSession, setConfirmDeleteSession] = useState(false);

  // Lobby settings editor state
  const [editTitle, setEditTitle] = useState('');
  const [editDefaultTime, setEditDefaultTime] = useState(20);
  const [editRevealTime, setEditRevealTime] = useState(6);
  const [editSpeedBonus, setEditSpeedBonus] = useState(true);
  const [editShuffle, setEditShuffle] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);

  // Past question inspection state
  const [inspectedQ, setInspectedQ] = useState<PastQuestionInspection | null>(null);

  const socketRef = useRef<ReturnType<typeof createSocket> | null>(null);
  const skewRef = useRef(0);
  const persistedRunRef = useRef<string>('');
  const celebratedRef = useRef<string>('');
  const revealChimedQRef = useRef<number>(-1);

  useEffect(() => {
    setHostKey(initialHostKey);
  }, [initialHostKey]);

  useEffect(() => {
    if (!id) {
      setError('Missing live session ID.');
      return;
    }

    let cancelled = false;
    const s = createSocket();
    socketRef.current = s;

    const joinAsHost = async () => {
      const idToken = await getIdToken().catch(() => null);
      if (cancelled) return;
      s.emit(
        'host:join',
        { id, key: initialHostKey, idToken },
        (res: { ok?: boolean; error?: string; hostKey?: string; state?: HostState }) => {
          if (cancelled) return;
          if (res?.error) {
            setError(res.error);
            return;
          }
          if (res?.hostKey) {
            setHostKey(res.hostKey);
            sessionStorage.setItem(`welearn_host_key_${id}`, res.hostKey);
          }
          if (res?.state) {
            skewRef.current = res.state.now - Date.now();
            setState(res.state);
            setError(null);
          }
        }
      );
    };

    s.on('connect', () => {
      void joinAsHost();
    });
    s.on('host:state', (next: HostState) => {
      skewRef.current = next.now - Date.now();
      setState(next);
    });

    if (s.connected) void joinAsHost();

    return () => {
      cancelled = true;
      s.disconnect();
      socketRef.current = null;
    };
  }, [id, initialHostKey]);

  useEffect(() => {
    if (state?.settings) {
      setEditTitle(state.title);
      setEditDefaultTime(state.settings.defaultTime);
      setEditRevealTime(state.settings.revealTime);
      setEditSpeedBonus(state.settings.speedBonus);
      setEditShuffle(state.settings.shuffleQuestions);
    }
  }, [state?.id, state?.status]);

  useEffect(() => {
    if (!state || !state.endsAt) {
      setSecondsLeft(0);
      return;
    }
    const tick = () => {
      const serverNow = Date.now() + skewRef.current;
      setSecondsLeft(Math.max(0, Math.ceil((state.endsAt - serverNow) / 1000)));
    };
    tick();
    const tid = window.setInterval(tick, 250);
    return () => window.clearInterval(tid);
  }, [state?.endsAt, state?.phase, state?.qIndex]);

  useEffect(() => {
    if (!state) return;
    if (state.status === 'running' && state.phase === 'reveal' && revealChimedQRef.current !== state.qIndex) {
      revealChimedQRef.current = state.qIndex;
      playLeaderboardChange();
    }
    if (state.status === 'lobby') {
      revealChimedQRef.current = -1;
    }
    if (state.liveQuizId && state.status === 'running') {
      void updateLiveQuizSession(state.liveQuizId, {
        activeCode: state.code,
        activeServerId: state.id,
        status: 'running',
      }).catch(() => {});
    }

    if (state.status === 'ended' && state.runId) {
      if (celebratedRef.current !== state.runId) {
        celebratedRef.current = state.runId;
        playFanfare();
        launchCelebration();
      }
      if (user && persistedRunRef.current !== state.runId) {
        persistedRunRef.current = state.runId;
        const standings: LiveStanding[] = state.leaderboard.map((row) => ({
          rank: row.rank,
          uid: row.uid || '',
          name: row.name,
          avatar: row.avatar,
          score: row.score,
          correct: row.correct,
          answered: row.answered,
        }));
        void recordLiveQuizRunByHost({
          runId: state.runId,
          liveQuizId: state.liveQuizId,
          code: state.code,
          title: state.title,
          countsTowardLeaderboard: state.countsTowardLeaderboard,
          hostUid: user.uid,
          totalQuestions: state.total,
          standings,
        }).catch(() => {});
      }
    }
  }, [state, user]);

  function inspectQuestionAttempts(qIndex: number) {
    socketRef.current?.emit(
      'host:attempts',
      { qIndex },
      (res: {
        ok?: boolean;
        error?: string;
        qIndex?: number;
        attempts?: HostAttemptRow[];
        notAttempted?: HostNotAttemptedRow[];
        question?: QuizQuestion;
      }) => {
        if (res?.ok && res.question && typeof res.qIndex === 'number') {
          setInspectedQ({
            qIndex: res.qIndex,
            attempts: res.attempts || [],
            notAttempted: res.notAttempted || [],
            question: res.question,
          });
        }
      }
    );
  }

  async function handleSaveLobbySettings(e: React.FormEvent) {
    e.preventDefault();
    if (!state) return;
    setSavingSettings(true);
    try {
      const res = await fetch(`/api/quizzes/${encodeURIComponent(state.id)}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'x-host-key': hostKey,
        },
        body: JSON.stringify({
          title: editTitle,
          defaultTime: editDefaultTime,
          revealTime: editRevealTime,
          speedBonus: editSpeedBonus,
          shuffleQuestions: editShuffle,
        }),
      });
      if (res.ok) {
        setShowLobbySettings(false);
      }
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleDeleteRuntimeSession() {
    if (!state) return;
    await fetch(`/api/quizzes/${encodeURIComponent(state.id)}`, {
      method: 'DELETE',
      headers: { 'x-host-key': hostKey },
    }).catch(() => {});
    if (state.liveQuizId) {
      await updateLiveQuizSession(state.liveQuizId, {
        activeCode: '',
        activeServerId: '',
        status: 'draft',
      }).catch(() => {});
    }
    sessionStorage.removeItem(`welearn_host_key_${state.id}`);
    navigate('/admin?tab=live');
  }

  const joinUrl = state ? `${window.location.origin}/join/${state.code}` : '';
  const searchLower = searchQuery.trim().toLowerCase();

  if (!isHost) {
    return (
      <div className="max-w-xl mx-auto px-4 py-12">
        <div className="bg-white border border-rose-200 rounded-2xl p-8 text-center space-y-4">
          <h1 className="font-display text-xl font-bold text-slate-900">Host Console Restricted</h1>
          <p className="text-sm text-slate-600">
            Only administrators or quiz hosts can open the Live Quiz Host Console.
          </p>
          <Link
            to="/quiz"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#2e3890] text-white text-sm font-semibold"
          >
            <ArrowLeft className="w-4 h-4" /> Back to Quiz
          </Link>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="max-w-xl mx-auto px-4 py-12">
        <div className="bg-white border border-rose-200 rounded-2xl p-8 text-center space-y-4">
          <h1 className="font-display text-xl font-bold text-slate-900">Host Console Unavailable</h1>
          <p className="text-sm text-rose-700">{error}</p>
          <Link
            to="/admin?tab=live"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#2e3890] text-white text-sm font-semibold"
          >
            <ArrowLeft className="w-4 h-4" /> Back to Admin Console
          </Link>
        </div>
      </div>
    );
  }

  if (!state) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center text-slate-500">
        Connecting to live quiz console...
      </div>
    );
  }

  const attemptedPlayers = state.leaderboard.filter((p) => p.answered > 0);
  const currentAttempted = state.attempted || 0;
  const currentCorrect = state.correctCount || 0;
  const currentAccuracy =
    currentAttempted > 0 ? Math.round((currentCorrect / currentAttempted) * 100) : 0;
  const currentProgressPct =
    state.players > 0 ? Math.min(100, Math.round((currentAttempted / state.players) * 100)) : 0;
  const currentExplanation =
    state.explanation ||
    (state.qIndex >= 0 ? state.questions[state.qIndex]?.explanation : '') ||
    '';

  const filteredLeaderboard = state.leaderboard.filter(
    (p) => !searchLower || p.name.toLowerCase().includes(searchLower)
  );
  const allAttempts = state.current?.attempts || [];
  const allNotAttempted = state.current?.notAttempted || [];
  const correctAttempts = allAttempts.filter((a) => a.ok);
  const wrongAttempts = allAttempts.filter((a) => !a.ok);

  const filteredAttempts = allAttempts.filter((a) => {
    if (searchLower && !a.name.toLowerCase().includes(searchLower)) return false;
    if (attemptFilter === 'correct') return a.ok;
    if (attemptFilter === 'wrong') return !a.ok;
    if (attemptFilter === 'pending') return false;
    return true;
  });
  const filteredNotAttempted =
    attemptFilter === 'correct' || attemptFilter === 'wrong'
      ? []
      : allNotAttempted.filter((p) => !searchLower || p.name.toLowerCase().includes(searchLower));

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <Link
              to="/admin?tab=live"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-[#2e3890] shrink-0"
            >
              <ArrowLeft className="w-4 h-4" /> Admin
            </Link>
            <h1 className="font-display font-bold text-slate-900 truncate">{state.title}</h1>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <span className="font-mono text-sm font-bold px-3 py-1 rounded-lg bg-[#2e3890]/10 text-[#2e3890]">
              {state.code}
            </span>
            <button
              type="button"
              onClick={() => setShowQrModal((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              <QrCode className="w-4 h-4" /> Share / QR
            </button>
            <button
              type="button"
              onClick={() => setMuted(setSfxMuted(!muted))}
              className="p-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 cursor-pointer"
              aria-label={muted ? 'Unmute sound' : 'Mute sound'}
            >
              {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        {showQrModal && (
          <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="space-y-2 flex-1 min-w-0">
              <div className="text-xs font-bold uppercase tracking-wider text-[#2e3890]">
                Participant Join Link &amp; Code
              </div>
              <div className="font-mono text-xl font-extrabold text-slate-900 tracking-widest">
                {state.code}
              </div>
              <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl p-2.5">
                <input
                  type="text"
                  readOnly
                  value={joinUrl}
                  className="flex-1 bg-transparent text-xs font-mono text-slate-700 outline-none min-w-0"
                />
                <button
                  type="button"
                  onClick={() => {
                    void copyText(joinUrl).then((ok) => {
                      if (ok) {
                        setCopiedLink(true);
                        window.setTimeout(() => setCopiedLink(false), 2000);
                      }
                    });
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2e3890] text-white text-xs font-semibold cursor-pointer"
                >
                  {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedLink ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>
            <img
              src={`/api/qr.svg?text=${encodeURIComponent(joinUrl)}`}
              alt="QR code to join live quiz"
              className="w-32 h-32 rounded-xl border border-slate-100 shrink-0"
            />
          </div>
        )}

        {/* LOBBY */}
        {state.status === 'lobby' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wider text-[#e71d2e]">
                      Lobby Open
                    </div>
                    <h2 className="font-display text-3xl font-extrabold text-slate-900 tracking-tight mt-1">
                      Join Code:{' '}
                      <span className="font-mono text-[#2e3890] tracking-widest">{state.code}</span>
                    </h2>
                    <p className="text-sm text-slate-600 mt-1">
                      {state.total} questions · {state.players} joined ({state.online} online)
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={state.players === 0}
                    onClick={() => {
                      unlockAudio();
                      socketRef.current?.emit('host:start');
                    }}
                    className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-[#e71d2e] hover:bg-[#c81625] disabled:opacity-45 text-white font-semibold text-sm cursor-pointer shrink-0"
                  >
                    <Play className="w-4 h-4" /> Start Quiz
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl p-3">
                  <input
                    type="text"
                    readOnly
                    value={joinUrl}
                    className="flex-1 bg-transparent text-xs font-mono text-slate-700 outline-none min-w-0"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      void copyText(joinUrl).then((ok) => {
                        if (ok) {
                          setCopiedLink(true);
                          window.setTimeout(() => setCopiedLink(false), 2000);
                        }
                      });
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2e3890] text-white text-xs font-semibold cursor-pointer"
                  >
                    {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedLink ? 'Copied' : 'Copy Link'}
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowLobbyQuestions((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    {showLobbyQuestions ? 'Hide Questions' : `Preview Questions (${state.questions.length})`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowLobbySettings((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    <Settings className="w-3.5 h-3.5" />
                    Session Settings
                  </button>

                  {confirmDeleteSession ? (
                    <div className="inline-flex items-center gap-1.5 ml-auto">
                      <button
                        type="button"
                        onClick={() => void handleDeleteRuntimeSession()}
                        className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold cursor-pointer"
                      >
                        Confirm Close Session
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteSession(false)}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteSession(true)}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-lg text-xs font-semibold text-rose-600 hover:bg-rose-50 cursor-pointer ml-auto"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Close Session
                    </button>
                  )}
                </div>

                {showLobbySettings && (
                  <form
                    onSubmit={handleSaveLobbySettings}
                    className="border border-slate-200 rounded-xl p-4 bg-slate-50 space-y-3"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <label className="block space-y-1">
                        <span className="text-xs font-semibold text-slate-700">Title</span>
                        <input
                          type="text"
                          value={editTitle}
                          onChange={(e) => setEditTitle(e.target.value)}
                          className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-xs font-semibold text-slate-700">Sec / Question</span>
                        <input
                          type="number"
                          min={5}
                          max={600}
                          value={editDefaultTime}
                          onChange={(e) => setEditDefaultTime(Number(e.target.value) || 20)}
                          className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-xs font-semibold text-slate-700">Reveal Sec</span>
                        <input
                          type="number"
                          min={3}
                          max={120}
                          value={editRevealTime}
                          onChange={(e) => setEditRevealTime(Number(e.target.value) || 6)}
                          className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                        />
                      </label>
                    </div>
                    <div className="flex flex-wrap items-center gap-4 text-xs font-medium text-slate-700">
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={editSpeedBonus}
                          onChange={(e) => setEditSpeedBonus(e.target.checked)}
                        />
                        Speed Bonus
                      </label>
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={editShuffle}
                          onChange={(e) => setEditShuffle(e.target.checked)}
                        />
                        Shuffle Questions
                      </label>
                      <button
                        type="submit"
                        disabled={savingSettings}
                        className="ml-auto px-3.5 py-1.5 rounded-lg bg-[#2e3890] text-white text-xs font-semibold cursor-pointer"
                      >
                        {savingSettings ? 'Saving...' : 'Save Settings'}
                      </button>
                    </div>
                  </form>
                )}

                <div className="space-y-3">
                  <h3 className="font-display font-bold text-slate-900">
                    Players Joined ({state.leaderboard.length})
                  </h3>
                  {state.leaderboard.length === 0 ? (
                    <p className="text-sm text-slate-500">
                      Waiting for participants to join via link, code, or QR...
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                      {state.leaderboard.map((p) => (
                        <div
                          key={p.pid}
                          className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${
                                p.online ? 'bg-emerald-500' : 'bg-slate-300'
                              }`}
                              title={p.online ? 'Online' : 'Offline'}
                            />
                            <span>{p.avatar}</span>
                            <span className="text-sm font-semibold text-slate-800 truncate">{p.name}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => socketRef.current?.emit('host:kick', { pid: p.pid })}
                            className="text-slate-400 hover:text-rose-600 cursor-pointer"
                            title="Kick player"
                          >
                            <UserX className="w-4 h-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col items-center justify-center text-center space-y-3">
                <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Scan to Join
                </div>
                <img
                  src={`/api/qr.svg?text=${encodeURIComponent(joinUrl)}`}
                  alt="QR code to join live quiz"
                  className="w-52 h-52 rounded-xl border border-slate-100"
                />
                <div className="font-mono text-xs text-slate-500 break-all">{joinUrl}</div>
              </div>
            </div>

            {showLobbyQuestions && (
              <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
                <h3 className="font-display font-bold text-slate-900">
                  Question Preview ({state.questions.length})
                </h3>
                <div className="space-y-2.5">
                  {state.questions.map((q, qi) => (
                    <div key={qi} className="p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-1.5 text-xs">
                      <div className="font-bold text-slate-900">
                        Q{qi + 1}. {q.q}
                        {q.time ? <span className="ml-2 text-[#2e3890]">({q.time}s)</span> : null}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {q.options.map((o, oi) => (
                          <span
                            key={oi}
                            className={`px-2 py-0.5 rounded border ${
                              q.answer === oi
                                ? 'bg-emerald-100 border-emerald-300 text-emerald-900 font-bold'
                                : 'bg-white border-slate-200 text-slate-700'
                            }`}
                          >
                            {LETTERS[oi]}. {o}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* RUNNING */}
        {state.status === 'running' && (
          <div className="space-y-6">
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="text-xs font-bold uppercase tracking-wider text-[#2e3890]">
                    {state.phase === 'countdown'
                      ? 'Get Ready'
                      : `Question ${state.qIndex + 1} of ${state.total} · ${state.phase?.toUpperCase()}`}
                  </div>
                  <h2 className="font-display text-2xl font-extrabold text-slate-900 mt-1">
                    {state.phase === 'countdown' ? 'Starting live quiz...' : state.question?.text}
                  </h2>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <div className="px-4 py-2 rounded-xl bg-slate-100 font-mono text-xl font-bold text-[#2e3890] tabular-nums">
                    {secondsLeft}s
                  </div>
                  <button
                    type="button"
                    onClick={() => socketRef.current?.emit('host:skip')}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#2e3890] text-white text-sm font-semibold cursor-pointer"
                  >
                    <SkipForward className="w-4 h-4" />
                    {state.phase === 'reveal' ? 'Next Question' : 'Reveal / Skip'}
                  </button>
                  <button
                    type="button"
                    onClick={() => socketRef.current?.emit('host:end')}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-rose-300 bg-rose-50 text-rose-700 text-sm font-semibold cursor-pointer"
                  >
                    <Square className="w-4 h-4" /> End Now
                  </button>
                </div>
              </div>

              {state.question?.image && (
                <img
                  src={state.question.image}
                  alt="Question visual"
                  className="max-h-60 rounded-xl border border-slate-200 object-contain"
                />
              )}

              {state.phase !== 'countdown' && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-3 text-xs font-semibold text-slate-600">
                    <span>
                      Attempted: <strong className="text-slate-900">{currentAttempted}</strong> / {state.players} ({currentProgressPct}%) ·{' '}
                      Not Attempted: <strong className="text-slate-900">{Math.max(0, state.players - currentAttempted)}</strong> ·{' '}
                      Correct: <strong className="text-emerald-700">{currentCorrect}</strong> ({currentAccuracy}% accuracy)
                    </span>
                    <span>{state.online} online</span>
                  </div>
                  <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#2e3890] transition-all"
                      style={{ width: `${currentProgressPct}%` }}
                    />
                  </div>
                </div>
              )}

              {state.question && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {state.question.options.map((opt, oi) => {
                    const count = state.dist?.[oi] ?? 0;
                    const pct = currentAttempted > 0 ? Math.round((count / currentAttempted) * 100) : 0;
                    const isCorrect = state.answer === oi;
                    return (
                      <div
                        key={oi}
                        className={`p-3.5 rounded-xl border space-y-2 ${
                          isCorrect
                            ? 'border-emerald-400 bg-emerald-50'
                            : 'border-slate-200 bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between text-sm font-semibold text-slate-900">
                          <span>
                            {LETTERS[oi]}. {opt} {isCorrect ? '✓' : ''}
                          </span>
                          <span className="font-mono text-xs tabular-nums">
                            {count} ({pct}%)
                          </span>
                        </div>
                        <div className="h-2 bg-white rounded-full overflow-hidden border border-slate-200">
                          <div
                            className={`h-full transition-all ${
                              isCorrect ? 'bg-emerald-600' : 'bg-[#2e3890]'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {currentExplanation && state.phase === 'reveal' && (
                <div className="px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700">
                  <strong>Explanation:</strong> {currentExplanation}
                </div>
              )}
            </div>

            {/* Side-by-Side Live Player Attempts (All Users) + Live Leaderboard */}
            <div className="grid grid-cols-1 xl:grid-cols-5 gap-6 items-start">
              {/* Left 3 cols: Live Attempts by ALL Users + Question Breakdown */}
              <div className="xl:col-span-3 bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setInspectorTab('attempts')}
                      className={`px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                        inspectorTab === 'attempts'
                          ? 'bg-[#2e3890] text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      Live User Attempts ({allAttempts.length}/{state.players})
                    </button>
                    <button
                      type="button"
                      onClick={() => setInspectorTab('questions')}
                      className={`px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                        inspectorTab === 'questions'
                          ? 'bg-[#2e3890] text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      Question Breakdown ({state.questions.length})
                    </button>
                  </div>

                  {inspectorTab === 'attempts' && (
                    <div className="relative w-full sm:w-52">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search participant..."
                        className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 text-xs"
                      />
                    </div>
                  )}
                </div>

                {inspectorTab === 'attempts' && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setAttemptFilter('all')}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                          attemptFilter === 'all'
                            ? 'bg-slate-900 text-white'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        All Players ({allAttempts.length + allNotAttempted.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setAttemptFilter('correct')}
                        className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                          attemptFilter === 'correct'
                            ? 'bg-emerald-600 text-white'
                            : 'bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100'
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Correct ({correctAttempts.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setAttemptFilter('wrong')}
                        className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                          attemptFilter === 'wrong'
                            ? 'bg-rose-600 text-white'
                            : 'bg-rose-50 text-rose-800 border border-rose-200 hover:bg-rose-100'
                        }`}
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        Wrong ({wrongAttempts.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setAttemptFilter('pending')}
                        className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                          attemptFilter === 'pending'
                            ? 'bg-amber-600 text-white'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        <Clock className="w-3.5 h-3.5" />
                        Not Attempted ({allNotAttempted.length})
                      </button>
                    </div>

                    {state.phase === 'countdown' ? (
                      <p className="text-xs text-slate-500">
                        Live attempts will appear as soon as Question 1 begins...
                      </p>
                    ) : filteredAttempts.length === 0 && filteredNotAttempted.length === 0 ? (
                      <p className="text-xs text-slate-500">
                        No participants match this filter yet.
                      </p>
                    ) : (
                      <div className="overflow-x-auto border border-slate-200 rounded-xl">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="border-b border-slate-200 bg-slate-50 font-bold uppercase text-slate-500">
                              <th className="py-2.5 px-3">Participant</th>
                              <th className="py-2.5 px-3">Option</th>
                              <th className="py-2.5 px-3">Result</th>
                              <th className="py-2.5 px-3 text-right">Time</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {filteredAttempts.map((a) => (
                              <tr
                                key={a.pid}
                                className={
                                  a.ok
                                    ? 'bg-emerald-50/60 hover:bg-emerald-50'
                                    : 'bg-rose-50/60 hover:bg-rose-50'
                                }
                              >
                                <td className="py-2.5 px-3 font-semibold text-slate-900">
                                  {a.avatar} {a.name}
                                </td>
                                <td className="py-2.5 px-3 text-slate-700 max-w-[180px] truncate">
                                  <span className="font-mono font-bold mr-1">{LETTERS[a.c]}.</span>
                                  {state.question?.options[a.c] || ''}
                                </td>
                                <td className="py-2.5 px-3">
                                  {a.ok ? (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 font-bold">
                                      <CheckCircle2 className="w-3.5 h-3.5" />
                                      Correct +{a.pts}
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-100 text-rose-800 font-bold">
                                      <XCircle className="w-3.5 h-3.5" />
                                      Wrong
                                    </span>
                                  )}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                                  {(a.ms / 1000).toFixed(1)}s
                                </td>
                              </tr>
                            ))}
                            {filteredNotAttempted.map((p) => (
                              <tr key={p.pid} className="bg-white text-slate-600">
                                <td className="py-2.5 px-3 font-medium text-slate-800">
                                  <span className="inline-flex items-center gap-1.5">
                                    <span
                                      className={`w-2 h-2 rounded-full ${
                                        p.online ? 'bg-emerald-500' : 'bg-slate-300'
                                      }`}
                                    />
                                    {p.avatar} {p.name}
                                  </span>
                                </td>
                                <td className="py-2.5 px-3 text-slate-400">—</td>
                                <td className="py-2.5 px-3">
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 font-medium">
                                    <Clock className="w-3 h-3" />
                                    {p.online ? 'Answering...' : 'Offline'}
                                  </span>
                                </td>
                                <td className="py-2.5 px-3 text-right text-slate-400">—</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}

                {inspectorTab === 'questions' && (
                  <QuestionBreakdownTable
                    questions={state.questions}
                    perQuestion={state.perQuestion}
                    currentQ={state.qIndex}
                    inspectedQ={inspectedQ}
                    onInspect={inspectQuestionAttempts}
                    onCloseInspect={() => setInspectedQ(null)}
                  />
                )}
              </div>

              {/* Right 2 cols: Always-visible Live Leaderboard */}
              <div className="xl:col-span-2 bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <h3 className="font-display font-bold text-slate-900">
                    Live Leaderboard ({state.leaderboard.length})
                  </h3>
                </div>

                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 font-bold uppercase text-slate-500">
                        <th className="py-2.5 px-3">#</th>
                        <th className="py-2.5 px-3">Player</th>
                        <th className="py-2.5 px-3 text-right">Right</th>
                        <th className="py-2.5 px-3 text-right">Score</th>
                        <th className="py-2.5 px-2 text-right"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredLeaderboard.map((row) => (
                        <tr key={row.pid}>
                          <td className="py-2.5 px-3 font-bold tabular-nums">#{row.rank}</td>
                          <td className="py-2.5 px-3 font-semibold text-slate-900">
                            <span className="inline-flex items-center gap-1.5">
                              <span
                                className={`w-2 h-2 rounded-full shrink-0 ${
                                  row.online ? 'bg-emerald-500' : 'bg-slate-300'
                                }`}
                              />
                              <span className="truncate max-w-[130px]">
                                {row.avatar} {row.name}
                              </span>
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums text-slate-600">
                            {row.correct}/{row.answered}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold text-[#2e3890] tabular-nums">
                            {row.score.toLocaleString()}
                          </td>
                          <td className="py-2.5 px-2 text-right">
                            <button
                              type="button"
                              onClick={() => socketRef.current?.emit('host:kick', { pid: row.pid })}
                              className="text-slate-400 hover:text-rose-600 cursor-pointer"
                              title="Remove player"
                            >
                              <UserX className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ENDED */}
        {state.status === 'ended' && (
          <div className="space-y-6">
            <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6 animate-winner-pop">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <div className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                    Session Complete
                  </div>
                  <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900">
                    Final Standings
                  </h2>
                  <p className="text-sm text-slate-600">
                    {state.countsTowardLeaderboard
                      ? 'Scores saved to the Quarter & Financial Year Master Leaderboard.'
                      : 'Practice run completed (not added to Master Leaderboard).'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      const text = formatWhatsAppLeaderboard(
                        state.title,
                        attemptedPlayers.map((p) => ({
                          rank: p.rank,
                          name: p.name,
                          avatar: p.avatar,
                          score: p.score,
                          correct: p.correct,
                          answered: p.answered,
                        }))
                      );
                      void copyText(text).then((ok) => {
                        if (ok) {
                          setCopiedWa(true);
                          window.setTimeout(() => setCopiedWa(false), 2200);
                        }
                      });
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    {copiedWa ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    {copiedWa ? 'Copied!' : 'Copy Leaderboard for WhatsApp'}
                  </button>

                  <a
                    href={`/api/quizzes/${state.id}/results.csv?key=${encodeURIComponent(hostKey)}`}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800"
                  >
                    <Download className="w-4 h-4" /> Export CSV
                  </a>

                  <button
                    type="button"
                    onClick={() => socketRef.current?.emit('host:reset')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" /> Reset Lobby
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleDeleteRuntimeSession()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-semibold cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" /> Close
                  </button>
                </div>
              </div>

              {state.leaderboard.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
                  {state.leaderboard.slice(0, 3).map((p, i) => (
                    <div
                      key={p.pid}
                      className={`p-5 rounded-2xl border text-center space-y-1 ${
                        i === 0
                          ? 'border-amber-300 bg-amber-50/70 animate-podium-1'
                          : i === 1
                          ? 'border-slate-300 bg-slate-50 animate-podium-2'
                          : 'border-orange-200 bg-orange-50/60 animate-podium-3'
                      }`}
                    >
                      <div className="text-3xl">{i === 0 ? '🥇' : i === 1 ? '🥈' : '🥉'}</div>
                      <div className="text-3xl">{p.avatar}</div>
                      <div className="font-display font-extrabold text-slate-900">{p.name}</div>
                      <div className="font-mono font-bold text-[#2e3890] tabular-nums">
                        {p.score.toLocaleString()} pts
                      </div>
                      <div className="text-xs text-slate-600">
                        {p.correct}/{state.total} correct · {((p.totalMs || 0) / 1000).toFixed(1)}s
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="font-display font-bold text-slate-900">
                    All Participants ({state.leaderboard.length})
                  </h3>
                  <div className="relative w-full sm:w-56">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search participant..."
                      className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 text-xs"
                    />
                  </div>
                </div>

                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-bold uppercase text-slate-500">
                        <th className="py-3 px-4">Rank</th>
                        <th className="py-3 px-4">Player</th>
                        <th className="py-3 px-4 text-right">Correct</th>
                        <th className="py-3 px-4 text-right">Attempted</th>
                        <th className="py-3 px-4 text-right">Time</th>
                        <th className="py-3 px-4 text-right">Score</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredLeaderboard.map((row) => (
                        <tr key={row.pid}>
                          <td className="py-3 px-4 font-bold tabular-nums">#{row.rank}</td>
                          <td className="py-3 px-4 font-semibold text-slate-900">
                            {row.avatar} {row.name}
                          </td>
                          <td className="py-3 px-4 text-right tabular-nums text-slate-600">
                            {row.correct}/{state.total}
                          </td>
                          <td className="py-3 px-4 text-right tabular-nums text-slate-600">
                            {row.answered}
                          </td>
                          <td className="py-3 px-4 text-right tabular-nums text-slate-500">
                            {((row.totalMs || 0) / 1000).toFixed(1)}s
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-bold text-[#2e3890] tabular-nums">
                            {row.score.toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <h3 className="font-display font-bold text-slate-900">
                Question-by-Question Review (Click a question to inspect participant answers)
              </h3>
              <QuestionBreakdownTable
                questions={state.questions}
                perQuestion={state.perQuestion}
                currentQ={state.total}
                inspectedQ={inspectedQ}
                onInspect={inspectQuestionAttempts}
                onCloseInspect={() => setInspectedQ(null)}
              />
            </div>
          </div>
        )}
      </main>
    </div>
  );
};

const QuestionBreakdownTable: React.FC<{
  questions: QuizQuestion[];
  perQuestion?: Array<{ attempted: number; correct: number }>;
  currentQ: number;
  inspectedQ: PastQuestionInspection | null;
  onInspect: (qIndex: number) => void;
  onCloseInspect: () => void;
}> = ({ questions, perQuestion, currentQ, inspectedQ, onInspect, onCloseInspect }) => {
  return (
    <div className="space-y-4">
      <div className="overflow-x-auto border border-slate-200 rounded-xl">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 font-bold uppercase text-slate-500">
              <th className="py-2.5 px-3">Q#</th>
              <th className="py-2.5 px-3">Question</th>
              <th className="py-2.5 px-3 text-right">Attempted</th>
              <th className="py-2.5 px-3 text-right">Correct</th>
              <th className="py-2.5 px-3 text-right">Accuracy</th>
              <th className="py-2.5 px-3 text-right">Inspect</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {questions.map((q, qi) => {
              const stat = perQuestion?.[qi] || { attempted: 0, correct: 0 };
              const acc = stat.attempted > 0 ? Math.round((stat.correct / stat.attempted) * 100) : 0;
              return (
                <tr
                  key={qi}
                  className={qi === currentQ ? 'bg-[#2e3890]/5 font-semibold' : ''}
                >
                  <td className="py-2.5 px-3 font-mono font-bold text-slate-600">Q{qi + 1}</td>
                  <td className="py-2.5 px-3 text-slate-900 max-w-md truncate">{q.q}</td>
                  <td className="py-2.5 px-3 text-right tabular-nums">{stat.attempted}</td>
                  <td className="py-2.5 px-3 text-right tabular-nums text-emerald-700 font-semibold">
                    {stat.correct}
                  </td>
                  <td className="py-2.5 px-3 text-right tabular-nums">{acc}%</td>
                  <td className="py-2.5 px-3 text-right">
                    <button
                      type="button"
                      onClick={() => onInspect(qi)}
                      className="text-[#2e3890] font-semibold hover:underline cursor-pointer"
                    >
                      View Answers
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {inspectedQ && (
        <div className="border border-[#2e3890]/25 bg-slate-50 rounded-xl p-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-xs font-bold uppercase text-[#2e3890]">
                Question {inspectedQ.qIndex + 1} Details
              </div>
              <div className="font-semibold text-sm text-slate-900 mt-0.5">
                {inspectedQ.question.q}
              </div>
              <div className="text-xs text-emerald-800 font-semibold mt-1">
                Answer Key: {LETTERS[inspectedQ.question.answer]}.{' '}
                {inspectedQ.question.options[inspectedQ.question.answer]}
              </div>
            </div>
            <button
              type="button"
              onClick={onCloseInspect}
              className="text-xs font-semibold text-slate-500 hover:text-slate-900 cursor-pointer"
            >
              Close
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 text-xs">
            {inspectedQ.attempts.map((a) => (
              <div
                key={a.pid}
                className="flex items-center justify-between px-3 py-2 rounded-lg bg-white border border-slate-200"
              >
                <span className="font-semibold text-slate-800 truncate">
                  {a.avatar} {a.name}
                </span>
                <span className={a.ok ? 'text-emerald-700 font-bold' : 'text-rose-600 font-bold'}>
                  {LETTERS[a.c]} {a.ok ? `+${a.pts}` : '✗'} ({(a.ms / 1000).toFixed(1)}s)
                </span>
              </div>
            ))}
          </div>

          {inspectedQ.notAttempted.length > 0 && (
            <div className="text-xs text-slate-600">
              <span className="font-semibold">Did not attempt ({inspectedQ.notAttempted.length}):</span>{' '}
              {inspectedQ.notAttempted.map((p) => p.name).join(', ')}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
