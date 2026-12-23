import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  ChannelType,
  EmbedBuilder,
  StringSelectMenuBuilder,
  type Guild,
  type GuildMember,
} from "discord.js";
import type { ImageMode, WelcomeConfigData } from "@/db/schema";
import { COLOR_PRESETS, SUPPORTED_VARIABLES } from "@/welcome/constants";
import {
  evaluateDiscordChannelPermissions,
  type ChannelPermissionReport,
} from "@/welcome/permissions";
import { renderWelcomeMessage } from "@/welcome/renderer";
import { getSetupChecklist } from "@/welcome/validation";
import type { WelcomeMemberContext } from "@/welcome/variables";
import type { ImageSlot } from "./modals";

export type PanelView =
  | "overview"
  | "channels"
  | "message"
  | "variations"
  | "embed"
  | "fields"
  | "images"
  | "member_info"
  | "extra"
  | "preview";

export interface PanelBuildInput {
  guild: Guild;
  member: GuildMember;
  botUserId: string;
  draft: WelcomeConfigData;
  savedConfig: WelcomeConfigData | null;
  isFirstTime: boolean;
  view: PanelView;
  selectedImageSlot?: ImageSlot;
  notice?: string;
}

export interface PanelPayload {
  content?: string;
  embeds: EmbedBuilder[];
  components: ActionRowBuilder<
    ButtonBuilder | StringSelectMenuBuilder | ChannelSelectMenuBuilder
  >[];
  files: AttachmentBuilder[];
  allowedMentions: { parse: [] };
}

function hasUnsavedChanges(
  draft: WelcomeConfigData,
  saved: WelcomeConfigData | null
): boolean {
  if (!saved) return true;
  const normalize = (c: WelcomeConfigData) =>
    JSON.stringify({ ...c, enabled: undefined, setupCompleted: undefined });
  return normalize(draft) !== normalize(saved);
}

function formatModeLabel(mode: WelcomeConfigData["messageMode"]): string {
  if (mode === "plain") return "Plain text";
  if (mode === "embed") return "Discord embed";
  return "Plain text + embed";
}

function formatImageModeLabel(mode: ImageMode, url: string, assetId: string | null): string {
  if (mode === "none") return "None";
  if (mode === "member_avatar") return "Member's Discord avatar";
  if (mode === "server_icon") return "Server icon";
  if (mode === "uploaded") return assetId ? "Uploaded image (saved)" : "Uploaded image";
  if (mode === "custom_url") return url ? `Custom URL (${url.slice(0, 40)}${url.length > 40 ? "..." : ""})` : "Custom URL";
  return "None";
}

async function inspectGuildChannels(
  guild: Guild,
  botUserId: string,
  config: WelcomeConfigData
): Promise<ChannelPermissionReport[]> {
  const reports: ChannelPermissionReport[] = [];
  for (const channelId of config.welcomeChannels) {
    let channel = guild.channels.cache.get(channelId) ?? null;
    if (!channel) {
      try {
        channel = await guild.channels.fetch(channelId);
      } catch {
        channel = null;
      }
    }
    reports.push(
      evaluateDiscordChannelPermissions(channel, channelId, botUserId, config)
    );
  }
  return reports;
}

function buildNavRow(
  currentView: PanelView
): ActionRowBuilder<StringSelectMenuBuilder> {
  const mappedView =
    currentView === "variations"
      ? "message"
      : currentView === "fields"
        ? "embed"
        : currentView;

  const menu = new StringSelectMenuBuilder()
    .setCustomId("wcfg:nav")
    .setPlaceholder("Jump to a welcome setting area...")
    .addOptions(
      {
        label: "Welcome Status & Overview",
        value: "overview",
        description: "See overall status, checklist, and saved summary",
        default: mappedView === "overview",
      },
      {
        label: "Welcome Channels",
        value: "channels",
        description: "Choose where new members should be welcomed",
        default: mappedView === "channels",
      },
      {
        label: "Message Settings",
        value: "message",
        description: "Plain text, embed, default or custom text, and variations",
        default: mappedView === "message",
      },
      {
        label: "Embed Appearance",
        value: "embed",
        description: "Title, description, color, author, footer, timestamp, fields",
        default: mappedView === "embed",
      },
      {
        label: "Welcome Images",
        value: "images",
        description: "Upload images, URLs, member avatar, server icon, thumbnail",
        default: mappedView === "images",
      },
      {
        label: "Member Information",
        value: "member_info",
        description: "Mention member, member count, avatar, server icon",
        default: mappedView === "member_info",
      },
      {
        label: "Extra Options",
        value: "extra",
        description: "Private welcome DM, bot accounts, message variations",
        default: mappedView === "extra",
      },
      {
        label: "Preview and Test",
        value: "preview",
        description: "Preview your welcome message and send a real test",
        default: mappedView === "preview",
      }
    );

  return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu);
}

function buildPrimarySaveButton(
  isFirstTime: boolean,
  checklistComplete: boolean
): ButtonBuilder {
  if (isFirstTime) {
    return new ButtonBuilder()
      .setCustomId("wcfg:btn:save_enable")
      .setLabel("Save and Enable")
      .setStyle(ButtonStyle.Success)
      .setDisabled(!checklistComplete);
  }
  return new ButtonBuilder()
    .setCustomId("wcfg:btn:save")
    .setLabel("Save Changes")
    .setStyle(ButtonStyle.Success)
    .setDisabled(!checklistComplete);
}

export async function buildWelcomePanel(
  input: PanelBuildInput
): Promise<PanelPayload> {
  const {
    guild,
    member,
    botUserId,
    draft,
    savedConfig,
    isFirstTime,
    view,
    selectedImageSlot = "embed_image",
    notice,
  } = input;

  const checklist = getSetupChecklist(draft);
  const channelReports = await inspectGuildChannels(guild, botUserId, draft);
  const unsaved = hasUnsavedChanges(draft, savedConfig);
  const liveEnabled = savedConfig?.enabled ?? false;

  const components: ActionRowBuilder<
    ButtonBuilder | StringSelectMenuBuilder | ChannelSelectMenuBuilder
  >[] = [buildNavRow(view)];
  const embeds: EmbedBuilder[] = [];
  const files: AttachmentBuilder[] = [];
  let content: string | undefined;

  const statusText = liveEnabled
    ? "Enabled (Active)"
    : isFirstTime
      ? "Not Set Up Yet"
      : "Disabled (Settings Preserved)";

  const headerTitle = isFirstTime
    ? "Let's set up your welcome message!"
    : "Welcome System Configuration";

  if (view === "overview") {
    const channelSummary =
      channelReports.length === 0
        ? "None selected yet"
        : channelReports
            .map((r) =>
              r.ok
                ? `<#${r.channelId}> (Ready)`
                : `<#${r.channelId}> (Issue: ${r.missing.join(", ")})`
            )
            .join("\n");

    const embed = new EmbedBuilder()
      .setColor(liveEnabled ? 0x57f287 : 0x5865f2)
      .setTitle(headerTitle)
      .setDescription(
        [
          notice ? `**${notice}**\n` : "",
          isFirstTime
            ? "Pick your welcome channel, choose how the message looks, and hit **Save and Enable** when you're ready."
            : "Adjust any setting below. Your existing setup stays untouched until you click **Save Changes**.",
          unsaved && !isFirstTime ? "\n*You have unsaved changes in this panel.*" : "",
        ]
          .filter(Boolean)
          .join("\n")
      )
      .addFields(
        {
          name: "Welcome Status",
          value: `**Status:** ${statusText}\n**Required Setup:** ${
            checklist.complete ? "Complete" : "Needs attention"
          }`,
          inline: true,
        },
        {
          name: "Message Settings",
          value: `**Mode:** ${formatModeLabel(draft.messageMode)}\n**Text:** ${
            draft.messageSource === "default" ? "Default message" : "Custom message"
          }\n**Variations:** ${
            draft.useVariations ? `On (${draft.messageVariations.length})` : "Off"
          }`,
          inline: true,
        },
        {
          name: "Welcome Channels",
          value: channelSummary,
          inline: false,
        },
        {
          name: "Setup Checklist",
          value: [
            `${checklist.items.channels ? "[Done]" : "[Missing]"} Welcome channel (pick at least one)`,
            `${checklist.items.messageMode ? "[Done]" : "[Missing]"} Message type (${formatModeLabel(draft.messageMode)})`,
            `${checklist.items.messageContent ? "[Done]" : "[Missing]"} Message content`,
          ].join("\n"),
          inline: false,
        },
        {
          name: "Appearance & Extras Summary",
          value: [
            `**Embed Color:** ${draft.embedColor}`,
            `**Banner Image:** ${formatImageModeLabel(draft.embedImageMode, draft.embedImageUrl, draft.embedImageAssetId)}`,
            `**Thumbnail:** ${formatImageModeLabel(draft.embedThumbnailMode, draft.embedThumbnailUrl, draft.embedThumbnailAssetId)}`,
            `**Mention Member:** ${draft.mentionMember ? "Yes" : "No"} | **Member Count:** ${draft.showMemberCount ? "Yes" : "No"}`,
            `**Private DM:** ${draft.dmEnabled ? "Enabled" : "Off"} | **Include Bots:** ${draft.includeBots ? "Yes" : "No"}`,
          ].join("\n"),
          inline: false,
        }
      );

    embeds.push(embed);

    components.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId("wcfg:go:channels")
          .setLabel("Change Channels")
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId("wcfg:go:message")
          .setLabel("Edit Message")
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId("wcfg:go:embed")
          .setLabel("Customize Embed")
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId("wcfg:go:images")
          .setLabel("Change Image")
          .setStyle(ButtonStyle.Secondary)
      )
    );

    const row3 = new ActionRowBuilder<ButtonBuilder>().addComponents(
      buildPrimarySaveButton(isFirstTime, checklist.complete)
    );

    if (!isFirstTime) {
      row3.addComponents(
        new ButtonBuilder()
          .setCustomId(liveEnabled ? "wcfg:btn:disable" : "wcfg:btn:enable")
          .setLabel(liveEnabled ? "Disable" : "Enable")
          .setStyle(liveEnabled ? ButtonStyle.Danger : ButtonStyle.Primary)
      );
    }

    row3.addComponents(
      new ButtonBuilder()
        .setCustomId("wcfg:go:preview")
        .setLabel("Preview")
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId("wcfg:btn:test")
        .setLabel("Send Test")
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId("wcfg:btn:cancel")
        .setLabel("Cancel")
        .setStyle(ButtonStyle.Secondary)
    );

    components.push(row3);
  } else if (view === "channels") {
    const channelLines =
      channelReports.length === 0
        ? "No channels selected yet. Use the selector below to pick one or more text channels."
        : channelReports
            .map((r) =>
              r.ok
                ? `<#${r.channelId}> (${r.channelName}) - Permissions look good!`
                : `<#${r.channelId}> (${r.channelName}) - Missing: **${r.missing.join(", ")}**`
            )
            .join("\n");

    const embed = new EmbedBuilder()
      .setColor(0x5865f2)
      .setTitle("Welcome Channels")
      .setDescription(
        [
          notice ? `**${notice}**\n` : "",
          "Choose where new members should be welcomed. You can pick one or multiple text channels.",
          "",
          channelLines,
        ].join("\n")
      );
    embeds.push(embed);

    const channelSelect = new ChannelSelectMenuBuilder()
      .setCustomId("wcfg:sel:channels")
      .setPlaceholder("Select welcome text channels...")
      .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
      .setMinValues(1)
      .setMaxValues(10);

    if (draft.welcomeChannels.length > 0) {
      const validIds = draft.welcomeChannels
        .filter((id) => guild.channels.cache.has(id))
        .slice(0, 10);
      if (validIds.length > 0) {
        channelSelect.setDefaultChannels(validIds);
      }
    }

    components.push(
      new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(channelSelect)
    );
    components.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId("wcfg:btn:clear_channels")
          .setLabel("Clear Channels")
          .setStyle(ButtonStyle.Danger)
          .setDisabled(draft.welcomeChannels.length === 0),
        new ButtonBuilder()
          .setCustomId("wcfg:go:overview")
          .setLabel("Back to Overview")
          .setStyle(ButtonStyle.Secondary),
        buildPrimarySaveButton(isFirstTime, checklist.complete),
        new ButtonBuilder()
          .setCustomId("wcfg:btn:cancel")
          .setLabel("Cancel")
          .setStyle(ButtonStyle.Secondary)
      )
    );
  } else if (view === "message") {
    const varsText = SUPPORTED_VARIABLES.map(
      (v) => `\`${v.token}\` - ${v.description}`
    ).join("\n");

    const currentTextPreview =
      draft.messageSource === "default"
        ? "Using built-in default message."
        : draft.welcomeText || "(empty)";

    const embed = new EmbedBuilder()
      .setColor(0x5865f2)
      .setTitle("Message Settings")
      .setDescription(notice ? `**${notice}**` : "Pick how your welcome message is displayed and what it says.")
      .addFields(
        {
          name: "Display Mode",
          value: formatModeLabel(draft.messageMode),
          inline: true,
        },
        {
          name: "Message Source",
          value: draft.messageSource === "default" ? "Default message" : "Custom message",
          inline: true,
        },
        {
          name: "Current Message",
          value:
            currentTextPreview.length > 500
              ? `${currentTextPreview.slice(0, 497)}...`
              : currentTextPreview,
          inline: false,
        },
        {
          name: "Available Variables",
          value: varsText,
          inline: false,
        }
      );
    embeds.push(embed);

    components.push(
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId("wcfg:sel:msg_mode")
          .setPlaceholder("Choose message display mode...")
          .addOptions(
            {
              label: "Plain text",
              value: "plain",
              description: "Send a clean text message without an embed",
              default: draft.messageMode === "plain",
            },
            {
              label: "Discord embed",
              value: "embed",
              description: "Send a styled Discord embed card",
              default: draft.messageMode === "embed",
            },
            {
              label: "Plain text + embed",
              value: "both",
              description: "Send both a text message and an embed together",
              default: draft.messageMode === "both",
            }
          )
      )
    );

    components.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId("wcfg:btn:use_default_msg")
          .setLabel("Use Default Message")
          .setStyle(
            draft.messageSource === "default"
              ? ButtonStyle.Primary
              : ButtonStyle.Secondary
          ),
        new ButtonBuilder()
          .setCustomId("wcfg:btn:edit_custom_msg")
          .setLabel("Edit Custom Message")
          .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
          .setCustomId("wcfg:go:variations")
          .setLabel(`Message Variations (${draft.messageVariations.length})`)
          .setStyle(ButtonStyle.Secondary)
      )
    );

    components.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId("wcfg:go:overview")
          .setLabel("Back to Overview")
          .setStyle(ButtonStyle.Secondary),
        buildPrimarySaveButton(isFirstTime, checklist.complete),
        new ButtonBuilder()
          .setCustomId("wcfg:btn:cancel")
          .setLabel("Cancel")
          .setStyle(ButtonStyle.Secondary)
      )
    );
  } else if (view === "variations") {
    const listText =
      draft.messageVariations.length === 0
        ? "No custom variations added yet. Click any slot below to add one!"
        : draft.messageVariations
            .map((v, idx) => `**#${idx + 1}:** ${v.slice(0, 140)}`)
            .join("\n");

    embeds.push(
      new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle("Welcome Message Variations")
        .setDescription(
          [
            notice ? `**${notice}**\n` : "",
            `Random Variations: **${draft.useVariations ? "Enabled" : "Disabled"}**`,
            "When enabled, one of your variations is picked at random each time someone joins.",
            "",
            listText,
          ].join("\n")
        )
    );

    const slotButtons = [0, 1, 2, 3, 4].map((idx) =>
      new ButtonBuilder()
        .setCustomId(`wcfg:btn:edit_var:${idx}`)
        .setLabel(draft.messageVariations[idx] ? `Edit #${idx + 1}` : `Add #${idx + 1}`)
        .setStyle(
          draft.messageVariations[idx] ? ButtonStyle.Primary : ButtonStyle.Secondary
        )
    );

    components.push(new ActionRowBuilder<ButtonBuilder>().addComponents(slotButtons));
    components.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId("wcfg:btn:toggle_variations")
          .setLabel(draft.useVariations ? "Variations: ON" : "Variations: OFF")
          .setStyle(
            draft.useVariations ? ButtonStyle.Success : ButtonStyle.Secondary
          ),
        new ButtonBuilder()
          .setCustomId("wcfg:btn:clear_variations")
          .setLabel("Clear All")
          .setStyle(ButtonStyle.Danger)
          .setDisabled(draft.messageVariations.length === 0),
        new ButtonBuilder()
          .setCustomId("wcfg:go:message")
          .setLabel("Back to Message")
          .setStyle(ButtonStyle.Secondary),
        buildPrimarySaveButton(isFirstTime, checklist.complete)
      )
    );
  } else if (view === "embed") {
    embeds.push(
      new EmbedBuilder()
        .setColor(parseInt((draft.embedColor || "#5865F2").replace("#", ""), 16))
        .setTitle("Embed Appearance")
        .setDescription(
          notice
            ? `**${notice}**\nAll embed fields are optional. Customize as much or as little as you like.`
            : "All embed fields are optional. Customize as much or as little as you like."
        )
        .addFields(
          {
            name: "Title & Description",
            value: `**Title:** ${draft.embedTitle || "(none)"}\n**Description:** ${
              draft.embedDescription
                ? draft.embedDescription.slice(0, 120)
                : "(uses main message)"
            }`,
            inline: false,
          },
          {
            name: "Color & Timestamp",
            value: `**Color:** ${draft.embedColor}\n**Timestamp:** ${
              draft.embedTimestamp ? "Shown" : "Hidden"
            }`,
            inline: true,
          },
          {
            name: "Author & Footer",
            value: `**Author:** ${draft.embedAuthorName || "(none)"}\n**Footer:** ${
              draft.embedFooterText || "(none)"
            }\n**Extra Fields:** ${draft.embedFields.length}/5`,
            inline: true,
          }
        )
    );

    components.push(
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId("wcfg:sel:embed_color")
          .setPlaceholder("Choose a preset embed color...")
          .addOptions(
            COLOR_PRESETS.map((c) => ({
              label: c.label,
              value: c.value,
              description: `${c.value} - ${c.description}`,
              default: draft.embedColor.toUpperCase() === c.value,
            }))
          )
      )
    );

    components.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId("wcfg:btn:embed_text")
          .setLabel("Edit Title & Desc")
          .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
          .setCustomId("wcfg:btn:embed_author_footer")
          .setLabel("Author & Footer")
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId("wcfg:btn:embed_hex")
          .setLabel("Custom Hex Color")
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId("wcfg:btn:toggle_timestamp")
          .setLabel(draft.embedTimestamp ? "Timestamp: ON" : "Timestamp: OFF")
          .setStyle(
            draft.embedTimestamp ? ButtonStyle.Success : ButtonStyle.Secondary
          )
      )
    );

    components.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId("wcfg:go:fields")
          .setLabel(`Extra Fields (${draft.embedFields.length})`)
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId("wcfg:go:overview")
          .setLabel("Back to Overview")
          .setStyle(ButtonStyle.Secondary),
        buildPrimarySaveButton(isFirstTime, checklist.complete),
        new ButtonBuilder()
          .setCustomId("wcfg:btn:cancel")
          .setLabel("Cancel")
          .setStyle(ButtonStyle.Secondary)
      )
    );
  } else if (view === "fields") {
    const fieldsText =
      draft.embedFields.length === 0
        ? "No extra embed fields added yet. Pick a slot below to add one."
        : draft.embedFields
            .map(
              (f, idx) =>
                `**#${idx + 1} ${f.name}** (${f.inline ? "Inline" : "Full width"})\n${f.value.slice(0, 100)}`
            )
            .join("\n\n");

    embeds.push(
      new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle("Optional Embed Fields")
        .setDescription(
          [notice ? `**${notice}**\n` : "", fieldsText].filter(Boolean).join("\n")
        )
    );

    components.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        [0, 1, 2, 3, 4].map((idx) =>
          new ButtonBuilder()
            .setCustomId(`wcfg:btn:edit_field:${idx}`)
            .setLabel(draft.embedFields[idx] ? `Edit #${idx + 1}` : `Add #${idx + 1}`)
            .setStyle(
              draft.embedFields[idx] ? ButtonStyle.Primary : ButtonStyle.Secondary
            )
        )
      )
    );

    components.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId("wcfg:btn:clear_fields")
          .setLabel("Clear Fields")
          .setStyle(ButtonStyle.Danger)
          .setDisabled(draft.embedFields.length === 0),
        new ButtonBuilder()
          .setCustomId("wcfg:go:embed")
          .setLabel("Back to Embed")
          .setStyle(ButtonStyle.Secondary),
        buildPrimarySaveButton(isFirstTime, checklist.complete)
      )
    );
  } else if (view === "images") {
    const slotLabels: Record<ImageSlot, string> = {
      embed_image: "Main Welcome Banner Image",
      embed_thumbnail: "Embed Thumbnail",
      plain_image: "Plain Text Mode Image",
    };

    embeds.push(
      new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle("Welcome Images")
        .setDescription(
          [
            notice ? `**${notice}**\n` : "",
            `Currently editing: **${slotLabels[selectedImageSlot]}**`,
            "Uploaded images are stored safely in the bot database so they never expire.",
          ].join("\n")
        )
        .addFields(
          {
            name: "Main Welcome Banner",
            value: formatImageModeLabel(
              draft.embedImageMode,
              draft.embedImageUrl,
              draft.embedImageAssetId
            ),
            inline: false,
          },
          {
            name: "Embed Thumbnail",
            value: formatImageModeLabel(
              draft.embedThumbnailMode,
              draft.embedThumbnailUrl,
              draft.embedThumbnailAssetId
            ),
            inline: false,
          },
          {
            name: "Plain Text Mode Image",
            value: formatImageModeLabel(
              draft.plainImageMode,
              draft.plainImageUrl,
              draft.plainImageAssetId
            ),
            inline: false,
          }
        )
    );

    components.push(
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId("wcfg:sel:image_slot")
          .setPlaceholder("Choose which image slot to configure...")
          .addOptions(
            {
              label: "Main Welcome Banner Image",
              value: "embed_image",
              description: "Large banner displayed at the bottom of the embed",
              default: selectedImageSlot === "embed_image",
            },
            {
              label: "Embed Thumbnail",
              value: "embed_thumbnail",
              description: "Small corner image on the right side of the embed",
              default: selectedImageSlot === "embed_thumbnail",
            },
            {
              label: "Plain Text Mode Image",
              value: "plain_image",
              description: "Image attached when sending plain text welcomes",
              default: selectedImageSlot === "plain_image",
            }
          )
      )
    );

    components.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId(`wcfg:btn:img_upload:${selectedImageSlot}`)
          .setLabel("Upload Image")
          .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
          .setCustomId(`wcfg:btn:img_url:${selectedImageSlot}`)
          .setLabel("Set Image URL")
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId(`wcfg:btn:img_avatar:${selectedImageSlot}`)
          .setLabel("Member Avatar")
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId(`wcfg:btn:img_server:${selectedImageSlot}`)
          .setLabel("Server Icon")
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId(`wcfg:btn:img_remove:${selectedImageSlot}`)
          .setLabel("Remove Image")
          .setStyle(ButtonStyle.Danger)
      )
    );

    components.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId("wcfg:go:overview")
          .setLabel("Back to Overview")
          .setStyle(ButtonStyle.Secondary),
        buildPrimarySaveButton(isFirstTime, checklist.complete),
        new ButtonBuilder()
          .setCustomId("wcfg:btn:cancel")
          .setLabel("Cancel")
          .setStyle(ButtonStyle.Secondary)
      )
    );
  } else if (view === "member_info") {
    embeds.push(
      new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle("Member Information")
        .setDescription(
          [
            notice ? `**${notice}**\n` : "",
            "Choose which member details to include. Everything here is off unless you turn it on.",
          ].join("\n")
        )
        .addFields(
          {
            name: "Mention Joining Member",
            value: draft.mentionMember
              ? "ON - Pings the joining member (never pings @everyone, @here, or roles)"
              : "OFF - No ping notification sent",
            inline: false,
          },
          {
            name: "Display Member Count",
            value: draft.showMemberCount ? "ON" : "OFF",
            inline: true,
          },
          {
            name: "Display Member Avatar",
            value: draft.showMemberAvatar ? "ON" : "OFF",
            inline: true,
          },
          {
            name: "Display Server Icon",
            value: draft.showServerIcon ? "ON" : "OFF",
            inline: true,
          }
        )
    );

    components.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId("wcfg:btn:toggle_mention")
          .setLabel(draft.mentionMember ? "Mention: ON" : "Mention: OFF")
          .setStyle(
            draft.mentionMember ? ButtonStyle.Success : ButtonStyle.Secondary
          ),
        new ButtonBuilder()
          .setCustomId("wcfg:btn:toggle_member_count")
          .setLabel(draft.showMemberCount ? "Member Count: ON" : "Member Count: OFF")
          .setStyle(
            draft.showMemberCount ? ButtonStyle.Success : ButtonStyle.Secondary
          ),
        new ButtonBuilder()
          .setCustomId("wcfg:btn:toggle_member_avatar")
          .setLabel(draft.showMemberAvatar ? "Member Avatar: ON" : "Member Avatar: OFF")
          .setStyle(
            draft.showMemberAvatar ? ButtonStyle.Success : ButtonStyle.Secondary
          ),
        new ButtonBuilder()
          .setCustomId("wcfg:btn:toggle_server_icon")
          .setLabel(draft.showServerIcon ? "Server Icon: ON" : "Server Icon: OFF")
          .setStyle(
            draft.showServerIcon ? ButtonStyle.Success : ButtonStyle.Secondary
          )
      )
    );

    components.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId("wcfg:go:overview")
          .setLabel("Back to Overview")
          .setStyle(ButtonStyle.Secondary),
        buildPrimarySaveButton(isFirstTime, checklist.complete),
        new ButtonBuilder()
          .setCustomId("wcfg:btn:cancel")
          .setLabel("Cancel")
          .setStyle(ButtonStyle.Secondary)
      )
    );
  } else if (view === "extra") {
    embeds.push(
      new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle("Extra Options")
        .setDescription(
          [
            notice ? `**${notice}**\n` : "",
            "Optional behaviors for private DMs, bot accounts, and message variations.",
          ].join("\n")
        )
        .addFields(
          {
            name: "Private Welcome DM",
            value: draft.dmEnabled
              ? "ON - Also sends a DM when someone joins (channel welcome still sends if their DMs are closed)"
              : "OFF",
            inline: false,
          },
          {
            name: "Custom DM Message",
            value: draft.dmMessage
              ? draft.dmMessage.slice(0, 200)
              : "(Reuses your main welcome message)",
            inline: false,
          },
          {
            name: "Include Bot Accounts",
            value: draft.includeBots ? "ON (Welcomes bots too)" : "OFF (Bots ignored)",
            inline: true,
          },
          {
            name: "Random Message Variations",
            value: draft.useVariations
              ? `ON (${draft.messageVariations.length} saved)`
              : "OFF",
            inline: true,
          }
        )
    );

    components.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId("wcfg:btn:toggle_dm")
          .setLabel(draft.dmEnabled ? "Private DM: ON" : "Private DM: OFF")
          .setStyle(draft.dmEnabled ? ButtonStyle.Success : ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId("wcfg:btn:edit_dm_msg")
          .setLabel("Edit DM Message")
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId("wcfg:btn:toggle_bots")
          .setLabel(draft.includeBots ? "Include Bots: ON" : "Include Bots: OFF")
          .setStyle(draft.includeBots ? ButtonStyle.Success : ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId("wcfg:btn:toggle_variations")
          .setLabel(draft.useVariations ? "Variations: ON" : "Variations: OFF")
          .setStyle(
            draft.useVariations ? ButtonStyle.Success : ButtonStyle.Secondary
          )
      )
    );

    components.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId("wcfg:go:overview")
          .setLabel("Back to Overview")
          .setStyle(ButtonStyle.Secondary),
        buildPrimarySaveButton(isFirstTime, checklist.complete),
        new ButtonBuilder()
          .setCustomId("wcfg:btn:cancel")
          .setLabel("Cancel")
          .setStyle(ButtonStyle.Secondary)
      )
    );
  } else if (view === "preview") {
    const memberContext: WelcomeMemberContext = {
      userId: member.id,
      username: member.user.username,
      displayName: member.displayName,
      avatarUrl: member.user.displayAvatarURL({ size: 256 }),
      accountCreatedAt: member.user.createdAt,
      joinedAt: member.joinedAt ?? new Date(),
      guildId: guild.id,
      serverName: guild.name,
      memberCount: guild.memberCount,
      serverIconUrl: guild.iconURL({ size: 256 }) ?? "",
      isBot: member.user.bot,
    };

    const rendered = await renderWelcomeMessage(draft, memberContext, {
      isPreview: true,
    });

    const previewHeader = new EmbedBuilder()
      .setColor(0x57f287)
      .setTitle("Looking good! Here's your preview.")
      .setDescription(
        [
          notice ? `**${notice}**` : "",
          "This is a private preview using your account as an example. No welcome ping was sent.",
          rendered.warnings.length > 0
            ? `\n**Notes:** ${rendered.warnings.join(" ")}`
            : "",
        ]
          .filter(Boolean)
          .join("\n")
      );

    embeds.push(previewHeader);
    if (rendered.embeds.length > 0) {
      embeds.push(...rendered.embeds);
    }
    if (rendered.content) {
      content = `**Preview Text:**\n${rendered.content}`;
    }
    if (rendered.files.length > 0) {
      files.push(...rendered.files);
    }

    components.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId("wcfg:btn:test")
          .setLabel("Send Test")
          .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
          .setCustomId("wcfg:go:preview")
          .setLabel("Refresh Preview")
          .setStyle(ButtonStyle.Secondary),
        buildPrimarySaveButton(isFirstTime, checklist.complete),
        new ButtonBuilder()
          .setCustomId("wcfg:go:overview")
          .setLabel("Back to Overview")
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId("wcfg:btn:cancel")
          .setLabel("Cancel")
          .setStyle(ButtonStyle.Secondary)
      )
    );
  }

  return {
    content,
    embeds,
    components,
    files,
    allowedMentions: { parse: [] },
  };
}
