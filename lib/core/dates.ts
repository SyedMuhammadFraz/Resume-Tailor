const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

export type YearMonth = { year: number; month: number | null } | "present";

/** Reads "Jan 2020", "January 2020", "01/2020", "2020-01", "2020", "Present". */
export function parseDate(raw: string): YearMonth | null {
  const s = raw.trim().toLowerCase().replace(/[.,']/g, " ").replace(/\s+/g, " ").trim();
  if (/^(present|current|now|today|ongoing|to date)$/.test(s)) return "present";
  let m = s.match(/^([a-z]{3,9}) (\d{4})$/);
  if (m) {
    const i = MONTHS.indexOf(m[1].slice(0, 3));
    return i >= 0 ? { year: +m[2], month: i + 1 } : null;
  }
  m = s.match(/^(\d{1,2})\s?[/-]\s?(\d{4})$/);
  if (m && +m[1] >= 1 && +m[1] <= 12) return { year: +m[2], month: +m[1] };
  m = s.match(/^(\d{4})\s?[/-]\s?(\d{1,2})$/);
  if (m && +m[2] >= 1 && +m[2] <= 12) return { year: +m[1], month: +m[2] };
  m = s.match(/^(\d{4})$/);
  return m ? { year: +m[1], month: null } : null;
}

/** One style for every date in the exported resume. Unreadable dates are left as written. */
export function formatDate(raw: string): string {
  const d = parseDate(raw);
  if (!d) return raw.trim();
  if (d === "present") return "Present";
  if (!d.month) return String(d.year);
  const name = MONTHS[d.month - 1];
  return `${name[0].toUpperCase()}${name.slice(1)} ${d.year}`;
}

export function formatRange(start: string, end: string): string {
  return [start, end].filter((s) => s.trim()).map(formatDate).join(" - ");
}

/** Years worked, counting overlapping jobs once. `asOf` stands in for "Present". */
export function totalYears(ranges: { start: string; end: string }[], asOf: string): number {
  const [y, m] = asOf.split("-").map(Number);
  const now = y * 12 + m;
  const spans = ranges
    .map(({ start, end }) => {
      const a = parseDate(start);
      const b = parseDate(end);
      if (!a || !b || a === "present") return null;
      // With only years to go on, 2018 - 2020 counts as two years.
      const from = a.year * 12 + (a.month ?? 1);
      const to = b === "present" ? now : b.year * 12 + (b.month ? b.month + 1 : 1);
      return to > from ? ([from, Math.min(to, now + 1)] as const) : null;
    })
    .filter((s): s is readonly [number, number] => !!s)
    .sort((p, q) => p[0] - q[0]);
  let months = 0;
  let reached = -Infinity;
  for (const [from, to] of spans) {
    months += Math.max(0, to - Math.max(from, reached));
    reached = Math.max(reached, to);
  }
  return months / 12;
}
