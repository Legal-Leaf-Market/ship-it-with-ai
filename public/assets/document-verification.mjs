const PDF_SIGNATURE = [0x25, 0x50, 0x44, 0x46, 0x2d];
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG_SIGNATURE = [0xff, 0xd8, 0xff];
const ZIP_SIGNATURE = [0x50, 0x4b, 0x03, 0x04];
const OLE_SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const EXECUTABLE_SIGNATURES = [
  [0x4d, 0x5a],
  [0x7f, 0x45, 0x4c, 0x46],
];

function bytesMatch(bytes, start, signature) {
  return signature.every((byte, index) => bytes[start + index] === byte);
}

function prefixText(bytes) {
  return new TextDecoder().decode(bytes).replace(/^\uFEFF/, '').trimStart();
}

export function fileSignatureError(name, bytes) {
  if (!(bytes instanceof Uint8Array)) throw new TypeError('Expected file bytes as Uint8Array.');

  const text = prefixText(bytes);
  if (
    EXECUTABLE_SIGNATURES.some(signature => bytesMatch(bytes, 0, signature)) ||
    /^(?:<!doctype\s+html\b|<html\b|<script\b)/i.test(text)
  ) {
    return `${name} is not an accepted document format.`;
  }

  const lowerName = name.toLowerCase();
  if (/\.(csv|tsv|txt|md|ofx|qfx)$/i.test(lowerName)) return '';
  if (/\.pdf$/i.test(lowerName) && !bytesMatch(bytes, 0, PDF_SIGNATURE)) {
    return `${name} does not contain a PDF signature.`;
  }
  if (/\.png$/i.test(lowerName) && !bytesMatch(bytes, 0, PNG_SIGNATURE)) {
    return `${name} does not contain a PNG signature.`;
  }
  if (/\.jpe?g$/i.test(lowerName) && !bytesMatch(bytes, 0, JPEG_SIGNATURE)) {
    return `${name} does not contain a JPEG signature.`;
  }
  if (
    /\.webp$/i.test(lowerName) &&
    !(bytesMatch(bytes, 0, [0x52, 0x49, 0x46, 0x46]) &&
      bytesMatch(bytes, 8, [0x57, 0x45, 0x42, 0x50]))
  ) {
    return `${name} does not contain a WEBP signature.`;
  }
  if (
    /\.xlsx?$/i.test(lowerName) &&
    !(bytesMatch(bytes, 0, ZIP_SIGNATURE) || bytesMatch(bytes, 0, OLE_SIGNATURE))
  ) {
    return `${name} does not contain an Excel signature.`;
  }
  if (/\.docx$/i.test(lowerName) && !bytesMatch(bytes, 0, ZIP_SIGNATURE)) {
    return `${name} does not contain a Word document signature.`;
  }
  if (/\.hei(c|f)$/i.test(lowerName) && !bytesMatch(bytes, 4, [0x66, 0x74, 0x79, 0x70])) {
    return `${name} does not contain a HEIC signature.`;
  }
  return '';
}

export function routePdfPage(page, text, minCharacters = 40) {
  if (!Number.isInteger(page) || page < 1) throw new RangeError('Page number must be a positive integer.');
  if (typeof text !== 'string') throw new TypeError('Page text must be a string.');
  if (!Number.isInteger(minCharacters) || minCharacters < 1) {
    throw new RangeError('Minimum character count must be a positive integer.');
  }

  const visibleText = text.replace(/\s/g, '');
  const replacements = (text.match(/\uFFFD/g) ?? []).length;
  const garbled = replacements > 0 && replacements / Math.max(visibleText.length, 1) > 0.01;
  return {
    page,
    method: visibleText.length < minCharacters || garbled ? 'ocr_required' : 'native_text',
    confidence: null,
  };
}

export async function sha256Hex(data) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (!globalThis.crypto?.subtle) throw new Error('Web Crypto is unavailable in this browser context.');
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes));
  return [...digest].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export function parseMoneyToCents(value, { creditSign = 1, debitSign = -1 } = {}) {
  if (typeof value !== 'string') throw new TypeError('Money values must be supplied as exact decimal strings.');
  if (![creditSign, debitSign].every(sign => sign === 1 || sign === -1)) {
    throw new RangeError('Credit and debit signs must be 1 or -1.');
  }

  let text = value.trim();
  let suffix;
  const suffixMatch = text.match(/\s*(CR|DR)$/i);
  if (suffixMatch) {
    suffix = suffixMatch[1].toUpperCase();
    text = text.slice(0, suffixMatch.index).trim();
  }

  let negative = false;
  const parenthetical = /^\((.*)\)$/.exec(text);
  if (parenthetical) {
    negative = true;
    text = parenthetical[1].trim();
  } else if (text.endsWith('-')) {
    negative = true;
    text = text.slice(0, -1).trim();
  } else if (text.startsWith('-')) {
    negative = true;
    text = text.slice(1).trim();
  } else if (text.startsWith('+')) {
    text = text.slice(1).trim();
  }

  if (suffix && negative) throw new RangeError('Do not combine CR/DR suffixes with a negative sign.');
  text = text.replace(/^\$\s*/, '').replace(/,\s*/g, ',');
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(text)) {
    throw new TypeError(`Invalid exact money value: ${value}`);
  }

  const [whole, fraction = ''] = text.replace(/,/g, '').split('.');
  let cents = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  if (suffix === 'CR') cents *= BigInt(creditSign);
  else if (suffix === 'DR') cents *= BigInt(debitSign);
  else if (negative) cents *= -1n;
  if (cents > BigInt(Number.MAX_SAFE_INTEGER) || cents < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new RangeError('Money value exceeds the safe integer-cent range.');
  }
  return Number(cents);
}

function requireSafeInteger(value, name) {
  if (!Number.isSafeInteger(value)) throw new TypeError(`${name} must be a safe integer number of cents.`);
}

export function reconcileStatement({ openingBalanceCents, endingBalanceCents, transactions }) {
  requireSafeInteger(openingBalanceCents, 'openingBalanceCents');
  requireSafeInteger(endingBalanceCents, 'endingBalanceCents');
  if (!Array.isArray(transactions)) throw new TypeError('transactions must be an array.');

  let computed = BigInt(openingBalanceCents);
  for (const [index, transaction] of transactions.entries()) {
    if (!transaction || !['credit', 'debit'].includes(transaction.type)) {
      throw new TypeError(`transactions[${index}].type must be credit or debit.`);
    }
    requireSafeInteger(transaction.amountCents, `transactions[${index}].amountCents`);
    if (transaction.amountCents < 0) {
      throw new RangeError(`transactions[${index}].amountCents must be non-negative.`);
    }
    const amount = BigInt(transaction.amountCents);
    computed += transaction.type === 'credit' ? amount : -amount;
  }

  const discrepancy = computed - BigInt(endingBalanceCents);
  if (computed > BigInt(Number.MAX_SAFE_INTEGER) || computed < BigInt(Number.MIN_SAFE_INTEGER) ||
      discrepancy > BigInt(Number.MAX_SAFE_INTEGER) || discrepancy < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new RangeError('Reconciliation result exceeds the safe integer-cent range.');
  }
  return {
    computedEndingCents: Number(computed),
    discrepancyCents: Number(discrepancy),
    tieOutStatus: discrepancy === 0n ? 'PASSED' : 'FAILED',
  };
}

export function createVerificationEnvelope(document, statement) {
  if (!document || !/^([a-f0-9]{64})$/i.test(document.sha256 ?? '')) {
    throw new TypeError('document.sha256 must be a 64-character SHA-256 hex digest.');
  }
  const reconciliation = reconcileStatement(statement);
  const envelope = {
    ...statement,
    ...reconciliation,
  };
  for (const field of ['documentId', 'sha256', 'documentType', 'periodStart', 'periodEnd']) {
    if (document[field] !== undefined) envelope[field] = document[field];
  }
  return envelope;
}
