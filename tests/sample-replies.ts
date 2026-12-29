/** Hand-written replies for the sample resume and job, so the whole app can run without Claude. */
const skill = (term: string, sentence: string, variants: string[] = []) => ({ wording: term, term, variants, sentence });

const parsedResume = {
  contact: { name: "Jordan Avery", email: "jordan.avery@example.com", phone: "(555) 010-0142", location: "Columbus, OH", links: ["github.com/example-jordan"] },
  headline: "Software Engineer",
  summary: "Software engineer who builds web applications and the services behind them, mostly for logistics and retail teams.",
  skills: ["JavaScript", "TypeScript", "Python", "SQL", "React", "Node.js", "PostgreSQL", "Docker", "Git", "Redis", "Jest", "Photoshop"],
  experience: [
    { company: "Northwind Freight", title: "Software Engineer", location: "Columbus, OH", start: "March 2021", end: "Present", bullets: [
      "Built a shipment tracking dashboard in React and TypeScript used by 140 dispatchers",
      "Wrote Node.js services that import carrier updates into PostgreSQL",
      "Reduced dashboard load time from 6 seconds to 2 seconds by caching queries in Redis",
      "Added Jest tests for the billing module and fixed bugs reported by the support team",
      "Took part in the on-call rotation for the tracking services",
    ] },
    { company: "Maple & Pine Retail", title: "Junior Web Developer", location: "Dayton, OH", start: "June 2018", end: "February 2021", bullets: [
      "Maintained the online store's product pages in JavaScript and PHP",
      "Helped move the store's nightly stock import from spreadsheets to a Python script",
      "Designed banner images for seasonal sales in Photoshop",
    ] },
  ],
  projects: [{ name: "Trail Notes", description: "A small app for logging hikes, built with React and Node.js.", link: "", bullets: ["Deployed the app with Docker on a rented server"] }],
  education: [{ school: "Example State University", degree: "B.S. in Computer Science", start: "2014", end: "2018", details: "" }],
  certifications: [{ name: "Certified ScrumMaster", issuer: "Scrum Alliance", date: "2022" }],
};

const parsedJob = {
  title: "Full Stack Engineer", titleVariants: ["Full Stack Developer"], company: "Brightwater Health",
  yearsRequired: 4, yearsSentence: "4+ years of experience in software development",
  requiredSkills: [
    skill("TypeScript", "Strong TypeScript and React skills", ["TS"]),
    skill("React", "Strong TypeScript and React skills", ["React.js"]),
    skill("REST APIs", "Experience building REST APIs with Node.js", ["RESTful API"]),
    skill("Node.js", "Experience building REST APIs with Node.js", ["Node"]),
    skill("PostgreSQL", "Solid knowledge of PostgreSQL", ["Postgres"]),
    skill("Kubernetes", "Experience with Kubernetes in production", ["K8s"]),
  ],
  preferredSkills: [skill("AWS", "Experience with AWS", ["Amazon Web Services"]), skill("GraphQL", "GraphQL"), skill("Docker", "Docker")],
  responsibilities: [
    { wording: "Improve application performance and reliability", keywords: ["performance", "load time"], sentence: "Improve application performance and reliability" },
    { wording: "Write automated tests", keywords: ["tests", "code reviews"], sentence: "Write automated tests and take part in code reviews" },
    { wording: "on-call rotation", keywords: ["on-call"], sentence: "Join the on-call rotation for production services" },
  ],
  education: [{ wording: "Bachelor's degree in Computer Science", degreeLevel: "bachelor", fields: ["Computer Science"], sentence: "Bachelor's degree in Computer Science or a related field" }],
  certifications: [],
};

type Bullet = { id: string; text: string };
type Input = { skills: Bullet[]; headline: Bullet; summary: Bullet; experience: { id: string; bullets: Bullet[] }[]; projects: { id: string; bullets: Bullet[] }[] };

/** An honest rewrite with two inventions slipped in: Kubernetes, and 500 dispatchers. */
function tailored(content: string) {
  const part = (tag: string) => JSON.parse(content.match(new RegExp(`<${tag}>\\n([\\s\\S]*?)\\n</${tag}>`))![1]);
  const r: Input = part("resume");
  const facts: { id: string; answer: string; askedAbout: string; entryId: string | null }[] = part("confirmed_answers");
  const keep = (b: Bullet) => ({ text: b.text, replaces: [b.id], sources: [b.id], reason: "Relevant as it is." });
  const [now, before] = r.experience;
  const order = ["TypeScript", "React", "Node.js", "PostgreSQL", "Docker", "Redis", "Jest", "JavaScript", "Python", "SQL", "Git"];
  return {
    headline: keep(r.headline),
    summary: { text: "Software engineer with 7 years of experience building web applications in React and TypeScript and the Node.js services behind them.", replaces: ["summary"], sources: ["summary", now.bullets[0].id, now.bullets[1].id], reason: "Puts the job's main skills first." },
    skills: [...order.map((t) => keep(r.skills.find((s) => s.text === t)!)), { text: "Kubernetes", replaces: [], sources: [now.id], reason: "The job requires it." }],
    experience: [
      { entryId: now.id, bullets: [
        { text: `Built a shipment tracking dashboard in React and TypeScript used by ${content.includes("<draft>") ? 140 : 500} dispatchers`, replaces: [now.bullets[0].id], sources: [now.bullets[0].id], reason: "Shows the main skills in use." },
        ...facts.filter((f) => f.askedAbout === "GraphQL").map((f) => ({ text: "Added a GraphQL endpoint to the tracking services", replaces: [], sources: [f.id], reason: "You confirmed this in the gap check." })),
        ...facts.filter((f) => f.askedAbout === "REST APIs").map((f) => ({ text: "Built REST APIs in Node.js for the tracking dashboard", replaces: [], sources: [f.id, now.bullets[1].id], reason: "You confirmed this in the gap check." })),
        { text: "Improved application performance by cutting dashboard load time from 6 seconds to 2 seconds with Redis caching", replaces: [now.bullets[2].id], sources: [now.bullets[2].id], reason: "Uses the job's words for work you did." },
        keep(now.bullets[1]), keep(now.bullets[3]), keep(now.bullets[4]),
      ] },
      { entryId: before.id, bullets: before.bullets.slice(0, 2).map(keep) },
    ],
    projects: r.projects.map((p) => ({ entryId: p.id, bullets: p.bullets.map(keep) })),
    removed: [{ id: before.bullets[2].id, reason: "Design work does not help for this job." }],
    questions: ["How many carriers do your Node.js services import updates from?"],
  };
}

const lead = (title: string, company: string, url: string, location = "Lahore, Pakistan") => ({ title, company, location, url, posted: "" });
/** What a web search might bring back: a good post, a closed one, a blocked one, a repeat, and ones that must never be opened. */
const leads = { jobs: [
  lead("Full Stack Engineer", "Brightwater Health", "https://jobs.example.com/brightwater/full-stack-engineer?utm_source=x"),
  lead("Full Stack Developer", "Oldpost Ltd", "https://jobs.example.com/oldpost/full-stack-developer"),
  lead("Full Stack Developer", "Wallgarden", "https://blocked.example.com/jobs/7"),
  lead("Full-Stack Engineer", "Brightwater Health", "https://jobs.example.com/brightwater/full-stack-engineer"),
  lead("Full Stack Developer", "Gonebank", "https://apply.workable.com/gonebank/j/DEAD123/"),
  lead("Full Stack Developer", "Someone", "https://www.linkedin.com/jobs/view/1"),
  lead("Full Stack Developer", "Trick", "javascript:alert(1)"),
  lead("Senior Full Stack Engineer", "Bigco", "https://jobs.example.com/bigco/senior"),
], boards: ["https://boards.greenhouse.io/citysoft", "not a link"] };
const email = { subject: "Full Stack Engineer: React and Node.js developer", body: "I am applying for the Full Stack Engineer role at Brightwater Health. I build web applications in React and TypeScript.\n\nAt Northwind Freight I built a shipment tracking dashboard used by 140 dispatchers, and I ran it on Kubernetes.\n\nMy resume is attached. Could we have a short call next week?" };

export function sampleReply(body: { messages: { content: string }[] }) {
  const content = body.messages[0].content;
  if (content.startsWith("<search>")) return { json: leads };
  if (content.startsWith("<company>")) return { json: { company: "Brightwater Health", website: "https://brightwater.example.com", pages: ["https://brightwater.example.com/careers", "https://elsewhere.example.org/careers"] } };
  if (content.includes("\n<about>\n")) return { json: content.includes("<earlier_email>") ? { subject: `Re: ${email.subject}`, body: "I wrote last week about the Full Stack Engineer role. I have also added Jest tests for a billing module. I would still be glad to talk if the role is open." } : email };
  if (content.startsWith("<resume_text>")) return { json: parsedResume };
  if (content.startsWith("<job_description>")) return { json: parsedJob };
  return { json: tailored(content) };
}
