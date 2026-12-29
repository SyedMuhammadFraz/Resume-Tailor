import { fitsRole, type Lead, type Search } from "@/lib/core/find";
import { decode, htmlToText, readFeed, readPage, WebError } from "./web";

/** A company's own career page on a service that publishes its open jobs for apps to read. */
export type Board = { kind: "greenhouse" | "lever" | "workable" | "ashby" | "smartrecruiters" | "recruitee" | "breezy"; slug: string; eu?: boolean };
export const BOARD_NAMES = "Greenhouse, Lever, Workable, Ashby, SmartRecruiters, Recruitee and Breezy";

export function boardOf(link: string): Board | null {
  const u = new URL(link);
  const [first] = u.pathname.split("/").filter(Boolean);
  const slug = (s: string | null | undefined) => (s && /^[\w.%-]{1,80}$/.test(s) ? s : null);
  const make = (kind: Board["kind"], s: string | null, eu = false): Board | null => (s ? { kind, slug: s, ...(eu && { eu }) } : null);
  if (/(^|\.)greenhouse\.io$/.test(u.hostname)) return make("greenhouse", slug(first === "embed" ? u.searchParams.get("for") : first));
  if (/^jobs(\.eu)?\.lever\.co$/.test(u.hostname)) return make("lever", slug(first), u.hostname.includes(".eu."));
  if (u.hostname === "apply.workable.com") return first === "api" || first === "j" ? null : make("workable", slug(first));
  if (/^[\w-]+\.workable\.com$/.test(u.hostname) && !/^(www|jobs|help|resources)\./.test(u.hostname)) return make("workable", slug(u.hostname.split(".")[0]));
  if (u.hostname === "jobs.ashbyhq.com") return make("ashby", slug(first));
  if (/^(careers|jobs)\.smartrecruiters\.com$/.test(u.hostname)) return first === "oneclick-ui" ? null : make("smartrecruiters", slug(first));
  const own = u.hostname.match(/^([\w-]+)\.(recruitee\.com|breezy\.hr)$/);
  if (own && !/^(www|app|help|support|api|docs|marketplace)$/.test(own[1])) return make(own[2] === "breezy.hr" ? "breezy" : "recruitee", own[1]);
  return null;
}
export const boardKey = (b: Board) => `${b.kind}:${b.slug.toLowerCase()}`;

/** `detail`: where to read the text, for lists that only give titles. */
export type Open = Lead & { remote: boolean; ref: string; detail?: string };
const day = (v: unknown) => { const d = new Date(typeof v === "number" && v < 1e11 ? v * 1000 : (v as string)); return v && !Number.isNaN(d.getTime()) ? d.toISOString().slice(0, 10) : ""; };
const cap = (s: string) => s.slice(0, 20_000);
const nice = (slug: string) => decodeURIComponent(slug).replace(/[-_]\d*$|[-_]+/g, " ").trim().replace(/\b\w/g, (c) => c.toUpperCase());

const HOUR = 3_600_000;
const recent = new Map<string, { at: number; jobs: Open[] }>();
let turn: Promise<unknown> = Promise.resolve();
let restUntil = 0;

/** Workable refuses callers that ask often, so its boards are read one at a time, and not at all for an hour after a refusal. */
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const mine = turn.then(async () => {
    if (Date.now() < restUntil) throw new WebError("Workable was asked too often. Try again in an hour or two.", false, true);
    try { return await work(); }
    catch (e) { if (e instanceof WebError && e.tooOften) restUntil = Date.now() + HOUR; throw e; }
  });
  turn = mine.catch(() => {}).then(() => new Promise((r) => setTimeout(r, 1000)));
  return mine;
}

/** Every job a company has open now, at most an hour old. A post that is not in this list is closed. */
export async function readBoard(b: Board, country = "Pakistan"): Promise<Open[]> {
  const key = b.kind === "smartrecruiters" ? `${boardKey(b)}:${country}` : boardKey(b);
  const old = recent.get(key);
  if (old && Date.now() - old.at < HOUR) return old.jobs;
  const jobs = await (b.kind === "workable" ? inTurn(() => fetchBoard(b, country)) : fetchBoard(b, country));
  recent.set(key, { at: Date.now(), jobs });
  return jobs;
}

/** "Pakistan" is "pk" in the lists of large companies, which are too long to read without choosing a country. */
export function countryCode(name: string): string | null {
  const names = new Intl.DisplayNames("en", { type: "region" });
  const abc = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];
  return abc.flatMap((a) => abc.map((b) => a + b)).find((c) => names.of(c)?.toLowerCase() === name.trim().toLowerCase())?.toLowerCase() ?? null;
}

async function fetchBoard(b: Board, country: string): Promise<Open[]> {
  const s = b.slug;
  if (b.kind === "greenhouse") {
    const { jobs = [] } = await readFeed(`https://boards-api.greenhouse.io/v1/boards/${s}/jobs?content=true`);
    return jobs.map((j: any) => ({ title: j.title, company: j.company_name || nice(s), location: j.location?.name ?? "", url: j.absolute_url, source: "Company career page", posted: day(j.first_published ?? j.updated_at), text: cap(htmlToText(decode(j.content ?? ""))), remote: /remote/i.test(j.location?.name ?? ""), ref: String(j.id) }));
  }
  if (b.kind === "lever") {
    const jobs = await readFeed(`https://api.${b.eu ? "eu." : ""}lever.co/v0/postings/${s}?mode=json`);
    return jobs.map((j: any) => ({ title: j.text, company: nice(s), location: [...new Set([j.categories?.location, ...(j.categories?.allLocations ?? [])])].filter(Boolean).join("; ").slice(0, 200), url: j.hostedUrl, source: "Company career page", posted: day(j.createdAt), text: cap([j.descriptionPlain, ...(j.lists ?? []).map((l: any) => `${l.text}\n${htmlToText(l.content ?? "")}`), j.additionalPlain].filter(Boolean).join("\n\n")), remote: j.workplaceType === "remote" || /remote/i.test(j.text), ref: j.id }));
  }
  if (b.kind === "workable") {
    const { name, jobs = [] } = await readFeed(`https://apply.workable.com/api/v1/widget/accounts/${s}?details=true`);
    return jobs.map((j: any) => ({ title: j.title, company: name || nice(s), location: [j.city, j.country].filter(Boolean).join(", "), url: j.url, source: "Company career page", posted: day(j.published_on), text: cap(htmlToText(j.description ?? "")), remote: !!j.telecommuting, ref: j.shortcode }));
  }
  if (b.kind === "smartrecruiters") {
    const code = countryCode(country);
    const api = `https://api.smartrecruiters.com/v1/companies/${s}/postings`;
    const pages: any[] = [];
    for (let offset = 0; offset < 300; offset += 100) {
      const page = await readFeed(`${api}?${new URLSearchParams({ limit: "100", offset: String(offset), ...(code && { country: code }) })}`);
      pages.push(...(page.content ?? []));
      if (pages.length >= (page.totalFound ?? 0)) break;
    }
    return pages.map((j: any) => ({ title: j.name, company: j.company?.name || nice(s), location: j.location?.fullLocation || [j.location?.city, country].filter(Boolean).join(", "), url: `https://jobs.smartrecruiters.com/${j.company?.identifier ?? s}/${j.id}`, source: "Company career page", posted: day(j.releasedDate), remote: !!j.location?.remote, ref: String(j.id), detail: `${api}/${j.id}` }));
  }
  if (b.kind === "recruitee") {
    const { offers = [] } = await readFeed(`https://${s}.recruitee.com/api/offers/`);
    return offers.map((j: any) => ({ title: j.title, company: j.company_name || nice(s), location: [j.city, j.country].filter(Boolean).join(", ") || j.location || "", url: j.careers_url, source: "Company career page", posted: day(j.published_at), text: cap(htmlToText(`${j.description ?? ""}\n${j.requirements ?? ""}`)), remote: !!j.remote, ref: `/o/${j.slug}` }));
  }
  if (b.kind === "breezy") {
    const jobs = await readFeed(`https://${s}.breezy.hr/json`);
    return jobs.map((j: any) => ({ title: j.name, company: j.company?.name || nice(s), location: [...new Set([j.location, ...(j.locations ?? [])].map((l: any) => [l?.city, l?.country?.name].filter(Boolean).join(", ")))].filter(Boolean).join("; ").slice(0, 200), url: j.url, source: "Company career page", posted: day(j.published_date), remote: !!j.location?.is_remote, ref: String(j.id) }));
  }
  const { jobs = [] } = await readFeed(`https://api.ashbyhq.com/posting-api/job-board/${s}`);
  return jobs.filter((j: any) => j.isListed !== false).map((j: any) => ({ title: j.title, company: nice(s), location: [j.location, ...(j.secondaryLocations ?? []).map((l: any) => l.location)].filter(Boolean).join("; ").slice(0, 200), url: j.jobUrl, source: "Company career page", posted: day(j.publishedAt), text: cap(j.descriptionPlain ?? ""), remote: !!j.isRemote, ref: j.id }));
}
/** The text of a job from a list that only gives titles. */
export async function readDetail(url: string): Promise<string> {
  const { jobAd } = await readFeed(url);
  const parts = ["jobDescription", "qualifications", "additionalInformation"].map((k) => jobAd?.sections?.[k]).filter((p) => p?.text);
  return cap(parts.map((p) => `${p.title ?? ""}\n${htmlToText(p.text)}`).join("\n\n"));
}

/** The open job a link points to, if it is still on the board. */
export const onBoard = (open: Open[], link: string) => open.find((o) => link.toLowerCase().includes(o.ref.toLowerCase())) ?? null;

// ---------- Remote job boards that publish a feed ----------

// They ask apps not to call often, and their lists change slowly.
const kept = new Map<string, { at: number; data: unknown }>();
async function occasionally<T>(url: string, hours: number, read: (url: string) => Promise<T>): Promise<T> {
  const old = kept.get(url);
  if (old && Date.now() - old.at < hours * HOUR) return old.data as T;
  const data = await read(url);
  kept.set(url, { at: Date.now(), data });
  return data;
}

async function himalayas(role: string, s: Search): Promise<any[]> {
  const found: any[] = [];
  // Best matches come first, so the first page without a fitting title is the last one worth reading.
  for (let page = 1; page <= 8; page++) {
    const query = new URLSearchParams({ q: role, country: s.country, ...(s.maxYears < 5 && { seniority: "Entry-level,Mid-level" }), page: String(page) });
    const { jobs = [], totalCount = 0 } = await occasionally(`https://himalayas.app/jobs/api/search?${query}`, 1, readFeed);
    const fit = jobs.filter((j: any) => fitsRole(decode(j.title ?? ""), [role]));
    found.push(...fit);
    if (!fit.length || page * 20 >= totalCount) break;
  }
  return found;
}
const WWR = ["full-stack-programming", "back-end-programming", "front-end-programming", "programming", "devops-sysadmin"];
const tag = (item: string, name: string) => decode((item.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`))?.[1] ?? "").replace(/^\s*<!\[CDATA\[|\]\]>\s*$/g, "")).trim();

export const REMOTE_FEEDS: { name: string; read: (s: Search) => Promise<Open[]> }[] = [
  {
    name: "Himalayas",
    read: async (s) => {
      const queue = [...s.roles];
      const pages: any[] = [];
      await Promise.all([1, 2, 3].map(async () => { for (let r = queue.shift(); r; r = queue.shift()) pages.push(...(await himalayas(r, s))); }));
      return pages.filter((j: any) => !j.expiryDate || day(j.expiryDate) >= new Date().toISOString().slice(0, 10)).map((j: any) => {
        const open: string[] = (j.locationRestrictions ?? []).map((l: any) => l?.name ?? String(l));
        return { title: decode(j.title ?? ""), company: decode(j.companyName ?? ""), location: !open.length ? "Remote, worldwide" : open.some((l) => l.toLowerCase() === s.country.toLowerCase()) ? `Remote, open to ${s.country}` : `Remote, ${open.slice(0, 3).join(", ")}`, url: j.guid || j.applicationLink, source: "Himalayas", posted: day(j.pubDate), text: cap(htmlToText(j.description ?? "")), remote: true, ref: String(j.guid) };
      });
    },
  },
  {
    name: "We Work Remotely",
    read: async () => {
      const feeds = await Promise.allSettled(WWR.map((c) => occasionally(`https://weworkremotely.com/categories/remote-${c}-jobs.rss`, 6, async (u) => (await readPage(u)).text)));
      const got = feeds.flatMap((f) => (f.status === "fulfilled" ? [f.value] : []));
      if (!got.length) throw (feeds[0] as PromiseRejectedResult).reason;
      return got.flatMap((xml) => xml.match(/<item>[\s\S]*?<\/item>/g) ?? []).map((item) => {
        const [, company, title] = tag(item, "title").match(/^(.*?):\s+(.*)$/) ?? ["", "", tag(item, "title")];
        const link = tag(item, "link");
        return { title, company, location: `Remote, ${tag(item, "region") || "worldwide"}`, url: link, source: "We Work Remotely", posted: day(tag(item, "pubDate")), text: cap(htmlToText(tag(item, "description"))), remote: true, ref: link };
      });
    },
  },
  {
    name: "Jobicy",
    read: async () => ((await occasionally("https://jobicy.com/api/jobs?count=100&industry=dev", 6, readFeed)).jobs ?? []).map((j: any) => ({ title: decode(j.jobTitle ?? ""), company: decode(j.companyName ?? ""), location: `Remote, ${decode(j.jobGeo ?? "") || "worldwide"}`, url: j.url, source: "Jobicy", posted: day(j.pubDate), text: cap(htmlToText(j.jobDescription ?? "")), remote: true, ref: String(j.id) })),
  },
  {
    name: "Remotive",
    read: async () => ((await occasionally("https://remotive.com/api/remote-jobs?category=software-dev", 6, readFeed)).jobs ?? []).map((j: any) => ({ title: decode(j.title ?? ""), company: decode(j.company_name ?? ""), location: `Remote, ${j.candidate_required_location || "worldwide"}`, url: j.url, source: "Remotive", posted: day(j.publication_date), text: cap(htmlToText(j.description ?? "")), remote: true, ref: String(j.id) })),
  },
  {
    name: "Remote OK",
    read: async () => (await occasionally("https://remoteok.com/api", 6, readFeed)).filter((j: any) => j.position).map((j: any) => ({ title: decode(j.position), company: decode(j.company ?? ""), location: j.location ? `Remote, ${decode(j.location)}` : "Remote, place not stated", url: j.url, source: "Remote OK", posted: day(j.date), text: cap(htmlToText(j.description ?? "")), remote: true, ref: String(j.id) })),
  },
];
