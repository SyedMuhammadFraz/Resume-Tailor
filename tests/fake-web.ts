import { readFileSync } from "node:fs";
import http from "node:http";

type Reply = { status?: number; body?: string; location?: string };
const post = readFileSync(new URL("../samples/sample-jd.txt", import.meta.url), "utf8");
const page = (inner: string) => ({ body: `<html><head><title>x</title></head><body><nav>Home</nav>${inner}<footer>support@example.com</footer></body></html>` });

/** Stands in for the internet. Anything not listed is a page that does not exist. */
export const WEB: Record<string, Reply> = {
  "https://jobs.example.com/robots.txt": { body: "User-agent: *\nDisallow: /private/" },
  "https://jobs.example.com/brightwater/full-stack-engineer": page(`<h1>Full Stack Engineer</h1><p>${post.replace(/&/g, "&amp;").replace(/\n/g, "<br>")}</p><p>Send your CV to careers@brightwater.example.org</p>`),
  "https://jobs.example.com/oldpost/full-stack-developer": page(`<h1>Full Stack Developer</h1><p>This job is no longer available.</p><p>${"Other text about the company. ".repeat(20)}</p>`),
  "https://blocked.example.com/jobs/7": { status: 403, body: "no" },
  "https://apply.workable.com/api/v1/widget/accounts/gonebank?details=true": { body: JSON.stringify({ name: "Gonebank", jobs: [
    { title: "Full Stack Developer (Payments)", shortcode: "LIVE456", url: "https://apply.workable.com/gonebank/j/LIVE456/", city: "Lahore", country: "Pakistan", telecommuting: false, published_on: "2026-12-20", description: `<p>${post.replace(/\n/g, "</p><p>")}</p>` },
    { title: "Accountant", shortcode: "ACC", url: "https://apply.workable.com/gonebank/j/ACC/", city: "Lahore", country: "Pakistan", description: "Books" },
    { title: "Full Stack Developer (Berlin)", shortcode: "BER", url: "https://apply.workable.com/gonebank/j/BER/", city: "Berlin", country: "Germany", description: "Berlin" },
  ] }) },
  "https://boards-api.greenhouse.io/v1/boards/citysoft/jobs": { body: JSON.stringify({ jobs: [{ id: 41, title: "Full Stack Web Developer", company_name: "Citysoft", location: { name: "Lahore" }, absolute_url: "https://boards.greenhouse.io/citysoft/jobs/41", first_published: "2026-12-22", content: `&lt;p&gt;${post}&lt;/p&gt;` }] }) },
  "https://api.smartrecruiters.com/v1/companies/Bigsoft/postings": { body: JSON.stringify({ totalFound: 2, content: [
    { id: "77", name: "Full Stack Developer", company: { identifier: "Bigsoft", name: "Bigsoft" }, location: { city: "Lahore", fullLocation: "Lahore, Punjab, Pakistan" }, releasedDate: "2026-12-01T00:00:00Z" },
    { id: "78", name: "Full Stack Developer Intern", company: { identifier: "Bigsoft", name: "Bigsoft" }, location: { city: "Lahore", fullLocation: "Lahore, Punjab, Pakistan" } },
  ] }) },
  "https://api.smartrecruiters.com/v1/companies/Bigsoft/postings/77": { body: JSON.stringify({ jobAd: { sections: { jobDescription: { title: "Job", text: `<p>${"You build web applications with PHP and Laravel. ".repeat(8)}</p>` }, qualifications: { title: "You have", text: "<li>1-2 years of software development experience</li>" } } } }) },
  "https://smallsoft.recruitee.com/api/offers/": { body: JSON.stringify({ offers: [{ title: "Full Stack Developer", company_name: "Smallsoft", city: "Lahore", country: "Pakistan", slug: "full-stack", careers_url: "https://smallsoft.recruitee.com/o/full-stack", published_at: "2026-12-10 09:00:00 UTC", description: `<p>${post}</p>`, requirements: "" }] }) },
  "https://citylabs.breezy.hr/json": { body: JSON.stringify([{ id: "abc", name: "Full Stack Developer", url: "https://citylabs.breezy.hr/p/abc-full-stack-developer", published_date: "2026-12-11T00:00:00Z", location: { city: "Lahore", country: { name: "Pakistan" }, is_remote: false }, company: { name: "Citylabs" } }]) },
  "https://citylabs.breezy.hr/p/abc-full-stack-developer": page(`<h1>Full Stack Developer</h1><p>${"You work on our web product with React. ".repeat(12)}</p><p>Minimum 3 years of experience.</p>`),
  "https://weworkremotely.com/categories/remote-full-stack-programming-jobs.rss": { body: `<rss><channel><item><title>Steadyco: Full Stack Developer</title><region>Anywhere in the World</region><link>https://weworkremotely.com/remote-jobs/steadyco-full-stack-developer</link><pubDate>Mon, 21 Dec 2026 10:00:00 +0000</pubDate><description><![CDATA[<p>${post}</p>]]></description></item><item><title>Usonly: Full Stack Developer</title><region>USA Only</region><link>https://weworkremotely.com/remote-jobs/usonly</link><description>${"x ".repeat(300)}</description></item></channel></rss>` },
  "https://jobicy.com/api/jobs": { body: JSON.stringify({ jobs: [{ id: 5, url: "https://jobicy.com/jobs/5", jobTitle: "Full Stack Developer", companyName: "Canadaco", jobGeo: "Canada", jobDescription: post }] }) },
  "https://remotive.com/api/remote-jobs?category=software-dev": { status: 500, body: "down" },
  "https://remoteok.com/api": { body: JSON.stringify([{ legal: "x" }, { id: "9", position: "Full Stack Developer", company: "US Only Inc", location: "US Only", url: "https://remoteok.com/remote-jobs/9", description: post }]) },
  "https://himalayas.app/jobs/api/search": { body: JSON.stringify({ jobs: [{ title: "Remote Full Stack Engineer", companyName: "Farcorp", locationRestrictions: ["Pakistan", "India"], guid: "https://himalayas.app/companies/farcorp/jobs/full-stack", pubDate: 1798000000, description: `<p>${post}</p>` }] }) },
  "https://brightwater.example.com/careers": page(`<a href="mailto:careers@brightwater.example.com">Write to us</a> Jane Doe, jane.doe@brightwater.example.com, sales@brightwater.example.com`),
};

export async function fakeWeb(pages: Record<string, Reply> = WEB) {
  const asked: string[] = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url!, "http://x").searchParams.get("u") ?? "";
    asked.push(url);
    const reply = pages[url] ?? pages[url.split("?")[0]] ?? { status: 404, body: "" };
    res.writeHead(reply.status ?? (reply.location ? 302 : 200), reply.location ? { location: reply.location } : {});
    res.end(reply.body ?? "");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${(server.address() as { port: number }).port}`, asked, close: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }) };
}
