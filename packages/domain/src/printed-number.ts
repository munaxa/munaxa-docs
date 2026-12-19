/**
 * The document number as it is printed on a controlled copy, and how a printed copy finds its way
 * back to the document.
 *
 * An approved document's footer reads `Doc. No.: <number>-R2`: the document number, which never
 * changes, joined to the revision it is a copy of (ADR-0004; `10-revision-architecture.md` §1:
 * the revision is labelled *beside* the number, never inside it). The join is a rendering, not a
 * new identifier: the stored number is untouched, and search accepts the printed form by peeling
 * the revision off again, so whoever holds the paper can type exactly what they read.
 *
 * Revision labels come in three styles (`revisionLabelFor`): `R1, R2…` (with `Original` for the
 * first issue), `A, B, C…`, and `1.0, 2.0…`. Only the numeric style is joined with a hyphen —
 * `-RB` or `-R2.0` would read as part of the number — so the others are printed with a word
 * between, `<number> Rev. B`.
 */

const NUMERIC_LABEL = /^R\d+$/;

/** The first issue under the numeric style. Printed as `R0`, the first revision on paper. */
const FIRST_ISSUE_LABEL = 'Original';

/** What the footer prints for a numbered document's revision. */
export function printedDocumentReference(documentNumber: string, revisionLabel: string): string {
  const label = revisionLabel.trim();
  if (NUMERIC_LABEL.test(label)) {
    return `${documentNumber}-${label}`;
  }
  if (label === FIRST_ISSUE_LABEL) {
    return `${documentNumber}-R0`;
  }
  return `${documentNumber} Rev. ${label}`;
}

/** `QMS-HR-2026-0042-R2`, or `QMS-HR-2026-0042 Rev. B`: the number and what was printed after it. */
const PRINTED_SUFFIX = /^(\S+?)(?:-R\d+|\s+Rev\.?\s+[A-Za-z0-9.]+)$/i;

/**
 * The document numbers a typed search could be naming, read the way it was printed.
 *
 * Empty for ordinary search text, so a word search costs nothing extra. A candidate must contain
 * a digit and no inner spaces other than the printed `Rev.` form: a document number is one token.
 * Upper-cased, because a person copying from paper does not copy letter case faithfully and a
 * number is never told apart from another by case alone.
 */
export function printedNumberCandidates(text: string): readonly string[] {
  const value = text.trim();
  if (value === '' || value.length > 120 || !/\d/.test(value)) {
    return [];
  }
  const candidates = new Set<string>();
  if (!/\s/.test(value)) {
    candidates.add(value.toUpperCase());
  }
  const printed = PRINTED_SUFFIX.exec(value);
  if (printed?.[1] !== undefined && /\d/.test(printed[1])) {
    candidates.add(printed[1].toUpperCase());
  }
  return [...candidates];
}

/**
 * The fields a company may type into its own Word, Excel, PowerPoint or drawing file, wherever it
 * wants them; Docs fills them in the approved copy. Listed in Docs so nobody has to remember them,
 * in the order the list shows them.
 */
export const DOCUMENT_NUMBER_FIELDS = [
  'DocNo',
  'Number',
  'Revision',
  'ApprovedDate',
  'Title',
] as const;

export type DocumentNumberField = (typeof DOCUMENT_NUMBER_FIELDS)[number];

/** How a field is typed into a file: `{{DocNo}}`. */
export function documentNumberFieldToken(field: DocumentNumberField): string {
  return `{{${field}}}`;
}
