import type { EmbedFieldConfig, WelcomeConfigData } from "@/db/schema";
import {
  DEFAULT_EMBED_TITLE,
  DEFAULT_WELCOME_MESSAGE,
  DISCORD_LIMITS,
  MAX_EMBED_FIELDS,
  MAX_UPLOAD_SIZE_BYTES,
  MAX_VARIATIONS,
} from "./constants";

export interface SetupChecklist {
  complete: boolean;
  missing: string[];
  items: {
    channels: boolean;
    messageMode: boolean;
    messageContent: boolean;
  };
}

export function createDefaultWelcomeConfig(guildId: string): WelcomeConfigData {
  return {
    guildId,
    enabled: false,
    setupCompleted: false,
    welcomeChannels: [],
    messageMode: "embed",
    messageSource: "default",
    welcomeText: DEFAULT_WELCOME_MESSAGE,
    messageVariations: [],
    useVariations: false,
    embedTitle: DEFAULT_EMBED_TITLE,
    embedDescription: DEFAULT_WELCOME_MESSAGE,
    embedColor: "#5865F2",
    embedAuthorName: "",
    embedAuthorIconMode: "none",
    embedAuthorIconUrl: "",
    embedFooterText: "",
    embedFooterIconMode: "none",
    embedFooterIconUrl: "",
    embedThumbnailMode: "none",
    embedThumbnailUrl: "",
    embedThumbnailAssetId: null,
    embedImageMode: "none",
    embedImageUrl: "",
    embedImageAssetId: null,
    plainImageMode: "none",
    plainImageUrl: "",
    plainImageAssetId: null,
    embedTimestamp: false,
    embedFields: [],
    mentionMember: false,
    showMemberCount: false,
    showMemberAvatar: false,
    showServerIcon: false,
    includeBots: false,
    dmEnabled: false,
    dmMessage: "",
  };
}

export function getSetupChecklist(config: WelcomeConfigData): SetupChecklist {
  const hasChannels = config.welcomeChannels.length > 0;
  const hasMessageMode =
    config.messageMode === "plain" ||
    config.messageMode === "embed" ||
    config.messageMode === "both";

  let hasMessageContent = false;
  if (config.messageSource === "default") {
    hasMessageContent = true;
  } else {
    const hasMainText = config.welcomeText.trim().length > 0;
    const hasEmbedText =
      config.embedTitle.trim().length > 0 ||
      config.embedDescription.trim().length > 0;
    const hasVariation =
      config.useVariations &&
      config.messageVariations.some((v) => v.trim().length > 0);

    if (config.messageMode === "plain") {
      hasMessageContent = hasMainText || hasVariation;
    } else if (config.messageMode === "embed") {
      hasMessageContent = hasMainText || hasEmbedText || hasVariation;
    } else {
      hasMessageContent = hasMainText || hasEmbedText || hasVariation;
    }
  }

  const missing: string[] = [];
  if (!hasChannels) {
    missing.push("Choose at least one welcome text channel");
  }
  if (!hasMessageMode) {
    missing.push("Select a message type (Plain text, Discord embed, or Both)");
  }
  if (!hasMessageContent) {
    missing.push("Choose the default welcome text or write a custom message");
  }

  return {
    complete: missing.length === 0,
    missing,
    items: {
      channels: hasChannels,
      messageMode: hasMessageMode,
      messageContent: hasMessageContent,
    },
  };
}

export function normalizeHexColor(raw: string): string | null {
  const cleaned = raw.trim().replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return null;
  }
  return `#${cleaned.toUpperCase()}`;
}

export function hexColorToInt(hex: string): number {
  const normalized = normalizeHexColor(hex) ?? "#5865F2";
  return parseInt(normalized.slice(1), 16);
}

export function validateImageUrl(rawUrl: string): {
  valid: boolean;
  url?: string;
  error?: string;
} {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, error: "Please enter an image URL." };
  }
  if (trimmed.length > 2048) {
    return { valid: false, error: "That image URL is too long (max 2048 characters)." };
  }
  if (trimmed.startsWith("/api/uploads/")) {
    return { valid: true, url: trimmed };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return {
        valid: false,
        error: "Image URL must start with https:// or http://.",
      };
    }
    return { valid: true, url: parsed.toString() };
  } catch {
    return { valid: false, error: "That doesn't look like a valid URL." };
  }
}

export function detectImageFromBuffer(buffer: Buffer): {
  mimeType: "image/png" | "image/jpeg" | "image/gif" | "image/webp";
  ext: string;
} | null {
  if (buffer.length < 12) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return { mimeType: "image/png", ext: "png" };
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mimeType: "image/jpeg", ext: "jpg" };
  }

  // GIF: GIF87a or GIF89a
  const header6 = buffer.subarray(0, 6).toString("ascii");
  if (header6 === "GIF87a" || header6 === "GIF89a") {
    return { mimeType: "image/gif", ext: "gif" };
  }

  // WebP: RIFF....WEBP
  const riff = buffer.subarray(0, 4).toString("ascii");
  const webp = buffer.subarray(8, 12).toString("ascii");
  if (riff === "RIFF" && webp === "WEBP") {
    return { mimeType: "image/webp", ext: "webp" };
  }

  return null;
}

export function validateUploadedImage(
  buffer: Buffer,
  filename: string
): {
  valid: boolean;
  mimeType?: "image/png" | "image/jpeg" | "image/gif" | "image/webp";
  safeFilename?: string;
  error?: string;
} {
  if (buffer.length === 0) {
    return { valid: false, error: "The uploaded file is empty." };
  }
  if (buffer.length > MAX_UPLOAD_SIZE_BYTES) {
    return {
      valid: false,
      error: "That image is too large. Please upload a file under 8 MB.",
    };
  }

  const detected = detectImageFromBuffer(buffer);
  if (!detected) {
    return {
      valid: false,
      error:
        "Unsupported file format. Please upload a PNG, JPG, JPEG, GIF, or WebP image.",
    };
  }

  const baseName = filename
    .replace(/\.[^.]+$/, "")
    .replace(/[^a-zA-Z0-9_-]/g, "_")
    .slice(0, 40) || "welcome_image";

  return {
    valid: true,
    mimeType: detected.mimeType,
    safeFilename: `${baseName}.${detected.ext}`,
  };
}

export function clampText(text: string, maxLen: number): string {
  if (!text) return "";
  if (text.length <= maxLen) return text;
  if (maxLen <= 3) return text.slice(0, maxLen);
  return `${text.slice(0, maxLen - 3)}...`;
}

export interface ClampedEmbedData {
  title?: string;
  description?: string;
  color: number;
  authorName?: string;
  authorIconUrl?: string;
  footerText?: string;
  footerIconUrl?: string;
  thumbnailUrl?: string;
  imageUrl?: string;
  timestamp?: boolean;
  fields: EmbedFieldConfig[];
}

export function clampEmbedToDiscordLimits(
  input: ClampedEmbedData
): ClampedEmbedData {
  let title = input.title ? clampText(input.title, DISCORD_LIMITS.embedTitle) : undefined;
  let description = input.description
    ? clampText(input.description, DISCORD_LIMITS.embedDescription)
    : undefined;
  let authorName = input.authorName
    ? clampText(input.authorName, DISCORD_LIMITS.embedAuthorName)
    : undefined;
  let footerText = input.footerText
    ? clampText(input.footerText, DISCORD_LIMITS.embedFooterText)
    : undefined;

  const fields: EmbedFieldConfig[] = input.fields
    .slice(0, MAX_EMBED_FIELDS)
    .filter((f) => f.name.trim().length > 0 && f.value.trim().length > 0)
    .map((f) => ({
      name: clampText(f.name.trim(), DISCORD_LIMITS.embedFieldName),
      value: clampText(f.value.trim(), DISCORD_LIMITS.embedFieldValue),
      inline: Boolean(f.inline),
    }));

  // Ensure combined embed text stays within Discord's 6000 character total limit
  const totalLength = () =>
    (title?.length ?? 0) +
    (description?.length ?? 0) +
    (authorName?.length ?? 0) +
    (footerText?.length ?? 0) +
    fields.reduce((acc, f) => acc + f.name.length + f.value.length, 0);

  while (totalLength() > DISCORD_LIMITS.embedTotalChars && fields.length > 0) {
    fields.pop();
  }

  if (totalLength() > DISCORD_LIMITS.embedTotalChars && description) {
    const excess = totalLength() - DISCORD_LIMITS.embedTotalChars;
    const targetLen = Math.max(10, description.length - excess);
    description = clampText(description, targetLen);
  }

  if (totalLength() > DISCORD_LIMITS.embedTotalChars && footerText) {
    const excess = totalLength() - DISCORD_LIMITS.embedTotalChars;
    const targetLen = Math.max(0, footerText.length - excess);
    footerText = targetLen > 0 ? clampText(footerText, targetLen) : undefined;
  }

  if (totalLength() > DISCORD_LIMITS.embedTotalChars && title) {
    const excess = totalLength() - DISCORD_LIMITS.embedTotalChars;
    const targetLen = Math.max(10, title.length - excess);
    title = clampText(title, targetLen);
  }

  if (totalLength() > DISCORD_LIMITS.embedTotalChars && authorName) {
    authorName = undefined;
  }

  return {
    ...input,
    title,
    description,
    authorName,
    footerText,
    fields,
  };
}

export function sanitizeVariations(variations: string[]): string[] {
  return variations
    .map((v) => v.trim())
    .filter((v) => v.length > 0)
    .slice(0, MAX_VARIATIONS);
}
