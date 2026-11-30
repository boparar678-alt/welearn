import React from 'react';
import { BookOpen, ClipboardCheck, Trophy } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

export const LoginPage: React.FC = () => {
  const { signInWithGoogle, authError } = useAuth();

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
            onClick={() => void signInWithGoogle()}
            className="px-4 py-2 text-sm font-semibold text-white bg-[#2e3890] hover:bg-[#232b73] rounded-lg transition-colors cursor-pointer"
          >
            Sign In
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-12">
        <div className="max-w-3xl w-full space-y-10">
          <div className="bg-white border border-slate-200 rounded-2xl p-8 sm:p-10 shadow-sm text-center space-y-6">
            <img
              src="/assets/aistudio/welearn-icon_c70f1296.svg"
              alt="WeLearn Icon"
              className="w-16 h-16 mx-auto"
            />
            <div className="space-y-3">
              <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-slate-900 tracking-tight">
                Aspira Training, Quizzes &amp; Quarterly Champions
              </h1>
              <p className="text-slate-600 text-base sm:text-lg max-w-xl mx-auto leading-relaxed">
                Watch structured training videos, complete post-video assessments, join live team quiz sessions, and climb the quarterly and financial-year leaderboard.
              </p>
            </div>

            {authError && (
              <div
                role="alert"
                className="max-w-lg mx-auto px-4 py-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-sm font-semibold"
              >
                {authError}
              </div>
            )}

            <div className="pt-2 space-y-3">
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                className="inline-flex items-center justify-center gap-3 px-6 py-3.5 text-base font-semibold text-white bg-[#2e3890] hover:bg-[#232b73] rounded-xl shadow-sm transition-colors cursor-pointer"
              >
                <svg className="w-5 h-5 bg-white rounded-full p-0.5" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                  />
                </svg>
                Continue with Google
              </button>
              <p className="text-xs font-medium text-slate-500">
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
