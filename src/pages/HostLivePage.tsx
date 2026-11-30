import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  Play,
  RotateCcw,
  SkipForward,
  Square,
  UserX,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { recordLiveQuizRunByHost, updateLiveQuizSession } from '../lib/dbService';
import {
  copyText,
  formatWhatsAppLeaderboard,
  isSfxMuted,
  launchCelebration,
  playFanfare,
  setSfxMuted,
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
  online: boolean;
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
  questions: QuizQuestion[];
  question?: { text: string; options: string[]; image?: string; time: number };
  answer?: number;
  dist?: number[];
  attempted?: number;
  correctCount?: number;
  leaderboard: HostLeaderboardRow[];
  current?: {
    qIndex: number;
    attempts: HostAttemptRow[];
    notAttempted: HostNotAttemptedRow[];
  };
}

const LETTERS = 'ABCDEF';

export const HostLivePage: React.FC = () => {
  const { id = '' } = useParams();
  const { firebaseUser } = useAuth();

  const hostKey = useMemo(() => {
    const hash = typeof window !== 'undefined' ? window.location.hash : '';
    const match = /key=([^&]+)/.exec(hash);
    if (match && match[1]) {
      sessionStorage.setItem(`welearn_host_key_${id}`, match[1]);
      return match[1];
    }
    return sessionStorage.getItem(`welearn_host_key_${id}`) || '';
  }, [id]);

  const [state, setState] = useState<HostState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [muted, setMuted] = useState(isSfxMuted());
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedWa, setCopiedWa] = useState(false);
  const [attemptTab, setAttemptTab] = useState<'attempted' | 'pending'>('attempted');
  const [secondsLeft, setSecondsLeft] = useState(0);

  const socketRef = useRef<ReturnType<typeof createSocket> | null>(null);
  const skewRef = useRef(0);
  const persistedRunRef = useRef<string>('');
  const celebratedRef = useRef<string>('');

  useEffect(() => {
    if (!id || !hostKey) {
      setError('Missing host key. Launch this live quiz from the Admin Console.');
      return;
    }

    const s = createSocket();
    socketRef.current = s;

    const joinAsHost = () => {
      s.emit('host:join', { id, key: hostKey }, (res: { ok?: boolean; error?: string; state?: HostState }) => {
        if (res?.error) {
          setError(res.error);
          return;
        }
        if (res?.state) {
          skewRef.current = res.state.now - Date.now();
          setState(res.state);
          setError(null);
        }
      });
    };

    s.on('connect', joinAsHost);
    s.on('host:state', (next: HostState) => {
      skewRef.current = next.now - Date.now();
      setState(next);
    });

    if (s.connected) joinAsHost();

    return () => {
      s.disconnect();
      socketRef.current = null;
    };
  }, [id, hostKey]);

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
      if (firebaseUser && persistedRunRef.current !== state.runId) {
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
          hostUid: firebaseUser.uid,
          totalQuestions: state.total,
          standings,
        }).catch(() => {});
      }
    }
  }, [state, firebaseUser]);

  const joinUrl = state
    ? `${window.location.origin}/join/${state.code}`
    : '';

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

          <div className="flex items-center gap-3 shrink-0">
            <span className="font-mono text-sm font-bold px-3 py-1 rounded-lg bg-[#2e3890]/10 text-[#2e3890]">
              {state.code}
            </span>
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
        {/* LOBBY */}
        {state.status === 'lobby' && (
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
                  onClick={() => socketRef.current?.emit('host:start')}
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

              {state.question && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {state.question.options.map((opt, oi) => {
                    const count = state.dist?.[oi] ?? 0;
                    const totalAttempted = state.attempted || 0;
                    const pct = totalAttempted > 0 ? Math.round((count / totalAttempted) * 100) : 0;
                    const isCorrect = state.answer === oi;
                    return (
                      <div
                        key={oi}
                        className={`p-3.5 rounded-xl border space-y-2 ${
                          state.phase === 'reveal' && isCorrect
                            ? 'border-emerald-400 bg-emerald-50'
                            : 'border-slate-200 bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between text-sm font-semibold text-slate-900">
                          <span>
                            {LETTERS[oi]}. {opt}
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
            </div>

            {state.current && (
              <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setAttemptTab('attempted')}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                      attemptTab === 'attempted'
                        ? 'bg-[#2e3890] text-white'
                        : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    Attempted ({state.current.attempts.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setAttemptTab('pending')}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                      attemptTab === 'pending'
                        ? 'bg-[#2e3890] text-white'
                        : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    Not Attempted ({state.current.notAttempted.length})
                  </button>
                </div>

                {attemptTab === 'attempted' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 text-xs">
                    {state.current.attempts.map((a) => (
                      <div
                        key={a.pid}
                        className="flex items-center justify-between px-3 py-2 rounded-lg border border-slate-200"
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
                ) : (
                  <div className="flex flex-wrap gap-2 text-xs">
                    {state.current.notAttempted.map((p) => (
                      <span
                        key={p.pid}
                        className="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 font-medium"
                      >
                        {p.avatar} {p.name}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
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
                        {p.correct}/{state.total} correct
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-bold uppercase text-slate-500">
                      <th className="py-3 px-4">Rank</th>
                      <th className="py-3 px-4">Player</th>
                      <th className="py-3 px-4 text-right">Correct</th>
                      <th className="py-3 px-4 text-right">Score</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {state.leaderboard.map((row) => (
                      <tr key={row.pid}>
                        <td className="py-3 px-4 font-bold tabular-nums">#{row.rank}</td>
                        <td className="py-3 px-4 font-semibold text-slate-900">
                          {row.avatar} {row.name}
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums text-slate-600">
                          {row.correct}/{row.answered}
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
        )}
      </main>
    </div>
  );
};
