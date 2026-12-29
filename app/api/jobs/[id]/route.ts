import { z } from "zod";
import { body, respond } from "@/lib/server/http";
import { deleteApplication, getApplication, updateApplication } from "@/lib/server/store";

type Ctx = { params: Promise<{ id: string }> };

const Patch = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  company: z.string().max(200).optional(),
  removeRequirement: z.string().optional(),
});

export const GET = (_: Request, { params }: Ctx) => respond(async () => getApplication((await params).id));

export const PATCH = (req: Request, { params }: Ctx) =>
  respond(async () => {
    const { removeRequirement, ...edit } = await body(req, Patch);
    return updateApplication((await params).id, (a) => ({
      ...a,
      job: { ...a.job, ...edit, requirements: a.job.requirements.filter((r) => r.id !== removeRequirement) },
    }));
  });

export const DELETE = (_: Request, { params }: Ctx) => respond(async () => deleteApplication((await params).id));
