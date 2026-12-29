import type { Resume, Fact } from "./types";
import { sourceMap } from "./factcheck";
import { aliasesOf, clean, findForm, formsOf, hasTerm, KNOWN_TERMS } from "./match";

/**
 * Reads a job post without Claude: the years it asks for and the tools it names.
 * Rougher than the real reading, but free, so it can be done for every job on the list.
 */

// ---------- Years ----------

export type Years = { min: number; max: number | null };

const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const N = `(\\d{1,2}|${WORDS.join("|")})(?:\\s*\\(\\d{1,2}\\))?`;
const YEARS = new RegExp(`(?<![\\d.$])${N}\\s*(\\+|plus)?(?:\\s*(?:-|to|or)\\s*${N}\\s*(\\+)?)?\\s*(?:or more\\s+)?(?:years?|yrs?)\\b`, "gi");
const toNumber = (s: string) => (/^\d/.test(s) ? Number(s) : WORDS.indexOf(s.toLowerCase()));

/** The years of experience a post asks for, or null if it does not say. If it names several, the highest counts. */
export function yearsAsked(post: string): Years | null {
  const text = clean(post);
  const asked: Years[] = [];
  for (const m of text.matchAll(YEARS)) {
    const before = text.slice(Math.max(0, m.index - 60), m.index);
    const after = text.slice(m.index + m[0].length, m.index + m[0].length + 90);
    // "We have 15 years of experience" is about the company, and "3 years ago" is not experience.
    if (/\b(we|we've|our|company|founded|agency|firm|past|last)\b[^.:;]{0,40}$/i.test(before) || /^\s*(ago|old|of age|in business)\b/i.test(after)) continue;
    if (!/^[^.;]*\b(experience|expertise|working|developing|building|designing|hands-on|background|professional|industry|exp)\b/i.test(after) && !/\b(experience|exp)\b[^.;]{0,45}$/i.test(before)) continue;
    const lo = toNumber(m[1]);
    const hi = m[3] ? toNumber(m[3]) : null;
    if (lo > 15) continue;
    if (/\b(up to|maximum( of)?|max\.?|less than|under)\s*$/i.test(before)) asked.push({ min: 0, max: lo });
    else asked.push({ min: lo, max: hi !== null && !m[4] && hi >= lo ? hi : null });
  }
  if (asked.length) return asked.reduce((a, b) => (b.min > a.min ? b : a));
  return /\bfresh (graduates?|candidates?)\b|\bfreshers?\b|\bno (prior |previous )?experience (is )?(required|needed|necessary)\b/i.test(text) ? { min: 0, max: 1 } : null;
}

export type YearsFit = "fits" | "unstated" | "less" | "more";
/** A job fits if someone with a number of years in the range could apply: "3-5 years" fits 1 to 3, "4+" does not. */
export function fitsYears(asked: Years | null, range: { minYears: number; maxYears: number }): YearsFit {
  if (!asked) return "unstated";
  if (asked.min > range.maxYears) return "more";
  return asked.max !== null && asked.max < range.minYears ? "less" : "fits";
}

// ---------- Tools and skills ----------

const MORE = "REST API,RAG,LangChain,LangGraph,LlamaIndex,OpenAI,Claude,Gemini,Hugging Face,vector database,pgvector,Pinecone,prompt engineering,fine-tuning,AI agents,MCP,computer vision,deep learning,generative AI,n8n,Zapier,microservices,WebSockets,gRPC,ASP.NET,Entity Framework,SQL Server,NestJS,React Native,Flutter,Android,iOS,Celery,SQLAlchemy,Supabase,Firebase,DigitalOcean,OpenSearch,Sidekiq,RSpec,Symfony,CodeIgniter,Magento,Odoo,Webpack,Git,OAuth,Stripe,Twilio,system design,data structures,unit testing,Agile,ETL,data pipelines,Spark,MLOps,OpenCV,Solidity,Web3,embedded systems".split(",");
/** Each thing once, with the names that are safe to look for in a post. */
const TERMS = [...[...KNOWN_TERMS, ...MORE].reduce((m, t) => { const name = aliasesOf(t)[0] ?? t; return m.set(name, [...(m.get(name) ?? []), t]); }, new Map<string, string[]>())];

export const termsIn = (post: string): string[] => TERMS.filter(([, forms]) => forms.some((f) => hasTerm(post, f))).map(([name]) => name);

export type Quick = { have: string[]; missing: string[]; /** 0 to 1, for sorting. A post that names only one or two tools counts for less. */ rank: number };

/** Compares posts with everything the person gave: the resume and the answers, leaving out what they said they have not done. */
export function quickMatcher(resume: Resume, facts: Fact[]): (terms: string[]) => Quick {
  const mine = [...sourceMap(resume, facts).values()].map((s) => s.text).join(" | ");
  const known = new Map<string, boolean>();
  const has = (t: string) => { let k = known.get(t); if (k === undefined) known.set(t, (k = findForm(mine, formsOf(t)) !== null)); return k; };
  return (terms) => {
    const have = terms.filter(has);
    return { have, missing: terms.filter((t) => !has(t)), rank: (have.length + 1) / (terms.length + 3) };
  };
}
