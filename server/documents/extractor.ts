import mammoth from 'mammoth';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { CHAT_MODEL, generateContentWithRetry, mapGeminiError } from '../ai/client.ts';
import type { SupportedFileType } from '../storage/fileStorage.ts';
import { AppError } from '../utils/errors.ts';

export interface ExtractedPage {
  pageNumber: number;
  text: string;
}

export interface ExtractionResult {
  pages: ExtractedPage[];
  pageCount: number;
  extractionMethod: 'native' | 'ocr' | 'text';
  fullText: string;
  previewText: string;
  metadata: {
    title?: string;
    author?: string;
  };
}

function cleanExtractedText(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\u0000/g, '')
    .trim();
}

async function ocrScannedPdfWithGemini(buffer: Buffer, numPages: number): Promise<ExtractedPage[]> {
  // Gemini multimodal OCR supports PDF inlineData cleanly for scanned PDFs
  if (buffer.length > 15 * 1024 * 1024) {
    throw new AppError(
      'This appears to be a scanned PDF exceeding the 15 MB OCR limit. Please split or compress the PDF and try again.',
      400,
      'SCANNED_PDF_TOO_LARGE'
    );
  }

  try {
    const response = await generateContentWithRetry({
      model: CHAT_MODEL,
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: 'application/pdf',
              data: buffer.toString('base64'),
            },
          },
          {
            text:
              `Perform accurate OCR transcription on every readable page of this PDF (detected ${numPages} pages). ` +
              `Output the exact transcribed text prefixed by clear markers "--- PAGE <number> ---" before each page. ` +
              `If a page is blank or illegible, state "[Blank or illegible page]". Do not fabricate content.`,
          },
        ],
      },
    });

    const rawOcr = cleanExtractedText(response.text || '');
    if (!rawOcr) {
      throw new AppError(
        'Scanned PDF could not be read via OCR. No legible text was found.',
        422,
        'UNREADABLE_SCANNED_PDF'
      );
    }

    const pageBlocks = rawOcr.split(/---\s*PAGE\s+(\d+)\s*---/i);
    const pages: ExtractedPage[] = [];

    if (pageBlocks.length >= 3) {
      for (let i = 1; i < pageBlocks.length; i += 2) {
        const pageNum = Math.max(1, parseInt(pageBlocks[i], 10) || 1);
        const content = cleanExtractedText(pageBlocks[i + 1] || '');
        if (content && !content.includes('[Blank or illegible page]')) {
          pages.push({ pageNumber: pageNum, text: content });
        }
      }
    } else {
      pages.push({ pageNumber: 1, text: rawOcr });
    }

    if (pages.length === 0) {
      throw new AppError(
        'No readable text could be extracted from this scanned PDF.',
        422,
        'EMPTY_EXTRACTION'
      );
    }

    return pages;
  } catch (err) {
    throw mapGeminiError(err);
  }
}

async function extractPdf(buffer: Buffer): Promise<ExtractionResult> {
  let pdfDoc: pdfjsLib.PDFDocumentProxy;
  try {
    const loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(buffer),
      useSystemFonts: true,
      disableFontFace: true,
      verbosity: 0,
    });
    pdfDoc = await loadingTask.promise;
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    const name = typeof err === 'object' && err !== null && 'name' in err ? String((err as { name: unknown }).name) : '';
    if (name === 'PasswordException' || msg.toLowerCase().includes('password')) {
      throw new AppError(
        'This PDF is password-protected. Please unlock or remove the password before uploading.',
        422,
        'PASSWORD_PROTECTED_PDF'
      );
    }
    throw new AppError(
      'Unable to parse PDF file. The document may be corrupted or malformed.',
      422,
      'CORRUPTED_PDF'
    );
  }

  const numPages = pdfDoc.numPages;
  if (!numPages || numPages < 1) {
    throw new AppError('The PDF document contains zero pages.', 422, 'EMPTY_DOCUMENT');
  }

  const metadataResult = await pdfDoc.getMetadata().catch(() => null);
  const info = (metadataResult?.info || {}) as Record<string, unknown>;

  const pages: ExtractedPage[] = [];
  let totalChars = 0;

  for (let pageNum = 1; pageNum <= numPages; pageNum++) {
    const page = await pdfDoc.getPage(pageNum);
    const textContent = await page.getTextContent();
    const lines: string[] = [];
    let lastY: number | null = null;
    let currentLine = '';

    for (const item of textContent.items) {
      if (!('str' in item)) continue;
      const y = Array.isArray(item.transform) ? item.transform[5] : null;
      if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) {
        if (currentLine.trim()) lines.push(currentLine.trim());
        currentLine = item.str;
      } else {
        currentLine += (currentLine && !currentLine.endsWith(' ') && !item.str.startsWith(' ') ? ' ' : '') + item.str;
      }
      lastY = y;
    }
    if (currentLine.trim()) lines.push(currentLine.trim());

    const pageText = cleanExtractedText(lines.join('\n'));
    totalChars += pageText.length;
    pages.push({ pageNumber: pageNum, text: pageText });
  }

  await pdfDoc.cleanup();

  // Detect scanned PDF: very little selectable text across pages
  const nonEmptyPages = pages.filter((p) => p.text.length > 0);
  const avgCharsPerPage = totalChars / numPages;

  if (totalChars < 40 || (avgCharsPerPage < 25 && nonEmptyPages.length === 0)) {
    const ocrPages = await ocrScannedPdfWithGemini(buffer, numPages);
    const fullText = ocrPages.map((p) => p.text).join('\n\n');
    return {
      pages: ocrPages,
      pageCount: numPages,
      extractionMethod: 'ocr',
      fullText,
      previewText: fullText.slice(0, 3800),
      metadata: {
        title: typeof info.Title === 'string' ? info.Title : undefined,
        author: typeof info.Author === 'string' ? info.Author : undefined,
      },
    };
  }

  const populatedPages = pages.filter((p) => p.text.length > 0);
  if (populatedPages.length === 0) {
    throw new AppError('No readable text content found in the PDF.', 422, 'EMPTY_DOCUMENT');
  }

  const fullText = populatedPages.map((p) => `[Page ${p.pageNumber}]\n${p.text}`).join('\n\n');
  return {
    pages: populatedPages,
    pageCount: numPages,
    extractionMethod: 'native',
    fullText,
    previewText: fullText.slice(0, 3800),
    metadata: {
      title: typeof info.Title === 'string' ? info.Title : undefined,
      author: typeof info.Author === 'string' ? info.Author : undefined,
    },
  };
}

function paginateTextBlocks(text: string, charsPerPage = 2600): ExtractedPage[] {
  const explicitPages = text.split('\f').map(cleanExtractedText).filter(Boolean);
  if (explicitPages.length > 1) {
    return explicitPages.map((pageText, idx) => ({ pageNumber: idx + 1, text: pageText }));
  }

  const paragraphs = text.split(/\n{2,}/);
  const pages: ExtractedPage[] = [];
  let current = '';
  let pageNumber = 1;

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) continue;

    if (current.length + trimmed.length + 2 > charsPerPage && current.length > 0) {
      pages.push({ pageNumber, text: current.trim() });
      pageNumber += 1;
      current = trimmed;
    } else {
      current = current ? `${current}\n\n${trimmed}` : trimmed;
    }
  }

  if (current.trim()) {
    pages.push({ pageNumber, text: current.trim() });
  }

  return pages;
}

async function extractDocx(buffer: Buffer): Promise<ExtractionResult> {
  let result: { value: string };
  try {
    result = await mammoth.extractRawText({ buffer });
  } catch {
    throw new AppError(
      'Unable to parse DOCX file. The document may be corrupted or encrypted.',
      422,
      'CORRUPTED_DOCX'
    );
  }

  const cleaned = cleanExtractedText(result.value || '');
  if (!cleaned) {
    throw new AppError('The uploaded DOCX document contains no readable text.', 422, 'EMPTY_DOCUMENT');
  }

  const pages = paginateTextBlocks(cleaned);
  return {
    pages,
    pageCount: pages.length,
    extractionMethod: 'native',
    fullText: cleaned,
    previewText: cleaned.slice(0, 3800),
    metadata: {},
  };
}

async function extractTxt(buffer: Buffer): Promise<ExtractionResult> {
  const decoded = cleanExtractedText(buffer.toString('utf-8'));
  if (!decoded) {
    throw new AppError('The uploaded TXT file is empty or contains only whitespace.', 422, 'EMPTY_DOCUMENT');
  }

  const pages = paginateTextBlocks(decoded);
  return {
    pages,
    pageCount: pages.length,
    extractionMethod: 'text',
    fullText: decoded,
    previewText: decoded.slice(0, 3800),
    metadata: {},
  };
}

export async function extractDocumentContent(
  buffer: Buffer,
  fileType: SupportedFileType
): Promise<ExtractionResult> {
  switch (fileType) {
    case 'pdf':
      return extractPdf(buffer);
    case 'docx':
      return extractDocx(buffer);
    case 'txt':
      return extractTxt(buffer);
    default:
      throw new AppError('Unsupported document format.', 400, 'UNSUPPORTED_FORMAT');
  }
}
