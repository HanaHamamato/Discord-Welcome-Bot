import {
  ChannelType,
  Client,
  Events,
  GatewayIntentBits,
  PermissionFlagsBits,
  REST,
  Routes,
  type Guild,
} from "discord.js";
import type { GuildChannelSnapshot } from "@/db/schema";
import { upsertGuildProfile } from "@/welcome/store";
import { getBotCommandsJson } from "./commands";
import { handleDiscordInteraction } from "./interactions";
import { handleGuildMemberAdd } from "./welcomeHandler";

export interface BotRuntimeStatus {
  configured: boolean;
  connected: boolean;
  username: string | null;
  guildCount: number;
  intents: string[];
  commandsRegistered: boolean;
  lastError: string | null;
}

const globalForBot = globalThis as typeof globalThis & {
  __discordWelcomeClient?: Client;
  __discordBotStatus?: BotRuntimeStatus;
  __discordBotStarting?: Promise<void>;
};

function initStatus(): BotRuntimeStatus {
  if (!globalForBot.__discordBotStatus) {
    globalForBot.__discordBotStatus = {
      configured: Boolean(process.env.DISCORD_BOT_TOKEN),
      connected: false,
      username: null,
      guildCount: 0,
      intents: ["Guilds", "GuildMembers"],
      commandsRegistered: false,
      lastError: null,
    };
  }
  return globalForBot.__discordBotStatus;
}

export function getBotRuntimeStatus(): BotRuntimeStatus {
  const status = initStatus();
  status.configured = Boolean(process.env.DISCORD_BOT_TOKEN);
  const client = globalForBot.__discordWelcomeClient;
  if (client && client.isReady()) {
    status.connected = true;
    status.username = client.user.tag;
    status.guildCount = client.guilds.cache.size;
  }
  return { ...status };
}

export function getActiveDiscordClient(): Client | null {
  const client = globalForBot.__discordWelcomeClient;
  if (client && client.isReady()) return client;
  return null;
}

async function syncGuildProfile(guild: Guild, botUserId: string): Promise<void> {
  try {
    const channels = await guild.channels.fetch();
    const snapshots: GuildChannelSnapshot[] = [];

    for (const ch of channels.values()) {
      if (!ch) continue;
      if (
        ch.type !== ChannelType.GuildText &&
        ch.type !== ChannelType.GuildAnnouncement
      ) {
        continue;
      }
      const perms = ch.permissionsFor(botUserId);
      snapshots.push({
        id: ch.id,
        name: ch.name,
        type: ch.type === ChannelType.GuildAnnouncement ? "announcement" : "text",
        botPermissions: {
          viewChannel: Boolean(perms?.has(PermissionFlagsBits.ViewChannel)),
          sendMessages: Boolean(perms?.has(PermissionFlagsBits.SendMessages)),
          embedLinks: Boolean(perms?.has(PermissionFlagsBits.EmbedLinks)),
          attachFiles: Boolean(perms?.has(PermissionFlagsBits.AttachFiles)),
        },
      });
    }

    await upsertGuildProfile({
      guildId: guild.id,
      name: guild.name,
      iconUrl: guild.iconURL({ size: 256 }) ?? "",
      memberCount: guild.memberCount,
      channels: snapshots,
    });
  } catch {
    // Non-fatal profile sync failure
  }
}

export async function registerBotSlashCommands(
  token: string,
  applicationId: string
): Promise<boolean> {
  const status = initStatus();
  try {
    const rest = new REST({ version: "10" }).setToken(token);
    await rest.put(Routes.applicationCommands(applicationId), {
      body: getBotCommandsJson(),
    });
    status.commandsRegistered = true;
    return true;
  } catch (err) {
    status.lastError =
      err instanceof Error ? err.message : "Failed to register slash commands";
    return false;
  }
}

export async function startDiscordBot(): Promise<void> {
  const token = process.env.DISCORD_BOT_TOKEN?.trim();
  const status = initStatus();
  status.configured = Boolean(token);

  if (!token) {
    return;
  }

  if (globalForBot.__discordWelcomeClient?.isReady()) {
    return;
  }

  if (globalForBot.__discordBotStarting) {
    return globalForBot.__discordBotStarting;
  }

  globalForBot.__discordBotStarting = (async () => {
    const client = new Client({
      intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers],
    });

    client.once(Events.ClientReady, async (readyClient) => {
      status.connected = true;
      status.username = readyClient.user.tag;
      status.guildCount = readyClient.guilds.cache.size;
      status.lastError = null;

      console.log(
        `[welcome-bot] Logged in as ${readyClient.user.tag} across ${readyClient.guilds.cache.size} server(s).`
      );

      const appId =
        process.env.DISCORD_CLIENT_ID?.trim() || readyClient.application.id;
      if (appId) {
        await registerBotSlashCommands(token, appId);
      }

      for (const guild of readyClient.guilds.cache.values()) {
        await syncGuildProfile(guild, readyClient.user.id);
      }
    });

    client.on(Events.GuildCreate, async (guild) => {
      status.guildCount = client.guilds.cache.size;
      if (client.user) {
        await syncGuildProfile(guild, client.user.id);
      }
    });

    client.on(Events.InteractionCreate, async (interaction) => {
      await handleDiscordInteraction(interaction);
    });

    client.on(Events.GuildMemberAdd, async (member) => {
      await handleGuildMemberAdd(member);
    });

    client.on(Events.Error, (err) => {
      status.lastError = err.message;
      console.error("[welcome-bot] Discord client error:", err.message);
    });

    try {
      await client.login(token);
      globalForBot.__discordWelcomeClient = client;
    } catch (err) {
      status.connected = false;
      status.lastError =
        err instanceof Error ? err.message : "Failed to connect to Discord";
      console.error("[welcome-bot] Login failed:", status.lastError);
    }
  })();

  return globalForBot.__discordBotStarting;
}
