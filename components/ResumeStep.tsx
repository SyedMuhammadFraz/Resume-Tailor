"use client";
import { useEffect, useState } from "react";
import { emptyResume, type Fact, type Resume } from "@/lib/core/types";
import { api, messageOf } from "./api";
import { ResumeForm } from "./ResumeForm";
import { Notice, Working } from "./ui";

type Props = { resume: Resume | null; facts: Fact[]; setFacts: (f: Fact[]) => void; onSaved: (r: Resume, f: Fact[]) => void; onNext: () => void };

export function ResumeStep({ resume, facts, setFacts, onSaved, onNext }: Props) {
  const [draft, setDraft] = useState<Resume | null>(resume);
  const [adding, setAdding] = useState(!resume);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const dirty = !!draft && draft !== resume && !adding;

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  async function run(label: string, work: () => Promise<void>) {
    setBusy(label);
    setError("");
    try { await work(); } catch (e) { setError(messageOf(e)); } finally { setBusy(""); }
  }
  const read = (key: "file" | "text", value: File | string) =>
    run("Reading your resume. This can take a minute.", async () => {
      const form = new FormData();
      form.set(key, value);
      const r = await api.parseResume(form);
      setDraft(r.resume);
      setWarnings(r.warnings);
      setSaved(false);
      setAdding(false);
    });
  const save = (next: boolean) =>
    run("Saving", async () => {
      const r = await api.saveResume(draft!);
      onSaved(r.resume, r.facts);
      setDraft(r.resume);
      setWarnings([]);
      setSaved(true);
      if (next) onNext();
    });

  if (busy && busy !== "Saving") return <Working label={busy} />;

  if (adding || !draft) {
    return (
      <div className="space-y-5">
        <div>
          <h2 className="text-2xl font-semibold">Add your resume</h2>
          <p className="mt-1 text-quiet">You can check and fix everything before it is saved. Tailoring never changes this master copy.</p>
        </div>
        {error && <Notice tone="bad">{error}</Notice>}
        <div className="card space-y-3">
          <label htmlFor="file" className="block font-medium">Upload a PDF or DOCX</label>
          <input id="file" type="file" accept=".pdf,.docx" className="field cursor-pointer" onChange={(e) => { const f = e.target.files?.[0]; if (f) void read("file", f); }} />
        </div>
        <div className="card space-y-3">
          <label htmlFor="paste" className="block font-medium">Or paste the text</label>
          <textarea id="paste" className="field max-h-96 min-h-40" value={text} onChange={(e) => setText(e.target.value)} />
          <div className="flex flex-wrap items-center gap-3">
            <button className="btn btn-main" disabled={!text.trim()} onClick={() => read("text", text)}>Read this text</button>
            <button className="link" onClick={() => run("Loading the sample", async () => setText((await api.samples()).resume))}>Use the sample resume</button>
          </div>
        </div>
        <div className="flex flex-wrap gap-4">
          <button className="link" onClick={() => { setDraft(emptyResume()); setWarnings([]); setSaved(false); setAdding(false); }}>Fill it in by hand</button>
          {resume && <button className="link" onClick={() => { setDraft(resume); setAdding(false); setError(""); }}>Keep my saved resume</button>}
        </div>
      </div>
    );
  }

  const linked = (f: Fact) => [...draft.experience.map((e) => ({ id: e.id, name: `${e.title}, ${e.company}` })), ...draft.projects.map((p) => ({ id: p.id, name: p.name }))].find((e) => e.id === f.entryId)?.name;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold">Your master resume</h2>
          <p className="mt-1 max-w-prose text-quiet">Every tailored version is built from this, so make sure it is correct and complete.</p>
        </div>
        <button className="btn" onClick={() => { setAdding(true); setSaved(false); }}>Upload a different resume</button>
      </div>
      {warnings.length > 0 && (
        <Notice tone="warn">
          <p className="font-medium">Check these against your original. They are not word for word what it says:</p>
          <ul className="mt-1 list-disc pl-5">{warnings.map((w) => <li key={w}>{w}</li>)}</ul>
        </Notice>
      )}
      <ResumeForm value={draft} onChange={(r) => { setDraft(r); setSaved(false); }} />
      {facts.length > 0 && (
        <section className="card">
          <h3 className="font-semibold">Confirmed answers</h3>
          <p className="text-sm text-quiet">What you told the app in earlier gap checks. Used for every job.</p>
          <ul className="mt-3 divide-y divide-line">
            {facts.map((f) => (
              <li key={f.id} className="flex items-start justify-between gap-4 py-2 text-sm">
                <div><b className="font-medium">{f.requirement}</b>: {f.text}<div className="text-quiet">{linked(f) ?? "Not linked to a job"}</div></div>
                <button className="link shrink-0" aria-label={`Delete answer about ${f.requirement}`} onClick={() => run("Saving", async () => setFacts(await api.deleteFact(f.id)))}>Delete</button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="sticky bottom-0 -mx-4 flex flex-wrap items-center gap-3 border-t border-line bg-paper px-4 py-3 sm:mx-0 sm:px-0">
        <button className="btn btn-main" disabled={!!busy || !draft.contact.name.trim()} onClick={() => save(true)}>Save and continue</button>
        <button className="btn" disabled={!!busy || !draft.contact.name.trim()} onClick={() => save(false)}>Save</button>
        <span role="status" className="text-sm text-quiet">{!draft.contact.name.trim() ? "Add your name to save." : saved ? "Saved" : dirty ? "Not saved yet" : ""}</span>
        {error && <div className="w-full"><Notice tone="bad">{error}</Notice></div>}
      </div>
    </div>
  );
}
