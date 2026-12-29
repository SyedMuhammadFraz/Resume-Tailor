import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { clean, hasTerm } from "@/lib/core/match";

/** Says what is calling without saying who. */
const AGENT = "ResumeTailor/1.0 (personal job search)";
const MB = 1024 * 1024;

/** Sites whose rules forbid automated reading, or whose rules could not be confirmed. Never opened. */
const OFF_LIMITS = /(^|\.)(linkedin\.com|indeed\.com|glassdoor\.[a-z.]+|rozee\.pk|mustakbil\.com|facebook\.com|instagram\.com|x\.com|twitter\.com)$/i;
export const isOffLimits = (url: string) => { try { return OFF_LIMITS.test(new URL(url).hostname); } catch { return true; } };

/** Why a page could not be read. `gone`: the site said it no longer exists. `tooOften`: the site asked for fewer requests. */
export class WebError extends Error {
  constructor(message: string, public gone = false, public tooOften = false) { super(message); }
}

function isPrivate(ip: string): boolean {
  const v4 = ip.replace(/^::ffff:/i, "");
  if (isIP(v4) === 4) {
    const [a, b] = v4.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && (b === 168 || b === 0)) || (a === 198 && (b === 18 || b === 19));
  }
  return /^(::1?$|f[cde]|ff|64:ff9b)/i.test(ip);
}

/** Links come from strangers, so one that points at this computer or its network is refused. */
async function assertPublic(url: URL) {
  if (!/^https?:$/.test(url.protocol) || url.port || url.username) throw new WebError("The link is not an ordinary web address.");
  if (OFF_LIMITS.test(url.hostname)) throw new WebError("This site does not allow apps to read it.");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const found = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => []);
  if (!found.length) throw new WebError("The site could not be found.");
  if (found.some((f) => isPrivate(f.address))) throw new WebError("The link does not point to a public site.");
}

type Page = { url: string; status: number; text: string };

async function request(url: URL, accept: string, limit: number): Promise<Page & { location: string | null }> {
  const standIn = process.env.RESUME_TAILOR_TEST_WEB; // tests only: every request goes to a local stand-in
  if (!standIn) await assertPublic(url);
  let res: Response;
  try {
    res = await fetch(standIn ? `${standIn}/?u=${encodeURIComponent(url.href)}` : url, { redirect: "manual", headers: { "user-agent": AGENT, accept }, signal: AbortSignal.timeout(20_000), cache: "no-store" });
  } catch {
    throw new WebError("The site did not answer.");
  }
  const location = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    if (!location && res.body) for await (const c of res.body as unknown as AsyncIterable<Uint8Array>) {
      size += c.length;
      if (size > limit) throw new WebError("The page is too large to read.");
      chunks.push(c);
    } else await res.body?.cancel();
  } catch (e) {
    throw e instanceof WebError ? e : new WebError("The site stopped answering.");
  }
  return { url: url.href, status: res.status, text: Buffer.concat(chunks).toString("utf8"), location };
}

// ---------- robots.txt ----------

type Rule = { allow: boolean; path: string };
const robots = new Map<string, { at: number; rules: Rule[] | null }>();

export function rulesFor(txt: string, agent = "resumetailor"): Rule[] {
  const groups: { agents: string[]; rules: Rule[] }[] = [];
  let open = false;
  for (const raw of txt.split(/\r?\n/)) {
    const m = raw.replace(/#.*/, "").match(/^\s*([a-z-]+)\s*:\s*(.*?)\s*$/i);
    if (!m) continue;
    const key = m[1].toLowerCase();
    if (key === "user-agent") {
      if (!open) groups.push({ agents: [], rules: [] });
      groups.at(-1)!.agents.push(m[2].toLowerCase());
      open = true;
    } else if (key === "allow" || key === "disallow") {
      open = false;
      if (m[2]) groups.at(-1)?.rules.push({ allow: key === "allow", path: m[2] });
    }
  }
  const mine = groups.filter((g) => g.agents.some((a) => a !== "*" && agent.includes(a)));
  return (mine.length ? mine : groups.filter((g) => g.agents.includes("*"))).flatMap((g) => g.rules);
}
export function allows(rules: Rule[], path: string): boolean {
  const hits = rules.filter((r) => new RegExp(`^${r.path.replace(/[.+?^{}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\$(?!$)/g, "\\$")}`).test(path));
  const best = Math.max(-1, ...hits.map((r) => r.path.length));
  return !hits.some((r) => r.path.length === best && !r.allow) || hits.some((r) => r.path.length === best && r.allow);
}
async function assertAllowed(url: URL) {
  let known = robots.get(url.origin);
  if (!known || Date.now() - known.at > 86_400_000) {
    let page = await request(new URL("/robots.txt", url), "text/plain", MB).catch(() => null);
    if (page?.location) page = await request(new URL(page.location, url), "text/plain", MB).catch(() => null);
    // No file means no rules. A site that cannot answer is left alone.
    known = { at: Date.now(), rules: !page || page.status >= 500 ? null : page.status >= 300 ? [] : rulesFor(page.text) };
    if (known.rules) robots.set(url.origin, known);
  }
  if (!known.rules) throw new WebError("The site did not answer.");
  if (!allows(known.rules, url.pathname + url.search)) throw new WebError("This site does not allow apps to read this page.");
}

/** Reads a public page the way a careful visitor would: its rules first, a few redirects, a size limit. */
export async function readPage(link: string): Promise<Page> {
  let url = new URL(link);
  for (let hop = 0; hop < 6; hop++) {
    await assertAllowed(url);
    const page = await request(url, "text/html,application/xhtml+xml", 4 * MB);
    if (page.location) { url = new URL(page.location, url); continue; }
    if (page.status === 404 || page.status === 410) throw new WebError("The page is gone.", true);
    if (page.status >= 400) throw new WebError(page.status === 403 || page.status === 429 ? "The site blocks apps from reading it." : `The site answered with an error (${page.status}).`);
    return page;
  }
  throw new WebError("The link redirects too many times.");
}

/** Reads a feed that a job board publishes for apps to use. */
export async function readFeed(link: string): Promise<any> {
  const page = await request(new URL(link), "application/json", 25 * MB);
  if (page.status === 404) throw new WebError("The page is gone.", true);
  if (page.status === 429) throw new WebError("The site was asked too often. Try again in an hour or two.", false, true);
  if (page.status !== 200) throw new WebError(`The site answered with an error (${page.status}).`);
  try { return JSON.parse(page.text); } catch { throw new WebError("The site sent something unreadable."); }
}

// ---------- Reading a job post ----------

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "-", mdash: "-", bull: "•", rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"', hellip: "..." };
export const decode = (s: string) => s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (m, e: string) => {
  if (e[0] !== "#") return ENTITIES[e.toLowerCase()] ?? m;
  const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : " ";
});
export const htmlToText = (html: string) =>
  decode(html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|template|head)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<(br|\/p|\/div|\/li|\/h\d|\/tr|\/ul|\/ol|\/section)\b[^>]*>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<[^>]+>/g, " "))
    .split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter((l) => l && l !== "-").join("\n");

const list = (v: unknown): any[] => (Array.isArray(v) ? v : v == null ? [] : [v]);
const str = (v: unknown) => (typeof v === "string" || typeof v === "number" ? decode(String(v)).trim() : "");

/** The job details that many sites add to a page for search engines. */
function jobPosting(html: string): any | null {
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const data = JSON.parse(m[1]);
      const hit = [...list(data), ...list(data?.["@graph"])].find((x) => list(x?.["@type"]).includes("JobPosting"));
      if (hit) return hit;
    } catch { /* not every site writes it correctly */ }
  }
  return null;
}

const CLOSED = [
  /\b(job|position|vacancy|posting|role|opening|advert\w*|requisition)\b[^.\n]{0,60}\b(no longer (available|open|active|accepting)|(has|have) (been )?(filled|closed|expired|removed)|is (now )?(closed|expired|filled))\b/i,
  /\bno longer accepting applications\b/i,
  /\bapplications? (are|is|have|has)( now| been)* closed\b/i,
];

export type Post = { state: "open" | "closed" | "unchecked"; why: string; text: string; visible: string; url: string; company: string; location: string; posted: string };

/** Opens a post and says whether it is still open. If that cannot be told, it says so rather than guessing. */
export async function readPost(link: string, title: string, today: string): Promise<Post> {
  const blank = { text: "", visible: "", url: link, company: "", location: "", posted: "" };
  let page: Page;
  try {
    page = await readPage(link);
  } catch (e) {
    if (!(e instanceof WebError)) throw e;
    return { ...blank, state: e.gone ? "closed" : "unchecked", why: e.message };
  }
  const visible = htmlToText(page.text);
  const ld = jobPosting(page.text);
  const about = ld ? htmlToText(decode(str(ld.description))) : "";
  const until = str(ld?.validThrough).slice(0, 10);
  const place = list(ld?.jobLocation).map((l) => l?.address).map((a) => (typeof a === "string" ? a : [a?.addressLocality, a?.addressRegion, a?.addressCountry?.name ?? a?.addressCountry].map(str).filter(Boolean).join(", "))).filter(Boolean);
  const remote = /telecommute/i.test(str(ld?.jobLocationType));
  const post = {
    text: (about.length > 300 ? about : visible).slice(0, 20_000), visible, url: page.url,
    company: str(ld?.hiringOrganization?.name ?? ld?.hiringOrganization), location: [remote ? "Remote" : "", [...new Set(place)].slice(0, 3).join("; ")].filter(Boolean).join(", ").slice(0, 200), posted: str(ld?.datePosted).slice(0, 10),
  };
  if (/^\d{4}-\d\d-\d\d$/.test(until) && until < today) return { ...post, state: "closed", why: `It closed on ${until}.` };
  if (!until && CLOSED.some((re) => re.test(visible))) return { ...post, state: "closed", why: "The page says it is closed." };

  const main = clean(title.replace(/\([^)]*\)|\[[^\]]*\]/g, " ")).split(/[^\p{L}\p{N}+#.]+/u).filter((w) => w.length > 1);
  const shown = `${str(ld?.title)} ${visible}`;
  const shows = main.length > 0 && main.filter((w) => hasTerm(shown, w)).length >= main.length * 0.75;
  if (!shows && new URL(page.url).pathname !== new URL(link).pathname) return { ...post, state: "closed", why: "The link now leads to a different page." };
  if (!shows || post.text.length < 300) return { ...post, state: "unchecked", why: "The post could not be read without a browser." };
  return { ...post, state: "open", why: "" };
}
