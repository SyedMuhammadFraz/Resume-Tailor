import { fileName } from "@/lib/core/layout";
import { UserError } from "@/lib/server/errors";
import { toPdf } from "@/lib/server/export";
import { respond } from "@/lib/server/http";
import { getMaster } from "@/lib/server/store";

export const dynamic = "force-dynamic";

/** The main resume as a PDF, for emails that are not about a tailored job. */
export const GET = () =>
  respond(async () => {
    const resume = await getMaster();
    if (!resume) throw new UserError("Save your resume first.");
    const { bytes } = await toPdf(resume);
    const name = `${fileName(resume.contact.name, "Resume", "")}.pdf`;
    return new Response(new Uint8Array(bytes), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${name.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`, "Cache-Control": "no-store" } });
  });
