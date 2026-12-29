"use client";
import { useEffect, useMemo, useState } from "react";
import { findForm, formsOf } from "@/lib/core/match";
import { scoreResume, type RequirementResult, type Status } from "@/lib/core/score";
import type { Application, Fact, Resume } from "@/lib/core/types";
import { api, messageOf, when, type JobSummary } from "./api";
import { Notice, ScorePanel, Working } from "./ui";

type Open = (step: "job" | "review" | "export", id: string | null, vid: string | null) => void;
type Props = { resume: Resume; facts: Fact[]; setFacts: (f: Fact[]) => void; app: Application | null; setApp: (a: Application | null) => void; open: Open };

export function JobStep(props: Props) {
  return props.app ? <GapCheck {...props} app={props.app} /> : <JobList {...props} />;
}

function JobList({ setApp, open }: Props) {
  const [text, setText] = useState("");
  const [jobs, setJobs] = useState<JobSummary[] | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const load = () => api.jobs().then(setJobs, (e) => { setJobs([]); setError(messageOf(e)); });
  useEffect(() => { void load(); }, []);

  async function run(label: string, work: () => Promise<unknown>) {
    setBusy(label);
    setError("");
    try { await work(); } catch (e) { setError(messageOf(e)); } finally { setBusy(""); }
  }
  if (busy) return <Working label={busy} />;
  return (
    <div className="space-y-5">
      <h2 className="text-2xl font-semibold">Add a job</h2>
      {error && <Notice tone="bad">{error}</Notice>}
      <div className="card space-y-3">
        <label htmlFor="jd" className="block font-medium">Paste the job description</label>
        <textarea id="jd" className="field max-h-96 min-h-48" value={text} onChange={(e) => setText(e.target.value)} />
        <div className="flex flex-wrap items-center gap-3">
          <button className="btn btn-main" disabled={!text.trim()} onClick={() => run("Reading the job description. This can take a minute.", async () => { const a = await api.addJob(text); setApp(a); open("job", a.id, null); })}>Check my match</button>
          <button className="link" onClick={() => api.samples().then((s) => setText(s.job), (e) => setError(messageOf(e)))}>Use the sample job</button>
        </div>
      </div>
      <section className="card">
        <h3 className="font-semibold">Your jobs</h3>
        {!jobs ? <p className="mt-2 text-sm text-quiet">Loading</p> : jobs.length === 0 ? <p className="mt-2 text-sm text-quiet">No jobs yet. Each one you add is kept here with its tailored versions.</p> : (
          <ul className="mt-2 divide-y divide-line">
            {jobs.map((j) => (
              <li key={j.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
                <div>
                  <button className="link text-base" onClick={() => open("job", j.id, null)}>{j.title}{j.company && `, ${j.company}`}</button>
                  <p className="text-sm text-quiet">Added {when(j.createdAt)}</p>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-sm">
                  {j.versions.map((v, i) => <button key={v.id} className="link" title={when(v.createdAt)} onClick={() => open("export", j.id, v.id)}>Version {i + 1}</button>)}
                  <button className="link" aria-label={`Delete ${j.title}`} onClick={() => { if (confirm(`Delete "${j.title}" and its ${j.versions.length} tailored version(s)?`)) void run("Deleting", async () => { await api.deleteJob(j.id); await load(); }); }}>Delete</button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

const STATUS: Record<Status, { label: string; look: string }> = {
  missing: { label: "Missing", look: "text-bad" },
  weak: { label: "Weak", look: "text-warn" },
  matched: { label: "Matched", look: "text-good" },
};

function GapCheck({ resume, facts, setFacts, app, setApp, open }: Props & { app: Application }) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [naming, setNaming] = useState<{ title: string; company: string } | null>(null);
  const score = useMemo(() => scoreResume(resume, app.job), [resume, app.job]);

  async function run(label: string, work: () => Promise<unknown>) {
    setBusy(label);
    setError("");
    try { await work(); } catch (e) { setError(messageOf(e)); } finally { setBusy(""); }
  }
  if (busy) return <Working label={busy} />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <button className="link" onClick={() => open("job", null, null)}>All jobs</button>
          {naming ? (
            <form className="mt-1 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void run("Saving", async () => { setApp(await api.editJob(app.id, naming)); setNaming(null); }); }}>
              <label className="text-sm text-quiet">Job title<input className="field" required value={naming.title} onChange={(e) => setNaming({ ...naming, title: e.target.value })} /></label>
              <label className="text-sm text-quiet">Company<input className="field" value={naming.company} onChange={(e) => setNaming({ ...naming, company: e.target.value })} /></label>
              <button className="btn">Save</button>
            </form>
          ) : (
            <h2 className="text-2xl font-semibold">{app.job.title}{app.job.company && `, ${app.job.company}`} <button className="link font-normal" onClick={() => setNaming({ title: app.job.title, company: app.job.company })}>Edit</button></h2>
          )}
        </div>
      </div>
      {error && <Notice tone="bad">{error}</Notice>}
      {app.warnings.length > 0 && <Notice tone="warn">{app.warnings.map((w) => <p key={w}>{w}</p>)}</Notice>}
      <div className="grid items-start gap-5 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-5 lg:order-1">
          {(["missing", "weak", "matched"] as const).map((s) => {
            const list = score.requirements.filter((r) => r.status === s);
            return list.length === 0 ? null : (
              <section key={s} className="card">
                <h3 className={`font-semibold ${STATUS[s].look}`}>{STATUS[s].label} ({list.length})</h3>
                {s === "missing" && <p className="text-sm text-quiet">Answer only for experience you really have. Anything you skip stays a gap.</p>}
                {s === "weak" && <p className="text-sm text-quiet">Tell the app where you used these, and it can write a bullet.</p>}
                <ul className="mt-2 divide-y divide-line">
                  {list.map((r) => <Row key={r.requirement.id} result={r} resume={resume} facts={facts} setFacts={setFacts} onRemove={() => run("Saving", async () => setApp(await api.editJob(app.id, { removeRequirement: r.requirement.id })))} />)}
                </ul>
              </section>
            );
          })}
        </div>
        <aside className="space-y-4 lg:sticky lg:top-4 lg:order-2">
          <ScorePanel score={score} />
          <button className="btn btn-main w-full" onClick={() => run("Tailoring your resume. This can take a few minutes.", async () => { const r = await api.tailor(app.id); setApp(r.application); open("review", app.id, r.versionId); })}>
            {app.versions.length ? "Tailor again" : "Tailor my resume"}
          </button>
          {app.versions.length > 0 && <p className="text-center"><button className="link" onClick={() => open("review", app.id, app.versions.at(-1)!.id)}>Open the latest version</button></p>}
        </aside>
      </div>
    </div>
  );
}

function Row({ result, resume, facts, setFacts, onRemove }: { result: RequirementResult; resume: Resume; facts: Fact[]; setFacts: (f: Fact[]) => void; onRemove: () => void }) {
  const { requirement: q, status, evidence } = result;
  const forms = formsOf(q.term, q.kind === "education" ? [] : q.variants);
  const answer = facts.find((f) => f.requirement === q.term || findForm(`${f.requirement} | ${f.text}`, forms));
  const askable = status !== "matched" && q.kind !== "education" && q.kind !== "certification";
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(answer?.text ?? "");
  const [entryId, setEntryId] = useState(answer?.entryId ?? "");
  const [error, setError] = useState("");
  const kind = { required: "Required", preferred: "Preferred", responsibility: "Duty", education: "Education", certification: "Certification" }[q.kind];

  async function save() {
    setError("");
    try {
      setFacts(await api.saveFact({ id: answer?.id, requirement: answer?.requirement ?? q.term, text, entryId: entryId || null }));
      setEditing(false);
    } catch (e) { setError(messageOf(e)); }
  }
  return (
    <li className="py-3 text-sm">
      <div className="flex items-start justify-between gap-4">
        <div>
          <span className="font-medium">{q.term}</span> <span className="text-quiet">{kind}</span>
          <p className="text-quiet">{evidence}</p>
          <details>
            <summary className="link">From the job description</summary>
            <p className="mt-1 text-quiet">{q.sentence || q.wording}</p>
            {q.variants.length > 0 && <p className="text-quiet">Also accepted: {q.variants.join(", ")}</p>}
            <button className="link" onClick={onRemove}>Not a real requirement, remove it</button>
          </details>
        </div>
        {askable && !editing && <button className="btn btn-small shrink-0" aria-label={`${answer ? "Edit answer" : "Answer"}: ${q.term}`} onClick={() => setEditing(true)}>{answer ? "Edit answer" : "Answer"}</button>}
      </div>
      {!askable && status !== "matched" && <p className="mt-1 text-quiet">If you have this, add it to your resume in step 1.</p>}
      {answer && !editing && askable && <p className="mt-1 text-good">Your answer will be used: {answer.text}</p>}
      {editing && (
        <form className="mt-2 space-y-2 rounded-md bg-paper p-3" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <label className="block">{status === "missing" ? "Do you have this experience? Describe it briefly." : "Where have you used this? Describe it briefly."}
            <textarea autoFocus className="field mt-1" value={text} onChange={(e) => setText(e.target.value)} />
          </label>
          <label className="block">Where was this?
            <select className="field mt-1" value={entryId} onChange={(e) => setEntryId(e.target.value)}>
              <option value="">Somewhere not on my resume</option>
              {resume.experience.map((e) => <option key={e.id} value={e.id}>{e.title}, {e.company}</option>)}
              {resume.projects.map((p) => <option key={p.id} value={p.id}>{p.name} (project)</option>)}
            </select>
          </label>
          {error && <Notice tone="bad">{error}</Notice>}
          <div className="flex gap-2">
            <button className="btn btn-main btn-small" disabled={!text.trim()}>Save answer</button>
            <button type="button" className="btn btn-small" onClick={() => setEditing(false)}>Skip</button>
          </div>
        </form>
      )}
    </li>
  );
}
