import { parseDate, totalYears } from "./dates";
import { clean, findForm, formsOf, hasTerm } from "./match";
import type { Job, Requirement, Resume } from "./types";

export type Status = "matched" | "weak" | "missing";

export type RequirementResult = {
  requirement: Requirement;
  status: Status;
  /** 0 to 1 */
  credit: number;
  /** What was found and where, in plain words. */
  evidence: string;
  /** Points the total would gain if this were fully shown. */
  worth: number;
};
type Found = Omit<RequirementResult, "worth">;

export type CategoryKey = "required" | "preferred" | "experience" | "title" | "education" | "structure";

export type CategoryScore = {
  key: CategoryKey;
  label: string;
  points: number;
  max: number;
  /** false when the job description says nothing about it. */
  active: boolean;
  tips: string[];
};

export type Score = {
  total: number;
  categories: CategoryScore[];
  requirements: RequirementResult[];
  years: { required: number | null; found: number };
};

const WEIGHTS: Record<CategoryKey, number> = {
  required: 50,
  preferred: 15,
  experience: 15,
  title: 10,
  education: 5,
  structure: 5,
};

const LABELS: Record<CategoryKey, string> = {
  required: "Required skills",
  preferred: "Preferred skills",
  experience: "Experience and responsibilities",
  title: "Job title alignment",
  education: "Education and certifications",
  structure: "ATS-readable structure",
};

const LEVELS = ["none", "associate", "bachelor", "master", "doctorate"] as const;
const LEVEL_PATTERNS: [number, RegExp][] = [
  [4, /\b(ph\.?\s?d|doctor(ate)?|d\.?phil|m\.?d\b|j\.?d\b)/i],
  [3, /\b(master'?s?|m\.?sc?\b|m\.?a\b|m\.?eng|mba|m\.?b\.?a)/i],
  [2, /\b(bachelor'?s?|b\.?sc?\b|b\.?a\b|b\.?eng|b\.?tech|bba|b\.?com)/i],
  [1, /\b(associate'?s?|a\.?a\.?s?\b|diploma)/i],
];

const avg = (n: number[]) => n.reduce((a, b) => a + b, 0) / n.length;
const round1 = (n: number) => Math.round(n * 10) / 10;

/** Lines that show a skill in use, each labelled with where it is. */
function proofLines(r: Resume): { text: string; where: string }[] {
  return [
    ...r.experience.flatMap((e) => e.bullets.map((b) => ({ text: b.text, where: e.company || e.title }))),
    ...r.projects.flatMap((p) => [p.description, ...p.bullets.map((b) => b.text)].map((text) => ({ text, where: p.name }))),
  ].filter((l) => l.text.trim());
}

function scoreSkill(req: Requirement, r: Resume, proof: ReturnType<typeof proofLines>): Found {
  const forms = formsOf(req.term, req.variants);
  for (const line of proof) {
    const form = findForm(line.text, forms);
    if (form) return { requirement: req, status: "matched", credit: 1, evidence: `"${form}" is backed by a bullet under ${line.where}` };
  }
  const listed = findForm(r.skills.map((s) => s.text).join(" | "), forms);
  if (listed) return { requirement: req, status: "weak", credit: 0.5, evidence: `"${listed}" is only in your skills list` };
  const mentioned = findForm(`${r.headline} | ${r.summary}`, forms);
  if (mentioned) return { requirement: req, status: "weak", credit: 0.5, evidence: `"${mentioned}" is only in your headline or summary` };
  return { requirement: req, status: "missing", credit: 0, evidence: "Not found" };
}

/** The phrases that would show a requirement: a duty has several, a skill has its name. */
export const phrasesOf = (req: Requirement) => (req.kind === "responsibility" && req.keywords.length ? req.keywords : [req.term]);

function scoreResponsibility(req: Requirement, proof: ReturnType<typeof proofLines>): Found {
  const keys = phrasesOf(req);
  const all = proof.map((p) => p.text).join(" | ");
  const found = keys.filter((k) => findForm(all, formsOf(k)));
  const credit = found.length / keys.length;
  return {
    requirement: req,
    credit,
    status: credit >= 0.5 ? "matched" : credit > 0 ? "weak" : "missing",
    evidence: found.length ? `Bullets mention ${found.map((f) => `"${f}"`).join(", ")}` : `Looked for ${keys.map((k) => `"${k}"`).join(", ")}`,
  };
}

function scoreEducation(req: Requirement, r: Resume): Found {
  if (req.kind === "certification") {
    const text = r.certifications.map((c) => `${c.name} ${c.issuer}`).join(" | ");
    const form = findForm(text, formsOf(req.term, req.variants));
    return form
      ? { requirement: req, status: "matched", credit: 1, evidence: `"${form}" is in your certifications` }
      : { requirement: req, status: "missing", credit: 0, evidence: "Not in your certifications" };
  }
  const need = LEVELS.indexOf(req.degreeLevel);
  const have = Math.max(0, ...r.education.map((e) => LEVEL_PATTERNS.find(([, re]) => re.test(clean(e.degree)))?.[0] ?? 0));
  const text = r.education.map((e) => `${e.degree} ${e.details}`).join(" | ");
  const levelMet = need === 0 ? r.education.length > 0 : have >= need;
  // For a degree, `variants` lists the accepted fields of study.
  const fieldMet = !req.variants.length || req.variants.some((v) => hasTerm(text, v));
  const credit = levelMet ? (fieldMet ? 1 : 0.5) : 0;
  return {
    requirement: req,
    credit,
    status: credit === 1 ? "matched" : credit ? "weak" : "missing",
    evidence: credit === 1 ? "Your education meets this" : credit ? "The degree level matches, but not the field" : "No matching degree found",
  };
}

const STOP = new Set(["a", "an", "and", "of", "the", "for", "in", "to", "with", "or"]);
const words = (s: string) => clean(s).toLowerCase().split(/[^\p{L}\p{N}+#.]+/u).filter((w) => w && !STOP.has(w));

function scoreTitle(job: Job, r: Resume): { credit: number; tips: string[] } {
  const held = [r.headline, ...r.experience.map((e) => e.title)].filter((t) => t.trim());
  const targets = [job.title, ...job.titleVariants].filter((t) => t.trim());
  if (held.some((h) => targets.some((t) => hasTerm(h, t)))) return { credit: 1, tips: [] };
  const want = [...new Set(words(job.title))];
  const best = Math.max(0, ...held.map((h) => { const have = new Set(words(h)); return want.filter((w) => have.has(w)).length / want.length; }));
  return { credit: best, tips: [`Your headline and past titles do not contain "${job.title}". Align the headline if your experience supports it.`] };
}

function scoreStructure(r: Resume): { credit: number; tips: string[] } {
  const bullets = r.experience.flatMap((e) => e.bullets.map((b) => b.text)).filter((b) => b.trim());
  const checks: [boolean, string][] = [
    [!!(r.contact.name.trim() && /\S+@\S+\.\S+/.test(r.contact.email) && r.contact.phone.trim()), "Add your name, email and phone number."],
    [r.skills.some((s) => s.text.trim()), "Add a skills section."],
    [r.experience.length > 0 && r.experience.every((e) => e.company.trim() && e.title.trim() && e.bullets.some((b) => b.text.trim())), "Give every job a title, a company and at least one bullet."],
    [r.experience.length > 0 && r.experience.every((e) => parseDate(e.start) && parseDate(e.end)), "Write every job's dates like \"Jan 2020\" or \"Present\"."],
    [bullets.length > 0 && bullets.every((b) => b.length <= 300), "Keep every bullet under 300 characters."],
  ];
  return { credit: checks.filter(([ok]) => ok).length / checks.length, tips: checks.filter(([ok]) => !ok).map(([, tip]) => tip) };
}

const skillTip = (x: Found) =>
  x.status === "weak"
    ? `${x.requirement.term}: add a bullet that shows where you used it.`
    : `${x.requirement.term}: not in your resume. Add it only if you have the experience.`;

/** Same resume and job in, same score out. No model is involved. */
export function scoreResume(r: Resume, job: Job): Score {
  const proof = proofLines(r);
  const requirements = job.requirements.map((q) =>
    q.kind === "required" || q.kind === "preferred" ? scoreSkill(q, r, proof)
    : q.kind === "responsibility" ? scoreResponsibility(q, proof)
    : scoreEducation(q, r));
  const of = (...kinds: Requirement["kind"][]) => requirements.filter((x) => kinds.includes(x.requirement.kind));

  const found = totalYears(r.experience, job.asOf);
  const resp = of("responsibility");
  const experience: { credit: number; weight: number }[] = [];
  const experienceTips: string[] = [];
  // Responsibilities carry two thirds of the category and years the rest, when both are given.
  if (resp.length) {
    experience.push({ credit: avg(resp.map((x) => x.credit)), weight: 2 });
    experienceTips.push(...resp.filter((x) => x.credit < 1).map((x) => `${x.credit ? "Only partly shown" : "Not shown"} in your bullets. Add it if you have done it: ${x.requirement.wording}`));
  }
  if (job.yearsRequired) {
    experience.push({ credit: Math.min(1, found / job.yearsRequired), weight: 1 });
    if (found < job.yearsRequired) experienceTips.push(`The job asks for ${job.yearsRequired} years. Your dates add up to ${round1(found)}.`);
  }

  const title = scoreTitle(job, r);
  const structure = scoreStructure(r);
  const skills = (kind: "required" | "preferred") => {
    const list = of(kind);
    return { active: list.length > 0, credit: list.length ? avg(list.map((x) => x.credit)) : 0, tips: list.filter((x) => x.status !== "matched").map(skillTip) };
  };
  const edu = of("education", "certification");

  const raw: Record<CategoryKey, { active: boolean; credit: number; tips: string[] }> = {
    required: skills("required"),
    preferred: skills("preferred"),
    experience: {
      active: experience.length > 0,
      credit: experience.length ? experience.reduce((s, e) => s + e.credit * e.weight, 0) / experience.reduce((s, e) => s + e.weight, 0) : 0,
      tips: experienceTips,
    },
    title: { active: !!job.title.trim(), ...title },
    education: { active: edu.length > 0, credit: edu.length ? avg(edu.map((x) => x.credit)) : 0, tips: edu.filter((x) => x.status !== "matched").map((x) => `${x.requirement.wording}: ${x.evidence.toLowerCase()}.`) },
    structure: { active: true, ...structure },
  };

  const keys = Object.keys(WEIGHTS) as CategoryKey[];
  const activeWeight = keys.filter((k) => raw[k].active).reduce((s, k) => s + WEIGHTS[k], 0);
  let total = 0;
  const categories = keys.map((key): CategoryScore => {
    const c = raw[key];
    const max = c.active ? (WEIGHTS[key] * 100) / activeWeight : 0;
    total += c.credit * max;
    return { key, label: LABELS[key], points: round1(c.credit * max), max: round1(max), active: c.active, tips: c.active ? c.tips : [] };
  });
  const full = (key: CategoryKey) => (raw[key].active ? (WEIGHTS[key] * 100) / activeWeight : 0);
  const each: Record<Requirement["kind"], number> = {
    required: full("required") / of("required").length,
    preferred: full("preferred") / of("preferred").length,
    responsibility: (full("experience") * (job.yearsRequired ? 2 / 3 : 1)) / resp.length,
    education: full("education") / edu.length,
    certification: full("education") / edu.length,
  };
  return { total: Math.round(total), categories, requirements: requirements.map((x) => ({ ...x, worth: round1(each[x.requirement.kind] * (1 - x.credit)) })), years: { required: job.yearsRequired, found: round1(found) } };
}
