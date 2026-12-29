"use client";
import { useEffect, useMemo, useState } from "react";
import { DAILY_GOAL, gmailLink, mailLink, nextStep, readContacts, sentToday, type ContactInput, type ContactRecord, type ContactRow, type Message } from "@/lib/core/contacts";
import { sameCompany, type FoundJob } from "@/lib/core/find";
import { api, messageOf, when, type JobSummary } from "./api";
import { Notice, Working } from "./ui";

type Props = { focus: { contactId: string; foundId: string } | null };
type Tab = "all" | "write" | "follow-up" | "wait" | "nothing";
const TABS: [Tab, string][] = [["all", "All"], ["write", "To write"], ["follow-up", "Follow up"], ["wait", "Waiting"], ["nothing", "Done"]];
const PAGE = 40;

export function ContactsStep({ focus }: Props) {
  const [people, setPeople] = useState<ContactRecord[] | null>(null);
  const [found, setFound] = useState<FoundJob[]>([]);
  const [apps, setApps] = useState<JobSummary[]>([]);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("all");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE);

  useEffect(() => {
    Promise.all([api.contacts(), api.found(), api.jobs()]).then(([c, f, j]) => { setPeople(c); setFound(f.jobs.filter((x) => x.state !== "closed")); setApps(j); }, (e) => setError(messageOf(e)));
  }, []);

  const now = Date.now();
  const rows = useMemo(() => (people ?? []).map((c) => ({ c, step: nextStep(c, now) })), [people]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!people) return error ? <Notice tone="bad">{error}</Notice> : <Working label="Opening your contacts" />;

  const count = (t: Tab) => (t === "all" ? rows.length : rows.filter((r) => r.step.can === t).length);
  const q = query.trim().toLowerCase();
  const list = rows
    .filter((r) => (tab === "all" || r.step.can === tab) && (!q || [r.c.name, r.c.company, r.c.email, r.c.title].some((s) => s.toLowerCase().includes(q))))
    .sort((a, b) => Number(b.c.id === focus?.contactId) - Number(a.c.id === focus?.contactId));
  const today = sentToday(people, new Date());
  const put = (c: ContactRecord) => setPeople((all) => all!.map((x) => (x.id === c.id ? c : x)));

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-2xl font-semibold">Contacts</h2>
        <p className="mt-1 text-quiet">The app writes one email at a time, from your real experience. You read it and send it from your own mailbox.</p>
      </div>
      {error && <Notice tone="bad">{error}</Notice>}
      <Notice tone={today >= DAILY_GOAL ? "warn" : "info"}>
        {today === 0 ? "No emails sent today." : `${today} ${today === 1 ? "email" : "emails"} sent today.`} {today >= DAILY_GOAL ? "That is enough for one day. More than this starts to look like spam to mail providers, and your real applications could land in spam folders." : "5 to 10 good ones a day works better than many quick ones."}
      </Notice>
      <AddContacts people={people} onSaved={setPeople} startOpen={people.length === 0} />
      <FindAddress onSaved={setPeople} />
      {people.length > 0 && (
        <section className="card" aria-label="Your contacts">
          <div className="flex flex-wrap items-center gap-2">
            {TABS.map(([t, label]) => <button key={t} className={`btn btn-small ${tab === t ? "btn-on" : ""}`} aria-pressed={tab === t} onClick={() => { setTab(t); setLimit(PAGE); }}>{label} ({count(t)})</button>)}
            <input className="field ml-auto max-w-56" type="search" aria-label="Search contacts" placeholder="Name or company" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <ul className="mt-2 divide-y divide-line">
            {list.slice(0, limit).map(({ c, step }) => (
              <Person key={c.id} c={c} step={step} people={people} found={found} apps={apps} startWith={focus?.contactId === c.id ? focus.foundId : null}
                onChange={put} onDelete={async () => { try { setPeople(await api.deleteContact(c.id)); } catch (e) { setError(messageOf(e)); } }} />
            ))}
          </ul>
          {list.length === 0 && <p className="mt-3 text-sm text-quiet">Nobody here.</p>}
          {list.length > limit && <button className="link mt-3" onClick={() => setLimit(limit + PAGE)}>Show more ({list.length - limit})</button>}
        </section>
      )}
    </div>
  );
}

// ---------- Adding ----------

function AddContacts({ people, onSaved, startOpen }: { people: ContactRecord[]; onSaved: (c: ContactRecord[]) => void; startOpen: boolean }) {
  const [open, setOpen] = useState(startOpen);
  const [text, setText] = useState("");
  const [source, setSource] = useState("");
  const [rows, setRows] = useState<ContactRow[] | null>(null);
  const [dead, setDead] = useState<string[]>([]);
  const [message, setMessage] = useState<{ tone: "good" | "bad"; text: string } | null>(null);

  async function check() {
    setMessage(null);
    const read = readContacts(text, people).slice(0, 500);
    if (!read.length) return setMessage({ tone: "bad", text: "No email addresses were found in that text." });
    setRows(read);
    try { setDead((await api.checkDomains([...new Set(read.filter((r) => !r.problem).map((r) => r.email.split("@")[1]))].slice(0, 300))).dead); } catch { setDead([]); }
  }
  const change = (i: number, patch: Partial<ContactRow>) => setRows(rows!.map((r, n) => (n === i ? { ...r, ...patch } : r)));
  const ready = (rows ?? []).filter((r) => !r.problem && r.company.trim());
  const FIELDS: [keyof ContactInput, string][] = [["email", "Email"], ["company", "Company"], ["name", "Name"], ["title", "Job title"], ["notes", "Notes"]];

  return (
    <details className="card" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="cursor-pointer font-semibold">Add contacts</summary>
      {message && <div className="mt-3"><Notice tone={message.tone}>{message.text}</Notice></div>}
      {!rows ? (
        <div className="mt-3 space-y-3">
          <label className="block text-sm font-medium">Paste emails, a spreadsheet or a messy list
            <textarea className="field mt-1 max-h-96 min-h-32 font-normal" value={text} placeholder={"ayesha.khan@example.com, Ayesha Khan, HR Manager, Example Ltd"} onChange={(e) => setText(e.target.value)} />
          </label>
          <label className="block text-sm">Or choose a CSV or text file<input className="mt-1 block text-sm" type="file" accept=".csv,.tsv,.txt,text/plain,text/csv" onChange={async (e) => { const f = e.target.files?.[0]; if (f && f.size < 2_000_000) setText(await f.text()); }} /></label>
          <label className="block text-sm font-medium">Where did you get these?
            <input className="field mt-1 font-normal" value={source} placeholder="Job posts, business cards, a friend's referral" onChange={(e) => setSource(e.target.value)} />
          </label>
          <button className="btn btn-main" disabled={!text.trim() || !source.trim()} onClick={check}>Check the list</button>
          <p className="text-xs text-quiet">This is read on your computer and not sent to Claude. Add people you have a real reason to write to. Emailing a bought or copied list can break Pakistan&apos;s spam law and get your mailbox blocked.</p>
        </div>
      ) : (
        <div className="mt-3 space-y-3">
          <p className="text-sm text-quiet">{ready.length} of {rows.length} can be saved. Check the names and companies, because some were guessed.</p>
          <div className="max-h-[28rem] overflow-auto">
            <table className="w-full min-w-[46rem] text-sm">
              <thead><tr className="text-left text-quiet">{FIELDS.map(([, l]) => <th key={l} className="py-1 pr-2 font-medium">{l}</th>)}<th /></tr></thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i} className="align-top">
                    {FIELDS.map(([k, l]) => <td key={k} className="py-1 pr-2"><input className="field px-2 py-1" aria-label={`${l}, row ${i + 1}`} value={r[k]} onChange={(e) => change(i, { [k]: e.target.value, ...(k === "email" && { problem: readContacts(e.target.value, [...people, ...rows.filter((_, n) => n !== i)])[0]?.problem ?? "No email address found" }) })} />
                      {k === "email" && r.problem && <span className="text-xs text-bad">{r.problem}</span>}
                      {k === "email" && !r.problem && dead.includes(r.email.split("@")[1]) && <span className="text-xs text-warn">This domain does not receive email</span>}
                      {k === "company" && !r.company.trim() && !r.problem && <span className="text-xs text-bad">Add the company</span>}</td>)}
                    <td className="py-1"><button className="link" aria-label={`Remove row ${i + 1}`} onClick={() => setRows(rows.filter((_, n) => n !== i))}>Remove</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-main" disabled={!ready.length} onClick={async () => {
              try {
                const r = await api.addContacts(ready.map(({ problem: _, ...c }) => ({ ...c, source: c.source || source })));
                onSaved(r.contacts); setRows(null); setText(""); setMessage({ tone: "good", text: `${r.added} ${r.added === 1 ? "contact" : "contacts"} saved.` });
              } catch (e) { setMessage({ tone: "bad", text: messageOf(e) }); }
            }}>Save {ready.length}</button>
            <button className="btn" onClick={() => setRows(null)}>Back</button>
          </div>
        </div>
      )}
    </details>
  );
}

function FindAddress({ onSaved }: { onSaved: (c: ContactRecord[]) => void }) {
  const [company, setCompany] = useState("");
  const [website, setWebsite] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Awaited<ReturnType<typeof api.careersAddress>> | null>(null);
  return (
    <details className="card">
      <summary className="cursor-pointer font-semibold">Find a company&apos;s careers address</summary>
      <form className="mt-3 flex flex-wrap items-end gap-3" onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true); setError(""); setResult(null);
        try { const w = website.trim(); setResult(await api.careersAddress(company, w && !/^https?:/i.test(w) ? `https://${w}` : w)); } catch (x) { setError(messageOf(x)); } finally { setBusy(false); }
      }}>
        <label className="text-sm">Company<input className="field mt-1" required value={company} onChange={(e) => setCompany(e.target.value)} /></label>
        <label className="text-sm">Website, if you know it<input className="field mt-1" value={website} onChange={(e) => setWebsite(e.target.value)} /></label>
        <button className="btn" disabled={busy}>Look</button>
      </form>
      <p className="mt-2 text-xs text-quiet">Looks on the company&apos;s own site for a shared address such as careers@. It never guesses one and never looks for people&apos;s personal addresses.</p>
      {busy && <div className="mt-3"><Working label="Looking at the company's site" /></div>}
      {error && <div className="mt-3"><Notice tone="bad">{error}</Notice></div>}
      {result && (result.found.length ? (
        <ul className="mt-3 space-y-2 text-sm">{result.found.map((f) => (
          <li key={f.email} className="flex flex-wrap items-center gap-3"><b className="font-semibold">{f.email}</b> <a className="link" href={f.seenOn} target="_blank" rel="noopener noreferrer">Seen here</a>
            <button className="btn btn-small" onClick={async () => { try { const r = await api.addContacts([{ email: f.email, company: result.company, name: "", title: "", source: `Published on ${f.seenOn}`.slice(0, 300), notes: "" }]); onSaved(r.contacts); setResult(null); setCompany(""); setWebsite(""); } catch (x) { setError(messageOf(x)); } }}>Save</button></li>
        ))}</ul>
      ) : <p className="mt-3 text-sm text-quiet">{result.looked.length ? "No careers address is published on the pages that could be read." : "The company's site could not be read."} It may only take applications through a form.</p>)}
    </details>
  );
}

// ---------- One contact ----------

type PersonProps = { c: ContactRecord; step: ReturnType<typeof nextStep>; people: ContactRecord[]; found: FoundJob[]; apps: JobSummary[]; startWith: string | null; onChange: (c: ContactRecord) => void; onDelete: () => void };

function Person({ c, step, people, found, apps, startWith, onChange, onDelete }: PersonProps) {
  const here = found.filter((f) => !f.hidden && sameCompany(f.company, c.company));
  const [about, setAbout] = useState(startWith ? `found:${startWith}` : here[0] ? `found:${here[0].id}` : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const draft = c.messages.find((m) => !m.sentAt);
  const sent = c.messages.filter((m) => m.sentAt);
  const colleague = people.find((p) => p.id !== c.id && sameCompany(p.company, c.company) && p.messages.some((m) => m.sentAt && Date.now() - Date.parse(m.sentAt) < 30 * 86_400_000));
  const first = startWith ? found.find((f) => f.id === startWith) : null;
  const options = [...(first && !here.includes(first) ? [first] : []), ...here];

  async function run(work: () => Promise<ContactRecord>) {
    setError("");
    try { onChange(await work()); } catch (e) { setError(messageOf(e)); }
  }
  const write = async () => {
    setBusy(true);
    const [kind, id] = about.split(":");
    await run(() => api.writeEmail(c.id, { foundId: kind === "found" ? id : null, applicationId: kind === "app" ? id : null }));
    setBusy(false);
  };
  return (
    <li className="space-y-2 py-4 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <div className="min-w-0">
          <p className="font-medium break-words">{c.name || c.company}{c.name && <span className="font-normal text-quiet">, {[c.title, c.company].filter(Boolean).join(", ")}</span>}</p>
          <p className="break-words text-quiet">{c.email} · {c.source}{c.notes && ` · ${c.notes}`}</p>
          {step.why && <p className={step.can === "follow-up" ? "text-warn" : "text-quiet"}>{step.why}</p>}
          {colleague && step.can === "write" && <p className="text-warn">You already wrote to {colleague.name || colleague.email} at this company in the last month.</p>}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {c.status === "active" && sent.length > 0 && <button className="link" onClick={() => run(() => api.editContact(c.id, { status: "replied" }))}>They replied</button>}
          {c.status !== "stop" ? <button className="link" onClick={() => run(() => api.editContact(c.id, { status: "stop" }))}>Do not write</button> : <button className="link" onClick={() => run(() => api.editContact(c.id, { status: "active" }))}>Allow again</button>}
          <button className="link" aria-label={`Delete ${c.email}`} onClick={() => { if (confirm(`Delete ${c.email} and its email history?`)) onDelete(); }}>Delete</button>
        </div>
      </div>
      {error && <Notice tone="bad">{error}</Notice>}
      {busy ? <Working label="Writing the email" /> : (step.can === "write" || step.can === "follow-up") && (
        <div className="flex flex-wrap items-end gap-3">
          {step.can === "write" && (
            <label className="text-quiet">About
              <select className="field mt-1 max-w-80" value={about} onChange={(e) => setAbout(e.target.value)}>
                <option value="">No open job, ask if they have one</option>
                {options.length > 0 && <optgroup label="From Find jobs">{options.map((f) => <option key={f.id} value={`found:${f.id}`}>{f.title}</option>)}</optgroup>}
                {apps.length > 0 && <optgroup label="From your jobs">{apps.map((a) => <option key={a.id} value={`app:${a.id}`}>{a.title}{a.company && `, ${a.company}`}</option>)}</optgroup>}
              </select>
            </label>
          )}
          <button className={`btn ${draft ? "" : "btn-main"}`} aria-label={`${draft ? "Write again" : step.can === "follow-up" ? "Write a follow-up" : "Write an email"} to ${c.email}`} onClick={write}>{draft ? "Write again" : step.can === "follow-up" ? "Write a follow-up" : "Write an email"}</button>
        </div>
      )}
      {draft && !busy && <Draft key={draft.id} c={c} m={draft} apps={apps} found={found} onSave={(p) => run(() => api.editMessage(c.id, draft.id, p))} />}
      {sent.length > 0 && (
        <details><summary className="link">Sent emails ({sent.length})</summary>
          <ul className="mt-1 space-y-2">{sent.map((m) => <li key={m.id} className="rounded-md bg-paper p-3"><p className="text-quiet">{when(m.sentAt!)} · {m.about} · <button className="link" onClick={() => run(() => api.editMessage(c.id, m.id, { sent: false }))}>I did not send this</button></p><p className="font-medium">{m.subject}</p><p className="whitespace-pre-wrap">{m.body}</p></li>)}</ul>
        </details>
      )}
    </li>
  );
}

function Draft({ c, m, apps, found, onSave }: { c: ContactRecord; m: Message; apps: JobSummary[]; found: FoundJob[]; onSave: (p: Partial<{ subject: string; body: string; confirmed: boolean; sent: boolean }>) => Promise<void> }) {
  const [subject, setSubject] = useState(m.subject);
  const [body, setBody] = useState(m.body);
  const [opened, setOpened] = useState(false);
  const dirty = subject !== m.subject || body !== m.body;
  const ready = !dirty && !m.warnings.length;
  const app = apps.find((a) => a.id === (m.applicationId ?? found.find((f) => f.id === m.foundId)?.applicationId));
  const version = app?.versions.at(-1);
  const off = ready ? "" : "pointer-events-none opacity-50";
  return (
    <div className="space-y-3 rounded-md bg-paper p-4">
      <label className="block">Subject<input className="field mt-1" value={subject} onChange={(e) => setSubject(e.target.value)} /></label>
      <label className="block">Email<textarea className="field mt-1" value={body} onChange={(e) => setBody(e.target.value)} /></label>
      {dirty && <div className="flex gap-2"><button className="btn btn-main btn-small" disabled={!subject.trim() || !body.trim()} onClick={() => onSave({ subject, body })}>Save changes</button><button className="btn btn-small" onClick={() => { setSubject(m.subject); setBody(m.body); }}>Undo</button></div>}
      {!dirty && m.warnings.length > 0 && <Notice tone="warn"><b className="font-semibold">Check before you send.</b><ul className="list-disc pl-5">{m.warnings.map((w) => <li key={w}>{w}</li>)}</ul><button className="link mt-1" onClick={() => onSave({ confirmed: true })}>I checked, this is true</button></Notice>}
      <ol className="list-decimal space-y-2 pl-5">
        <li>{version && !app!.flagged ? <a className="link" href={`/api/jobs/${app!.id}/versions/${version.id}/export?format=pdf`} download>Download your tailored resume</a>
          : <><a className="link" href="/api/resume/export" download>Download your main resume</a>{version ? " (the tailored one has lines to confirm in Review)" : m.foundId || m.applicationId ? " (this job has no tailored version yet)" : ""}</>}</li>
        <li><a className={`btn btn-small ${off}`} aria-disabled={!ready} href={ready ? gmailLink(c.email, m) : undefined} target="_blank" rel="noopener noreferrer" onClick={() => setOpened(true)}>Open in Gmail</a> or <a className={`link ${off}`} aria-disabled={!ready} href={ready ? mailLink(c.email, m) : undefined} onClick={() => setOpened(true)}>another mail app</a>. Attach the PDF, read it once more and press Send there.</li>
        <li><button className={`btn btn-small ${opened ? "btn-main" : ""}`} disabled={!ready} onClick={() => onSave({ sent: true })}>I sent it</button></li>
      </ol>
    </div>
  );
}
