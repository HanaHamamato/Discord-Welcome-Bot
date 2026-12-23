import {
  ActionRowBuilder,
  FileUploadBuilder,
  LabelBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} from "discord.js";
import type { WelcomeConfigData } from "@/db/schema";

export type ImageSlot = "embed_image" | "embed_thumbnail" | "plain_image";

export function buildCustomMessageModal(config: WelcomeConfigData): ModalBuilder {
  const modal = new ModalBuilder()
    .setCustomId("wcfg:modal:custom_msg")
    .setTitle("Edit Welcome Message");

  const input = new TextInputBuilder()
    .setCustomId("welcome_text")
    .setLabel("Welcome message content")
    .setStyle(TextInputStyle.Paragraph)
    .setPlaceholder(
      "Hey {user_mention}, welcome to {server_name}! Glad you're here."
    )
    .setRequired(true)
    .setMaxLength(1800)
    .setValue(config.welcomeText || "");

  modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));
  return modal;
}

export function buildVariationModal(
  index: number,
  currentValue: string
): ModalBuilder {
  const modal = new ModalBuilder()
    .setCustomId(`wcfg:modal:variation:${index}`)
    .setTitle(`Message Variation #${index + 1}`);

  const input = new TextInputBuilder()
    .setCustomId("variation_text")
    .setLabel("Variation message (leave empty to remove)")
    .setStyle(TextInputStyle.Paragraph)
    .setPlaceholder("Welcome {user_mention}! You are member #{member_count}.")
    .setRequired(false)
    .setMaxLength(1800)
    .setValue(currentValue || "");

  modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));
  return modal;
}

export function buildEmbedTextModal(config: WelcomeConfigData): ModalBuilder {
  const modal = new ModalBuilder()
    .setCustomId("wcfg:modal:embed_text")
    .setTitle("Customize Embed Text");

  const titleInput = new TextInputBuilder()
    .setCustomId("embed_title")
    .setLabel("Embed Title (optional)")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder("Welcome to {server_name}!")
    .setRequired(false)
    .setMaxLength(256)
    .setValue(config.embedTitle || "");

  const descInput = new TextInputBuilder()
    .setCustomId("embed_description")
    .setLabel("Embed Description (optional)")
    .setStyle(TextInputStyle.Paragraph)
    .setPlaceholder("Say hello to {user_mention}!")
    .setRequired(false)
    .setMaxLength(3500)
    .setValue(config.embedDescription || "");

  modal.addComponents(
    new ActionRowBuilder<TextInputBuilder>().addComponents(titleInput),
    new ActionRowBuilder<TextInputBuilder>().addComponents(descInput)
  );
  return modal;
}

export function buildEmbedAuthorFooterModal(
  config: WelcomeConfigData
): ModalBuilder {
  const modal = new ModalBuilder()
    .setCustomId("wcfg:modal:embed_author_footer")
    .setTitle("Author and Footer Settings");

  const authorName = new TextInputBuilder()
    .setCustomId("author_name")
    .setLabel("Author Name (optional)")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder("{server_name}")
    .setRequired(false)
    .setMaxLength(256)
    .setValue(config.embedAuthorName || "");

  const authorIcon = new TextInputBuilder()
    .setCustomId("author_icon_url")
    .setLabel("Author Icon (URL, 'member', 'server', or empty)")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder("member, server, or https://...")
    .setRequired(false)
    .setMaxLength(500)
    .setValue(
      config.embedAuthorIconMode === "member_avatar"
        ? "member"
        : config.embedAuthorIconMode === "server_icon"
          ? "server"
          : config.embedAuthorIconUrl || ""
    );

  const footerText = new TextInputBuilder()
    .setCustomId("footer_text")
    .setLabel("Footer Text (optional)")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder("Member #{member_count}")
    .setRequired(false)
    .setMaxLength(500)
    .setValue(config.embedFooterText || "");

  const footerIcon = new TextInputBuilder()
    .setCustomId("footer_icon_url")
    .setLabel("Footer Icon (URL, 'member', 'server', or empty)")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder("member, server, or https://...")
    .setRequired(false)
    .setMaxLength(500)
    .setValue(
      config.embedFooterIconMode === "member_avatar"
        ? "member"
        : config.embedFooterIconMode === "server_icon"
          ? "server"
          : config.embedFooterIconUrl || ""
    );

  modal.addComponents(
    new ActionRowBuilder<TextInputBuilder>().addComponents(authorName),
    new ActionRowBuilder<TextInputBuilder>().addComponents(authorIcon),
    new ActionRowBuilder<TextInputBuilder>().addComponents(footerText),
    new ActionRowBuilder<TextInputBuilder>().addComponents(footerIcon)
  );
  return modal;
}

export function buildHexColorModal(config: WelcomeConfigData): ModalBuilder {
  const modal = new ModalBuilder()
    .setCustomId("wcfg:modal:embed_color")
    .setTitle("Custom Embed Color");

  const colorInput = new TextInputBuilder()
    .setCustomId("embed_color")
    .setLabel("Hex Color Code (e.g. #5865F2)")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder("#5865F2")
    .setRequired(true)
    .setMinLength(6)
    .setMaxLength(7)
    .setValue(config.embedColor || "#5865F2");

  modal.addComponents(
    new ActionRowBuilder<TextInputBuilder>().addComponents(colorInput)
  );
  return modal;
}

export function buildEmbedFieldModal(
  index: number,
  current?: { name: string; value: string; inline?: boolean }
): ModalBuilder {
  const modal = new ModalBuilder()
    .setCustomId(`wcfg:modal:embed_field:${index}`)
    .setTitle(`Embed Field #${index + 1}`);

  const nameInput = new TextInputBuilder()
    .setCustomId("field_name")
    .setLabel("Field Title (leave blank to remove field)")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder("Rules & Info")
    .setRequired(false)
    .setMaxLength(256)
    .setValue(current?.name || "");

  const valueInput = new TextInputBuilder()
    .setCustomId("field_value")
    .setLabel("Field Value")
    .setStyle(TextInputStyle.Paragraph)
    .setPlaceholder("Check out #rules and grab your roles!")
    .setRequired(false)
    .setMaxLength(1024)
    .setValue(current?.value || "");

  const inlineInput = new TextInputBuilder()
    .setCustomId("field_inline")
    .setLabel("Display inline? (yes or no)")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder("yes")
    .setRequired(false)
    .setMaxLength(5)
    .setValue(current?.inline ? "yes" : "no");

  modal.addComponents(
    new ActionRowBuilder<TextInputBuilder>().addComponents(nameInput),
    new ActionRowBuilder<TextInputBuilder>().addComponents(valueInput),
    new ActionRowBuilder<TextInputBuilder>().addComponents(inlineInput)
  );
  return modal;
}

export function buildImageUrlModal(
  slot: ImageSlot,
  currentUrl: string
): ModalBuilder {
  const labelMap: Record<ImageSlot, string> = {
    embed_image: "Main Banner Image URL",
    embed_thumbnail: "Embed Thumbnail Image URL",
    plain_image: "Plain Message Image URL",
  };

  const modal = new ModalBuilder()
    .setCustomId(`wcfg:modal:image_url:${slot}`)
    .setTitle("Set Welcome Image URL");

  const urlInput = new TextInputBuilder()
    .setCustomId("image_url")
    .setLabel(labelMap[slot])
    .setStyle(TextInputStyle.Short)
    .setPlaceholder("https://example.com/welcome-banner.png")
    .setRequired(true)
    .setMaxLength(2000)
    .setValue(currentUrl || "");

  modal.addComponents(
    new ActionRowBuilder<TextInputBuilder>().addComponents(urlInput)
  );
  return modal;
}

export function buildImageUploadModal(slot: ImageSlot): ModalBuilder {
  const titleMap: Record<ImageSlot, string> = {
    embed_image: "Upload Welcome Banner",
    embed_thumbnail: "Upload Embed Thumbnail",
    plain_image: "Upload Welcome Image",
  };

  const modal = new ModalBuilder()
    .setCustomId(`wcfg:modal:image_upload:${slot}`)
    .setTitle(titleMap[slot]);

  const fileUpload = new FileUploadBuilder()
    .setCustomId("welcome_image_file")
    .setFileTypes("image")
    .setMinValues(1)
    .setMaxValues(1)
    .setRequired(true);

  const label = new LabelBuilder()
    .setLabel("Choose an image file")
    .setDescription("Supports PNG, JPG, JPEG, GIF, and WebP up to 8 MB.")
    .setFileUploadComponent(fileUpload);

  modal.addLabelComponents(label);
  return modal;
}

export function buildDmMessageModal(config: WelcomeConfigData): ModalBuilder {
  const modal = new ModalBuilder()
    .setCustomId("wcfg:modal:dm_message")
    .setTitle("Private Welcome DM Message");

  const input = new TextInputBuilder()
    .setCustomId("dm_message")
    .setLabel("DM text (leave blank to reuse main message)")
    .setStyle(TextInputStyle.Paragraph)
    .setPlaceholder("Hey {username}, thanks for joining {server_name}!")
    .setRequired(false)
    .setMaxLength(1800)
    .setValue(config.dmMessage || "");

  modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));
  return modal;
}
