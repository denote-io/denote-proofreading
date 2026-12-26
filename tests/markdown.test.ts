import { describe, expect, it } from "vitest";
import { OPAQUE, readBlocks } from "../src/markdown";

const texts = (source: string) => readBlocks(source).map((block) => block.text);
const kinds = (source: string) => readBlocks(source).map((block) => block.kind);

describe("readBlocks", () => {
  it("leaves out frontmatter, code, display math, tables, and raw HTML", () => {
    const source = [
      "---",
      "title: Sample the the",
      "---",
      "# Heading one",
      "",
      "First paragraph.",
      "",
      "```js",
      'const repeated = "the the";',
      "```",
      "",
      "$$",
      "x = y",
      "$$",
      "",
      "| name | value |",
      "| ---- | ----- |",
      "| one  | two   |",
      "",
      "<pre>",
      "kept  as  is",
      "</pre>",
      "",
      "Last paragraph.",
    ].join("\n");
    const blocks = readBlocks(source);
    expect(blocks.map((block) => block.text)).toEqual([
      "Heading one",
      "First paragraph.",
      "Last paragraph.",
    ]);
    expect(blocks.map((block) => block.kind)).toEqual(["heading", "paragraph", "paragraph"]);
    expect(blocks.map((block) => block.afterSkipped)).toEqual([false, false, true]);
  });

  it("leaves out TOML frontmatter, and reads a note whose frontmatter never closes", () => {
    expect(texts('+++\ntitle = "Sample  title"\n+++\n\nText.')).toEqual(["Text."]);
    expect(texts("---\n\nText after a rule.")).toEqual(["Text after a rule."]);
    expect(texts("---\n\nFirst part.\n\n---\n\nSecond part.")).toEqual(["First part.", "Second part."]);
    expect(texts("---\n---\nText.")).toEqual(["Text."]);
    expect(texts("\uFEFF---\ntitle: Sample  title\n---\nText.")).toEqual(["Text."]);
  });

  it("treats a table without outer pipes and one display math line as skipped", () => {
    expect(texts("name | value\n--- | ---\none | two\n\n$$ a + b $$\n\nAfter.")).toEqual(["After."]);
  });

  it("hides the rest of the note behind a fence that never closes", () => {
    expect(texts("Text.\n\n~~~\ncode the the\n\nmore code")).toEqual(["Text."]);
  });

  it("keeps a fence closed by a longer run and ignores inline triple backticks", () => {
    expect(texts("````\n```\ncode\n````\n\nUse ```x``` here.")).toEqual([`Use ${OPAQUE} here.`]);
  });

  it("skips indented code but not an indented paragraph of a list item", () => {
    expect(texts("Intro.\n\n    code line  here\n\nOutro.")).toEqual(["Intro.", "Outro."]);
    expect(texts("- item\n\n    continued paragraph")).toEqual(["item", "continued paragraph"]);
    expect(texts("- item\n\n      code  in the item\n\n  back in the item")).toEqual([
      "item",
      "back in the item",
    ]);
    expect(texts("1. one\n   - nested\n\n         nested  code\n\n   outer again\n\n       outer  code")).toEqual([
      "one",
      "nested",
      "outer again",
    ]);
  });

  it("replaces inline code, addresses, and math with a placeholder", () => {
    expect(
      texts("Run `npm ci` and see https://example.org/docs. Mail sample@example.org or <https://example.org>."),
    ).toEqual([`Run ${OPAQUE} and see ${OPAQUE}. Mail ${OPAQUE} or ${OPAQUE}.`]);
    expect(texts("Cost is $5 and $10, but $x^2$ is math and $$y$$ too.")).toEqual([
      `Cost is $5 and $10, but ${OPAQUE} is math and ${OPAQUE} too.`,
    ]);
    expect(texts("See (www.example.org/a_(b)), then stop.")).toEqual([`See (${OPAQUE}), then stop.`]);
  });

  it("keeps link labels and drops targets, images, wiki links, and footnote marks", () => {
    expect(
      texts(
        "Read [the guide](https://example.org/a_(b)) and ![chart](img/chart.png), or [[Other note]] and a footnote[^1].",
      ),
    ).toEqual([`Read the guide and ${OPAQUE}, or ${OPAQUE} and a footnote.`]);
    expect(texts('[ref]: https://example.org "Title"\n\nSee [the label][ref] and [plain] text.')).toEqual([
      "See the label and [plain] text.",
    ]);
  });

  it("drops emphasis markers and keeps operators, escapes, and snake case", () => {
    expect(
      texts("A **bold** and _soft_ word, snake_case stays, 2 * 3 and x == y stay, \\*literal\\*, ~~gone~~ and ==marked==."),
    ).toEqual(["A bold and soft word, snake_case stays, 2 * 3 and x == y stay, *literal*, gone and marked."]);
  });

  it("drops HTML tags and comments without leaving a double space", () => {
    expect(
      texts('Some <span class="x">text</span> <!-- hidden --> stays &amp; ok, press <kbd>Ctrl</kbd>.'),
    ).toEqual([`Some text stays ${OPAQUE} ok, press ${OPAQUE}.`]);
  });

  it("splits headings, list items, quotes, and callouts into blocks", () => {
    const source = [
      "## Title ##",
      "- [ ] first task",
      "- second item",
      "  continues here",
      "",
      "1. one",
      "2) two",
      "",
      "> quoted text",
      "> goes on",
      "",
      "> [!NOTE]",
      "> Callout body.",
      "",
      "Setext title",
      "------------",
      "",
      "[^1]: Footnote text.",
    ].join("\n");
    expect(texts(source)).toEqual([
      "Title",
      "first task",
      "second item\ncontinues here",
      "one",
      "two",
      "quoted text\ngoes on",
      "Callout body.",
      "Setext title",
      "Footnote text.",
    ]);
    expect(kinds(source)).toEqual([
      "heading",
      "item",
      "item",
      "item",
      "item",
      "paragraph",
      "paragraph",
      "heading",
      "item",
    ]);
  });

  it("starts a list inside a paragraph only for a bullet or the number one", () => {
    expect(texts("In the year\n2031. things changed\n- then a list")).toEqual([
      "In the year\n2031. things changed",
      "then a list",
    ]);
  });

  it("maps every kept character to its place in the note, also with Windows line ends", () => {
    const source = "---\r\nkey: value\r\n---\r\nOne  **two**.\r\nThree `x` four.\r\n\r\n> Quote [here](https://example.org).\r\n";
    const blocks = readBlocks(source);
    expect(blocks.map((block) => block.text)).toEqual([
      `One  two.\nThree ${OPAQUE} four.`,
      "Quote here.",
    ]);
    for (const block of blocks) {
      expect(block.offsets).toHaveLength(block.text.length);
      [...block.text].forEach((char, index) => {
        if (char !== OPAQUE) {
          expect(source[block.offsets[index]]).toBe(char);
        }
      });
    }
    const code = blocks[0].offsets[blocks[0].text.indexOf(OPAQUE)];
    expect(source.slice(code)).toMatch(/^`x` four/);
  });
});
