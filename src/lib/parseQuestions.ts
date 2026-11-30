import * as XLSX from 'xlsx';
import type { QuizQuestion } from './types';

export interface ParsedQuizQuestion extends QuizQuestion {
  _row: number;
  _errors: string[];
}

export interface ParseResult {
  questions: ParsedQuizQuestion[];
  errors: string[];
  rawRows?: unknown[][];
  rawText?: string;
}

const LETTERS = 'ABCDEF';

function normHeader(h: unknown): string {
  return String(h || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

function parseCsvRows(text: string, delim: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r') {
      // ignore
    } else if (ch === '\n') {
      row.push(field.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((c) => c !== '')) rows.push(row);
  return rows;
}

function detectDelimiter(text: string): string {
  const firstLine = text.split(/\r?\n/).find((l) => l.trim()) || '';
  const tabs = (firstLine.match(/\t/g) || []).length;
  const commas = (firstLine.match(/,/g) || []).length;
  const semis = (firstLine.match(/;/g) || []).length;
  if (tabs >= commas && tabs >= semis && tabs > 0) return '\t';
  if (semis > commas && semis > 0) return ';';
  return ',';
}

export function parseAnswerKey(keyText: string): Map<number, string> {
  const map = new Map<number, string>();
  const raw = String(keyText || '').trim();
  if (!raw) return map;

  const numbered = [...raw.matchAll(/(?:^|[\s,;])(?:Q\s*)?(\d+)\s*[-:.)=]\s*([A-Fa-f1-6])/gi)];
  if (numbered.length >= 1) {
    for (const m of numbered) {
      const qNum = parseInt(m[1], 10);
      if (qNum >= 1) map.set(qNum, m[2].toUpperCase());
    }
    return map;
  }

  const tokens = raw.split(/[\r\n,;]+/).map((t) => t.trim()).filter(Boolean);
  tokens.forEach((tok, idx) => {
    map.set(idx + 1, tok);
  });
  return map;
}

function resolveAnswer(rawAns: unknown, options: string[]): number {
  const s = String(rawAns ?? '').trim();
  if (!s) return -1;

  const clean = s.replace(/^option\s+/i, '').replace(/[.):]+$/, '').trim();
  if (/^[A-Fa-f]$/.test(clean)) {
    const idx = LETTERS.indexOf(clean.toUpperCase());
    return idx < options.length ? idx : -1;
  }
  if (/^[1-6]$/.test(clean)) {
    const idx = parseInt(clean, 10) - 1;
    return idx < options.length ? idx : -1;
  }
  const exact = options.findIndex((o) => o.toLowerCase() === s.toLowerCase());
  if (exact !== -1) return exact;
  return -1;
}

function mapColumns(headerRow: unknown[]) {
  const norm = headerRow.map(normHeader);
  const findCol = (preds: ((h: string) => boolean)[]) => {
    for (const pred of preds) {
      const idx = norm.findIndex(pred);
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const qCol = findCol([
    (h) => h === 'question' || h === 'q' || h === 'questiontext' || h === 'prompt',
    (h) => h.includes('question'),
  ]);

  const optCols: number[] = [];
  for (let i = 0; i < 6; i++) {
    const ch = 'abcdef'[i];
    const num = String(i + 1);
    const idx = findCol([
      (h) => h === `option${ch}` || h === `opt${ch}` || h === `choice${ch}` || h === ch,
      (h) => h === `option${num}` || h === `opt${num}` || h === `choice${num}`,
      (h) => h === `answer${ch}` || h === `answer${num}`,
    ]);
    if (idx !== -1) optCols.push(idx);
  }

  const ansCol = findCol([
    (h) => h === 'answer' || h === 'correctanswer' || h === 'correct' || h === 'key' || h === 'answerkey',
    (h) => h.includes('correct') || (h.includes('answer') && !/^answer[a-f1-6]$/.test(h)),
  ]);

  const timeCol = findCol([(h) => h === 'time' || h === 'timesec' || h === 'seconds' || h === 'timelimit' || h.includes('duration')]);
  const imgCol = findCol([(h) => h === 'image' || h === 'imageurl' || h === 'img' || h.includes('picture')]);
  const expCol = findCol([(h) => h === 'explanation' || h === 'notes' || h === 'rationale' || h.includes('explain')]);

  const hasHeader = qCol !== -1 || optCols.length >= 2 || ansCol !== -1;
  return { hasHeader, qCol, optCols, ansCol, timeCol, imgCol, expCol };
}

export function rowsToQuestions(rows: unknown[][], keyOverrideText = ''): ParseResult {
  if (!rows || rows.length === 0) return { questions: [], errors: [] };

  const cols = mapColumns(rows[0]);
  let startIdx = 0;
  let qCol = cols.qCol;
  let optCols = cols.optCols;
  let ansCol = cols.ansCol;
  let timeCol = cols.timeCol;
  let imgCol = cols.imgCol;
  let expCol = cols.expCol;

  if (cols.hasHeader) {
    startIdx = 1;
    if (qCol === -1) qCol = 0;
    if (optCols.length === 0) optCols = [1, 2, 3, 4];
    if (ansCol === -1) ansCol = 5;
  } else {
    qCol = 0;
    optCols = [1, 2, 3, 4];
    ansCol = 5;
    timeCol = 6;
    imgCol = 7;
    expCol = 8;
  }

  const keyMap = parseAnswerKey(keyOverrideText);
  const questions: ParsedQuizQuestion[] = [];
  const errors: string[] = [];

  for (let r = startIdx; r < rows.length; r++) {
    const row = rows[r];
    if (!row || row.every((c) => String(c ?? '').trim() === '')) continue;

    const qNum = questions.length + 1;
    const qText = String(row[qCol] ?? '').trim();
    const rawOpts = optCols.map((ci) => (ci >= 0 && ci < row.length ? String(row[ci] ?? '').trim() : ''));
    const options = rawOpts.filter(Boolean);

    const rawAns = keyMap.has(qNum)
      ? keyMap.get(qNum)
      : (ansCol >= 0 && ansCol < row.length ? row[ansCol] : '');
    const answer = resolveAnswer(rawAns, options);

    const timeVal = timeCol >= 0 && timeCol < row.length ? parseInt(String(row[timeCol] ?? ''), 10) : NaN;
    const time = Number.isFinite(timeVal) && timeVal >= 5 && timeVal <= 600 ? timeVal : null;
    const image = imgCol >= 0 && imgCol < row.length ? String(row[imgCol] ?? '').trim() : '';
    const explanation = expCol >= 0 && expCol < row.length ? String(row[expCol] ?? '').trim() : '';

    const rowErrors: string[] = [];
    if (!qText) rowErrors.push(`Question ${qNum}: text is empty`);
    if (options.length < 2) rowErrors.push(`Question ${qNum}: needs at least 2 options`);
    if (options.length > 6) rowErrors.push(`Question ${qNum}: max 6 options`);
    if (answer === -1) rowErrors.push(`Question ${qNum}: missing or invalid answer ("${String(rawAns ?? '').trim()}")`);

    if (rowErrors.length) errors.push(...rowErrors);
    questions.push({
      q: qText,
      options: options.slice(0, 6),
      answer,
      time,
      image,
      explanation,
      _row: r + 1,
      _errors: rowErrors,
    });
  }

  return { questions, errors };
}

export function parseText(text: string, keyOverrideText = ''): ParseResult {
  const cleaned = String(text || '').replace(/^\uFEFF/, '').trim();
  if (!cleaned) return { questions: [], errors: [] };
  const delim = detectDelimiter(cleaned);
  const rows = parseCsvRows(cleaned, delim);
  return rowsToQuestions(rows, keyOverrideText);
}

export async function parseFile(file: File, keyOverrideText = ''): Promise<ParseResult> {
  const name = (file.name || '').toLowerCase();
  if (name.endsWith('.xlsx') || name.endsWith('.xls')) {
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array' });
    const firstSheet = wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(firstSheet, { header: 1, defval: '' }) as unknown[][];
    return { ...rowsToQuestions(rows, keyOverrideText), rawRows: rows };
  }
  const text = await file.text();
  return { ...parseText(text, keyOverrideText), rawText: text };
}
