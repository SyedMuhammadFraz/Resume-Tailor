import { z } from "zod";
import { readFound } from "@/lib/server/find";
import { body, respond } from "@/lib/server/http";

/** `text` is the post itself, pasted by the person when the app could not open it. */
const Input = z.object({ text: z.string().trim().min(300, "paste the whole post, with its requirements").max(60_000).optional() });

/** Claude reads what the post asks for. */
export const POST = (req: Request, { params }: { params: Promise<{ id: string }> }) =>
  respond(async () => { const { text } = await body(req, Input); return readFound((await params).id, text); });
