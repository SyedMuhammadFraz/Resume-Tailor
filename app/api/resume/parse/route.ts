import { MAX_FILE, readResumeFile } from "@/lib/server/extract";
import { UserError } from "@/lib/server/errors";
import { respond } from "@/lib/server/http";
import { getMaster } from "@/lib/server/store";
import { parseResume } from "@/lib/server/tasks";

export const POST = (req: Request) =>
  respond(async () => {
    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    const text = form?.get("text");
    if (file instanceof File) {
      if (file.size > MAX_FILE) throw new UserError("That file is over 10 MB. Upload a smaller one.", 413);
      return parseResume(await readResumeFile(new Uint8Array(await file.arrayBuffer())), await getMaster());
    }
    if (typeof text === "string") return parseResume(text, await getMaster());
    throw new UserError("Choose a file or paste your resume text.");
  });
