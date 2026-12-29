import { describe, expect, it } from "vitest";
import { searchLinks } from "@/lib/core/links";
import { fitsYears, quickMatcher, termsIn, yearsAsked } from "@/lib/core/quick";
import { resume } from "./fixtures";

describe("reading a post without Claude", () => {
  it("finds the years a post asks for", () => {
    const cases: [string, [number, number | null] | null][] = [
      ["3+ years of experience with Python", [3, null]],
      ["1 – 3 years of professional experience", [1, 3]],
      ["Minimum of two (2) years' hands-on experience", [2, null]],
      ["Experience: 2 to 4 years", [2, 4]],
      ["Experience Required: 1-2 Years", [1, 2]],
      ["2-3+ yrs experience in React", [2, null]],
      ["At least 5 years building APIs and 2 years working with AWS", [5, null]],
      ["Up to 2 years of experience", [0, 2]],
      ["Fresh graduates are welcome to apply", [0, 1]],
      ["We have 15 years of experience. You like Python.", null],
      ["Our team brings over 10 years of experience in fintech", null],
      ["The company was founded 7 years ago", null],
      ["A 2 year contract in Lahore", null],
      ["Must be 18 years old", null],
      ["Great place to work", null],
    ];
    for (const [text, want] of cases) { const y = yearsAsked(text); expect(y && [y.min, y.max], text).toEqual(want); }
  });
  it("sorts jobs by whether someone with 1 to 3 years could apply", () => {
    const range = { minYears: 1, maxYears: 3 };
    expect([[0, 1], [1, 2], [2, null], [3, 5], [4, null], [0, 0], [5, 8]].map(([min, max]) => fitsYears({ min: min!, max }, range))).toEqual(["fits", "fits", "fits", "fits", "more", "less", "more"]);
    expect(fitsYears(null, range)).toBe("unstated");
  });
  it("counts the tools a post names against the resume and answers", () => {
    const terms = termsIn("We use ReactJS, NodeJS, Postgres, K8s and LangChain. Java is not JavaScript. Excellent people, go far!");
    expect(terms.sort()).toEqual(["Java", "JavaScript", "Kubernetes", "LangChain", "Node.js", "PostgreSQL", "React"]);
    const answer = (text: string) => [{ id: "fact-1", requirement: "LangChain", text, entryId: null, createdAt: "2026-12-30" }];
    expect(quickMatcher(resume(), answer("I built a support bot with LangChain."))(["LangChain", "Kubernetes"])).toMatchObject({ have: ["LangChain"], missing: ["Kubernetes"] });
    expect(quickMatcher(resume(), answer("I have not used LangChain."))(["LangChain"]).have).toEqual([]);
  });
  it("makes search links that carry only roles, places and years", () => {
    const links = searchLinks({ roles: ["AI Engineer", "Python Developer"], cities: ["Lahore"], country: "Pakistan", remote: true, minYears: 1, maxYears: 3, boards: [], askClaude: false });
    expect(links.map((l) => l.name)).toEqual(["LinkedIn, Pakistan", "LinkedIn, remote", "Google Jobs", "Indeed", "Rozee", "Mustakbil"]);
    const q = new URL(links[1].url).searchParams;
    expect([q.get("keywords"), q.get("f_E"), q.get("f_WT")]).toEqual(['"AI Engineer" OR "Python Developer"', "2,3", "2"]);
  });
});
