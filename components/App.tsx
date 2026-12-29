"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { TARGET } from "@/lib/core/raise";
import type { Application, Fact, Resume } from "@/lib/core/types";
import { api, messageOf } from "./api";
import { buildVersion } from "./build";
import { ContactsStep } from "./ContactsStep";
import { ExportStep } from "./ExportStep";
import { FindStep } from "./FindStep";
import { JobStep } from "./JobStep";
import { ResumeStep } from "./ResumeStep";
import { ReviewStep } from "./ReviewStep";
import { Notice, Working } from "./ui";

const STEPS = ["resume", "job", "review", "export"] as const;
/** Pages beside the four steps. */
const PAGES = ["find", "contacts"] as const;
type Step = (typeof STEPS)[number] | (typeof PAGES)[number];
const LABEL: Record<Step, string> = { resume: "Resume", job: "Job", review: "Review", export: "Export", find: "Find jobs", contacts: "Contacts" };
type Place = { step: Step; jobId: string | null; versionId: string | null };

function readPlace(): Place | null {
  const [step, jobId, versionId] = location.hash.slice(1).split("/");
  return ([...STEPS, ...PAGES] as string[]).includes(step) ? { step: step as Step, jobId: jobId || null, versionId: versionId || null } : null;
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
  const [raising, setRaising] = useState("");
  const [raised, setRaised] = useState<{ versionId: string | null; tone: "good" | "info" | "bad"; text: string } | null>(null);
  const [writeTo, setWriteTo] = useState<{ contactId: string; foundId: string } | null>(null);
  const [searched, setSearched] = useState(false);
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

  // Once opened, Find jobs stays in the page out of sight, so a search or a CV in progress is not lost by looking at another page.
  useEffect(() => { if (place.step === "find") setSearched(true); }, [place.step]);

  const go = (step: Step, jobId: string | null = place.jobId, versionId: string | null = place.versionId) => {
    location.hash = [step, jobId, jobId && versionId].filter(Boolean).join("/");
    window.scrollTo(0, 0);
    main.current?.focus({ preventScroll: true });
  };

  /** Lives here because each pass opens a new version. */
  async function raise(from: string | null) {
    if (!app || !resume) return;
    setRaised(null);
    const { app: latest, versionId: vid, start, end, worse, stuck, problem } = await buildVersion(app, resume, from, setRaising);
    setRaising("");
    setApp(latest);
    // A new start from the current resume can come out lower. The better one is opened, and both are kept.
    const moved = worse ? `A new version from your current resume scored ${end}, so this one with ${start} is still your best. Both are kept.`
      : end > start ? `Your score went from ${start} to ${end}.` : `Your score is still ${end}.`;
    setRaised({
      versionId: vid,
      tone: problem ? "bad" : end >= TARGET ? "good" : "info",
      text: problem ? `${moved} It stopped early: ${problem}`
        : end >= TARGET ? `${moved} Read the new lines before you send it.`
        : stuck ? `${moved} Another pass did not raise it with the facts you have given. The list of what is missing shows what each gap is worth. Answer the ones you have really done, then raise it again.`
        : `${moved} You can raise it again, or answer more of the gaps first.`,
    });
    if (vid) go("review", app.id, vid);
  }

  const version = app?.versions.find((v) => v.id === place.versionId) ?? app?.versions.at(-1) ?? null;
  const open: Record<Step, boolean> = { resume: true, job: !!resume, review: !!version, export: !!version, find: !!resume, contacts: !!resume };
  const tab = (s: Step, label: string) => (
    <li key={s}>
      <button className={`btn btn-small ${place.step === s ? "btn-on" : "border-transparent bg-transparent"}`} aria-current={place.step === s ? (PAGES.includes(s as never) ? "page" : "step") : undefined} disabled={!ready || !open[s] || !!raising} onClick={() => { setWriteTo(null); go(s); }}>{label}</button>
    </li>
  );

  let content;
  if (!ready) content = error ? <Notice tone="bad">{error} <button className="link" onClick={load}>Try again</button></Notice> : <Working label="Loading your saved data" />;
  else if (raising) content = <Working label={raising} />;
  else if (place.step === "resume" || !resume) content = <ResumeStep resume={resume} facts={facts} setFacts={setFacts} onSaved={(r, f) => { setResume(r); setFacts(f); }} onNext={() => go("job")} />;
  else if (place.step === "find") content = null; // below, because it stays when you leave it
  else if (place.step === "contacts") content = <ContactsStep focus={writeTo} />;
  else if (jobError) content = <Notice tone="bad">{jobError} <button className="link" onClick={() => go("job", null, null)}>Back to all jobs</button></Notice>;
  else if (place.jobId && !app) content = <Working label="Opening the job" />;
  else if (place.step === "job" || !app || !version)
    content = <JobStep key={app?.id ?? "list"} resume={resume} facts={facts} setFacts={setFacts} app={app} setApp={setApp} onRaise={raise} open={(step, id, vid) => go(step, id, vid)} />;
  else if (place.step === "review") content = <ReviewStep key={version.id} app={app} version={version} facts={facts} setApp={setApp} onRaise={raise} go={(step, vid) => go(step, app.id, vid ?? version.id)} />;
  else content = <ExportStep key={version.id} app={app} version={version} go={(step, vid) => go(step, app.id, vid ?? version.id)} />;

  return (
    <div className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 py-5">
        <h1 className="text-lg font-semibold">Resume Tailor</h1>
        <nav aria-label="Steps">
          <ol className="flex flex-wrap gap-1">
            {STEPS.map((s, i) => tab(s, `${i + 1}. ${LABEL[s]}`))}
            <li aria-hidden className="mx-1 self-center text-line">|</li>
            {PAGES.map((s) => tab(s, LABEL[s]))}
          </ol>
        </nav>
      </header>
      <main ref={main} tabIndex={-1} className="space-y-5 outline-none">
        {ready && !hasClaude && <Notice tone="warn">Claude Code was not found on this computer. Install it, sign in and restart the app. Until then you can fill in your resume by hand, but not read files or tailor.</Notice>}
        {raised && !raising && (raised.versionId ? place.step === "review" && version?.id === raised.versionId : place.step === "job" && !!app) && <Notice tone={raised.tone}>{raised.text}</Notice>}
        {content}
        {ready && resume && searched && (
          <div hidden={place.step !== "find" || !!raising}>
            <FindStep active={place.step === "find"} resume={resume} facts={facts}
              onApp={(a) => setApp((now) => (now?.id === a.id ? a : now))}
              onOpen={(step, a, vid) => { setApp(a); go(step, a.id, vid); }}
              onEmail={(contactId, foundId) => { setWriteTo({ contactId, foundId }); go("contacts"); }} />
          </div>
        )}
      </main>
      <footer className="mt-10 border-t border-line pt-4 text-xs text-quiet">
        Your resume, answers and job descriptions are sent to Claude when you read a file, add a job, tailor, raise a score or write an email. A job search sends Claude nothing, unless you tick the web search, which sends only the roles, places and years. Everything else stays in the <code>data</code> folder on this computer.
      </footer>
    </div>
  );
}
