const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_DIRECTORY_SIGNATURE = 0x02014b50;
const LOCAL_FILE_SIGNATURE = 0x04034b50;
const MAX_ENTRIES = 1000;
const MAX_CENTRAL_DIRECTORY_BYTES = 1024 * 1024;
const MAX_ENTRY_UNCOMPRESSED_BYTES = 32 * 1024 * 1024;
const MAX_TOTAL_UNCOMPRESSED_BYTES = 60 * 1024 * 1024;
const MAX_COMPRESSION_RATIO = 200;

export function validateZipArchive(bytes: Uint8Array): void {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const firstPossibleEocd = Math.max(0, bytes.byteLength - 22 - 0xffff);
  let eocdOffset = -1;

  for (let offset = bytes.byteLength - 22; offset >= firstPossibleEocd; offset--) {
    if (view.getUint32(offset, true) === EOCD_SIGNATURE) {
      eocdOffset = offset;
      break;
    }
  }
  if (eocdOffset < 0 || eocdOffset + 22 > bytes.byteLength) {
    throw new Error('Malformed ZIP archive: end record not found.');
  }

  const diskNumber = view.getUint16(eocdOffset + 4, true);
  const directoryDisk = view.getUint16(eocdOffset + 6, true);
  const entriesOnDisk = view.getUint16(eocdOffset + 8, true);
  const entryCount = view.getUint16(eocdOffset + 10, true);
  const directoryBytes = view.getUint32(eocdOffset + 12, true);
  const directoryOffset = view.getUint32(eocdOffset + 16, true);
  const commentLength = view.getUint16(eocdOffset + 20, true);

  if (
    eocdOffset + 22 + commentLength !== bytes.byteLength ||
    diskNumber !== 0 ||
    directoryDisk !== 0 ||
    entriesOnDisk !== entryCount ||
    entryCount === 0 ||
    entryCount === 0xffff ||
    directoryBytes === 0xffffffff ||
    directoryOffset === 0xffffffff ||
    entryCount > MAX_ENTRIES ||
    directoryBytes > MAX_CENTRAL_DIRECTORY_BYTES ||
    directoryOffset + directoryBytes > eocdOffset
  ) {
    throw new Error('Unsupported or malformed ZIP archive.');
  }

  const names = new Set<string>();
  const dataRanges: Array<{ start: number; end: number }> = [];
  let totalUncompressedBytes = 0;
  let offset = directoryOffset;
  const directoryEnd = directoryOffset + directoryBytes;

  for (let index = 0; index < entryCount; index++) {
    if (offset + 46 > directoryEnd || view.getUint32(offset, true) !== CENTRAL_DIRECTORY_SIGNATURE) {
      throw new Error('Malformed ZIP archive: invalid directory entry.');
    }

    const madeByPlatform = view.getUint8(offset + 5);
    const flags = view.getUint16(offset + 8, true);
    const compressionMethod = view.getUint16(offset + 10, true);
    const compressedBytes = view.getUint32(offset + 20, true);
    const uncompressedBytes = view.getUint32(offset + 24, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const entryCommentLength = view.getUint16(offset + 32, true);
    const startDisk = view.getUint16(offset + 34, true);
    const externalAttributes = view.getUint32(offset + 38, true);
    const localHeaderOffset = view.getUint32(offset + 42, true);
    const entryEnd = offset + 46 + nameLength + extraLength + entryCommentLength;

    if (
      entryEnd > directoryEnd ||
      startDisk !== 0 ||
      compressedBytes === 0xffffffff ||
      uncompressedBytes === 0xffffffff ||
      localHeaderOffset === 0xffffffff ||
      (flags & 0x2041) !== 0 ||
      (compressionMethod !== 0 && compressionMethod !== 8) ||
      uncompressedBytes > MAX_ENTRY_UNCOMPRESSED_BYTES
    ) {
      throw new Error('Unsupported or unsafe ZIP entry.');
    }

    let name: string;
    try {
      name = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
    } catch {
      throw new Error('Malformed ZIP archive: invalid entry name.');
    }
    const normalizedName = name.replace(/\\/g, '/');
    const pathParts = normalizedName.split('/');
    if (
      !normalizedName ||
      normalizedName.startsWith('/') ||
      /^[a-zA-Z]:/.test(normalizedName) ||
      normalizedName.includes('\0') ||
      pathParts.some((part) => part === '..') ||
      names.has(normalizedName.toLowerCase())
    ) {
      throw new Error('Unsafe or duplicate ZIP entry path.');
    }
    names.add(normalizedName.toLowerCase());

    if (madeByPlatform === 3) {
      const unixMode = (externalAttributes >>> 16) & 0xf000;
      if (unixMode === 0xa000) {
        throw new Error('ZIP archives containing symbolic links are not supported.');
      }
    }

    totalUncompressedBytes += uncompressedBytes;
    if (totalUncompressedBytes > MAX_TOTAL_UNCOMPRESSED_BYTES) {
      throw new Error('ZIP archive expands beyond the allowed size.');
    }
    if (
      uncompressedBytes > 1024 * 1024 &&
      uncompressedBytes / Math.max(compressedBytes, 1) > MAX_COMPRESSION_RATIO
    ) {
      throw new Error('ZIP archive has an unsafe compression ratio.');
    }

    if (localHeaderOffset + 30 > directoryOffset || view.getUint32(localHeaderOffset, true) !== LOCAL_FILE_SIGNATURE) {
      throw new Error('Malformed ZIP archive: local file header not found.');
    }
    const localNameLength = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLength = view.getUint16(localHeaderOffset + 28, true);
    const localNameEnd = localHeaderOffset + 30 + localNameLength;
    const dataStart = localNameEnd + localExtraLength;
    const dataEnd = dataStart + compressedBytes;
    let localName: string;
    try {
      localName = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(localHeaderOffset + 30, localNameEnd));
    } catch {
      throw new Error('Malformed ZIP archive: invalid local entry name.');
    }
    if (localName !== name || dataStart > directoryOffset || dataEnd > directoryOffset) {
      throw new Error('Malformed ZIP archive: local and central entries disagree.');
    }
    dataRanges.push({ start: localHeaderOffset, end: dataEnd });
    offset = entryEnd;
  }

  if (offset !== directoryEnd) {
    throw new Error('Malformed ZIP archive: directory length mismatch.');
  }

  dataRanges.sort((a, b) => a.start - b.start);
  for (let index = 1; index < dataRanges.length; index++) {
    if (dataRanges[index].start < dataRanges[index - 1].end) {
      throw new Error('Malformed ZIP archive: overlapping file entries.');
    }
  }
}
