import { buildResume } from "@/lib/core/changes";
import type { ContactRecord, Message } from "@/lib/core/contacts";
import { checkChange, checkContext, checkVersion } from "@/lib/core/factcheck";
import type { Fact, Job, Resume } from "@/lib/core/types";
import { callClaude } from "./claude";
import { UserError } from "./errors";
import { WRITE_EMAIL } from "./prompts";
import { EmailSchema } from "./schemas";
import { foundJobs, getApplication, getFacts, getMaster, newId } from "./store";
import { wrap } from "./tasks";

type About = { foundId: string | null; applicationId: string | null };
type Subject = { resume: Resume; base: Resume; facts: Fact[]; job: Job; hasJob: boolean };

/** The job an email is about, and the resume that goes with it: the tailored one if it is ready, else the main one. */
async function subjectOf({ foundId, applicationId }: About, company: string): Promise<Subject> {
  const [master, facts] = await Promise.all([getMaster(), getFacts()]);
  if (!master) throw new UserError("Save your resume first.");
  const found = foundId ? await foundJobs.get(foundId) : null;
  const app = applicationId ?? found?.applicationId ? await getApplication((applicationId ?? found?.applicationId)!).catch(() => null) : null;
  const ready = app?.versions.findLast((v) => !Object.keys(checkVersion(v, app.job)).length);
  const empty: Job = { title: "", titleVariants: [], company, yearsRequired: null, yearsSentence: "", requirements: [], text: "", asOf: new Date().toISOString().slice(0, 10) };
  const job = app?.job ?? found?.job ?? (found ? { ...empty, title: found.title, company: found.company, text: found.text } : empty);
  return { resume: ready ? buildResume(ready) : master, base: ready?.base ?? master, facts, job, hasJob: !!(app || found) };
}

/** Numbers, tools, names and raised roles in an email that nothing in the resume or answers supports. */
function warningsFor(text: string, s: Subject, c: Pick<ContactRecord, "name" | "title" | "company">): string[] {
  const ctx = checkContext({ base: s.base, facts: s.facts }, s.job);
  const { contact } = s.base;
  const given = [c.name, c.title, c.company, s.job.title, s.job.company, contact.name, contact.email, contact.phone, contact.location, ...contact.links].join(" . ");
  ctx.sources.set("given", { text: given, shown: given, entryId: null, isFact: false });
  ctx.everything += ` | ${given}`;
  return checkChange({ id: "mail", section: "summary", entryId: null, replaces: [], sources: [...ctx.sources.keys()], proposed: text, text, reason: "", state: "pending", confirmedText: null }, ctx)
    .map((i) => i.message.replace("the facts behind this line", "your resume or answers"));
}

const greeting = (c: ContactRecord) => `Dear ${c.name.trim() || "hiring team"},`;
/** A resume may print the name in capitals. An email should not. */
const asWritten = (name: string) => (name === name.toUpperCase() ? name.toLowerCase().replace(/(^|[\s'-])\p{L}/gu, (x) => x.toUpperCase()) : name);
const signature = ({ contact: k }: Resume) => ["Best regards,", asWritten(k.name), k.phone.replace(/\s+[-|]\s+/g, " / "), ...k.links.slice(0, 2)].filter((s) => s.trim()).join("\n");

export async function writeEmail(c: ContactRecord, about: About, followUp: Message | null): Promise<Message> {
  const s = await subjectOf(about, c.company);
  const { contact: _private, ...resume } = s.resume;
  const lines = (list: { text: string }[]) => list.map((x) => x.text);
  const input = {
    resume: { ...resume, skills: lines(resume.skills), experience: resume.experience.map(({ id: _, bullets, ...e }) => ({ ...e, bullets: lines(bullets) })), projects: resume.projects.map(({ id: _, bullets, ...p }) => ({ ...p, bullets: lines(bullets) })) },
    confirmed_answers: s.facts.map((f) => ({ askedAbout: f.requirement, answer: f.text })),
    // The address is not needed to write the email, so it is not sent.
    about: { company: c.company, writingTo: c.title || "the hiring team", job: s.hasJob ? { title: s.job.title, asks: s.job.requirements.map((r) => r.wording).slice(0, 40), ...(s.job.requirements.length ? {} : { post: s.job.text.slice(0, 6000) }) } : null },
  };
  const { subject, body } = await callClaude({
    system: WRITE_EMAIL, schema: EmailSchema, effort: "low",
    user: [...Object.entries(input).map(([tag, v]) => wrap(tag, JSON.stringify(v, null, 1))), ...(followUp ? [wrap("earlier_email", `${followUp.subject}\n\n${followUp.body}`)] : [])].join("\n\n"),
    check: (d) => (!d.subject.trim() || d.body.trim().length < 80 ? "the email was empty" : /\[[^\]]{2,40}\]/.test(d.body) ? "the email had a blank to fill in" : null),
  });
  const full = `${greeting(c)}\n\n${body.trim()}\n\n${signature(s.base)}`;
  return {
    id: `mail-${newId()}`, subject: subject.replace(/\s+/g, " ").trim().slice(0, 150), body: full.slice(0, 6000), ...about,
    about: s.hasJob ? s.job.title : "No open job", followUp: !!followUp, warnings: warningsFor(`${subject}. ${full}`, s, c).slice(0, 20), createdAt: new Date().toISOString(), sentAt: null,
  };
}

/** Checks an email again after the person edited it. */
export async function recheck(c: ContactRecord, m: Message): Promise<string[]> {
  return warningsFor(`${m.subject}. ${m.body}`, await subjectOf(m, c.company), c).slice(0, 20);
}
