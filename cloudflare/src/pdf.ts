import { PDFDocument, StandardFonts, rgb, type PDFPage, type PDFFont } from 'pdf-lib';
import hbjs from 'harfbuzzjs/hbjs.js';
import hbWasm from 'harfbuzzjs/hb.wasm';
import bidiFactory from 'bidi-js';

const bidi = bidiFactory();

// harfbuzzjs 0.3.x: precompiled WASM, no runtime code generation (Workers-safe).
let hbApi: any;
function getHb(): any {
  if (!hbApi) {
    const instance = new WebAssembly.Instance(hbWasm, {});
    (instance.exports._initialize as (() => void) | undefined)?.();
    hbApi = hbjs(instance);
  }
  return hbApi;
}

export interface WorkerPdfQuestion {
  type: string;
  text: string;
  options?: string[];
  correctAnswer?: string;
  answerNotes?: string;
  markingPoints?: string[];
  marks: number;
}

export interface WorkerPdfSection {
  title: string;
  instructions?: string;
  type: string;
  questions: WorkerPdfQuestion[];
}

export interface WorkerPdfPayload {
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
  mode: 'paper' | 'answer_key' | 'both';
  sections: WorkerPdfSection[];
}

export interface UrduFontAssets {
  regular: Uint8Array;
  bold?: Uint8Array;
}

const A4_W = 595.28;
const A4_H = 841.89;
const MARGIN_X = 40;
const MARGIN_TOP = 38;
const MARGIN_BOTTOM = 44;
const CONTENT_W = A4_W - MARGIN_X * 2;

const ARABIC_URDU_RE = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;

export function containsUrdu(text: string): boolean {
  return ARABIC_URDU_RE.test(text);
}

function decodeSafeLogoDataUrl(dataUrl?: string): { kind: 'png' | 'jpg'; bytes: Uint8Array } | null {
  if (!dataUrl || dataUrl.length > 3_200_000) return null;
  const match = dataUrl.match(/^data:image\/(png|jpeg|jpg);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) return null;
  try {
    const bin = atob(match[2].replace(/\s+/g, ''));
    if (bin.length === 0 || bin.length > 2_200_000) return null;
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return { kind: match[1] === 'png' ? 'png' : 'jpg', bytes };
  } catch {
    return null;
  }
}

interface HbFontHandle {
  blob: any;
  face: any;
  font: any;
  upem: number;
  pathCache: Map<number, string>;
}

const fontHandleCache = new WeakMap<Uint8Array, HbFontHandle>();

function getHbHandle(bytes: Uint8Array): HbFontHandle {
  const existing = fontHandleCache.get(bytes);
  if (existing) return existing;
  const hb = getHb();
  const blob = hb.createBlob(bytes);
  const face = hb.createFace(blob, 0);
  const font = hb.createFont(face);
  const upem = face.upem || 1000;
  font.setScale(upem, upem);
  const handle: HbFontHandle = { blob, face, font, upem, pathCache: new Map() };
  fontHandleCache.set(bytes, handle);
  return handle;
}

function getGlyphSvgPath(handle: HbFontHandle, gid: number): string {
  const cached = handle.pathCache.get(gid);
  if (cached !== undefined) return cached;
  const p = handle.font.glyphToPath(gid) || '';
  handle.pathCache.set(gid, p);
  return p;
}

function shapeUrduRun(handle: HbFontHandle, text: string): {
  glyphs: Array<{ g: number; ax: number; ay: number; dx: number; dy: number }>;
  totalAdvance: number;
} {
  const hb = getHb();
  const buf = hb.createBuffer();
  buf.addText(text);
  buf.setDirection('rtl');
  buf.setScript('Arab');
  buf.setLanguage('ur');
  hb.shape(handle.font, buf);
  let totalAdvance = 0;
  const glyphs = (buf.json() as Array<{ g: number; ax: number; ay: number; dx: number; dy: number }>).map(
    ({ g, ax, ay, dx, dy }) => {
      totalAdvance += ax;
      return { g, ax, ay, dx, dy };
    },
  );
  buf.destroy();
  return { glyphs, totalAdvance };
}

/**
 * Splits text into directional runs (RTL Urdu/Arabic vs LTR Latin/digits/math)
 * using the Unicode Bidirectional Algorithm (bidi-js) so mixed text renders in exact visual order.
 */
function splitVisualRuns(text: string, baseRtl: boolean): Array<{ text: string; rtl: boolean }> {
  if (!text) return [];
  if (!containsUrdu(text)) {
    return [{ text, rtl: false }];
  }
  const dir: 'rtl' | 'ltr' = baseRtl ? 'rtl' : 'ltr';
  const levels = bidi.getEmbeddingLevels(text, dir);
  const reorderedIndices = bidi.getReorderedIndices(text, levels);
  const runs: Array<{ text: string; rtl: boolean }> = [];

  for (let pos = 0; pos < reorderedIndices.length; pos++) {
    const srcIdx = reorderedIndices[pos];
    const ch = text[srcIdx];
    const rtl = (levels.levels[srcIdx] & 1) === 1;
    const last = runs[runs.length - 1];
    if (last && last.rtl === rtl) {
      last.text += ch;
    } else {
      runs.push({ text: ch, rtl });
    }
  }

  // Keep ASCII/Latin underscores and colons outside Urdu HarfBuzz runs to prevent missing-glyph tofu boxes
  const cleanRuns: Array<{ text: string; rtl: boolean }> = [];
  for (const r of runs) {
    if (!r.rtl) {
      cleanRuns.push(r);
      continue;
    }
    const logical = [...r.text].reverse().join('');
    // Split on pure ASCII underscore runs if any sneaked into an RTL run
    const parts = logical.split(/(_+)/);
    for (const part of parts) {
      if (!part) continue;
      if (/^_+$/.test(part)) cleanRuns.push({ text: part, rtl: false });
      else cleanRuns.push({ text: part, rtl: true });
    }
  }
  return cleanRuns;
}

function measureMixedWidth(
  text: string,
  size: number,
  latinFont: PDFFont,
  urduHandle: HbFontHandle | null,
  baseRtl: boolean,
): number {
  if (!urduHandle || !containsUrdu(text)) {
    return latinFont.widthOfTextAtSize(sanitizeWinAnsi(text), size);
  }
  const urduScale = (size * 1.12) / urduHandle.upem;
  const runs = splitVisualRuns(text, baseRtl);
  let width = 0;
  for (const r of runs) {
    if (r.rtl) {
      width += shapeUrduRun(urduHandle, r.text).totalAdvance * urduScale;
    } else {
      width += latinFont.widthOfTextAtSize(sanitizeWinAnsi(r.text), size);
    }
  }
  return width;
}

function sanitizeWinAnsi(text: string): string {
  // Replace common smart typography with safe Latin/WinAnsi equivalents for StandardFonts
  return text
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2026/g, '...')
    .replace(/\u00D7/g, 'x')
    .replace(/\u2264/g, '<=')
    .replace(/\u2265/g, '>=')
    .replace(/\u2260/g, '!=')
    .replace(/\u00B2/g, '^2')
    .replace(/\u00B3/g, '^3')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, ' ');
}

function wrapMixedText(
  text: string,
  maxWidth: number,
  size: number,
  latinFont: PDFFont,
  urduHandle: HbFontHandle | null,
  baseRtl: boolean,
): string[] {
  const paragraphs = text.split(/\r?\n/);
  const lines: string[] = [];
  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      lines.push('');
      continue;
    }
    const words = trimmed.split(/\s+/);
    let current = '';
    for (const w of words) {
      const candidate = current ? `${current} ${w}` : w;
      if (measureMixedWidth(candidate, size, latinFont, urduHandle, baseRtl) <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        current = w;
      }
    }
    if (current) lines.push(current);
  }
  return lines.length > 0 ? lines : [''];
}

/**
 * Draws a HarfBuzz-shaped SVG glyph path directly using pdf-lib's native vector drawSvgPath.
 * Note: HarfBuzz outputs Y-up coordinates (same as PDF!), whereas drawSvgPath flips Y-down by default,
 * so we convert `y` → `-y` carefully via Y-axis negation inside our path transform helper.
 */
function transformSvgPathYFlip(svgPath: string): string {
  // HarfBuzz glyph paths contain M, L, Q, C, Z with absolute coordinates
  return svgPath.replace(/([MLQCZ])([^MLQCZ]*)/gi, (_, cmd: string, args: string) => {
    const upper = cmd.toUpperCase();
    if (upper === 'Z') return 'Z';
    const nums = args
      .trim()
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number);
    for (let i = 1; i < nums.length; i += 2) {
      nums[i] = -nums[i];
    }
    return `${upper}${nums.join(' ')}`;
  });
}

function drawMixedLine(
  page: PDFPage,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  options: {
    size: number;
    latinFont: PDFFont;
    urduHandle: HbFontHandle | null;
    align: 'left' | 'right' | 'center';
    baseRtl: boolean;
    color?: ReturnType<typeof rgb>;
  },
): void {
  const color = options.color ?? rgb(0, 0, 0);
  const { size, latinFont, urduHandle, baseRtl, align } = options;
  const totalWidth = measureMixedWidth(text, size, latinFont, urduHandle, baseRtl);

  let cursorX = x;
  if (align === 'right') cursorX = x + maxWidth - totalWidth;
  else if (align === 'center') cursorX = x + (maxWidth - totalWidth) / 2;

  if (!urduHandle || !containsUrdu(text)) {
    page.drawText(sanitizeWinAnsi(text), {
      x: cursorX,
      y,
      size,
      font: latinFont,
      color,
    });
    return;
  }

  const urduScale = (size * 1.12) / urduHandle.upem;
  const runs = splitVisualRuns(text, baseRtl);

  for (const run of runs) {
    if (!run.rtl) {
      const safe = sanitizeWinAnsi(run.text);
      page.drawText(safe, { x: cursorX, y, size, font: latinFont, color });
      cursorX += latinFont.widthOfTextAtSize(safe, size);
      continue;
    }

    const shaped = shapeUrduRun(urduHandle, run.text);
    let glyphY = y;
    for (const g of shaped.glyphs) {
      const rawPath = getGlyphSvgPath(urduHandle, g.g);
      if (rawPath) {
        const flipped = transformSvgPathYFlip(rawPath);
        const gx = cursorX + g.dx * urduScale;
        const gy = glyphY + g.dy * urduScale;
        page.drawSvgPath(flipped, {
          x: gx,
          y: gy,
          scale: urduScale,
          color,
        });
      }
      cursorX += g.ax * urduScale;
      glyphY += g.ay * urduScale;
    }
  }
}

export async function renderPaperPdfWorker(
  payload: WorkerPdfPayload,
  urduFonts?: UrduFontAssets | null,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const latinRegular = await doc.embedFont(StandardFonts.Helvetica);
  const latinBold = await doc.embedFont(StandardFonts.HelveticaBold);

  const urduRegular = urduFonts?.regular ? getHbHandle(urduFonts.regular) : null;
  const urduBold = urduFonts?.bold ? getHbHandle(urduFonts.bold) : urduRegular;

  const isUrduPaper =
    payload.medium === 'Urdu' ||
    containsUrdu(payload.examTitle) ||
    payload.sections.some((s) => containsUrdu(s.title) || s.questions.some((q) => containsUrdu(q.text)));

  const totalMarks = payload.sections.reduce(
    (sum, s) => sum + s.questions.reduce((qs, q) => qs + (Number(q.marks) || 0), 0),
    0,
  );

  const black = rgb(0, 0, 0);
  const muted = rgb(0, 0, 0);
  const rule = rgb(0, 0, 0);
  const lightFill = rgb(1, 1, 1);

  const pages: PDFPage[] = [];
  let page = doc.addPage([A4_W, A4_H]);
  pages.push(page);
  let y = A4_H - MARGIN_TOP;

  const newPage = () => {
    page = doc.addPage([A4_W, A4_H]);
    pages.push(page);
    y = A4_H - MARGIN_TOP;
  };

  const ensureSpace = (needed: number) => {
    if (y - needed < MARGIN_BOTTOM) newPage();
  };

  const drawCopyHeader = async (copyLabel: string, isAnswerKey: boolean) => {
    // Double border monochrome exam masthead
    const boxTop = y;
    const schoolText = payload.schoolName || 'Paper Buddy Examination System';
    const schoolRtl = containsUrdu(schoolText);
    const headerH = payload.schoolTagline ? (schoolRtl ? 76 : 68) : schoolRtl ? 62 : 54;
    page.drawRectangle({
      x: MARGIN_X,
      y: boxTop - headerH,
      width: CONTENT_W,
      height: headerH,
      borderColor: black,
      borderWidth: 1.5,
    });
    page.drawRectangle({
      x: MARGIN_X + 3,
      y: boxTop - headerH + 3,
      width: CONTENT_W - 6,
      height: headerH - 6,
      borderColor: rule,
      borderWidth: 0.5,
    });

    // Optional embedded school logo (PNG/JPEG data URL, strictly validated & capped)
    let logoOffset = 12;
    const logoDecoded = decodeSafeLogoDataUrl(payload.schoolLogoDataUrl);
    if (logoDecoded) {
      try {
        const embeddedLogo =
          logoDecoded.kind === 'png'
            ? await doc.embedPng(logoDecoded.bytes)
            : await doc.embedJpg(logoDecoded.bytes);
        const maxDim = Math.min(40, headerH - 16);
        const scale = Math.min(maxDim / embeddedLogo.width, maxDim / embeddedLogo.height, 1);
        const lw = embeddedLogo.width * scale;
        const lh = embeddedLogo.height * scale;
        page.drawImage(embeddedLogo, {
          x: MARGIN_X + 10,
          y: boxTop - headerH / 2 - lh / 2,
          width: lw,
          height: lh,
        });
        logoOffset = 18 + lw;
      } catch {
        // Invalid image bytes — skip logo safely without breaking exam PDF export
      }
    }

    const titleX = MARGIN_X + logoOffset;
    const titleW = CONTENT_W - logoOffset - 12;
    drawMixedLine(page, schoolText, titleX, boxTop - (schoolRtl ? 27 : 22), titleW, {
      size: 13.5,
      latinFont: latinBold,
      urduHandle: urduBold,
      align: 'center',
      baseRtl: schoolRtl,
      color: black,
    });

    let subY = boxTop - (schoolRtl ? 45 : 38);
    if (payload.schoolTagline) {
      drawMixedLine(page, payload.schoolTagline, titleX, subY, titleW, {
        size: 8.5,
        latinFont: latinRegular,
        urduHandle: urduRegular,
        align: 'center',
        baseRtl: containsUrdu(payload.schoolTagline),
        color: muted,
      });
      subY -= 15;
    }

    const titleLine = `${payload.examTitle}${isAnswerKey ? ' - TEACHER ANSWER KEY' : ''}`;
    drawMixedLine(page, titleLine, titleX, subY, titleW, {
      size: 10.5,
      latinFont: latinBold,
      urduHandle: urduBold,
      align: 'center',
      baseRtl: containsUrdu(titleLine),
      color: black,
    });

    y = boxTop - headerH - 6;

    // Metadata table (Class / Subject / Board / Duration / Total Marks)
    const metaH = 22;
    page.drawRectangle({
      x: MARGIN_X,
      y: y - metaH,
      width: CONTENT_W,
      height: metaH,
      color: lightFill,
      borderColor: rule,
      borderWidth: 0.8,
    });
    const cleanClass = payload.className.replace(/^class\s+/i, '').trim() || payload.className;
    const cols = [
      `Class: ${cleanClass}`,
      `Subject: ${payload.subject}`,
      `Time: ${payload.duration}`,
      `Max Marks: ${totalMarks}`,
    ];
    const colW = CONTENT_W / cols.length;
    cols.forEach((txt, i) => {
      if (i > 0) {
        page.drawLine({
          start: { x: MARGIN_X + i * colW, y },
          end: { x: MARGIN_X + i * colW, y: y - metaH },
          thickness: 0.6,
          color: rule,
        });
      }
      drawMixedLine(page, txt, MARGIN_X + i * colW + 4, y - 14, colW - 8, {
        size: 8.5,
        latinFont: latinBold,
        urduHandle: urduBold,
        align: 'center',
        baseRtl: containsUrdu(txt),
        color: black,
      });
    });
    y -= metaH + 6;

    if (payload.includeStudentInfo !== false && !isAnswerKey) {
      // Vector-lined 4-cell Student Info bar (avoids underscore tofu in Nastaliq fonts and guarantees zero overflow!)
      const stH = 24;
      page.drawRectangle({
        x: MARGIN_X,
        y: y - stH,
        width: CONTENT_W,
        height: stH,
        borderColor: rule,
        borderWidth: 0.6,
      });
      const stCells = isUrduPaper
        ? [
            { label: 'تاریخ:', value: payload.date, w: 122, rtl: true },
            { label: 'سیکشن:', value: '', w: 82, rtl: true },
            { label: 'رول نمبر:', value: '', w: 108, rtl: true },
            { label: 'نام طالب علم:', value: '', w: CONTENT_W - 312, rtl: true },
          ]
        : [
            { label: 'Name:', value: '', w: CONTENT_W - 312, rtl: false },
            { label: 'Roll No:', value: '', w: 108, rtl: false },
            { label: 'Section:', value: '', w: 82, rtl: false },
            { label: 'Date:', value: payload.date, w: 122, rtl: false },
          ];
      let cx = MARGIN_X;
      stCells.forEach((cell, i) => {
        if (i > 0) {
          page.drawLine({
            start: { x: cx, y },
            end: { x: cx, y: y - stH },
            thickness: 0.5,
            color: rule,
          });
        }
        drawMixedLine(page, cell.label, cx + 6, y - (cell.rtl ? 15.5 : 15), cell.w - 12, {
          size: 8.4,
          latinFont: latinRegular,
          urduHandle: urduRegular,
          align: cell.rtl ? 'right' : 'left',
          baseRtl: cell.rtl,
          color: black,
        });
        if (cell.value) {
          drawMixedLine(page, cell.value, cx + 6, y - 15, cell.w - 12, {
            size: 8.0,
            latinFont: latinRegular,
            urduHandle: urduRegular,
            align: cell.rtl ? 'left' : 'right',
            baseRtl: false,
            color: muted,
          });
        }
        cx += cell.w;
      });
      y -= stH + 12;
    } else {
      drawMixedLine(page, `${copyLabel}  ·  Board: ${payload.board}  ·  Date: ${payload.date}`, MARGIN_X, y - 8, CONTENT_W, {
        size: 8,
        latinFont: latinRegular,
        urduHandle: urduRegular,
        align: 'center',
        baseRtl: false,
        color: muted,
      });
      y -= 18;
    }
  };

  const renderPaperCopy = async (isAnswerKey: boolean) => {
    await drawCopyHeader(isAnswerKey ? 'CONFIDENTIAL — TEACHER COPY' : 'STUDENT COPY', isAnswerKey);

    for (const section of payload.sections) {
      const secMarks = section.questions.reduce((s, q) => s + (Number(q.marks) || 0), 0);
      const secRtl = containsUrdu(section.title) || isUrduPaper;

      ensureSpace(44);
      // Section banner
      const secH = secRtl ? 24 : 20;
      page.drawRectangle({
        x: MARGIN_X,
        y: y - secH,
        width: CONTENT_W,
        height: secH,
        color: lightFill,
        borderColor: black,
        borderWidth: 0.8,
      });
      drawMixedLine(page, section.title, MARGIN_X + 8, y - (secRtl ? 16 : 14), CONTENT_W - 90, {
        size: 9.8,
        latinFont: latinBold,
        urduHandle: urduBold,
        align: secRtl ? 'right' : 'left',
        baseRtl: secRtl,
        color: black,
      });
      const marksLabel = `[${secMarks} Marks]`;
      drawMixedLine(page, marksLabel, MARGIN_X + 8, y - (secRtl ? 15.5 : 14), CONTENT_W - 16, {
        size: 8.8,
        latinFont: latinBold,
        urduHandle: urduBold,
        align: secRtl ? 'left' : 'right',
        baseRtl: false,
        color: black,
      });
      y -= secH + 7;

      if (section.instructions) {
        const instRtl = containsUrdu(section.instructions);
        const instLines = wrapMixedText(section.instructions, CONTENT_W - 8, 8.2, latinRegular, urduRegular, instRtl);
        for (const line of instLines) {
          ensureSpace(18);
          drawMixedLine(page, line, MARGIN_X + 4, y - 11, CONTENT_W - 8, {
            size: 8.2,
            latinFont: latinRegular,
            urduHandle: urduRegular,
            align: instRtl ? 'right' : 'left',
            baseRtl: instRtl,
            color: muted,
          });
          y -= instRtl ? 18 : 13;
        }
        y -= 4;
      }

      section.questions.forEach((q, qi) => {
        // Per-question direction: English questions stay left-aligned even inside bilingual/Urdu exams!
        const qRtl = containsUrdu(q.text);
        const lineH = qRtl ? 21 : 14.5;
        const textFontSize = qRtl ? 10 : 9.5;
        const textW = CONTENT_W - 58;
        const prefix = `${qi + 1}. `;
        const wrapped = wrapMixedText(`${prefix}${q.text}`, textW, textFontSize, latinRegular, urduRegular, qRtl);
        const optLines = !isAnswerKey && q.options?.length ? Math.ceil(q.options.length / 2) : 0;
        const estH = wrapped.length * lineH + optLines * (qRtl ? 19 : 13.5) + (isAnswerKey ? 28 : 10);
        ensureSpace(Math.min(estH, 160));

        // Marks badge on opposite edge from question alignment
        const qMarkStr = `(${q.marks})`;
        drawMixedLine(page, qMarkStr, MARGIN_X + 4, y - 11, CONTENT_W - 8, {
          size: 8.5,
          latinFont: latinBold,
          urduHandle: urduBold,
          align: qRtl ? 'left' : 'right',
          baseRtl: false,
          color: black,
        });

        for (const line of wrapped) {
          ensureSpace(lineH + 4);
          drawMixedLine(page, line, qRtl ? MARGIN_X + 48 : MARGIN_X + 4, y - 11, textW, {
            size: textFontSize,
            latinFont: latinRegular,
            urduHandle: urduRegular,
            align: qRtl ? 'right' : 'left',
            baseRtl: qRtl,
            color: black,
          });
          y -= lineH;
        }

        if (!isAnswerKey && q.options && q.options.length > 0) {
          const optW = (CONTENT_W - 36) / 2;
          for (let i = 0; i < q.options.length; i += 2) {
            ensureSpace(qRtl ? 20 : 14);
            const firstOpt = `(${String.fromCharCode(65 + i)}) ${q.options[i]}`;
            const secondOpt = q.options[i + 1] ? `(${String.fromCharCode(65 + i + 1)}) ${q.options[i + 1]}` : '';
            if (qRtl) {
              // In Urdu RTL MCQs, (A) sits on the RIGHT column and (B) sits on the LEFT column
              drawMixedLine(page, firstOpt, MARGIN_X + 16 + optW, y - 11, optW - 8, {
                size: 9,
                latinFont: latinRegular,
                urduHandle: urduRegular,
                align: 'right',
                baseRtl: true,
                color: black,
              });
              if (secondOpt) {
                drawMixedLine(page, secondOpt, MARGIN_X + 16, y - 11, optW - 8, {
                  size: 9,
                  latinFont: latinRegular,
                  urduHandle: urduRegular,
                  align: 'right',
                  baseRtl: true,
                  color: black,
                });
              }
            } else {
              drawMixedLine(page, firstOpt, MARGIN_X + 14, y - 10, optW - 6, {
                size: 8.5,
                latinFont: latinRegular,
                urduHandle: urduRegular,
                align: 'left',
                baseRtl: false,
                color: black,
              });
              if (secondOpt) {
                drawMixedLine(page, secondOpt, MARGIN_X + 14 + optW, y - 10, optW - 6, {
                  size: 8.5,
                  latinFont: latinRegular,
                  urduHandle: urduRegular,
                  align: 'left',
                  baseRtl: false,
                  color: black,
                });
              }
            }
            y -= qRtl ? 19 : 13.5;
          }
        }

        if (isAnswerKey) {
          const ansParts = [
            q.correctAnswer
              ? containsUrdu(q.correctAnswer)
                ? `جواب: ${q.correctAnswer}`
                : `Answer: ${q.correctAnswer}`
              : '',
            q.answerNotes ? q.answerNotes : '',
            q.markingPoints?.length ? `Marking: ${q.markingPoints.join('; ')}` : '',
          ].filter(Boolean);
          const ansText = ansParts.join(' | ');
          if (ansText) {
            const ansRtl = containsUrdu(q.correctAnswer || ansText);
            const aLines = wrapMixedText(ansText, CONTENT_W - 28, 8.6, latinRegular, urduRegular, ansRtl);
            for (const al of aLines) {
              ensureSpace(16);
              drawMixedLine(page, al, MARGIN_X + 14, y - 10, CONTENT_W - 28, {
                size: 8.6,
                latinFont: latinRegular,
                urduHandle: urduRegular,
                align: ansRtl ? 'right' : 'left',
                baseRtl: ansRtl,
                color: muted,
              });
              y -= ansRtl ? 18 : 13;
            }
          }
        }

        y -= 7;
      });

      y -= 8;
    }
  };

  if (payload.mode === 'paper') {
    await renderPaperCopy(false);
  } else if (payload.mode === 'answer_key') {
    await renderPaperCopy(true);
  } else {
    await renderPaperCopy(false);
    newPage();
    await renderPaperCopy(true);
  }

  // Footer with page numbering & source label on every page
  const totalPages = pages.length;
  pages.forEach((p, idx) => {
    p.drawLine({
      start: { x: MARGIN_X, y: MARGIN_BOTTOM - 12 },
      end: { x: A4_W - MARGIN_X, y: MARGIN_BOTTOM - 12 },
      thickness: 0.5,
      color: rule,
    });
    const leftText = sanitizeWinAnsi(payload.sourceLabel || 'Paper Buddy — Examination Paper');
    p.drawText(leftText.slice(0, 75), {
      x: MARGIN_X,
      y: MARGIN_BOTTOM - 24,
      size: 7.5,
      font: latinRegular,
      color: muted,
    });
    const pgLabel = `Page ${idx + 1} of ${totalPages}`;
    const pgW = latinRegular.widthOfTextAtSize(pgLabel, 7.5);
    p.drawText(pgLabel, {
      x: A4_W - MARGIN_X - pgW,
      y: MARGIN_BOTTOM - 24,
      size: 7.5,
      font: latinRegular,
      color: muted,
    });
  });

  return doc.save();
}
