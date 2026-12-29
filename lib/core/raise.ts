import { buildResume } from "./changes";
import { checkVersion, sourceMap, withoutFlagged, type Issue } from "./factcheck";
import { findForm, formsOf } from "./match";
import { phrasesOf, scoreResume, type Score } from "./score";
import type { Job, Requirement, Resume, Version } from "./types";

/** The score the "Raise" button aims for, and how many passes it may take. It never promises to get there. */
export const TARGET = 85;
export const MAX_ROUNDS = 3;

export type VersionScore = { score: Score; issues: Record<string, Issue[]>; flagged: number };

/** The score of a version, without the lines that still need the person's confirmation. */
export function scoreVersion(v: Version, job: Job): VersionScore {
  const issues = checkVersion(v, job);
  return { score: scoreResume(buildResume(withoutFlagged(v, issues)), job), issues, flagged: Object.keys(issues).length };
}

/** The resume has a job or project the version was made without, so more passes over that version could never use it. */
export function isOutdated(v: Pick<Version, "base">, master: Resume): boolean {
  const known = new Set([...v.base.experience, ...v.base.projects].map((e) => e.id));
  return [...master.experience, ...master.projects].some((e) => !known.has(e.id));
}

export type Gap = {
  requirement: Requirement;
  now: string;
  worth: number;
  /** "ready": a fact tied to a job or project mentions it, so a bullet can. "place": it is on the resume or in an answer, but not tied to one. "none": no fact mentions it. */
  state: "ready" | "place" | "none";
  /** Each phrase a bullet does not show yet, and the facts that mention it. `entryId` is the job or project the fact belongs to. */
  phrases: { phrase: string; foundIn: { id: string; entryId: string | null }[] }[];
};

/** Skills and duties the resume does not fully show, the most valuable first. */
export function findGaps(v: Pick<Version, "base" | "facts">, current: Resume, score: Score): Gap[] {
  const sources = [...sourceMap(v.base, v.facts)].filter(([, s]) => s.entryId !== null || s.isFact);
  const bullets = [...current.experience, ...current.projects].flatMap((e) => ["description" in e ? e.description : "", ...e.bullets.map((b) => b.text)]).join(" | ");
  return score.requirements
    .filter((r) => r.credit < 1 && !["education", "certification"].includes(r.requirement.kind))
    .map((r): Gap => {
      const skill = r.requirement.kind !== "responsibility";
      const phrases = phrasesOf(r.requirement).flatMap((phrase) => {
        const forms = formsOf(phrase, skill ? r.requirement.variants : []);
        if (findForm(bullets, forms)) return [];
        return [{ phrase, foundIn: sources.filter(([, s]) => findForm(s.text, forms)).map(([id, s]) => ({ id, entryId: s.entryId })) }];
      });
      const found = phrases.flatMap((p) => p.foundIn);
      const state = found.some((f) => f.entryId !== null) ? "ready" : found.length || (skill && r.credit > 0) ? "place" : "none";
      return { requirement: r.requirement, now: r.evidence, worth: r.worth, state, phrases };
    })
    .sort((a, b) => b.worth - a.worth);
}
