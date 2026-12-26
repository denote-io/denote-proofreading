import { describe, expect, it } from "vitest";
import { fixNote } from "../src/fix";

describe("fixNote", () => {
  it("fixes spacing and repeated words and counts the fixes per rule", () => {
    const source = "This is the the first line.\nIt has  two spaces , and ends .\n";
    expect(fixNote(source)).toEqual({
      content: "This is the first line.\nIt has two spaces, and ends.\n",
      total: 4,
      byRule: [
        { title: "Repeated word", count: 1 },
        { title: "Double space", count: 1 },
        { title: "Space before punctuation", count: 2 },
      ],
    });
  });

  it("only removes characters, and leaves what needs judgment", () => {
    const source = [
      "It is very very good, and what it is is fine.",
      "They flew to Bora Bora. Call fmt.Println here,then stop.",
      "A key:value pair. Bonjour ! Comment ? Voici : oui ; non.",
      "",
    ].join("\n");
    expect(fixNote(source)).toEqual({ content: source, total: 0, byRule: [] });
  });

  it("changes nothing in frontmatter, code, tables, link targets, and math", () => {
    const source = [
      "---",
      "title: the the  title ,here",
      "---",
      "",
      "```",
      "the the  code ,here",
      "```",
      "",
      "Use `the the  code` and [a  link](https://example.org/a  ,b) with $x  ,y$ in it.",
      "",
      "| the the | cell  ,here |",
      "| ------- | ----------- |",
      "",
      "    the the  indented ,code",
      "",
    ].join("\n");
    const result = fixNote(source);
    expect(result.content).toBe(source.replace("[a  link]", "[a link]"));
    expect(result.total).toBe(1);
  });

  it("keeps a repeat across lines or emphasis, hard breaks, and Windows line ends", () => {
    const source = "The line ends with the\r\nthe same word.  \r\nHere the **the** word  repeats.\r\n";
    expect(fixNote(source)).toEqual({
      content: "The line ends with the\r\nthe same word.  \r\nHere the **the** word repeats.\r\n",
      total: 1,
      byRule: [{ title: "Double space", count: 1 }],
    });
  });

  it("keeps a byte order mark and the frontmatter behind it", () => {
    const source = "\uFEFF---\ntitle: the the  title\n---\nSome  text.\n";
    expect(fixNote(source).content).toBe("\uFEFF---\ntitle: the the  title\n---\nSome text.\n");
  });

  it("returns the note unchanged when nothing needs fixing", () => {
    const source = "# Title\n\nA clean note, with nothing to fix.\n";
    expect(fixNote(source)).toEqual({ content: source, total: 0, byRule: [] });
  });

  it("leaves nothing for a second run", () => {
    const source = "It it is here , there  and  the the  end , really.\n\n- an item  with with spaces .\n";
    const once = fixNote(source);
    expect(once.content).toBe("It is here, there and the end, really.\n\n- an item with spaces.\n");
    expect(once.total).toBe(10);
    expect(fixNote(once.content)).toEqual({ content: once.content, total: 0, byRule: [] });
  });
});
