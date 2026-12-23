import { AttachmentBuilder, EmbedBuilder } from "discord.js";
import type {
  EmbedFieldConfig,
  IconMode,
  ImageMode,
  WelcomeConfigData,
} from "@/db/schema";
import { DEFAULT_WELCOME_MESSAGE, DISCORD_LIMITS } from "./constants";
import { getWelcomeAsset } from "./store";
import {
  clampEmbedToDiscordLimits,
  clampText,
  hexColorToInt,
  validateImageUrl,
} from "./validation";
import {
  resolveWelcomeVariables,
  type WelcomeMemberContext,
} from "./variables";

export interface RenderedWebEmbed {
  title?: string;
  description?: string;
  color: string;
  authorName?: string;
  authorIconUrl?: string;
  footerText?: string;
  footerIconUrl?: string;
  thumbnailUrl?: string;
  imageUrl?: string;
  timestampIso?: string;
  fields: EmbedFieldConfig[];
}

export interface RenderedWelcomeResult {
  content?: string;
  embeds: EmbedBuilder[];
  files: AttachmentBuilder[];
  allowedMentions: {
    parse: [];
    users: string[];
  };
  warnings: string[];
  webPreview: {
    content?: string;
    embed?: RenderedWebEmbed;
    plainAttachmentUrl?: string;
    mentionsMember: boolean;
  };
}

function pickTemplateText(config: WelcomeConfigData, fixedIndex?: number): string {
  if (config.useVariations && config.messageVariations.length > 0) {
    const validVariations = config.messageVariations.filter(
      (v) => v.trim().length > 0
    );
    if (validVariations.length > 0) {
      const idx =
        fixedIndex !== undefined
          ? Math.abs(fixedIndex) % validVariations.length
          : Math.floor(Math.random() * validVariations.length);
      return validVariations[idx];
    }
  }

  if (config.messageSource === "default") {
    return DEFAULT_WELCOME_MESSAGE;
  }

  return config.welcomeText.trim().length > 0
    ? config.welcomeText
    : DEFAULT_WELCOME_MESSAGE;
}

async function resolveImageSlot(params: {
  mode: ImageMode;
  customUrl: string;
  assetId: string | null;
  context: WelcomeMemberContext;
  slotName: string;
  files: AttachmentBuilder[];
  warnings: string[];
  forWebPreview?: boolean;
}): Promise<{ discordUrl?: string; webUrl?: string }> {
  const {
    mode,
    customUrl,
    assetId,
    context,
    slotName,
    files,
    warnings,
    forWebPreview,
  } = params;

  if (mode === "none") return {};

  if (mode === "member_avatar") {
    return context.avatarUrl
      ? { discordUrl: context.avatarUrl, webUrl: context.avatarUrl }
      : {};
  }

  if (mode === "server_icon") {
    if (!context.serverIconUrl) {
      return {};
    }
    return { discordUrl: context.serverIconUrl, webUrl: context.serverIconUrl };
  }

  if (mode === "custom_url") {
    const validated = validateImageUrl(customUrl);
    if (!validated.valid || !validated.url) {
      warnings.push(`Skipped ${slotName}: invalid image URL.`);
      return {};
    }
    // If someone pasted a local /api/uploads/<id> URL, load the asset directly for Discord
    if (validated.url.startsWith("/api/uploads/")) {
      const extractedId = validated.url.replace("/api/uploads/", "").trim();
      return resolveUploadedAsset(
        extractedId,
        slotName,
        files,
        warnings,
        forWebPreview
      );
    }
    return { discordUrl: validated.url, webUrl: validated.url };
  }

  if (mode === "uploaded" && assetId) {
    return resolveUploadedAsset(
      assetId,
      slotName,
      files,
      warnings,
      forWebPreview
    );
  }

  return {};
}

async function resolveUploadedAsset(
  assetId: string,
  slotName: string,
  files: AttachmentBuilder[],
  warnings: string[],
  forWebPreview?: boolean
): Promise<{ discordUrl?: string; webUrl?: string }> {
  try {
    const asset = await getWelcomeAsset(assetId);
    if (!asset) {
      warnings.push(`Skipped ${slotName}: uploaded image could not be found.`);
      return {};
    }

    const webUrl = `/api/uploads/${asset.id}`;
    if (forWebPreview) {
      return { discordUrl: webUrl, webUrl };
    }

    const uniqueName = `${slotName}_${asset.filename}`;
    files.push(new AttachmentBuilder(asset.buffer, { name: uniqueName }));
    return { discordUrl: `attachment://${uniqueName}`, webUrl };
  } catch {
    warnings.push(`Skipped ${slotName}: failed to load uploaded image.`);
    return {};
  }
}

function resolveIconSlot(
  mode: IconMode,
  customUrl: string,
  context: WelcomeMemberContext,
  slotName: string,
  warnings: string[]
): string | undefined {
  if (mode === "none") return undefined;
  if (mode === "member_avatar") return context.avatarUrl || undefined;
  if (mode === "server_icon") return context.serverIconUrl || undefined;
  if (mode === "custom_url") {
    const validated = validateImageUrl(customUrl);
    if (!validated.valid || !validated.url) {
      warnings.push(`Skipped ${slotName}: invalid icon URL.`);
      return undefined;
    }
    if (validated.url.startsWith("/api/uploads/")) {
      // Relative URLs cannot be passed to Discord embed icon_url directly
      return undefined;
    }
    return validated.url;
  }
  return undefined;
}

export async function renderWelcomeMessage(
  config: WelcomeConfigData,
  context: WelcomeMemberContext,
  options?: {
    isPreview?: boolean;
    forWebPreview?: boolean;
    variationIndex?: number;
  }
): Promise<RenderedWelcomeResult> {
  const warnings: string[] = [];
  const files: AttachmentBuilder[] = [];
  const varOptions = { forWebPreview: options?.forWebPreview };

  const rawTemplate = pickTemplateText(config, options?.variationIndex);
  const resolvedMainText = resolveWelcomeVariables(rawTemplate, context, varOptions);

  let content: string | undefined;
  const embeds: EmbedBuilder[] = [];
  let webEmbed: RenderedWebEmbed | undefined;
  let plainAttachmentUrl: string | undefined;

  const includePlain =
    config.messageMode === "plain" || config.messageMode === "both";
  const includeEmbed =
    config.messageMode === "embed" || config.messageMode === "both";

  if (includePlain) {
    let plainText = resolvedMainText || `Welcome to ${context.serverName}, <@${context.userId}>!`;
    if (
      config.showMemberCount &&
      !rawTemplate.toLowerCase().includes("{member_count}")
    ) {
      plainText = `${plainText}\nMember #${context.memberCount}`;
    }

    content = clampText(plainText, DISCORD_LIMITS.content);

    const plainImage = await resolveImageSlot({
      mode: config.plainImageMode,
      customUrl: config.plainImageUrl,
      assetId: config.plainImageAssetId,
      context,
      slotName: "plain_image",
      files,
      warnings,
      forWebPreview: options?.forWebPreview,
    });

    if (plainImage.webUrl) {
      plainAttachmentUrl = plainImage.webUrl;
    }
    // For non-uploaded external image URL in plain mode, attach URL cleanly if Discord needs to unfurl or fetch
    if (
      config.plainImageMode !== "none" &&
      config.plainImageMode !== "uploaded" &&
      plainImage.discordUrl &&
      !includeEmbed
    ) {
      if (!options?.forWebPreview) {
        files.push(new AttachmentBuilder(plainImage.discordUrl));
      }
    }
  }

  if (includeEmbed) {
    const rawTitle = config.embedTitle
      ? resolveWelcomeVariables(config.embedTitle, context, varOptions)
      : undefined;

    const rawDescSource =
      config.messageMode === "both" && config.embedDescription.trim().length > 0
        ? config.embedDescription
        : config.embedDescription.trim().length > 0 &&
            config.messageSource === "custom"
          ? config.embedDescription
          : rawTemplate;

    const rawDescription = resolveWelcomeVariables(
      rawDescSource,
      context,
      varOptions
    );

    let authorName = config.embedAuthorName
      ? resolveWelcomeVariables(config.embedAuthorName, context, varOptions)
      : undefined;

    let authorIconUrl = resolveIconSlot(
      config.embedAuthorIconMode,
      config.embedAuthorIconUrl,
      context,
      "author icon",
      warnings
    );

    if (config.showServerIcon && !authorIconUrl && context.serverIconUrl) {
      authorIconUrl = context.serverIconUrl;
      if (!authorName) {
        authorName = context.serverName;
      }
    }

    const footerText = config.embedFooterText
      ? resolveWelcomeVariables(config.embedFooterText, context, varOptions)
      : undefined;

    const footerIconUrl = resolveIconSlot(
      config.embedFooterIconMode,
      config.embedFooterIconUrl,
      context,
      "footer icon",
      warnings
    );

    const effectiveThumbMode: ImageMode =
      config.embedThumbnailMode === "none" && config.showMemberAvatar
        ? "member_avatar"
        : config.embedThumbnailMode;

    const thumbnail = await resolveImageSlot({
      mode: effectiveThumbMode,
      customUrl: config.embedThumbnailUrl,
      assetId: config.embedThumbnailAssetId,
      context,
      slotName: "thumbnail",
      files,
      warnings,
      forWebPreview: options?.forWebPreview,
    });

    const mainImage = await resolveImageSlot({
      mode: config.embedImageMode,
      customUrl: config.embedImageUrl,
      assetId: config.embedImageAssetId,
      context,
      slotName: "banner",
      files,
      warnings,
      forWebPreview: options?.forWebPreview,
    });

    const resolvedFields: EmbedFieldConfig[] = config.embedFields.map((f) => ({
      name: resolveWelcomeVariables(f.name, context, varOptions) || "Info",
      value: resolveWelcomeVariables(f.value, context, varOptions) || "-",
      inline: Boolean(f.inline),
    }));

    if (
      config.showMemberCount &&
      !rawDescSource.toLowerCase().includes("{member_count}") &&
      !resolvedFields.some((f) => f.name.toLowerCase().includes("member"))
    ) {
      resolvedFields.push({
        name: "Member Count",
        value: `#${context.memberCount}`,
        inline: true,
      });
    }

    const clamped = clampEmbedToDiscordLimits({
      title: rawTitle,
      description: rawDescription || `Welcome to ${context.serverName}!`,
      color: hexColorToInt(config.embedColor),
      authorName,
      authorIconUrl,
      footerText,
      footerIconUrl,
      thumbnailUrl: thumbnail.discordUrl,
      imageUrl: mainImage.discordUrl,
      timestamp: config.embedTimestamp,
      fields: resolvedFields,
    });

    const builder = new EmbedBuilder().setColor(clamped.color);
    if (clamped.title) builder.setTitle(clamped.title);
    if (clamped.description) builder.setDescription(clamped.description);
    if (clamped.authorName) {
      builder.setAuthor({
        name: clamped.authorName,
        iconURL: clamped.authorIconUrl,
      });
    }
    if (clamped.footerText) {
      builder.setFooter({
        text: clamped.footerText,
        iconURL: clamped.footerIconUrl,
      });
    }
    if (clamped.thumbnailUrl) builder.setThumbnail(clamped.thumbnailUrl);
    if (clamped.imageUrl) builder.setImage(clamped.imageUrl);
    if (clamped.timestamp) builder.setTimestamp(context.joinedAt);
    if (clamped.fields.length > 0) builder.addFields(clamped.fields);

    embeds.push(builder);

    webEmbed = {
      title: clamped.title,
      description: clamped.description,
      color: config.embedColor || "#5865F2",
      authorName: clamped.authorName,
      authorIconUrl: clamped.authorIconUrl,
      footerText: clamped.footerText,
      footerIconUrl: clamped.footerIconUrl,
      thumbnailUrl: thumbnail.webUrl,
      imageUrl: mainImage.webUrl,
      timestampIso: config.embedTimestamp
        ? context.joinedAt.toISOString()
        : undefined,
      fields: clamped.fields,
    };
  }

  // Only allow user ping when mentionMember is explicitly enabled and this is NOT a preview
  const shouldMention = config.mentionMember && !options?.isPreview;
  if (config.mentionMember) {
    const mentionTag = `<@${context.userId}>`;
    if (!content) {
      content = mentionTag;
    } else if (!content.includes(mentionTag)) {
      content = clampText(`${mentionTag} ${content}`, DISCORD_LIMITS.content);
    }
  }

  return {
    content,
    embeds,
    files,
    allowedMentions: {
      parse: [],
      users: shouldMention ? [context.userId] : [],
    },
    warnings,
    webPreview: {
      content,
      embed: webEmbed,
      plainAttachmentUrl,
      mentionsMember: config.mentionMember,
    },
  };
}

export async function renderWelcomeDm(
  config: WelcomeConfigData,
  context: WelcomeMemberContext,
  options?: { forWebPreview?: boolean }
): Promise<{
  content?: string;
  embeds: EmbedBuilder[];
  allowedMentions: { parse: []; users: string[] };
}> {
  if (config.dmMessage.trim().length > 0) {
    const text = resolveWelcomeVariables(config.dmMessage, context, {
      forWebPreview: options?.forWebPreview,
    });
    return {
      content: clampText(
        text || `Welcome to ${context.serverName}!`,
        DISCORD_LIMITS.content
      ),
      embeds: [],
      allowedMentions: { parse: [], users: [] },
    };
  }

  const rendered = await renderWelcomeMessage(config, context, {
    isPreview: true,
    forWebPreview: options?.forWebPreview,
  });

  return {
    content: rendered.content,
    embeds: rendered.embeds,
    allowedMentions: { parse: [], users: [] },
  };
}
