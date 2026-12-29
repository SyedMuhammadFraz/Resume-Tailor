/**
 * Drives the built app in a real browser with the sample resume and job.
 * Claude is replaced by a local stand-in, so it needs no sign-in. Run `npm run build` first.
 */
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { extractText, getDocumentProxy } from "unpdf";
import mammoth from "mammoth";
import { fakeWeb } from "./fake-web.ts";

const PORT = Number(process.env.E2E_PORT ?? 3457);
const url = `http://localhost:${PORT}`;
const data = mkdtempSync(path.join(os.tmpdir(), "resume-tailor-e2e-"));
const shots = path.resolve("test-output");
mkdirSync(shots, { recursive: true });

const web = await fakeWeb();
const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", String(PORT)], {
  env: { ...process.env, RESUME_TAILOR_DATA_DIR: data, RESUME_TAILOR_TEST_WEB: web.url, ANTHROPIC_API_KEY: "", CLAUDE_BIN: path.resolve("tests/fake-claude-cli.mjs") },
  stdio: ["ignore", "pipe", "pipe"],
});
let log = "";
server.stdout.on("data", (d) => (log += d));
server.stderr.on("data", (d) => (log += d));
const browser = await chromium.launch({ channel: process.env.E2E_BROWSER ?? "chrome" });

try {
  for (let i = 0; ; i++) {
    if (await fetch(`http://127.0.0.1:${PORT}/`).then((r) => r.ok, () => false)) break;
    assert(i < 60, `The app did not start:\n${log}`);
    await new Promise((r) => setTimeout(r, 500));
  }
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  page.setDefaultTimeout(15000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(`${m.text()} ${m.location().url}`); });
  const shot = (name: string) => page.screenshot({ path: path.join(shots, `${name}.png`), fullPage: true });
  const button = (name: string | RegExp) => page.getByRole("button", { name });
  const menu = (name: string) => page.getByRole("navigation").getByRole("button", { name }).click();
  const score = async () => Number(await page.getByTestId("score").innerText());

  // 1. Resume
  await page.goto(`http://127.0.0.1:${PORT}`);
  await shot("1-start");
  await button("Use the sample resume").click();
  await page.waitForFunction(() => (document.querySelector("#paste") as HTMLTextAreaElement)?.value.includes("Jordan Avery"));
  await button("Read this text").click();
  await page.getByRole("heading", { name: "Your master resume" }).waitFor();
  assert.equal(await page.getByLabel("Name", { exact: true }).first().inputValue(), "Jordan Avery");
  await shot("2-resume");
  await button("Save and continue").click();

  // 2. Job and gap check
  await button("Use the sample job").click();
  await page.waitForFunction(() => (document.querySelector("#jd") as HTMLTextAreaElement)?.value.includes("Brightwater"));
  await button("Check my match").click();
  await page.getByRole("heading", { name: /^Missing/ }).waitFor();
  const first = await score();
  await button("Answer: REST APIs").click();
  await page.getByLabel(/Do you have this experience/).fill("Yes, I built the REST APIs behind the tracking dashboard.");
  await page.getByLabel("Where was this?").selectOption({ label: "Software Engineer, Northwind Freight" });
  await button("Save answer").click();
  await page.getByText("Your answer will be used").waitFor();
  await shot("3-gap-check");

  // 3. Review: the two inventions block export
  await button("Tailor my resume").click();
  await page.getByRole("heading", { name: "Review the changes" }).waitFor();
  assert(await button("Continue to export").isDisabled(), "Export should be blocked");
  await page.getByText("2 lines need your attention.").waitFor();
  await page.getByText('Not found in your resume or answers: "Kubernetes".').waitFor();
  await page.getByText('Not in the facts behind this line: "500".').waitFor();
  await shot("4-review");
  const flaggedScore = await score();
  await button("Reject: Kubernetes").click();
  const honest = await score();
  assert(honest > first, `Tailoring should raise the score: ${first}, ${honest}`);
  assert.equal(flaggedScore, honest, "An unconfirmed skill must not raise the score");
  await button(/^Edit: Built a shipment tracking dashboard/).click();
  await page.getByLabel("New text").fill("Built a shipment tracking dashboard in React and TypeScript used by 140 dispatchers");
  await button("Save edit").click();
  await page.getByText("No line has an unconfirmed").waitFor();
  await button(/^Accept \d+ open/).click();
  await page.getByText("All changes saved").waitFor();
  await page.reload();
  await page.getByText("No line has an unconfirmed").waitFor(); // decisions were saved
  assert.equal(await score(), honest);
  await shot("5-reviewed");

  // 4. Export
  await button("Continue to export").click();
  await page.getByTitle("PDF preview").waitFor();
  await shot("6-export");
  for (const kind of ["PDF", "DOCX"]) {
    const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: `Download ${kind}` }).click()]);
    assert.equal(file.suggestedFilename(), `Jordan-Avery_Full-Stack-Engineer_Brightwater-Health.${kind.toLowerCase()}`);
    const target = path.join(shots, file.suggestedFilename());
    await file.saveAs(target);
    const bytes = readFileSync(target);
    const text = kind === "PDF" ? (await extractText(await getDocumentProxy(new Uint8Array(bytes)), { mergePages: true })).text : (await mammoth.extractRawText({ buffer: bytes })).value;
    const at = ["Jordan Avery", "Summary", "Skills", "Experience", "Northwind Freight", "REST APIs", "140 dispatchers", "Maple & Pine", "Projects", "Education", "Certifications"].map((s) => text.indexOf(s));
    assert(at.every((n) => n >= 0), `${kind} is missing text`);
    const heads = ["Jordan Avery", "Summary", "Skills", "Experience", "Northwind Freight", "Maple & Pine", "Projects", "Education", "Certifications"].map((s) => text.indexOf(s));
    assert.deepEqual(heads, heads.toSorted((a, b) => a - b), `${kind} is out of order`);
    assert(!/Kubernetes|500 dispatchers|Photoshop/.test(text), `${kind} has text that was rejected`);
  }

  // History, keyboard and small screens
  await page.goto(`http://127.0.0.1:${PORT}/#job`);
  await button("Version 1").waitFor();
  await page.reload();
  await button("Version 1").waitFor();
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), "1. Resume");
  await page.keyboard.press("Enter");
  await page.getByRole("heading", { name: "Your master resume" }).waitFor();
  await page.setViewportSize({ width: 375, height: 740 });
  for (const [name, hash] of [["job", "#job"], ["resume", "#resume"]]) {
    await page.goto(`http://127.0.0.1:${PORT}/${hash}`);
    await page.getByRole("heading", { level: 2 }).waitFor();
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} scrolls sideways on a phone`);
  }
  await page.goto(`http://127.0.0.1:${PORT}/#job`);
  await button(/^Full Stack Engineer/).click();
  await button("Open the latest version").click();
  await page.getByRole("heading", { name: "Review the changes" }).waitFor();
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "Review scrolls sideways on a phone");
  await shot("7-phone-review");
  await button("Continue to export").click();
  await page.getByTitle("PDF preview").waitFor();
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "Export scrolls sideways on a phone");

  // Raise: a new answer lifts the score, the invention does not come back, and it says why it stopped
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`http://127.0.0.1:${PORT}/#job`);
  await page.getByText(`Latest score ${honest}`).waitFor();
  await button(/^Full Stack Engineer/).click();
  await button("Answer: GraphQL").click();
  await page.getByLabel(/Do you have this experience/).fill("Yes, I added a GraphQL endpoint to the tracking services.");
  await page.getByLabel("Where was this?").selectOption({ label: "Software Engineer, Northwind Freight" });
  await button("Save answer").click();
  await page.getByText(/^Your answer will be used: Yes, I added a GraphQL/).waitFor();
  await shot("8-raise-button");
  await button("Raise it to 85+").click();
  await page.getByText(new RegExp(`Your score went from ${honest} to \\d+`)).waitFor({ timeout: 60000 });
  const raised = await score();
  assert(raised > honest, `Raising should help: ${honest}, ${raised}`);
  assert(raised < 85, "The sample person has real gaps, so the score must stay below 85");
  await page.getByText("Another pass did not raise it").waitFor();
  await page.getByRole("heading", { name: "What is missing" }).waitFor();
  assert.equal(await page.getByLabel("Version").locator("option").count(), 2, "Several passes should leave one new version");
  await page.getByText("No line has an unconfirmed").waitFor(); // Kubernetes was rejected before, so it stays off
  await shot("9-raised");

  // Find jobs: closed and forbidden posts stay out, the rest are read and scored
  await menu("Find jobs");
  const form = page.locator("main form");
  await form.getByLabel("Roles, one per line").fill("Full Stack Developer");
  await form.getByLabel("Cities, separated by commas").fill("Lahore, Karachi");
  await form.getByLabel("Country").fill("Pakistan");
  await form.getByLabel("Years from").fill("1");
  await form.getByLabel("Years to").fill("4");
  await form.getByLabel(/Also search the web with Claude/).check();
  await form.getByRole("button", { name: "Find jobs" }).click();
  await menu("Contacts"); // the search and the reading go on while another page is open
  await page.getByRole("heading", { name: "Contacts" }).waitFor();
  await menu("Find jobs");
  await page.getByText("Found 6 new jobs. 2 closed posts were left out.").waitFor();
  await page.getByText("May be closed. The site blocks apps from reading it.").waitFor({ timeout: 30000 });
  await page.getByText("6 jobs, best match first").waitFor();
  await button("Remote (2)").click();
  assert.deepEqual((await page.locator("section[aria-label='Found jobs'] li a.text-base").allInnerTexts()).sort(), ["Full Stack Developer", "Remote Full Stack Engineer"]);
  await button("All (6)").click();
  assert.match((await page.getByRole("link", { name: "LinkedIn, Pakistan" }).getAttribute("href"))!, /^https:\/\/www\.linkedin\.com\/jobs\/search\/\?keywords=%22Full\+Stack\+Developer%22/);
  assert.equal(await page.getByText("Oldpost").count(), 0);
  await shot("10-find");

  // A CV made on the job's own card. It cannot be downloaded until the invented line is settled.
  await button("Create CV for Full Stack Engineer").click();
  await menu("Contacts");
  await page.getByRole("heading", { name: "Contacts" }).waitFor();
  await menu("Find jobs");
  const cv = page.getByRole("group", { name: "CV for Full Stack Engineer", exact: true });
  await cv.getByText(/before you can download it/).waitFor({ timeout: 60000 });
  assert.equal(await cv.getByText("Download PDF").getAttribute("href"), null, "A CV with a doubtful line must not download");
  await shot("10b-cv-to-check");
  while (await cv.getByRole("button", { name: /^Do not use: / }).count()) {
    const left = await cv.getByRole("button", { name: /^Do not use: / }).count();
    await cv.getByRole("button", { name: /^Do not use: / }).first().click();
    await page.waitForFunction((n) => document.querySelectorAll('button[aria-label^="Do not use: "]').length < n, left);
  }
  const [file] = await Promise.all([page.waitForEvent("download"), cv.getByText("Download PDF").click()]);
  const made = (await extractText(await getDocumentProxy(new Uint8Array(readFileSync((await file.path())!))), { mergePages: true })).text;
  assert.match(made, /Jordan Avery/);
  assert.doesNotMatch(made, /Kubernetes/);
  await shot("10c-cv-ready");

  // A post the app could not open: paste it, and the CV is made in the same place
  await page.getByText("Paste the post to create a CV").click();
  await page.getByLabel("Text of the post: Full Stack Developer", { exact: true }).fill(readFileSync("samples/sample-jd.txt", "utf8"));
  await page.getByRole("button", { name: "Create CV", exact: true }).click();
  await page.getByRole("group", { name: "CV for Full Stack Developer", exact: true }).getByText(/Your CV for this job scores/).waitFor({ timeout: 60000 });
  await button("Hide Remote Full Stack Engineer").click();
  await page.getByText("5 jobs, best match first").waitFor();

  // Contacts: an address given in the post, a draft with an invention in it, and nothing sent by the app
  await button("Write an email about Full Stack Engineer").click();
  await page.getByRole("heading", { name: "Contacts" }).waitFor();
  await button("Write an email to careers@brightwater.example.org").click();
  await page.getByText('Not in your resume or answers: "Kubernetes".').waitFor();
  const gmail = page.getByText("Open in Gmail", { exact: true });
  assert.equal(await gmail.getAttribute("href"), null, "A draft with a doubtful line must not open in Gmail");
  await shot("11-draft");
  const body = page.getByRole("textbox", { name: "Email", exact: true });
  await body.fill((await body.inputValue()).replace(", and I ran it on Kubernetes", ""));
  await button("Save changes").click();
  await page.waitForFunction(() => document.querySelector('a[href^="https://mail.google.com/"]'));
  assert.equal(new URL((await gmail.getAttribute("href"))!).searchParams.get("to"), "careers@brightwater.example.org");
  await button("I sent it").click();
  await page.getByText("Emailed today. You can follow up in 7 days.").waitFor();
  await page.getByText("1 email sent today.").waitFor();
  await page.getByText("Add contacts", { exact: true }).click();
  await page.getByLabel("Paste emails, a spreadsheet or a messy list").fill("Ayesha Khan - HR Manager - ayesha@tkxel.example\nbroken@nowhere\ncareers@brightwater.example.org");
  await page.getByLabel("Where did you get these?").fill("Job fair");
  await button("Check the list").click();
  await page.getByText("1 of 3 can be saved.").waitFor();
  await shot("12-add-contacts");
  await button("Save 1").click();
  await page.getByText("1 contact saved.").waitFor();
  await button("Write an email to ayesha@tkxel.example").waitFor();

  // A day later the page searches by itself, without Claude, and an exact score is one click
  await page.evaluate(() => localStorage.setItem("resume-tailor-last-search", "1"));
  await page.goto(`http://127.0.0.1:${PORT}/#find`);
  await page.reload();
  await page.getByText("Nothing new this time.").waitFor();
  await button("Exact score for Full Stack Web Developer").click();
  await button("Answer the gaps for Full Stack Web Developer first").waitFor();
  await page.setViewportSize({ width: 375, height: 740 });
  for (const hash of ["#contacts", "#find"]) {
    await page.goto(`http://127.0.0.1:${PORT}/${hash}`);
    await page.getByRole("heading", { level: 2 }).waitFor();
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${hash} scrolls sideways on a phone`);
  }
  await button("Answer the gaps for Full Stack Web Developer first").click();
  await page.getByRole("heading", { name: /Full Stack Web Developer, Citysoft/ }).waitFor();
  await button("Tailor my resume").waitFor();

  // Other websites cannot use the API
  assert.equal((await fetch(`http://127.0.0.1:${PORT}/api/resume`, { headers: { origin: "https://evil.example" } })).status, 403);

  assert.deepEqual(errors, []);
  console.log(`Full flow passed. Score: ${first} before, ${honest} tailored, ${raised} raised. Screenshots and files are in test-output/.`);
} catch (e) {
  console.error(log);
  for (const p of browser.contexts().flatMap((c) => c.pages())) await p.screenshot({ path: path.join(shots, "failed.png"), fullPage: true });
  throw e;
} finally {
  await browser.close();
  await web.close();
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(server.pid), "/T", "/F"]);
  else server.kill();
  rmSync(data, { recursive: true, force: true });
}
