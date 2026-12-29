import { z } from "zod";

// Shapes the model fills in. IDs are added by the app, except where the model must point at one.

export const ParsedResumeSchema = z.object({
  contact: z.object({ name: z.string(), email: z.string(), phone: z.string(), location: z.string(), links: z.array(z.string()) }),
  headline: z.string(),
  summary: z.string(),
  skills: z.array(z.string()),
  experience: z.array(z.object({ company: z.string(), title: z.string(), location: z.string(), start: z.string(), end: z.string(), bullets: z.array(z.string()) })),
  projects: z.array(z.object({ name: z.string(), description: z.string(), link: z.string(), bullets: z.array(z.string()) })),
  education: z.array(z.object({ school: z.string(), degree: z.string(), start: z.string(), end: z.string(), details: z.string() })),
  certifications: z.array(z.object({ name: z.string(), issuer: z.string(), date: z.string() })),
});
export type ParsedResume = z.infer<typeof ParsedResumeSchema>;

const skill = z.object({ wording: z.string(), term: z.string(), variants: z.array(z.string()), sentence: z.string() });

export const ParsedJobSchema = z.object({
  title: z.string(),
  titleVariants: z.array(z.string()),
  company: z.string(),
  yearsRequired: z.number().nullable(),
  yearsSentence: z.string(),
  requiredSkills: z.array(skill),
  preferredSkills: z.array(skill),
  responsibilities: z.array(z.object({ wording: z.string(), keywords: z.array(z.string()), sentence: z.string() })),
  education: z.array(z.object({ wording: z.string(), degreeLevel: z.enum(["none", "associate", "bachelor", "master", "doctorate"]), fields: z.array(z.string()), sentence: z.string() })),
  certifications: z.array(skill),
});
export type ParsedJob = z.infer<typeof ParsedJobSchema>;

const line = z.object({ text: z.string(), replaces: z.array(z.string()), sources: z.array(z.string()), reason: z.string() });

export const TailorSchema = z.object({
  headline: line,
  summary: line,
  skills: z.array(line),
  experience: z.array(z.object({ entryId: z.string(), bullets: z.array(line) })),
  projects: z.array(z.object({ entryId: z.string(), bullets: z.array(line) })),
  removed: z.array(z.object({ id: z.string(), reason: z.string() })),
  questions: z.array(z.string()),
});

export const FoundLeadsSchema = z.object({
  jobs: z.array(z.object({ title: z.string(), company: z.string(), location: z.string(), url: z.string(), posted: z.string() })),
  boards: z.array(z.string()),
});
export const CompanyPagesSchema = z.object({ company: z.string(), website: z.string(), pages: z.array(z.string()) });
export const EmailSchema = z.object({ subject: z.string(), body: z.string() });
