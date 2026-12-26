import { parsePluginManifest } from "@denote/plugin-sdk";
import { describe, expect, it } from "vitest";
import packageJson from "../package.json";
import manifestJson from "../plugin.json";
import { HIGHLIGHT_LIMIT } from "../src/findings";
import plugin from "../src/index";
import { BUDGET_MS } from "../src/languageTool";
import { activateProofreading } from "../src/plugin";
import { createFakeHost, type FakeHost } from "./fakeHost";

const ID = "denote.proofreading";
const CHECK = `${ID}.check`;
const CLEAR = `${ID}.clear-highlights`;
const FIX = `${ID}.fix`;
const LANGUAGETOOL = `${ID}.check-languagetool`;
const NOTE = "notes/sample.md";
const TEXT = "This is the the first line.\n\nIt was written very  badly.\n";
const OVERVIEW = [
  'Run "Proofreading: check the current note" from the command palette.',
  "It checks the note you opened or edited last, as it was last saved.",
  "",
  "Local rules: English. Long sentence over 30 words, passive voice on, weasel words on.",
  "LanguageTool: off. No note text leaves this device.",
];
const REMOTE = { languageToolEnabled: true };

async function start(
  settings: Record<string, unknown> = {},
  files: Record<string, string> = { [NOTE]: TEXT },
  clock?: () => Date,
): Promise<FakeHost> {
  const host = createFakeHost(settings, files);
  await activateProofreading(host.context, clock);
  return host;
}

async function open(host: FakeHost, path = NOTE): Promise<void> {
  await host.emit({ path, kind: "opened" });
}

function view(host: FakeHost): string {
  return host.sidebar.get(`${ID}.report`)?.content ?? "";
}

function status(host: FakeHost): string | undefined {
  return host.status.get(`${ID}.issues`)?.text;
}

function patterns(host: FakeHost): string[] {
  return [...host.decorations.values()].map((decoration) => decoration.pattern);
}

function sentText(host: FakeHost, index = 0): string {
  return new URLSearchParams(host.requests[index].body).get("text") ?? "";
}

function reply(matches: unknown[], language = "English (US)") {
  return { status: 200, headers: {}, body: JSON.stringify({ language: { name: language }, matches }) };
}

function longNote(paragraphs: number): string {
  return `${Array.from(
    { length: paragraphs },
    (_unused, index) => `Paragraph ${index + 1} ${"sample words ".repeat(40)}end.`,
  ).join("\n\n")}\n`;
}

describe("manifest", () => {
  it("parses and asks for the permissions the plugin uses", () => {
    const manifest = parsePluginManifest(manifestJson);
    expect(plugin.manifest).toEqual(manifest);
    expect(manifest.id).toBe(ID);
    expect(manifest.version).toBe(packageJson.version);
    expect(manifest.permissions.map((permission) => permission.capability)).toEqual([
      "commands",
      "sidebar",
      "status",
      "note-events",
      "workspace-write",
      "editor-decoration",
      "network",
    ]);
  });

  it("keeps the LanguageTool check off until the user turns it on", () => {
    expect(manifestJson.settings.properties.languageToolEnabled.default).toBe(false);
    expect(manifestJson.settings.properties.languageToolServer.default).toBe("api.languagetool.org");
  });
});

describe("activation", () => {
  it("adds the commands and an overview, and touches no note and no server", async () => {
    const host = await start();
    expect([...host.commands.values()].map((command) => [command.id, command.title])).toEqual([
      [CHECK, "Proofreading: check the current note"],
      [CLEAR, "Proofreading: clear highlights"],
      [FIX, "Proofreading: fix spacing and repeated words in the current note"],
      [LANGUAGETOOL, "Proofreading: check the current note with LanguageTool"],
    ]);
    expect(host.sidebar.get(`${ID}.report`)?.title).toBe("Proofreading");
    expect(view(host)).toBe([...OVERVIEW, "", "Current note: none. Open or edit a note first."].join("\n"));
    expect(host.status.size).toBe(0);
    expect(host.decorations.size).toBe(0);
    expect(host.requests).toEqual([]);
    expect(host.files.get(NOTE)).toBe(TEXT);
    expect(host.logs).toEqual([]);
  });

  it("says which permissions it cannot work without", async () => {
    const host = createFakeHost();
    delete host.context.capabilities.commands;
    await expect(activateProofreading(host.context)).rejects.toThrow(
      "Proofreading needs the Commands and Note events permissions.",
    );
  });

  it("works without a sidebar, a status bar, and decorations", async () => {
    const host = createFakeHost({}, { [NOTE]: TEXT });
    delete host.context.capabilities.sidebar;
    delete host.context.capabilities.status;
    delete host.context.capabilities.editorDecoration;
    await activateProofreading(host.context);
    await open(host);
    await host.run(CHECK);
    await host.run(CLEAR);
    await host.run(FIX);
    expect(host.files.get(NOTE)).toBe("This is the first line.\n\nIt was written very badly.\n");
    expect([host.sidebar.size, host.status.size, host.decorations.size]).toEqual([0, 0, 0]);
  });

  it("removes everything it added when it is disabled", async () => {
    const host = await start();
    await open(host);
    await host.run(CHECK);
    expect([host.sidebar.size, host.status.size, host.decorations.size]).toEqual([1, 1, 4]);
    await host.dispose();
    expect([host.commands.size, host.sidebar.size, host.status.size, host.decorations.size]).toEqual([
      0, 0, 0, 0,
    ]);
    await host.emit({ path: NOTE, kind: "changed" });
    expect(host.sidebar.size).toBe(0);
  });
});

describe("check the current note", () => {
  it("asks for a note first and ignores files that are not Markdown", async () => {
    const host = await start();
    await open(host, "pictures/sample.png");
    await expect(host.run(CHECK)).rejects.toThrow(
      "Open or edit the note to check, then run this command again.",
    );
    expect(view(host)).toBe(
      [
        ...OVERVIEW,
        "",
        "Current note: none. Open or edit a note first.",
        'Last action: "Proofreading: check the current note" did not finish. Open or edit the note to check, then run this command again.',
      ].join("\n"),
    );
  });

  it("shows the report, a status item, and highlights, and sends nothing", async () => {
    const host = await start();
    await open(host);
    await host.run(CHECK);
    expect(view(host)).toBe(
      [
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
        "",
        "Current note: notes/sample.md",
        "Last action: Checked notes/sample.md: 4 issues: 2 warnings and 2 suggestions.",
      ].join("\n"),
    );
    expect(status(host)).toBe("Proofreading: 4 issues");
    expect([...host.decorations.values()]).toEqual([
      { id: `${ID}.highlight-0`, pattern: " the the ", style: "warning", caseSensitive: true },
      { id: `${ID}.highlight-1`, pattern: " very  badly.\n", style: "warning", caseSensitive: true },
      { id: `${ID}.highlight-2`, pattern: " was written ", style: "warning", caseSensitive: true },
      { id: `${ID}.highlight-3`, pattern: " very ", style: "warning", caseSensitive: true },
    ]);
    expect(host.requests).toEqual([]);
    expect(host.files.get(NOTE)).toBe(TEXT);
  });

  it("follows the settings", async () => {
    const host = await start(
      { maxSentenceWords: 10, checkPassive: false, checkWeasel: false },
      { [NOTE]: `${TEXT}\nThis one sentence has more than ten words in it, as you can see.\n` },
    );
    await open(host);
    await host.run(CHECK);
    expect(view(host)).not.toContain("Passive voice (");
    expect(view(host)).not.toContain("Weasel and filler words (");
    expect(view(host)).toContain("Long sentence (1)");
    expect(view(host)).toContain("14 words, over the limit of 10. Split it or cut words.");
  });

  it("falls back to the defaults for settings it cannot use", async () => {
    const host = await start({ maxSentenceWords: "many", checkPassive: "no", languageToolServer: 7 });
    expect(view(host)).toContain(OVERVIEW[3]);
    expect(view(host)).toContain(OVERVIEW[4]);
  });

  it("checks the note that was opened or edited last", async () => {
    const host = await start({}, { [NOTE]: TEXT, "notes/other.md": "A clean note.\n" });
    await open(host);
    await open(host, "notes/other.md");
    await host.run(CHECK);
    expect(view(host)).toContain("Report for notes/other.md\n");
    expect(view(host)).toContain("No issues found.");
    expect(status(host)).toBe("Proofreading: 0 issues");
    await host.emit({ path: NOTE, kind: "changed" });
    expect(view(host)).toContain("Report for notes/other.md\n");
    expect(view(host)).toContain("Current note: notes/sample.md");
    expect(status(host)).toBe("Proofreading: 0 issues");
  });

  it("marks the report as outdated when the note changes, until the next check", async () => {
    const host = await start();
    await open(host);
    await host.run(CHECK);
    await host.emit({ path: NOTE, kind: "changed" });
    expect(status(host)).toBe("Proofreading: 4 issues (note edited since)");
    expect(view(host)).toContain(
      "The note changed after this check. Run the check again for current results.",
    );
    await host.run(CHECK);
    expect(status(host)).toBe("Proofreading: 4 issues");
    expect(view(host)).not.toContain("The note changed after this check.");
  });

  it("removes the report, the status item, and the highlights when the note is closed", async () => {
    const host = await start();
    await open(host);
    await host.run(CHECK);
    await host.emit({ path: NOTE, kind: "closed" });
    expect(view(host)).toBe(
      [
        ...OVERVIEW,
        "",
        "Current note: none. Open or edit a note first.",
        "Last action: notes/sample.md was closed, so its report and highlights were removed.",
      ].join("\n"),
    );
    expect(host.status.size).toBe(0);
    expect(host.decorations.size).toBe(0);
  });

  it("explains a note that cannot be read", async () => {
    const host = await start();
    await open(host, "notes/missing.md");
    await expect(host.run(CHECK)).rejects.toThrow(
      "notes/missing.md could not be read. Save it or open it again, then run the command once more. notes/missing.md does not exist",
    );
    delete host.action.capabilities.workspaceWrite;
    await expect(host.run(CHECK)).rejects.toThrow(
      "Proofreading needs the Workspace write permission to read and fix notes.",
    );
  });
});

describe("highlights", () => {
  const many = (count: number) =>
    `${Array.from({ length: count }, (_unused, index) => {
      const word = `zq${String.fromCharCode(97 + (index % 26))}${String.fromCharCode(97 + Math.floor(index / 26))}`;
      return `Line ${word} ${word} here.`;
    }).join("\n\n")}\n`;

  it("marks a limited number of phrases and says so", async () => {
    const host = await start({}, { [NOTE]: many(HIGHLIGHT_LIMIT + 5) });
    await open(host);
    await host.run(CHECK);
    expect(host.decorations.size).toBe(HIGHLIGHT_LIMIT);
    expect(patterns(host)[0]).toBe(" zqaa zqaa ");
    expect(view(host)).toContain(
      `Highlights mark ${HIGHLIGHT_LIMIT} of ${HIGHLIGHT_LIMIT + 5} flagged phrases.`,
    );
    expect(status(host)).toBe(`Proofreading: ${HIGHLIGHT_LIMIT + 5} issues`);
  });

  it("removes surplus highlights and keeps unchanged ones on the next check", async () => {
    const host = await start({}, { [NOTE]: many(6) });
    await open(host);
    await host.run(CHECK);
    expect(host.decorationCalls).toHaveLength(6);
    host.files.set(NOTE, many(3));
    await host.run(CHECK);
    expect(patterns(host)).toEqual([" zqaa zqaa ", " zqba zqba ", " zqca zqca "]);
    expect(host.decorationCalls).toHaveLength(6);
    host.files.set(NOTE, many(4).replace("zqba zqba", "zqxx zqxx"));
    await host.run(CHECK);
    expect(patterns(host)).toEqual([" zqaa zqaa ", " zqxx zqxx ", " zqca zqca ", " zqda zqda "]);
    expect(host.decorationCalls.slice(6).map((decoration) => decoration.id)).toEqual([
      `${ID}.highlight-1`,
      `${ID}.highlight-3`,
    ]);
  });

  it("clears the highlights and keeps the report", async () => {
    const host = await start();
    await open(host);
    await host.run(CHECK);
    await host.run(CLEAR);
    expect(host.decorations.size).toBe(0);
    expect(status(host)).toBe("Proofreading: 4 issues");
    expect(view(host)).toContain("Report for notes/sample.md\n");
    expect(view(host)).toContain("Last action: Cleared 4 highlights. The report stays.");
    await host.run(CLEAR);
    expect(view(host)).toContain("Last action: There were no highlights to clear.");
  });
});

describe("fix spacing and repeated words", () => {
  it("rewrites the saved note and marks its report as outdated", async () => {
    const host = await start();
    await open(host);
    await host.run(CHECK);
    await host.run(FIX);
    expect(host.files.get(NOTE)).toBe("This is the first line.\n\nIt was written very badly.\n");
    expect(view(host)).toContain(
      "Last action: Fixed 2 places in notes/sample.md (repeated word: 1, double space: 1).",
    );
    expect(view(host)).toContain("The note changed after this check.");
    expect(status(host)).toBe("Proofreading: 4 issues (note edited since)");
    expect(host.requests).toEqual([]);
  });

  it("writes nothing when nothing needs fixing", async () => {
    const host = await start({}, { [NOTE]: "A clean note.\n" });
    const files = host.action.capabilities.workspaceWrite;
    let writes = 0;
    host.action.capabilities.workspaceWrite = files && {
      readText: files.readText,
      writeText: async (...call) => {
        writes += 1;
        await files.writeText(...call);
      },
    };
    await open(host);
    await host.run(FIX);
    expect(writes).toBe(0);
    expect(view(host)).toContain(
      "Last action: Nothing to fix in notes/sample.md: no repeated words or spacing issues outside code.",
    );
    expect(host.status.size).toBe(0);
  });

  it("does not overwrite a note that changed in the meantime", async () => {
    const host = await start();
    const files = host.action.capabilities.workspaceWrite;
    host.action.capabilities.workspaceWrite = files && {
      readText: async (path) => {
        const note = await files.readText(path);
        host.files.set(path, `${note.content}A line added meanwhile.\n`);
        return note;
      },
      writeText: files.writeText,
    };
    await open(host);
    await expect(host.run(FIX)).rejects.toThrow(
      "notes/sample.md could not be saved, so nothing changed. Save the note or open it again, then run the command once more. notes/sample.md changed on disk.",
    );
    expect(host.files.get(NOTE)).toBe(`${TEXT}A line added meanwhile.\n`);
  });
});

describe("check the current note with LanguageTool", () => {
  it("is off by default and sends nothing", async () => {
    const host = await start();
    host.serve(() => reply([]));
    await open(host);
    await expect(host.run(LANGUAGETOOL)).rejects.toThrow(
      'LanguageTool is off. This command sends the text of the note to a LanguageTool server, so it runs only after you turn on "Check with LanguageTool" in the settings of the Proofreading plugin.',
    );
    expect(host.requests).toEqual([]);
  });

  it("refuses a server outside the allowed hosts before any request", async () => {
    const host = await start({ ...REMOTE, languageToolServer: "https://languagetool.example.org" });
    host.serve(() => reply([]));
    await open(host);
    const reason =
      "LanguageTool server languagetool.example.org is not allowed. Use api.languagetool.org, api.languagetoolplus.com, or your own server at a Tailscale name that ends in .ts.net.";
    await expect(host.run(LANGUAGETOOL)).rejects.toThrow(reason);
    expect(host.requests).toEqual([]);
    expect(host.logs).toEqual([`warn: The LanguageTool check cannot run. ${reason}`]);
    expect(view(host)).toContain(`LanguageTool: on, but it cannot run. ${reason}`);
    await host.run(CHECK);
    expect(status(host)).toBe("Proofreading: 4 issues");
  });

  it("refuses a server without HTTPS and a language that is not a code", async () => {
    const plain = await start({ ...REMOTE, languageToolServer: "http://localhost:8081" });
    await open(plain);
    await expect(plain.run(LANGUAGETOOL)).rejects.toThrow("does not use HTTPS");
    const language = await start({ ...REMOTE, language: "English, please" });
    await open(language);
    await expect(language.run(LANGUAGETOOL)).rejects.toThrow('Language "English, please" is not valid.');
    expect([...plain.requests, ...language.requests]).toEqual([]);
  });

  it("names the server in the overview once it is on", async () => {
    const host = await start(REMOTE);
    expect(view(host)).toContain(
      'LanguageTool: on. "Proofreading: check the current note with LanguageTool" sends the prose of the note to https://api.languagetool.org/v2/check. No other command sends anything.',
    );
  });

  it("sends the prose of the note, and nothing else, to the server in the settings", async () => {
    const note = [
      "---",
      "token: frontmatter-value",
      "---",
      "# Sample heading",
      "",
      "This sentense has `inline-code` and a link to https://example.org/private-page in it.",
      "",
      "```",
      "fenced code",
      "```",
      "",
      "- an item with [a label](https://example.org/hidden-target)",
      "",
    ].join("\n");
    const host = await start(
      { ...REMOTE, languageToolServer: "box.sample-tailnet.ts.net:8443", language: "en-US" },
      { [NOTE]: note },
    );
    host.serve((request) => {
      const text = new URLSearchParams(request.body).get("text") ?? "";
      return reply([
        {
          offset: text.indexOf("sentense"),
          length: 8,
          message: "Possible spelling mistake found.",
          replacements: [{ value: "sentence" }],
          rule: { id: "SAMPLE_SPELLING_RULE", issueType: "misspelling", category: { name: "Possible Typo" } },
        },
      ]);
    });
    await open(host);
    await host.run(LANGUAGETOOL);
    expect(host.requests).toHaveLength(1);
    expect(host.requests[0]).toMatchObject({
      url: "https://box.sample-tailnet.ts.net:8443/v2/check",
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    });
    expect(new URLSearchParams(host.requests[0].body).get("language")).toBe("en-US");
    expect(sentText(host)).toBe(
      "Sample heading\n\nThis sentense has Dummy0 and a link to Dummy1 in it.\n\nan item with a label",
    );
    expect(view(host)).toBe(
      [
        "Report for notes/sample.md",
        "Checked with LanguageTool at box.sample-tailnet.ts.net, language en-US.",
        "1 issue: 1 warning and 0 suggestions.",
        "",
        "Possible Typo (1)",
        '  Line 6: "sentense". Possible spelling mistake found. Try: "sentence". [SAMPLE_SPELLING_RULE]',
        "",
        "Current note: notes/sample.md",
        "Last action: Checked notes/sample.md with LanguageTool: 1 issue: 1 warning and 0 suggestions.",
      ].join("\n"),
    );
    expect(status(host)).toBe("Proofreading: 1 issue");
    expect(patterns(host)).toEqual([" sentense "]);
    expect(host.files.get(NOTE)).toBe(note);
    expect(host.logs).toEqual([]);
  });

  it("says which language the server detected", async () => {
    const host = await start(REMOTE);
    host.serve(() => reply([], "English (GB)"));
    await open(host);
    await host.run(LANGUAGETOOL);
    expect(host.requests[0].url).toBe("https://api.languagetool.org/v2/check");
    expect(view(host)).toContain(
      "Checked with LanguageTool at api.languagetool.org, language auto, detected as English (GB).\nNo issues found.",
    );
  });

  it("explains a refusal and keeps the report that was there", async () => {
    const host = await start(REMOTE);
    host.serve(() => ({ status: 429, headers: {}, body: "" }));
    await open(host);
    await host.run(CHECK);
    const problem =
      "LanguageTool limits how often it can be asked (status 429). Wait a minute and run the command again, or use your own server.";
    await expect(host.run(LANGUAGETOOL)).rejects.toThrow(problem);
    expect(view(host)).toContain("Checked with the local English rules.");
    expect(view(host)).toContain(
      `Last action: "Proofreading: check the current note with LanguageTool" did not finish. ${problem}`,
    );
    expect(status(host)).toBe("Proofreading: 4 issues");
  });

  it("needs the Network permission", async () => {
    const host = await start(REMOTE);
    delete host.action.capabilities.network;
    await open(host);
    await expect(host.run(LANGUAGETOOL)).rejects.toThrow(
      "Proofreading needs the Network permission to reach LanguageTool.",
    );
  });

  it("shows what was found before a later part of a long note failed", async () => {
    const host = await start(REMOTE, { [NOTE]: longNote(60) });
    host.serve((request) => {
      if (host.requests.length > 1) {
        throw new Error("The request timed out.");
      }
      const text = new URLSearchParams(request.body).get("text") ?? "";
      return reply([{ offset: text.indexOf("Paragraph 3"), length: 9, message: "Sample finding" }, {}]);
    });
    await open(host);
    await host.run(LANGUAGETOOL);
    expect(host.requests).toHaveLength(2);
    expect(view(host)).toContain(
      [
        "Stopped at part 2 of 3. LanguageTool at api.languagetool.org could not be reached. The request timed out.",
        `Lines from ${sentText(host).split("\n\n").length * 2 + 1} on were not checked.`,
        "Left out 1 finding of the server that could not be read.",
        "1 issue: 1 warning and 0 suggestions.",
        "",
        "LanguageTool (1)",
        '  Line 5: "Paragraph". Sample finding. [UNKNOWN]',
      ].join("\n"),
    );
    expect(host.logs).toEqual(["warn: LanguageTool sent findings without a usable range."]);
  });

  it("stops before the time that Denote gives one command runs out", async () => {
    let time = 0;
    const host = await start(REMOTE, { [NOTE]: longNote(60) }, () => new Date(time));
    host.serve(() => {
      time += BUDGET_MS + 1;
      return reply([]);
    });
    await open(host);
    await host.run(LANGUAGETOOL);
    expect(host.requests).toHaveLength(1);
    expect(view(host)).toContain(
      "Stopped at part 2 of 3. Denote ends a command after 30 seconds. Use a faster server or check a shorter note.",
    );
  });
});
