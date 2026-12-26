import { describe, expect, it } from "vitest";
import { checkMechanics, checkNote, LONG_PARAGRAPH_WORDS, RULES, type RuleId } from "../src/rules";
import { IRREGULAR_PARTICIPLES, WEASEL_WORDS, WORDY_PHRASES } from "../src/wordlists";

const options = { maxSentenceWords: 30, checkPassive: true, checkWeasel: true };

function check(source: string, overrides: Partial<typeof options> = {}) {
  return checkNote(source, { ...options, ...overrides }).findings;
}

function found(source: string, ruleId: RuleId, overrides: Partial<typeof options> = {}) {
  return check(source, overrides).filter((finding) => finding.ruleId === ruleId);
}

function excerpts(source: string, ruleId: RuleId, overrides: Partial<typeof options> = {}) {
  return found(source, ruleId, overrides).map((finding) => finding.excerpt);
}

function words(count: number, word = "word"): string {
  return Array.from({ length: count }, () => word).join(" ");
}

describe("repeated word", () => {
  it("reports a doubled word with its line, a fix, and a highlight", () => {
    const source = "This is the the first line.\nThe second line has has a repeat.";
    const findings = found(source, "repeated-word");
    expect(findings).toEqual([
      {
        ruleId: "repeated-word",
        title: "Repeated word",
        severity: "warning",
        line: 1,
        excerpt: "the the",
        suggestion: 'Remove the second "the".',
        highlight: " the the ",
        fix: { start: 11, end: 15, replacement: "" },
      },
      expect.objectContaining({ line: 2, excerpt: "has has", highlight: " has has " }),
    ]);
  });

  it("ignores case, correct doubles, numbers, and code", () => {
    expect(excerpts("The the cat sat.", "repeated-word")).toEqual(["The the"]);
    expect(
      check("He had had enough, and I know that that is fine. It costs 10 10 units. Use `the the` here."),
    ).toEqual([]);
  });

  it("takes a doubled capitalized word as a name", () => {
    expect(excerpts("They flew to Bora Bora and stayed. The The band played.", "repeated-word")).toEqual([]);
    expect(excerpts("The the cat and THE THE sign.", "repeated-word")).toEqual(["The the", "THE THE"]);
  });

  it("reports a double that can be correct without a fix", () => {
    const findings = found("It is very very good, what it is is fine, and of of course.", "repeated-word");
    expect(findings.map((finding) => [finding.excerpt, finding.fix !== undefined])).toEqual([
      ["very very", true],
      ["is is", false],
      ["of of", true],
    ]);
  });

  it("reports a repeat across a line break or emphasis without a highlight", () => {
    const findings = [
      ...found("The line ends with the\nthe same word.", "repeated-word"),
      ...found("Here the **the** word repeats.", "repeated-word"),
    ];
    expect(findings.map((finding) => finding.excerpt)).toEqual(["the the", "the the"]);
    expect(findings.map((finding) => finding.fix !== undefined)).toEqual([true, false]);
    expect(findings.every((finding) => finding.highlight === undefined)).toBe(true);
  });
});

describe("spacing", () => {
  it("reports a double space between words", () => {
    expect(found("One  two three.  Four.", "double-space")).toEqual([
      expect.objectContaining({
        excerpt: "One  two",
        suggestion: "Use one space.",
        highlight: "One  two ",
        fix: { start: 3, end: 5, replacement: " " },
      }),
      expect.objectContaining({ excerpt: "three.  Four." }),
    ]);
  });

  it("leaves indentation, hard breaks, and padded cells alone", () => {
    expect(check("  Indented start.\nLine with a hard break  \nnext line.\n\na  | b\n")).toEqual([]);
  });

  it("reports a space before punctuation", () => {
    expect(found("Hello , world .", "space-before-punctuation")).toEqual([
      expect.objectContaining({
        excerpt: "Hello ,",
        suggestion: 'Remove the space before ",".',
        fix: { start: 5, end: 6, replacement: "" },
      }),
      expect.objectContaining({ excerpt: "world ." }),
    ]);
  });

  it("reports a space before other marks, with a fix unless the note is French", () => {
    const findings = found("Is it true ? Yes ! Note : this ; that.", "space-before-punctuation");
    expect(findings.map((finding) => [finding.excerpt, finding.fix !== undefined])).toEqual([
      ["true ?", true],
      ["Yes !", true],
      ["Note :", true],
      ["this ;", true],
    ]);
    const french = found("Est-ce que vous venez ? Oui ! Merci .", "space-before-punctuation");
    expect(french.map((finding) => [finding.excerpt, finding.fix !== undefined])).toEqual([
      ["venez ?", false],
      ["Oui !", false],
      ["Merci .", true],
    ]);
  });

  it("accepts an ellipsis, an emoticon, a dotted name, and a ratio", () => {
    expect(
      check("Wait ... what. Well . . . fine. Smile :) now. Use .NET here. A ratio of 3 : 1 works."),
    ).toEqual([]);
  });

  it("reports a missing space after punctuation, with a fix", () => {
    const findings = found("It ended.Then we left,and went home;then slept!Really?Yes.", "missing-space");
    expect(findings.map((finding) => [finding.excerpt, finding.suggestion])).toEqual([
      ["ended.Then", 'Add a space after ".".'],
      ["left,and", 'Add a space after ",".'],
      ["home;then", 'Add a space after ";".'],
    ]);
    expect(findings[0].highlight).toBe(" ended.Then ");
    expect(findings[0].fix).toEqual({ start: 9, end: 9, replacement: " " });
    expect(findings.every((finding) => finding.fix !== undefined)).toBe(true);
  });

  it("accepts numbers, addresses, file names, abbreviations, and value lists", () => {
    expect(
      check(
        "Visit example.org or read notes.md, version 1.2.3 at 10:30, e.g.this, U.S.A, Node.js, README.md, and red,green,blue values. A key:value pair and a host:port pair stay.",
      ),
    ).toEqual([]);
  });

  it("offers only the mechanical rules for fixing", () => {
    const source = "It was written very  badly ,and and so on.";
    expect(checkMechanics(source).map((finding) => finding.ruleId)).toEqual([
      "repeated-word",
      "double-space",
    ]);
    expect(check(source).map((finding) => finding.ruleId)).toEqual([
      "repeated-word",
      "double-space",
      "passive-voice",
      "weasel-word",
    ]);
  });
});

describe("sentence starting lowercase", () => {
  it("reports a lowercase word after a full stop", () => {
    expect(found("This works. then it fails. Fine.", "lowercase-sentence")).toEqual([
      expect.objectContaining({
        line: 1,
        excerpt: "works. then",
        suggestion: 'Start the sentence with a capital letter: "Then".',
        highlight: " works. then ",
      }),
    ]);
  });

  it("reports a paragraph that starts lowercase", () => {
    expect(found("# Title\n\nthe first sentence starts low.\n", "lowercase-sentence")).toEqual([
      expect.objectContaining({ line: 3, excerpt: "the first sentence", highlight: "\nthe first sentence " }),
    ]);
  });

  it("accepts fragments, list items, and text that continues code or a colon", () => {
    const source = [
      "some label",
      "",
      "- apples and pears.",
      "",
      "Run this:",
      "",
      "```",
      "command",
      "```",
      "",
      "then restart the app.",
      "",
      "We need:",
      "",
      "more tests for this.",
    ].join("\n");
    expect(found(source, "lowercase-sentence")).toEqual([]);
  });

  it("accepts abbreviations, names, an ellipsis, and quoted speech", () => {
    const source =
      'Use tools, e.g. hammers, i.e. things. See approx. five items etc. and more. Done. iPhone sales rose. Done. npm-check passed. Wait... what now. "Stop!" he said. Ask Dr. sample. The U.S.A. is big, and at 5 p.m. we left.';
    expect(found(source, "lowercase-sentence")).toEqual([]);
  });
});

describe("style", () => {
  it("reports passive voice with adverbs in between", () => {
    const source =
      "The report was written by the team. The code is being reviewed. It was not quickly fixed. Mistakes were made, and it wasn't seen.";
    expect(excerpts(source, "passive-voice")).toEqual([
      "was written",
      "is being reviewed",
      "was not quickly fixed",
      "were made",
      "wasn't seen",
    ]);
    expect(found(source, "passive-voice")[0]).toMatchObject({
      severity: "suggestion",
      highlight: " was written ",
    });
  });

  it("accepts states, adjectives, and words that only end in ed", () => {
    expect(
      excerpts("She is tired and was interested. It is indeed true. The sky is red. They are happy.", "passive-voice"),
    ).toEqual([]);
    expect(excerpts("It was written.", "passive-voice", { checkPassive: false })).toEqual([]);
  });

  it("reports weasel words and phrases, but not inside longer words", () => {
    expect(excerpts("This is very good and, of course, basically fine.", "weasel-word")).toEqual([
      "very",
      "of course",
      "basically",
    ]);
    expect(excerpts("Every delivery of a course is on time.", "weasel-word")).toEqual([]);
    expect(excerpts("This is very good.", "weasel-word", { checkWeasel: false })).toEqual([]);
  });

  it("reports wordy phrases with the shorter wording, longest phrase first", () => {
    const source =
      "We met in order to decide, due to the fact that time is short. It is important to note that we utilize tools, in order\nto finish.";
    expect(found(source, "wordy-phrase").map(({ excerpt, suggestion, line }) => [excerpt, suggestion, line])).toEqual([
      ["in order to", 'Wordy. Use "to".', 1],
      ["due to the fact that", 'Wordy. Use "because".', 1],
      ["It is important to note that", "Wordy. Cut it.", 1],
      ["utilize", 'Wordy. Use "use".', 1],
      ["in order to", 'Wordy. Use "to".', 1],
    ]);
  });

  it("reports a sentence over the limit", () => {
    const long = `Start ${words(30)}.`;
    expect(found(`Start ${words(29)}. ${long}`, "long-sentence")).toEqual([
      expect.objectContaining({
        excerpt: "Start word word word word word\u2026",
        suggestion: "31 words, over the limit of 30. Split it or cut words.",
        highlight: " Start word word word word word ",
      }),
    ]);
    expect(found(`Start ${words(11)}.`, "long-sentence", { maxSentenceWords: 10 })).toHaveLength(1);
  });

  it("reports a paragraph over the limit", () => {
    const sentence = `${words(10)}. `;
    const paragraph = sentence.repeat(LONG_PARAGRAPH_WORDS / 10).trim();
    expect(found(paragraph, "long-paragraph")).toEqual([]);
    expect(found(`${paragraph} More.`, "long-paragraph")).toEqual([
      expect.objectContaining({
        line: 1,
        suggestion: "151 words, over 150. Split it where the topic changes.",
      }),
    ]);
    expect(found(`${paragraph} More.`, "long-paragraph")[0].highlight).toBeUndefined();
  });

  it("reports a paragraph that is dense with adverbs", () => {
    expect(found("He quickly and quietly ran, then suddenly stopped.", "adverb-density")).toEqual([
      expect.objectContaining({
        excerpt: "quickly, quietly, suddenly",
        suggestion: "3 adverbs in 8 words. Keep the ones that change the meaning.",
      }),
    ]);
    expect(found("The family is friendly and likely early, only daily.", "adverb-density")).toEqual([]);
    expect(found(`He quickly ran. ${words(100)} quietly, then suddenly.`, "adverb-density")).toEqual([]);
  });

  it("checks headings for words but not as sentences", () => {
    const source = "## this is very much the the heading\n";
    expect(check(source).map((finding) => finding.ruleId)).toEqual(["repeated-word", "weasel-word"]);
  });
});

describe("checkNote", () => {
  it("orders findings by rule and then by line", () => {
    const source = "It is very good.\n\nIt is the the end.\n\nIt was was really made.";
    expect(check(source).map((finding) => [finding.ruleId, finding.line])).toEqual([
      ["repeated-word", 3],
      ["repeated-word", 5],
      ["passive-voice", 5],
      ["weasel-word", 1],
      ["weasel-word", 5],
    ]);
  });

  it("keeps the word lists near the sizes the guide names", () => {
    expect(WEASEL_WORDS).toHaveLength(40);
    expect(IRREGULAR_PARTICIPLES.size).toBeGreaterThanOrEqual(140);
    expect(IRREGULAR_PARTICIPLES.size).toBeLessThanOrEqual(160);
    expect(WORDY_PHRASES.length).toBeGreaterThanOrEqual(60);
    expect(new Set(WORDY_PHRASES.map(([phrase]) => phrase)).size).toBe(WORDY_PHRASES.length);
    expect(Object.keys(RULES)).toHaveLength(11);
  });
});
