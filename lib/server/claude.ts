import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { z } from "zod";
import { UserError } from "./errors";
import { askLocal, findClaude, type Answer } from "./local-claude";

const MODEL = "claude-opus-5-6";

type Call<S extends z.ZodType> = {
  system: string;
  user: string;
  schema: S;
  effort: "low" | "medium" | "high";
  /** Lets Claude search the web. Only Claude Code can do this here, so it is used even if there is an API key. */
  webSearch?: boolean;
  /** Returns a problem if the reply fits the schema but still cannot be used. */
  check?: (data: z.infer<S>) => string | null;
};

/** An API key is used only if one was added. Otherwise it is the Claude Code on this computer. */
export const claudeSource = (): "api" | "local" | null => (process.env.ANTHROPIC_API_KEY ? "api" : findClaude() ? "local" : null);

/** Asks Claude for structured data. A reply that fails validation is requested once more. */
export async function callClaude<S extends z.ZodType>({ system, user, schema, effort, webSearch, check }: Call<S>): Promise<z.infer<S>> {
  // Only the schema is passed on. With the SDK's own parser attached, a refusal fails as bad JSON before its reason can be read.
  const { type, schema: jsonSchema } = zodOutputFormat(schema);
  let problem = "";
  for (let attempt = 1; attempt <= 2; attempt++) {
    const answer = claudeSource() === "api" && !webSearch
      ? await askApi({ model: MODEL, max_tokens: 64000, system, messages: [{ role: "user", content: user }], output_config: { effort, format: { type, schema: jsonSchema } } })
      : await askLocal({ model: MODEL, system, user, jsonSchema, effort, webSearch });
    if ("problem" in answer) {
      problem = answer.problem;
      continue;
    }
    const parsed = schema.safeParse(answer.data);
    if (!parsed.success) {
      problem = "the reply did not have the expected fields";
      continue;
    }
    const issue = check?.(parsed.data);
    if (!issue) return parsed.data;
    problem = issue;
  }
  throw new UserError(`Claude's answer could not be used after two tries: ${problem}. Nothing was changed. Please try again.`, 502);
}

async function askApi(request: Anthropic.MessageStreamParams): Promise<Answer> {
  let message: Anthropic.Message;
  try {
    message = await new Anthropic().messages.stream(request).finalMessage();
  } catch (e) {
    if (e instanceof Anthropic.APIError) throw apiError(e);
    if (e instanceof Anthropic.AnthropicError) throw new UserError("The connection to the Claude API was interrupted. Please try again.", 502);
    throw e;
  }
  if (message.stop_reason === "refusal") throw new UserError("Claude declined to process this text. Check what you pasted and try again.", 422);
  if (message.stop_reason !== "end_turn") return { problem: message.stop_reason === "max_tokens" ? "the reply was cut off" : `the reply stopped early (${message.stop_reason})` };
  try {
    return { data: JSON.parse(message.content.find((b) => b.type === "text")?.text ?? "") };
  } catch {
    return { problem: "the reply was not valid JSON" };
  }
}

function apiError(e: InstanceType<typeof Anthropic.APIError>): UserError {
  if (e instanceof Anthropic.AuthenticationError) return new UserError("The API key was not accepted. Fix ANTHROPIC_API_KEY in .env.local, or remove it to use your local Claude.", 502);
  if (e instanceof Anthropic.PermissionDeniedError) return new UserError("This API key is not allowed to use the model. Check your plan in the Claude Console.", 502);
  if (e instanceof Anthropic.RateLimitError) return new UserError("The Claude API rate limit was reached. Wait a minute and try again.", 429);
  if (e instanceof Anthropic.APIConnectionError) return new UserError("Could not reach the Claude API. Check your internet connection.", 502);
  if (e instanceof Anthropic.BadRequestError) return new UserError(`The Claude API rejected the request: ${e.message}`, 502);
  return new UserError(`The Claude API returned an error (${e.status ?? "unknown"}). Try again shortly.`, 502);
}
