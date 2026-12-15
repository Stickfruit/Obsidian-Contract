import "dotenv/config";
import express from "express";
import fs from "fs";
import http from "http";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { WebSocketServer, WebSocket } from "ws";
import { GoogleGenAI, ThinkingLevel } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === "production";

const ttsCache = new Map<string, string>();

let cachedAi: GoogleGenAI | null = null;
function getGenAI(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    return null;
  }
  if (!cachedAi) {
    cachedAi = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
  }
  return cachedAi;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "1mb" }));

  app.get("/api/health", (_req, res) => {
    const hasKey = Boolean(
      process.env.GEMINI_API_KEY &&
        process.env.GEMINI_API_KEY !== "MY_GEMINI_API_KEY",
    );
    res.json({ ok: true, ttsReady: hasKey, aiChatReady: hasKey });
  });

  app.post("/api/tts", async (req, res) => {
    try {
      const { text, voiceName, style } = req.body as {
        text?: string;
        voiceName?: string;
        style?: string;
      };

      if (!text || typeof text !== "string" || text.trim().length === 0) {
        res.status(400).json({ error: "Missing text for speech synthesis." });
        return;
      }

      const safeVoice = voiceName || "Fenrir";
      const safeStyle = style || "Calm, cinematic delivery";
      const cacheKey = `${safeVoice}|${safeStyle}|${text.trim()}`;

      const hit = ttsCache.get(cacheKey);
      if (hit) {
        res.json({ audioBase64: hit, mimeType: "audio/wav", cached: true });
        return;
      }

      const ai = getGenAI();
      if (!ai) {
        res.status(503).json({
          error: "GEMINI_API_KEY is not configured on the server.",
        });
        return;
      }

      const response = await ai.models.generateContent({
        model: "gemini-3.8-flash-lite-tts",
        contents: [
          {
            role: "user",
            parts: [
              {
                text: text.trim(),
                speechMetadata: {
                  style: safeStyle,
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ["AUDIO"],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: safeVoice },
            },
          },
        },
      });

      const base64Audio =
        response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;

      if (!base64Audio) {
        res.status(502).json({
          error: "TTS model returned no audio data.",
        });
        return;
      }

      ttsCache.set(cacheKey, base64Audio);
      res.json({
        audioBase64: base64Audio,
        mimeType: "audio/wav",
        cached: false,
      });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Failed to synthesize speech.";
      console.error("TTS error:", message);
      res.status(500).json({ error: message });
    }
  });

  app.post("/api/npc-chat", async (req, res) => {
    try {
      const {
        npcName,
        npcRole,
        zone,
        wantedLevel,
        equippedWeapon,
        language,
        playerMessage,
        history,
      } = req.body as {
        npcName?: string;
        npcRole?: string;
        zone?: string;
        wantedLevel?: number;
        equippedWeapon?: string;
        language?: string;
        playerMessage?: string;
        history?: Array<{ sender: string; text: string }>;
      };

      if (!playerMessage || typeof playerMessage !== "string") {
        res.status(400).json({ error: "Missing player message." });
        return;
      }

      const ai = getGenAI();
      if (!ai) {
        res.status(503).json({
          error: "GEMINI_API_KEY is not configured for NPC conversations.",
        });
        return;
      }

      const roleDescription =
        npcRole === "clerk"
          ? "shopkeeper/bartender"
          : npcRole === "civilian"
            ? "city resident"
            : npcRole === "target"
              ? "arrogant syndicate boss"
              : npcRole === "police"
                ? "police officer"
                : "street guard";

      const langName =
        language === "es"
          ? "Spanish"
          : language === "fr"
            ? "French"
            : language === "ja"
              ? "Japanese"
              : "English";

      const contextLines = (history || [])
        .slice(-3)
        .map((h) => `${h.sender === "player" ? "Player" : "NPC"}: ${h.text}`)
        .join("\n");

      const prompt = [
        `NPC: ${npcName || "Resident"} (${roleDescription}) in ${zone || "Downtown"}. Wanted=${wantedLevel ?? 0}, Gear=${equippedWeapon || "unarmed"}.`,
        contextLines ? `Recent:\n${contextLines}` : "",
        `Player: "${playerMessage.trim()}"`,
        `Output format: [mood] reply. Mood must be one of calm, nervous, hostile, flee. Reply in ${langName}, 1 short spoken sentence (<22 words).`,
      ]
        .filter(Boolean)
        .join("\n");

      const parseTaggedReply = (raw: string) => {
        const trimmed = raw.trim();
        const match = /^\[(calm|nervous|hostile|flee)\]\s*(.*)$/is.exec(trimmed);
        if (match) {
          return {
            mood: match[1].toLowerCase(),
            reply:
              match[2].trim() || "Keep moving, pal. Rough night out there.",
          };
        }
        return {
          mood: "calm",
          reply: trimmed || "Keep moving, pal. Rough night out there.",
        };
      };

      const wantStream = req.query.stream === "1";

      if (wantStream) {
        res.setHeader("Content-Type", "text/event-stream");
        res.setHeader("Cache-Control", "no-cache, no-transform");
        res.setHeader("Connection", "keep-alive");
        res.flushHeaders?.();

        let fullText = "";
        const stream = await ai.models.generateContentStream({
          model: "gemini-3.1-flash-lite",
          contents: prompt,
          config: {
            systemInstruction: `Stay in character as a street-level open-world city NPC. Always start with [calm], [nervous], [hostile], or [flee], then 1 concise spoken sentence in ${langName}.`,
            thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          },
        });

        for await (const chunk of stream) {
          const piece = chunk.text ?? "";
          if (!piece) continue;
          fullText += piece;
          const partial = parseTaggedReply(fullText);
          res.write(
            `data: ${JSON.stringify({
              partial: partial.reply,
              mood: partial.mood,
              done: false,
            })}\n\n`,
          );
        }

        const finalResult = parseTaggedReply(fullText);
        res.write(
          `data: ${JSON.stringify({
            reply: finalResult.reply,
            mood: finalResult.mood,
            done: true,
          })}\n\n`,
        );
        res.end();
        return;
      }

      const response = await ai.models.generateContent({
        model: "gemini-3.1-flash-lite",
        contents: prompt,
        config: {
          systemInstruction: `Stay in character as a street-level open-world city NPC. Always start with [calm], [nervous], [hostile], or [flee], then 1 concise spoken sentence in ${langName}.`,
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        },
      });

      const result = parseTaggedReply(response.text ?? "");
      res.json(result);
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Failed to generate NPC reply.";
      console.error("NPC chat error:", message);
      if (res.headersSent) {
        res.write(`data: ${JSON.stringify({ error: message, done: true })}\n\n`);
        res.end();
      } else {
        res.status(500).json({ error: message });
      }
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("/{*splat}", (_req, res) => {
      const indexHtml = path.join(distDir, "index.html");
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send("Build artifacts not found.");
      }
    });
  }

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ server: httpServer, path: "/ws" });

  interface RoomPlayer {
    id: string;
    name: string;
    room: string;
    mapId: string;
    x: number;
    y: number;
    z: number;
    yaw: number;
    outfit: string;
    weapon: string;
    consumable: string | null;
    inVehicle: boolean;
    vehicleVariant: string | null;
    speed: number;
    crouching: boolean;
    moving: boolean;
  }

  interface ClientRecord {
    ws: WebSocket;
    player: RoomPlayer;
  }

  const rooms = new Map<string, Map<string, ClientRecord>>();
  const roomCollectedTrash = new Map<string, Set<string>>();

  const sanitizeRoom = (raw: unknown): string => {
    const str = typeof raw === "string" ? raw.trim().toUpperCase() : "";
    const clean = str.replace(/[^A-Z0-9_-]/g, "").slice(0, 16);
    return clean || "OBSIDIAN-1";
  };

  const broadcastRoom = (roomCode: string, payload: unknown, excludeId?: string) => {
    const roomMap = rooms.get(roomCode);
    if (!roomMap) return;
    const raw = JSON.stringify(payload);
    for (const [peerId, rec] of roomMap.entries()) {
      if (excludeId && peerId === excludeId) continue;
      if (rec.ws.readyState === WebSocket.OPEN) {
        rec.ws.send(raw);
      }
    }
  };

  wss.on("connection", (ws) => {
    const clientId = crypto.randomUUID();
    let currentRoom: string | null = null;

    const leaveCurrentRoom = () => {
      if (!currentRoom) return;
      const roomMap = rooms.get(currentRoom);
      if (roomMap) {
        roomMap.delete(clientId);
        broadcastRoom(currentRoom, { type: "player:left", clientId });
        broadcastRoom(currentRoom, { type: "room:count", count: roomMap.size });
        if (roomMap.size === 0) {
          rooms.delete(currentRoom);
          roomCollectedTrash.delete(currentRoom);
        }
      }
      currentRoom = null;
    };

    ws.on("message", (buf) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(buf.toString()) as Record<string, unknown>;
      } catch {
        return;
      }

      if (msg.type === "join") {
        leaveCurrentRoom();
        const roomCode = sanitizeRoom(msg.room);
        currentRoom = roomCode;
        let roomMap = rooms.get(roomCode);
        if (!roomMap) {
          roomMap = new Map<string, ClientRecord>();
          rooms.set(roomCode, roomMap);
        }
        const safeName =
          typeof msg.name === "string" && msg.name.trim()
            ? msg.name.trim().slice(0, 20)
            : `Operative-${clientId.slice(0, 4).toUpperCase()}`;

        const player: RoomPlayer = {
          id: clientId,
          name: safeName,
          room: roomCode,
          mapId: typeof msg.mapId === "string" ? msg.mapId : "city",
          x: Number.isFinite(Number(msg.x)) ? Number(msg.x) : 0,
          y: Number.isFinite(Number(msg.y)) ? Number(msg.y) : 0,
          z: Number.isFinite(Number(msg.z)) ? Number(msg.z) : 44,
          yaw: Number.isFinite(Number(msg.yaw)) ? Number(msg.yaw) : Math.PI,
          outfit: typeof msg.outfit === "string" ? msg.outfit : "tactical",
          weapon: typeof msg.weapon === "string" ? msg.weapon : "blades",
          consumable: typeof msg.consumable === "string" ? msg.consumable : null,
          inVehicle: Boolean(msg.inVehicle),
          vehicleVariant: typeof msg.vehicleVariant === "string" ? msg.vehicleVariant : null,
          speed: Number.isFinite(Number(msg.speed)) ? Number(msg.speed) : 0,
          crouching: Boolean(msg.crouching),
          moving: Boolean(msg.moving),
        };

        const existingPlayers = Array.from(roomMap.values()).map((r) => r.player);
        const collectedTrash = Array.from(roomCollectedTrash.get(roomCode) ?? []);
        roomMap.set(clientId, { ws, player });

        if (ws.readyState === WebSocket.OPEN) {
          ws.send(
            JSON.stringify({
              type: "welcome",
              clientId,
              room: roomCode,
              players: existingPlayers,
              collectedTrash,
              count: roomMap.size,
            }),
          );
        }

        broadcastRoom(roomCode, { type: "player:joined", player, count: roomMap.size }, clientId);
        broadcastRoom(roomCode, { type: "room:count", count: roomMap.size });
        return;
      }

      if (!currentRoom) return;
      const roomMap = rooms.get(currentRoom);
      const record = roomMap?.get(clientId);
      if (!record) return;

      if (msg.type === "state") {
        const p = record.player;
        if (typeof msg.mapId === "string") p.mapId = msg.mapId;
        if (Number.isFinite(Number(msg.x))) p.x = Number(msg.x);
        if (Number.isFinite(Number(msg.y))) p.y = Number(msg.y);
        if (Number.isFinite(Number(msg.z))) p.z = Number(msg.z);
        if (Number.isFinite(Number(msg.yaw))) p.yaw = Number(msg.yaw);
        if (typeof msg.outfit === "string") p.outfit = msg.outfit;
        if (typeof msg.weapon === "string") p.weapon = msg.weapon;
        p.consumable = typeof msg.consumable === "string" ? msg.consumable : null;
        p.inVehicle = Boolean(msg.inVehicle);
        p.vehicleVariant = typeof msg.vehicleVariant === "string" ? msg.vehicleVariant : null;
        if (Number.isFinite(Number(msg.speed))) p.speed = Number(msg.speed);
        p.crouching = Boolean(msg.crouching);
        p.moving = Boolean(msg.moving);

        broadcastRoom(currentRoom, { type: "player:state", player: p }, clientId);
      } else if (msg.type === "trash:collect" && typeof msg.trashId === "string") {
        let trashSet = roomCollectedTrash.get(currentRoom);
        if (!trashSet) {
          trashSet = new Set<string>();
          roomCollectedTrash.set(currentRoom, trashSet);
        }
        trashSet.add(msg.trashId);
        broadcastRoom(
          currentRoom,
          { type: "trash:collected", trashId: msg.trashId, by: clientId },
          clientId,
        );
      }
    });

    ws.on("close", leaveCurrentRoom);
    ws.on("error", leaveCurrentRoom);
  });

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Obsidian Contract server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
