import { findDuplicateId } from "@/lib/core/changes";
import { ResumeSchema } from "@/lib/core/types";
import { claudeSource } from "@/lib/server/claude";
import { UserError } from "@/lib/server/errors";
import { body, respond } from "@/lib/server/http";
import { getFacts, getMaster, saveMaster, updateFacts } from "@/lib/server/store";

export const dynamic = "force-dynamic";

export const GET = () => respond(async () => ({ resume: await getMaster(), facts: await getFacts(), claude: claudeSource() }));

export const PUT = (req: Request) =>
  respond(async () => {
    const resume = await body(req, ResumeSchema);
    if (findDuplicateId(resume)) throw new UserError("Two lines share an ID. Reload the page and try again.");
    await saveMaster(resume);
    // An answer linked to a job that was removed stays, but no longer belongs to a job.
    const entries = new Set([...resume.experience, ...resume.projects].map((e) => e.id));
    const facts = await updateFacts((all) => all.map((f) => (f.entryId && !entries.has(f.entryId) ? { ...f, entryId: null } : f)));
    return { resume, facts };
  });
