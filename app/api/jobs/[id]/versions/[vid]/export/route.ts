import { buildResume } from "@/lib/core/changes";
import { checkVersion } from "@/lib/core/factcheck";
import { fileName } from "@/lib/core/layout";
import { UserError } from "@/lib/server/errors";
import { toDocx, toPdf } from "@/lib/server/export";
import { respond } from "@/lib/server/http";
import { getApplication } from "@/lib/server/store";

export const dynamic = "force-dynamic";

export const GET = (req: Request, { params }: { params: Promise<{ id: string; vid: string }> }) =>
  respond(async () => {
    const { id, vid } = await params;
    const query = new URL(req.url).searchParams;
    const { job, versions } = await getApplication(id);
    const version = versions.find((v) => v.id === vid);
    if (!version) throw new UserError("Version not found.", 404);

    // Checked here as well as in the page, so nothing unconfirmed can be downloaded.
    const flagged = Object.keys(checkVersion(version, job)).length;
    if (flagged) throw new UserError(`${flagged} ${flagged === 1 ? "line needs" : "lines need"} to be fixed or confirmed before you can export.`, 409);

    const resume = buildResume(version);
    const pdf = query.get("format") !== "docx";
    const { bytes, pages } = pdf ? await toPdf(resume) : { bytes: await toDocx(resume), pages: 0 };
    const name = `${fileName(resume.contact.name, job.title, job.company)}.${pdf ? "pdf" : "docx"}`;
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": pdf ? "application/pdf" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "Content-Disposition": `${query.has("view") ? "inline" : "attachment"}; filename="${name.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`,
        "Cache-Control": "no-store",
        "X-Page-Count": String(pages),
      },
    });
  });
