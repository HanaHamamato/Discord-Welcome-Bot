import "dotenv/config";
import { startDiscordBot } from "./client";

async function main() {
  if (!process.env.DISCORD_BOT_TOKEN) {
    console.error(
      "[welcome-bot] Missing DISCORD_BOT_TOKEN in environment. Set DISCORD_BOT_TOKEN and try again."
    );
    process.exit(1);
  }
  await startDiscordBot();
}

main().catch((err) => {
  console.error(
    "[welcome-bot] Fatal startup error:",
    err instanceof Error ? err.message : "Unknown error"
  );
  process.exit(1);
});
