import { formatDate, formatRange } from "./dates";
import { clean } from "./match";
import type { Resume } from "./types";

/** The resume as a flat list of lines. The PDF and DOCX are both drawn from this, so they always agree. */
export type Block =
  | { kind: "name" | "contact" | "headline" | "heading" | "text" | "bullet"; text: string }
  | { kind: "entry"; text: string; detail: string };

const join = (parts: string[], by: string) => parts.map(clean).filter(Boolean).join(by);

export function layout(r: Resume): Block[] {
  const out: Block[] = [];
  const line = (kind: "name" | "contact" | "headline" | "heading" | "text" | "bullet", text: string) => { if (clean(text)) out.push({ kind, text: clean(text) }); };
  const entry = (title: string[], detail: string[]) => out.push({ kind: "entry", text: join(title, ", "), detail: join(detail, " | ") });

  line("name", r.contact.name);
  line("headline", r.headline);
  line("contact", join([r.contact.email, r.contact.phone, r.contact.location, ...r.contact.links], " | "));
  if (r.summary.trim()) { line("heading", "Summary"); line("text", r.summary); }
  if (r.skills.length) { line("heading", "Skills"); line("text", join(r.skills.map((s) => s.text), ", ")); }
  if (r.experience.length) {
    line("heading", "Experience");
    for (const e of r.experience) { entry([e.title, e.company], [e.location, formatRange(e.start, e.end)]); e.bullets.forEach((b) => line("bullet", b.text)); }
  }
  if (r.projects.length) {
    line("heading", "Projects");
    for (const p of r.projects) { entry([p.name], [p.link]); line("text", p.description); p.bullets.forEach((b) => line("bullet", b.text)); }
  }
  if (r.education.length) {
    line("heading", "Education");
    for (const e of r.education) { entry([e.degree, e.school], [formatRange(e.start, e.end)]); line("text", e.details); }
  }
  if (r.certifications.length) {
    line("heading", "Certifications");
    r.certifications.forEach((c) => line("text", join([join([c.name, c.issuer], ", "), c.date && formatDate(c.date)], " | ")));
  }
  return out;
}

/** Name_JobTitle_Company, safe on every operating system. */
export function fileName(name: string, title: string, company: string): string {
  const part = (s: string) => clean(s).replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  return [name, title, company].map(part).filter(Boolean).join("_") || "Resume";
}
