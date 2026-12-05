import React, { useEffect, useState } from 'react';
import { BookOpen, ClipboardCheck, Info, Lock, Mail, Trophy, User } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

export const LoginPage: React.FC = () => {
  const { signInWithEmail, registerWithEmail, authError, hasUsers, storageMode } = useAuth();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [didAutoSelectRegister, setDidAutoSelectRegister] = useState(false);
  const [email, setEmail] = useState(() => {
    try {
      return localStorage.getItem('welearn_last_email') || '';
    } catch {
      return '';
    }
  });
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [displayName, setDisplayName] = useState(() => {
    try {
      return localStorage.getItem('welearn_player_name') || '';
    } catch {
      return '';
    }
  });
  const [department, setDepartment] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (hasUsers === false && !didAutoSelectRegister) {
      setMode('register');
      setDidAutoSelectRegister(true);
    }
  }, [hasUsers, didAutoSelectRegister]);

  const activeError = localError || authError;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLocalError(null);
    if (mode === 'register') {
      if (!displayName.trim()) {
        setLocalError('Please enter your full name.');
        return;
      }
      if (password.length < 6) {
        setLocalError('Password must be at least 6 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setLocalError('Passwords do not match.');
        return;
      }
    }
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await signInWithEmail(email, password);
      } else {
        await registerWithEmail({
          email,
          password,
          displayName,
          department,
        });
      }
    } catch {
      // Error surfaced via authError
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-between">
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <img
            src="/assets/aistudio/welearn-logo-wide_2104f581.svg"
            alt="WeLearn by Aspira"
            className="h-9 sm:h-10 w-auto block"
          />
          <button
            type="button"
            onClick={() => {
              setLocalError(null);
              setMode(mode === 'login' ? 'register' : 'login');
            }}
            className="px-4 py-2 text-sm font-semibold text-white bg-[#2e3890] hover:bg-[#232b73] rounded-lg transition-colors cursor-pointer"
          >
            {mode === 'login' ? 'Create Account' : 'Sign In'}
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-10">
        <div className="max-w-3xl w-full space-y-8">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-10 shadow-sm space-y-6">
            <div className="text-center space-y-3">
              <img
                src="/assets/aistudio/welearn-icon_c70f1296.svg"
                alt="WeLearn Icon"
                className="w-14 h-14 mx-auto"
              />
              <h1 className="font-display text-2xl sm:text-4xl font-extrabold text-slate-900 tracking-tight">
                Aspira Training, Quizzes &amp; Quarterly Champions
              </h1>
              <p className="text-slate-600 text-sm sm:text-base max-w-xl mx-auto leading-relaxed">
                Watch structured training videos, complete post-video assessments, join live team quiz sessions, and climb the quarterly and financial-year leaderboard.
              </p>
            </div>

            <div className="max-w-md mx-auto space-y-5">
              <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100 border border-slate-200">
                <button
                  type="button"
                  onClick={() => {
                    setLocalError(null);
                    setMode('login');
                  }}
                  className={`py-2 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${
                    mode === 'login'
                      ? 'bg-white text-[#2e3890] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLocalError(null);
                    setMode('register');
                  }}
                  className={`py-2 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${
                    mode === 'register'
                      ? 'bg-white text-[#2e3890] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Create Account
                </button>
              </div>

              {hasUsers === false && (
                <div className="px-4 py-3 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-950 text-xs sm:text-sm flex items-start gap-2.5 text-left">
                  <Info className="w-4 h-4 text-[#2e3890] shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-semibold">Fresh Preview Database (0 accounts)</p>
                    <p className="text-indigo-900/90 leading-relaxed">
                      {storageMode === 'file'
                        ? 'This preview uses its own local database separate from your live Render site, so your live password is not stored here yet. Create your account below to sign in and preview.'
                        : 'No accounts exist in this database yet. Create your account below to get started.'}
                    </p>
                  </div>
                </div>
              )}

              {activeError && (
                <div
                  role="alert"
                  className="px-4 py-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-sm font-semibold space-y-1 text-left"
                >
                  <p>{activeError}</p>
                  {hasUsers === false && mode === 'login' && (
                    <p className="text-xs font-medium text-rose-800">
                      No accounts exist in this database yet — switch to{' '}
                      <button
                        type="button"
                        onClick={() => {
                          setLocalError(null);
                          setMode('register');
                        }}
                        className="underline font-bold cursor-pointer"
                      >
                        Create Account
                      </button>{' '}
                      first.
                    </p>
                  )}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-3.5 text-left">
                {mode === 'register' && (
                  <>
                    <label className="block space-y-1">
                      <span className="text-xs font-semibold text-slate-700">Full Name</span>
                      <div className="relative">
                        <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          name="displayName"
                          autoComplete="name"
                          required
                          maxLength={80}
                          value={displayName}
                          onChange={(e) => setDisplayName(e.target.value)}
                          placeholder="e.g. Ajay Kumar"
                          className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#2e3890]"
                        />
                      </div>
                    </label>
                    <label className="block space-y-1">
                      <span className="text-xs font-semibold text-slate-700">
                        Department <span className="text-slate-400 font-normal">(optional)</span>
                      </span>
                      <input
                        type="text"
                        maxLength={80}
                        value={department}
                        onChange={(e) => setDepartment(e.target.value)}
                        placeholder="e.g. Pathology, Sales, Operations"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#2e3890]"
                      />
                    </label>
                  </>
                )}

                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-700">Official Aspira Email</span>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      name="email"
                      required
                      autoComplete={mode === 'login' ? 'username' : 'email'}
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@aspiradiagnostics.com"
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#2e3890]"
                    />
                  </div>
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-700">Password</span>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="password"
                      required
                      minLength={6}
                      maxLength={128}
                      autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={mode === 'login' ? 'Enter your password' : 'At least 6 characters'}
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#2e3890]"
                    />
                  </div>
                </label>

                {mode === 'register' && (
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-slate-700">Confirm Password</span>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="password"
                        required
                        minLength={6}
                        maxLength={128}
                        autoComplete="new-password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Re-enter password"
                        className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#2e3890]"
                      />
                    </div>
                  </label>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-3 rounded-xl text-sm font-semibold text-white bg-[#2e3890] hover:bg-[#232b73] transition-colors cursor-pointer disabled:opacity-50"
                >
                  {submitting
                    ? mode === 'login'
                      ? 'Signing in...'
                      : 'Creating account...'
                    : mode === 'login'
                      ? 'Sign In'
                      : 'Create Account'}
                </button>
              </form>

              <p className="text-xs font-medium text-slate-500 text-center">
                Please use the official email provided by Aspira Diagnostics (<span className="font-semibold text-slate-700">@aspiradiagnostics.com</span>) only.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
              <div className="w-10 h-10 rounded-lg bg-[#2e3890]/10 text-[#2e3890] flex items-center justify-center">
                <BookOpen className="w-5 h-5" />
              </div>
              <h2 className="font-display font-bold text-slate-900">Video Courses</h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                Ordered training modules that unlock post-video quizzes automatically once watched.
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
              <div className="w-10 h-10 rounded-lg bg-[#e71d2e]/10 text-[#e71d2e] flex items-center justify-center">
                <ClipboardCheck className="w-5 h-5" />
              </div>
              <h2 className="font-display font-bold text-slate-900">Post-Video &amp; Live Quizzes</h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                Complete assigned assessments or join live 6-character code sessions in real time.
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
              <div className="w-10 h-10 rounded-lg bg-amber-500/10 text-amber-600 flex items-center justify-center">
                <Trophy className="w-5 h-5" />
              </div>
              <h2 className="font-display font-bold text-slate-900">Quarterly &amp; FY Rankings</h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                Fresh quarterly leaderboards every 1 Apr, 1 Jul, 1 Oct, and 1 Jan IST with archived winners.
              </p>
            </div>
          </div>
        </div>
      </main>

      <footer className="py-5 text-center text-xs text-slate-500">
        WeLearn by Aspira Diagnostics
      </footer>
    </div>
  );
};
