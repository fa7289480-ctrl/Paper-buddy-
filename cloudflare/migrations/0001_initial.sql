-- Paper Buddy Cloudflare D1 (SQLite) Migration 0001 — Initial Schema
-- Preserves original user IDs and Node.js scrypt password hashes verbatim:
-- format: scrypt:<16-byte-hex-salt>:<64-byte-hex-hash> (N=16384, r=8, p=1, dkLen=64)

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  avatar_url TEXT,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  requires_password_reset INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);

-- Server-side revocable sessions (stores SHA-256 hash of bearer token, never raw token)
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  user_agent TEXT,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_sessions_token_hash ON sessions(token_hash);
CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);

CREATE TABLE IF NOT EXISTS user_settings (
  user_id TEXT PRIMARY KEY,
  theme TEXT NOT NULL DEFAULT 'light',
  language TEXT NOT NULL DEFAULT 'English',
  default_model TEXT NOT NULL DEFAULT '@cf/zai-org/glm-4.7-flash',
  thinking_level TEXT NOT NULL DEFAULT 'medium',
  system_prompt TEXT NOT NULL DEFAULT '',
  auto_title INTEGER NOT NULL DEFAULT 1,
  send_on_enter INTEGER NOT NULL DEFAULT 1,
  save_history INTEGER NOT NULL DEFAULT 1,
  font_size TEXT NOT NULL DEFAULT 'default',
  updated_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS password_resets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_password_resets_token_hash ON password_resets(token_hash);
CREATE INDEX IF NOT EXISTS idx_password_resets_user_id ON password_resets(user_id);

CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  pinned INTEGER NOT NULL DEFAULT 0,
  model TEXT NOT NULL,
  tool_id TEXT,
  branched_from_id TEXT,
  share_token TEXT UNIQUE,
  message_count INTEGER NOT NULL DEFAULT 0,
  last_message_preview TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_conversations_user_updated ON conversations(user_id, pinned DESC, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_conversations_share_token ON conversations(share_token);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
  content TEXT NOT NULL,
  model TEXT,
  tool_id TEXT,
  attachments_json TEXT,
  tokens_in INTEGER,
  tokens_out INTEGER,
  tokens_estimated INTEGER NOT NULL DEFAULT 1,
  error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_messages_conv_created ON messages(conversation_id, created_at ASC);

CREATE TABLE IF NOT EXISTS uploaded_files (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  original_name TEXT NOT NULL,
  r2_key TEXT NOT NULL UNIQUE,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('pdf', 'image', 'text', 'docx', 'csv', 'xlsx')),
  extracted_text TEXT,
  summary_preview TEXT,
  extraction_status TEXT NOT NULL DEFAULT 'ok',
  extraction_error TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_files_user_created ON uploaded_files(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS generated_images (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  prompt TEXT NOT NULL,
  aspect_ratio TEXT NOT NULL,
  style_preset TEXT NOT NULL,
  model TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  r2_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_images_user_created ON generated_images(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS usage_records (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('chat', 'image', 'file_analysis', 'tool')),
  model TEXT NOT NULL,
  tokens_in INTEGER NOT NULL,
  tokens_out INTEGER NOT NULL,
  estimated INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_usage_user_created ON usage_records(user_id, created_at DESC);

-- Server-side Exam Paper Workspace Sync (optional parity beyond browser localStorage)
CREATE TABLE IF NOT EXISTS saved_papers (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  class_name TEXT NOT NULL,
  subject TEXT NOT NULL,
  board TEXT NOT NULL,
  medium TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_papers_user_updated ON saved_papers(user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS question_bank_items (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  class_name TEXT NOT NULL,
  subject TEXT NOT NULL,
  board TEXT NOT NULL,
  type TEXT NOT NULL,
  difficulty TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_qbank_user_filter ON question_bank_items(user_id, class_name, subject, type);

CREATE TABLE IF NOT EXISTS school_settings (
  user_id TEXT PRIMARY KEY,
  payload_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- PCTB Preloaded Knowledge Base Tables
CREATE TABLE IF NOT EXISTS kb_books (
  id TEXT PRIMARY KEY,
  source_provider TEXT NOT NULL,
  external_id TEXT,
  class_name TEXT NOT NULL,
  board TEXT NOT NULL DEFAULT 'Punjab',
  subject TEXT NOT NULL,
  title TEXT NOT NULL,
  edition TEXT NOT NULL,
  medium TEXT NOT NULL,
  session TEXT NOT NULL,
  source_url TEXT NOT NULL,
  download_url TEXT NOT NULL,
  alternate_text_url TEXT,
  file_size_bytes INTEGER,
  r2_pdf_key TEXT,
  status TEXT NOT NULL DEFAULT 'discovered',
  total_pages INTEGER NOT NULL DEFAULT 0,
  processed_pages INTEGER NOT NULL DEFAULT 0,
  ocr_pages INTEGER NOT NULL DEFAULT 0,
  failed_pages INTEGER NOT NULL DEFAULT 0,
  failed_page_numbers_json TEXT NOT NULL DEFAULT '[]',
  chapters_count INTEGER NOT NULL DEFAULT 0,
  original_questions_count INTEGER NOT NULL DEFAULT 0,
  ai_questions_count INTEGER NOT NULL DEFAULT 0,
  answers_count INTEGER NOT NULL DEFAULT 0,
  ready_for_ai INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  processed_at TEXT,
  verified_at TEXT,
  verified_by TEXT
);
CREATE INDEX IF NOT EXISTS idx_kb_books_filter ON kb_books(class_name, subject, board, status);

CREATE TABLE IF NOT EXISTS kb_chapters (
  id TEXT PRIMARY KEY,
  book_id TEXT NOT NULL,
  number INTEGER NOT NULL,
  title TEXT NOT NULL,
  start_page INTEGER NOT NULL,
  end_page INTEGER NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  key_topics_json TEXT NOT NULL DEFAULT '[]',
  extracted_text TEXT NOT NULL DEFAULT '',
  word_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'extracted',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (book_id) REFERENCES kb_books(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_kb_chapters_book ON kb_chapters(book_id, number);

CREATE TABLE IF NOT EXISTS kb_pages (
  book_id TEXT NOT NULL,
  page_number INTEGER NOT NULL,
  extracted_text TEXT NOT NULL DEFAULT '',
  corrected_text TEXT,
  method TEXT NOT NULL,
  confidence REAL NOT NULL DEFAULT 0,
  needs_review INTEGER NOT NULL DEFAULT 0,
  failed INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  char_count INTEGER NOT NULL DEFAULT 0,
  processed_at TEXT NOT NULL,
  PRIMARY KEY (book_id, page_number),
  FOREIGN KEY (book_id) REFERENCES kb_books(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS kb_questions (
  id TEXT PRIMARY KEY,
  class_name TEXT NOT NULL,
  board TEXT NOT NULL,
  subject TEXT NOT NULL,
  book_id TEXT NOT NULL,
  book_title TEXT NOT NULL,
  edition TEXT NOT NULL,
  medium TEXT NOT NULL,
  chapter_id TEXT NOT NULL,
  chapter_name TEXT NOT NULL,
  topic TEXT NOT NULL,
  type TEXT NOT NULL,
  text TEXT NOT NULL,
  options_json TEXT,
  marks REAL NOT NULL,
  difficulty TEXT NOT NULL,
  source_page INTEGER NOT NULL,
  original_number TEXT,
  origin TEXT NOT NULL CHECK (origin IN ('original', 'ai_generated')),
  verification_status TEXT NOT NULL DEFAULT 'needs_review',
  answer_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (book_id) REFERENCES kb_books(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_kb_q_filter ON kb_questions(class_name, subject, board, book_id, type, origin);

CREATE TABLE IF NOT EXISTS kb_answers (
  id TEXT PRIMARY KEY,
  question_id TEXT NOT NULL UNIQUE,
  book_id TEXT NOT NULL,
  correct_answer TEXT NOT NULL DEFAULT '',
  explanation TEXT NOT NULL DEFAULT '',
  solution_steps_json TEXT,
  marking_points_json TEXT,
  origin TEXT NOT NULL CHECK (origin IN ('textbook_verified', 'ai_suggested')),
  source_page INTEGER,
  verification_status TEXT NOT NULL DEFAULT 'needs_review',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (question_id) REFERENCES kb_questions(id) ON DELETE CASCADE,
  FOREIGN KEY (book_id) REFERENCES kb_books(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS kb_import_jobs (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL,
  mode TEXT NOT NULL,
  book_ids_json TEXT NOT NULL,
  current_book_id TEXT,
  current_step TEXT,
  completed_book_ids_json TEXT NOT NULL DEFAULT '[]',
  failed_book_ids_json TEXT NOT NULL DEFAULT '[]',
  logs_json TEXT NOT NULL DEFAULT '[]',
  started_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  finished_at TEXT
);

CREATE TABLE IF NOT EXISTS kb_source_scans (
  provider TEXT NOT NULL,
  url TEXT NOT NULL,
  scanned_at TEXT NOT NULL,
  reachable INTEGER NOT NULL,
  discovered_count INTEGER NOT NULL,
  note TEXT NOT NULL,
  PRIMARY KEY (provider, url)
);
