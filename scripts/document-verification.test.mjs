import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createVerificationEnvelope,
  fileSignatureError,
  parseMoneyToCents,
  reconcileStatement,
  routePdfPage,
  sha256Hex,
} from '../public/assets/document-verification.mjs';

const bytes = values => new Uint8Array(values);

test('accepts known file signatures and rejects mismatched formats', () => {
  assert.equal(fileSignatureError('statement.pdf', bytes([0x25, 0x50, 0x44, 0x46, 0x2d])), '');
  assert.equal(fileSignatureError('photo.png', bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), '');
  assert.equal(fileSignatureError('photo.jpg', bytes([0xff, 0xd8, 0xff])), '');
  assert.equal(fileSignatureError('photo.webp', bytes([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])), '');
  assert.equal(fileSignatureError('sheet.xlsx', bytes([0x50, 0x4b, 0x03, 0x04])), '');
  assert.equal(fileSignatureError('sheet.xls', bytes([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])), '');
  assert.equal(fileSignatureError('letter.docx', bytes([0x50, 0x4b, 0x03, 0x04])), '');
  assert.equal(fileSignatureError('photo.heic', bytes([0, 0, 0, 0, 0x66, 0x74, 0x79, 0x70])), '');
  assert.equal(fileSignatureError('photo.heif', bytes([0, 0, 0, 0, 0x66, 0x74, 0x79, 0x70])), '');
  assert.match(fileSignatureError('fake.pdf', new TextEncoder().encode('<!doctype html>')), /not an accepted document format/);
  assert.match(fileSignatureError('fake.pdf', new TextEncoder().encode(' \n\uFEFF<html>')), /not an accepted document format/);
  assert.match(fileSignatureError('fake.pdf', bytes([0x4d, 0x5a])), /not an accepted document format/);
  assert.match(fileSignatureError('fake.pdf', bytes([0x25, 0x50, 0x44, 0x46])), /PDF signature/);
  assert.match(fileSignatureError('fake.xlsx', bytes([0x4d, 0x5a])), /not an accepted document format/);
  assert.match(fileSignatureError('fake.csv', bytes([0x7f, 0x45, 0x4c, 0x46])), /not an accepted document format/);
});

test('normalizes exact money strings into integer cents', () => {
  assert.equal(parseMoneyToCents('$1,234.56'), 123456);
  assert.equal(parseMoneyToCents('(1,234.56)'), -123456);
  assert.equal(parseMoneyToCents('1,234.56-'), -123456);
  assert.equal(parseMoneyToCents('42.1 CR'), 4210);
  assert.equal(parseMoneyToCents('42.10 DR'), -4210);
  assert.equal(parseMoneyToCents('42.10 CR', { creditSign: -1 }), -4210);
  assert.throws(() => parseMoneyToCents('1.239'), /Invalid exact money value/);
  assert.throws(() => parseMoneyToCents(1.23), /exact decimal strings/);
});

test('routes image-only and garbled PDF pages to OCR review', () => {
  assert.deepEqual(routePdfPage(1, '12/01 COFFEE SHOP $12.30'), {
    page: 1,
    method: 'ocr_required',
    confidence: null,
  });
  assert.equal(routePdfPage(2, 'A'.repeat(45)).method, 'native_text');
  assert.equal(routePdfPage(3, 'A'.repeat(40) + '\uFFFD\uFFFD').method, 'ocr_required');
  assert.throws(() => routePdfPage(0, ''), /positive integer/);
});

test('uses integer-cent tie-out and fails on a one-cent discrepancy', () => {
  const statement = {
    openingBalanceCents: 1425000,
    endingBalanceCents: 1891246,
    transactions: [
      { amountCents: 485000, type: 'credit' },
      { amountCents: 18754, type: 'debit' },
    ],
  };
  assert.deepEqual(reconcileStatement(statement), {
    computedEndingCents: 1891246,
    discrepancyCents: 0,
    tieOutStatus: 'PASSED',
  });
  assert.deepEqual(reconcileStatement({
    ...statement,
    endingBalanceCents: 1891245,
  }), {
    computedEndingCents: 1891246,
    discrepancyCents: 1,
    tieOutStatus: 'FAILED',
  });
  assert.deepEqual(reconcileStatement({
    ...statement,
    endingBalanceCents: 1891245,
    transactions: [
      { amountCents: 485000, type: 'credit' },
      { amountCents: 18755, type: 'debit' },
    ],
  }), {
    computedEndingCents: 1891245,
    discrepancyCents: 0,
    tieOutStatus: 'PASSED',
  });
  assert.throws(() => reconcileStatement({
    ...statement,
    transactions: [{ amountCents: 1.5, type: 'credit' }],
  }), /safe integer number of cents/);
});

test('emits a verification envelope and validates its source hash', () => {
  const envelope = createVerificationEnvelope({
    documentId: 'doc_test',
    sha256: 'a'.repeat(64),
    documentType: 'bank_statement',
    periodStart: '2026-11-01',
    periodEnd: '2026-11-30',
    endingBalanceCents: 0,
  }, {
    documentId: 'statement_override',
    sha256: 'b'.repeat(64),
    openingBalanceCents: 10000,
    endingBalanceCents: 12500,
    transactions: [{ amountCents: 2500, type: 'credit' }],
  });
  assert.equal(envelope.documentId, 'doc_test');
  assert.equal(envelope.sha256, 'a'.repeat(64));
  assert.equal(envelope.endingBalanceCents, 12500);
  assert.equal(envelope.tieOutStatus, 'PASSED');
  assert.equal(envelope.computedEndingCents, 12500);
  assert.throws(() => createVerificationEnvelope(
    { sha256: 'not-a-hash' },
    { openingBalanceCents: 0, endingBalanceCents: 0, transactions: [] },
  ), /SHA-256/);
});

test('hashes source bytes with SHA-256', async () => {
  assert.equal(
    await sha256Hex(new TextEncoder().encode('abc')),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  );
});
