"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Application, Fact, Resume } from "@/lib/core/types";
import { api, messageOf } from "./api";
import { ExportStep } from "./ExportStep";
import { JobStep } from "./JobStep";
import { ResumeStep } from "./ResumeStep";
import { ReviewStep } from "./ReviewStep";
import { Notice, Working } from "./ui";

const STEPS = ["resume", "job", "review", "export"] as const;
type Step = (typeof STEPS)[number];
const LABEL: Record<Step, string> = { resume: "Resume", job: "Job", review: "Review", export: "Export" };
type Place = { step: Step; jobId: string | null; versionId: string | null };

function readPlace(): Place | null {
  const [step, jobId, versionId] = location.hash.slice(1).split("/");
  return STEPS.includes(step as Step) ? { step: step as Step, jobId: jobId || null, versionId: versionId || null } : null;
}

export function App() {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [resume, setResume] = useState<Resume | null>(null);
  const [facts, setFacts] = useState<Fact[]>([]);
  const [hasClaude, setHasClaude] = useState(true);
  const [place, setPlace] = useState<Place>({ step: "resume", jobId: null, versionId: null });
  const [app, setApp] = useState<Application | null>(null);
  const [jobError, setJobError] = useState("");
  const main = useRef<HTMLElement>(null);

  const load = useCallback(async () => {
    setError("");
    try {
      const s = await api.start();
      setResume(s.resume);
      setFacts(s.facts);
      setHasClaude(!!s.claude);
      setPlace(readPlace() ?? { step: s.resume ? "job" : "resume", jobId: null, versionId: null });
      setReady(true);
    } catch (e) {
      setError(messageOf(e));
    }
  }, []);

  useEffect(() => {
    void load();
    const onHash = () => { const p = readPlace(); if (p) setPlace(p); };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [load]);

  // The address bar holds the current place, so reload and Back work.
  useEffect(() => {
    if (!place.jobId) { setApp(null); setJobError(""); return; }
    if (app?.id === place.jobId) return;
    let live = true;
    setApp(null);
    setJobError("");
    api.job(place.jobId).then((a) => live && setApp(a), (e) => live && setJobError(messageOf(e)));
    return () => { live = false; };
  }, [place.jobId, app?.id]);

  const go = (step: Step, jobId: string | null = place.jobId, versionId: string | null = place.versionId) => {
    location.hash = [step, jobId, jobId && versionId].filter(Boolean).join("/");
    window.scrollTo(0, 0);
    main.current?.focus({ preventScroll: true });
  };

  const version = app?.versions.find((v) => v.id === place.versionId) ?? app?.versions.at(-1) ?? null;
  const open: Record<Step, boolean> = { resume: true, job: !!resume, review: !!version, export: !!version };

  let content;
  if (!ready) content = error ? <Notice tone="bad">{error} <button className="link" onClick={load}>Try again</button></Notice> : <Working label="Loading your saved data" />;
  else if (place.step === "resume" || !resume) content = <ResumeStep resume={resume} facts={facts} setFacts={setFacts} onSaved={(r, f) => { setResume(r); setFacts(f); }} onNext={() => go("job")} />;
  else if (jobError) content = <Notice tone="bad">{jobError} <button className="link" onClick={() => go("job", null, null)}>Back to all jobs</button></Notice>;
  else if (place.jobId && !app) content = <Working label="Opening the job" />;
  else if (place.step === "job" || !app || !version)
    content = <JobStep key={app?.id ?? "list"} resume={resume} facts={facts} setFacts={setFacts} app={app} setApp={setApp} open={(step, id, vid) => go(step, id, vid)} />;
  else if (place.step === "review") content = <ReviewStep key={version.id} app={app} version={version} setApp={setApp} go={(step, vid) => go(step, app.id, vid ?? version.id)} />;
  else content = <ExportStep key={version.id} app={app} version={version} go={(step, vid) => go(step, app.id, vid ?? version.id)} />;

  return (
    <div className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 py-5">
        <h1 className="text-lg font-semibold">Resume Tailor</h1>
        <nav aria-label="Steps">
          <ol className="flex flex-wrap gap-1">
            {STEPS.map((s, i) => (
              <li key={s}>
                <button className={`btn btn-small ${place.step === s ? "btn-on" : "border-transparent bg-transparent"}`} aria-current={place.step === s ? "step" : undefined} disabled={!ready || !open[s]} onClick={() => go(s)}>
                  {i + 1}. {LABEL[s]}
                </button>
              </li>
            ))}
          </ol>
        </nav>
      </header>
      <main ref={main} tabIndex={-1} className="space-y-5 outline-none">
        {ready && !hasClaude && <Notice tone="warn">Claude Code was not found on this computer. Install it, sign in and restart the app. Until then you can fill in your resume by hand, but not read files or tailor.</Notice>}
        {content}
      </main>
      <footer className="mt-10 border-t border-line pt-4 text-xs text-quiet">
        Your resume, answers and job descriptions are sent to Claude when you read a file, add a job or tailor. Everything else stays in the <code>data</code> folder on this computer.
      </footer>
    </div>
  );
}
