import {
  excerptOf,
  highlightPattern,
  lineCounter,
  type Finding,
  type Fix,
  type Severity,
} from "./findings";
import { readBlocks, type Block } from "./markdown";
import { measure, type Statistics } from "./statistics";
import { adjacent, sentencesOf, wordsOf, type Sentence, type Word } from "./text";
import {
  ALLOWED_REPEATS,
  BE_FORMS,
  ENGLISH_WORDS,
  FRENCH_WORDS,
  IRREGULAR_PARTICIPLES,
  JUDGED_REPEATS,
  NOT_ADVERBS,
  NOT_PARTICIPLES,
  PASSIVE_FILLERS,
  WEASEL_WORDS,
  WORDY_PHRASES,
} from "./wordlists";

/** The local rules, in the order the report lists them. */
export const RULES = {
  "repeated-word": { title: "Repeated word", severity: "warning" },
  "double-space": { title: "Double space", severity: "warning" },
  "space-before-punctuation": { title: "Space before punctuation", severity: "warning" },
  "missing-space": { title: "Missing space after punctuation", severity: "warning" },
  "lowercase-sentence": { title: "Sentence starting lowercase", severity: "warning" },
  "passive-voice": { title: "Passive voice", severity: "suggestion" },
  "weasel-word": { title: "Weasel and filler words", severity: "suggestion" },
  "wordy-phrase": { title: "Wordy phrases", severity: "suggestion" },
  "long-sentence": { title: "Long sentence", severity: "suggestion" },
  "long-paragraph": { title: "Long paragraph", severity: "suggestion" },
  "adverb-density": { title: "Adverb density", severity: "suggestion" },
} as const satisfies Record<string, { title: string; severity: Severity }>;

export type RuleId = keyof typeof RULES;

export interface CheckOptions {
  maxSentenceWords: number;
  checkPassive: boolean;
  checkWeasel: boolean;
}

export interface CheckResult {
  findings: Finding[];
  statistics: Statistics;
}

export const LONG_PARAGRAPH_WORDS = 150;
const ADVERB_MINIMUM = 3;
const ADVERB_SHARE = 0.04;
const OPENING_WORDS = 6;

const RULE_ORDER = Object.keys(RULES);
const NAME = /^\p{Lu}\p{Ll}+$/u;
const TERMINATED = /[.!?]["'\u201D\u2019)\]]*\s*$/;
const OPENING = "[(\"'\\u201C\\u2018[]*";
const TRAILING = "[)\\]\"'\\u201D\\u2019.,;:!?]*";
// "fmt.Println" and "asp.Net" have the shape of two joined sentences: the first
// part has no vowel, or the second is a known suffix.
const CODE_NAME = new RegExp(`^${OPENING}(?:[^aeiouy.]+\\.|\\p{Ll}+\\.(?:Net|Js|Io|Ai)(?!\\p{L}))`, "u");
const CLAUSE_LEFT = new RegExp(`^${OPENING}[\\p{L}'\\u2019]{2,}$`, "u");
const CLAUSE_RIGHT = new RegExp(`^[\\p{L}'\\u2019]{2,}${TRAILING}$`, "u");
const SENTENCE_LEFT = new RegExp(`^${OPENING}\\p{Ll}{2,}$`, "u");
const SENTENCE_RIGHT = new RegExp(`^\\p{Lu}\\p{Ll}+${TRAILING}$`, "u");

interface Scope {
  source: string;
  lineOf: (offset: number) => number;
  block: Block;
  words: Word[];
  sentences: Sentence[];
  previous: Block | null;
  french: boolean;
}

interface Extra {
  excerpt?: string;
  /** Block range to highlight instead of the flagged one, or null for none. */
  mark?: readonly [number, number] | null;
  fix?: Fix;
}

interface Phrase {
  tokens: string[];
  replacement: string;
}

type PhraseIndex = ReadonlyMap<string, Phrase[]>;

function indexPhrases(entries: ReadonlyArray<readonly [string, string]>): PhraseIndex {
  const index = new Map<string, Phrase[]>();
  for (const [phrase, replacement] of entries) {
    const tokens = phrase.split(" ");
    index.set(tokens[0], [...(index.get(tokens[0]) ?? []), { tokens, replacement }]);
  }
  for (const phrases of index.values()) {
    phrases.sort((a, b) => b.tokens.length - a.tokens.length);
  }
  return index;
}

const WEASEL_INDEX = indexPhrases(WEASEL_WORDS.map((phrase) => [phrase, ""] as const));
const WORDY_INDEX = indexPhrases(WORDY_PHRASES);

/**
 * Range of the note behind a range of block text, or null when Markdown
 * syntax sits inside it. Only such ranges can be highlighted or fixed.
 */
function noteRange(scope: Scope, start: number, end: number): [number, number] | null {
  const from = scope.block.offsets[start];
  const to = from + (end - start);
  return scope.source.slice(from, to) === scope.block.text.slice(start, end) ? [from, to] : null;
}

function flag(
  scope: Scope,
  ruleId: RuleId,
  start: number,
  end: number,
  suggestion: string,
  extra: Extra = {},
): Finding {
  const { block, source } = scope;
  const mark = extra.mark === undefined ? ([start, end] as const) : extra.mark;
  const range = mark ? noteRange(scope, mark[0], mark[1]) : null;
  const highlight = range ? highlightPattern(source, range[0], range[1]) : undefined;
  return {
    ruleId,
    title: RULES[ruleId].title,
    severity: RULES[ruleId].severity,
    line: scope.lineOf(block.offsets[start]),
    excerpt: extra.excerpt ?? excerptOf(block.text.slice(start, end)),
    suggestion,
    ...(highlight === undefined ? {} : { highlight }),
    ...(extra.fix ? { fix: extra.fix } : {}),
  };
}

/** Widens a range to the white space around it. */
function tokenSpan(text: string, start: number, end: number): [number, number] {
  let from = start;
  let to = end;
  while (from > 0 && !/\s/.test(text[from - 1])) {
    from -= 1;
  }
  while (to < text.length && !/\s/.test(text[to])) {
    to += 1;
  }
  return [from, to];
}

/**
 * Removes the second word. Across a line break the break stays, and the word
 * goes only when another word follows it, so no line ends up empty or starts
 * with a character that Markdown reads as syntax.
 */
function repeatFix(scope: Scope, first: Word, second: Word): Fix | undefined {
  if (JUDGED_REPEATS.has(first.lower)) {
    return undefined;
  }
  const { text } = scope.block;
  let range: [number, number] | null;
  if (text.slice(first.end, second.start).includes("\n")) {
    const gap = /^[ \t]+(?=\p{L})/u.exec(text.slice(second.end));
    range = gap ? noteRange(scope, second.start, second.end + gap[0].length) : null;
  } else {
    range = noteRange(scope, first.end, second.end);
  }
  return range ? { start: range[0], end: range[1], replacement: "" } : undefined;
}

function repeatedWords(scope: Scope): Finding[] {
  const { block, words } = scope;
  const found: Finding[] = [];
  for (let index = 0; index + 1 < words.length; index += 1) {
    const first = words[index];
    const second = words[index + 1];
    if (
      first.lower !== second.lower ||
      !/\p{L}/u.test(first.text) ||
      ALLOWED_REPEATS.has(first.lower) ||
      // A doubled capitalized word is a name, such as a place.
      (first.text === second.text && NAME.test(first.text)) ||
      !adjacent(block.text, first, second)
    ) {
      continue;
    }
    found.push(
      flag(scope, "repeated-word", first.start, second.end, `Remove the second "${second.text}".`, {
        fix: repeatFix(scope, first, second),
      }),
    );
  }
  return found;
}

function doubleSpaces(scope: Scope): Finding[] {
  const { text } = scope.block;
  const found: Finding[] = [];
  for (const match of text.matchAll(/ {2,}/g)) {
    const end = match.index + match[0].length;
    const before = text[match.index - 1];
    const after = text[end];
    // Table cells are padded on purpose, and a space before punctuation has its own rule.
    if (before === undefined || after === undefined || /[\s|]/.test(before) || /[\s|,.;:!?]/.test(after)) {
      continue;
    }
    const range = noteRange(scope, match.index, end);
    if (range) {
      const [from, to] = tokenSpan(text, match.index, end);
      found.push(
        flag(scope, "double-space", from, to, "Use one space.", {
          fix: { start: range[0], end: range[1], replacement: " " },
        }),
      );
    }
  }
  return found;
}

function spacesBeforePunctuation(scope: Scope): Finding[] {
  const { text } = scope.block;
  const found: Finding[] = [];
  for (const match of text.matchAll(/[ \t]+([,.;:!?])/g)) {
    const mark = match[1];
    const markAt = match.index + match[0].length - 1;
    const before = text[match.index - 1];
    const after = text[markAt + 1];
    // An emoticon, an ellipsis, or a name such as .NET follows the mark with more than a space.
    const closes = mark === ":" || mark === ";" ? /\s/ : /[\s"'\u201D\u2019)]/;
    const spacedEllipsis = mark === "." && /^[ \t]*\./.test(text.slice(markAt + 1));
    if (
      before === undefined ||
      !/[\p{L})"\u201D\u2019]/u.test(before) ||
      (after !== undefined && !closes.test(after)) ||
      spacedEllipsis
    ) {
      continue;
    }
    const range = noteRange(scope, match.index, markAt + 1);
    if (range) {
      const [from] = tokenSpan(text, match.index, match.index);
      found.push(
        flag(scope, "space-before-punctuation", from, markAt + 1, `Remove the space before "${mark}".`, {
          fix:
            mark === "," || mark === "." || !scope.french
              ? { start: range[0], end: range[1] - 1, replacement: "" }
              : undefined,
        }),
      );
    }
  }
  return found;
}

/**
 * Two words joined by a mark, such as "end.Next" or "left,and". Numbers,
 * abbreviations, file names, and lists of values do not have that shape. A
 * colon is left out, because "key:value" is common in notes.
 */
function missingSpaces(scope: Scope): Finding[] {
  const { text } = scope.block;
  const found: Finding[] = [];
  for (const match of text.matchAll(/[,.;!?]/g)) {
    const at = match.index;
    const mark = match[0];
    const [from, to] = tokenSpan(text, at, at + 1);
    const ends = mark === "." || mark === "!" || mark === "?";
    if (
      !(ends ? SENTENCE_LEFT : CLAUSE_LEFT).test(text.slice(from, at)) ||
      !(ends ? SENTENCE_RIGHT : CLAUSE_RIGHT).test(text.slice(at + 1, to))
    ) {
      continue;
    }
    const range = noteRange(scope, from, to);
    if (range) {
      const insertAt = range[0] + at + 1 - from;
      found.push(
        flag(scope, "missing-space", from, to, `Add a space after "${mark}".`, {
          fix:
            mark === "." && CODE_NAME.test(text.slice(from, to))
              ? undefined
              : { start: insertAt, end: insertAt, replacement: " " },
        }),
      );
    }
  }
  return found;
}

/** A paragraph that is a full sentence and does not continue a list, code, or a colon. */
function startsParagraph(scope: Scope): boolean {
  const { block, previous } = scope;
  return (
    block.kind === "paragraph" &&
    !block.afterSkipped &&
    TERMINATED.test(block.text) &&
    (previous === null || previous.kind === "heading" || TERMINATED.test(previous.text))
  );
}

function lowercaseSentences(scope: Scope): Finding[] {
  const { block, sentences } = scope;
  const found: Finding[] = [];
  sentences.forEach((sentence, index) => {
    const first = sentence.words[0];
    const after = block.text[first.end];
    // Names such as iPhone, file.txt, or a_name are lowercase on purpose.
    const plain =
      first.start === sentence.start &&
      /^[\p{Ll}'\u2019]+$/u.test(first.text) &&
      (after === undefined ||
        /[\s,;:!?]/.test(after) ||
        (after === "." && sentence.words.length === 1));
    const before = sentences[index - 1];
    const follows =
      index === 0
        ? startsParagraph(scope)
        : before.closers === "" && /^(?:\.|[!?]+)$/.test(before.mark);
    if (!plain || !follows) {
      return;
    }
    const from = index === 0 ? first.start : before.words[before.words.length - 1].start;
    const to = index === 0 ? sentence.words[Math.min(2, sentence.words.length - 1)].end : first.end;
    const capital = first.text[0].toUpperCase() + first.text.slice(1);
    found.push(
      flag(
        scope,
        "lowercase-sentence",
        first.start,
        first.end,
        `Start the sentence with a capital letter: "${capital}".`,
        { excerpt: excerptOf(block.text.slice(from, to)), mark: [from, to] },
      ),
    );
  });
  return found;
}

function isParticiple(word: string): boolean {
  return (
    IRREGULAR_PARTICIPLES.has(word) ||
    (word.length >= 4 && word.endsWith("ed") && !NOT_PARTICIPLES.has(word))
  );
}

/** A form of "to be", up to two adverbs, and a past participle. */
function passiveVoice(scope: Scope): Finding[] {
  const { block, words } = scope;
  const found: Finding[] = [];
  for (let index = 0; index < words.length; index += 1) {
    if (!BE_FORMS.has(words[index].lower)) {
      continue;
    }
    let next = index + 1;
    const joined = () => next < words.length && adjacent(block.text, words[next - 1], words[next]);
    const isFiller = (word: string) =>
      PASSIVE_FILLERS.has(word) || (word.length > 3 && word.endsWith("ly"));
    while (next <= index + 2 && joined() && isFiller(words[next].lower)) {
      next += 1;
    }
    if (joined() && isParticiple(words[next].lower)) {
      found.push(
        flag(
          scope,
          "passive-voice",
          words[index].start,
          words[next].end,
          "Passive voice. Name who does it when that reads better.",
        ),
      );
      index = next;
    }
  }
  return found;
}

function phraseAt(scope: Scope, index: PhraseIndex, at: number): Phrase | null {
  const { block, words } = scope;
  const matches = (phrase: Phrase) =>
    at + phrase.tokens.length <= words.length &&
    phrase.tokens.every(
      (token, offset) =>
        words[at + offset].lower === token &&
        (offset === 0 || adjacent(block.text, words[at + offset - 1], words[at + offset])),
    );
  return index.get(words[at].lower)?.find(matches) ?? null;
}

function phrases(
  scope: Scope,
  ruleId: RuleId,
  index: PhraseIndex,
  advise: (phrase: Phrase) => string,
): Finding[] {
  const { words } = scope;
  const found: Finding[] = [];
  for (let at = 0; at < words.length; at += 1) {
    const phrase = phraseAt(scope, index, at);
    if (phrase) {
      const last = words[at + phrase.tokens.length - 1];
      found.push(flag(scope, ruleId, words[at].start, last.end, advise(phrase)));
      at += phrase.tokens.length - 1;
    }
  }
  return found;
}

function opening(scope: Scope, words: readonly Word[]): { end: number; excerpt: string } {
  let last = words[0];
  for (const word of words.slice(1, OPENING_WORDS)) {
    if (scope.block.text.slice(last.end, word.start).includes("\n")) {
      break;
    }
    last = word;
  }
  const excerpt = excerptOf(scope.block.text.slice(words[0].start, last.end));
  return { end: last.end, excerpt: excerpt.endsWith("\u2026") ? excerpt : `${excerpt}\u2026` };
}

function longSentences(scope: Scope, limit: number): Finding[] {
  return scope.sentences
    .filter((sentence) => sentence.words.length > limit)
    .map((sentence) => {
      const { end, excerpt } = opening(scope, sentence.words);
      return flag(
        scope,
        "long-sentence",
        sentence.words[0].start,
        end,
        `${sentence.words.length} words, over the limit of ${limit}. Split it or cut words.`,
        { excerpt },
      );
    });
}

function longParagraph(scope: Scope): Finding[] {
  const { words } = scope;
  if (words.length <= LONG_PARAGRAPH_WORDS) {
    return [];
  }
  const { end, excerpt } = opening(scope, words);
  return [
    flag(
      scope,
      "long-paragraph",
      words[0].start,
      end,
      `${words.length} words, over ${LONG_PARAGRAPH_WORDS}. Split it where the topic changes.`,
      { excerpt, mark: null },
    ),
  ];
}

function adverbDensity(scope: Scope): Finding[] {
  const { words } = scope;
  const adverbs = words.filter(
    (word) => word.lower.length >= 5 && word.lower.endsWith("ly") && !NOT_ADVERBS.has(word.lower),
  );
  if (adverbs.length < ADVERB_MINIMUM || adverbs.length / words.length <= ADVERB_SHARE) {
    return [];
  }
  const sample = [...new Set(adverbs.map((word) => word.lower))].slice(0, 6).join(", ");
  return [
    flag(
      scope,
      "adverb-density",
      words[0].start,
      words[0].end,
      `${adverbs.length} adverbs in ${words.length} words. Keep the ones that change the meaning.`,
      { excerpt: sample, mark: null },
    ),
  ];
}

const MECHANICAL = [repeatedWords, doubleSpaces, spacesBeforePunctuation, missingSpaces];

function looksFrench(words: readonly Word[]): boolean {
  const count = (list: ReadonlySet<string>) => words.filter((word) => list.has(word.lower)).length;
  return count(FRENCH_WORDS) > count(ENGLISH_WORDS);
}

function scopesOf(source: string): Scope[] {
  const lineOf = lineCounter(source);
  const blocks = readBlocks(source);
  const wordsByBlock = blocks.map((block) => wordsOf(block.text));
  const french = looksFrench(wordsByBlock.flat());
  return blocks.map((block, index) => {
    const words = wordsByBlock[index];
    return {
      source,
      lineOf,
      block,
      words,
      sentences: sentencesOf(block.text, words),
      previous: index === 0 ? null : blocks[index - 1],
      french,
    };
  });
}

function inReportOrder(findings: Finding[]): Finding[] {
  return findings.sort(
    (a, b) => RULE_ORDER.indexOf(a.ruleId) - RULE_ORDER.indexOf(b.ruleId) || a.line - b.line,
  );
}

/** The spacing and repeated word rules. A finding with a `fix` can be corrected without judgment. */
export function checkMechanics(source: string): Finding[] {
  return inReportOrder(
    scopesOf(source).flatMap((scope) => MECHANICAL.flatMap((rule) => rule(scope))),
  );
}

export function checkNote(source: string, options: CheckOptions): CheckResult {
  const scopes = scopesOf(source);
  const findings = scopes.flatMap((scope) => {
    const prose = scope.block.kind !== "heading";
    return [
      ...MECHANICAL.flatMap((rule) => rule(scope)),
      ...(prose ? lowercaseSentences(scope) : []),
      ...(options.checkPassive ? passiveVoice(scope) : []),
      ...(options.checkWeasel
        ? phrases(scope, "weasel-word", WEASEL_INDEX, () => "Vague or filler. Cut it or say it exactly.")
        : []),
      ...phrases(scope, "wordy-phrase", WORDY_INDEX, ({ replacement }) =>
        replacement === "" ? "Wordy. Cut it." : `Wordy. Use "${replacement}".`,
      ),
      ...(prose
        ? [
            ...longSentences(scope, options.maxSentenceWords),
            ...longParagraph(scope),
            ...adverbDensity(scope),
          ]
        : []),
    ];
  });
  return {
    findings: inReportOrder(findings),
    statistics: measure(
      scopes.map((scope) => ({
        heading: scope.block.kind === "heading",
        words: scope.words,
        sentences: scope.sentences,
      })),
    ),
  };
}
