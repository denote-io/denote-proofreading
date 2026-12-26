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

  it("fixes every spacing and repeated word finding", () => {
    const source = "It is very very good,then done.Next one ! Is it ? Yes : it is ; really.\n";
    expect(fixNote(source)).toEqual({
      content: "It is very good, then done. Next one! Is it? Yes: it is; really.\n",
      total: 7,
      byRule: [
        { title: "Repeated word", count: 1 },
        { title: "Space before punctuation", count: 4 },
        { title: "Missing space after punctuation", count: 2 },
      ],
    });
  });

  it("leaves repeats that can be correct, names, and code names", () => {
    const source = [
      "What it is is fine, and he gave her her book.",
      "They flew to Bora Bora. Call fmt.Println or use asp.Net here.",
      "A key:value pair at 10:30, e.g. in file.txt or 3.14.",
      "",
    ].join("\n");
    expect(fixNote(source)).toEqual({ content: source, total: 0, byRule: [] });
  });

  it("keeps the spaces that French sets before a mark", () => {
    const source = "Bonjour ! Comment allez-vous ? Voici : oui ; non.\n";
    expect(fixNote(source)).toEqual({ content: source, total: 0, byRule: [] });
  });

  it("keeps the line break of a repeat, and never empties a line", () => {
    expect(fixNote("It ends with the\nthe same word.\n").content).toBe("It ends with the\nsame word.\n");
    const kept = "It ends with the\nthe\nsame word, and the\nthe # sign.\n";
    expect(fixNote(kept)).toEqual({ content: kept, total: 0, byRule: [] });
    expect(fixNote("> It ends with the\n> the same word.\n").content).toBe(
      "> It ends with the\n> same word.\n",
    );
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

  it("keeps a repeat across emphasis, hard breaks, and Windows line ends", () => {
    const source = "The line ends with the\r\nthe same word.  \r\nHere the **the** word  repeats.\r\n";
    expect(fixNote(source)).toEqual({
      content: "The line ends with the\r\nsame word.  \r\nHere the **the** word repeats.\r\n",
      total: 2,
      byRule: [{ title: "Repeated word", count: 1 }, { title: "Double space", count: 1 }],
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
