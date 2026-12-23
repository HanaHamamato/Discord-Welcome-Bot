import crypto from "node:crypto";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import {
  guildProfiles,
  welcomeAssets,
  welcomeConfigs,
  welcomeDrafts,
  welcomeJoinEvents,
  type GuildChannelSnapshot,
  type WelcomeConfigData,
} from "@/db/schema";
import {
  createDefaultWelcomeConfig,
  getSetupChecklist,
  normalizeHexColor,
  sanitizeVariations,
} from "./validation";

function rowToConfig(row: typeof welcomeConfigs.$inferSelect): WelcomeConfigData {
  return {
    guildId: row.guildId,
    enabled: row.enabled,
    setupCompleted: row.setupCompleted,
    welcomeChannels: row.welcomeChannels ?? [],
    messageMode: row.messageMode,
    messageSource: row.messageSource,
    welcomeText: row.welcomeText,
    messageVariations: row.messageVariations ?? [],
    useVariations: row.useVariations,
    embedTitle: row.embedTitle,
    embedDescription: row.embedDescription,
    embedColor: row.embedColor,
    embedAuthorName: row.embedAuthorName,
    embedAuthorIconMode: row.embedAuthorIconMode,
    embedAuthorIconUrl: row.embedAuthorIconUrl,
    embedFooterText: row.embedFooterText,
    embedFooterIconMode: row.embedFooterIconMode,
    embedFooterIconUrl: row.embedFooterIconUrl,
    embedThumbnailMode: row.embedThumbnailMode,
    embedThumbnailUrl: row.embedThumbnailUrl,
    embedThumbnailAssetId: row.embedThumbnailAssetId ?? null,
    embedImageMode: row.embedImageMode,
    embedImageUrl: row.embedImageUrl,
    embedImageAssetId: row.embedImageAssetId ?? null,
    plainImageMode: row.plainImageMode,
    plainImageUrl: row.plainImageUrl,
    plainImageAssetId: row.plainImageAssetId ?? null,
    embedTimestamp: row.embedTimestamp,
    embedFields: row.embedFields ?? [],
    mentionMember: row.mentionMember,
    showMemberCount: row.showMemberCount,
    showMemberAvatar: row.showMemberAvatar,
    showServerIcon: row.showServerIcon,
    includeBots: row.includeBots,
    dmEnabled: row.dmEnabled,
    dmMessage: row.dmMessage,
  };
}

function sanitizeConfigForSave(config: WelcomeConfigData): WelcomeConfigData {
  return {
    ...config,
    welcomeChannels: Array.from(new Set(config.welcomeChannels.filter(Boolean))),
    embedColor: normalizeHexColor(config.embedColor) ?? "#5865F2",
    messageVariations: sanitizeVariations(config.messageVariations),
    embedFields: config.embedFields
      .slice(0, 5)
      .filter((f) => f.name.trim().length > 0 && f.value.trim().length > 0)
      .map((f) => ({
        name: f.name.trim().slice(0, 256),
        value: f.value.trim().slice(0, 1024),
        inline: Boolean(f.inline),
      })),
  };
}

export async function getWelcomeConfig(
  guildId: string
): Promise<WelcomeConfigData | null> {
  const rows = await db
    .select()
    .from(welcomeConfigs)
    .where(eq(welcomeConfigs.guildId, guildId))
    .limit(1);

  if (rows.length === 0) return null;
  return rowToConfig(rows[0]);
}

export async function getOrDefaultWelcomeConfig(
  guildId: string
): Promise<WelcomeConfigData> {
  const existing = await getWelcomeConfig(guildId);
  return existing ?? createDefaultWelcomeConfig(guildId);
}

export async function saveWelcomeConfigAtomic(
  guildId: string,
  input: WelcomeConfigData
): Promise<WelcomeConfigData> {
  const clean = sanitizeConfigForSave({ ...input, guildId });
  const checklist = getSetupChecklist(clean);

  // Never allow enabling when required settings are missing
  const safeEnabled = checklist.complete ? clean.enabled : false;
  const safeSetupCompleted = checklist.complete ? true : clean.setupCompleted;

  const finalConfig: WelcomeConfigData = {
    ...clean,
    enabled: safeEnabled,
    setupCompleted: safeSetupCompleted,
  };

  await db.transaction(async (tx) => {
    const now = new Date();
    await tx
      .insert(welcomeConfigs)
      .values({
        guildId: finalConfig.guildId,
        enabled: finalConfig.enabled,
        setupCompleted: finalConfig.setupCompleted,
        welcomeChannels: finalConfig.welcomeChannels,
        messageMode: finalConfig.messageMode,
        messageSource: finalConfig.messageSource,
        welcomeText: finalConfig.welcomeText,
        messageVariations: finalConfig.messageVariations,
        useVariations: finalConfig.useVariations,
        embedTitle: finalConfig.embedTitle,
        embedDescription: finalConfig.embedDescription,
        embedColor: finalConfig.embedColor,
        embedAuthorName: finalConfig.embedAuthorName,
        embedAuthorIconMode: finalConfig.embedAuthorIconMode,
        embedAuthorIconUrl: finalConfig.embedAuthorIconUrl,
        embedFooterText: finalConfig.embedFooterText,
        embedFooterIconMode: finalConfig.embedFooterIconMode,
        embedFooterIconUrl: finalConfig.embedFooterIconUrl,
        embedThumbnailMode: finalConfig.embedThumbnailMode,
        embedThumbnailUrl: finalConfig.embedThumbnailUrl,
        embedThumbnailAssetId: finalConfig.embedThumbnailAssetId,
        embedImageMode: finalConfig.embedImageMode,
        embedImageUrl: finalConfig.embedImageUrl,
        embedImageAssetId: finalConfig.embedImageAssetId,
        plainImageMode: finalConfig.plainImageMode,
        plainImageUrl: finalConfig.plainImageUrl,
        plainImageAssetId: finalConfig.plainImageAssetId,
        embedTimestamp: finalConfig.embedTimestamp,
        embedFields: finalConfig.embedFields,
        mentionMember: finalConfig.mentionMember,
        showMemberCount: finalConfig.showMemberCount,
        showMemberAvatar: finalConfig.showMemberAvatar,
        showServerIcon: finalConfig.showServerIcon,
        includeBots: finalConfig.includeBots,
        dmEnabled: finalConfig.dmEnabled,
        dmMessage: finalConfig.dmMessage,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: welcomeConfigs.guildId,
        set: {
          enabled: finalConfig.enabled,
          setupCompleted: finalConfig.setupCompleted,
          welcomeChannels: finalConfig.welcomeChannels,
          messageMode: finalConfig.messageMode,
          messageSource: finalConfig.messageSource,
          welcomeText: finalConfig.welcomeText,
          messageVariations: finalConfig.messageVariations,
          useVariations: finalConfig.useVariations,
          embedTitle: finalConfig.embedTitle,
          embedDescription: finalConfig.embedDescription,
          embedColor: finalConfig.embedColor,
          embedAuthorName: finalConfig.embedAuthorName,
          embedAuthorIconMode: finalConfig.embedAuthorIconMode,
          embedAuthorIconUrl: finalConfig.embedAuthorIconUrl,
          embedFooterText: finalConfig.embedFooterText,
          embedFooterIconMode: finalConfig.embedFooterIconMode,
          embedFooterIconUrl: finalConfig.embedFooterIconUrl,
          embedThumbnailMode: finalConfig.embedThumbnailMode,
          embedThumbnailUrl: finalConfig.embedThumbnailUrl,
          embedThumbnailAssetId: finalConfig.embedThumbnailAssetId,
          embedImageMode: finalConfig.embedImageMode,
          embedImageUrl: finalConfig.embedImageUrl,
          embedImageAssetId: finalConfig.embedImageAssetId,
          plainImageMode: finalConfig.plainImageMode,
          plainImageUrl: finalConfig.plainImageUrl,
          plainImageAssetId: finalConfig.plainImageAssetId,
          embedTimestamp: finalConfig.embedTimestamp,
          embedFields: finalConfig.embedFields,
          mentionMember: finalConfig.mentionMember,
          showMemberCount: finalConfig.showMemberCount,
          showMemberAvatar: finalConfig.showMemberAvatar,
          showServerIcon: finalConfig.showServerIcon,
          includeBots: finalConfig.includeBots,
          dmEnabled: finalConfig.dmEnabled,
          dmMessage: finalConfig.dmMessage,
          updatedAt: now,
        },
      });
  });

  return finalConfig;
}

export async function setWelcomeEnabledAtomic(
  guildId: string,
  enabled: boolean
): Promise<{ ok: boolean; config: WelcomeConfigData; error?: string }> {
  const existing = await getWelcomeConfig(guildId);
  if (!existing) {
    return {
      ok: false,
      config: createDefaultWelcomeConfig(guildId),
      error: "Please finish setting up your welcome channels and message first.",
    };
  }

  if (enabled) {
    const checklist = getSetupChecklist(existing);
    if (!checklist.complete) {
      return {
        ok: false,
        config: existing,
        error: `Please complete the required settings first: ${checklist.missing.join(", ")}.`,
      };
    }
  }

  const updated = await saveWelcomeConfigAtomic(guildId, {
    ...existing,
    enabled,
    setupCompleted: existing.setupCompleted || enabled,
  });

  return { ok: true, config: updated };
}

function draftKey(guildId: string, userId: string): string {
  return `${guildId}:${userId}`;
}

export async function getOrCreateDraft(
  guildId: string,
  userId: string,
  forceReloadFromSaved = false
): Promise<{
  draft: WelcomeConfigData;
  isFirstTime: boolean;
  savedConfig: WelcomeConfigData | null;
}> {
  const savedConfig = await getWelcomeConfig(guildId);
  const isFirstTime = !savedConfig || !savedConfig.setupCompleted;
  const key = draftKey(guildId, userId);

  if (!forceReloadFromSaved) {
    const existingRows = await db
      .select()
      .from(welcomeDrafts)
      .where(eq(welcomeDrafts.id, key))
      .limit(1);

    if (existingRows.length > 0) {
      return {
        draft: existingRows[0].draftData,
        isFirstTime,
        savedConfig,
      };
    }
  }

  const initialDraft = savedConfig
    ? { ...savedConfig }
    : createDefaultWelcomeConfig(guildId);

  await db
    .insert(welcomeDrafts)
    .values({
      id: key,
      guildId,
      userId,
      draftData: initialDraft,
      isFirstTime,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: welcomeDrafts.id,
      set: {
        draftData: initialDraft,
        isFirstTime,
        updatedAt: new Date(),
      },
    });

  return {
    draft: initialDraft,
    isFirstTime,
    savedConfig,
  };
}

export async function updateDraft(
  guildId: string,
  userId: string,
  updater: (current: WelcomeConfigData) => WelcomeConfigData
): Promise<{
  draft: WelcomeConfigData;
  isFirstTime: boolean;
  savedConfig: WelcomeConfigData | null;
}> {
  const current = await getOrCreateDraft(guildId, userId, false);
  const nextDraft = sanitizeConfigForSave({
    ...updater(current.draft),
    guildId,
  });

  await db
    .insert(welcomeDrafts)
    .values({
      id: draftKey(guildId, userId),
      guildId,
      userId,
      draftData: nextDraft,
      isFirstTime: current.isFirstTime,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: welcomeDrafts.id,
      set: {
        draftData: nextDraft,
        updatedAt: new Date(),
      },
    });

  return {
    draft: nextDraft,
    isFirstTime: current.isFirstTime,
    savedConfig: current.savedConfig,
  };
}

export async function discardDraft(guildId: string, userId: string): Promise<void> {
  await db
    .delete(welcomeDrafts)
    .where(eq(welcomeDrafts.id, draftKey(guildId, userId)));
}

export async function commitDraft(
  guildId: string,
  userId: string,
  options?: { enableOnSave?: boolean }
): Promise<{
  ok: boolean;
  config?: WelcomeConfigData;
  error?: string;
}> {
  const { draft, savedConfig } = await getOrCreateDraft(guildId, userId, false);
  const checklist = getSetupChecklist(draft);

  if (!checklist.complete) {
    return {
      ok: false,
      error: `Missing required settings: ${checklist.missing.join("; ")}`,
    };
  }

  // Preserve current live enabled status unless enableOnSave is explicitly set
  const targetEnabled =
    options?.enableOnSave !== undefined
      ? options.enableOnSave
      : savedConfig?.enabled ?? draft.enabled;

  const saved = await saveWelcomeConfigAtomic(guildId, {
    ...draft,
    enabled: targetEnabled,
    setupCompleted: true,
  });

  await discardDraft(guildId, userId);

  return { ok: true, config: saved };
}

export async function saveWelcomeAsset(
  guildId: string,
  filename: string,
  mimeType: string,
  buffer: Buffer
): Promise<{ id: string; filename: string; mimeType: string; sizeBytes: number }> {
  const id = crypto.randomUUID();
  const dataBase64 = buffer.toString("base64");

  await db.insert(welcomeAssets).values({
    id,
    guildId,
    filename,
    mimeType,
    sizeBytes: buffer.length,
    dataBase64,
  });

  return {
    id,
    filename,
    mimeType,
    sizeBytes: buffer.length,
  };
}

export async function getWelcomeAsset(assetId: string): Promise<{
  id: string;
  guildId: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  buffer: Buffer;
} | null> {
  const rows = await db
    .select()
    .from(welcomeAssets)
    .where(eq(welcomeAssets.id, assetId))
    .limit(1);

  if (rows.length === 0) return null;
  const row = rows[0];
  return {
    id: row.id,
    guildId: row.guildId,
    filename: row.filename,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    buffer: Buffer.from(row.dataBase64, "base64"),
  };
}

export async function recordJoinEventIfNew(params: {
  eventId: string;
  guildId: string;
  userId: string;
  username: string;
  isBot: boolean;
  status: string;
  channelsSent: string[];
  dmSent: boolean;
  errorSummary?: string | null;
}): Promise<boolean> {
  const inserted = await db
    .insert(welcomeJoinEvents)
    .values({
      id: params.eventId,
      guildId: params.guildId,
      userId: params.userId,
      username: params.username,
      isTest: false,
      isBot: params.isBot,
      status: params.status,
      channelsSent: params.channelsSent,
      dmSent: params.dmSent,
      errorSummary: params.errorSummary ?? null,
    })
    .onConflictDoNothing({ target: welcomeJoinEvents.id })
    .returning({ id: welcomeJoinEvents.id });

  return inserted.length > 0;
}

export async function updateJoinEventResult(params: {
  eventId: string;
  status: string;
  channelsSent: string[];
  dmSent: boolean;
  errorSummary?: string | null;
}): Promise<void> {
  await db
    .update(welcomeJoinEvents)
    .set({
      status: params.status,
      channelsSent: params.channelsSent,
      dmSent: params.dmSent,
      errorSummary: params.errorSummary ?? null,
    })
    .where(eq(welcomeJoinEvents.id, params.eventId));
}

export async function recordTestEvent(params: {
  guildId: string;
  userId: string;
  username: string;
  status: string;
  channelsSent: string[];
  dmSent: boolean;
  errorSummary?: string | null;
}): Promise<void> {
  await db.insert(welcomeJoinEvents).values({
    id: `test:${crypto.randomUUID()}`,
    guildId: params.guildId,
    userId: params.userId,
    username: params.username,
    isTest: true,
    isBot: false,
    status: params.status,
    channelsSent: params.channelsSent,
    dmSent: params.dmSent,
    errorSummary: params.errorSummary ?? null,
  });
}

export async function getRecentJoinEvents(guildId: string, limit = 20) {
  return db
    .select()
    .from(welcomeJoinEvents)
    .where(eq(welcomeJoinEvents.guildId, guildId))
    .orderBy(desc(welcomeJoinEvents.createdAt))
    .limit(limit);
}

export async function upsertGuildProfile(profile: {
  guildId: string;
  name: string;
  iconUrl: string;
  memberCount: number;
  channels: GuildChannelSnapshot[];
}) {
  await db
    .insert(guildProfiles)
    .values({
      guildId: profile.guildId,
      name: profile.name,
      iconUrl: profile.iconUrl,
      memberCount: profile.memberCount,
      channels: profile.channels,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: guildProfiles.guildId,
      set: {
        name: profile.name,
        iconUrl: profile.iconUrl,
        memberCount: profile.memberCount,
        channels: profile.channels,
        updatedAt: new Date(),
      },
    });
}

export async function getGuildProfile(guildId: string) {
  const rows = await db
    .select()
    .from(guildProfiles)
    .where(eq(guildProfiles.guildId, guildId))
    .limit(1);
  return rows[0] ?? null;
}

export async function ensureStarterGuildProfiles() {
  const existing = await db.select().from(guildProfiles);
  if (existing.length > 0) return existing;

  const starters = [
    {
      guildId: "110000000000000001",
      name: "Pixel Lounge",
      iconUrl: "https://cdn.discordapp.com/embed/avatars/0.png",
      memberCount: 248,
      channels: [
        {
          id: "210000000000000001",
          name: "welcome",
          type: "text" as const,
          botPermissions: {
            viewChannel: true,
            sendMessages: true,
            embedLinks: true,
            attachFiles: true,
          },
        },
        {
          id: "210000000000000002",
          name: "general",
          type: "text" as const,
          botPermissions: {
            viewChannel: true,
            sendMessages: true,
            embedLinks: true,
            attachFiles: true,
          },
        },
        {
          id: "210000000000000003",
          name: "announcements",
          type: "announcement" as const,
          botPermissions: {
            viewChannel: true,
            sendMessages: true,
            embedLinks: false,
            attachFiles: false,
          },
        },
        {
          id: "210000000000000004",
          name: "mod-only",
          type: "text" as const,
          botPermissions: {
            viewChannel: false,
            sendMessages: false,
            embedLinks: false,
            attachFiles: false,
          },
        },
      ],
    },
    {
      guildId: "110000000000000002",
      name: "Midnight Coders",
      iconUrl: "https://cdn.discordapp.com/embed/avatars/1.png",
      memberCount: 1042,
      channels: [
        {
          id: "220000000000000001",
          name: "arrivals",
          type: "text" as const,
          botPermissions: {
            viewChannel: true,
            sendMessages: true,
            embedLinks: true,
            attachFiles: true,
          },
        },
        {
          id: "220000000000000002",
          name: "lobby",
          type: "text" as const,
          botPermissions: {
            viewChannel: true,
            sendMessages: true,
            embedLinks: true,
            attachFiles: true,
          },
        },
      ],
    },
  ];

  for (const starter of starters) {
    await upsertGuildProfile(starter);
  }

  return db.select().from(guildProfiles);
}
