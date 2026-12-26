import { OPAQUE } from "./markdown";
import { ABBREVIATIONS_FINAL, ABBREVIATIONS_INSIDE } from "./wordlists";

export interface Word {
  text: string;
  /** Lowercase, with a straight apostrophe. */
  lower: string;
  start: number;
  end: number;
}

export interface Sentence {
  start: number;
  end: number;
  words: Word[];
  /** Closing punctuation, empty when the text stops without any. */
  mark: string;
  /** Quotes and brackets that close after the mark. */
  closers: string;
}

// A number with separators, such as 1,000.5 or 10:30, is one word.
const WORD = /\p{N}+(?:[.,:]\p{N}+)+|[\p{L}\p{N}]+(?:['\u2019][\p{L}\p{N}]+)*/gu;
const MARK = /[.!?\u2026]+/g;
const CLOSERS = /["'\u201D\u2019)\]]*/y;
const OPENERS = /\s*["'\u201C\u2018([]*/y;
/** Letters with periods between them, such as "U.S.A" or "p.m", without the last period. */
const INITIALISM = /^(?:\p{L}\.)+\p{L}$/u;

export function wordsOf(text: string): Word[] {
  return Array.from(text.matchAll(WORD), (match) => ({
    text: match[0],
    lower: match[0].toLowerCase().replaceAll("\u2019", "'"),
    start: match.index,
    end: match.index + match[0].length,
  }));
}

/** True when only white space separates two words. */
export function adjacent(text: string, first: Word, second: Word): boolean {
  return /^\s+$/.test(text.slice(first.end, second.start));
}

function startsWithCapital(text: string, from: number): boolean {
  OPENERS.lastIndex = from;
  OPENERS.test(text);
  const next = text[OPENERS.lastIndex];
  return next !== undefined && (next === OPAQUE || /\p{Lu}/u.test(next));
}

function endsSentence(text: string, markStart: number, mark: string, end: number): boolean {
  if (mark !== ".") {
    return /^[!?]+$/.test(mark) || startsWithCapital(text, end);
  }
  let from = markStart;
  while (from > 0 && !/\s/.test(text[from - 1])) {
    from -= 1;
  }
  const token = text.slice(from, markStart).replace(/^["'\u201C\u2018([]+/, "").toLowerCase();
  if (/^\p{L}$/u.test(token) || ABBREVIATIONS_INSIDE.has(token)) {
    return false;
  }
  // A period on its own is part of a spaced ellipsis, which pauses like an abbreviation.
  const pause = token === "" || ABBREVIATIONS_FINAL.has(token) || INITIALISM.test(token);
  return !pause || startsWithCapital(text, end);
}

/**
 * Splits the text of one block into sentences. A period inside a token, after
 * a known abbreviation, or after a single letter does not end a sentence.
 * Sentences without a word are left out.
 */
export function sentencesOf(text: string, words: readonly Word[]): Sentence[] {
  const sentences: Sentence[] = [];
  const skipSpace = (from: number) => {
    let at = from;
    while (at < text.length && /\s/.test(text[at])) {
      at += 1;
    }
    return at;
  };
  let start = skipSpace(0);
  let cursor = 0;
  const close = (end: number, mark: string, closers: string) => {
    const inside: Word[] = [];
    while (cursor < words.length && words[cursor].start < end) {
      inside.push(words[cursor]);
      cursor += 1;
    }
    if (inside.length > 0) {
      sentences.push({ start, end, words: inside, mark, closers });
    }
    start = skipSpace(end);
  };
  for (const match of text.matchAll(MARK)) {
    const markEnd = match.index + match[0].length;
    CLOSERS.lastIndex = markEnd;
    const closers = CLOSERS.exec(text)?.[0] ?? "";
    const end = markEnd + closers.length;
    const after = text[end];
    if (after !== undefined && (!/\s/.test(after) || !endsSentence(text, match.index, match[0], end))) {
      continue;
    }
    close(end, match[0], closers);
  }
  if (start < text.length) {
    close(text.length, "", "");
  }
  return sentences;
}
