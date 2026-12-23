import { getActiveDiscordClient } from "@/bot/client";
import { sendTestWelcomeForMember } from "@/bot/welcomeHandler";
import type { GuildChannelSnapshot, WelcomeConfigData } from "@/db/schema";
import { UNAUTHORIZED_MESSAGE } from "@/welcome/constants";
import {
  canConfigureWelcome,
  evaluateSnapshotChannelPermissions,
} from "@/welcome/permissions";
import { renderWelcomeDm, renderWelcomeMessage } from "@/welcome/renderer";
import {
  commitDraft,
  discardDraft,
  getGuildProfile,
  getOrCreateDraft,
  getRecentJoinEvents,
  getWelcomeConfig,
  recordJoinEventIfNew,
  recordTestEvent,
  setWelcomeEnabledAtomic,
  updateDraft,
  updateJoinEventResult,
  upsertGuildProfile,
} from "@/welcome/store";
import {
  getSetupChecklist,
  normalizeHexColor,
  validateImageUrl,
} from "@/welcome/validation";
import type { WelcomeMemberContext } from "@/welcome/variables";

export const dynamic = "force-dynamic";

interface ActionRequestBody {
  action: string;
  userId?: string;
  actor?: {
    inGuild?: boolean;
    isAdministrator?: boolean;
    hasManageGuild?: boolean;
  };
  patch?: Partial<WelcomeConfigData>;
  channelId?: string;
  channelState?: {
    deleted?: boolean;
    viewChannel?: boolean;
    sendMessages?: boolean;
    embedLinks?: boolean;
    attachFiles?: boolean;
  };
  simulation?: {
    memberId?: string;
    username?: string;
    isBot?: boolean;
    dmClosed?: boolean;
    eventId?: string;
    useSaved?: boolean;
  };
}

export async function POST(
  request: Request,
  context: { params: Promise<{ guildId: string }> }
) {
  try {
    const { guildId } = await context.params;
    const body = (await request.json()) as ActionRequestBody;
    const userId = body.userId || "900000000000000001";

    const profile = await getGuildProfile(guildId);
    if (!profile) {
      return Response.json(
        { ok: false, error: "Server not found." },
        { status: 404 }
      );
    }

    const inGuild = body.actor?.inGuild ?? true;
    const isAdministrator = Boolean(body.actor?.isAdministrator);
    const hasManageGuild = Boolean(body.actor?.hasManageGuild);

    // Real GuildMemberAdd simulation is a Gateway event rather than an admin click,
    // so simulate_join does not require admin permissions from the joining member.
    if (body.action !== "simulate_join") {
      if (!inGuild) {
        return Response.json(
          {
            ok: false,
            error: "This command can only be used inside a server, not in DMs.",
          },
          { status: 403 }
        );
      }
      if (
        !canConfigureWelcome({
          inGuild,
          isAdministrator,
          hasManageGuild,
        })
      ) {
        return Response.json(
          { ok: false, error: UNAUTHORIZED_MESSAGE },
          { status: 403 }
        );
      }
    }

    let notice = "";
    let deliveredMessages: Array<{
      channelId: string;
      channelName: string;
      content?: string;
      embed?: unknown;
      plainAttachmentUrl?: string;
      mentionsMember: boolean;
    }> = [];
    let dmPreview: { sent: boolean; content?: string; error?: string } | null =
      null;

    if (body.action === "open_panel") {
      await getOrCreateDraft(guildId, userId, true);
      notice = "Loaded your welcome configuration.";
    } else if (body.action === "update_draft") {
      const patch = body.patch ?? {};
      if (patch.embedColor !== undefined) {
        const hex = normalizeHexColor(patch.embedColor);
        if (!hex) {
          return Response.json(
            {
              ok: false,
              error: "Invalid hex color. Try something like #5865F2.",
            },
            { status: 400 }
          );
        }
        patch.embedColor = hex;
      }

      for (const urlField of [
        "embedImageUrl",
        "embedThumbnailUrl",
        "plainImageUrl",
        "embedAuthorIconUrl",
        "embedFooterIconUrl",
      ] as const) {
        const val = patch[urlField];
        if (typeof val === "string" && val.trim().length > 0) {
          const check = validateImageUrl(val);
          if (!check.valid) {
            return Response.json(
              { ok: false, error: check.error ?? "Invalid image URL." },
              { status: 400 }
            );
          }
          patch[urlField] = check.url;
        }
      }

      await updateDraft(guildId, userId, (current) => ({
        ...current,
        ...patch,
      }));
      notice = "Updated draft setting.";
    } else if (body.action === "save" || body.action === "save_and_enable") {
      const enableOnSave = body.action === "save_and_enable" ? true : undefined;
      const result = await commitDraft(guildId, userId, { enableOnSave });
      if (!result.ok) {
        return Response.json(
          { ok: false, error: result.error ?? "Missing required settings." },
          { status: 400 }
        );
      }
      await getOrCreateDraft(guildId, userId, true);
      notice =
        body.action === "save_and_enable"
          ? "Your changes have been saved and the welcome system is now active!"
          : "Your changes have been saved!";
    } else if (body.action === "enable" || body.action === "disable") {
      const wantEnable = body.action === "enable";
      const toggled = await setWelcomeEnabledAtomic(guildId, wantEnable);
      if (!toggled.ok) {
        return Response.json(
          { ok: false, error: toggled.error ?? "Cannot toggle status." },
          { status: 400 }
        );
      }
      await updateDraft(guildId, userId, (d) => ({ ...d, enabled: wantEnable }));
      notice = wantEnable
        ? "Welcome system enabled!"
        : "Welcome system disabled. All your settings were preserved.";
    } else if (body.action === "cancel") {
      await discardDraft(guildId, userId);
      await getOrCreateDraft(guildId, userId, true);
      notice =
        "Discarded unsaved changes. Your saved welcome settings were not changed.";
    } else if (body.action === "update_channel_state") {
      if (!body.channelId || !body.channelState) {
        return Response.json(
          { ok: false, error: "Channel ID and state are required." },
          { status: 400 }
        );
      }
      const nextChannels: GuildChannelSnapshot[] = profile.channels.map((ch) => {
        if (ch.id !== body.channelId) return ch;
        return {
          ...ch,
          deleted:
            body.channelState?.deleted !== undefined
              ? body.channelState.deleted
              : ch.deleted,
          botPermissions: {
            viewChannel:
              body.channelState?.viewChannel ?? ch.botPermissions.viewChannel,
            sendMessages:
              body.channelState?.sendMessages ?? ch.botPermissions.sendMessages,
            embedLinks:
              body.channelState?.embedLinks ?? ch.botPermissions.embedLinks,
            attachFiles:
              body.channelState?.attachFiles ?? ch.botPermissions.attachFiles,
          },
        };
      });
      await upsertGuildProfile({
        guildId: profile.guildId,
        name: profile.name,
        iconUrl: profile.iconUrl,
        memberCount: profile.memberCount,
        channels: nextChannels,
      });
      notice = "Updated channel simulation state.";
    } else if (body.action === "send_test") {
      const useSaved = body.simulation?.useSaved ?? false;
      const configToTest = useSaved
        ? await getWelcomeConfig(guildId)
        : (await getOrCreateDraft(guildId, userId)).draft;

      if (!configToTest || (useSaved && !configToTest.setupCompleted)) {
        return Response.json(
          {
            ok: false,
            error:
              "This server hasn't saved a welcome configuration yet. Complete setup first!",
          },
          { status: 400 }
        );
      }

      if (configToTest.welcomeChannels.length === 0) {
        return Response.json(
          {
            ok: false,
            error: "Pick at least one welcome channel before sending a test.",
          },
          { status: 400 }
        );
      }

      // If connected to a real Discord Gateway client that is in this guild, send live!
      const liveClient = getActiveDiscordClient();
      const liveGuild = liveClient?.guilds.cache.get(guildId);
      if (liveGuild) {
        const member = await liveGuild.members
          .fetch(userId)
          .catch(() => liveGuild.members.me);
        if (member) {
          const liveReport = await sendTestWelcomeForMember({
            guild: liveGuild,
            member,
            config: configToTest,
          });
          notice =
            liveReport.channelsSent.length > 0
              ? `Sent real Discord test to ${liveReport.channelsSent.length} channel(s)!`
              : `Discord test failed: ${liveReport.channelIssues.join("; ")}`;
        }
      } else {
        const channelMap = new Map(profile.channels.map((c) => [c.id, c]));
        const sentIds: string[] = [];
        const issues: string[] = [];

        const testContext: WelcomeMemberContext = {
          userId,
          username: body.simulation?.username || "alex_gamer",
          displayName: body.simulation?.username || "Alex",
          avatarUrl: "https://cdn.discordapp.com/embed/avatars/2.png",
          accountCreatedAt: new Date(Date.now() - 1000 * 60 * 60 * 24 * 365),
          joinedAt: new Date(),
          guildId: profile.guildId,
          serverName: profile.name,
          memberCount: profile.memberCount,
          serverIconUrl: profile.iconUrl,
          isBot: false,
        };

        for (const chId of configToTest.welcomeChannels) {
          const snap = channelMap.get(chId);
          const permReport = evaluateSnapshotChannelPermissions(
            snap,
            chId,
            configToTest
          );
          if (!permReport.ok) {
            issues.push(
              `${permReport.channelName}: ${permReport.missing.join(", ")}`
            );
            continue;
          }

          const rendered = await renderWelcomeMessage(
            configToTest,
            testContext,
            {
              isPreview: false,
              forWebPreview: true,
            }
          );

          sentIds.push(chId);
          deliveredMessages.push({
            channelId: chId,
            channelName: snap?.name ?? chId,
            content: rendered.webPreview.content,
            embed: rendered.webPreview.embed,
            plainAttachmentUrl: rendered.webPreview.plainAttachmentUrl,
            mentionsMember: rendered.webPreview.mentionsMember,
          });
        }

        const status =
          sentIds.length === configToTest.welcomeChannels.length &&
          sentIds.length > 0
            ? "sent"
            : sentIds.length > 0
              ? "partial"
              : "failed";

        await recordTestEvent({
          guildId,
          userId,
          username: testContext.username,
          status,
          channelsSent: sentIds,
          dmSent: false,
          errorSummary: issues.length > 0 ? issues.join(" | ") : null,
        });

        notice =
          sentIds.length > 0 && issues.length === 0
            ? `Test message sent to ${sentIds.length} channel(s)! (Not counted as a member join)`
            : sentIds.length > 0
              ? `Sent to ${sentIds.length} channel(s), with issues: ${issues.join("; ")}`
              : `Could not send test: ${issues.join("; ")}`;
      }
    } else if (body.action === "simulate_join") {
      const memberId = body.simulation?.memberId || `700${Date.now()}`;
      const username = body.simulation?.username?.trim() || "new_member";
      const isBot = Boolean(body.simulation?.isBot);
      const dmClosed = Boolean(body.simulation?.dmClosed);
      const eventId =
        body.simulation?.eventId || `join:${guildId}:${memberId}:${Date.now()}`;

      const saved = await getWelcomeConfig(guildId);
      if (!saved || !saved.enabled || !saved.setupCompleted) {
        notice =
          "Member joined, but welcome system is disabled or not set up yet. No welcome was sent.";
      } else if (isBot && !saved.includeBots) {
        notice = `Bot account "${username}" joined, and was ignored because Include Bots is turned off.`;
      } else {
        const isNew = await recordJoinEventIfNew({
          eventId,
          guildId,
          userId: memberId,
          username,
          isBot,
          status: "processing",
          channelsSent: [],
          dmSent: false,
        });

        if (!isNew) {
          notice = `Duplicate join event detected (${eventId}) and safely ignored!`;
        } else {
          const nextMemberCount = profile.memberCount + 1;
          await upsertGuildProfile({
            guildId: profile.guildId,
            name: profile.name,
            iconUrl: profile.iconUrl,
            memberCount: nextMemberCount,
            channels: profile.channels,
          });

          const joinContext: WelcomeMemberContext = {
            userId: memberId,
            username,
            displayName: username,
            avatarUrl: "https://cdn.discordapp.com/embed/avatars/4.png",
            accountCreatedAt: new Date(Date.now() - 1000 * 60 * 60 * 24 * 120),
            joinedAt: new Date(),
            guildId: profile.guildId,
            serverName: profile.name,
            memberCount: nextMemberCount,
            serverIconUrl: profile.iconUrl,
            isBot,
          };

          const channelMap = new Map(profile.channels.map((c) => [c.id, c]));
          const sentIds: string[] = [];
          const issues: string[] = [];

          for (const chId of saved.welcomeChannels) {
            const snap = channelMap.get(chId);
            const permReport = evaluateSnapshotChannelPermissions(
              snap,
              chId,
              saved
            );
            if (!permReport.ok) {
              issues.push(
                `${permReport.channelName}: ${permReport.missing.join(", ")}`
              );
              continue;
            }
            const rendered = await renderWelcomeMessage(saved, joinContext, {
              isPreview: false,
              forWebPreview: true,
            });
            sentIds.push(chId);
            deliveredMessages.push({
              channelId: chId,
              channelName: snap?.name ?? chId,
              content: rendered.webPreview.content,
              embed: rendered.webPreview.embed,
              plainAttachmentUrl: rendered.webPreview.plainAttachmentUrl,
              mentionsMember: rendered.webPreview.mentionsMember,
            });
          }

          let dmSent = false;
          if (saved.dmEnabled && !isBot) {
            if (dmClosed) {
              issues.push("Member has DMs closed; channel welcome still sent.");
              dmPreview = {
                sent: false,
                error: "Cannot send messages to this user (DMs closed).",
              };
            } else {
              const dmRendered = await renderWelcomeDm(saved, joinContext, {
                forWebPreview: true,
              });
              dmSent = true;
              dmPreview = {
                sent: true,
                content: dmRendered.content,
              };
            }
          }

          const status =
            sentIds.length === saved.welcomeChannels.length && sentIds.length > 0
              ? "sent"
              : sentIds.length > 0
                ? "partial"
                : "failed";

          await updateJoinEventResult({
            eventId,
            status,
            channelsSent: sentIds,
            dmSent,
            errorSummary: issues.length > 0 ? issues.join(" | ") : null,
          });

          notice =
            sentIds.length > 0
              ? `Welcomed ${username} in ${sentIds.length} channel(s)!${
                  dmPreview ? (dmSent ? " Private DM sent." : " Private DM failed (channel welcome succeeded).") : ""
                }`
              : `Join processed, but could not send to channels: ${issues.join("; ")}`;
        }
      }
    }

    const updatedProfile = (await getGuildProfile(guildId)) ?? profile;
    const savedConfig = await getWelcomeConfig(guildId);
    const { draft, isFirstTime } = await getOrCreateDraft(guildId, userId, false);
    const checklist = getSetupChecklist(draft);

    const channelMap = new Map(updatedProfile.channels.map((ch) => [ch.id, ch]));
    const channelReports = draft.welcomeChannels.map((chId) =>
      evaluateSnapshotChannelPermissions(channelMap.get(chId), chId, draft)
    );

    const previewContext: WelcomeMemberContext = {
      userId,
      username: "alex_gamer",
      displayName: "Alex",
      avatarUrl: "https://cdn.discordapp.com/embed/avatars/2.png",
      accountCreatedAt: new Date(Date.now() - 1000 * 60 * 60 * 24 * 420),
      joinedAt: new Date(),
      guildId: updatedProfile.guildId,
      serverName: updatedProfile.name,
      memberCount: updatedProfile.memberCount,
      serverIconUrl: updatedProfile.iconUrl,
      isBot: false,
    };

    const renderedPreview = await renderWelcomeMessage(draft, previewContext, {
      isPreview: true,
      forWebPreview: true,
    });
    const recentEvents = await getRecentJoinEvents(guildId, 20);

    return Response.json({
      ok: true,
      notice,
      guild: updatedProfile,
      savedConfig,
      draft,
      isFirstTime,
      checklist,
      channelReports,
      renderedPreview: renderedPreview.webPreview,
      previewWarnings: renderedPreview.warnings,
      deliveredMessages,
      dmPreview,
      recentEvents,
    });
  } catch (err) {
    return Response.json(
      {
        ok: false,
        error:
          err instanceof Error ? err.message : "Failed to process action.",
      },
      { status: 500 }
    );
  }
}
