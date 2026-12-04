import { jsPDF } from 'jspdf';
import { describe, expect, it } from 'vitest';
import { chunkExtractedPages } from '../server/documents/chunker.ts';
import { extractDocumentContent } from '../server/documents/extractor.ts';
import { detectAndValidateFileType } from '../server/storage/fileStorage.ts';

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildMinimalZip(entries: Array<{ name: string; content: string }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf-8');
    const dataBuf = Buffer.from(entry.content, 'utf-8');
    const crc = crc32(dataBuf);

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8); // store
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(dataBuf.length, 18);
    local.writeUInt32LE(dataBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);

    localParts.push(local, dataBuf);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(dataBuf.length, 20);
    central.writeUInt32LE(dataBuf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);

    centralParts.push(central);
    offset += local.length + dataBuf.length;
  }

  const centralSize = centralParts.reduce((s, b) => s + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

function createRealSampleDocx(paragraphs: string[]): Buffer {
  const bodyXml = paragraphs
    .map((p) => `<w:p><w:r><w:t>${p}</w:t></w:r></w:p>`)
    .join('');
  return buildMinimalZip([
    {
      name: '[Content_Types].xml',
      content:
        '<?xml version="1.0" encoding="UTF-8"?>' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
        '</Types>',
    },
    {
      name: '_rels/.rels',
      content:
        '<?xml version="1.0" encoding="UTF-8"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
        '</Relationships>',
    },
    {
      name: 'word/document.xml',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
        `<w:body>${bodyXml}</w:body></w:document>`,
    },
  ]);
}

describe('Document Extraction & Token-Aware Chunking', () => {
  it('extracts text and exact page numbers from a real multi-page PDF', async () => {
    const doc = new jsPDF();
    doc.text('Northstar Cloud Architecture Specification Page One Revenue $8.4M', 14, 20);
    doc.addPage();
    doc.text('Northstar Security Policy Page Two Zero Trust Controls Approved Oct 2026', 14, 20);
    const pdfBuf = Buffer.from(doc.output('arraybuffer'));

    expect(detectAndValidateFileType(pdfBuf, 'spec.pdf')).toBe('pdf');
    const result = await extractDocumentContent(pdfBuf, 'pdf');
    expect(result.extractionMethod).toBe('native');
    expect(result.pageCount).toBe(2);
    expect(result.pages).toHaveLength(2);
    expect(result.pages[0].pageNumber).toBe(1);
    expect(result.pages[0].text).toContain('Northstar Cloud Architecture Specification');
    expect(result.pages[1].pageNumber).toBe(2);
    expect(result.pages[1].text).toContain('Zero Trust Controls');
  });

  it('extracts text and pages from a real DOCX file', async () => {
    const docxBuf = createRealSampleDocx([
      'Horizon Analytics Annual Review prepared by Priya Nair (priya@horizon.example).',
      'Operating margin reached 31% across 420 enterprise accounts in 2026.',
    ]);
    expect(detectAndValidateFileType(docxBuf, 'review.docx')).toBe('docx');
    const result = await extractDocumentContent(docxBuf, 'docx');
    expect(result.extractionMethod).toBe('native');
    expect(result.pageCount).toBe(1);
    expect(result.pages[0].pageNumber).toBe(1);
    expect(result.fullText).toContain('Priya Nair');
    expect(result.fullText).toContain('31%');
  });

  it('extracts text and virtual pages from valid TXT files', async () => {
    const content = 'Section 1\fSection 2 with financial metrics $1.2M';
    const result = await extractDocumentContent(Buffer.from(content, 'utf-8'), 'txt');
    expect(result.extractionMethod).toBe('text');
    expect(result.pageCount).toBe(2);
    expect(result.pages[0].pageNumber).toBe(1);
    expect(result.pages[1].pageNumber).toBe(2);
  });

  it('rejects empty whitespace-only TXT files', async () => {
    await expect(extractDocumentContent(Buffer.from('   \n\n  '), 'txt')).rejects.toThrow(/empty/i);
  });

  it('rejects corrupted PDF files cleanly without fabricating text', async () => {
    const corrupt = Buffer.from('%PDF-1.7\nnot-a-valid-xref-structure');
    await expect(extractDocumentContent(corrupt, 'pdf')).rejects.toThrow(/corrupted|malformed|Unable to parse/i);
  });

  it('rejects corrupted DOCX files cleanly', async () => {
    const corrupt = Buffer.from('PK\x03\x04corrupted_zip_payload_word/');
    await expect(extractDocumentContent(corrupt, 'docx')).rejects.toThrow(/corrupted|Unable to parse/i);
  });

  it('chunks pages with configurable size and overlap while preserving page numbers', () => {
    const sentence = 'DocuMind AI indexes enterprise documents with verifiable page citations. ';
    const longPage = sentence.repeat(50); // ~3500 chars
    const chunks = chunkExtractedPages(
      'doc_chunk_test',
      'user_1',
      [
        { pageNumber: 1, text: longPage },
        { pageNumber: 2, text: 'Short final page conclusion.' },
      ],
      { chunkSizeTokens: 300, chunkOverlapTokens: 50 }
    );

    expect(chunks.length).toBeGreaterThan(2);
    expect(chunks[0].pageNumber).toBe(1);
    expect(chunks[chunks.length - 1].pageNumber).toBe(2);
    expect(chunks.every((c) => c.documentId === 'doc_chunk_test' && c.ownerUid === 'user_1')).toBe(true);
    chunks.forEach((c, idx) => expect(c.chunkIndex).toBe(idx));
  });
});

