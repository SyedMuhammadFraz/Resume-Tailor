import type { ContactInput, ContactRecord } from "@/lib/core/contacts";
import type { FoundJob, Search } from "@/lib/core/find";
import type { Application, Change, Fact, Resume } from "@/lib/core/types";

export type JobSummary = { id: string; createdAt: string; title: string; company: string; versions: { id: string; createdAt: string }[]; score: number | null; flagged: number };

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new Error("The app is not responding. Check that it is still running in your terminal.");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error ?? `Request failed (${res.status}).`);
  return data as T;
}
const json = (method: string, value: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(value) });

export const api = {
  start: () => call<{ resume: Resume | null; facts: Fact[]; claude: "api" | "local" | null }>("/api/resume"),
  saveResume: (r: Resume) => call<{ resume: Resume; facts: Fact[] }>("/api/resume", json("PUT", r)),
  parseResume: (form: FormData) => call<{ resume: Resume; warnings: string[] }>("/api/resume/parse", { method: "POST", body: form }),
  saveFact: (f: { id?: string; requirement: string; text: string; entryId: string | null }) => call<Fact[]>("/api/facts", json("POST", f)),
  deleteFact: (id: string) => call<Fact[]>(`/api/facts?id=${encodeURIComponent(id)}`, { method: "DELETE" }),
  samples: () => call<{ resume: string; job: string }>("/api/samples"),
  jobs: () => call<JobSummary[]>("/api/jobs"),
  job: (id: string) => call<Application>(`/api/jobs/${id}`),
  addJob: (text: string) => call<Application>("/api/jobs", json("POST", { text })),
  editJob: (id: string, patch: { title?: string; company?: string; removeRequirement?: string }) => call<Application>(`/api/jobs/${id}`, json("PATCH", patch)),
  deleteJob: (id: string) => call(`/api/jobs/${id}`, { method: "DELETE" }),
  tailor: (id: string) => call<{ application: Application; versionId: string }>(`/api/jobs/${id}/tailor`, { method: "POST" }),
  found: () => call<{ search: Search; jobs: FoundJob[] }>("/api/find"),
  find: (s: Search) => call<{ added: number; closed: number; problems: string[]; jobs: FoundJob[] }>("/api/find", json("POST", s)),
  checkFound: (id: string) => call<FoundJob>(`/api/find/${id}/check`, { method: "POST" }),
  readFound: (id: string, text?: string) => call<FoundJob>(`/api/find/${id}/read`, json("POST", { text })),
  hideFound: (id: string, hidden: boolean) => call<FoundJob>(`/api/find/${id}`, json("PATCH", { hidden })),
  tailorFound: (id: string) => call<Application>(`/api/find/${id}/tailor`, { method: "POST" }),
  contacts: () => call<ContactRecord[]>("/api/contacts"),
  addContacts: (list: ContactInput[]) => call<{ contacts: ContactRecord[]; added: number }>("/api/contacts", json("POST", list)),
  editContact: (id: string, patch: Partial<ContactInput> & { status?: ContactRecord["status"] }) => call<ContactRecord>(`/api/contacts/${id}`, json("PATCH", patch)),
  deleteContact: (id: string) => call<ContactRecord[]>(`/api/contacts/${id}`, { method: "DELETE" }),
  checkDomains: (domains: string[]) => call<{ dead: string[] }>("/api/contacts/check", json("POST", { domains })),
  careersAddress: (company: string, website: string) => call<{ company: string; found: { email: string; seenOn: string }[]; looked: string[] }>("/api/contacts/careers", json("POST", { company, website })),
  writeEmail: (id: string, about: { foundId: string | null; applicationId: string | null }) => call<ContactRecord>(`/api/contacts/${id}/messages`, json("POST", about)),
  editMessage: (id: string, mid: string, patch: Partial<{ subject: string; body: string; confirmed: boolean; sent: boolean }>) => call<ContactRecord>(`/api/contacts/${id}/messages/${mid}`, json("PATCH", patch)),
  raise: (id: string, vid: string, replace: boolean) => call<{ application: Application; versionId: string; improved: boolean }>(`/api/jobs/${id}/versions/${vid}/raise`, json("POST", { replace })),
  saveChanges: (id: string, vid: string, changes: Change[]) =>
    call(`/api/jobs/${id}/versions/${vid}`, json("PUT", changes.map(({ id, text, state, confirmedText }) => ({ id, text, state, confirmedText })))),
};

export const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");
export const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
