import { ContactInputSchema, ContactRecordSchema } from "@/lib/core/contacts";
import { UserError } from "@/lib/server/errors";
import { body, respond } from "@/lib/server/http";
import { contacts } from "@/lib/server/store";

type Ctx = { params: Promise<{ id: string }> };
const Patch = ContactInputSchema.partial().extend({ status: ContactRecordSchema.shape.status.optional() });

export const PATCH = (req: Request, { params }: Ctx) =>
  respond(async () => {
    const [{ id }, edit] = [await params, await body(req, Patch)];
    if (edit.email && (await contacts.all()).some((c) => c.id !== id && c.email === edit.email)) throw new UserError("Another contact already has this address.");
    return contacts.patch(id, (c) => ({ ...c, ...edit }));
  });

export const DELETE = (_: Request, { params }: Ctx) => respond(async () => { const { id } = await params; return contacts.update((all) => all.filter((c) => c.id !== id)); });
