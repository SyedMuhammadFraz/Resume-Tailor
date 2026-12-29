import { z } from "zod";
import { nextStep } from "@/lib/core/contacts";
import { UserError } from "@/lib/server/errors";
import { body, respond } from "@/lib/server/http";
import { writeEmail } from "@/lib/server/mail";
import { contacts } from "@/lib/server/store";

/** Writes a draft. Nothing here can send an email: the person does that in their own mailbox. */
export const POST = (req: Request, { params }: { params: Promise<{ id: string }> }) =>
  respond(async () => {
    const about = await body(req, z.object({ foundId: z.string().nullable(), applicationId: z.string().nullable() }));
    const c = await contacts.get((await params).id);
    const step = nextStep(c, Date.now());
    if (step.can !== "write" && step.can !== "follow-up") throw new UserError(step.why, 409);
    const last = c.messages.filter((m) => m.sentAt).sort((a, b) => a.sentAt!.localeCompare(b.sentAt!)).at(-1) ?? null;
    const earlier = step.can === "follow-up" ? last : null;
    const draft = await writeEmail(c, earlier ? { foundId: earlier.foundId, applicationId: earlier.applicationId } : about, earlier);
    // One draft at a time. Sent emails are kept.
    return contacts.patch(c.id, (x) => ({ ...x, messages: [...x.messages.filter((m) => m.sentAt), draft].slice(-50) }));
  });
