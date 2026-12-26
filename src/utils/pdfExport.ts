import { jsPDF } from 'jspdf';
import type { ExamPaper } from '../types/paper.ts';
import { calculatePaperTotalMarks, logActivity } from '../services/paperStorage.ts';
import { getSessionToken } from '../lib/api.ts';
import { containsUrdu, sanitizeCsvOrFilename } from './textUtils.ts';

function sanitizeFilename(title: string, suffix = ''): string {
  return `${sanitizeCsvOrFilename(title, 'paper-buddy-exam')}${suffix}.pdf`;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1200);
}

function paperNeedsUrduShaping(paper: ExamPaper): boolean {
  if (paper.medium === 'Urdu') return true;
  if (containsUrdu(paper.schoolName) || containsUrdu(paper.examTitle) || containsUrdu(paper.title)) return true;
  return paper.sections.some(
    (s) =>
      containsUrdu(s.title) ||
      containsUrdu(s.instructions) ||
      s.questions.some(
        (q) =>
          containsUrdu(q.text) ||
          containsUrdu(q.correctAnswer) ||
          containsUrdu(q.answerNotes) ||
          (q.options || []).some((o) => containsUrdu(o)) ||
          (q.markingPoints || []).some((m) => containsUrdu(m)),
      ),
  );
}

async function tryServerVectorPdf(
  paper: ExamPaper,
  mode: 'paper' | 'answer_key' | 'both',
): Promise<boolean> {
  const token = getSessionToken();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const res = await fetch('/api/export/pdf', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      title: paper.title,
      schoolName: paper.schoolName,
      schoolTagline: paper.schoolTagline,
      schoolLogoDataUrl: paper.schoolLogoDataUrl,
      examTitle: paper.examTitle,
      className: paper.className,
      subject: paper.subject,
      board: paper.board,
      medium: paper.medium,
      duration: paper.duration,
      date: paper.date,
      includeStudentInfo: paper.includeStudentInfo,
      sourceLabel: paper.sourceLabel,
      mode,
      sections: paper.sections.map((s) => ({
        title: s.title,
        instructions: s.instructions,
        type: s.type,
        questions: s.questions.map((q) => ({
          type: q.type,
          text: q.text,
          options: q.options,
          correctAnswer: q.correctAnswer,
          answerNotes: q.answerNotes,
          markingPoints: q.markingPoints,
          marks: Number(q.marks) || 0,
        })),
      })),
    }),
  });

  if (!res.ok) {
    return false;
  }

  const blob = await res.blob();
  const suffix = mode === 'answer_key' ? '-answer-key' : mode === 'both' ? '-with-key' : '';
  triggerBlobDownload(blob, sanitizeFilename(paper.title, suffix));
  return true;
}

export async function exportPaperToPdf(paper: ExamPaper, includeAnswerKey = false): Promise<void> {
  const mode = includeAnswerKey ? 'both' : 'paper';
  const hasUrdu = paperNeedsUrduShaping(paper);

  // Use server-side HarfBuzz/Chromium vector PDF renderer first (mandatory for Urdu/Nastaliq shaping)
  try {
    const ok = await tryServerVectorPdf(paper, mode);
    if (ok) {
      logActivity(
        'paper_exported',
        paper.title,
        includeAnswerKey ? 'Exported A4 PDF with Answer Key' : 'Exported Student Paper A4 PDF',
      );
      return;
    }
  } catch {
    // Fall through below
  }

  if (hasUrdu) {
    throw new Error(
      'Urdu PDF export requires the server PDF rendering engine (sign in and retry, or use Print -> Save as PDF for exact Nastaliq shaping).',
    );
  }

  // Client-side monochrome Navy/Black/Charcoal jsPDF fallback for English-only papers
  exportEnglishPaperJsPdf(paper, includeAnswerKey);
  logActivity(
    'paper_exported',
    paper.title,
    includeAnswerKey ? 'Exported Student Paper PDF with Answer Key' : 'Exported Student Paper PDF',
  );
}

export async function exportAnswerKeyToPdf(paper: ExamPaper): Promise<void> {
  const hasUrdu = paperNeedsUrduShaping(paper);

  try {
    const ok = await tryServerVectorPdf(paper, 'answer_key');
    if (ok) {
      logActivity('paper_exported', paper.title, 'Exported Answer Key A4 PDF');
      return;
    }
  } catch {
    // Fall through below
  }

  if (hasUrdu) {
    throw new Error(
      'Urdu Answer Key PDF export requires the server PDF rendering engine (sign in and retry, or use Print -> Save as PDF for exact Nastaliq shaping).',
    );
  }

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = 210;
  const pageHeight = 297;
  const margin = 15;
  const contentWidth = pageWidth - margin * 2;
  renderAnswerKeyPages(doc, paper, margin, pageWidth, pageHeight, contentWidth, false);
  addPageFooters(doc, margin, pageWidth, pageHeight, 'PAPER BUDDY · Teacher Answer Key & Marking Scheme');
  doc.save(sanitizeFilename(paper.title, '-answer-key'));
  logActivity('paper_exported', paper.title, 'Exported Answer Key PDF');
}

function exportEnglishPaperJsPdf(paper: ExamPaper, includeAnswerKey: boolean): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = 210;
  const pageHeight = 297;
  const margin = 15;
  const contentWidth = pageWidth - margin * 2;
  let y = 16;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 16) {
      doc.addPage();
      y = 18;
    }
  };

  if (paper.schoolLogoDataUrl && paper.schoolLogoDataUrl.startsWith('data:image/')) {
    try {
      const fmt = paper.schoolLogoDataUrl.includes('jpeg') ? 'JPEG' : 'PNG';
      doc.addImage(paper.schoolLogoDataUrl, fmt, margin, y - 2, 16, 16);
    } catch {
      // skip invalid image format
    }
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15.5);
  doc.setTextColor(8, 9, 37);
  doc.text(paper.schoolName || 'School Name', pageWidth / 2, y + 3, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(58, 62, 76);
  if (paper.schoolTagline) {
    doc.text(paper.schoolTagline, pageWidth / 2, y + 8, { align: 'center' });
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(8, 9, 37);
  doc.text(paper.examTitle || 'Examination Paper', pageWidth / 2, y + 14.2, { align: 'center' });

  y += 19.5;
  doc.setDrawColor(8, 9, 37);
  doc.setLineWidth(0.6);
  doc.line(margin, y, pageWidth - margin, y);
  doc.setLineWidth(0.2);
  doc.line(margin, y + 1.1, pageWidth - margin, y + 1.1);
  y += 6.2;

  const totalMarks = calculatePaperTotalMarks(paper);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.2);
  doc.setTextColor(17, 19, 39);

  doc.text(`Class: ${paper.className}`, margin, y);
  doc.text(`Subject: ${paper.subject}`, margin + 54, y);
  doc.text(`Board: ${paper.board}`, margin + 122, y);
  y += 5.5;

  doc.text(`Time Allowed: ${paper.duration}`, margin, y);
  doc.text(`Date: ${paper.date}`, margin + 54, y);
  doc.setFont('helvetica', 'bold');
  doc.text(`Total Marks: ${totalMarks}`, margin + 122, y);
  y += 5.8;

  if (paper.includeStudentInfo) {
    doc.setFont('helvetica', 'normal');
    doc.text('Student Name: _________________________', margin, y + 1);
    doc.text('Roll No: ______________', margin + 94, y + 1);
    doc.text('Sec: ______', margin + 148, y + 1);
    y += 6;
  }

  doc.setDrawColor(180, 184, 194);
  doc.setLineWidth(0.25);
  doc.line(margin, y, pageWidth - margin, y);
  y += 7;

  paper.sections.forEach((sec) => {
    const secMarks = sec.questions.reduce((s, q) => s + (Number(q.marks) || 0), 0);
    ensureSpace(16);

    doc.setFillColor(242, 243, 245);
    doc.rect(margin, y - 4, contentWidth, 8, 'F');
    doc.setDrawColor(8, 9, 37);
    doc.setLineWidth(0.3);
    doc.line(margin, y - 4, pageWidth - margin, y - 4);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.2);
    doc.setTextColor(8, 9, 37);
    doc.text(sec.title, margin + 2.5, y + 1.2);
    doc.text(`(${secMarks} Marks)`, pageWidth - margin - 2.5, y + 1.2, { align: 'right' });
    y += 7.2;

    if (sec.instructions) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(8.5);
      doc.setTextColor(65, 68, 78);
      const instrLines = doc.splitTextToSize(sec.instructions, contentWidth);
      doc.text(instrLines, margin, y);
      y += instrLines.length * 4 + 2;
    }

    sec.questions.forEach((q, idx) => {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.8);
      doc.setTextColor(17, 19, 39);

      const qLabel = `Q${idx + 1}. ${q.text}`;
      const lines = doc.splitTextToSize(qLabel, contentWidth - 18);
      const letters = ['(a)', '(b)', '(c)', '(d)'];
      const colW = (contentWidth - 8) / 2;

      // Measure wrapped MCQ options accurately to prevent column overlap
      const optionRows: Array<{ left: string[]; right: string[]; rowHeight: number }> = [];
      if (q.options && q.options.length > 0) {
        for (let i = 0; i < q.options.length; i += 2) {
          const left = doc.splitTextToSize(`${letters[i] || `(${i + 1})`} ${q.options[i]}`, colW - 3);
          const right =
            q.options[i + 1] !== undefined
              ? doc.splitTextToSize(`${letters[i + 1] || `(${i + 2})`} ${q.options[i + 1]}`, colW - 3)
              : [];
          const maxLines = Math.max(left.length, right.length, 1);
          optionRows.push({ left, right, rowHeight: maxLines * 4.4 + 0.8 });
        }
      }

      const optsHeight = optionRows.reduce((s, r) => s + r.rowHeight, 0);
      const needed = lines.length * 4.8 + optsHeight + 3;
      ensureSpace(needed);

      doc.text(lines, margin, y);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(8, 9, 37);
      doc.text(`[${q.marks}]`, pageWidth - margin, y, { align: 'right' });
      y += lines.length * 4.8 + 1.2;

      if (optionRows.length > 0) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9.1);
        doc.setTextColor(40, 40, 40);
        optionRows.forEach((row) => {
          doc.text(row.left, margin + 5, y);
          if (row.right.length > 0) {
            doc.text(row.right, margin + 5 + colW + 2, y);
          }
          y += row.rowHeight;
        });
      }
      y += 2;
    });

    y += 4;
  });

  if (includeAnswerKey) {
    renderAnswerKeyPages(doc, paper, margin, pageWidth, pageHeight, contentWidth, true);
  }

  addPageFooters(doc, margin, pageWidth, pageHeight, 'PAPER BUDDY');
  doc.save(sanitizeFilename(paper.title, includeAnswerKey ? '-with-key' : ''));
}

function renderAnswerKeyPages(
  doc: jsPDF,
  paper: ExamPaper,
  margin: number,
  pageWidth: number,
  pageHeight: number,
  contentWidth: number,
  addNewPageFirst: boolean,
) {
  if (addNewPageFirst) doc.addPage();
  let y = 18;
  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 16) {
      doc.addPage();
      y = 18;
    }
  };

  const totalMarks = calculatePaperTotalMarks(paper);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14.5);
  doc.setTextColor(8, 9, 37);
  doc.text(paper.schoolName || 'School Name', pageWidth / 2, y, { align: 'center' });
  y += 6;
  doc.setFontSize(11.5);
  doc.setTextColor(40, 40, 40);
  doc.text('ANSWER KEY & MARKING SCHEME (TEACHER COPY)', pageWidth / 2, y, { align: 'center' });
  y += 6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(65, 68, 78);
  doc.text(
    `${paper.examTitle} · ${paper.className} ${paper.subject} · ${paper.board} · Total Marks: ${totalMarks}`,
    pageWidth / 2,
    y,
    { align: 'center' },
  );
  y += 5;
  doc.setDrawColor(8, 9, 37);
  doc.setLineWidth(0.5);
  doc.line(margin, y, pageWidth - margin, y);
  y += 8;

  paper.sections.forEach((sec) => {
    const secMarks = sec.questions.reduce((s, q) => s + (Number(q.marks) || 0), 0);
    ensureSpace(16);
    doc.setFillColor(242, 243, 245);
    doc.rect(margin, y - 4, contentWidth, 7.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(8, 9, 37);
    doc.text(sec.title, margin + 2.5, y + 1);
    doc.text(`(${secMarks} Marks)`, pageWidth - margin - 2.5, y + 1, { align: 'right' });
    y += 7;

    sec.questions.forEach((q, idx) => {
      const answerLine = q.correctAnswer ? `Answer: ${q.correctAnswer}` : '';
      const notesLine = q.answerNotes ? `Notes / Solution: ${q.answerNotes}` : '';
      const mpLines = (q.markingPoints || []).map((pt) => `  • ${pt}`);

      const estimatedHeight = 8 + (answerLine ? 5 : 0) + (notesLine ? 8 : 0) + mpLines.length * 4.5;
      ensureSpace(estimatedHeight);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(8, 9, 37);
      const qHead = doc.splitTextToSize(`Q${idx + 1}. ${q.text}`, contentWidth - 18);
      doc.text(qHead, margin, y);
      doc.text(`[${q.marks}m]`, pageWidth - margin, y, { align: 'right' });
      y += qHead.length * 4.4 + 0.8;

      if (answerLine) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9);
        doc.setTextColor(8, 9, 37);
        const aWrapped = doc.splitTextToSize(answerLine, contentWidth - 6);
        doc.text(aWrapped, margin + 4, y);
        y += aWrapped.length * 4.2 + 0.5;
      }

      if (notesLine) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.8);
        doc.setTextColor(40, 40, 40);
        const nWrapped = doc.splitTextToSize(notesLine, contentWidth - 6);
        doc.text(nWrapped, margin + 4, y);
        y += nWrapped.length * 4.2 + 0.5;
      }

      if (mpLines.length > 0) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(65, 68, 78);
        mpLines.forEach((line) => {
          ensureSpace(5);
          const wrapped = doc.splitTextToSize(line, contentWidth - 8);
          doc.text(wrapped, margin + 4, y);
          y += wrapped.length * 4;
        });
      }

      if (!answerLine && !notesLine && mpLines.length === 0) {
        doc.setFont('helvetica', 'italic');
        doc.setFontSize(8.5);
        doc.setTextColor(100, 104, 118);
        doc.text('No answer key note added yet.', margin + 4, y);
        y += 4.5;
      }

      y += 2.5;
    });

    y += 3;
  });
}

function addPageFooters(
  doc: jsPDF,
  margin: number,
  pageWidth: number,
  pageHeight: number,
  label: string,
) {
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(95, 99, 112);
    doc.text(label, margin, pageHeight - 8);
    doc.text(`Page ${p} of ${pages}`, pageWidth - margin, pageHeight - 8, { align: 'right' });
  }
}
