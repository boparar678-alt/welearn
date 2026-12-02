export interface PeriodInfo {
  quarterKey: string;
  fyKey: string;
  quarterLabel: string;
  fyLabel: string;
}

/**
 * Computes Indian Financial Year (Apr 1 - Mar 31) and Quarter in Asia/Kolkata (IST).
 * Q1: Apr-Jun, Q2: Jul-Sep, Q3: Oct-Dec, Q4: Jan-Mar.
 */
export function getCurrentPeriod(date: Date = new Date()): PeriodInfo {
  const istParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const year = parseInt(istParts.find((p) => p.type === 'year')?.value || String(date.getUTCFullYear()), 10);
  const month = parseInt(istParts.find((p) => p.type === 'month')?.value || String(date.getUTCMonth() + 1), 10);

  let fyStartYear = year;
  let qNum = 1;
  let qMonths = 'Apr–Jun';

  if (month >= 4 && month <= 6) {
    fyStartYear = year;
    qNum = 1;
    qMonths = `Apr–Jun ${year}`;
  } else if (month >= 7 && month <= 9) {
    fyStartYear = year;
    qNum = 2;
    qMonths = `Jul–Sep ${year}`;
  } else if (month >= 10 && month <= 12) {
    fyStartYear = year;
    qNum = 3;
    qMonths = `Oct–Dec ${year}`;
  } else {
    fyStartYear = year - 1;
    qNum = 4;
    qMonths = `Jan–Mar ${year}`;
  }

  const fyEndShort = String((fyStartYear + 1) % 100).padStart(2, '0');
  const fyKey = `FY${fyStartYear}-${fyEndShort}`;
  const quarterKey = `${fyKey}-Q${qNum}`;

  return {
    quarterKey,
    fyKey,
    quarterLabel: `Q${qNum} · ${qMonths}`,
    fyLabel: `FY ${fyStartYear}–${fyEndShort}`,
  };
}

export function formatQuarterLabel(quarterKey: string): string {
  const m = /^FY(\d{4})-(\d{2})-Q([1-4])$/.exec(quarterKey);
  if (!m) return quarterKey;
  const startYear = parseInt(m[1], 10);
  const q = parseInt(m[3], 10);
  const map: Record<number, string> = {
    1: `Q1 (Apr–Jun ${startYear})`,
    2: `Q2 (Jul–Sep ${startYear})`,
    3: `Q3 (Oct–Dec ${startYear})`,
    4: `Q4 (Jan–Mar ${startYear + 1})`,
  };
  return `${quarterKey} · ${map[q]}`;
}

export function formatFyLabel(fyKey: string): string {
  const m = /^FY(\d{4})-(\d{2})$/.exec(fyKey);
  if (!m) return fyKey;
  return `FY ${m[1]}–${m[2]} (Apr ${m[1]} – Mar ${parseInt(m[1], 10) + 1})`;
}

export function getRecentQuarterKeys(count = 8, date: Date = new Date()): string[] {
  const cur = getCurrentPeriod(date).quarterKey;
  const m = /^FY(\d{4})-(\d{2})-Q([1-4])$/.exec(cur);
  if (!m) return [cur];
  let fyStart = parseInt(m[1], 10);
  let q = parseInt(m[3], 10);
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const endShort = String((fyStart + 1) % 100).padStart(2, '0');
    out.push(`FY${fyStart}-${endShort}-Q${q}`);
    q -= 1;
    if (q < 1) {
      q = 4;
      fyStart -= 1;
    }
  }
  return out;
}

export function getRecentFyKeys(count = 4, date: Date = new Date()): string[] {
  const cur = getCurrentPeriod(date).fyKey;
  const m = /^FY(\d{4})-(\d{2})$/.exec(cur);
  if (!m) return [cur];
  const startYear = parseInt(m[1], 10);
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const y = startYear - i;
    const endShort = String((y + 1) % 100).padStart(2, '0');
    out.push(`FY${y}-${endShort}`);
  }
  return out;
}
