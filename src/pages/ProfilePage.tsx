import React, { useEffect, useMemo, useState } from 'react';
import { KeyRound, Lock, LogOut, Save } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { subscribeUserScoreEntries } from '../lib/dbService';
import { getCurrentPeriod } from '../lib/periods';
import { AVATAR_OPTIONS, SOLE_ADMIN_EMAIL, type ScoreEntry } from '../lib/types';

export const ProfilePage: React.FC = () => {
  const { profile, isAdmin, updateMyProfile, changeMyPassword, logout } = useAuth();
  const period = useMemo(() => getCurrentPeriod(), []);

  const [displayName, setDisplayName] = useState(profile?.displayName || '');
  const [department, setDepartment] = useState(profile?.department || '');
  const [avatar, setAvatar] = useState(profile?.avatar || AVATAR_OPTIONS[0]);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwdMessage, setPwdMessage] = useState<string | null>(null);
  const [pwdError, setPwdError] = useState<string | null>(null);
  const [pwdSaving, setPwdSaving] = useState(false);
  const [entries, setEntries] = useState<ScoreEntry[]>([]);

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.displayName);
      setDepartment(profile.department);
      setAvatar(profile.avatar);
    }
  }, [profile]);

  useEffect(() => {
    if (!profile) return;
    const unsub = subscribeUserScoreEntries(profile.uid, setEntries);
    return unsub;
  }, [profile]);

  const stats = useMemo(() => {
    if (!profile) return { qPts: 0, fyPts: 0, myEntries: [] as ScoreEntry[] };
    const myEntries = [...entries].sort(
      (a, b) => Number(b.awardedAt || 0) - Number(a.awardedAt || 0)
    );
    const qPts = myEntries
      .filter((e) => e.quarterKey === period.quarterKey)
      .reduce((s, e) => s + e.points, 0);
    const fyPts = myEntries
      .filter((e) => e.fyKey === period.fyKey)
      .reduce((s, e) => s + e.points, 0);
    return { qPts, fyPts, myEntries };
  }, [entries, profile, period.quarterKey, period.fyKey]);

  if (!profile) return null;

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    setError(null);
    try {
      await updateMyProfile({ displayName, avatar, department });
      setMessage('Profile updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update profile.');
    } finally {
      setSaving(false);
    }
  }

  async function handlePasswordChange(e: React.FormEvent) {
    e.preventDefault();
    setPwdSaving(true);
    setPwdMessage(null);
    setPwdError(null);
    try {
      await changeMyPassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setPwdMessage('Password updated.');
    } catch (err) {
      setPwdError(err instanceof Error ? err.message : 'Could not update password.');
    } finally {
      setPwdSaving(false);
    }
  }

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="w-16 h-16 rounded-2xl bg-white border border-slate-200 flex items-center justify-center text-4xl">
            {profile.avatar}
          </div>
          <div>
            <h1 className="font-display text-2xl font-extrabold text-slate-900">
              {profile.displayName}
            </h1>
            <p className="text-sm text-slate-600">
              {profile.email} · Role: <span className="capitalize font-semibold">{profile.role}</span>
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void logout()}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700 cursor-pointer self-start sm:self-auto"
        >
          <LogOut className="w-4 h-4" />
          Sign Out
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <div className="text-xs font-semibold text-slate-500">
            {period.quarterKey} Points
          </div>
          <div className="font-display text-3xl font-extrabold text-[#2e3890] tabular-nums mt-1">
            {stats.qPts.toLocaleString()}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <div className="text-xs font-semibold text-slate-500">
            {period.fyKey} Points
          </div>
          <div className="font-display text-3xl font-extrabold text-slate-900 tabular-nums mt-1">
            {stats.fyPts.toLocaleString()}
          </div>
        </div>
      </div>

      {isAdmin ? (
        <>
          <form onSubmit={handleSave} className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
            <h2 className="font-display text-lg font-bold text-slate-900">Edit Profile</h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="block space-y-1.5">
                <span className="text-sm font-semibold text-slate-700">Display Name</span>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#2e3890]"
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-sm font-semibold text-slate-700">Department</span>
                <input
                  type="text"
                  maxLength={80}
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  placeholder="e.g. Pathology, Sales, Operations"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#2e3890]"
                />
              </label>
            </div>

            <div className="space-y-2">
              <div className="text-sm font-semibold text-slate-700">Avatar</div>
              <div className="grid grid-cols-8 gap-2 max-w-md">
                {AVATAR_OPTIONS.map((a) => (
                  <button
                    key={a}
                    type="button"
                    onClick={() => setAvatar(a)}
                    className={`h-10 rounded-xl text-xl flex items-center justify-center border transition-colors cursor-pointer ${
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

            {message && (
              <div className="px-4 py-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-medium">
                {message}
              </div>
            )}
            {error && (
              <div className="px-4 py-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-sm font-medium">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#2e3890] hover:bg-[#232b73] text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </form>

          <form onSubmit={handlePasswordChange} className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <h2 className="font-display text-lg font-bold text-slate-900">Change Password</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="block space-y-1.5">
                <span className="text-sm font-semibold text-slate-700">Current Password</span>
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#2e3890]"
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-sm font-semibold text-slate-700">New Password</span>
                <input
                  type="password"
                  required
                  minLength={6}
                  maxLength={128}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="At least 6 characters"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#2e3890]"
                />
              </label>
            </div>

            {pwdMessage && (
              <div className="px-4 py-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-medium">
                {pwdMessage}
              </div>
            )}
            {pwdError && (
              <div className="px-4 py-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-sm font-medium">
                {pwdError}
              </div>
            )}

            <button
              type="submit"
              disabled={pwdSaving}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-semibold cursor-pointer disabled:opacity-50"
            >
              <KeyRound className="w-4 h-4" />
              {pwdSaving ? 'Updating...' : 'Update Password'}
            </button>
          </form>
        </>
      ) : (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-lg font-bold text-slate-900">Account Details</h2>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600 text-xs font-semibold">
              <Lock className="w-3.5 h-3.5" />
              Managed by Administrator
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5">
              <div className="text-xs font-semibold text-slate-500">Full Name</div>
              <div className="font-semibold text-slate-900 mt-0.5">{profile.displayName}</div>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5">
              <div className="text-xs font-semibold text-slate-500">Department</div>
              <div className="font-semibold text-slate-900 mt-0.5">{profile.department || '—'}</div>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5">
              <div className="text-xs font-semibold text-slate-500">Email</div>
              <div className="font-semibold text-slate-900 mt-0.5 truncate">{profile.email}</div>
            </div>
          </div>
          <p className="text-xs text-slate-500">
            Profile updates and password changes are locked once your account is created. Contact your administrator ({SOLE_ADMIN_EMAIL}) if any update is needed.
          </p>
        </div>
      )}


      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="p-5 border-b border-slate-100">
          <h2 className="font-display text-lg font-bold text-slate-900">Your Score History</h2>
        </div>
        {stats.myEntries.length === 0 ? (
          <div className="p-6 text-sm text-slate-500">No quiz scores recorded yet.</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {stats.myEntries.map((e) => (
              <div key={e.id} className="px-5 py-3.5 flex items-center justify-between gap-4 text-sm">
                <div>
                  <div className="font-semibold text-slate-900">{e.sourceTitle}</div>
                  <div className="text-xs text-slate-500">
                    {e.sourceType === 'video_quiz' ? 'Post-Video Quiz' : 'Live Quiz'} · {e.quarterKey} ·{' '}
                    {e.correctCount}/{e.totalQuestions} correct
                  </div>
                </div>
                <div className="font-display font-bold text-[#2e3890] tabular-nums">
                  +{e.points.toLocaleString()} pts
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
