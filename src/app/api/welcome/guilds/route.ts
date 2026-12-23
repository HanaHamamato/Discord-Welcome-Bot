import { db } from "@/db";
import { welcomeConfigs } from "@/db/schema";
import { ensureStarterGuildProfiles } from "@/welcome/store";

export const dynamic = "force-dynamic";

export async function GET() {
  const profiles = await ensureStarterGuildProfiles();
  const configs = await db.select().from(welcomeConfigs);
  const configMap = new Map(configs.map((c) => [c.guildId, c]));

  const guilds = profiles.map((p) => {
    const cfg = configMap.get(p.guildId);
    return {
      guildId: p.guildId,
      name: p.name,
      iconUrl: p.iconUrl,
      memberCount: p.memberCount,
      channels: p.channels,
      hasConfig: Boolean(cfg?.setupCompleted),
      enabled: Boolean(cfg?.enabled),
    };
  });

  return Response.json({ ok: true, guilds });
}
