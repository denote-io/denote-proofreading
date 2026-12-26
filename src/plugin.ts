import type {
  PluginActivationContext,
  PluginDisposable,
  PluginTextDocument,
  PluginUserActionContext,
  PluginWorkspaceWriteCapability,
} from "@denote/plugin-sdk";
import { CurrentNote, isMarkdownPath } from "./currentNote";
import { pickHighlights } from "./findings";
import { fixNote } from "./fix";
import { checkWithLanguageTool, resolveTarget, type Target } from "./languageTool";
import { countText, plural, reportLines, statusText, type Report } from "./report";
import { checkNote } from "./rules";
import { parseSettings, type ProofreadingSettings } from "./settings";

const CHECK_COMMAND = "Proofreading: check the current note";
const LANGUAGETOOL_COMMAND = "Proofreading: check the current note with LanguageTool";
const LANGUAGETOOL_OFF =
  'LanguageTool is off. This command sends the text of the note to a LanguageTool server, so it runs only after you turn on "Check with LanguageTool" in the settings of the Proofreading plugin.';

interface Highlight {
  pattern: string;
  handle: PluginDisposable;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function workspace(action: PluginUserActionContext): PluginWorkspaceWriteCapability {
  const capability = action.capabilities.workspaceWrite;
  if (!capability) {
    throw new Error("Proofreading needs the Workspace write permission to read and fix notes.");
  }
  return capability;
}

async function readNote(
  files: PluginWorkspaceWriteCapability,
  path: string,
): Promise<PluginTextDocument> {
  try {
    return await files.readText(path);
  } catch (error) {
    throw new Error(
      `${path} could not be read. Save it or open it again, then run the command once more. ${message(error)}`,
    );
  }
}

function overview(settings: ProofreadingSettings, target: Target): string[] {
  const state = (enabled: boolean) => (enabled ? "on" : "off");
  let languageTool = "LanguageTool: off. No note text leaves this device.";
  if (settings.languageToolEnabled) {
    languageTool = target.ok
      ? `LanguageTool: on. "${LANGUAGETOOL_COMMAND}" sends the prose of the note to ${target.url}. No other command sends anything.`
      : `LanguageTool: on, but it cannot run. ${target.reason}`;
  }
  return [
    `Run "${CHECK_COMMAND}" from the command palette.`,
    "It checks the note you opened or edited last, as it was last saved.",
    "",
    `Local rules: English. Long sentence over ${settings.maxSentenceWords} words, passive voice ${state(settings.checkPassive)}, weasel words ${state(settings.checkWeasel)}.`,
    languageTool,
  ];
}

export async function activateProofreading(
  context: PluginActivationContext,
  clock: () => Date = () => new Date(),
): Promise<void> {
  const { commands, editorDecoration, noteEvents, sidebar, status } = context.capabilities;
  if (!commands || !noteEvents) {
    throw new Error("Proofreading needs the Commands and Note events permissions.");
  }
  const settings = parseSettings(await context.settings.getAll());
  const target = resolveTarget(settings.languageToolServer, settings.language);
  if (settings.languageToolEnabled && !target.ok) {
    context.logger.warn(`The LanguageTool check cannot run. ${target.reason}`);
  }
  const current = new CurrentNote();
  let report: Report | null = null;
  let stale = false;
  let lastAction = "";
  let view: PluginDisposable | null = null;
  let viewText = "";
  let statusItem: PluginDisposable | null = null;
  let statusShown = "";
  let highlights: Highlight[] = [];

  const targetNote = () => current.latest(isMarkdownPath);

  const requireTarget = (): string => {
    const path = targetNote();
    if (path === null) {
      throw new Error("Open or edit the note to check, then run this command again.");
    }
    return path;
  };

  const refreshView = () => {
    if (!sidebar) {
      return;
    }
    const text = [
      ...(report ? reportLines(report, stale) : overview(settings, target)),
      "",
      `Current note: ${targetNote() ?? "none. Open or edit a note first."}`,
      ...(lastAction === "" ? [] : [`Last action: ${lastAction}`]),
    ].join("\n");
    if (text === viewText) {
      return;
    }
    viewText = text;
    // The host replaces a view, a status item, or a decoration that is registered again under its ID.
    view = sidebar.register({ id: `${context.pluginId}.report`, title: "Proofreading", content: text });
  };

  const refreshStatus = () => {
    if (!status) {
      return;
    }
    const text = report ? statusText(report.findings.length, stale) : "";
    if (text === statusShown) {
      return;
    }
    statusShown = text;
    if (text === "") {
      void statusItem?.dispose();
      statusItem = null;
    } else {
      statusItem = status.register({ id: `${context.pluginId}.issues`, text });
    }
  };

  /**
   * Replaces the editor decorations and returns how many there were before.
   * Denote rebuilds the editor when the set changes, so a pattern that stays
   * at its place is not registered again.
   */
  const setHighlights = (patterns: readonly string[]): number => {
    if (!editorDecoration) {
      return 0;
    }
    const previous = highlights;
    highlights = patterns.map((pattern, index) =>
      previous[index]?.pattern === pattern
        ? previous[index]
        : {
            pattern,
            handle: editorDecoration.register({
              id: `${context.pluginId}.highlight-${index}`,
              pattern,
              style: "warning",
              caseSensitive: true,
            }),
          },
    );
    for (const { handle } of previous.slice(highlights.length)) {
      void handle.dispose();
    }
    return previous.length;
  };

  const show = (next: Report) => {
    const { patterns, available } = pickHighlights(next.findings);
    report =
      editorDecoration && available > patterns.length
        ? {
            ...next,
            notices: [
              ...next.notices,
              `Highlights mark ${patterns.length} of ${available} flagged phrases.`,
            ],
          }
        : next;
    stale = false;
    setHighlights(patterns);
    refreshStatus();
  };

  /** Registers a command whose `run` returns what the view shows as the last action. */
  const command = (
    name: string,
    title: string,
    run: (action: PluginUserActionContext) => string | Promise<string>,
  ) => {
    context.subscriptions.add(
      commands.register({
        id: `${context.pluginId}.${name}`,
        title,
        run: async (action) => {
          try {
            lastAction = await run(action);
          } catch (error) {
            lastAction = `"${title}" did not finish. ${message(error)}`;
            throw error;
          } finally {
            refreshView();
          }
        },
      }),
    );
  };

  command("check", CHECK_COMMAND, async (action) => {
    const files = workspace(action);
    const path = requireTarget();
    const note = await readNote(files, path);
    const { findings, statistics } = checkNote(note.content, settings);
    show({
      path,
      checker: "the local English rules",
      findings,
      statistics,
      notices: [],
      showRuleIds: false,
    });
    return `Checked ${path}: ${countText(findings)}.`;
  });

  command("clear-highlights", "Proofreading: clear highlights", () => {
    const cleared = setHighlights([]);
    return cleared === 0
      ? "There were no highlights to clear."
      : `Cleared ${plural(cleared, "highlight")}. The report stays.`;
  });

  command("fix", "Proofreading: fix spacing and repeated words in the current note", async (action) => {
    const files = workspace(action);
    const path = requireTarget();
    const note = await readNote(files, path);
    const result = fixNote(note.content);
    if (result.total === 0) {
      return `Nothing to fix in ${path}: no repeated words or spacing issues outside code.`;
    }
    try {
      await files.writeText(path, result.content, note.version);
    } catch (error) {
      throw new Error(
        `${path} could not be saved, so nothing changed. Save the note or open it again, then run the command once more. ${message(error)}`,
      );
    }
    if (report?.path === path) {
      stale = true;
      refreshStatus();
    }
    const detail = result.byRule
      .map(({ title, count }) => `${title.toLowerCase()}: ${count}`)
      .join(", ");
    return `Fixed ${plural(result.total, "place")} in ${path} (${detail}).`;
  });

  command("check-languagetool", LANGUAGETOOL_COMMAND, async (action) => {
    if (!settings.languageToolEnabled) {
      throw new Error(LANGUAGETOOL_OFF);
    }
    if (!target.ok) {
      throw new Error(target.reason);
    }
    const network = action.capabilities.network;
    if (!network) {
      throw new Error("Proofreading needs the Network permission to reach LanguageTool.");
    }
    const files = workspace(action);
    const path = requireTarget();
    const note = await readNote(files, path);
    const result = await checkWithLanguageTool(network, target, note.content, () =>
      clock().getTime(),
    );
    if (result.malformed > 0) {
      context.logger.warn("LanguageTool sent findings without a usable range.", {
        count: result.malformed,
      });
    }
    const language =
      target.language === "auto" && result.language !== ""
        ? `auto, detected as ${result.language}`
        : target.language;
    show({
      path,
      checker: `LanguageTool at ${target.host}, language ${language}`,
      findings: result.findings,
      statistics: null,
      notices: result.notices,
      showRuleIds: true,
    });
    return `Checked ${path} with LanguageTool: ${countText(result.findings)}.`;
  });

  context.subscriptions.add(
    noteEvents.subscribe((event) => {
      current.handle(event);
      if (report?.path === event.path) {
        if (event.kind === "closed") {
          report = null;
          stale = false;
          setHighlights([]);
          refreshStatus();
          lastAction = `${event.path} was closed, so its report and highlights were removed.`;
        } else if (event.kind === "changed" && !stale) {
          stale = true;
          refreshStatus();
        }
      }
      refreshView();
    }),
  );

  context.subscriptions.add({
    dispose: async () => {
      for (const { handle } of highlights) {
        await handle.dispose();
      }
      highlights = [];
      await statusItem?.dispose();
      statusItem = null;
      await view?.dispose();
      view = null;
    },
  });

  refreshView();
}
