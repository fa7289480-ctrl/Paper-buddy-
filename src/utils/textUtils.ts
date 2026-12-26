// Unicode-aware Urdu & English text utilities for RTL detection, normalization, and duplicate checking.

const URDU_ARABIC_REGEX = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

// Arabic/Urdu diacritics (harakaat, tanween, superscript alef, etc.) and tatweel/kashida
const ARABIC_DIACRITICS_REGEX = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E4\u06E7\u06E8\u06EA-\u06ED\u0640]/g;

export function containsUrdu(text?: string | null): boolean {
  if (!text) return false;
  return URDU_ARABIC_REGEX.test(text);
}

export function getTextDir(text?: string | null, fallback: 'ltr' | 'rtl' = 'ltr'): 'ltr' | 'rtl' {
  if (!text) return fallback;
  return URDU_ARABIC_REGEX.test(text) ? 'rtl' : fallback;
}

/**
 * Normalizes English, Urdu, and mixed-language text while preserving Unicode letters & digits.
 * Handles Arabic/Persian letter variants common in pasted Urdu text.
 */
export function normalizeForComparison(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(ARABIC_DIACRITICS_REGEX, '')
    // Normalize common Urdu/Arabic/Persian character variants
    .replace(/[\u064A\u0649\u06CC\u06D2]/g, 'ی') // ي ى ی ے -> ی
    .replace(/[\u0643\u06A9]/g, 'ک') // ك ک -> ک
    .replace(/[\u0647\u06C1\u06BE\u0629]/g, 'ہ') // ه ہ ھ ة -> ہ
    .replace(/[\u0622\u0623\u0625\u0671]/g, 'ا') // آ أ إ ٱ -> ا
    // Keep all Unicode letters & numbers (Latin, Arabic/Urdu, digits) and collapse punctuation
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function tokenSimilarity(a: string, b: string): number {
  const tokensA = new Set(normalizeForComparison(a).split(' ').filter((w) => w.length > 1));
  const tokensB = new Set(normalizeForComparison(b).split(' ').filter((w) => w.length > 1));
  if (tokensA.size === 0 || tokensB.size === 0) return 0;
  let intersection = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) intersection++;
  }
  const union = tokensA.size + tokensB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function sanitizeCsvOrFilename(title: string, fallback = 'paper-buddy-exam'): string {
  const ascii = (title || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  return ascii || fallback;
}
