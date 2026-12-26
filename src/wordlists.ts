/** English word lists for the local rules. Every entry is lowercase. */

/** Forms of "to be" that can start a passive construction. */
export const BE_FORMS: ReadonlySet<string> = new Set([
  "am", "is", "are", "was", "were", "be", "been", "being",
  "isn't", "aren't", "wasn't", "weren't",
]);

/** Words that may sit between "to be" and the participle, besides adverbs in -ly. */
export const PASSIVE_FILLERS: ReadonlySet<string> = new Set([
  "not", "never", "also", "always", "often", "just", "still", "already", "now",
  "then", "ever", "yet", "being", "so", "very", "quite", "well", "once",
  "again", "soon", "thus", "only", "even", "all", "both",
]);

export const IRREGULAR_PARTICIPLES: ReadonlySet<string> = new Set([
  "awoken", "beaten", "begotten", "begun", "bent", "beset", "bidden", "bitten",
  "bled", "blown", "borne", "bought", "bred", "broadcast", "broken", "brought",
  "built", "burnt", "cast", "caught", "chosen", "cut", "dealt", "done",
  "drawn", "driven", "dug", "eaten", "fed", "felt", "flung", "forbidden",
  "forecast", "foreseen", "forgiven", "forgotten", "forsaken", "fought",
  "found", "frozen", "given", "grown", "heard", "held", "hewn", "hidden",
  "hit", "hung", "hurt", "inlaid", "input", "interwoven", "kept", "known",
  "laid", "learnt", "led", "lent", "let", "lit", "lost", "made", "meant",
  "met", "mislaid", "misled", "misunderstood", "mown", "outdone", "overcome",
  "overdone", "overheard", "overpaid", "overridden", "overseen", "overtaken",
  "overthrown", "overwritten", "paid", "proven", "put", "read", "rebuilt",
  "redone", "remade", "repaid", "reset", "resold", "retold", "rewritten",
  "ridden", "run", "rung", "said", "sawn", "seen", "sent", "set", "sewn",
  "shaken", "shorn", "shot", "shown", "shrunk", "slain", "slung", "sold",
  "sought", "sown", "spelt", "spent", "spilt", "split", "spoken", "spread",
  "spun", "stolen", "strewn", "stricken", "struck", "stung", "sung", "sunk",
  "swept", "sworn", "swung", "taken", "taught", "thought", "thrown", "thrust",
  "told", "torn", "trodden", "undergone", "understood", "undertaken", "undone",
  "upheld", "withdrawn", "withheld", "woken", "won", "worn", "woven",
  "written", "wrung",
]);

/** Words in -ed that are not participles, or that mostly describe a state. */
export const NOT_PARTICIPLES: ReadonlySet<string> = new Set([
  "indeed", "need", "seed", "feed", "speed", "weed", "breed", "bleed", "greed",
  "creed", "deed", "heed", "reed", "steed", "tweed", "exceed", "proceed",
  "succeed", "hundred", "kindred", "sacred", "naked", "wicked", "wretched",
  "rugged", "crooked", "biped", "moped", "shred", "embed", "infrared",
  "unprecedented", "tired", "interested", "excited", "bored", "pleased",
  "worried", "scared", "married", "supposed", "concerned", "surprised",
  "confused", "satisfied", "delighted", "annoyed", "frustrated",
  "disappointed", "amazed", "thrilled", "relaxed", "embarrassed", "exhausted",
  "ashamed", "depressed", "stressed", "talented", "gifted", "aged", "beloved",
  "related", "unrelated", "finished", "unfinished", "closed", "crowded",
  "complicated", "sophisticated", "experienced", "advanced",
]);

/** Words in -ly that are not adverbs. Shorter than five letters are never counted. */
export const NOT_ADVERBS: ReadonlySet<string> = new Set([
  "early", "family", "likely", "unlikely", "daily", "weekly", "monthly",
  "yearly", "hourly", "nightly", "quarterly", "friendly", "unfriendly",
  "lovely", "lonely", "silly", "belly", "jelly", "rally", "apply", "reply",
  "supply", "multiply", "comply", "imply", "italy", "assembly", "anomaly",
  "butterfly", "elderly", "costly", "deadly", "lively", "orderly", "bully",
  "timely", "curly", "chilly", "hilly", "scholarly", "cowardly", "leisurely",
  "monopoly", "folly", "jolly", "tally", "homely", "worldly", "melancholy",
  "unruly",
]);

/** Doubled words that are correct or deliberate. */
export const ALLOWED_REPEATS: ReadonlySet<string> = new Set([
  "had", "that", "bye", "ha", "ho", "hey", "la", "na", "blah", "yada",
  "knock", "tut", "tsk", "so", "no", "now", "there", "well", "hear", "cha",
]);

/**
 * Words whose repeat is often correct, such as "what it is is", "gave her her
 * book", or "log in in". The report shows them, and the fix leaves them.
 */
export const JUDGED_REPEATS: ReadonlySet<string> = new Set([
  "is", "do", "in", "on", "her", "you",
]);

/**
 * Common French words that are no English words. French sets a space before
 * ! ? : and ;, so the fix command keeps those spaces in a French note.
 */
export const FRENCH_WORDS: ReadonlySet<string> = new Set([
  "le", "les", "des", "du", "une", "est", "sont", "et", "ou", "mais", "que",
  "qui", "quoi", "dans", "pour", "avec", "sur", "pas", "je", "tu", "il",
  "elle", "nous", "vous", "ils", "elles", "ce", "cette", "ces", "mon", "ton",
  "notre", "votre", "leur", "au", "aux", "bonjour", "merci", "voici", "oui",
  "non", "comment", "pourquoi",
]);

/** Common English words that are no French words. */
export const ENGLISH_WORDS: ReadonlySet<string> = new Set([
  "the", "and", "of", "to", "is", "are", "was", "were", "it", "that", "this",
  "with", "for", "from", "you", "we", "they", "he", "she", "not", "but",
  "have", "has", "in", "at", "be", "will", "can", "do", "what", "how",
]);

/** Abbreviations whose period never ends a sentence, without that period. */
export const ABBREVIATIONS_INSIDE: ReadonlySet<string> = new Set([
  "e.g", "i.e", "vs", "cf", "viz", "ca", "approx", "incl", "excl", "esp",
  "resp", "mr", "mrs", "ms", "dr", "prof", "st", "mt", "sgt", "capt", "lt",
  "col", "gen", "rev", "hon", "gov", "sen", "rep", "messrs", "fig", "figs",
  "eq", "eqs", "vol", "pp", "ch", "op",
]);

/** Abbreviations whose period ends a sentence only before a capital letter. */
export const ABBREVIATIONS_FINAL: ReadonlySet<string> = new Set([
  "etc", "al", "inc", "ltd", "co", "corp", "dept", "univ", "est", "min",
  "max", "misc", "jr", "sr", "ph.d", "sec",
  "no", "ed", "eds", "tel", "ext", "ave", "blvd", "rd", "jan", "feb", "mar",
  "apr", "jun", "jul", "aug", "sep", "sept", "oct", "nov", "dec", "mon",
  "tue", "tues", "wed", "thu", "thur", "thurs", "fri", "sat", "sun",
]);

export const WEASEL_WORDS: readonly string[] = [
  "very", "really", "quite", "rather", "somewhat", "fairly", "extremely",
  "incredibly", "surprisingly", "significantly", "substantially",
  "relatively", "mostly", "largely", "basically", "actually", "literally",
  "simply", "just", "obviously", "clearly", "essentially", "virtually",
  "practically", "generally", "seemingly", "probably", "possibly", "perhaps",
  "maybe", "arguably", "apparently", "totally", "honestly",
  "a lot", "in fact", "of course", "needless to say", "it seems",
  "more or less",
];

/** Wordy phrase and the shorter wording. An empty replacement means the phrase can go. */
export const WORDY_PHRASES: ReadonlyArray<readonly [string, string]> = [
  ["in order to", "to"],
  ["in order that", "so that"],
  ["due to the fact that", "because"],
  ["owing to the fact that", "because"],
  ["in light of the fact that", "because"],
  ["on the grounds that", "because"],
  ["for the reason that", "because"],
  ["despite the fact that", "although"],
  ["in spite of the fact that", "although"],
  ["the fact that", "that"],
  ["in the event that", "if"],
  ["at this point in time", "now"],
  ["at the present time", "now"],
  ["at this time", "now"],
  ["in the near future", "soon"],
  ["prior to", "before"],
  ["subsequent to", "after"],
  ["in the course of", "during"],
  ["during the course of", "during"],
  ["until such time as", "until"],
  ["for the purpose of", "for"],
  ["with regard to", "about"],
  ["with respect to", "about"],
  ["in regard to", "about"],
  ["pertaining to", "about"],
  ["in terms of", "in"],
  ["a large number of", "many"],
  ["a number of", "several"],
  ["a majority of", "most"],
  ["the majority of", "most"],
  ["in excess of", "more than"],
  ["in close proximity to", "near"],
  ["in the vicinity of", "near"],
  ["in the absence of", "without"],
  ["with the exception of", "except"],
  ["by means of", "by"],
  ["on a daily basis", "daily"],
  ["on a regular basis", "regularly"],
  ["in a timely manner", "on time"],
  ["at all times", "always"],
  ["in most cases", "usually"],
  ["in some cases", "sometimes"],
  ["for the most part", "mainly"],
  ["has the ability to", "can"],
  ["have the ability to", "can"],
  ["is able to", "can"],
  ["are able to", "can"],
  ["make a decision", "decide"],
  ["come to a conclusion", "conclude"],
  ["take into consideration", "consider"],
  ["give consideration to", "consider"],
  ["make use of", "use"],
  ["it is important to note that", ""],
  ["it should be noted that", ""],
  ["it is worth noting that", ""],
  ["each and every", "each"],
  ["first and foremost", "first"],
  ["whether or not", "whether"],
  ["end result", "result"],
  ["past history", "history"],
  ["future plans", "plans"],
  ["utilize", "use"],
  ["utilization", "use"],
];
