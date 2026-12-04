import { jsPDF } from 'jspdf';
import type { SavedSummaryRecord, StructuredExtractionPayload } from '../types';

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / Math.pow(1024, idx);
  return `${value.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export function formatDateShort(ms: number): string {
  return new Date(ms).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatDateTime(ms: number): string {
  return new Date(ms).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportSummaryAsTxt(summary: SavedSummaryRecord) {
  const lines = [
    `DocuMind AI — ${summary.summaryType.toUpperCase()} SUMMARY`,
    `Document: ${summary.documentName}`,
    `Generated: ${new Date(summary.createdAt).toISOString()}`,
    '',
    'KEY POINTS',
    ...summary.keyPoints.map((kp, idx) => `${idx + 1}. ${kp}`),
    '',
    'SUMMARY',
    summary.summaryContent,
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
  const safeBase = summary.documentName.replace(/[^a-zA-Z0-9._-]/g, '_');
  triggerDownload(blob, `${safeBase}_${summary.summaryType}_summary.txt`);
}

export function exportSummaryAsPdf(summary: SavedSummaryRecord) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const margin = 48;
  const maxWidth = doc.internal.pageSize.getWidth() - margin * 2;
  let y = 56;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text(`DocuMind AI — ${summary.summaryType.toUpperCase()} SUMMARY`, margin, y);
  y += 22;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(100);
  doc.text(`Document: ${summary.documentName}   |   Date: ${formatDateShort(summary.createdAt)}`, margin, y);
  y += 24;

  doc.setTextColor(20);
  if (summary.keyPoints.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text('Key Points', margin, y);
    y += 16;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10.5);
    for (const kp of summary.keyPoints) {
      const wrapped = doc.splitTextToSize(`• ${kp}`, maxWidth);
      if (y + wrapped.length * 14 > 780) {
        doc.addPage();
        y = 48;
      }
      doc.text(wrapped, margin, y);
      y += wrapped.length * 14 + 4;
    }
    y += 10;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  if (y > 740) {
    doc.addPage();
    y = 48;
  }
  doc.text('Summary', margin, y);
  y += 18;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  const bodyLines = doc.splitTextToSize(summary.summaryContent, maxWidth);
  for (const line of bodyLines) {
    if (y > 780) {
      doc.addPage();
      y = 48;
    }
    doc.text(line, margin, y);
    y += 14;
  }

  const safeBase = summary.documentName.replace(/[^a-zA-Z0-9._-]/g, '_');
  doc.save(`${safeBase}_${summary.summaryType}_summary.pdf`);
}

export function exportExtractionAsJson(documentName: string, payload: StructuredExtractionPayload) {
  const blob = new Blob([JSON.stringify({ documentName, extracted: payload }, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const safeBase = documentName.replace(/[^a-zA-Z0-9._-]/g, '_');
  triggerDownload(blob, `${safeBase}_extracted.json`);
}

function escapeCsvCell(value: string): string {
  const escaped = value.replace(/"/g, '""');
  return `"${escaped}"`;
}

export function exportExtractionAsCsv(documentName: string, payload: StructuredExtractionPayload) {
  const rows: string[] = ['Category,Value,Context,Document,Page'];
  const entries = Object.entries(payload) as Array<[string, StructuredExtractionPayload[keyof StructuredExtractionPayload]]>;
  for (const [category, items] of entries) {
    for (const item of items) {
      rows.push(
        [
          escapeCsvCell(category),
          escapeCsvCell(item.value),
          escapeCsvCell(item.context),
          escapeCsvCell(item.documentName),
          String(item.pageNumber),
        ].join(',')
      );
    }
  }
  const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8' });
  const safeBase = documentName.replace(/[^a-zA-Z0-9._-]/g, '_');
  triggerDownload(blob, `${safeBase}_extracted.csv`);
}
