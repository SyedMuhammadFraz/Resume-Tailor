import { z } from "zod";
import { body, respond } from "@/lib/server/http";
import { createApplication, listApplications, newId } from "@/lib/server/store";
import { parseJob } from "@/lib/server/tasks";

export const dynamic = "force-dynamic";

export const GET = () =>
  respond(async () =>
    (await listApplications()).map((a) => ({ id: a.id, createdAt: a.createdAt, title: a.job.title, company: a.job.company, versions: a.versions.map((v) => ({ id: v.id, createdAt: v.createdAt })) })));

export const POST = (req: Request) =>
  respond(async () => {
    const { text } = await body(req, z.object({ text: z.string() }));
    const { job, warnings } = await parseJob(text);
    const application = { id: newId(), createdAt: new Date().toISOString(), job, warnings, versions: [] };
    await createApplication(application);
    return application;
  });
