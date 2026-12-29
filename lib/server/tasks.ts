import { buildChanges, buildResume, keepDecisions, outputProblem } from "@/lib/core/changes";
import { totalYears } from "@/lib/core/dates";
import { sourceMap, withoutFlagged } from "@/lib/core/factcheck";
import { clean } from "@/lib/core/match";
import { findGaps, scoreVersion, type VersionScore } from "@/lib/core/raise";
import type { Fact, Item, Job, Requirement, Resume, Version } from "@/lib/core/types";
import { callClaude } from "./claude";
import { UserError } from "./errors";
import { PARSE_JOB, PARSE_RESUME, RAISE, TAILOR } from "./prompts";
import { ParsedJobSchema, ParsedResumeSchema, TailorSchema, type ParsedJob, type ParsedResume } from "./schemas";
import { newId } from "./store";

const squash = (s: string) => clean(s).toLowerCase().replace(/[^\p{L}\p{N}+#%$]/gu, "");
/** Stops pasted text from closing its own wrapper tag. */
export const wrap = (tag: string, s: string) => `<${tag}>\n${s.replaceAll(`</${tag}`, `< /${tag}`)}\n</${tag}>`;

// ---------- Resume ----------

/**
 * Adds IDs. A job or project already in the saved resume keeps its ID, so answers linked to it stay linked,
 * and a new one never takes over an old ID.
 */
export function withIds(p: ParsedResume, saved: Resume | null = null): Resume {
  const items = (prefix: string, list: string[]) => list.map((t) => t.trim()).filter(Boolean).map((text, i) => ({ id: `${prefix}${i + 1}`, text }));
  const taken = new Set<string>();
  const entryId = (prefix: string, match: { id: string } | undefined) => {
    const id = match && !taken.has(match.id) ? match.id : `${prefix}-${newId().slice(0, 8)}`;
    taken.add(id);
    return id;
  };
  return {
    contact: { ...p.contact, links: p.contact.links.filter((l) => l.trim()) },
    headline: p.headline.trim(),
    summary: p.summary.trim(),
    skills: items("skill-", p.skills),
    experience: p.experience.map(({ bullets, ...e }) => {
      const id = entryId("exp", saved?.experience.find((x) => squash(x.company + x.title) === squash(e.company + e.title)));
      return { id, ...e, bullets: items(`${id}-b`, bullets) };
    }),
    projects: p.projects.map(({ bullets, ...e }) => {
      const id = entryId("proj", saved?.projects.find((x) => squash(x.name) === squash(e.name)));
      return { id, ...e, bullets: items(`${id}-b`, bullets) };
    }),
    education: p.education.map((e, i) => ({ id: `edu-${i + 1}`, ...e })),
    certifications: p.certifications.map((c, i) => ({ id: `cert-${i + 1}`, ...c })),
  };
}

/** Parsed values that do not appear word for word in the original text, so the person can check them. */
export function parseWarnings(r: Resume, raw: string): string[] {
  const all = squash(raw);
  const values = [
    ...Object.values(r.contact).flat(), r.headline, r.summary,
    ...r.skills.map((s) => s.text),
    ...r.experience.flatMap((e) => [e.company, e.title, e.location, e.start, e.end, ...e.bullets.map((b) => b.text)]),
    ...r.projects.flatMap((p) => [p.name, p.description, p.link, ...p.bullets.map((b) => b.text)]),
    ...r.education.flatMap((e) => [e.school, e.degree, e.start, e.end, e.details]),
    ...r.certifications.flatMap((c) => [c.name, c.issuer, c.date]),
  ];
  return [...new Set(values.filter((v) => squash(v) && !/^present$/i.test(v.trim()) && !all.includes(squash(v))))];
}

export async function parseResume(raw: string, saved: Resume | null) {
  if (raw.trim().length < 50) throw new UserError("That is too short to be a resume. Paste the full text.");
  if (raw.length > 60000) throw new UserError("That text is too long for a resume. Paste only the resume itself.");
  const parsed = await callClaude({ system: PARSE_RESUME, user: wrap("resume_text", raw), schema: ParsedResumeSchema, effort: "low" });
  const resume = withIds(parsed, saved);
  return { resume, warnings: parseWarnings(resume, raw) };
}

// ---------- Job ----------

export function toJob(p: ParsedJob, text: string, asOf: string): { job: Job; warnings: string[] } {
  const all = squash(text);
  const warnings: string[] = [];
  const requirements: Requirement[] = [];
  const add = (kind: Requirement["kind"], x: { wording: string; sentence: string; term?: string; variants?: string[]; keywords?: string[]; degreeLevel?: Requirement["degreeLevel"] }) => {
    // Anything the job description does not actually say is dropped, not scored.
    if (!squash(x.wording) || !all.includes(squash(x.wording))) {
      if (x.wording.trim()) warnings.push(`Left out "${x.wording}" because those words are not in the job description.`);
      return;
    }
    requirements.push({
      id: `req-${requirements.length + 1}`, kind, wording: x.wording, sentence: all.includes(squash(x.sentence)) ? x.sentence : "",
      term: x.term?.trim() || x.wording, variants: x.variants ?? [], keywords: x.keywords ?? [], degreeLevel: x.degreeLevel ?? "none",
    });
  };
  p.requiredSkills.forEach((s) => add("required", s));
  p.preferredSkills.forEach((s) => add("preferred", s));
  p.responsibilities.forEach((r) => add("responsibility", r));
  p.education.forEach((e) => add("education", { ...e, variants: e.fields }));
  p.certifications.forEach((c) => add("certification", c));

  // The same skill counts once, and one skill's name is never a variant of another.
  const isSkill = (r: Requirement) => r.kind === "required" || r.kind === "preferred";
  const seen = new Set<string>();
  const unique = requirements.filter((r) => !isSkill(r) || (!seen.has(squash(r.term)) && !!seen.add(squash(r.term))));
  for (const r of unique.filter(isSkill)) r.variants = r.variants.filter((v) => squash(v) && !seen.has(squash(v)));

  const yearsRequired = p.yearsRequired && new RegExp(`(^|\\D)${p.yearsRequired}(\\D|$)`).test(text) ? p.yearsRequired : null;
  return {
    job: { title: p.title.trim() || "Untitled job", titleVariants: p.titleVariants, company: p.company, yearsRequired, yearsSentence: yearsRequired ? p.yearsSentence : "", requirements: unique, text, asOf },
    warnings,
  };
}

export async function parseJob(text: string, effort: "low" | "medium" = "medium") {
  if (text.trim().length < 100) throw new UserError("That is too short to be a job description. Paste the full text.");
  if (text.length > 60000) throw new UserError("That text is too long. Paste only the job description.");
  const parsed = await callClaude({
    system: PARSE_JOB, user: wrap("job_description", text), schema: ParsedJobSchema, effort,
    check: (d) => (d.requiredSkills.length + d.preferredSkills.length + d.responsibilities.length ? null : "no requirements were found in the text"),
  });
  return toJob(parsed, text, new Date().toISOString().slice(0, 10));
}

// ---------- Tailoring ----------

export function tailorInput(base: Resume, facts: Fact[], job: Job): string {
  const years = totalYears(base.experience, job.asOf);
  const { contact: _private, ...resume } = base; // contact details are not needed for the rewrite
  return [
    wrap("resume", JSON.stringify({ ...resume, headline: { id: "headline", text: base.headline }, summary: { id: "summary", text: base.summary } }, null, 1)),
    wrap("confirmed_answers", JSON.stringify(facts.map(({ id, requirement, text, entryId }) => ({ id, askedAbout: requirement, answer: text, entryId })), null, 1)),
    wrap("job", JSON.stringify({
      title: job.title, company: job.company, yearsRequired: job.yearsRequired,
      requirements: job.requirements.map(({ kind, wording, term, sentence }) => ({ kind, wording, term, sentence })),
    }, null, 1)),
    `yearsOfExperience: ${Math.floor(years)}\npageTarget: ${years < 10 ? "one page" : "two pages at most"}`,
  ].join("\n\n");
}

export async function tailor(base: Resume, facts: Fact[], job: Job): Promise<Version> {
  const out = await callClaude({
    system: TAILOR, user: tailorInput(base, facts, job), schema: TailorSchema, effort: "medium",
    check: (d) => outputProblem(d, base),
  });
  const sources = new Set(sourceMap(base, facts).keys());
  return { id: newId(), createdAt: new Date().toISOString(), base, facts, changes: buildChanges(out, base, sources), questions: out.questions.slice(0, 5) };
}

// ---------- Raising the score ----------

export function raiseInput(v: Version, job: Job, { score, issues }: VersionScore): string {
  const accepted = withoutFlagged(v, issues);
  const current = buildResume(accepted);
  const byId = new Map(accepted.changes.map((c) => [c.id, c]));
  // A line the person restored has no change behind it, so it stands for itself.
  const line = ({ id, text }: Item) => ({ text, replaces: byId.get(id)?.replaces ?? [id], sources: byId.get(id)?.sources ?? [id] });
  const single = (section: "headline" | "summary") => {
    const c = accepted.changes.find((x) => x.section === section && x.state !== "rejected");
    return { text: current[section], replaces: [section], sources: c?.sources ?? [section] };
  };
  const entries = (list: { id: string; bullets: Item[] }[]) => list.map((e) => ({ entryId: e.id, bullets: e.bullets.map(line) }));
  const json = (tag: string, value: unknown) => wrap(tag, JSON.stringify(value, null, 1));
  return [
    tailorInput(v.base, v.facts, job),
    json("draft", { headline: single("headline"), summary: single("summary"), skills: current.skills.map(line), experience: entries(current.experience), projects: entries(current.projects) }),
    json("not_shown_yet", findGaps(v, current, score).map((g) => ({ asked: g.requirement.wording, kind: g.requirement.kind, points: g.worth, now: g.now, phrases: g.phrases }))),
    json("other_tips", score.categories.filter((c) => c.key === "title" || c.key === "structure").flatMap((c) => c.tips)),
    json("flagged", v.changes.filter((c) => issues[c.id]).map((c) => ({ entryId: c.entryId, text: c.text, sources: c.sources, problems: issues[c.id].map((i) => i.message) }))),
    json("rejected", v.changes.filter((c) => c.state === "rejected" && c.text).map((c) => ({ entryId: c.entryId, text: c.text }))),
  ].join("\n\n");
}

/** One more pass over a tailored version with today's answers. Returns null if it did not come out better. */
export async function raise(earlier: Version, facts: Fact[], job: Job): Promise<Version | null> {
  const v = { ...earlier, facts };
  const before = scoreVersion(v, job);
  const out = await callClaude({
    system: RAISE, user: raiseInput(v, job, before), schema: TailorSchema, effort: "medium",
    check: (d) => outputProblem(d, v.base),
  });
  const sources = new Set(sourceMap(v.base, facts).keys());
  const next: Version = { id: newId(), createdAt: new Date().toISOString(), base: v.base, facts, changes: keepDecisions(buildChanges(out, v.base, sources), v.changes), questions: out.questions.slice(0, 5) };
  const after = scoreVersion(next, job);
  const better = after.score.total > before.score.total || (after.score.total === before.score.total && after.flagged < before.flagged);
  return better ? next : null;
}
