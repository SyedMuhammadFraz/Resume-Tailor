import { z } from "zod";
import { webUrl } from "@/lib/core/find";
import { findCareersAddress } from "@/lib/server/find";
import { body, respond } from "@/lib/server/http";

export const POST = (req: Request) =>
  respond(async () => {
    const { company, website } = await body(req, z.object({ company: z.string().trim().min(1, "add the company name").max(200), website: z.union([z.literal(""), webUrl]) }));
    return findCareersAddress(company, website);
  });
