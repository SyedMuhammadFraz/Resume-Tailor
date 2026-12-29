import { UserError } from "@/lib/server/errors";
import { respond } from "@/lib/server/http";
import { getApplication, getFacts, getMaster, updateApplication } from "@/lib/server/store";
import { tailor } from "@/lib/server/tasks";

export const POST = (_: Request, { params }: { params: Promise<{ id: string }> }) =>
  respond(async () => {
    const { id } = await params;
    const [{ job }, base, facts] = await Promise.all([getApplication(id), getMaster(), getFacts()]);
    if (!base) throw new UserError("Save your resume first.");
    const version = await tailor(base, facts, job);
    const application = await updateApplication(id, (a) => ({ ...a, versions: [...a.versions, version] }));
    return { application, versionId: version.id };
  });
