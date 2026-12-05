import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import * as XLSX from 'xlsx';
import {
  BookOpen,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  KeyRound,
  Radio,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
  Users,
  Video,
} from 'lucide-react';
import { LiveQuizDashboard } from '../components/LiveQuizDashboard';
import { BLANK_QUESTION, QuestionEditorList } from '../components/QuestionEditorList';
import { useAuth } from '../contexts/AuthContext';
import {
  allowVideoQuizRetake,
  createCourse,
  createVideo,
  deleteCourse,
  deleteVideo,
  exportServerBackup,
  fetchUsersForAdmin,
  importServerBackup,
  resetUserPasswordByAdmin,
  saveVideoQuiz,
  setLeaderboardHidden,
  subscribeCourses,
  subscribeLeaderboardHidden,
  subscribePublicProfiles,
  subscribeScoreEntries,
  subscribeVideoQuizzes,
  subscribeVideos,
  updateCourse,
  updateUserRoleAndStatus,
  updateVideo,
} from '../lib/dbService';
import { parseFile } from '../lib/parseQuestions';
import { canonicalPlayerKey, preferredDisplayName } from '../lib/playerIdentity';
import {
  isSoleAdminEmail,
  SOLE_ADMIN_EMAIL,
  type Course,
  type CourseVideo,
  type LeaderboardHiddenEntry,
  type PublicProfile,
  type QuizQuestion,
  type ScoreEntry,
  type UserRole,
  type VideoQuiz,
} from '../lib/types';

type AdminTab = 'live' | 'courses' | 'results' | 'users';

export const AdminPage: React.FC = () => {
  const { user, isAdmin } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialTab = (searchParams.get('tab') as AdminTab) || 'live';
  const [tab, setTab] = useState<AdminTab>(
    !isAdmin && initialTab !== 'live' ? 'live' : initialTab
  );

  useEffect(() => {
    if (!isAdmin && tab !== 'live') setTab('live');
  }, [isAdmin, tab]);

  function changeTab(next: AdminTab) {
    setTab(next);
    setSearchParams({ tab: next });
  }

  const [courses, setCourses] = useState<Course[]>([]);
  const [videos, setVideos] = useState<CourseVideo[]>([]);
  const [videoQuizzes, setVideoQuizzes] = useState<VideoQuiz[]>([]);
  const [scoreEntries, setScoreEntries] = useState<ScoreEntry[]>([]);
  const [publicProfiles, setPublicProfiles] = useState<PublicProfile[]>([]);
  const [hiddenEntries, setHiddenEntries] = useState<LeaderboardHiddenEntry[]>([]);
  const [emailMap, setEmailMap] = useState<Record<string, string>>({});
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  useEffect(() => {
    if (!isAdmin) return;
    const unsubs = [
      subscribeCourses(setCourses, false),
      subscribeVideos(setVideos, false),
      subscribeVideoQuizzes(setVideoQuizzes, false),
      subscribeScoreEntries(setScoreEntries, true),
      subscribePublicProfiles(setPublicProfiles),
      subscribeLeaderboardHidden(setHiddenEntries),
    ];
    fetchUsersForAdmin()
      .then((list) => {
        const map: Record<string, string> = {};
        for (const u of list) map[u.uid] = u.email;
        setEmailMap(map);
      })
      .catch(() => {
        // Fallback to publicProfiles without email
      });
    return () => unsubs.forEach((u) => u());
  }, [isAdmin]);

  /* ---------------- Course / Video / VideoQuiz State ---------------- */
  const [editingCourseId, setEditingCourseId] = useState<string | undefined>(undefined);
  const [courseTitle, setCourseTitle] = useState('');
  const [courseDesc, setCourseDesc] = useState('');
  const [courseCat, setCourseCat] = useState('Diagnostics');
  const [coursePublished, setCoursePublished] = useState(true);
  const [courseOrder, setCourseOrder] = useState(1);

  const [editingVideoId, setEditingVideoId] = useState<string | undefined>(undefined);
  const [videoCourseId, setVideoCourseId] = useState('');
  const [videoTitle, setVideoTitle] = useState('');
  const [videoDesc, setVideoDesc] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [videoDuration, setVideoDuration] = useState('5 min');
  const [videoOrder, setVideoOrder] = useState(1);
  const [videoPublished, setVideoPublished] = useState(true);

  const [quizTargetVideoId, setQuizTargetVideoId] = useState('');
  const [vqTitle, setVqTitle] = useState('');
  const [vqPoints, setVqPoints] = useState(100);
  const [vqPassPct, setVqPassPct] = useState(60);
  const [vqSecondsPerQ, setVqSecondsPerQ] = useState(30);
  const [vqPublished, setVqPublished] = useState(true);
  const [vqQuestions, setVqQuestions] = useState<QuizQuestion[]>([BLANK_QUESTION()]);

  /* ---------------- Results & Retake State ---------------- */
  const [resultsFilter, setResultsFilter] = useState<'all' | 'video_quiz' | 'live_quiz'>('all');
  const [confirmRetakeId, setConfirmRetakeId] = useState<string | null>(null);
  const [confirmDeleteCourseId, setConfirmDeleteCourseId] = useState<string | null>(null);
  const [resetPwdUid, setResetPwdUid] = useState<string | null>(null);
  const [resetPwdValue, setResetPwdValue] = useState('');

  useEffect(() => {
    if (!videoCourseId && courses.length > 0) setVideoCourseId(courses[0].id);
  }, [courses, videoCourseId]);

  useEffect(() => {
    if (!quizTargetVideoId && videos.length > 0) setQuizTargetVideoId(videos[0].id);
  }, [videos, quizTargetVideoId]);

  function notify(msg: string) {
    setErrorBanner(null);
    setStatusBanner(msg);
  }

  function fail(err: unknown) {
    setStatusBanner(null);
    setErrorBanner(err instanceof Error ? err.message : String(err));
  }

  function validateQuestions(list: QuizQuestion[]): QuizQuestion[] {
    const cleaned = list
      .map((item) => ({
        ...item,
        q: item.q.trim(),
        options: item.options.map((o) => o.trim()).filter(Boolean),
      }))
      .filter((item) => item.q.length > 0);
    if (cleaned.length === 0) throw new Error('Add at least one complete question.');
    for (let i = 0; i < cleaned.length; i++) {
      if (cleaned[i].options.length < 2) {
        throw new Error(`Question ${i + 1} needs at least 2 options.`);
      }
      if (cleaned[i].answer < 0 || cleaned[i].answer >= cleaned[i].options.length) {
        throw new Error(`Question ${i + 1} has an invalid correct answer index.`);
      }
    }
    return cleaned;
  }

  /* ---------------- Course / Video / VideoQuiz Handlers ---------------- */
  async function handleSaveCourse(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    try {
      if (!courseTitle.trim()) throw new Error('Course title is required.');
      if (editingCourseId) {
        await updateCourse(editingCourseId, {
          title: courseTitle,
          description: courseDesc,
          category: courseCat,
          published: coursePublished,
          orderIndex: courseOrder,
        });
        notify('Course updated.');
      } else {
        const newId = await createCourse(user.uid, {
          title: courseTitle,
          description: courseDesc,
          category: courseCat,
          published: coursePublished,
          orderIndex: courseOrder,
        });
        setVideoCourseId(newId);
        notify('Course created.');
      }
      setEditingCourseId(undefined);
      setCourseTitle('');
      setCourseDesc('');
    } catch (err) {
      fail(err);
    }
  }

  async function handleSaveVideo(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    try {
      if (!videoCourseId) throw new Error('Select a course first.');
      if (!videoTitle.trim() || !videoUrl.trim()) throw new Error('Video title and URL are required.');
      if (editingVideoId) {
        await updateVideo(editingVideoId, {
          courseId: videoCourseId,
          title: videoTitle,
          description: videoDesc,
          videoUrl,
          durationLabel: videoDuration,
          orderIndex: videoOrder,
          published: videoPublished,
        });
        notify('Video lesson updated.');
      } else {
        const newVid = await createVideo(user.uid, {
          courseId: videoCourseId,
          title: videoTitle,
          description: videoDesc,
          videoUrl,
          durationLabel: videoDuration,
          orderIndex: videoOrder,
          published: videoPublished,
        });
        setQuizTargetVideoId(newVid);
        notify('Video lesson added.');
      }
      setEditingVideoId(undefined);
      setVideoTitle('');
      setVideoDesc('');
      setVideoUrl('');
    } catch (err) {
      fail(err);
    }
  }

  async function handleVqFileImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const res = await parseFile(file);
      if (res.errors.length > 0) {
        fail(res.errors.slice(0, 3).join(' | '));
        return;
      }
      setVqQuestions(
        res.questions.map((q) => ({
          q: q.q,
          options: q.options,
          answer: q.answer,
          explanation: q.explanation || '',
        }))
      );
      notify(`Imported ${res.questions.length} post-video quiz questions.`);
    } catch (err) {
      fail(err);
    } finally {
      e.target.value = '';
    }
  }

  async function handleSaveVideoQuiz(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    try {
      const targetVideo = videos.find((v) => v.id === quizTargetVideoId);
      if (!targetVideo) throw new Error('Select a target video lesson.');
      const qs = validateQuestions(vqQuestions);
      await saveVideoQuiz(user.uid, {
        existingQuizId: targetVideo.quizId || undefined,
        courseId: targetVideo.courseId,
        videoId: targetVideo.id,
        title: vqTitle.trim() || `${targetVideo.title} — Quiz`,
        pointsPerQuestion: vqPoints,
        passPercent: vqPassPct,
        secondsPerQuestion: vqSecondsPerQ,
        published: vqPublished,
        questions: qs,
      });
      notify('Post-video quiz saved and linked.');
    } catch (err) {
      fail(err);
    }
  }

  async function handleSeedDemoCourse() {
    if (!user) return;
    try {
      const cid = await createCourse(user.uid, {
        title: 'Aspira Diagnostic Lab Essentials',
        description: 'Core sample handling, pre-analytical quality checks, and rapid turnaround workflow.',
        category: 'Diagnostics',
        published: true,
        orderIndex: courses.length + 1,
      });
      const vid = await createVideo(user.uid, {
        courseId: cid,
        title: 'Pre-Analytical Sample Collection Standards',
        description: 'Watch this short walkthrough on barcode verification, tube inversion, and cold-chain handling.',
        videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
        durationLabel: '0:15',
        orderIndex: 1,
        published: true,
      });
      await saveVideoQuiz(user.uid, {
        courseId: cid,
        videoId: vid,
        title: 'Pre-Analytical Standards Check',
        pointsPerQuestion: 100,
        passPercent: 60,
        secondsPerQuestion: 30,
        published: true,
        questions: [
          {
            q: 'When should sample barcode labels be verified against the requisition form?',
            options: [
              'Immediately at collection before sealing',
              'Only at end of day batch audit',
              'After centrifugation',
              'Verification is optional',
            ],
            answer: 0,
            explanation: 'Barcode verification at the point of collection prevents downstream misidentification.',
          },
          {
            q: 'How should EDTA tubes be mixed right after blood draw?',
            options: [
              'Shaken vigorously',
              'Gently inverted 8–10 times',
              'Left untouched upright',
              'Heated gently',
            ],
            answer: 1,
            explanation: 'Gentle inversion mixes anticoagulant evenly without hemolysis.',
          },
        ],
      });
      notify('Sample training course, video lesson, and post-video quiz published!');
    } catch (err) {
      fail(err);
    }
  }

  async function handleExportBackup() {
    try {
      const jsonText = await exportServerBackup();
      const blob = new Blob([jsonText], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `welearn-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      notify('Backup exported.');
    } catch (err) {
      fail(err);
    }
  }

  async function handleImportBackup(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Record<string, unknown>;
      await importServerBackup(parsed);
      notify('Backup restored cleanly.');
    } catch (err) {
      fail(err);
    } finally {
      e.target.value = '';
    }
  }

  /* ---------------- Results CSV Export ---------------- */
  function handleExportResultsCsv() {
    const rows = filteredScores.map((s) => ({
      Learner: s.displayName,
      Type: s.sourceType === 'video_quiz' ? 'Post-Video Quiz' : 'Live Quiz',
      Title: s.sourceTitle,
      Points: s.points,
      Correct: s.correctCount,
      TotalQuestions: s.totalQuestions,
      Quarter: s.quarterKey,
      FinancialYear: s.fyKey,
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'WeLearn Results');
    XLSX.writeFile(wb, 'welearn_results.csv');
  }

  const filteredScores = useMemo(() => {
    if (resultsFilter === 'all') return scoreEntries;
    return scoreEntries.filter((s) => s.sourceType === resultsFilter);
  }, [scoreEntries, resultsFilter]);

  const { hiddenKeySet, hiddenUidSet } = useMemo(() => {
    const keys = new Set<string>();
    const uids = new Set<string>();
    for (const h of hiddenEntries) {
      if (h.key) keys.add(h.key);
      const c = canonicalPlayerKey(h.displayName);
      if (c) keys.add(c);
      if (h.userId) uids.add(h.userId);
    }
    return { hiddenKeySet: keys, hiddenUidSet: uids };
  }, [hiddenEntries]);

  const guestLeaderboardParticipants = useMemo(() => {
    const registeredKeys = new Set(
      publicProfiles.map((p) => canonicalPlayerKey(p.displayName)).filter(Boolean)
    );
    const registeredUids = new Set(publicProfiles.map((p) => p.uid));
    const map = new Map<string, { key: string; displayName: string; avatar: string; points: number }>();
    for (const s of scoreEntries) {
      if (registeredUids.has(s.userId)) continue;
      const key = canonicalPlayerKey(s.displayName) || s.userId;
      if (!key || registeredKeys.has(key)) continue;
      const existing = map.get(key);
      if (existing) {
        existing.points += s.points;
      } else {
        map.set(key, {
          key,
          displayName: preferredDisplayName(s.displayName),
          avatar: s.avatar || '🦊',
          points: s.points,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.points - a.points);
  }, [publicProfiles, scoreEntries]);

  if (!isAdmin) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-12">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-2">
          <h1 className="font-display text-xl font-bold text-slate-900">Access Restricted</h1>
          <p className="text-sm text-slate-600">
            Only the designated administrator ({SOLE_ADMIN_EMAIL}) can access this console.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
            Admin Console
          </h1>
          <p className="text-sm text-slate-600">
            Manage live quiz sessions, training courses, video quizzes, retakes, and team roles.
          </p>
        </div>
        {isAdmin && (
          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            <button
              type="button"
              onClick={() => void handleSeedDemoCourse()}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
            >
              <Sparkles className="w-4 h-4 text-[#e71d2e]" />
              Seed Sample Course &amp; Quiz
            </button>
            <button
              type="button"
              onClick={() => void handleExportBackup()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
            >
              <Download className="w-4 h-4 text-[#2e3890]" />
              Export Backup
            </button>
            <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer">
              <Upload className="w-4 h-4 text-slate-700" />
              Restore Backup
              <input
                type="file"
                accept="application/json,.json"
                onChange={(e) => void handleImportBackup(e)}
                className="sr-only"
              />
            </label>
          </div>
        )}
      </div>

      {statusBanner && (
        <div className="px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm font-medium">
          {statusBanner}
        </div>
      )}
      {errorBanner && (
        <div className="px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-sm font-medium">
          {errorBanner}
        </div>
      )}

      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => changeTab('live')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer ${
            tab === 'live'
              ? 'bg-[#2e3890] text-white'
              : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          <Radio className="w-4 h-4" /> Live Quizzes
        </button>

        {isAdmin && (
          <>
            <button
              type="button"
              onClick={() => changeTab('courses')}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer ${
                tab === 'courses'
                  ? 'bg-[#2e3890] text-white'
                  : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
              }`}
            >
              <BookOpen className="w-4 h-4" /> Courses &amp; Video Quizzes
            </button>
            <button
              type="button"
              onClick={() => changeTab('results')}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer ${
                tab === 'results'
                  ? 'bg-[#2e3890] text-white'
                  : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
              }`}
            >
              <FileSpreadsheet className="w-4 h-4" /> Results &amp; Retakes
            </button>
            <button
              type="button"
              onClick={() => changeTab('users')}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer ${
                tab === 'users'
                  ? 'bg-[#2e3890] text-white'
                  : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Users className="w-4 h-4" /> Users &amp; Roles
            </button>
          </>
        )}
      </div>

      {/* ---------------- TAB 1: LIVE QUIZZES (Identical Shared Dashboard) ---------------- */}
      {tab === 'live' && <LiveQuizDashboard showHeading={false} />}

      {/* ---------------- TAB 2: COURSES & VIDEO QUIZZES ---------------- */}
      {tab === 'courses' && isAdmin && (
        <div className="space-y-8">
          {/* Course Form + List */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <form onSubmit={handleSaveCourse} className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <h2 className="font-display text-lg font-bold text-slate-900">
                {editingCourseId ? 'Edit Course' : 'Create Course'}
              </h2>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">Course Title</span>
                <input
                  type="text"
                  required
                  value={courseTitle}
                  onChange={(e) => setCourseTitle(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">Description</span>
                <textarea
                  rows={2}
                  value={courseDesc}
                  onChange={(e) => setCourseDesc(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-700">Category</span>
                  <input
                    type="text"
                    value={courseCat}
                    onChange={(e) => setCourseCat(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-700">Order</span>
                  <input
                    type="number"
                    min={0}
                    value={courseOrder}
                    onChange={(e) => setCourseOrder(Number(e.target.value) || 0)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </label>
              </div>
              <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={coursePublished}
                  onChange={(e) => setCoursePublished(e.target.checked)}
                />
                Published (visible to learners)
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[#2e3890] text-white text-sm font-semibold cursor-pointer"
                >
                  {editingCourseId ? 'Update Course' : 'Add Course'}
                </button>
                {editingCourseId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingCourseId(undefined);
                      setCourseTitle('');
                      setCourseDesc('');
                    }}
                    className="px-3 py-2 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700 cursor-pointer"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </form>

            {/* Video Lesson Form */}
            <form onSubmit={handleSaveVideo} className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <h2 className="font-display text-lg font-bold text-slate-900 flex items-center gap-2">
                <Video className="w-5 h-5 text-[#2e3890]" />
                {editingVideoId ? 'Edit Video Lesson' : 'Add Video Lesson'}
              </h2>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">Parent Course</span>
                <select
                  value={videoCourseId}
                  onChange={(e) => setVideoCourseId(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                >
                  <option value="">-- Select Course --</option>
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">Lesson Title</span>
                <input
                  type="text"
                  required
                  value={videoTitle}
                  onChange={(e) => setVideoTitle(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">Video URL (YouTube or MP4)</span>
                <input
                  type="url"
                  required
                  value={videoUrl}
                  onChange={(e) => setVideoUrl(e.target.value)}
                  placeholder="https://www.youtube.com/watch?v=... or https://.../video.mp4"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-700">Duration Label</span>
                  <input
                    type="text"
                    value={videoDuration}
                    onChange={(e) => setVideoDuration(e.target.value)}
                    placeholder="5 min"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-700">Order</span>
                  <input
                    type="number"
                    min={0}
                    value={videoOrder}
                    onChange={(e) => setVideoOrder(Number(e.target.value) || 0)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </label>
              </div>
              <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={videoPublished}
                  onChange={(e) => setVideoPublished(e.target.checked)}
                />
                Published
              </label>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#2e3890] text-white text-sm font-semibold cursor-pointer"
              >
                {editingVideoId ? 'Update Video' : 'Add Video'}
              </button>
            </form>
          </div>

          {/* Courses & Videos Directory */}
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <h2 className="font-display text-lg font-bold text-slate-900">Existing Courses &amp; Videos</h2>
            {courses.length === 0 ? (
              <p className="text-sm text-slate-500">No courses created yet.</p>
            ) : (
              <div className="space-y-4">
                {courses.map((c) => {
                  const vids = videos.filter((v) => v.courseId === c.id);
                  return (
                    <div key={c.id} className="border border-slate-200 rounded-xl p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-display font-bold text-slate-900">{c.title}</span>{' '}
                          <span className="text-xs text-slate-500">
                            ({c.category} · {c.published ? 'Published' : 'Draft'})
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingCourseId(c.id);
                              setCourseTitle(c.title);
                              setCourseDesc(c.description);
                              setCourseCat(c.category);
                              setCoursePublished(c.published);
                              setCourseOrder(c.orderIndex);
                            }}
                            className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#2e3890] cursor-pointer"
                          >
                            Edit
                          </button>
                          {confirmDeleteCourseId === c.id ? (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  void deleteCourse(c.id)
                                    .then(() => {
                                      setConfirmDeleteCourseId(null);
                                      if (editingCourseId === c.id) {
                                        setEditingCourseId(undefined);
                                        setCourseTitle('');
                                        setCourseDesc('');
                                      }
                                      if (videoCourseId === c.id) setVideoCourseId('');
                                      notify(`Course "${c.title}" and its videos removed.`);
                                    })
                                    .catch(fail);
                                }}
                                className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
                              >
                                Confirm Remove
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteCourseId(null)}
                                className="px-2 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteCourseId(c.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Remove Course
                            </button>
                          )}
                        </div>
                      </div>

                      {vids.length > 0 && (
                        <div className="space-y-1.5 pl-3 border-l-2 border-slate-200">
                          {vids.map((v) => {
                            const linkedQ = videoQuizzes.find((q) => q.id === v.quizId);
                            return (
                              <div key={v.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                <span className="text-slate-700 font-medium">
                                  #{v.orderIndex} {v.title}{' '}
                                  <span className="text-slate-400">
                                    {linkedQ ? `· Quiz: ${linkedQ.questions.length} Qs` : '· No quiz'}
                                  </span>
                                </span>
                                <div className="flex items-center gap-3">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingVideoId(v.id);
                                      setVideoCourseId(v.courseId);
                                      setVideoTitle(v.title);
                                      setVideoDesc(v.description);
                                      setVideoUrl(v.videoUrl);
                                      setVideoDuration(v.durationLabel);
                                      setVideoOrder(v.orderIndex);
                                      setVideoPublished(v.published);
                                    }}
                                    className="text-slate-700 font-semibold hover:underline cursor-pointer"
                                  >
                                    Edit Video
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setQuizTargetVideoId(v.id);
                                      if (linkedQ) {
                                        setVqTitle(linkedQ.title);
                                        setVqPoints(linkedQ.pointsPerQuestion);
                                        setVqPassPct(linkedQ.passPercent);
                                        setVqSecondsPerQ(linkedQ.secondsPerQuestion || 30);
                                        setVqPublished(linkedQ.published);
                                        setVqQuestions(linkedQ.questions);
                                      } else {
                                        setVqTitle(`${v.title} — Quiz`);
                                        setVqSecondsPerQ(30);
                                        setVqQuestions([BLANK_QUESTION()]);
                                      }
                                    }}
                                    className="text-[#2e3890] font-semibold hover:underline cursor-pointer"
                                  >
                                    {linkedQ ? 'Edit Quiz' : 'Attach Quiz'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      void deleteVideo(v.id)
                                        .then(() => notify('Video removed.'))
                                        .catch(fail);
                                    }}
                                    className="text-rose-600 hover:underline cursor-pointer"
                                  >
                                    Remove
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Post-Video Quiz Builder */}
          <form onSubmit={handleSaveVideoQuiz} className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-lg font-bold text-slate-900">
                Attach / Edit Post-Video Quiz
              </h2>
              <input
                type="file"
                accept=".csv,.tsv,.txt,.xlsx,.xls"
                onChange={(e) => void handleVqFileImport(e)}
                className="text-xs text-slate-600"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-5 gap-4">
              <label className="block space-y-1 sm:col-span-2">
                <span className="text-xs font-semibold text-slate-700">Target Video Lesson</span>
                <select
                  value={quizTargetVideoId}
                  onChange={(e) => setQuizTargetVideoId(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                >
                  <option value="">-- Select Video --</option>
                  {videos.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.title}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">Points / Question</span>
                <input
                  type="number"
                  min={10}
                  max={1000}
                  value={vqPoints}
                  onChange={(e) => setVqPoints(Number(e.target.value) || 100)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">Pass %</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={vqPassPct}
                  onChange={(e) => setVqPassPct(Number(e.target.value) || 60)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">Sec / Question</span>
                <input
                  type="number"
                  min={5}
                  max={300}
                  value={vqSecondsPerQ}
                  onChange={(e) => setVqSecondsPerQ(Math.max(5, Math.min(300, Number(e.target.value) || 30)))}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">Quiz Title</span>
                <input
                  type="text"
                  value={vqTitle}
                  onChange={(e) => setVqTitle(e.target.value)}
                  placeholder="Post-Video Assessment"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </label>
              <div className="flex flex-wrap items-center justify-between gap-3 pt-4 sm:pt-5">
                <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={vqPublished}
                    onChange={(e) => setVqPublished(e.target.checked)}
                  />
                  Published
                </label>
                <span className="text-xs font-semibold text-slate-500 tabular-nums">
                  Total Timer: {Math.floor((vqQuestions.length * vqSecondsPerQ) / 60)}m{' '}
                  {String((vqQuestions.length * vqSecondsPerQ) % 60).padStart(2, '0')}s (
                  {vqQuestions.length} Q × {vqSecondsPerQ}s)
                </span>
              </div>
            </div>

            <QuestionEditorList questions={vqQuestions} onChange={setVqQuestions} showLiveFields={false} />

            <button
              type="submit"
              className="px-5 py-2.5 rounded-xl bg-[#e71d2e] hover:bg-[#c81625] text-white text-sm font-semibold cursor-pointer"
            >
              Save Post-Video Quiz
            </button>
          </form>
        </div>
      )}

      {/* ---------------- TAB 3: RESULTS & RETAKES ---------------- */}
      {tab === 'results' && isAdmin && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              {(['all', 'video_quiz', 'live_quiz'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setResultsFilter(f)}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    resultsFilter === f
                      ? 'bg-[#2e3890] text-white'
                      : 'bg-white border border-slate-200 text-slate-700'
                  }`}
                >
                  {f === 'all' ? 'All Results' : f === 'video_quiz' ? 'Video Quizzes' : 'Live Quizzes'}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleExportResultsCsv}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Export CSV
            </button>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-bold uppercase tracking-wider text-slate-500">
                    <th className="py-3 px-4">Learner</th>
                    <th className="py-3 px-4">Quiz</th>
                    <th className="py-3 px-4">Type</th>
                    <th className="py-3 px-4">Period</th>
                    <th className="py-3 px-4 text-right">Correct</th>
                    <th className="py-3 px-4 text-right">Points</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredScores.map((s) => (
                    <tr key={s.id}>
                      <td className="py-3 px-4 font-medium text-slate-900">
                        {s.avatar} {s.displayName}
                      </td>
                      <td className="py-3 px-4 text-slate-700">{s.sourceTitle}</td>
                      <td className="py-3 px-4 text-xs text-slate-500">
                        {s.sourceType === 'video_quiz' ? 'Video Quiz' : 'Live Quiz'}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-500">{s.quarterKey}</td>
                      <td className="py-3 px-4 text-right tabular-nums text-xs font-semibold text-slate-700">
                        {s.correctCount > 0 ? `${s.correctCount}/${s.totalQuestions}` : `—/${s.totalQuestions}`}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-[#2e3890] tabular-nums">
                        {s.points.toLocaleString()}
                      </td>
                      <td className="py-3 px-4 text-right">
                        {s.sourceType === 'video_quiz' && (
                          confirmRetakeId === s.id ? (
                            <span className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  void allowVideoQuizRetake(s.userId, s.sourceId);
                                  setConfirmRetakeId(null);
                                  notify(`Retake enabled for ${s.displayName}.`);
                                }}
                                className="text-xs font-semibold text-rose-600 cursor-pointer"
                              >
                                Confirm Retake
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmRetakeId(null)}
                                className="text-xs text-slate-500 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmRetakeId(s.id)}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-[#2e3890] hover:underline cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" /> Allow Retake
                            </button>
                          )
                        )}
                      </td>
                    </tr>
                  ))}
                  {filteredScores.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-500">
                        No quiz scores recorded yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ---------------- TAB 4: USERS & ROLES ---------------- */}
      {tab === 'users' && isAdmin && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-bold uppercase tracking-wider text-slate-500">
                    <th className="py-3 px-4">User</th>
                    <th className="py-3 px-4">Department</th>
                    <th className="py-3 px-4">Role</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Hide on Leaderboard</th>
                    <th className="py-3 px-4 text-right">Password</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {publicProfiles.map((u) => {
                    const userKey = canonicalPlayerKey(u.displayName) || u.uid;
                    const isHiddenOnLb = hiddenUidSet.has(u.uid) || hiddenKeySet.has(userKey);
                    return (
                      <tr key={u.uid}>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">
                            {u.avatar} {u.displayName}
                          </div>
                          {emailMap[u.uid] && (
                            <div className="text-xs text-slate-500">{emailMap[u.uid]}</div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-slate-600">{u.department || '—'}</td>
                        <td className="py-3 px-4">
                          {u.uid === user?.uid || isSoleAdminEmail(emailMap[u.uid]) ? (
                            <span className="inline-flex items-center px-2.5 py-1 rounded-md bg-[#2e3890]/10 text-[#2e3890] text-xs font-bold">
                              Sole Admin
                            </span>
                          ) : (
                            <select
                              value={u.role === 'host' ? 'host' : 'employee'}
                              onChange={(e) => {
                                if (!user) return;
                                const nextRole = e.target.value as UserRole;
                                void updateUserRoleAndStatus(user.uid, u.uid, nextRole, u.disabled)
                                  .then(() => notify(`Updated ${u.displayName} role to ${nextRole}.`))
                                  .catch(fail);
                              }}
                              className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
                            >
                              <option value="employee">Employee</option>
                              <option value="host">Host</option>
                            </select>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <button
                            type="button"
                            disabled={u.uid === user?.uid}
                            onClick={() => {
                              if (!user) return;
                              void updateUserRoleAndStatus(user.uid, u.uid, u.role, !u.disabled)
                                .then(() =>
                                  notify(`${u.displayName} ${!u.disabled ? 'disabled' : 're-enabled'}.`)
                                )
                                .catch(fail);
                            }}
                            className={`px-3 py-1 rounded-lg text-xs font-semibold border cursor-pointer disabled:opacity-40 ${
                              u.disabled
                                ? 'bg-rose-50 text-rose-700 border-rose-200'
                                : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            }`}
                          >
                            {u.disabled ? 'Disabled' : 'Active'}
                          </button>
                        </td>
                        <td className="py-3 px-4">
                          <button
                            type="button"
                            role="switch"
                            aria-checked={isHiddenOnLb}
                            onClick={() => {
                              void setLeaderboardHidden({
                                key: userKey,
                                displayName: u.displayName,
                                userId: u.uid,
                                hidden: !isHiddenOnLb,
                              })
                                .then(() =>
                                  notify(
                                    !isHiddenOnLb
                                      ? `${u.displayName} hidden: name & scores excluded from Quarterly & Yearly Leaderboards.`
                                      : `${u.displayName} restored to Leaderboard.`
                                  )
                                )
                                .catch(fail);
                            }}
                            className="inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
                          >
                            <span
                              className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                                isHiddenOnLb ? 'bg-[#e71d2e]' : 'bg-slate-300'
                              }`}
                            >
                              <span
                                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                                  isHiddenOnLb ? 'translate-x-4.5' : 'translate-x-1'
                                }`}
                              />
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 text-xs font-semibold ${
                                isHiddenOnLb ? 'text-[#e71d2e]' : 'text-slate-600'
                              }`}
                            >
                              {isHiddenOnLb ? (
                                <>
                                  <EyeOff className="w-3.5 h-3.5" /> Hidden
                                </>
                              ) : (
                                <>
                                  <Eye className="w-3.5 h-3.5" /> Shown
                                </>
                              )}
                            </span>
                          </button>
                        </td>
                        <td className="py-3 px-4 text-right">
                          {resetPwdUid === u.uid ? (
                            <div className="inline-flex items-center gap-1.5">
                              <input
                                type="password"
                                minLength={6}
                                maxLength={128}
                                value={resetPwdValue}
                                onChange={(e) => setResetPwdValue(e.target.value)}
                                placeholder="Temp password"
                                className="w-32 px-2.5 py-1 rounded-lg border border-slate-300 text-xs"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  void resetUserPasswordByAdmin(u.uid, resetPwdValue)
                                    .then(() => {
                                      setResetPwdUid(null);
                                      setResetPwdValue('');
                                      notify(`Password reset for ${u.displayName}.`);
                                    })
                                    .catch(fail);
                                }}
                                className="px-2.5 py-1 rounded-lg bg-[#2e3890] text-white text-xs font-semibold cursor-pointer"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setResetPwdUid(null);
                                  setResetPwdValue('');
                                }}
                                className="px-2 py-1 text-xs text-slate-500 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setResetPwdUid(u.uid);
                                setResetPwdValue('');
                              }}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-[#2e3890] hover:underline cursor-pointer"
                            >
                              <KeyRound className="w-3.5 h-3.5" /> Reset Password
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {guestLeaderboardParticipants.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <div>
                <h2 className="font-display text-base font-bold text-slate-900">
                  Live-Quiz-Only Participants (Leaderboard Visibility)
                </h2>
                <p className="text-xs text-slate-600">
                  Participants who joined live quizzes without a full portal account. Hidden participants stay hidden across all future live quizzes until you restore them.
                </p>
              </div>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {guestLeaderboardParticipants.map((g) => {
                  const isHiddenOnLb = hiddenKeySet.has(g.key);
                  return (
                    <div
                      key={g.key}
                      className="px-4 py-3 flex items-center justify-between gap-3 text-sm"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 truncate">
                          {g.avatar} {g.displayName}
                        </div>
                        <div className="text-xs text-slate-500 tabular-nums">
                          {g.points.toLocaleString()} total pts
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={isHiddenOnLb}
                        onClick={() => {
                          void setLeaderboardHidden({
                            key: g.key,
                            displayName: g.displayName,
                            hidden: !isHiddenOnLb,
                          })
                            .then(() =>
                              notify(
                                !isHiddenOnLb
                                  ? `${g.displayName} hidden: name & scores excluded from Quarterly & Yearly Leaderboards.`
                                  : `${g.displayName} restored to Leaderboard.`
                              )
                            )
                            .catch(fail);
                        }}
                        className="inline-flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <span
                          className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                            isHiddenOnLb ? 'bg-[#e71d2e]' : 'bg-slate-300'
                          }`}
                        >
                          <span
                            className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                              isHiddenOnLb ? 'translate-x-4.5' : 'translate-x-1'
                            }`}
                          />
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-semibold ${
                            isHiddenOnLb ? 'text-[#e71d2e]' : 'text-slate-600'
                          }`}
                        >
                          {isHiddenOnLb ? (
                            <>
                              <EyeOff className="w-3.5 h-3.5" /> Hidden
                            </>
                          ) : (
                            <>
                              <Eye className="w-3.5 h-3.5" /> Shown
                            </>
                          )}
                        </span>
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

