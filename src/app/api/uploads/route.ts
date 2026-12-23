import { UNAUTHORIZED_MESSAGE } from "@/welcome/constants";
import { canConfigureWelcome } from "@/welcome/permissions";
import { saveWelcomeAsset } from "@/welcome/store";
import { validateUploadedImage } from "@/welcome/validation";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const formData = await request.formData();
    const guildId = String(formData.get("guildId") ?? "").trim();
    const inGuild = String(formData.get("inGuild") ?? "true") === "true";
    const isAdministrator =
      String(formData.get("isAdministrator") ?? "false") === "true";
    const hasManageGuild =
      String(formData.get("hasManageGuild") ?? "false") === "true";

    if (!inGuild || !guildId) {
      return Response.json(
        { ok: false, error: "Uploads only work inside a server." },
        { status: 400 }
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

    const file = formData.get("file");
    if (!file || !(file instanceof File)) {
      return Response.json(
        { ok: false, error: "Please select an image file to upload." },
        { status: 400 }
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const validation = validateUploadedImage(buffer, file.name);

    if (!validation.valid || !validation.mimeType || !validation.safeFilename) {
      return Response.json(
        { ok: false, error: validation.error ?? "Invalid image file." },
        { status: 400 }
      );
    }

    const saved = await saveWelcomeAsset(
      guildId,
      validation.safeFilename,
      validation.mimeType,
      buffer
    );

    return Response.json({
      ok: true,
      assetId: saved.id,
      filename: saved.filename,
      mimeType: saved.mimeType,
      sizeBytes: saved.sizeBytes,
      url: `/api/uploads/${saved.id}`,
    });
  } catch (err) {
    return Response.json(
      {
        ok: false,
        error:
          err instanceof Error ? err.message : "Failed to upload image.",
      },
      { status: 500 }
    );
  }
}
