export const DEFAULT_WELCOME_MESSAGE =
  "Hey {user_mention}, welcome to {server_name}! We're glad you're here. Check out the channels and have fun!";

export const DEFAULT_EMBED_TITLE = "Welcome to {server_name}!";

export const UNAUTHORIZED_MESSAGE =
  "You can't change this! You need Manage Server or Administrator.";

export const MAX_UPLOAD_SIZE_BYTES = 8 * 1024 * 1024; // 8 MB

export const ALLOWED_IMAGE_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
] as const;

export const MAX_VARIATIONS = 5;
export const MAX_EMBED_FIELDS = 5;

export const DISCORD_LIMITS = {
  content: 2000,
  embedTitle: 256,
  embedDescription: 4096,
  embedFields: 25,
  embedFieldName: 256,
  embedFieldValue: 1024,
  embedFooterText: 2048,
  embedAuthorName: 256,
  embedTotalChars: 6000,
} as const;

export const SUPPORTED_VARIABLES = [
  { token: "{user_mention}", description: "Mentions the new member" },
  { token: "{username}", description: "Member's username" },
  { token: "{user_id}", description: "Member's Discord user ID" },
  { token: "{server_name}", description: "Name of this server" },
  { token: "{member_count}", description: "Current server member count" },
  { token: "{account_created}", description: "When the member created their account" },
  { token: "{joined_at}", description: "When the member joined the server" },
  { token: "{server_icon}", description: "URL of the server's icon" },
] as const;

export const COLOR_PRESETS = [
  { label: "Discord Blurple", value: "#5865F2", description: "Classic Discord blue-purple" },
  { label: "Emerald Green", value: "#57F287", description: "Fresh green accent" },
  { label: "Sunny Yellow", value: "#FEE75C", description: "Warm golden yellow" },
  { label: "Vibrant Pink", value: "#EB459E", description: "Bright fuchsia accent" },
  { label: "Crimson Red", value: "#ED4245", description: "Bold red accent" },
  { label: "Sky Cyan", value: "#00B0F4", description: "Clean bright cyan" },
  { label: "Warm Gold", value: "#F1C40F", description: "Rich gold accent" },
  { label: "Slate Dark", value: "#2B2D31", description: "Subtle dark Discord tone" },
] as const;
