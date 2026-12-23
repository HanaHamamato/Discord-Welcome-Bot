export interface WelcomeMemberContext {
  userId: string;
  username: string;
  displayName?: string;
  avatarUrl: string;
  accountCreatedAt: Date;
  joinedAt: Date;
  guildId: string;
  serverName: string;
  memberCount: number;
  serverIconUrl: string;
  isBot?: boolean;
}

export interface ResolveVariableOptions {
  forWebPreview?: boolean;
}

function formatDiscordTimestamp(date: Date, style: "D" | "F"): string {
  const unix = Math.floor(date.getTime() / 1000);
  return `<t:${unix}:${style}>`;
}

function formatWebDate(date: Date): string {
  return date.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function resolveWelcomeVariables(
  template: string,
  context: WelcomeMemberContext,
  options?: ResolveVariableOptions
): string {
  if (!template) return "";

  const accountCreated = options?.forWebPreview
    ? formatWebDate(context.accountCreatedAt)
    : formatDiscordTimestamp(context.accountCreatedAt, "D");

  const joinedAt = options?.forWebPreview
    ? formatWebDate(context.joinedAt)
    : formatDiscordTimestamp(context.joinedAt, "F");

  const replacements: Record<string, string> = {
    user_mention: `<@${context.userId}>`,
    username: context.username || "New Member",
    user_id: context.userId,
    server_name: context.serverName || "this server",
    member_count: String(Math.max(0, context.memberCount)),
    account_created: accountCreated,
    joined_at: joinedAt,
    server_icon: context.serverIconUrl || "",
  };

  // Replace known tokens and safely strip unknown {variable_name} tokens
  // so broken placeholders or "undefined" never appear in the welcome message.
  const replaced = template.replace(/\{([a-zA-Z0-9_]+)\}/g, (_match, key: string) => {
    const normalizedKey = key.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(replacements, normalizedKey)) {
      return replacements[normalizedKey];
    }
    return "";
  });

  // Clean up redundant spaces left by removed unknown tokens while preserving newlines.
  return replaced
    .split("\n")
    .map((line) => line.replace(/ {2,}/g, " ").trimEnd())
    .join("\n")
    .trim();
}
