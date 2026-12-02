import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Lock,
  Play,
  Settings,
  Trash2,
} from 'lucide-react';
import { VideoPlayer, extractYouTubeId } from '../components/VideoPlayer';
import { useAuth } from '../contexts/AuthContext';
import {
  deleteCourse,
  saveVideoProgress,
  subscribeCourses,
  subscribeUserQuizAttempts,
  subscribeUserVideoProgress,
  subscribeVideoQuizzes,
  subscribeVideos,
} from '../lib/dbService';
import type { Course, CourseVideo, QuizAttempt, VideoProgress, VideoQuiz } from '../lib/types';

export const CoursesPage: React.FC = () => {
  const { user, isAdmin } = useAuth();
  const [courses, setCourses] = useState<Course[]>([]);
  const [videos, setVideos] = useState<CourseVideo[]>([]);
  const [quizzes, setQuizzes] = useState<VideoQuiz[]>([]);
  const [progressMap, setProgressMap] = useState<Record<string, VideoProgress>>({});
  const [attemptMap, setAttemptMap] = useState<Record<string, QuizAttempt>>({});
  const [loading, setLoading] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [selectedVideoId, setSelectedVideoId] = useState<string>('');
  const [failedThumbs, setFailedThumbs] = useState<Record<string, boolean>>({});
  const [confirmRemoveCourseId, setConfirmRemoveCourseId] = useState<string | null>(null);
  const [removingCourseId, setRemovingCourseId] = useState<string | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const heroRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!user) return;
    const unsubs = [
      subscribeCourses((data) => {
        setCourses(data);
        setLoading(false);
      }, true),
      subscribeVideos(setVideos, true),
      subscribeVideoQuizzes(setQuizzes, true),
      subscribeUserVideoProgress(user.uid, setProgressMap),
      subscribeUserQuizAttempts(user.uid, setAttemptMap),
    ];
    return () => unsubs.forEach((u) => u());
  }, [user]);

  const quizById = useMemo(() => {
    const map: Record<string, VideoQuiz> = {};
    for (const q of quizzes) map[q.id] = q;
    return map;
  }, [quizzes]);

  const courseById = useMemo(() => {
    const map: Record<string, Course> = {};
    for (const c of courses) map[c.id] = c;
    return map;
  }, [courses]);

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

  const orderedPublishedVideos = useMemo(() => {
    const ordered: CourseVideo[] = [];
    for (const c of courses) {
      const list = videosByCourse[c.id] || [];
      for (const v of list) ordered.push(v);
    }
    return ordered;
  }, [courses, videosByCourse]);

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

  const filteredOrderedVideos = useMemo(() => {
    const ordered: CourseVideo[] = [];
    for (const c of filteredCourses) {
      const list = videosByCourse[c.id] || [];
      for (const v of list) ordered.push(v);
    }
    return ordered;
  }, [filteredCourses, videosByCourse]);

  useEffect(() => {
    if (filteredOrderedVideos.length === 0) {
      setSelectedVideoId('');
      return;
    }
    const stillValid = filteredOrderedVideos.some((v) => v.id === selectedVideoId);
    if (!stillValid) {
      const firstPending =
        filteredOrderedVideos.find((v) => !progressMap[v.id]?.completed) ||
        filteredOrderedVideos[0];
      setSelectedVideoId(firstPending.id);
    }
  }, [filteredOrderedVideos, selectedVideoId, progressMap]);

  const activeVideo = useMemo(
    () =>
      filteredOrderedVideos.find((v) => v.id === selectedVideoId) ||
      filteredOrderedVideos[0] ||
      orderedPublishedVideos[0],
    [filteredOrderedVideos, orderedPublishedVideos, selectedVideoId]
  );

  const activeCourse = activeVideo ? courseById[activeVideo.courseId] : undefined;
  const activeCourseVideos = activeCourse ? videosByCourse[activeCourse.id] || [] : [];
  const activeCourseIdx = activeVideo
    ? activeCourseVideos.findIndex((v) => v.id === activeVideo.id)
    : -1;
  const nextVideoInCourse =
    activeCourseIdx >= 0 && activeCourseIdx < activeCourseVideos.length - 1
      ? activeCourseVideos[activeCourseIdx + 1]
      : undefined;

  const activeProgress = activeVideo ? progressMap[activeVideo.id] : undefined;
  const activeCompleted = Boolean(activeProgress?.completed);
  const activeQuiz = activeVideo?.quizId ? quizById[activeVideo.quizId] : undefined;
  const activeAttempt = activeQuiz ? attemptMap[activeQuiz.id] : undefined;

  const totalVideos = orderedPublishedVideos.length;
  const watchedVideos = orderedPublishedVideos.filter((v) => progressMap[v.id]?.completed).length;
  const pendingCoursesCount = courses.filter((c) => {
    const list = videosByCourse[c.id] || [];
    return list.length > 0 && list.some((v) => !progressMap[v.id]?.completed);
  }).length;

  function selectLessonForHero(videoId: string) {
    setSelectedVideoId(videoId);
    heroRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function handleAdminRemoveCourse(courseId: string) {
    setRemovingCourseId(courseId);
    setRemoveError(null);
    try {
      await deleteCourse(courseId);
      setConfirmRemoveCourseId(null);
    } catch (err) {
      setRemoveError(err instanceof Error ? err.message : 'Failed to remove course.');
    } finally {
      setRemovingCourseId(null);
    }
  }

  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-6 py-4 sm:py-8 space-y-5 sm:space-y-8">
      {removeError && (
        <div className="px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-sm font-medium">
          {removeError}
        </div>
      )}
      {/* Page Title & Simple Progress Summary */}
      <div className="flex items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h1 className="font-display text-xl sm:text-3xl font-extrabold text-slate-900 tracking-tight text-balance">
            Video Courses
          </h1>
          <p className="hidden sm:block text-slate-600 text-sm sm:text-base">
            Watch the featured training video below, then complete its assessment to earn points.
          </p>
        </div>

        {totalVideos > 0 && (
          <div className="flex items-center gap-2 sm:gap-3 text-xs sm:text-sm text-slate-600 shrink-0 tabular-nums">
            <span>
              <strong className="text-slate-900">{watchedVideos}</strong>/{totalVideos} watched
            </span>
            {pendingCoursesCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-[#e71d2e]">
                  {pendingCoursesCount} pending
                </span>
              </>
            )}
          </div>
        )}
      </div>

      {/* Category Filter Buttons (Only shown when there is more than 1 category) */}
      {categories.length > 2 && (
        <div className="flex flex-wrap items-center gap-2">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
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
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-slate-500">
          Loading courses...
        </div>
      ) : filteredCourses.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-4">
          <BookOpen className="w-10 h-10 text-slate-400 mx-auto" />
          <div className="space-y-1">
            <h2 className="font-display text-lg font-bold text-slate-900">No published courses yet</h2>
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              Video courses published by your training administrators will appear here.
            </p>
          </div>
          {isAdmin && (
            <Link
              to="/admin?tab=courses"
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#2e3890] hover:bg-[#232b73] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Settings className="w-4 h-4" />
              Add Your First Video Course
            </Link>
          )}
        </div>
      ) : (
        <>
          {/* HERO VIDEO PLAYER + HEADING & DESCRIPTION BELOW */}
          {activeVideo && (
            <section
              ref={heroRef}
              className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs"
            >
              <div className="p-3 sm:p-6 pb-0">
                <VideoPlayer
                  key={activeVideo.id}
                  videoUrl={activeVideo.videoUrl}
                  title={activeVideo.title}
                  initialWatchedSeconds={activeProgress?.watchedSeconds ?? 0}
                  initialCompleted={activeCompleted}
                  onProgress={(payload) => {
                    if (!user) return;
                    void saveVideoProgress({
                      uid: user.uid,
                      courseId: activeVideo.courseId,
                      videoId: activeVideo.id,
                      ...payload,
                    });
                  }}
                />
              </div>

              {/* Heading, Metadata & Description directly BELOW the Hero Video */}
              <div className="p-4 sm:p-7 space-y-3 sm:space-y-4">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-slate-500">
                  <span className="font-semibold text-[#2e3890]">
                    {activeCourse?.title || 'Training Course'}
                  </span>
                  {activeCourse?.category && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{activeCourse.category}</span>
                    </>
                  )}
                  {activeVideo.durationLabel && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{activeVideo.durationLabel}</span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span className={activeCompleted ? 'text-emerald-700 font-semibold' : 'text-slate-600'}>
                    {activeCompleted ? 'Watched' : `${activeProgress?.percentWatched ?? 0}% watched`}
                  </span>
                </div>

                <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
                  <div className="space-y-1.5 max-w-3xl">
                    <h2 className="font-display text-lg sm:text-2xl font-extrabold text-slate-900 tracking-tight text-balance">
                      {activeVideo.title}
                    </h2>
                    <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
                      {activeVideo.description ||
                        activeCourse?.description ||
                        'Watch at least 90% of this video lesson to unlock its post-video assessment.'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                    {activeQuiz &&
                      (activeAttempt ? (
                        <Link
                          to={`/quiz/take/${activeQuiz.id}`}
                          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100 transition-colors whitespace-nowrap shrink-0"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          Assessment Completed ({activeAttempt.score}/{activeAttempt.maxScore})
                        </Link>
                      ) : activeCompleted ? (
                        <Link
                          to={`/quiz/take/${activeQuiz.id}`}
                          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold bg-[#e71d2e] hover:bg-[#c81625] text-white transition-colors whitespace-nowrap shrink-0"
                        >
                          <ClipboardCheck className="w-4 h-4" />
                          Take Post-Video Quiz
                        </Link>
                      ) : (
                        <span className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-medium bg-slate-100 text-slate-600 border border-slate-200 whitespace-nowrap shrink-0">
                          <Lock className="w-4 h-4" />
                          Watch 90% to Unlock Quiz
                        </span>
                      ))}

                    {nextVideoInCourse && (
                      <button
                        type="button"
                        onClick={() => selectLessonForHero(nextVideoInCourse.id)}
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-semibold border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        Next Lesson
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* OTHER LESSONS / COURSES (excluding activeVideo so no video ever renders twice) */}
          <div className="space-y-6 sm:space-y-8">
            {filteredCourses.map((course) => {
              const list = videosByCourse[course.id] || [];
              const otherVideos = list.filter((v) => v.id !== activeVideo?.id);
              const doneCount = list.filter((v) => progressMap[v.id]?.completed).length;
              const coursePending = list.length > 0 && doneCount < list.length;

              // If the only video in this course is already playing in the Hero above,
              // don't render a duplicate video section for regular users.
              if (otherVideos.length === 0 && !isAdmin && list.length > 0) {
                return null;
              }

              return (
                <section key={course.id} className="space-y-3 sm:space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 border-b border-slate-200 pb-2.5">
                    <div className="space-y-0.5">
                      <div className="text-xs font-semibold text-[#2e3890]">
                        {course.category || 'Training'}
                        <span aria-hidden="true"> · </span>
                        <span className={coursePending ? 'text-[#e71d2e]' : 'text-emerald-700'}>
                          {list.length === 0
                            ? 'No videos yet'
                            : coursePending
                            ? `${list.length - doneCount} pending`
                            : 'Course completed'}
                        </span>
                        <span aria-hidden="true"> · </span>
                        <span className="text-slate-500 tabular-nums">
                          {doneCount}/{list.length} watched
                        </span>
                      </div>
                      <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900">
                        {course.title}
                      </h2>
                    </div>

                    {isAdmin && (
                      <div className="flex items-center gap-2 shrink-0">
                        {confirmRemoveCourseId === course.id ? (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={removingCourseId === course.id}
                              onClick={() => void handleAdminRemoveCourse(course.id)}
                              className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                            >
                              {removingCourseId === course.id ? 'Removing...' : 'Confirm Remove'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmRemoveCourseId(null)}
                              className="px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmRemoveCourseId(course.id)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold cursor-pointer whitespace-nowrap"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Remove Course
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {list.length === 0 ? (
                    <div className="bg-white border border-slate-200 rounded-xl p-5 text-sm text-slate-500">
                      No video lessons have been added to this course yet.
                    </div>
                  ) : otherVideos.length === 0 ? null : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-5">
                      {otherVideos.map((video) => {
                        const idx = list.findIndex((item) => item.id === video.id);
                        const prog = progressMap[video.id];
                        const watched = Boolean(prog?.completed);
                        const pct = prog?.percentWatched ?? 0;
                        const linkedQuiz = video.quizId ? quizById[video.quizId] : undefined;
                        const attempt = linkedQuiz ? attemptMap[linkedQuiz.id] : undefined;
                        const ytId = extractYouTubeId(video.videoUrl);
                        const thumbUrl = ytId
                          ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`
                          : null;
                        const thumbBroken = failedThumbs[video.id];

                        return (
                          <article
                            key={video.id}
                            className="bg-white border border-slate-200 hover:border-slate-300 rounded-2xl overflow-hidden flex flex-row md:flex-col transition-all"
                          >
                            {/* Compact thumbnail on left on mobile; full top thumbnail on md+ */}
                            <button
                              type="button"
                              onClick={() => selectLessonForHero(video.id)}
                              className="relative w-36 shrink-0 md:w-full aspect-video bg-slate-900 overflow-hidden group cursor-pointer text-left block"
                            >
                              {thumbUrl && !thumbBroken ? (
                                <img
                                  src={thumbUrl}
                                  alt={video.title}
                                  referrerPolicy="no-referrer"
                                  onError={() =>
                                    setFailedThumbs((prev) => ({ ...prev, [video.id]: true }))
                                  }
                                  className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                                />
                              ) : !ytId ? (
                                <video
                                  src={`${video.videoUrl}#t=0.5`}
                                  preload="metadata"
                                  muted
                                  playsInline
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <div className="w-full h-full bg-gradient-to-br from-[#2e3890] to-slate-900 flex items-center justify-center">
                                  <Play className="w-8 h-8 text-white/70" />
                                </div>
                              )}

                              <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />

                              <span className="absolute inset-0 flex items-center justify-center">
                                <span className="w-9 h-9 md:w-12 md:h-12 rounded-full bg-white/95 text-[#2e3890] flex items-center justify-center shadow-md group-hover:scale-105 transition-transform">
                                  <Play className="w-4 h-4 md:w-5 md:h-5 fill-current ml-0.5" />
                                </span>
                              </span>

                              <div className="hidden md:flex absolute top-3 left-3 right-3 items-center justify-between gap-2 text-xs font-semibold text-white">
                                <span className="px-2 py-0.5 rounded bg-black/65 backdrop-blur-xs tabular-nums">
                                  Lesson {idx + 1}
                                  {video.durationLabel ? ` · ${video.durationLabel}` : ''}
                                </span>
                                {watched ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-600 text-white">
                                    <CheckCircle2 className="w-3 h-3" />
                                    Watched
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded bg-[#e71d2e] text-white">
                                    Pending
                                  </span>
                                )}
                              </div>

                              <div className="absolute bottom-0 inset-x-0 h-1 bg-white/25">
                                <div
                                  className={`h-full ${watched ? 'bg-emerald-500' : 'bg-[#e71d2e]'}`}
                                  style={{ width: `${watched ? 100 : pct}%` }}
                                />
                              </div>
                            </button>

                            {/* Heading & Description cleanly below (md+) or beside (mobile) */}
                            <div className="p-3 md:p-4 flex-1 min-w-0 flex flex-col justify-between gap-2 md:gap-3">
                              <div className="space-y-1">
                                <div className="md:hidden text-[11px] font-semibold text-slate-500 tabular-nums">
                                  Lesson {idx + 1}
                                  {video.durationLabel ? ` · ${video.durationLabel}` : ''}
                                  <span aria-hidden="true"> · </span>
                                  <span className={watched ? 'text-emerald-700' : 'text-[#e71d2e]'}>
                                    {watched ? 'Watched' : 'Pending'}
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => selectLessonForHero(video.id)}
                                  className="font-display font-bold text-sm md:text-base text-slate-900 hover:text-[#2e3890] text-left cursor-pointer line-clamp-2"
                                >
                                  {video.title}
                                </button>
                                <p className="hidden md:line-clamp-2 text-xs sm:text-sm text-slate-600">
                                  {video.description || 'Watch lesson video and complete the attached quiz.'}
                                </p>
                              </div>

                              <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
                                <span className="text-slate-500 tabular-nums">
                                  {watched ? '100%' : `${pct}%`}
                                  {linkedQuiz ? ` · ${linkedQuiz.questions.length} Qs` : ''}
                                </span>

                                {linkedQuiz ? (
                                  attempt ? (
                                    <Link
                                      to={`/quiz/take/${linkedQuiz.id}`}
                                      className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:underline whitespace-nowrap shrink-0"
                                    >
                                      <CheckCircle2 className="w-3.5 h-3.5" />
                                      {attempt.score}/{attempt.maxScore}
                                    </Link>
                                  ) : watched ? (
                                    <Link
                                      to={`/quiz/take/${linkedQuiz.id}`}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#e71d2e] text-white font-semibold hover:bg-[#c81625] whitespace-nowrap shrink-0"
                                    >
                                      Take Quiz
                                    </Link>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 text-slate-500 whitespace-nowrap shrink-0">
                                      <Lock className="w-3.5 h-3.5" />
                                      Locked
                                    </span>
                                  )
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => selectLessonForHero(video.id)}
                                    className="font-semibold text-[#2e3890] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                                  >
                                    Play
                                  </button>
                                )}
                              </div>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};
