import { isOutdated, MAX_ROUNDS, scoreVersion, TARGET } from "@/lib/core/raise";
import { scoreResume } from "@/lib/core/score";
import type { Application, Resume } from "@/lib/core/types";
import { api, messageOf } from "./api";

export type Built = {
  app: Application;
  /** The version to open: the better one if a fresh start came out lower. */
  versionId: string | null;
  start: number;
  end: number;
  worse: boolean;
  /** The last pass could not raise the score with the facts given. */
  stuck: boolean;
  problem: string;
};

/** Tailors first if there is no version yet or it is outdated, then improves it a few times. What was finished is kept if a later pass fails. */
export async function buildVersion(app: Application, resume: Resume, from: string | null, say: (label: string) => void): Promise<Built> {
  let latest = app;
  const earlier = app.versions.find((v) => v.id === from);
  let vid = earlier && !isOutdated(earlier, resume) ? from : null;
  let problem = "";
  let stuck = false;
  const now = () => scoreVersion(latest.versions.find((v) => v.id === vid)!, latest.job);
  const start = earlier ? scoreVersion(earlier, app.job).score.total : scoreResume(resume, app.job).total;
  try {
    if (!vid) {
      say("Tailoring your resume. This can take a few minutes.");
      const r = await api.tailor(app.id);
      latest = r.application;
      vid = r.versionId;
    }
    for (let round = 1; round <= MAX_ROUNDS && !stuck; round++) {
      const { score, flagged } = now();
      if (score.total >= TARGET && !flagged) break;
      say(`Raising your score with the facts you gave. It is ${score.total} now. Pass ${round} of up to ${MAX_ROUNDS}, about a minute each.`);
      const r = await api.raise(app.id, vid, vid !== from);
      latest = r.application;
      vid = r.versionId;
      stuck = !r.improved;
    }
  } catch (e) {
    problem = messageOf(e);
  }
  const end = vid ? now().score.total : start;
  const worse = !!from && vid !== from && end < start;
  return { app: latest, versionId: worse ? from : vid, start, end, worse, stuck, problem };
}
