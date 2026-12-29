import type { TailorOutput } from "@/lib/core/changes";
import type { Fact, Job, Requirement, Resume } from "@/lib/core/types";

export const resume = (): Resume => ({
  contact: { name: "Jordan Avery", email: "jordan@example.com", phone: "555 010 0142", location: "Columbus, OH", links: ["github.com/example-jordan"] },
  headline: "Software Engineer",
  summary: "Software engineer who builds web applications for logistics teams.",
  skills: ["JavaScript", "TypeScript", "React", "Docker", "PostgreSQL"].map((text, i) => ({ id: `skill-${i + 1}`, text })),
  experience: [
    {
      id: "exp-1", company: "Northwind Freight", title: "Software Engineer", location: "Columbus, OH", start: "Mar 2021", end: "Present",
      bullets: [
        { id: "exp-1-b1", text: "Built a tracking dashboard in React and TypeScript used by 140 dispatchers" },
        { id: "exp-1-b2", text: "Reduced load time by 40% by caching queries in Redis" },
      ],
    },
    {
      id: "exp-2", company: "Maple & Pine", title: "Junior Web Developer", location: "Dayton, OH", start: "June 2018", end: "February 2021",
      bullets: [{ id: "exp-2-b1", text: "Maintained product pages in JavaScript and PHP" }, { id: "exp-2-b2", text: "Designed banner images in Photoshop" }],
    },
  ],
  projects: [{ id: "proj-1", name: "Trail Notes", description: "A small app for logging hikes.", link: "", bullets: [{ id: "proj-1-b1", text: "Deployed the app with Docker" }] }],
  education: [{ id: "edu-1", school: "Example State University", degree: "B.S. in Computer Science", start: "2014", end: "2018", details: "" }],
  certifications: [{ id: "cert-1", name: "Certified ScrumMaster", issuer: "Scrum Alliance", date: "2022" }],
});

let n = 0;
export const req = (kind: Requirement["kind"], term: string, extra: Partial<Requirement> = {}): Requirement => ({
  id: `req-${++n}`, kind, wording: term, term, variants: [], keywords: [], degreeLevel: "none", sentence: term, ...extra,
});

export const job = (requirements: Requirement[] = [], extra: Partial<Job> = {}): Job => ({
  title: "Software Engineer", titleVariants: [], company: "Brightwater Health", yearsRequired: null, yearsSentence: "", requirements, text: "", asOf: "2026-01-15", ...extra,
});

export const fact = (requirement: string, text: string, entryId: string | null): Fact => ({ id: "fact-1", requirement, text, entryId, createdAt: "2026-01-01T00:00:00Z" });

const same = (id: string, text: string) => ({ text, replaces: [id], sources: [id], reason: "Still relevant." });

/** A tailoring reply that keeps every line, for tests to alter. */
export const keepAll = (r = resume()): TailorOutput => ({
  headline: same("headline", r.headline),
  summary: same("summary", r.summary),
  skills: r.skills.map((s) => same(s.id, s.text)),
  experience: r.experience.map((e) => ({ entryId: e.id, bullets: e.bullets.map((b) => same(b.id, b.text)) })),
  projects: r.projects.map((p) => ({ entryId: p.id, bullets: p.bullets.map((b) => same(b.id, b.text)) })),
  removed: [],
  questions: [],
});
