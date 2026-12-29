import mammoth from "mammoth";
import { extractText, getDocumentProxy } from "unpdf";
import { UserError } from "./errors";

export const MAX_FILE = 10 * 1024 * 1024;

/** Text from an uploaded resume. The type is read from the file's contents, not its name. */
export async function readResumeFile(bytes: Uint8Array): Promise<string> {
  if (bytes.length > MAX_FILE) throw new UserError("That file is over 10 MB. Upload a smaller one.", 413);
  const head = Buffer.from(bytes.subarray(0, 1024)).toString("latin1");
  let text: string;
  if (head.includes("%PDF-")) {
    try {
      const pdf = await getDocumentProxy(new Uint8Array(bytes));
      text = (await extractText(pdf, { mergePages: false })).text.join("\n\n");
    } catch (e) {
      if ((e as Error).name === "PasswordException") throw new UserError("That PDF is password protected. Upload an unlocked copy or paste the text.");
      throw new UserError("That PDF could not be read. Upload a DOCX or paste the text.");
    }
    // A scan has no letters, or only a few from a stamp or page number.
    if ((text.match(/\p{L}/gu) ?? []).length < 50) {
      throw new UserError("This PDF has no readable text. It is probably a scan or an image. Upload a DOCX or paste the text instead.", 422);
    }
  } else if (head.startsWith("PK")) {
    try {
      text = (await mammoth.extractRawText({ buffer: Buffer.from(bytes) })).value;
    } catch {
      throw new UserError("That file is not a readable Word document. Upload a PDF or DOCX, or paste the text.");
    }
    if (!text.trim()) throw new UserError("That Word document has no text. Paste the text instead.", 422);
  } else {
    throw new UserError("Upload a PDF or DOCX. For any other format, paste the text.", 415);
  }
  return text.replace(/\n{3,}/g, "\n\n").trim();
}
