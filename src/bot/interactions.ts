import {
  MessageFlags,
  type GuildMember,
  type Interaction,
} from "discord.js";
import type { ImageMode, MessageMode, WelcomeConfigData } from "@/db/schema";
import {
  DEFAULT_WELCOME_MESSAGE,
  UNAUTHORIZED_MESSAGE,
} from "@/welcome/constants";
import { checkDiscordInteractionPermission } from "@/welcome/permissions";
import {
  commitDraft,
  discardDraft,
  getOrCreateDraft,
  getWelcomeConfig,
  saveWelcomeAsset,
  setWelcomeEnabledAtomic,
  updateDraft,
} from "@/welcome/store";
import {
  normalizeHexColor,
  validateImageUrl,
  validateUploadedImage,
} from "@/welcome/validation";
import {
  buildCustomMessageModal,
  buildDmMessageModal,
  buildEmbedAuthorFooterModal,
  buildEmbedFieldModal,
  buildEmbedTextModal,
  buildHexColorModal,
  buildImageUploadModal,
  buildImageUrlModal,
  buildVariationModal,
  type ImageSlot,
} from "./modals";
import { buildWelcomePanel, type PanelView } from "./panel";
import { sendTestWelcomeForMember } from "./welcomeHandler";

function parseIconInput(raw: string): {
  mode: "none" | "member_avatar" | "server_icon" | "custom_url";
  url: string;
} {
  const val = raw.trim();
  if (!val) return { mode: "none", url: "" };
  const lower = val.toLowerCase();
  if (lower === "member" || lower === "avatar" || lower === "member_avatar") {
    return { mode: "member_avatar", url: "" };
  }
  if (lower === "server" || lower === "server_icon" || lower === "icon") {
    return { mode: "server_icon", url: "" };
  }
  const checked = validateImageUrl(val);
  if (checked.valid && checked.url) {
    return { mode: "custom_url", url: checked.url };
  }
  return { mode: "none", url: "" };
}

function applyImageSlotUpdate(
  config: WelcomeConfigData,
  slot: ImageSlot,
  mode: ImageMode,
  url: string,
  assetId: string | null
): WelcomeConfigData {
  if (slot === "embed_image") {
    return {
      ...config,
      embedImageMode: mode,
      embedImageUrl: url,
      embedImageAssetId: assetId,
    };
  }
  if (slot === "embed_thumbnail") {
    return {
      ...config,
      embedThumbnailMode: mode,
      embedThumbnailUrl: url,
      embedThumbnailAssetId: assetId,
    };
  }
  return {
    ...config,
    plainImageMode: mode,
    plainImageUrl: url,
    plainImageAssetId: assetId,
  };
}

function getSlotCurrentUrl(config: WelcomeConfigData, slot: ImageSlot): string {
  if (slot === "embed_image") return config.embedImageUrl;
  if (slot === "embed_thumbnail") return config.embedThumbnailUrl;
  return config.plainImageUrl;
}

async function renderPanelReply(params: {
  guild: NonNullable<Interaction["guild"]>;
  member: GuildMember;
  botUserId: string;
  userId: string;
  view: PanelView;
  selectedImageSlot?: ImageSlot;
  notice?: string;
  forceReload?: boolean;
}) {
  const { draft, isFirstTime, savedConfig } = await getOrCreateDraft(
    params.guild.id,
    params.userId,
    Boolean(params.forceReload)
  );

  return buildWelcomePanel({
    guild: params.guild,
    member: params.member,
    botUserId: params.botUserId,
    draft,
    savedConfig,
    isFirstTime,
    view: params.view,
    selectedImageSlot: params.selectedImageSlot,
    notice: params.notice,
  });
}

async function rejectUnauthorized(interaction: Interaction): Promise<void> {
  if (!interaction.isRepliable()) return;
  const content =
    !interaction.inGuild() || !interaction.guildId
      ? "This command can only be used inside a server, not in DMs."
      : UNAUTHORIZED_MESSAGE;

  try {
    if (interaction.replied || interaction.deferred) {
      await interaction.followUp({
        content,
        flags: MessageFlags.Ephemeral,
      });
    } else {
      await interaction.reply({
        content,
        flags: MessageFlags.Ephemeral,
      });
    }
  } catch {
    // Ignore expired interaction reply failures
  }
}

export async function handleDiscordInteraction(
  interaction: Interaction
): Promise<void> {
  // 1. Slash commands
  if (interaction.isChatInputCommand()) {
    const isSetupWelcome =
      interaction.commandName === "setup" &&
      interaction.options.getSubcommand(false) === "welcome";
    const isWelcomeTest =
      interaction.commandName === "welcome" &&
      interaction.options.getSubcommand(false) === "test";

    if (!isSetupWelcome && !isWelcomeTest) return;

    const perm = checkDiscordInteractionPermission(interaction);
    if (!perm.allowed || !interaction.guild || !interaction.member) {
      await rejectUnauthorized(interaction);
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const member =
      (interaction.member as GuildMember) ||
      (await interaction.guild.members.fetch(interaction.user.id));

    if (isSetupWelcome) {
      const payload = await renderPanelReply({
        guild: interaction.guild,
        member,
        botUserId: interaction.client.user.id,
        userId: interaction.user.id,
        view: "overview",
        forceReload: true,
      });

      await interaction.editReply({
        content: payload.content ?? null,
        embeds: payload.embeds,
        components: payload.components,
        files: payload.files,
        allowedMentions: payload.allowedMentions,
      });
      return;
    }

    if (isWelcomeTest) {
      const saved = await getWelcomeConfig(interaction.guild.id);
      if (!saved || !saved.setupCompleted) {
        await interaction.editReply({
          content:
            "This server hasn't set up its welcome message yet. Run `/setup welcome` first!",
        });
        return;
      }

      if (saved.welcomeChannels.length === 0) {
        await interaction.editReply({
          content:
            "No welcome channels are selected yet. Run `/setup welcome` and pick at least one channel.",
        });
        return;
      }

      const report = await sendTestWelcomeForMember({
        guild: interaction.guild,
        member,
        config: saved,
      });

      const lines: string[] = [];
      if (report.channelsSent.length > 0) {
        lines.push(
          `Test welcome sent to ${report.channelsSent
            .map((id) => `<#${id}>`)
            .join(", ")}!`
        );
      }
      if (report.channelIssues.length > 0) {
        lines.push(`Channel issues:\n- ${report.channelIssues.join("\n- ")}`);
      }
      if (lines.length === 0) {
        lines.push("Could not send the test welcome message. Check channel permissions.");
      }

      await interaction.editReply({
        content: lines.join("\n\n"),
        allowedMentions: { parse: [] },
      });
      return;
    }
  }

  // 2. Panel buttons, select menus, channel selects, and modal submits
  if (
    !interaction.isButton() &&
    !interaction.isStringSelectMenu() &&
    !interaction.isChannelSelectMenu() &&
    !interaction.isModalSubmit()
  ) {
    return;
  }

  if (!interaction.customId.startsWith("wcfg:")) {
    return;
  }

  // Always check Manage Server or Administrator permission on EVERY interaction
  const perm = checkDiscordInteractionPermission(interaction);
  if (!perm.allowed || !interaction.guild || !interaction.member) {
    await rejectUnauthorized(interaction);
    return;
  }

  const guild = interaction.guild;
  const botUserId = interaction.client.user.id;
  const userId = interaction.user.id;
  const member =
    (interaction.member as GuildMember) ||
    (await guild.members.fetch(userId));

  // Buttons that open modals MUST call showModal() before deferring
  if (interaction.isButton()) {
    const id = interaction.customId;

    if (id === "wcfg:btn:edit_custom_msg") {
      const { draft } = await getOrCreateDraft(guild.id, userId);
      await interaction.showModal(buildCustomMessageModal(draft));
      return;
    }

    if (id.startsWith("wcfg:btn:edit_var:")) {
      const index = Number(id.split(":").pop());
      const { draft } = await getOrCreateDraft(guild.id, userId);
      await interaction.showModal(
        buildVariationModal(index, draft.messageVariations[index] ?? "")
      );
      return;
    }

    if (id === "wcfg:btn:embed_text") {
      const { draft } = await getOrCreateDraft(guild.id, userId);
      await interaction.showModal(buildEmbedTextModal(draft));
      return;
    }

    if (id === "wcfg:btn:embed_author_footer") {
      const { draft } = await getOrCreateDraft(guild.id, userId);
      await interaction.showModal(buildEmbedAuthorFooterModal(draft));
      return;
    }

    if (id === "wcfg:btn:embed_hex") {
      const { draft } = await getOrCreateDraft(guild.id, userId);
      await interaction.showModal(buildHexColorModal(draft));
      return;
    }

    if (id.startsWith("wcfg:btn:edit_field:")) {
      const index = Number(id.split(":").pop());
      const { draft } = await getOrCreateDraft(guild.id, userId);
      await interaction.showModal(
        buildEmbedFieldModal(index, draft.embedFields[index])
      );
      return;
    }

    if (id.startsWith("wcfg:btn:img_url:")) {
      const slot = id.split(":").pop() as ImageSlot;
      const { draft } = await getOrCreateDraft(guild.id, userId);
      await interaction.showModal(
        buildImageUrlModal(slot, getSlotCurrentUrl(draft, slot))
      );
      return;
    }

    if (id.startsWith("wcfg:btn:img_upload:")) {
      const slot = id.split(":").pop() as ImageSlot;
      await interaction.showModal(buildImageUploadModal(slot));
      return;
    }

    if (id === "wcfg:btn:edit_dm_msg") {
      const { draft } = await getOrCreateDraft(guild.id, userId);
      await interaction.showModal(buildDmMessageModal(draft));
      return;
    }
  }

  // Defer component/modal updates immediately so Discord never times out
  if (interaction.isModalSubmit()) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  } else {
    await interaction.deferUpdate();
  }

  let nextView: PanelView = "overview";
  let selectedSlot: ImageSlot = "embed_image";
  let notice: string | undefined;

  try {
    if (interaction.isStringSelectMenu()) {
      if (interaction.customId === "wcfg:nav") {
        nextView = (interaction.values[0] as PanelView) || "overview";
      } else if (interaction.customId === "wcfg:sel:msg_mode") {
        const mode = interaction.values[0] as MessageMode;
        await updateDraft(guild.id, userId, (d) => ({
          ...d,
          messageMode: mode,
        }));
        nextView = "message";
        notice = "Updated message display mode.";
      } else if (interaction.customId === "wcfg:sel:embed_color") {
        const color = normalizeHexColor(interaction.values[0]) ?? "#5865F2";
        await updateDraft(guild.id, userId, (d) => ({
          ...d,
          embedColor: color,
        }));
        nextView = "embed";
        notice = `Embed color set to ${color}.`;
      } else if (interaction.customId === "wcfg:sel:image_slot") {
        selectedSlot = (interaction.values[0] as ImageSlot) || "embed_image";
        nextView = "images";
      }
    } else if (interaction.isChannelSelectMenu()) {
      if (interaction.customId === "wcfg:sel:channels") {
        const channelIds = interaction.values;
        await updateDraft(guild.id, userId, (d) => ({
          ...d,
          welcomeChannels: channelIds,
        }));
        nextView = "channels";
        notice = `Selected ${channelIds.length} welcome channel(s).`;
      }
    } else if (interaction.isButton()) {
      const id = interaction.customId;

      if (id.startsWith("wcfg:go:")) {
        nextView = id.replace("wcfg:go:", "") as PanelView;
      } else if (id === "wcfg:btn:clear_channels") {
        await updateDraft(guild.id, userId, (d) => ({
          ...d,
          welcomeChannels: [],
        }));
        nextView = "channels";
        notice = "Cleared selected welcome channels.";
      } else if (id === "wcfg:btn:use_default_msg") {
        await updateDraft(guild.id, userId, (d) => ({
          ...d,
          messageSource: "default",
          welcomeText: DEFAULT_WELCOME_MESSAGE,
        }));
        nextView = "message";
        notice = "Switched to the built-in default welcome message.";
      } else if (id === "wcfg:btn:toggle_variations") {
        const updated = await updateDraft(guild.id, userId, (d) => ({
          ...d,
          useVariations: !d.useVariations,
        }));
        nextView = "variations";
        notice = updated.draft.useVariations
          ? "Random message variations enabled."
          : "Random message variations turned off.";
      } else if (id === "wcfg:btn:clear_variations") {
        await updateDraft(guild.id, userId, (d) => ({
          ...d,
          messageVariations: [],
          useVariations: false,
        }));
        nextView = "variations";
        notice = "Cleared all message variations.";
      } else if (id === "wcfg:btn:toggle_timestamp") {
        const updated = await updateDraft(guild.id, userId, (d) => ({
          ...d,
          embedTimestamp: !d.embedTimestamp,
        }));
        nextView = "embed";
        notice = updated.draft.embedTimestamp
          ? "Embed timestamp enabled."
          : "Embed timestamp hidden.";
      } else if (id === "wcfg:btn:clear_fields") {
        await updateDraft(guild.id, userId, (d) => ({
          ...d,
          embedFields: [],
        }));
        nextView = "fields";
        notice = "Cleared all extra embed fields.";
      } else if (id.startsWith("wcfg:btn:img_avatar:")) {
        selectedSlot = id.split(":").pop() as ImageSlot;
        await updateDraft(guild.id, userId, (d) =>
          applyImageSlotUpdate(d, selectedSlot, "member_avatar", "", null)
        );
        nextView = "images";
        notice = "Image set to the joining member's Discord avatar.";
      } else if (id.startsWith("wcfg:btn:img_server:")) {
        selectedSlot = id.split(":").pop() as ImageSlot;
        await updateDraft(guild.id, userId, (d) =>
          applyImageSlotUpdate(d, selectedSlot, "server_icon", "", null)
        );
        nextView = "images";
        notice = "Image set to the server icon.";
      } else if (id.startsWith("wcfg:btn:img_remove:")) {
        selectedSlot = id.split(":").pop() as ImageSlot;
        await updateDraft(guild.id, userId, (d) =>
          applyImageSlotUpdate(d, selectedSlot, "none", "", null)
        );
        nextView = "images";
        notice = "Removed image from that slot.";
      } else if (id === "wcfg:btn:toggle_mention") {
        const res = await updateDraft(guild.id, userId, (d) => ({
          ...d,
          mentionMember: !d.mentionMember,
        }));
        nextView = "member_info";
        notice = res.draft.mentionMember
          ? "Joining members will be mentioned."
          : "Member ping turned off.";
      } else if (id === "wcfg:btn:toggle_member_count") {
        const res = await updateDraft(guild.id, userId, (d) => ({
          ...d,
          showMemberCount: !d.showMemberCount,
        }));
        nextView = "member_info";
        notice = res.draft.showMemberCount
          ? "Member count display enabled."
          : "Member count display turned off.";
      } else if (id === "wcfg:btn:toggle_member_avatar") {
        const res = await updateDraft(guild.id, userId, (d) => ({
          ...d,
          showMemberAvatar: !d.showMemberAvatar,
        }));
        nextView = "member_info";
        notice = res.draft.showMemberAvatar
          ? "Member avatar display enabled."
          : "Member avatar display turned off.";
      } else if (id === "wcfg:btn:toggle_server_icon") {
        const res = await updateDraft(guild.id, userId, (d) => ({
          ...d,
          showServerIcon: !d.showServerIcon,
        }));
        nextView = "member_info";
        notice = res.draft.showServerIcon
          ? "Server icon display enabled."
          : "Server icon display turned off.";
      } else if (id === "wcfg:btn:toggle_dm") {
        const res = await updateDraft(guild.id, userId, (d) => ({
          ...d,
          dmEnabled: !d.dmEnabled,
        }));
        nextView = "extra";
        notice = res.draft.dmEnabled
          ? "Private welcome DM enabled."
          : "Private welcome DM turned off.";
      } else if (id === "wcfg:btn:toggle_bots") {
        const res = await updateDraft(guild.id, userId, (d) => ({
          ...d,
          includeBots: !d.includeBots,
        }));
        nextView = "extra";
        notice = res.draft.includeBots
          ? "Bot accounts will also be welcomed."
          : "Bot accounts will be ignored.";
      } else if (id === "wcfg:btn:save" || id === "wcfg:btn:save_enable") {
        const enableOnSave = id === "wcfg:btn:save_enable" ? true : undefined;
        const result = await commitDraft(guild.id, userId, { enableOnSave });
        if (!result.ok) {
          nextView = "overview";
          notice = result.error ?? "Please finish the required settings first.";
        } else {
          await getOrCreateDraft(guild.id, userId, true);
          nextView = "overview";
          notice =
            id === "wcfg:btn:save_enable"
              ? "Your changes have been saved and the welcome system is now active!"
              : "Your changes have been saved!";
        }
      } else if (id === "wcfg:btn:enable" || id === "wcfg:btn:disable") {
        const wantEnable = id === "wcfg:btn:enable";
        const toggled = await setWelcomeEnabledAtomic(guild.id, wantEnable);
        if (!toggled.ok) {
          notice = toggled.error;
        } else {
          await updateDraft(guild.id, userId, (d) => ({
            ...d,
            enabled: wantEnable,
          }));
          notice = wantEnable
            ? "Welcome system is now enabled!"
            : "Welcome system disabled. All your settings were kept safe.";
        }
        nextView = "overview";
      } else if (id === "wcfg:btn:cancel") {
        await discardDraft(guild.id, userId);
        await interaction.editReply({
          content:
            "Discarded your unsaved changes. Your saved welcome settings were not touched.",
          embeds: [],
          components: [],
          files: [],
        });
        return;
      } else if (id === "wcfg:btn:test") {
        const { draft } = await getOrCreateDraft(guild.id, userId);
        if (draft.welcomeChannels.length === 0) {
          nextView = "channels";
          notice = "Pick at least one welcome channel before sending a test.";
        } else {
          const report = await sendTestWelcomeForMember({
            guild,
            member,
            config: draft,
          });
          nextView = "preview";
          if (report.channelsSent.length > 0 && report.channelIssues.length === 0) {
            notice = `Test message sent to ${report.channelsSent
              .map((cid) => `<#${cid}>`)
              .join(", ")}!`;
          } else if (report.channelsSent.length > 0) {
            notice = `Sent to ${report.channelsSent
              .map((cid) => `<#${cid}>`)
              .join(", ")}. Issues: ${report.channelIssues.join("; ")}`;
          } else {
            notice = `Could not send test: ${report.channelIssues.join("; ")}`;
          }
        }
      }
    } else if (interaction.isModalSubmit()) {
      const id = interaction.customId;

      if (id === "wcfg:modal:custom_msg") {
        const text = interaction.fields.getTextInputValue("welcome_text").trim();
        await updateDraft(guild.id, userId, (d) => ({
          ...d,
          messageSource: "custom",
          welcomeText: text,
        }));
        nextView = "message";
        notice = "Updated your custom welcome message.";
      } else if (id.startsWith("wcfg:modal:variation:")) {
        const index = Number(id.split(":").pop());
        const text = interaction.fields
          .getTextInputValue("variation_text")
          .trim();
        await updateDraft(guild.id, userId, (d) => {
          const vars = [...d.messageVariations];
          if (text.length === 0) {
            vars.splice(index, 1);
          } else {
            vars[index] = text;
          }
          return {
            ...d,
            messageVariations: vars.filter((v) => v && v.trim().length > 0),
          };
        });
        nextView = "variations";
        notice = text
          ? `Saved variation #${index + 1}.`
          : `Removed variation #${index + 1}.`;
      } else if (id === "wcfg:modal:embed_text") {
        const title = interaction.fields.getTextInputValue("embed_title").trim();
        const desc = interaction.fields
          .getTextInputValue("embed_description")
          .trim();
        await updateDraft(guild.id, userId, (d) => ({
          ...d,
          embedTitle: title,
          embedDescription: desc,
        }));
        nextView = "embed";
        notice = "Updated embed title and description.";
      } else if (id === "wcfg:modal:embed_author_footer") {
        const authorName = interaction.fields
          .getTextInputValue("author_name")
          .trim();
        const authorIcon = parseIconInput(
          interaction.fields.getTextInputValue("author_icon_url")
        );
        const footerText = interaction.fields
          .getTextInputValue("footer_text")
          .trim();
        const footerIcon = parseIconInput(
          interaction.fields.getTextInputValue("footer_icon_url")
        );

        await updateDraft(guild.id, userId, (d) => ({
          ...d,
          embedAuthorName: authorName,
          embedAuthorIconMode: authorIcon.mode,
          embedAuthorIconUrl: authorIcon.url,
          embedFooterText: footerText,
          embedFooterIconMode: footerIcon.mode,
          embedFooterIconUrl: footerIcon.url,
        }));
        nextView = "embed";
        notice = "Updated embed author and footer settings.";
      } else if (id === "wcfg:modal:embed_color") {
        const raw = interaction.fields.getTextInputValue("embed_color");
        const normalized = normalizeHexColor(raw);
        if (!normalized) {
          nextView = "embed";
          notice = "That didn't look like a valid hex color. Try something like #5865F2.";
        } else {
          await updateDraft(guild.id, userId, (d) => ({
            ...d,
            embedColor: normalized,
          }));
          nextView = "embed";
          notice = `Embed color set to ${normalized}.`;
        }
      } else if (id.startsWith("wcfg:modal:embed_field:")) {
        const index = Number(id.split(":").pop());
        const name = interaction.fields.getTextInputValue("field_name").trim();
        const value = interaction.fields.getTextInputValue("field_value").trim();
        const inlineRaw = interaction.fields
          .getTextInputValue("field_inline")
          .trim()
          .toLowerCase();
        const inline = inlineRaw === "yes" || inlineRaw === "true";

        await updateDraft(guild.id, userId, (d) => {
          const fields = [...d.embedFields];
          if (!name || !value) {
            fields.splice(index, 1);
          } else {
            fields[index] = { name, value, inline };
          }
          return {
            ...d,
            embedFields: fields.filter(Boolean),
          };
        });
        nextView = "fields";
        notice =
          name && value
            ? `Saved embed field #${index + 1}.`
            : `Removed embed field #${index + 1}.`;
      } else if (id.startsWith("wcfg:modal:image_url:")) {
        selectedSlot = id.split(":").pop() as ImageSlot;
        const rawUrl = interaction.fields.getTextInputValue("image_url");
        const checked = validateImageUrl(rawUrl);
        if (!checked.valid || !checked.url) {
          nextView = "images";
          notice = checked.error ?? "Invalid image URL.";
        } else {
          await updateDraft(guild.id, userId, (d) =>
            applyImageSlotUpdate(
              d,
              selectedSlot,
              "custom_url",
              checked.url ?? "",
              null
            )
          );
          nextView = "images";
          notice = "Updated image URL.";
        }
      } else if (id.startsWith("wcfg:modal:image_upload:")) {
        selectedSlot = id.split(":").pop() as ImageSlot;
        const uploadedFiles = interaction.fields.getUploadedFiles(
          "welcome_image_file",
          false
        );
        const firstAttachment = uploadedFiles?.first();
        if (!firstAttachment) {
          nextView = "images";
          notice = "No image file was attached.";
        } else {
          const response = await fetch(firstAttachment.url);
          if (!response.ok) {
            nextView = "images";
            notice = "Could not download the uploaded image from Discord. Please try again.";
          } else {
            const arrayBuf = await response.arrayBuffer();
            const buffer = Buffer.from(arrayBuf);
            const validation = validateUploadedImage(
              buffer,
              firstAttachment.name
            );
            if (
              !validation.valid ||
              !validation.mimeType ||
              !validation.safeFilename
            ) {
              nextView = "images";
              notice = validation.error ?? "Invalid uploaded image.";
            } else {
              const savedAsset = await saveWelcomeAsset(
                guild.id,
                validation.safeFilename,
                validation.mimeType,
                buffer
              );
              await updateDraft(guild.id, userId, (d) =>
                applyImageSlotUpdate(
                  d,
                  selectedSlot,
                  "uploaded",
                  "",
                  savedAsset.id
                )
              );
              nextView = "images";
              notice = `Uploaded and saved "${savedAsset.filename}"!`;
            }
          }
        }
      } else if (id === "wcfg:modal:dm_message") {
        const dmText = interaction.fields.getTextInputValue("dm_message").trim();
        await updateDraft(guild.id, userId, (d) => ({
          ...d,
          dmMessage: dmText,
        }));
        nextView = "extra";
        notice = dmText
          ? "Saved custom DM welcome message."
          : "Cleared custom DM text (will mirror your main welcome message).";
      }
    }

    const panel = await renderPanelReply({
      guild,
      member,
      botUserId,
      userId,
      view: nextView,
      selectedImageSlot: selectedSlot,
      notice,
    });

    await interaction.editReply({
      content: panel.content ?? null,
      embeds: panel.embeds,
      components: panel.components,
      files: panel.files,
      allowedMentions: panel.allowedMentions,
    });
  } catch (err) {
    console.error(
      "[welcome] Interaction handler error:",
      err instanceof Error ? err.message : "Unknown error"
    );
    try {
      await interaction.editReply({
        content:
          "Something went wrong while updating that setting. Your existing saved configuration was not changed.",
      });
    } catch {
      // Ignore secondary reply errors
    }
  }
}
