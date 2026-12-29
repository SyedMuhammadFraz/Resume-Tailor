import { checkFound } from "@/lib/server/find";
import { respond } from "@/lib/server/http";

/** Opens the post again. Uses no Claude. */
export const POST = (_: Request, { params }: { params: Promise<{ id: string }> }) => respond(async () => checkFound((await params).id));
