import { z } from "zod";

// ---------- Resume ----------

const id = z.string().regex(/^[a-z0-9-]{1,64}$/);
const text = z.string().max(5000);

export const ItemSchema = z.object({ id, text });

export const ContactSchema = z.object({
  name: text,
  email: text,
  phone: text,
  location: text,
  links: z.array(text).max(20),
});

export const ExperienceSchema = z.object({
  id,
  company: text,
  title: text,
  location: text,
  start: text,
  end: text,
  bullets: z.array(ItemSchema).max(60),
});

export const ProjectSchema = z.object({
  id,
  name: text,
  description: text,
  link: text,
  bullets: z.array(ItemSchema).max(60),
});

export const EducationSchema = z.object({
  id,
  school: text,
  degree: text,
  start: text,
  end: text,
  details: text,
});

export const CertificationSchema = z.object({ id, name: text, issuer: text, date: text });

export const ResumeSchema = z.object({
  contact: ContactSchema,
  headline: text,
  summary: text,
  skills: z.array(ItemSchema).max(200),
  experience: z.array(ExperienceSchema).max(40),
  projects: z.array(ProjectSchema).max(40),
  education: z.array(EducationSchema).max(20),
  certifications: z.array(CertificationSchema).max(40),
});

export type Resume = z.infer<typeof ResumeSchema>;
export type Item = z.infer<typeof ItemSchema>;
export type Experience = z.infer<typeof ExperienceSchema>;
export type Project = z.infer<typeof ProjectSchema>;

/** An answer the person gave in the gap check. `entryId` is the job or project it belongs to. */
export const FactSchema = z.object({
  id,
  requirement: text,
  text: text.min(1),
  entryId: id.nullable(),
  createdAt: z.string(),
});
export type Fact = z.infer<typeof FactSchema>;

// ---------- Job ----------

export const RequirementKind = z.enum(["required", "preferred", "responsibility", "education", "certification"]);

export const RequirementSchema = z.object({
  id,
  kind: RequirementKind,
  /** Exact words from the job description. */
  wording: text,
  /** Short term to look for, e.g. "Kubernetes". */
  term: text,
  /** Other names for the same thing, e.g. "K8s". */
  variants: z.array(text).max(20),
  /** Responsibilities only: key phrases that would show it. */
  keywords: z.array(text).max(10),
  /** Education only. */
  degreeLevel: z.enum(["none", "associate", "bachelor", "master", "doctorate"]),
  /** The job description sentence it came from. */
  sentence: text,
});
export type Requirement = z.infer<typeof RequirementSchema>;

export const JobSchema = z.object({
  title: text,
  titleVariants: z.array(text).max(10),
  company: text,
  yearsRequired: z.number().min(0).max(60).nullable(),
  yearsSentence: text,
  requirements: z.array(RequirementSchema).max(120),
  text: z.string().max(60000),
  /** Date used to count "Present", so a score never changes from one day to the next. YYYY-MM-DD */
  asOf: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});
export type Job = z.infer<typeof JobSchema>;

// ---------- Tailored version ----------

export const SectionSchema = z.enum(["headline", "summary", "skills", "experience", "projects"]);
export type Section = z.infer<typeof SectionSchema>;

export const ChangeSchema = z.object({
  id,
  section: SectionSchema,
  /** Job or project the line sits under. */
  entryId: id.nullable(),
  /** Master resume lines this one replaces. Empty for a new line. */
  replaces: z.array(id).max(60),
  /** Fact IDs the model says the line is based on. */
  sources: z.array(z.string().max(64)).max(60),
  /** What the model wrote. null means it left the line out. */
  proposed: text.nullable(),
  /** Text used when the change is on. Differs from `proposed` once edited. */
  text: text.nullable(),
  reason: text,
  state: z.enum(["pending", "accepted", "rejected"]),
  /** The exact text the person confirmed as true despite a warning. */
  confirmedText: text.nullable(),
});
export type Change = z.infer<typeof ChangeSchema>;

export const VersionSchema = z.object({
  id,
  createdAt: z.string(),
  base: ResumeSchema,
  facts: z.array(FactSchema),
  changes: z.array(ChangeSchema).max(600),
  questions: z.array(text).max(30),
});
export type Version = z.infer<typeof VersionSchema>;

export const ApplicationSchema = z.object({
  id,
  createdAt: z.string(),
  job: JobSchema,
  /** Problems noticed while reading the job description. */
  warnings: z.array(text),
  versions: z.array(VersionSchema),
});
export type Application = z.infer<typeof ApplicationSchema>;

export const emptyResume = (): Resume => ({
  contact: { name: "", email: "", phone: "", location: "", links: [] },
  headline: "",
  summary: "",
  skills: [],
  experience: [],
  projects: [],
  education: [],
  certifications: [],
});
