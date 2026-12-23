import type { Guild, GuildMember, TextChannel, NewsChannel } from "discord.js";
import type { WelcomeConfigData } from "@/db/schema";
import { evaluateDiscordChannelPermissions } from "@/welcome/permissions";
import { renderWelcomeDm, renderWelcomeMessage } from "@/welcome/renderer";
import {
  getWelcomeConfig,
  recordJoinEventIfNew,
  recordTestEvent,
  updateJoinEventResult,
} from "@/welcome/store";
import type { WelcomeMemberContext } from "@/welcome/variables";

const recentJoinEventCache = new Map<string, number>();

function isSeenInMemory(eventId: string): boolean {
  const now = Date.now();
  // Prune stale entries older than 10 minutes
  for (const [key, expiresAt] of recentJoinEventCache.entries()) {
    if (expiresAt <= now) {
      recentJoinEventCache.delete(key);
    }
  }
  if (recentJoinEventCache.has(eventId)) {
    return true;
  }
  recentJoinEventCache.set(eventId, now + 10 * 60 * 1000);
  return false;
}

export function memberToContext(member: GuildMember): WelcomeMemberContext {
  return {
    userId: member.id,
    username: member.user.username,
    displayName: member.displayName,
    avatarUrl: member.user.displayAvatarURL({ size: 256 }),
    accountCreatedAt: member.user.createdAt,
    joinedAt: member.joinedAt ?? new Date(),
    guildId: member.guild.id,
    serverName: member.guild.name,
    memberCount: member.guild.memberCount,
    serverIconUrl: member.guild.iconURL({ size: 256 }) ?? "",
    isBot: member.user.bot,
  };
}

export interface DeliveryReport {
  channelsSent: string[];
  channelIssues: string[];
  dmSent: boolean;
  dmIssue?: string;
}

export async function sendWelcomeToGuildChannels(params: {
  guild: Guild;
  config: WelcomeConfigData;
  memberContext: WelcomeMemberContext;
  member?: GuildMember;
  isTest: boolean;
}): Promise<DeliveryReport> {
  const { guild, config, memberContext, member, isTest } = params;
  const botMemberId = guild.client.user?.id;
  const channelsSent: string[] = [];
  const channelIssues: string[] = [];

  if (!botMemberId) {
    return {
      channelsSent,
      channelIssues: ["Bot client is not ready yet."],
      dmSent: false,
    };
  }

  if (config.welcomeChannels.length === 0) {
    return {
      channelsSent,
      channelIssues: ["No welcome channels are configured."],
      dmSent: false,
    };
  }

  for (const channelId of config.welcomeChannels) {
    let channel = guild.channels.cache.get(channelId) ?? null;
    if (!channel) {
      try {
        channel = await guild.channels.fetch(channelId);
      } catch {
        channel = null;
      }
    }

    const permReport = evaluateDiscordChannelPermissions(
      channel,
      channelId,
      botMemberId,
      config
    );

    if (!permReport.ok || !channel || !channel.isTextBased() || channel.isDMBased()) {
      channelIssues.push(
        `${permReport.channelName}: ${permReport.missing.join(", ")}`
      );
      continue;
    }

    const sendableChannel = channel as TextChannel | NewsChannel;
    const rendered = await renderWelcomeMessage(config, memberContext, {
      isPreview: false,
    });

    try {
      await sendableChannel.send({
        content: rendered.content,
        embeds: rendered.embeds,
        files: rendered.files,
        allowedMentions: rendered.allowedMentions,
      });
      channelsSent.push(channelId);
    } catch (err) {
      // Fallback: if an image URL or attachment caused Discord to reject the message,
      // retry once without images/files so the member still gets welcomed.
      try {
        const fallbackConfig: WelcomeConfigData = {
          ...config,
          embedImageMode: "none",
          embedImageUrl: "",
          embedImageAssetId: null,
          embedThumbnailMode: "none",
          embedThumbnailUrl: "",
          embedThumbnailAssetId: null,
          plainImageMode: "none",
          plainImageUrl: "",
          plainImageAssetId: null,
        };
        const fallbackRendered = await renderWelcomeMessage(
          fallbackConfig,
          memberContext,
          { isPreview: false }
        );
        await sendableChannel.send({
          content: fallbackRendered.content,
          embeds: fallbackRendered.embeds,
          allowedMentions: fallbackRendered.allowedMentions,
        });
        channelsSent.push(channelId);
        channelIssues.push(
          `${permReport.channelName}: Sent without image because the image could not be loaded.`
        );
      } catch (retryErr) {
        const msg =
          retryErr instanceof Error ? retryErr.message : "Failed to send message";
        channelIssues.push(`${permReport.channelName}: ${msg}`);
        void err;
      }
    }
  }

  let dmSent = false;
  let dmIssue: string | undefined;

  if (!isTest && config.dmEnabled && member && !member.user.bot) {
    try {
      const dmPayload = await renderWelcomeDm(config, memberContext);
      await member.send({
        content: dmPayload.content,
        embeds: dmPayload.embeds,
        allowedMentions: dmPayload.allowedMentions,
      });
      dmSent = true;
    } catch {
      dmSent = false;
      dmIssue = "Member has DMs disabled or cannot receive DMs.";
    }
  }

  return {
    channelsSent,
    channelIssues,
    dmSent,
    dmIssue,
  };
}

export async function handleGuildMemberAdd(member: GuildMember): Promise<void> {
  try {
    const guildId = member.guild.id;
    const joinedAtMs = member.joinedTimestamp ?? Date.now();
    const eventId = `join:${guildId}:${member.id}:${joinedAtMs}`;

    if (isSeenInMemory(eventId)) {
      return;
    }

    const config = await getWelcomeConfig(guildId);
    if (!config || !config.enabled || !config.setupCompleted) {
      return;
    }

    if (member.user.bot && !config.includeBots) {
      return;
    }

    const isNew = await recordJoinEventIfNew({
      eventId,
      guildId,
      userId: member.id,
      username: member.user.username,
      isBot: member.user.bot,
      status: "processing",
      channelsSent: [],
      dmSent: false,
    });

    if (!isNew) {
      // Duplicate event after reconnect or gateway replay
      return;
    }

    const report = await sendWelcomeToGuildChannels({
      guild: member.guild,
      config,
      memberContext: memberToContext(member),
      member,
      isTest: false,
    });

    const status =
      report.channelsSent.length === config.welcomeChannels.length &&
      report.channelsSent.length > 0
        ? "sent"
        : report.channelsSent.length > 0
          ? "partial"
          : "failed";

    const errorParts = [...report.channelIssues];
    if (report.dmIssue) errorParts.push(report.dmIssue);

    await updateJoinEventResult({
      eventId,
      status,
      channelsSent: report.channelsSent,
      dmSent: report.dmSent,
      errorSummary: errorParts.length > 0 ? errorParts.join(" | ") : null,
    });
  } catch (err) {
    console.error(
      "[welcome] Error handling GuildMemberAdd:",
      err instanceof Error ? err.message : "Unknown error"
    );
  }
}

export async function sendTestWelcomeForMember(params: {
  guild: Guild;
  member: GuildMember;
  config: WelcomeConfigData;
}): Promise<DeliveryReport> {
  const { guild, member, config } = params;
  const report = await sendWelcomeToGuildChannels({
    guild,
    config,
    memberContext: memberToContext(member),
    member,
    isTest: true,
  });

  const status =
    report.channelsSent.length === config.welcomeChannels.length &&
    report.channelsSent.length > 0
      ? "sent"
      : report.channelsSent.length > 0
        ? "partial"
        : "failed";

  await recordTestEvent({
    guildId: guild.id,
    userId: member.id,
    username: member.user.username,
    status,
    channelsSent: report.channelsSent,
    dmSent: false,
    errorSummary:
      report.channelIssues.length > 0 ? report.channelIssues.join(" | ") : null,
  });

  return report;
}
