/** Whole-term matching. "Java" never matches "JavaScript", "C" never matches "C++". */

/** Names for the same thing. Deliberately short: only true synonyms belong here. */
const ALIASES: string[][] = [
  ["JavaScript", "JS", "ECMAScript"],
  ["TypeScript", "TS"],
  ["Node.js", "NodeJS", "Node"],
  ["React", "React.js", "ReactJS"],
  ["Vue", "Vue.js", "VueJS"],
  ["Next.js", "NextJS"],
  ["Angular", "Angular.js", "AngularJS"],
  ["Express", "Express.js", "ExpressJS"],
  ["PostgreSQL", "Postgres"],
  ["MongoDB", "Mongo"],
  ["Kubernetes", "K8s"],
  ["Amazon Web Services", "AWS"],
  ["Google Cloud Platform", "Google Cloud", "GCP"],
  ["Microsoft Azure", "Azure"],
  ["CI/CD", "continuous integration", "continuous delivery", "continuous deployment"],
  ["Go", "Golang"],
  ["C#", "C Sharp"],
  [".NET", "dotnet", "dot net"],
  ["machine learning", "ML"],
  ["natural language processing", "NLP"],
  ["artificial intelligence", "AI"],
  ["infrastructure as code", "IaC"],
  ["test-driven development", "TDD"],
  ["object-oriented programming", "OOP"],
  ["user experience", "UX"],
  ["user interface", "UI"],
  ["search engine optimization", "SEO"],
  ["customer relationship management", "CRM"],
  ["key performance indicators", "KPIs", "KPI"],
  ["Project Management Professional", "PMP"],
  ["Certified Public Accountant", "CPA"],
  ["Microsoft Excel", "Excel"],
  ["Power BI", "PowerBI"],
];

/** One form for dashes, quotes and spaces; drops invisible characters. */
export function clean(s: string): string {
  return s
    .normalize("NFKC")
    .replace(/[\u00ad\u200b-\u200f\u2060\ufeff]/g, "")
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const cache = new Map<string, RegExp | null>();

function pattern(term: string): RegExp | null {
  const t = clean(term);
  const hit = cache.get(t);
  if (hit !== undefined) return hit;
  let re: RegExp | null = null;
  if (/[\p{L}\p{N}]/u.test(t)) {
    // "front-end" and "front end" are the same term.
    let body = t.split(/[\s-]+/).filter(Boolean).map(escape).join("[\\s-]+");
    if (/[\p{L}]{3}$/u.test(t)) body += "s?"; // API / APIs
    // One or two letters ("Go", "R", "C") are ordinary words too, so case and hyphens matter.
    const short = /^[\p{L}]{1,2}$/u.test(t);
    const before = short ? "(?<![\\p{L}\\p{N}+#.&'-])" : "(?<![\\p{L}\\p{N}+#])(?<![\\p{L}\\p{N}]\\.)";
    const after = short ? "(?![\\p{L}\\p{N}+#&'-])(?!\\.[\\p{L}\\p{N}])" : "(?![\\p{L}\\p{N}+#])(?!\\.[\\p{L}\\p{N}])";
    re = new RegExp(before + body + after, short ? "u" : "iu");
  }
  cache.set(t, re);
  return re;
}

// Many terms are usually looked up in the same text, one after another.
let last = { raw: "", text: "" };
const cleaned = (s: string) => (s === last.raw ? last : (last = { raw: s, text: clean(s) })).text;

export function hasTerm(haystack: string, term: string): boolean {
  const re = pattern(term);
  return re ? re.test(cleaned(haystack)) : false;
}

export function aliasesOf(term: string): string[] {
  const t = clean(term).toLowerCase();
  const group = ALIASES.find((g) => g.some((a) => a.toLowerCase() === t));
  return group ? [...group] : [];
}

/** The term, its built-in synonyms and any extra variants, without repeats. */
export function formsOf(term: string, variants: string[] = []): string[] {
  const seen = new Set<string>();
  return [term, ...variants, ...aliasesOf(term)].filter((v) => {
    const k = clean(v).toLowerCase();
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Returns the form that was found, or null. */
export function findForm(haystack: string, forms: string[]): string | null {
  return forms.find((f) => hasTerm(haystack, f)) ?? null;
}

/** Terms worth recognising even in lower case or at the start of a line. */
export const KNOWN_TERMS: string[] = [
  ...ALIASES.flat().filter((a) => !["Go", "Node", "Express", "Excel", "TS", "UI", "UX", "AI"].includes(a)),
  ..."Python,Java,Kotlin,Scala,Ruby,Rust,PHP,Perl,MATLAB,C++,Objective-C,Django,Flask,FastAPI,Spring Boot,Laravel,Ruby on Rails,jQuery,Svelte,Redux,GraphQL,Tailwind,Bootstrap,HTML,CSS,SQL,NoSQL,MySQL,SQLite,MariaDB,Oracle,Redis,Elasticsearch,DynamoDB,Cassandra,Snowflake,BigQuery,Redshift,Databricks,Hadoop,Kafka,RabbitMQ,Airflow,dbt,Terraform,Ansible,Puppet,Docker,Helm,Jenkins,GitHub Actions,GitLab,CircleCI,Prometheus,Grafana,Datadog,Splunk,Linux,Bash,PowerShell,Nginx,Lambda,EC2,S3,CloudFormation,TensorFlow,PyTorch,scikit-learn,pandas,NumPy,LLM,Tableau,Looker,Salesforce,HubSpot,Marketo,Shopify,WordPress,Figma,Photoshop,Illustrator,InDesign,Jira,Confluence,Asana,Trello,Zendesk,SAP,QuickBooks,NetSuite,Workday,Google Analytics,Google Ads,Selenium,Cypress,Playwright,Jest,JUnit,pytest,Postman,Scrum,Kanban,Six Sigma,ITIL,CISSP,CCNA,CompTIA,HIPAA,GDPR,SOX,PCI DSS,SOC 2".split(","),
];
