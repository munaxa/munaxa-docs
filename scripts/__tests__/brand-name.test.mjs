// Owner rule (1 Dec 2026): the word "Munaxa" is never translated or transliterated. It stays
// "Munaxa", in Latin letters, in every language: Arabic screens, emails, demo data and app names.
// This test fails when an Arabic spelling of the name (مناخة, مُناخة, منكسا, مناقسة, ...) is in any
// tracked file. Write "Munaxa" or "Munaxa Docs" instead.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const self = path
  .relative(repoRoot, fileURLToPath(import.meta.url))
  .split(path.sep)
  .join('/');

// Past reports quote what screens said at the time; they are a record, not product text.
const EXCLUDED = [/^docs\/reports\//];

// Harakat, superscript alef and tatweel are dropped before matching, so مُناخة and مناخة are one.
const MARKS = /[ً-ٰٟـ]/g;
const ARABIC_LETTER = 'ء-ي';
// A whole Arabic word, with an optional ال / ل / ب / و / ف / لل prefix, that sounds like "Munaxa":
// م, optional و, ن, optional ا, then خ / ك / ق (optionally followed by س), ending in ا / ة / ه.
export const TRANSLITERATION = new RegExp(
  `(?<![${ARABIC_LETTER}])(?:ال|ل|ب|و|ف|لل)?م(?:و)?نا?(?:خ|ك|ق)س?(?:ا|ة|ه)(?![${ARABIC_LETTER}])`,
  'u',
);

export function findTransliterations(text) {
  const hits = [];
  text.split('\n').forEach((line, index) => {
    const match = line.replace(MARKS, '').match(TRANSLITERATION);
    if (match) hits.push({ line: index + 1, word: match[0] });
  });
  return hits;
}

test('the pattern catches the spellings seen so far and leaves ordinary Arabic alone', () => {
  for (const word of [
    'مناخة',
    'مُناخة',
    'منكسا',
    'مناكسا',
    'مناقسة',
    'مُناقسة',
    'منَخَة',
    'موناكسا',
    'لمُناخة',
  ]) {
    assert.equal(findTransliterations(`نص ${word} نص`).length, 1, word);
  }
  for (const word of ['مناخ', 'منافسة', 'مناقصة', 'مناسبة', 'Munaxa Docs']) {
    assert.equal(findTransliterations(`نص ${word} نص`).length, 0, word);
  }
});

test('no tracked file spells "Munaxa" in Arabic letters', () => {
  const files = execFileSync('git', ['ls-files', '-z'], { cwd: repoRoot, encoding: 'utf8' })
    .split('\0')
    .filter((file) => file && file !== self && !EXCLUDED.some((rule) => rule.test(file)));
  const offenders = [];
  for (const file of files) {
    let text;
    try {
      text = readFileSync(path.join(repoRoot, file), 'utf8');
    } catch {
      continue; // removed in the working tree, or not a readable file
    }
    if (!/[؀-ۿ]/.test(text)) continue;
    for (const hit of findTransliterations(text)) offenders.push(`${file}:${hit.line} ${hit.word}`);
  }
  assert.deepEqual(offenders, [], 'Write "Munaxa" in Latin letters, never in Arabic letters.');
});
