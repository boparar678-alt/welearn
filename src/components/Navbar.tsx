import React from 'react';
import { Link, NavLink } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';

export const Navbar: React.FC = () => {
  const { profile, isHost, signInWithGoogle } = useAuth();

  const linkClass = ({ isActive }: { isActive: boolean }) =>
    `px-1 py-1 text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors ${
      isActive
        ? 'text-[#2e3890] border-[#e71d2e] font-semibold'
        : 'text-slate-600 border-transparent hover:text-slate-900'
    }`;

  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
        <Link to="/courses" className="shrink-0 flex items-center">
          <img
            src="/assets/aistudio/welearn-logo-wide_2104f581.svg"
            alt="WeLearn by Aspira"
            className="h-9 sm:h-10 w-auto block"
          />
        </Link>

        {profile && (
          <nav className="hidden md:flex items-center gap-6" aria-label="Primary navigation">
            <NavLink to="/courses" className={linkClass}>
              Courses
            </NavLink>
            <NavLink to="/quiz" className={linkClass}>
              Quiz
            </NavLink>
            <NavLink to="/leaderboard" className={linkClass}>
              Leaderboard
            </NavLink>
            {isHost && (
              <NavLink to="/admin" className={linkClass}>
                Admin
              </NavLink>
            )}
          </nav>
        )}

        <div className="flex items-center gap-3 shrink-0">
          {profile ? (
            <Link
              to="/profile"
              className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              <span className="text-lg leading-none" aria-hidden="true">
                {profile.avatar}
              </span>
              <span className="text-sm font-semibold text-slate-800 max-w-[130px] truncate">
                {profile.displayName}
              </span>
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => void signInWithGoogle()}
              className="px-4 py-2 text-sm font-semibold text-white bg-[#2e3890] hover:bg-[#232b73] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign In
            </button>
          )}
        </div>
      </div>

      {profile && (
        <nav
          className="md:hidden flex items-center justify-around border-t border-slate-100 px-2 py-1.5 bg-white"
          aria-label="Mobile navigation"
        >
          <NavLink to="/courses" className={linkClass}>
            Courses
          </NavLink>
          <NavLink to="/quiz" className={linkClass}>
            Quiz
          </NavLink>
          <NavLink to="/leaderboard" className={linkClass}>
            Leaderboard
          </NavLink>
          {isHost && (
            <NavLink to="/admin" className={linkClass}>
              Admin
            </NavLink>
          )}
        </nav>
      )}
    </header>
  );
};
