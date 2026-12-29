import { describe, expect, it } from "vitest";
import { gmailLink, nextStep, readContacts, type Message } from "@/lib/core/contacts";
import { applyAddresses, careersAddresses, fitsPlace, fitsRole, freshLeads, linkKey, sameCompany, type Search } from "@/lib/core/find";
import { tooSenior } from "@/lib/core/seniority";
import { boardOf } from "@/lib/server/boards";
import { allows, htmlToText, isOffLimits, rulesFor } from "@/lib/server/web";

const search: Search = { roles: ["AI Engineer", "Python Developer", "Full Stack Developer"], cities: ["Lahore", "Karachi"], country: "Pakistan", remote: true, minYears: 0, maxYears: 4, boards: [], askClaude: false };

describe("which jobs fit", () => {
  it("matches a role by its main words, however it is written", () => {
    for (const t of ["AI Engineer II", "AI/ML Engineer", "Generative AI Developer", "Software Engineer (Python)", "Full-Stack Developer - Next.js", "Fullstack Engineer"]) expect([t, fitsRole(t, search.roles)]).toEqual([t, true]);
    for (const t of ["Sales Engineer", "Python Trainer", "Email Marketing Specialist", "Chair Designer"]) expect([t, fitsRole(t, search.roles)]).toEqual([t, false]);
  });
  it("keeps jobs the person can take from where they are", () => {
    const ok: [string, boolean][] = [["Remote, place not stated", true], ["Lahore, Punjab, Pakistan", false], ["Pakistan", false], ["Remote, worldwide", true], ["Remote, open to Pakistan", true], ["Remote", true], ["Remote - APAC", true]];
    const no: [string, boolean][] = [["Islamabad, Pakistan", false], ["Berlin, Germany", false], ["Remote, US Only", true], ["India", true]];
    for (const [l, r] of ok) expect([l, fitsPlace(l, r, search)]).toEqual([l, true]);
    for (const [l, r] of no) expect([l, fitsPlace(l, r, search)]).toEqual([l, false]);
    expect(fitsPlace("Remote, worldwide", true, { ...search, remote: false })).toBe(false);
  });
  it("leaves out titles far above the limit, not every title with 'lead' in it", () => {
    for (const t of ["Senior Python Developer", "Sr. AI Engineer", "Tech Lead", "Lead AI Engineer", "Principal Engineer", "Engineering Manager"]) expect([t, tooSenior(t, 4)]).toEqual([t, true]);
    for (const t of ["AI Engineer", "Lead Generation Engineer", "Associate Software Engineer"]) expect([t, tooSenior(t, 4)]).toEqual([t, false]);
    expect(tooSenior("Senior Python Developer", 6)).toBe(false);
  });
  it("shows a job once, by link or by title and company", () => {
    const lead = (title: string, company: string, url: string) => ({ title, company, url, location: "", source: "", posted: "" });
    const known = [lead("AI Engineer", "Devsinc (Pvt.) Ltd", "https://a.example/jobs/1")];
    const got = freshLeads([lead("AI Engineer", "Other", "https://www.a.example/jobs/1/apply?utm_source=g"), lead("AI  engineer", "devsinc", "https://b.example/9"), lead("AI Engineer", "", "https://c.example/1"), lead("AI Engineer", "", "https://c.example/2")], known);
    expect(got.map((g) => g.url)).toEqual(["https://c.example/1", "https://c.example/2"]);
    expect(linkKey("https://x.example/job?id=5&ref=z")).toBe("x.example/job?id=5");
    expect([sameCompany("Tkxel", "tkxel Pvt Ltd"), sameCompany("", ""), sameCompany("Systems Limited", "Software Ltd")]).toEqual([true, false, false]);
  });
});

describe("published addresses", () => {
  it("takes what the post gives, not the job board's own or a help desk", () => {
    const text = "Send your CV to Hiring@Acme.com or ayesha [at] acme [dot] com. privacy@acme.com logo@2x.png support@board.example";
    expect(applyAddresses(text, "https://board.example/jobs/1")).toEqual(["hiring@acme.com", "ayesha@acme.com"]);
    expect(applyAddresses("careers@acme.com sales@acme.com", "https://www.acme.com/jobs/1")).toEqual(["careers@acme.com"]);
  });
  it("only takes shared addresses from a company's own site", () => {
    expect(careersAddresses("careers@acme.com.pk jane.doe@acme.com.pk hr@other.com info@acme.com.pk jobs@mail.acme.com.pk", "https://www.acme.com.pk/careers")).toEqual(["careers@acme.com.pk", "jobs@mail.acme.com.pk"]);
  });
});

describe("reading the web politely", () => {
  it("follows robots.txt", () => {
    const rules = rulesFor("User-agent: BadBot\nDisallow: /\n\nUser-agent: *\nDisallow: /jobs/private\nAllow: /jobs/private/open\nDisallow: /*.pdf$ # files\nCrawl-delay: 5");
    expect(["/jobs/1", "/jobs/private/2", "/jobs/private/open/3", "/a.pdf", "/a.pdfx"].map((p) => allows(rules, p))).toEqual([true, false, true, false, true]);
    expect(allows(rulesFor("User-agent: *\nAllow: /\n\nUser-agent: ResumeTailor\nDisallow: /"), "/x")).toBe(false);
    expect(allows(rulesFor("User-agent: *\nDisallow:"), "/x")).toBe(true);
  });
  it("never opens the sites that forbid it", () => {
    expect(["https://pk.linkedin.com/jobs/1", "https://pk.indeed.com/x", "https://www.rozee.pk/job/1", "https://www.mustakbil.com/jobs/job/1", "https://www.glassdoor.co.uk/a", "nonsense"].map(isOffLimits)).toEqual([true, true, true, true, true, true]);
    expect(["https://jobs.example.com/jobs/1", "https://notlinkedin.com/1"].map(isOffLimits)).toEqual([false, false]);
  });
  it("reads a page as text and knows company boards", () => {
    expect(htmlToText("<head><title>t</title></head><script>x()</script><p>A &amp; B</p><ul><li>One</li><li>Two&nbsp;x</li></ul>")).toBe("A & B\n- One\n- Two x");
    expect([boardOf("https://job-boards.eu.greenhouse.io/joblogic/jobs/49"), boardOf("https://jobs.lever.co/acme/uuid"), boardOf("https://apply.workable.com/devsinc-17/j/AB/"), boardOf("https://jobs.ashbyhq.com/acme"), boardOf("https://acme.com/careers")])
      .toEqual([{ kind: "greenhouse", slug: "joblogic" }, { kind: "lever", slug: "acme" }, { kind: "workable", slug: "devsinc-17" }, { kind: "ashby", slug: "acme" }, null]);
  });
});

describe("reading a pasted contact list", () => {
  it("reads a spreadsheet with headings in any order", () => {
    const rows = readContacts('Company Name,HR Name,Email,Designation\n"Acme, Ltd",Ayesha Khan,Ayesha@Acme.com,HR Manager\nBeta,,jobs@beta.pk,');
    expect(rows.map((r) => [r.email, r.company, r.name, r.title, r.problem])).toEqual([["ayesha@acme.com", "Acme, Ltd", "Ayesha Khan", "HR Manager", ""], ["jobs@beta.pk", "Beta", "", "", ""]]);
  });
  it("makes sense of a messy list and says what is wrong", () => {
    const rows = readContacts("Ayesha Khan - HR Manager - ayesha@tkxel.com\n\ncareers@devsinc.com\nBilal <bilal@gmail.com>, Talent Lead, Some Co, 0300 1234567\nbroken@nowhere\nayesha@tkxel.com\nold@x.com\njust a note", [{ email: "old@x.com" }]);
    expect(rows.map((r) => [r.email, r.company, r.name, r.title, r.problem])).toEqual([
      ["ayesha@tkxel.com", "Tkxel", "Ayesha Khan", "HR Manager", ""],
      ["careers@devsinc.com", "Devsinc", "", "", ""],
      ["bilal@gmail.com", "Some Co", "Bilal", "Talent Lead", ""],
      ["broken@nowhere", "Nowhere", "", "", "The address looks incomplete"],
      ["ayesha@tkxel.com", "Tkxel", "", "", "You already have this address"],
      ["old@x.com", "X", "", "", "You already have this address"],
      ["", "just a note", "", "", "No email address found"],
    ]);
  });
});

describe("when to write", () => {
  const now = Date.parse("2026-12-30T10:00:00Z");
  const sent = (daysAgo: number, followUp = false): Message => ({ id: "m", subject: "s", body: "b", foundId: null, applicationId: null, about: "", followUp, warnings: [], createdAt: "", sentAt: new Date(now - daysAgo * 86_400_000).toISOString() });
  const can = (messages: Message[], status: "active" | "replied" | "stop" = "active") => nextStep({ status, messages }, now).can;
  it("allows one email, one follow-up after a week, and another job after a month", () => {
    expect([can([]), can([sent(0)]), can([sent(6)]), can([sent(7)]), can([sent(10), sent(2, true)]), can([sent(20), sent(12, true)]), can([sent(40), sent(31, true)])]).toEqual(["write", "wait", "wait", "follow-up", "wait", "wait", "write"]);
    expect([can([], "stop"), can([sent(60)], "stop"), can([sent(8)], "replied"), can([{ ...sent(1), sentAt: null }])]).toEqual(["nothing", "nothing", "nothing", "write"]);
  });
  it("opens a filled-in Gmail window for one address", () => {
    const u = new URL(gmailLink("a+b@x.com", { subject: "Hi & bye", body: "Line 1\n\nLine 2" }));
    expect([u.host, u.searchParams.get("to"), u.searchParams.get("su"), u.searchParams.get("body")]).toEqual(["mail.google.com", "a+b@x.com", "Hi & bye", "Line 1\n\nLine 2"]);
  });
});
