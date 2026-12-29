import { readFile } from "node:fs/promises";
import path from "node:path";
import { respond } from "@/lib/server/http";

const sample = (name: string) => readFile(path.join(process.cwd(), "samples", name), "utf8");

export const GET = () => respond(async () => ({ resume: await sample("sample-resume.txt"), job: await sample("sample-jd.txt") }));
