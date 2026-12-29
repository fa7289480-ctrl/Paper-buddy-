import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { parse, type DefaultTreeAdapterTypes } from 'parse5';
import type {
  KbBookRecord,
  KbChapterRecord,
  KbImportJob,
  KbPageRecord,
  KbSourceProvider,
} from './kbTypes.ts';
import { KB_PDFS_DIR, kbId, kbStore, resolveSafeKbPath, slugBookId } from './kbStore.ts';
import {
  cleanOcrTextWithGemini,
  extractChaptersFromPagesWithGemini,
  extractOriginalQuestionsFromChapter,
  generateAiPracticeQuestionsForChapter,
  ocrDocumentWithGemini,
} from './kbGemini.ts';

const MAX_DOWNLOAD_BYTES = 120 * 1024 * 1024; // 120 MB safety ceiling for full textbooks
const MAX_CATALOG_HTML_BYTES = 4 * 1024 * 1024;
const ARCHIVE_PCTB_COLLECTIONS = [
  { id: 'thinkerzz-punjab-board-9th-class-books', defaultClass: 'Class 9', edition: 'PCTB Archive Mirror (Thinkerzz)' },
  { id: 'thinkerzz-punjab-board-10th-class-books', defaultClass: 'Class 10', edition: 'PCTB Archive Mirror (Thinkerzz)' },
  { id: 'thinkerzz-punjab-board-11th-class-books', defaultClass: 'Class 11', edition: 'PCTB Archive Mirror (Thinkerzz)' },
  { id: 'thinkerzz-punjab-board-12th-class-books', defaultClass: 'Class 12', edition: 'PCTB Archive Mirror (Thinkerzz)' },
  { id: 'thinkerzz-punjab-board-matric-tech-books', defaultClass: 'Class 9–10 (Tech)', edition: 'PCTB Matric Tech Mirror (Thinkerzz)' },
];

// --- SSRF Protection ---
function isPrivateOrBlockedHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    lower === 'localhost' ||
    lower === '0.0.0.0' ||
    lower === '::1' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower.endsWith('.localhost')
  ) {
    return true;
  }
  const ipVersion = net.isIP(lower);
  if (ipVersion === 4) {
    const parts = lower.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a >= 224) return true;
  } else if (ipVersion === 6) {
    if (lower === '::' || lower === '::1' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80')) {
      return true;
    }
    if (lower.startsWith('::ffff:')) {
      return isPrivateOrBlockedHost(lower.slice(7));
    }
  }
  return false;
}

export function normalizeDownloadUrl(rawUrl: string): string {
  const parsed = assertSafeRemoteUrl(rawUrl);
  // Convert Google Drive view/share links to direct download URLs
  if (parsed.hostname.includes('drive.google.com')) {
    const fileMatch = parsed.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
    const idParam = parsed.searchParams.get('id');
    const fileId = fileMatch?.[1] || idParam;
    if (fileId) {
      return `https://drive.usercontent.google.com/download?id=${encodeURIComponent(fileId)}&export=download&confirm=t`;
    }
  }
  return parsed.toString();
}

export function assertSafeRemoteUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Invalid URL format.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http and https URLs are permitted.');
  }
  if (isPrivateOrBlockedHost(parsed.hostname)) {
    throw new Error('URL resolves to a restricted local or private network address.');
  }
  return parsed;
}

async function safeFetch(rawUrl: string, timeoutMs = 20_000, maxRedirects = 5): Promise<Response> {
  let currentUrl = rawUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const parsed = assertSafeRemoteUrl(currentUrl);
    const res = await fetch(parsed.toString(), {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        'User-Agent': 'PaperBuddy-KB-Importer/1.0 (+https://paperbuddy.edu)',
        Accept: 'text/html,application/pdf,application/json,*/*;q=0.8',
      },
    });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) throw new Error(`Redirect (${res.status}) missing location header.`);
      currentUrl = new URL(location, parsed).toString();
      continue;
    }
    return res;
  }
  throw new Error('Too many redirects while fetching URL.');
}

function inferClassFromText(text: string, fallback = 'General'): string {
  const lower = text.toLowerCase();
  if (/pre[\s-]*1|prep|kg|nursery|primer/.test(lower)) return 'Pre-1';
  if (/\b(?:9|9th)\s*[-–]\s*(?:10|10th)\b|\b9th10th\b/.test(lower)) return 'Class 9–10';
  if (/\b(?:11|11th)\s*[-–]\s*(?:12|12th)\b|\b11th12th\b/.test(lower)) return 'Class 11–12';
  const gradeMatch = lower.match(/\b(?:class|grade|std)?\s*(1[0-2]|[1-9])(?:st|nd|rd|th)?\b/);
  if (gradeMatch) return `Class ${gradeMatch[1]}`;
  if (/inter\s*part[\s-]*2|2nd\s*year|fsc\s*2/.test(lower)) return 'Class 12';
  if (/inter\s*part[\s-]*1|1st\s*year|fsc\s*1/.test(lower)) return 'Class 11';
  return fallback;
}

function inferMediumFromText(text: string): 'English' | 'Urdu' | 'Bilingual' {
  const lower = text.toLowerCase();
  if (/\bum\b|urdu\s*medium|\(urdu\)|\burdu\s*book|tarjuma|islamiyat|quaid-e-insha/.test(lower)) return 'Urdu';
  if (/\bem\b|english\s*medium|\(english\)/.test(lower)) return 'English';
  if (/\burdu\b/.test(lower) && !/english/.test(lower)) return 'Urdu';
  return 'English';
}

function inferSubjectFromFilename(name: string): string {
  const clean = name
    .replace(/\.pdf$/i, '')
    .replace(/by\s+thinkerzz/gi, '')
    .replace(/\b(9th|10th|11th|12th)\s*class\b/gi, '')
    .replace(/\b(book|em|um|tech|old syllabus|ptb|pctb)\b/gi, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return clean || 'General';
}

// --- Catalog Parsing (`literaria.edu.pk/pctb-e-books/` & generic HTML pages) ---
export function parseCatalogHtml(html: string, baseUrl: string, provider: KbSourceProvider = 'literaria'): KbBookRecord[] {
  if (Buffer.byteLength(html, 'utf8') > MAX_CATALOG_HTML_BYTES) {
    throw new Error('Catalog HTML exceeds the 4 MB processing limit.');
  }
  const document = parse(html);
  const books: KbBookRecord[] = [];
  const seen = new Set<string>();
  const now = new Date().toISOString();

  let activeClass = 'General';
  const textContent = (node: DefaultTreeAdapterTypes.Node): string => {
    if ('value' in node) return node.value;
    if ('childNodes' in node) return node.childNodes.map(textContent).join('');
    return '';
  };
  const visit = (node: DefaultTreeAdapterTypes.Node, ancestors: DefaultTreeAdapterTypes.Element[]): void => {
    if ('tagName' in node) {
      const tag = node.tagName.toLowerCase();
      const text = textContent(node).replace(/\s+/g, ' ').trim();
      if (['h1', 'h2', 'h3', 'h4'].includes(tag) && text.length < 100) {
        const detected = inferClassFromText(text, '');
        if (detected) activeClass = detected;
      } else if (tag === 'a') {
        const href = node.attrs.find((attr) => attr.name === 'href')?.value.trim();
        if (href) {
          let absUrl: string | undefined;
          try {
            absUrl = new URL(href, baseUrl).toString();
            assertSafeRemoteUrl(absUrl);
          } catch {
            absUrl = undefined;
          }
          if (absUrl) {
            const lowerUrl = absUrl.toLowerCase();
            const isPdf = lowerUrl.endsWith('.pdf') || lowerUrl.includes('.pdf?');
            const isDrive =
              lowerUrl.includes('drive.google.com/') &&
              (lowerUrl.includes('/file/d/') || lowerUrl.includes('id='));
            if (isPdf || isDrive) {
              const dlUrl = isDrive ? normalizeDownloadUrl(absUrl) : absUrl;
              if (!seen.has(dlUrl)) {
                seen.add(dlUrl);
                const row = [...ancestors].reverse().find((parent) => ['tr', 'li', 'p', 'div'].includes(parent.tagName));
                const rowText = (row ? textContent(row) : text).replace(/\s+/g, ' ').trim().slice(0, 220);
                const title =
                  text.length > 2 && !/^download|click here|pdf|view$/i.test(text)
                    ? text
                    : inferSubjectFromFilename(path.basename(new URL(absUrl).pathname)) || rowText.slice(0, 80);
                books.push({
                  id: slugBookId(provider, dlUrl),
                  sourceProvider: provider,
                  className: inferClassFromText(`${title} ${rowText}`, activeClass),
                  board: 'Punjab',
                  subject: inferSubjectFromFilename(title),
                  title: title.slice(0, 160),
                  edition: provider === 'literaria' ? 'PCTB Catalog (literaria.edu.pk)' : 'Imported Catalog',
                  medium: inferMediumFromText(`${title} ${rowText}`),
                  session: 'PCTB Catalog',
                  sourceUrl: baseUrl,
                  downloadUrl: dlUrl,
                  status: 'discovered',
                  totalPages: 0,
                  processedPages: 0,
                  ocrPages: 0,
                  failedPages: 0,
                  failedPageNumbers: [],
                  chaptersCount: 0,
                  originalQuestionsCount: 0,
                  aiQuestionsCount: 0,
                  answersCount: 0,
                  readyForAi: false,
                  createdAt: now,
                  updatedAt: now,
                });
              }
            }
          }
        }
      }
      const nextAncestors = [...ancestors, node];
      for (const child of node.childNodes) visit(child, nextAncestors);
      return;
    }
    if ('childNodes' in node) {
      for (const child of node.childNodes) visit(child, ancestors);
    }
  };
  for (const child of document.childNodes) visit(child, []);

  return books;
}

export async function scanRemoteCatalogUrl(url: string, provider: KbSourceProvider = 'literaria'): Promise<{
  reachable: boolean;
  discovered: number;
  added: number;
  updated: number;
  note: string;
}> {
  const scannedAt = new Date().toISOString();
  try {
    const res = await safeFetch(url, 15_000);
    if (!res.ok) {
      const note = `HTTP ${res.status} received from ${url}. Use HTML paste/upload or the Internet Archive PCTB mirror.`;
      await kbStore.recordSourceScan({ provider, url, scannedAt, reachable: false, discoveredCount: 0, note });
      return { reachable: false, discovered: 0, added: 0, updated: 0, note };
    }
    const html = await res.text();
    const books = parseCatalogHtml(html, url, provider);
    const { added, updated } = await kbStore.upsertBooksBatch(books);
    const note = `Scanned ${url}: discovered ${books.length} PDF/Drive textbook link(s).`;
    await kbStore.recordSourceScan({ provider, url, scannedAt, reachable: true, discoveredCount: books.length, note });
    return { reachable: true, discovered: books.length, added, updated, note };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    const note = `Could not reach ${url} from server network (${reason}). You can upload/paste the saved page HTML or scan the reachable Internet Archive PCTB mirror.`;
    await kbStore.recordSourceScan({ provider, url, scannedAt, reachable: false, discoveredCount: 0, note });
    return { reachable: false, discovered: 0, added: 0, updated: 0, note };
  }
}

export async function importCatalogFromHtml(html: string, baseUrl: string): Promise<{
  discovered: number;
  added: number;
  updated: number;
}> {
  const books = parseCatalogHtml(html, baseUrl, baseUrl.includes('literaria') ? 'literaria' : 'manual_url');
  const { added, updated } = await kbStore.upsertBooksBatch(books);
  await kbStore.recordSourceScan({
    provider: baseUrl.includes('literaria') ? 'literaria' : 'manual_url',
    url: baseUrl,
    scannedAt: new Date().toISOString(),
    reachable: true,
    discoveredCount: books.length,
    note: `Imported from saved HTML: ${books.length} book link(s) parsed (${added} new, ${updated} updated).`,
  });
  return { discovered: books.length, added, updated };
}

/**
 * Scan genuine PCTB textbooks mirrored on Internet Archive (directly reachable!).
 */
export async function scanArchiveOrgPctbCatalog(): Promise<{
  reachable: boolean;
  discovered: number;
  added: number;
  updated: number;
  note: string;
}> {
  const scannedAt = new Date().toISOString();
  const discoveredBooks: KbBookRecord[] = [];
  const errors: string[] = [];

  for (const col of ARCHIVE_PCTB_COLLECTIONS) {
    try {
      const metaUrl = `https://archive.org/metadata/${encodeURIComponent(col.id)}/files`;
      const res = await safeFetch(metaUrl, 15_000);
      if (!res.ok) {
        errors.push(`${col.id}: HTTP ${res.status}`);
        continue;
      }
      const data = (await res.json()) as {
        result?: Array<{ name?: string; size?: string; format?: string }>;
      };
      const files = data.result ?? [];
      const textMirrors = new Map<string, string>();
      for (const f of files) {
        if (f.name && f.name.toLowerCase().endsWith('_text.pdf')) {
          const baseName = f.name.replace(/_text\.pdf$/i, '.pdf').toLowerCase();
          textMirrors.set(baseName, `https://archive.org/download/${col.id}/${encodeURIComponent(f.name)}`);
        }
      }

      for (const f of files) {
        if (!f.name || !f.name.toLowerCase().endsWith('.pdf') || f.name.toLowerCase().endsWith('_text.pdf')) {
          continue;
        }
        const dlUrl = `https://archive.org/download/${col.id}/${encodeURIComponent(f.name)}`;
        const titleClean = f.name.replace(/\.pdf$/i, '').replace(/\s+by\s+Thinkerzz/i, '').trim();
        const className = inferClassFromText(titleClean, col.defaultClass);
        const medium = inferMediumFromText(titleClean);
        const subject = inferSubjectFromFilename(titleClean);
        const altTextUrl = textMirrors.get(f.name.toLowerCase());

        discoveredBooks.push({
          id: slugBookId('archive_org', `${col.id}/${f.name}`),
          sourceProvider: 'archive_org',
          externalId: `${col.id}/${f.name}`,
          className,
          board: 'Punjab',
          subject,
          title: titleClean,
          edition: col.edition,
          medium,
          session: 'PCTB Archived Edition',
          sourceUrl: `https://archive.org/details/${col.id}`,
          downloadUrl: dlUrl,
          alternateTextUrl: altTextUrl,
          fileSizeBytes: f.size ? Number(f.size) : undefined,
          status: 'discovered',
          totalPages: 0,
          processedPages: 0,
          ocrPages: 0,
          failedPages: 0,
          failedPageNumbers: [],
          chaptersCount: 0,
          originalQuestionsCount: 0,
          aiQuestionsCount: 0,
          answersCount: 0,
          readyForAi: false,
          createdAt: scannedAt,
          updatedAt: scannedAt,
        });
      }
    } catch (err) {
      errors.push(`${col.id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const { added, updated } = await kbStore.upsertBooksBatch(discoveredBooks);
  const note =
    errors.length > 0
      ? `Scanned Internet Archive PCTB collections: ${discoveredBooks.length} PDF(s) found (${added} new, ${updated} updated). Warnings: ${errors.join('; ')}`
      : `Scanned ${ARCHIVE_PCTB_COLLECTIONS.length} Internet Archive PCTB collections: ${discoveredBooks.length} textbook PDF(s) discovered (${added} new, ${updated} updated).`;

  await kbStore.recordSourceScan({
    provider: 'archive_org',
    url: 'https://archive.org/details/thinkerzz-punjab-board-9th-class-books',
    scannedAt,
    reachable: discoveredBooks.length > 0,
    discoveredCount: discoveredBooks.length,
    note,
  });
  return { reachable: discoveredBooks.length > 0, discovered: discoveredBooks.length, added, updated, note };
}

// --- Safe PDF Downloading & Verification ---
export async function downloadBookPdf(book: KbBookRecord): Promise<string> {
  fs.mkdirSync(KB_PDFS_DIR, { recursive: true });
  const storedName = `${book.id}.pdf`;
  const finalPath = resolveSafeKbPath(KB_PDFS_DIR, storedName);

  if (fs.existsSync(finalPath)) {
    const stat = fs.statSync(finalPath);
    if (stat.size > 1024 && hasPdfMagicBytes(finalPath)) {
      return storedName;
    }
    fs.unlinkSync(finalPath);
  }

  const targetUrl = normalizeDownloadUrl(book.downloadUrl);
  const res = await safeFetch(targetUrl, 120_000);
  if (!res.ok) {
    throw new Error(`PDF download failed: HTTP ${res.status} from ${targetUrl}`);
  }
  const declaredLen = Number(res.headers.get('content-length') || 0);
  if (declaredLen > MAX_DOWNLOAD_BYTES) {
    throw new Error(`PDF exceeds maximum allowed size (${Math.round(declaredLen / (1024 * 1024))} MB > 120 MB).`);
  }
  if (!res.body) throw new Error('Response body is empty.');

  const tmpPath = `${finalPath}.${Date.now()}.tmp`;
  let totalBytes = 0;
  const webStream = res.body as unknown as import('node:stream/web').ReadableStream<Uint8Array>;
  const nodeStream = Readable.fromWeb(webStream);
  nodeStream.on('data', (chunk: Buffer) => {
    totalBytes += chunk.length;
    if (totalBytes > MAX_DOWNLOAD_BYTES) {
      nodeStream.destroy(new Error('Downloaded PDF exceeded maximum size limit (120 MB).'));
    }
  });

  try {
    await pipeline(nodeStream, fs.createWriteStream(tmpPath));
    if (!hasPdfMagicBytes(tmpPath)) {
      throw new Error('Downloaded file is not a valid PDF (missing %PDF- signature).');
    }
    await fs.promises.rename(tmpPath, finalPath);
  } catch (err) {
    if (fs.existsSync(tmpPath)) {
      try {
        fs.unlinkSync(tmpPath);
      } catch {
        // ignore cleanup error
      }
    }
    throw err;
  }

  await kbStore.updateBook(book.id, {
    pdfStoredName: storedName,
    fileSizeBytes: totalBytes,
    status: book.status === 'discovered' || book.status === 'failed' ? 'downloaded' : book.status,
    lastError: undefined,
  });
  return storedName;
}

export function hasPdfMagicBytes(filePath: string): boolean {
  const fd = fs.openSync(filePath, 'r');
  try {
    const header = Buffer.alloc(8);
    const bytesRead = fs.readSync(fd, header, 0, 8, 0);
    return bytesRead >= 5 && header.subarray(0, 5).toString('latin1') === '%PDF-';
  } finally {
    fs.closeSync(fd);
  }
}

async function downloadTempAltTextPdf(book: KbBookRecord): Promise<string | null> {
  if (!book.alternateTextUrl) return null;
  const tempName = `${book.id}_alt_text.pdf`;
  const tempPath = resolveSafeKbPath(KB_PDFS_DIR, tempName);
  if (fs.existsSync(tempPath) && hasPdfMagicBytes(tempPath)) return tempPath;
  try {
    const res = await safeFetch(book.alternateTextUrl, 60_000);
    if (!res.ok || !res.body) return null;
    const webStream = res.body as unknown as import('node:stream/web').ReadableStream<Uint8Array>;
    await pipeline(Readable.fromWeb(webStream), fs.createWriteStream(tempPath));
    if (!hasPdfMagicBytes(tempPath)) {
      fs.unlinkSync(tempPath);
      return null;
    }
    return tempPath;
  } catch {
    if (fs.existsSync(tempPath)) {
      try {
        fs.unlinkSync(tempPath);
      } catch {
        // ignore
      }
    }
    return null;
  }
}

// --- Real Page-by-Page PDF Text Extraction ---
async function loadPdfDocument(filePath: string) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const bytes = new Uint8Array(await fs.promises.readFile(filePath));
  return pdfjs.getDocument({
    data: bytes,
    useSystemFonts: true,
    disableFontFace: true,
    verbosity: 0,
  }).promise;
}

function isLowQualityText(text: string): boolean {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length < 40) return true;
  const badChars = (clean.match(/[\uFFFD\u0000-\u0008]/g) || []).length;
  if (badChars / clean.length > 0.08) return true;
  return false;
}

export async function extractPagesFromBookPdf(
  book: KbBookRecord,
  options: { maxPages?: number; preferGeminiOcr?: boolean } = {},
): Promise<{ pages: KbPageRecord[]; totalPages: number; failedPageNumbers: number[] }> {
  const storedName = await downloadBookPdf(book);
  const pdfPath = resolveSafeKbPath(KB_PDFS_DIR, storedName);
  const doc = await loadPdfDocument(pdfPath);
  const totalPages = doc.numPages;
  const limitPages = Math.min(totalPages, Math.max(1, options.maxPages ?? totalPages));

  let altDoc: Awaited<ReturnType<typeof loadPdfDocument>> | null = null;
  const existingPages = new Map(kbStore.getBookPages(book.id).map((p) => [p.pageNumber, p]));
  const pages: KbPageRecord[] = [];
  const failedPageNumbers: number[] = [];

  for (let p = 1; p <= limitPages; p++) {
    const existing = existingPages.get(p);
    if (existing && !existing.failed && existing.extractedText.trim().length >= 40) {
      pages.push(existing);
      continue;
    }

    try {
      const page = await doc.getPage(p);
      const tc = await page.getTextContent();
      const rawText = tc.items
        .map((it) => ('str' in it ? it.str : ''))
        .join(' ')
        .replace(/[ \t]+/g, ' ')
        .trim();

      if (!isLowQualityText(rawText)) {
        pages.push({
          pageNumber: p,
          extractedText: rawText,
          method: 'pdf_text',
          confidence: 0.94,
          needsReview: false,
          charCount: rawText.length,
          processedAt: new Date().toISOString(),
        });
        continue;
      }

      // Low-text / scanned page → try Archive OCR text mirror first (exact same book!)
      let recovered = '';
      if (book.alternateTextUrl) {
        if (!altDoc) {
          const altPath = await downloadTempAltTextPdf(book);
          if (altPath) {
            try {
              altDoc = await loadPdfDocument(altPath);
            } catch {
              altDoc = null;
            }
          }
        }
        if (altDoc && p <= altDoc.numPages) {
          const altPage = await altDoc.getPage(p);
          const altTc = await altPage.getTextContent();
          recovered = altTc.items
            .map((it) => ('str' in it ? it.str : ''))
            .join(' ')
            .replace(/[ \t]+/g, ' ')
            .trim();
        }
      }

      if (recovered && recovered.length >= 25) {
        pages.push({
          pageNumber: p,
          extractedText: recovered,
          method: 'archive_text',
          confidence: 0.72,
          needsReview: true,
          charCount: recovered.length,
          processedAt: new Date().toISOString(),
        });
      } else {
        pages.push({
          pageNumber: p,
          extractedText: rawText || recovered,
          method: 'pdf_text',
          confidence: 0.25,
          needsReview: true,
          failed: (rawText || recovered).length < 10,
          error: (rawText || recovered).length < 10 ? 'Scanned/image page with no embedded text layer.' : undefined,
          charCount: (rawText || recovered).length,
          processedAt: new Date().toISOString(),
        });
        if ((rawText || recovered).length < 10) failedPageNumbers.push(p);
      }
    } catch (err) {
      failedPageNumbers.push(p);
      pages.push({
        pageNumber: p,
        extractedText: '',
        method: 'pdf_text',
        confidence: 0,
        needsReview: true,
        failed: true,
        error: err instanceof Error ? err.message : String(err),
        charCount: 0,
        processedAt: new Date().toISOString(),
      });
    }
  }

  // Fallback for small PDFs where most pages are scanned and Gemini OCR is requested
  const lowCount = pages.filter((p) => p.failed || p.charCount < 30).length;
  const stat = fs.statSync(pdfPath);
  if (options.preferGeminiOcr && lowCount > pages.length * 0.6 && stat.size <= 10 * 1024 * 1024) {
    try {
      const b64 = (await fs.promises.readFile(pdfPath)).toString('base64');
      const ocr = await ocrDocumentWithGemini({
        base64Data: b64,
        mimeType: 'application/pdf',
        medium: book.medium,
        hint: `${book.title} (${book.className} ${book.subject})`,
      });
      if (ocr.text.length > 80) {
        pages.length = 0;
        pages.push({
          pageNumber: 1,
          extractedText: ocr.text,
          method: 'ocr_gemini',
          confidence: ocr.confidence,
          needsReview: ocr.confidence < 0.85,
          charCount: ocr.text.length,
          processedAt: new Date().toISOString(),
        });
        failedPageNumbers.length = 0;
      }
    } catch (err) {
      console.warn(`[KB OCR] Gemini document OCR failed for ${book.title}:`, err);
    }
  }

  // Clean up alternate OCR PDF temp copy only after finishing extraction
  await kbStore.saveBookPages(book.id, pages);
  const ocrPages = pages.filter((p) => p.method === 'ocr_gemini' || p.method === 'archive_text').length;
  await kbStore.updateBook(book.id, {
    totalPages,
    processedPages: pages.length,
    ocrPages,
    failedPages: failedPageNumbers.length,
    failedPageNumbers,
  });

  // Clean up alt text PDF copy to save disk space
  try {
    const tempAlt = resolveSafeKbPath(KB_PDFS_DIR, `${book.id}_alt_text.pdf`);
    if (fs.existsSync(tempAlt)) fs.unlinkSync(tempAlt);
  } catch {
    // ignore
  }

  return { pages, totalPages, failedPageNumbers };
}

/**
 * Full real processing pipeline for ONE book:
 * Download → Page text/OCR extraction → Chapter detection → Original Q&A extraction → Optional AI practice Qs
 */
export async function processSingleBook(
  bookId: string,
  options: {
    maxPages?: number;
    maxChaptersToExtract?: number;
    generateAiQuestions?: boolean;
    cleanOcrWithGemini?: boolean;
    onStep?: (step: string) => void;
  } = {},
): Promise<KbBookRecord> {
  const book = kbStore.getBook(bookId);
  if (!book) throw new Error(`Book not found: ${bookId}`);

  await kbStore.updateBook(bookId, { status: 'processing', lastError: undefined });
  options.onStep?.(`Downloading & reading ${book.title}`);

  try {
    const { pages } = await extractPagesFromBookPdf(book, {
      maxPages: options.maxPages ?? 60,
      preferGeminiOcr: true,
    });

    const usablePages = pages.filter((p) => !p.failed && (p.correctedText || p.extractedText).trim().length >= 25);
    if (usablePages.length === 0) {
      throw new Error('No readable text could be extracted from this PDF. Run Gemini OCR or upload a text-selectable/smaller PDF.');
    }

    // Detect chapters from extracted pages
    options.onStep?.(`Detecting chapters in ${book.title} (${usablePages.length} readable pages)`);
    let detected = await extractChaptersFromPagesWithGemini(
      book,
      usablePages.map((p) => ({
        pageNumber: p.pageNumber,
        text: p.correctedText || p.extractedText,
      })),
    );

    if (detected.length === 0) {
      // Honest single-section fallback representing the actual extracted page range
      detected = [
        {
          number: 1,
          title: `${book.subject} — Pages ${usablePages[0].pageNumber}–${usablePages[usablePages.length - 1].pageNumber}`,
          startPage: usablePages[0].pageNumber,
          endPage: usablePages[usablePages.length - 1].pageNumber,
          summary: `Extracted text segment from ${book.title}.`,
          keyTopics: [book.subject],
        },
      ];
    }

    const now = new Date().toISOString();
    const chapters: KbChapterRecord[] = detected.map((d, idx) => {
      const start = Math.max(1, Number(d.startPage) || 1);
      const end = Math.max(start, Number(d.endPage) || start);
      const chapterPages = usablePages.filter((p) => p.pageNumber >= start && p.pageNumber <= end);
      const combined = (chapterPages.length > 0 ? chapterPages : usablePages.slice(0, 8))
        .map((p) => `[PAGE ${p.pageNumber}]\n${p.correctedText || p.extractedText}`)
        .join('\n\n');
      return {
        id: `${book.id}_ch_${String(d.number || idx + 1).padStart(2, '0')}`,
        bookId: book.id,
        number: Number(d.number) || idx + 1,
        title: (d.title || `Chapter ${idx + 1}`).trim(),
        startPage: start,
        endPage: end,
        summary: (d.summary || '').trim(),
        keyTopics: Array.isArray(d.keyTopics) ? d.keyTopics.filter(Boolean) : [],
        extractedText: combined,
        wordCount: combined.split(/\s+/).filter(Boolean).length,
        status: 'extracted',
        createdAt: now,
        updatedAt: now,
      };
    });

    await kbStore.replaceBookChapters(book.id, chapters);

    // Optional OCR cleanup for archive_text pages on processed chapters
    const targetChapters = chapters.slice(0, options.maxChaptersToExtract ?? chapters.length);
    for (const ch of targetChapters) {
      if (options.cleanOcrWithGemini && ch.extractedText.length > 100) {
        try {
          const cleaned = await cleanOcrTextWithGemini(ch.extractedText, book.medium);
          if (cleaned.text.length > 80) {
            ch.extractedText = cleaned.text;
            await kbStore.updateChapter(ch.id, { extractedText: cleaned.text });
          }
        } catch {
          // keep original extracted text
        }
      }

      options.onStep?.(`Extracting original textbook questions: ${ch.title}`);
      const originalItems = await extractOriginalQuestionsFromChapter(book, ch);
      if (originalItems.length > 0) {
        await kbStore.addQuestionsWithAnswers(originalItems, {
          replaceOriginForChapter: { bookId: book.id, chapterId: ch.id, origin: 'original' },
        });
      }

      if (options.generateAiQuestions) {
        options.onStep?.(`Generating grounded AI practice questions: ${ch.title}`);
        const aiItems = await generateAiPracticeQuestionsForChapter(book, ch, {
          mcq: 5,
          short: 4,
          long: 1,
        });
        if (aiItems.length > 0) {
          await kbStore.addQuestionsWithAnswers(aiItems, {
            replaceOriginForChapter: { bookId: book.id, chapterId: ch.id, origin: 'ai_generated' },
          });
        }
      }

      await kbStore.updateChapter(ch.id, { status: 'questions_ready' });
    }

    const updated = await kbStore.updateBook(book.id, {
      status: 'ready',
      processedAt: new Date().toISOString(),
      lastError: undefined,
    });
    return updated!;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await kbStore.updateBook(book.id, { status: 'failed', lastError: message });
    throw err;
  }
}

export async function generateAiQuestionsForBook(
  bookId: string,
  counts: { mcq?: number; short?: number; long?: number } = { mcq: 5, short: 4, long: 1 },
  onStep?: (step: string) => void,
): Promise<{ addedQuestions: number; addedAnswers: number }> {
  const book = kbStore.getBook(bookId);
  if (!book) throw new Error('Book not found.');
  const chapters = kbStore.listChapters(bookId);
  if (chapters.length === 0) throw new Error('Extract this book first before generating AI practice questions.');

  let addedQuestions = 0;
  let addedAnswers = 0;
  for (const ch of chapters) {
    onStep?.(`Generating AI practice questions for ${ch.title}`);
    const items = await generateAiPracticeQuestionsForChapter(book, ch, counts);
    const res = await kbStore.addQuestionsWithAnswers(items, {
      replaceOriginForChapter: { bookId: book.id, chapterId: ch.id, origin: 'ai_generated' },
    });
    addedQuestions += res.addedQuestions;
    addedAnswers += res.addedAnswers;
  }
  await kbStore.syncBookCounters(bookId);
  return { addedQuestions, addedAnswers };
}

// --- Resumable Background Batch Job Runner ---
let runnerActive = false;
let pauseRequested = false;

export function isImportJobRunning(): boolean {
  return runnerActive;
}

export function requestPauseImportJob(): void {
  pauseRequested = true;
}

export async function startImportJob(options: {
  mode: KbImportJob['mode'];
  bookIds: string[];
  maxPages?: number;
  maxChaptersPerBook?: number;
  generateAiQuestions?: boolean;
  resumeJobId?: string;
}): Promise<KbImportJob> {
  if (runnerActive) {
    const active = kbStore.getActiveJob();
    if (active) return active;
  }

  const now = new Date().toISOString();
  const job: KbImportJob = {
    id: options.resumeJobId || kbId('job'),
    status: 'running',
    mode: options.mode,
    bookIds: options.bookIds,
    completedBookIds: [],
    failedBookIds: [],
    startedAt: now,
    updatedAt: now,
    logs: [
      {
        at: now,
        level: 'info',
        message: `Started ${options.mode} job for ${options.bookIds.length} book(s).`,
      },
    ],
  };

  await kbStore.saveJob(job);
  runnerActive = true;
  pauseRequested = false;

  void (async () => {
    try {
      for (const bid of job.bookIds) {
        if (pauseRequested) {
          job.status = 'paused';
          job.currentStep = 'Paused by admin';
          job.logs.push({ at: new Date().toISOString(), level: 'warn', message: 'Import job paused.' });
          await kbStore.saveJob(job);
          return;
        }

        const book = kbStore.getBook(bid);
        if (!book) continue;
        job.currentBookId = bid;
        job.currentStep = `Starting ${book.title}`;
        await kbStore.saveJob(job);

        try {
          if (options.mode === 'ai_questions') {
            const res = await generateAiQuestionsForBook(bid, { mcq: 5, short: 4, long: 1 }, (step) => {
              job.currentStep = step;
            });
            job.logs.push({
              at: new Date().toISOString(),
              level: 'info',
              bookId: bid,
              message: `Generated ${res.addedQuestions} AI practice Qs (${res.addedAnswers} answers) for ${book.title}.`,
            });
          } else {
            await processSingleBook(bid, {
              maxPages: options.maxPages ?? 40,
              maxChaptersToExtract: options.maxChaptersPerBook ?? 4,
              generateAiQuestions: options.generateAiQuestions ?? true,
              onStep: (step) => {
                job.currentStep = step;
              },
            });
            const refreshed = kbStore.getBook(bid);
            job.logs.push({
              at: new Date().toISOString(),
              level: 'info',
              bookId: bid,
              message: `Processed ${book.title}: ${refreshed?.chaptersCount ?? 0} ch, ${refreshed?.originalQuestionsCount ?? 0} original Qs, ${refreshed?.aiQuestionsCount ?? 0} AI Qs.`,
            });
          }
          job.completedBookIds.push(bid);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          job.failedBookIds.push(bid);
          job.logs.push({
            at: new Date().toISOString(),
            level: 'error',
            bookId: bid,
            message: `Failed ${book.title}: ${msg}`,
          });
        }
        await kbStore.saveJob(job);
      }

      job.status = job.failedBookIds.length === job.bookIds.length && job.bookIds.length > 0 ? 'failed' : 'completed';
      job.currentBookId = undefined;
      job.currentStep = `Finished (${job.completedBookIds.length} succeeded, ${job.failedBookIds.length} failed)`;
      job.finishedAt = new Date().toISOString();
      await kbStore.saveJob(job);
    } finally {
      runnerActive = false;
      pauseRequested = false;
    }
  })();

  return job;
}
