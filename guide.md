# Proofreading

## Purpose

Check the style and grammar of a note. Local rules for English run on your
device and report repeated words, spacing mistakes, sentences that start in
lowercase, passive voice, weasel words, wordy phrases, long sentences, long
paragraphs, and adverb density. The report also has statistics such as the word
count and the Flesch reading ease.

A second, optional check asks a LanguageTool server for grammar and spelling
findings. It is off by default, because it sends the text of the note to that
server.

## Enablement and permissions

This plugin requires Denote 1.1.14 or newer and is disabled by default. Enabling
it asks for seven permissions:

- **Commands** adds the four Proofreading commands.
- **Sidebar** shows the Proofreading view with the report and the statistics.
- **Status** shows the number of issues of the last check in the status bar.
- **Note events** tells the plugin which notes you open, edit, save, and close.
  It uses them to find the current note, to mark a report as outdated, and to
  remove a report when its note closes. Events carry the path only, never the
  text.
- **Workspace write** reads the saved note while one of the commands runs. Only
  the fix command writes, and only to the current note.
- **Editor decoration** underlines flagged phrases in the editor.
- **Network** is used by one command only, **Proofreading: check the current
  note with LanguageTool**, and reaches only `api.languagetool.org`,
  `api.languagetoolplus.com`, and names that end in `.ts.net`.

Enabling the plugin changes no note and sends nothing. The local check, the fix
command, and the highlights never use the network. The plugin has no clipboard
or process access.

### What the LanguageTool check sends

While **Check with LanguageTool** is off, which is the default, the LanguageTool
command stops with an explanation and nothing leaves your device.

Once you turn the setting on, each run of that command sends this over HTTPS to
the server in the **LanguageTool server** setting. The default is
`api.languagetool.org`, the public LanguageTool server on the internet:

- The prose of the current note: headings, paragraphs, list items, quotes, and
  footnotes, with the visible text of links and without Markdown markers.
- The value of the **Language** setting.

These parts of the note are not sent: frontmatter, fenced and indented code,
tables, display math, `<pre>`, `<script>`, and `<style>` blocks, the addresses
of links and images, HTML tags and comments, and blocks without any letter.
Inline code, inline math, mail addresses, web addresses that start with
`http://`, `https://`, or `www.`, images, and wiki links are replaced by a
placeholder word such as `Dummy0`, so their content stays on your device. The
path of the note, other notes, and your settings are not sent, and the plugin
has no account details to send. As with any web request, the server sees your
IP address, and Denote names the plugin in the request.

Everything else counts as prose. A password or a key that you wrote as ordinary
text, outside code, is sent with the rest.

Who runs the server decides what happens to the text there. Read the privacy
policy of LanguageTool before you use the public server. To keep the text on
machines you control, run your own LanguageTool server and reach it over
Tailscale, as described under Usage.

## Usage

Run the commands from the command palette. Each one acts on the note you opened
or edited last, and reads it as it was last saved. The Proofreading view names
that note in its last lines, with the result of the last command.

### Check a note

Run **Proofreading: check the current note**. The Proofreading view then shows
the number of issues, the statistics, and the findings grouped by rule. Every
finding has its line, the flagged text, and a suggestion. The status bar shows
**Proofreading: N issues**.

Warnings:

- **Repeated word**: a doubled word such as "the the". A doubled capitalized
  word is taken as a name, and a few doubles such as "had had" are accepted.
- **Double space**: more than one space between two words, also after a full
  stop.
- **Space before punctuation**: as in "word ," or "word .".
- **Missing space after punctuation**: two words joined by a mark, as in
  "end.Next" or "left,and". Numbers, web addresses, file names, and
  abbreviations are left alone.
- **Sentence starting lowercase**: a sentence that begins with a lowercase
  word. Headings, the first word of a list item, and text that continues after
  code or a colon are left alone.

Suggestions:

- **Passive voice**: a form of "to be", then optional adverbs, then a past
  participle, as in "was quickly written". The plugin knows about 150
  irregular participles.
- **Weasel and filler words**: 40 vague words and phrases, such as "very",
  "basically", and "of course".
- **Wordy phrases**: about 60 phrases with a shorter wording, such as "in order
  to", which becomes "to".
- **Long sentence**: more words than the **Longest sentence** setting.
- **Long paragraph**: more than 150 words.
- **Adverb density**: a paragraph with at least three adverbs in "-ly" that are
  more than 4 percent of its words.

The plugin checks prose only. It skips frontmatter, fenced, indented, and
inline code, math, tables, web addresses, and HTML tags. The rules are written
for English: in a note in another language, the spacing and repeated word rules
still work, and the other findings and the reading ease mean little.

The statistics count words as runs of letters and digits, so "well-known" is
two words, and code, math, and web addresses do not count. Sentences and their
average length come from paragraphs and list items, not from headings. The
Flesch reading ease runs from 0 to 100, where a higher score is easier to read
and 60 to 70 is plain English. It estimates syllables, so take it as a guide.
The reading time assumes 200 words per minute.

When the note changes after a check, the view and the status bar say that the
report is outdated. Run the check again for current results. The plugin cannot
check while you type.

### Highlights

A check underlines up to 40 flagged phrases in the editor, warnings first.
Denote can only underline a phrase as literal text, in every open note. This
has consequences:

- The same phrase is underlined wherever it occurs, also in another open note
  and inside code.
- The plugin underlines one extra character on each side of a phrase. This keeps
  a word such as "very" from matching inside "every".
- An underline does not move with your edits. It disappears when the phrase no
  longer occurs.
- A long sentence is marked at its first words. Long paragraphs, adverb density,
  and findings that span Markdown formatting or a line break have no underline.
  They are still in the report.

The underlines stay until the next check, until the checked note closes, or
until you run **Proofreading: clear highlights**. That command keeps the report.

### Fix spacing and repeated words

Run **Proofreading: fix spacing and repeated words in the current note**. It
rewrites the saved note and corrects what the four mechanical rules report:

- the second of a doubled word, such as "the the" or "very very", also across a
  line break
- extra spaces between two words
- a space before a punctuation mark
- a missing space after a comma, a semicolon, or the end of a sentence

Everything else stays as it is, including code, tables, frontmatter, and line
endings. The view reports how many places were fixed, and a report tells you
beforehand how many of its findings the fix command can correct.

Some findings stay for you to judge:

- a double that is often correct, such as "what it is is" or "gave her her book"
- a name that reads like two joined sentences, such as `fmt.Println` or
  `asp.Net`. Other names of that shape do get a space, so put them in backticks
- in a note that is mostly French, a space before `!`, `?`, `:`, or `;`
- a double with formatting in between, or one that would leave a line empty

A doubled word you wrote for emphasis is removed too. Read the note after the
fix and put the word back when you want it.

Save the note before you run the command. The plugin never overwrites a newer
version of the note, and it has no undo of its own.

### Check with LanguageTool

1. Read "What the LanguageTool check sends" above.
2. Turn on **Check with LanguageTool** in the plugin settings.
3. Run **Proofreading: check the current note with LanguageTool**.

The view shows the findings grouped by the categories of LanguageTool, with the
rule name of the server in square brackets. Highlights and the status bar work
as for the local check. Statistics come from the local check only.

Findings about the placeholder words are left out. So is a lowercase first word
of a heading or a list item, which is common in notes.

A long note is sent in parts of at most 15,000 characters, and one run sends at
most 10 parts. Denote ends a command after 30 seconds, so the plugin starts no
new part after 20 seconds. When a note is cut, or when the server fails after
the first part, the view shows what was found and names the first line that was
not checked.

To use your own server, publish it with Tailscale Serve and enter its name in
the **LanguageTool server** setting, such as `https://box.example.ts.net`. A
port and a path are allowed, as in `box.example.ts.net:8443/languagetool`.
Denote plugins reach HTTPS servers only, so an address such as
`http://localhost:8081` is refused, like every host that is not in the list
above.

## Settings

- **Longest sentence**: number of words from which a sentence is reported as
  long. From 10 to 80, default 30.
- **Report passive voice**: default on.
- **Report weasel and filler words**: default on.
- **Check with LanguageTool**: allows the LanguageTool command. Default off.
- **LanguageTool server**: a host name or an `https://` address. Default
  `api.languagetool.org`.
- **Language**: language for LanguageTool. Default `auto`, which lets the server
  detect it. Otherwise a code such as `en-US`, `en-GB`, or `de-DE`. The local
  rules are always for English.

Saving the settings restarts the plugin, which removes the report and the
highlights. A server or a language that the plugin cannot use blocks only the
LanguageTool command. The Proofreading view then says what to change.

## Disable behavior

Disabling removes the commands, the Proofreading view, the status bar item, the
highlights, and the package code. Notes stay as they are, including the fixes
the plugin made. The plugin stores no report and no note text, only its
settings, which stay until you choose **Delete saved data** for the plugin.
Text that a LanguageTool server already received stays under the control of
that server.

## Troubleshooting

- **"Open or edit the note to check".** The plugin has not seen a Markdown note
  yet. Open the note or type in it, then run the command again.
- **Another note was checked.** Denote does not tell plugins which tab has the
  focus. The plugin uses the note you opened or edited last. Type in the note
  first when several notes are open.
- **The report misses recent changes.** The plugin reads the saved note. Save
  the note and run the check again.
- **A phrase is underlined in another note or inside code.** Denote matches the
  underlined phrases as literal text in every open note. Run **Proofreading:
  clear highlights** to remove them.
- **A finding has no underline.** A check underlines at most 40 phrases, and
  none that span Markdown formatting or a line break.
- **The fix command left findings.** It keeps the few cases listed under
  Fix spacing and repeated words, and it never touches the style rules.
- **"could not be saved, so nothing changed".** The note changed on disk while
  the command ran. Save the note or open it again, then run the command again.
- **"LanguageTool is off".** Turn on **Check with LanguageTool** in the plugin
  settings, after you read what the check sends.
- **"is not allowed" or "does not use HTTPS".** Use `api.languagetool.org`,
  `api.languagetoolplus.com`, or your own server at a Tailscale name that ends
  in `.ts.net`.
- **Status 429.** The public server limits how much text it accepts per minute.
  Wait a minute, check a shorter note, or use your own server.
- **Status 401 or 403.** The server wants an account. The plugin sends no
  account details, so use a server that accepts requests without them.
- **"Stopped at part" or "Plugin operation timed out".** The server was too
  slow for the 30 seconds that Denote gives a command. Use a faster server or
  check a shorter note.
- **The findings of LanguageTool are in the wrong language.** The view names
  the language the server detected. Set **Language** to a code such as `en-US`.

The plugin cannot underline an exact place, offer a fix on a click, or check
while you type. Denote plugins cannot do that yet.
