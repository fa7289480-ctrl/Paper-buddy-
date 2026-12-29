import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  ImageRun,
  Packer,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import type { ExamPaper } from '../types/paper.ts';
import { calculatePaperTotalMarks, logActivity } from '../services/paperStorage.ts';
import { containsUrdu, sanitizeCsvOrFilename } from './textUtils.ts';

function sanitizeFilename(title: string, suffix = ''): string {
  return `${sanitizeCsvOrFilename(title, 'paper-buddy-exam')}${suffix}.docx`;
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const A4_PAGE = {
  size: {
    width: 11906, // 210mm in twips
    height: 16838, // 297mm in twips
  },
  margin: {
    top: 850,
    bottom: 850,
    left: 900,
    right: 900,
  },
};

const NO_BORDER = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
const NO_BORDERS = { top: NO_BORDER, bottom: NO_BORDER, left: NO_BORDER, right: NO_BORDER };

const FONT_CONFIG = {
  ascii: 'Calibri',
  hAnsi: 'Calibri',
  cs: 'Noto Nastaliq Urdu',
  eastAsia: 'Noto Nastaliq Urdu',
};

function makeRun(
  text: string,
  opts: { bold?: boolean; italics?: boolean; size?: number; color?: string; rtl?: boolean } = {},
): TextRun {
  const runRtl = opts.rtl ?? containsUrdu(text);
  return new TextRun({
    text,
    bold: opts.bold,
    italics: opts.italics,
    size: opts.size ?? 20,
    color: opts.color ?? '000000',
    rightToLeft: runRtl,
    font: FONT_CONFIG,
  });
}

function decodeLogoBytes(dataUrl?: string): { data: Uint8Array; type: 'png' | 'jpg' } | null {
  if (!dataUrl) return null;
  const match = dataUrl.match(/^data:image\/(png|jpeg|jpg);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return null;
  try {
    const bin = atob(match[2]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return { data: bytes, type: match[1] === 'png' ? 'png' : 'jpg' };
  } catch {
    return null;
  }
}

function makeMetadataCell(label: string, value: string, isRtl: boolean): TableCell {
  return new TableCell({
    borders: {
      top: NO_BORDER,
      bottom: { style: BorderStyle.SINGLE, size: 4, color: '000000' },
      left: NO_BORDER,
      right: NO_BORDER,
    },
    margins: { top: 80, bottom: 80, left: 60, right: 60 },
    children: [
      new Paragraph({
        bidirectional: isRtl,
        alignment: isRtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
        children: [
          makeRun(`${label}: `, { bold: true, size: 19, color: '000000', rtl: isRtl }),
          makeRun(value, { size: 19, color: '000000', rtl: containsUrdu(value) || isRtl }),
        ],
      }),
    ],
  });
}

function paperIsRtl(paper: ExamPaper): boolean {
  return (
    paper.medium === 'Urdu' ||
    containsUrdu(paper.examTitle) ||
    paper.sections.some((s) => containsUrdu(s.title) || s.questions.some((q) => containsUrdu(q.text)))
  );
}

export async function exportPaperToDocx(paper: ExamPaper): Promise<void> {
  const isRtl = paperIsRtl(paper);
  const totalMarks = calculatePaperTotalMarks(paper);
  const logoDecoded = decodeLogoBytes(paper.schoolLogoDataUrl);

  const children: Array<Paragraph | Table> = [];

  if (logoDecoded) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 60 },
        children: [
          new ImageRun({
            data: logoDecoded.data,
            type: logoDecoded.type,
            transformation: { width: 58, height: 58 },
          }),
        ],
      }),
    );
  }

  children.push(
    new Paragraph({
      bidirectional: isRtl,
      alignment: AlignmentType.CENTER,
      spacing: { after: 60 },
      children: [makeRun(paper.schoolName || 'School Name', { bold: true, size: 32, color: '000000', rtl: containsUrdu(paper.schoolName) || isRtl })],
    }),
  );

  if (paper.schoolTagline) {
    children.push(
      new Paragraph({
        bidirectional: isRtl,
        alignment: AlignmentType.CENTER,
        spacing: { after: 60 },
        children: [makeRun(paper.schoolTagline, { size: 19, color: '000000', rtl: containsUrdu(paper.schoolTagline) || isRtl })],
      }),
    );
  }

  children.push(
    new Paragraph({
      bidirectional: isRtl,
      alignment: AlignmentType.CENTER,
      spacing: { after: 140 },
      border: { bottom: { style: BorderStyle.DOUBLE, size: 8, color: '000000' } },
      children: [makeRun(paper.examTitle || 'Examination Paper', { bold: true, size: 24, color: '000000', rtl: containsUrdu(paper.examTitle) || isRtl })],
    }),
  );

  const labels = isRtl
    ? {
        class: 'جماعت',
        subject: 'مضمون',
        board: 'بورڈ',
        time: 'وقت',
        date: 'تاریخ',
        totalMarks: 'کل نمبر',
        student: 'نام طالب علم: ________________________   رول نمبر: ______________   سیکشن: _______',
        marksWord: 'نمبر',
      }
    : {
        class: 'Class',
        subject: 'Subject',
        board: 'Board',
        time: 'Time Allowed',
        date: 'Date',
        totalMarks: 'Total Marks',
        student: 'Student Name: ________________________   Roll No: ______________   Section: _______',
        marksWord: 'Marks',
      };

  // Metadata table
  children.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      visuallyRightToLeft: isRtl,
      rows: [
        new TableRow({
          cantSplit: true,
          children: [
            makeMetadataCell(labels.class, paper.className, isRtl),
            makeMetadataCell(labels.subject, paper.subject, isRtl),
            makeMetadataCell(labels.board, paper.board, isRtl),
          ],
        }),
        new TableRow({
          cantSplit: true,
          children: [
            makeMetadataCell(labels.time, paper.duration, isRtl),
            makeMetadataCell(labels.date, paper.date, isRtl),
            makeMetadataCell(labels.totalMarks, String(totalMarks), isRtl),
          ],
        }),
      ],
    }),
  );

  if (paper.includeStudentInfo) {
    children.push(
      new Paragraph({
        bidirectional: isRtl,
        alignment: isRtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
        spacing: { before: 120, after: 160 },
        children: [makeRun(labels.student, { bold: true, size: 19, color: '000000', rtl: isRtl })],
      }),
    );
  }

  const letters = isRtl ? ['(الف)', '(ب)', '(ج)', '(د)'] : ['(a)', '(b)', '(c)', '(d)'];

  paper.sections.forEach((sec) => {
    const secMarks = sec.questions.reduce((s, q) => s + (Number(q.marks) || 0), 0);
    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        visuallyRightToLeft: isRtl,
        rows: [
          new TableRow({
            cantSplit: true,
            children: [
              new TableCell({
                shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'FFFFFF' },
                borders: {
                  top: { style: BorderStyle.SINGLE, size: 6, color: '000000' },
                  bottom: { style: BorderStyle.SINGLE, size: 4, color: '000000' },
                  left: NO_BORDER,
                  right: NO_BORDER,
                },
                margins: { top: 80, bottom: 80, left: 100, right: 100 },
                children: [
                  new Paragraph({
                    keepNext: true,
                    bidirectional: isRtl,
                    alignment: isRtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
                    children: [makeRun(sec.title, { bold: true, size: 22, color: '000000', rtl: containsUrdu(sec.title) || isRtl })],
                  }),
                ],
              }),
              new TableCell({
                width: { size: 20, type: WidthType.PERCENTAGE },
                shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'FFFFFF' },
                borders: {
                  top: { style: BorderStyle.SINGLE, size: 6, color: '000000' },
                  bottom: { style: BorderStyle.SINGLE, size: 4, color: '000000' },
                  left: NO_BORDER,
                  right: NO_BORDER,
                },
                margins: { top: 80, bottom: 80, left: 60, right: 100 },
                children: [
                  new Paragraph({
                    keepNext: true,
                    alignment: isRtl ? AlignmentType.LEFT : AlignmentType.RIGHT,
                    children: [makeRun(`(${secMarks} ${labels.marksWord})`, { bold: true, size: 20, color: '000000', rtl: isRtl })],
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    );

    if (sec.instructions) {
      children.push(
        new Paragraph({
          keepNext: true,
          bidirectional: isRtl,
          alignment: isRtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
          spacing: { before: 60, after: 80 },
          children: [makeRun(sec.instructions, { italics: !isRtl, size: 18, color: '000000', rtl: containsUrdu(sec.instructions) || isRtl })],
        }),
      );
    }

    sec.questions.forEach((q, idx) => {
      const qRtl = containsUrdu(q.text) || isRtl;
      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          visuallyRightToLeft: qRtl,
          rows: [
            new TableRow({
              cantSplit: true,
              children: [
                new TableCell({
                  borders: NO_BORDERS,
                  margins: { top: 60, bottom: 20, left: 0, right: 60 },
                  children: [
                    new Paragraph({
                      bidirectional: qRtl,
                      alignment: qRtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
                      children: [
                        makeRun(qRtl ? `سوال ${idx + 1}: ` : `Q${idx + 1}. `, { bold: true, size: 21, color: '000000', rtl: qRtl }),
                        makeRun(q.text, { size: 21, color: '000000', rtl: qRtl }),
                      ],
                    }),
                  ],
                }),
                new TableCell({
                  width: { size: 10, type: WidthType.PERCENTAGE },
                  borders: NO_BORDERS,
                  margins: { top: 60, bottom: 20, left: 0, right: 0 },
                  children: [
                    new Paragraph({
                      alignment: qRtl ? AlignmentType.LEFT : AlignmentType.RIGHT,
                      children: [makeRun(`[${q.marks}]`, { bold: true, size: 19, color: '000000', rtl: false })],
                    }),
                  ],
                }),
              ],
            }),
          ],
        }),
      );

      if (q.options && q.options.length > 0) {
        const optionRows: TableRow[] = [];
        for (let oi = 0; oi < q.options.length; oi += 2) {
          const leftOpt = q.options[oi];
          const rightOpt = q.options[oi + 1];
          optionRows.push(
            new TableRow({
              cantSplit: true,
              children: [
                new TableCell({
                  width: { size: 50, type: WidthType.PERCENTAGE },
                  borders: NO_BORDERS,
                  margins: { top: 20, bottom: 20, left: 160, right: 100 },
                  children: [
                    new Paragraph({
                      bidirectional: qRtl,
                      alignment: qRtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
                      children: [
                        makeRun(`${letters[oi] || `(${oi + 1})`} `, { bold: true, size: 19, color: '000000', rtl: qRtl }),
                        makeRun(leftOpt, { size: 19, color: '000000', rtl: containsUrdu(leftOpt) || qRtl }),
                      ],
                    }),
                  ],
                }),
                new TableCell({
                  width: { size: 50, type: WidthType.PERCENTAGE },
                  borders: NO_BORDERS,
                  margins: { top: 20, bottom: 20, left: 100, right: 160 },
                  children: [
                    new Paragraph({
                      bidirectional: qRtl,
                      alignment: qRtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
                      children: rightOpt
                        ? [
                            makeRun(`${letters[oi + 1] || `(${oi + 2})`} `, { bold: true, size: 19, color: '000000', rtl: qRtl }),
                            makeRun(rightOpt, { size: 19, color: '000000', rtl: containsUrdu(rightOpt) || qRtl }),
                          ]
                        : [],
                    }),
                  ],
                }),
              ],
            }),
          );
        }
        children.push(
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            visuallyRightToLeft: qRtl,
            rows: optionRows,
          }),
        );
      } else {
        children.push(new Paragraph({ spacing: { after: 80 }, children: [] }));
      }
    });
  });

  const doc = new Document({
    sections: [
      {
        properties: { page: A4_PAGE },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  makeRun('PAPER BUDDY  ·  Page ', { size: 16, color: '000000', rtl: false }),
                  new TextRun({ children: [PageNumber.CURRENT], size: 16, color: '000000' }),
                  makeRun(' of ', { size: 16, color: '000000', rtl: false }),
                  new TextRun({ children: [PageNumber.TOTAL_PAGES], size: 16, color: '000000' }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  triggerDownload(blob, sanitizeFilename(paper.title));
  logActivity('paper_exported', paper.title, 'Exported Student Paper DOCX');
}

export async function exportAnswerKeyToDocx(paper: ExamPaper): Promise<void> {
  const isRtl = paperIsRtl(paper);
  const totalMarks = calculatePaperTotalMarks(paper);
  const heading = isRtl
    ? 'جوابی کلید اور مارکنگ اسکیم (نسخہ برائے استاد)'
    : 'ANSWER KEY & MARKING SCHEME (TEACHER COPY)';

  const children: Array<Paragraph | Table> = [
    new Paragraph({
      bidirectional: isRtl,
      alignment: AlignmentType.CENTER,
      spacing: { after: 60 },
      children: [makeRun(paper.schoolName || 'School Name', { bold: true, size: 30, color: '000000', rtl: containsUrdu(paper.schoolName) || isRtl })],
    }),
    new Paragraph({
      bidirectional: isRtl,
      alignment: AlignmentType.CENTER,
      spacing: { after: 60 },
      children: [makeRun(heading, { bold: true, size: 23, color: '000000', rtl: isRtl })],
    }),
    new Paragraph({
      bidirectional: isRtl,
      alignment: AlignmentType.CENTER,
      spacing: { after: 160 },
      border: { bottom: { style: BorderStyle.DOUBLE, size: 8, color: '000000' } },
      children: [
        makeRun(
          `${paper.examTitle}  ·  ${paper.className} ${paper.subject}  ·  ${paper.board}  ·  ${isRtl ? `کل نمبر: ${totalMarks}` : `Total Marks: ${totalMarks}`}`,
          { size: 19, color: '000000', rtl: isRtl },
        ),
      ],
    }),
  ];

  paper.sections.forEach((sec) => {
    const secMarks = sec.questions.reduce((s, q) => s + (Number(q.marks) || 0), 0);
    children.push(
      new Paragraph({
        keepNext: true,
        bidirectional: isRtl,
        alignment: isRtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
        shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'FFFFFF' },
        spacing: { before: 140, after: 80 },
        children: [
          makeRun(`${sec.title}  `, { bold: true, size: 21, color: '000000', rtl: containsUrdu(sec.title) || isRtl }),
          makeRun(`(${secMarks} ${isRtl ? 'نمبر' : 'Marks'})`, { bold: true, size: 19, color: '000000', rtl: isRtl }),
        ],
      }),
    );

    sec.questions.forEach((q, idx) => {
      const qRtl = containsUrdu(q.text) || isRtl;
      children.push(
        new Paragraph({
          keepNext: true,
          bidirectional: qRtl,
          alignment: qRtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
          spacing: { before: 60, after: 30 },
          children: [
            makeRun(qRtl ? `سوال ${idx + 1}: ` : `Q${idx + 1}. `, { bold: true, size: 20, color: '000000', rtl: qRtl }),
            makeRun(`${q.text} `, { bold: true, size: 20, color: '000000', rtl: qRtl }),
            makeRun(`[${q.marks}m]`, { bold: true, size: 18, color: '000000', rtl: false }),
          ],
        }),
      );

      if (q.correctAnswer) {
        children.push(
          new Paragraph({
            bidirectional: qRtl,
            alignment: qRtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
            indent: qRtl ? { right: 260 } : { left: 260 },
            spacing: { after: 20 },
            children: [
              makeRun(isRtl ? 'درست جواب: ' : 'Answer: ', { bold: true, size: 19, color: '000000', rtl: isRtl }),
              makeRun(q.correctAnswer, { size: 19, color: '000000', rtl: containsUrdu(q.correctAnswer) || qRtl }),
            ],
          }),
        );
      }

      if (q.answerNotes) {
        children.push(
          new Paragraph({
            bidirectional: qRtl,
            alignment: qRtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
            indent: qRtl ? { right: 260 } : { left: 260 },
            spacing: { after: 20 },
            children: [
              makeRun(isRtl ? 'وضاحت / حل: ' : 'Solution / Notes: ', { bold: true, size: 18, color: '000000', rtl: isRtl }),
              makeRun(q.answerNotes, { size: 18, color: '000000', rtl: containsUrdu(q.answerNotes) || qRtl }),
            ],
          }),
        );
      }

      (q.markingPoints || []).forEach((pt) => {
        children.push(
          new Paragraph({
            bidirectional: qRtl,
            alignment: qRtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
            indent: qRtl ? { right: 420 } : { left: 420 },
            spacing: { after: 15 },
            children: [makeRun(`• ${pt}`, { size: 18, color: '000000', rtl: containsUrdu(pt) || qRtl })],
          }),
        );
      });
    });
  });

  const doc = new Document({
    sections: [
      {
        properties: { page: A4_PAGE },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  makeRun('PAPER BUDDY · Teacher Answer Key  ·  Page ', { size: 16, color: '000000', rtl: false }),
                  new TextRun({ children: [PageNumber.CURRENT], size: 16, color: '000000' }),
                  makeRun(' of ', { size: 16, color: '000000', rtl: false }),
                  new TextRun({ children: [PageNumber.TOTAL_PAGES], size: 16, color: '000000' }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  triggerDownload(blob, sanitizeFilename(paper.title, '-answer-key'));
  logActivity('paper_exported', paper.title, 'Exported Answer Key DOCX');
}
