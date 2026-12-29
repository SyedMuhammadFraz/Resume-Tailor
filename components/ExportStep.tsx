"use client";
import { useEffect, useMemo, useState } from "react";
import { buildResume } from "@/lib/core/changes";
import { totalYears } from "@/lib/core/dates";
import { fileName } from "@/lib/core/layout";
import { scoreResume } from "@/lib/core/score";
import type { Application, Version } from "@/lib/core/types";
import { messageOf, when } from "./api";
import { Notice, Working } from "./ui";

type Props = { app: Application; version: Version; go: (step: "job" | "review" | "export", vid?: string) => void };

export function ExportStep({ app, version, go }: Props) {
  const url = `/api/jobs/${app.id}/versions/${version.id}/export`;
  const [preview, setPreview] = useState<{ src: string; pages: number } | null>(null);
  const [error, setError] = useState("");
  const [blocked, setBlocked] = useState(false);
  const resume = useMemo(() => buildResume(version), [version]);
  const score = useMemo(() => scoreResume(resume, app.job).total, [resume, app.job]);
  const name = fileName(resume.contact.name, app.job.title, app.job.company);
  const target = totalYears(version.base.experience, app.job.asOf) < 10 ? 1 : 2;

  useEffect(() => {
    let src = "";
    let live = true;
    (async () => {
      try {
        const res = await fetch(`${url}?format=pdf&view`);
        if (!res.ok) {
          if (live) setBlocked(res.status !== 422); // 422: only the PDF font is the problem
          throw new Error((await res.json()).error);
        }
        const blob = await res.blob();
        if (!live) return;
        src = URL.createObjectURL(blob);
        setPreview({ src, pages: Number(res.headers.get("X-Page-Count")) });
      } catch (e) {
        if (live) setError(messageOf(e));
      }
    })();
    return () => { live = false; if (src) URL.revokeObjectURL(src); };
  }, [url]);

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-2xl font-semibold">Download your resume</h2>
        <p className="mt-1 text-quiet">{app.job.title}{app.job.company && `, ${app.job.company}`}. Estimated match score {score} of 100.</p>
      </div>
      {error && <Notice tone="bad">{error} <button className="link" onClick={() => go("review")}>Back to review</button></Notice>}
      {preview && preview.pages > target && <Notice tone="warn">This is {preview.pages} pages. Aim for {target === 1 ? "one page" : "two pages at most"}. Go back to review and reject or shorten the least useful lines.</Notice>}
      <div className="grid items-start gap-5 lg:grid-cols-[20rem_1fr]">
        <div className="card space-y-3">
          {/* DOCX can still work when the PDF font lacks a character, so the two are independent. */}
          <a className={`btn btn-main w-full ${preview ? "" : "pointer-events-none opacity-50"}`} aria-disabled={!preview} href={preview ? `${url}?format=pdf` : undefined} download>Download PDF</a>
          <a className={`btn w-full ${blocked ? "pointer-events-none opacity-50" : ""}`} aria-disabled={blocked} href={blocked ? undefined : `${url}?format=docx`} download>Download DOCX</a>
          <p className="text-sm break-words text-quiet">File name: {name}</p>
          <div className="border-t border-line pt-3 text-sm">
            <h3 className="font-semibold">Versions for this job</h3>
            <ul className="mt-1 space-y-1">
              {app.versions.map((v, i) => <li key={v.id}>{v.id === version.id ? <span>Version {i + 1}, {when(v.createdAt)} (this one)</span> : <button className="link" onClick={() => go("export", v.id)}>Version {i + 1}, {when(v.createdAt)}</button>}</li>)}
            </ul>
          </div>
        </div>
        {preview ? <iframe title="PDF preview" src={preview.src} className="h-[80vh] w-full rounded-lg border border-line bg-white" /> : !error && <Working label="Making the PDF" />}
      </div>
    </div>
  );
}
