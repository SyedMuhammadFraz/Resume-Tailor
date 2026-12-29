import { z } from "zod";
import { UserError } from "@/lib/server/errors";
import { body, respond } from "@/lib/server/http";
import { getApplication, getFacts, updateApplication } from "@/lib/server/store";
import { raise } from "@/lib/server/tasks";

/** One pass. `replace` puts the result in place of this version, so several passes in a row leave one version. */
export const POST = (req: Request, { params }: { params: Promise<{ id: string; vid: string }> }) =>
  respond(async () => {
    const { id, vid } = await params;
    const { replace } = await body(req, z.object({ replace: z.boolean() }));
    const [application, facts] = await Promise.all([getApplication(id), getFacts()]);
    const version = application.versions.find((v) => v.id === vid);
    if (!version) throw new UserError("Version not found.", 404);
    const next = await raise(version, facts, application.job);
    if (!next) return { application, versionId: vid, improved: false };
    const saved = await updateApplication(id, (a) => ({ ...a, versions: replace ? a.versions.map((v) => (v.id === vid ? next : v)) : [...a.versions, next] }));
    return { application: saved, versionId: next.id, improved: true };
  });
