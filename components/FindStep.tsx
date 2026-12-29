"use client";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { isRemote, isStale, sameCompany, type FoundJob, type Search } from "@/lib/core/find";
import { searchLinks } from "@/lib/core/links";
import { fitsYears, quickMatcher, type Quick, type Years, type YearsFit } from "@/lib/core/quick";
import { scoreResume } from "@/lib/core/score";
import type { ContactRecord } from "@/lib/core/contacts";
import type { Application, Fact, Resume } from "@/lib/core/types";
import { api, messageOf } from "./api";
import { buildVersion } from "./build";
import { CvCard, type Making } from "./CvCard";
import { Notice, Working } from "./ui";

type Props = {
  /** Whether this page is the one on screen. It keeps working when it is not. */
  active: boolean;
  resume: Resume;
  facts: Fact[];
  onApp: (a: Application) => void;
  onOpen: (step: "job" | "review" | "export", a: Application, versionId: string | null) => void;
  onEmail: (contactId: string, foundId: string) => void;
};
const AT_ONCE = 3;
const PAGE = 25;
/** The free search runs by itself when the page is opened, at most this often. */
const EVERY = 20 * 3_600_000;
const SEARCHED = "resume-tailor-last-search";
type Tab = "all" | "local" | "remote";
const CVS_AT_ONCE = 2;
const split = (s: string, by: RegExp) => [...new Set(s.split(by).map((x) => x.trim()).filter(Boolean))];
const unopened = (j: FoundJob) => !j.hidden && j.state === "new";
const inWords = (y: Years) => (y.max === null ? `${y.min}+ years` : y.max === y.min ? `${y.min} years` : `${y.min} to ${y.max} years`);

export function FindStep({ active, resume, facts, onApp, onOpen, onEmail }: Props) {
  const [form, setForm] = useState<{ roles: string; cities: string; country: string; remote: boolean; minYears: string; maxYears: string; boards: string; askClaude: boolean } | null>(null);
  const [jobs, setJobs] = useState<FoundJob[]>([]);
  const [people, setPeople] = useState<ContactRecord[]>([]);
  /** The CVs of found jobs, by application. null: it was deleted. */
  const [apps, setApps] = useState<Record<string, Application | null>>({});
  const [making, setMaking] = useState<Record<string, Making>>({});
  const [tab, setTab] = useState<Tab>("all");
  const [limit, setLimit] = useState(PAGE);
  const [busy, setBusy] = useState("");
  const [checking, setChecking] = useState<{ done: number; of: number } | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState<{ text: string; problems: string[] } | null>(null);
  const reading = useRef(new Map<string, Promise<FoundJob>>());
  /** Searching or reading right now, or stopped by an error. Either way, opening the page does not start it again. */
  const held = useRef(false);
  const slots = useRef({ free: CVS_AT_ONCE, waiting: [] as (() => void)[] });

  const put = (next: FoundJob) => setJobs((all) => all.map((x) => (x.id === next.id ? next : x)));
  const linkTo = (id: string, applicationId: string) => setJobs((all) => all.map((x) => (x.id === id ? { ...x, applicationId } : x)));
  const putApp = (a: Application) => { setApps((all) => ({ ...all, [a.id]: a })); onApp(a); };

  // Other pages change contacts and CVs, so both are read again each time this page is opened.
  useEffect(() => {
    if (!active) return;
    let live = true;
    Promise.all([api.found(), api.contacts()]).then(async ([f, c]) => {
      if (!live) return;
      const s = f.search;
      setForm((now) => now ?? { roles: s.roles.join("\n"), cities: s.cities.join(", "), country: s.country, remote: s.remote, minYears: String(s.minYears), maxYears: String(s.maxYears), boards: s.boards.join("\n"), askClaude: s.askClaude });
      // A post read a moment ago can be newer here than in this answer.
      setJobs((all) => f.jobs.map((n) => { const now = all.find((x) => x.id === n.id); return now?.job && !n.job ? now : n; }));
      setPeople(c);
      if (!held.current) {
        const last = Number(localStorage.getItem(SEARCHED)) || 0;
        // Once a day the free search runs by itself. Claude is never used without a click.
        if (f.jobs.length && Date.now() - last > EVERY) void find({ ...s, askClaude: false });
        else void check(f.jobs); // posts left from last time
      }
      const ids = [...new Set(f.jobs.flatMap((j) => (j.applicationId && !j.hidden && j.state !== "closed" ? [j.applicationId] : [])))];
      const got = await Promise.all(ids.map((id) => api.job(id).then((a) => [id, a] as const, () => [id, null] as const)));
      if (live) setApps((all) => ({ ...all, ...Object.fromEntries(got) }));
    }).catch((e) => live && setError(messageOf(e)));
    return () => { live = false; };
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Claude reads one post. Asking twice at the same time reads it once. */
  function read(id: string, pasted?: string): Promise<FoundJob> {
    const already = reading.current.get(id);
    if (already && !pasted) return already;
    const work = api.readFound(id, pasted).then((next) => { put(next); return next; }).finally(() => reading.current.delete(id));
    reading.current.set(id, work);
    return work;
  }

  /** Opens posts again to see whether they are still open, a few at a time. Uses no Claude. */
  async function check(list: FoundJob[]) {
    const queue = list.filter(unopened);
    const of = queue.length;
    if (!of) return;
    held.current = true;
    let failed = false;
    let done = 0;
    setChecking({ done, of });
    await Promise.all(Array.from({ length: AT_ONCE }, async () => {
      for (let j = queue.shift(); j; j = queue.shift()) {
        try {
          put(await api.checkFound(j.id));
        } catch (e) {
          setError(messageOf(e));
          failed = true;
          queue.length = 0;
        }
        setChecking({ done: ++done, of });
      }
    }));
    held.current = failed;
    setChecking(null);
  }

  /** Makes a CV for one job, or raises the one it has. Two run at a time and the rest wait. */
  async function make(job: FoundJob, pasted?: string) {
    const say = (busy: string) => setMaking((all) => ({ ...all, [job.id]: { busy, problem: "" } }));
    let problem = "";
    if (slots.current.free > 0) slots.current.free--;
    else { say("Waiting for the CVs before it."); await new Promise<void>((go) => slots.current.waiting.push(go)); }
    try {
      let f = job;
      if (!f.job || pasted) {
        say("Reading what the job asks for.");
        f = await read(job.id, pasted);
        if (f.state === "closed") throw new Error(`This job has closed. ${f.why}`);
        if (!f.job) throw new Error(f.problem ? `The post could not be read: ${f.problem}` : "The post could not be opened. Open it yourself and paste its text here.");
      }
      say("Getting ready.");
      const app = await api.tailorFound(f.id);
      linkTo(f.id, app.id);
      const r = await buildVersion(app, resume, app.versions.at(-1)?.id ?? null, say);
      putApp(r.app);
      if (r.problem) problem = `It stopped early: ${r.problem}`;
    } catch (e) {
      problem = messageOf(e);
    }
    setMaking((all) => ({ ...all, [job.id]: { busy: "", problem } }));
    const next = slots.current.waiting.shift();
    if (next) next(); else slots.current.free++;
  }

  /** Reads the post with Claude, for an exact score without a CV. */
  async function scoreExactly(job: FoundJob) {
    setMaking((all) => ({ ...all, [job.id]: { busy: "Claude is reading the post.", problem: "" } }));
    let problem = "";
    try { await read(job.id); } catch (e) { problem = messageOf(e); }
    setMaking((all) => ({ ...all, [job.id]: { busy: "", problem } }));
  }

  async function find(search: Search) {
    setError("");
    setNote(null);
    setBusy(search.askClaude ? "Reading career pages and job boards, and searching the web with Claude. This takes about a minute." : "Reading career pages and job boards. This takes up to a minute.");
    held.current = true;
    try {
      const r = await api.find(search);
      localStorage.setItem(SEARCHED, String(Date.now()));
      setJobs(r.jobs);
      setNote({ text: r.added ? `Found ${r.added} new ${r.added === 1 ? "job" : "jobs"}.${r.closed ? ` ${r.closed} closed ${r.closed === 1 ? "post was" : "posts were"} left out.` : ""}` : "Nothing new this time. Try other roles or cities, or look again tomorrow.", problems: r.problems });
      setBusy("");
      held.current = false;
      await check(r.jobs);
    } catch (e) {
      held.current = false;
      setError(messageOf(e));
    } finally {
      setBusy("");
    }
  }

  const quick = useMemo(() => quickMatcher(resume, facts), [resume, facts]);
  const min = Number(form?.minYears) || 0;
  const max = Number(form?.maxYears) || 0;
  const rows = useMemo(() => jobs.map((job) => {
    const q = quick(job.terms);
    // What Claude read counts for more than what plain code found.
    const years: Years | null = job.job ? (job.job.yearsRequired === null ? job.years : { min: job.job.yearsRequired, max: null }) : job.years;
    const fit = fitsYears(years, { minYears: min, maxYears: max });
    return { job, score: job.job ? scoreResume(resume, job.job).total : null, q, years, fit, rank: q.rank + (fit === "fits" ? 0.1 : 0) - (isStale(job.posted) ? 0.2 : 0) };
  }).sort((a, b) => b.rank - a.rank || b.job.posted.localeCompare(a.job.posted)), [jobs, resume, quick, min, max]);

  if (!form) return error ? <Notice tone="bad">{error}</Notice> : <Working label="Opening your job search" />;
  const search: Search = { roles: split(form.roles, /[\n,;]/), cities: split(form.cities, /[\n,;]/), country: form.country.trim(), remote: form.remote, minYears: min, maxYears: max, boards: split(form.boards, /[\s,;]+/), askClaude: form.askClaude };
  const open = rows.filter((r) => !r.job.hidden && r.job.state !== "closed");
  const suit = open.filter((r) => r.fit === "fits" || r.fit === "unstated");
  const others = open.filter((r) => r.fit === "less" || r.fit === "more");
  const inTab = (r: (typeof rows)[number], t: Tab) => t === "all" || isRemote(r.job.location) === (t === "remote");
  const shown = suit.filter((r) => inTab(r, tab));
  const hidden = rows.filter((r) => r.job.hidden);
  const waiting = jobs.filter(unopened).length;
  const set = (patch: Partial<typeof form>) => setForm({ ...form, ...patch });
  const TABS: [Tab, string][] = [["all", "All"], ["local", `In ${form.country || "your country"}`], ["remote", "Remote"]];

  async function act(work: () => Promise<unknown>) {
    setError("");
    try { await work(); } catch (e) { setError(messageOf(e)); }
  }
  const hide = (id: string, value: boolean) => act(async () => { const next = await api.hideFound(id, value); setJobs((all) => all.map((x) => (x.id === id ? next : x))); });
  const email = (j: FoundJob) => act(async () => {
    const known = people.find((p) => p.status !== "stop" && (j.contacts.some((c) => c.email === p.email) || sameCompany(p.company, j.company)));
    if (known) return onEmail(known.id, j.id);
    const { email, seenOn } = j.contacts[0];
    const r = await api.addContacts([{ email, company: j.company || email.split("@")[1], name: "", title: "", source: `Given in the job post: ${seenOn}`.slice(0, 300), notes: "" }]);
    onEmail(r.contacts.find((c) => c.email === email)!.id, j.id);
  });
  const row = (r: (typeof rows)[number]) => {
    const j = r.job;
    const app = j.applicationId ? apps[j.applicationId] : null;
    const canEmail = j.contacts.length > 0 || people.some((p) => p.status !== "stop" && sameCompany(p.company, j.company));
    return (
      <Row key={j.id} {...r}>
        <CvCard job={j} app={app} making={making[j.id]} facts={facts} mainScore={r.score} onMake={(pasted) => void make(j, pasted)} onScore={() => void scoreExactly(j)} onChange={putApp}
          onOpen={(step, vid) => act(async () => { const a = app ?? (await api.tailorFound(j.id)); linkTo(j.id, a.id); putApp(a); onOpen(step, a, vid); })}>
          {canEmail && <button className="btn btn-small" aria-label={`Write an email about ${j.title}`} onClick={() => email(j)}>Write an email</button>}
          <button className="link" aria-label={`${j.hidden ? "Show" : "Hide"} ${j.title}`} onClick={() => hide(j.id, !j.hidden)}>{j.hidden ? "Show again" : "Hide"}</button>
        </CvCard>
      </Row>
    );
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-2xl font-semibold">Find jobs</h2>
        <p className="mt-1 text-quiet">Lists every open job it can find for your roles and years, best match first. Searching is free. Claude is used only when you create a CV.</p>
      </div>
      {error && <Notice tone="bad">{error}</Notice>}
      <form className="card space-y-4" onSubmit={(e) => { e.preventDefault(); void find(search); }}>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-medium">Roles, one per line<textarea className="field mt-1 font-normal" required value={form.roles} onChange={(e) => set({ roles: e.target.value })} /></label>
          <div className="grid content-start gap-4 sm:grid-cols-2">
            <label className="text-sm font-medium sm:col-span-2">Cities, separated by commas<input className="field mt-1 font-normal" value={form.cities} onChange={(e) => set({ cities: e.target.value })} /></label>
            <label className="text-sm font-medium">Country<input className="field mt-1 font-normal" required value={form.country} onChange={(e) => set({ country: e.target.value })} /></label>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-sm font-medium">Years from<input className="field mt-1 font-normal" type="number" min={0} max={40} required value={form.minYears} onChange={(e) => set({ minYears: e.target.value })} /></label>
              <label className="text-sm font-medium">Years to<input className="field mt-1 font-normal" type="number" min={min} max={40} required value={form.maxYears} onChange={(e) => set({ maxYears: e.target.value })} /></label>
            </div>
            <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" className="size-4" checked={form.remote} onChange={(e) => set({ remote: e.target.checked })} /> Include remote jobs open to {form.country || "your country"}</label>
            <label className="flex items-start gap-2 text-sm sm:col-span-2"><input type="checkbox" className="mt-0.5 size-4" checked={form.askClaude} onChange={(e) => set({ askClaude: e.target.checked })} /> <span>Also search the web with Claude <span className="text-quiet">(finds jobs on other company sites, and uses about 185,000 tokens each time)</span></span></label>
          </div>
        </div>
        <details>
          <summary className="link">Companies to check every time ({search.boards.length})</summary>
          <label className="mt-2 block text-sm text-quiet">Career page links on Greenhouse, Lever, Workable, Ashby, SmartRecruiters, Recruitee or Breezy, one per line<textarea className="field mt-1" value={form.boards} placeholder="https://apply.workable.com/company-name" onChange={(e) => set({ boards: e.target.value })} /></label>
        </details>
        <div className="flex flex-wrap items-center gap-3">
          <button className="btn btn-main" disabled={!!busy || !!checking}>Find jobs</button>
          <p className="text-xs text-quiet">{form.askClaude ? "Only the roles, places and years above are sent to Claude." : "Uses no Claude tokens."} It also runs by itself once a day when you open this page.</p>
        </div>
      </form>

      {busy && <Working label={busy} />}
      {checking && <Working label={`Checking which posts are still open: ${checking.done} of ${checking.of} done.`} />}
      {note && (
        <Notice>{note.text}{note.problems.length > 0 && <ul className="mt-1 list-disc pl-5">{note.problems.map((p) => <li key={p}>{p}</li>)}</ul>}</Notice>
      )}
      {!busy && !checking && waiting > 0 && <Notice>{waiting} {waiting === 1 ? "post has" : "posts have"} not been checked yet. <button className="link" onClick={() => { setError(""); void check(jobs); }}>Check {waiting === 1 ? "it" : "them"} now</button></Notice>}

      {open.length > 0 ? (
        <section className="card" aria-label="Found jobs">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="mr-2 font-semibold">{suit.length} {suit.length === 1 ? "job" : "jobs"}, best match first</h3>
            {TABS.map(([t, label]) => <button key={t} className={`btn btn-small ${tab === t ? "btn-on" : ""}`} aria-pressed={tab === t} onClick={() => { setTab(t); setLimit(PAGE); }}>{label} ({suit.filter((r) => inTab(r, t)).length})</button>)}
          </div>
          <p className="mt-1 text-sm text-quiet">The number shows how many of the tools a post names are in your resume or answers. It is a quick count, not a score.</p>
          <ul className="mt-2 divide-y divide-line">{shown.slice(0, limit).map(row)}</ul>
          {shown.length === 0 && <p className="mt-3 text-sm text-quiet">Nothing here.</p>}
          {shown.length > limit && <button className="link mt-3" onClick={() => setLimit(limit + PAGE)}>Show more ({shown.length - limit})</button>}
          {others.length > 0 && <Others count={others.length} label={`${others.length} that ${others.length === 1 ? "asks" : "ask"} for other experience than ${min} to ${max} years`}>{others.map(row)}</Others>}
        </section>
      ) : !busy && !checking && <p className="text-quiet">No jobs on your list yet.</p>}
      <section className="card" aria-label="Search other sites yourself">
        <h3 className="font-semibold">Search these yourself</h3>
        <p className="text-sm text-quiet">Most jobs in Pakistan are posted on sites that forbid apps from reading them. These links open them with your roles filled in. Turn on the job alert there once, and new posts come to your email. Paste one you like on the Job page to create its CV.</p>
        <ul className="mt-3 flex flex-wrap gap-2">{searchLinks(search).map((l) => <li key={l.name}><a className="btn btn-small" href={l.url} title={l.note} target="_blank" rel="noopener noreferrer">{l.name}</a></li>)}</ul>
      </section>
      {hidden.length > 0 && <details className="card"><summary className="link">Hidden jobs ({hidden.length})</summary><ul className="divide-y divide-line">{hidden.map(row)}</ul></details>}
      <p className="text-xs text-quiet">LinkedIn, Indeed, Glassdoor, Rozee and Mustakbil are not read, because they do not allow it or it could not be confirmed. Remote jobs come from Himalayas, We Work Remotely, Jobicy, Remotive and Remote OK.</p>
    </div>
  );
}

/** A long list is only drawn once it is opened. */
function Others({ count, label, children }: { count: number; label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="mt-3 border-t border-line pt-3" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="link">{label}</summary>
      {open && count > 0 && <ul className="divide-y divide-line">{children}</ul>}
    </details>
  );
}

function Row({ job, score, q, years, fit, children }: { job: FoundJob; score: number | null; q: Quick; years: Years | null; fit: YearsFit; children: ReactNode }) {
  const total = q.have.length + q.missing.length;
  return (
    <li className="flex gap-4 py-4">
      <div className="w-14 shrink-0 text-center">
        {score !== null ? <><span className="text-2xl font-semibold tabular-nums">{score}</span><span className="block text-xs text-quiet">score</span></>
          : total > 0 ? <><span className="text-lg font-semibold tabular-nums">{q.have.length} of {total}</span><span className="block text-xs text-quiet">tools</span></>
          : <span className="text-xs text-quiet">{unopened(job) ? "Not checked yet" : "No tools named"}</span>}
      </div>
      <div className="min-w-0 flex-1">
        <a className="link text-base font-medium break-words" href={job.url} target="_blank" rel="noopener noreferrer">{job.title}</a>
        <p className="text-sm break-words text-quiet">{[job.company, job.location, job.posted && `posted ${job.posted}`, `from ${job.source}`].filter(Boolean).join(" · ")}</p>
        {job.state !== "unchecked" && <p className="text-sm">{years ? <span className={fit === "fits" ? "text-good" : "text-warn"}>Asks for {inWords(years)}</span> : <span className="text-quiet">Does not say how many years</span>}</p>}
        {job.state === "unchecked" && <p className="text-sm text-warn">May be closed. {job.why}</p>}
        {isStale(job.posted) && <p className="text-sm text-warn">Posted over six months ago, so it may already be filled.</p>}
        {job.problem && <p className="text-sm text-warn">Could not be scored: {job.problem}</p>}
        {q.missing.length > 0 && <p className="text-sm text-quiet">Not in your resume or answers: {q.missing.slice(0, 6).join(", ")}{q.missing.length > 6 && ` and ${q.missing.length - 6} more`}</p>}
        {job.contacts.length > 0 && <p className="text-sm text-quiet">The post gives an address: {job.contacts[0].email}</p>}
        {children}
      </div>
    </li>
  );
}
