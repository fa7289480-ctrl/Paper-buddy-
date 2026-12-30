-- Paper Buddy Cloudflare D1 Migration 0003 — Paragraph-Level Urdu Translations & Vocabulary
-- Clearly distinguishes AI-generated vs human-verified content with source page references.

CREATE TABLE IF NOT EXISTS kb_chapter_translations (
  id TEXT PRIMARY KEY,
  chapter_id TEXT NOT NULL,
  book_id TEXT NOT NULL,
  paragraph_number INTEGER NOT NULL,
  source_text TEXT NOT NULL DEFAULT '',
  urdu_translation TEXT NOT NULL,
  origin TEXT NOT NULL CHECK (origin IN ('ai_generated', 'human_verified')),
  verification_status TEXT NOT NULL DEFAULT 'needs_review' CHECK (verification_status IN ('needs_review', 'verified', 'rejected')),
  source_page INTEGER,
  reviewer_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (chapter_id, paragraph_number),
  FOREIGN KEY (chapter_id) REFERENCES kb_chapters(id) ON DELETE CASCADE,
  FOREIGN KEY (book_id) REFERENCES kb_books(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_kb_translations_chapter ON kb_chapter_translations(chapter_id, paragraph_number);

CREATE TABLE IF NOT EXISTS kb_chapter_vocabulary (
  id TEXT PRIMARY KEY,
  chapter_id TEXT NOT NULL,
  book_id TEXT NOT NULL,
  word TEXT NOT NULL,
  urdu_meaning TEXT NOT NULL,
  english_meaning TEXT NOT NULL DEFAULT '',
  synonyms_json TEXT NOT NULL DEFAULT '[]',
  antonyms_json TEXT NOT NULL DEFAULT '[]',
  origin TEXT NOT NULL CHECK (origin IN ('textbook_verified', 'ai_suggested')),
  verification_status TEXT NOT NULL DEFAULT 'needs_review' CHECK (verification_status IN ('needs_review', 'verified', 'rejected')),
  source_page INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (chapter_id, word),
  FOREIGN KEY (chapter_id) REFERENCES kb_chapters(id) ON DELETE CASCADE,
  FOREIGN KEY (book_id) REFERENCES kb_books(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_kb_vocab_chapter ON kb_chapter_vocabulary(chapter_id, word);
