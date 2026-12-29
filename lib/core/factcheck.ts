import { isKept, originalLines } from "./changes";
import { totalYears } from "./dates";
import { clean, findForm, formsOf, hasTerm, KNOWN_TERMS } from "./match";
import type { Change, Fact, Job, Resume, Version } from "./types";

export type IssueKind = "source" | "place" | "number" | "term" | "claim" | "title";
export type Issue = { kind: IssueKind; message: string };

/** `text` is what counts as evidence. `shown` is everything the person wrote. */
type Source = { text: string; shown: string; entryId: string | null; isFact: boolean };

const DENIAL = /^\s*no\b|\bno (?:experience|hands-on|real|formal|commercial|professional|production)\b|\b(?:not|never|cannot)\b(?! (?:only|just)\b)|n't\b/i;
const denies = (s: string) => DENIAL.test(clean(s));

/**
 * What an answer says the person did do. "I have not used Celery" names Celery but is no evidence of it,
 * so sentences that deny something are left out, and the name of the requirement then does not count either.
 */
function affirmed(f: Fact): string {
  if (!denies(f.text)) return `${f.requirement} . ${f.text}`;
  return f.text.split(/(?<=[.!?;])\s+|\n+|,?\s+but\s+/i).filter((s) => s.trim() && !denies(s)).join(" . ");
}

/** Everything the model is allowed to rely on, by ID. */
export function sourceMap(base: Resume, facts: Fact[]): Map<string, Source> {
  const m = new Map<string, Source>();
  const put = (id: string, parts: string[], entryId: string | null) => {
    const text = parts.filter((p) => p.trim()).join(" . ");
    if (text) m.set(id, { text, shown: text, entryId, isFact: false });
  };
  put("headline", [base.headline], null);
  put("summary", [base.summary], null);
  base.skills.forEach((s) => put(s.id, [s.text], null));
  for (const e of base.experience) {
    put(e.id, [e.title, e.company, e.location, e.start, e.end], e.id);
    e.bullets.forEach((b) => put(b.id, [b.text], e.id));
  }
  for (const p of base.projects) {
    put(p.id, [p.name, p.description, p.link], p.id);
    p.bullets.forEach((b) => put(b.id, [b.text], p.id));
  }
  base.education.forEach((e) => put(e.id, [e.degree, e.school, e.details, e.start, e.end], null));
  base.certifications.forEach((c) => put(c.id, [c.name, c.issuer, c.date], null));
  // The person was asked about `requirement`. If they said yes, its words count as theirs.
  for (const f of facts) m.set(f.id, { text: affirmed(f), shown: `${f.requirement}: ${f.text}`, entryId: f.entryId, isFact: true });
  return m;
}

// ---------- Numbers ----------

const NUMBER_WORDS: Record<string, number> = Object.fromEntries(
  "two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty"
    .split(" ").map((w, i): [string, number] => [w, i + 2])
    .concat([["thirty", 30], ["forty", 40], ["fifty", 50], ["sixty", 60], ["seventy", 70], ["eighty", 80], ["ninety", 90], ["dozen", 12]]),
);
const MULTIPLES: Record<string, string> = {
  double: "x2", doubled: "x2", doubling: "x2", twice: "x2", triple: "x3", tripled: "x3", tripling: "x3",
  quadrupled: "x4", halved: "x0.5", halving: "x0.5", half: "x0.5",
  hundreds: "hundreds", thousands: "thousands", millions: "millions", billions: "billions", dozens: "dozens",
};
const SCALE: Record<string, number> = { k: 1e3, thousand: 1e3, m: 1e6, mm: 1e6, mn: 1e6, million: 1e6, b: 1e9, bn: 1e9, billion: 1e9 };

/** Numbers in a text as comparable keys ("10k" and "10,000" agree; "40" and "40%" do not), with how each was written. */
export function numbersIn(raw: string): Map<string, string> {
  const text = clean(raw);
  const out = new Map<string, string>();
  const re = /(?<![\p{L}\p{N}.])([$€£])?\s?(\d[\d,]*(?:\.\d+)?)(?:\s?(%|percent\b)|\s?(thousand|million|billion)\b|(mm|mn|bn|[kmb])\b|(x)\b)?/giu;
  for (const m of text.matchAll(re)) {
    const next = text[m.index + m[0].length] ?? "";
    if (/\p{L}/u.test(next) && !/^(st|nd|rd|th|s|hrs?|h)\b/i.test(text.slice(m.index + m[0].length))) continue; // part of a name such as "3M" or "2FA"
    const value = Number(m[2].replace(/,/g, "")) * (SCALE[(m[4] ?? m[5] ?? "").toLowerCase()] ?? 1);
    const key = m[6] ? `x${value}` : `${m[1] ?? ""}${value}${m[3] ? "%" : ""}`;
    out.set(key, m[0].trim());
  }
  for (const w of text.toLowerCase().match(/[a-z]+/g) ?? []) {
    if (Object.hasOwn(NUMBER_WORDS, w)) out.set(String(NUMBER_WORDS[w]), w);
    if (Object.hasOwn(MULTIPLES, w)) out.set(MULTIPLES[w], w);
  }
  return out;
}

// ---------- Names and terms ----------

/** Words that look like a tool, company, certification or other name. */
function nameLikeWords(raw: string): string[] {
  const out: string[] = [];
  let start = true;
  for (const chunk of clean(raw).split(" ")) {
    const word = chunk.replace(/^[^\p{L}\p{N}.]+|[^\p{L}\p{N}+#]+$/gu, "").replace(/'s$/, "");
    if (word && !/^[$€£]?\d[\d.,]*(%|x|k|m|mm|bn?|\+|st|nd|rd|th|s)?$/i.test(word)) {
      const odd = /\p{Ll}\p{Lu}|\p{Lu}{2,}|\d\p{L}|\p{L}\d|\p{L}[+#]|\p{L}\.\p{L}/u.test(word);
      if (odd || (/^\p{Lu}/u.test(word) && !start)) out.push(word);
    }
    start = /[.!?:;]$/.test(chunk);
  }
  return out;
}

function supported(term: string, allowed: string): boolean {
  if (findForm(allowed, formsOf(term))) return true;
  const parts = term.split(/[/,()&;:]|-|\band\b/i).map((p) => p.trim()).filter(Boolean);
  return parts.length > 1 && parts.every((p) => !!findForm(allowed, formsOf(p)));
}

function unknownTerms(text: string, allowed: string, job: Job | null): string[] {
  const jobTerms = (job?.requirements ?? [])
    .filter((r) => r.kind === "required" || r.kind === "preferred" || r.kind === "certification")
    .flatMap((r) => [r.term, ...r.variants]);
  const found = [...jobTerms, ...KNOWN_TERMS].filter((t) => hasTerm(text, t));
  const bad = [...new Set([...found, ...nameLikeWords(text)])].filter((t) => !supported(t, allowed));
  // Report "GitHub Actions" once, not also "Actions".
  return bad.filter((t, i) => !bad.some((o, j) => {
    const [a, b] = [o.toLowerCase(), t.toLowerCase()];
    return i !== j && (a === b ? j < i : a.length > b.length && hasTerm(o, t));
  }));
}

/** Wording that raises someone's role. Fine if the source says something similar. */
const CLAIMS: RegExp[] = [
  /\b(led|leads?|leading|manag(ed?|es|ing)|direct(ed|ing)|supervis(ed?|ing)|head(ed|ing)|overs(aw|ee|eeing)|spearhead(ed|ing)|in charge of)\b/i,
  /\b(mentor(ed|ing)?|coach(ed|ing)?|train(ed|ing)|onboard(ed|ing)|taught)\b/i,
  /\b(architect(ed|ing)|design(ed|ing)?)\b/i,
  /\b(found(ed|er)|co-?founded|established|launched|created|started)\b/i,
  /\b(expert|expertise|mastery|world-class|award-winning)\b/i,
];

// ---------- Check ----------

export type CheckContext = { sources: Map<string, Source>; original: Map<string, string>; everything: string; years: number; job: Job };

export function checkContext(v: Pick<Version, "base" | "facts">, job: Job): CheckContext {
  const sources = sourceMap(v.base, v.facts);
  return { sources, original: originalLines(v.base), everything: [...sources.values()].map((s) => s.text).join(" | "), years: totalYears(v.base.experience, job.asOf), job };
}

const quote = (list: string[]) => list.map((s) => `"${s}"`).join(", ");

/** Everything in one line that the person must fix or confirm before exporting. */
export function checkChange(c: Change, ctx: CheckContext): Issue[] {
  if (c.state === "rejected" || !c.text?.trim() || isKept(c, ctx.original) || c.confirmedText === c.text) return [];
  const issues: Issue[] = [];
  const cited = c.sources.flatMap((s) => ctx.sources.get(s) ?? []);
  if (!cited.some((s) => s.text)) issues.push({ kind: "source", message: "This line does not point to any fact you gave." });
  else if (cited.length < c.sources.length) issues.push({ kind: "source", message: "This line points to a fact that does not exist." });

  const citedText = cited.map((s) => s.text).join(" | ");
  const underEntry = c.section === "experience" || c.section === "projects";
  // A bullet may only use facts from its own job. A headline, summary or skill may draw on the whole resume.
  const allowed = underEntry ? `${citedText} | ${ctx.sources.get(c.entryId ?? "")?.text ?? ""}` : ctx.everything;

  if (underEntry && cited.some((s) => s.entryId !== c.entryId)) {
    issues.push({
      kind: "place",
      message: cited.some((s) => s.isFact && s.entryId === null)
        ? "This uses an answer you did not link to a job. Confirm it happened here."
        : "This uses a fact from a different part of your resume. Confirm it happened here.",
    });
  }

  let numberText = c.text;
  if (!underEntry) {
    // "8 years of experience" is a sum of the dates, so it can be checked without a source.
    numberText = numberText.replace(/\b(\d{1,2})\+?\s+years?'?\s+(?:of\s+)?(?:(?:professional|work|industry|overall|total)\s+)?experience\b/gi, (m, n) => (Number(n) <= ctx.years + 0.05 ? " " : m));
  }
  const known = numbersIn(underEntry ? allowed : citedText);
  const badNumbers = [...numbersIn(numberText)].filter(([k]) => !known.has(k)).map(([, written]) => written);
  if (badNumbers.length) issues.push({ kind: "number", message: `Not in the facts behind this line: ${quote(badNumbers)}.` });

  if (c.section === "skills") {
    if (!supported(c.text, allowed)) issues.push({ kind: "term", message: `Not found in your resume or answers: ${quote([c.text])}.` });
    return issues;
  }
  if (c.section === "headline") {
    const bad = [...new Set(clean(c.text).split(/[^\p{L}\p{N}+#.]+/u).filter((w) => w.length > 2 && !/^(and|the|for|with)$/i.test(w) && !/^\d+$/.test(w)))].filter((w) => !supported(w, allowed));
    if (bad.length) issues.push({ kind: "title", message: `Your headline uses words that are not in your resume: ${quote(bad)}.` });
  } else {
    const bad = unknownTerms(c.text, allowed, ctx.job);
    if (bad.length) issues.push({ kind: "term", message: `Not in the facts behind this line: ${quote(bad)}.` });
  }
  const claims = CLAIMS.flatMap((re) => { const m = c.text!.match(re); return m && !re.test(allowed) ? [m[0]] : []; });
  if (claims.length) issues.push({ kind: "claim", message: `May overstate your role: ${quote(claims)}.` });
  return issues;
}

/** The version without its flagged lines. Used for the score, so an unconfirmed claim never raises it. */
export function withoutFlagged(v: Version, issues: Record<string, Issue[]>): Version {
  return { ...v, changes: v.changes.map((c) => (issues[c.id] ? { ...c, state: "rejected" as const } : c)) };
}

export function checkVersion(v: Version, job: Job): Record<string, Issue[]> {
  const ctx = checkContext(v, job);
  return Object.fromEntries(v.changes.map((c) => [c.id, checkChange(c, ctx)] as const).filter(([, i]) => i.length));
}
