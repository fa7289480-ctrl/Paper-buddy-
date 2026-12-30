import { unzipSync, unzlibSync } from 'fflate';
import { validateZipArchive } from '../../shared/zipSafety.ts';

export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024; // 15 MB
const MAX_ZIP_UNCOMPRESSED_BYTES = 30 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 1000;

export type FileKind = 'pdf' | 'image' | 'text' | 'docx' | 'csv' | 'xlsx';

const ALLOWED_EXTENSIONS: Record<string, { kind: FileKind; mime: string }> = {
  '.pdf': { kind: 'pdf', mime: 'application/pdf' },
  '.png': { kind: 'image', mime: 'image/png' },
  '.jpg': { kind: 'image', mime: 'image/jpeg' },
  '.jpeg': { kind: 'image', mime: 'image/jpeg' },
  '.webp': { kind: 'image', mime: 'image/webp' },
  '.gif': { kind: 'image', mime: 'image/gif' },
  '.txt': { kind: 'text', mime: 'text/plain' },
  '.md': { kind: 'text', mime: 'text/markdown' },
  '.json': { kind: 'text', mime: 'application/json' },
  '.csv': { kind: 'csv', mime: 'text/csv' },
  '.docx': {
    kind: 'docx',
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  },
  '.xlsx': {
    kind: 'xlsx',
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  },
};

export function sanitizeFilename(raw: string): string {
  return raw.replace(/[/\\:*?"<>|\u0000-\u001f]/g, '_').trim().slice(0, 180) || 'file';
}

export function safeR2Segment(raw: string): string {
  const clean = raw.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!clean) throw new Error('Invalid storage path segment.');
  return clean;
}

export function buildUserR2Key(prefix: 'uploads' | 'images', userId: string, fileId: string, ext: string): string {
  const cleanExt = ext.toLowerCase().replace(/[^a-z0-9.]/g, '');
  return `${prefix}/${safeR2Segment(userId)}/${safeR2Segment(fileId)}${cleanExt.startsWith('.') ? cleanExt : `.${cleanExt}`}`;
}

export function assertR2KeyOwnership(key: string, expectedUserId: string, prefix: 'uploads' | 'images'): void {
  const expectedPrefix = `${prefix}/${safeR2Segment(expectedUserId)}/`;
  if (!key.startsWith(expectedPrefix) || key.includes('..')) {
    throw new Error('Forbidden storage object key.');
  }
}

export function classifyUploadedFile(filename: string, mimeType?: string): { kind: FileKind; ext: string; normalizedMime: string } | null {
  const lower = filename.toLowerCase();
  const dot = lower.lastIndexOf('.');
  const ext = dot >= 0 ? lower.slice(dot) : '';
  if (ext && ALLOWED_EXTENSIONS[ext]) {
    return {
      kind: ALLOWED_EXTENSIONS[ext].kind,
      ext,
      normalizedMime: ALLOWED_EXTENSIONS[ext].mime,
    };
  }
  const m = (mimeType || '').toLowerCase();
  if (m === 'application/pdf') return { kind: 'pdf', ext: '.pdf', normalizedMime: m };
  if (m.startsWith('image/png')) return { kind: 'image', ext: '.png', normalizedMime: 'image/png' };
  if (m.startsWith('image/jpeg')) return { kind: 'image', ext: '.jpg', normalizedMime: 'image/jpeg' };
  if (m.startsWith('image/webp')) return { kind: 'image', ext: '.webp', normalizedMime: 'image/webp' };
  if (m.startsWith('image/gif')) return { kind: 'image', ext: '.gif', normalizedMime: 'image/gif' };
  if (m === 'text/plain') return { kind: 'text', ext: '.txt', normalizedMime: m };
  if (m === 'text/csv') return { kind: 'csv', ext: '.csv', normalizedMime: m };
  return null;
}

export function verifyMagicBytes(bytes: Uint8Array, kind: FileKind, mime: string): boolean {
  if (bytes.length === 0) return false;
  if (kind === 'pdf') {
    return (
      bytes.length >= 5 &&
      bytes[0] === 0x25 && // %
      bytes[1] === 0x50 && // P
      bytes[2] === 0x44 && // D
      bytes[3] === 0x46 && // F
      bytes[4] === 0x2d    // -
    );
  }
  if (kind === 'image') {
    if (mime === 'image/png') {
      return bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
    }
    if (mime === 'image/jpeg') {
      return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    }
    if (mime === 'image/gif') {
      return bytes.length >= 4 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38;
    }
    if (mime === 'image/webp') {
      return (
        bytes.length >= 12 &&
        bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
        bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
      );
    }
    return false;
  }
  if (kind === 'docx' || kind === 'xlsx') {
    // ZIP magic bytes: PK\x03\x04
    return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 0x03 || bytes[2] === 0x05);
  }
  // Text / MD / CSV: reject obvious binary files containing NUL bytes in sample
  const sampleLen = Math.min(bytes.length, 4096);
  for (let i = 0; i < sampleLen; i++) {
    if (bytes[i] === 0x00) return false;
  }
  return true;
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

function validateZipArchiveSize(bytes: Uint8Array): void {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const minEndRecordLength = 22;
  const maxCommentLength = 0xffff;
  const searchStart = Math.max(0, bytes.length - minEndRecordLength - maxCommentLength);
  let endRecord = -1;

  for (let offset = bytes.length - minEndRecordLength; offset >= searchStart; offset--) {
    if (view.getUint32(offset, true) === 0x06054b50) {
      const commentLength = view.getUint16(offset + 20, true);
      if (offset + minEndRecordLength + commentLength <= bytes.length) {
        endRecord = offset;
        break;
      }
    }
  }
  if (endRecord < 0) throw new Error('ZIP archive directory is missing or invalid.');

  const diskNumber = view.getUint16(endRecord + 4, true);
  const directoryDisk = view.getUint16(endRecord + 6, true);
  const diskEntryCount = view.getUint16(endRecord + 8, true);
  const entryCount = view.getUint16(endRecord + 10, true);
  const directorySize = view.getUint32(endRecord + 12, true);
  const directoryOffset = view.getUint32(endRecord + 16, true);
  if (diskNumber !== 0 || directoryDisk !== 0 || diskEntryCount !== entryCount) {
    throw new Error('Multi-disk ZIP archives are not supported.');
  }
  if (entryCount === 0xffff || directorySize === 0xffffffff || directoryOffset === 0xffffffff) {
    throw new Error('ZIP64 archives are not supported for document extraction.');
  }
  if (entryCount > MAX_ZIP_ENTRIES || directoryOffset + directorySize > endRecord) {
    throw new Error('ZIP archive directory exceeds safe extraction limits.');
  }

  const directoryEnd = directoryOffset + directorySize;
  let offset = directoryOffset;
  let totalUncompressedBytes = 0;
  for (let i = 0; i < entryCount; i++) {
    if (offset + 46 > directoryEnd || view.getUint32(offset, true) !== 0x02014b50) {
      throw new Error('ZIP archive directory entry is invalid.');
    }
    const uncompressedSize = view.getUint32(offset + 24, true);
    const fileNameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    totalUncompressedBytes += uncompressedSize;
    if (totalUncompressedBytes > MAX_ZIP_UNCOMPRESSED_BYTES) {
      throw new Error('ZIP archive exceeds the 30 MB expanded extraction limit.');
    }
    offset += 46 + fileNameLength + extraLength + commentLength;
    if (offset > directoryEnd) throw new Error('ZIP archive directory entry is truncated.');
  }
}

function extractDocxText(bytes: Uint8Array): string {
  validateZipArchive(bytes);
  validateZipArchiveSize(bytes);
  const files = unzipSync(bytes);
  const docXml = files['word/document.xml'];
  if (!docXml) {
    throw new Error('DOCX archive is missing word/document.xml.');
  }
  const xml = new TextDecoder('utf-8').decode(docXml);
  const withBreaks = xml
    .replace(/<\/w:p>/g, '\n')
    .replace(/<w:tab\/>/g, '\t')
    .replace(/<w:br\/>/g, '\n')
    .replace(/<\/w:tc>/g, ' | ')
    .replace(/<\/w:tr>/g, '\n');
  const runs = [...withBreaks.matchAll(/<w:t[^>]*>([\s\S]*?)<\/w:t>|(\n|\t| \| )/g)];
  const raw = runs.map((m) => (m[1] !== undefined ? decodeXmlEntities(m[1]) : m[2] || '')).join('');
  return raw.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

function extractXlsxText(bytes: Uint8Array): string {
  validateZipArchive(bytes);
  validateZipArchiveSize(bytes);
  const files = unzipSync(bytes);
  const dec = new TextDecoder('utf-8');
  const sharedStrings: string[] = [];
  if (files['xl/sharedStrings.xml']) {
    const ssXml = dec.decode(files['xl/sharedStrings.xml']);
    for (const si of ssXml.matchAll(/<si[\s\S]*?<\/si>/g)) {
      const parts = [...si[0].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((m) => decodeXmlEntities(m[1]));
      sharedStrings.push(parts.join(''));
    }
  }
  const sheetKeys = Object.keys(files)
    .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k))
    .sort();
  if (sheetKeys.length === 0) {
    throw new Error('XLSX workbook contains no readable worksheets.');
  }
  const out: string[] = [];
  for (const key of sheetKeys.slice(0, 6)) {
    const xml = dec.decode(files[key]);
    const rows: string[] = [];
    for (const rowMatch of xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
      const cells: string[] = [];
      for (const cMatch of rowMatch[1].matchAll(/<c([^>]*)>([\s\S]*?)<\/c>/g)) {
        const attrs = cMatch[1];
        const body = cMatch[2];
        const isShared = /t="s"/.test(attrs);
        const vMatch = body.match(/<v>([\s\S]*?)<\/v>/);
        const isMatch = body.match(/<t[^>]*>([\s\S]*?)<\/t>/);
        if (vMatch) {
          cells.push(isShared ? sharedStrings[Number(vMatch[1])] ?? '' : vMatch[1]);
        } else if (isMatch) {
          cells.push(decodeXmlEntities(isMatch[1]));
        }
      }
      if (cells.some((c) => c.trim())) rows.push(cells.join(' | '));
    }
    if (rows.length > 0) {
      out.push(`--- ${key.replace('xl/worksheets/', '').replace('.xml', '')} ---\n${rows.slice(0, 200).join('\n')}`);
    }
  }
  return out.join('\n\n').trim();
}

/**
 * Pure-JS Cloudflare Workers-compatible PDF text stream extractor.
 * Extracts text from uncompressed and FlateDecode content streams.
 * Honestly returns an informative error for scanned image-only PDFs.
 */
function extractPdfTextPureJs(bytes: Uint8Array): string {
  const latin1 = new TextDecoder('latin1').decode(bytes);
  const chunks: string[] = [];

  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null;
  let count = 0;
  while ((match = streamRegex.exec(latin1)) !== null && count < 120) {
    count++;
    const rawStr = match[1];
    const startIdx = match.index;
    const header = latin1.slice(Math.max(0, startIdx - 240), startIdx);
    const isFlate = /\/FlateDecode/.test(header);
    let content = '';
    if (isFlate) {
      try {
        const sBytes = new Uint8Array(rawStr.length);
        for (let i = 0; i < rawStr.length; i++) sBytes[i] = rawStr.charCodeAt(i) & 0xff;
        const inflated = unzlibSync(sBytes);
        content = new TextDecoder('latin1').decode(inflated);
      } catch {
        continue;
      }
    } else if (/BT[\s\S]*ET/.test(rawStr)) {
      content = rawStr;
    } else {
      continue;
    }
    if (!content.includes('BT')) continue;
    for (const bt of content.matchAll(/BT([\s\S]*?)ET/g)) {
      const seg = bt[1];
      // Literal strings inside (...) Tj or [...] TJ
      for (const lit of seg.matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)/g)) {
        const decoded = lit[1]
          .replace(/\\n/g, '\n')
          .replace(/\\r/g, '\r')
          .replace(/\\t/g, '\t')
          .replace(/\\\(/g, '(')
          .replace(/\\\)/g, ')')
          .replace(/\\\\/g, '\\');
        if (decoded.trim()) chunks.push(decoded);
      }
      chunks.push('\n');
    }
  }
  return chunks.join(' ').replace(/[ \t]+/g, ' ').replace(/\n\s*\n/g, '\n').trim();
}

export function extractDocumentText(
  bytes: Uint8Array,
  kind: FileKind,
): { extractedText: string; summaryPreview: string; status: 'ok' | 'empty' | 'error'; error?: string } {
  try {
    let text = '';
    if (kind === 'text' || kind === 'csv') {
      text = new TextDecoder('utf-8').decode(bytes).trim();
    } else if (kind === 'docx') {
      text = extractDocxText(bytes);
    } else if (kind === 'xlsx') {
      text = extractXlsxText(bytes);
    } else if (kind === 'pdf') {
      text = extractPdfTextPureJs(bytes);
      if (!text || text.length < 20) {
        return {
          extractedText: '',
          summaryPreview: '',
          status: 'empty',
          error:
            'No selectable text found in this PDF (it may be a scanned/image-based PDF or use CID-encoded fonts). Upload a text-selectable PDF or use OCR ingestion.',
        };
      }
    } else if (kind === 'image') {
      return {
        extractedText: '',
        summaryPreview: 'Image uploaded to object storage.',
        status: 'ok',
      };
    }

    const capped = text.slice(0, 60_000);
    return {
      extractedText: capped,
      summaryPreview: capped.replace(/\s+/g, ' ').slice(0, 180),
      status: capped.length > 0 ? 'ok' : 'empty',
      error: capped.length === 0 ? 'No readable text could be extracted from this file.' : undefined,
    };
  } catch (err) {
    return {
      extractedText: '',
      summaryPreview: '',
      status: 'error',
      error: err instanceof Error ? err.message : 'Document extraction failed.',
    };
  }
}
