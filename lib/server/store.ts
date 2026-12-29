import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { ContactRecordSchema, type ContactRecord } from "@/lib/core/contacts";
import { FoundJobSchema, SearchSchema, type FoundJob, type Search } from "@/lib/core/find";
import { ApplicationSchema, FactSchema, ResumeSchema, type Application, type Fact, type Resume } from "@/lib/core/types";
import { UserError } from "./errors";

const root = () => path.resolve(/* turbopackIgnore: true */ process.env.RESUME_TAILOR_DATA_DIR || "data");
const ID = /^[a-z0-9-]{1,64}$/;

export const newId = () => randomUUID().slice(0, 13);

async function read<S extends z.ZodType>(file: string, schema: S): Promise<z.infer<S> | null> {
  let raw: string;
  try {
    raw = await readFile(path.join(root(), file), "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
  try {
    return schema.parse(JSON.parse(raw));
  } catch {
    throw new UserError(`The saved file data/${file} is damaged. Fix or move it, then reload.`, 500);
  }
}

/** Writes to a temporary file first, so a crash cannot leave half a file. */
async function write(file: string, value: unknown) {
  const target = path.join(root(), file);
  await mkdir(path.dirname(target), { recursive: true });
  const temp = `${target}.${randomUUID()}.tmp`;
  await writeFile(temp, JSON.stringify(value, null, 2), "utf8");
  await rename(temp, target);
}

// One change at a time per file, so quick clicks cannot overwrite each other.
const queues = new Map<string, Promise<unknown>>();
function inTurn<T>(key: string, work: () => Promise<T>): Promise<T> {
  const next = (queues.get(key) ?? Promise.resolve()).then(work, work);
  queues.set(key, next.catch(() => {}));
  return next;
}

export const getMaster = (): Promise<Resume | null> => read("master.json", ResumeSchema);
export const saveMaster = (r: Resume) => inTurn("master", () => write("master.json", r));

export const getFacts = async (): Promise<Fact[]> => (await read("facts.json", z.array(FactSchema))) ?? [];
export const updateFacts = (change: (facts: Fact[]) => Fact[]) =>
  inTurn("facts", async () => {
    const next = change(await getFacts());
    await write("facts.json", next);
    return next;
  });

export const getSearch = (): Promise<Search | null> => read("search.json", SearchSchema);
export const saveSearch = (s: Search) => inTurn("search", () => write("search.json", s));

/** A list kept in one file, changed one step at a time. */
function list<T extends { id: string }>(file: string, schema: z.ZodType<T>, missing: string) {
  const all = async (): Promise<T[]> => (await read(file, z.array(schema))) ?? [];
  const update = (change: (list: T[]) => T[]) => inTurn(file, async () => { const next = change(await all()); await write(file, next); return next; });
  const get = async (id: string) => { const x = (await all()).find((i) => i.id === id); if (!x) throw new UserError(missing, 404); return x; };
  const patch = async (id: string, change: (x: T) => T) => {
    let found: T | null = null;
    await update((l) => { if (!l.some((x) => x.id === id)) throw new UserError(missing, 404); return l.map((x) => (x.id === id ? (found = change(x)) : x)); });
    return found!;
  };
  return { all, update, get, patch };
}
export const foundJobs = list<FoundJob>("found.json", FoundJobSchema, "That job is no longer on your list.");
export const contacts = list<ContactRecord>("contacts.json", ContactRecordSchema, "Contact not found.");

const jobFile = (id: string) => {
  if (!ID.test(id)) throw new UserError("Job not found.", 404);
  return `jobs/${id}.json`;
};

export async function getApplication(id: string): Promise<Application> {
  const found = await read(jobFile(id), ApplicationSchema);
  if (!found) throw new UserError("Job not found.", 404);
  return found;
}

export const createApplication = (a: Application) => write(jobFile(a.id), a);

export const updateApplication = (id: string, change: (a: Application) => Application) =>
  inTurn(jobFile(id), async () => {
    const next = change(await getApplication(id));
    await write(jobFile(id), next);
    return next;
  });

export const deleteApplication = (id: string) => inTurn(jobFile(id), () => rm(path.join(root(), jobFile(id)), { force: true }));

export async function listApplications(): Promise<Application[]> {
  let files: string[];
  try {
    files = await readdir(path.join(root(), "jobs"));
  } catch {
    return [];
  }
  const ids = files.filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)).filter((f) => ID.test(f));
  const all = await Promise.all(ids.map((id) => getApplication(id).catch(() => null)));
  return all.filter((a) => !!a).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
