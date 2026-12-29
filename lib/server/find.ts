import { applyAddresses, companyKey, careersAddresses, fitsPlace, fitsRole, freshLeads, isRemote, linkKey, webUrl, type FoundJob, type Lead, type Search } from "@/lib/core/find";
import { termsIn, yearsAsked } from "@/lib/core/quick";
import { tooJunior, tooSenior } from "@/lib/core/seniority";
import { BOARD_NAMES, boardKey, boardOf, onBoard, readBoard, readDetail, REMOTE_FEEDS, type Board, type Open } from "./boards";
import { callClaude } from "./claude";
import { UserError } from "./errors";
import { FIND_COMPANY, FIND_JOBS } from "./prompts";
import { CompanyPagesSchema, FoundLeadsSchema } from "./schemas";
import { foundJobs, newId } from "./store";
import { parseJob, wrap } from "./tasks";
import { isOffLimits, readPage, readPost, WebError, htmlToText, type Post } from "./web";

/** Posts whose list gives no text are opened one by one, so there is a limit per search. */
const MAX_OPENED = 60;
/** Posts that could not be opened are listed too, but only a few, because they may be closed. */
const MAX_UNCHECKED = 10;
const MAX_BOARDS = 60;
/** The most jobs kept. The oldest without a CV make room for new ones. */
const MAX_KEPT = 1500;
const AT_ONCE = 6;
const RECHECK_AFTER = 2 * 86_400_000;
/** Posts opened again per search, if no list shows whether they are still open. */
const MAX_RECHECKED = 40;

const today = () => new Date().toISOString().slice(0, 10);
const line = (s: string, n = 300) => s.replace(/\s+/g, " ").trim().slice(0, n);

async function each<T, R>(list: T[], work: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: AT_ONCE }, async () => { for (let i = next++; i < list.length; i = next++) out[i] = await work(list[i]); }));
  return out;
}

async function searchWeb(s: Search): Promise<{ leads: Lead[]; boards: string[] }> {
  // Only what is needed to search. The resume, name and answers are never part of this request.
  const about = { roles: s.roles, cities: s.cities, country: s.country, remote: s.remote ? `yes, if open to people in ${s.country}` : "no", years: `${s.minYears} to ${s.maxYears}`, today: today() };
  const { jobs, boards } = await callClaude({ system: FIND_JOBS, user: wrap("search", JSON.stringify(about, null, 1)), schema: FoundLeadsSchema, effort: "low", webSearch: true });
  return {
    leads: jobs.filter((j) => j.title.trim() && webUrl.safeParse(j.url).success && !isOffLimits(j.url)).slice(0, 25).map((j) => ({ ...j, source: "Web search" })),
    boards: boards.filter((b) => webUrl.safeParse(b).success),
  };
}

const blank = (l: Lead, now: string): FoundJob => ({
  id: `found-${newId()}`, title: line(l.title), company: line(l.company), location: line(l.location).replace(/,(\s*,)+/g, ","), url: l.url, source: l.source, posted: line(l.posted, 40), foundAt: now,
  state: "new", why: "", checkedAt: null, text: "", years: null, terms: [], job: null, problem: "", hidden: false, applicationId: null, contacts: [],
});

/** A job on a list of open jobs needs no opening: the list already has its text. */
const listed = (l: Lead): Post => ({ state: "open", why: "", text: (l.text ?? "").trim(), visible: "", url: l.url, company: l.company, location: l.location, posted: l.posted });
const NOT_LISTED_NOW = { state: "closed" as const, why: "It is no longer on the company's list of open jobs.", text: "" };
const NOT_LISTED: Omit<Post, "url"> = { ...NOT_LISTED_NOW, visible: "", company: "", location: "", posted: "" };

/** The text, and what can be read from it for free. */
const withText = (text: string) => ({ text, years: yearsAsked(text), terms: termsIn(text) });

/** What opening a post adds to it. */
function opened(f: FoundJob, post: Post): FoundJob {
  const emails = applyAddresses(`${post.text}\n${post.visible}`, post.url);
  const text = post.state === "closed" ? "" : post.text.length >= 300 ? post.text : f.text;
  return {
    ...f, state: post.state, why: post.why, checkedAt: new Date().toISOString(),
    company: f.company || line(post.company), location: f.location || line(post.location), posted: f.posted || line(post.posted, 40),
    ...withText(text),
    contacts: emails.length ? emails.map((email) => ({ email, seenOn: post.url })) : f.contacts,
  };
}

export type FindResult = { added: number; closed: number; problems: string[] };

/** Looks everywhere at once, drops what is closed, seen before or unsuitable, and saves every new post. Uses Claude only for the web search, if that is wanted. */
export async function findJobs(s: Search): Promise<FindResult> {
  const problems: string[] = [];
  const orNote = <T,>(name: string, work: Promise<T>, none: T) => work.catch((e) => { problems.push(`${name}: ${e instanceof Error ? e.message : "did not work"}`); return none; });

  const known = await foundJobs.all();
  const boards = new Map<string, { board: Board; watched: boolean }>();
  const addBoard = (link: string, watched: boolean) => { const b = boardOf(link); if (b && !boards.has(boardKey(b))) boards.set(boardKey(b), { board: b, watched }); };
  s.boards.forEach((b) => { addBoard(b, true); if (!boardOf(b)) problems.push(`${b}: only career pages on ${BOARD_NAMES} can be read.`); });

  const [web, ...feeds] = await Promise.all([
    s.askClaude ? orNote("Web search", searchWeb(s), { leads: [], boards: [] }) : { leads: [], boards: [] },
    ...(s.remote ? REMOTE_FEEDS.map((f) => orNote(f.name, f.read(s), [])) : []),
  ]);
  // A company with one suitable job often has more, so its whole list is read.
  [...web.leads.map((l) => l.url), ...web.boards, ...known.filter((k) => k.state === "open").map((k) => k.url)].forEach((u) => addBoard(u, false));
  const lists = new Map<string, Awaited<ReturnType<typeof readBoard>>>();
  await each([...boards.values()].slice(0, MAX_BOARDS), async ({ board, watched }) => {
    try { lists.set(boardKey(board), await readBoard(board, s.country)); }
    catch (e) { if (watched) problems.push(`${board.slug}: ${e instanceof WebError ? e.message : "could not be read"}`); }
  });

  const suits = (o: { title: string; location: string; remote: boolean }) => fitsRole(o.title, s.roles) && fitsPlace(o.location, o.remote, s);
  let closed = 0;
  const fromWeb = web.leads.flatMap((l): Lead[] => {
    const b = boardOf(l.url);
    const open = b && lists.get(boardKey(b));
    if (!open) return [l];
    const live = onBoard(open, l.url);
    if (!live) closed++;
    return live && fitsPlace(live.location, live.remote, s) ? [live] : [];
  });
  const good = (l: Lead) => !tooSenior(l.title, s.maxYears) && !tooJunior(l.title, s.minYears) && webUrl.safeParse(l.url).success;
  const listedJobs = [...[...lists.values()].flat(), ...feeds.flat()];
  const place = (l: Open): Open => (l.remote && !isRemote(l.location) ? { ...l, location: l.location ? `Remote, ${l.location}` : "Remote" } : l);
  const all: (Lead & { detail?: string })[] = [...fromWeb, ...listedJobs.filter(suits).map(place)].filter(good);

  // Most lists give the whole text. The rest is opened, because search results are often out of date.
  const now = new Date().toISOString();
  const hasText = (l: Lead) => (l.text ?? "").trim().length >= 300;
  const leads = freshLeads(all, known);
  const toOpen = new Set(leads.filter((l) => !hasText(l)).slice(0, MAX_OPENED));
  const read = await each(leads.filter((l) => hasText(l) || toOpen.has(l)), async (l) => {
    if (hasText(l)) return opened(blank(l, now), listed(l));
    const text = l.detail ? await readDetail(l.detail).catch(() => "") : "";
    return opened(blank(l, now), text.length >= 300 ? listed({ ...l, text }) : await readPost(l.url, l.title, today()));
  });
  closed += read.filter((f) => f.state === "closed").length;
  const fresh = [
    ...freshLeads(read.filter((f) => f.state === "open"), known), // opening a post can show it is one already listed
    ...read.filter((f) => f.state === "unchecked").slice(0, MAX_UNCHECKED),
  ];

  // The same lists show which of the earlier jobs are still open, so most need no opening.
  const stillListed = new Set(listedJobs.map((l) => linkKey(l.url)));
  let recheck = MAX_RECHECKED;
  const update = (f: FoundJob): FoundJob => {
    if (f.state === "closed" || f.hidden) return f;
    const b = boardOf(f.url);
    const open = b && lists.get(boardKey(b));
    if (open ? onBoard(open, f.url) : stillListed.has(linkKey(f.url))) return { ...f, state: "open", why: "", checkedAt: now, ...(!f.terms.length && f.text && withText(f.text)) };
    if (open) { closed++; return { ...f, ...NOT_LISTED_NOW, checkedAt: now }; }
    const old = Date.parse(f.checkedAt ?? f.foundAt) < Date.now() - RECHECK_AFTER;
    return old && !f.applicationId && recheck-- > 0 ? { ...f, state: "new" } : !f.terms.length && f.text ? { ...f, ...withText(f.text) } : f;
  };
  let added = 0;
  await foundJobs.update((saved) => {
    const again = freshLeads(fresh, saved); // another search may have finished first
    added = again.length;
    const kept = [...again, ...saved.map(update)];
    let spare = Math.max(0, kept.length - MAX_KEPT);
    return kept.reverse().filter((f) => !(spare > 0 && !f.applicationId && spare--)).reverse();
  });
  return { added, closed, problems };
}

/** Opens a post again to see whether it is still open. Free. */
export async function checkFound(id: string): Promise<FoundJob> {
  const f = await foundJobs.get(id);
  if (f.state !== "new") return f;
  const board = boardOf(f.url);
  const open = board && board.kind !== "smartrecruiters" ? await readBoard(board).catch(() => null) : null;
  const live = open && onBoard(open, f.url);
  const post = live ? { ...listed(live), url: f.url } : open ? { ...NOT_LISTED, url: f.url } : await readPost(f.url, f.title, today());
  return foundJobs.patch(id, (x) => opened(x, post));
}

/** Asks Claude what a post wants, so it can be scored exactly and a CV can be made for it. Text pasted by the person is used instead of the saved text. */
export async function readFound(id: string, pasted?: string): Promise<FoundJob> {
  const f = pasted ? await foundJobs.patch(id, (x) => ({ ...x, state: "open", why: "", checkedAt: new Date().toISOString(), ...withText(pasted), job: null, problem: "" })) : await checkFound(id);
  if (f.state === "closed" || f.job || f.text.length < 300) return f;
  try {
    const { job } = await parseJob([f.title, f.company, f.location, "", f.text].join("\n"), "low");
    // The title and company come from the post itself, not from the reading of it.
    return await foundJobs.patch(id, (x) => ({ ...x, problem: "", job: { ...job, title: x.title || job.title, company: x.company || job.company, titleVariants: [...new Set([job.title, ...job.titleVariants])].slice(0, 10) } }));
  } catch (e) {
    if (!(e instanceof UserError)) throw e;
    return foundJobs.patch(id, (x) => ({ ...x, problem: e.message.slice(0, 500) }));
  }
}

/** Looks for a shared careers address on a company's own site. Only addresses that are really on a page are returned. */
export async function findCareersAddress(company: string, website: string): Promise<{ company: string; found: { email: string; seenOn: string }[]; looked: string[] }> {
  let site = website;
  let pages: string[] = [];
  let name = company;
  const answer = await callClaude({ system: FIND_COMPANY, user: wrap("company", JSON.stringify({ company, website })), schema: CompanyPagesSchema, effort: "low", webSearch: true });
  if (!site) site = answer.website;
  if (!webUrl.safeParse(site).success) throw new UserError(`The website of "${company}" could not be found. Add its address and try again.`, 404);
  name ||= answer.company;
  const host = (u: string) => new URL(u).hostname.replace(/^www\./, "").split(".").slice(-2).join(".");
  const base = new URL(site).origin;
  pages = [...new Set([...answer.pages.filter((p) => webUrl.safeParse(p).success && host(p) === host(site)), site, `${base}/careers`, `${base}/contact`])].slice(0, 6);
  const found = new Map<string, string>();
  const looked: string[] = [];
  await Promise.all(pages.map(async (p) => {
    try {
      const page = await readPage(p);
      if (host(page.url) !== host(site)) return;
      looked.push(page.url);
      const mailto = [...page.text.matchAll(/mailto:([^"'?>\s]+)/gi)].map((m) => { try { return decodeURIComponent(m[1]); } catch { return ""; } }).join(" ");
      careersAddresses(`${htmlToText(page.text)} ${mailto}`, page.url).forEach((e) => found.has(e) || found.set(e, page.url));
    } catch (e) { if (!(e instanceof WebError)) throw e; }
  }));
  return { company: line(name) || companyKey(company), found: [...found].slice(0, 5).map(([email, seenOn]) => ({ email, seenOn })), looked };
}
