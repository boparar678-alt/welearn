'use strict';
/**
 * WeLearn by Aspira — Express + Socket.IO Server
 * - Serves built Vite React SPA (dist/) and static assets (public/)
 * - Built-in @aspiradiagnostics.com email/password auth (scrypt + HMAC-SHA256 sessions)
 * - Persistent storage: PostgreSQL via DATABASE_URL (recommended for Render/cloud),
 *   with automatic local JSON fallback (data/app-db.json & data/quizzes.json)
 * - Socket.IO real-time live quiz engine + db:changed live sync
 */
const express = require('express');
const http = require('http');
const compression = require('compression');
const { Server } = require('socket.io');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const QRCode = require('qrcode');
const { Pool } = require('pg');

const PORT = process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'quizzes.json');
const APP_DB_FILE = path.join(DATA_DIR, 'app-db.json');
const DIST_DIR = path.join(__dirname, 'dist');
const PUBLIC_DIR = path.join(__dirname, 'public');

const SESSION_COOKIE_NAME = 'welearn_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
let SESSION_SECRET = (process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim()) || '';

const SOLE_ADMIN_EMAIL = 'ajay.kumar@aspiradiagnostics.com';
const BOOTSTRAPPED_ADMIN_EMAILS = [SOLE_ADMIN_EMAIL];

function isSoleAdminEmail(email) {
  return typeof email === 'string' && email.trim().toLowerCase() === SOLE_ADMIN_EMAIL;
}

function effectiveRoleForUser(u) {
  if (!u) return 'employee';
  if (isSoleAdminEmail(u.email)) return 'admin';
  return u.role === 'host' ? 'host' : 'employee';
}

const DOMAIN_ERROR_MSG =
  'Sign-in blocked: Please use the official email provided by Aspira Diagnostics (@aspiradiagnostics.com) only.';

const AVATARS = ['🦊', '🐼', '🦁', '🐯', '🐸', '🦉', '🦄', '🐙', '🐝', '🦋', '🚀', '⚡', '🎯', '🌟', '🔥', '🧠'];
const cleanAvatar = (a) => (typeof a === 'string' && AVATARS.includes(a.trim()) ? a.trim() : AVATARS[0]);

const PLAYER_ALIASES = {
  nilesh: 'nilesh bholanath yadav',
  'nilesh yadav': 'nilesh bholanath yadav',
  'nilesh bholanath yadav': 'nilesh bholanath yadav',
  nitesh: 'nitesh karkhur',
  'nitesh karkhur': 'nitesh karkhur',
};

const CANONICAL_DISPLAY_NAMES = {
  'nilesh bholanath yadav': 'Nilesh Bholanath Yadav',
  'nitesh karkhur': 'Nitesh Karkhur',
  'shilpa yadav': 'Shilpa Yadav',
  'ansari sarwar': 'Ansari Sarwar',
  'mahender bhika shelar': 'Mahender Bhika Shelar',
};

function cleanPlayerName(rawName) {
  return String(rawName || '')
    .replace(/\s*\(\d+\)\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function canonicalPlayerKey(rawName) {
  const cleaned = cleanPlayerName(rawName).toLowerCase();
  if (!cleaned) return '';
  return PLAYER_ALIASES[cleaned] || cleaned;
}

function preferredDisplayName(rawName) {
  const cleaned = cleanPlayerName(rawName);
  const key = canonicalPlayerKey(cleaned);
  return CANONICAL_DISPLAY_NAMES[key] || cleaned || 'Learner';
}

function slugifyPlayerKey(key) {
  return String(key || 'player')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'player';
}

function findUidByDisplayName(rawName) {
  const targetKey = canonicalPlayerKey(rawName);
  if (!targetKey) return '';
  const matched = Object.values(appDb.users).find(
    (u) => !u.disabled && canonicalPlayerKey(u.displayName) === targetKey
  );
  return matched ? matched.uid : '';
}

function isAllowedAspiraEmail(email) {
  if (typeof email !== 'string') return false;
  return /^[^@\s]+@aspiradiagnostics\.com$/i.test(email.trim());
}

function isSafeHttpUrl(raw) {
  if (typeof raw !== 'string') return false;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function getCurrentPeriodIST(date = new Date()) {
  const istParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const year = parseInt(
    (istParts.find((p) => p.type === 'year') || {}).value || String(date.getUTCFullYear()),
    10
  );
  const month = parseInt(
    (istParts.find((p) => p.type === 'month') || {}).value || String(date.getUTCMonth() + 1),
    10
  );

  let fyStartYear = year;
  let qNum = 1;
  if (month >= 4 && month <= 6) {
    fyStartYear = year;
    qNum = 1;
  } else if (month >= 7 && month <= 9) {
    fyStartYear = year;
    qNum = 2;
  } else if (month >= 10 && month <= 12) {
    fyStartYear = year;
    qNum = 3;
  } else {
    fyStartYear = year - 1;
    qNum = 4;
  }

  const fyEndShort = String((fyStartYear + 1) % 100).padStart(2, '0');
  const fyKey = `FY${fyStartYear}-${fyEndShort}`;
  const quarterKey = `${fyKey}-Q${qNum}`;
  return { quarterKey, fyKey };
}

/* ------------------------------------------------------------------ */
/* Password & Session Crypto                                          */
/* ------------------------------------------------------------------ */
function hashPassword(password, saltHex) {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash: derived };
}

function verifyPassword(password, salt, expectedHash) {
  if (typeof password !== 'string' || typeof salt !== 'string' || typeof expectedHash !== 'string') {
    return false;
  }
  const actualBuf = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHash, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

function signSessionToken(user) {
  const now = Date.now();
  const payload = {
    uid: user.uid,
    email: user.email,
    iat: now,
    exp: now + SESSION_TTL_MS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sig}`;
}

function verifySessionToken(token) {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const parts = token.trim().split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payloadB64)
    .digest('base64url');
  const a = Buffer.from(sigB64, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (!payload || typeof payload.uid !== 'string' || typeof payload.exp !== 'number') return null;
    if (payload.exp < Date.now()) return null;
    if (!isAllowedAspiraEmail(payload.email)) return null;
    return payload;
  } catch {
    return null;
  }
}

function parseCookies(req) {
  const out = {};
  const header = req.headers.cookie;
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

function isHttpsRequest(req) {
  if (req.secure) return true;
  const proto = String(req.get('x-forwarded-proto') || '').split(',')[0].trim().toLowerCase();
  return proto === 'https';
}

function setSessionCookie(res, req, token) {
  const https = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  ];
  if (https) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(res, req) {
  const https = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
  ];
  if (https) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

/* ------------------------------------------------------------------ */
/* Database Layer (PostgreSQL via DATABASE_URL, or local JSON files)  */
/* ------------------------------------------------------------------ */
const rawDatabaseUrl = (process.env.DATABASE_URL || '').trim().replace(/^['"]|['"]$/g, '');
const usePgSsl =
  Boolean(rawDatabaseUrl) &&
  !/sslmode=disable/i.test(rawDatabaseUrl) &&
  !/localhost|127\.0\.0\.1/i.test(rawDatabaseUrl);

const pgPool = rawDatabaseUrl
  ? new Pool({
      connectionString: rawDatabaseUrl,
      ssl: usePgSsl ? { rejectUnauthorized: false } : false,
      max: 10,
      connectionTimeoutMillis: 10000,
    })
  : null;

if (pgPool) {
  pgPool.on('error', (err) => {
    console.error('Unexpected PostgreSQL pool error:', err.message);
  });
}

function emptyAppDb() {
  return {
    users: {},
    courses: {},
    videos: {},
    videoQuizzes: {},
    videoProgress: {},
    quizAttempts: {},
    liveQuizzes: {},
    liveQuizRuns: {},
    scoreEntries: {},
    leaderboardHidden: {},
    notifications: {},
    notificationStates: {},
  };
}

let appDb = emptyAppDb();
let quizzes = {};
const byCode = {};
const rt = {};

function loadAppDbFile() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.existsSync(APP_DB_FILE)) {
      const raw = JSON.parse(fs.readFileSync(APP_DB_FILE, 'utf8')) || {};
      const base = emptyAppDb();
      for (const k of Object.keys(base)) {
        if (raw[k] && typeof raw[k] === 'object' && !Array.isArray(raw[k])) {
          base[k] = raw[k];
        }
      }
      appDb = base;
    }
  } catch (e) {
    console.error('Could not load app-db.json, starting empty:', e.message);
    appDb = emptyAppDb();
  }
}

let appDbSaveTimer = null;
function saveAppDbFile() {
  if (pgPool) return;
  if (appDbSaveTimer) return;
  appDbSaveTimer = setTimeout(() => {
    appDbSaveTimer = null;
    const tmp = APP_DB_FILE + '.tmp';
    fs.writeFile(tmp, JSON.stringify(appDb), (e) => {
      if (e) return console.error('appDb save failed', e);
      fs.rename(tmp, APP_DB_FILE, (e2) => e2 && console.error('appDb rename failed', e2));
    });
  }, 250);
}

function saveAppDbFileNow() {
  if (pgPool) return;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = APP_DB_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(appDb));
    fs.renameSync(tmp, APP_DB_FILE);
  } catch (e) {
    console.error('appDb saveNow failed:', e);
  }
}

async function pgUpsert(collection, docId, record) {
  if (!pgPool) return;
  await pgPool.query(
    `INSERT INTO welearn_records (collection, doc_id, data, updated_at)
     VALUES ($1, $2, $3::jsonb, $4)
     ON CONFLICT (collection, doc_id)
     DO UPDATE SET data = EXCLUDED.data, updated_at = EXCLUDED.updated_at`,
    [collection, String(docId), JSON.stringify(record), Date.now()]
  );
}

async function pgDelete(collection, docId) {
  if (!pgPool) return;
  await pgPool.query(
    'DELETE FROM welearn_records WHERE collection = $1 AND doc_id = $2',
    [collection, String(docId)]
  );
}

async function persistRecord(collection, docId, record) {
  appDb[collection][docId] = record;
  if (pgPool) {
    await pgUpsert(collection, docId, record);
  } else {
    saveAppDbFile();
  }
}

async function removeRecord(collection, docId) {
  delete appDb[collection][docId];
  if (pgPool) {
    await pgDelete(collection, docId);
  } else {
    saveAppDbFile();
  }
}

function loadQuizzesFile() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.existsSync(DATA_FILE)) quizzes = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')) || {};
  } catch (e) {
    console.error('Could not load data file, starting empty:', e.message);
    quizzes = {};
  }
  for (const q of Object.values(quizzes)) {
    byCode[q.code] = q.id;
    for (const p of Object.values(q.players || {})) p.online = 0;
  }
}

let saveTimer = null;
function save() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    if (pgPool) {
      for (const q of Object.values(quizzes)) {
        pgUpsert('liveQuizzesRuntime', q.id, q).catch((err) =>
          console.error('pg live quiz save failed:', err.message)
        );
      }
      return;
    }
    const tmp = DATA_FILE + '.tmp';
    fs.writeFile(tmp, JSON.stringify(quizzes), (e) => {
      if (e) return console.error('save failed', e);
      fs.rename(tmp, DATA_FILE, (e2) => e2 && console.error('rename failed', e2));
    });
  }, 1000);
}

function saveNow() {
  if (pgPool) {
    for (const q of Object.values(quizzes)) {
      pgUpsert('liveQuizzesRuntime', q.id, q).catch((err) =>
        console.error('pg live quiz saveNow failed:', err.message)
      );
    }
    return;
  }
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(DATA_FILE, JSON.stringify(quizzes));
  } catch (e) {
    console.error(e);
  }
}

const HISTORICAL_QUIZ_RUNS = [
  {
    runId: 'hist_run_biofire_allergey',
    code: 'HIST01',
    title: 'biofire and allergey test',
    playerCount: 14,
    totalQuestions: 38,
    endedAt: Date.UTC(2026, 10, 10, 11, 30, 0),
    rows: [
      { rank: 1, name: 'Abhishek Yadav', avatar: '🔥', score: 36000, correct: 36, answered: 38 },
      { rank: 2, name: 'Rajesh More', avatar: '🦁', score: 32000, correct: 32, answered: 38 },
      { rank: 3, name: 'Twinkle', avatar: '🦁', score: 30000, correct: 30, answered: 33 },
      { rank: 4, name: 'Ranjeet', avatar: '🦉', score: 29000, correct: 29, answered: 38 },
      { rank: 5, name: 'Nilesh', avatar: '🦁', score: 28000, correct: 28, answered: 38 },
      { rank: 6, name: 'Shubham Gurav', avatar: '🦁', score: 27000, correct: 27, answered: 38 },
      { rank: 7, name: 'Amit', avatar: '🐯', score: 24000, correct: 24, answered: 35 },
      { rank: 8, name: 'Rohit', avatar: '🦋', score: 23000, correct: 23, answered: 38 },
      { rank: 9, name: 'Awadhesh', avatar: '🦄', score: 20000, correct: 20, answered: 37 },
      { rank: 10, name: 'Krunal', avatar: '🦊', score: 11000, correct: 11, answered: 28 },
    ],
  },
  {
    runId: 'hist_run_untitled_16',
    code: 'HIST02',
    title: 'Untitled Quiz',
    playerCount: 16,
    totalQuestions: 40,
    endedAt: Date.UTC(2026, 10, 13, 11, 30, 0),
    rows: [
      { rank: 1, name: 'Abhishek Yadav', avatar: '🐸', score: 31488, correct: 36, answered: 40 },
      { rank: 2, name: 'Shilpa yadav (2)', avatar: '🐝', score: 30032, correct: 34, answered: 39 },
      { rank: 3, name: 'Rajesh More', avatar: '🎯', score: 28012, correct: 37, answered: 40 },
      { rank: 4, name: 'Nilesh Yadav', avatar: '🦁', score: 27264, correct: 32, answered: 40 },
      { rank: 5, name: 'Nitesh', avatar: '🦁', score: 23743, correct: 30, answered: 39 },
      { rank: 6, name: 'Ansari sarwar', avatar: '🌟', score: 23610, correct: 33, answered: 37 },
      { rank: 7, name: 'Shubham Gurav', avatar: '🐯', score: 21466, correct: 31, answered: 38 },
      { rank: 8, name: 'Awadhesh', avatar: '🦁', score: 20355, correct: 30, answered: 39 },
      { rank: 9, name: 'Mahender Bhika shelar', avatar: '🌟', score: 18550, correct: 24, answered: 38 },
      { rank: 10, name: 'Amit', avatar: '🚀', score: 18279, correct: 25, answered: 39 },
      { rank: 11, name: 'Ranjeet', avatar: '🦋', score: 17948, correct: 25, answered: 28 },
      { rank: 12, name: 'Raj Sonawane', avatar: '🦁', score: 11272, correct: 17, answered: 36 },
      { rank: 13, name: 'Twinkle', avatar: '🦁', score: 8961, correct: 13, answered: 31 },
    ],
  },
  {
    runId: 'hist_run_gynecology_k6scvw',
    code: 'K6SCVW',
    title: 'Gynecology quiz contest',
    playerCount: 10,
    totalQuestions: 4,
    endedAt: Date.UTC(2026, 10, 16, 11, 43, 9),
    rows: [
      { rank: 1, name: 'Abhishek Yadav', avatar: '🔥', score: 3401, correct: 0, answered: 4 },
      { rank: 2, name: 'Rajesh More', avatar: '🦁', score: 3220, correct: 0, answered: 4 },
      { rank: 3, name: 'Shilpa yadav', avatar: '🐝', score: 3194, correct: 0, answered: 4 },
      { rank: 4, name: 'Nilesh Bholanath Yadav', avatar: '🦁', score: 3134, correct: 0, answered: 4 },
      { rank: 5, name: 'Nitesh karkhur', avatar: '🦁', score: 3043, correct: 0, answered: 4 },
      { rank: 6, name: 'Dhruv Limbachiya', avatar: '⚡', score: 2862, correct: 0, answered: 4 },
      { rank: 7, name: 'Amit', avatar: '🚀', score: 2419, correct: 0, answered: 4 },
    ],
  },
];

async function seedHistoricalScores() {
  const writes = [];
  let changed = false;

  for (const quizRun of HISTORICAL_QUIZ_RUNS) {
    const period = getCurrentPeriodIST(new Date(quizRun.endedAt));
    const standings = quizRun.rows.map((r) => {
      const slug = slugifyPlayerKey(canonicalPlayerKey(r.name));
      return {
        rank: r.rank,
        uid: `hist_${slug}`,
        name: preferredDisplayName(r.name),
        avatar: cleanAvatar(r.avatar),
        score: r.score,
        correct: r.correct,
        answered: r.answered,
      };
    });

    if (!appDb.liveQuizRuns[quizRun.runId]) {
      const runRecord = {
        id: quizRun.runId,
        liveQuizId: '',
        code: quizRun.code,
        title: quizRun.title,
        countsTowardLeaderboard: true,
        quarterKey: period.quarterKey,
        fyKey: period.fyKey,
        hostUid: 'system_seed',
        playerCount: quizRun.playerCount,
        standings,
        endedAt: quizRun.endedAt,
      };
      changed = true;
      writes.push(persistRecord('liveQuizRuns', quizRun.runId, runRecord));
    }

    for (const s of standings) {
      const entryId = `lq_${quizRun.runId}_${s.uid}`;
      if (!appDb.scoreEntries[entryId]) {
        const entryRecord = {
          id: entryId,
          userId: s.uid,
          displayName: s.name,
          avatar: s.avatar,
          sourceType: 'live_quiz',
          sourceId: quizRun.runId,
          sourceTitle: quizRun.title,
          points: s.score,
          correctCount: s.correct,
          totalQuestions: quizRun.totalQuestions,
          quarterKey: period.quarterKey,
          fyKey: period.fyKey,
          awardedAt: quizRun.endedAt,
        };
        changed = true;
        writes.push(persistRecord('scoreEntries', entryId, entryRecord));
      }
    }
  }

  if (writes.length > 0) {
    await Promise.all(writes);
  }
  if (changed && !pgPool) {
    saveAppDbFileNow();
  }
}

async function ensureSessionSecret() {
  if (SESSION_SECRET) return;
  if (pgPool) {
    const res = await pgPool.query(
      'SELECT data FROM welearn_records WHERE collection = $1 AND doc_id = $2',
      ['serverConfig', 'auth']
    );
    const existing = res.rows[0] && res.rows[0].data && res.rows[0].data.sessionSecret;
    if (typeof existing === 'string' && existing.length >= 32) {
      SESSION_SECRET = existing;
      return;
    }
    SESSION_SECRET = crypto.randomBytes(32).toString('hex');
    await pgUpsert('serverConfig', 'auth', { sessionSecret: SESSION_SECRET });
    return;
  }
  const secretFile = path.join(DATA_DIR, 'session-secret.key');
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.existsSync(secretFile)) {
      const saved = fs.readFileSync(secretFile, 'utf8').trim();
      if (saved.length >= 32) {
        SESSION_SECRET = saved;
        return;
      }
    }
    SESSION_SECRET = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretFile, SESSION_SECRET, { mode: 0o600 });
  } catch {
    SESSION_SECRET = crypto.randomBytes(32).toString('hex');
  }
}

async function initStorage() {
  if (pgPool) {
    await pgPool.query(`
      CREATE TABLE IF NOT EXISTS welearn_records (
        collection TEXT NOT NULL,
        doc_id TEXT NOT NULL,
        data JSONB NOT NULL,
        updated_at BIGINT NOT NULL,
        PRIMARY KEY (collection, doc_id)
      );
    `);
    const res = await pgPool.query('SELECT collection, doc_id, data FROM welearn_records');
    appDb = emptyAppDb();
    quizzes = {};
    for (const row of res.rows) {
      if (row.collection === 'liveQuizzesRuntime') {
        const q = row.data;
        if (q && q.id) {
          quizzes[row.doc_id] = q;
          if (q.code) byCode[q.code] = q.id;
          for (const p of Object.values(q.players || {})) p.online = 0;
        }
      } else if (Object.prototype.hasOwnProperty.call(appDb, row.collection)) {
        appDb[row.collection][row.doc_id] = row.data;
      }
    }
    console.log('Connected to PostgreSQL storage (welearn_records).');
  } else {
    loadAppDbFile();
    loadQuizzesFile();
    console.log('Using local JSON file storage in', DATA_DIR);
  }
  await ensureSessionSecret();
  const roleFixWrites = [];
  for (const u of Object.values(appDb.users || {})) {
    if (!u || !u.uid) continue;
    const expectedRole = effectiveRoleForUser(u);
    if (u.role !== expectedRole) {
      u.role = expectedRole;
      u.updatedAt = Date.now();
      roleFixWrites.push(persistRecord('users', u.uid, u));
    }
  }
  if (roleFixWrites.length > 0) {
    await Promise.all(roleFixWrites);
    saveAppDbFileNow();
  }
  await seedHistoricalScores();
}

let viteServer = null;

async function gracefulShutdown() {
  saveNow();
  saveAppDbFileNow();
  if (viteServer) {
    try {
      await viteServer.close();
    } catch {
      // ignore during shutdown
    }
  }
  if (pgPool) {
    try {
      await Promise.all(
        Object.values(quizzes).map((q) => pgUpsert('liveQuizzesRuntime', q.id, q))
      );
      await pgPool.end();
    } catch {
      // ignore during shutdown
    }
  }
  process.exit(0);
}

process.on('SIGINT', () => { void gracefulShutdown(); });
process.on('SIGTERM', () => { void gracefulShutdown(); });

function sanitizeUser(u) {
  if (!u) return null;
  return {
    uid: u.uid,
    email: u.email,
    displayName: u.displayName,
    avatar: u.avatar,
    department: u.department || '',
    role: effectiveRoleForUser(u),
    disabled: Boolean(u.disabled),
    createdAt: u.createdAt,
    updatedAt: u.updatedAt,
  };
}

function toPublicProfile(u) {
  return {
    uid: u.uid,
    displayName: u.displayName,
    avatar: u.avatar,
    department: u.department || '',
    role: effectiveRoleForUser(u),
    disabled: Boolean(u.disabled),
    updatedAt: u.updatedAt,
  };
}

function makeDbId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
}

/* ------------------------------------------------------------------ */
/* Express + Socket.IO Init                                           */
/* ------------------------------------------------------------------ */
const app = express();
app.set('trust proxy', 1);
const server = http.createServer(app);
const io = new Server(server, {
  pingInterval: 20000,
  pingTimeout: 30000,
  maxHttpBufferSize: 1e6,
  perMessageDeflate: { threshold: 2048 },
});

app.use(compression());
app.use(express.json({ limit: '20mb' }));
if (process.env.NODE_ENV === 'production' && fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR, { maxAge: '1h', index: false }));
}
app.use(express.static(PUBLIC_DIR, { maxAge: '1h', index: false }));

function emitDbChanged(collections) {
  io.emit('db:changed', { collections });
}

/* ------------------------------------------------------------------ */
/* Auth Middlewares                                                   */
/* ------------------------------------------------------------------ */
function resolveAuthFromRequest(req) {
  const authHeader = String(req.get('authorization') || '');
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    const payload = verifySessionToken(token);
    if (payload) {
      const user = appDb.users[payload.uid];
      if (user && isAllowedAspiraEmail(user.email)) {
        user.role = effectiveRoleForUser(user);
        return { user, token, viaCookieOnly: false };
      }
    }
  }
  const cookies = parseCookies(req);
  if (cookies[SESSION_COOKIE_NAME]) {
    const token = cookies[SESSION_COOKIE_NAME];
    const payload = verifySessionToken(token);
    if (payload) {
      const user = appDb.users[payload.uid];
      if (user && isAllowedAspiraEmail(user.email)) {
        user.role = effectiveRoleForUser(user);
        return { user, token, viaCookieOnly: true };
      }
    }
  }
  return null;
}

function verifyCsrfIfCookieOnly(req, authCtx) {
  if (!authCtx || !authCtx.viaCookieOnly) return true;
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return true;
  if (req.get('x-requested-with') === 'XMLHttpRequest') return true;
  const host = String(req.get('x-forwarded-host') || req.get('host') || '').toLowerCase();
  const origin = req.get('origin');
  if (origin && host) {
    try {
      return new URL(origin).host.toLowerCase() === host;
    } catch {
      return false;
    }
  }
  return false;
}

function requireAuth(req, res, next) {
  const authCtx = resolveAuthFromRequest(req);
  if (!authCtx) {
    return res.status(401).json({ error: 'Please sign in with your @aspiradiagnostics.com account.' });
  }
  if (!verifyCsrfIfCookieOnly(req, authCtx)) {
    return res.status(403).json({ error: 'Cross-site request blocked.' });
  }
  if (authCtx.user.disabled) {
    return res.status(403).json({ error: 'Your account has been disabled by an administrator.' });
  }
  req.user = authCtx.user;
  req.sessionToken = authCtx.token;
  next();
}

function requireHost(req, res, next) {
  requireAuth(req, res, () => {
    if (req.user.role !== 'host' && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Host or Admin permissions are required.' });
    }
    next();
  });
}

function requireAdmin(req, res, next) {
  requireAuth(req, res, () => {
    if (req.user.role !== 'admin' || !isSoleAdminEmail(req.user.email)) {
      return res.status(403).json({ error: `Administrator permissions (${SOLE_ADMIN_EMAIL} only) are required.` });
    }
    next();
  });
}

/* ------------------------------------------------------------------ */
/* Live Game Helpers                                                  */
/* ------------------------------------------------------------------ */
const rid = (n) => crypto.randomBytes(n).toString('hex');
const clampInt = (v, lo, hi, def) => {
  const n = parseInt(v, 10);
  if (!Number.isFinite(n)) return def;
  return Math.max(lo, Math.min(hi, n));
};

function newCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let c;
  do {
    c = '';
    for (let i = 0; i < 6; i++) c += A[crypto.randomInt(A.length)];
  } while (byCode[c]);
  return c;
}

function cleanQuestions(arr) {
  if (!Array.isArray(arr) || arr.length === 0) throw new Error('Add at least one question.');
  if (arr.length > 200) throw new Error('Maximum 200 questions per live quiz.');
  return arr.map((x, i) => {
    const n = i + 1;
    const q = String((x && x.q) || '').trim();
    if (!q) throw new Error(`Question ${n}: text is empty.`);
    const options = (Array.isArray(x.options) ? x.options : [])
      .map((o) => String(o ?? '').trim())
      .filter(Boolean);
    if (options.length < 2) throw new Error(`Question ${n}: needs at least 2 options.`);
    if (options.length > 6) throw new Error(`Question ${n}: maximum 6 options.`);
    const answer = parseInt(x.answer, 10);
    if (!(answer >= 0 && answer < options.length)) {
      throw new Error(`Question ${n}: answer key is missing or invalid.`);
    }
    const time = x.time ? clampInt(x.time, 5, 600, null) : null;
    const image = x.image && isSafeHttpUrl(x.image) ? String(x.image).trim().slice(0, 1000) : '';
    const explanation = x.explanation ? String(x.explanation).trim().slice(0, 1000) : '';
    return {
      q: q.slice(0, 2000),
      options: options.map((o) => o.slice(0, 500)),
      answer,
      time,
      image,
      explanation,
    };
  });
}

function cleanSettings(b, prev = {}) {
  return {
    defaultTime: clampInt(b.defaultTime ?? prev.defaultTime, 5, 600, 20),
    revealTime: clampInt(b.revealTime ?? prev.revealTime, 3, 120, 6),
    speedBonus: b.speedBonus === undefined ? (prev.speedBonus ?? true) : !!b.speedBonus,
    allowLateJoin: false,
    shuffleQuestions:
      b.shuffleQuestions === undefined ? (prev.shuffleQuestions ?? false) : !!b.shuffleQuestions,
    countsTowardLeaderboard:
      b.countsTowardLeaderboard === undefined
        ? (prev.countsTowardLeaderboard ?? true)
        : !!b.countsTowardLeaderboard,
  };
}

const qTime = (quiz, i) => quiz.questions[i].time || quiz.settings.defaultTime;
const playerCount = (quiz) => Object.keys(quiz.players).length;
const R = (quiz) => (rt[quiz.id] ||= { timer: null, earlyTimer: null, hostTimer: null, tickTimer: null, rankCache: null });

function ranked(quiz) {
  const r = R(quiz);
  if (r.rankCache) return r.rankCache;
  const list = Object.entries(quiz.players)
    .map(([pid, p]) => ({ pid, p }))
    .sort((a, b) => b.p.score - a.p.score || a.p.totalMs - b.p.totalMs || a.p.joinedAt - b.p.joinedAt);
  const rankOf = new Map();
  list.forEach((x, i) => rankOf.set(x.pid, i + 1));
  r.rankCache = { list, rankOf };
  return r.rankCache;
}
const invalidateRank = (quiz) => { R(quiz).rankCache = null; };

function topList(quiz, n) {
  return ranked(quiz).list.slice(0, n).map((x, i) => ({
    rank: i + 1,
    uid: x.p.uid || '',
    name: x.p.name,
    avatar: x.p.avatar || AVATARS[0],
    score: x.p.score,
  }));
}

function distribution(quiz, qi) {
  const q = quiz.questions[qi];
  const d = new Array(q.options.length).fill(0);
  let attempted = 0, correct = 0;
  for (const p of Object.values(quiz.players)) {
    const a = p.answers[qi];
    if (a) { attempted++; d[a.c]++; if (a.ok) correct++; }
  }
  return { dist: d, attempted, correct };
}

function attemptsFor(quiz, qi) {
  const list = [], notAttempted = [];
  for (const [pid, p] of Object.entries(quiz.players)) {
    const a = p.answers[qi];
    if (a) list.push({ pid, name: p.name, avatar: p.avatar || AVATARS[0], c: a.c, ok: a.ok, ms: a.ms, pts: a.pts });
    else notAttempted.push({ pid, name: p.name, avatar: p.avatar || AVATARS[0], online: p.online > 0 });
  }
  list.sort((a, b) => a.ms - b.ms);
  notAttempted.sort((a, b) => a.name.localeCompare(b.name));
  return { qIndex: qi, attempts: list, notAttempted };
}

function publicState(quiz) {
  const s = {
    status: quiz.status,
    title: quiz.title,
    code: quiz.code,
    liveQuizId: quiz.liveQuizId || '',
    countsTowardLeaderboard: quiz.settings.countsTowardLeaderboard !== false,
    runId: quiz.runId || '',
    total: quiz.questions.length,
    qIndex: quiz.current,
    phase: quiz.phase,
    endsAt: quiz.phaseEndsAt,
    now: Date.now(),
    players: playerCount(quiz),
  };
  if (quiz.status === 'running' && quiz.current >= 0) {
    const q = quiz.questions[quiz.current];
    s.question = { text: q.q, options: q.options, image: q.image, time: qTime(quiz, quiz.current) };
    s.top = topList(quiz, 10);
    if (quiz.phase === 'reveal') {
      s.answer = q.answer;
      s.explanation = q.explanation;
      s.nextIsLast = quiz.current + 1 >= quiz.questions.length;
    }
  }
  if (quiz.status === 'ended') s.top = topList(quiz, 10);
  return s;
}

function personal(quiz, pid) {
  const p = quiz.players[pid];
  if (!p) return null;
  const revealOk = quiz.phase === 'reveal' || quiz.status === 'ended';
  const a = quiz.current >= 0 ? p.answers[quiz.current] : null;
  return {
    uid: p.uid || '',
    name: p.name,
    avatar: p.avatar || AVATARS[0],
    score: p.score,
    answered: Object.keys(p.answers).length,
    qIndex: quiz.current,
    rank: ranked(quiz).rankOf.get(pid) || null,
    players: playerCount(quiz),
    answer: a ? { c: a.c, ok: revealOk ? a.ok : undefined, pts: revealOk ? a.pts : undefined } : null,
  };
}

function hostState(quiz) {
  const r = ranked(quiz);
  const perQuestion = quiz.questions.map((q, i) => {
    const d = distribution(quiz, i);
    return { attempted: d.attempted, correct: d.correct };
  });
  const s = {
    ...publicState(quiz),
    id: quiz.id,
    settings: quiz.settings,
    startedAt: quiz.startedAt,
    endedAt: quiz.endedAt,
    questions: quiz.questions,
    online: Object.values(quiz.players).filter((p) => p.online > 0).length,
    perQuestion,
    leaderboard: r.list.map((x, i) => ({
      pid: x.pid,
      uid: x.p.uid || '',
      rank: i + 1,
      name: x.p.name,
      avatar: x.p.avatar || AVATARS[0],
      score: x.p.score,
      correct: x.p.correct,
      answered: Object.keys(x.p.answers).length,
      totalMs: x.p.totalMs || 0,
      online: x.p.online > 0,
    })),
  };
  if (quiz.status === 'running' && quiz.current >= 0) {
    const q = quiz.questions[quiz.current];
    const d = distribution(quiz, quiz.current);
    s.answer = q.answer;
    s.explanation = q.explanation || '';
    s.dist = d.dist; s.attempted = d.attempted; s.correctCount = d.correct;
    s.current = attemptsFor(quiz, quiz.current);
  }
  return s;
}

function hostDirty(quiz, delay = 400) {
  const r = R(quiz);
  if (r.hostTimer) return;
  r.hostTimer = setTimeout(() => {
    r.hostTimer = null;
    io.to('host:' + quiz.id).emit('host:state', hostState(quiz));
  }, delay);
}

function tickDirty(quiz) {
  const r = R(quiz);
  if (r.tickTimer) return;
  r.tickTimer = setTimeout(() => {
    r.tickTimer = null;
    const t = { players: playerCount(quiz) };
    if (quiz.status === 'running') {
      t.top = topList(quiz, 10);
      if (quiz.phase === 'question' && quiz.current >= 0) {
        t.answered = distribution(quiz, quiz.current).attempted;
      }
    }
    io.to('play:' + quiz.id).emit('tick', t);
  }, 1000);
}

function broadcastState(quiz, withPersonal) {
  const room = 'play:' + quiz.id;
  if (withPersonal) {
    const ids = io.sockets.adapter.rooms.get(room);
    if (ids) for (const sid of ids) {
      const s = io.sockets.sockets.get(sid);
      if (s && s.data.pid) s.emit('you', personal(quiz, s.data.pid));
    }
  }
  io.to(room).emit('state', publicState(quiz));
  hostDirty(quiz, 50);
}

function schedule(quiz, ms, fn) {
  const r = R(quiz);
  clearTimeout(r.timer);
  clearTimeout(r.earlyTimer);
  r.earlyTimer = null;
  r.timer = setTimeout(fn, ms);
}

function allOnlineAnswered(quiz) {
  if (quiz.status !== 'running' || quiz.phase !== 'question' || quiz.current < 0) return false;
  const online = Object.values(quiz.players).filter((p) => p.online > 0);
  if (online.length === 0) return false;
  return online.every((p) => !!p.answers[quiz.current]);
}

function maybeEarlyReveal(quiz) {
  if (!allOnlineAnswered(quiz)) return;
  const r = R(quiz);
  if (r.earlyTimer) return;
  const cur = quiz.current;
  r.earlyTimer = setTimeout(() => {
    r.earlyTimer = null;
    if (quiz.status === 'running' && quiz.phase === 'question' && quiz.current === cur && allOnlineAnswered(quiz)) {
      goReveal(quiz);
    }
  }, 1200);
}

function startQuiz(quiz) {
  if (quiz.status !== 'lobby') return false;
  if (quiz.settings.shuffleQuestions) {
    for (let i = quiz.questions.length - 1; i > 0; i--) {
      const j = crypto.randomInt(i + 1);
      [quiz.questions[i], quiz.questions[j]] = [quiz.questions[j], quiz.questions[i]];
    }
  }
  quiz.status = 'running';
  quiz.startedAt = Date.now();
  quiz.current = -1;
  quiz.phase = 'countdown';
  quiz.phaseEndsAt = Date.now() + 3000;
  broadcastState(quiz);
  schedule(quiz, 3000, () => goQuestion(quiz, 0));
  save();
  return true;
}

function goQuestion(quiz, i) {
  if (quiz.status !== 'running') return;
  if (i >= quiz.questions.length) return endQuiz(quiz);
  const t = qTime(quiz, i) * 1000;
  quiz.current = i;
  quiz.phase = 'question';
  quiz.phaseStartedAt = Date.now();
  quiz.phaseEndsAt = quiz.phaseStartedAt + t;
  schedule(quiz, t, () => goReveal(quiz));
  broadcastState(quiz, true);
  save();
}

function goReveal(quiz) {
  if (quiz.status !== 'running' || quiz.phase !== 'question') return;
  invalidateRank(quiz);
  const t = quiz.settings.revealTime * 1000;
  quiz.phase = 'reveal';
  quiz.phaseEndsAt = Date.now() + t;
  schedule(quiz, t, () => goQuestion(quiz, quiz.current + 1));
  broadcastState(quiz, true);
  save();
}

function endQuiz(quiz) {
  const r = R(quiz);
  clearTimeout(r.timer);
  clearTimeout(r.earlyTimer);
  r.earlyTimer = null;
  invalidateRank(quiz);
  quiz.status = 'ended';
  quiz.phase = null;
  quiz.endedAt = Date.now();
  quiz.runId = quiz.runId || `${quiz.id}_${quiz.endedAt}`;
  broadcastState(quiz, true);
  saveNow();
  void persistCompletedRuntimeQuiz(quiz).catch((err) => {
    console.error('Failed to auto-persist ended live quiz:', err && err.message ? err.message : err);
  });
}

function resetQuiz(quiz) {
  const r = R(quiz);
  clearTimeout(r.timer);
  clearTimeout(r.earlyTimer);
  r.earlyTimer = null;
  quiz.status = 'lobby';
  quiz.current = -1;
  quiz.phase = null;
  quiz.phaseEndsAt = 0;
  quiz.startedAt = null;
  quiz.endedAt = null;
  quiz.runId = '';
  quiz.players = {};
  invalidateRank(quiz);
  io.to('play:' + quiz.id).emit('reset');
  io.in('play:' + quiz.id).socketsLeave('play:' + quiz.id);
  broadcastState(quiz);
  save();
}

function resumeAll() {
  for (const quiz of Object.values(quizzes)) {
    if (quiz.status !== 'running') continue;
    if (quiz.phase === 'reveal') goQuestion(quiz, quiz.current + 1);
    else goQuestion(quiz, Math.max(0, quiz.current));
  }
}

/* ------------------------------------------------------------------ */
/* Auth REST API                                                      */
/* ------------------------------------------------------------------ */
app.get('/api/auth/me', (req, res) => {
  const hasUsers = Object.keys(appDb.users).length > 0;
  const storage = pgPool ? 'postgres' : 'file';
  const authCtx = resolveAuthFromRequest(req);
  if (!authCtx) {
    return res.json({ user: null, token: null, hasUsers, storage });
  }
  return res.json({
    user: sanitizeUser(authCtx.user),
    token: authCtx.token,
    hasUsers,
    storage,
  });
});

app.post('/api/auth/register', async (req, res) => {
  try {
    const b = req.body || {};
    const email = String(b.email || '').trim().toLowerCase();
    if (!isAllowedAspiraEmail(email)) {
      return res.status(403).json({ error: DOMAIN_ERROR_MSG });
    }
    const password = String(b.password || '');
    if (password.length < 6 || password.length > 128) {
      return res.status(400).json({ error: 'Password must be between 6 and 128 characters.' });
    }
    const existing = Object.values(appDb.users).find((u) => u.email.toLowerCase() === email);
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists. Please sign in instead.' });
    }

    const uid = makeDbId('usr');
    const rawName = String(b.displayName || '').trim();
    const fallbackName = email.split('@')[0].replace(/[._-]+/g, ' ').trim() || 'Learner';
    const displayName = (rawName || fallbackName).slice(0, 80);
    const department = String(b.department || '').trim().slice(0, 80);
    const avatar = b.avatar
      ? cleanAvatar(b.avatar)
      : AVATARS[uid.charCodeAt(uid.length - 1) % AVATARS.length];
    const role = isSoleAdminEmail(email) ? 'admin' : 'employee';
    const { salt, hash } = hashPassword(password);
    const now = Date.now();

    const user = {
      uid,
      email,
      displayName,
      avatar,
      department,
      role,
      disabled: false,
      passwordSalt: salt,
      passwordHash: hash,
      createdAt: now,
      updatedAt: now,
    };
    await persistRecord('users', uid, user);
    saveAppDbFileNow();
    emitDbChanged(['publicProfiles', 'users']);

    const token = signSessionToken(user);
    setSessionCookie(res, req, token);
    return res.json({ user: sanitizeUser(user), token });
  } catch (e) {
    return res.status(400).json({ error: e.message || 'Registration failed.' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const b = req.body || {};
    const email = String(b.email || '').trim().toLowerCase();
    if (!isAllowedAspiraEmail(email)) {
      return res.status(403).json({ error: DOMAIN_ERROR_MSG });
    }
    const password = String(b.password || '');
    const user = Object.values(appDb.users).find((u) => u.email.toLowerCase() === email);
    if (!user || !verifyPassword(password, user.passwordSalt, user.passwordHash)) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }
    if (user.disabled) {
      return res.status(403).json({ error: 'Your account has been disabled by an administrator.' });
    }

    const expectedRole = effectiveRoleForUser(user);
    if (user.role !== expectedRole) {
      user.role = expectedRole;
      user.updatedAt = Date.now();
      await persistRecord('users', user.uid, user);
      saveAppDbFileNow();
    }

    const token = signSessionToken(user);
    setSessionCookie(res, req, token);
    return res.json({ user: sanitizeUser(user), token });
  } catch (e) {
    return res.status(500).json({ error: e.message || 'Sign in failed.' });
  }
});

app.post('/api/auth/logout', (req, res) => {
  clearSessionCookie(res, req);
  res.json({ ok: true });
});

app.patch('/api/auth/profile', requireAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    const cleanName = String(b.displayName || '').trim().slice(0, 80);
    if (!cleanName) return res.status(400).json({ error: 'Display name cannot be empty.' });
    const user = req.user;
    user.displayName = cleanName;
    if (b.avatar !== undefined) user.avatar = cleanAvatar(b.avatar);
    if (b.department !== undefined) user.department = String(b.department || '').trim().slice(0, 80);
    user.updatedAt = Date.now();
    await persistRecord('users', user.uid, user);
    saveAppDbFileNow();
    emitDbChanged(['publicProfiles', 'users']);
    res.json({ user: sanitizeUser(user) });
  } catch (e) {
    res.status(500).json({ error: e.message || 'Could not update profile.' });
  }
});

app.post('/api/auth/change-password', requireAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    const currentPassword = String(b.currentPassword || '');
    const newPassword = String(b.newPassword || '');
    if (!verifyPassword(currentPassword, req.user.passwordSalt, req.user.passwordHash)) {
      return res.status(400).json({ error: 'Current password is incorrect.' });
    }
    if (newPassword.length < 6 || newPassword.length > 128) {
      return res.status(400).json({ error: 'New password must be between 6 and 128 characters.' });
    }
    const { salt, hash } = hashPassword(newPassword);
    req.user.passwordSalt = salt;
    req.user.passwordHash = hash;
    req.user.updatedAt = Date.now();
    await persistRecord('users', req.user.uid, req.user);
    saveAppDbFileNow();
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message || 'Could not change password.' });
  }
});

/* ------------------------------------------------------------------ */
/* Courses, Videos, Quizzes, Progress, Leaderboard REST API           */
/* ------------------------------------------------------------------ */
app.get('/api/data/courses', requireAuth, (req, res) => {
  const includeAll = req.query.all === '1' && (req.user.role === 'host' || req.user.role === 'admin');
  const list = Object.values(appDb.courses)
    .filter((c) => includeAll || c.published)
    .sort(
      (a, b) =>
        (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0) ||
        (a.orderIndex ?? 0) - (b.orderIndex ?? 0)
    );
  res.json({ items: list });
});

async function createAppNotification({
  type,
  title,
  message,
  courseId = '',
  targetUid = '',
  link = '/courses',
  createdBy = '',
  createdByName = 'Admin',
}) {
  const id = makeDbId('notif');
  const now = Date.now();
  const record = {
    id,
    type: type === 'admin_reminder' ? 'admin_reminder' : 'new_course',
    title: String(title || 'Notification').trim().slice(0, 140),
    message: String(message || '').trim().slice(0, 400),
    courseId: String(courseId || '').slice(0, 128),
    targetUid: String(targetUid || '').slice(0, 128),
    link: String(link || '/courses').slice(0, 200),
    createdBy: String(createdBy || '').slice(0, 128),
    createdByName: String(createdByName || 'Admin').trim().slice(0, 80),
    createdAt: now,
  };
  await persistRecord('notifications', id, record);

  const all = Object.values(appDb.notifications || {}).sort(
    (a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0)
  );
  if (all.length > 100) {
    const stale = all.slice(100);
    await Promise.all(stale.map((item) => removeRecord('notifications', item.id)));
  }
  return record;
}

app.post('/api/data/courses', requireAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    const title = String(b.title || '').trim().slice(0, 150);
    if (!title) return res.status(400).json({ error: 'Course title is required.' });
    const id = makeDbId('course');
    const now = Date.now();
    const record = {
      id,
      title,
      description: String(b.description || '').trim().slice(0, 1000),
      category: String(b.category || '').trim().slice(0, 80) || 'General',
      published: Boolean(b.published),
      orderIndex: clampInt(b.orderIndex, 0, 10000, 1),
      createdBy: req.user.uid,
      createdAt: now,
      updatedAt: now,
    };
    await persistRecord('courses', id, record);
    if (record.published) {
      await createAppNotification({
        type: 'new_course',
        title: 'New Course Published',
        message: `"${record.title}" is now available. Watch the video and complete the quiz!`,
        courseId: record.id,
        targetUid: '',
        link: '/courses',
        createdBy: req.user.uid,
        createdByName: req.user.displayName,
      });
      saveAppDbFileNow();
      emitDbChanged(['courses', 'notifications']);
    } else {
      emitDbChanged(['courses']);
    }
    res.json({ id, item: record });
  } catch (e) {
    res.status(500).json({ error: e.message || 'Failed to create course.' });
  }
});

app.put('/api/data/courses/:id', requireAdmin, async (req, res) => {
  try {
    const course = appDb.courses[req.params.id];
    if (!course) return res.status(404).json({ error: 'Course not found.' });
    const wasPublished = Boolean(course.published);
    const b = req.body || {};
    const title = String(b.title || '').trim().slice(0, 150);
    if (!title) return res.status(400).json({ error: 'Course title is required.' });
    course.title = title;
    course.description = String(b.description || '').trim().slice(0, 1000);
    course.category = String(b.category || '').trim().slice(0, 80) || 'General';
    course.published = Boolean(b.published);
    course.orderIndex = clampInt(b.orderIndex, 0, 10000, course.orderIndex);
    course.updatedAt = Date.now();
    await persistRecord('courses', course.id, course);
    if (!wasPublished && course.published) {
      await createAppNotification({
        type: 'new_course',
        title: 'New Course Published',
        message: `"${course.title}" is now available. Watch the video and complete the quiz!`,
        courseId: course.id,
        targetUid: '',
        link: '/courses',
        createdBy: req.user.uid,
        createdByName: req.user.displayName,
      });
      saveAppDbFileNow();
      emitDbChanged(['courses', 'notifications']);
    } else {
      emitDbChanged(['courses']);
    }
    res.json({ item: course });
  } catch (e) {
    res.status(500).json({ error: e.message || 'Failed to update course.' });
  }
});

app.delete('/api/data/courses/:id', requireAdmin, async (req, res) => {
  try {
    const courseId = req.params.id;
    if (!appDb.courses[courseId]) return res.status(404).json({ error: 'Course not found.' });

    const childVideoIds = new Set(
      Object.values(appDb.videos)
        .filter((v) => v.courseId === courseId)
        .map((v) => v.id)
    );
    const childQuizIds = new Set(
      Object.values(appDb.videoQuizzes)
        .filter((q) => q.courseId === courseId || childVideoIds.has(q.videoId))
        .map((q) => q.id)
    );
    const childProgressIds = Object.values(appDb.videoProgress)
      .filter((p) => p.courseId === courseId || childVideoIds.has(p.videoId))
      .map((p) => p.id);
    const childNotificationIds = Object.values(appDb.notifications || {})
      .filter((n) => n && n.courseId === courseId)
      .map((n) => n.id);

    await Promise.all([
      removeRecord('courses', courseId),
      ...Array.from(childVideoIds).map((vid) => removeRecord('videos', vid)),
      ...Array.from(childQuizIds).map((qid) => removeRecord('videoQuizzes', qid)),
      ...childProgressIds.map((pid) => removeRecord('videoProgress', pid)),
      ...childNotificationIds.map((nid) => removeRecord('notifications', nid)),
    ]);
    saveAppDbFileNow();
    emitDbChanged(['courses', 'videos', 'videoQuizzes', 'videoProgress', 'notifications']);
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message || 'Failed to delete course.' });
  }
});

app.get('/api/data/videos', requireAuth, (req, res) => {
  const includeAll = req.query.all === '1' && (req.user.role === 'host' || req.user.role === 'admin');
  const list = Object.values(appDb.videos)
    .filter((v) => includeAll || v.published)
    .sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0));
  res.json({ items: list });
});

app.post('/api/data/videos', requireAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    const courseId = String(b.courseId || '').trim();
    if (!appDb.courses[courseId]) return res.status(400).json({ error: 'Parent course not found.' });
    const title = String(b.title || '').trim().slice(0, 150);
    const videoUrl = String(b.videoUrl || '').trim().slice(0, 500);
    if (!title || !isSafeHttpUrl(videoUrl)) {
      return res.status(400).json({ error: 'Valid lesson title and http/https video URL are required.' });
    }
    const id = makeDbId('video');
    const now = Date.now();
    const record = {
      id,
      courseId,
      title,
      description: String(b.description || '').trim().slice(0, 1000),
      videoUrl,
      durationLabel: String(b.durationLabel || '').trim().slice(0, 30),
      orderIndex: clampInt(b.orderIndex, 0, 10000, 1),
      published: Boolean(b.published),
      quizId: '',
      createdBy: req.user.uid,
      createdAt: now,
      updatedAt: now,
    };
    await persistRecord('videos', id, record);
    emitDbChanged(['videos']);
    res.json({ id, item: record });
  } catch (e) {
    res.status(500).json({ error: e.message || 'Failed to add video.' });
  }
});

app.put('/api/data/videos/:id', requireAdmin, async (req, res) => {
  try {
    const video = appDb.videos[req.params.id];
    if (!video) return res.status(404).json({ error: 'Video not found.' });
    const b = req.body || {};
    if (b.courseId !== undefined) {
      if (!appDb.courses[b.courseId]) return res.status(400).json({ error: 'Parent course not found.' });
      video.courseId = b.courseId;
    }
    if (b.title !== undefined) {
      const title = String(b.title).trim().slice(0, 150);
      if (!title) return res.status(400).json({ error: 'Lesson title cannot be empty.' });
      video.title = title;
    }
    if (b.description !== undefined) video.description = String(b.description).trim().slice(0, 1000);
    if (b.videoUrl !== undefined) {
      const url = String(b.videoUrl).trim().slice(0, 500);
      if (!isSafeHttpUrl(url)) return res.status(400).json({ error: 'Invalid video URL.' });
      video.videoUrl = url;
    }
    if (b.durationLabel !== undefined) video.durationLabel = String(b.durationLabel).trim().slice(0, 30);
    if (b.orderIndex !== undefined) video.orderIndex = clampInt(b.orderIndex, 0, 10000, video.orderIndex);
    if (b.published !== undefined) video.published = Boolean(b.published);
    if (b.quizId !== undefined) video.quizId = String(b.quizId).slice(0, 128);
    video.updatedAt = Date.now();
    await persistRecord('videos', video.id, video);
    emitDbChanged(['videos']);
    res.json({ item: video });
  } catch (e) {
    res.status(500).json({ error: e.message || 'Failed to update video.' });
  }
});

app.delete('/api/data/videos/:id', requireAdmin, async (req, res) => {
  try {
    const videoId = req.params.id;
    const video = appDb.videos[videoId];
    if (!video) return res.status(404).json({ error: 'Video not found.' });

    const childQuizIds = Object.values(appDb.videoQuizzes)
      .filter((q) => q.videoId === videoId || (video.quizId && q.id === video.quizId))
      .map((q) => q.id);
    const childProgressIds = Object.values(appDb.videoProgress)
      .filter((p) => p.videoId === videoId)
      .map((p) => p.id);

    await Promise.all([
      removeRecord('videos', videoId),
      ...childQuizIds.map((qid) => removeRecord('videoQuizzes', qid)),
      ...childProgressIds.map((pid) => removeRecord('videoProgress', pid)),
    ]);
    saveAppDbFileNow();
    emitDbChanged(['videos', 'videoQuizzes', 'videoProgress']);
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message || 'Failed to delete video.' });
  }
});

app.get('/api/data/video-quizzes', requireAuth, (req, res) => {
  const includeAll = req.query.all === '1' && (req.user.role === 'host' || req.user.role === 'admin');
  const list = Object.values(appDb.videoQuizzes).filter((q) => includeAll || q.published);
  res.json({ items: list });
});

app.post('/api/data/video-quizzes', requireAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    const videoId = String(b.videoId || '').trim();
    const video = appDb.videos[videoId];
    if (!video) return res.status(400).json({ error: 'Target video lesson not found.' });
    const questions = cleanQuestions(b.questions).slice(0, 100);
    const existingId =
      typeof b.existingQuizId === 'string' && appDb.videoQuizzes[b.existingQuizId]
        ? b.existingQuizId
        : video.quizId && appDb.videoQuizzes[video.quizId]
          ? video.quizId
          : null;
    const quizId = existingId || makeDbId('vq');
    const now = Date.now();

    if (existingId && appDb.videoQuizzes[existingId]) {
      const qz = appDb.videoQuizzes[existingId];
      qz.title = String(b.title || qz.title).trim().slice(0, 150) || qz.title;
      qz.pointsPerQuestion = clampInt(b.pointsPerQuestion, 10, 1000, 100);
      qz.passPercent = clampInt(b.passPercent, 0, 100, 60);
      qz.secondsPerQuestion = clampInt(b.secondsPerQuestion, 5, 300, qz.secondsPerQuestion || 30);
      qz.published = b.published === undefined ? qz.published : Boolean(b.published);
      qz.questions = questions;
      qz.updatedAt = now;
      await persistRecord('videoQuizzes', quizId, qz);
    } else {
      const qz = {
        id: quizId,
        courseId: video.courseId,
        videoId: video.id,
        title: String(b.title || `${video.title} — Quiz`).trim().slice(0, 150),
        pointsPerQuestion: clampInt(b.pointsPerQuestion, 10, 1000, 100),
        passPercent: clampInt(b.passPercent, 0, 100, 60),
        secondsPerQuestion: clampInt(b.secondsPerQuestion, 5, 300, 30),
        published: b.published === undefined ? true : Boolean(b.published),
        questions,
        createdBy: req.user.uid,
        createdAt: now,
        updatedAt: now,
      };
      video.quizId = quizId;
      video.updatedAt = now;
      await Promise.all([
        persistRecord('videoQuizzes', quizId, qz),
        persistRecord('videos', video.id, video),
      ]);
    }
    emitDbChanged(['videoQuizzes', 'videos']);
    res.json({ id: quizId, item: appDb.videoQuizzes[quizId] });
  } catch (e) {
    res.status(400).json({ error: e.message || 'Failed to save video quiz.' });
  }
});

app.get('/api/data/progress', requireAuth, (req, res) => {
  const map = {};
  for (const p of Object.values(appDb.videoProgress)) {
    if (p.userId === req.user.uid) {
      map[p.videoId] = p;
    }
  }
  res.json({ map });
});

app.post('/api/data/progress', requireAuth, async (req, res) => {
  try {
    const b = req.body || {};
    const videoId = String(b.videoId || '').trim();
    const video = appDb.videos[videoId];
    if (!video) return res.status(404).json({ error: 'Video not found.' });
    const progressId = `${req.user.uid}_${videoId}`;
    const prev = appDb.videoProgress[progressId];

    const watchedSeconds = Math.max(
      prev ? Number(prev.watchedSeconds || 0) : 0,
      clampInt(b.watchedSeconds, 0, 86400, 0)
    );
    const durationSeconds = clampInt(b.durationSeconds, 0, 86400, prev ? prev.durationSeconds : 0);
    const percentWatched = Math.min(
      100,
      Math.max(prev ? Number(prev.percentWatched || 0) : 0, clampInt(b.percentWatched, 0, 100, 0))
    );
    const completed = Boolean(prev && prev.completed) || Boolean(b.completed);

    const record = {
      id: progressId,
      userId: req.user.uid,
      courseId: video.courseId,
      videoId,
      watchedSeconds,
      durationSeconds,
      percentWatched,
      completed,
      updatedAt: Date.now(),
    };
    await persistRecord('videoProgress', progressId, record);
    emitDbChanged(['videoProgress']);
    res.json({ item: record });
  } catch (e) {
    res.status(500).json({ error: e.message || 'Failed to save video progress.' });
  }
});

app.get('/api/data/attempts', requireAuth, (req, res) => {
  const map = {};
  for (const a of Object.values(appDb.quizAttempts)) {
    if (a.userId === req.user.uid) {
      map[a.quizId] = a;
    }
  }
  res.json({ map });
});

app.post('/api/data/quiz-attempts', requireAuth, async (req, res) => {
  try {
    const b = req.body || {};
    const quizId = String(b.quizId || '').trim();
    const quiz = appDb.videoQuizzes[quizId];
    if (!quiz) return res.status(404).json({ error: 'Quiz not found.' });

    const progress = appDb.videoProgress[`${req.user.uid}_${quiz.videoId}`];
    if (!progress || !progress.completed) {
      return res.status(403).json({ error: 'Watch at least 90% of the lesson video before submitting this quiz.' });
    }

    const attemptId = `${req.user.uid}_${quiz.id}`;
    if (appDb.quizAttempts[attemptId]) {
      return res.status(409).json({ error: 'You have already completed this quiz.' });
    }

    const timedOut = Boolean(b.timedOut);
    const choicesObj = b.choices && typeof b.choices === 'object' ? b.choices : {};
    const answers = quiz.questions.map((q, idx) => {
      const rawChoice = choicesObj[idx];
      const parsed = rawChoice === undefined || rawChoice === null ? NaN : parseInt(rawChoice, 10);
      const validChoice = Number.isInteger(parsed) && parsed >= 0 && parsed < q.options.length;
      if (!validChoice && !timedOut) {
        throw new Error(`Please answer question ${idx + 1}.`);
      }
      const choice = validChoice ? parsed : -1;
      const ok = validChoice && choice === q.answer;
      const pts = ok ? quiz.pointsPerQuestion : 0;
      return {
        qIndex: idx,
        choice,
        correctIndex: q.answer,
        ok,
        pts,
      };
    });

    const correctCount = answers.filter((a) => a.ok).length;
    const score = answers.reduce((s, a) => s + a.pts, 0);
    const maxScore = Math.max(1, quiz.questions.length * quiz.pointsPerQuestion);
    const pct = Math.round((score / maxScore) * 100);
    const passed = pct >= quiz.passPercent;
    const period = getCurrentPeriodIST();
    const now = Date.now();

    const attempt = {
      id: attemptId,
      userId: req.user.uid,
      quizId: quiz.id,
      videoId: quiz.videoId,
      courseId: quiz.courseId,
      quizTitle: quiz.title.slice(0, 160),
      score,
      maxScore,
      correctCount,
      totalQuestions: quiz.questions.length,
      passed,
      answers,
      timedOut,
      quarterKey: period.quarterKey,
      fyKey: period.fyKey,
      submittedAt: now,
    };

    const scoreEntryId = `vq_${req.user.uid}_${quiz.id}`;
    const scoreEntry = {
      id: scoreEntryId,
      userId: req.user.uid,
      displayName: req.user.displayName.slice(0, 80),
      avatar: req.user.avatar.slice(0, 16),
      sourceType: 'video_quiz',
      sourceId: quiz.id,
      sourceTitle: quiz.title.slice(0, 160),
      points: score,
      correctCount,
      totalQuestions: quiz.questions.length,
      quarterKey: period.quarterKey,
      fyKey: period.fyKey,
      awardedAt: now,
    };

    await Promise.all([
      persistRecord('quizAttempts', attemptId, attempt),
      persistRecord('scoreEntries', scoreEntryId, scoreEntry),
    ]);
    saveAppDbFileNow();
    emitDbChanged(['quizAttempts', 'scoreEntries']);
    res.json({ attempt, scoreEntry });
  } catch (e) {
    res.status(400).json({ error: e.message || 'Failed to submit quiz.' });
  }
});

function isHiddenOnLeaderboard(displayName, userId) {
  const hiddenMap = appDb.leaderboardHidden || {};
  const canonical = canonicalPlayerKey(displayName);
  const uid = String(userId || '').trim();
  const userRecord = uid ? appDb.users[uid] : null;
  const userCanonical = userRecord ? canonicalPlayerKey(userRecord.displayName) : '';
  for (const rec of Object.values(hiddenMap)) {
    if (!rec) continue;
    if (uid && rec.userId && rec.userId === uid) return true;
    const recCanonical = rec.key || canonicalPlayerKey(rec.displayName);
    if (canonical && recCanonical === canonical) return true;
    if (userCanonical && recCanonical === userCanonical) return true;
  }
  return false;
}

app.get('/api/data/scores', requireAuth, (req, res) => {
  const mineOnly = req.query.mine === '1';
  const includeHidden = req.query.includeHidden === '1' && req.user.role === 'admin';
  const myCanonical = canonicalPlayerKey(req.user.displayName);
  const items = Object.values(appDb.scoreEntries).filter((s) => {
    if (mineOnly) {
      if (s.userId === req.user.uid) return true;
      return !appDb.users[s.userId] && myCanonical && canonicalPlayerKey(s.displayName) === myCanonical;
    }
    if (!includeHidden && isHiddenOnLeaderboard(s.displayName, s.userId)) {
      return false;
    }
    return true;
  });
  res.json({ items });
});

app.post('/api/data/live-scores', requireAuth, async (req, res) => {
  try {
    const b = req.body || {};
    const safeRun = String(b.runId || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 96);
    if (!safeRun) return res.status(400).json({ error: 'Invalid runId.' });
    const entryId = `lq_${safeRun}_${req.user.uid}`.slice(0, 128);
    if (appDb.scoreEntries[entryId]) {
      return res.json({ item: appDb.scoreEntries[entryId] });
    }
    const myKey = canonicalPlayerKey(req.user.displayName);
    const existingByCanonical = myKey
      ? Object.values(appDb.scoreEntries).find(
          (e) => e.sourceId === safeRun && canonicalPlayerKey(e.displayName) === myKey
        )
      : null;
    if (existingByCanonical) {
      return res.json({ item: existingByCanonical });
    }
    const runtimeQuiz = Object.values(quizzes).find((q) => q.runId === safeRun);
    const runtimePlayer = runtimeQuiz
      ? Object.values(runtimeQuiz.players || {}).find((p) => p.uid === req.user.uid)
      : null;
    const period = getCurrentPeriodIST();
    const entry = {
      id: entryId,
      userId: req.user.uid,
      displayName: req.user.displayName.slice(0, 80),
      avatar: req.user.avatar.slice(0, 16),
      sourceType: 'live_quiz',
      sourceId: safeRun,
      sourceTitle: String((runtimeQuiz && runtimeQuiz.title) || b.quizTitle || 'Live Quiz').trim().slice(0, 160),
      points: clampInt(runtimePlayer ? runtimePlayer.score : b.score, 0, 200000, 0),
      correctCount: clampInt(runtimePlayer ? runtimePlayer.correct : b.correctCount, 0, 500, 0),
      totalQuestions: clampInt(runtimeQuiz ? runtimeQuiz.questions.length : b.totalQuestions, 1, 500, 1),
      quarterKey: period.quarterKey,
      fyKey: period.fyKey,
      awardedAt: Date.now(),
    };
    await persistRecord('scoreEntries', entryId, entry);
    saveAppDbFileNow();
    emitDbChanged(['scoreEntries']);
    res.json({ item: entry });
  } catch (e) {
    res.status(500).json({ error: e.message || 'Failed to record live score.' });
  }
});

function sanitizeLiveQuizForViewer(lq, user) {
  if (user.role === 'admin' || lq.createdBy === user.uid) {
    return lq;
  }
  return {
    ...lq,
    questions: (lq.questions || []).map(() => ({ q: '', options: [], answer: -1 })),
  };
}

app.get('/api/data/live-quizzes', requireAuth, (req, res) => {
  const onlyActive = req.query.active === '1';
  const isHostOrAdmin = req.user.role === 'host' || req.user.role === 'admin';
  if (!onlyActive && !isHostOrAdmin) {
    return res.status(403).json({ error: 'Host or Admin permissions are required.' });
  }
  const items = Object.values(appDb.liveQuizzes)
    .filter((lq) => {
      const isActive = lq.status === 'lobby' || lq.status === 'running';
      if (onlyActive) return isActive;
      if (req.user.role === 'admin') return true;
      return lq.createdBy === req.user.uid || isActive;
    })
    .map((lq) => sanitizeLiveQuizForViewer(lq, req.user));
  res.json({ items });
});

app.post('/api/data/live-quizzes', requireHost, async (req, res) => {
  try {
    const b = req.body || {};
    const title = String(b.title || '').trim().slice(0, 150);
    if (!title) return res.status(400).json({ error: 'Enter a live quiz title.' });
    const questions = cleanQuestions(b.questions);
    const id = typeof b.id === 'string' && b.id.trim() ? b.id.trim().slice(0, 128) : makeDbId('lq');
    const existing = appDb.liveQuizzes[id];
    const now = Date.now();

    if (existing) {
      if (req.user.role !== 'admin' && existing.createdBy !== req.user.uid) {
        return res.status(403).json({ error: 'You can only edit live quizzes you created.' });
      }
      existing.title = title;
      existing.defaultTime = clampInt(b.defaultTime, 5, 600, 20);
      existing.revealTime = clampInt(b.revealTime, 3, 120, 6);
      existing.speedBonus = Boolean(b.speedBonus);
      existing.shuffleQuestions = Boolean(b.shuffleQuestions);
      existing.countsTowardLeaderboard = Boolean(b.countsTowardLeaderboard);
      existing.openOnQuizTab = Boolean(b.openOnQuizTab);
      if (b.activeCode !== undefined) existing.activeCode = String(b.activeCode).slice(0, 12);
      if (b.activeServerId !== undefined) existing.activeServerId = String(b.activeServerId).slice(0, 64);
      if (['draft', 'lobby', 'running', 'ended'].includes(b.status)) existing.status = b.status;
      existing.questions = questions;
      existing.updatedAt = now;
      await persistRecord('liveQuizzes', id, existing);
    } else {
      const record = {
        id,
        title,
        defaultTime: clampInt(b.defaultTime, 5, 600, 20),
        revealTime: clampInt(b.revealTime, 3, 120, 6),
        speedBonus: b.speedBonus === undefined ? true : Boolean(b.speedBonus),
        shuffleQuestions: Boolean(b.shuffleQuestions),
        countsTowardLeaderboard: b.countsTowardLeaderboard === undefined ? true : Boolean(b.countsTowardLeaderboard),
        openOnQuizTab: b.openOnQuizTab === undefined ? true : Boolean(b.openOnQuizTab),
        activeCode: String(b.activeCode || '').slice(0, 12),
        activeServerId: String(b.activeServerId || '').slice(0, 64),
        status: ['draft', 'lobby', 'running', 'ended'].includes(b.status) ? b.status : 'draft',
        questions,
        createdBy: req.user.uid,
        createdAt: now,
        updatedAt: now,
      };
      await persistRecord('liveQuizzes', id, record);
    }
    emitDbChanged(['liveQuizzes']);
    res.json({ id, item: appDb.liveQuizzes[id] });
  } catch (e) {
    res.status(400).json({ error: e.message || 'Failed to save live quiz.' });
  }
});

app.patch('/api/data/live-quizzes/:id/session', requireHost, async (req, res) => {
  try {
    const lq = appDb.liveQuizzes[req.params.id];
    if (!lq) return res.status(404).json({ error: 'Live quiz not found.' });
    if (req.user.role !== 'admin' && lq.createdBy !== req.user.uid) {
      return res.status(403).json({ error: 'Not authorized to update this live quiz.' });
    }
    const b = req.body || {};
    if (b.activeCode !== undefined) lq.activeCode = String(b.activeCode).slice(0, 12);
    if (b.activeServerId !== undefined) lq.activeServerId = String(b.activeServerId).slice(0, 64);
    if (['draft', 'lobby', 'running', 'ended'].includes(b.status)) lq.status = b.status;
    lq.updatedAt = Date.now();
    await persistRecord('liveQuizzes', lq.id, lq);
    emitDbChanged(['liveQuizzes']);
    res.json({ item: lq });
  } catch (e) {
    res.status(500).json({ error: e.message || 'Failed to update live quiz session.' });
  }
});

app.delete('/api/data/live-quizzes/:id', requireHost, async (req, res) => {
  try {
    const lq = appDb.liveQuizzes[req.params.id];
    if (!lq) return res.status(404).json({ error: 'Live quiz not found.' });
    if (req.user.role !== 'admin' && lq.createdBy !== req.user.uid) {
      return res.status(403).json({ error: 'Not authorized to delete this live quiz.' });
    }
    await removeRecord('liveQuizzes', req.params.id);
    emitDbChanged(['liveQuizzes']);
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message || 'Failed to delete live quiz.' });
  }
});

app.get('/api/data/live-runs', requireAuth, (req, res) => {
  const includeHidden = req.query.includeHidden === '1' && req.user.role === 'admin';
  const items = Object.values(appDb.liveQuizRuns)
    .sort((a, b) => (b.endedAt || 0) - (a.endedAt || 0))
    .map((run) => {
      if (includeHidden || !Array.isArray(run.standings)) return run;
      const filtered = run.standings
        .filter((s) => !isHiddenOnLeaderboard(s.name, s.uid))
        .map((s, idx) => ({ ...s, rank: idx + 1 }));
      return {
        ...run,
        standings: filtered,
      };
    });
  res.json({ items });
});

async function recordCompletedLiveRun({
  safeRunId,
  liveQuizId,
  code,
  title,
  countsTowardLeaderboard,
  hostUid,
  totalQuestions,
  standings,
}) {
  const period = getCurrentPeriodIST();
  const writes = [];
  const now = Date.now();

  if (!appDb.liveQuizRuns[safeRunId]) {
    const runRecord = {
      id: safeRunId,
      liveQuizId: String(liveQuizId || '').slice(0, 128),
      code: String(code || '').slice(0, 12),
      title,
      countsTowardLeaderboard,
      quarterKey: period.quarterKey,
      fyKey: period.fyKey,
      hostUid,
      playerCount: standings.length,
      standings,
      endedAt: now,
    };
    writes.push(persistRecord('liveQuizRuns', safeRunId, runRecord));
  }

  if (countsTowardLeaderboard) {
    for (const s of standings) {
      if (!s || Number(s.answered || 0) <= 0) continue;
      const cleanName = preferredDisplayName(s.name);
      const pKey = canonicalPlayerKey(cleanName);
      const resolvedUid =
        (s.uid && String(s.uid).trim()) ||
        findUidByDisplayName(cleanName) ||
        `guest_${slugifyPlayerKey(pKey || s.name)}`;
      const entryId = `lq_${safeRunId}_${resolvedUid}`.slice(0, 128);
      const alreadyExists =
        Boolean(appDb.scoreEntries[entryId]) ||
        (pKey &&
          Object.values(appDb.scoreEntries).some(
            (e) => e.sourceId === safeRunId && canonicalPlayerKey(e.displayName) === pKey
          ));
      if (!alreadyExists) {
        const entryRecord = {
          id: entryId,
          userId: resolvedUid,
          displayName: cleanName.slice(0, 80),
          avatar: cleanAvatar(s.avatar),
          sourceType: 'live_quiz',
          sourceId: safeRunId,
          sourceTitle: title.slice(0, 160),
          points: clampInt(s.score, 0, 200000, 0),
          correctCount: clampInt(s.correct, 0, 500, 0),
          totalQuestions,
          quarterKey: period.quarterKey,
          fyKey: period.fyKey,
          awardedAt: now,
        };
        writes.push(persistRecord('scoreEntries', entryId, entryRecord));
      }
    }
  }

  if (liveQuizId && appDb.liveQuizzes[liveQuizId]) {
    appDb.liveQuizzes[liveQuizId].status = 'ended';
    appDb.liveQuizzes[liveQuizId].updatedAt = now;
    writes.push(persistRecord('liveQuizzes', liveQuizId, appDb.liveQuizzes[liveQuizId]));
  }

  if (writes.length > 0) {
    await Promise.all(writes);
    saveAppDbFileNow();
    emitDbChanged(['liveQuizRuns', 'scoreEntries', 'liveQuizzes']);
  }
  return appDb.liveQuizRuns[safeRunId];
}

async function persistCompletedRuntimeQuiz(quiz) {
  if (!quiz || !quiz.runId) return;
  const safeRunId = String(quiz.runId).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  const standings = ranked(quiz).list.slice(0, 500).map((x, i) => ({
    rank: i + 1,
    uid: x.p.uid || '',
    name: x.p.name,
    avatar: x.p.avatar || AVATARS[0],
    score: x.p.score,
    correct: x.p.correct,
    answered: Object.keys(x.p.answers || {}).length,
  }));
  await recordCompletedLiveRun({
    safeRunId,
    liveQuizId: quiz.liveQuizId || '',
    code: quiz.code || '',
    title: String(quiz.title || 'Live Quiz').trim().slice(0, 150),
    countsTowardLeaderboard: quiz.settings.countsTowardLeaderboard !== false,
    hostUid: quiz.hostUid || 'host',
    totalQuestions: quiz.questions.length || 1,
    standings,
  });
}

app.post('/api/data/live-runs', requireHost, async (req, res) => {
  try {
    const b = req.body || {};
    const safeRunId = String(b.runId || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
    if (!safeRunId) return res.status(400).json({ error: 'Invalid runId.' });
    const runtimeQuiz = Object.values(quizzes).find((q) => q.runId === safeRunId);
    const savedLq = b.liveQuizId ? appDb.liveQuizzes[b.liveQuizId] : null;
    if (
      req.user.role !== 'admin' &&
      runtimeQuiz &&
      runtimeQuiz.hostUid !== req.user.uid
    ) {
      return res.status(403).json({ error: 'Only the session host or an admin can record this run.' });
    }
    if (
      req.user.role !== 'admin' &&
      !runtimeQuiz &&
      savedLq &&
      savedLq.createdBy !== req.user.uid
    ) {
      return res.status(403).json({ error: 'Only the quiz owner or an admin can record this run.' });
    }
    const standings = runtimeQuiz
      ? ranked(runtimeQuiz).list.slice(0, 500).map((x, i) => ({
          rank: i + 1,
          uid: x.p.uid || '',
          name: x.p.name,
          avatar: x.p.avatar || AVATARS[0],
          score: x.p.score,
          correct: x.p.correct,
          answered: Object.keys(x.p.answers || {}).length,
        }))
      : (Array.isArray(b.standings) ? b.standings.slice(0, 500) : []);
    const totalQuestions = runtimeQuiz
      ? runtimeQuiz.questions.length
      : clampInt(b.totalQuestions, 1, 500, 1);
    const title = String((runtimeQuiz && runtimeQuiz.title) || b.title || 'Live Quiz').trim().slice(0, 150);
    const countsTowardLeaderboard = runtimeQuiz
      ? runtimeQuiz.settings.countsTowardLeaderboard !== false
      : Boolean(b.countsTowardLeaderboard);

    const item = await recordCompletedLiveRun({
      safeRunId,
      liveQuizId: String((runtimeQuiz && runtimeQuiz.liveQuizId) || b.liveQuizId || '').slice(0, 128),
      code: String((runtimeQuiz && runtimeQuiz.code) || b.code || '').slice(0, 12),
      title,
      countsTowardLeaderboard,
      hostUid: (runtimeQuiz && runtimeQuiz.hostUid) || req.user.uid,
      totalQuestions,
      standings,
    });
    res.json({ item });
  } catch (e) {
    res.status(500).json({ error: e.message || 'Failed to record live run.' });
  }
});

app.get('/api/data/profiles', requireAuth, (req, res) => {
  const items = Object.values(appDb.users).map(toPublicProfile);
  res.json({ items });
});

app.get('/api/data/leaderboard-hidden', requireAuth, (req, res) => {
  const items = Object.values(appDb.leaderboardHidden || {});
  res.json({ items });
});

app.post('/api/admin/leaderboard-hidden', requireAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    const hidden = Boolean(b.hidden);
    const displayName = String(b.displayName || '').trim().slice(0, 100);
    const rawKey = String(b.key || '').trim().slice(0, 128);
    const userId = String(b.userId || '').trim().slice(0, 128);
    const canonical = canonicalPlayerKey(displayName || rawKey);
    const safeKey = canonical || rawKey.toLowerCase() || userId;
    if (!safeKey) {
      return res.status(400).json({ error: 'Participant key or display name is required.' });
    }

    if (hidden) {
      const record = {
        key: safeKey,
        displayName: displayName || safeKey,
        userId: userId || '',
        hiddenAt: Date.now(),
        hiddenBy: req.user.uid,
      };
      await persistRecord('leaderboardHidden', safeKey, record);
      saveAppDbFileNow();
      emitDbChanged(['leaderboardHidden']);
      return res.json({ ok: true, item: record });
    } else {
      const toRemove = new Set([safeKey]);
      if (rawKey) toRemove.add(rawKey);
      if (userId) toRemove.add(userId);
      for (const [docId, rec] of Object.entries(appDb.leaderboardHidden || {})) {
        if (!rec) continue;
        if (
          rec.key === safeKey ||
          (userId && rec.userId === userId) ||
          (canonical && canonicalPlayerKey(rec.displayName) === canonical)
        ) {
          toRemove.add(docId);
        }
      }
      await Promise.all(
        Array.from(toRemove).map((docId) => removeRecord('leaderboardHidden', docId))
      );
      saveAppDbFileNow();
      emitDbChanged(['leaderboardHidden']);
      return res.json({ ok: true });
    }
  } catch (e) {
    return res.status(500).json({ error: e.message || 'Failed to update leaderboard visibility.' });
  }
});

/* ------------------------------------------------------------------ */
/* Admin Users, Retakes & JSON Backup REST API                        */
/* ------------------------------------------------------------------ */
app.get('/api/admin/pending-summary', requireAdmin, (req, res) => {
  const publishedCourses = Object.values(appDb.courses).filter((c) => c && c.published);
  const publishedCourseIds = new Set(publishedCourses.map((c) => c.id));
  const publishedVideos = Object.values(appDb.videos).filter(
    (v) => v && v.published && publishedCourseIds.has(v.courseId)
  );
  const videosByCourse = new Map();
  const publishedVideoById = new Map();
  for (const v of publishedVideos) {
    publishedVideoById.set(v.id, v);
    const list = videosByCourse.get(v.courseId) || [];
    list.push(v);
    videosByCourse.set(v.courseId, list);
  }
  const activeCourses = publishedCourses.filter(
    (c) => (videosByCourse.get(c.id) || []).length > 0
  );
  const activeCourseById = new Map(activeCourses.map((c) => [c.id, c]));
  const publishedQuizzes = Object.values(appDb.videoQuizzes).filter(
    (q) => q && q.published && publishedVideoById.has(q.videoId)
  );

  const categoryMap = new Map();
  for (const c of activeCourses) {
    const cat = String(c.category || 'General').trim() || 'General';
    if (!categoryMap.has(cat)) {
      categoryMap.set(cat, { courses: [], videos: [], quizzes: [] });
    }
    const bucket = categoryMap.get(cat);
    bucket.courses.push(c);
    const vids = videosByCourse.get(c.id) || [];
    bucket.videos.push(...vids);
  }
  for (const q of publishedQuizzes) {
    const vid = publishedVideoById.get(q.videoId);
    const parentCourse = vid ? activeCourseById.get(vid.courseId) : null;
    if (!parentCourse) continue;
    const cat = String(parentCourse.category || 'General').trim() || 'General';
    if (!categoryMap.has(cat)) {
      categoryMap.set(cat, { courses: [], videos: [], quizzes: [] });
    }
    categoryMap.get(cat).quizzes.push(q);
  }

  const categories = Array.from(categoryMap.keys()).sort((a, b) => a.localeCompare(b));

  const items = [];
  for (const u of Object.values(appDb.users)) {
    if (!u || u.disabled) continue;
    if (isHiddenOnLeaderboard(u.displayName, u.uid)) continue;

    let completedCourses = 0;
    for (const c of activeCourses) {
      const vids = videosByCourse.get(c.id) || [];
      const allWatched = vids.every((v) => {
        const prog = appDb.videoProgress[`${u.uid}_${v.id}`];
        return Boolean(prog && prog.completed);
      });
      if (allWatched) completedCourses += 1;
    }

    let completedVideos = 0;
    for (const v of publishedVideos) {
      const prog = appDb.videoProgress[`${u.uid}_${v.id}`];
      if (prog && prog.completed) completedVideos += 1;
    }

    let completedQuizzes = 0;
    for (const q of publishedQuizzes) {
      if (appDb.quizAttempts[`${u.uid}_${q.id}`]) {
        completedQuizzes += 1;
      }
    }

    const byCategory = categories.map((cat) => {
      const bucket = categoryMap.get(cat);
      let catCompletedCourses = 0;
      for (const c of bucket.courses) {
        const vids = videosByCourse.get(c.id) || [];
        const allWatched = vids.every((v) => {
          const prog = appDb.videoProgress[`${u.uid}_${v.id}`];
          return Boolean(prog && prog.completed);
        });
        if (allWatched) catCompletedCourses += 1;
      }
      let catCompletedVideos = 0;
      for (const v of bucket.videos) {
        const prog = appDb.videoProgress[`${u.uid}_${v.id}`];
        if (prog && prog.completed) catCompletedVideos += 1;
      }
      let catCompletedQuizzes = 0;
      for (const q of bucket.quizzes) {
        if (appDb.quizAttempts[`${u.uid}_${q.id}`]) {
          catCompletedQuizzes += 1;
        }
      }
      return {
        category: cat,
        totalCourses: bucket.courses.length,
        completedCourses: catCompletedCourses,
        pendingCourses: bucket.courses.length - catCompletedCourses,
        totalVideos: bucket.videos.length,
        completedVideos: catCompletedVideos,
        pendingVideos: bucket.videos.length - catCompletedVideos,
        totalQuizzes: bucket.quizzes.length,
        completedQuizzes: catCompletedQuizzes,
        pendingQuizzes: bucket.quizzes.length - catCompletedQuizzes,
      };
    });

    items.push({
      uid: u.uid,
      displayName: u.displayName || 'User',
      avatar: u.avatar || '🦊',
      department: u.department || '',
      role: u.role || 'employee',
      pendingCourses: activeCourses.length - completedCourses,
      completedCourses,
      pendingVideos: publishedVideos.length - completedVideos,
      completedVideos,
      pendingQuizzes: publishedQuizzes.length - completedQuizzes,
      completedQuizzes,
      byCategory,
    });
  }

  items.sort(
    (a, b) =>
      b.pendingCourses + b.pendingQuizzes - (a.pendingCourses + a.pendingQuizzes) ||
      a.displayName.localeCompare(b.displayName)
  );

  res.json({
    totals: {
      totalCourses: activeCourses.length,
      totalVideos: publishedVideos.length,
      totalQuizzes: publishedQuizzes.length,
    },
    categories,
    items,
  });
});

app.get('/api/data/notifications', requireAuth, (req, res) => {
  const uid = req.user.uid;
  const state = appDb.notificationStates[uid] || { uid, lastReadAt: 0, dismissedIds: [] };
  const dismissedSet = new Set(Array.isArray(state.dismissedIds) ? state.dismissedIds : []);
  const lastReadAt = Number(state.lastReadAt) || 0;

  const items = Object.values(appDb.notifications || {})
    .filter((n) => n && (!n.targetUid || n.targetUid === uid) && !dismissedSet.has(n.id))
    .sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0))
    .slice(0, 40)
    .map((n) => ({
      id: n.id,
      type: n.type,
      title: n.title,
      message: n.message,
      courseId: n.courseId || '',
      link: n.link || '/courses',
      createdByName: n.createdByName || 'Admin',
      createdAt: n.createdAt,
      unread: (Number(n.createdAt) || 0) > lastReadAt,
    }));

  res.json({
    items,
    lastReadAt,
    unreadCount: items.filter((n) => n.unread).length,
  });
});

app.post('/api/data/notifications/read', requireAuth, async (req, res) => {
  try {
    const uid = req.user.uid;
    const b = req.body || {};
    const prev = appDb.notificationStates[uid] || { uid, lastReadAt: 0, dismissedIds: [] };
    const dismissedSet = new Set(Array.isArray(prev.dismissedIds) ? prev.dismissedIds : []);
    let lastReadAt = Number(prev.lastReadAt) || 0;

    if (b.markAll) {
      lastReadAt = Math.max(lastReadAt, Date.now());
    }
    if (typeof b.dismissId === 'string' && b.dismissId.trim()) {
      dismissedSet.add(b.dismissId.trim().slice(0, 128));
    }
    const nextState = {
      uid,
      lastReadAt,
      dismissedIds: Array.from(dismissedSet).slice(-120),
    };
    await persistRecord('notificationStates', uid, nextState);
    saveAppDbFileNow();
    res.json({ ok: true, lastReadAt });
  } catch (e) {
    res.status(500).json({ error: e.message || 'Failed to update notification state.' });
  }
});

app.post('/api/admin/reminders', requireAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    const targetUid = typeof b.targetUid === 'string' ? b.targetUid.trim() : '';
    const customMessage = String(b.customMessage || '').trim().slice(0, 300);

    const publishedCourses = Object.values(appDb.courses).filter((c) => c && c.published);
    const publishedCourseIds = new Set(publishedCourses.map((c) => c.id));
    const publishedVideos = Object.values(appDb.videos).filter(
      (v) => v && v.published && publishedCourseIds.has(v.courseId)
    );
    const videosByCourse = new Map();
    const publishedVideoById = new Map();
    for (const v of publishedVideos) {
      publishedVideoById.set(v.id, v);
      const list = videosByCourse.get(v.courseId) || [];
      list.push(v);
      videosByCourse.set(v.courseId, list);
    }
    const activeCourses = publishedCourses.filter(
      (c) => (videosByCourse.get(c.id) || []).length > 0
    );
    const publishedQuizzes = Object.values(appDb.videoQuizzes).filter(
      (q) => q && q.published && publishedVideoById.has(q.videoId)
    );

    const getUserPending = (uid) => {
      let completedCourses = 0;
      for (const c of activeCourses) {
        const vids = videosByCourse.get(c.id) || [];
        if (vids.every((v) => Boolean(appDb.videoProgress[`${uid}_${v.id}`]?.completed))) {
          completedCourses += 1;
        }
      }
      let completedQuizzes = 0;
      for (const q of publishedQuizzes) {
        if (appDb.quizAttempts[`${uid}_${q.id}`]) completedQuizzes += 1;
      }
      return {
        pendingCourses: activeCourses.length - completedCourses,
        pendingQuizzes: publishedQuizzes.length - completedQuizzes,
      };
    };

    let recipients = [];
    if (targetUid) {
      const target = appDb.users[targetUid];
      if (!target || target.disabled) {
        return res.status(404).json({ error: 'Active target user not found.' });
      }
      recipients = [target];
    } else {
      recipients = Object.values(appDb.users).filter((u) => {
        if (!u || u.disabled) return false;
        if (isHiddenOnLeaderboard(u.displayName, u.uid)) return false;
        const p = getUserPending(u.uid);
        return p.pendingCourses > 0 || p.pendingQuizzes > 0;
      });
    }

    if (recipients.length === 0) {
      return res.json({
        ok: true,
        sentCount: 0,
        message: 'All leaderboard-visible users have completed their video courses and quizzes.',
      });
    }

    await Promise.all(
      recipients.map((u) => {
        const { pendingCourses, pendingQuizzes } = getUserPending(u.uid);
        const courseWord = pendingCourses === 1 ? 'video course' : 'video courses';
        const quizWord = pendingQuizzes === 1 ? 'quiz' : 'quizzes';
        const summaryPart =
          pendingCourses === 0 && pendingQuizzes === 0
            ? 'Please check your WeLearn training portal for updates.'
            : `You have ${pendingCourses} pending ${courseWord} and ${pendingQuizzes} pending ${quizWord}. Please complete them soon!`;
        const fullMessage = customMessage ? `${summaryPart} Note: ${customMessage}` : summaryPart;
        return createAppNotification({
          type: 'admin_reminder',
          title: 'Training Reminder from Admin',
          message: fullMessage,
          targetUid: u.uid,
          link: pendingCourses > 0 ? '/courses' : '/quiz',
          createdBy: req.user.uid,
          createdByName: req.user.displayName,
        });
      })
    );

    saveAppDbFileNow();
    emitDbChanged(['notifications']);
    res.json({ ok: true, sentCount: recipients.length });
  } catch (e) {
    res.status(500).json({ error: e.message || 'Failed to push reminder.' });
  }
});

app.get('/api/admin/users', requireAdmin, (req, res) => {
  const items = Object.values(appDb.users).map(sanitizeUser);
  res.json({ items });
});

app.patch('/api/admin/users/:uid', requireAdmin, async (req, res) => {
  try {
    const target = appDb.users[req.params.uid];
    if (!target) return res.status(404).json({ error: 'User not found.' });
    const b = req.body || {};
    const isTargetSoleAdmin = target.uid === req.user.uid || isSoleAdminEmail(target.email);

    if ((b.role !== undefined || b.disabled !== undefined) && isTargetSoleAdmin) {
      return res.status(400).json({ error: 'The sole administrator account role and status cannot be modified.' });
    }
    if (b.displayName !== undefined) {
      const cleanName = String(b.displayName || '').trim().slice(0, 80);
      if (!cleanName) return res.status(400).json({ error: 'Display name cannot be empty.' });
      target.displayName = cleanName;
    }
    if (b.department !== undefined) {
      target.department = String(b.department || '').trim().slice(0, 80);
    }
    if (b.avatar !== undefined) {
      target.avatar = cleanAvatar(b.avatar);
    }
    if (b.role !== undefined) {
      if (!['employee', 'host'].includes(b.role)) {
        return res.status(400).json({ error: `Only ${SOLE_ADMIN_EMAIL} can hold the admin role.` });
      }
      target.role = b.role;
    }
    if (b.disabled !== undefined) {
      target.disabled = Boolean(b.disabled);
    }
    target.updatedAt = Date.now();
    await persistRecord('users', target.uid, target);
    saveAppDbFileNow();
    emitDbChanged(['publicProfiles', 'users']);
    res.json({ item: sanitizeUser(target) });
  } catch (e) {
    res.status(500).json({ error: e.message || 'Failed to update user.' });
  }
});

app.post('/api/admin/users/:uid/reset-password', requireAdmin, async (req, res) => {
  try {
    const target = appDb.users[req.params.uid];
    if (!target) return res.status(404).json({ error: 'User not found.' });
    const newPassword = String((req.body && req.body.newPassword) || '');
    if (newPassword.length < 6 || newPassword.length > 128) {
      return res.status(400).json({ error: 'Temporary password must be between 6 and 128 characters.' });
    }
    const { salt, hash } = hashPassword(newPassword);
    target.passwordSalt = salt;
    target.passwordHash = hash;
    target.updatedAt = Date.now();
    await persistRecord('users', target.uid, target);
    saveAppDbFileNow();
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message || 'Failed to reset password.' });
  }
});

app.delete('/api/admin/retakes/:userId/:quizId', requireAdmin, async (req, res) => {
  try {
    const attemptId = `${req.params.userId}_${req.params.quizId}`;
    const scoreEntryId = `vq_${req.params.userId}_${req.params.quizId}`;
    await Promise.all([
      removeRecord('quizAttempts', attemptId),
      removeRecord('scoreEntries', scoreEntryId),
    ]);
    emitDbChanged(['quizAttempts', 'scoreEntries']);
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message || 'Failed to allow retake.' });
  }
});

app.get('/api/admin/backup', requireAdmin, (req, res) => {
  const payload = {
    exportedAt: new Date().toISOString(),
    version: 1,
    courses: appDb.courses,
    videos: appDb.videos,
    videoQuizzes: appDb.videoQuizzes,
    videoProgress: appDb.videoProgress,
    quizAttempts: appDb.quizAttempts,
    liveQuizzes: appDb.liveQuizzes,
    liveQuizRuns: appDb.liveQuizRuns,
    scoreEntries: appDb.scoreEntries,
    leaderboardHidden: appDb.leaderboardHidden,
  };
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="welearn_backup.json"');
  res.send(JSON.stringify(payload, null, 2));
});

app.post('/api/admin/backup', requireAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    const keys = [
      'courses',
      'videos',
      'videoQuizzes',
      'videoProgress',
      'quizAttempts',
      'liveQuizzes',
      'liveQuizRuns',
      'scoreEntries',
      'leaderboardHidden',
    ];
    const writes = [];
    for (const k of keys) {
      if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k])) {
        for (const [docId, docVal] of Object.entries(b[k])) {
          if (docVal && typeof docVal === 'object') {
            writes.push(persistRecord(k, docId, docVal));
          }
        }
      }
    }
    await Promise.all(writes);
    saveAppDbFileNow();
    emitDbChanged(keys);
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message || 'Failed to restore backup.' });
  }
});

/* ------------------------------------------------------------------ */
/* Live Quiz Session REST API                                         */
/* ------------------------------------------------------------------ */
function hostQuiz(req, res) {
  const quiz = quizzes[req.params.id];
  const key = req.get('x-host-key') || req.query.key;
  if (!quiz || key !== quiz.hostKey) {
    res.status(404).json({ error: 'Quiz not found or wrong host key.' });
    return null;
  }
  return quiz;
}

app.post('/api/quizzes', requireHost, (req, res) => {
  try {
    const b = req.body || {};
    const liveQuizId = typeof b.liveQuizId === 'string' ? b.liveQuizId.trim().slice(0, 128) : '';
    if (liveQuizId) {
      const savedLq = appDb.liveQuizzes[liveQuizId];
      if (!savedLq) {
        return res.status(404).json({ error: 'Saved live quiz not found.' });
      }
      if (req.user.role !== 'admin' && savedLq.createdBy !== req.user.uid) {
        return res.status(403).json({ error: 'You can only host live quizzes you created.' });
      }
    }
    const questions = cleanQuestions(b.questions);
    const id = rid(8);
    const quiz = {
      id,
      code: newCode(),
      hostKey: rid(16),
      liveQuizId,
      hostUid: req.user.uid,
      title: String(b.title || 'Untitled Quiz').trim().slice(0, 150) || 'Untitled Quiz',
      settings: cleanSettings(b),
      questions,
      status: 'lobby',
      current: -1,
      phase: null,
      phaseStartedAt: 0,
      phaseEndsAt: 0,
      runId: '',
      players: {},
      createdAt: Date.now(),
      startedAt: null,
      endedAt: null,
    };
    quizzes[id] = quiz;
    byCode[quiz.code] = id;
    save();
    res.json({ id, code: quiz.code, hostKey: quiz.hostKey });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.get('/api/quizzes/:id/host-access', requireHost, (req, res) => {
  const quiz = quizzes[req.params.id];
  if (!quiz) return res.status(404).json({ error: 'Live session not found.' });
  if (req.user.role !== 'admin' && quiz.hostUid !== req.user.uid) {
    return res.status(403).json({ error: 'Only an admin or the session host can access this console.' });
  }
  res.json({ id: quiz.id, code: quiz.code, hostKey: quiz.hostKey });
});

app.put('/api/quizzes/:id', (req, res) => {
  const quiz = hostQuiz(req, res); if (!quiz) return;
  if (quiz.status === 'running') return res.status(409).json({ error: 'Cannot edit while the quiz is running.' });
  try {
    const b = req.body || {};
    if (b.questions) quiz.questions = cleanQuestions(b.questions);
    if (b.title) quiz.title = String(b.title).trim().slice(0, 150);
    quiz.settings = cleanSettings(b, quiz.settings);
    save();
    hostDirty(quiz, 10);
    res.json({ ok: true });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

app.delete('/api/quizzes/:id', (req, res) => {
  const quiz = hostQuiz(req, res); if (!quiz) return;
  clearTimeout(R(quiz).timer);
  io.to('play:' + quiz.id).emit('reset');
  delete byCode[quiz.code];
  delete quizzes[quiz.id];
  delete rt[quiz.id];
  if (pgPool) {
    pgDelete('liveQuizzesRuntime', req.params.id).catch(() => {});
  } else {
    save();
  }
  res.json({ ok: true });
});

app.get('/api/join/:code', (req, res) => {
  const quiz = quizzes[byCode[String(req.params.code).toUpperCase().trim()]];
  if (!quiz) return res.status(404).json({ error: 'No live quiz is currently open with that code.' });
  res.json({
    title: quiz.title,
    status: quiz.status,
    players: playerCount(quiz),
    total: quiz.questions.length,
    countsTowardLeaderboard: quiz.settings.countsTowardLeaderboard !== false,
    allowLateJoin: false,
  });
});

function csvCell(v) {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

app.get('/api/quizzes/:id/results.csv', (req, res) => {
  const quiz = hostQuiz(req, res); if (!quiz) return;
  const L = 'ABCDEF';
  const head = ['Rank', 'Name', 'Score', 'Correct', 'Attempted', 'Total time (s)'];
  quiz.questions.forEach((q, i) => head.push(`Q${i + 1} (key ${L[q.answer]})`));
  const rows = [head];
  ranked(quiz).list.forEach((x, i) => {
    const p = x.p;
    const row = [i + 1, p.name, p.score, p.correct, Object.keys(p.answers).length, (p.totalMs / 1000).toFixed(1)];
    quiz.questions.forEach((q, qi) => {
      const a = p.answers[qi];
      row.push(a ? `${L[a.c]} ${a.ok ? '✓' : '✗'} (${(a.ms / 1000).toFixed(1)}s)` : '-');
    });
    rows.push(row);
  });
  const fname = quiz.title.replace(/[^a-z0-9]+/gi, '_').slice(0, 50) || 'quiz';
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${fname}_results.csv"`);
  res.send('\ufeff' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n'));
});

app.get('/api/qr.svg', async (req, res) => {
  try {
    const svg = await QRCode.toString(String(req.query.text || '').slice(0, 500), { type: 'svg', margin: 1, width: 300 });
    res.setHeader('Content-Type', 'image/svg+xml');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(svg);
  } catch (e) { res.status(400).end(); }
});

app.get(['/health', '/healthz'], (req, res) => {
  res.json({
    ok: true,
    storage: pgPool ? 'postgres' : 'file',
    quizzes: Object.keys(quizzes).length,
  });
});

async function mountFrontend() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    viteServer = await createViteServer({
      server: { middlewareMode: true, hmr: false, allowedHosts: true },
      appType: 'spa',
    });
    app.use((req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/socket.io/')) {
        return next();
      }
      return viteServer.middlewares(req, res, next);
    });
    return;
  }

  // SPA fallback for React Router in production
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api/') || req.path.startsWith('/socket.io/')) {
      return next();
    }
    const indexHtml = path.join(DIST_DIR, 'index.html');
    if (fs.existsSync(indexHtml)) {
      return res.sendFile(indexHtml);
    }
    return res.status(503).send('Frontend build not found. Run npm run build.');
  });
}

/* ------------------------------------------------------------------ */
/* Sockets                                                            */
/* ------------------------------------------------------------------ */
io.on('connection', (socket) => {
  const ackFn = (ack) => (typeof ack === 'function' ? ack : () => {});

  const asHost = (ack) => {
    const quiz = quizzes[socket.data.quizId];
    if (!quiz || socket.data.role !== 'host') { ackFn(ack)({ error: 'Not authorised' }); return null; }
    return quiz;
  };

  socket.on('host:join', ({ id, key, idToken } = {}, ack) => {
    const quiz = quizzes[id];
    if (!quiz) return ackFn(ack)({ error: 'Quiz not found or already closed.' });
    let authorized = Boolean(key && key === quiz.hostKey);
    if (!authorized && idToken) {
      const decoded = verifySessionToken(idToken);
      const u = decoded && appDb.users[decoded.uid];
      if (
        u &&
        !u.disabled &&
        ((isSoleAdminEmail(u.email) && effectiveRoleForUser(u) === 'admin') ||
          (effectiveRoleForUser(u) === 'host' && quiz.hostUid === u.uid))
      ) {
        authorized = true;
      }
    }
    if (!authorized) return ackFn(ack)({ error: 'Quiz not found or wrong host key.' });
    socket.data = { quizId: id, role: 'host' };
    socket.join('host:' + id);
    ackFn(ack)({ ok: true, hostKey: quiz.hostKey, state: hostState(quiz) });
  });

  socket.on('host:start', (_, ack) => {
    const quiz = asHost(ack); if (!quiz) return;
    if (!startQuiz(quiz)) return ackFn(ack)({ error: 'Quiz is not in the lobby.' });
    ackFn(ack)({ ok: true });
  });

  socket.on('host:skip', (_, ack) => {
    const quiz = asHost(ack); if (!quiz) return;
    if (quiz.status !== 'running') return ackFn(ack)({ error: 'Not running' });
    if (quiz.phase === 'question') goReveal(quiz);
    else if (quiz.phase === 'reveal') goQuestion(quiz, quiz.current + 1);
    else if (quiz.phase === 'countdown') goQuestion(quiz, 0);
    ackFn(ack)({ ok: true });
  });

  socket.on('host:end', (_, ack) => {
    const quiz = asHost(ack); if (!quiz) return;
    if (quiz.status === 'running') endQuiz(quiz);
    ackFn(ack)({ ok: true });
  });

  socket.on('host:reset', (_, ack) => {
    const quiz = asHost(ack); if (!quiz) return;
    resetQuiz(quiz);
    ackFn(ack)({ ok: true });
  });

  socket.on('host:kick', ({ pid } = {}, ack) => {
    const quiz = asHost(ack); if (!quiz) return;
    if (!quiz.players[pid]) return ackFn(ack)({ error: 'No such player' });
    delete quiz.players[pid];
    invalidateRank(quiz);
    const ids = io.sockets.adapter.rooms.get('play:' + quiz.id);
    if (ids) for (const sid of ids) {
      const s = io.sockets.sockets.get(sid);
      if (s && s.data.pid === pid) { s.emit('kicked'); s.leave('play:' + quiz.id); s.data.pid = null; }
    }
    hostDirty(quiz, 10); tickDirty(quiz); save();
    maybeEarlyReveal(quiz);
    ackFn(ack)({ ok: true });
  });

  socket.on('host:attempts', ({ qIndex } = {}, ack) => {
    const quiz = asHost(ack); if (!quiz) return;
    const qi = parseInt(qIndex, 10);
    if (!(qi >= 0 && qi < quiz.questions.length)) return ackFn(ack)({ error: 'Bad question' });
    ackFn(ack)({ ok: true, ...attemptsFor(quiz, qi), question: quiz.questions[qi] });
  });

  socket.on('player:join', ({ code, name, avatar, pid, idToken } = {}, ack) => {
    const quiz = quizzes[byCode[String(code || '').toUpperCase().trim()]];
    if (!quiz) return ackFn(ack)({ error: 'Quiz not found. Check the link or code.' });

    const decoded = verifySessionToken(idToken);
    const authedUser = decoded && appDb.users[decoded.uid] && !appDb.users[decoded.uid].disabled
      ? appDb.users[decoded.uid]
      : null;

    let p = pid && quiz.players[pid];

    if (!p && authedUser) {
      const foundEntry = Object.entries(quiz.players).find(([, x]) => x.uid && x.uid === authedUser.uid);
      if (foundEntry) {
        pid = foundEntry[0];
        p = foundEntry[1];
      }
    }

    if (!p) {
      if (quiz.status === 'ended') return ackFn(ack)({ error: 'This quiz has already ended.' });
      if (quiz.status !== 'lobby') return ackFn(ack)({ error: 'This quiz has already started. Joining mid-way is not allowed.' });
      name = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 30);
      if (!name) return ackFn(ack)({ error: 'Please enter your name.' });
      const taken = new Set(Object.values(quiz.players).map((x) => x.name.toLowerCase()));
      let final = name, n = 2;
      while (taken.has(final.toLowerCase())) final = `${name} (${n++})`;
      pid = rid(8);
      p = quiz.players[pid] = {
        uid: authedUser ? authedUser.uid : '',
        name: final,
        avatar: cleanAvatar(avatar),
        score: 0,
        correct: 0,
        totalMs: 0,
        answers: {},
        joinedAt: Date.now(),
        online: 0,
      };
      invalidateRank(quiz);
      save();
    } else {
      if (authedUser && !p.uid) {
        p.uid = authedUser.uid;
      }
      if (avatar && quiz.status === 'lobby') {
        p.avatar = cleanAvatar(avatar);
      }
    }

    if (socket.data.pid && socket.data.quizId) leavePlayer(socket);
    socket.data = { quizId: quiz.id, pid, role: 'player' };
    socket.join('play:' + quiz.id);
    p.online++;
    ackFn(ack)({ ok: true, pid, state: publicState(quiz), you: personal(quiz, pid) });
    hostDirty(quiz); tickDirty(quiz);
  });

  socket.on('player:answer', ({ qIndex, choice } = {}, ack) => {
    const done = ackFn(ack);
    const quiz = quizzes[socket.data.quizId];
    const pid = socket.data.pid;
    const p = quiz && pid && quiz.players[pid];
    if (!p) return done({ error: 'Not in this quiz.' });
    if (quiz.status !== 'running' || quiz.phase !== 'question' || qIndex !== quiz.current) return done({ error: 'Time is up for this question.' });
    const now = Date.now();
    if (now > quiz.phaseEndsAt + 300) return done({ error: 'Time is up for this question.' });
    if (p.answers[quiz.current]) return done({ error: 'You already answered.' });
    const q = quiz.questions[quiz.current];
    const c = parseInt(choice, 10);
    if (!(c >= 0 && c < q.options.length)) return done({ error: 'Invalid option.' });
    const T = qTime(quiz, quiz.current) * 1000;
    const ms = Math.max(0, Math.min(T, now - quiz.phaseStartedAt));
    const ok = c === q.answer;
    const pts = ok ? (quiz.settings.speedBonus ? Math.round(500 + 500 * (1 - ms / T)) : 1000) : 0;
    p.answers[quiz.current] = { c, ok, pts, ms };
    p.score += pts;
    p.totalMs += ms;
    if (ok) p.correct++;
    invalidateRank(quiz);
    done({ ok: true });
    hostDirty(quiz, 60); tickDirty(quiz); save();
    maybeEarlyReveal(quiz);
  });

  function leavePlayer(s) {
    const quiz = quizzes[s.data.quizId];
    const p = quiz && quiz.players[s.data.pid];
    if (p) {
      p.online = Math.max(0, p.online - 1);
      hostDirty(quiz);
      tickDirty(quiz);
    }
    if (quiz) {
      s.leave('play:' + quiz.id);
      if (quiz.status === 'running' && quiz.phase === 'question') {
        maybeEarlyReveal(quiz);
      }
    }
  }

  socket.on('disconnect', () => {
    if (socket.data && socket.data.role === 'player') leavePlayer(socket);
  });
});

initStorage()
  .then(() => mountFrontend())
  .then(() => {
    resumeAll();
    server.listen(PORT, '0.0.0.0', () =>
      console.log(`WeLearn by Aspira running on http://localhost:${PORT}`)
    );
  })
  .catch((err) => {
    const msg = err && err.message ? err.message : String(err);
    console.error('Failed to start server:', msg);
    if (err && (err.code === 'ENETUNREACH' || msg.includes('ENETUNREACH'))) {
      console.error(
        'PostgreSQL IPv6 unreachable: In Supabase Connect, copy the Session/Transaction Pooler URI (IPv4 compatible) instead of the Direct db.*.supabase.co URI.'
      );
    } else if (err && (err.code === '28P01' || msg.includes('password authentication failed'))) {
      console.error(
        'PostgreSQL auth failed: Check DATABASE_URL in Render Environment Variables. For Supabase Session/Transaction Pooler, username MUST be postgres.<project-ref> (not just postgres), and any special characters in the password must be URL-encoded.'
      );
    }
    process.exit(1);
  });
