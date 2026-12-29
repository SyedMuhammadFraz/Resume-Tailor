"use client";
import { useId, useState, type ReactNode } from "react";
import type { Item, Resume } from "@/lib/core/types";

const fresh = (prefix: string) => `${prefix}-${crypto.randomUUID().slice(0, 8)}`;

function Field({ label, value, onChange, long }: { label: string; value: string; onChange: (v: string) => void; long?: boolean }) {
  const id = useId();
  const props = { id, className: "field", value, onChange: (e: { target: { value: string } }) => onChange(e.target.value) };
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm text-quiet">{label}</label>
      {long ? <textarea {...props} /> : <input {...props} />}
    </div>
  );
}

function Lines({ label, items, onChange, add }: { label: string; items: Item[]; onChange: (i: Item[]) => void; add: string }) {
  return (
    <div>
      <p className="mb-1 text-sm text-quiet">{label}</p>
      <ul className="space-y-2">
        {items.map((it, i) => (
          <li key={it.id} className="flex items-start gap-2">
            <textarea aria-label={`${label} ${i + 1}`} className="field" value={it.text} onChange={(e) => onChange(items.map((x) => (x.id === it.id ? { ...x, text: e.target.value } : x)))} />
            <button type="button" className="link mt-2" aria-label={`Remove ${label.toLowerCase()} ${i + 1}`} onClick={() => onChange(items.filter((x) => x.id !== it.id))}>Remove</button>
          </li>
        ))}
      </ul>
      <button type="button" className="link mt-2" onClick={() => onChange([...items, { id: fresh("b"), text: "" }])}>{add}</button>
    </div>
  );
}

/** One skill per line. Unchanged skills keep their IDs. */
function Skills({ items, onChange }: { items: Item[]; onChange: (i: Item[]) => void }) {
  const [text, setText] = useState(() => items.map((s) => s.text).join("\n"));
  return (
    <Field long label="One skill per line" value={text} onChange={(v) => {
      setText(v);
      const left = [...items];
      onChange(v.split("\n").map((t) => t.trim()).filter(Boolean).map((t) => {
        const i = left.findIndex((s) => s.text === t);
        return i >= 0 ? left.splice(i, 1)[0] : { id: fresh("skill"), text: t };
      }));
    }} />
  );
}

function Section<T extends { id: string }>({ title, name, items, onChange, blank, children }: { title: string; name: (t: T) => string; items: T[]; onChange: (t: T[]) => void; blank: () => T; children: (t: T, set: (patch: Partial<T>) => void) => ReactNode }) {
  return (
    <section className="card">
      <h3 className="font-semibold">{title}</h3>
      {items.length === 0 && <p className="mt-1 text-sm text-quiet">Nothing here yet.</p>}
      <div className="divide-y divide-line">
        {items.map((it) => (
          <fieldset key={it.id} className="space-y-3 py-4">
            <legend className="sr-only">{name(it) || title}</legend>
            {children(it, (patch) => onChange(items.map((x) => (x.id === it.id ? { ...x, ...patch } : x))))}
            <button type="button" className="link" onClick={() => onChange(items.filter((x) => x.id !== it.id))}>Remove {name(it) || "this entry"}</button>
          </fieldset>
        ))}
      </div>
      <button type="button" className="btn btn-small mt-2" onClick={() => onChange([...items, blank()])}>Add to {title.toLowerCase()}</button>
    </section>
  );
}

const grid = "grid gap-3 sm:grid-cols-2";

export function ResumeForm({ value: r, onChange }: { value: Resume; onChange: (r: Resume) => void }) {
  const set = (patch: Partial<Resume>) => onChange({ ...r, ...patch });
  const contact = (patch: Partial<Resume["contact"]>) => set({ contact: { ...r.contact, ...patch } });
  return (
    <div className="space-y-5">
      <section className="card space-y-3">
        <h3 className="font-semibold">Contact</h3>
        <div className={grid}>
          <Field label="Name" value={r.contact.name} onChange={(name) => contact({ name })} />
          <Field label="Email" value={r.contact.email} onChange={(email) => contact({ email })} />
          <Field label="Phone" value={r.contact.phone} onChange={(phone) => contact({ phone })} />
          <Field label="Location" value={r.contact.location} onChange={(location) => contact({ location })} />
        </div>
        <Field long label="Links, one per line" value={r.contact.links.join("\n")} onChange={(v) => contact({ links: v ? v.split("\n") : [] })} />
      </section>
      <section className="card space-y-3">
        <h3 className="font-semibold">Headline and summary</h3>
        <Field label="Headline" value={r.headline} onChange={(headline) => set({ headline })} />
        <Field long label="Summary" value={r.summary} onChange={(summary) => set({ summary })} />
      </section>
      <section className="card space-y-3">
        <h3 className="font-semibold">Skills</h3>
        <Skills items={r.skills} onChange={(skills) => set({ skills })} />
      </section>
      <Section title="Experience" name={(e) => [e.title, e.company].filter(Boolean).join(", ")} items={r.experience} onChange={(experience) => set({ experience })}
        blank={() => ({ id: fresh("exp"), company: "", title: "", location: "", start: "", end: "", bullets: [] })}>
        {(e, edit) => (
          <>
            <div className={grid}>
              <Field label="Job title" value={e.title} onChange={(title) => edit({ title })} />
              <Field label="Company" value={e.company} onChange={(company) => edit({ company })} />
              <Field label="Start, such as Jan 2020" value={e.start} onChange={(start) => edit({ start })} />
              <Field label="End, or Present" value={e.end} onChange={(end) => edit({ end })} />
              <Field label="Location" value={e.location} onChange={(location) => edit({ location })} />
            </div>
            <Lines label="Bullet" items={e.bullets} onChange={(bullets) => edit({ bullets })} add="Add a bullet" />
          </>
        )}
      </Section>
      <Section title="Projects" name={(p) => p.name} items={r.projects} onChange={(projects) => set({ projects })}
        blank={() => ({ id: fresh("proj"), name: "", description: "", link: "", bullets: [] })}>
        {(p, edit) => (
          <>
            <div className={grid}>
              <Field label="Name" value={p.name} onChange={(name) => edit({ name })} />
              <Field label="Link" value={p.link} onChange={(link) => edit({ link })} />
            </div>
            <Field long label="Description" value={p.description} onChange={(description) => edit({ description })} />
            <Lines label="Bullet" items={p.bullets} onChange={(bullets) => edit({ bullets })} add="Add a bullet" />
          </>
        )}
      </Section>
      <Section title="Education" name={(e) => e.degree || e.school} items={r.education} onChange={(education) => set({ education })}
        blank={() => ({ id: fresh("edu"), school: "", degree: "", start: "", end: "", details: "" })}>
        {(e, edit) => (
          <div className={grid}>
            <Field label="Degree" value={e.degree} onChange={(degree) => edit({ degree })} />
            <Field label="School" value={e.school} onChange={(school) => edit({ school })} />
            <Field label="Start" value={e.start} onChange={(start) => edit({ start })} />
            <Field label="End" value={e.end} onChange={(end) => edit({ end })} />
            <Field label="Details" value={e.details} onChange={(details) => edit({ details })} />
          </div>
        )}
      </Section>
      <Section title="Certifications" name={(c) => c.name} items={r.certifications} onChange={(certifications) => set({ certifications })}
        blank={() => ({ id: fresh("cert"), name: "", issuer: "", date: "" })}>
        {(c, edit) => (
          <div className={grid}>
            <Field label="Name" value={c.name} onChange={(name) => edit({ name })} />
            <Field label="Issuer" value={c.issuer} onChange={(issuer) => edit({ issuer })} />
            <Field label="Date" value={c.date} onChange={(date) => edit({ date })} />
          </div>
        )}
      </Section>
    </div>
  );
}
