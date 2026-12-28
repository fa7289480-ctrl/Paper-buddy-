# PAPER BUDDY — Complete UI/UX Audit (Historical Snapshot)

> **Current status:** The findings below describe the pre-redesign state and are not a current issue list. The black-and-white redesign has since been implemented across the runtime UI, all shipped PNG assets, and PDF/DOCX renderers. Runtime source scans found no non-black/white hex colors, prohibited color utilities, or gradients. `npm run lint`, `npm run lint -- -p cloudflare/tsconfig.json`, `npm test` (3/3), `npx tsx cloudflare/tests/run-all.ts` (24/24), and `npm run build` passed. Browser checks of authentication screens at 1440×900, 768×1024, and 390×844 found no horizontal overflow or non-monochrome computed colors in light or dark mode. Authenticated screens were source-audited but not visually exercised in this follow-up.

> **Mode:** STRICT AUDIT ONLY — zero source files, CSS, Tailwind config, logo, mascot, or dependencies were modified.  
> **Methodology:** Official **unslop by Damir Sokolovsky (`@heydamir`)**, CC BY 4.0 — `https://github.com/heydamir/unslop.git` (`README.md`, `skills/unslop/SKILL.md`, `references/signs.md`, `references/tokens.md`, `references/visuals.md`, `references/refs.md`, `references/rtl.md`).  
> **Approved Brand Palette:** Deep Navy `#080925`, White `#FFFFFF`, Black `#000000`, Charcoal `#282828`, Light Background `#F8F8FA`, and subtle Neutral Greys. **Strict prohibition: No Purple, No Violet, No `#6525F5`, No `#A342F5`, No Green.**  
> **Audit Date:** 2026-12-24 · **Target:** Live running app at `http://localhost:3000` (`{"ok":true,"geminiConfigured":true}`).

---

## 1. Executive Summary

Paper Buddy already has the **functional backbone** of an authentic examination-paper platform for Pakistani school teachers: a 4-step Paper Generator, editable A4 Paper Editor, Question Bank, Book Library, Templates, Answer Key, Quality Checker, My Papers, PDF/DOCX exports, and an integrated Gemini Chat workspace. It also exhibits zero runtime console errors, zero React warnings, zero failed network requests, zero broken images, zero horizontal overflow across all 7 tested viewports (`1440×900` down to `320×720`), and clean `lucide-react` icon discipline (zero emojis in UI code).

However, **visually and structurally, the application fails its approved brand direction and educational identity** in five critical ways:

1. **Complete Brand Color Violation (Purple/Violet Ubiquity):** `230` purple/violet hex lines across `24` files (plus `4` RGB purple calls in `pdfExport.ts`, `90` lavender/indigo-tinted surface lines, and `79` live purple-styled DOM elements on Paper Tools alone). Even **exported Student PDFs and Teacher DOCX files** print headings, borders, and marks in purple `#6525F5` and green `#0E7A5F` / `rgb(16,120,80)`.
2. **Broken Urdu PDF Export & Incomplete RTL Experience (Verified at Byte Level):** No Urdu webfont (`Noto Nastaliq Urdu` / `Noto Sans Arabic`) is loaded in the browser. `AnswerKeyView.tsx` has **no `dir="rtl"` handling** (live computed `direction: ltr` on Urdu papers). Most critically, **`jsPDF` with built-in `Helvetica` corrupts Urdu text into invalid bytes (`û¯û¨  þ«`)** during PDF export, and `docxExport.ts` sets neither `bidirectional`/`rightToLeft` nor an Urdu font.
3. **Chatbot-First Shell Over Paper-Making Identity:** The default post-login screen is still the ChatGPT-like **Chat view** (`src/App.tsx:98`), the loudest button in the sidebar is **New Chat**, the top bar exposes a **Gemini model dropdown** on every exam screen, the mobile header quick action is **New Chat**, and `index.html`, `manifest.webmanifest`, and `AuthView.tsx` still pitch Paper Buddy as a *"smart AI companion"* for *"streaming chat, document analysis, image generation, coding workflows."*
4. **Weak Accessibility & Sub-Minimum Touch Targets:** `0` `focus-visible:` utilities alongside `39` `focus:outline-none` declarations, `0` `role="dialog"` / `aria-modal` attributes on modals, `21` unlabeled `<select>` elements across filter/editor toolbars, **failing WCAG AA contrast** on muted copy (`2.65:1`–`3.73:1`), and **up to `67` buttons `< 32px` tall** on Question Bank (`22` on My Papers, `11/11` toolbar buttons in Paper Editor).
5. **Unconvincing A4 Sheet & Mobile Editor Chrome:** Preview mode renders `794×548px` (aspect ratio **`0.69`**, less than half of true A4's `1.414` ratio) with no `min-height: 297mm` or visual page breaks. On `390×844` mobile, the Editor toolbar wraps to **`125px` tall** beneath a `56px` header (**`181px` of sticky chrome**).

**Unslop Verdict:** **Heavy slop** on **Color System**, **Product Identity**, and **Urdu/RTL Export**; **Moderate slop** on **Type Weight/Micro-text**, **Spacing Discipline**, **Accessibility**, and **A4 Editor Realism**; **Clean** on **Icon Set (no emojis)**, **Zero Runtime Errors**, and **Horizontal Overflow**.

---

## 2. Overall UI Score

**Composite Weighted UI/UX Score: `54 / 100`**

| Category | Score | Reason |
|---|---:|---|
| **Overall UI Quality** | **54 / 100** | Solid functional engineering undermined by pervasive purple/violet slop, chatbot framing, micro-text, contrast gaps, and broken Urdu exports. |
| **Visual Consistency** | **56 / 100** | Consistent `lucide-react` icons and card borders, but radii drift across 5 tiers (`8px`, `12px`, `16px`, `24px`, `9999px`), nav rows use two different heights (`36px` vs `32px`), and `263` half-step spacing values scatter rhythm. |
| **Typography** | **55 / 100** | `DM Sans`, `Outfit`, and `JetBrains Mono` load cleanly with `tabular-nums`, but `42` `font-bold` headings violate calm hierarchy, `48` strings sit below `12px` (down to `9px`), `tracking-tight` is blanket-applied, and no Urdu/Nastaliq font is loaded. |
| **Color System** | **22 / 100** | Directly violates approved Navy/White/Black/Charcoal direction: `230` purple/violet hex lines (`24` files), `90` lavender/indigo surface lines, `16` emerald/green lines, purple inside PDF/DOCX exports, and a green gradient cover on Biology 9. |
| **Spacing** | **58 / 100** | Layout padding is clean with zero overflow, but `263` off-grid half-step utilities (`py-2.5`, `px-3.5`, `gap-1.5`, `pl-8.5`) and `16` arbitrary pixel widths (`w-[272px]`, `max-w-[760px]`) break the 4px rhythm. |
| **Component Quality** | **62 / 100** | Functional CRUD controls and tables, but repetitive lilac icon boxes, `rounded-3xl` chat chrome, `shadow-xl` modals, hover-only sidebar actions, and inconsistent button heights drag polish down. |
| **Product Identity** | **44 / 100** | Individual exam modules are genuinely specialized, yet default route (`chat`), sidebar CTA (`New Chat`), top model switcher, `index.html`, `manifest.webmanifest`, and `AuthView` still broadcast a generic AI chatbot. |
| **Chat UX** | **66 / 100** | Clean streaming/prompt-card flow and keyboard support, but feels like a purple ChatGPT clone with oversized `rounded-3xl` composer/bubbles, circular buttons, `2.65:1` footnote contrast, and generic disclaimers. |
| **Paper Generator UX** | **74 / 100** | Clear 4-step workflow with live Q/marks counters and template prefill — strongest workflow in the app. Held back by purple chrome, unlabeled `<select>`s, technical *"no API key required"* copy, and `transition-all`. |
| **Paper Editor UX** | **52 / 100** | Inline editing, drag-free reordering, regenerate, and print CSS exist, but A4 preview ratio is `0.69` (not A4), mobile toolbar stacks to `125px`, all toolbar buttons are `< 32px`, Edit mode drops `<h1>`, and exports have purple + MCQ overflow + broken Urdu. |
| **Responsive Design** | **72 / 100** | Zero horizontal overflow across all 7 tested viewports (`1440`→`320px`) and clean mobile drawer — strongly engineered. Penalized for `125px` wrapped editor toolbar on mobile, `288×994` squished A4 canvas at `320px`, touch-hidden sidebar actions, and severe sub-32px button counts. |
| **Accessibility** | **42 / 100** | Good `aria-label` coverage on icon buttons and `prefers-reduced-motion` for `pb-bob`, but **`0` `focus-visible:` rules** (`39` `focus:outline-none`), **`0` `role="dialog"`/`aria-modal`**, `21` unlabeled `<select>`s, failing contrast (`2.07:1`–`4.43:1`), and tiny touch targets. |
| **Urdu / RTL Experience** | **18 / 100** | Only `PaperEditorView` sets `dir="rtl"` and uses Urdu seed text. No Urdu font loaded, `AnswerKeyView` renders Urdu **LTR**, `43` physical direction classes across `16` files, **PDF export corrupts Urdu into garbage bytes**, and **DOCX export lacks RTL/bidi flags and Urdu fonts**. |

---

## 3. Existing Design Strengths

1. **Zero runtime errors & broken assets:** Across the full 20-screen automated crawl, `consoleErrors = 0`, `consoleWarnings = 0`, `pageErrors = 0`, `failedRequests = 0`, and `brokenImgs = 0`.
2. **Clean icon hygiene:** `0` emoji characters inside JSX/UI; `lucide-react` is used consistently throughout.
3. **Strong responsive overflow engineering:** Zero document or `<main>` horizontal overflow across all 7 viewports (`1440×900`, `1366×768`, `1024×768`, `768×1024`, `390×844`, `375×812`, `320×720`).
4. **Authentic educational feature set:** Dashboard, 4-step Paper Generator, A4 Editor, Question Bank, Book Library, Templates, Answer Key, Quality Checker, and My Papers all work end-to-end with `localStorage` persistence.
5. **Print stylesheet foundation:** `src/index.css:167-215` properly configures `@page { size: A4 portrait; margin: 12mm 14mm; }`, `.no-print`, and `break-inside: avoid`.
6. **Good numeric discipline:** `tabular-nums` and `JetBrains Mono` are already applied to marks, zoom readouts, KPI counts, and question metadata.
7. **Reduced motion respected on mascot:** `src/index.css:63-67` disables `.animate-pb-bob` under `prefers-reduced-motion: reduce`.
8. **Official monochrome asset already exists:** `public/assets/paper-buddy/icon-white.png` (dark mascot on white, zero purple) is already bundled in the repo.

---

## 4. Critical UI Problems (Ranked by User Impact)

| # | Screen | File : Line | Screenshot Ref | Problem | User Impact | Recommended Solution |
|---|---|---|---|---|---|---|
| C1 | **PDF Export (Urdu)** | `src/utils/pdfExport.ts:39-143` | Tested via `/tmp/pb-audit/urdu-test.pdf` | `jsPDF` uses built-in `Helvetica` only; no Unicode/Type0/Nastaliq TTF font or Arabic-script shaping. Byte test outputs garbage `û¯û¨  þ«` with `hasUnicodeFont: false`. | **Urdu examination papers exported to PDF are completely unreadable.** | Embed a licensed Urdu Unicode font (or render Urdu via HTML-to-canvas/print pipeline with `Noto Nastaliq Urdu` / `Noto Sans Arabic` and proper RTL shaping) and disable Latin `Q1.`/`align:right` assumptions in RTL mode. |
| C2 | **All Screens + Exports** | `24` files (`src/index.css`, `ChatWorkspace.tsx`, `SettingsView.tsx`, `PaperGeneratorView.tsx`, `PaperEditorView.tsx`, `pdfExport.ts:53,199,212,242`, `docxExport.ts:96,295,301,320,331`, `BrandLogo.tsx:23`, `educationData.ts:91,175`) | `tools-1440.png` (`purple=78`), `dashboard-1440.png` (`purple=70`), `templates-1440.png` (`purple=70`) | Purple/violet (`#6525F5`, `#A342F5`, `#C084FC`) and lavender surfaces permeate the entire UI and exported papers; green (`#0E7A5F`, `emerald-*`, Biology cover `#064E3B→#10B981`) appears in 11 files. | Direct violation of the approved **Navy `#080925` / White / Black / Charcoal / Neutral Grey** brand system; printed exam sheets look branded purple instead of formal school stationery. | Replace all purple/violet/green tokens with neutral grey/charcoal/navy/black surface ramps and high-contrast ink states; switch `BrandLogo.tsx` default mark to the monochrome `/assets/paper-buddy/icon-white.png` / dark mark variant. |
| C3 | **Answer Key (Urdu) + DOCX Export** | `src/pages/AnswerKeyView.tsx:158-161`, `src/utils/docxExport.ts:1-402` | `REAL-answer-key-ur-1440.png` (`dir: null`, computed `ltr`), `REAL-answer-key-ur-390.png` | `AnswerKeyView` omits `dir="rtl"` completely. `docxExport.ts` omits `bidirectional: true`, `rightToLeft: true`, and any Urdu/Arabic font. | Urdu Answer Keys display backwards in-app and in exported Word files. | Add `dir={isRtl ? 'rtl' : 'ltr'}` + `lang={isRtl ? 'ur' : 'en'}` to `AnswerKeyView`, convert physical `text-left`/`text-right` classes to logical utilities, and add OOXML RTL + Urdu font config in `docxExport.ts`. |
| C4 | **All Urdu Screens** | `index.html:22`, `src/index.css:4-8` | `editor-ur-1440` (`fonts: DM Sans, JetBrains Mono, Outfit` only) | Zero Urdu/Arabic webfonts are loaded (`Noto Nastaliq Urdu` / `Noto Sans Arabic`). | Urdu papers fall back to unpredictable system fonts with clipped vowel marks and inconsistent weight across teachers' devices. | Load `Noto Nastaliq Urdu` (for Urdu exam reading text) and `Noto Sans Arabic` (optional compact UI/labels) with `line-height: 1.8–2.1` and `letter-spacing: 0`. |
| C5 | **App Shell / Onboarding** | `src/App.tsx:98,817,828-867,881`, `src/components/Sidebar.tsx:235-245`, `index.html:6-9`, `public/manifest.webmanifest`, `src/components/AuthView.tsx:94,107,120,351` | `chat-1440-light.png`, `auth-1440.png` | App launches onto **Chat** (`activeView = 'chat'`), sidebar hero CTA is **New Chat**, header shows a Gemini model selector on every exam view, mobile header `+` starts a new chat, and metadata/Auth describe a *"smart AI companion."* | Pakistani teachers landing in Paper Buddy see a generic AI chatbot instead of an examination paper maker. | Default initial view to **Dashboard** (or Paper Generator); promote **Create New Paper** above **New Chat**; limit model dropdown to `activeView === 'chat'`; rewrite meta, manifest, and Auth copy around examination papers. |
| C6 | **Paper Editor (A4 Proportions & Mobile)** | `src/pages/PaperEditorView.tsx:208-360` | `REAL-editor-en-preview-1440.png` (`794×548`, ratio `0.69`), `REAL-editor-en-390x844.png` (`tbH=125px`), `REAL-editor-en-320x720.png` (`artW=288`, ratio `3.45`) | Sheet lacks `min-height: 297mm` and visual page breaks (renders less than half an A4 page). Mobile toolbar wraps to `125px` (`181px` combined sticky chrome). | Teachers cannot accurately judge whether a test fits on 1 page before printing, and mobile editing is cramped. | Enforce true A4 proportions (`min-h-[297mm]` on desktop canvas + soft page-break guides) and collapse secondary toolbar actions into an overflow menu on `< md` viewports. |
| C7 | **Accessibility: Focus, Dialogs, Contrast & Touch** | App-wide (`39` `focus:outline-none`, `0` `focus-visible:`, `0` `role="dialog"`, `21` unlabeled `<select>`) | `question-bank-1440.png` (`67` btns `< 32px`), `my-papers-1440.png` (`22` btns `< 32px`), `REAL-editor-en-1440.png` (`11/11` toolbar btns `< 32px`) | Keyboard users lose focus rings; screen readers cannot detect modals or filter dropdown names; muted copy fails WCAG AA (`2.07:1`–`3.73:1`); dense action rows fall below 32–44px touch targets. | Directly blocks keyboard-only, low-vision, and mobile-phone teachers. | Add crisp Navy/Black `:focus-visible` rings globally, add `role="dialog"` + `aria-modal="true"` + focus trap, label all `<select>` elements, lift muted ink to ≥ `4.5:1`, and raise interactive button heights to ≥ `36px` desktop / `40–44px` mobile. |

---

## 5. Medium-Priority Problems

1. **PDF MCQ column overflow (`src/utils/pdfExport.ts:135-143`):** MCQ options are rendered via raw `doc.text()` without `splitTextToSize()`. Any long option overlaps the neighboring column or clips off the right margin.
2. **DOCX export gaps (`src/utils/docxExport.ts`):** School logo (`schoolLogoDataUrl`) is omitted (unlike PDF), and neither `cantSplit` nor `keepNext` is set, allowing section headings to orphan at page bottoms or questions to split across pages.
3. **Edit Mode drops `<h1>` (`src/pages/PaperEditorView.tsx:396-427`):** Toggling out of Preview swaps `<h1>` for an `<input>`, leaving `h1Text: ""` on the page.
4. **Sidebar hover-only actions (`src/components/Sidebar.tsx:170`):** `Pin`, `Rename`, and `Delete` sit at `opacity-0` until hover — undiscoverable on touch devices.
5. **Inconsistent sidebar navigation scale (`src/components/Sidebar.tsx:276,307`):** Primary items are `36px / 13.5px` while `Studio & Files` items shrink to `32px / 13px`.
6. **Technical jargon exposed to teachers:** `AIToolsView.tsx:110-124` mentions *"Local Template & Bank Engine"*, *"zero external API key required"*, *"on the client"*; `DashboardView.tsx:303` mentions `localStorage`; `AuthView.tsx:344` mentions *"salted scrypt password hashing"*; `PaperGeneratorView.tsx:242` mentions *"no API key required."*
7. **Micro-text below 12px (`48` lines / `12` files):** `text-[9px]` (`PaperEditorView.tsx:377`), `text-[10px]` (`PaperEditorView.tsx:706`, `AnswerKeyView.tsx:306`, `BookLibraryView.tsx:185`), and `42`× `text-[11px]` across `QuestionBankView`, `Sidebar`, `PaperGeneratorView`, `ChatWorkspace`, `DashboardView`, `AnswerKeyView`, `App.tsx`.
8. **Blanket `font-bold` (700) on headings (`42` lines / `18` files):** Every `<h1>`, `<h2>`, and KPI figure uses `700`, flattening hierarchy.
9. **Mixed/oversized border radii & heavy shadows:** `rounded-3xl` (`ChatWorkspace.tsx:249,506`, `AuthView.tsx:89`, `SharedView.tsx:62`), `rounded-full` composer buttons (`ChatWorkspace.tsx:326-419`), and `shadow-xl`/`shadow-2xl` (`14` lines / `9` files).
10. **Quality Checker blind spot on Urdu duplicates (`src/pages/QualityCheckerView.tsx:45`):** Normalization strips everything matching `/[^a-z0-9]+/g`, **erasing all Urdu/Arabic characters** so duplicate Urdu questions become empty strings and are never detected!

---

## 6. Minor Improvements

1. Replace `9` `transition-all` declarations with explicit `transition-colors` / `transition-transform` / `transition-opacity`.
2. Replace `animate-pulse` on static loading placeholders (`ChatWorkspace.tsx:489`, `FileAnalysisView.tsx:155`, `ImageStudio.tsx:277`) with calm static skeleton bars or subtle opacity shift; restrict `animate-pb-bob` strictly to active streaming.
3. Replace placeholder name `"Jordan Lee"` (`src/components/AuthView.tsx:162`) with a Pakistani teacher name (e.g., `Sana Tariq` or `Muhammad Bilal`).
4. Remove trailing periods on short subheads/labels and exclamation mark on signup toast (`src/components/AuthView.tsx:51`).
5. Standardize arbitrary sidebar width `w-[272px]` (`Sidebar.tsx:206,442`) to `w-64` (`256px`) or `w-60` (`240px`) and replace `h-4.5 w-4.5` (`App.tsx:813`) with `h-4 w-4`.
6. Remove `backdrop-blur-md` (`App.tsx:804`) and `backdrop-blur-[2px]` (`Sidebar.tsx:450`) in favor of crisp opaque header / clean neutral scrim.
7. Simplify `263` half-step spacing utilities (`py-2.5`, `px-3.5`, `gap-1.5`, `pl-8.5`) onto the `4px` scale (`4, 8, 12, 16, 20, 24, 32`).
8. Replace `bg-gradient-to-t` composer fade (`ChatWorkspace.tsx:684`) and Auth panel gradient overlays (`AuthView.tsx:98,106`) with flat surfaces.

---

## 7. AI-Generated UI Pattern Findings (`references/signs.md`)

| Slop Tell | Evidence in Paper Buddy | Why It Harms Product Identity |
|---|---|---|
| **Purple/violet everywhere** | `230` hex lines across `24` files (`#6525F5`, `#A342F5`, `#C084FC`), `78` purple DOM nodes on Paper Tools, `70` on Dashboard & Templates | Screams "default AI-generated SaaS template" and violates the approved Navy/White/Black brand. |
| **Tinted indigo/lavender surfaces** | `90` lines (`#F8F8FC`, `#FAF9FF`, `#F4F3FA`, `#0C0E2E`, `#10133A`, `#141744`) | Reading exam papers for hours requires calm paper/neutral surfaces, not purple-tinted dark indigo. |
| **Repetitive icon boxes** | `AIToolsView.tsx:85`, `DashboardView.tsx:179,277`, `TemplatesView.tsx:43`, `QualityCheckerView.tsx:193` | Identical lilac rounded squares next to every title read as templated card filler. |
| **Generic ChatGPT-clone layout** | `ChatWorkspace.tsx:249,442,445,506`, `App.tsx:98,828` | Centers a mascot avatar + `36px/700` prompt + `rounded-3xl` pill composer as the default landing screen. |
| **Heavy frosted glass & drop shadows** | `App.tsx:804` (`backdrop-blur-md`), `14` `shadow-lg/xl/2xl` hits | Adds decorative depth noise instead of flat paper-and-hairline precision. |
| **Generic greeting & hype copy** | `AuthView.tsx:120,351` (*"smart AI companion"*), `DashboardView.tsx:133` (*"Welcome back..."*), `index.html:6-9` | Could belong to any AI wrapper; fails Unslop's *"swap the name"* template test. |
| **Over-bold headings & uniform negative tracking** | `42` `font-bold` lines, `17` headings with `tracking-tight` | Trades calm typographic hierarchy for loud AI-dashboard weight. |
| **Decorative gradients on book covers** | `BookLibraryView.tsx:148`, `educationData.ts:91-230` (incl. green `#064E3B→#10B981`) | Breaks the monochrome Navy/Black/White discipline and reads as generated placeholder art. |
| **Looping/pulse motion & `transition-all`** | `animate-pb-bob`, `animate-pulse` (`3` files), `transition-all` (`9` hits) | Fights the focused, print-desk atmosphere of writing exam papers. |
| **Template check verdict** | Swap `"Paper Buddy"` for `"StudyAI"` on `AuthView`, `ChatWorkspace`, or `AIToolsView` | **It would still fit almost unchanged** — proving the visual shell hasn't committed to examination-paper printing. |

---

## 8. Color Audit (Strict Approved Brand Enforcement)

**Approved Brand Tokens:** Deep Navy `#080925`, White `#FFFFFF`, Black `#000000`, Charcoal `#282828`, Light Background `#F8F8FA`, subtle Neutral Greys. **NO Purple. NO Violet. NO Green.**

### Current Violations by Top Files
- `src/components/ChatWorkspace.tsx`: `30` purple lines, `2` green lines
- `src/components/SettingsView.tsx`: `21` purple lines
- `src/pages/PaperGeneratorView.tsx`: `21` purple lines, `1` green line
- `src/pages/PaperEditorView.tsx`: `20` purple lines, `1` green line
- `src/components/AuthView.tsx`: `19` purple lines
- `src/components/Sidebar.tsx`: `15` purple lines, `1` green line
- `src/pages/DashboardView.tsx`: `15` purple lines
- `src/components/ImageStudio.tsx`: `10` purple lines
- `src/pages/QuestionBankView.tsx`: `10` purple lines, `1` green line
- `src/components/FileAnalysisView.tsx`: `9` purple lines
- `src/index.css`: `9` purple lines, `2` green lines (scrollbars, focus outline, links, inline code, `hljs`)
- `src/pages/AnswerKeyView.tsx`: `9` purple lines, `4` green lines (`#F8FCF9`, `emerald-700/800`)
- `src/App.tsx`: `6` purple lines
- `src/data/educationData.ts`: `6` purple lines + **Biology 9 green cover gradient (`line 175`)**
- `src/pages/MyPapersView.tsx`: `6` purple lines
- `src/pages/BookLibraryView.tsx`: `5` purple lines
- `src/pages/TemplatesView.tsx`: `5` purple lines
- `src/utils/docxExport.ts`: `5` purple (`6525F5`), `3` lavender (`F4F3FA`), `2` green (`0E7A5F`)
- `src/utils/pdfExport.ts`: `4` purple (`101, 37, 245`), `2` lavender (`244, 243, 250`), `1` green (`16, 120, 80`)
- `src/components/AIToolsView.tsx`: `4` purple lines
- `src/pages/QualityCheckerView.tsx`: `3` purple lines, `1` green line
- `src/components/BrandLogo.tsx`: `2` purple lines (loads `logo-purple-mark.png`)
- `src/components/SharedView.tsx`: `2` purple lines
- `index.html:12` & `public/manifest.webmanifest`: `theme-color: #6525F5`

### Measured Contrast Failures (WCAG AA requires `4.5:1` normal text / `3.0:1` large & UI icons)
- `#282828/35` arrow on `#FFFFFF` (`AIToolsView.tsx:88`): **`2.07:1` — FAIL**
- `#282828/45` footnote on `#F8F8FC` (`ChatWorkspace.tsx:430`): **`2.65:1` — FAIL**
- `#282828/45` muted text on `#FFFFFF` (`Sidebar.tsx`, `AuthView.tsx:343`, `ChatWorkspace.tsx:557,623`): **`2.68:1` — FAIL**
- `#282828/50` metadata on `#FFFFFF` (`DashboardView.tsx:165`, `AIToolsView.tsx:97`): **`3.03:1` — FAIL for `11–12px`**
- `#282828/55` subtitles on `#FFFFFF` (`DashboardView.tsx:184,290`): **`3.50:1` — FAIL for `11–12px`**
- `#FFFFFF/40` dark muted on `#080925` (`ChatWorkspace.tsx:430`): **`3.73:1` — FAIL for `11–12px`**
- `#A342F5` dark auth accent on `#080925` (`AuthView.tsx:117`): **`4.33:1` — FAIL (and forbidden hue)**
- `#FFFFFF/45` dark card meta on `#10133A` (`DashboardView.tsx:165`): **`4.43:1` — FAIL**

### Recommended Compliant Neutral Palette (For Later Approval)
- **Light Mode:** Page `#F8F8FA` · Card/A4 Sheet `#FFFFFF` · Raised `#F1F1F4` · Hairline `#080925/10` · Primary text `#080925` / `#000000` · Secondary `#282828` · Muted `#595962` (~`6.9:1` on white) · Primary button `#080925` fill with `#FFFFFF` text (**`19.7:1`**) · Active nav `#080925/8` or crisp left bar with `#000000` text.
- **Dark Mode:** Sidebar `#080925` · Page `#0D0E17` (low-saturation navy-charcoal) · Card `#141520` · Raised `#1D1E2B` · Hairline `#FFFFFF/10` · Primary `#F5F5F7` · Secondary `#C2C3CC` · Muted `#9395A1` (~`6.1:1` on `#141520`) · Primary button `#FFFFFF` fill with `#080925` text (**`19.7:1`**).
- **Semantic states (no green brand creep):** Use **quiet monochrome checkmarks / bold labels** for "Saved" & "Correct", **charcoal/amber-muted** for warnings, and **muted red** (`#B91C1C` light / `#F87171` dark) solely for destructive/error states.

---

## 9. Typography Audit

- **Loaded webfonts (live `document.fonts`):** `DM Sans` (400/500/600/700), `JetBrains Mono` (400/500), `Outfit` (600/700). **Missing:** Any Urdu/Arabic family (`Noto Nastaliq Urdu`, `Noto Sans Arabic`).
- **Heading weight bloat:** `42` `font-bold` (700) hits across `18` files; `100` `font-semibold` (600) hits across `19` files. Unslop calls for `400–500` headings (600 max rarely), relying on size & tone for hierarchy.
- **Sub-12px micro-text (`48` lines / `12` files):** `text-[9px]` (`PaperEditorView.tsx:377`), `text-[10px]` (`PaperEditorView.tsx:706`, `AnswerKeyView.tsx:306`, `BookLibraryView.tsx:185`), and `42`× `text-[11px]`.
- **Arbitrary sizes (`60` lines / `14` files):** `text-[13.5px]` (`Sidebar.tsx:165,276`), `text-[15px]` (`App.tsx:821`, `ChatWorkspace.tsx:133,304`), `text-[1.08rem]` (`BrandLogo.tsx:52`).
- **Uniform negative tracking:** `tracking-tight` applied to all 17 page headings regardless of size or script (`tracking-wide` on `AnswerKeyView.tsx:166`).
- **Italic emphasis (`7` lines / `5` files):** `PaperEditorView.tsx:533,540`, `PaperGeneratorView.tsx:796`, `pdfExport.ts:107,277`, `docxExport.ts:186` — fine for English exam notes only when never applied to Urdu/Arabic scripts.
- **A4 Paper font mismatch:** Both English and Urdu exam sheets render in sans-serif `DM Sans` (`getComputedStyle` confirmed) rather than a crisp print-ready serif/editorial face (`Newsreader` / `Source Serif 4` / `Times`-equivalent) for English exams and `Noto Nastaliq Urdu` for Urdu exams.

---

## 10. Spacing Audit

- **`263` off-grid half-step spacing utilities across `21` files:** Top offenders are `PaperGeneratorView.tsx` (`48`), `SettingsView.tsx` (`33`), `PaperEditorView.tsx` (`30`), `Sidebar.tsx` (`25`), `ChatWorkspace.tsx` (`22`), `AnswerKeyView.tsx` (`21`).
- **`16` arbitrary pixel layout widths:** `w-[272px]` (`Sidebar.tsx:206,442`), `max-w-[760px]` & `max-w-[820px]` (`ChatWorkspace.tsx:232,485`), `max-w-[980px]` (`AuthView.tsx:89`), `max-w-[260px]` (`AnswerKeyView.tsx:96`), `max-w-[160px]` (`ChatWorkspace.tsx:265`).
- **Uneven sidebar rhythm:** Primary nav rows measure `36px` tall (`py-2`), while `Studio & Files` rows drop to `32px` (`py-1.5`).
- **Target scale:** Strict `4px` steps (`4, 8, 12, 16, 20, 24, 32, 40, 48`), uniform `36px` desktop nav rows (`44px` touch), and `248px` or `256px` sidebar width.

---

## 11. Component Audit

- **Buttons:** Mix of `rounded-lg`, `rounded-xl`, `rounded-full`, and inconsistent heights (`26px`–`44px`). Live counts `< 32px`: **67** on Question Bank, **30** on Paper Editor (edit mode), **22** on My Papers, **15** on Book Library, **11** on Dashboard/Paper Tools.
- **Border Radii:** Five competing radii simultaneously on Dashboard (`8px`, `12px`, `16px`, `24px`, `9999px`). Target: `6px` tags, `8px` controls/inputs, `12px` cards/modals, `4px` crisp paper sheet corners.
- **Form Controls:** `35` `<select>` elements using raw OS-default arrows with `21` lacking accessible labels; inconsistent `text-xs` vs `text-sm` inside the same filter bars (`BookLibraryView.tsx:80` vs `90,96`).
- **Cards & Containers:** Almost every view repeats identical `rounded-2xl border bg-white p-5` cards — no editorial differentiation between stat summaries, paper lists, and textbook outlines.
- **Dropdowns & Modals:** `App.tsx:840,914`, `ChatWorkspace.tsx:355`, `TemplatesView.tsx:97`, `QuestionBankView.tsx:412`, `Sidebar.tsx:418` all rely on `shadow-xl` and lack `role="dialog"` / `aria-modal` / Escape-key focus return.
- **Paper Tools (`AIToolsView.tsx`):** Clean 3-column grid with zero emoji slop, but identical tinted icon boxes (`line 85`), failing arrow contrast (`2.07:1`, `line 88`), `transition-all` (`lines 81,88`), and developer jargon in *"How Paper Tools run"* (`lines 110–124`).

---

## 12. Chat Interface Audit (`src/components/ChatWorkspace.tsx` + Chat History)

- **Strengths:** Clean empty-state prompt suggestions wired to real paper actions, streaming support, edit/copy/regenerate/branch controls, online status awareness, attachment chips, and keyboard shortcuts (`Enter` / `Shift+Enter`).
- **Issues:**
  - Visually mirrors ChatGPT (`rounded-3xl` composer `line 249`, `rounded-3xl` purple user bubble `line 506`, circular action buttons `lines 326–419`, `shadow-lg` avatar `line 442`, `bg-gradient-to-t` fade `line 684`).
  - Default app route (`src/App.tsx:98`), stealing first-impression authority from Paper Generator / Dashboard.
  - Composer disclaimer (`line 430`) fails contrast (**`2.65:1`**) and uses generic AI copy (*"Paper Buddy can make mistakes"*).
  - Sidebar chat history rows (`Sidebar.tsx:165,170`) use `text-[13.5px]` and hide `Pin`/`Rename`/`Delete` at `opacity-0` until hover.
  - Top bar shows the **Gemini model dropdown** (`App.tsx:828-867`) on non-chat views too.
- **Note:** Keep all existing chat functionality intact; reposition it as a companion tool and restyle in Navy/White/Black.

---

## 13. Dashboard Audit (`src/pages/DashboardView.tsx`)

- **Strengths:** Clear KPI row (4 metrics, `tabular-nums`), Quick Actions strip, Recently Created Papers list with direct `Edit` / `Key` actions, and Recent Activity feed.
- **Issues:**
  - Not the default screen after login (`src/App.tsx:98` opens `chat`).
  - Uses generic `"Welcome back, ..."` greeting (`line 133`).
  - `15` purple lines + `70` live purple-tinted DOM elements (KPI icons, action icon boxes, school label, CTA, Edit/Key hover borders, activity icons).
  - Failing metadata contrast on KPI hints (`line 165`: `3.03:1` light / `4.43:1` dark) and quick-action subtitles (`line 184`: `3.50:1`).
  - Technical notice mentions `localStorage` (`line 303`).
  - `11` buttons `< 32px` tall (`Edit` / `Key` action buttons).

---

## 14. Paper Generator & Paper Configuration Audit (`src/pages/PaperGeneratorView.tsx`)

- **Strengths:** Strongest product-native workflow in Paper Buddy — logical 4-step wizard (`Basic Info` → `Book & Chapters` → `Configuration` → `Generate`), live `Qs` / `Marks` summary, template prefill support, and real Question Bank integration.
- **Issues:**
  - `21` purple lines (active step fill, marks counter, progress bar, focus borders) + `transition-all` on progress bar (`line 748`).
  - `4` unlabeled `<select>` controls on Step 1/2/3 (`board`, `className`, `subject`, `paperType`, `activeBook`).
  - Technical subtitle copy (*"no API key required"*, `line 242`).
  - Step circle badges use `rounded-full bg-black/10 text-[11px] font-bold` (`line 273`).
  - `48` half-step spacing utilities (highest in the entire codebase).

---

## 15. A4 Paper Editor & Preview Audit (`src/pages/PaperEditorView.tsx`)

Comparison against a real printed Pakistani board/school examination paper:

| Attribute | Printed School Exam Paper | Paper Buddy Live Editor / Export | Verdict |
|---|---|---|---|
| **Page proportions** | A4 portrait `210mm × 297mm` (ratio **`1.414`**) | Preview renders `794×548px` (ratio **`0.69`**) — no `min-h-[297mm]` | **FAIL** |
| **Page breaks / multi-page** | Clear numbered pages (`Page 1 of 2`), no orphaned headers | Single infinite white card on screen; DOCX lacks `cantSplit`/`keepNext` | **FAIL** |
| **Header & school logo** | Crisp black/navy header, logo left/center, double rule | Good layout & upload slot, but **exam title is purple `#6525F5`**; DOCX **drops logo** | **PARTIAL** |
| **Student info strip** | `Name`, `Roll No`, `Section`, `Date` with write-in lines | Dotted bottom rules present — clean! | **PASS** |
| **Question numbering & marks** | Crisp serif/Nastaliq, aligned `[Marks]` column | Good flex alignment in HTML (`Q1.` + `[marks]`); PDF MCQ options **lack wrapping** | **PARTIAL** |
| **Typography & ink** | Black/charcoal serif (English) / Nastaliq (Urdu) | `DM Sans` sans-serif on screen; `Helvetica` in PDF; purple section titles/borders | **FAIL** |
| **Print CSS** | `@page A4` clean margins | Proper `@media print` in `src/index.css:167-215` | **PASS** |
| **Mobile editing (`390px` / `320px`)** | Readable zoomed view or mobile card editor | `125px` wrapped toolbar + `56px` header (`181px` fixed chrome); `288×994px` squished sheet (ratio `3.45`) | **FAIL** |
| **Toolbar touch ergonomics** | ≥ `36–44px` controls | **`11/11` desktop & `9/9` mobile toolbar buttons `< 32px`** | **FAIL** |
| **Edit-mode heading semantics** | `<h1>` present | Edit mode replaces `<h1>` with `<input>` (`h1Text: ""`) | **FAIL** |

---

## 16. Book Library Audit (`src/pages/BookLibraryView.tsx`)

- **Strengths:** Clean search by book + chapter/page, class/subject/board filters, expandable chapter accordion, direct `Test` launcher per chapter, honest metadata-only disclosure.
- **Issues:** Rainbow/purple/green gradient book covers (`educationData.ts:91-230`, incl. Biology 9 `#064E3B→#10B981`), `3` unlabeled filter `<select>`s, `text-[10px]` page ranges (`line 185`) and `text-[11px]` publisher notes (`line 164`), `15` buttons `< 32px` (`Test` buttons).

---

## 17. Question Bank Audit (`src/pages/QuestionBankView.tsx`)

- **Strengths:** Multi-filter CRUD, checkbox multi-select to inject directly into an active or new paper, rich modal editor covering MCQs/short/long/fill-blank/true-false/numerical.
- **Issues:** **`67` buttons `< 32px` tall (`81` `< 44px`)** — worst touch-target density in the entire app; **`5` unlabeled `<select>`s**; `14` `text-[11px]` labels; modal (`line 412`) lacks `role="dialog"`/`aria-modal` and uses `shadow-xl`; `10` purple lines + semantic green answer highlight.

---

## 18. My Papers Audit (`src/pages/MyPapersView.tsx`)

- **Strengths:** Complete filter strip (Class, Subject, Board, Type), section/question/marks meta line, one-click Edit, Key, Check, PDF, DOCX, Print, Duplicate, Delete.
- **Issues:** **`22` buttons `< 32px` tall** (`36` `< 44px`), `4` unlabeled `<select>`s, cramped 8-button action cluster on each card, `6` purple lines, `rose-200` bordered delete icon, `setTimeout(() => window.print(), 250)` race condition risk (`line 236`).

---

## 19. Templates Audit (`src/pages/TemplatesView.tsx`)

- **Strengths:** 7 authentic Pakistani exam blueprints (Weekly Quiz 20m through Annual Examination 100m), preview table modal with exact mark math, instant `Use Template` handoff to Paper Generator.
- **Issues:** `70` live purple-tinted DOM elements (lilac icon tiles, marks text, primary buttons), modal (`line 97`) lacks `role="dialog"`/`aria-modal`, `7` physical RTL classes (`text-left`/`text-right`), `33` buttons `< 44px`.

---

## 20. Answer Key Audit (`src/pages/AnswerKeyView.tsx`)

- **Strengths:** Separate Teacher Copy sheet, marks allocation summary table, inline editable correct answers/notes/marking points, direct PDF/DOCX/Print export.
- **Issues:** **NO `dir="rtl"` handling** (Urdu papers render backwards `ltr`), **`9` purple lines** (`border-[#6525F5]`, purple heading/marks/buttons), **`4` green lines** (`#F8FCF9`, `emerald-700/800`), `text-[11px]`/`text-[10px]` labels & footer, `7` physical alignment classes, **`6/6` toolbar buttons `< 32px`**, mobile toolbar wraps to **`127px`** (`REAL-answer-key-ur-390.png`).

---

## 21. Urdu and RTL Audit (`references/rtl.md` + Byte-Level Export Verification)

| Check | Status | Exact Evidence |
|---|---|---|
| Browser Urdu font loaded (`Noto Nastaliq Urdu` / `Noto Sans Arabic`) | **FAIL** | Live `document.fonts` on `editor-ur-1440`: only `DM Sans`, `JetBrains Mono`, `Outfit`. |
| `PaperEditorView` sets `dir="rtl"` | **PASS** | `PaperEditorView.tsx:358` (`artComputedDir: "rtl"` verified live). |
| `PaperEditorView` sets `lang="ur"` | **FAIL** | Omitted on `#printable-exam-paper`. |
| `AnswerKeyView` sets `dir="rtl"` / `lang="ur"` | **FAIL** | Verified live: `artDir: null`, `artComputedDir: "ltr"` on Urdu paper (`REAL-answer-key-ur-1440.png`). |
| Logical CSS properties (`ms-`/`me-`/`ps-`/`pe-`/`text-start`) | **FAIL** | **`43` physical classes across `16` files** (`AnswerKeyView.tsx`(7), `TemplatesView.tsx`(7), `AuthView.tsx`(5), `PaperGeneratorView.tsx`(5), `SettingsView.tsx`(3)). |
| Urdu letter-spacing = `0` & taller line-height (`1.6–2.0`) | **FAIL** | Heading inherits `tracking-tight` (`-0.025em`) and tight line-height; breaks Arabic-script ligatures/dots. |
| Urdu duplicate detection in Quality Checker | **FAIL** | `QualityCheckerView.tsx:45` strips non-ASCII via `/[^a-z0-9]+/g`, making every Urdu question normalize to `""`. |
| **PDF Export (`src/utils/pdfExport.ts`)** | **CRITICAL FAIL** | Byte-level test (`/tmp/pb-audit/urdu-test.pdf`): `BaseFont: /Helvetica`, `Type0/Identity-H/ToUnicode: false`, `UTF-8 Urdu preserved: false`, raw stream emits corrupted bytes **`û¯û¨  þ«`**. |
| **DOCX Export (`src/utils/docxExport.ts`)** | **FAIL** | Zero `bidirectional` / `rightToLeft` XML flags, zero Urdu/Arabic font specification (`Noto Nastaliq Urdu` / `Jameel Noori Nastaleeq`), `4` hardcoded `AlignmentType.RIGHT` calls. |
| Western vs Urdu digits & `<bdi>` isolation | **UNADDRESSED** | Mixed Urdu text + English numbers (`1 نمبر`) without `<bdi dir="ltr">` isolation. |

---

## 22. Responsive Design Audit (7-Viewport Live Matrix)

All 7 requested viewports tested live against the running app (`1440×900`, `1366×768`, `1024×768`, `768×1024`, `390×844`, `375×812`, `320×720`):

| Screen / Viewport | `docOF` | `mainOF` | Header H | Editor Toolbar H | Sheet Size (`W×H`, ratio) | Buttons `< 32px` |
|---|---|---|---|---|---|---:|
| **Dashboard** (all 7 viewports) | `false` | `false` | `56px` | — | — | `10–11` |
| **Question Bank** (all 7 viewports) | `false` | `false` | `56px` | — | — | **`66–67`** |
| **Chat** (`768`, `390`, `375`, `320`) | `false` | `false` | `56px` | — | — | `6–7` |
| **Paper Editor `1440×900`** | `false` | `false` | `56px` | `51px` (1 row) | `794×725` (`0.91`) | **`30`** (`11/11` tb) |
| **Paper Editor `1366×768`** | `false` | `false` | `56px` | **`89px`** (2 rows) | `794×725` (`0.91`) | `29` (`11/11` tb) |
| **Paper Editor `1024×768`** | `false` | `false` | `56px` | **`89px`** (2 rows) | `678×725` (`1.07`) | `27` (`9/9` tb) |
| **Paper Editor `768×1024`** | `false` | `false` | `56px` | **`89px`** (2 rows) | `704×725` (`1.03`) | `27` (`9/9` tb) |
| **Paper Editor `390×844`** | `false` | `false` | `56px` | **`125px`** (3 rows!) | `358×910` (`2.54`) | `26` (`9/9` tb) |
| **Paper Editor `375×812`** | `false` | `false` | `56px` | **`125px`** (3 rows!) | `343×926` (`2.70`) | `26` (`9/9` tb) |
| **Paper Editor `320×720`** | `false` | `false` | `56px` | **`123px`** (3 rows!) | `288×994` (`3.45`) | `26` (`9/9` tb) |
| **Answer Key (Urdu) `390×844`** | `false` | `false` | `56px` | **`127px`** (3 rows!) | `358×656` (`1.83`) | `11` (`6/6` tb) |

**Key Mobile/Tablet Findings:** Zero horizontal overflow anywhere — great layout guardrails — but sticky stacked toolbars consume **22–25% of mobile viewport height**, A4 sheet stretches to `3.45:1` at `320px`, and touch targets are far below `44px`.

---

## 23. Accessibility Audit

- **WCAG AA Contrast:** Fails on `8` measured UI pairings (`2.07:1`–`4.43:1`; see Section 8).
- **Keyboard Focus Visibility:** **`0` `focus-visible:` utilities** across `src/`; **`39` `focus:outline-none` declarations** suppress default browser focus rings without consistent replacements.
- **Dialog Semantics:** **`0` `role="dialog"` / `aria-modal="true"`** attributes across all modals (`TemplatesView.tsx:96`, `QuestionBankView.tsx:411`, `Sidebar.tsx:417`, `App.tsx:1201`).
- **Accessible Labels:** **`21` unlabeled `<select>` elements** (`Question Bank`: 5, `My Papers`: 4, `Paper Generator`: 4, `Settings`: 4, `Book Library`: 3, `Quality Checker`: 1). Icon-only buttons generally have `aria-label` or `title` (`unlabeledBtns = 0` live).
- **Heading Hierarchy:** Edit mode in `PaperEditorView` omits `<h1>` entirely (`h1Text: ""`).
- **Touch Target Sizes:** WCAG 2.2 / mobile best practice targets `40–44px` minimum; live counts under `44px` hit `81` on Question Bank, `46` on Book Library, `36` on My Papers, `33` on Templates.
- **Motion:** `prefers-reduced-motion` is honored for `.animate-pb-bob` (`src/index.css:63-67`), but not declared for `transition-*` or `animate-pulse`.

---

## 24. Exact File References Summary

- `index.html:6-9,12,22,24` — Generic AI-companion meta tags, `#6525F5` theme-color, missing Urdu font, lavender body tint.
- `public/manifest.webmanifest` — Generic AI Assistant name/description, `#6525F5` theme-color.
- `src/index.css:4-13,37,47,51,55-67,98-142` — Purple scrollbar/links/inline-code/outline tokens, looping `pb-bob`, no Urdu font stack.
- `src/App.tsx:98,780,804,813,817,828-867,881,906,1202` — Default `chat` view, `backdrop-blur-md` header, persistent Gemini model selector, mobile `+` = New Chat, purple avatar, modal without `role="dialog"`.
- `src/components/BrandLogo.tsx:22-23,28,42-43,52-55` — Loads `logo-purple-mark.png`, purple fallback badge, `pb-bob`, `text-[1.08rem]`, purple wordmark span.
- `src/components/AuthView.tsx:43,51,89,94,98,106-107,117,120,162,283,343-344,351` — `rounded-3xl shadow-xl`, gradient overlays, generic AI copy, `"Jordan Lee"`, `"salted scrypt"`, `2.68:1` footer contrast.
- `src/components/Sidebar.tsx:165,170,206,241,257,276,293,307,340,417,442,450` — `w-[272px]`, `New Chat` louder than `Create New Paper`, hover-only row actions, mixed nav heights (`36px`/`32px`), `text-[11px]`/`[13.5px]`, `backdrop-blur-[2px]`, iOS modal lacks `role="dialog"`.
- `src/components/ChatWorkspace.tsx:232,249,326-419,430-431,442,445,462,489,506,684` — `30` purple lines, `rounded-3xl` composer/bubbles, circular buttons, `2.65:1` footnote, `animate-pulse`, `transition-all`, `bg-gradient-to-t`.
- `src/components/AIToolsView.tsx:49,81,85,88,97,110-124` — `transition-all`, lilac icon tiles, `2.07:1` arrow, `3.03:1` meta, technical copy.
- `src/components/SettingsView.tsx` — `21` purple lines, `33` half-step spacing utilities, `4` unlabeled `<select>`s.
- `src/components/HelpView.tsx:9,23,39,56` — Generic chatbot help cards mentioning API keys/models instead of exam paper creation.
- `src/pages/DashboardView.tsx:62-83,126,129,133,140,154,165,177-186,277,290,303` — `15` purple lines, `"Welcome back"`, `3.03:1`/`3.50:1`/`4.43:1` contrast fails, `transition-all`, `localStorage` jargon.
- `src/pages/PaperGeneratorView.tsx:238,242,248,265-274,326-601,748` — `21` purple lines, `48` half-step spacing tokens, `4` unlabeled `<select>`s, `"no API key"` copy, `transition-all`.
- `src/pages/PaperEditorView.tsx:208-341,346-359,377,398-425,504,533,540,706` — `125px` mobile toolbar, `0.69` A4 ratio, `text-[9px]`/`[10px]`, missing `<h1>` in edit mode, purple/lavender paper styles, `lang="ur"` missing.
- `src/pages/AnswerKeyView.tsx:88-153,160-171,179-200,233-253,260,280,306` — No `dir="rtl"`, `127px` mobile toolbar, `9` purple + `4` green lines, `7` physical alignment classes, `text-[10px]`/`[11px]`.
- `src/pages/QualityCheckerView.tsx:45,167,193,198,243,272` — Urdu duplicate regex bug, purple score bar, unlabeled `<select>`.
- `src/pages/BookLibraryView.tsx:63,96-116,148,164,185,192` — Gradient covers (incl. green Biology 9), `3` unlabeled `<select>`s, `text-[10px]`/`[11px]`.
- `src/pages/QuestionBankView.tsx:171,183,192,214-250,411` — `67` btns `< 32px`, `5` unlabeled `<select>`s, `14` `text-[11px]`, modal lacks `role="dialog"`.
- `src/pages/MyPapersView.tsx:85,114-153,192-259` — `22` btns `< 32px`, `4` unlabeled `<select>`s, `window.print()` timeout race.
- `src/pages/TemplatesView.tsx:27,43,46,84,96-97,120-140` — `70` live purple DOM elements, modal lacks `role="dialog"`, `7` physical alignment classes.
- `src/utils/pdfExport.ts:39-143,53,97,199,212,220,242,249` — Broken Urdu PDF (`Helvetica` only), purple/green/lavender hardcoded, unwrapped MCQ options.
- `src/utils/docxExport.ts:96,145,161,295,301,316,320,331,342-343` — Missing RTL/bidi + Urdu font, drops logo, missing `cantSplit`/`keepNext`, purple/green/lavender hardcoded.
- `src/data/educationData.ts:91,175` — Purple & green gradient covers.

---

## 25. Screenshot Evidence

**33 real PNG screenshots** captured against the live running app under `/tmp/pb-audit/v2/` (zero files written inside `/app/applet`; temporary audit account deleted via `DELETE /api/auth/account` → HTTP `200`). *(Honesty disclosure: Screenshots were captured with headless Chromium over CDP and analyzed via computed-style/bounding-box/contrast DOM telemetry and source inspection, not inline visual pixel viewing inside `view_file`, because `/tmp` sits outside the workspace root and audit-only rules keep artifacts outside the project tree.)*

- **Auth:** `auth-1440.png` (281KB), `auth-390.png` (36KB), `auth-320.png` (35KB)
- **Chat & Profile:** `chat-1440-light.png` (103KB), `profile-menu-1440.png` (111KB)
- **Core Teacher Screens (`1440×900`):** `dashboard-1440.png` (121KB), `dashboard-1440-dark.png` (126KB), `tools-1440.png` (125KB), `tools-1440-dark.png` (132KB), `generator-1440.png` (94KB), `my-papers-1440.png` (98KB), `library-1440.png` (107KB), `question-bank-1440.png` (128KB), `templates-1440.png` (125KB), `quality-1440.png` (117KB), `settings-1440.png` (106KB)
- **Paper Editor & Answer Key (English + Urdu + Responsive):** `REAL-editor-en-1440x900.png` (113KB), `REAL-editor-en-preview-1440.png` (97KB), `REAL-editor-en-768x1024.png` (92KB), `REAL-editor-en-390x844.png` (54KB), `REAL-editor-en-320x720.png` (40KB), `REAL-answer-key-en-1440.png` (97KB), `REAL-editor-ur-1440.png` (110KB), `REAL-answer-key-ur-1440.png` (98KB), `REAL-answer-key-ur-390.png` (56KB)
- **Export Verification Artifact:** `/tmp/pb-audit/urdu-test.pdf` (3,226 bytes — confirms `Helvetica`-only corrupted Urdu stream)
- **Raw Telemetry JSON:** `/tmp/pb-audit/v2/full-report.json`

*(Note: `HelpView`, `FileAnalysisView`, `ImageStudio`, and `SharedView` were audited via source code inspection; they were not opened as separate screenshots in the automated run.)*

---

## 26. Five-Line Unslop Design Direction (Approved Navy / White / Black Brand)

1. **Product:** Paper Buddy — an examination-paper workbench where Pakistani school teachers draft, verify, typeset, and print board-ready A4 papers and answer keys in English and Urdu.
2. **Character:** Exact, quiet, academic — closer to a well-typeset textbook press and exam controller's desk than a flashy AI chatbot.
3. **World:** Crisp white A4 paper (`#FFFFFF`) on a soft cool-grey desk (`#F8F8FA`), Deep Navy (`#080925`) ink, Black (`#000000`) primary authority, Charcoal (`#282828`) body text, and subtle hairline grey rules — **zero purple, zero violet, zero green.**
4. **Moments:** The **A4 examination sheet itself** (true `210×297mm` proportions, school crest, Nastaliq/serif typesetting, dotted student write-in lines, crisp tabular marks column) and the **4-step Paper Generator** earn all visual focus.
5. **Signature:** Authentic exam-sheet typography & ruling — thin double header rules, monospaced bracketed `[marks]` right-aligned on every question, and calm black-on-paper precision carried from screen to PDF and DOCX.

---

## 27. Prioritized Improvement Roadmap (Mapped to Unslop's 9 Passes)

**Phase 0 — Critical Functional & Urdu Correctness (Highest User Impact)**
1. Fix **Urdu PDF export** (`pdfExport.ts`) with real embedded Urdu Unicode font + RTL shaping, and fix MCQ option wrapping.
2. Fix **Urdu DOCX export** (`docxExport.ts`) with `bidirectional`/`rightToLeft`, Urdu font, logo embedding, and `cantSplit`/`keepNext`.
3. Add **`dir="rtl"` + `lang="ur"`** to `AnswerKeyView.tsx`, load **`Noto Nastaliq Urdu` / `Noto Sans Arabic`** in `index.html`, convert `43` physical direction classes to logical CSS, and fix Urdu duplicate detection in `QualityCheckerView.tsx:45`.

**Passes 1–9 (Exact Unslop Order)**
1. **Spacing:** Replace `263` half-step tokens with the `4px` scale; standardize sidebar (`256px`), uniform `36px` nav rows, and `40–44px` mobile touch targets across Question Bank (`67` small btns), My Papers (`22`), and Editor toolbar (`11/11`).
2. **Color:** Eliminate **every** purple/violet (`230` lines + `pdfExport`/`docxExport`), lavender surface (`90` lines), and green accent (`16` lines + Biology cover gradient); adopt `#080925` / `#000000` / `#282828` / `#FFFFFF` / `#F8F8FA` / neutral grey; fix all `8` contrast failures to ≥ `4.5:1`; switch `BrandLogo` to monochrome mark.
3. **Icons:** Uniform `16px`/`18px` stroke `1.5`, remove repetitive tinted icon tiles, replace `h-4.5` (`App.tsx:813`), and make sidebar row actions visible/reachable on touch devices.
4. **Copy:** Rebrand `index.html`, `manifest.webmanifest`, `AuthView`, `HelpView`, `DashboardView`, `AIToolsView`, and `PaperGeneratorView` around Pakistani exam-paper creation; remove `"smart AI companion"`, `"Welcome back"`, `"Jordan Lee"`, and technical jargon (`scrypt`, `localStorage`, `API key`).
5. **Type:** Lower `42` `font-bold` headings to `500`/`600`, remove blanket `tracking-tight`, enforce `12px` floor (eliminating `text-[9px]`/`[10px]`/`[11px]`), drop `text-[13.5px]`/`[15px]`, introduce print-appropriate English serif + `Noto Nastaliq Urdu` on the A4 sheet.
6. **Layout:** Switch default landing view to **Dashboard** (`App.tsx:98`), promote **Create New Paper** above **New Chat**, scope the Gemini model selector strictly to `chat`, enforce true A4 `min-h-[297mm]` proportions + page-break guides, and collapse the `125px` mobile Editor/Answer Key toolbar into a compact menu.
7. **Details:** Unify radii (`6px` tags, `8px` controls, `12px` cards/modals, `4px` A4 sheet), drop `rounded-3xl`, `backdrop-blur`, and `shadow-xl`; add global `:focus-visible` rings, `role="dialog"` + `aria-modal`, `21` `<select>` labels, and restore `<h1>` in Editor edit mode.
8. **Visuals:** Replace the purple `auth-panel.png` / gradient overlays and Biology green gradient with calm monochrome/navy textbook & exam-sheet presentation matching the approved identity.
9. **Motion:** Replace all `9` `transition-all` declarations with explicit property transitions; calm `animate-pulse` and reserve `animate-pb-bob` solely for active AI streaming.

---

## Stop Condition

**AUDIT ONLY — Zero application source files, styles, configs, logo, or assets were modified.** Only this requested audit report (`PAPER-BUDDY-UI-AUDIT.md`) was written in the project root.  
I am stopping here and waiting for your explicit approval before implementing any fix or redesign pass.
