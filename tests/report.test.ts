import { describe, expect, it } from "vitest";
import {
  HIGHLIGHT_LIMIT,
  excerptOf,
  highlightPattern,
  lineCounter,
  pickHighlights,
  type Finding,
} from "../src/findings";
import { OPAQUE } from "../src/markdown";
import { countText, reportLines, statusText, type Report } from "../src/report";
import { checkNote } from "../src/rules";

const options = { maxSentenceWords: 30, checkPassive: true, checkWeasel: true };

function finding(overrides: Partial<Finding> = {}): Finding {
  return {
    ruleId: "sample-rule",
    title: "Sample rule",
    severity: "warning",
    line: 1,
    excerpt: "sample text",
    suggestion: "Change it.",
    ...overrides,
  };
}

describe("lineCounter", () => {
  it("gives the line of an offset, counting from one", () => {
    const lineOf = lineCounter("a\nbb\n\nc");
    expect([0, 1, 2, 4, 5, 6].map(lineOf)).toEqual([1, 1, 2, 2, 3, 4]);
    expect(lineCounter("")(0)).toBe(1);
  });
});

describe("excerptOf", () => {
  it("puts the text on one line and marks left out code", () => {
    expect(excerptOf(`  Run ${OPAQUE}\nand\tkeep  spaces `)).toBe("Run [\u2026] and keep  spaces");
  });

  it("cuts a long text", () => {
    const excerpt = excerptOf("word ".repeat(30));
    expect(excerpt).toHaveLength(60);
    expect(excerpt.endsWith("\u2026")).toBe(true);
  });
});

describe("highlightPattern", () => {
  it("adds one character of context on each side", () => {
    const source = "Here the the word.\nvery good\r\nlast";
    expect(highlightPattern(source, 5, 12)).toBe(" the the ");
    expect(highlightPattern(source, 0, 4)).toBe("Here ");
    expect(highlightPattern(source, 19, 23)).toBe("\nvery ");
    expect(highlightPattern(source, 24, 28)).toBe(" good\n");
    expect(highlightPattern(source, 30, 34)).toBe("\nlast");
  });

  it("takes no half character pair as context", () => {
    expect(highlightPattern("\u{1F600}word\u{1F600}", 2, 6)).toBe("word");
  });

  it("gives no pattern for an empty, multi-line, or very long phrase", () => {
    const long = "x".repeat(300);
    expect(highlightPattern("some text", 4, 4)).toBeUndefined();
    expect(highlightPattern("one\ntwo", 0, 7)).toBeUndefined();
    expect(highlightPattern(long, 0, 255)).toBeUndefined();
    expect(highlightPattern(long, 1, 255)).toHaveLength(256);
  });
});

describe("pickHighlights", () => {
  it("takes distinct patterns, warnings first and then in note order", () => {
    const findings = [
      finding({ severity: "suggestion", line: 1, highlight: " very " }),
      finding({ line: 9, highlight: " the the " }),
      finding({ line: 2, highlight: " is is " }),
      finding({ line: 12, highlight: " the the " }),
      finding({ line: 3 }),
    ];
    expect(pickHighlights(findings)).toEqual({
      patterns: [" is is ", " the the ", " very "],
      available: 3,
    });
  });

  it("stops at the limit and says how many there were", () => {
    const findings = Array.from({ length: HIGHLIGHT_LIMIT + 5 }, (_unused, index) =>
      finding({ line: index + 1, highlight: ` sample${index} ` }),
    );
    const { patterns, available } = pickHighlights(findings);
    expect(patterns).toHaveLength(HIGHLIGHT_LIMIT);
    expect(patterns[0]).toBe(" sample0 ");
    expect(available).toBe(HIGHLIGHT_LIMIT + 5);
  });
});

describe("report", () => {
  it("counts issues in plain words", () => {
    expect(countText([])).toBe("no issues");
    expect(countText([finding()])).toBe("1 issue: 1 warning and 0 suggestions");
    expect(countText([finding(), finding(), finding({ severity: "suggestion" })])).toBe(
      "3 issues: 2 warnings and 1 suggestion",
    );
    expect(statusText(0, false)).toBe("Proofreading: 0 issues");
    expect(statusText(1, false)).toBe("Proofreading: 1 issue");
    expect(statusText(12, true)).toBe("Proofreading: 12 issues (note edited since)");
  });

  it("lists statistics and findings by rule", () => {
    const source = "This is the the first line.\n\nIt was written very  badly.\n";
    const report: Report = {
      path: "notes/sample.md",
      checker: "the local English rules",
      ...checkNote(source, options),
      notices: [],
      showRuleIds: false,
    };
    expect(reportLines(report, false)).toEqual([
      "Report for notes/sample.md",
      "Checked with the local English rules.",
      "4 issues: 2 warnings and 2 suggestions.",
      "The fix command can correct 2 of them.",
      "",
      "Statistics",
      "  Words: 11",
      "  Sentences: 2",
      "  Average sentence length: 5.5 words",
      "  Flesch reading ease: 94 (very easy)",
      "  Reading time: under 1 min",
      "",
      "Repeated word (1)",
      '  Line 1: "the the". Remove the second "the".',
      "",
      "Double space (1)",
      '  Line 3: "very  badly.". Use one space.',
      "",
      "Passive voice (1)",
      '  Line 3: "was written". Passive voice. Name who does it when that reads better.',
      "",
      "Weasel and filler words (1)",
      '  Line 3: "very". Vague or filler. Cut it or say it exactly.',
    ]);
  });

  it("says when the note has no prose and no issues", () => {
    const report: Report = {
      path: "notes/empty.md",
      checker: "the local English rules",
      ...checkNote("", options),
      notices: [],
      showRuleIds: false,
    };
    expect(reportLines(report, false)).toEqual([
      "Report for notes/empty.md",
      "Checked with the local English rules.",
      "No issues found.",
      "",
      "Statistics",
      "  Words: 0",
      "  Sentences: 0",
      "  Average sentence length: not enough text",
      "  Flesch reading ease: not enough text",
      "  Reading time: 0 min",
    ]);
  });

  it("rounds the reading time of a longer note", () => {
    const source = `${"Plain words fill this sample sentence well. ".repeat(100)}\n`;
    const report: Report = {
      path: "notes/long.md",
      checker: "the local English rules",
      ...checkNote(source, options),
      notices: [],
      showRuleIds: false,
    };
    expect(reportLines(report, false)).toContain("  Reading time: about 4 min");
  });

  it("shows notices, an outdated mark, server rule names, and a cut for long groups", () => {
    const report: Report = {
      path: "notes/sample.md",
      checker: "LanguageTool at api.languagetool.org, language auto",
      findings: [
        ...Array.from({ length: 27 }, (_unused, index) =>
          finding({ ruleId: "SAMPLE_RULE", title: "Grammar", line: index + 1 }),
        ),
        finding({ ruleId: "OTHER_RULE", title: "Style", severity: "suggestion", line: 4 }),
      ],
      statistics: null,
      notices: ["Lines from 90 on were not checked."],
      showRuleIds: true,
    };
    const lines = reportLines(report, true);
    expect(lines.slice(0, 7)).toEqual([
      "Report for notes/sample.md",
      "Checked with LanguageTool at api.languagetool.org, language auto.",
      "The note changed after this check. Run the check again for current results.",
      "Lines from 90 on were not checked.",
      "28 issues: 27 warnings and 1 suggestion.",
      "",
      "Grammar (27)",
    ]);
    expect(lines[7]).toBe('  Line 1: "sample text". Change it. [SAMPLE_RULE]');
    expect(lines.slice(32)).toEqual([
      "  And 2 more.",
      "",
      "Style (1)",
      '  Line 4: "sample text". Change it. [OTHER_RULE]',
    ]);
  });
});
