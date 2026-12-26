import { describe, expect, it } from "vitest";
import { checkNote } from "../src/rules";
import { readingEaseLabel, syllablesOf } from "../src/statistics";
import { sentencesOf, wordsOf } from "../src/text";

const options = { maxSentenceWords: 30, checkPassive: true, checkWeasel: true };

function sentences(text: string): string[] {
  return sentencesOf(text, wordsOf(text)).map((sentence) => text.slice(sentence.start, sentence.end));
}

describe("wordsOf", () => {
  it("takes a number with separators as one word", () => {
    expect(wordsOf("Version 1.2.3 at 10:30 costs 1,000.50 units, v2 too.").map((word) => word.text)).toEqual([
      "Version",
      "1.2.3",
      "at",
      "10:30",
      "costs",
      "1,000.50",
      "units",
      "v2",
      "too",
    ]);
  });

  it("keeps contractions together and splits at hyphens and slashes", () => {
    expect(wordsOf("Don\u2019t re-run it's 3rd and/or test.").map((word) => word.lower)).toEqual([
      "don't",
      "re",
      "run",
      "it's",
      "3rd",
      "and",
      "or",
      "test",
    ]);
  });
});

describe("sentencesOf", () => {
  it("splits at closing punctuation followed by white space", () => {
    expect(sentences('It works. Does it? Yes! "Fine." Then done')).toEqual([
      "It works.",
      "Does it?",
      "Yes!",
      '"Fine."',
      "Then done",
    ]);
  });

  it("does not split inside tokens, after abbreviations, or after initials", () => {
    expect(
      sentences("Version 1.2.3 of notes.md is out, e.g. for Dr. Sample and J. Doe. See fig. 2 etc. and more."),
    ).toEqual([
      "Version 1.2.3 of notes.md is out, e.g. for Dr. Sample and J. Doe.",
      "See fig. 2 etc. and more.",
    ]);
  });

  it("ends a sentence at a closing abbreviation only before a capital", () => {
    expect(sentences("We met at 9 a.m. Then we left. Bring pens etc. and paper.")).toEqual([
      "We met at 9 a.m.",
      "Then we left.",
      "Bring pens etc. and paper.",
    ]);
  });

  it("treats an ellipsis as a pause unless a capital follows", () => {
    expect(sentences("Wait... what now. Well\u2026 Fine.")).toEqual(["Wait... what now.", "Well\u2026", "Fine."]);
    expect(sentences("Well . . . fine then. It ended . Next one.")).toEqual([
      "Well . . . fine then.",
      "It ended .",
      "Next one.",
    ]);
  });

  it("leaves out punctuation without words", () => {
    expect(sentences("... !!! Done.")).toEqual(["Done."]);
  });
});

describe("statistics", () => {
  it("estimates syllables from vowel groups", () => {
    expect(
      ["cat", "table", "reading", "syllable", "jumped", "wanted", "make", "the", "rhythm"].map(syllablesOf),
    ).toEqual([1, 2, 2, 3, 1, 2, 1, 1, 1]);
  });

  it("counts words, sentences, and reading time", () => {
    const { statistics } = checkNote("# Title here\n\nThe cat sat. The dog ran.\n\n- one more item\n", options);
    expect(statistics).toEqual({
      words: 11,
      sentences: 3,
      averageSentenceLength: 3,
      readingEase: 100,
      readingMinutes: 11 / 200,
    });
  });

  it("scores long words and long sentences as harder to read", () => {
    const easy = checkNote("The cat sat on the mat. The dog ran to the park.", options).statistics;
    const hard = checkNote(
      "Organizational considerations necessitate comprehensive documentation regarding infrastructure provisioning responsibilities, notwithstanding considerable administrative complications.",
      options,
    ).statistics;
    expect(easy.readingEase).toBeGreaterThan(90);
    expect(hard.readingEase).toBe(0);
    expect(hard.sentences).toBe(1);
    expect(hard.averageSentenceLength).toBe(13);
  });

  it("has no averages for a note without prose", () => {
    expect(checkNote("---\ntitle: Empty\n---\n\n```\ncode only\n```\n", options)).toEqual({
      findings: [],
      statistics: {
        words: 0,
        sentences: 0,
        averageSentenceLength: null,
        readingEase: null,
        readingMinutes: 0,
      },
    });
  });

  it("names the reading ease bands", () => {
    expect([95, 85, 75, 65, 55, 40, 10].map(readingEaseLabel)).toEqual([
      "very easy",
      "easy",
      "fairly easy",
      "plain English",
      "fairly difficult",
      "difficult",
      "very difficult",
    ]);
  });
});
