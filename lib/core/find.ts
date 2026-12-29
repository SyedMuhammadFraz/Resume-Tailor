import { z } from "zod";
import { clean, hasTerm } from "./match";
import { JobSchema, type Resume } from "./types";

const id = z.string().regex(/^[a-z0-9-]{1,64}$/);
const short = z.string().max(500);
/** Only web links are kept, so a link from a stranger's page cannot run code when clicked. */
export const webUrl = z.string().max(2000).refine((u) => { try { return /^https?:$/.test(new URL(u).protocol); } catch { return false; } }, "is not a web link");

// ---------- Settings ----------

export const SearchSchema = z.object({
  roles: z.array(z.string().trim().min(1).max(80)).min(1, "add at least one role").max(20),
  cities: z.array(z.string().trim().min(1).max(80)).max(10),
  country: z.string().trim().min(1).max(60),
  remote: z.boolean(),
  /** Jobs that ask for fewer or more years than this are listed separately. */
  minYears: z.number().min(0).max(40).default(0),
  maxYears: z.number().min(0).max(40),
  /** Company career pages to read every time. */
  boards: z.array(webUrl).max(60),
  /** Also search the web with Claude. Everything else in a search is free. */
  askClaude: z.boolean().default(false),
});
export type Search = z.infer<typeof SearchSchema>;

export function defaultSearch(r: Resume, years: number): Search {
  const roles = [r.headline.split(/\s+-\s+|[|,]/)[0], r.experience[0]?.title].map((s) => (s ?? "").trim()).filter(Boolean);
  const place = r.contact.location.split(",").map((s) => s.trim()).filter(Boolean);
  return { roles: [...new Set(roles.length ? roles : ["Software Engineer"])].slice(0, 20), cities: place.slice(0, 1), country: place.length > 1 ? place.at(-1)! : "Pakistan", remote: true, minYears: 0, maxYears: Math.max(2, Math.ceil(years) + 2), boards: [], askClaude: false };
}

// ---------- Found jobs ----------

export const PublishedContactSchema = z.object({ email: z.string().max(254), seenOn: webUrl });

export const FoundJobSchema = z.object({
  id,
  title: short,
  company: short,
  location: short,
  url: webUrl,
  /** Where it was found, such as "Web search" or "Himalayas". */
  source: short,
  posted: short,
  foundAt: z.string(),
  /** "new" still has to be opened. "unchecked" could not be opened, so it may be closed. */
  state: z.enum(["new", "open", "closed", "unchecked"]),
  why: short,
  checkedAt: z.string().nullable(),
  text: z.string().max(60000),
  /** Read from the text without Claude: the years it asks for and the tools it names. */
  years: z.object({ min: z.number(), max: z.number().nullable() }).nullable().default(null),
  terms: z.array(z.string().max(60)).max(300).default([]),
  job: JobSchema.nullable(),
  /** Set if reading the requirements failed, so it is not tried again on its own. */
  problem: short,
  hidden: z.boolean(),
  applicationId: id.nullable(),
  contacts: z.array(PublishedContactSchema).max(5),
});
export type FoundJob = z.infer<typeof FoundJobSchema>;
export type Lead = Pick<FoundJob, "title" | "company" | "location" | "url" | "source" | "posted"> & { text?: string };

const plain = (s: string) => clean(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** "Devsinc (Pvt.) Ltd" and "devsinc" are the same company. */
export const companyKey = (s: string) => plain(s.replace(/\([^)]*\)/g, " ")).replace(/\b(pvt|private|ltd|limited|inc|llc|corp|corporation|company|co|gmbh|technologies|solutions|software|systems|pakistan|pk)\b/g, " ").replace(/\s+/g, " ").trim() || plain(s);
export const sameCompany = (a: string, b: string) => !!a.trim() && !!b.trim() && companyKey(a) === companyKey(b);

export function linkKey(url: string): string {
  const u = new URL(url);
  const keep = [...u.searchParams].filter(([k]) => !/^(utm_|ref|src|source|gh_src|fbclid|gclid|trk|lang)/i.test(k)).sort().map((p) => p.join("=")).join("&");
  return `${u.hostname.replace(/^www\./, "")}${u.pathname.replace(/\/(apply|application)?\/?$/, "").replace(/\.md$/, "")}${keep && `?${keep}`}`.toLowerCase();
}
const jobKey = (l: Pick<Lead, "title" | "company">) => (l.company.trim() ? `${plain(l.title)}@${companyKey(l.company)}` : "");

/** Leads not seen before, by link or by the same title at the same company. Hidden and closed jobs count as seen. */
export function freshLeads<T extends Lead>(leads: T[], known: Pick<FoundJob, "title" | "company" | "url">[]): T[] {
  const seen = new Set(known.flatMap((k) => [linkKey(k.url), jobKey(k)]));
  return leads.filter((l) => {
    const keys = [linkKey(l.url), jobKey(l)].filter(Boolean);
    if (keys.some((k) => seen.has(k))) return false;
    keys.forEach((k) => seen.add(k));
    return true;
  });
}

const FILLER = new Set(["senior", "junior", "lead", "mid", "level", "associate", "sr", "jr", "of", "and", "the", "a"]);
const parts = (s: string) => plain(s.replace(/full[\s-]?stack/gi, "fullstack").replace(/back[\s-]?end/gi, "backend").replace(/front[\s-]?end/gi, "frontend")).split(" ").filter((w) => w && !FILLER.has(w)).map((w) => (/^(developer|engineer|programmer|dev)$/.test(w) ? "engineer" : w));

/** Every main word of one of the roles is in the title. "AI Engineer" fits "Senior AI/ML Engineer" but not "Sales Engineer". */
export function fitsRole(title: string, roles: string[]): boolean {
  const have = new Set(parts(title));
  return roles.some((r) => { const want = parts(r); return want.length > 0 && want.every((w) => have.has(w)); });
}

/** Whether the job can be done from home, going by the location it gives. */
export const isRemote = (location: string) => /\bremote\b/i.test(location);

/** Whether someone in the country can take the job, going by the location it gives. */
export function fitsPlace(location: string, remote: boolean, s: Search): boolean {
  if (s.cities.some((c) => hasTerm(location, c))) return true;
  const here = hasTerm(location, s.country);
  const anywhere = !location.trim() || /\b(worldwide|anywhere|global|asia|apac|place not stated)\b/i.test(location);
  if (remote || isRemote(location)) return s.remote && (here || anywhere || /^\s*remote\s*$/i.test(location));
  return here && (s.cities.length === 0 || plain(location) === plain(s.country));
}

/** Some companies leave a post up for years after the job is filled. */
export const isStale = (posted: string, now = Date.now()) => now - Date.parse(posted) > 180 * 86_400_000;

// ---------- Published addresses ----------

const EMAIL = /[a-z0-9][a-z0-9._%+-]{0,63}@(?:[a-z0-9-]+\.)+[a-z]{2,24}/gi;
const ROLE = /^(careers?|jobs?|hr|hiring|recruit(ing|ment|er)?s?|talent([._-]?acquisition)?|people|cv|cvs|resumes?|apply|applications?|join(us)?|work(withus)?|human[._-]?resources?)([._+-]?[a-z0-9]*)$/i;
const NOT_PEOPLE = /^(no-?reply|do-?not-?reply|privacy|legal|dpo|gdpr|abuse|support|help|sales|billing|press|media|marketing|webmaster|postmaster|accommodations?|security|info-?sec)/i;
const domainOf = (host: string) => host.replace(/^www\./, "").split(".").slice(-(/\.(com|net|org|edu|gov|co)\.[a-z]{2}$/.test(host) ? 3 : 2)).join(".").toLowerCase();

export const emailsIn = (text: string) => [...new Set((text.replace(/\s*[[(]\s*at\s*[\])]\s*/gi, "@").replace(/\s*[[(]\s*dot\s*[\])]\s*/gi, ".").match(EMAIL) ?? []).map((e) => e.toLowerCase().replace(/\.$/, "")).filter((e) => !/\.(png|jpe?g|gif|svg|webp|css|js)$/.test(e)))];

/** Addresses the post itself gives. The job board's own addresses and help desks are left out. */
export function applyAddresses(text: string, url: string): string[] {
  const board = domainOf(new URL(url).hostname);
  return emailsIn(text).filter((e) => {
    const [name, domain] = e.split("@");
    return !NOT_PEOPLE.test(name) && (domainOf(domain) !== board || ROLE.test(name));
  }).slice(0, 5);
}
/** Shared careers addresses on a company's own site. Never one person's. */
export const careersAddresses = (text: string, url: string) => {
  const site = domainOf(new URL(url).hostname);
  return emailsIn(text).filter((e) => ROLE.test(e.split("@")[0]) && domainOf(e.split("@")[1]) === site);
};
