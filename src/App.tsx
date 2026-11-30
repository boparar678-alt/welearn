import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Navbar } from './components/Navbar';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { AdminPage } from './pages/AdminPage';
import { CoursesPage } from './pages/CoursesPage';
import { HostLivePage } from './pages/HostLivePage';
import { LeaderboardPage } from './pages/LeaderboardPage';
import { LessonPage } from './pages/LessonPage';
import { LivePlayPage } from './pages/LivePlayPage';
import { LiveQuizzesPage } from './pages/LiveQuizzesPage';
import { LoginPage } from './pages/LoginPage';
import { ProfilePage } from './pages/ProfilePage';
import { QuizTabPage } from './pages/QuizTabPage';
import { TakeQuizPage } from './pages/TakeQuizPage';

const PortalLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, profile, loading, logout } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-600 text-sm font-medium">
        Loading WeLearn by Aspira...
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  if (profile?.disabled) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4">
        <div className="max-w-md w-full bg-white border border-rose-200 rounded-2xl p-8 text-center space-y-4">
          <h1 className="font-display text-xl font-bold text-slate-900">Account Disabled</h1>
          <p className="text-sm text-slate-600">
            Your WeLearn account has been disabled by an administrator. Contact your HR or training administrator if you believe this is a mistake.
          </p>
          <button
            type="button"
            onClick={() => void logout()}
            className="px-4 py-2 rounded-xl bg-slate-900 text-white text-sm font-semibold cursor-pointer"
          >
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <Navbar />
      <main className="flex-1">{children}</main>
    </div>
  );
};

export const App: React.FC = () => {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            {/* Standalone Live Player Routes (no portal nav bar, no return links) */}
            <Route path="/join" element={<LivePlayPage />} />
            <Route path="/join/:code" element={<LivePlayPage />} />
            <Route path="/play/:code" element={<LivePlayPage />} />

            {/* Live Host Console */}
            <Route
              path="/host/:id"
              element={
                <PortalLayout>
                  <HostLivePage />
                </PortalLayout>
              }
            />

            {/* Main Three-Tab Portal */}
            <Route
              path="/courses"
              element={
                <PortalLayout>
                  <CoursesPage />
                </PortalLayout>
              }
            />
            <Route
              path="/courses/:courseId/lessons/:videoId"
              element={
                <PortalLayout>
                  <LessonPage />
                </PortalLayout>
              }
            />
            <Route
              path="/live"
              element={
                <PortalLayout>
                  <LiveQuizzesPage />
                </PortalLayout>
              }
            />
            <Route
              path="/quiz"
              element={
                <PortalLayout>
                  <QuizTabPage />
                </PortalLayout>
              }
            />
            <Route
              path="/quiz/take/:quizId"
              element={
                <PortalLayout>
                  <TakeQuizPage />
                </PortalLayout>
              }
            />
            <Route
              path="/leaderboard"
              element={
                <PortalLayout>
                  <LeaderboardPage />
                </PortalLayout>
              }
            />
            <Route
              path="/profile"
              element={
                <PortalLayout>
                  <ProfilePage />
                </PortalLayout>
              }
            />
            <Route
              path="/admin"
              element={
                <PortalLayout>
                  <AdminPage />
                </PortalLayout>
              }
            />

            <Route path="*" element={<Navigate to="/courses" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ErrorBoundary>
  );
};

export default App;
