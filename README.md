# Proofreading

Style and grammar checks for Markdown notes. Local rules for English report
repeated words, spacing mistakes, passive voice, weasel words, wordy phrases,
and long sentences, with statistics such as the Flesch reading ease. An
optional check asks a LanguageTool server and is off by default, because it
sends the text of the note to that server.

This is an optional [Denote](https://github.com/denote-io/denote) plugin. Its
user guide is [guide.md](guide.md); Denote shows the same guide in
**Settings → Plugins**.

## Install

The plugin is not in Denote's built-in catalog yet. Until it is, build the
archive and load it in Denote Development as described under
[Development](#development).

Once listed, enable **Proofreading** from **Settings → Plugins** in Denote.
Denote downloads the release archive pinned in its catalog, verifies its size
and SHA-256 digest, and only then loads the plugin in an isolated worker.

## Development

Use the Node.js version in `.node-version`.

```bash
npm ci
npm run typecheck
npm test
npm run check     # manifest, guide, and import boundaries
npm run package   # build, verify, and write .plugin-artifacts/denote.proofreading-<version>.tgz
```

`npm run dev` rebuilds `.plugin-dev/denote.proofreading.tgz` on every change.
Load it in Denote Development from **Settings → Plugins → Load local plugin
archive**. Disable the local plugin before loading rebuilt bytes with the same
ID.

The build uses the [Denote plugin SDK](https://github.com/denote-io/denote-plugin-sdk)
and its `denote-plugin` command. The pinned Vite and Rolldown versions keep
archive bytes stable. The plugin has no runtime dependency besides the SDK.

The tests run against a fake host in `tests/fakeHost.ts`, with a fake network
that records requests and answers from a script. No test contacts a
LanguageTool server.

## How it works

`src/index.ts` exports the plugin and `src/plugin.ts` wires it to the host. The
rest is pure and tested on its own:

- `src/markdown.ts` reads a note into blocks of prose. It leaves out
  frontmatter, code, display math, tables, and raw HTML blocks, removes
  Markdown syntax, and puts a placeholder character where inline code, math, or
  an address was. Every character it keeps knows its offset in the note.
- `src/text.ts` splits a block into words and sentences and knows common
  abbreviations.
- `src/rules.ts` holds the eleven local rules, and `src/wordlists.ts` their
  English word lists.
- `src/statistics.ts` counts words and sentences and computes the Flesch
  reading ease.
- `src/findings.ts` defines a finding and picks the editor decorations.
- `src/fix.ts` applies the corrections of the four mechanical rules.
- `src/languageTool.ts` checks the server setting, prepares the text to send,
  and maps the reply to findings.
- `src/report.ts` renders the report as plain text.
- `src/settings.ts` reads the settings with their defaults.
- `src/currentNote.ts` tracks the note that was opened or edited last.

The limits of plugin API 1 shape the design:

- **Checks are commands.** A plugin reads a note only inside a command, and
  note events carry the path and the kind, not the text. A check reads the
  saved note, and a `changed` event for that note marks the report as outdated.
- **A fix or a highlight needs plain note text.** A finding carries one only
  when the flagged prose is the same characters in the note, with no Markdown
  syntax inside. So the fix command cannot touch syntax. A joined pair such as
  "end.Next" gets its space unless it looks like a code name (`fmt.Println`),
  and a French note keeps its spaces before `!`, `?`, `:`, and `;`.
- **Decorations are literal patterns.** Denote matches a pattern in every open
  editor, also inside longer words and inside code, and it stops a plugin that
  registers a pattern over 256 characters. The plugin therefore adds one
  character of context on each side, matches case-sensitively, skips phrases
  over 254 characters or across a line break, and registers at most 40
  patterns under the IDs `denote.proofreading.highlight-<n>`. Denote rebuilds
  the Markdown editor whenever the set of decorations changes, so a pattern that
  stays at its index is not registered again.
- **The view is plain text.** Registering the sidebar view or the status item
  again under the same ID replaces it in place.

The LanguageTool command refuses to run, in this order, when the setting is
off, when the server is not HTTPS, or when its host is not `api.languagetool.org`,
`api.languagetoolplus.com`, or a name under `.ts.net`. All of that happens
before any request. `LANGUAGETOOL_HOSTS` and the `network` hosts of the manifest
are the same list, and a test keeps them equal.

The text to send is built from the prose blocks, with a placeholder word for
each placeholder character, in parts of at most 15,000 characters that end at
paragraph boundaries, and at most 10 parts. Parts go out one after the other as
`application/x-www-form-urlencoded` POST requests to `<server>/v2/check`. No new
part starts after 20 seconds, because Denote ends a command after 30. A failure
on the first part fails the command, and a later one keeps the findings so far
and names the first line that was not checked. Findings that touch a placeholder
are dropped, text from the server is flattened and cut before it is shown, and
the plugin never logs note text.

## Not yet possible

These parts of the idea need host capabilities that plugin API 1 does not have:

- **Underline an exact place and offer a quick fix.** Decorations are literal
  patterns without a range, a note, or an action, so the same phrase is
  underlined everywhere and a suggestion cannot be applied on a click. It needs
  decorations with a note path and a range, and an action surface on them.
- **Check while typing.** Note events carry no text, and reading a note needs a
  command. It needs the text of a changed note in an event, or a read
  capability outside commands.
- **Local checks for other languages.** The rules and word lists are English.
  Other languages need their own lists, and plugins have no way to learn the
  language of a note other than guessing from its text. LanguageTool covers
  other languages in the meantime.
- **Know the focused note.** Note events have no focus kind, so the plugin uses
  the note that was opened or edited last.

## Release

Published versions are immutable. To release a change:

1. Bump `version` in both `plugin.json` and `package.json`.
2. Merge to `main` with CI passing.
3. Run the **Release** workflow. It builds, verifies, and publishes
   `denote.proofreading-<version>.tgz` as the `v<version>` release asset.
4. Add or update the plugin's entry in Denote's catalog to the new release so
   the application offers it.

## License

[MIT](LICENSE).
