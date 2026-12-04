import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockState = vi.hoisted(() => ({
  currentUser: {
    getIdToken: vi.fn(async () => 'mock-firebase-id-token'),
  } as { getIdToken: () => Promise<string> } | null,
}));

vi.mock('../src/services/firebase', () => ({
  auth: mockState,
}));

import { apiClient } from '../src/services/apiClient.ts';

describe('apiClient.downloadDocument', () => {
  let clickedFilename = '';
  let clickedHref = '';
  let createdBlob: Blob | null = null;

  beforeEach(() => {
    mockState.currentUser = {
      getIdToken: vi.fn(async () => 'mock-firebase-id-token'),
    };
    clickedFilename = '';
    clickedHref = '';
    createdBlob = null;

    const fakeLink = {
      href: '',
      download: '',
      click: vi.fn(() => {
        clickedFilename = fakeLink.download;
        clickedHref = fakeLink.href;
      }),
    };

    vi.stubGlobal('document', {
      createElement: vi.fn(() => fakeLink),
      body: {
        appendChild: vi.fn(),
        removeChild: vi.fn(),
      },
    });

    vi.stubGlobal('URL', {
      createObjectURL: vi.fn((blob: Blob) => {
        createdBlob = blob;
        return 'blob:mock-download-url';
      }),
      revokeObjectURL: vi.fn(),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('calls GET /api/documents/:id/download with Bearer token, handles binary Blob, and uses Content-Disposition filename', async () => {
    const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);
    const fetchMock = vi.fn(async () =>
      new Response(pdfBytes, {
        status: 200,
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `attachment; filename="Anu_R_Yadav_Resume_2.pdf"; filename*=UTF-8''Anu_R_Yadav_Resume_2.pdf`,
        },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await apiClient.downloadDocument('doc_abc123', 'fallback.pdf');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('/api/documents/doc_abc123/download', {
      method: 'GET',
      headers: {
        Authorization: 'Bearer mock-firebase-id-token',
      },
    });
    expect(result.filename).toBe('Anu_R_Yadav_Resume_2.pdf');
    expect(result.blob).toBeInstanceOf(Blob);
    expect(createdBlob).toBe(result.blob);
    expect(clickedHref).toBe('blob:mock-download-url');
    expect(clickedFilename).toBe('Anu_R_Yadav_Resume_2.pdf');

    const receivedBytes = new Uint8Array(await result.blob.arrayBuffer());
    expect(Array.from(receivedBytes)).toEqual(Array.from(pdfBytes));
  });

  it('falls back to originalFilename when Content-Disposition header is absent', async () => {
    const txtBytes = new TextEncoder().encode('Hello DocuMind');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(txtBytes, {
          status: 200,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        })
      )
    );

    const result = await apiClient.downloadDocument('doc_txt_1', 'notes-final.txt');
    expect(result.filename).toBe('notes-final.txt');
    expect(clickedFilename).toBe('notes-final.txt');
  });

  it('throws clear error when unauthenticated or server returns 403/404 JSON', async () => {
    mockState.currentUser = null;
    await expect(apiClient.downloadDocument('doc_1', 'test.pdf')).rejects.toThrow(
      'You must be signed in to perform this action.'
    );

    mockState.currentUser = {
      getIdToken: vi.fn(async () => 'mock-firebase-id-token'),
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            error: 'You do not have permission to download this document.',
            message: 'You do not have permission to download this document.',
            code: 'FORBIDDEN',
          }),
          {
            status: 403,
            headers: { 'Content-Type': 'application/json' },
          }
        )
      )
    );

    await expect(apiClient.downloadDocument('doc_other', 'secret.pdf')).rejects.toThrow(
      'You do not have permission to download this document.'
    );
  });
});
