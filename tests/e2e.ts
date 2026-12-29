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

const PORT = Number(process.env.E2E_PORT ?? 3457);
const url = `http://localhost:${PORT}`;
const data = mkdtempSync(path.join(os.tmpdir(), "resume-tailor-e2e-"));
const shots = path.resolve("test-output");
mkdirSync(shots, { recursive: true });

const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", String(PORT)], {
  env: { ...process.env, RESUME_TAILOR_DATA_DIR: data, ANTHROPIC_API_KEY: "", CLAUDE_BIN: path.resolve("tests/fake-claude-cli.mjs") },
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

  // Other websites cannot use the API
  assert.equal((await fetch(`http://127.0.0.1:${PORT}/api/resume`, { headers: { origin: "https://evil.example" } })).status, 403);

  assert.deepEqual(errors, []);
  console.log(`Full flow passed. Score: ${first} before, ${honest} after. Screenshots and files are in test-output/.`);
} catch (e) {
  console.error(log);
  throw e;
} finally {
  await browser.close();
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(server.pid), "/T", "/F"]);
  else server.kill();
  rmSync(data, { recursive: true, force: true });
}
