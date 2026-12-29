import path from "node:path";
import { AlignmentType, BorderStyle, Document, HeadingLevel, LevelFormat, Packer, Paragraph, TextRun } from "docx";
import PDFDocument from "pdfkit";
import { layout, type Block } from "@/lib/core/layout";
import type { Resume } from "@/lib/core/types";
import { UserError } from "./errors";

const font = (weight: string) =>
  path.join(/* turbopackIgnore: true */ process.cwd(), "node_modules/@expo-google-fonts/arimo", weight, `Arimo_${weight}.ttf`);

const MARGIN = 50;

/** Arimo has the same letter shapes and widths as Arial and may be embedded freely. */
export async function toPdf(r: Resume): Promise<{ bytes: Buffer; pages: number }> {
  const blocks = layout(r);
  const doc = new PDFDocument({
    size: "LETTER", margin: MARGIN, bufferPages: true, lang: "en",
    font: font("400Regular"), info: { Title: `${r.contact.name} - Resume`, Author: r.contact.name },
  });
  doc.registerFont("regular", font("400Regular")).registerFont("bold", font("700Bold")).font("regular");
  const glyphs = (doc as unknown as { _font: { font: { hasGlyphForCodePoint(c: number): boolean } } })._font.font;
  const missing = [...new Set(blocks.flatMap((b) => [...b.text, ...("detail" in b ? b.detail : "")]))].filter((ch) => !glyphs.hasGlyphForCodePoint(ch.codePointAt(0)!));
  if (missing.length) {
    doc.end();
    throw new UserError(`The PDF font cannot show these characters: ${missing.slice(0, 10).join(" ")}. Replace them, or download the DOCX instead.`, 422);
  }

  const chunks: Buffer[] = [];
  const done = new Promise<void>((resolve, reject) => doc.on("data", (c: Buffer) => chunks.push(c)).on("end", resolve).on("error", reject));
  const width = doc.page.width - MARGIN * 2;
  const bottom = doc.page.height - MARGIN;
  // Joined letters such as "fi" can come out wrong when a resume scanner reads the text.
  const plain = { features: ["kern"] as PDFKit.Mixins.OpenTypeFeatures[], lineGap: 1.5 };
  const STYLE = {
    name: { font: "bold", size: 18, before: 0, after: 0 }, headline: { font: "regular", size: 11.5, before: 0, after: 0 },
    contact: { font: "regular", size: 9.5, before: 1, after: 0 }, heading: { font: "bold", size: 11.5, before: 9, after: 4 },
    entry: { font: "bold", size: 10, before: 3, after: 1 }, detail: { font: "regular", size: 9.5, before: 0, after: 0 },
    text: { font: "regular", size: 10, before: 0, after: 0 }, bullet: { font: "regular", size: 10, before: 0, after: 1 },
  };
  type Style = keyof typeof STYLE;
  // Lines break only at spaces. A line ending in "Retrieval-" is often read back as "RetrievalAugmented".
  // The library measures lines a little wider, so it gets spare room and never wraps a fitted line again.
  const SPARE = 30;
  const wrap = (text: string, style: Style) => {
    doc.font(STYLE[style].font).fontSize(STYLE[style].size);
    const limit = width - (style === "bullet" ? 12 : 0);
    const by = style === "contact" ? " | " : " ";
    const lines: string[] = [];
    for (const part of text.split(by)) {
      const longer = lines.length ? lines[lines.length - 1] + by + part : part;
      if (lines.length && doc.widthOfString(longer, plain) <= limit) lines[lines.length - 1] = longer;
      else lines.push(part);
    }
    return { text: lines.join("\n"), height: doc.heightOfString(lines.join("\n"), { width: limit + SPARE, ...plain }) + STYLE[style].before + STYLE[style].after };
  };
  const height = (b: Block) => wrap(b.text, b.kind).height + (b.kind === "entry" && b.detail ? wrap(b.detail, "detail").height : 0);
  /** A heading or job title moves to the next page together with the first line under it. */
  const together = (i: number): number => {
    const leads = blocks[i].kind === "heading" || blocks[i].kind === "entry" || (blocks[i].kind === "text" && blocks[i + 1]?.kind === "bullet");
    return height(blocks[i]) + (leads && i + 1 < blocks.length ? together(i + 1) : 0);
  };
  const put = (text: string, style: Style) => {
    const w = wrap(text, style);
    const y = doc.y + STYLE[style].before;
    const indent = style === "bullet" ? 12 : 0;
    if (indent) doc.text("•", MARGIN + 2, y, { lineBreak: false, ...plain });
    doc.text(w.text, MARGIN + indent, y, { width: width - indent + SPARE, ...plain });
  };

  blocks.forEach((b, i) => {
    const needed = together(i);
    if (needed < bottom - MARGIN && doc.y + needed > bottom) doc.addPage();
    doc.fillColor("#000");
    put(b.text, b.kind);
    if (b.kind === "entry" && b.detail) put(b.detail, "detail");
    if (b.kind === "heading") doc.moveTo(MARGIN, doc.y).lineTo(MARGIN + width, doc.y).lineWidth(0.6).strokeColor("#777").stroke();
    doc.y += STYLE[b.kind].after;
  });
  const pages = doc.bufferedPageRange().count;
  doc.end();
  await done;
  return { bytes: Buffer.concat(chunks), pages };
}

export async function toDocx(r: Resume): Promise<Buffer> {
  const run = (text: string, size: number, bold = false) => new TextRun({ text, size, bold });
  const children = layout(r).flatMap((b, i, all): Paragraph[] => {
    switch (b.kind) {
      case "name": return [new Paragraph({ heading: HeadingLevel.TITLE, children: [run(b.text, 36, true)] })];
      case "headline": return [new Paragraph({ children: [run(b.text, 23)] })];
      case "contact": return [new Paragraph({ children: [run(b.text, 19)] })];
      case "heading": return [new Paragraph({
        heading: HeadingLevel.HEADING_1, keepNext: true, spacing: { before: 180, after: 60 },
        border: { bottom: { style: BorderStyle.SINGLE, size: 5, color: "777777", space: 1 } }, children: [run(b.text, 23, true)],
      })];
      case "entry": return [
        new Paragraph({ heading: HeadingLevel.HEADING_2, keepNext: true, spacing: { before: 80 }, children: [run(b.text, 20, true)] }),
        ...(b.detail ? [new Paragraph({ keepNext: true, children: [run(b.detail, 19)] })] : []),
      ];
      case "bullet": return [new Paragraph({ numbering: { reference: "bullets", level: 0 }, children: [run(b.text, 20)] })];
      default: return [new Paragraph({ keepNext: all[i + 1]?.kind === "bullet", children: [run(b.text, 20)] })];
    }
  });
  const heading = { run: { font: "Arial", color: "000000" }, paragraph: { spacing: { before: 0, after: 0 } } };
  return Packer.toBuffer(new Document({
    title: `${r.contact.name} - Resume`, creator: r.contact.name,
    styles: { default: { document: { run: { font: "Arial", size: 20 } }, title: heading, heading1: heading, heading2: heading } },
    numbering: { config: [{ reference: "bullets", levels: [{ level: 0, format: LevelFormat.BULLET, text: "•", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 260, hanging: 200 } } } }] }] },
    sections: [{ properties: { page: { size: { width: 12240, height: 15840 }, margin: { top: 1000, bottom: 1000, left: 1000, right: 1000 } } }, children }],
  }));
}
