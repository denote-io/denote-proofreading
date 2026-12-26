import { OPAQUE } from "./markdown";

export type Severity = "warning" | "suggestion";

/** Replaces one range of the note. */
export interface Fix {
  start: number;
  end: number;
  replacement: string;
}

export interface Finding {
  ruleId: string;
  /** Heading that groups the finding in the report. */
  title: string;
  severity: Severity;
  line: number;
  excerpt: string;
  suggestion: string;
  /** Literal note text for an editor decoration. */
  highlight?: string;
  fix?: Fix;
}

export const HIGHLIGHT_LIMIT = 40;
const EXCERPT_LIMIT = 60;
// The host stops a plugin that registers a longer decoration pattern.
const PATTERN_LIMIT = 256;

/** Returns a function that gives the 1-based line of an offset in `source`. */
export function lineCounter(source: string): (offset: number) => number {
  const starts = [0];
  for (let feed = source.indexOf("\n"); feed !== -1; feed = source.indexOf("\n", feed + 1)) {
    starts.push(feed + 1);
  }
  return (offset) => {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (starts[middle] <= offset) {
        low = middle;
      } else {
        high = middle - 1;
      }
    }
    return low + 1;
  };
}

/** One line of text for the report. Runs of spaces stay, because some rules are about them. */
export function excerptOf(text: string): string {
  const flat = text.replaceAll(OPAQUE, "[\u2026]").replace(/[\t\n\r]+/g, " ").trim();
  return flat.length > EXCERPT_LIMIT ? `${flat.slice(0, EXCERPT_LIMIT - 1)}\u2026` : flat;
}

function edge(char: string | undefined): string {
  if (char === undefined || /[\uD800-\uDFFF]/.test(char)) {
    return "";
  }
  return char === "\r" ? "\n" : char;
}

/**
 * Decoration pattern for a range of the note. A decoration is a literal that
 * the editor matches everywhere, also inside longer words, so the pattern
 * takes one character of context on each side. A line break counts as context.
 */
export function highlightPattern(source: string, start: number, end: number): string | undefined {
  const phrase = source.slice(start, end);
  if (phrase === "" || phrase.length > PATTERN_LIMIT - 2 || /[\r\n]/.test(phrase)) {
    return undefined;
  }
  return edge(source[start - 1]) + phrase + edge(source[end]);
}

/** Distinct decoration patterns, warnings first, then in note order. */
export function pickHighlights(findings: readonly Finding[]): {
  patterns: string[];
  available: number;
} {
  const rank = (finding: Finding) => (finding.severity === "warning" ? 0 : 1);
  const ordered = [...findings].sort((a, b) => rank(a) - rank(b) || a.line - b.line);
  const distinct = new Set<string>();
  for (const finding of ordered) {
    if (finding.highlight !== undefined) {
      distinct.add(finding.highlight);
    }
  }
  return { patterns: [...distinct].slice(0, HIGHLIGHT_LIMIT), available: distinct.size };
}
