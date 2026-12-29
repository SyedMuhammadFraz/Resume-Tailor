import { describe, expect, it } from "vitest";
import { buildChanges, buildResume, keepDecisions, outputProblem, type Line } from "@/lib/core/changes";
import { checkVersion, numbersIn, sourceMap, withoutFlagged } from "@/lib/core/factcheck";
import { findGaps, isOutdated } from "@/lib/core/raise";
import { scoreResume } from "@/lib/core/score";
import type { Fact, Version } from "@/lib/core/types";
import { fact, job, keepAll, req, resume } from "./fixtures";

const theJob = job([req("required", "Kubernetes"), req("required", "REST APIs")], { title: "Full Stack Engineer" });

function version(alter: (o: ReturnType<typeof keepAll>) => void = () => {}, facts: Fact[] = []): Version {
  const base = resume();
  const out = keepAll(base);
  alter(out);
  return { id: "v1", createdAt: "", base, facts, questions: [], changes: buildChanges(out, base, new Set(sourceMap(base, facts).keys())) };
}
const kinds = (v: Version) => Object.values(checkVersion(v, theJob)).flat().map((i) => i.kind);
/** Issues when the first bullet of the current job is rewritten. */
const rewrite = (text: string, extra: Partial<Line> = {}, facts: Fact[] = []) =>
  kinds(version((o) => { o.experience[0].bullets[0] = { text, replaces: ["exp-1-b1"], sources: ["exp-1-b1"], reason: "", ...extra }; }, facts));

describe("fact check", () => {
  it("passes an unchanged resume and an honest rewrite", () => {
    expect(kinds(version())).toEqual([]);
    expect(rewrite("Built a React and TypeScript dashboard that 140 dispatchers use to track shipments")).toEqual([]);
    expect(rewrite("Built a tracking dashboard in React and TypeScript for Northwind Freight")).toEqual([]);
    expect(rewrite("Built a tracking dashboard in React and TS")).toEqual([]);
  });
  it("flags numbers that are not in the source", () => {
    expect(rewrite("Built a tracking dashboard used by 500 dispatchers")).toEqual(["number"]);
    expect(rewrite("Built a tracking dashboard, 140% faster")).toEqual(["number"]); // 140 people is not 140%
    expect(rewrite("Built a tracking dashboard with a team of five")).toEqual(["number"]);
    expect(rewrite("Built a tracking dashboard that doubled throughput")).toEqual(["number"]);
  });
  it("flags tools, in any case and position", () => {
    expect(rewrite("Built a tracking dashboard on Kubernetes")).toEqual(["term"]);
    expect(rewrite("Kubernetes dashboard built in React")).toEqual(["term"]);
    expect(rewrite("Built a tracking dashboard with kubernetes")).toEqual(["term"]);
    expect(rewrite("Built a tracking dashboard on K8s")).toEqual(["term"]);
    expect(rewrite("Built a tracking dashboard in React and Java")).toEqual(["term"]);
  });
  it("flags employers, dates and certifications", () => {
    expect(rewrite("Built a tracking dashboard for Globex")).toEqual(["term"]);
    expect(rewrite("Built a tracking dashboard in 2019")).toEqual(["number"]);
    expect(rewrite("Built a tracking dashboard as a CISSP holder")).toEqual(["term"]);
  });
  it("flags a raised role", () => {
    expect(rewrite("Led work on a tracking dashboard in React")).toEqual(["claim"]);
  });
  it("flags a fact moved from another job", () => {
    expect(rewrite("Maintained product pages in PHP", { sources: ["exp-2-b1"] })).toContain("place");
  });
  it("accepts a confirmed answer for its own job, and questions one with no job", () => {
    const line = { text: "Ran services on Kubernetes", replaces: [], sources: ["fact-1"] };
    expect(rewrite(line.text, line, [fact("Kubernetes", "Yes, for our tracking services. I ran them.", "exp-1")])).toEqual([]);
    expect(rewrite(line.text, line, [fact("Kubernetes", "Yes. I ran services at home.", null)])).toEqual(["place"]);
  });
  it("does not take an answer that says no as evidence", () => {
    const line = (text: string) => ({ text, replaces: [], sources: ["fact-1"] });
    const check = (text: string, answer: string) => rewrite(text, line(text), [fact("Celery", answer, "exp-1")]);
    expect(check("Ran background jobs with Celery", "Yes, for our background jobs. I ran them.")).toEqual([]);
    expect(check("Ran background jobs with Celery", "I ran background jobs with Redis queues. I haven't used it.")).toEqual(["term"]);
    expect(check("Ran background jobs with Celery", "I haven’t used Celery but I ran background jobs with Redis.")).toEqual(["term"]);
    expect(check("Ran background jobs with Redis", "I haven't used Celery, but I ran background jobs with Redis.")).toEqual([]);
    expect(check("Ran background jobs with Celery", "Not only used it, I ran our background jobs on it.")).toEqual([]);
    expect(check("Ran background jobs", "No, never.")).toEqual(["source"]);
    // Citing one beside a real fact is harmless.
    expect(rewrite("Built a tracking dashboard in React", { sources: ["exp-1-b1", "fact-1"] }, [fact("Celery", "No, never.", "exp-1")])).toEqual([]);
  });
  it("blocks an invented skill, even in lower case", () => {
    expect(kinds(version((o) => { o.skills.push({ text: "Kubernetes", replaces: [], sources: ["exp-1-b1"], reason: "" }); }))).toEqual(["term"]);
    expect(kinds(version((o) => { o.skills.push({ text: "stakeholder management", replaces: [], sources: ["exp-1-b1"], reason: "" }); }))).toEqual(["term"]);
    expect(kinds(version((o) => { o.skills.push({ text: "Redis", replaces: [], sources: ["exp-1-b2"], reason: "" }); }))).toEqual([]);
  });
  it("checks the headline and total years", () => {
    const head = (text: string) => kinds(version((o) => { o.headline.text = text; }));
    expect(head("Software Engineer, React and TypeScript")).toEqual([]);
    expect(head("Senior Software Engineer")).toEqual(["title"]);
    const sum = (text: string) => kinds(version((o) => { o.summary.text = text; }));
    expect(sum("Software engineer with 7 years of experience in web applications.")).toEqual([]);
    expect(sum("Software engineer with 12 years of experience in web applications.")).toEqual(["number"]);
  });
  it("turns off a line with no valid source and keeps the original", () => {
    for (const sources of [[], ["made-up"]]) {
      const v = version((o) => { o.experience[0].bullets[0] = { text: "Won an award", replaces: ["exp-1-b1"], sources, reason: "" }; });
      expect(buildResume(v).experience[0].bullets[0].text).toContain("140 dispatchers");
      const c = v.changes.find((x) => x.text === "Won an award")!;
      expect(c.state).toBe("rejected");
      c.state = "accepted";
      expect(kinds(v)).toContain("source");
    }
  });
  it("accepts a confirmation only for the exact text confirmed", () => {
    const v = version((o) => { o.experience[0].bullets[0].text = "Built a dashboard used by 500 dispatchers"; });
    const c = v.changes.find((x) => x.text?.includes("500"))!;
    c.confirmedText = c.text;
    expect(kinds(v)).toEqual([]);
    c.text = "Built a dashboard used by 900 dispatchers";
    expect(kinds(v)).toEqual(["number"]);
  });
  it("does not let an unconfirmed skill raise the score", () => {
    const v = version((o) => { o.skills.push({ text: "Kubernetes", replaces: [], sources: ["skill-4"], reason: "" }); });
    const total = () => scoreResume(buildResume(withoutFlagged(v, checkVersion(v, theJob))), theJob).total;
    expect(total()).toBe(scoreResume(v.base, theJob).total);
    const c = v.changes.find((x) => x.text === "Kubernetes")!;
    c.confirmedText = c.text;
    expect(total()).toBeGreaterThan(scoreResume(v.base, theJob).total);
  });
  it("reads numbers in different forms", () => {
    const keys = (s: string) => [...numbersIn(s).keys()];
    expect(keys("10k users")).toEqual(keys("10,000 users"));
    expect(keys("$2M saved")).toEqual(keys("$2 million saved"));
    expect(keys("40 percent")).toEqual(keys("40%"));
    expect(keys("3x faster")).toEqual(keys("tripled"));
    expect(keys("6 seconds, 99.9%")).toEqual(["6", "99.9%"]);
    expect(keys("AWS S3 and OAuth2")).toEqual([]);
  });
});

describe("carrying decisions into a raised version", () => {
  it("keeps what the person turned down off, and what they confirmed confirmed", () => {
    const first = version((o) => {
      o.experience[0].bullets[0].text = "Built a dashboard used by 500 dispatchers";
      o.skills.push({ text: "Redis", replaces: [], sources: ["exp-1-b2"], reason: "" });
      o.experience[0].bullets.pop(); // left out
    });
    const at = (v: Version, f: (c: Version["changes"][number]) => boolean) => v.changes.find(f)!;
    const [number, redis, removed] = [at(first, (c) => !!c.text?.includes("500")), at(first, (c) => c.text === "Redis"), at(first, (c) => c.replaces[0] === "exp-1-b2")];
    Object.assign(number, { state: "accepted", confirmedText: number.text });
    redis.state = "rejected";
    removed.state = "rejected";
    const again = version((o) => {
      o.experience[0].bullets[0].text = "Built a dashboard used by 500 dispatchers";
      o.skills.unshift({ text: "Redis", replaces: [], sources: ["exp-1-b2"], reason: "" });
      o.experience[0].bullets.pop();
    });
    const next = { ...again, changes: keepDecisions(again.changes, first.changes) };
    expect(kinds(next)).toEqual([]);
    const r = buildResume(next);
    expect(r.skills.map((s) => s.text)).not.toContain("Redis");
    expect(r.experience[0].bullets.map((b) => b.text)).toEqual(["Built a dashboard used by 500 dispatchers", "Reduced load time by 40% by caching queries in Redis"]);
  });
  it("starts over only when the resume has a job or project the version lacks", () => {
    const master = resume();
    expect(isOutdated(version(), master)).toBe(false);
    expect(isOutdated(version(), { ...master, projects: [] })).toBe(false);
    master.projects.push({ ...master.projects[0], id: "proj-2" });
    expect(isOutdated(version(), master)).toBe(true);
  });
  it("lists gaps by value, with the facts that mention each", () => {
    const j = job([req("required", "Redis"), req("preferred", "Docker"), req("required", "PostgreSQL"), req("required", "GraphQL"), req("required", "Kubernetes"), req("responsibility", "Speed", { keywords: ["load time", "caching", "on-call"] })]);
    const v = version((o) => { o.experience[0].bullets.pop(); }, [fact("On-call", "Yes, I was on-call for the tracking services.", "exp-1"), { ...fact("GraphQL", "Yes, at home.", null), id: "fact-2" }]);
    const now = buildResume(v);
    const gaps = findGaps(v, now, scoreResume(now, j));
    const states = Object.fromEntries(gaps.map((g) => [g.requirement.term, g.state]));
    // PostgreSQL is only in the skills list, and the GraphQL answer has no job.
    expect(states).toEqual({ Redis: "ready", GraphQL: "place", Kubernetes: "none", PostgreSQL: "place", Speed: "ready" });
    expect(gaps.map((g) => g.worth)).toEqual(gaps.map((g) => g.worth).toSorted((a, b) => b - a));
    const gap = (term: string) => gaps.find((g) => g.requirement.term === term)!;
    expect(gap("Redis").phrases).toEqual([{ phrase: "Redis", foundIn: [{ id: "exp-1-b2", entryId: "exp-1" }] }]);
    expect(gap("Speed").phrases.map((p) => p.foundIn.map((f) => f.id))).toEqual([["exp-1-b2"], ["exp-1-b2"], ["fact-1"]]);
  });
});

describe("applying changes", () => {
  it("never lets the model touch employers, titles, dates, education or certifications", () => {
    const { base, ...v } = version((o) => { o.experience = []; o.projects = []; });
    const r = buildResume({ base, ...v });
    expect(r.experience).toEqual(base.experience);
    expect(r.education).toEqual(base.education);
    expect(r.certifications).toEqual(base.certifications);
    expect(r.projects).toEqual([]);
  });
  it("restores the original on reject, once", () => {
    const v = version((o) => {
      o.experience[0].bullets = [{ text: "Built a dashboard and cut load time by 40%", replaces: ["exp-1-b1", "exp-1-b2"], sources: ["exp-1-b1", "exp-1-b2"], reason: "" }];
      o.experience[1].bullets.pop();
      o.projects = [];
    });
    expect(buildResume(v).experience.map((e) => e.bullets.length)).toEqual([1, 1]);
    v.changes.forEach((c) => (c.state = "rejected"));
    const r = buildResume(v);
    const text = (e: { bullets: { text: string }[] }) => e.bullets.map((b) => b.text);
    expect(r.experience.map(text)).toEqual(v.base.experience.map(text));
    expect(r.projects).toEqual(v.base.projects);
    expect(r.skills.map((s) => s.text)).toEqual(v.base.skills.map((s) => s.text));
  });
  it("rejects output about jobs that do not exist", () => {
    const o = keepAll();
    o.experience[0].entryId = "exp-9";
    expect(outputProblem(o, resume())).toContain("exp-9");
  });
});
