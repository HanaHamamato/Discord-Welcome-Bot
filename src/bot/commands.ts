import {
  InteractionContextType,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";

export const setupCommand = new SlashCommandBuilder()
  .setName("setup")
  .setDescription("Configure server bot features")
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .setContexts(InteractionContextType.Guild)
  .addSubcommand((sub) =>
    sub
      .setName("welcome")
      .setDescription("Configure welcome messages, channels, embeds, and images")
  );

export const welcomeCommand = new SlashCommandBuilder()
  .setName("welcome")
  .setDescription("Manage and test your server welcome messages")
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .setContexts(InteractionContextType.Guild)
  .addSubcommand((sub) =>
    sub
      .setName("test")
      .setDescription("Send a test welcome message using your saved settings")
  );

export function getBotCommandsJson() {
  return [setupCommand.toJSON(), welcomeCommand.toJSON()];
}
