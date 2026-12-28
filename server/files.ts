import fs from 'node:fs';
import path from 'node:path';
import mammoth from 'mammoth';
import { extractDocumentText } from '../cloudflare/src/files.ts';
import type { UploadedFileRecord } from './types.ts';
import { resolveSafeChildPath, UPLOADS_DIR } from './db.ts';
import { MalwareScanError, requireCleanUpload } from '../shared/malwareScan.ts';
import { validateZipArchive } from '../shared/zipSafety.ts';

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_EXTRACTED_CHARS = 60_000;

export async function scanUploadedBytes(
  bytes: Uint8Array,
  filename: string,
  mimeType: string,
): Promise<void> {
  const rawUrl = process.env['MALWARE_SCANNER_URL']?.trim();
  const token = process.env['MALWARE_SCANNER_TOKEN']?.trim();
  if (!rawUrl || !token) {
    await requireCleanUpload(undefined, token, { bytes, filename, mimeType });
    return;
  }

  let endpoint: URL;
  try {
    endpoint = new URL(rawUrl);
  } catch {
    throw new MalwareScanError('File scanning is not configured correctly. Uploads are disabled.', 503);
  }
  const localHttpAllowed =
    process.env['NODE_ENV'] !== 'production' &&
    endpoint.protocol === 'http:' &&
    ['localhost', '127.0.0.1', '::1'].includes(endpoint.hostname);
  if (endpoint.protocol !== 'https:' && !localHttpAllowed) {
    throw new MalwareScanError('File scanning is not configured securely. Uploads are disabled.', 503);
  }

  await requireCleanUpload(
    ({ bytes: scanBytes, headers, signal }) => {
      const body = new ArrayBuffer(scanBytes.byteLength);
      new Uint8Array(body).set(scanBytes);
      return fetch(endpoint, { method: 'POST', headers, body, signal });
    },
    token,
    { bytes, filename, mimeType },
  );
}

export const ALLOWED_EXTENSIONS: Record<string, UploadedFileRecord['kind']> = {
  '.pdf': 'pdf',
  '.txt': 'text',
  '.md': 'text',
  '.json': 'text',
  '.csv': 'csv',
  '.docx': 'docx',
  '.xlsx': 'xlsx',
  '.png': 'image',
  '.jpg': 'image',
  '.jpeg': 'image',
  '.webp': 'image',
  '.gif': 'image',
};

const MIME_BY_EXT: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.json': 'application/json',
  '.csv': 'text/csv',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

export function classifyUploadedFile(originalName: string, reportedMime: string): {
  kind: UploadedFileRecord['kind'];
  mimeType: string;
  safeOriginalName: string;
} | null {
  const safeOriginalName = path.basename(originalName).replace(/[^\w.\- ()]/g, '_').slice(0, 180) || 'document';
  const ext = path.extname(safeOriginalName).toLowerCase();
  const kind = ALLOWED_EXTENSIONS[ext];
  if (!kind) return null;
  const canonicalMime = MIME_BY_EXT[ext] || reportedMime || 'application/octet-stream';
  return { kind, mimeType: canonicalMime, safeOriginalName };
}

export async function verifyFileMagicBytes(filePath: string, ext: string): Promise<boolean> {
  const normalizedExt = ext.toLowerCase();
  if (['.txt', '.md', '.json', '.csv'].includes(normalizedExt)) {
    return true;
  }
  const fd = await fs.promises.open(filePath, 'r');
  try {
    const header = Buffer.alloc(16);
    const { bytesRead } = await fd.read(header, 0, 16, 0);
    if (bytesRead < 4) return false;
    if (normalizedExt === '.pdf') {
      return header.subarray(0, 5).toString('ascii') === '%PDF-';
    }
    if (normalizedExt === '.png') {
      return header[0] === 0x89 && header[1] === 0x50 && header[2] === 0x4e && header[3] === 0x47;
    }
    if (normalizedExt === '.jpg' || normalizedExt === '.jpeg') {
      return header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
    }
    if (normalizedExt === '.gif') {
      const sig = header.subarray(0, 6).toString('ascii');
      return sig === 'GIF87a' || sig === 'GIF89a';
    }
    if (normalizedExt === '.webp') {
      return header.subarray(0, 4).toString('ascii') === 'RIFF' && header.subarray(8, 12).toString('ascii') === 'WEBP';
    }
    if (normalizedExt === '.docx' || normalizedExt === '.xlsx') {
      // OOXML documents are ZIP archives starting with PK\x03\x04
      return header[0] === 0x50 && header[1] === 0x4b && (header[2] === 0x03 || header[2] === 0x05 || header[2] === 0x07);
    }
    return false;
  } finally {
    await fd.close();
  }
}

export async function extractFileContent(
  filePath: string,
  kind: UploadedFileRecord['kind'],
): Promise<{ extractedText?: string; summaryPreview?: string }> {
  if (kind === 'image') {
    return { summaryPreview: 'Image ready for visual analysis with Gemini.' };
  }
  if (kind === 'pdf') {
    return { summaryPreview: 'PDF document ready for native multimodal analysis.' };
  }
  if (kind === 'text' || kind === 'csv') {
    const raw = await fs.promises.readFile(filePath, 'utf-8');
    const trimmed = raw.slice(0, MAX_EXTRACTED_CHARS);
    return {
      extractedText: trimmed,
      summaryPreview: trimmed.replace(/\s+/g, ' ').trim().slice(0, 220),
    };
  }
  if (kind === 'docx') {
    const buffer = await fs.promises.readFile(filePath);
    validateZipArchive(new Uint8Array(buffer));
    const result = await mammoth.extractRawText({ buffer: Buffer.from(buffer) });
    const trimmed = (result.value || '').slice(0, MAX_EXTRACTED_CHARS);
    return {
      extractedText: trimmed,
      summaryPreview: trimmed.replace(/\s+/g, ' ').trim().slice(0, 220),
    };
  }
  if (kind === 'xlsx') {
    const workbook = new ExcelJS.Workbook();
    const buffer = await fs.promises.readFile(filePath);
    validateZipArchive(new Uint8Array(buffer));
    // ExcelJS's Buffer declaration is incompatible with Node's generic Buffer type.
    await workbook.xlsx.load(Buffer.from(buffer) as unknown as Parameters<typeof workbook.xlsx.load>[0]);
    const chunks: string[] = [];
    let totalLen = 0;
    workbook.eachSheet((sheet) => {
      if (totalLen >= MAX_EXTRACTED_CHARS) return;
      const header = `--- Sheet: ${sheet.name} ---\n`;
      chunks.push(header);
      totalLen += header.length;
      sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
        if (totalLen >= MAX_EXTRACTED_CHARS || rowNumber > 500) return;
        const vals = Array.isArray(row.values)
          ? row.values
              .slice(1)
              .map((cell) => {
                if (cell === null || cell === undefined) return '';
                if (typeof cell === 'object' && 'text' in cell) return String((cell as { text: unknown }).text ?? '');
                if (typeof cell === 'object' && 'result' in cell) return String((cell as { result: unknown }).result ?? '');
                return String(cell);
              })
              .join(' | ')
          : '';
        const line = `R${rowNumber}: ${vals}\n`;
        chunks.push(line);
        totalLen += line.length;
      });
    });
    const combined = chunks.join('').slice(0, MAX_EXTRACTED_CHARS);
    const bytes = new Uint8Array(await fs.promises.readFile(filePath));
    const result = extractDocumentText(bytes, 'xlsx');
    if (result.status === 'error') throw new Error(result.error || 'Could not extract XLSX contents.');
    const combined = result.extractedText.slice(0, MAX_EXTRACTED_CHARS);
    return {
      extractedText: combined,
      summaryPreview: combined.replace(/\s+/g, ' ').trim().slice(0, 220),
    };
  }
  return {};
}

export async function readFileAsBase64(storedName: string): Promise<string> {
  const safePath = resolveSafeChildPath(UPLOADS_DIR, storedName);
  const buffer = await fs.promises.readFile(safePath);
  return buffer.toString('base64');
}
