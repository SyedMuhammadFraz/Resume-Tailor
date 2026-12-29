import { z } from "zod";
import { body, respond } from "@/lib/server/http";
import { foundJobs } from "@/lib/server/store";

export const PATCH = (req: Request, { params }: { params: Promise<{ id: string }> }) =>
  respond(async () => {
    const { hidden } = await body(req, z.object({ hidden: z.boolean() }));
    return foundJobs.patch((await params).id, (f) => ({ ...f, hidden }));
  });
