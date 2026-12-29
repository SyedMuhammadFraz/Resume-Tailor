import type { Search } from "./find";

export type SearchLink = { name: string; note: string; url: string };

/** Searches the person can open on sites the app must not read. Only roles, places and years go into the links. */
export function searchLinks(s: Search): SearchLink[] {
  const roles = s.roles.slice(0, 6);
  const any = roles.map((r) => `"${r}"`).join(" OR ");
  const main = roles[0] ?? "Software Engineer";
  const city = s.cities[0] ?? s.country;
  // LinkedIn's levels: 2 entry level, 3 associate, 4 mid-senior.
  const levels = [...(s.minYears <= 2 ? ["2"] : []), ...(s.maxYears >= 2 ? ["3"] : []), ...(s.maxYears >= 4 ? ["4"] : [])].join(",") || "2";
  const linkedin = (more: Record<string, string>) => `https://www.linkedin.com/jobs/search/?${new URLSearchParams({ keywords: any, location: s.country, f_E: levels, f_TPR: "r604800", sortBy: "DD", ...more })}`;
  const list: SearchLink[] = [
    { name: `LinkedIn, ${s.country}`, note: "last 7 days, your level", url: linkedin({}) },
    ...(s.remote ? [{ name: "LinkedIn, remote", note: `open to ${s.country}`, url: linkedin({ f_WT: "2" }) }] : []),
    { name: "Google Jobs", note: `${main}, ${city}`, url: `https://www.google.com/search?${new URLSearchParams({ q: `${main} jobs ${city} ${s.minYears} to ${s.maxYears} years experience`, udm: "8" })}` },
  ];
  if (s.country.trim().toLowerCase() === "pakistan") list.push(
    { name: "Indeed", note: "last 7 days", url: `https://pk.indeed.com/jobs?${new URLSearchParams({ q: roles.map((r) => `"${r}"`).join(" or "), l: s.cities[0] ?? "Pakistan", fromage: "7", sort: "date" })}` },
    { name: "Rozee", note: main, url: `https://www.rozee.pk/job/jsearch/q/${encodeURIComponent(main)}` },
    { name: "Mustakbil", note: `software jobs, ${city}`, url: `https://www.mustakbil.com/jobs/pakistan/${encodeURIComponent(city.toLowerCase().replace(/\s+/g, "-"))}/computer-software` },
  );
  return list;
}
