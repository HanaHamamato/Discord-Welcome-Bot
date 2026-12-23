import {
  PermissionFlagsBits,
  type GuildBasedChannel,
  type Interaction,
} from "discord.js";
import type { GuildChannelSnapshot, WelcomeConfigData } from "@/db/schema";

export interface ActorPermissions {
  inGuild: boolean;
  isAdministrator: boolean;
  hasManageGuild: boolean;
}

export interface ChannelPermissionReport {
  channelId: string;
  channelName: string;
  ok: boolean;
  deleted: boolean;
  invalidType: boolean;
  missing: string[];
}

export function canConfigureWelcome(perms: ActorPermissions): boolean {
  if (!perms.inGuild) return false;
  return perms.isAdministrator || perms.hasManageGuild;
}

export function checkDiscordInteractionPermission(
  interaction: Interaction
): { allowed: boolean; reason: "dm" | "missing_perms" | null } {
  if (!interaction.inGuild() || !interaction.guildId) {
    return { allowed: false, reason: "dm" };
  }

  const memberPerms = interaction.memberPermissions;
  if (!memberPerms) {
    return { allowed: false, reason: "missing_perms" };
  }

  const hasAdmin = memberPerms.has(PermissionFlagsBits.Administrator);
  const hasManageGuild = memberPerms.has(PermissionFlagsBits.ManageGuild);

  if (!hasAdmin && !hasManageGuild) {
    return { allowed: false, reason: "missing_perms" };
  }

  return { allowed: true, reason: null };
}

export function needsEmbedPermission(config: WelcomeConfigData): boolean {
  return config.messageMode === "embed" || config.messageMode === "both";
}

export function needsAttachPermission(config: WelcomeConfigData): boolean {
  if (config.messageMode === "plain" || config.messageMode === "both") {
    if (
      config.plainImageMode === "uploaded" &&
      Boolean(config.plainImageAssetId)
    ) {
      return true;
    }
  }
  if (config.messageMode === "embed" || config.messageMode === "both") {
    if (
      config.embedThumbnailMode === "uploaded" &&
      Boolean(config.embedThumbnailAssetId)
    ) {
      return true;
    }
    if (
      config.embedImageMode === "uploaded" &&
      Boolean(config.embedImageAssetId)
    ) {
      return true;
    }
  }
  return false;
}

export function evaluateSnapshotChannelPermissions(
  channel: GuildChannelSnapshot | undefined,
  channelId: string,
  config: WelcomeConfigData
): ChannelPermissionReport {
  if (!channel || channel.deleted) {
    return {
      channelId,
      channelName: channel?.name ? `#${channel.name}` : `Channel ${channelId}`,
      ok: false,
      deleted: true,
      invalidType: false,
      missing: ["Channel was deleted or cannot be found"],
    };
  }

  if (channel.type !== "text" && channel.type !== "announcement") {
    return {
      channelId,
      channelName: `#${channel.name}`,
      ok: false,
      deleted: false,
      invalidType: true,
      missing: ["Must be a text or announcement channel"],
    };
  }

  const missing: string[] = [];
  if (!channel.botPermissions.viewChannel) missing.push("View Channel");
  if (!channel.botPermissions.sendMessages) missing.push("Send Messages");
  if (needsEmbedPermission(config) && !channel.botPermissions.embedLinks) {
    missing.push("Embed Links");
  }
  if (needsAttachPermission(config) && !channel.botPermissions.attachFiles) {
    missing.push("Attach Files");
  }

  return {
    channelId,
    channelName: `#${channel.name}`,
    ok: missing.length === 0,
    deleted: false,
    invalidType: false,
    missing,
  };
}

export function evaluateDiscordChannelPermissions(
  channel: GuildBasedChannel | null | undefined,
  channelId: string,
  botMemberId: string,
  config: WelcomeConfigData
): ChannelPermissionReport {
  if (!channel) {
    return {
      channelId,
      channelName: `Channel ${channelId}`,
      ok: false,
      deleted: true,
      invalidType: false,
      missing: ["Channel was deleted or I cannot see it"],
    };
  }

  if (!channel.isTextBased() || channel.isDMBased() || channel.isThread()) {
    return {
      channelId,
      channelName: `#${channel.name}`,
      ok: false,
      deleted: false,
      invalidType: true,
      missing: ["Must be a server text or announcement channel"],
    };
  }

  const botPerms = channel.permissionsFor(botMemberId);
  if (!botPerms) {
    return {
      channelId,
      channelName: `#${channel.name}`,
      ok: false,
      deleted: false,
      invalidType: false,
      missing: ["View Channel", "Send Messages"],
    };
  }

  const missing: string[] = [];
  if (!botPerms.has(PermissionFlagsBits.ViewChannel)) {
    missing.push("View Channel");
  }
  if (!botPerms.has(PermissionFlagsBits.SendMessages)) {
    missing.push("Send Messages");
  }
  if (
    needsEmbedPermission(config) &&
    !botPerms.has(PermissionFlagsBits.EmbedLinks)
  ) {
    missing.push("Embed Links");
  }
  if (
    needsAttachPermission(config) &&
    !botPerms.has(PermissionFlagsBits.AttachFiles)
  ) {
    missing.push("Attach Files");
  }

  return {
    channelId,
    channelName: `#${channel.name}`,
    ok: missing.length === 0,
    deleted: false,
    invalidType: false,
    missing,
  };
}
