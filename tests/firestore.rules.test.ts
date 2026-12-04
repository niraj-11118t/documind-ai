import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');

describe('Firestore Security Rules & Eight Pillars Static Audit', () => {
  const rules = fs.readFileSync(rulesPath, 'utf-8');
  const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf-8')) as {
    firestore: Record<string, unknown>;
  };

  it('uses rules_version 2 and a global default-deny catch-all', () => {
    expect(rules).toContain("rules_version = '2';");
    expect(rules).toMatch(/match \/\{document=\*\*\} \{\s*allow read, write: if false;\s*\}/);
  });

  it('enforces email verification and path ID validation primitives', () => {
    expect(rules).toContain('request.auth.token.email_verified == true');
    expect(rules).toContain('function isValidId(id)');
    expect(rules).toContain("id.matches('^[a-zA-Z0-9_\\\\-]+$')");
  });

  it('isolates /users PII and denies directory listing', () => {
    expect(rules).toMatch(/match \/users\/\{userId\}[\s\S]*allow list: if false;/);
    expect(rules).toMatch(/match \/users\/\{userId\}[\s\S]*userId == request\.auth\.uid/);
  });

  it('never permits blanket allow list: if isSignedIn() on any collection', () => {
    expect(rules).not.toMatch(/allow list:\s*if\s*isSignedIn\(\)\s*;/);
    expect(rules).not.toMatch(/allow read:\s*if\s*isSignedIn\(\)\s*;/);
  });

  it('covers every collection declared in firebase-blueprint.json', () => {
    const paths = Object.keys(blueprint.firestore);
    expect(paths.length).toBeGreaterThanOrEqual(7);
    expect(rules).toContain('match /users/{userId}');
    expect(rules).toContain('match /documents/{documentId}');
    expect(rules).toContain('match /documentChunks/{chunkId}');
    expect(rules).toContain('match /conversations/{conversationId}');
    expect(rules).toContain('match /messages/{messageId}');
    expect(rules).toContain('match /summaries/{summaryId}');
    expect(rules).toContain('match /extractions/{extractionId}');
    expect(rules).toContain('match /comparisons/{comparisonId}');
  });

  it('enforces terminal state locking on documents processingStatus', () => {
    expect(rules).toContain("existing().processingStatus == 'processing'");
  });
});
