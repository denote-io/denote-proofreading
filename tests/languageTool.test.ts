import type { PluginNetworkRequest, PluginNetworkResponse } from "@denote/plugin-sdk";
import { describe, expect, it } from "vitest";
import manifest from "../plugin.json";
import { lineCounter } from "../src/findings";
import {
  BUDGET_MS,
  CHUNK_CHARACTERS,
  CHUNK_LIMIT,
  LANGUAGETOOL_HOSTS,
  checkWithLanguageTool,
  prepareText,
  readMatches,
  requestBody,
  resolveTarget,
  statusProblem,
  type Chunk,
  type Server,
} from "../src/languageTool";
import { readBlocks } from "../src/markdown";

const server: Server = {
  ok: true,
  url: "https://api.languagetool.org/v2/check",
  host: "api.languagetool.org",
  language: "auto",
};

function prepare(source: string) {
  return { ...prepareText(readBlocks(source)), note: { source, lineOf: lineCounter(source) } };
}

function matchOf(chunk: Chunk, phrase: string, extra: Record<string, unknown> = {}) {
  return {
    offset: chunk.text.indexOf(phrase),
    length: phrase.length,
    message: "Possible spelling mistake found.",
    replacements: [{ value: "sentence" }],
    rule: { id: "SAMPLE_SPELLING_RULE", issueType: "misspelling", category: { name: "Possible Typo" } },
    ...extra,
  };
}

function reply(matches: unknown[], language = "English (US)"): PluginNetworkResponse {
  return { status: 200, headers: {}, body: JSON.stringify({ language: { name: language }, matches }) };
}

/** A network that answers from a script and records what was asked. Nothing is sent anywhere. */
function fakeNetwork(answer: (request: PluginNetworkRequest, call: number) => PluginNetworkResponse) {
  const requests: PluginNetworkRequest[] = [];
  return {
    requests,
    request: async (request: PluginNetworkRequest) => {
      requests.push(request);
      return answer(request, requests.length);
    },
  };
}

function longNote(paragraphs: number): { source: string; paragraphs: string[] } {
  const texts = Array.from(
    { length: paragraphs },
    (_unused, index) => `Paragraph ${index + 1} ${"sample words ".repeat(40)}end.`,
  );
  return { source: `${texts.join("\n\n")}\n`, paragraphs: texts };
}

describe("resolveTarget", () => {
  it("builds the check address from a host name or an address", () => {
    expect(resolveTarget("api.languagetool.org", "auto")).toEqual(server);
    expect(resolveTarget(" https://API.LanguageToolPlus.com/v2/ ", "AUTO")).toEqual({
      ok: true,
      url: "https://api.languagetoolplus.com/v2/check",
      host: "api.languagetoolplus.com",
      language: "auto",
    });
    expect(resolveTarget("https://box.sample-tailnet.ts.net:8443/languagetool/v2/check", "en-GB")).toEqual({
      ok: true,
      url: "https://box.sample-tailnet.ts.net:8443/languagetool/v2/check",
      host: "box.sample-tailnet.ts.net",
      language: "en-GB",
    });
    expect(resolveTarget("box.sample-tailnet.ts.net/tools", "de-DE-x-simple-language")).toMatchObject({
      url: "https://box.sample-tailnet.ts.net/tools/v2/check",
    });
  });

  it("refuses a server that is not HTTPS and says how to reach a local one", () => {
    const target = resolveTarget("http://localhost:8081", "auto");
    expect(target).toEqual({ ok: false, reason: expect.stringContaining("does not use HTTPS") });
    expect(target).toEqual({ ok: false, reason: expect.stringContaining("Tailscale Serve") });
  });

  it("refuses every host outside the allowed ones", () => {
    for (const address of [
      "languagetool.example.org",
      "localhost:8081",
      "ts.net",
      "sample-ts.net",
      ".ts.net",
      "box.ts.net.",
      "api.languagetool.org.example.org",
      "box.ts.net.example.org",
      "203.0.113.7",
    ]) {
      expect(resolveTarget(address, "auto"), address).toEqual({
        ok: false,
        reason: expect.stringContaining("is not allowed"),
      });
    }
  });

  it("refuses addresses with user names, queries, or bad ports", () => {
    for (const address of [
      "https://user@api.languagetool.org",
      "api.languagetool.org/v2/check?language=en",
      "api.languagetool.org/#part",
      "api languagetool org",
      "https://",
    ]) {
      expect(resolveTarget(address, "auto"), address).toEqual({
        ok: false,
        reason: expect.stringContaining("is not a server address"),
      });
    }
    expect(resolveTarget("api.languagetool.org:0", "auto")).toEqual({
      ok: false,
      reason: expect.stringContaining("port 0 is not valid"),
    });
    expect(resolveTarget("api.languagetool.org:70000", "auto")).toEqual({
      ok: false,
      reason: expect.stringContaining("port 70000 is not valid"),
    });
  });

  it("refuses a language that is not a code", () => {
    expect(resolveTarget("api.languagetool.org", "English, please")).toEqual({
      ok: false,
      reason: 'Language "English, please" is not valid. Use auto, or a code such as en-US, en-GB, or de-DE.',
    });
  });

  it("allows exactly the hosts the manifest declares", () => {
    const network = manifest.permissions.find((permission) => permission.capability === "network");
    expect(network?.hosts).toEqual([...LANGUAGETOOL_HOSTS]);
  });
});

describe("prepareText", () => {
  it("sends prose only, with a placeholder word for code and addresses", () => {
    const source = [
      "---",
      "secret: frontmatter value",
      "---",
      "# Sample title",
      "",
      "Run `secret-command` and open https://example.org/private or [the page](https://example.org/hidden).",
      "",
      "```",
      "hidden code",
      "```",
      "",
      "| hidden | table |",
      "| ------ | ----- |",
      "",
      "![hidden image](img/hidden.png)",
      "",
      "- first item with $x^2$",
      "",
    ].join("\n");
    const { chunks, cutAt } = prepare(source);
    expect(cutAt).toBeNull();
    expect(chunks.map((chunk) => chunk.text)).toEqual([
      "Sample title\n\nRun Dummy0 and open Dummy1 or the page.\n\nfirst item with Dummy2",
    ]);
    expect([...chunks[0].leadIns]).toEqual([0, chunks[0].text.indexOf("first item")]);
    [...chunks[0].text].forEach((char, index) => {
      const offset = chunks[0].offsets[index];
      if (offset !== -1) {
        expect(source[offset]).toBe(char);
      }
    });
  });

  it("splits a long note at paragraph ends and names the first text that did not fit", () => {
    const { source, paragraphs } = longNote(400);
    const { chunks, cutAt } = prepare(source);
    expect(chunks).toHaveLength(CHUNK_LIMIT);
    expect(chunks.every((chunk) => chunk.text.length <= CHUNK_CHARACTERS)).toBe(true);
    expect(chunks.every((chunk) => chunk.text.length === chunk.offsets.length)).toBe(true);
    const sent = chunks.flatMap((chunk) => chunk.text.split("\n\n"));
    expect(sent).toEqual(paragraphs.slice(0, sent.length));
    expect(sent.length).toBeLessThan(paragraphs.length);
    expect(source.slice(cutAt ?? 0).startsWith(paragraphs[sent.length])).toBe(true);
  });

  it("cuts a paragraph that is longer than one part at a space", () => {
    const source = `${"sample words ".repeat(3000)}end.`;
    const { chunks, cutAt } = prepare(source);
    expect(cutAt).toBeNull();
    expect(chunks.length).toBe(3);
    expect(chunks.every((chunk) => chunk.text.length <= CHUNK_CHARACTERS)).toBe(true);
    expect(chunks.every((chunk) => !/^\s|\s$/.test(chunk.text))).toBe(true);
    expect(chunks.map((chunk) => chunk.text).join(" ")).toBe(source);
  });

  it("does not cut a character pair in a text without spaces", () => {
    const source = `a${"\u{1F600}".repeat(CHUNK_CHARACTERS)}`;
    const { chunks } = prepare(source);
    expect(chunks.map((chunk) => chunk.text).join("")).toBe(source);
    expect(chunks.every((chunk) => !/[\uD800-\uDBFF]$/.test(chunk.text))).toBe(true);
  });

  it("sends nothing for a note without prose", () => {
    expect(prepare("```\ncode\n```\n\n![image](a.png)\n\n123\n")).toMatchObject({ chunks: [], cutAt: null });
  });
});

describe("requestBody", () => {
  it("encodes the text and the language as a form", () => {
    expect(requestBody("Tea & cake = 100%?\nYes", "en-US")).toBe(
      "text=Tea%20%26%20cake%20%3D%20100%25%3F%0AYes&language=en-US",
    );
  });

  it("replaces half a character pair, which cannot be encoded", () => {
    expect(requestBody("a\uD83Db\u{1F600}", "auto")).toBe("text=a%EF%BF%BDb%F0%9F%98%80&language=auto");
  });
});

describe("readMatches", () => {
  const source = "# sample title\n\nThis sentense has `code` and a **bold claim**.\n\n- first item here\n";

  it("maps a finding to its line, with the note text to highlight", () => {
    const { chunks, note } = prepare(source);
    const body = JSON.stringify({
      language: { name: "English (US)" },
      matches: [matchOf(chunks[0], "sentense")],
    });
    expect(readMatches(body, chunks[0], note)).toEqual({
      findings: [
        {
          ruleId: "SAMPLE_SPELLING_RULE",
          title: "Possible Typo",
          severity: "warning",
          line: 3,
          excerpt: "sentense",
          suggestion: 'Possible spelling mistake found. Try: "sentence".',
          highlight: " sentense ",
        },
      ],
      malformed: 0,
      language: "English (US)",
    });
  });

  it("leaves out findings about text the plugin added", () => {
    const { chunks, note } = prepare(source);
    const body = JSON.stringify({
      matches: [
        matchOf(chunks[0], "Dummy0"),
        matchOf(chunks[0], "has Dummy0 and"),
        matchOf(chunks[0], "title\n\nThis"),
      ],
    });
    expect(readMatches(body, chunks[0], note)).toEqual({ findings: [], malformed: 0, language: "" });
  });

  it("accepts a lowercase start of a heading or a list item, but not of a paragraph", () => {
    const lower = "# sample title\n\nthis paragraph starts low.\n\n- first item here\n";
    const { chunks, note } = prepare(lower);
    const capital = { rule: { id: "UPPERCASE_SENTENCE_START", category: { name: "Capitalization" } } };
    const body = JSON.stringify({
      matches: [
        matchOf(chunks[0], "sample", capital),
        matchOf(chunks[0], "this", capital),
        matchOf(chunks[0], "first", capital),
      ],
    });
    expect(readMatches(body, chunks[0], note).findings.map((finding) => [finding.line, finding.excerpt])).toEqual([
      [3, "this"],
    ]);
  });

  it("reports a finding across Markdown syntax without a highlight", () => {
    const { chunks, note } = prepare(source);
    const body = JSON.stringify({
      matches: [
        matchOf(chunks[0], "a bold claim", {
          message: "Consider a shorter wording",
          replacements: [{ value: "one" }, { value: "two" }, { value: "three" }, { value: "four" }, {}, "five"],
          rule: { id: "SAMPLE_STYLE_RULE", issueType: "style", category: {} },
        }),
      ],
    });
    expect(readMatches(body, chunks[0], note).findings).toEqual([
      {
        ruleId: "SAMPLE_STYLE_RULE",
        title: "LanguageTool",
        severity: "suggestion",
        line: 3,
        excerpt: "a bold claim",
        suggestion: 'Consider a shorter wording. Try: "one", "two", "three".',
      },
    ]);
  });

  it("puts server text on one line and cuts it", () => {
    const { chunks, note } = prepare(source);
    const body = JSON.stringify({
      matches: [
        matchOf(chunks[0], "sentense", {
          message: `Line one\nline\ttwo\u0007 ${"x".repeat(400)}`,
          replacements: [{ value: "a\nb" }],
          rule: { id: "RULE\nID", category: { name: " Group\r\nname " } },
        }),
      ],
    });
    const [finding] = readMatches(body, chunks[0], note).findings;
    expect(finding.ruleId).toBe("RULE ID");
    expect(finding.title).toBe("Group name");
    expect(finding.suggestion).toMatch(/^Line one line two x+\u2026 Try: "a b"\.$/);
    expect(finding.suggestion.length).toBeLessThan(260);
  });

  it("counts entries without a usable range", () => {
    const { chunks, note } = prepare(source);
    const body = JSON.stringify({
      matches: [
        null,
        "text",
        { offset: -1, length: 2 },
        { offset: 0, length: 0 },
        { offset: 0.5, length: 2 },
        { offset: 0, length: 100_000 },
        { offset: "0", length: 2 },
        { offset: 0, length: 6 },
      ],
    });
    expect(readMatches(body, chunks[0], note)).toMatchObject({
      findings: [
        {
          ruleId: "UNKNOWN",
          title: "LanguageTool",
          excerpt: "sample",
          suggestion: "LanguageTool gave no explanation.",
        },
      ],
      malformed: 7,
    });
  });

  it("explains a reply that is not a result", () => {
    const { chunks, note } = prepare(source);
    expect(() => readMatches("<html>Sign in</html>", chunks[0], note)).toThrow(
      "LanguageTool sent a reply that is not JSON. Check the LanguageTool server setting.",
    );
    expect(() => readMatches('{"error":"sample"}', chunks[0], note)).toThrow(
      'LanguageTool sent a reply without a "matches" list. Check the LanguageTool server setting.',
    );
  });
});

describe("statusProblem", () => {
  it("says what to change for each kind of refusal", () => {
    expect(statusProblem(400, "Error: 'xx' is not a language code")).toBe(
      "LanguageTool rejected the request (status 400). Check the Language setting. It said: Error: 'xx' is not a language code",
    );
    expect(statusProblem(403, "")).toContain("sends no account details");
    expect(statusProblem(413, "")).toContain("too long");
    expect(statusProblem(429, "")).toContain("Wait a minute");
    expect(statusProblem(301, "<html>moved</html>")).toBe(
      "LanguageTool answered with a redirect (status 301), which Denote does not follow. Enter the final address in the LanguageTool server setting.",
    );
    expect(statusProblem(503, `Busy\n${"x".repeat(400)}`)).toMatch(
      /^LanguageTool answered with status 503\. It said: Busy x{154}\u2026$/,
    );
  });
});

describe("checkWithLanguageTool", () => {
  it("posts each part as a form and collects the findings in order", async () => {
    const source = "# sample title\n\nThis sentense has `code` in it.\n\nAnother sentense here.\n";
    const { chunks } = prepare(source);
    const network = fakeNetwork(() =>
      reply([
        matchOf(chunks[0], "Another sentense", { rule: { id: "B_RULE", category: { name: "Style" } } }),
        matchOf(chunks[0], "sentense"),
      ]),
    );
    const result = await checkWithLanguageTool(network, server, source, () => 0);
    expect(network.requests).toEqual([
      {
        url: "https://api.languagetool.org/v2/check",
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
        body: requestBody(chunks[0].text, "auto"),
      },
    ]);
    expect(result).toMatchObject({
      findings: [
        { title: "Possible Typo", line: 3, excerpt: "sentense" },
        { title: "Style", line: 5, excerpt: "Another sentense" },
      ],
      notices: [],
      malformed: 0,
      language: "English (US)",
    });
  });

  it("makes no request for a note without prose", async () => {
    const network = fakeNetwork(() => reply([]));
    expect(await checkWithLanguageTool(network, server, "```\ncode\n```\n", () => 0)).toEqual({
      findings: [],
      notices: ["The note has no prose to check, so nothing was sent."],
      malformed: 0,
      language: "",
    });
    expect(network.requests).toEqual([]);
  });

  it("fails with the reason when the first part is refused", async () => {
    const network = fakeNetwork(() => ({ status: 429, headers: {}, body: "" }));
    await expect(checkWithLanguageTool(network, server, "Some text here.\n", () => 0)).rejects.toThrow(
      "LanguageTool limits how often it can be asked (status 429). Wait a minute and run the command again, or use your own server.",
    );
  });

  it("explains a server that cannot be reached", async () => {
    const network = fakeNetwork(() => {
      throw new Error("Connection refused.");
    });
    await expect(checkWithLanguageTool(network, server, "Some text here.\n", () => 0)).rejects.toThrow(
      "LanguageTool at api.languagetool.org could not be reached. Connection refused.",
    );
  });

  it("keeps the findings of earlier parts when a later part fails", async () => {
    const { source } = longNote(60);
    const { chunks } = prepare(source);
    expect(chunks.length).toBe(3);
    const network = fakeNetwork((_request, call) =>
      call === 1 ? reply([matchOf(chunks[0], "Paragraph 2")]) : { status: 500, headers: {}, body: "Busy" },
    );
    const result = await checkWithLanguageTool(network, server, source, () => 0);
    const firstUnchecked = source.slice(0, source.indexOf(chunks[1].text.slice(0, 20))).split("\n").length;
    expect(network.requests).toHaveLength(2);
    expect(result).toMatchObject({
      findings: [{ line: 3, excerpt: "Paragraph 2" }],
      notices: [
        "Stopped at part 2 of 3. LanguageTool answered with status 500. It said: Busy",
        `Lines from ${firstUnchecked} on were not checked.`,
      ],
    });
  });

  it("stops asking when the time for one command runs out", async () => {
    const { source } = longNote(60);
    let time = 0;
    const network = fakeNetwork(() => {
      time += BUDGET_MS + 1;
      return reply([]);
    });
    const result = await checkWithLanguageTool(network, server, source, () => time);
    expect(network.requests).toHaveLength(1);
    expect(result.notices).toEqual([
      "Stopped at part 2 of 3. Denote ends a command after 30 seconds. Use a faster server or check a shorter note.",
      expect.stringMatching(/^Lines from \d+ on were not checked\.$/),
    ]);
  });

  it("says from which line a very long note was not sent", async () => {
    const { source, paragraphs } = longNote(400);
    const network = fakeNetwork(() => reply([{ offset: 0 }]));
    const result = await checkWithLanguageTool(network, server, source, () => 0);
    const sent = network.requests.length;
    expect(sent).toBe(CHUNK_LIMIT);
    const unchecked = Number(/Lines from (\d+) on/.exec(result.notices[1])?.[1]);
    expect(source.split("\n")[unchecked - 1]).toBe(
      paragraphs[prepare(source).chunks.flatMap((chunk) => chunk.text.split("\n\n")).length],
    );
    expect(result.notices).toEqual([
      `The note is longer than one run sends (${CHUNK_LIMIT} parts of ${CHUNK_CHARACTERS} characters).`,
      `Lines from ${unchecked} on were not checked.`,
      `Left out ${CHUNK_LIMIT} findings of the server that could not be read.`,
    ]);
    expect(result.malformed).toBe(CHUNK_LIMIT);
  });
});
