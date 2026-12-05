import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { CheckCircle2, Lock, Volume2, VolumeX, XCircle } from 'lucide-react';
import {
  ExamShieldOverlay,
  ExamWatermark,
  exitFullscreenSafely,
  useExamGuard,
} from '../components/ExamGuard';
import { useAuth } from '../contexts/AuthContext';
import { recordLiveScoreForPlayer } from '../lib/dbService';
import {
  isSfxMuted,
  launchCelebration,
  playCorrect,
  playFanfare,
  playLeaderboardChange,
  playTap,
  playWrong,
  setSfxMuted,
  unlockAudio,
} from '../lib/sfx';
import { createSocket } from '../lib/socket';
import { AVATAR_OPTIONS } from '../lib/types';

interface LeaderboardRow {
  rank: number;
  uid?: string;
  name: string;
  avatar: string;
  score: number;
}

interface PublicState {
  status: 'lobby' | 'running' | 'ended';
  title: string;
  code: string;
  liveQuizId: string;
  countsTowardLeaderboard: boolean;
  runId: string;
  total: number;
  qIndex: number;
  phase: 'countdown' | 'question' | 'reveal' | null;
  endsAt: number;
  now: number;
  players: number;
  question?: { text: string; options: string[]; image?: string; time: number };
  answer?: number;
  explanation?: string;
  nextIsLast?: boolean;
  top?: LeaderboardRow[];
}

interface PersonalState {
  uid: string;
  name: string;
  avatar: string;
  score: number;
  answered: number;
  qIndex: number;
  rank: number | null;
  players: number;
  answer: { c: number; ok?: boolean; pts?: number } | null;
}

const LETTERS = 'ABCDEF';
const TILE_COLORS = [
  'bg-[#e71d2e] hover:bg-[#c81625] text-white',
  'bg-[#2e3890] hover:bg-[#232b73] text-white',
  'bg-amber-500 hover:bg-amber-600 text-white',
  'bg-emerald-600 hover:bg-emerald-700 text-white',
  'bg-purple-600 hover:bg-purple-700 text-white',
  'bg-sky-600 hover:bg-sky-700 text-white',
];

export const LivePlayPage: React.FC = () => {
  const { code: paramCode = '' } = useParams();
  const { user, profile, loading: authLoading, getIdToken } = useAuth();

  const [codeInput, setCodeInput] = useState(paramCode.toUpperCase());
  const [nameInput, setNameInput] = useState(() => {
    try {
      return profile?.displayName || localStorage.getItem('welearn_player_name') || '';
    } catch {
      return profile?.displayName || '';
    }
  });
  const [avatar, setAvatar] = useState(() => {
    try {
      const saved = localStorage.getItem('welearn_player_avatar');
      return profile?.avatar || (saved && AVATAR_OPTIONS.includes(saved) ? saved : AVATAR_OPTIONS[0]);
    } catch {
      return profile?.avatar || AVATAR_OPTIONS[0];
    }
  });
  const [joinedCode, setJoinedCode] = useState('');
  const [state, setState] = useState<PublicState | null>(null);
  const [you, setYou] = useState<PersonalState | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [kicked, setKicked] = useState(false);
  const [muted, setMuted] = useState(isSfxMuted());
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [timePct, setTimePct] = useState(100);
  const [picking, setPicking] = useState(false);

  const socketRef = useRef<ReturnType<typeof createSocket> | null>(null);
  const skewRef = useRef(0);
  const prevRankRef = useRef<number | null>(null);
  const revealedQRef = useRef<number>(-1);
  const endedCelebratedRef = useRef<string>('');
  const scoreSavedRunRef = useRef<string>('');

  useEffect(() => {
    if (profile) {
      setNameInput((prev) => prev || profile.displayName);
      setAvatar((prev) => (prev === AVATAR_OPTIONS[0] && profile.avatar ? profile.avatar : prev));
    }
  }, [profile]);

  useEffect(() => {
    const clean = paramCode.trim().toUpperCase();
    if (!clean) return;
    setCodeInput(clean);
    if (authLoading) return;

    const savedPid = localStorage.getItem(`welearn_pid_${clean}`);
    const savedName = profile?.displayName || nameInput || localStorage.getItem('welearn_player_name') || '';
    const savedAvatar = profile?.avatar || avatar || localStorage.getItem('welearn_player_avatar') || AVATAR_OPTIONS[0];
    if (savedPid || profile?.displayName) {
      void connectAndJoin(clean, savedName, savedAvatar, savedPid || undefined);
    }
    return () => {
      socketRef.current?.disconnect();
      socketRef.current = null;
    };
  }, [paramCode, authLoading, profile?.uid]);

  async function connectAndJoin(code: string, name: string, chosenAvatar: string, existingPid?: string) {
    unlockAudio();
    setJoinError(null);
    setKicked(false);

    if (socketRef.current) {
      socketRef.current.disconnect();
      socketRef.current = null;
    }

    const s = createSocket();
    socketRef.current = s;
    const idToken = await getIdToken();

    const doJoin = () => {
      s.emit(
        'player:join',
        {
          code,
          name: name.trim(),
          avatar: chosenAvatar,
          pid: existingPid || localStorage.getItem(`welearn_pid_${code}`) || undefined,
          idToken,
        },
        (res: { ok?: boolean; error?: string; pid?: string; state?: PublicState; you?: PersonalState }) => {
          if (res?.error) {
            setJoinError(res.error);
            s.disconnect();
            return;
          }
          if (res?.pid) {
            localStorage.setItem(`welearn_pid_${code}`, res.pid);
          }
          if (name.trim()) {
            try {
              localStorage.setItem('welearn_player_name', name.trim());
              localStorage.setItem('welearn_player_avatar', chosenAvatar);
            } catch {
              // ignore storage errors
            }
          }
          if (res?.state) {
            skewRef.current = res.state.now - Date.now();
            setState(res.state);
          }
          if (res?.you) setYou(res.you);
          setJoinedCode(code);
        }
      );
    };

    s.on('connect', doJoin);
    s.on('state', (next: PublicState) => {
      skewRef.current = next.now - Date.now();
      setState(next);
    });
    s.on('you', (nextYou: PersonalState | null) => {
      if (nextYou) setYou(nextYou);
    });
    s.on('tick', (t: { players: number; top?: LeaderboardRow[] }) => {
      setState((prev) =>
        prev
          ? {
              ...prev,
              players: t.players,
              top: t.top ?? prev.top,
            }
          : prev
      );
    });
    s.on('kicked', () => {
      setKicked(true);
      setJoinedCode('');
      setState(null);
      localStorage.removeItem(`welearn_pid_${code}`);
    });
    s.on('reset', () => {
      setJoinedCode('');
      setState(null);
      setYou(null);
      localStorage.removeItem(`welearn_pid_${code}`);
    });

    if (s.connected) doJoin();
  }

  useEffect(() => {
    if (!state || !state.endsAt) {
      setSecondsLeft(0);
      setTimePct(0);
      return;
    }
    const totalMs =
      state.phase === 'question' && state.question?.time
        ? state.question.time * 1000
        : 3000;
    const tick = () => {
      const serverNow = Date.now() + skewRef.current;
      const rem = Math.max(0, state.endsAt - serverNow);
      setSecondsLeft(Math.ceil(rem / 1000));
      setTimePct(Math.max(0, Math.min(100, (rem / totalMs) * 100)));
    };
    tick();
    const tid = window.setInterval(tick, 150);
    return () => window.clearInterval(tid);
  }, [state?.endsAt, state?.phase, state?.qIndex, state?.question?.time]);

  useEffect(() => {
    if (!state || !you) return;

    if (state.status === 'lobby') {
      revealedQRef.current = -1;
      prevRankRef.current = null;
      return;
    }

    if (state.status === 'running' && state.phase === 'reveal' && revealedQRef.current !== state.qIndex) {
      const hasAnswerData =
        typeof state.answer === 'number' || typeof you.answer?.ok === 'boolean';
      if (hasAnswerData) {
        revealedQRef.current = state.qIndex;
        const isCorrectReveal = Boolean(
          you.answer &&
            (you.answer.ok === true ||
              (typeof state.answer === 'number' && you.answer.c === state.answer))
        );
        if (isCorrectReveal) playCorrect();
        else playWrong();

        if (you.rank && prevRankRef.current && you.rank < prevRankRef.current) {
          playLeaderboardChange();
        }
        if (you.rank) prevRankRef.current = you.rank;
      }
    }

    if (state.status === 'ended' && state.runId) {
      exitFullscreenSafely();
      if (endedCelebratedRef.current !== state.runId) {
        endedCelebratedRef.current = state.runId;
        playFanfare();
        launchCelebration();
      }
      if (
        user &&
        profile &&
        state.countsTowardLeaderboard &&
        you.answered > 0 &&
        scoreSavedRunRef.current !== state.runId
      ) {
        scoreSavedRunRef.current = state.runId;
        void recordLiveScoreForPlayer({
          uid: user.uid,
          displayName: profile.displayName || you.name,
          avatar: profile.avatar || you.avatar,
          runId: state.runId,
          quizTitle: state.title,
          score: you.score,
          correctCount: 0,
          totalQuestions: state.total,
        }).catch(() => {});
      }
    }
  }, [state, you, user, profile]);

  const isLiveLocked = Boolean(
    joinedCode && state && (state.status === 'lobby' || state.status === 'running')
  );
  const isLiveExamActive = Boolean(joinedCode && state && state.status === 'running');
  const liveViolationKey = joinedCode ? `welearn_live_viol_${joinedCode}` : undefined;

  const {
    shieldReason,
    violations,
    navWarning,
    enterFullscreen,
    resumeExam,
  } = useExamGuard({
    active: isLiveExamActive,
    lockNavigation: isLiveLocked,
    sessionViolationKey: liveViolationKey,
  });

  useEffect(() => {
    if (kicked) {
      exitFullscreenSafely();
    }
  }, [kicked]);

  function handleJoinSubmit(e: React.FormEvent) {
    e.preventDefault();
    const clean = codeInput.trim().toUpperCase();
    if (!clean) {
      setJoinError('Enter the 6-character live quiz code.');
      return;
    }
    if (!nameInput.trim()) {
      setJoinError('Enter your display name.');
      return;
    }
    void enterFullscreen();
    void connectAndJoin(clean, nameInput, avatar);
  }

  function submitAnswer(choiceIdx: number) {
    if (!state || !socketRef.current || picking || you?.answer) return;
    setPicking(true);
    unlockAudio();
    playTap();
    socketRef.current.emit(
      'player:answer',
      { qIndex: state.qIndex, choice: choiceIdx },
      (res: { ok?: boolean; error?: string }) => {
        setPicking(false);
        if (res?.ok) {
          setYou((prev) => (prev ? { ...prev, answer: { c: choiceIdx } } : prev));
        }
      }
    );
  }

  const topPodium = useMemo(() => (state?.top || []).slice(0, 3), [state?.top]);
  const isMe = (row: LeaderboardRow) =>
    (you?.uid && row.uid && row.uid === you.uid) || (you?.name && row.name === you.name);

  const watermarkLabel = `${you?.name || nameInput || profile?.displayName || ''}${
    profile?.email ? ` · ${profile.email}` : ''
  }`;

  return (
    <>
      <div className="hidden print:block max-w-xl mx-auto p-12 text-center font-bold text-slate-900">
        Printing or capturing live quiz screens is disabled.
      </div>

      <div
        className={`min-h-screen bg-slate-50 flex flex-col ${
          isLiveExamActive ? 'exam-protected relative' : ''
        } ${shieldReason ? 'blur-xl opacity-0 pointer-events-none' : ''}`}
        onContextMenu={isLiveExamActive ? (e) => e.preventDefault() : undefined}
        onDragStart={isLiveExamActive ? (e) => e.preventDefault() : undefined}
      >
        {isLiveExamActive && <ExamWatermark label={watermarkLabel} />}

        {/* Standalone Non-Linking Brand Header — No Navigation to Courses/Home/Admin */}
        <header className="bg-white border-b border-slate-200">
          <div className="max-w-5xl mx-auto px-4 h-16 flex items-center justify-between gap-3">
            <img
              src="/assets/aistudio/welearn-logo-wide_2104f581.svg"
              alt="WeLearn by Aspira"
              className="h-9 w-auto block"
            />
            <div className="flex items-center gap-2">
              {isLiveLocked && (
                <span className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold">
                  <Lock className="w-3.5 h-3.5" />
                  Quiz Locked
                </span>
              )}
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

        <main className="flex-1 flex items-center justify-center px-4 py-8 relative z-10">
          <div className={`w-full ${state?.status === 'running' ? 'max-w-5xl' : 'max-w-2xl'}`}>
            {navWarning && (
              <div
                role="alert"
                className="mb-4 px-4 py-3 rounded-xl bg-rose-600 border border-rose-700 text-white text-xs sm:text-sm font-bold text-center shadow-sm animate-pulse"
              >
                {navWarning}
              </div>
            )}
            {kicked && (
              <div className="mb-4 px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm font-medium text-center">
                You were removed from the session by the host.
              </div>
            )}

          {!joinedCode || !state ? (
            <form
              onSubmit={handleJoinSubmit}
              className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-sm space-y-5"
            >
              <div className="text-center space-y-1">
                <h1 className="font-display text-2xl font-extrabold text-slate-900">
                  Join Live Quiz
                </h1>
                <p className="text-sm text-slate-600">
                  Confirm your name and pick an avatar to enter the lobby.
                </p>
              </div>

              {!paramCode && (
                <label className="block space-y-1.5">
                  <span className="text-sm font-semibold text-slate-700">Live Quiz Code</span>
                  <input
                    type="text"
                    required
                    value={codeInput}
                    onChange={(e) =>
                      setCodeInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8))
                    }
                    placeholder="K7M9P2"
                    className="w-full px-4 py-2.5 rounded-xl border border-slate-300 font-mono text-base font-bold tracking-widest uppercase"
                  />
                </label>
              )}

              <label className="block space-y-1.5">
                <span className="text-sm font-semibold text-slate-700">Your Name</span>
                <input
                  type="text"
                  name="playerName"
                  autoComplete="name"
                  required
                  maxLength={30}
                  value={nameInput}
                  onChange={(e) => {
                    const val = e.target.value;
                    setNameInput(val);
                    try {
                      if (val.trim()) localStorage.setItem('welearn_player_name', val.trim());
                    } catch {
                      // ignore
                    }
                  }}
                  placeholder="Enter your name"
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </label>

              <div className="space-y-2">
                <div className="text-sm font-semibold text-slate-700">Pick Avatar</div>
                <div className="grid grid-cols-8 gap-2">
                  {AVATAR_OPTIONS.map((a) => (
                    <button
                      key={a}
                      type="button"
                      onClick={() => {
                        setAvatar(a);
                        try {
                          localStorage.setItem('welearn_player_avatar', a);
                        } catch {
                          // ignore
                        }
                      }}
                      className={`h-10 rounded-xl text-xl flex items-center justify-center border cursor-pointer ${
                        avatar === a
                          ? 'border-[#2e3890] bg-[#2e3890]/10'
                          : 'border-slate-200 bg-slate-50 hover:bg-slate-100'
                      }`}
                    >
                      {a}
                    </button>
                  ))}
                </div>
              </div>

              {joinError && (
                <div className="px-4 py-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-sm font-medium">
                  {joinError}
                </div>
              )}

              <button
                type="submit"
                className="w-full py-3 rounded-xl bg-[#2e3890] hover:bg-[#232b73] text-white font-semibold text-sm cursor-pointer"
              >
                Enter Lobby
              </button>
            </form>
          ) : state.status === 'lobby' ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-4">
              <div className="text-5xl">{you?.avatar || avatar}</div>
              <h1 className="font-display text-2xl font-extrabold text-slate-900">
                You&apos;re in, {you?.name || nameInput}!
              </h1>
              <p className="text-sm text-slate-600">
                Quiz: <strong>{state.title}</strong> · Code{' '}
                <span className="font-mono font-bold text-[#2e3890]">{state.code}</span>
              </p>
              <div className="inline-block px-4 py-2 rounded-xl bg-slate-100 text-sm font-semibold text-slate-700">
                Waiting for host to start · {state.players} joined
              </div>
            </div>
          ) : state.status === 'running' ? (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
              {/* Left 2 cols: Timer + Question */}
              <div className="lg:col-span-2">
                {state.phase === 'countdown' ? (
                  <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-3">
                    <div className="text-xs font-bold uppercase tracking-wider text-[#e71d2e]">
                      Get Ready
                    </div>
                    <div className="font-display text-6xl font-extrabold text-[#2e3890] tabular-nums">
                      {Math.max(1, secondsLeft)}
                    </div>
                    <p className="text-sm text-slate-600">First question coming up...</p>
                  </div>
                ) : state.phase === 'question' && state.question ? (
                  <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-5">
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-4">
                        <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                          Question {state.qIndex + 1} of {state.total}
                        </span>
                        <span className="font-mono text-lg font-bold px-3 py-1 rounded-lg bg-[#2e3890]/10 text-[#2e3890] tabular-nums">
                          {secondsLeft}s
                        </span>
                      </div>
                      <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full transition-all duration-150 ${
                            secondsLeft <= 5 ? 'bg-[#e71d2e]' : 'bg-[#2e3890]'
                          }`}
                          style={{ width: `${timePct}%` }}
                        />
                      </div>
                    </div>

                    {state.question.image && (
                      <img
                        src={state.question.image}
                        alt="Question visual"
                        className="max-h-56 mx-auto rounded-xl border border-slate-200 object-contain"
                      />
                    )}

                    <h2 className="font-display text-xl sm:text-2xl font-extrabold text-slate-900">
                      {state.question.text}
                    </h2>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {state.question.options.map((opt, oi) => {
                        const pickedThis = you?.answer?.c === oi;
                        const disabled = Boolean(you?.answer) || picking;
                        return (
                          <button
                            key={oi}
                            type="button"
                            disabled={disabled}
                            onClick={() => submitAnswer(oi)}
                            className={`p-4 rounded-xl text-left font-semibold text-sm sm:text-base transition-all flex items-center gap-3 cursor-pointer disabled:cursor-default ${
                              TILE_COLORS[oi % TILE_COLORS.length]
                            } ${
                              you?.answer && !pickedThis ? 'opacity-40' : ''
                            } ${pickedThis ? 'ring-4 ring-slate-900/30' : ''}`}
                          >
                            <span className="w-7 h-7 rounded-lg bg-white/20 font-mono text-xs font-bold flex items-center justify-center shrink-0">
                              {LETTERS[oi]}
                            </span>
                            <span>{opt}</span>
                          </button>
                        );
                      })}
                    </div>

                    {you?.answer && (
                      <div className="text-center text-sm font-semibold text-slate-600">
                        Answer submitted! Waiting for timer...
                      </div>
                    )}
                  </div>
                ) : (
                  /* Reveal phase (only after all online users answered or time is up) */
                  <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 text-center space-y-5">
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                        Question {state.qIndex + 1} of {state.total}
                      </span>
                      <span className="font-mono text-base font-bold px-3 py-1 rounded-lg bg-[#2e3890]/10 text-[#2e3890] tabular-nums">
                        {secondsLeft}s
                      </span>
                    </div>

                    {you?.answer &&
                    (you.answer.ok === true ||
                      (typeof state.answer === 'number' && you.answer.c === state.answer)) ? (
                      <div className="space-y-2">
                        <CheckCircle2 className="w-12 h-12 text-emerald-600 mx-auto" />
                        <h2 className="font-display text-2xl font-extrabold text-emerald-800">
                          Correct!{typeof you.answer.pts === 'number' ? ` +${you.answer.pts} pts` : ''}
                        </h2>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <XCircle className="w-12 h-12 text-rose-600 mx-auto" />
                        <h2 className="font-display text-2xl font-extrabold text-rose-800">
                          {you?.answer ? 'Not quite!' : 'Time up!'}
                        </h2>
                      </div>
                    )}

                    {typeof state.answer === 'number' && state.question && (
                      <div className="px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm font-semibold">
                        Correct Answer: {LETTERS[state.answer]}. {state.question.options[state.answer]}
                      </div>
                    )}

                    {state.explanation && (
                      <p className="text-sm text-slate-600 bg-slate-50 rounded-xl p-3 border border-slate-100">
                        {state.explanation}
                      </p>
                    )}

                    <p className="text-xs font-semibold text-slate-500">
                      {state.nextIsLast ? 'Final leaderboard coming up...' : 'Next question coming up...'}
                    </p>
                  </div>
                )}
              </div>

              {/* Right col: Always-visible Live Leaderboard */}
              <aside className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wider text-[#2e3890]">
                      Live Leaderboard
                    </div>
                    {you && (
                      <div className="text-xs text-slate-600 mt-0.5 tabular-nums">
                        Your Rank: <strong>{you.rank ? `#${you.rank}` : '—'}</strong> ·{' '}
                        <strong>{you.score.toLocaleString()} pts</strong>
                      </div>
                    )}
                  </div>
                </div>

                {!state.top || state.top.length === 0 ? (
                  <p className="text-xs text-slate-500">Waiting for scores...</p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {state.top.map((row) => (
                      <div
                        key={`${row.rank}_${row.name}`}
                        className={`py-2 px-2.5 rounded-lg flex items-center justify-between text-xs ${
                          isMe(row) ? 'bg-[#2e3890]/10 font-bold text-[#2e3890]' : 'text-slate-800'
                        }`}
                      >
                        <span className="truncate pr-2">
                          <span className="font-mono mr-2">#{row.rank}</span>
                          {row.avatar} {row.name} {isMe(row) ? '(You)' : ''}
                        </span>
                        <span className="font-mono font-bold tabular-nums shrink-0">
                          {row.score.toLocaleString()}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </aside>
            </div>
          ) : (
            /* ENDED SCREEN — Live Leaderboard Only, NO Right Answers */
            <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6 text-center animate-winner-pop">
              <div className="text-4xl">{you?.avatar || avatar}</div>
              <div className="space-y-1">
                <div className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                  Quiz Finished
                </div>
                <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900">
                  {state.title}
                </h1>
                {you && (
                  <p className="text-base font-semibold text-[#2e3890] tabular-nums">
                    Final Score: {you.score.toLocaleString()} pts
                    {you.rank ? ` · Rank #${you.rank} of ${you.players}` : ''}
                  </p>
                )}
              </div>

              {topPodium.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-center">
                  {topPodium.map((p, idx) => (
                    <div
                      key={`${p.rank}_${p.name}`}
                      className={`p-4 rounded-xl border space-y-1 ${
                        idx === 0
                          ? 'border-amber-300 bg-amber-50/70'
                          : idx === 1
                          ? 'border-slate-300 bg-slate-50'
                          : 'border-orange-200 bg-orange-50/60'
                      }`}
                    >
                      <div className="text-2xl">{idx === 0 ? '🥇' : idx === 1 ? '🥈' : '🥉'}</div>
                      <div className="text-2xl">{p.avatar}</div>
                      <div className="font-display font-bold text-sm text-slate-900 truncate">
                        {p.name}
                      </div>
                      <div className="font-mono text-xs font-bold text-[#2e3890] tabular-nums">
                        {p.score.toLocaleString()} pts
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {state.top && state.top.length > 0 && (
                <div className="text-left space-y-2">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-500 text-center">
                    Final Leaderboard
                  </div>
                  <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
                    {state.top.map((row) => (
                      <div
                        key={`final_${row.rank}_${row.name}`}
                        className={`px-4 py-2.5 flex items-center justify-between text-xs ${
                          isMe(row) ? 'bg-[#2e3890]/10 font-bold text-[#2e3890]' : 'bg-white text-slate-800'
                        }`}
                      >
                        <span>
                          <span className="font-mono mr-2">#{row.rank}</span>
                          {row.avatar} {row.name} {isMe(row) ? '(You)' : ''}
                        </span>
                        <span className="font-mono font-bold tabular-nums">
                          {row.score.toLocaleString()} pts
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <p className="pt-4 border-t border-slate-100 text-sm font-medium text-slate-600">
                Thanks for Playing! You may close this browser tab now.
              </p>
            </div>
          )}
        </div>
      </main>
    </div>

    <ExamShieldOverlay
      reason={isLiveExamActive ? shieldReason : null}
      violations={violations}
      onResume={() => void resumeExam()}
    />
  </>
  );
};
