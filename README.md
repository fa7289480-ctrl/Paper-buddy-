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
   bun install --frozen-lockfile
   ```

2. **Configure environment variables**
   Copy `.env.example` to `.env` and set your keys:
   ```env
   GEMINI_API_KEY="your-gemini-api-key"
   SESSION_SECRET="a-long-random-secret"
   ```

3. **Run in development**
   ```bash
   bun run dev
   ```
   Open `http://localhost:3000`.

4. **Build the frontend**
   ```bash
   bun run build
   ```

## Runtime & Deployment

The intended hosted runtime is Cloudflare Workers + D1 + R2 + Workers AI, configured in the repository-root `wrangler.toml`. Staging and production resource IDs and bucket names are placeholders; provision real resources and configure exact allowed origins and email sender values before deployment. Do not configure `ADMIN_EMAILS`; signup creates regular users and admin authorization uses persisted D1 roles, which only a trusted operator should provision after independently verifying account ownership. Run `bun run deploy:staging` or, after explicit production approval, `bun run deploy:production`; both commands enforce preflight checks. Store `RESEND_API_KEY` with Wrangler secrets, not in source files.

Use [PRODUCTION-DEPLOYMENT-GUIDE.md](./PRODUCTION-DEPLOYMENT-GUIDE.md) for staging-first setup. No Cloudflare staging or production deployment is currently verified.

`bun run dev` starts the legacy Express local-development fallback. It stores local test data under `data/` and is not the intended production deployment. Do not copy production data into this directory or commit it.

## API Documentation

See [API_DOCS.md](./API_DOCS.md) for the full REST and SSE endpoint reference.
