import { spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { UserError } from "./errors";

const exe = process.platform === "win32" ? "claude.exe" : "claude";
const TIMEOUT = 280_000; // browsers give up on a request after five minutes

/** Finds Claude Code: CLAUDE_BIN, the usual install folder, PATH, then the copy inside the VS Code extension. */
export function findClaude(): string | null {
  if (process.env.CLAUDE_BIN) return existsSync(process.env.CLAUDE_BIN) ? process.env.CLAUDE_BIN : null;
  const places = [path.join(os.homedir(), ".local", "bin"), ...(process.env.PATH ?? "").split(path.delimiter).filter(Boolean)];
  const found = places.map((d) => path.join(d, exe)).find((p) => existsSync(p));
  if (found) return found;
  const ext = path.join(os.homedir(), ".vscode", "extensions");
  if (!existsSync(ext)) return null;
  return readdirSync(ext)
    .filter((d) => d.startsWith("anthropic.claude-code-"))
    .map((d) => path.join(ext, d, "resources", "native-binary", exe))
    .filter((p) => existsSync(p))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .at(-1) ?? null;
}

type Ask = { model: string; system: string; user: string; jsonSchema: unknown; effort: string; webSearch?: boolean };
export type Answer = { data: unknown } | { problem: string };

/** Asks the Claude Code on this computer, using the account it is signed in to. */
export async function askLocal({ model, system, user, jsonSchema, effort, webSearch }: Ask): Promise<Answer> {
  const bin = findClaude();
  if (!bin) throw new UserError("Claude Code was not found on this computer. Install it and sign in, then restart the app.", 503);
  // No tools, settings or connections: text in a resume or job description cannot make Claude do anything.
  // Looking for jobs adds web search and nothing else, and those requests never carry the resume.
  const args = [
    "-p", "--no-session-persistence", "--strict-mcp-config", "--safe-mode", "--tools", webSearch ? "WebSearch" : "", ...(webSearch ? ["--allowedTools", "WebSearch"] : []), "--output-format", "json",
    "--model", model, "--effort", effort, "--system-prompt", system, "--json-schema", JSON.stringify(jsonSchema),
  ];
  const script = /\.[cm]?js$/.test(bin);
  const env = { ...process.env };
  delete env.ANTHROPIC_API_KEY; // an empty key would hide the sign-in

  const { out, err } = await new Promise<{ out: string; err: string }>((resolve, reject) => {
    const child = spawn(script ? process.execPath : bin, script ? [bin, ...args] : args, { cwd: os.tmpdir(), windowsHide: true, env });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(new UserError("Claude took too long and was stopped. Nothing was changed. Please try again.", 504));
    }, TIMEOUT);
    child.stdout.setEncoding("utf8").on("data", (d) => (out += d));
    child.stderr.setEncoding("utf8").on("data", (d) => (err += d));
    child.stdin.on("error", () => {}); // it can exit before reading everything; the result says why
    child.on("error", (e) => { clearTimeout(timer); console.error(e); reject(new UserError("Claude Code could not be started. Check that it opens normally.", 502)); });
    child.on("close", () => { clearTimeout(timer); resolve({ out, err }); });
    child.stdin.end(user);
  });

  let result: { is_error?: boolean; subtype?: string; stop_reason?: string; api_error_status?: number | null; result?: unknown; structured_output?: unknown };
  try {
    result = JSON.parse(out);
  } catch {
    console.error(err || out);
    throw new UserError("Claude Code did not return a readable answer. The terminal running the app has the details.", 502);
  }
  if (result.stop_reason === "refusal") throw new UserError("Claude declined to process this text. Check what you pasted and try again.", 422);
  if (result.structured_output) return { data: result.structured_output };
  const said = typeof result.result === "string" ? result.result.trim().slice(0, 300) : "";
  if (result.api_error_status === 401 || /\/login|not logged in/i.test(said)) throw new UserError("Claude Code is signed out. Open it, run /login, then try again.", 502);
  // Usage limits and outages: Claude Code's own message says what happened and when to come back.
  if (result.is_error && result.subtype !== "error_max_structured_output_retries") throw new UserError(`Claude Code stopped with a message: ${said || result.subtype || "unknown error"}`, 502);
  return { problem: "the reply did not have the expected fields" };
}
