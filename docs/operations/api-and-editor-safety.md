# API and editor safety

## Conditional API responses

Successful JSON `GET` responses under the Cloudflare Worker's `/api/kb/` routes include a SHA-256 ETag and `Cache-Control: private, no-cache`. Clients may store these responses but must revalidate them. A matching `If-None-Match` receives `304` only after the route's normal authentication and authorization checks have succeeded. These responses are not shared-cacheable.

The Node adapter applies the same behavior to its knowledge-base stats, availability, and books list endpoints. Other endpoints and user document content are not covered by this cache policy.

## Outdated frontend requests

Conversation searches, conversation reads, and the model-catalog request use `AbortController` cleanup. A replaced or unmounted request cannot update the conversation view, and an intentional abort does not surface as a user-facing error. Streaming requests already use abort signals; their completion handler only clears state when it still owns the active controller.

## Unsaved paper edits

Paper editor autosave marks pending edits dirty until storage confirms the save. In-app navigation and logout offer save, discard, or continue-editing actions. Discard restores the last saved paper. Storage failures are surfaced and keep the editor dirty. The browser's `beforeunload` warning is enabled only while edits are pending; once autosave or explicit save completes, navigation is no longer blocked.
