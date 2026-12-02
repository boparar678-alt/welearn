import React, { useEffect, useMemo, useState } from 'react';
import { Award, Calendar, ChevronLeft, Crown, Eye, EyeOff, History, Trophy } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  setLeaderboardHidden,
  subscribeLeaderboardHidden,
  subscribeLiveQuizRuns,
  subscribePublicProfiles,
  subscribeScoreEntries,
} from '../lib/dbService';
import {
  formatFyLabel,
  formatQuarterLabel,
  getCurrentPeriod,
  getRecentFyKeys,
  getRecentQuarterKeys,
} from '../lib/periods';
import { canonicalPlayerKey, preferredDisplayName } from '../lib/playerIdentity';
import type {
  LeaderboardHiddenEntry,
  LiveQuizRun,
  PublicProfile,
  ScoreEntry,
} from '../lib/types';

interface AggRow {
  key: string;
  userId: string;
  userIds: string[];
  hasRegisteredProfile: boolean;
  displayName: string;
  avatar: string;
  department: string;
  totalPts: number;
  quizzesCount: number;
}

export const LeaderboardPage: React.FC = () => {
  const { user, profile, isAdmin } = useAuth();
  const currentPeriod = useMemo(() => getCurrentPeriod(), []);

  const [subTab, setSubTab] = useState<'quarter' | 'fy' | 'past'>('quarter');
  const [pastView, setPastView] = useState<'quarter' | 'fy'>('quarter');
  const [selectedQuarter, setSelectedQuarter] = useState(currentPeriod.quarterKey);
  const [selectedFy, setSelectedFy] = useState(currentPeriod.fyKey);
  const [entries, setEntries] = useState<ScoreEntry[]>([]);
  const [liveRuns, setLiveRuns] = useState<LiveQuizRun[]>([]);
  const [profiles, setProfiles] = useState<PublicProfile[]>([]);
  const [hiddenEntries, setHiddenEntries] = useState<LeaderboardHiddenEntry[]>([]);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    const unsubs = [
      subscribeScoreEntries(setEntries, false),
      subscribeLiveQuizRuns(setLiveRuns, false),
      subscribePublicProfiles(setProfiles),
      subscribeLeaderboardHidden(setHiddenEntries),
    ];
    return () => unsubs.forEach((u) => u());
  }, []);

  const profileMap = useMemo(() => {
    const m: Record<string, PublicProfile> = {};
    for (const p of profiles) m[p.uid] = p;
    return m;
  }, [profiles]);

  const { hiddenKeySet, hiddenUidSet } = useMemo(() => {
    const keys = new Set<string>();
    const uids = new Set<string>();
    for (const h of hiddenEntries) {
      if (h.key) keys.add(h.key);
      const canonical = canonicalPlayerKey(h.displayName);
      if (canonical) keys.add(canonical);
      if (h.userId) uids.add(h.userId);
    }
    return { hiddenKeySet: keys, hiddenUidSet: uids };
  }, [hiddenEntries]);

  const quarterOptions = useMemo(() => {
    const set = new Set<string>(getRecentQuarterKeys(8));
    for (const e of entries) {
      if (e.quarterKey) set.add(e.quarterKey);
    }
    return Array.from(set).sort().reverse();
  }, [entries]);

  const fyOptions = useMemo(() => {
    const set = new Set<string>(getRecentFyKeys(4));
    for (const e of entries) {
      if (e.fyKey) set.add(e.fyKey);
    }
    return Array.from(set).sort().reverse();
  }, [entries]);

  function aggregateEntries(filterFn: (e: ScoreEntry) => boolean): AggRow[] {
    const map: Record<string, AggRow> = {};

    for (const e of entries) {
      if (!filterFn(e)) continue;

      const p = profileMap[e.userId];
      const rawName = p?.displayName || e.displayName;
      const groupKey = canonicalPlayerKey(rawName) || e.userId;

      if (hiddenKeySet.has(groupKey) || hiddenUidSet.has(e.userId)) {
        continue;
      }

      if (!map[groupKey]) {
        map[groupKey] = {
          key: groupKey,
          userId: e.userId,
          userIds: [e.userId],
          hasRegisteredProfile: Boolean(p),
          displayName: p?.displayName || preferredDisplayName(rawName),
          avatar: p?.avatar || e.avatar || '🦊',
          department: p?.department || '',
          totalPts: 0,
          quizzesCount: 0,
        };
      } else {
        if (!map[groupKey].userIds.includes(e.userId)) {
          map[groupKey].userIds.push(e.userId);
        }
        if (p && !map[groupKey].hasRegisteredProfile) {
          map[groupKey].hasRegisteredProfile = true;
          map[groupKey].userId = e.userId;
          map[groupKey].displayName = p.displayName;
          map[groupKey].avatar = p.avatar || map[groupKey].avatar;
          map[groupKey].department = p.department || '';
        }
      }
      map[groupKey].totalPts += e.points;
      map[groupKey].quizzesCount += 1;
    }

    return Object.values(map)
      .filter((r) => !r.userIds.some((uid) => hiddenUidSet.has(uid)))
      .sort(
        (a, b) =>
          b.totalPts - a.totalPts ||
          b.quizzesCount - a.quizzesCount ||
          a.displayName.localeCompare(b.displayName)
      );
  }

  const rows: AggRow[] = useMemo(() => {
    if (subTab === 'past') return [];
    return aggregateEntries((e) =>
      subTab === 'quarter' ? e.quarterKey === selectedQuarter : e.fyKey === selectedFy
    );
  }, [entries, profileMap, hiddenKeySet, hiddenUidSet, subTab, selectedQuarter, selectedFy]);

  const pastQuarterRecords = useMemo(() => {
    return quarterOptions
      .filter((q) => q !== currentPeriod.quarterKey)
      .map((q) => ({
        periodKey: q,
        label: formatQuarterLabel(q),
        top3: aggregateEntries((e) => e.quarterKey === q).slice(0, 3),
      }));
  }, [quarterOptions, currentPeriod.quarterKey, entries, profileMap, hiddenKeySet, hiddenUidSet]);

  const pastFyRecords = useMemo(() => {
    return fyOptions
      .filter((fy) => fy !== currentPeriod.fyKey)
      .map((fy) => ({
        periodKey: fy,
        label: formatFyLabel(fy),
        top3: aggregateEntries((e) => e.fyKey === fy).slice(0, 3),
      }));
  }, [fyOptions, currentPeriod.fyKey, entries, profileMap, hiddenKeySet, hiddenUidSet]);

  const visibleLiveRuns = useMemo(() => {
    return liveRuns
      .filter((run) => run.countsTowardLeaderboard !== false)
      .map((run) => {
        const filteredStandings = (run.standings || [])
          .filter((s) => {
            const k = canonicalPlayerKey(s.name);
            return !(hiddenKeySet.has(k) || (s.uid && hiddenUidSet.has(s.uid)));
          })
          .map((s, idx) => ({ ...s, rank: idx + 1 }));
        return { ...run, standings: filteredStandings };
      })
      .filter((run) => run.standings.length > 0);
  }, [liveRuns, hiddenKeySet, hiddenUidSet]);

  async function handleToggleVisibility(params: {
    key: string;
    displayName: string;
    userId?: string;
    hidden: boolean;
  }) {
    setBusyKey(params.key);
    setActionError(null);
    try {
      await setLeaderboardHidden(params);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update visibility.');
    } finally {
      setBusyKey(null);
    }
  }

  const champion = rows[0];
  const isPastQuarter = subTab === 'quarter' && selectedQuarter !== currentPeriod.quarterKey;
  const isPastFy = subTab === 'fy' && selectedFy !== currentPeriod.fyKey;

  const prevQuarterOption = quarterOptions[quarterOptions.indexOf(currentPeriod.quarterKey) + 1];
  const prevFyOption = fyOptions[fyOptions.indexOf(currentPeriod.fyKey) + 1];

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight text-balance">
            Master Leaderboard
          </h1>
          <p className="text-slate-600 text-sm sm:text-base">
            Combined points from all post-video and live quizzes. View live quarterly/yearly standings or browse past winners.
          </p>
        </div>

        <div className="text-xs font-semibold text-slate-600 bg-white border border-slate-200 rounded-xl px-4 py-2.5 shrink-0">
          Current Period: <span className="text-[#2e3890]">{currentPeriod.quarterKey}</span>
        </div>
      </div>

      {actionError && (
        <div className="px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-sm font-medium">
          {actionError}
        </div>
      )}

      {/* Primary Tabs + Period Picker */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-200 pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('quarter')}
            className={`px-4 py-2 rounded-lg text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              subTab === 'quarter'
                ? 'bg-[#2e3890] text-white'
                : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
            }`}
          >
            Quarter
          </button>
          <button
            type="button"
            onClick={() => setSubTab('fy')}
            className={`px-4 py-2 rounded-lg text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              subTab === 'fy'
                ? 'bg-[#2e3890] text-white'
                : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
            }`}
          >
            Financial Year
          </button>
          <button
            type="button"
            onClick={() => setSubTab('past')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              subTab === 'past'
                ? 'bg-[#2e3890] text-white'
                : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
            }`}
          >
            <History className="w-4 h-4" />
            Past Winners &amp; Records
          </button>
        </div>

        {subTab === 'quarter' && (
          <div className="flex flex-wrap items-center gap-2">
            {isPastQuarter ? (
              <button
                type="button"
                onClick={() => setSelectedQuarter(currentPeriod.quarterKey)}
                className="px-3 py-2 rounded-lg border border-[#2e3890] bg-[#2e3890]/5 text-[#2e3890] text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
              >
                Back to Current Quarter
              </button>
            ) : (
              prevQuarterOption && (
                <button
                  type="button"
                  onClick={() => setSelectedQuarter(prevQuarterOption)}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  Previous Quarter
                </button>
              )
            )}
            <select
              value={selectedQuarter}
              onChange={(e) => setSelectedQuarter(e.target.value)}
              aria-label="Select quarter"
              className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-sm font-semibold text-slate-800"
            >
              {quarterOptions.map((q) => (
                <option key={q} value={q}>
                  {formatQuarterLabel(q)}
                  {q === currentPeriod.quarterKey ? ' (Current)' : ' (Past)'}
                </option>
              ))}
            </select>
          </div>
        )}

        {subTab === 'fy' && (
          <div className="flex flex-wrap items-center gap-2">
            {isPastFy ? (
              <button
                type="button"
                onClick={() => setSelectedFy(currentPeriod.fyKey)}
                className="px-3 py-2 rounded-lg border border-[#2e3890] bg-[#2e3890]/5 text-[#2e3890] text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
              >
                Back to Current Year
              </button>
            ) : (
              prevFyOption && (
                <button
                  type="button"
                  onClick={() => setSelectedFy(prevFyOption)}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  Previous Year
                </button>
              )
            )}
            <select
              value={selectedFy}
              onChange={(e) => setSelectedFy(e.target.value)}
              aria-label="Select financial year"
              className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-sm font-semibold text-slate-800"
            >
              {fyOptions.map((fy) => (
                <option key={fy} value={fy}>
                  {formatFyLabel(fy)}
                  {fy === currentPeriod.fyKey ? ' (Current)' : ' (Past)'}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* PAST WINNERS & RECORDS ARCHIVE TAB */}
      {subTab === 'past' ? (
        <div className="space-y-8">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-xl font-bold text-slate-900">
                  Past Period Winners
                </h2>
                <p className="text-sm text-slate-600">
                  Browse past quarterly champions and annual winners, or open any period&apos;s complete standings.
                </p>
              </div>
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl border border-slate-200">
                <button
                  type="button"
                  onClick={() => setPastView('quarter')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                    pastView === 'quarter'
                      ? 'bg-[#2e3890] text-white'
                      : 'text-slate-700 hover:bg-white'
                  }`}
                >
                  Quarterly Winners
                </button>
                <button
                  type="button"
                  onClick={() => setPastView('fy')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                    pastView === 'fy'
                      ? 'bg-[#2e3890] text-white'
                      : 'text-slate-700 hover:bg-white'
                  }`}
                >
                  Yearly Winners
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(pastView === 'quarter' ? pastQuarterRecords : pastFyRecords).map((rec) => {
                const winner = rec.top3[0];
                return (
                  <div
                    key={rec.periodKey}
                    className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
                      <div className="inline-flex items-center gap-2 text-xs font-bold text-slate-700">
                        <Calendar className="w-4 h-4 text-[#2e3890]" />
                        <span>{rec.label}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (pastView === 'quarter') {
                            setSelectedQuarter(rec.periodKey);
                            setSubTab('quarter');
                          } else {
                            setSelectedFy(rec.periodKey);
                            setSubTab('fy');
                          }
                        }}
                        className="text-xs font-semibold text-[#2e3890] hover:underline cursor-pointer whitespace-nowrap shrink-0"
                      >
                        View Full Standings
                      </button>
                    </div>

                    {!winner ? (
                      <p className="text-sm text-slate-500 py-2">
                        No quiz scores recorded for this period.
                      </p>
                    ) : (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between gap-3 bg-amber-50/70 border border-amber-200 rounded-xl p-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="text-2xl shrink-0">{winner.avatar}</span>
                            <div className="min-w-0">
                              <div className="text-[11px] font-bold uppercase text-amber-800">
                                🥇 Champion
                              </div>
                              <div className="font-display font-bold text-slate-900 truncate">
                                {winner.displayName}
                              </div>
                            </div>
                          </div>
                          <div className="font-display font-extrabold text-[#2e3890] tabular-nums shrink-0">
                            {winner.totalPts.toLocaleString()} pts
                          </div>
                        </div>

                        {rec.top3.length > 1 && (
                          <div className="divide-y divide-slate-100 text-xs">
                            {rec.top3.slice(1).map((runner, idx) => (
                              <div
                                key={runner.key}
                                className="py-2 flex items-center justify-between gap-2"
                              >
                                <span className="font-medium text-slate-800 truncate">
                                  {idx === 0 ? '🥈 2.' : '🥉 3.'} {runner.avatar} {runner.displayName}
                                </span>
                                <span className="font-mono font-bold text-slate-700 tabular-nums shrink-0">
                                  {runner.totalPts.toLocaleString()} pts
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Past Completed Quiz Records */}
          <div className="space-y-4">
            <div>
              <h2 className="font-display text-xl font-bold text-slate-900">
                Past Quiz Winners
              </h2>
              <p className="text-sm text-slate-600">
                Top scorers from completed live quiz sessions.
              </p>
            </div>

            {visibleLiveRuns.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-500">
                No completed live quiz runs recorded yet.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {visibleLiveRuns.map((run) => {
                  const top3 = run.standings.slice(0, 3);
                  return (
                    <div
                      key={run.id}
                      className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
                        <div className="min-w-0">
                          <h3 className="font-display font-bold text-slate-900 truncate">
                            {run.title}
                          </h3>
                          <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                            {run.quarterKey} · {run.standings.length} visible participants
                          </div>
                        </div>
                        <Award className="w-5 h-5 text-[#2e3890] shrink-0" />
                      </div>

                      <div className="divide-y divide-slate-100 text-xs">
                        {top3.map((s, idx) => (
                          <div
                            key={`${run.id}_${s.uid}_${idx}`}
                            className="py-2 flex items-center justify-between gap-2"
                          >
                            <span className="font-semibold text-slate-900 truncate">
                              {idx === 0 ? '🥇' : idx === 1 ? '🥈' : '🥉'} {s.avatar} {s.name}
                            </span>
                            <span className="font-mono font-bold text-[#2e3890] tabular-nums shrink-0">
                              {Number(s.score || 0).toLocaleString()} pts
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : (
        <>
          {(isPastQuarter || isPastFy) && (
            <div className="px-4 py-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs sm:text-sm font-medium">
              Viewing past archive record for{' '}
              <strong>
                {subTab === 'quarter' ? formatQuarterLabel(selectedQuarter) : formatFyLabel(selectedFy)}
              </strong>
              .
            </div>
          )}

          {champion && (
            <div className="bg-white border border-amber-200 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
              <div className="flex items-center gap-4">
                <div className="w-14 h-14 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center text-3xl shrink-0">
                  {champion.avatar}
                </div>
                <div className="space-y-0.5">
                  <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-700">
                    <Crown className="w-4 h-4" />
                    {isPastQuarter || isPastFy ? 'Period Winner' : 'Current Leader'}
                  </div>
                  <h2 className="font-display text-xl font-extrabold text-slate-900">
                    {champion.displayName}
                  </h2>
                  <p className="text-xs text-slate-600">
                    {champion.department ? `${champion.department} · ` : ''}
                    {champion.quizzesCount} quizzes scored
                  </p>
                </div>
              </div>

              <div className="text-left sm:text-right">
                <div className="text-xs font-medium text-slate-500">Total Points</div>
                <div className="font-display text-3xl font-extrabold text-[#2e3890] tabular-nums">
                  {champion.totalPts.toLocaleString()}
                </div>
              </div>
            </div>
          )}

          {rows.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-2">
              <Trophy className="w-10 h-10 text-slate-300 mx-auto" />
              <div className="font-display font-bold text-slate-900">
                No points recorded for this period yet
              </div>
              <p className="text-sm text-slate-600">
                Complete a post-video quiz or join a live quiz to appear on the standings.
              </p>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-bold uppercase tracking-wider text-slate-500">
                      <th className="py-3.5 px-4 w-20">Rank</th>
                      <th className="py-3.5 px-4">Learner</th>
                      <th className="py-3.5 px-4 text-right">Quizzes</th>
                      <th className="py-3.5 px-4 text-right">Total Points</th>
                      {isAdmin && <th className="py-3.5 px-4 text-right">Hide Toggle</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {rows.map((r, idx) => {
                      const rank = idx + 1;
                      const isMe = Boolean(
                        user?.uid &&
                          (r.userIds.includes(user.uid) ||
                            (profile && canonicalPlayerKey(profile.displayName) === r.key))
                      );
                      return (
                        <tr
                          key={r.key}
                          className={isMe ? 'bg-[#2e3890]/5 font-medium' : 'hover:bg-slate-50/70'}
                        >
                          <td className="py-3.5 px-4 font-display font-bold tabular-nums text-slate-700">
                            {rank === 1 ? '🥇 1' : rank === 2 ? '🥈 2' : rank === 3 ? '🥉 3' : rank}
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="flex items-center gap-3">
                              <span className="text-xl leading-none">{r.avatar}</span>
                              <div>
                                <div className="font-semibold text-slate-900">
                                  {r.displayName}{' '}
                                  {isMe && <span className="text-xs text-[#2e3890]">(You)</span>}
                                </div>
                                {r.department && (
                                  <div className="text-xs text-slate-500">{r.department}</div>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="py-3.5 px-4 text-right tabular-nums text-slate-600">
                            {r.quizzesCount}
                          </td>
                          <td className="py-3.5 px-4 text-right font-display font-extrabold tabular-nums text-[#2e3890]">
                            {r.totalPts.toLocaleString()}
                          </td>
                          {isAdmin && (
                            <td className="py-3.5 px-4 text-right">
                              <button
                                type="button"
                                disabled={busyKey === r.key}
                                onClick={() =>
                                  void handleToggleVisibility({
                                    key: r.key,
                                    displayName: r.displayName,
                                    userId: r.hasRegisteredProfile ? r.userId : '',
                                    hidden: true,
                                  })
                                }
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                              >
                                <EyeOff className="w-3.5 h-3.5 text-slate-500" />
                                Hide
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {/* Admin-only panel showing hidden participants so Admin can turn OFF hide toggle anytime */}
      {isAdmin && hiddenEntries.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">
              Hidden from Leaderboard ({hiddenEntries.length})
            </h2>
            <p className="text-xs text-slate-600">
              While the hide toggle is ON, their name is hidden and their scores are excluded from all Quarterly &amp; Financial Year leaderboard totals.
            </p>
          </div>

          <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
            {hiddenEntries.map((h) => (
              <div
                key={h.key}
                className="px-4 py-3 flex items-center justify-between gap-3 bg-slate-50/50 text-sm"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-slate-900 truncate">{h.displayName}</div>
                  <div className="text-xs text-slate-500">
                    Excluded from quarterly &amp; yearly leaderboards until restored
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busyKey === h.key}
                  onClick={() =>
                    void handleToggleVisibility({
                      key: h.key,
                      displayName: h.displayName,
                      userId: h.userId,
                      hidden: false,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Eye className="w-3.5 h-3.5" />
                  Turn Off Hide
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
