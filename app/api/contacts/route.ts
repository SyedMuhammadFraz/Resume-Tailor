import { z } from "zod";
import { ContactInputSchema, type ContactRecord } from "@/lib/core/contacts";
import { body, respond } from "@/lib/server/http";
import { contacts, newId } from "@/lib/server/store";

export const dynamic = "force-dynamic";

export const GET = () => respond(() => contacts.all());

/** Adds contacts. An address already on the list is skipped, so its history is never lost. */
export const POST = (req: Request) =>
  respond(async () => {
    const input = await body(req, z.array(ContactInputSchema).min(1).max(500));
    let added = 0;
    const list = await contacts.update((all) => {
      const known = new Set(all.map((c) => c.email));
      const fresh = input.filter((c) => !known.has(c.email) && !!known.add(c.email));
      added = fresh.length;
      return [...fresh.map((c): ContactRecord => ({ ...c, id: `contact-${newId()}`, createdAt: new Date().toISOString(), status: "active", messages: [] })), ...all];
    });
    return { contacts: list, added };
  });
