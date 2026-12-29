import { totalYears } from "@/lib/core/dates";
import { defaultSearch, SearchSchema } from "@/lib/core/find";
import { UserError } from "@/lib/server/errors";
import { findJobs } from "@/lib/server/find";
import { body, respond } from "@/lib/server/http";
import { foundJobs, getMaster, getSearch, saveSearch } from "@/lib/server/store";

export const dynamic = "force-dynamic";

export const GET = () =>
  respond(async () => {
    const [saved, master, jobs] = await Promise.all([getSearch(), getMaster(), foundJobs.all()]);
    if (!master) throw new UserError("Save your resume first.");
    return { search: saved ?? defaultSearch(master, totalYears(master.experience, new Date().toISOString().slice(0, 10))), jobs };
  });

export const POST = (req: Request) =>
  respond(async () => {
    const search = await body(req, SearchSchema);
    await saveSearch(search);
    const result = await findJobs(search);
    return { ...result, jobs: await foundJobs.all() };
  });
