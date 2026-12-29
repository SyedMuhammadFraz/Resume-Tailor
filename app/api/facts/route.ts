import { z } from "zod";
import { UserError } from "@/lib/server/errors";
import { body, respond } from "@/lib/server/http";
import { getMaster, newId, updateFacts } from "@/lib/server/store";

const Input = z.object({ id: z.string().optional(), requirement: z.string().max(1000), text: z.string().trim().min(1, "write a short answer").max(3000), entryId: z.string().nullable() });

export const POST = (req: Request) =>
  respond(async () => {
    const input = await body(req, Input);
    if (/^(no|nope|none|never|not really|n\/?a)\b[.!]?\s*$/i.test(input.text)) throw new UserError("Leave it unanswered if you do not have this experience. It will stay on your list of gaps.");
    if (input.entryId) {
      const r = await getMaster();
      if (![...(r?.experience ?? []), ...(r?.projects ?? [])].some((e) => e.id === input.entryId)) throw new UserError("That job is no longer in your resume.");
    }
    return updateFacts((all) => {
      const old = all.find((f) => f.id === input.id);
      const fact = { id: old?.id ?? `fact-${newId()}`, requirement: input.requirement, text: input.text, entryId: input.entryId, createdAt: old?.createdAt ?? new Date().toISOString() };
      return old ? all.map((f) => (f.id === old.id ? fact : f)) : [...all, fact];
    });
  });

export const DELETE = (req: Request) =>
  respond(async () => {
    const id = new URL(req.url).searchParams.get("id");
    return updateFacts((all) => all.filter((f) => f.id !== id));
  });
