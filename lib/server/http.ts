import type { z } from "zod";
import { UserError } from "./errors";

/** Runs a route and turns errors into a message the page can show. */
export async function respond(work: () => Promise<unknown>): Promise<Response> {
  try {
    const result = await work();
    return result instanceof Response ? result : Response.json(result ?? { ok: true });
  } catch (e) {
    if (e instanceof UserError) return Response.json({ error: e.message }, { status: e.status });
    console.error(e);
    return Response.json({ error: "Something went wrong. The terminal running the app has the details." }, { status: 500 });
  }
}

export async function body<S extends z.ZodType>(req: Request, schema: S): Promise<z.infer<S>> {
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    throw new UserError(`That could not be saved: ${first?.path.join(".") || "request"} - ${first?.message ?? "invalid"}.`);
  }
  return parsed.data;
}
