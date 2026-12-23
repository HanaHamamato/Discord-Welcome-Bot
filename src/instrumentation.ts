export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    if (process.env.DISCORD_BOT_TOKEN?.trim()) {
      const { startDiscordBot } = await import("./bot/client");
      void startDiscordBot();
    }
  }
}
