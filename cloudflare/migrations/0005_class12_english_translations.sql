-- Paper Buddy Cloudflare D1 Migration 0005 — Class 12 English Ch. 1–4 Urdu Summary Translations
-- Translates the existing seeded `kb_chapters.summary` for each chapter into simple Pakistani Urdu.
-- Marked `ai_generated` / `needs_review` until human review. Full body-paragraph translations await boundary cleanup.

INSERT OR IGNORE INTO kb_chapter_translations
  (id, chapter_id, book_id, paragraph_number, source_text, urdu_translation, origin, verification_status, source_page, reviewer_id, created_at, updated_at)
VALUES
  (
    'ktr_ch01_p01',
    'book_1c340c9558ff_ch_01',
    'book_1c340c9558ff',
    1,
    'Covers the theme of ethics, values, and tolerance with reading comprehension, idioms and proverbs, critical analysis, and clear coherent writing.',
    'یہ سبق اخلاقیات، اقدار اور برداشت کے موضوع کا احاطہ کرتا ہے، جس میں تفہیمِ عبارت، محاورات اور ضرب الامثال، تنقیدی تجزیہ، اور واضح و مربوط تحریر شامل ہیں۔',
    'ai_generated',
    'needs_review',
    1,
    NULL,
    '2026-12-30T00:00:00.000Z',
    '2026-12-30T00:00:00.000Z'
  ),
  (
    'ktr_ch02_p01',
    'book_1c340c9558ff_ch_02',
    'book_1c340c9558ff',
    1,
    'By Alphonse Daudet, centering on patriotism, national pride, and the importance of language as a symbol of identity and culture, accompanied by narrative structure analysis, phrases, and editing/proofreading.',
    'الفونس ڈوڈے کی تحریر کردہ یہ کہانی حب الوطنی، قومی وقار، اور زبان کو شناخت و ثقافت کی علامت کے طور پر اہمیت دینے کے گرد گھومتی ہے، جس کے ساتھ بیانیہ ساخت کا تجزیہ، فقرے، اور تدوین/پروف ریڈنگ کی مشقیں شامل ہیں۔',
    'ai_generated',
    'needs_review',
    12,
    NULL,
    '2026-12-30T00:00:00.000Z',
    '2026-12-30T00:00:00.000Z'
  ),
  (
    'ktr_ch03_p01',
    'book_1c340c9558ff_ch_03',
    'book_1c340c9558ff',
    1,
    'A poem by John Milton focusing on patience, faith, and human struggle, with exercises on context clues, word patterns, reference materials, pair work interviews, and final draft writing.',
    'جان ملٹن کی یہ نظم صبر، ایمان اور انسانی جدوجہد پر مرکوز ہے، جس کے ساتھ سیاق و سباق سے معنی سمجھنے، الفاظ کے نمونوں، حوالہ جاتی مواد، جوڑی میں انٹرویوز، اور حتمی مسودہ لکھنے کی مشقیں شامل ہیں۔',
    'ai_generated',
    'needs_review',
    17,
    NULL,
    '2026-12-30T00:00:00.000Z',
    '2026-12-30T00:00:00.000Z'
  ),
  (
    'ktr_ch04_p01',
    'book_1c340c9558ff_ch_04',
    'book_1c340c9558ff',
    1,
    'Explores digital learning tools including MOOCs, Twitter, and LinkedIn, along with analyzing organizational patterns, denotative and connotative meanings, and writing with correct mechanics.',
    'یہ سبق ڈیجیٹل تعلیمی ذرائع بشمول MOOCs، ٹوئٹر اور لنکڈ ان کا جائزہ لیتا ہے، اور اس کے ساتھ تنظیمی نمونوں کے تجزیے، لغوی و اصطلاحی معانی، اور درست اصولوں کے مطابق تحریر کی مشقیں شامل ہیں۔',
    'ai_generated',
    'needs_review',
    23,
    NULL,
    '2026-12-30T00:00:00.000Z',
    '2026-12-30T00:00:00.000Z'
  );
