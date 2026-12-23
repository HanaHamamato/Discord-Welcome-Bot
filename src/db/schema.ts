import {
  boolean,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

export type MessageMode = "plain" | "embed" | "both";
export type MessageSource = "default" | "custom";
export type ImageMode =
  | "none"
  | "member_avatar"
  | "server_icon"
  | "custom_url"
  | "uploaded";
export type IconMode = "none" | "member_avatar" | "server_icon" | "custom_url";

export interface EmbedFieldConfig {
  name: string;
  value: string;
  inline?: boolean;
}

export interface WelcomeConfigData {
  guildId: string;
  enabled: boolean;
  setupCompleted: boolean;
  welcomeChannels: string[];
  messageMode: MessageMode;
  messageSource: MessageSource;
  welcomeText: string;
  messageVariations: string[];
  useVariations: boolean;
  embedTitle: string;
  embedDescription: string;
  embedColor: string;
  embedAuthorName: string;
  embedAuthorIconMode: IconMode;
  embedAuthorIconUrl: string;
  embedFooterText: string;
  embedFooterIconMode: IconMode;
  embedFooterIconUrl: string;
  embedThumbnailMode: ImageMode;
  embedThumbnailUrl: string;
  embedThumbnailAssetId: string | null;
  embedImageMode: ImageMode;
  embedImageUrl: string;
  embedImageAssetId: string | null;
  plainImageMode: ImageMode;
  plainImageUrl: string;
  plainImageAssetId: string | null;
  embedTimestamp: boolean;
  embedFields: EmbedFieldConfig[];
  mentionMember: boolean;
  showMemberCount: boolean;
  showMemberAvatar: boolean;
  showServerIcon: boolean;
  includeBots: boolean;
  dmEnabled: boolean;
  dmMessage: string;
}

export interface GuildChannelSnapshot {
  id: string;
  name: string;
  type: "text" | "announcement";
  deleted?: boolean;
  botPermissions: {
    viewChannel: boolean;
    sendMessages: boolean;
    embedLinks: boolean;
    attachFiles: boolean;
  };
}

export const welcomeConfigs = pgTable("welcome_configs", {
  guildId: text("guild_id").primaryKey(),
  enabled: boolean("enabled").notNull().default(false),
  setupCompleted: boolean("setup_completed").notNull().default(false),
  welcomeChannels: jsonb("welcome_channels")
    .$type<string[]>()
    .notNull()
    .default([]),
  messageMode: text("message_mode").$type<MessageMode>().notNull().default("embed"),
  messageSource: text("message_source")
    .$type<MessageSource>()
    .notNull()
    .default("default"),
  welcomeText: text("welcome_text").notNull().default(""),
  messageVariations: jsonb("message_variations")
    .$type<string[]>()
    .notNull()
    .default([]),
  useVariations: boolean("use_variations").notNull().default(false),
  embedTitle: text("embed_title").notNull().default(""),
  embedDescription: text("embed_description").notNull().default(""),
  embedColor: text("embed_color").notNull().default("#5865F2"),
  embedAuthorName: text("embed_author_name").notNull().default(""),
  embedAuthorIconMode: text("embed_author_icon_mode")
    .$type<IconMode>()
    .notNull()
    .default("none"),
  embedAuthorIconUrl: text("embed_author_icon_url").notNull().default(""),
  embedFooterText: text("embed_footer_text").notNull().default(""),
  embedFooterIconMode: text("embed_footer_icon_mode")
    .$type<IconMode>()
    .notNull()
    .default("none"),
  embedFooterIconUrl: text("embed_footer_icon_url").notNull().default(""),
  embedThumbnailMode: text("embed_thumbnail_mode")
    .$type<ImageMode>()
    .notNull()
    .default("none"),
  embedThumbnailUrl: text("embed_thumbnail_url").notNull().default(""),
  embedThumbnailAssetId: text("embed_thumbnail_asset_id"),
  embedImageMode: text("embed_image_mode")
    .$type<ImageMode>()
    .notNull()
    .default("none"),
  embedImageUrl: text("embed_image_url").notNull().default(""),
  embedImageAssetId: text("embed_image_asset_id"),
  plainImageMode: text("plain_image_mode")
    .$type<ImageMode>()
    .notNull()
    .default("none"),
  plainImageUrl: text("plain_image_url").notNull().default(""),
  plainImageAssetId: text("plain_image_asset_id"),
  embedTimestamp: boolean("embed_timestamp").notNull().default(false),
  embedFields: jsonb("embed_fields")
    .$type<EmbedFieldConfig[]>()
    .notNull()
    .default([]),
  mentionMember: boolean("mention_member").notNull().default(false),
  showMemberCount: boolean("show_member_count").notNull().default(false),
  showMemberAvatar: boolean("show_member_avatar").notNull().default(false),
  showServerIcon: boolean("show_server_icon").notNull().default(false),
  includeBots: boolean("include_bots").notNull().default(false),
  dmEnabled: boolean("dm_enabled").notNull().default(false),
  dmMessage: text("dm_message").notNull().default(""),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const welcomeAssets = pgTable("welcome_assets", {
  id: text("id").primaryKey(),
  guildId: text("guild_id").notNull(),
  filename: text("filename").notNull(),
  mimeType: text("mime_type").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  dataBase64: text("data_base64").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const welcomeDrafts = pgTable("welcome_drafts", {
  id: text("id").primaryKey(),
  guildId: text("guild_id").notNull(),
  userId: text("user_id").notNull(),
  draftData: jsonb("draft_data").$type<WelcomeConfigData>().notNull(),
  isFirstTime: boolean("is_first_time").notNull().default(true),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const welcomeJoinEvents = pgTable("welcome_join_events", {
  id: text("id").primaryKey(),
  guildId: text("guild_id").notNull(),
  userId: text("user_id").notNull(),
  username: text("username").notNull().default(""),
  isTest: boolean("is_test").notNull().default(false),
  isBot: boolean("is_bot").notNull().default(false),
  status: text("status").notNull(),
  channelsSent: jsonb("channels_sent").$type<string[]>().notNull().default([]),
  dmSent: boolean("dm_sent").notNull().default(false),
  errorSummary: text("error_summary"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const guildProfiles = pgTable("guild_profiles", {
  guildId: text("guild_id").primaryKey(),
  name: text("name").notNull(),
  iconUrl: text("icon_url").notNull().default(""),
  memberCount: integer("member_count").notNull().default(128),
  channels: jsonb("channels")
    .$type<GuildChannelSnapshot[]>()
    .notNull()
    .default([]),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});
