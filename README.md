# PAPER BUDDY — AI Assistant Web Application

**Paper Buddy** is a full-stack AI assistant dashboard built with React, TypeScript, Vite, Tailwind CSS, Express, and Google Gemini (`@google/genai` Interactions API).

## Key Features

- **Official Paper Buddy Brand Identity**: Uses the extracted official Paper Buddy mascot assets across the sidebar, welcome screen, login/signup showcase, browser favicon, PWA icons, loading animations, and footer.
- **Streaming Gemini AI Chat**: Real multi-turn SSE streaming powered by Google Gemini (`gemini-helium`, `gemini-3.5-flash-lite`, `gemini-4-neon`, `gemini-4-carbon`) with Markdown rendering, syntax-highlighted code blocks, copy buttons, regenerate, edit & resend, stop generation, retry on error, chat branching, timestamps, and token usage tracking.
- **Conversation History Management**: Dynamic search, pin/unpin, inline rename, delete, clear all, and read-only shareable snapshots.
- **10 Dedicated AI Tools**: AI Chat, AI Image Generation, PDF Analyzer, Document Summarizer, Text Writer, Code Assistant, Translation Assistant, Study Assistant, Question Answering, and Brainstorming Assistant — clearly indicating direct Gemini support vs. optional services.
- **File Upload & Document Analysis**: Drag-and-drop uploads up to 10 MB with progress tracking for PDF, TXT, MD, JSON, DOCX, CSV, XLSX, PNG, JPG, WEBP, and GIF. PDFs and images are analyzed natively by Gemini; Word and Excel files are parsed server-side with `mammoth` and `exceljs`.
- **Image Studio**: Real Gemini image generation (`gemini-3.1-flash-lite-image`) with aspect ratio controls, style presets, download, and persistent generation history. *(Requires a billing-enabled Gemini API key.)*
- **Authentication & User Isolation**: Signup, login, logout, forgot password, password reset tokens, profile/password updates, salted `scrypt` password hashing, HMAC-SHA256 bearer session tokens, and strict per-user data isolation.
- **Light & Dark Themes**: Crisp light workspace and deep navy (`#080925`) dark mode synced across preferences.
- **PWA Support**: Web App Manifest (`public/manifest.webmanifest`), maskable icon set, iOS install guidance, and offline shell caching.

## Local Setup

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Configure environment variables**
   Copy `.env.example` to `.env` and set your keys:
   ```env
   GEMINI_API_KEY="your-gemini-api-key"
   SESSION_SECRET="a-long-random-secret"
   ```

3. **Run in development**
   ```bash
   npm run dev
   ```
   Open `http://localhost:3000`.

4. **Build and run for production**
   ```bash
   npm run build
   npm start
   ```

## Storage & Optional PostgreSQL Setup

Out of the box, Paper Buddy runs with zero external database setup using an atomic, disk-persisted repository at `data/paperbuddy-db.json` with strict per-user isolation and safe file confinement under `data/uploads/` and `data/images/`.

A complete PostgreSQL Prisma schema and initial SQL migration are also included in `prisma/schema.prisma` and `prisma/migrations/0001_init/migration.sql` if you want to connect your own PostgreSQL database locally.

## API Documentation

See [API_DOCS.md](./API_DOCS.md) for the full REST and SSE endpoint reference.
