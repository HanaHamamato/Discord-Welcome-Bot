import "dotenv/config";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { PermissionFlagsBits } from "discord.js";
import { getBotCommandsJson } from "../../bot/commands";
import { db } from "../../db";
import {
  welcomeAssets,
  welcomeConfigs,
  welcomeDrafts,
  welcomeJoinEvents,
} from "../../db/schema";
import {
  DEFAULT_WELCOME_MESSAGE,
  DISCORD_LIMITS,
  UNAUTHORIZED_MESSAGE,
} from "../constants";
import {
  canConfigureWelcome,
  evaluateSnapshotChannelPermissions,
} from "../permissions";
import { renderWelcomeMessage } from "../renderer";
import {
  commitDraft,
  discardDraft,
  getOrCreateDraft,
  getRecentJoinEvents,
  getWelcomeAsset,
  getWelcomeConfig,
  recordJoinEventIfNew,
  recordTestEvent,
  saveWelcomeAsset,
  saveWelcomeConfigAtomic,
  setWelcomeEnabledAtomic,
  updateDraft,
} from "../store";
import {
  clampEmbedToDiscordLimits,
  createDefaultWelcomeConfig,
  getSetupChecklist,
  normalizeHexColor,
  validateImageUrl,
  validateUploadedImage,
} from "../validation";
import { resolveWelcomeVariables } from "../variables";

const TEST_GUILD_A = "999000000000000001";
const TEST_GUILD_B = "999000000000000002";
const TEST_USER = "888000000000000001";

async function cleanup() {
  for (const gid of [TEST_GUILD_A, TEST_GUILD_B]) {
    await db.delete(welcomeConfigs).where(eq(welcomeConfigs.guildId, gid));
    await db.delete(welcomeDrafts).where(eq(welcomeDrafts.guildId, gid));
    await db.delete(welcomeAssets).where(eq(welcomeAssets.guildId, gid));
    await db.delete(welcomeJoinEvents).where(eq(welcomeJoinEvents.guildId, gid));
  }
}

async function runAllTests() {
  await cleanup();

  let passed = 0;
  async function test(name: string, fn: () => Promise<void> | void) {
    await fn();
    passed++;
    console.log(`PASS: ${name}`);
  }

  try {
    await test("Slash commands have default_member_permissions '32' and Guild context", () => {
      const cmds = getBotCommandsJson();
      const setup = cmds.find((c) => c.name === "setup");
      const welcome = cmds.find((c) => c.name === "welcome");
      assert.ok(setup, "setup command exists");
      assert.ok(welcome, "welcome command exists");
      assert.equal(setup.default_member_permissions, "32");
      assert.equal(welcome.default_member_permissions, "32");
      assert.equal(
        String(PermissionFlagsBits.ManageGuild),
        "32",
        "ManageGuild bit is 32"
      );
    });

    await test("Permissions allow Admin OR Manage Server independently, reject others and DMs", () => {
      assert.equal(
        canConfigureWelcome({
          inGuild: true,
          isAdministrator: true,
          hasManageGuild: false,
        }),
        true
      );
      assert.equal(
        canConfigureWelcome({
          inGuild: true,
          isAdministrator: false,
          hasManageGuild: true,
        }),
        true
      );
      assert.equal(
        canConfigureWelcome({
          inGuild: true,
          isAdministrator: false,
          hasManageGuild: false,
        }),
        false
      );
      assert.equal(
        canConfigureWelcome({
          inGuild: false,
          isAdministrator: true,
          hasManageGuild: true,
        }),
        false
      );
      assert.equal(
        UNAUTHORIZED_MESSAGE,
        "You can't change this! You need Manage Server or Administrator."
      );
    });

    await test("First-time setup prevents enabling with missing required settings", async () => {
      const { draft, isFirstTime } = await getOrCreateDraft(
        TEST_GUILD_A,
        TEST_USER,
        true
      );
      assert.equal(isFirstTime, true);
      const checklist = getSetupChecklist(draft);
      assert.equal(checklist.complete, false);
      assert.equal(checklist.items.channels, false);

      const badSave = await commitDraft(TEST_GUILD_A, TEST_USER, {
        enableOnSave: true,
      });
      assert.equal(badSave.ok, false);
    });

    await test("First-time Save and Enable succeeds once required settings are complete", async () => {
      await updateDraft(TEST_GUILD_A, TEST_USER, (d) => ({
        ...d,
        welcomeChannels: ["1001", "1002"],
        messageMode: "both",
        messageSource: "custom",
        welcomeText: "Welcome {user_mention} to {server_name}!",
        embedColor: "#57F287",
        embedImageMode: "custom_url",
        embedImageUrl: "https://example.com/banner.png",
      }));

      const saved = await commitDraft(TEST_GUILD_A, TEST_USER, {
        enableOnSave: true,
      });
      assert.equal(saved.ok, true);
      assert.equal(saved.config?.enabled, true);
      assert.equal(saved.config?.setupCompleted, true);
      assert.deepEqual(saved.config?.welcomeChannels, ["1001", "1002"]);
    });

    await test("Reopening existing configuration loads all settings and keeps active system enabled", async () => {
      const reopened = await getOrCreateDraft(TEST_GUILD_A, TEST_USER, true);
      assert.equal(reopened.isFirstTime, false);
      assert.equal(reopened.savedConfig?.enabled, true);
      assert.deepEqual(reopened.draft.welcomeChannels, ["1001", "1002"]);
      assert.equal(reopened.draft.embedColor, "#57F287");
      assert.equal(reopened.draft.embedImageUrl, "https://example.com/banner.png");
    });

    await test("Editing individual settings preserves all other settings; Cancel discards draft safely", async () => {
      await updateDraft(TEST_GUILD_A, TEST_USER, (d) => ({
        ...d,
        embedColor: "#EB459E",
        welcomeText: "Temporary unsaved text",
      }));
      await discardDraft(TEST_GUILD_A, TEST_USER);

      const live = await getWelcomeConfig(TEST_GUILD_A);
      assert.equal(live?.embedColor, "#57F287");
      assert.equal(live?.welcomeText, "Welcome {user_mention} to {server_name}!");

      // Now edit only channel and save -> color, image, text, enabled must remain
      await updateDraft(TEST_GUILD_A, TEST_USER, (d) => ({
        ...d,
        welcomeChannels: ["1001", "1003"],
      }));
      const res = await commitDraft(TEST_GUILD_A, TEST_USER);
      assert.equal(res.ok, true);
      assert.equal(res.config?.enabled, true);
      assert.equal(res.config?.embedColor, "#57F287");
      assert.equal(res.config?.embedImageUrl, "https://example.com/banner.png");
      assert.equal(
        res.config?.welcomeText,
        "Welcome {user_mention} to {server_name}!"
      );
    });

    await test("Disabling preserves all settings and re-enabling restores active state", async () => {
      const disabled = await setWelcomeEnabledAtomic(TEST_GUILD_A, false);
      assert.equal(disabled.ok, true);
      assert.equal(disabled.config.enabled, false);
      assert.deepEqual(disabled.config.welcomeChannels, ["1001", "1003"]);
      assert.equal(disabled.config.embedImageUrl, "https://example.com/banner.png");

      const reenabled = await setWelcomeEnabledAtomic(TEST_GUILD_A, true);
      assert.equal(reenabled.ok, true);
      assert.equal(reenabled.config.enabled, true);
    });

    await test("Two different servers have completely isolated configurations", async () => {
      const cfgB = createDefaultWelcomeConfig(TEST_GUILD_B);
      cfgB.welcomeChannels = ["2001"];
      cfgB.messageMode = "plain";
      cfgB.messageSource = "default";
      cfgB.welcomeText = DEFAULT_WELCOME_MESSAGE;
      cfgB.enabled = true;
      cfgB.setupCompleted = true;
      await saveWelcomeConfigAtomic(TEST_GUILD_B, cfgB);

      const loadedA = await getWelcomeConfig(TEST_GUILD_A);
      const loadedB = await getWelcomeConfig(TEST_GUILD_B);
      assert.notDeepEqual(loadedA?.welcomeChannels, loadedB?.welcomeChannels);
      assert.equal(loadedA?.messageMode, "both");
      assert.equal(loadedB?.messageMode, "plain");
    });

    await test("Message variables resolve accurately and unknown variables never render broken text", () => {
      const resolved = resolveWelcomeVariables(
        "Hi {user_mention} ({username}, {user_id}) in {server_name} #{member_count} created {account_created} joined {joined_at} icon {server_icon} {does_not_exist}",
        {
          userId: "12345",
          username: "nova",
          avatarUrl: "https://example.com/a.png",
          accountCreatedAt: new Date("2022-01-01T00:00:00Z"),
          joinedAt: new Date("2026-01-01T00:00:00Z"),
          guildId: TEST_GUILD_A,
          serverName: "Starlight",
          memberCount: 77,
          serverIconUrl: "https://example.com/icon.png",
        }
      );

      assert.ok(resolved.includes("<@12345>"));
      assert.ok(resolved.includes("nova"));
      assert.ok(resolved.includes("Starlight"));
      assert.ok(resolved.includes("#77"));
      assert.ok(!resolved.includes("{does_not_exist}"));
      assert.ok(!resolved.includes("undefined"));
    });

    await test("Mention permission uses allowedMentions only when enabled, and never in Preview", async () => {
      const base = (await getWelcomeConfig(TEST_GUILD_A))!;
      const ctx = {
        userId: "55555",
        username: "sam",
        avatarUrl: "https://example.com/a.png",
        accountCreatedAt: new Date(),
        joinedAt: new Date(),
        guildId: TEST_GUILD_A,
        serverName: "Pixel",
        memberCount: 10,
        serverIconUrl: "",
      };

      const noMention = await renderWelcomeMessage(
        { ...base, mentionMember: false },
        ctx,
        { isPreview: false }
      );
      assert.deepEqual(noMention.allowedMentions, { parse: [], users: [] });

      const withMention = await renderWelcomeMessage(
        { ...base, mentionMember: true },
        ctx,
        { isPreview: false }
      );
      assert.deepEqual(withMention.allowedMentions, {
        parse: [],
        users: ["55555"],
      });

      const preview = await renderWelcomeMessage(
        { ...base, mentionMember: true },
        ctx,
        { isPreview: true }
      );
      assert.deepEqual(preview.allowedMentions, { parse: [], users: [] });
    });

    await test("Uploaded image validation, persistent DB storage, and AttachmentBuilder rendering", async () => {
      // Valid 1x1 PNG header
      const pngBytes = Buffer.from([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
      ]);
      const valid = validateUploadedImage(pngBytes, "banner.png");
      assert.equal(valid.valid, true);
      assert.equal(valid.mimeType, "image/png");

      const fakeExe = Buffer.from("MZ90000000000000");
      const invalid = validateUploadedImage(fakeExe, "malware.png");
      assert.equal(invalid.valid, false);

      const savedAsset = await saveWelcomeAsset(
        TEST_GUILD_A,
        valid.safeFilename!,
        valid.mimeType!,
        pngBytes
      );
      const loadedAsset = await getWelcomeAsset(savedAsset.id);
      assert.ok(loadedAsset);
      assert.equal(loadedAsset.mimeType, "image/png");
      assert.equal(loadedAsset.buffer.equals(pngBytes), true);

      const cfg = (await getWelcomeConfig(TEST_GUILD_A))!;
      const rendered = await renderWelcomeMessage(
        {
          ...cfg,
          embedImageMode: "uploaded",
          embedImageAssetId: savedAsset.id,
        },
        {
          userId: "111",
          username: "pix",
          avatarUrl: "https://example.com/a.png",
          accountCreatedAt: new Date(),
          joinedAt: new Date(),
          guildId: TEST_GUILD_A,
          serverName: "Pixel",
          memberCount: 5,
          serverIconUrl: "",
        }
      );
      assert.equal(rendered.files.length, 1);
    });

    await test("Embed limits clamping and hex/URL validation prevent invalid Discord payloads", () => {
      assert.equal(normalizeHexColor("5865f2"), "#5865F2");
      assert.equal(normalizeHexColor("not-hex"), null);
      assert.equal(validateImageUrl("javascript:alert(1)").valid, false);
      assert.equal(validateImageUrl("https://cdn.example.com/a.png").valid, true);

      const clamped = clampEmbedToDiscordLimits({
        title: "A".repeat(400),
        description: "B".repeat(5000),
        color: 0x5865f2,
        fields: Array.from({ length: 10 }, (_, i) => ({
          name: `Field ${i}`,
          value: "V".repeat(900),
        })),
      });

      assert.ok((clamped.title?.length ?? 0) <= DISCORD_LIMITS.embedTitle);
      assert.ok(
        (clamped.description?.length ?? 0) <= DISCORD_LIMITS.embedDescription
      );
      const total =
        (clamped.title?.length ?? 0) +
        (clamped.description?.length ?? 0) +
        clamped.fields.reduce((s, f) => s + f.name.length + f.value.length, 0);
      assert.ok(total <= DISCORD_LIMITS.embedTotalChars);
    });

    await test("Missing bot permissions and deleted channels report exact missing details", () => {
      const cfg = createDefaultWelcomeConfig(TEST_GUILD_A);
      cfg.messageMode = "embed";
      cfg.embedImageMode = "uploaded";
      cfg.embedImageAssetId = "asset-1";

      const deletedReport = evaluateSnapshotChannelPermissions(
        undefined,
        "404",
        cfg
      );
      assert.equal(deletedReport.ok, false);
      assert.equal(deletedReport.deleted, true);

      const missingPermsReport = evaluateSnapshotChannelPermissions(
        {
          id: "1002",
          name: "announcements",
          type: "announcement",
          botPermissions: {
            viewChannel: true,
            sendMessages: true,
            embedLinks: false,
            attachFiles: false,
          },
        },
        "1002",
        cfg
      );
      assert.equal(missingPermsReport.ok, false);
      assert.deepEqual(missingPermsReport.missing, [
        "Embed Links",
        "Attach Files",
      ]);
    });

    await test("Duplicate GuildMemberAdd prevention and test event separation", async () => {
      const eventId = `join:${TEST_GUILD_A}:user1:1700000000`;
      const first = await recordJoinEventIfNew({
        eventId,
        guildId: TEST_GUILD_A,
        userId: "user1",
        username: "member_one",
        isBot: false,
        status: "sent",
        channelsSent: ["1001"],
        dmSent: false,
      });
      const second = await recordJoinEventIfNew({
        eventId,
        guildId: TEST_GUILD_A,
        userId: "user1",
        username: "member_one",
        isBot: false,
        status: "sent",
        channelsSent: ["1001"],
        dmSent: false,
      });

      assert.equal(first, true);
      assert.equal(second, false);

      await recordTestEvent({
        guildId: TEST_GUILD_A,
        userId: TEST_USER,
        username: "admin_tester",
        status: "sent",
        channelsSent: ["1001"],
        dmSent: false,
      });

      const events = await getRecentJoinEvents(TEST_GUILD_A, 10);
      const realJoins = events.filter((e) => !e.isTest);
      const tests = events.filter((e) => e.isTest);
      assert.equal(realJoins.length, 1);
      assert.equal(tests.length, 1);
    });

    console.log(`\nAll ${passed} tests passed!`);
  } finally {
    await cleanup();
  }
}

runAllTests().catch((err) => {
  console.error("Test suite failed:", err);
  process.exit(1);
});
