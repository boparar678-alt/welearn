import React, { useEffect, useMemo, useState } from 'react';
import { Crown, Trophy } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { subscribePublicProfiles, subscribeScoreEntries } from '../lib/dbService';
import { formatFyLabel, formatQuarterLabel, getCurrentPeriod } from '../lib/periods';
import { canonicalPlayerKey, preferredDisplayName } from '../lib/playerIdentity';
import type { PublicProfile, ScoreEntry } from '../lib/types';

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
  const { user, profile } = useAuth();
  const currentPeriod = useMemo(() => getCurrentPeriod(), []);

  const [subTab, setSubTab] = useState<'quarter' | 'fy'>('quarter');
  const [selectedQuarter, setSelectedQuarter] = useState(currentPeriod.quarterKey);
  const [selectedFy, setSelectedFy] = useState(currentPeriod.fyKey);
  const [entries, setEntries] = useState<ScoreEntry[]>([]);
  const [profiles, setProfiles] = useState<PublicProfile[]>([]);

  useEffect(() => {
    const unsubs = [
      subscribeScoreEntries(setEntries),
      subscribePublicProfiles(setProfiles),
    ];
    return () => unsubs.forEach((u) => u());
  }, []);

  const profileMap = useMemo(() => {
    const m: Record<string, PublicProfile> = {};
    for (const p of profiles) m[p.uid] = p;
    return m;
  }, [profiles]);

  const quarterOptions = useMemo(() => {
    const set = new Set<string>([currentPeriod.quarterKey]);
    for (const e of entries) {
      if (e.quarterKey) set.add(e.quarterKey);
    }
    return Array.from(set).sort().reverse();
  }, [entries, currentPeriod.quarterKey]);

  const fyOptions = useMemo(() => {
    const set = new Set<string>([currentPeriod.fyKey]);
    for (const e of entries) {
      if (e.fyKey) set.add(e.fyKey);
    }
    return Array.from(set).sort().reverse();
  }, [entries, currentPeriod.fyKey]);

  const rows: AggRow[] = useMemo(() => {
    const map: Record<string, AggRow> = {};

    for (const e of entries) {
      const match =
        subTab === 'quarter'
          ? e.quarterKey === selectedQuarter
          : e.fyKey === selectedFy;
      if (!match) continue;

      const p = profileMap[e.userId];
      const rawName = p?.displayName || e.displayName;
      const groupKey = canonicalPlayerKey(rawName) || e.userId;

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

    return Object.values(map).sort(
      (a, b) =>
        b.totalPts - a.totalPts ||
        b.quizzesCount - a.quizzesCount ||
        a.displayName.localeCompare(b.displayName)
    );
  }, [entries, profileMap, subTab, selectedQuarter, selectedFy]);

  const champion = rows[0];
  const isPastQuarter = subTab === 'quarter' && selectedQuarter !== currentPeriod.quarterKey;
  const isPastFy = subTab === 'fy' && selectedFy !== currentPeriod.fyKey;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
            Master Leaderboard
          </h1>
          <p className="text-slate-600 text-sm sm:text-base">
            Combined points from all post-video and live quizzes. Quarterly standings reset automatically on 1 Apr, 1 Jul, 1 Oct, and 1 Jan (IST).
          </p>
        </div>

        <div className="text-xs font-semibold text-slate-600 bg-white border border-slate-200 rounded-xl px-4 py-2.5 shrink-0">
          Current Period: <span className="text-[#2e3890]">{currentPeriod.quarterKey}</span>
        </div>
      </div>

      {/* Sub-tabs & Period Filter */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('quarter')}
            className={`px-4 py-2 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${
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
            className={`px-4 py-2 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${
              subTab === 'fy'
                ? 'bg-[#2e3890] text-white'
                : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
            }`}
          >
            Financial Year
          </button>
        </div>

        {subTab === 'quarter' ? (
          <select
            value={selectedQuarter}
            onChange={(e) => setSelectedQuarter(e.target.value)}
            aria-label="Select quarter"
            className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-sm font-semibold text-slate-800"
          >
            {quarterOptions.map((q) => (
              <option key={q} value={q}>
                {formatQuarterLabel(q)}
                {q === currentPeriod.quarterKey ? ' (Current)' : ''}
              </option>
            ))}
          </select>
        ) : (
          <select
            value={selectedFy}
            onChange={(e) => setSelectedFy(e.target.value)}
            aria-label="Select financial year"
            className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-sm font-semibold text-slate-800"
          >
            {fyOptions.map((fy) => (
              <option key={fy} value={fy}>
                {formatFyLabel(fy)}
                {fy === currentPeriod.fyKey ? ' (Current)' : ''}
              </option>
            ))}
          </select>
        )}
      </div>

      {champion && (
        <div className="bg-white border border-amber-200 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center text-3xl shrink-0">
              {champion.avatar}
            </div>
            <div className="space-y-0.5">
              <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-700">
                <Crown className="w-4 h-4" />
                {isPastQuarter || isPastFy ? 'Period Champion' : 'Current Leader'}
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
          <div className="font-display font-bold text-slate-900">No points recorded for this period yet</div>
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
                              {r.displayName} {isMe && <span className="text-xs text-[#2e3890]">(You)</span>}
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
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
