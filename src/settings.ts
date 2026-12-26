export interface ProofreadingSettings {
  maxSentenceWords: number;
  checkPassive: boolean;
  checkWeasel: boolean;
  languageToolEnabled: boolean;
  languageToolServer: string;
  language: string;
}

const DEFAULT_SETTINGS: ProofreadingSettings = {
  maxSentenceWords: 30,
  checkPassive: true,
  checkWeasel: true,
  languageToolEnabled: false,
  languageToolServer: "api.languagetool.org",
  language: "auto",
};

const SHORTEST_LIMIT = 10;
const LONGEST_LIMIT = 80;

function flag(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function text(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : fallback;
}

/**
 * Reads the settings with their defaults. The LanguageTool server and language
 * stay as typed: `resolveTarget` checks them, so a wrong value blocks only the
 * LanguageTool command and never the local checks.
 */
export function parseSettings(values: Record<string, unknown>): ProofreadingSettings {
  const words = values.maxSentenceWords;
  return {
    maxSentenceWords:
      typeof words === "number" && Number.isFinite(words)
        ? Math.min(LONGEST_LIMIT, Math.max(SHORTEST_LIMIT, Math.round(words)))
        : DEFAULT_SETTINGS.maxSentenceWords,
    checkPassive: flag(values.checkPassive, DEFAULT_SETTINGS.checkPassive),
    checkWeasel: flag(values.checkWeasel, DEFAULT_SETTINGS.checkWeasel),
    languageToolEnabled: flag(values.languageToolEnabled, DEFAULT_SETTINGS.languageToolEnabled),
    languageToolServer: text(values.languageToolServer, DEFAULT_SETTINGS.languageToolServer),
    language: text(values.language, DEFAULT_SETTINGS.language),
  };
}
