"use client";

import React from "react";
import type { EmbedFieldConfig } from "@/db/schema";

export interface WebPreviewData {
  content?: string;
  embed?: {
    title?: string;
    description?: string;
    color: string;
    authorName?: string;
    authorIconUrl?: string;
    footerText?: string;
    footerIconUrl?: string;
    thumbnailUrl?: string;
    imageUrl?: string;
    timestampIso?: string;
    fields: EmbedFieldConfig[];
  };
  plainAttachmentUrl?: string;
  mentionsMember: boolean;
}

interface Props {
  preview: WebPreviewData;
  channelLabel?: string;
  memberUsername?: string;
}

function renderDiscordMentions(text: string, mentionsMember: boolean) {
  const parts = text.split(/(<@\d+>)/g);
  return parts.map((part, idx) => {
    if (/^<@\d+>$/.test(part)) {
      return (
        <span
          key={idx}
          className={`inline-block rounded px-1 py-0.5 text-sm font-medium ${
            mentionsMember
              ? "bg-[#5865F2]/30 text-[#C9CDFB]"
              : "bg-[#404249] text-[#DBDEE1]"
          }`}
        >
          @alex_gamer
        </span>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export function DiscordMessagePreview({ preview, channelLabel }: Props) {
  return (
    <div className="rounded-xl border border-[#3F4147] bg-[#313338] p-4 shadow-sm">
      {channelLabel && (
        <div className="mb-3 flex items-center justify-between border-b border-[#3F4147] pb-2 text-xs text-[#949BA4]">
          <span className="font-medium text-[#DBDEE1]">#{channelLabel}</span>
          <span>
            {preview.mentionsMember ? "Pings joining member" : "No ping sent"}
          </span>
        </div>
      )}

      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#5865F2] text-sm font-bold text-white">
          W
        </div>

        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-white">WelcomeBot</span>
            <span className="rounded bg-[#5865F2] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">
              APP
            </span>
            <span className="text-xs text-[#949BA4]">Today at 12:00 PM</span>
          </div>

          {preview.content && (
            <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-[#DBDEE1]">
              {renderDiscordMentions(preview.content, preview.mentionsMember)}
            </p>
          )}

          {preview.plainAttachmentUrl && (
            <div className="overflow-hidden rounded-lg border border-[#3F4147] bg-[#2B2D31] max-w-sm">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={preview.plainAttachmentUrl}
                alt="Welcome attachment"
                className="max-h-60 w-full object-cover"
              />
            </div>
          )}

          {preview.embed && (
            <div
              className="max-w-lg overflow-hidden rounded border-l-4 bg-[#2B2D31] p-3.5"
              style={{ borderLeftColor: preview.embed.color || "#5865F2" }}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1.5">
                  {preview.embed.authorName && (
                    <div className="flex items-center gap-2 text-xs font-semibold text-white">
                      {preview.embed.authorIconUrl && (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={preview.embed.authorIconUrl}
                          alt="Author icon"
                          className="h-5 w-5 rounded-full object-cover"
                        />
                      )}
                      <span>{preview.embed.authorName}</span>
                    </div>
                  )}

                  {preview.embed.title && (
                    <h4 className="text-base font-semibold text-white">
                      {preview.embed.title}
                    </h4>
                  )}

                  {preview.embed.description && (
                    <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-[#DBDEE1]">
                      {renderDiscordMentions(
                        preview.embed.description,
                        preview.mentionsMember
                      )}
                    </p>
                  )}

                  {preview.embed.fields.length > 0 && (
                    <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {preview.embed.fields.map((field, idx) => (
                        <div
                          key={idx}
                          className={field.inline ? "col-span-1" : "sm:col-span-2"}
                        >
                          <div className="text-xs font-semibold text-white">
                            {field.name}
                          </div>
                          <div className="whitespace-pre-wrap text-xs text-[#DBDEE1]">
                            {field.value}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {preview.embed.thumbnailUrl && (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={preview.embed.thumbnailUrl}
                    alt="Embed thumbnail"
                    className="h-16 w-16 shrink-0 rounded-md object-cover"
                  />
                )}
              </div>

              {preview.embed.imageUrl && (
                <div className="mt-3 overflow-hidden rounded-md">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={preview.embed.imageUrl}
                    alt="Welcome banner"
                    className="max-h-64 w-full object-cover"
                  />
                </div>
              )}

              {(preview.embed.footerText || preview.embed.timestampIso) && (
                <div className="mt-3 flex items-center gap-2 text-[11px] text-[#949BA4]">
                  {preview.embed.footerIconUrl && (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={preview.embed.footerIconUrl}
                      alt="Footer icon"
                      className="h-4 w-4 rounded-full object-cover"
                    />
                  )}
                  <span>
                    {[
                      preview.embed.footerText,
                      preview.embed.timestampIso ? "Today at 12:00 PM" : "",
                    ]
                      .filter(Boolean)
                      .join(" | ")}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
