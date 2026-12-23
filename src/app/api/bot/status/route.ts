import { getBotCommandsJson } from "@/bot/commands";
import { getBotRuntimeStatus } from "@/bot/client";

export const dynamic = "force-dynamic";

export async function GET() {
  const status = getBotRuntimeStatus();
  const commands = getBotCommandsJson().map((cmd) => ({
    name: cmd.name,
    description: cmd.description,
    default_member_permissions: cmd.default_member_permissions,
  }));

  return Response.json({
    ok: true,
    status,
    commands,
  });
}
