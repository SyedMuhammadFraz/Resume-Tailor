// Stands in for the Claude Code program. FAKE_RESULT sets the reply; without it, the sample replies are used.
import { appendFileSync } from "node:fs";
import { sampleReply } from "./sample-replies.ts";

let input = "";
for await (const chunk of process.stdin.setEncoding("utf8")) input += chunk;
if (process.env.FAKE_LOG) appendFileSync(process.env.FAKE_LOG, JSON.stringify({ args: process.argv.slice(2), input, hasKey: "ANTHROPIC_API_KEY" in process.env }) + "\n");
const result = process.env.FAKE_RESULT ?? JSON.stringify({ type: "result", subtype: "success", is_error: false, stop_reason: "tool_use", structured_output: sampleReply({ messages: [{ content: input }] }).json });
process.stdout.write(result);
