import type { Change, Item, Resume, Section, Version } from "./types";

/** What the model returns, before it becomes a list of changes. Shape is enforced in lib/server/schemas.ts. */
export type Line = { text: string; replaces: string[]; sources: string[]; reason: string };
export type TailorOutput = {
  headline: Line;
  summary: Line;
  skills: Line[];
  experience: { entryId: string; bullets: Line[] }[];
  projects: { entryId: string; bullets: Line[] }[];
  removed: { id: string; reason: string }[];
  questions: string[];
};

/** Master lines by ID, for showing "before" text and restoring rejected changes. */
export function originalLines(base: Resume): Map<string, string> {
  return new Map([
    ["headline", base.headline],
    ["summary", base.summary],
    ...base.skills.map((s): [string, string] => [s.id, s.text]),
    ...base.experience.flatMap((e) => e.bullets.map((b): [string, string] => [b.id, b.text])),
    ...base.projects.flatMap((p) => [[p.id, p.name] as [string, string], ...p.bullets.map((b): [string, string] => [b.id, b.text])]),
  ]);
}

export function findDuplicateId(r: Resume): string | null {
  const seen = new Set(["headline", "summary"]);
  const ids = [
    ...r.skills, ...r.experience, ...r.projects, ...r.education, ...r.certifications,
    ...r.experience.flatMap((e) => e.bullets), ...r.projects.flatMap((p) => p.bullets),
  ].map((x) => x.id);
  return ids.find((id) => seen.size === seen.add(id).size) ?? null;
}

/** Problems that make the output unusable, so the call is worth repeating. */
export function outputProblem(out: TailorOutput, base: Resume): string | null {
  const exp = new Set(base.experience.map((e) => e.id));
  const proj = new Set(base.projects.map((p) => p.id));
  const seen = new Set<string>();
  for (const [list, known] of [[out.experience, exp], [out.projects, proj]] as const) {
    for (const { entryId } of list) {
      if (!known.has(entryId)) return `unknown entry "${entryId}"`;
      if (seen.has(entryId)) return `entry "${entryId}" appears twice`;
      seen.add(entryId);
    }
  }
  return null;
}

/**
 * Turns model output into reviewable changes. Employers, titles, dates, education and
 * certifications are never read from the output, so the model cannot alter them.
 */
export function buildChanges(out: TailorOutput, base: Resume, knownSources: Set<string>): Change[] {
  const original = originalLines(base);
  const removedWhy = new Map(out.removed.map((r) => [r.id, r.reason]));
  const changes: Change[] = [];
  let n = 0;

  const add = (section: Section, entryId: string | null, line: Line, allowed: Set<string>, used: Set<string>) => {
    const replaces = [...new Set(line.replaces)].filter((r) => allowed.has(r) && !used.has(r));
    replaces.forEach((r) => used.add(r));
    const kept = replaces.length === 1 && original.get(replaces[0]) === line.text;
    // A line with nothing behind it starts switched off, so it cannot slip into the resume.
    const sourced = line.sources.length > 0 && line.sources.every((s) => knownSources.has(s));
    changes.push({
      id: `c${++n}`, section, entryId, replaces, sources: [...new Set(line.sources)],
      proposed: line.text, text: line.text, reason: line.reason,
      state: kept ? "accepted" : sourced ? "pending" : "rejected",
      confirmedText: null,
    });
  };
  const remove = (section: Section, entryId: string | null, ids: string[]) =>
    ids.forEach((id) => changes.push({
      id: `c${++n}`, section, entryId, replaces: [id], sources: [], proposed: null, text: null,
      reason: removedWhy.get(id) || "Left out as less relevant to this job.", state: "pending", confirmedText: null,
    }));
  const lines = (section: Section, entryId: string | null, items: Item[], proposed: Line[]) => {
    const allowed = new Set(items.map((i) => i.id));
    const used = new Set<string>();
    proposed.filter((l) => l.text.trim()).forEach((l) => add(section, entryId, l, allowed, used));
    remove(section, entryId, items.filter((i) => i.text.trim() && !used.has(i.id)).map((i) => i.id));
  };

  if (out.headline.text.trim()) add("headline", null, { ...out.headline, replaces: ["headline"] }, new Set(["headline"]), new Set());
  if (out.summary.text.trim()) add("summary", null, { ...out.summary, replaces: ["summary"] }, new Set(["summary"]), new Set());
  lines("skills", null, base.skills, out.skills);
  // Jobs always stay, in their original order. One the model skipped keeps its original bullets.
  for (const e of base.experience) {
    const got = out.experience.find((x) => x.entryId === e.id);
    if (got) lines("experience", e.id, e.bullets, got.bullets);
  }
  for (const got of out.projects) {
    const p = base.projects.find((x) => x.id === got.entryId)!;
    lines("projects", p.id, p.bullets, got.bullets);
    if (!changes.some((c) => c.entryId === p.id)) changes.push({ id: `c${++n}`, section: "projects", entryId: p.id, replaces: [], sources: [p.id], proposed: "", text: "", reason: "Kept.", state: "accepted", confirmedText: null });
  }
  for (const p of base.projects) if (!out.projects.some((x) => x.entryId === p.id)) remove("projects", p.id, [p.id]);
  return changes;
}

/** Applies what the person already decided about the same lines in an earlier version. */
export function keepDecisions(next: Change[], earlier: Change[]): Change[] {
  const key = (c: Change) => JSON.stringify([c.section, c.entryId, c.text, c.text === null ? c.replaces : null]);
  const before = new Map(earlier.map((c) => [key(c), c]));
  return next.map((c) => {
    const b = before.get(key(c));
    if (!b || b.state === "pending") return b?.confirmedText ? { ...c, confirmedText: b.confirmedText } : c;
    // A line with nothing behind it stays off unless the person confirmed it.
    return { ...c, state: c.state === "rejected" && !b.confirmedText ? c.state : b.state, confirmedText: b.confirmedText };
  });
}

/** The line is word for word what the master resume already says. */
export function isKept(c: Change, original: Map<string, string>): boolean {
  return c.text === "" || (c.text !== null && c.replaces.length === 1 && original.get(c.replaces[0]) === c.text);
}

/** The master resume with the changes that are switched on. */
export function buildResume(v: Pick<Version, "base" | "changes">): Resume {
  const { base, changes } = v;
  const original = originalLines(base);
  const covered = new Set(changes.filter((c) => c.state !== "rejected").flatMap((c) => c.replaces));

  const collect = (list: Change[]): Item[] => {
    const out: Item[] = [];
    const placed = new Set<string>();
    for (const c of list) {
      if (c.state !== "rejected") {
        if (c.text?.trim()) out.push({ id: c.id, text: c.text.trim() });
        continue;
      }
      for (const id of c.replaces) {
        if (covered.has(id) || placed.has(id)) continue;
        placed.add(id);
        out.push({ id, text: original.get(id) ?? "" });
      }
    }
    return out;
  };
  const single = (section: "headline" | "summary") => {
    const c = changes.find((x) => x.section === section);
    return c && c.state !== "rejected" && c.text !== null ? c.text.trim() : base[section];
  };

  const seen = new Set<string>();
  const skillChanges = changes.filter((c) => c.section === "skills");
  const skills = (skillChanges.length ? collect(skillChanges) : base.skills).filter((s) => {
    const k = s.text.trim().toLowerCase();
    return k && !seen.has(k) && !!seen.add(k);
  });

  const projectOrder = [...new Set(changes.filter((c) => c.section === "projects").map((c) => c.entryId!))];
  const projects = (projectOrder.length ? projectOrder : base.projects.map((p) => p.id)).flatMap((id) => {
    const p = base.projects.find((x) => x.id === id);
    if (!p) return [];
    const list = changes.filter((c) => c.section === "projects" && c.entryId === id);
    const whole = list.find((c) => c.replaces[0] === id);
    if (whole) return whole.state === "rejected" ? [p] : [];
    return [{ ...p, bullets: list.length ? collect(list) : p.bullets }];
  });

  return {
    ...base,
    headline: single("headline"),
    summary: single("summary"),
    skills,
    experience: base.experience.map((e) => {
      const list = changes.filter((c) => c.section === "experience" && c.entryId === e.id);
      return { ...e, bullets: list.length ? collect(list) : e.bullets };
    }),
    projects,
  };
}
