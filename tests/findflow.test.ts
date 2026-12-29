import { readFileSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as careers } from "@/app/api/contacts/careers/route";
import { DELETE as removeContact, PATCH as editContact } from "@/app/api/contacts/[id]/route";
import { PATCH as editMessage } from "@/app/api/contacts/[id]/messages/[mid]/route";
import { POST as write } from "@/app/api/contacts/[id]/messages/route";
import { POST as addContacts } from "@/app/api/contacts/route";
import { POST as check } from "@/app/api/find/[id]/check/route";
import { POST as readRoute } from "@/app/api/find/[id]/read/route";
import { PATCH as hide } from "@/app/api/find/[id]/route";
import { POST as tailor } from "@/app/api/find/[id]/tailor/route";
import { GET as opened, POST as find } from "@/app/api/find/route";
import type { ContactRecord } from "@/lib/core/contacts";
import type { FoundJob } from "@/lib/core/find";
import { readBoard } from "@/lib/server/boards";
import { contacts, foundJobs, listApplications, saveMaster } from "@/lib/server/store";
import { readPage, readPost } from "@/lib/server/web";
import { fakeWeb, WEB } from "./fake-web";
import { resume } from "./fixtures";

let dir: string;
let web: Awaited<ReturnType<typeof fakeWeb>>;
beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "resume-tailor-"));
  web = await fakeWeb();
  vi.stubEnv("RESUME_TAILOR_DATA_DIR", dir);
  vi.stubEnv("RESUME_TAILOR_TEST_WEB", web.url);
  vi.stubEnv("ANTHROPIC_API_KEY", "");
  vi.stubEnv("CLAUDE_BIN", path.resolve("tests/fake-claude-cli.mjs"));
  vi.stubEnv("FAKE_LOG", path.join(dir, "calls.txt"));
  await saveMaster(resume());
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await web.close();
  await rm(dir, { recursive: true, force: true });
});
const calls = async () => (await readFile(path.join(dir, "calls.txt"), "utf8")).trim().split("\n").map((l) => JSON.parse(l) as { args: string[]; input: string });
const send = async (route: (r: Request, c: any) => Promise<Response>, value: unknown, params: object = {}) => {
  const res = await route(new Request("http://localhost/x", { method: "POST", body: JSON.stringify(value) }), { params: Promise.resolve(params) });
  return { status: res.status, data: await res.json() };
};
const search = { roles: ["Full Stack Developer"], cities: ["Lahore"], country: "Pakistan", remote: true, minYears: 0, maxYears: 4, boards: [], askClaude: true };
const person = { email: "careers@brightwater.example.org", company: "Brightwater Health", name: "", title: "", source: "Job post", notes: "" };

describe("finding jobs", () => {
  it("finds, opens, sorts out and scores posts, and hands one to the tailoring", async () => {
    const r = await send(find, search);
    expect(r.status).toBe(200);
    const by = (company: string) => (r.data.jobs as FoundJob[]).find((j) => j.company === company);
    // One post says it is closed. Another is missing from its company's own list, whose other suitable job is found instead.
    expect(r.data).toMatchObject({ added: 6, closed: 2 });
    expect((r.data.jobs as FoundJob[]).map((j) => [j.company, j.title, j.state]).sort()).toEqual([
      ["Brightwater Health", "Full Stack Engineer", "open"], ["Citysoft", "Full Stack Web Developer", "open"], ["Farcorp", "Remote Full Stack Engineer", "open"], ["Gonebank", "Full Stack Developer (Payments)", "open"], ["Steadyco", "Full Stack Developer", "open"], ["Wallgarden", "Full Stack Developer", "unchecked"],
    ]);
    expect(r.data.problems).toEqual(["Remotive: The site answered with an error (500)."]);
    expect(by("Farcorp")!.location).toBe("Remote, open to Pakistan");
    expect(web.asked.some((u) => /linkedin|javascript/.test(u))).toBe(false);

    // The search has web search and no other tool, and carries nothing about the person.
    const [first] = await calls();
    expect(first.args.slice(first.args.indexOf("--tools"), first.args.indexOf("--tools") + 4)).toEqual(["--tools", "WebSearch", "--allowedTools", "WebSearch"]);
    expect(first.input).not.toMatch(/Jordan|Northwind|jordan@/);

    // Years and tools are read without Claude. Only the web search has used it so far.
    expect([by("Gonebank")!.years, by("Gonebank")!.terms.includes("React"), by("Gonebank")!.job]).toEqual([{ min: 4, max: null }, true, null]);
    expect(await calls()).toHaveLength(1);

    const checked = async (company: string) => (await send(readRoute, {}, { id: by(company)!.id })).data as FoundJob;
    const open = await checked("Brightwater Health");
    expect([open.state, open.contacts.map((c) => c.email), !!open.job, open.job?.title]).toEqual(["open", ["careers@brightwater.example.org"], true, "Full Stack Engineer"]);
    expect((await calls()).at(-1)!.args[(await calls()).at(-1)!.args.indexOf("--tools") + 1]).toBe(""); // reading a stranger's post never has tools
    const before = (await calls()).length;
    expect(await checked("Wallgarden")).toMatchObject({ state: "unchecked", why: "The site blocks apps from reading it.", job: null });
    expect((await calls()).length).toBe(before); // nothing to read, so Claude is not asked

    // Days later the post is opened again. By then it has closed.
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 3 * 86_400_000 });
    await foundJobs.patch(by("Citysoft")!.id, (x) => ({ ...x, state: "new" }));
    const list = "https://boards-api.greenhouse.io/v1/boards/citysoft/jobs";
    const wasListed = WEB[list];
    WEB[list] = { body: JSON.stringify({ jobs: [] }) };
    const used = (await calls()).length;
    expect((await send(check, {}, { id: by("Citysoft")!.id })).data).toMatchObject({ state: "closed", why: "It is no longer on the company's list of open jobs.", job: null, text: "" });
    expect((await calls()).length).toBe(used);
    WEB[list] = wasListed;
    vi.useRealTimers();

    const app = (await send(tailor, {}, { id: open.id })).data;
    expect(app).toMatchObject({ versions: [], job: { title: "Full Stack Engineer", company: "Brightwater Health" } });
    expect((await send(tailor, {}, { id: open.id })).data.id).toBe(app.id); // pressing twice does not add it twice
    expect(await listApplications()).toHaveLength(1);
    expect((await send(tailor, {}, { id: by("Wallgarden")!.id })).status).toBe(400);
    // A post the app could not open can be pasted, and then it works like the others.
    expect((await send(readRoute, { text: "We need a developer." }, { id: by("Wallgarden")!.id })).data.error).toMatch(/paste the whole post/);
    const pasted = (await send(readRoute, { text: readFileSync("samples/sample-jd.txt", "utf8") }, { id: by("Wallgarden")!.id })).data as FoundJob;
    expect([pasted.state, pasted.job?.title, pasted.job?.company]).toEqual(["open", "Full Stack Developer", "Wallgarden"]);
    expect((await send(tailor, {}, { id: pasted.id })).data.job.company).toBe("Wallgarden");

    // Searching again adds nothing already seen, even if hidden or closed.
    await send(hide, { hidden: true }, { id: by("Farcorp")!.id });
    const again = await send(find, search);
    expect(again.data.added).toBe(0);
    expect(again.data.jobs).toHaveLength(6);
    const saved = await (await opened()).json();
    expect(saved.search).toEqual(search);
  }, 30_000);
  it("carries on when web search fails, and says so", async () => {
    vi.stubEnv("CLAUDE_BIN", path.join(dir, "missing.exe"));
    const r = await send(find, search);
    expect(r.data.problems.join(" ")).toMatch(/Web search: Claude Code was not found/);
    expect((r.data.jobs as FoundJob[]).map((j) => j.company).sort()).toEqual(["Farcorp", "Steadyco"]);
  });
  it("searches without Claude, and lists every job from the companies it watches", async () => {
    const boards = ["https://careers.smartrecruiters.com/Bigsoft", "https://smallsoft.recruitee.com", "https://citylabs.breezy.hr/", "https://boards.greenhouse.io/manyjobs"];
    const list = "https://boards-api.greenhouse.io/v1/boards/manyjobs/jobs";
    const job = (id: number) => ({ id, title: `Full Stack Developer ${id}`, company_name: "Manyjobs", location: { name: "Lahore" }, absolute_url: `https://boards.greenhouse.io/manyjobs/jobs/${id}`, content: "&lt;p&gt;" + "You need 2-3 years of experience with React. ".repeat(10) + "&lt;/p&gt;" });
    WEB[list] = { body: JSON.stringify({ jobs: Array.from({ length: 40 }, (_, i) => job(i + 100)) }) };
    const wanted = { ...search, minYears: 1, maxYears: 3, remote: false, boards, askClaude: false };
    const r = await send(find, wanted);
    expect(r.data.problems).toEqual([]);
    const of = (company: string) => (r.data.jobs as FoundJob[]).filter((j) => j.company === company);
    expect([of("Manyjobs").length, of("Manyjobs")[0].years]).toEqual([40, { min: 2, max: 3 }]);
    expect(of("Bigsoft").map((j) => [j.title, j.years, j.terms, j.url])).toEqual([["Full Stack Developer", { min: 1, max: 2 }, ["PHP", "Laravel"], "https://jobs.smartrecruiters.com/Bigsoft/77"]]); // the internship is left out
    expect(of("Smallsoft").map((j) => j.location)).toEqual(["Lahore, Pakistan"]);
    expect(of("Citylabs").map((j) => [j.state, j.years])).toEqual([["open", { min: 3, max: null }]]);
    await expect(readFile(path.join(dir, "calls.txt"), "utf8")).rejects.toThrow(); // Claude was never asked

    // The next search sees from the company's list that one was taken down.
    WEB[list] = { body: JSON.stringify({ jobs: Array.from({ length: 39 }, (_, i) => job(i + 100)) }) };
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 2 * 3_600_000 });
    const later = await send(find, wanted);
    vi.useRealTimers();
    expect([later.data.added, later.data.closed, (later.data.jobs as FoundJob[]).filter((j) => j.state === "closed").map((j) => j.title)]).toEqual([0, 1, ["Full Stack Developer 139"]]);
  });
  it("tells open, closed and unreadable posts apart", async () => {
    const text = `<p>${"We need a developer who knows React. ".repeat(20)}</p>`;
    const ld = (o: object) => `<script type="application/ld+json">${JSON.stringify({ "@type": "JobPosting", title: "Web Developer", description: text, hiringOrganization: { name: "Acme" }, jobLocation: { address: { addressLocality: "Lahore", addressCountry: "PK" } }, ...o })}</script>`;
    Object.assign(WEB, {
      "https://t.example.com/robots.txt": { body: "User-agent: *\nDisallow: /no/" },
      "https://t.example.com/open": { body: `<h1>Web Developer</h1>${ld({ validThrough: "2027-02-01", datePosted: "2026-12-20" })}` },
      "https://t.example.com/late": { body: `<h1>Web Developer</h1>${ld({ validThrough: "2026-12-01" })}` },
      "https://t.example.com/moved": { location: "/" },
      "https://t.example.com/": { body: `<h1>Welcome</h1>${text}` },
      "https://t.example.com/app": { body: "<h1>Web Developer</h1><div id=root></div>" },
      "https://t.example.com/no/1": { body: text },
      "https://t.example.com/loop": { location: "/loop" },
    });
    const state = async (p: string) => { const r = await readPost(`https://t.example.com/${p}`, "Web Developer", "2026-12-30"); return [r.state, r.why]; };
    expect(await readPost("https://t.example.com/open", "Web Developer", "2026-12-30")).toMatchObject({ state: "open", company: "Acme", location: "Lahore, PK", posted: "2026-12-20" });
    expect(await Promise.all(["late", "moved", "app", "no/1", "loop", "missing"].map(state))).toEqual([
      ["closed", "It closed on 2026-12-01."], ["closed", "The link now leads to a different page."], ["unchecked", "The post could not be read without a browser."],
      ["unchecked", "This site does not allow apps to read this page."], ["unchecked", "The link redirects too many times."], ["closed", "The page is gone."],
    ]);
    expect(web.asked).not.toContain("https://t.example.com/no/1");
  });
  it("stops asking Workable for a while once it is refused", async () => {
    const url = (s: string) => `https://apply.workable.com/api/v1/widget/accounts/${s}?details=true`;
    WEB[url("busy")] = { status: 429 };
    const [a, b] = await Promise.allSettled(["busy", "next"].map((slug) => readBoard({ kind: "workable", slug })));
    expect([a, b].map((r) => r.status === "rejected" && /asked too often/.test(r.reason.message))).toEqual([true, true]);
    expect([web.asked.includes(url("busy")), web.asked.includes(url("next"))]).toEqual([true, false]);
  });
  it("refuses links to this computer or its network", async () => {
    vi.stubEnv("RESUME_TAILOR_TEST_WEB", "");
    for (const u of ["http://127.0.0.1:3000/api/resume", "http://localhost/", "http://192.168.1.1/", "http://[::1]/", "http://169.254.169.254/latest", "file:///c:/x", "http://user@example.com/", "https://www.linkedin.com/jobs/1"]) await expect(readPage(u), u).rejects.toThrow();
  });
});

describe("contacts and emails", () => {
  const add = async () => (await send(addContacts, [person])).data.contacts[0] as ContactRecord;
  const noJob = { foundId: null, applicationId: null };
  it("saves a contact once and rejects bad rows", async () => {
    expect((await send(addContacts, [person, { ...person, name: "Twice" }])).data.added).toBe(1);
    expect((await send(addContacts, [person])).data).toMatchObject({ added: 0, contacts: [{ name: "" }] });
    expect((await send(addContacts, [{ ...person, email: "nope@x" }])).data.error).toMatch(/not a complete email/);
    expect((await send(addContacts, [{ ...person, email: "a@b.com", source: "" }])).data.error).toMatch(/where you got/);
  });
  it("writes a draft, marks what is not true, and never sends", async () => {
    const c = await add();
    const drafted = (await send(write, noJob, { id: c.id })).data as ContactRecord;
    const [m] = drafted.messages;
    expect(m.body).toMatch(/^Dear hiring team,\n\n[\s\S]*Best regards,\nJordan Avery\n555 010 0142\ngithub\.com/);
    expect(m.warnings.join(" ")).toMatch(/Kubernetes/); // the stand-in slipped it in
    expect(m.warnings.join(" ")).not.toMatch(/Brightwater|555|Jordan|140/);
    expect((await calls()).at(-1)!.input).not.toMatch(/careers@brightwater|jordan@example|555 010/);

    const patch = (value: object) => send(editMessage, value, { id: c.id, mid: m.id });
    expect((await patch({ sent: true })).status).toBe(409); // not while a line is in doubt
    const fixed = (await patch({ body: m.body.replace(", and I ran it on Kubernetes", "") })).data as ContactRecord;
    expect(fixed.messages[0].warnings.filter((w) => /Kubernetes/.test(w))).toEqual([]);
    expect(((await patch({ body: `${m.body}\nI led 12 people.` })).data as ContactRecord).messages[0].warnings.join(" ")).toMatch(/12/);
    expect(((await patch({ confirmed: true })).data as ContactRecord).messages[0].warnings).toEqual([]);
    const done = (await patch({ sent: true })).data as ContactRecord;
    expect(done.messages[0].sentAt).toBeTruthy();
    expect((await patch({ body: "changed after sending" })).status).toBe(409);
    expect((await send(write, noJob, { id: c.id })).data.error).toMatch(/You can follow up in 7 days/);

    // A week later there is one follow-up, and it builds on the first email.
    await contacts.patch(c.id, (x) => ({ ...x, messages: x.messages.map((y) => ({ ...y, sentAt: new Date(Date.now() - 8 * 86_400_000).toISOString() })) }));
    const follow = ((await send(write, noJob, { id: c.id })).data as ContactRecord).messages;
    expect([follow.length, follow[1].followUp, follow[1].subject.startsWith("Re: ")]).toEqual([2, true, true]);
    await send(editContact, { status: "stop" }, { id: c.id });
    expect((await send(write, noJob, { id: c.id })).status).toBe(409);
    await send(removeContact, {}, { id: c.id });
    expect(await contacts.all()).toEqual([]);
  }, 30_000);
  it("finds a shared careers address only where it is really published", async () => {
    const r = (await send(careers, { company: "Brightwater Health", website: "" })).data;
    expect(r.found).toEqual([{ email: "careers@brightwater.example.com", seenOn: "https://brightwater.example.com/careers" }]);
    expect(web.asked.some((u) => u.includes("elsewhere"))).toBe(false);
    expect(JSON.stringify(r)).not.toMatch(/jane/);
  });
  it("survives a job that was deleted since", async () => {
    await foundJobs.update(() => [{ id: "found-1", title: "Web Developer", company: "Acme", location: "", url: "https://t.example.com/1", source: "", posted: "", foundAt: "2026-12-30", state: "open", why: "", checkedAt: null, text: "React", years: null, terms: [], job: null, problem: "", hidden: false, applicationId: "gone", contacts: [] }]);
    const c = await add();
    expect(((await send(write, { foundId: "found-1", applicationId: null }, { id: c.id })).data as ContactRecord).messages[0].about).toBe("Web Developer");
  });
});
