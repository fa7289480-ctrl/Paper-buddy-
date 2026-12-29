# PAPER BUDDY — API Documentation

All protected endpoints require an `Authorization: Bearer <token>` header returned by `/api/auth/login` or `/api/auth/signup`.

## Auth
- `POST /api/auth/signup` — Create a new user account (`{ name, email, password }`).
- `POST /api/auth/login` — Authenticate and receive a signed session token (`{ email, password }`).
- `POST /api/auth/logout` — End client session.
- `GET /api/auth/me` — Fetch the authenticated user profile and settings.
- `POST /api/auth/forgot-password` — Issue a 15-minute password reset token.
- `POST /api/auth/reset-password` — Reset password using a valid token (`{ token, newPassword }`).
- `PATCH /api/auth/profile` — Update display name or change password.
- `DELETE /api/auth/account` — Permanently delete user account and all owned data.

## Models, Settings & Usage
- `GET /api/health` — Minimal health status and whether `GEMINI_API_KEY` is configured.
- `GET /api/models` — List available Gemini models and tiers.
- `GET /api/settings` — Fetch user preferences.
- `PATCH /api/settings` — Update theme, language, default model, reasoning depth, custom prompt, and chat flags.
- `GET /api/usage` — Retrieve token, chat, file, and image usage summaries.
- `GET /api/export` — Download a JSON export of the user's conversations, settings, and metadata.

## Conversations
- `GET /api/conversations?q=` — List user conversations (pinned first, searchable).
- `POST /api/conversations` — Create a conversation.
- `GET /api/conversations/:id` — Fetch a conversation and ordered messages.
- `PATCH /api/conversations/:id` — Rename, pin/unpin, or change model.
- `DELETE /api/conversations/:id` — Delete a conversation and its messages.
- `DELETE /api/conversations` — Clear all conversations for the signed-in user.
- `POST /api/conversations/:id/share` — Create or fetch a read-only share token.
- `DELETE /api/conversations/:id/share` — Revoke share token.
- `POST /api/conversations/:id/branch` — Branch a conversation up to `messageId`.
- `GET /api/shared/:token` — Public read-only view of a shared conversation snapshot.

## Streaming Chat (SSE)
- `POST /api/chat/stream` — Stream a multi-turn Gemini response (`meta`, `delta`, `done`, `error` events).
- `POST /api/chat/regenerate` — Replace and re-stream from an assistant message.
- `POST /api/chat/edit` — Edit an earlier user message, drop downstream turns, and re-stream.

## Files
- `GET /api/files` — List user-owned uploaded files.
- `POST /api/files/upload` — Upload (`multipart/form-data`, field `file`, max 10 MB) and extract text.
- `GET /api/files/:id/content` — Stream owned file content safely.
- `DELETE /api/files/:id` — Remove file metadata and disk object.

## Image Studio
- `GET /api/images` — List generated image history for the signed-in user.
- `POST /api/images/generate` — Generate an image via Gemini (`{ prompt, aspectRatio, stylePreset }`).
- `GET /api/images/:id/file` — Retrieve owned generated image bytes.
- `DELETE /api/images/:id` — Delete a generated image record and file.
