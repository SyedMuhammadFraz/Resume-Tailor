import { z } from "zod";
import { ChangeSchema } from "@/lib/core/types";
import { UserError } from "@/lib/server/errors";
import { body, respond } from "@/lib/server/http";
import { updateApplication } from "@/lib/server/store";

// Only the person's decisions can change. What the model proposed and cited is fixed.
const Input = z.array(ChangeSchema.pick({ id: true, text: true, state: true, confirmedText: true })).max(600);

export const PUT = (req: Request, { params }: { params: Promise<{ id: string; vid: string }> }) =>
  respond(async () => {
    const { id, vid } = await params;
    const decisions = new Map((await body(req, Input)).map((d) => [d.id, d]));
    await updateApplication(id, (a) => {
      if (!a.versions.some((v) => v.id === vid)) throw new UserError("Version not found.", 404);
      return {
        ...a,
        versions: a.versions.map((v) => (v.id !== vid ? v : {
          ...v,
          changes: v.changes.map((c) => {
            const d = decisions.get(c.id);
            return d ? { ...c, state: d.state, text: c.proposed === null ? null : d.text ?? c.text, confirmedText: d.confirmedText } : c;
          }),
        })),
      };
    });
  });
