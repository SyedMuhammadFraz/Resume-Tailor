import { describe, expect, it, vi } from "vitest";
import { formatDate, totalYears } from "@/lib/core/dates";
import { hasTerm } from "@/lib/core/match";
import { scoreResume } from "@/lib/core/score";
import { job, req, resume } from "./fixtures";

const status = (term: string, extra = {}) => scoreResume(resume(), job([req("required", term, extra)])).requirements[0].status;

describe("matching whole terms", () => {
  it.each([
    ["Built in JavaScript", "Java", false],
    ["Built in Java", "JavaScript", false],
    ["Java, Kotlin", "Java", true],
    ["C++ and C#", "C", false],
    ["Wrote C++ tools", "C++", true],
    ["Embedded C, Rust", "C", true],
    ["Node.js services", "js", false],
    ["Services in Node.js.", "Node.js", true],
    ["front end work", "front-end", true],
    ["Wrote REST APIs", "REST API", true],
    ["go-to-market plans", "Go", false],
    ["Ready to go", "Go", false],
    ["Go services", "Go", true],
    ["R&D budget", "R", false],
    ["PostgreSQL", "SQL", false],
    ["ASP.NET sites", ".NET", false],
    ["Built .NET services", ".NET", true],
    ["CI/CD pipelines", "CI/CD", true],
  ])("%s / %s -> %s", (text, term, expected) => expect(hasTerm(text, term)).toBe(expected));
});

describe("skills", () => {
  it("gives full credit for a skill in a bullet, half for one only listed, none for a missing one", () => {
    const s = scoreResume(resume(), job([req("required", "React"), req("required", "PostgreSQL"), req("required", "Kubernetes")]));
    expect(s.requirements.map((r) => [r.status, r.credit])).toEqual([["matched", 1], ["weak", 0.5], ["missing", 0]]);
  });
  it("accepts variants from the job and built-in synonyms", () => {
    expect(status("JS")).toBe("matched");
    expect(status("Postgres")).toBe("weak");
    expect(status("Container tools", { variants: ["Docker"] })).toBe("matched");
  });
  it("does not take JavaScript for Java", () => expect(status("Java")).toBe("missing"));
  it("gives nothing extra for repeating a keyword", () => {
    const j = job([req("required", "React"), req("required", "Kubernetes")]);
    const stuffed = resume();
    stuffed.experience[0].bullets[0].text += " React React React";
    stuffed.skills.push({ id: "x", text: "React" });
    expect(scoreResume(stuffed, j).total).toBe(scoreResume(resume(), j).total);
  });
});

describe("weights", () => {
  const full = () => job([
    req("required", "React"), req("preferred", "TypeScript"), req("responsibility", "Build dashboards", { keywords: ["dashboard"] }),
    req("education", "Bachelor's degree", { degreeLevel: "bachelor", variants: ["Computer Science"] }),
  ], { yearsRequired: 5 });

  it("uses 50/15/15/10/5/5 and reaches 100 when everything matches", () => {
    const s = scoreResume(resume(), full());
    expect(s.categories.map((c) => c.max)).toEqual([50, 15, 15, 10, 5, 5]);
    expect(s.total).toBe(100);
  });
  it("spreads the points of empty categories in proportion", () => {
    const s = scoreResume(resume(), job([req("required", "React")]));
    const max = Object.fromEntries(s.categories.map((c) => [c.key, c.max]));
    // 50, 10 and 5 are left out of 65.
    expect(max).toEqual({ required: 76.9, preferred: 0, experience: 0, title: 15.4, education: 0, structure: 7.7 });
    expect(s.categories.filter((c) => c.active).map((c) => c.key)).toEqual(["required", "title", "structure"]);
    expect(s.total).toBe(100);
  });
  it("handles a job with no requirements and an empty resume", () => {
    expect(scoreResume(resume(), job([])).total).toBe(100);
    const blank = { ...resume(), headline: "", summary: "", skills: [], experience: [], projects: [], education: [], certifications: [] };
    expect(scoreResume(blank, full()).total).toBe(1); // contact details only
  });
  it("is the same every time, whatever today's date is", () => {
    const j = full();
    vi.useFakeTimers({ now: new Date("2026-02-01") });
    const early = scoreResume(resume(), j);
    vi.setSystemTime(new Date("2031-02-01"));
    expect(scoreResume(resume(), j)).toEqual(early);
    vi.useRealTimers();
  });
  it("says how many points each gap is worth, adding up to what is lost", () => {
    const j = job([req("required", "React"), req("required", "Docker"), req("required", "Kubernetes"), req("preferred", "GraphQL"), req("responsibility", "Testing", { keywords: ["tests", "load time"] })], { yearsRequired: 4 });
    const s = scoreResume(resume(), j);
    const lost = s.categories.filter((c) => ["required", "preferred", "experience"].includes(c.key)).reduce((n, c) => n + c.max - c.points, 0);
    expect(s.requirements.map((r) => r.worth > 0)).toEqual([false, false, true, true, true]);
    expect(Math.abs(s.requirements.reduce((n, r) => n + r.worth, 0) - lost)).toBeLessThan(0.3);
  });
  it("explains what would raise a category", () => {
    const s = scoreResume(resume(), job([req("required", "Kubernetes")]));
    expect(s.categories[0].tips[0]).toContain("Kubernetes: not in your resume");
  });
});

it("has a tip for every category that is not full", () => {
  const j = job([req("required", "PostgreSQL"), req("preferred", "AWS"), req("responsibility", "Improve performance", { keywords: ["load time", "uptime"] }), req("education", "Master's", { degreeLevel: "master" })], { title: "Data Lead", yearsRequired: 20 });
  for (const c of scoreResume(resume(), j).categories) expect([c.key, c.tips.length > 0]).toEqual([c.key, c.points < c.max]);
});

describe("other categories", () => {
  const cat = (s: ReturnType<typeof scoreResume>, key: string) => s.categories.find((c) => c.key === key)!;
  it("gives part credit for a partly matching title", () => {
    const c = cat(scoreResume(resume(), job([], { title: "Platform Engineer" })), "title");
    expect(c.points / c.max).toBeCloseTo(0.5, 1);
  });
  it("compares degree level and field", () => {
    const edu = (degreeLevel: "bachelor" | "master", field: string) => scoreResume(resume(), job([req("education", "Degree", { degreeLevel, variants: [field] })])).requirements[0].credit;
    expect(edu("bachelor", "Computer Science")).toBe(1);
    expect(edu("bachelor", "Nursing")).toBe(0.5);
    expect(edu("master", "Computer Science")).toBe(0);
  });
  it("finds certifications", () => expect(scoreResume(resume(), job([req("certification", "Certified ScrumMaster")])).requirements[0].credit).toBe(1));
  it("counts overlapping jobs once and gives credit for part of the years", () => {
    expect(totalYears([{ start: "Jan 2020", end: "Dec 2021" }, { start: "01/2021", end: "2021-12" }], "2026-01-15")).toBe(2);
    expect(totalYears([{ start: "2018", end: "2020" }], "2026-01-15")).toBe(2);
    expect(totalYears([{ start: "Jan 2025", end: "Present" }], "2026-01-15")).toBe(1);
    expect(totalYears([{ start: "soon", end: "later" }], "2026-01-15")).toBe(0);
    const c = cat(scoreResume(resume(), job([], { yearsRequired: 16 })), "experience");
    expect(c.points / c.max).toBeCloseTo(0.47, 1);
  });
  it("writes dates one way", () => expect(["June 2018", "06/2018", "2018-06", "2018", "current", "Summer 2018"].map(formatDate)).toEqual(["Jun 2018", "Jun 2018", "Jun 2018", "2018", "Present", "Summer 2018"]));
});
