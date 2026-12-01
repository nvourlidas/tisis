// Keeps a per-case block of text in sync inside another record's `notes` field
// (client.notes, contact.notes). Each block is tagged with a hidden marker
// comment so it can be found and replaced without touching the rest of the
// notes the user wrote by hand.

function caseBlockMarker(caseId: string): string {
  return `<!-- case:${caseId} -->`
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function blockRegex(caseId: string): RegExp {
  const marker = escapeRegExp(caseBlockMarker(caseId))
  // A block ends at the next marker block, the next new-style header line (20+ dashes), or the end.
  return new RegExp(`\\n*${marker}[\\s\\S]*?(?=\\n*<!-- case:|\\n+-{20,} [^\\n]* -{20,}[ \\t]*(?:\\n|$)|$)`)
}

function buildCaseBlock(caseId: string, code: string, title: string, description: string): string {
  const header = `--------- ${code} ${title} ---------`
  return `${caseBlockMarker(caseId)}\n${header}\n${description}`
}

// Adds or updates the block for this case at the end of `notes`. If
// `description` is empty, any existing block for this case is removed
// instead (nothing left to show).
export function upsertCaseBlock(
  notes: string | null | undefined,
  caseId: string,
  code: string,
  title: string,
  description: string | null | undefined,
): string {
  const base = notes ?? ''
  const re = blockRegex(caseId)
  const hasBlock = re.test(base)
  const trimmedDescription = description?.trim()

  if (!trimmedDescription) {
    return hasBlock ? base.replace(re, '').trimEnd() : base
  }

  const block = buildCaseBlock(caseId, code, title, trimmedDescription)
  if (hasBlock) {
    return base.replace(re, `\n\n${block}`).trim()
  }
  const trimmedBase = base.trimEnd()
  return trimmedBase ? `${trimmedBase}\n\n${block}` : block
}

export function removeCaseBlock(notes: string | null | undefined, caseId: string): string {
  const base = notes ?? ''
  return base.replace(blockRegex(caseId), '').trimEnd()
}

// ---------------------------------------------------------------------------
// Header-only blocks (new-style cases linked to a contact, no description).
// No hidden marker: the block is just a long, visible header line
//   "------------------------------ CODE TITLE ------------------------------"
// and is found again by its case code (unique per tenant). Whatever the user
// writes underneath belongs to that case and is never overwritten — only the
// header line is kept in sync. The block runs until the next header line,
// a legacy marker block, or the end of the notes.
// ---------------------------------------------------------------------------

const HEADER_DASHES = '-'.repeat(30)
// 20+ dashes on both sides — distinguishes new headers from legacy 9-dash ones
const ANY_HEADER_LINE = /^-{20,} .* -{20,}[ \t]*$/m

export function buildCaseHeader(code: string, title: string): string {
  return `${HEADER_DASHES} ${code} ${title} ${HEADER_DASHES}`
}

function headerLineRegex(code: string): RegExp {
  return new RegExp(`^-{20,} ${escapeRegExp(code)}(?: .*)? -{20,}[ \\t]*$`, 'm')
}

/** Locates the block for `code`: [start, end) offsets in `notes`, plus header line end. */
function findHeaderBlock(notes: string, code: string): { start: number; headerEnd: number; end: number } | null {
  const m = headerLineRegex(code).exec(notes)
  if (!m) return null
  const start = m.index
  const headerEnd = start + m[0].length
  const rest = notes.slice(headerEnd)
  const boundaries = [ANY_HEADER_LINE.exec(rest)?.index, /^<!-- case:/m.exec(rest)?.index]
    .filter((i): i is number => i !== undefined)
  const end = boundaries.length > 0 ? headerEnd + Math.min(...boundaries) : notes.length
  return { start, headerEnd, end }
}

function joinNotes(before: string, block: string, after: string): string {
  return [before.trimEnd(), block.trim(), after.trim()].filter(Boolean).join('\n\n')
}

/** Converts a legacy marker block of this case (if any) into a new-style header block, keeping its text. */
function dropLegacyMarker(notes: string, caseId: string, header: string): string {
  const re = blockRegex(caseId)
  const m = notes.match(re)
  if (!m) return notes
  const lines = m[0].replace(/^\n+/, '').split('\n').slice(1) // drop marker line
  if (lines.length > 0 && /^-{3,} .* -{3,}$/.test(lines[0].trim())) lines.shift() // drop old header
  const body = lines.join('\n').trim()
  return notes.replace(re, () => `\n\n${header}${body ? `\n${body}` : ''}`).trim()
}

/** Returns the full block (header + user text below it), or null. */
export function extractCaseBlock(notes: string | null | undefined, code: string): string | null {
  const base = notes ?? ''
  const b = findHeaderBlock(base, code)
  return b ? base.slice(b.start, b.end).trim() : null
}

export function removeCaseHeaderBlock(notes: string | null | undefined, code: string): string {
  const base = notes ?? ''
  const b = findHeaderBlock(base, code)
  return b ? joinNotes(base.slice(0, b.start), '', base.slice(b.end)) : base
}

/**
 * Adds the header block if missing; otherwise only refreshes its header line.
 * `oldCode` is the code the header currently carries (differs when the case code was renamed).
 */
export function ensureCaseHeader(
  notes: string | null | undefined,
  caseId: string,
  code: string,
  title: string,
  oldCode: string = code,
): string {
  const header = buildCaseHeader(code, title)
  const base = dropLegacyMarker(notes ?? '', caseId, header)
  const b = findHeaderBlock(base, oldCode) ?? (oldCode !== code ? findHeaderBlock(base, code) : null)
  if (b) return (base.slice(0, b.start) + header + base.slice(b.headerEnd)).trim()
  return joinNotes(base, header, '')
}

/** Appends an already-built block (e.g. moved from another contact), replacing any existing one for that code. */
export function appendCaseBlock(notes: string | null | undefined, code: string, block: string): string {
  return joinNotes(removeCaseHeaderBlock(notes, code), block, '')
}
