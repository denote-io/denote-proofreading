import type { Finding } from "./findings";
import { RULES, checkMechanics } from "./rules";

export interface FixResult {
  content: string;
  total: number;
  /** Fixes per rule title, in report order. */
  byRule: Array<{ title: string; count: number }>;
}

/**
 * Applies the mechanical corrections: repeated words on one line, double
 * spaces, spaces before punctuation, and missing spaces after it. Every other
 * character of the note stays as it is.
 */
export function fixNote(source: string): FixResult {
  const fixable = checkMechanics(source)
    .filter((finding): finding is Finding & Required<Pick<Finding, "fix">> => finding.fix !== undefined)
    .sort((a, b) => a.fix.start - b.fix.start);
  const byRule = new Map<string, number>();
  const parts: string[] = [];
  let cursor = 0;
  let total = 0;
  for (const { fix, title } of fixable) {
    // Two rules can flag the same characters. The first correction wins and the next run finds the rest.
    if (fix.start < cursor) {
      continue;
    }
    parts.push(source.slice(cursor, fix.start), fix.replacement);
    cursor = fix.end;
    total += 1;
    byRule.set(title, (byRule.get(title) ?? 0) + 1);
  }
  parts.push(source.slice(cursor));
  return {
    content: parts.join(""),
    total,
    byRule: Object.values(RULES).flatMap(({ title }) => {
      const count = byRule.get(title);
      return count === undefined ? [] : [{ title, count }];
    }),
  };
}
