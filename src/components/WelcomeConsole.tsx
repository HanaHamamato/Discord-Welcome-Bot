"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  Bell,
  Bot,
  CheckCircle2,
  Eye,
  Hash,
  Image as ImageIcon,
  Layers,
  MessageSquare,
  Palette,
  Play,
  RefreshCw,
  Send,
  Settings,
  Shield,
  Sparkles,
  Trash2,
  Upload,
  UserPlus,
  Users,
  XCircle,
} from "lucide-react";
import type {
  EmbedFieldConfig,
  GuildChannelSnapshot,
  ImageMode,
  WelcomeConfigData,
} from "@/db/schema";
import {
  COLOR_PRESETS,
  DEFAULT_WELCOME_MESSAGE,
  SUPPORTED_VARIABLES,
} from "@/welcome/constants";
import type { ChannelPermissionReport } from "@/welcome/permissions";
import type { SetupChecklist } from "@/welcome/validation";
import {
  DiscordMessagePreview,
  type WebPreviewData,
} from "./DiscordMessagePreview";

type SectionKey =
  | "status"
  | "channels"
  | "message"
  | "embed"
  | "images"
  | "member_info"
  | "extra"
  | "preview";

type ActorRole = "admin" | "manage_guild" | "member" | "dm";

interface BotStatus {
  configured: boolean;
  connected: boolean;
  username: string | null;
  guildCount: number;
  intents: string[];
  commandsRegistered: boolean;
  lastError: string | null;
}

interface GuildSummary {
  guildId: string;
  name: string;
  iconUrl: string;
  memberCount: number;
  channels: GuildChannelSnapshot[];
  hasConfig: boolean;
  enabled: boolean;
}

interface JoinEventRow {
  id: string;
  guildId: string;
  userId: string;
  username: string;
  isTest: boolean;
  isBot: boolean;
  status: string;
  channelsSent: string[];
  dmSent: boolean;
  errorSummary: string | null;
  createdAt: string;
}

interface DeliveredMessage {
  channelId: string;
  channelName: string;
  content?: string;
  embed?: WebPreviewData["embed"];
  plainAttachmentUrl?: string;
  mentionsMember: boolean;
}

const SECTION_TABS: Array<{
  key: SectionKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: "status", label: "Welcome Status", icon: Settings },
  { key: "channels", label: "Welcome Channels", icon: Hash },
  { key: "message", label: "Message Settings", icon: MessageSquare },
  { key: "embed", label: "Embed Appearance", icon: Palette },
  { key: "images", label: "Welcome Images", icon: ImageIcon },
  { key: "member_info", label: "Member Information", icon: Users },
  { key: "extra", label: "Extra Options", icon: Sparkles },
  { key: "preview", label: "Preview and Test", icon: Eye },
];

export function WelcomeConsole() {
  const [botStatus, setBotStatus] = useState<BotStatus | null>(null);
  const [guilds, setGuilds] = useState<GuildSummary[]>([]);
  const [selectedGuildId, setSelectedGuildId] = useState<string>("");
  const [actorRole, setActorRole] = useState<ActorRole>("admin");
  const [activeSection, setActiveSection] = useState<SectionKey>("status");

  const [guild, setGuild] = useState<GuildSummary | null>(null);
  const [savedConfig, setSavedConfig] = useState<WelcomeConfigData | null>(null);
  const [draft, setDraft] = useState<WelcomeConfigData | null>(null);
  const [isFirstTime, setIsFirstTime] = useState(true);
  const [checklist, setChecklist] = useState<SetupChecklist | null>(null);
  const [channelReports, setChannelReports] = useState<ChannelPermissionReport[]>([]);
  const [renderedPreview, setRenderedPreview] = useState<WebPreviewData | null>(null);
  const [recentEvents, setRecentEvents] = useState<JoinEventRow[]>([]);
  const [deliveredMessages, setDeliveredMessages] = useState<DeliveredMessage[]>([]);
  const [dmPreview, setDmPreview] = useState<{
    sent: boolean;
    content?: string;
    error?: string;
  } | null>(null);

  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(
    null
  );
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // Simulator controls
  const [simUsername, setSimUsername] = useState("jordan_dev");
  const [simIsBot, setSimIsBot] = useState(false);
  const [simDmClosed, setSimDmClosed] = useState(false);
  const [lastSimEventId, setLastSimEventId] = useState<string | null>(null);

  // Image slot tab
  const [selectedImageSlot, setSelectedImageSlot] = useState<
    "embed_image" | "embed_thumbnail" | "plain_image"
  >("embed_image");

  // Variation / field inputs
  const [newVariationText, setNewVariationText] = useState("");
  const [newFieldName, setNewFieldName] = useState("");
  const [newFieldValue, setNewFieldValue] = useState("");
  const [newFieldInline, setNewFieldInline] = useState(true);

  const userId = "900000000000000001";

  const actorPayload = {
    inGuild: actorRole !== "dm",
    isAdministrator: actorRole === "admin",
    hasManageGuild: actorRole === "manage_guild",
  };

  const loadStatusAndGuilds = useCallback(async () => {
    const [statusRes, guildsRes] = await Promise.all([
      fetch("/api/bot/status"),
      fetch("/api/welcome/guilds"),
    ]);
    const statusJson = await statusRes.json();
    const guildsJson = await guildsRes.json();

    if (statusJson.ok) setBotStatus(statusJson.status);
    if (guildsJson.ok) {
      setGuilds(guildsJson.guilds);
      if (!selectedGuildId && guildsJson.guilds.length > 0) {
        setSelectedGuildId(guildsJson.guilds[0].guildId);
      }
    }
  }, [selectedGuildId]);

  const loadGuildState = useCallback(
    async (guildId: string, reload = false) => {
      if (!guildId) return;
      setLoading(true);
      try {
        const res = await fetch(
          `/api/welcome/${guildId}?userId=${userId}${reload ? "&reload=1" : ""}`
        );
        const data = await res.json();
        if (data.ok) {
          setGuild(data.guild);
          setSavedConfig(data.savedConfig);
          setDraft(data.draft);
          setIsFirstTime(data.isFirstTime);
          setChecklist(data.checklist);
          setChannelReports(data.channelReports);
          setRenderedPreview(data.renderedPreview);
          setRecentEvents(data.recentEvents);
        }
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    void loadStatusAndGuilds();
  }, [loadStatusAndGuilds]);

  useEffect(() => {
    if (selectedGuildId) {
      setDeliveredMessages([]);
      setDmPreview(null);
      setNotice(null);
      void loadGuildState(selectedGuildId, true);
    }
  }, [selectedGuildId, loadGuildState]);

  const runAction = async (
    action: string,
    extraBody: Record<string, unknown> = {}
  ) => {
    if (!selectedGuildId) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/welcome/${selectedGuildId}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          userId,
          actor: actorPayload,
          ...extraBody,
        }),
      });
      const data = await res.json();
      if (!data.ok) {
        setNotice({ type: "err", text: data.error || "Action blocked." });
        return;
      }
      setGuild(data.guild);
      setSavedConfig(data.savedConfig);
      setDraft(data.draft);
      setIsFirstTime(data.isFirstTime);
      setChecklist(data.checklist);
      setChannelReports(data.channelReports);
      setRenderedPreview(data.renderedPreview);
      setRecentEvents(data.recentEvents);
      if (data.deliveredMessages?.length > 0) {
        setDeliveredMessages(data.deliveredMessages);
      }
      if (data.dmPreview !== undefined) {
        setDmPreview(data.dmPreview);
      }
      if (data.notice) {
        setNotice({ type: "ok", text: data.notice });
      }
      await loadStatusAndGuilds();
    } finally {
      setBusy(false);
    }
  };

  const patchDraft = async (patch: Partial<WelcomeConfigData>) => {
    await runAction("update_draft", { patch });
  };

  const handleFileUpload = async (
    file: File,
    slot: "embed_image" | "embed_thumbnail" | "plain_image"
  ) => {
    if (!selectedGuildId) return;
    setBusy(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("guildId", selectedGuildId);
      formData.append("inGuild", String(actorPayload.inGuild));
      formData.append("isAdministrator", String(actorPayload.isAdministrator));
      formData.append("hasManageGuild", String(actorPayload.hasManageGuild));

      const res = await fetch("/api/uploads", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!data.ok) {
        setNotice({ type: "err", text: data.error || "Upload failed." });
        return;
      }

      if (slot === "embed_image") {
        await patchDraft({
          embedImageMode: "uploaded",
          embedImageUrl: "",
          embedImageAssetId: data.assetId,
        });
      } else if (slot === "embed_thumbnail") {
        await patchDraft({
          embedThumbnailMode: "uploaded",
          embedThumbnailUrl: "",
          embedThumbnailAssetId: data.assetId,
        });
      } else {
        await patchDraft({
          plainImageMode: "uploaded",
          plainImageUrl: "",
          plainImageAssetId: data.assetId,
        });
      }
      setNotice({
        type: "ok",
        text: `Uploaded and saved "${data.filename}" persistently!`,
      });
    } finally {
      setBusy(false);
    }
  };

  const hasUnsavedChanges =
    draft && savedConfig
      ? JSON.stringify({ ...draft, enabled: undefined, setupCompleted: undefined }) !==
        JSON.stringify({
          ...savedConfig,
          enabled: undefined,
          setupCompleted: undefined,
        })
      : Boolean(draft);

  const toggleChannelSelection = (channelId: string) => {
    if (!draft) return;
    const exists = draft.welcomeChannels.includes(channelId);
    const next = exists
      ? draft.welcomeChannels.filter((c) => c !== channelId)
      : [...draft.welcomeChannels, channelId];
    void patchDraft({ welcomeChannels: next });
  };

  const getSlotValues = (
    slot: "embed_image" | "embed_thumbnail" | "plain_image"
  ) => {
    if (!draft) {
      return {
        mode: "none" as ImageMode,
        url: "",
        assetId: null as string | null,
      };
    }
    if (slot === "embed_image") {
      return {
        mode: draft.embedImageMode,
        url: draft.embedImageUrl,
        assetId: draft.embedImageAssetId,
      };
    }
    if (slot === "embed_thumbnail") {
      return {
        mode: draft.embedThumbnailMode,
        url: draft.embedThumbnailUrl,
        assetId: draft.embedThumbnailAssetId,
      };
    }
    return {
      mode: draft.plainImageMode,
      url: draft.plainImageUrl,
      assetId: draft.plainImageAssetId,
    };
  };

  const setSlotValues = (
    slot: "embed_image" | "embed_thumbnail" | "plain_image",
    mode: ImageMode,
    url = "",
    assetId: string | null = null
  ) => {
    if (slot === "embed_image") {
      void patchDraft({
        embedImageMode: mode,
        embedImageUrl: url,
        embedImageAssetId: assetId,
      });
    } else if (slot === "embed_thumbnail") {
      void patchDraft({
        embedThumbnailMode: mode,
        embedThumbnailUrl: url,
        embedThumbnailAssetId: assetId,
      });
    } else {
      void patchDraft({
        plainImageMode: mode,
        plainImageUrl: url,
        plainImageAssetId: assetId,
      });
    }
  };

  return (
    <div className="min-h-screen bg-[#1E1F22] text-[#DBDEE1]">
      {/* Top Status & Server Control Bar */}
      <header className="border-b border-[#3F4147] bg-[#2B2D31]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#5865F2] text-white shadow">
              <Bot className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold text-white">
                  Discord Welcome System
                </h1>
                <span className="rounded bg-[#5865F2]/20 px-2 py-0.5 text-[11px] font-semibold text-[#C9CDFB]">
                  /setup welcome
                </span>
                <span className="rounded bg-[#5865F2]/20 px-2 py-0.5 text-[11px] font-semibold text-[#C9CDFB]">
                  /welcome test
                </span>
              </div>
              <p className="text-xs text-[#949BA4]">
                {botStatus?.connected
                  ? `Connected to Discord as ${botStatus.username} (${botStatus.guildCount} servers)`
                  : botStatus?.configured
                    ? `Bot token configured (${botStatus.lastError ?? "Connecting..."})`
                    : "Gateway ready (set DISCORD_BOT_TOKEN to go live) | PostgreSQL persistence active"}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Server Switcher */}
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-[#949BA4]">Server:</span>
              <select
                value={selectedGuildId}
                onChange={(e) => setSelectedGuildId(e.target.value)}
                className="rounded-lg border border-[#3F4147] bg-[#1E1F22] px-3 py-1.5 text-sm text-white outline-none focus:border-[#5865F2]"
              >
                {guilds.map((g) => (
                  <option key={g.guildId} value={g.guildId}>
                    {g.name} ({g.enabled ? "Active" : g.hasConfig ? "Paused" : "New"})
                  </option>
                ))}
              </select>
            </div>

            {/* Acting Member Permission Role Switcher */}
            <div className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-[#949BA4]" />
              <select
                value={actorRole}
                onChange={(e) => setActorRole(e.target.value as ActorRole)}
                className="rounded-lg border border-[#3F4147] bg-[#1E1F22] px-3 py-1.5 text-sm text-white outline-none focus:border-[#5865F2]"
              >
                <option value="admin">Acting as: Administrator</option>
                <option value="manage_guild">Acting as: Manage Server</option>
                <option value="member">Acting as: Regular Member</option>
                <option value="dm">Acting in: Direct Messages (DM)</option>
              </select>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {/* Notice Banner */}
        {notice && (
          <div
            className={`mb-5 flex items-center justify-between rounded-xl border px-4 py-3 text-sm ${
              notice.type === "ok"
                ? "border-[#248046] bg-[#248046]/15 text-[#86EFAC]"
                : "border-[#DA373C] bg-[#DA373C]/15 text-[#FCA5A5]"
            }`}
          >
            <div className="flex items-center gap-2">
              {notice.type === "ok" ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0" />
              )}
              <span>{notice.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="text-xs opacity-75 hover:opacity-100"
            >
              Dismiss
            </button>
          </div>
        )}

        {loading || !draft || !guild ? (
          <div className="rounded-2xl border border-[#3F4147] bg-[#2B2D31] p-10 text-center text-sm text-[#949BA4]">
            Loading welcome configuration...
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Left/Center: Interactive Discord Configuration Panel */}
            <section className="space-y-4 lg:col-span-7">
              {/* Panel Header */}
              <div className="rounded-2xl border border-[#3F4147] bg-[#2B2D31] p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2.5">
                      <h2 className="text-lg font-bold text-white">
                        {isFirstTime
                          ? "Let's set up your welcome message!"
                          : `${guild.name} Welcome Settings`}
                      </h2>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          savedConfig?.enabled
                            ? "bg-[#248046]/25 text-[#57F287]"
                            : isFirstTime
                              ? "bg-[#5865F2]/25 text-[#C9CDFB]"
                              : "bg-[#4E5058]/40 text-[#B5BAC1]"
                        }`}
                      >
                        {savedConfig?.enabled
                          ? "Active"
                          : isFirstTime
                            ? "First-Time Setup"
                            : "Disabled (Saved)"}
                      </span>
                    </div>
                    <p className="mt-1 text-sm text-[#949BA4]">
                      {isFirstTime
                        ? "Complete the required settings below, then click Save and Enable."
                        : "Edit any section individually. Opening or editing never wipes or disables your active welcome system."}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {!isFirstTime && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void runAction(
                            savedConfig?.enabled ? "disable" : "enable"
                          )
                        }
                        className={`rounded-lg px-3.5 py-2 text-xs font-semibold text-white transition ${
                          savedConfig?.enabled
                            ? "bg-[#DA373C] hover:bg-[#A1282C]"
                            : "bg-[#5865F2] hover:bg-[#4752C4]"
                        } disabled:opacity-50`}
                      >
                        {savedConfig?.enabled ? "Disable" : "Enable"}
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void runAction("cancel")}
                      className="rounded-lg border border-[#3F4147] bg-[#1E1F22] px-3.5 py-2 text-xs font-semibold text-[#DBDEE1] hover:bg-[#35373C] disabled:opacity-50"
                    >
                      Cancel
                    </button>

                    <button
                      type="button"
                      disabled={busy || !checklist?.complete}
                      onClick={() =>
                        void runAction(
                          isFirstTime ? "save_and_enable" : "save"
                        )
                      }
                      className="rounded-lg bg-[#248046] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1A6334] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {isFirstTime ? "Save and Enable" : "Save Changes"}
                    </button>
                  </div>
                </div>

                {/* Unsaved indicator */}
                {hasUnsavedChanges && !isFirstTime && (
                  <p className="mt-3 text-xs text-[#FEE75C]">
                    You have unsaved draft changes. Click Save Changes to apply them or Cancel to discard.
                  </p>
                )}

                {/* Navigation Tabs */}
                <div className="mt-4 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                  {SECTION_TABS.map((tab) => {
                    const Icon = tab.icon;
                    const active = activeSection === tab.key;
                    return (
                      <button
                        key={tab.key}
                        type="button"
                        onClick={() => setActiveSection(tab.key)}
                        className={`flex items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium transition ${
                          active
                            ? "bg-[#5865F2] text-white"
                            : "bg-[#1E1F22] text-[#B5BAC1] hover:bg-[#35373C] hover:text-white"
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{tab.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Section Body */}
              <div className="rounded-2xl border border-[#3F4147] bg-[#2B2D31] p-5">
                {activeSection === "status" && (
                  <div className="space-y-4">
                    <h3 className="text-base font-semibold text-white">
                      Welcome Status & Setup Checklist
                    </h3>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div
                        className={`rounded-xl border p-3 ${
                          checklist?.items.channels
                            ? "border-[#248046]/60 bg-[#248046]/10"
                            : "border-[#F0B232]/60 bg-[#F0B232]/10"
                        }`}
                      >
                        <div className="flex items-center gap-2 text-xs font-semibold text-white">
                          {checklist?.items.channels ? (
                            <CheckCircle2 className="h-4 w-4 text-[#57F287]" />
                          ) : (
                            <XCircle className="h-4 w-4 text-[#FEE75C]" />
                          )}
                          Welcome Channel
                        </div>
                        <p className="mt-1 text-xs text-[#B5BAC1]">
                          {checklist?.items.channels
                            ? `${draft.welcomeChannels.length} channel(s) selected`
                            : "Required: pick at least 1 channel"}
                        </p>
                      </div>

                      <div className="rounded-xl border border-[#248046]/60 bg-[#248046]/10 p-3">
                        <div className="flex items-center gap-2 text-xs font-semibold text-white">
                          <CheckCircle2 className="h-4 w-4 text-[#57F287]" />
                          Message Type
                        </div>
                        <p className="mt-1 text-xs text-[#B5BAC1]">
                          {draft.messageMode === "plain"
                            ? "Plain text"
                            : draft.messageMode === "embed"
                              ? "Discord embed"
                              : "Plain text + embed"}
                        </p>
                      </div>

                      <div
                        className={`rounded-xl border p-3 ${
                          checklist?.items.messageContent
                            ? "border-[#248046]/60 bg-[#248046]/10"
                            : "border-[#F0B232]/60 bg-[#F0B232]/10"
                        }`}
                      >
                        <div className="flex items-center gap-2 text-xs font-semibold text-white">
                          {checklist?.items.messageContent ? (
                            <CheckCircle2 className="h-4 w-4 text-[#57F287]" />
                          ) : (
                            <XCircle className="h-4 w-4 text-[#FEE75C]" />
                          )}
                          Message Content
                        </div>
                        <p className="mt-1 text-xs text-[#B5BAC1]">
                          {draft.messageSource === "default"
                            ? "Built-in default text"
                            : checklist?.items.messageContent
                              ? "Custom welcome message"
                              : "Required: enter message text"}
                        </p>
                      </div>
                    </div>

                    <div className="rounded-xl border border-[#3F4147] bg-[#1E1F22] p-4 text-xs space-y-1.5">
                      <div className="font-semibold text-white">
                        Quick Actions
                      </div>
                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setActiveSection("channels")}
                          className="rounded-lg bg-[#35373C] px-3 py-1.5 text-white hover:bg-[#404249]"
                        >
                          Change Channels
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveSection("message")}
                          className="rounded-lg bg-[#35373C] px-3 py-1.5 text-white hover:bg-[#404249]"
                        >
                          Edit Message
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveSection("embed")}
                          className="rounded-lg bg-[#35373C] px-3 py-1.5 text-white hover:bg-[#404249]"
                        >
                          Customize Embed
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveSection("images")}
                          className="rounded-lg bg-[#35373C] px-3 py-1.5 text-white hover:bg-[#404249]"
                        >
                          Change Image
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveSection("preview")}
                          className="rounded-lg bg-[#5865F2] px-3 py-1.5 text-white hover:bg-[#4752C4]"
                        >
                          Preview
                        </button>
                      </div>
                    </div>

                    <div className="rounded-xl border border-[#3F4147] bg-[#1E1F22] p-4 text-xs text-[#B5BAC1] space-y-1">
                      <div className="font-semibold text-white">
                        Developer Portal & Bot Reliability Notes
                      </div>
                      <p>
                        Required Gateway Intents: <code className="text-[#C9CDFB]">Guilds</code>,{" "}
                        <code className="text-[#C9CDFB]">GuildMembers</code> (Message Content intent is NOT requested).
                      </p>
                      <p>
                        Slash command permissions: <code className="text-[#C9CDFB]">default_member_permissions: &quot;32&quot;</code>{" "}
                        (Manage Server, with Administrator override and server-only context).
                      </p>
                    </div>
                  </div>
                )}

                {activeSection === "channels" && (
                  <div className="space-y-4">
                    <div>
                      <h3 className="text-base font-semibold text-white">
                        Choose where new members should be welcomed.
                      </h3>
                      <p className="mt-1 text-xs text-[#949BA4]">
                        Pick one or multiple text channels. We verify bot permissions for every channel automatically.
                      </p>
                    </div>

                    <div className="space-y-2">
                      {guild.channels.map((ch) => {
                        const selected = draft.welcomeChannels.includes(ch.id);
                        const report = channelReports.find(
                          (r) => r.channelId === ch.id
                        );
                        return (
                          <div
                            key={ch.id}
                            className={`rounded-xl border p-3 transition ${
                              selected
                                ? "border-[#5865F2] bg-[#5865F2]/10"
                                : "border-[#3F4147] bg-[#1E1F22]"
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-white">
                                <input
                                  type="checkbox"
                                  checked={selected}
                                  onChange={() => toggleChannelSelection(ch.id)}
                                  className="h-4 w-4 rounded accent-[#5865F2]"
                                />
                                <Hash className="h-4 w-4 text-[#949BA4]" />
                                <span>{ch.name}</span>
                                <span className="rounded bg-[#2B2D31] px-1.5 py-0.5 text-[10px] text-[#949BA4]">
                                  {ch.type}
                                </span>
                                {ch.deleted && (
                                  <span className="rounded bg-[#DA373C]/30 px-1.5 py-0.5 text-[10px] text-[#FCA5A5]">
                                    Deleted
                                  </span>
                                )}
                              </label>

                              {/* Simulator permission controls */}
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                <button
                                  type="button"
                                  onClick={() =>
                                    void runAction("update_channel_state", {
                                      channelId: ch.id,
                                      channelState: {
                                        sendMessages:
                                          !ch.botPermissions.sendMessages,
                                      },
                                    })
                                  }
                                  className={`rounded px-2 py-0.5 ${
                                    ch.botPermissions.sendMessages
                                      ? "bg-[#248046]/25 text-[#86EFAC]"
                                      : "bg-[#DA373C]/25 text-[#FCA5A5]"
                                  }`}
                                >
                                  SendMessages: {ch.botPermissions.sendMessages ? "Yes" : "No"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void runAction("update_channel_state", {
                                      channelId: ch.id,
                                      channelState: {
                                        embedLinks:
                                          !ch.botPermissions.embedLinks,
                                      },
                                    })
                                  }
                                  className={`rounded px-2 py-0.5 ${
                                    ch.botPermissions.embedLinks
                                      ? "bg-[#248046]/25 text-[#86EFAC]"
                                      : "bg-[#DA373C]/25 text-[#FCA5A5]"
                                  }`}
                                >
                                  EmbedLinks: {ch.botPermissions.embedLinks ? "Yes" : "No"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void runAction("update_channel_state", {
                                      channelId: ch.id,
                                      channelState: {
                                        attachFiles:
                                          !ch.botPermissions.attachFiles,
                                      },
                                    })
                                  }
                                  className={`rounded px-2 py-0.5 ${
                                    ch.botPermissions.attachFiles
                                      ? "bg-[#248046]/25 text-[#86EFAC]"
                                      : "bg-[#DA373C]/25 text-[#FCA5A5]"
                                  }`}
                                >
                                  AttachFiles: {ch.botPermissions.attachFiles ? "Yes" : "No"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void runAction("update_channel_state", {
                                      channelId: ch.id,
                                      channelState: { deleted: !ch.deleted },
                                    })
                                  }
                                  className="rounded bg-[#35373C] px-2 py-0.5 text-[#DBDEE1] hover:bg-[#404249]"
                                >
                                  {ch.deleted ? "Restore" : "Simulate Delete"}
                                </button>
                              </div>
                            </div>

                            {selected && report && (
                              <p
                                className={`mt-2 text-xs ${
                                  report.ok ? "text-[#57F287]" : "text-[#FCA5A5]"
                                }`}
                              >
                                {report.ok
                                  ? "Bot has all required permissions in this channel."
                                  : `Missing permissions: ${report.missing.join(", ")}. Please choose another channel or grant these permissions.`}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {activeSection === "message" && (
                  <div className="space-y-4">
                    <h3 className="text-base font-semibold text-white">
                      Message Settings
                    </h3>

                    <div>
                      <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[#B5BAC1]">
                        Display Mode
                      </label>
                      <div className="grid grid-cols-3 gap-2">
                        {(
                          [
                            { value: "plain", label: "Plain text" },
                            { value: "embed", label: "Discord embed" },
                            { value: "both", label: "Plain text + embed" },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() =>
                              void patchDraft({ messageMode: opt.value })
                            }
                            className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                              draft.messageMode === opt.value
                                ? "border-[#5865F2] bg-[#5865F2] text-white"
                                : "border-[#3F4147] bg-[#1E1F22] text-[#DBDEE1] hover:bg-[#35373C]"
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[#B5BAC1]">
                        Message Content Choice
                      </label>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            void patchDraft({
                              messageSource: "default",
                              welcomeText: DEFAULT_WELCOME_MESSAGE,
                            })
                          }
                          className={`rounded-lg px-3 py-2 text-xs font-semibold ${
                            draft.messageSource === "default"
                              ? "bg-[#5865F2] text-white"
                              : "bg-[#1E1F22] text-[#DBDEE1] hover:bg-[#35373C]"
                          }`}
                        >
                          Default Message
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void patchDraft({ messageSource: "custom" })
                          }
                          className={`rounded-lg px-3 py-2 text-xs font-semibold ${
                            draft.messageSource === "custom"
                              ? "bg-[#5865F2] text-white"
                              : "bg-[#1E1F22] text-[#DBDEE1] hover:bg-[#35373C]"
                          }`}
                        >
                          Custom Message
                        </button>
                      </div>
                    </div>

                    {draft.messageSource === "default" ? (
                      <div className="rounded-xl border border-[#3F4147] bg-[#1E1F22] p-3 text-xs text-[#DBDEE1]">
                        {DEFAULT_WELCOME_MESSAGE}
                      </div>
                    ) : (
                      <div>
                        <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[#B5BAC1]">
                          Custom Welcome Text
                        </label>
                        <textarea
                          rows={3}
                          value={draft.welcomeText}
                          onChange={(e) =>
                            setDraft({ ...draft, welcomeText: e.target.value })
                          }
                          onBlur={() =>
                            void patchDraft({
                              messageSource: "custom",
                              welcomeText: draft.welcomeText,
                            })
                          }
                          placeholder="Write your custom welcome message..."
                          className="w-full rounded-xl border border-[#3F4147] bg-[#1E1F22] p-3 text-sm text-white outline-none focus:border-[#5865F2]"
                        />
                      </div>
                    )}

                    {/* Available variables box */}
                    <div className="rounded-xl border border-[#3F4147] bg-[#1E1F22] p-3">
                      <div className="mb-2 text-xs font-semibold text-white">
                        Available Variables (click to insert)
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {SUPPORTED_VARIABLES.map((v) => (
                          <button
                            key={v.token}
                            type="button"
                            title={v.description}
                            onClick={() => {
                              const nextText = `${draft.welcomeText} ${v.token}`.trim();
                              setDraft({
                                ...draft,
                                messageSource: "custom",
                                welcomeText: nextText,
                              });
                              void patchDraft({
                                messageSource: "custom",
                                welcomeText: nextText,
                              });
                            }}
                            className="rounded bg-[#2B2D31] px-2 py-1 text-[11px] font-mono text-[#C9CDFB] hover:bg-[#5865F2] hover:text-white"
                          >
                            {v.token}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Message Variations */}
                    <div className="rounded-xl border border-[#3F4147] bg-[#1E1F22] p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="text-xs font-semibold text-white">
                            Welcome Message Variations (up to 5)
                          </div>
                          <div className="text-[11px] text-[#949BA4]">
                            Randomly picks a variation when a member joins.
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            void patchDraft({
                              useVariations: !draft.useVariations,
                            })
                          }
                          className={`rounded-lg px-3 py-1 text-xs font-semibold ${
                            draft.useVariations
                              ? "bg-[#248046] text-white"
                              : "bg-[#35373C] text-[#DBDEE1]"
                          }`}
                        >
                          {draft.useVariations ? "Enabled" : "Disabled"}
                        </button>
                      </div>

                      {draft.messageVariations.map((variation, idx) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between gap-2 rounded-lg bg-[#2B2D31] px-3 py-2 text-xs"
                        >
                          <span className="truncate text-[#DBDEE1]">
                            #{idx + 1}: {variation}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              const next = draft.messageVariations.filter(
                                (_, i) => i !== idx
                              );
                              void patchDraft({ messageVariations: next });
                            }}
                            className="text-[#FCA5A5] hover:text-white"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}

                      {draft.messageVariations.length < 5 && (
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={newVariationText}
                            onChange={(e) => setNewVariationText(e.target.value)}
                            placeholder="Add another welcome message variation..."
                            className="flex-1 rounded-lg border border-[#3F4147] bg-[#2B2D31] px-3 py-1.5 text-xs text-white outline-none focus:border-[#5865F2]"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              if (!newVariationText.trim()) return;
                              const next = [
                                ...draft.messageVariations,
                                newVariationText.trim(),
                              ];
                              setNewVariationText("");
                              void patchDraft({ messageVariations: next });
                            }}
                            className="rounded-lg bg-[#5865F2] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#4752C4]"
                          >
                            Add
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {activeSection === "embed" && (
                  <div className="space-y-4">
                    <h3 className="text-base font-semibold text-white">
                      Embed Appearance
                    </h3>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-medium text-[#B5BAC1]">
                          Embed Title (optional)
                        </label>
                        <input
                          type="text"
                          value={draft.embedTitle}
                          onChange={(e) =>
                            setDraft({ ...draft, embedTitle: e.target.value })
                          }
                          onBlur={() =>
                            void patchDraft({ embedTitle: draft.embedTitle })
                          }
                          placeholder="Welcome to {server_name}!"
                          className="w-full rounded-lg border border-[#3F4147] bg-[#1E1F22] px-3 py-2 text-xs text-white outline-none focus:border-[#5865F2]"
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-xs font-medium text-[#B5BAC1]">
                          Embed Color (Preset or Hex)
                        </label>
                        <div className="flex gap-2">
                          <input
                            type="color"
                            value={draft.embedColor || "#5865F2"}
                            onChange={(e) =>
                              void patchDraft({ embedColor: e.target.value })
                            }
                            className="h-9 w-11 cursor-pointer rounded border border-[#3F4147] bg-[#1E1F22]"
                          />
                          <input
                            type="text"
                            value={draft.embedColor}
                            onChange={(e) =>
                              setDraft({ ...draft, embedColor: e.target.value })
                            }
                            onBlur={() =>
                              void patchDraft({ embedColor: draft.embedColor })
                            }
                            className="w-28 rounded-lg border border-[#3F4147] bg-[#1E1F22] px-3 py-2 text-xs font-mono text-white outline-none focus:border-[#5865F2]"
                          />
                          <select
                            value=""
                            onChange={(e) => {
                              if (e.target.value) {
                                void patchDraft({ embedColor: e.target.value });
                              }
                            }}
                            className="flex-1 rounded-lg border border-[#3F4147] bg-[#1E1F22] px-2 py-2 text-xs text-white"
                          >
                            <option value="">Color presets...</option>
                            {COLOR_PRESETS.map((c) => (
                              <option key={c.value} value={c.value}>
                                {c.label} ({c.value})
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-medium text-[#B5BAC1]">
                        Embed Description (optional)
                      </label>
                      <textarea
                        rows={3}
                        value={draft.embedDescription}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            embedDescription: e.target.value,
                          })
                        }
                        onBlur={() =>
                          void patchDraft({
                            embedDescription: draft.embedDescription,
                          })
                        }
                        placeholder="Leave blank to reuse your welcome message text..."
                        className="w-full rounded-lg border border-[#3F4147] bg-[#1E1F22] p-3 text-xs text-white outline-none focus:border-[#5865F2]"
                      />
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-medium text-[#B5BAC1]">
                          Author Name (optional)
                        </label>
                        <input
                          type="text"
                          value={draft.embedAuthorName}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              embedAuthorName: e.target.value,
                            })
                          }
                          onBlur={() =>
                            void patchDraft({
                              embedAuthorName: draft.embedAuthorName,
                            })
                          }
                          placeholder="{server_name}"
                          className="w-full rounded-lg border border-[#3F4147] bg-[#1E1F22] px-3 py-2 text-xs text-white outline-none focus:border-[#5865F2]"
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-xs font-medium text-[#B5BAC1]">
                          Author Icon
                        </label>
                        <select
                          value={draft.embedAuthorIconMode}
                          onChange={(e) =>
                            void patchDraft({
                              embedAuthorIconMode: e.target.value as WelcomeConfigData["embedAuthorIconMode"],
                            })
                          }
                          className="w-full rounded-lg border border-[#3F4147] bg-[#1E1F22] px-3 py-2 text-xs text-white"
                        >
                          <option value="none">None</option>
                          <option value="member_avatar">Member Avatar</option>
                          <option value="server_icon">Server Icon</option>
                          <option value="custom_url">Custom URL</option>
                        </select>
                      </div>
                    </div>

                    {draft.embedAuthorIconMode === "custom_url" && (
                      <input
                        type="url"
                        value={draft.embedAuthorIconUrl}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            embedAuthorIconUrl: e.target.value,
                          })
                        }
                        onBlur={() =>
                          void patchDraft({
                            embedAuthorIconUrl: draft.embedAuthorIconUrl,
                          })
                        }
                        placeholder="https://example.com/author-icon.png"
                        className="w-full rounded-lg border border-[#3F4147] bg-[#1E1F22] px-3 py-2 text-xs text-white"
                      />
                    )}

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-medium text-[#B5BAC1]">
                          Footer Text (optional)
                        </label>
                        <input
                          type="text"
                          value={draft.embedFooterText}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              embedFooterText: e.target.value,
                            })
                          }
                          onBlur={() =>
                            void patchDraft({
                              embedFooterText: draft.embedFooterText,
                            })
                          }
                          placeholder="Member #{member_count}"
                          className="w-full rounded-lg border border-[#3F4147] bg-[#1E1F22] px-3 py-2 text-xs text-white outline-none focus:border-[#5865F2]"
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-xs font-medium text-[#B5BAC1]">
                          Footer Icon
                        </label>
                        <select
                          value={draft.embedFooterIconMode}
                          onChange={(e) =>
                            void patchDraft({
                              embedFooterIconMode: e.target.value as WelcomeConfigData["embedFooterIconMode"],
                            })
                          }
                          className="w-full rounded-lg border border-[#3F4147] bg-[#1E1F22] px-3 py-2 text-xs text-white"
                        >
                          <option value="none">None</option>
                          <option value="member_avatar">Member Avatar</option>
                          <option value="server_icon">Server Icon</option>
                          <option value="custom_url">Custom URL</option>
                        </select>
                      </div>
                    </div>

                    {draft.embedFooterIconMode === "custom_url" && (
                      <input
                        type="url"
                        value={draft.embedFooterIconUrl}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            embedFooterIconUrl: e.target.value,
                          })
                        }
                        onBlur={() =>
                          void patchDraft({
                            embedFooterIconUrl: draft.embedFooterIconUrl,
                          })
                        }
                        placeholder="https://example.com/footer-icon.png"
                        className="w-full rounded-lg border border-[#3F4147] bg-[#1E1F22] px-3 py-2 text-xs text-white"
                      />
                    )}

                    <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-white">
                      <input
                        type="checkbox"
                        checked={draft.embedTimestamp}
                        onChange={(e) =>
                          void patchDraft({ embedTimestamp: e.target.checked })
                        }
                        className="h-4 w-4 rounded accent-[#5865F2]"
                      />
                      <span>Include optional welcome timestamp in embed footer</span>
                    </label>

                    {/* Extra Fields */}
                    <div className="rounded-xl border border-[#3F4147] bg-[#1E1F22] p-4 space-y-3">
                      <div className="flex items-center gap-2 text-xs font-semibold text-white">
                        <Layers className="h-3.5 w-3.5" />
                        Optional Extra Embed Fields ({draft.embedFields.length}/5)
                      </div>

                      {draft.embedFields.map((field, idx) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between rounded-lg bg-[#2B2D31] px-3 py-2 text-xs"
                        >
                          <div>
                            <span className="font-semibold text-white">
                              {field.name}
                            </span>{" "}
                            <span className="text-[#949BA4]">
                              ({field.inline ? "Inline" : "Full width"})
                            </span>
                            <div className="text-[#B5BAC1]">{field.value}</div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              const next = draft.embedFields.filter(
                                (_, i) => i !== idx
                              );
                              void patchDraft({ embedFields: next });
                            }}
                            className="text-[#FCA5A5] hover:text-white"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}

                      {draft.embedFields.length < 5 && (
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                          <input
                            type="text"
                            value={newFieldName}
                            onChange={(e) => setNewFieldName(e.target.value)}
                            placeholder="Field title"
                            className="sm:col-span-4 rounded-lg border border-[#3F4147] bg-[#2B2D31] px-2.5 py-1.5 text-xs text-white"
                          />
                          <input
                            type="text"
                            value={newFieldValue}
                            onChange={(e) => setNewFieldValue(e.target.value)}
                            placeholder="Field value"
                            className="sm:col-span-5 rounded-lg border border-[#3F4147] bg-[#2B2D31] px-2.5 py-1.5 text-xs text-white"
                          />
                          <label className="sm:col-span-1 flex items-center gap-1 text-[11px] text-[#B5BAC1]">
                            <input
                              type="checkbox"
                              checked={newFieldInline}
                              onChange={(e) => setNewFieldInline(e.target.checked)}
                            />
                            Inline
                          </label>
                          <button
                            type="button"
                            onClick={() => {
                              if (!newFieldName.trim() || !newFieldValue.trim()) {
                                return;
                              }
                              const next: EmbedFieldConfig[] = [
                                ...draft.embedFields,
                                {
                                  name: newFieldName.trim(),
                                  value: newFieldValue.trim(),
                                  inline: newFieldInline,
                                },
                              ];
                              setNewFieldName("");
                              setNewFieldValue("");
                              void patchDraft({ embedFields: next });
                            }}
                            className="sm:col-span-2 rounded-lg bg-[#5865F2] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#4752C4]"
                          >
                            Add Field
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {activeSection === "images" && (
                  <div className="space-y-4">
                    <h3 className="text-base font-semibold text-white">
                      Welcome Images
                    </h3>
                    <p className="text-xs text-[#949BA4]">
                      Upload custom PNG, JPG, JPEG, GIF, or WebP images (saved persistently in PostgreSQL), paste a URL, or use member avatar / server icon.
                    </p>

                    <div className="flex flex-wrap gap-2">
                      {(
                        [
                          { key: "embed_image", label: "Main Welcome Banner" },
                          { key: "embed_thumbnail", label: "Embed Thumbnail" },
                          { key: "plain_image", label: "Plain Mode Image" },
                        ] as const
                      ).map((slot) => (
                        <button
                          key={slot.key}
                          type="button"
                          onClick={() => setSelectedImageSlot(slot.key)}
                          className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                            selectedImageSlot === slot.key
                              ? "bg-[#5865F2] text-white"
                              : "bg-[#1E1F22] text-[#DBDEE1] hover:bg-[#35373C]"
                          }`}
                        >
                          {slot.label}
                        </button>
                      ))}
                    </div>

                    {(() => {
                      const slotState = getSlotValues(selectedImageSlot);
                      return (
                        <div className="rounded-xl border border-[#3F4147] bg-[#1E1F22] p-4 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-white">
                              Current source:{" "}
                              <span className="text-[#C9CDFB]">
                                {slotState.mode}
                              </span>
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  setSlotValues(selectedImageSlot, "member_avatar")
                                }
                                className="rounded bg-[#35373C] px-2.5 py-1 text-xs text-white hover:bg-[#404249]"
                              >
                                Use Member Avatar
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setSlotValues(selectedImageSlot, "server_icon")
                                }
                                className="rounded bg-[#35373C] px-2.5 py-1 text-xs text-white hover:bg-[#404249]"
                              >
                                Use Server Icon
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setSlotValues(selectedImageSlot, "none", "", null)
                                }
                                className="rounded bg-[#DA373C]/30 px-2.5 py-1 text-xs text-[#FCA5A5] hover:bg-[#DA373C]/50"
                              >
                                Remove Image
                              </button>
                            </div>
                          </div>

                          {/* Upload custom image */}
                          <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-[#5865F2]/60 bg-[#2B2D31] p-4 text-xs font-medium text-[#C9CDFB] hover:bg-[#35373C]">
                            <Upload className="h-4 w-4" />
                            <span>
                              Upload image file (PNG, JPG, JPEG, GIF, WebP, max 8 MB)
                            </span>
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/gif,image/webp"
                              className="hidden"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (file) {
                                  void handleFileUpload(file, selectedImageSlot);
                                  e.target.value = "";
                                }
                              }}
                            />
                          </label>

                          {/* Or Image URL */}
                          <div className="flex gap-2">
                            <input
                              type="url"
                              value={slotState.url}
                              onChange={(e) => {
                                const val = e.target.value;
                                if (selectedImageSlot === "embed_image") {
                                  setDraft({
                                    ...draft,
                                    embedImageMode: "custom_url",
                                    embedImageUrl: val,
                                  });
                                } else if (
                                  selectedImageSlot === "embed_thumbnail"
                                ) {
                                  setDraft({
                                    ...draft,
                                    embedThumbnailMode: "custom_url",
                                    embedThumbnailUrl: val,
                                  });
                                } else {
                                  setDraft({
                                    ...draft,
                                    plainImageMode: "custom_url",
                                    plainImageUrl: val,
                                  });
                                }
                              }}
                              placeholder="Or paste an image URL (https://...)"
                              className="flex-1 rounded-lg border border-[#3F4147] bg-[#2B2D31] px-3 py-2 text-xs text-white outline-none focus:border-[#5865F2]"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setSlotValues(
                                  selectedImageSlot,
                                  "custom_url",
                                  slotState.url,
                                  null
                                )
                              }
                              className="rounded-lg bg-[#5865F2] px-3 py-2 text-xs font-semibold text-white hover:bg-[#4752C4]"
                            >
                              Apply URL
                            </button>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                )}

                {activeSection === "member_info" && (
                  <div className="space-y-3">
                    <h3 className="text-base font-semibold text-white">
                      Member Information
                    </h3>
                    <p className="text-xs text-[#949BA4]">
                      All options below are disabled by default unless you turn them on.
                    </p>

                    {[
                      {
                        key: "mentionMember" as const,
                        title: "Mention Joining Member",
                        desc: "Uses allowedMentions so only the joining member is pinged, never @everyone, @here, or roles.",
                      },
                      {
                        key: "showMemberCount" as const,
                        title: "Display Current Member Count",
                        desc: "Shows the updated server member count in the welcome message.",
                      },
                      {
                        key: "showMemberAvatar" as const,
                        title: "Display Member Avatar",
                        desc: "Shows the member's Discord avatar as the embed thumbnail if no custom thumbnail is set.",
                      },
                      {
                        key: "showServerIcon" as const,
                        title: "Display Server Icon",
                        desc: "Shows the server icon in the embed author header.",
                      },
                    ].map((item) => (
                      <label
                        key={item.key}
                        className="flex cursor-pointer items-start justify-between gap-4 rounded-xl border border-[#3F4147] bg-[#1E1F22] p-3.5"
                      >
                        <div>
                          <div className="text-sm font-medium text-white">
                            {item.title}
                          </div>
                          <div className="text-xs text-[#949BA4]">
                            {item.desc}
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={draft[item.key]}
                          onChange={(e) =>
                            void patchDraft({ [item.key]: e.target.checked })
                          }
                          className="mt-1 h-4 w-4 accent-[#5865F2]"
                        />
                      </label>
                    ))}
                  </div>
                )}

                {activeSection === "extra" && (
                  <div className="space-y-4">
                    <h3 className="text-base font-semibold text-white">
                      Extra Options
                    </h3>

                    <label className="flex cursor-pointer items-start justify-between gap-4 rounded-xl border border-[#3F4147] bg-[#1E1F22] p-3.5">
                      <div>
                        <div className="text-sm font-medium text-white">
                          Private Welcome DM
                        </div>
                        <div className="text-xs text-[#949BA4]">
                          Disabled by default. If a member has DMs turned off, the channel welcome still sends normally.
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={draft.dmEnabled}
                        onChange={(e) =>
                          void patchDraft({ dmEnabled: e.target.checked })
                        }
                        className="mt-1 h-4 w-4 accent-[#5865F2]"
                      />
                    </label>

                    {draft.dmEnabled && (
                      <div>
                        <label className="mb-1 block text-xs font-medium text-[#B5BAC1]">
                          Custom Private DM Text (optional)
                        </label>
                        <textarea
                          rows={2}
                          value={draft.dmMessage}
                          onChange={(e) =>
                            setDraft({ ...draft, dmMessage: e.target.value })
                          }
                          onBlur={() =>
                            void patchDraft({ dmMessage: draft.dmMessage })
                          }
                          placeholder="Leave empty to reuse your main welcome message..."
                          className="w-full rounded-lg border border-[#3F4147] bg-[#1E1F22] p-2.5 text-xs text-white outline-none focus:border-[#5865F2]"
                        />
                      </div>
                    )}

                    <label className="flex cursor-pointer items-start justify-between gap-4 rounded-xl border border-[#3F4147] bg-[#1E1F22] p-3.5">
                      <div>
                        <div className="text-sm font-medium text-white">
                          Include Bot Accounts
                        </div>
                        <div className="text-xs text-[#949BA4]">
                          Bot accounts are ignored by default unless you enable this option.
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={draft.includeBots}
                        onChange={(e) =>
                          void patchDraft({ includeBots: e.target.checked })
                        }
                        className="mt-1 h-4 w-4 accent-[#5865F2]"
                      />
                    </label>

                    <label className="flex cursor-pointer items-start justify-between gap-4 rounded-xl border border-[#3F4147] bg-[#1E1F22] p-3.5">
                      <div>
                        <div className="text-sm font-medium text-white">
                          Use Random Message Variations
                        </div>
                        <div className="text-xs text-[#949BA4]">
                          Picks one of your custom variations from Message Settings on each join.
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={draft.useVariations}
                        onChange={(e) =>
                          void patchDraft({ useVariations: e.target.checked })
                        }
                        className="mt-1 h-4 w-4 accent-[#5865F2]"
                      />
                    </label>
                  </div>
                )}

                {activeSection === "preview" && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-base font-semibold text-white">
                          Looking good! Here&apos;s your preview.
                        </h3>
                        <p className="text-xs text-[#949BA4]">
                          Preview never pings anyone. Send Test dispatches to your selected channels without counting as a real join.
                        </p>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void runAction("send_test")}
                          className="flex items-center gap-1.5 rounded-lg bg-[#5865F2] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#4752C4] disabled:opacity-50"
                        >
                          <Send className="h-3.5 w-3.5" />
                          Send Test
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void runAction("send_test", {
                              simulation: { useSaved: true },
                            })
                          }
                          className="flex items-center gap-1.5 rounded-lg border border-[#3F4147] bg-[#1E1F22] px-3 py-2 text-xs font-semibold text-[#DBDEE1] hover:bg-[#35373C] disabled:opacity-50"
                        >
                          <Play className="h-3.5 w-3.5" />
                          Run /welcome test
                        </button>
                      </div>
                    </div>

                    {renderedPreview && (
                      <DiscordMessagePreview preview={renderedPreview} />
                    )}
                  </div>
                )}
              </div>
            </section>

            {/* Right Column: Live Preview + Member Join Event Simulator + Log */}
            <aside className="space-y-4 lg:col-span-5">
              {/* Always-visible compact preview */}
              <div className="rounded-2xl border border-[#3F4147] bg-[#2B2D31] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-sm font-semibold text-white">
                    <Eye className="h-4 w-4 text-[#5865F2]" />
                    <span>Live Discord Preview</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadGuildState(selectedGuildId, false)}
                    className="flex items-center gap-1 text-xs text-[#949BA4] hover:text-white"
                  >
                    <RefreshCw className="h-3 w-3" />
                    Refresh
                  </button>
                </div>

                {renderedPreview && (
                  <DiscordMessagePreview preview={renderedPreview} />
                )}
              </div>

              {/* Member Join Simulator */}
              <div className="rounded-2xl border border-[#3F4147] bg-[#2B2D31] p-4 space-y-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-white">
                  <UserPlus className="h-4 w-4 text-[#57F287]" />
                  <span>Simulate Member Join (GuildMemberAdd)</span>
                </div>
                <p className="text-xs text-[#949BA4]">
                  Tests the live saved configuration for {guild.name}, including bot filtering, duplicate protection, DM fallback, and multi-channel delivery.
                </p>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    value={simUsername}
                    onChange={(e) => setSimUsername(e.target.value)}
                    placeholder="Joining username"
                    className="rounded-lg border border-[#3F4147] bg-[#1E1F22] px-3 py-1.5 text-xs text-white"
                  />
                  <div className="flex items-center gap-3 text-xs text-[#DBDEE1]">
                    <label className="flex cursor-pointer items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={simIsBot}
                        onChange={(e) => setSimIsBot(e.target.checked)}
                      />
                      Bot account
                    </label>
                    <label className="flex cursor-pointer items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={simDmClosed}
                        onChange={(e) => setSimDmClosed(e.target.checked)}
                      />
                      DMs closed
                    </label>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      const eventId = `join:${selectedGuildId}:sim_${Date.now()}`;
                      setLastSimEventId(eventId);
                      void runAction("simulate_join", {
                        simulation: {
                          memberId: `700${Date.now()}`,
                          username: simUsername,
                          isBot: simIsBot,
                          dmClosed: simDmClosed,
                          eventId,
                        },
                      });
                    }}
                    className="flex items-center gap-1.5 rounded-lg bg-[#248046] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1A6334] disabled:opacity-50"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    Simulate Join
                  </button>

                  {lastSimEventId && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void runAction("simulate_join", {
                          simulation: {
                            memberId: "700000000000000099",
                            username: simUsername,
                            isBot: simIsBot,
                            dmClosed: simDmClosed,
                            eventId: lastSimEventId,
                          },
                        })
                      }
                      className="rounded-lg border border-[#3F4147] bg-[#1E1F22] px-3 py-2 text-xs font-semibold text-[#DBDEE1] hover:bg-[#35373C]"
                    >
                      Replay Duplicate Event
                    </button>
                  )}
                </div>

                {deliveredMessages.length > 0 && (
                  <div className="space-y-2 pt-2">
                    <div className="text-xs font-semibold text-white">
                      Delivered Channel Output ({deliveredMessages.length})
                    </div>
                    {deliveredMessages.map((msg, idx) => (
                      <DiscordMessagePreview
                        key={idx}
                        channelLabel={msg.channelName}
                        preview={{
                          content: msg.content,
                          embed: msg.embed,
                          plainAttachmentUrl: msg.plainAttachmentUrl,
                          mentionsMember: msg.mentionsMember,
                        }}
                      />
                    ))}
                  </div>
                )}

                {dmPreview && (
                  <div
                    className={`rounded-lg border p-2.5 text-xs ${
                      dmPreview.sent
                        ? "border-[#248046]/50 bg-[#248046]/10 text-[#86EFAC]"
                        : "border-[#F0B232]/50 bg-[#F0B232]/10 text-[#FEE75C]"
                    }`}
                  >
                    {dmPreview.sent
                      ? `Private DM delivered: "${dmPreview.content}"`
                      : `Private DM skipped: ${dmPreview.error}`}
                  </div>
                )}
              </div>

              {/* Recent Join & Test Log */}
              <div className="rounded-2xl border border-[#3F4147] bg-[#2B2D31] p-4 space-y-2.5">
                <div className="flex items-center gap-2 text-sm font-semibold text-white">
                  <Bell className="h-4 w-4 text-[#FEE75C]" />
                  <span>Recent Join & Test Events</span>
                </div>
                {recentEvents.length === 0 ? (
                  <p className="text-xs text-[#949BA4]">
                    No join or test events recorded for this server yet.
                  </p>
                ) : (
                  <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
                    {recentEvents.map((ev) => (
                      <div
                        key={ev.id}
                        className="rounded-lg border border-[#3F4147] bg-[#1E1F22] px-3 py-2 text-xs"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-white">
                            {ev.username}{" "}
                            <span className="ml-1 rounded bg-[#2B2D31] px-1.5 py-0.5 text-[10px] text-[#C9CDFB]">
                              {ev.isTest ? "Test" : ev.isBot ? "Bot Join" : "Member Join"}
                            </span>
                          </span>
                          <span
                            className={`text-[11px] font-semibold ${
                              ev.status === "sent"
                                ? "text-[#57F287]"
                                : ev.status === "partial"
                                  ? "text-[#FEE75C]"
                                  : "text-[#FCA5A5]"
                            }`}
                          >
                            {ev.status}
                          </span>
                        </div>
                        <div className="mt-1 text-[11px] text-[#949BA4]">
                          Channels sent: {ev.channelsSent.length} | DM:{" "}
                          {ev.dmSent ? "Sent" : "No"}
                          {ev.errorSummary ? ` | ${ev.errorSummary}` : ""}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </aside>
          </div>
        )}
      </main>
    </div>
  );
}
