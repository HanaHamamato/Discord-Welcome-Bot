import { NextRequest } from "next/server";
import { evaluateSnapshotChannelPermissions } from "@/welcome/permissions";
import { renderWelcomeMessage } from "@/welcome/renderer";
import {
  ensureStarterGuildProfiles,
  getGuildProfile,
  getOrCreateDraft,
  getRecentJoinEvents,
  getWelcomeConfig,
} from "@/welcome/store";
import { getSetupChecklist } from "@/welcome/validation";
import type { WelcomeMemberContext } from "@/welcome/variables";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ guildId: string }> }
) {
  const { guildId } = await context.params;
  const userId = request.nextUrl.searchParams.get("userId") || "900000000000000001";
  const reload = request.nextUrl.searchParams.get("reload") === "1";

  await ensureStarterGuildProfiles();
  const profile = await getGuildProfile(guildId);
  if (!profile) {
    return Response.json(
      { ok: false, error: "Server not found." },
      { status: 404 }
    );
  }

  const savedConfig = await getWelcomeConfig(guildId);
  const { draft, isFirstTime } = await getOrCreateDraft(guildId, userId, reload);
  const checklist = getSetupChecklist(draft);

  const channelMap = new Map(profile.channels.map((ch) => [ch.id, ch]));
  const channelReports = draft.welcomeChannels.map((chId) =>
    evaluateSnapshotChannelPermissions(channelMap.get(chId), chId, draft)
  );

  const sampleContext: WelcomeMemberContext = {
    userId,
    username: "alex_gamer",
    displayName: "Alex",
    avatarUrl: "https://cdn.discordapp.com/embed/avatars/2.png",
    accountCreatedAt: new Date(Date.now() - 1000 * 60 * 60 * 24 * 420),
    joinedAt: new Date(),
    guildId: profile.guildId,
    serverName: profile.name,
    memberCount: profile.memberCount,
    serverIconUrl: profile.iconUrl,
    isBot: false,
  };

  const renderedPreview = await renderWelcomeMessage(draft, sampleContext, {
    isPreview: true,
    forWebPreview: true,
  });

  const recentEvents = await getRecentJoinEvents(guildId, 20);

  return Response.json({
    ok: true,
    guild: profile,
    savedConfig,
    draft,
    isFirstTime,
    checklist,
    channelReports,
    renderedPreview: renderedPreview.webPreview,
    previewWarnings: renderedPreview.warnings,
    recentEvents,
  });
}
