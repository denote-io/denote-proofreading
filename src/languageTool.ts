import type { PluginNetworkCapability } from "@denote/plugin-sdk";
import { excerptOf, highlightPattern, lineCounter, type Finding, type Severity } from "./findings";
import { OPAQUE, readBlocks, type Block } from "./markdown";

/** Servers the plugin may reach. The manifest declares the same host patterns. */
export const LANGUAGETOOL_HOSTS = [
  "api.languagetool.org",
  "api.languagetoolplus.com",
  "*.ts.net",
] as const;

export const CHUNK_CHARACTERS = 15_000;
export const CHUNK_LIMIT = 10;
// The host ends a command after 30 seconds, so no request starts late in that window.
export const BUDGET_MS = 20_000;

const TAILSCALE_SUFFIX = ".ts.net";
const SERVER =
  /^(?:([A-Za-z][A-Za-z0-9+.-]*):\/\/)?([A-Za-z0-9.-]+)(?::([0-9]{1,5}))?((?:\/[A-Za-z0-9._~-]+)*)\/?$/;
const HOST = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/;
const LANGUAGE = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{1,8}){0,4}$/;
const SEPARATOR = "\n\n";
/** Offset of a character that the plugin added and the note does not have. */
const FILLER = -1;
// Notes often start list items and headings in lowercase, which this rule reports every time.
const CAPITAL_RULE = "UPPERCASE_SENTENCE_START";
const STYLE_ISSUES: ReadonlySet<string> = new Set(["style", "register", "locale-violation"]);
const MESSAGE_LIMIT = 240;
const REPLACEMENT_LIMIT = 40;
const REPLACEMENTS_SHOWN = 3;

export interface Server {
  ok: true;
  url: string;
  host: string;
  language: string;
}

export type Target = Server | { ok: false; reason: string };

interface Note {
  source: string;
  lineOf: (offset: number) => number;
}

interface Reply {
  findings: Finding[];
  /** Findings of the server without a usable range. They are left out. */
  malformed: number;
  /** Name of the language the server checked in, or empty when it gave none. */
  language: string;
}

export interface RemoteCheck extends Reply {
  /** What the report says about text that was not checked. */
  notices: string[];
}

export interface Chunk {
  text: string;
  /** Note offset of every character, or `FILLER`. */
  offsets: number[];
  /** Offsets in `text` where a heading or a list item starts. */
  leadIns: Set<number>;
}

export interface Prepared {
  chunks: Chunk[];
  /** Note offset of the first prose that did not fit, or null when all of it did. */
  cutAt: number | null;
}

interface Piece {
  text: string;
  offsets: number[];
  leadIn: boolean;
}

function isAllowedHost(host: string): boolean {
  return (
    HOST.test(host) &&
    (host === LANGUAGETOOL_HOSTS[0] ||
      host === LANGUAGETOOL_HOSTS[1] ||
      (host.endsWith(TAILSCALE_SUFFIX) && host.length > TAILSCALE_SUFFIX.length))
  );
}

/** Checks the server and language settings before any request is made. */
export function resolveTarget(server: string, language: string): Target {
  const match = SERVER.exec(server.trim());
  if (!match) {
    return {
      ok: false,
      reason: `LanguageTool server "${server}" is not a server address. Enter a host name such as ${LANGUAGETOOL_HOSTS[0]}, or an https:// address without a query.`,
    };
  }
  const [, scheme = "https", name, port, path] = match;
  if (scheme.toLowerCase() !== "https") {
    return {
      ok: false,
      reason: `LanguageTool server ${server} does not use HTTPS, and Denote plugins reach HTTPS servers only. For a server on your own machine, publish it with Tailscale Serve and enter its ${TAILSCALE_SUFFIX} name.`,
    };
  }
  const host = name.toLowerCase();
  if (!isAllowedHost(host)) {
    return {
      ok: false,
      reason: `LanguageTool server ${host} is not allowed. Use ${LANGUAGETOOL_HOSTS[0]}, ${LANGUAGETOOL_HOSTS[1]}, or your own server at a Tailscale name that ends in ${TAILSCALE_SUFFIX}.`,
    };
  }
  if (port !== undefined && (Number(port) < 1 || Number(port) > 65_535)) {
    return {
      ok: false,
      reason: `LanguageTool server port ${port} is not valid. Use a port from 1 to 65535.`,
    };
  }
  const code = language.trim();
  if (code.toLowerCase() !== "auto" && !LANGUAGE.test(code)) {
    return {
      ok: false,
      reason: `Language "${language}" is not valid. Use auto, or a code such as en-US, en-GB, or de-DE.`,
    };
  }
  const base = path.replace(/\/v2(?:\/check)?$/, "");
  return {
    ok: true,
    url: `https://${host}${port === undefined ? "" : `:${port}`}${base}/v2/check`,
    host,
    language: code.toLowerCase() === "auto" ? "auto" : code,
  };
}

/** The block as LanguageTool reads it: a placeholder word stands for code, math, and addresses. */
function pieceOf(block: Block, placeholder: () => string): Piece {
  const text: string[] = [];
  const offsets: number[] = [];
  for (let index = 0; index < block.text.length; index += 1) {
    if (block.text[index] === OPAQUE) {
      for (const letter of placeholder()) {
        text.push(letter);
        offsets.push(FILLER);
      }
    } else {
      text.push(block.text[index]);
      offsets.push(block.offsets[index]);
    }
  }
  return { text: text.join(""), offsets, leadIn: block.kind !== "paragraph" };
}

/** Cuts a block that is longer than one chunk at white space. */
function splitPiece(piece: Piece): Piece[] {
  const parts: Piece[] = [];
  let start = 0;
  const take = (end: number) => {
    if (end > start) {
      parts.push({
        text: piece.text.slice(start, end),
        offsets: piece.offsets.slice(start, end),
        leadIn: piece.leadIn && start === 0,
      });
    }
  };
  while (piece.text.length - start > CHUNK_CHARACTERS) {
    let cut = start + CHUNK_CHARACTERS;
    let space = cut;
    while (space > start && !/\s/.test(piece.text[space])) {
      space -= 1;
    }
    if (space > start) {
      cut = space;
    } else if (/[\uD800-\uDBFF]/.test(piece.text[cut - 1])) {
      cut -= 1;
    }
    take(cut);
    start = cut;
    while (start < piece.text.length && /\s/.test(piece.text[start])) {
      start += 1;
    }
  }
  take(piece.text.length);
  return parts;
}

/**
 * Turns the prose of a note into the texts to send: whole blocks separated by
 * blank lines, at most `CHUNK_CHARACTERS` each and `CHUNK_LIMIT` in all.
 * Blocks without a letter, such as a lone image, are not sent.
 */
export function prepareText(blocks: readonly Block[]): Prepared {
  let placeholders = 0;
  const placeholder = () => `Dummy${placeholders++ % 10}`;
  const pieces = blocks
    .filter((block) => /\p{L}/u.test(block.text))
    .flatMap((block) => splitPiece(pieceOf(block, placeholder)));
  const chunks: Chunk[] = [];
  let current: Chunk | null = null;
  for (const [index, piece] of pieces.entries()) {
    if (current && current.text.length + SEPARATOR.length + piece.text.length > CHUNK_CHARACTERS) {
      current = null;
    }
    if (current) {
      current.text += SEPARATOR;
      current.offsets.push(FILLER, FILLER);
    } else {
      if (chunks.length === CHUNK_LIMIT) {
        const cutAt = pieces
          .slice(index)
          .map((rest) => firstNoteOffset(rest.offsets))
          .find((offset) => offset !== null);
        return { chunks, cutAt: cutAt ?? null };
      }
      current = { text: "", offsets: [], leadIns: new Set() };
      chunks.push(current);
    }
    if (piece.leadIn) {
      current.leadIns.add(current.text.length);
    }
    current.text += piece.text;
    for (const offset of piece.offsets) {
      current.offsets.push(offset);
    }
  }
  return { chunks, cutAt: null };
}

function firstNoteOffset(offsets: readonly number[]): number | null {
  return offsets.find((offset) => offset !== FILLER) ?? null;
}

/** Form body for `/v2/check`. An unpaired surrogate cannot be encoded, so it is replaced. */
export function requestBody(text: string, language: string): string {
  const wellFormed = text.replace(
    /([\uD800-\uDBFF][\uDC00-\uDFFF])|[\uD800-\uDFFF]/g,
    (_unit, pair: string | undefined) => pair ?? "\uFFFD",
  );
  return `text=${encodeURIComponent(wellFormed)}&language=${encodeURIComponent(language)}`;
}

/** Explains a reply that is not a result, with what to change. */
export function statusProblem(status: number, body: string): string {
  const detail = clean(body, 160);
  const said = detail === "" ? "" : ` It said: ${detail}`;
  if (status === 400) {
    return `LanguageTool rejected the request (status 400). Check the Language setting.${said}`;
  }
  if (status === 401 || status === 403) {
    return `LanguageTool refused access (status ${status}). This plugin sends no account details, so use a server that accepts anonymous requests.${said}`;
  }
  if (status === 413) {
    return `LanguageTool found the text too long (status 413). Check a shorter note or use your own server.${said}`;
  }
  if (status === 429) {
    return `LanguageTool limits how often it can be asked (status 429). Wait a minute and run the command again, or use your own server.${said}`;
  }
  if (status >= 300 && status < 400) {
    return `LanguageTool answered with a redirect (status ${status}), which Denote does not follow. Enter the final address in the LanguageTool server setting.`;
  }
  return `LanguageTool answered with status ${status}.${said}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Text of a server on one line, without control characters, cut to `limit`. */
function clean(value: unknown, limit: number): string {
  if (typeof value !== "string") {
    return "";
  }
  const flat = value.replace(/[\s\u0000-\u001F\u007F-\u009F]+/g, " ").trim();
  return flat.length > limit ? `${flat.slice(0, limit - 1)}\u2026` : flat;
}

function suggestionOf(match: Record<string, unknown>): string {
  const message = clean(match.message, MESSAGE_LIMIT) || "LanguageTool gave no explanation";
  const replacements = (Array.isArray(match.replacements) ? match.replacements : [])
    .map((entry) => (isRecord(entry) ? clean(entry.value, REPLACEMENT_LIMIT) : ""))
    .filter((value) => value !== "")
    .slice(0, REPLACEMENTS_SHOWN)
    .map((value) => `"${value}"`);
  const sentence = /[.!?\u2026]$/.test(message) ? message : `${message}.`;
  return replacements.length === 0 ? sentence : `${sentence} Try: ${replacements.join(", ")}.`;
}

/**
 * Maps the `matches` of one reply to findings. Matches that touch a
 * placeholder or a block separator are about text the plugin added and are
 * left out.
 */
export function readMatches(body: string, chunk: Chunk, note: Note): Reply {
  let reply: unknown;
  try {
    reply = JSON.parse(body);
  } catch {
    throw new Error("LanguageTool sent a reply that is not JSON. Check the LanguageTool server setting.");
  }
  if (!isRecord(reply) || !Array.isArray(reply.matches)) {
    throw new Error(
      'LanguageTool sent a reply without a "matches" list. Check the LanguageTool server setting.',
    );
  }
  const findings: Finding[] = [];
  let malformed = 0;
  for (const match of reply.matches as unknown[]) {
    const offset = isRecord(match) ? match.offset : undefined;
    const length = isRecord(match) ? match.length : undefined;
    if (
      !isRecord(match) ||
      typeof offset !== "number" ||
      typeof length !== "number" ||
      !Number.isInteger(offset) ||
      !Number.isInteger(length) ||
      offset < 0 ||
      length < 1 ||
      offset + length > chunk.text.length
    ) {
      malformed += 1;
      continue;
    }
    const rule = isRecord(match.rule) ? match.rule : {};
    const category = isRecord(rule.category) ? rule.category : {};
    const ruleId = clean(rule.id, 80) || "UNKNOWN";
    const offsets = chunk.offsets.slice(offset, offset + length);
    if (offsets.includes(FILLER) || (ruleId === CAPITAL_RULE && chunk.leadIns.has(offset))) {
      continue;
    }
    const from = offsets[0];
    const unbroken = offsets[length - 1] - from === length - 1;
    const highlight = unbroken ? highlightPattern(note.source, from, from + length) : undefined;
    const severity: Severity = STYLE_ISSUES.has(String(rule.issueType)) ? "suggestion" : "warning";
    findings.push({
      ruleId,
      title: clean(category.name, 60) || "LanguageTool",
      severity,
      line: note.lineOf(from),
      excerpt: excerptOf(chunk.text.slice(offset, offset + length)),
      suggestion: suggestionOf(match),
      ...(highlight === undefined ? {} : { highlight }),
    });
  }
  const language = isRecord(reply.language) ? clean(reply.language.name, 40) : "";
  return { findings, malformed, language };
}

async function ask(
  network: PluginNetworkCapability,
  server: Server,
  chunk: Chunk,
  note: Note,
): Promise<Reply> {
  let response;
  try {
    response = await network.request({
      url: server.url,
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: requestBody(chunk.text, server.language),
    });
  } catch (error) {
    throw new Error(
      `LanguageTool at ${server.host} could not be reached. ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (response.status !== 200) {
    throw new Error(statusProblem(response.status, response.body));
  }
  return readMatches(response.body, chunk, note);
}

/**
 * Sends the prose of a note to the server, one part after the other. A failure
 * on the first part throws. A later one keeps what was found and says from
 * which line the note was not checked.
 */
export async function checkWithLanguageTool(
  network: PluginNetworkCapability,
  server: Server,
  source: string,
  now: () => number,
): Promise<RemoteCheck> {
  const note: Note = { source, lineOf: lineCounter(source) };
  const { chunks, cutAt } = prepareText(readBlocks(source));
  const findings: Finding[] = [];
  const notices: string[] = [];
  const started = now();
  let malformed = 0;
  let language = "";
  let uncheckedFrom = cutAt;
  for (const [index, chunk] of chunks.entries()) {
    let problem: string;
    if (now() - started > BUDGET_MS) {
      problem = "Denote ends a command after 30 seconds. Use a faster server or check a shorter note.";
    } else {
      try {
        const result = await ask(network, server, chunk, note);
        findings.push(...result.findings);
        malformed += result.malformed;
        language ||= result.language;
        continue;
      } catch (error) {
        problem = error instanceof Error ? error.message : String(error);
      }
    }
    if (index === 0) {
      throw new Error(problem);
    }
    notices.push(`Stopped at part ${index + 1} of ${chunks.length}. ${problem}`);
    uncheckedFrom = firstNoteOffset(chunk.offsets);
    break;
  }
  if (chunks.length === 0) {
    notices.push("The note has no prose to check, so nothing was sent.");
  } else if (notices.length === 0 && cutAt !== null) {
    notices.push(
      `The note is longer than one run sends (${CHUNK_LIMIT} parts of ${CHUNK_CHARACTERS} characters).`,
    );
  }
  if (uncheckedFrom !== null) {
    notices.push(`Lines from ${note.lineOf(uncheckedFrom)} on were not checked.`);
  }
  if (malformed > 0) {
    notices.push(
      `Left out ${malformed} ${malformed === 1 ? "finding" : "findings"} of the server that could not be read.`,
    );
  }
  findings.sort((a, b) => a.title.localeCompare(b.title) || a.line - b.line);
  return { findings, notices, malformed, language };
}
