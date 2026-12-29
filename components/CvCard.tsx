"use client";
import { useMemo, useState, type ReactNode } from "react";
import { buildResume } from "@/lib/core/changes";
import { withoutFlagged } from "@/lib/core/factcheck";
import type { FoundJob } from "@/lib/core/find";
import { findGaps, scoreVersion, TARGET } from "@/lib/core/raise";
import type { Application, Change, Fact } from "@/lib/core/types";
import { api, messageOf } from "./api";
import { Notice, Working } from "./ui";

export type Making = { busy: string; problem: string };
type Props = {
  job: FoundJob;
  /** The CVs made for this job. null: none yet. undefined: still loading. */
  app: Application | null | undefined;
  making?: Making;
  facts: Fact[];
  mainScore: number | null;
  onMake: (pasted?: string) => void;
  /** Has Claude read the post, for the exact score only. */
  onScore: () => void;
  onChange: (a: Application) => void;
  onOpen: (step: "job" | "review" | "export", versionId: string | null) => void;
  /** Other buttons of the job, shown in the same row. */
  children: ReactNode;
};

/** Makes the CV for one found job without leaving the list: create, settle doubtful lines, raise, download. */
export function CvCard({ job, app, making, facts, mainScore, onMake, onScore, onChange, onOpen, children }: Props) {
  const version = app?.versions.at(-1);
  const canRead = !!job.job || job.text.length >= 300;
  return (
    <div className="mt-2 space-y-2 text-sm">
      {making?.problem && <Notice tone="bad">{making.problem}</Notice>}
      {making?.busy ? <Working label={making.busy} /> : version && <Ready app={app!} facts={facts} mainScore={mainScore} onMake={() => onMake()} onChange={onChange} onOpen={onOpen} title={job.title} />}
      <div className="flex flex-wrap items-center gap-2">
        {!making?.busy && !version && app !== undefined && canRead && <button className="btn btn-main btn-small" aria-label={`Create CV for ${job.title}`} onClick={() => onMake()}>Create CV</button>}
        {!canRead && <a className="btn btn-small" href={job.url} target="_blank" rel="noopener noreferrer">Open the post</a>}
        {children}
        {!making?.busy && !version && canRead && !job.job && <button className="link" aria-label={`Exact score for ${job.title}`} onClick={onScore}>Exact score</button>}
        {!making?.busy && !version && job.job && <button className="link" aria-label={`Answer the gaps for ${job.title} first`} onClick={() => onOpen("job", null)}>Answer the gaps first</button>}
      </div>
      {!canRead && !making?.busy && !version && <Paste onMake={onMake} title={job.title} />}
    </div>
  );
}

function Paste({ title, onMake }: { title: string; onMake: (text: string) => void }) {
  const [text, setText] = useState("");
  const short = text.trim().length < 300;
  return (
    <details>
      <summary className="link">Paste the post to create a CV</summary>
      <form className="mt-2 space-y-2" onSubmit={(e) => { e.preventDefault(); onMake(text); }}>
        <textarea className="field max-h-72 min-h-28" aria-label={`Text of the post: ${title}`} value={text} onChange={(e) => setText(e.target.value)} />
        <button className="btn btn-main btn-small" disabled={short}>Create CV</button>
        {!!text.trim() && short && <p className="text-quiet">Paste the whole post, with its requirements.</p>}
      </form>
    </details>
  );
}

function Ready({ app, facts, mainScore, title, onMake, onChange, onOpen }: Pick<Props, "facts" | "mainScore" | "onChange" | "onOpen"> & { app: Application; title: string; onMake: () => void }) {
  const version = app.versions.at(-1)!;
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const { score, issues, flagged } = useMemo(() => scoreVersion(version, app.job), [version, app.job]);
  const gaps = useMemo(() => findGaps({ base: version.base, facts }, buildResume(withoutFlagged(version, issues)), score).slice(0, 5), [version, facts, issues, score]);
  const better = useMemo(() => app.versions.slice(0, -1).map((v) => ({ v, total: scoreVersion(v, app.job).score.total })).filter((x) => x.total > score.total).sort((a, b) => b.total - a.total)[0], [app, score.total]);
  const doubtful = version.changes.filter((c) => issues[c.id]);
  const file = (query: string) => `/api/jobs/${app.id}/versions/${version.id}/export?${query}`;
  const off = flagged ? "pointer-events-none opacity-50" : "";
  const link = (query: string) => ({ href: flagged ? undefined : file(query), "aria-disabled": flagged > 0 });

  async function decide(c: Change, patch: Partial<Change>) {
    setError("");
    setSaving(true);
    const changes = version.changes.map((x) => (x.id === c.id ? { ...x, ...patch } : x));
    try {
      await api.saveChanges(app.id, version.id, changes);
      onChange({ ...app, versions: app.versions.map((v) => (v.id === version.id ? { ...v, changes } : v)) });
    } catch (e) { setError(messageOf(e)); }
    setSaving(false);
  }
  return (
    <div className="space-y-2 rounded-md bg-paper p-3" role="group" aria-label={`CV for ${title}`}>
      <p><b className="font-semibold">Your CV for this job scores {score.total}.</b>{mainScore !== null && <span className="text-quiet"> Your main resume scores {mainScore}.</span>}{better && <span className="text-quiet"> An earlier version scores {better.total}. <button className="link" onClick={() => onOpen("export", better.v.id)}>Open it</button></span>}</p>
      {error && <Notice tone="bad">Not saved. {error}</Notice>}
      {doubtful.length > 0 && (
        <Notice tone="warn">
          <b className="font-semibold">{flagged === 1 ? "One line needs" : `${flagged} lines need`} your answer before you can download it.</b>
          <ul className="mt-1 space-y-2">{doubtful.map((c) => (
            <li key={c.id}>
              <p className="text-ink">{c.text}</p>
              <p>{issues[c.id].map((i) => i.message).join(" ")}</p>
              <div className="mt-1 flex gap-2">
                <button className="btn btn-small" disabled={saving} aria-label={`This is true: ${c.text?.slice(0, 60)}`} onClick={() => decide(c, { confirmedText: c.text, state: "accepted" })}>This is true</button>
                <button className="btn btn-small" disabled={saving} aria-label={`Do not use: ${c.text?.slice(0, 60)}`} onClick={() => decide(c, { state: "rejected" })}>Do not use it</button>
              </div>
            </li>
          ))}</ul>
        </Notice>
      )}
      {score.total < TARGET && gaps.length > 0 && <p className="text-quiet">Not fully shown: {gaps.map((g) => `${g.requirement.term} (+${g.worth})`).join(", ")}. <button className="link" onClick={() => onOpen("job", version.id)}>Answer the ones you have done</button>, then raise it.</p>}
      <div className="flex flex-wrap items-center gap-2">
        <a className={`btn btn-main btn-small ${off}`} {...link("format=pdf")} download>Download PDF</a>
        <a className={`btn btn-small ${off}`} {...link("format=docx")} download>Word</a>
        <a className={`btn btn-small ${off}`} {...link("format=pdf&view")} target="_blank" rel="noopener noreferrer">Preview</a>
        {score.total < TARGET && <button className="btn btn-small" aria-label={`Raise the CV for ${title} to ${TARGET}+`} onClick={onMake}>Raise to {TARGET}+</button>}
        <button className="link" aria-label={`Read or edit the CV for ${title}`} onClick={() => onOpen("review", version.id)}>Read or edit it</button>
      </div>
      <p className="text-xs text-quiet">Made only from facts you gave. Read it once before you send it.</p>
    </div>
  );
}
