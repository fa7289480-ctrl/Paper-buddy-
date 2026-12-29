import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export interface PdfPaperQuestion {
  type: string;
  text: string;
  options?: string[];
  correctAnswer?: string;
  answerNotes?: string;
  markingPoints?: string[];
  marks: number;
}

export interface PdfPaperSection {
  title: string;
  instructions?: string;
  type: string;
  questions: PdfPaperQuestion[];
}

export interface PdfPaperPayload {
  title: string;
  schoolName: string;
  schoolTagline?: string;
  schoolLogoDataUrl?: string;
  examTitle: string;
  className: string;
  subject: string;
  board: string;
  medium: 'English' | 'Urdu';
  duration: string;
  date: string;
  includeStudentInfo?: boolean;
  sourceLabel?: string;
  sections: PdfPaperSection[];
  mode: 'paper' | 'answer_key' | 'both';
}

const URDU_REGEX = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/;

function escapeHtml(raw: string): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isSafeLogoDataUrl(url?: string): boolean {
  if (!url) return false;
  return /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(url) && url.length < 3_000_000;
}

function containsUrdu(str?: string): boolean {
  return Boolean(str && URDU_REGEX.test(str));
}

let cachedChromePath: string | null | undefined;

export function findHeadlessChromium(): string | null {
  if (cachedChromePath !== undefined) return cachedChromePath;
  const candidates = [
    process.env['CHROMIUM_PATH'] || '',
    '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
  ].filter(Boolean);

  for (const c of candidates) {
    if (fs.existsSync(c)) {
      cachedChromePath = c;
      return c;
    }
  }
  cachedChromePath = null;
  return null;
}

let cachedFontCss: string | null = null;

function getEmbeddedFontCss(): string {
  if (cachedFontCss !== null) return cachedFontCss;
  const fontsDir = path.resolve(process.cwd(), 'public', 'fonts');
  const entries = [
    { file: 'NotoNastaliqUrdu-Regular.ttf', family: 'Noto Nastaliq Urdu', weight: 400 },
    { file: 'NotoNastaliqUrdu-Bold.ttf', family: 'Noto Nastaliq Urdu', weight: 700 },
    { file: 'NotoSansArabic-Regular.ttf', family: 'Noto Sans Arabic', weight: 400 },
    { file: 'NotoSansArabic-Bold.ttf', family: 'Noto Sans Arabic', weight: 700 },
  ];
  const rules: string[] = [];
  for (const entry of entries) {
    const full = path.resolve(fontsDir, entry.file);
    if (full.startsWith(fontsDir + path.sep) && fs.existsSync(full)) {
      const b64 = fs.readFileSync(full).toString('base64');
      rules.push(
        `@font-face { font-family: '${entry.family}'; src: url('data:font/ttf;base64,${b64}') format('truetype'); font-weight: ${entry.weight}; font-style: normal; font-display: block; }`,
      );
    }
  }
  cachedFontCss = rules.join('\n');
  return cachedFontCss;
}

function calcTotalMarks(sections: PdfPaperSection[]): number {
  return sections.reduce(
    (sum, s) => sum + s.questions.reduce((acc, q) => acc + (Number(q.marks) || 0), 0),
    0,
  );
}

function buildPaperBodyHtml(paper: PdfPaperPayload, isRtl: boolean): string {
  const totalMarks = calcTotalMarks(paper.sections);
  const logoHtml = isSafeLogoDataUrl(paper.schoolLogoDataUrl)
    ? `<img src="${paper.schoolLogoDataUrl}" alt="Logo" class="school-logo" />`
    : `<div class="logo-spacer"></div>`;

  const labels = isRtl
    ? {
        class: 'جماعت',
        subject: 'مضمون',
        board: 'بورڈ',
        time: 'وقت',
        date: 'تاریخ',
        totalMarks: 'کل نمبر',
        studentName: 'نام طالب علم',
        rollNo: 'رول نمبر',
        section: 'سیکشن',
        marks: 'نمبر',
        qPrefix: 'سوال',
      }
    : {
        class: 'Class',
        subject: 'Subject',
        board: 'Board',
        time: 'Time Allowed',
        date: 'Date',
        totalMarks: 'Total Marks',
        studentName: 'Student Name',
        rollNo: 'Roll No',
        section: 'Section',
        marks: 'Marks',
        qPrefix: 'Q',
      };

  const letters = isRtl ? ['(الف)', '(ب)', '(ج)', '(د)'] : ['(a)', '(b)', '(c)', '(d)'];

  const sectionsHtml = paper.sections
    .map((sec) => {
      const secMarks = sec.questions.reduce((acc, q) => acc + (Number(q.marks) || 0), 0);
      const qsHtml = sec.questions
        .map((q, idx) => {
          const qDir = containsUrdu(q.text) ? 'rtl' : isRtl ? 'rtl' : 'ltr';
          const qFont = containsUrdu(q.text) ? 'urdu-text' : 'latin-text';
          const optsHtml =
            q.options && q.options.length > 0
              ? `<div class="options-grid">
                  ${q.options
                    .map((opt, oi) => {
                      const optUrdu = containsUrdu(opt);
                      return `<div class="opt ${optUrdu ? 'urdu-text' : 'latin-text'}" dir="${optUrdu ? 'rtl' : isRtl ? 'rtl' : 'ltr'}">
                        <span class="opt-label">${escapeHtml(letters[oi] || `(${oi + 1})`)}</span>
                        <bdi>${escapeHtml(opt)}</bdi>
                      </div>`;
                    })
                    .join('')}
                </div>`
              : '';
          return `<div class="question-block" dir="${qDir}">
            <div class="q-row">
              <span class="q-num">${isRtl ? `${escapeHtml(labels.qPrefix)} ${idx + 1}:` : `Q${idx + 1}.`}</span>
              <div class="q-body ${qFont}"><bdi>${escapeHtml(q.text)}</bdi>${optsHtml}</div>
              <span class="q-marks" dir="ltr">[${escapeHtml(String(q.marks))}]</span>
            </div>
          </div>`;
        })
        .join('');

      return `<section class="exam-section">
        <div class="section-bar">
          <span class="section-title ${containsUrdu(sec.title) ? 'urdu-text' : ''}">${escapeHtml(sec.title)}</span>
          <span class="section-marks" dir="ltr">(${secMarks} ${isRtl ? 'نمبر' : 'Marks'})</span>
        </div>
        ${sec.instructions ? `<p class="section-instr ${containsUrdu(sec.instructions) ? 'urdu-text' : ''}">${escapeHtml(sec.instructions)}</p>` : ''}
        ${qsHtml}
      </section>`;
    })
    .join('');

  return `<div class="sheet ${isRtl ? 'rtl-sheet' : 'ltr-sheet'}" dir="${isRtl ? 'rtl' : 'ltr'}" lang="${isRtl ? 'ur' : 'en'}">
    <header class="paper-header">
      <div class="header-row">
        ${logoHtml}
        <div class="header-center">
          <h1 class="${containsUrdu(paper.schoolName) ? 'urdu-heading' : ''}">${escapeHtml(paper.schoolName || 'School Name')}</h1>
          ${paper.schoolTagline ? `<p class="tagline ${containsUrdu(paper.schoolTagline) ? 'urdu-text' : ''}">${escapeHtml(paper.schoolTagline)}</p>` : ''}
          <p class="exam-title ${containsUrdu(paper.examTitle) ? 'urdu-heading-sm' : ''}">${escapeHtml(paper.examTitle || 'Examination Paper')}</p>
        </div>
        <div class="logo-spacer"></div>
      </div>
    </header>

    <div class="meta-grid">
      <div><strong>${labels.class}:</strong> <bdi>${escapeHtml(paper.className)}</bdi></div>
      <div><strong>${labels.subject}:</strong> <bdi>${escapeHtml(paper.subject)}</bdi></div>
      <div><strong>${labels.board}:</strong> <bdi>${escapeHtml(paper.board)}</bdi></div>
      <div><strong>${labels.time}:</strong> <bdi>${escapeHtml(paper.duration)}</bdi></div>
      <div><strong>${labels.date}:</strong> <bdi dir="ltr">${escapeHtml(paper.date)}</bdi></div>
      <div class="total-marks"><strong>${labels.totalMarks}:</strong> <span dir="ltr">${totalMarks}</span></div>
    </div>

    ${
      paper.includeStudentInfo !== false
        ? `<div class="student-row">
            <div class="write-line"><strong>${labels.studentName}:</strong></div>
            <div class="write-line"><strong>${labels.rollNo}:</strong></div>
            <div class="write-line"><strong>${labels.section}:</strong></div>
          </div>`
        : ''
    }

    <div class="sections-wrap">${sectionsHtml}</div>
    ${paper.sourceLabel ? `<p class="source-note">${escapeHtml(paper.sourceLabel)}</p>` : ''}
  </div>`;
}

function buildAnswerKeyBodyHtml(paper: PdfPaperPayload, isRtl: boolean): string {
  const totalMarks = calcTotalMarks(paper.sections);
  const heading = isRtl ? 'جوابی کلید اور مارکنگ اسکیم (نسخہ برائے استاد)' : 'ANSWER KEY & MARKING SCHEME (TEACHER COPY)';

  const sectionsHtml = paper.sections
    .map((sec) => {
      const secMarks = sec.questions.reduce((acc, q) => acc + (Number(q.marks) || 0), 0);
      const itemsHtml = sec.questions
        .map((q, idx) => {
          const qUrdu = containsUrdu(q.text);
          const ansUrdu = containsUrdu(q.correctAnswer);
          const noteUrdu = containsUrdu(q.answerNotes);
          const pts = (q.markingPoints || [])
            .map((pt) => `<li class="${containsUrdu(pt) ? 'urdu-text' : ''}">${escapeHtml(pt)}</li>`)
            .join('');
          return `<div class="key-item" dir="${qUrdu || isRtl ? 'rtl' : 'ltr'}">
            <div class="q-row">
              <span class="q-num">${isRtl ? `سوال ${idx + 1}:` : `Q${idx + 1}.`}</span>
              <div class="q-body ${qUrdu ? 'urdu-text' : ''}">${escapeHtml(q.text)}</div>
              <span class="q-marks" dir="ltr">[${escapeHtml(String(q.marks))}m]</span>
            </div>
            ${q.correctAnswer ? `<p class="key-ans ${ansUrdu ? 'urdu-text' : ''}"><strong>${isRtl ? 'درست جواب:' : 'Answer:'}</strong> ${escapeHtml(q.correctAnswer)}</p>` : ''}
            ${q.answerNotes ? `<p class="key-note ${noteUrdu ? 'urdu-text' : ''}"><strong>${isRtl ? 'وضاحت / حل:' : 'Notes / Solution:'}</strong> ${escapeHtml(q.answerNotes)}</p>` : ''}
            ${pts ? `<ul class="key-points">${pts}</ul>` : ''}
            ${!q.correctAnswer && !q.answerNotes && !pts ? `<p class="key-empty">${isRtl ? 'کوئی جوابی نوٹ شامل نہیں ہے۔' : 'No answer note added yet.'}</p>` : ''}
          </div>`;
        })
        .join('');

      return `<section class="exam-section">
        <div class="section-bar">
          <span class="section-title ${containsUrdu(sec.title) ? 'urdu-text' : ''}">${escapeHtml(sec.title)}</span>
          <span class="section-marks" dir="ltr">(${secMarks} ${isRtl ? 'نمبر' : 'Marks'})</span>
        </div>
        ${itemsHtml}
      </section>`;
    })
    .join('');

  return `<div class="sheet ${paper.mode === 'both' ? 'page-break-before' : ''} ${isRtl ? 'rtl-sheet' : 'ltr-sheet'}" dir="${isRtl ? 'rtl' : 'ltr'}" lang="${isRtl ? 'ur' : 'en'}">
    <header class="paper-header">
      <div class="header-center" style="width:100%">
        <h1 class="${containsUrdu(paper.schoolName) ? 'urdu-heading' : ''}">${escapeHtml(paper.schoolName || 'School Name')}</h1>
        <p class="exam-title ${isRtl ? 'urdu-heading-sm' : ''}">${escapeHtml(heading)}</p>
        <p class="tagline">${escapeHtml(paper.examTitle)} · ${escapeHtml(paper.className)} ${escapeHtml(paper.subject)} · ${escapeHtml(paper.board)} · ${isRtl ? `کل نمبر: ${totalMarks}` : `Total Marks: ${totalMarks}`}</p>
      </div>
    </header>
    <div class="sections-wrap">${sectionsHtml}</div>
  </div>`;
}

export function buildPrintableHtml(paper: PdfPaperPayload): string {
  const isRtl =
    paper.medium === 'Urdu' ||
    containsUrdu(paper.examTitle) ||
    paper.sections.some((s) => containsUrdu(s.title) || s.questions.some((q) => containsUrdu(q.text)));

  const fontCss = getEmbeddedFontCss();
  const body =
    paper.mode === 'answer_key'
      ? buildAnswerKeyBodyHtml(paper, isRtl)
      : paper.mode === 'both'
        ? buildPaperBodyHtml(paper, isRtl) + buildAnswerKeyBodyHtml(paper, isRtl)
        : buildPaperBodyHtml(paper, isRtl);

  return `<!doctype html>
<html lang="${isRtl ? 'ur' : 'en'}" dir="${isRtl ? 'rtl' : 'ltr'}">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(paper.title || 'Paper Buddy Exam')}</title>
<style>
${fontCss}
@page {
  size: A4 portrait;
  margin: 13mm 14mm 16mm 14mm;
}
* { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  background: #ffffff;
  color: #000000;
  font-family: 'Noto Sans Arabic', system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif;
  font-size: 10pt;
  line-height: 1.5;
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}
.rtl-sheet {
  font-family: 'Noto Nastaliq Urdu', 'Noto Sans Arabic', serif;
  line-height: 2.05;
}
.urdu-text, .urdu-heading, .urdu-heading-sm {
  font-family: 'Noto Nastaliq Urdu', 'Noto Sans Arabic', serif;
  letter-spacing: 0 !important;
  line-height: 2.05;
}
.latin-text {
  font-family: Georgia, 'Times New Roman', 'Noto Sans Arabic', serif;
  line-height: 1.5;
}
.page-break-before {
  page-break-before: always;
  break-before: page;
}
.paper-header {
  border-bottom: 2px solid #000000;
  padding-bottom: 3mm;
  margin-bottom: 3.5mm;
  position: relative;
}
.paper-header::after {
  content: '';
  display: block;
  border-bottom: 0.75pt solid #000000;
  margin-top: 1.2mm;
}
.header-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.school-logo {
  width: 17mm;
  height: 17mm;
  object-fit: contain;
  flex-shrink: 0;
}
.logo-spacer {
  width: 17mm;
  flex-shrink: 0;
}
.header-center {
  flex: 1;
  text-align: center;
}
h1 {
  margin: 0;
  font-size: 15.5pt;
  font-weight: 700;
  color: #000000;
}
.urdu-heading {
  font-size: 16pt;
  line-height: 1.9;
}
.urdu-heading-sm {
  font-size: 12pt;
  line-height: 1.9;
}
.tagline {
  margin: 1mm 0 0;
  font-size: 8.8pt;
  color: #000000;
}
.exam-title {
  margin: 1.5mm 0 0;
  font-size: 11.2pt;
  font-weight: 700;
  color: #000000;
}
.meta-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 1.8mm 4mm;
  font-size: 8.8pt;
  color: #000000;
  padding-bottom: 2.5mm;
  border-bottom: 0.75pt solid #000000;
  margin-bottom: 2.5mm;
}
.total-marks {
  color: #000000;
  font-weight: 700;
}
.student-row {
  display: grid;
  grid-template-columns: 1.5fr 1fr 0.7fr;
  gap: 4mm;
  font-size: 8.8pt;
  margin-bottom: 4mm;
  padding-bottom: 2mm;
}
.write-line {
  border-bottom: 0.75pt dotted #000000;
  padding-bottom: 1.2mm;
}
.exam-section {
  margin-top: 4mm;
}
.section-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  background: #FFFFFF;
  border-top: 0.75pt solid #000000;
  border-bottom: 0.75pt solid #000000;
  padding: 1.4mm 3mm;
  margin-bottom: 1.8mm;
  break-after: avoid;
  page-break-after: avoid;
}
.section-title {
  font-weight: 700;
  font-size: 9.8pt;
  color: #000000;
}
.section-marks {
  font-family: ui-monospace, Menlo, monospace;
  font-size: 8.6pt;
  font-weight: 700;
  color: #000000;
  white-space: nowrap;
}
.section-instr {
  margin: 0 0 2mm;
  font-size: 8.4pt;
  font-style: italic;
  color: #000000;
}
.rtl-sheet .section-instr {
  font-style: normal;
}
.question-block, .key-item {
  break-inside: avoid;
  page-break-inside: avoid;
  padding: 1.5mm 0;
  border-bottom: 0.4pt solid #000000;
}
.q-row {
  display: flex;
  align-items: flex-start;
  gap: 2.5mm;
}
.q-num {
  font-weight: 700;
  color: #000000;
  white-space: nowrap;
  flex-shrink: 0;
}
.q-body {
  flex: 1;
  min-width: 0;
  color: #000000;
}
.q-marks {
  font-family: ui-monospace, Menlo, monospace;
  font-size: 8.6pt;
  font-weight: 700;
  color: #000000;
  white-space: nowrap;
  flex-shrink: 0;
}
.options-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 1mm 6mm;
  margin-top: 1.2mm;
  font-size: 9pt;
  color: #000000;
}
.opt {
  display: flex;
  align-items: baseline;
  gap: 1.5mm;
}
.opt-label {
  font-weight: 600;
  white-space: nowrap;
}
.key-ans {
  margin: 1mm 0 0;
  font-size: 9pt;
  color: #000000;
}
.key-note {
  margin: 0.8mm 0 0;
  font-size: 8.6pt;
  color: #000000;
}
.key-points {
  margin: 1mm 0 0;
  padding-inline-start: 5mm;
  font-size: 8.4pt;
  color: #000000;
}
.key-empty {
  margin: 0.8mm 0 0;
  font-size: 8.2pt;
  color: #000000;
}
.source-note {
  margin-top: 5mm;
  font-size: 7.8pt;
  color: #000000;
  text-align: center;
}
</style>
</head>
<body>${body}</body>
</html>`;
}

async function waitForDevToolsPort(proc: ChildProcess, timeoutMs = 10_000): Promise<number> {
  return new Promise((resolve, reject) => {
    let stderr = '';
    const timer = setTimeout(() => {
      reject(new Error(`PDF renderer timed out starting Chromium. ${stderr.slice(-200)}`));
    }, timeoutMs);

    const onData = (chunk: Buffer) => {
      stderr += chunk.toString('utf-8');
      const m = stderr.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//);
      if (m) {
        clearTimeout(timer);
        proc.stderr?.off('data', onData);
        resolve(Number(m[1]));
      }
    };
    proc.stderr?.on('data', onData);
    proc.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`PDF renderer exited prematurely (code ${code}).`));
    });
  });
}

async function cdpCall(ws: WebSocket, id: number, method: string, params: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`CDP timeout: ${method}`)), 25_000);
    const onMessage = (ev: MessageEvent) => {
      try {
        const msg = JSON.parse(String(ev.data)) as { id?: number; result?: Record<string, unknown>; error?: { message?: string } };
        if (msg.id === id) {
          clearTimeout(timer);
          ws.removeEventListener('message', onMessage);
          if (msg.error) reject(new Error(msg.error.message || method));
          else resolve(msg.result ?? {});
        }
      } catch {
        // ignore parse errors
      }
    };
    ws.addEventListener('message', onMessage);
    ws.send(JSON.stringify({ id, method, params }));
  });
}

export async function renderPaperPdfBuffer(paper: PdfPaperPayload): Promise<Buffer> {
  const chromeBin = findHeadlessChromium();
  if (!chromeBin) {
    throw new Error('Server PDF renderer (Chromium) is not available in this environment.');
  }
  const html = buildPrintableHtml(paper);
  const proc = spawn(
    chromeBin,
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-gpu',
      '--no-first-run',
      '--remote-debugging-port=0',
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  );

  let ws: WebSocket | null = null;
  try {
    const port = await waitForDevToolsPort(proc);
    const targetsRes = await fetch(`http://127.0.0.1:${port}/json/list`);
    const targets = (await targetsRes.json()) as Array<{ type: string; webSocketDebuggerUrl?: string }>;
    const pageTarget = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl) || targets[0];
    if (!pageTarget?.webSocketDebuggerUrl) {
      throw new Error('Could not attach to PDF rendering page.');
    }

    ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
    await new Promise<void>((resolve, reject) => {
      ws!.addEventListener('open', () => resolve(), { once: true });
      ws!.addEventListener('error', () => reject(new Error('CDP WebSocket failed to connect.')), { once: true });
    });

    let seq = 1;
    await cdpCall(ws, seq++, 'Page.enable');
    const frameTree = await cdpCall(ws, seq++, 'Page.getFrameTree');
    const frameId = ((frameTree['frameTree'] as { frame?: { id?: string } } | undefined)?.frame?.id) || '';
    if (!frameId) throw new Error('Could not resolve page frame for PDF export.');

    await cdpCall(ws, seq++, 'Page.setDocumentContent', { frameId, html });
    // Ensure embedded webfont faces finish loading and shaping
    await cdpCall(ws, seq++, 'Runtime.evaluate', {
      expression: 'document.fonts.ready.then(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))',
      awaitPromise: true,
    });

    const footerLabel =
      paper.mode === 'answer_key'
        ? 'PAPER BUDDY · Teacher Answer Key & Marking Scheme'
        : 'PAPER BUDDY';

    const pdfRes = await cdpCall(ws, seq++, 'Page.printToPDF', {
      printBackground: true,
      preferCSSPageSize: true,
      displayHeaderFooter: true,
      headerTemplate: '<div></div>',
      footerTemplate: `<div style="width:100%;font-size:7.5px;color:#000000;padding:0 14mm;display:flex;justify-content:space-between;font-family:Arial,sans-serif;">
        <span>${escapeHtml(footerLabel)}</span>
        <span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span>
      </div>`,
      marginTop: 0.51,
      marginBottom: 0.63,
      marginLeft: 0.55,
      marginRight: 0.55,
    });

    const base64Pdf = String(pdfRes['data'] || '');
    if (!base64Pdf) {
      throw new Error('PDF renderer returned empty output.');
    }
    return Buffer.from(base64Pdf, 'base64');
  } finally {
    try {
      ws?.close();
    } catch {
      // ignore
    }
    proc.kill('SIGKILL');
  }
}
