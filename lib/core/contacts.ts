import { z } from "zod";
import { emailsIn } from "./find";

const id = z.string().regex(/^[a-z0-9-]{1,64}$/);
const short = z.string().trim().max(300);

export const EMAIL_SHAPE = /^[a-z0-9][a-z0-9._%+'-]{0,63}@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,24}$/i;

export const ContactInputSchema = z.object({
  email: z.string().trim().toLowerCase().max(254).regex(EMAIL_SHAPE, "is not a complete email address"),
  company: short.min(1, "add the company"),
  name: short,
  title: short,
  /** Why it is fair to write to them: a job post, a card, a referral. */
  source: short.min(1, "say where you got this address"),
  notes: z.string().trim().max(1000),
});
export type ContactInput = z.infer<typeof ContactInputSchema>;

export const MessageSchema = z.object({
  id,
  subject: z.string().max(300),
  body: z.string().max(6000),
  /** What the email is about. Both null for a company with no open job. */
  foundId: id.nullable(),
  applicationId: id.nullable(),
  about: z.string().max(500),
  followUp: z.boolean(),
  warnings: z.array(z.string().max(500)).max(20),
  createdAt: z.string(),
  sentAt: z.string().nullable(),
});
export type Message = z.infer<typeof MessageSchema>;

export const ContactRecordSchema = ContactInputSchema.extend({
  id,
  createdAt: z.string(),
  /** "stop": they asked not to be written to, or the address bounced. */
  status: z.enum(["active", "replied", "stop"]),
  messages: z.array(MessageSchema).max(50),
});
export type ContactRecord = z.infer<typeof ContactRecordSchema>;

// ---------- Reading a pasted list ----------

export type ContactRow = ContactInput & { problem: string };

const FREE = /^(gmail|yahoo|hotmail|outlook|live|icloud|proton(mail)?|aol|ymail|msn)\./i;
const TITLE = /\b(hr|human resources?|recruit\w*|talent|hiring|people|acquisition|manager|lead|head|officer|executive|director|specialist|generalist|partner|coordinator|ceo|cto|coo|founder)\b/i;
const HEADS: Record<string, keyof ContactInput> = {
  email: "email", "e-mail": "email", mail: "email", "email address": "email", name: "name", "full name": "name", "hr name": "name", contact: "name", "contact person": "name",
  company: "company", organization: "company", organisation: "company", "company name": "company", employer: "company", title: "title", "job title": "title", designation: "title", position: "title", role: "title",
  source: "source", "where from": "source", notes: "notes", note: "notes", comment: "notes", comments: "notes",
};
const companyFrom = (email: string) => { const d = email.split("@")[1] ?? ""; return FREE.test(d) ? "" : d.split(".")[0].replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()); };

function cells(line: string): string[] {
  const sep = line.includes("\t") ? "\t" : line.includes(",") ? "," : line.includes(";") ? ";" : line.includes("|") ? "|" : / [-–—] /.test(line) ? "dash" : null;
  if (!sep) return [line.trim()];
  if (sep === "dash") return line.split(/ [-–—] /).map((c) => c.trim());
  const out: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') { if (quoted && line[i + 1] === '"') { cell += '"'; i++; } else quoted = !quoted; }
    else if (c === sep && !quoted) { out.push(cell.trim()); cell = ""; }
    else cell += c;
  }
  return [...out, cell.trim()];
}

/** Reads a spreadsheet, a CSV or a messy list. Guesses are only a start: the person checks every row before saving. */
export function readContacts(text: string, known: { email: string }[] = []): ContactRow[] {
  const lines = text.replace(/\r/g, "").split("\n").filter((l) => l.trim());
  const first = cells(lines[0] ?? "").map((c) => HEADS[c.toLowerCase()]);
  const heads = first.includes("email") ? first : null;
  const seen = new Set(known.map((k) => k.email.toLowerCase()));
  const rows: ContactRow[] = [];
  for (const line of heads ? lines.slice(1) : lines) {
    const row: ContactRow = { email: "", company: "", name: "", title: "", source: "", notes: "", problem: "" };
    const list = cells(line);
    if (heads) heads.forEach((h, i) => { if (h) row[h] = list[i] ?? ""; });
    else {
      const [email] = emailsIn(line);
      row.email = email ?? (line.match(/\S*@\S*/)?.[0] ?? "");
      const rest = list.map((c) => c.replace(row.email, "").replace(new RegExp(row.email.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"), "").replace(/^[\s<>()[\]:-]+|[\s<>()[\]:-]+$/g, "")).filter((c) => c && !/^\+?[\d\s()-]{7,}$/.test(c));
      const guess = companyFrom(row.email).toLowerCase().replace(/\s/g, "");
      for (const c of rest) {
        const squashed = c.toLowerCase().replace(/[^a-z0-9]/g, "");
        if (!row.title && TITLE.test(c)) row.title = c;
        else if (!row.company && guess && (squashed.includes(guess) || guess.includes(squashed))) row.company = c;
        else if (!row.name && /^\p{Lu}[\p{L}.'-]*(\s\p{Lu}[\p{L}.'-]*){0,3}$/u.test(c)) row.name = c;
        else if (!row.company) row.company = c;
        else row.notes = [row.notes, c].filter(Boolean).join(", ");
      }
      if (!row.email && !rest.length) continue;
    }
    row.email = row.email.trim().toLowerCase();
    row.company ||= companyFrom(row.email);
    row.problem = !row.email ? "No email address found" : !EMAIL_SHAPE.test(row.email) ? "The address looks incomplete" : seen.has(row.email) ? "You already have this address" : "";
    if (!row.problem) seen.add(row.email);
    rows.push(row);
  }
  return rows;
}

// ---------- When it is fine to write ----------

const DAY = 86_400_000;
export const FOLLOW_UP_DAYS = 7;
export const NEW_JOB_DAYS = 30;
export const DAILY_GOAL = 10;

export type NextStep = { can: "write" | "follow-up" | "wait" | "nothing"; why: string };

/** One email, one follow-up a week later, and another job only after a month. */
export function nextStep(c: Pick<ContactRecord, "status" | "messages">, now: number): NextStep {
  if (c.status === "stop") return { can: "nothing", why: "You marked this contact as do not write." };
  const sent = c.messages.filter((m) => m.sentAt).sort((a, b) => a.sentAt!.localeCompare(b.sentAt!));
  const last = sent.at(-1);
  if (!last) return { can: "write", why: "" };
  const days = Math.floor((now - Date.parse(last.sentAt!)) / DAY);
  if (days >= NEW_JOB_DAYS) return { can: "write", why: "" };
  if (c.status === "replied") return { can: "nothing", why: "They replied. Carry on in your email." };
  if (last.followUp) return { can: "wait", why: `You have followed up. Leave it there, or write about another job in ${NEW_JOB_DAYS - days} days.` };
  if (days >= FOLLOW_UP_DAYS) return { can: "follow-up", why: `No reply for ${days} days. You can follow up once.` };
  return { can: "wait", why: `Emailed ${days === 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`}. You can follow up in ${FOLLOW_UP_DAYS - days} ${FOLLOW_UP_DAYS - days === 1 ? "day" : "days"}.` };
}

export const sentToday = (list: Pick<ContactRecord, "messages">[], now: Date) =>
  list.flatMap((c) => c.messages).filter((m) => m.sentAt && new Date(m.sentAt).toDateString() === now.toDateString()).length;

/** Opens a filled-in email in the person's own Gmail. Nothing is sent until they press Send there. */
export const gmailLink = (to: string, m: Pick<Message, "subject" | "body">) =>
  `https://mail.google.com/mail/?${new URLSearchParams({ view: "cm", fs: "1", to, su: m.subject, body: m.body })}`;
export const mailLink = (to: string, m: Pick<Message, "subject" | "body">) =>
  `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(m.subject)}&body=${encodeURIComponent(m.body.replace(/\n/g, "\r\n"))}`;
