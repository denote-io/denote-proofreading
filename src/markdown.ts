/** Stands in prose for code, math, and addresses, so sentences keep their shape. */
export const OPAQUE = "\uFFFC";

export type BlockKind = "paragraph" | "heading" | "item";

export interface Block {
  kind: BlockKind;
  /** Prose without Markdown syntax. Lines of one block are joined by a line feed. */
  text: string;
  /** Offset in the note of every character of `text`. */
  offsets: number[];
  /** Skipped content (code, math, a table) sits between the previous block and this one. */
  afterSkipped: boolean;
}

interface Line {
  start: number;
  /** End of the text, before the line break and a carriage return. */
  end: number;
  /** Offset of the line feed, or the note length on the last line. */
  breakAt: number;
}

interface OpenBlock {
  kind: BlockKind;
  pieces: Line[];
  afterSkipped: boolean;
}

interface Span {
  end: number;
  opaque: boolean;
}

const LEAD = /^([ \t]*)((?:>[ \t]*)*)/;
const FENCE = /^(`{3,}|~{3,})(.*)$/;
const RAW_HTML = /^<(pre|script|style|textarea)\b/i;
const RULE = /^([-*_])(?:[ \t]*\1){2,}$/;
const SETEXT = /^(?:=+|-+)$/;
const TABLE_DELIMITER = /^\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?$/;
const HEADING = /^#{1,6}(?:[ \t]+|$)/;
const CLOSING_HASHES = /(?:^|[ \t])#+$/;
const REFERENCE = /^\[(?!\^)[^\]]+\]:[ \t]*\S/;
const FOOTNOTE = /^\[\^[^\]]+\]:[ \t]*/;
const CALLOUT = /^\[![A-Za-z]+\][+-]?[ \t]*/;
const LIST_MARKER = /^((?:[-+*]|(\d{1,9})[.)])[ \t]+)(?:\[[ xX]\][ \t]+)?/;
const INDENTED_CODE_WIDTH = 4;

const ESCAPABLE = /[!-/:-@[-`{-~]/;
const AUTOLINK = /<(?:[A-Za-z][A-Za-z0-9+.-]{1,31}:[^\s<>]*|[^\s<>@]+@[^\s<>]+)>/y;
const CODE_ELEMENT = /<(code|kbd|samp|var)\b[^<>]*>[\s\S]*?<\/\1\s*>/iy;
const TAG = /<\/?[A-Za-z][A-Za-z0-9-]*(?:\s[^<>]*)?\/?>/y;
const ENTITY = /&(?:[A-Za-z][A-Za-z0-9]{1,31}|#[0-9]{1,7}|#[xX][0-9A-Fa-f]{1,6});/y;
const WEB_ADDRESS = /(?:https?:\/\/|www\.)[^\s<>]+/iy;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/y;
const WIKI_LINK = /!?\[\[[^\]\n]+\]\]/y;
const FOOTNOTE_REFERENCE = /\[\^[^\]\s]+\]/y;

function splitLines(source: string): Line[] {
  const lines: Line[] = [];
  // A byte order mark is not part of the first line.
  let start = source.startsWith("\uFEFF") ? 1 : 0;
  for (;;) {
    const feed = source.indexOf("\n", start);
    const breakAt = feed === -1 ? source.length : feed;
    const end = breakAt > start && source[breakAt - 1] === "\r" ? breakAt - 1 : breakAt;
    lines.push({ start, end, breakAt });
    if (feed === -1) {
      return lines;
    }
    start = feed + 1;
  }
}

function stickyEnd(pattern: RegExp, text: string, index: number): number {
  pattern.lastIndex = index;
  return pattern.test(text) ? pattern.lastIndex : -1;
}

function runEnd(text: string, index: number): number {
  let end = index + 1;
  while (text[end] === text[index]) {
    end += 1;
  }
  return end;
}

function isSpace(char: string | undefined): boolean {
  return char === undefined || /\s/.test(char);
}

function isWordChar(char: string | undefined): boolean {
  return char !== undefined && /[\p{L}\p{N}]/u.test(char);
}

function codeSpanEnd(raw: string, index: number): number {
  const open = runEnd(raw, index);
  let at = open;
  while (at < raw.length) {
    const tick = raw.indexOf("`", at);
    if (tick === -1) {
      return -1;
    }
    const end = runEnd(raw, tick);
    if (end - tick === open - index) {
      return end;
    }
    at = end;
  }
  return -1;
}

/** Pandoc rules: no space inside the dollars and no digit after, so prices stay text. */
function mathEnd(raw: string, index: number): number {
  if (raw[index + 1] === "$") {
    const close = raw.indexOf("$$", index + 2);
    return close > index + 2 ? close + 2 : -1;
  }
  const before = raw[index - 1];
  if (isWordChar(before) || before === "$" || isSpace(raw[index + 1])) {
    return -1;
  }
  for (let at = index + 1; at < raw.length; at += 1) {
    const char = raw[at];
    if (char === "\n") {
      return -1;
    }
    if (char === "\\") {
      at += 1;
    } else if (char === "$") {
      const after = raw[at + 1];
      const closes = !isSpace(raw[at - 1]) && (after === undefined || !/[\p{N}$]/u.test(after));
      return closes ? at + 1 : -1;
    }
  }
  return -1;
}

function htmlAt(raw: string, index: number): Span | null {
  if (raw.startsWith("<!--", index)) {
    const close = raw.indexOf("-->", index + 4);
    return close === -1 ? null : { end: close + 3, opaque: false };
  }
  for (const pattern of [AUTOLINK, CODE_ELEMENT]) {
    const end = stickyEnd(pattern, raw, index);
    if (end !== -1) {
      return { end, opaque: true };
    }
  }
  const end = stickyEnd(TAG, raw, index);
  return end === -1 ? null : { end, opaque: false };
}

function closingBracket(raw: string, index: number): number {
  let depth = 0;
  for (let at = index; at < raw.length; at += 1) {
    const char = raw[at];
    if (char === "\\") {
      at += 1;
    } else if (char === "[") {
      depth += 1;
    } else if (char === "]") {
      depth -= 1;
      if (depth === 0) {
        return at;
      }
    }
  }
  return -1;
}

function closingParen(raw: string, index: number): number {
  let depth = 0;
  for (let at = index; at < raw.length; at += 1) {
    const char = raw[at];
    if (char === "\n") {
      return -1;
    }
    if (char === "\\") {
      at += 1;
    } else if (char === "(") {
      depth += 1;
    } else if (char === ")") {
      depth -= 1;
      if (depth === 0) {
        return at + 1;
      }
    }
  }
  return -1;
}

/** End of `](target)` or `][reference]` after the label that opens at `index`. */
function linkTail(raw: string, index: number): { close: number; end: number } | null {
  const close = closingBracket(raw, index);
  if (close === -1) {
    return null;
  }
  if (raw[close + 1] === "(") {
    const end = closingParen(raw, close + 1);
    return end === -1 ? null : { close, end };
  }
  if (raw[close + 1] === "[") {
    const end = raw.indexOf("]", close + 2);
    return end === -1 || /[\n[]/.test(raw.slice(close + 2, end)) ? null : { close, end: end + 1 };
  }
  return null;
}

function bracketAt(raw: string, index: number): Span | null {
  const wiki = stickyEnd(WIKI_LINK, raw, index);
  if (wiki !== -1) {
    return { end: wiki, opaque: true };
  }
  if (raw[index] === "!") {
    const image = raw[index + 1] === "[" ? linkTail(raw, index + 1) : null;
    return image ? { end: image.end, opaque: true } : null;
  }
  const footnote = stickyEnd(FOOTNOTE_REFERENCE, raw, index);
  return footnote === -1 ? null : { end: footnote, opaque: false };
}

function trimAddress(raw: string, start: number, end: number): number {
  let stop = end;
  while (stop > start + 1) {
    const last = raw[stop - 1];
    const address = raw.slice(start, stop);
    const unbalanced =
      last === ")" && address.split("(").length < address.split(")").length;
    if (!unbalanced && !/[.,;:!?'"*_~]/.test(last)) {
      break;
    }
    stop -= 1;
  }
  return stop;
}

function addressAt(raw: string, index: number): Span | null {
  const before = raw[index - 1];
  if (!/[A-Za-z0-9]/.test(raw[index]) || isWordChar(before)) {
    return null;
  }
  const web = stickyEnd(WEB_ADDRESS, raw, index);
  if (web !== -1) {
    return { end: trimAddress(raw, index, web), opaque: true };
  }
  if (before !== undefined && /[._%+-]/.test(before)) {
    return null;
  }
  const email = stickyEnd(EMAIL, raw, index);
  return email === -1 ? null : { end: email, opaque: true };
}

function spanAt(raw: string, index: number): Span | null {
  switch (raw[index]) {
    case "$": {
      const end = mathEnd(raw, index);
      return end === -1 ? null : { end, opaque: true };
    }
    case "<":
      return htmlAt(raw, index);
    case "&": {
      const end = stickyEnd(ENTITY, raw, index);
      return end === -1 ? null : { end, opaque: true };
    }
    case "!":
    case "[":
      return bracketAt(raw, index);
    default:
      return addressAt(raw, index);
  }
}

/** Emphasis, strikethrough, and highlight markers. Operators such as `a * b` and `x == y` stay. */
function isDelimiter(raw: string, start: number, end: number): boolean {
  const before = raw[start - 1];
  const after = raw[end];
  if (isSpace(before) && isSpace(after)) {
    return false;
  }
  const char = raw[start];
  if (char === "*") {
    return true;
  }
  if (char === "_") {
    return !(isWordChar(before) && isWordChar(after));
  }
  const opens = !isWordChar(before) && !isSpace(after);
  const closes = !isSpace(before) && !isWordChar(after);
  return end - start === 2 && opens !== closes;
}

function stripInline(raw: string, rawOffsets: readonly number[]): Pick<Block, "text" | "offsets"> {
  const out: string[] = [];
  const offsets: number[] = [];
  const linkEnds = new Map<number, number>();
  let index = 0;

  const keep = (from: number, to: number) => {
    for (let at = from; at < to; at += 1) {
      out.push(raw[at]);
      offsets.push(rawOffsets[at]);
    }
    index = to;
  };
  const opaque = (end: number) => {
    out.push(OPAQUE);
    offsets.push(rawOffsets[index]);
    index = end;
  };
  // Syntax between two spaces would leave a double space that the note does not have.
  const drop = (end: number) => {
    index = end;
    if (out.length === 0 || /\s/.test(out[out.length - 1])) {
      while (raw[index] === " " || raw[index] === "\t") {
        index += 1;
      }
    }
  };

  while (index < raw.length) {
    const char = raw[index];
    const linkEnd = linkEnds.get(index);
    if (linkEnd !== undefined) {
      drop(linkEnd);
    } else if (char === "\\" && raw[index + 1] === "\n") {
      index += 1;
    } else if (char === "\\" && index + 1 < raw.length && ESCAPABLE.test(raw[index + 1])) {
      index += 1;
      keep(index, index + 1);
    } else if (char === "`") {
      const end = codeSpanEnd(raw, index);
      if (end === -1) {
        keep(index, runEnd(raw, index));
      } else {
        opaque(end);
      }
    } else if (char === "*" || char === "_" || char === "~" || char === "=") {
      const end = runEnd(raw, index);
      if (isDelimiter(raw, index, end)) {
        drop(end);
      } else {
        keep(index, end);
      }
    } else {
      const span = spanAt(raw, index);
      const link = span === null && char === "[" ? linkTail(raw, index) : null;
      if (span?.opaque) {
        opaque(span.end);
      } else if (span) {
        drop(span.end);
      } else if (link) {
        linkEnds.set(link.close, link.end);
        drop(index + 1);
      } else {
        keep(index, index + 1);
      }
    }
  }
  return { text: out.join(""), offsets };
}

class Reader {
  readonly blocks: Block[] = [];
  private readonly source: string;
  private readonly lines: Line[];
  private open: OpenBlock | null = null;
  private skipped = false;
  private inList = false;
  /** Column where the text of the current list item starts. */
  private listColumn = 0;

  constructor(source: string) {
    this.source = source;
    this.lines = splitLines(source);
  }

  read(): Block[] {
    let index = this.frontmatterEnd();
    while (index < this.lines.length) {
      index = this.readLine(index);
    }
    this.flush();
    return this.blocks;
  }

  private rest(index: number): string {
    const line = this.lines[index];
    const text = this.source.slice(line.start, line.end);
    return text.slice(LEAD.exec(text)?.[0].length ?? 0).trimEnd();
  }

  private frontmatterEnd(): number {
    const text = (index: number) =>
      this.source.slice(this.lines[index].start, this.lines[index].end).trimEnd();
    const open = text(0);
    // A rule that opens a note is followed by a blank line. Frontmatter is not.
    if ((open !== "---" && open !== "+++") || this.lines.length < 2 || text(1) === "") {
      return 0;
    }
    for (let index = 1; index < this.lines.length; index += 1) {
      if (text(index) === open || (open === "---" && text(index) === "...")) {
        return index + 1;
      }
    }
    return 0;
  }

  private flush(): void {
    const open = this.open;
    this.open = null;
    if (!open) {
      return;
    }
    const raw: string[] = [];
    const rawOffsets: number[] = [];
    open.pieces.forEach((piece, index) => {
      if (index > 0) {
        raw.push("\n");
        rawOffsets.push(open.pieces[index - 1].breakAt);
      }
      for (let at = piece.start; at < piece.end; at += 1) {
        raw.push(this.source[at]);
        rawOffsets.push(at);
      }
    });
    const { text, offsets } = stripInline(raw.join(""), rawOffsets);
    if (text.trim() === "") {
      this.skipped ||= open.afterSkipped;
      return;
    }
    this.blocks.push({ kind: open.kind, text, offsets, afterSkipped: open.afterSkipped });
  }

  private skip(): void {
    this.flush();
    this.skipped = true;
  }

  private start(kind: BlockKind, piece: Line): void {
    this.flush();
    this.open = { kind, pieces: [piece], afterSkipped: this.skipped };
    this.skipped = false;
  }

  private fenceEnd(from: number, marker: string): number {
    const close = new RegExp(`^${marker[0]}{${marker.length},}$`);
    for (let index = from; index < this.lines.length; index += 1) {
      if (close.test(this.rest(index))) {
        return index + 1;
      }
    }
    return this.lines.length;
  }

  /** A display math block ends on the line that closes it, and never crosses a blank line. */
  private mathEnd(index: number, rest: string): number {
    const inner = rest.slice(2);
    if (inner.length > 2 && inner.endsWith("$$") && !inner.slice(0, -2).includes("$$")) {
      return index + 1;
    }
    if (inner.includes("$$")) {
      return -1;
    }
    for (let at = index + 1; at < this.lines.length; at += 1) {
      const text = this.rest(at);
      if (text === "") {
        return -1;
      }
      if (text.endsWith("$$")) {
        return at + 1;
      }
    }
    return -1;
  }

  private rawHtmlEnd(index: number, name: string): number {
    const close = `</${name.toLowerCase()}`;
    for (let at = index; at < this.lines.length; at += 1) {
      if (this.rest(at).toLowerCase().includes(close)) {
        return at + 1;
      }
    }
    return -1;
  }

  private isTable(index: number, rest: string): boolean {
    if (rest.startsWith("|")) {
      return true;
    }
    if (!rest.includes("|") || index + 1 >= this.lines.length) {
      return false;
    }
    const next = this.rest(index + 1);
    return next.includes("|") && TABLE_DELIMITER.test(next);
  }

  /** Reads the line at `index` and returns the index of the next line to read. */
  private readLine(index: number): number {
    const line = this.lines[index];
    const lead = LEAD.exec(this.source.slice(line.start, line.end));
    const indent = (lead?.[1] ?? "").replace(/\t/g, "    ").length;
    const quoted = (lead?.[2] ?? "") !== "";
    const rest = this.rest(index);
    const at = line.start + (lead?.[0].length ?? 0);
    const piece = (skip: number, trim = 0): Line => ({
      start: at + skip,
      end: at + rest.length - trim,
      breakAt: line.breakAt,
    });

    const fence = FENCE.exec(rest);
    if (fence && !(fence[1].startsWith("`") && fence[2].includes("`"))) {
      this.skip();
      return this.fenceEnd(index + 1, fence[1]);
    }
    const math = rest.startsWith("$$") ? this.mathEnd(index, rest) : -1;
    if (math !== -1) {
      this.skip();
      return math;
    }
    const rawHtml = RAW_HTML.exec(rest);
    const rawEnd = rawHtml ? this.rawHtmlEnd(index, rawHtml[1]) : -1;
    if (rawEnd !== -1) {
      this.skip();
      return rawEnd;
    }
    if (rest === "") {
      this.flush();
      return index + 1;
    }
    if (this.isTable(index, rest)) {
      this.skip();
      let next = index + 1;
      while (next < this.lines.length && this.rest(next).includes("|")) {
        next += 1;
      }
      return next;
    }
    if (RULE.test(rest) || SETEXT.test(rest)) {
      if (this.open?.kind === "paragraph" && SETEXT.test(rest)) {
        this.open.kind = "heading";
      }
      this.flush();
      return index + 1;
    }
    const heading = HEADING.exec(rest);
    if (heading) {
      const closing = CLOSING_HASHES.exec(rest.slice(heading[0].length));
      this.start("heading", piece(heading[0].length, closing?.[0].length ?? 0));
      this.flush();
      this.inList = false;
      return index + 1;
    }
    if (REFERENCE.test(rest)) {
      this.flush();
      return index + 1;
    }
    const footnote = FOOTNOTE.exec(rest);
    if (footnote) {
      this.start("item", piece(footnote[0].length));
      return index + 1;
    }
    const marker = LIST_MARKER.exec(rest);
    const continuesParagraph =
      marker?.[2] !== undefined && marker[2] !== "1" && this.open?.kind === "paragraph";
    if (marker && !continuesParagraph) {
      this.start("item", piece(marker[0].length));
      this.inList = true;
      this.listColumn = indent + marker[1].length;
      return index + 1;
    }
    const codeIndent = (this.inList ? this.listColumn : 0) + INDENTED_CODE_WIDTH;
    if (!this.open && !quoted && indent >= codeIndent) {
      this.skip();
      return index + 1;
    }
    if (this.open) {
      this.open.pieces.push(piece(0));
      return index + 1;
    }
    const callout = quoted ? (CALLOUT.exec(rest)?.[0].length ?? 0) : 0;
    if (callout < rest.length) {
      this.start("paragraph", piece(callout));
      this.inList &&= quoted || indent >= 2;
      // A paragraph further left belongs to an outer list item.
      this.listColumn = Math.min(this.listColumn, indent);
    }
    return index + 1;
  }
}

/**
 * Splits a note into blocks of prose. Frontmatter, fenced and indented code,
 * display math, tables, and raw HTML blocks are left out. Inside a block,
 * Markdown syntax is removed and code, math, and addresses become `OPAQUE`.
 */
export function readBlocks(source: string): Block[] {
  return new Reader(source).read();
}
