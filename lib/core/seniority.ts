import { hasTerm } from "./match";

/** Internships and the like, for someone who already has experience. */
export const tooJunior = (title: string, minYears: number) => minYears >= 1 && /\b(intern|interns|internship|trainee|apprentice(ship)?)\b/i.test(title);

/** Titles that ask for far more experience than the person's limit. "Lead" as in "lead generation" is not a level. */
export function tooSenior(title: string, maxYears: number): boolean {
  if (maxYears < 8 && /\b(principal|staff|director|head of|vp|vice president|chief|c[te]o|architect)\b/i.test(title)) return true;
  return maxYears < 5 && (["senior", "sr", "sr.", "manager", "expert"].some((t) => hasTerm(title, t)) || /\b(tech(nical)?|team|engineering)\s+lead\b|\blead\s+(?!gen)\w*\s*(engineer|developer|scientist)/i.test(title));
}
