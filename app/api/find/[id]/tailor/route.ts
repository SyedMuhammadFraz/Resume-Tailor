import { UserError } from "@/lib/server/errors";
import { respond } from "@/lib/server/http";
import { createApplication, foundJobs, getApplication, newId } from "@/lib/server/store";

/** Puts a found job on the job list, ready to tailor. Its requirements were read already, so Claude is not needed. */
export const POST = (_: Request, { params }: { params: Promise<{ id: string }> }) =>
  respond(async () => {
    const f = await foundJobs.get((await params).id);
    const existing = f.applicationId ? await getApplication(f.applicationId).catch(() => null) : null;
    if (existing) return existing;
    if (!f.job) throw new UserError("This post has not been read yet. Open it and paste the text on the Job page instead.");
    const application = { id: newId(), createdAt: new Date().toISOString(), job: f.job, warnings: [], versions: [] };
    await createApplication(application);
    await foundJobs.patch(f.id, (x) => ({ ...x, applicationId: application.id }));
    return application;
  });
