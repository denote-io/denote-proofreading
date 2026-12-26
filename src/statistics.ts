import type { Sentence, Word } from "./text";

export interface Statistics {
  words: number;
  sentences: number;
  /** Words per sentence in running text, or null without a sentence. */
  averageSentenceLength: number | null;
  /** Flesch reading ease from 0 to 100, or null without a sentence. */
  readingEase: number | null;
  readingMinutes: number;
}

/** Text of one block. Headings count as words but not as sentences. */
export interface MeasuredText {
  heading: boolean;
  words: readonly Word[];
  sentences: readonly Sentence[];
}

const READING_WORDS_PER_MINUTE = 200;

/** Estimates the syllables of an English word from its vowel groups. */
export function syllablesOf(word: string): number {
  const letters = word
    .normalize("NFD")
    .toLowerCase()
    .replace(/[^a-z]/g, "");
  if (letters.length <= 3) {
    return 1;
  }
  const stem = letters
    .replace(/(?:[^laeiouy]es|[^aeiouytd]ed|[^laeiouy]e)$/, "")
    .replace(/^y/, "");
  return Math.max(1, stem.match(/[aeiouy]{1,2}/g)?.length ?? 1);
}

export function measure(texts: readonly MeasuredText[]): Statistics {
  let words = 0;
  let sentences = 0;
  let sentenceWords = 0;
  let syllables = 0;
  for (const text of texts) {
    words += text.words.length;
    if (text.heading) {
      continue;
    }
    for (const sentence of text.sentences) {
      sentences += 1;
      sentenceWords += sentence.words.length;
      for (const word of sentence.words) {
        syllables += syllablesOf(word.text);
      }
    }
  }
  const average = sentences === 0 ? null : sentenceWords / sentences;
  const ease =
    average === null
      ? null
      : 206.835 - 1.015 * average - 84.6 * (syllables / sentenceWords);
  return {
    words,
    sentences,
    averageSentenceLength: average,
    readingEase: ease === null ? null : Math.min(100, Math.max(0, ease)),
    readingMinutes: words / READING_WORDS_PER_MINUTE,
  };
}

export function readingEaseLabel(score: number): string {
  const bands: ReadonlyArray<readonly [number, string]> = [
    [90, "very easy"],
    [80, "easy"],
    [70, "fairly easy"],
    [60, "plain English"],
    [50, "fairly difficult"],
    [30, "difficult"],
  ];
  return bands.find(([minimum]) => score >= minimum)?.[1] ?? "very difficult";
}
