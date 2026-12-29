"use client";
import { diffWordsWithSpace } from "diff";
import { useEffect, useMemo, useRef, useState } from "react";
import { buildResume, isKept, originalLines } from "@/lib/core/changes";
import { checkContext, checkVersion, withoutFlagged, type Issue } from "@/lib/core/factcheck";
import { findGaps, TARGET, type Gap } from "@/lib/core/raise";
import { scoreResume } from "@/lib/core/score";
import type { Application, Change, Fact, Version } from "@/lib/core/types";
import { api, messageOf, when } from "./api";
import { Notice, ScorePanel } from "./ui";

const GAP: Record<Gap["state"], string> = { ready: "in your facts", place: "say which job or project", none: "not in your facts" };

type Props = { app: Application; version: Version; facts: Fact[]; setApp: (a: Application) => void; onRaise: (versionId: string) => void; go: (step: "job" | "review" | "export", vid?: string) => void };

export function ReviewStep({ app, version, facts, setApp, onRaise, go }: Props) {
  const [changes, setChanges] = useState(version.changes);
  const [saveState, setSaveState] = useState<"saved" | "saving" | "failed">("saved");
  const [error, setError] = useState("");
  const latest = useRef(changes);
  const pending = useRef<Promise<boolean>>(Promise.resolve(true));

  const current = useMemo(() => ({ ...version, changes }), [version, changes]);
  const original = useMemo(() => originalLines(version.base), [version.base]);
  const sources = useMemo(() => checkContext(version, app.job).sources, [version, app.job]);
  const issues = useMemo(() => checkVersion(current, app.job), [current, app.job]);
  const before = useMemo(() => scoreResume(version.base, app.job), [version.base, app.job]);
  const built = useMemo(() => buildResume(withoutFlagged(current, issues)), [current, issues]);
  const score = useMemo(() => scoreResume(built, app.job), [built, app.job]);
  const flagged = Object.keys(issues).length;
  const gaps = useMemo(() => findGaps({ base: version.base, facts }, built, score), [version.base, facts, built, score]);

  function save(next: Change[]) {
    setSaveState("saving");
    setApp({ ...app, versions: app.versions.map((v) => (v.id === version.id ? { ...v, changes: next } : v)) });
    pending.current = pending.current.then(async () => {
      try {
        await api.saveChanges(app.id, version.id, next);
        if (latest.current === next) { setSaveState("saved"); setError(""); }
        return true;
      } catch (e) {
        setSaveState("failed");
        setError(messageOf(e));
        return false;
      }
    });
  }
  function update(ids: string[], patch: (c: Change) => Partial<Change>) {
    const next = latest.current.map((c) => (ids.includes(c.id) ? { ...c, ...patch(c) } : c));
    latest.current = next;
    setChanges(next);
    save(next);
  }

  const groups = useMemo(() => {
    const { base } = version;
    const of = (section: Change["section"], entryId?: string) => changes.filter((c) => c.section === section && (!entryId || c.entryId === entryId));
    const projectIds = [...new Set(of("projects").map((c) => c.entryId!))];
    return [
      { title: "Headline", list: of("headline") },
      { title: "Summary", list: of("summary") },
      { title: "Skills", list: of("skills") },
      ...base.experience.map((e) => ({ title: `${e.title}, ${e.company}`, list: of("experience", e.id) })),
      ...projectIds.map((id) => ({ title: `Project: ${base.projects.find((p) => p.id === id)?.name}`, list: of("projects", id) })),
    ].filter((g) => g.list.some((c) => c.text !== "" || c.proposed));
  }, [changes, version]);
  const open = changes.filter((c) => c.state === "pending" && !isKept(c, original) && !issues[c.id]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold">Review the changes</h2>
          <p className="mt-1 text-quiet">{app.job.title}{app.job.company && `, ${app.job.company}`}. Your original is on the left and the new text on the right. Changes are used unless you reject them.</p>
        </div>
        {app.versions.length > 1 && (
          <label className="text-sm text-quiet">Version
            <select className="field" value={version.id} onChange={(e) => go("review", e.target.value)}>
              {app.versions.map((v, i) => <option key={v.id} value={v.id}>{i + 1}: {when(v.createdAt)}</option>)}
            </select>
          </label>
        )}
      </div>
      {flagged > 0
        ? <Notice tone="warn"><b className="font-semibold">{flagged} {flagged === 1 ? "line needs" : "lines need"} your attention.</b> Edit, reject or confirm each one before you export. Until then they do not count towards the score.</Notice>
        : <Notice tone="good">No line has an unconfirmed number, name or claim. Still read everything once: the check cannot judge plain wording.</Notice>}
      {error && <Notice tone="bad">Your last change was not saved. {error} <button className="link" onClick={() => save(latest.current)}>Try again</button></Notice>}

      <div className="grid items-start gap-5 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-5">
          {groups.map((g) => (
            <section key={g.title} className="card">
              <h3 className="font-semibold">{g.title}</h3>
              <ul className="divide-y divide-line">
                {g.list.filter((c) => c.text !== "" || c.proposed).map((c) => (
                  <ChangeRow key={c.id} change={c} original={original} issues={issues[c.id] ?? []} sourceText={c.sources.map((s) => sources.get(s)?.shown).filter((s): s is string => !!s)} unsourced={!c.sources.length || c.sources.some((s) => !sources.has(s))} onChange={(patch) => update([c.id], () => patch)} />
                ))}
              </ul>
            </section>
          ))}
        </div>
        <aside className="space-y-4 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto">
          <ScorePanel score={score} before={before} />
          <div className="flex flex-col gap-2">
            {score.total < TARGET && (
              <div>
                <button className="btn w-full" disabled={saveState === "failed"} onClick={async () => { if (await pending.current) onRaise(version.id); }}>Raise to {TARGET}+</button>
                <p className="mt-1 text-center text-xs text-quiet">Uses only facts you have given, and saves the result as a new version.</p>
              </div>
            )}
            <button className="btn btn-main" disabled={flagged > 0 || saveState === "failed"} onClick={async () => { if (await pending.current) go("export"); }}>Continue to export</button>
            {open.length > 0 && <button className="btn" onClick={() => update(open.map((c) => c.id), () => ({ state: "accepted" }))}>Accept {open.length} open {open.length === 1 ? "change" : "changes"}</button>}
            <p role="status" className="text-center text-xs text-quiet">{saveState === "saving" ? "Saving" : saveState === "saved" ? "All changes saved" : "Not saved"}</p>
          </div>
          {gaps.length > 0 && (
            <section className="card text-sm">
              <h3 className="font-semibold">What is missing</h3>
              <p className="text-quiet">Points each would add if a bullet fully showed it.</p>
              <ul className="mt-2 space-y-1.5">
                {gaps.map((g) => (
                  <li key={g.requirement.id} className="flex justify-between gap-3">
                    <span>{g.requirement.term} <span className="text-quiet">{GAP[g.state]}</span></span>
                    <span className="tabular-nums text-quiet">+{g.worth}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-quiet"><button className="link" onClick={() => go("job")}>Answer in the gap check</button> if you have done it, and choose where. Only an answer tied to a job or project can go in a bullet. If one is not really part of the job, remove it there.</p>
            </section>
          )}
          {version.questions.length > 0 && (
            <section className="card text-sm">
              <h3 className="font-semibold">Questions for you</h3>
              <p className="text-quiet">The answers could make a line stronger. Add them by editing the line, or in step 1 and tailor again.</p>
              <ul className="mt-2 list-disc space-y-1 pl-5">{version.questions.map((q) => <li key={q}>{q}</li>)}</ul>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}

function ChangeRow({ change: c, original, issues, sourceText, unsourced, onChange }: { change: Change; original: Map<string, string>; issues: Issue[]; sourceText: string[]; unsourced: boolean; onChange: (p: Partial<Change>) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const before = c.replaces.map((id) => original.get(id) ?? "").filter(Boolean).join("\n");
  const kept = isKept(c, original);
  const off = c.state === "rejected";
  const parts = useMemo(() => (before && c.text && !kept ? diffWordsWithSpace(before, c.text) : null), [before, c.text, kept]);
  const label = (c.text ?? before).slice(0, 60);

  if (kept && draft === null) {
    return (
      <li className="flex items-start justify-between gap-4 py-3 text-sm">
        <p>{c.text} <span className="text-quiet">(unchanged)</span></p>
        <button className="link shrink-0" aria-label={`Edit: ${label}`} onClick={() => setDraft(c.text)}>Edit</button>
      </li>
    );
  }
  return (
    <li className={`space-y-2 py-4 text-sm ${issues.length ? "border-l-4 border-l-warn pl-3" : ""}`} data-testid="change">
      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <p className="text-xs text-quiet">Original</p>
          {!before ? <p className="text-quiet">Nothing. This is a new line.</p>
            : <p className="whitespace-pre-line">{parts ? parts.filter((p) => !p.added).map((p, i) => p.removed ? <del key={i} className="bg-[#fbe3e1] decoration-bad/60">{p.value}</del> : <span key={i}>{p.value}</span>) : before}</p>}
        </div>
        <div className={off ? "opacity-60" : ""}>
          <p className="text-xs text-quiet">{off ? "New, not used" : "New"}</p>
          {draft !== null ? (
            <form onSubmit={(e) => { e.preventDefault(); onChange({ text: draft.trim(), state: "accepted", confirmedText: null }); setDraft(null); }}>
              <textarea autoFocus aria-label="New text" className="field" value={draft} onChange={(e) => setDraft(e.target.value)} />
              <div className="mt-2 flex gap-2">
                <button className="btn btn-main btn-small" disabled={!draft.trim()}>Save edit</button>
                <button type="button" className="btn btn-small" onClick={() => setDraft(null)}>Cancel</button>
              </div>
            </form>
          ) : c.text === null ? <p className="text-quiet">Left out</p>
            : <p>{parts ? parts.filter((p) => !p.removed).map((p, i) => p.added ? <ins key={i} className="bg-[#dcf0e4] no-underline">{p.value}</ins> : <span key={i}>{p.value}</span>) : <ins className="bg-[#dcf0e4] no-underline">{c.text}</ins>}</p>}
        </div>
      </div>
      {c.reason && <p className="text-quiet">Why: {c.reason}</p>}
      {sourceText.length > 0 && c.text !== null && (
        <details>
          <summary className="link">Based on {sourceText.length} {sourceText.length === 1 ? "fact" : "facts"}</summary>
          <ul className="mt-1 list-disc pl-5 text-quiet">{sourceText.map((s) => <li key={s}>{s}</li>)}</ul>
        </details>
      )}
      {off && c.text !== null && unsourced && c.text === c.proposed && <p className="text-warn">Turned off because it does not point to any fact you gave.</p>}
      {issues.map((i) => <p key={i.kind} className="text-warn">{i.message}</p>)}
      {draft === null && (
        <div className="flex flex-wrap gap-2">
          {issues.length > 0 && <button className="btn btn-small" aria-label={`This is true: ${label}`} onClick={() => onChange({ confirmedText: c.text, state: "accepted" })}>This is true</button>}
          {issues.length === 0 && <button className={`btn btn-small ${c.state === "accepted" ? "btn-on" : ""}`} aria-pressed={c.state === "accepted"} aria-label={`Accept: ${label}`} onClick={() => onChange({ state: "accepted" })}>Accept</button>}
          <button className={`btn btn-small ${off ? "btn-on" : ""}`} aria-pressed={off} aria-label={`Reject: ${label}`} onClick={() => onChange({ state: "rejected" })}>Reject</button>
          {c.text !== null && <button className="btn btn-small" aria-label={`Edit: ${label}`} onClick={() => setDraft(c.text)}>Edit</button>}
          {c.text !== c.proposed && <button className="btn btn-small" onClick={() => onChange({ text: c.proposed, state: "pending", confirmedText: null })}>Undo edit</button>}
        </div>
      )}
    </li>
  );
}
