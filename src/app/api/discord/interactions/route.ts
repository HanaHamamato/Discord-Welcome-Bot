import crypto from "node:crypto";

export const dynamic = "force-dynamic";

function verifyDiscordSignature(
  rawBody: string,
  signatureHex: string,
  timestamp: string,
  publicKeyHex: string
): boolean {
  try {
    // Wrap 32-byte Ed25519 public key in standard SubjectPublicKeyInfo DER prefix
    const spkiPrefix = Buffer.from("302a300506032b6570032100", "hex");
    const pubKeyBytes = Buffer.from(publicKeyHex, "hex");
    if (pubKeyBytes.length !== 32) return false;

    const keyObject = crypto.createPublicKey({
      key: Buffer.concat([spkiPrefix, pubKeyBytes]),
      format: "der",
      type: "spki",
    });

    const message = Buffer.from(timestamp + rawBody, "utf8");
    const signature = Buffer.from(signatureHex, "hex");
    return crypto.verify(null, message, keyObject, signature);
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  const publicKey = process.env.DISCORD_PUBLIC_KEY?.trim();
  if (!publicKey) {
    return Response.json(
      {
        error:
          "DISCORD_PUBLIC_KEY is not configured. Gateway mode handles interactions automatically when DISCORD_BOT_TOKEN is set.",
      },
      { status: 503 }
    );
  }

  const signature = request.headers.get("x-signature-ed25519") ?? "";
  const timestamp = request.headers.get("x-signature-timestamp") ?? "";
  const rawBody = await request.text();

  if (!verifyDiscordSignature(rawBody, signature, timestamp, publicKey)) {
    return new Response("Invalid request signature", { status: 401 });
  }

  const payload = JSON.parse(rawBody) as { type?: number };
  if (payload.type === 1) {
    return Response.json({ type: 1 });
  }

  return Response.json({
    type: 4,
    data: {
      content:
        "Use Gateway bot mode (DISCORD_BOT_TOKEN) for full modal file uploads and live channel access.",
      flags: 64,
    },
  });
}
