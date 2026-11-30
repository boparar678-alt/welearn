import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, CheckCircle2, ClipboardCheck, Lock, PlayCircle, Settings } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  subscribeCourses,
  subscribeUserQuizAttempts,
  subscribeUserVideoProgress,
  subscribeVideoQuizzes,
  subscribeVideos,
} from '../lib/dbService';
import type { Course, CourseVideo, QuizAttempt, VideoProgress, VideoQuiz } from '../lib/types';

export const CoursesPage: React.FC = () => {
  const { firebaseUser, isAdmin } = useAuth();
  const [courses, setCourses] = useState<Course[]>([]);
  const [videos, setVideos] = useState<CourseVideo[]>([]);
  const [quizzes, setQuizzes] = useState<VideoQuiz[]>([]);
  const [progressMap, setProgressMap] = useState<Record<string, VideoProgress>>({});
  const [attemptMap, setAttemptMap] = useState<Record<string, QuizAttempt>>({});
  const [loading, setLoading] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState('All');

  useEffect(() => {
    if (!firebaseUser) return;
    const unsubs = [
      subscribeCourses((data) => {
        setCourses(data);
        setLoading(false);
      }, true),
      subscribeVideos(setVideos, true),
      subscribeVideoQuizzes(setQuizzes, true),
      subscribeUserVideoProgress(firebaseUser.uid, setProgressMap),
      subscribeUserQuizAttempts(firebaseUser.uid, setAttemptMap),
    ];
    return () => unsubs.forEach((u) => u());
  }, [firebaseUser]);

  const quizById = useMemo(() => {
    const map: Record<string, VideoQuiz> = {};
    for (const q of quizzes) map[q.id] = q;
    return map;
  }, [quizzes]);

  const videosByCourse = useMemo(() => {
    const map: Record<string, CourseVideo[]> = {};
    for (const v of videos) {
      if (!map[v.courseId]) map[v.courseId] = [];
      map[v.courseId].push(v);
    }
    for (const key of Object.keys(map)) {
      map[key].sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0));
    }
    return map;
  }, [videos]);

  const categories = useMemo(() => {
    const set = new Set<string>(['All']);
    for (const c of courses) {
      if (c.category) set.add(c.category);
    }
    return Array.from(set);
  }, [courses]);

  const filteredCourses = useMemo(() => {
    if (selectedCategory === 'All') return courses;
    return courses.filter((c) => c.category === selectedCategory);
  }, [courses, selectedCategory]);

  const totalVideos = videos.length;
  const watchedVideos = videos.filter((v) => progressMap[v.id]?.completed).length;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
            Training Courses
          </h1>
          <p className="text-slate-600 text-sm sm:text-base">
            Watch each lesson through to at least 90% to unlock its post-video quiz and earn leaderboard points.
          </p>
        </div>

        <div className="flex items-center gap-4 bg-white border border-slate-200 rounded-xl px-4 py-2.5 shrink-0">
          <div className="text-right">
            <div className="text-xs font-medium text-slate-500">Lessons Completed</div>
            <div className="font-display text-lg font-bold text-[#2e3890] tabular-nums">
              {watchedVideos} / {totalVideos}
            </div>
          </div>
        </div>
      </div>

      {categories.length > 2 && (
        <div className="flex flex-wrap items-center gap-2">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold border transition-colors cursor-pointer ${
                selectedCategory === cat
                  ? 'bg-[#2e3890] text-white border-[#2e3890]'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      )}

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-slate-500">
          Loading courses...
        </div>
      ) : filteredCourses.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-4">
          <BookOpen className="w-10 h-10 text-slate-400 mx-auto" />
          <div className="space-y-1">
            <h2 className="font-display text-lg font-bold text-slate-900">No published courses yet</h2>
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              Courses and video lessons published by your training administrators will appear here.
            </p>
          </div>
          {isAdmin && (
            <Link
              to="/admin?tab=courses"
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#2e3890] hover:bg-[#232b73] rounded-lg transition-colors"
            >
              <Settings className="w-4 h-4" />
              Create Your First Course
            </Link>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          {filteredCourses.map((course) => {
            const list = videosByCourse[course.id] || [];
            const doneCount = list.filter((v) => progressMap[v.id]?.completed).length;

            return (
              <section
                key={course.id}
                className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs"
              >
                <div className="p-6 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="text-xs font-semibold uppercase tracking-wider text-[#2e3890]">
                      {course.category || 'Training'}
                    </div>
                    <h2 className="font-display text-xl font-bold text-slate-900">
                      {course.title}
                    </h2>
                    {course.description && (
                      <p className="text-sm text-slate-600 max-w-3xl">{course.description}</p>
                    )}
                  </div>
                  <div className="text-sm font-semibold text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2 shrink-0 tabular-nums">
                    {doneCount} / {list.length} lessons watched
                  </div>
                </div>

                {list.length === 0 ? (
                  <div className="p-6 text-sm text-slate-500">
                    No video lessons have been published in this course yet.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {list.map((video, idx) => {
                      const prog = progressMap[video.id];
                      const watched = Boolean(prog?.completed);
                      const pct = prog?.percentWatched ?? 0;
                      const linkedQuiz = video.quizId ? quizById[video.quizId] : undefined;
                      const attempt = linkedQuiz ? attemptMap[linkedQuiz.id] : undefined;

                      return (
                        <div
                          key={video.id}
                          className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
                        >
                          <div className="flex items-start gap-4 min-w-0">
                            <div
                              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 font-display font-bold text-sm ${
                                watched
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : 'bg-[#2e3890]/10 text-[#2e3890]'
                              }`}
                            >
                              {watched ? <CheckCircle2 className="w-5 h-5" /> : idx + 1}
                            </div>
                            <div className="min-w-0 space-y-1">
                              <Link
                                to={`/courses/${course.id}/lessons/${video.id}`}
                                className="font-display font-bold text-slate-900 hover:text-[#2e3890] transition-colors block truncate"
                              >
                                {video.title}
                              </Link>
                              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                                {video.durationLabel && <span>{video.durationLabel}</span>}
                                <span className="tabular-nums">
                                  {watched ? 'Video completed' : `${pct}% watched`}
                                </span>
                                {linkedQuiz && (
                                  <span className="text-slate-700 font-medium">
                                    Quiz: {linkedQuiz.questions.length} Qs
                                    {attempt ? ` · Scored ${attempt.score}/${attempt.maxScore}` : ''}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                            <Link
                              to={`/courses/${course.id}/lessons/${video.id}`}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-semibold border border-slate-200 bg-white text-slate-800 hover:bg-slate-50 transition-colors"
                            >
                              <PlayCircle className="w-4 h-4 text-[#2e3890]" />
                              {watched ? 'Rewatch Video' : 'Watch Lesson'}
                            </Link>

                            {linkedQuiz && (
                              attempt ? (
                                <Link
                                  to={`/quiz/take/${linkedQuiz.id}`}
                                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100 transition-colors"
                                >
                                  <CheckCircle2 className="w-4 h-4" />
                                  View Score
                                </Link>
                              ) : watched ? (
                                <Link
                                  to={`/quiz/take/${linkedQuiz.id}`}
                                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-semibold bg-[#e71d2e] text-white hover:bg-[#c81625] transition-colors"
                                >
                                  <ClipboardCheck className="w-4 h-4" />
                                  Take Quiz
                                </Link>
                              ) : (
                                <span className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium bg-slate-100 text-slate-500 border border-slate-200">
                                  <Lock className="w-4 h-4" />
                                  Watch to Unlock Quiz
                                </span>
                              )
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
};
