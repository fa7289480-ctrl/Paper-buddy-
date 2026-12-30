-- Paper Buddy Cloudflare D1 Migration 0006 — Past Papers Knowledge Base
-- Stores only verified/imported past-paper questions with explicit source & year metadata.

CREATE TABLE IF NOT EXISTS kb_past_papers (
  id TEXT PRIMARY KEY,
  board TEXT NOT NULL,
  class_name TEXT NOT NULL,
  subject TEXT NOT NULL,
  exam_year INTEGER NOT NULL,
  session_type TEXT NOT NULL DEFAULT 'annual' CHECK (session_type IN ('annual', 'supplementary')),
  paper_type TEXT NOT NULL DEFAULT 'objective',
  exam_group TEXT NOT NULL DEFAULT '',
  question_text TEXT NOT NULL,
  marks REAL NOT NULL DEFAULT 1,
  source_url TEXT NOT NULL DEFAULT '',
  source_page INTEGER,
  origin TEXT NOT NULL DEFAULT 'official_past_paper' CHECK (origin IN ('official_past_paper', 'ai_practice')),
  verification_status TEXT NOT NULL DEFAULT 'needs_review' CHECK (verification_status IN ('needs_review', 'verified', 'rejected')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_kb_past_papers_filter ON kb_past_papers(board, class_name, subject, exam_year);
