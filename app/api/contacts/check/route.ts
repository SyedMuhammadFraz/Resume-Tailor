import { resolveMx } from "node:dns/promises";
import { z } from "zod";
import { body, respond } from "@/lib/server/http";

/** Which of these domains cannot receive email. Only the domain is looked up, never an address. */
export const POST = (req: Request) =>
  respond(async () => {
    const { domains } = await body(req, z.object({ domains: z.array(z.string().max(253)).max(300) }));
    if (process.env.RESUME_TAILOR_TEST_WEB) return { dead: domains.filter((d) => d.endsWith(".invalid")) };
    const queue = [...new Set(domains)];
    const dead: string[] = [];
    await Promise.all(Array.from({ length: 10 }, async () => {
      for (let d = queue.shift(); d; d = queue.shift()) {
        try { if (!(await resolveMx(d)).some((m) => m.exchange)) dead.push(d); }
        catch (e) { if (["ENOTFOUND", "ENODATA"].includes((e as NodeJS.ErrnoException).code ?? "")) dead.push(d); }
      }
    }));
    return { dead };
  });
