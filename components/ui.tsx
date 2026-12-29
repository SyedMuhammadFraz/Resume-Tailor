"use client";
import { useEffect, useState, type ReactNode } from "react";
import type { Score } from "@/lib/core/score";

export function Notice({ tone = "info", children }: { tone?: "info" | "warn" | "bad" | "good"; children: ReactNode }) {
  const look = { info: "border-line bg-white", warn: "border-warn/40 bg-[#fdf6ea] text-warn", bad: "border-bad/40 bg-[#fcf0ef] text-bad", good: "border-good/40 bg-[#eef7f1] text-good" }[tone];
  return <div role={tone === "bad" ? "alert" : undefined} className={`rounded-md border px-4 py-3 text-sm ${look}`}>{children}</div>;
}

export function Working({ label }: { label: string }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="card flex items-center gap-3">
      <span aria-hidden className="spin inline-block size-5 rounded-full border-2 border-line border-t-brand" />
      <p><span role="status">{label}</span> <span className="tabular-nums text-quiet">{seconds}s</span></p>
    </div>
  );
}

export function ScorePanel({ score, before }: { score: Score; before?: Score }) {
  return (
    <section className="card" aria-label="Estimated match score">
      <h2 className="text-sm font-medium text-quiet">Estimated match score</h2>
      <p className="mt-1 flex items-baseline gap-2">
        <span data-testid="score" className="text-4xl font-semibold tabular-nums">{score.total}</span>
        <span className="text-quiet">of 100{before && `, was ${before.total}`}</span>
      </p>
      <ul className="mt-4 space-y-3">
        {score.categories.map((c) => (
          <li key={c.key} className="text-sm">
            <div className="flex justify-between gap-3">
              <span>{c.label}</span>
              <span className="tabular-nums text-quiet">{c.active ? `${c.points} / ${c.max}` : "not mentioned"}</span>
            </div>
            {c.active && (
              <div aria-hidden className="mt-1 h-1.5 overflow-hidden rounded-full bg-line">
                <div className="h-full bg-brand" style={{ width: `${c.max ? (c.points / c.max) * 100 : 0}%` }} />
              </div>
            )}
            {c.tips.length > 0 && (
              <details className="mt-1">
                <summary className="link">What would raise this ({c.tips.length})</summary>
                <ul className="mt-1 list-disc space-y-1 pl-5 text-quiet">{c.tips.map((t) => <li key={t}>{t}</li>)}</ul>
              </details>
            )}
          </li>
        ))}
      </ul>
      <p className="mt-4 border-t border-line pt-3 text-xs text-quiet">
        This is an estimate of how well your resume covers this job description. Every ATS works differently, and none shares a universal score.
      </p>
    </section>
  );
}
