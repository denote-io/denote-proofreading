import type { Finding } from "./findings";
import { readingEaseLabel, type Statistics } from "./statistics";

export interface Report {
  path: string;
  /** What checked the note, as it reads after "Checked with". */
  checker: string;
  findings: Finding[];
  statistics: Statistics | null;
  /** Lines above the findings, such as the part of a note that was not checked. */
  notices: string[];
  /** Rule IDs of a server help to look a finding up. Local ones repeat the title. */
  showRuleIds: boolean;
}

const GROUP_LIMIT = 25;

export function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

export function countText(findings: readonly Finding[]): string {
  if (findings.length === 0) {
    return "no issues";
  }
  const warnings = findings.filter((finding) => finding.severity === "warning").length;
  return `${plural(findings.length, "issue")}: ${plural(warnings, "warning")} and ${plural(findings.length - warnings, "suggestion")}`;
}

export function statusText(count: number, stale: boolean): string {
  return `Proofreading: ${plural(count, "issue")}${stale ? " (note edited since)" : ""}`;
}

function readingTime(statistics: Statistics): string {
  if (statistics.words === 0) {
    return "0 min";
  }
  return statistics.readingMinutes < 1
    ? "under 1 min"
    : `about ${Math.round(statistics.readingMinutes)} min`;
}

function statisticsLines(statistics: Statistics): string[] {
  const { averageSentenceLength: average, readingEase: ease } = statistics;
  return [
    "Statistics",
    `  Words: ${statistics.words}`,
    `  Sentences: ${statistics.sentences}`,
    `  Average sentence length: ${average === null ? "not enough text" : `${average.toFixed(1)} words`}`,
    `  Flesch reading ease: ${ease === null ? "not enough text" : `${Math.round(ease)} (${readingEaseLabel(ease)})`}`,
    `  Reading time: ${readingTime(statistics)}`,
  ];
}

function groupLines(title: string, findings: readonly Finding[], showRuleIds: boolean): string[] {
  const lines = findings.slice(0, GROUP_LIMIT).map((finding) => {
    const rule = showRuleIds ? ` [${finding.ruleId}]` : "";
    return `  Line ${finding.line}: "${finding.excerpt}". ${finding.suggestion}${rule}`;
  });
  if (findings.length > GROUP_LIMIT) {
    lines.push(`  And ${findings.length - GROUP_LIMIT} more.`);
  }
  return [`${title} (${findings.length})`, ...lines];
}

/** The report as plain text lines, grouped by finding title in the order given. */
export function reportLines(report: Report, stale: boolean): string[] {
  const groups = new Map<string, Finding[]>();
  for (const finding of report.findings) {
    const group = groups.get(finding.title);
    if (group) {
      group.push(finding);
    } else {
      groups.set(finding.title, [finding]);
    }
  }
  const count = countText(report.findings);
  const fixable = report.findings.filter((finding) => finding.fix !== undefined).length;
  return [
    `Report for ${report.path}`,
    `Checked with ${report.checker}.`,
    ...(stale ? ["The note changed after this check. Run the check again for current results."] : []),
    ...report.notices,
    report.findings.length === 0 ? "No issues found." : `${count}.`,
    ...(fixable > 0 ? [`The fix command can correct ${fixable} of them.`] : []),
    ...(report.statistics ? ["", ...statisticsLines(report.statistics)] : []),
    ...Array.from(groups, ([title, findings]) => [
      "",
      ...groupLines(title, findings, report.showRuleIds),
    ]).flat(),
  ];
}
