const PLAYER_ALIASES: Record<string, string> = {
  nilesh: 'nilesh bholanath yadav',
  'nilesh yadav': 'nilesh bholanath yadav',
  'nilesh bholanath yadav': 'nilesh bholanath yadav',
  nitesh: 'nitesh karkhur',
  'nitesh karkhur': 'nitesh karkhur',
  'shilpa yadav': 'shilpa yadav',
  'abhishek yadav': 'abhishek yadav',
  'rajesh more': 'rajesh more',
  'shubham gurav': 'shubham gurav',
  'ansari sarwar': 'ansari sarwar',
  'mahender bhika shelar': 'mahender bhika shelar',
  'dhruv limbachiya': 'dhruv limbachiya',
  'raj sonawane': 'raj sonawane',
};

const CANONICAL_DISPLAY_NAMES: Record<string, string> = {
  'nilesh bholanath yadav': 'Nilesh Bholanath Yadav',
  'nitesh karkhur': 'Nitesh Karkhur',
  'shilpa yadav': 'Shilpa Yadav',
  'ansari sarwar': 'Ansari Sarwar',
  'mahender bhika shelar': 'Mahender Bhika Shelar',
};

export function cleanPlayerName(rawName?: string | null): string {
  return String(rawName || '')
    .replace(/\s*\(\d+\)\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function canonicalPlayerKey(rawName?: string | null): string {
  const cleaned = cleanPlayerName(rawName).toLowerCase();
  if (!cleaned) return '';
  return PLAYER_ALIASES[cleaned] || cleaned;
}

export function preferredDisplayName(rawName?: string | null): string {
  const cleaned = cleanPlayerName(rawName);
  const key = canonicalPlayerKey(cleaned);
  return CANONICAL_DISPLAY_NAMES[key] || cleaned || 'Learner';
}
