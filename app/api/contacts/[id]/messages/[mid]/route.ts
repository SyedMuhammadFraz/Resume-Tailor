import { z } from "zod";
import { UserError } from "@/lib/server/errors";
import { body, respond } from "@/lib/server/http";
import { recheck } from "@/lib/server/mail";
import { contacts } from "@/lib/server/store";

type Ctx = { params: Promise<{ id: string; mid: string }> };
const Patch = z.object({ subject: z.string().trim().min(1, "add a subject").max(300), body: z.string().trim().min(1, "write the email").max(6000), confirmed: z.boolean(), sent: z.boolean() }).partial();

/** Edits a draft, confirms its warnings, or records that the person sent it. */
export const PATCH = (req: Request, { params }: Ctx) =>
  respond(async () => {
    const [{ id, mid }, edit] = [await params, await body(req, Patch)];
    const c = await contacts.get(id);
    const m = c.messages.find((x) => x.id === mid);
    if (!m) throw new UserError("Email not found.", 404);
    const next = { ...m, subject: edit.subject ?? m.subject, body: edit.body ?? m.body };
    if (next.subject !== m.subject || next.body !== m.body) {
      if (m.sentAt) throw new UserError("This email was already sent, so it can no longer be changed.", 409);
      next.warnings = await recheck(c, next);
    }
    if (edit.confirmed) next.warnings = [];
    if (edit.sent !== undefined) next.sentAt = edit.sent ? (m.sentAt ?? new Date().toISOString()) : null;
    if (edit.sent && next.warnings.length) throw new UserError("Fix or confirm the marked parts first.", 409);
    return contacts.patch(id, (x) => ({ ...x, messages: x.messages.map((y) => (y.id === mid ? next : y)) }));
  });

export const DELETE = (_: Request, { params }: Ctx) =>
  respond(async () => { const { id, mid } = await params; return contacts.patch(id, (x) => ({ ...x, messages: x.messages.filter((m) => m.id !== mid || m.sentAt) })); });
