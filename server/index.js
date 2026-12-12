import express from "express";
import { WebSocketServer } from "ws";
import * as Y from "yjs";
import * as syncProtocol from "y-protocols/sync";
import * as awarenessProtocol from "y-protocols/awareness";
import * as encoding from "lib0/encoding";
import * as decoding from "lib0/decoding";
import Database from "better-sqlite3";

const PORT = process.env.PORT || 3001;
const DB_PATH = process.env.DB_PATH || "server/chai-docs.db";

// --- SQLite persistence ---
const db = new Database(DB_PATH);
db.pragma("journal_mode = WAL");
db.exec(`
  CREATE TABLE IF NOT EXISTS documents (
    slug TEXT PRIMARY KEY,
    yjs_state BLOB NOT NULL,
    updated_at TEXT NOT NULL
  )
`);

const msgSync = 0;
const msgAwareness = 1;

// --- In-memory Yjs docs ---
class DocRoom {
  constructor(slug) {
    this.slug = slug;
    this.doc = new Y.Doc();
    this.awareness = new awarenessProtocol.Awareness(this.doc);
    this.clients = new Set(); // Set<ws>

    const stored = db.prepare("SELECT yjs_state FROM documents WHERE slug = ?").get(slug);
    if (stored) {
      Y.applyUpdate(this.doc, new Uint8Array(stored.yjs_state));
    }

    // When the Yjs doc changes locally, broadcast the update to all other clients
    this.doc.on("update", (update, origin) => {
      if (origin === this) return;
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, msgSync);
      syncProtocol.writeUpdate(encoder, update);
      const buf = encoding.toUint8Array(encoder);
      for (const client of this.clients) {
        if (client !== origin && client.readyState === 1 /* OPEN */) {
          client.send(buf);
        }
      }
    });

    // When awareness state changes, broadcast to all other clients
    this.awareness.on("update", ({ added, updated, removed }, origin) => {
      const changed = added.concat(updated, removed);
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, msgAwareness);
      encoding.writeVarUint8Array(
        encoder,
        awarenessProtocol.encodeAwarenessUpdate(this.awareness, changed)
      );
      const buf = encoding.toUint8Array(encoder);
      for (const client of this.clients) {
        if (client !== origin && client.readyState === 1) {
          client.send(buf);
        }
      }
    });
  }

  persist() {
    db.prepare(
      "INSERT OR REPLACE INTO documents (slug, yjs_state, updated_at) VALUES (?, ?, ?)"
    ).run(this.slug, Buffer.from(Y.encodeStateAsUpdate(this.doc)), new Date().toISOString());
  }

  destroy() {
    this.doc.destroy();
  }
}

const rooms = new Map(); // slug -> DocRoom

function getRoom(slug) {
  let room = rooms.get(slug);
  if (!room) {
    room = new DocRoom(slug);
    rooms.set(slug, room);
  }
  return room;
}

// --- Express & WebSocket ---
const app = express();
app.use(express.static("dist"));
app.get("/api/health", (_req, res) => res.json({ ok: true }));
app.get("/{*path}", (_req, res) => res.sendFile("index.html", { root: "dist" }));

const server = app.listen(PORT, () => {
  console.log(`Chai Docs running on http://localhost:${PORT}`);
});

const wss = new WebSocketServer({ noServer: true });

server.on("upgrade", (request, socket, head) => {
  const url = new URL(request.url, "http://localhost");
  const slug = url.pathname.slice(1);

  if (!slug || slug.includes(".")) {
    socket.destroy();
    return;
  }

  const room = getRoom(slug);

  wss.handleUpgrade(request, socket, head, (ws) => {
    room.clients.add(ws);

    // Send sync step 1 (current doc state) to the new client
    const syncEnc = encoding.createEncoder();
    encoding.writeVarUint(syncEnc, msgSync);
    syncProtocol.writeSyncStep1(syncEnc, room.doc);
    ws.send(encoding.toUint8Array(syncEnc));

    // Send existing awareness states
    const states = room.awareness.getStates();
    if (states.size > 0) {
      const awEnc = encoding.createEncoder();
      encoding.writeVarUint(awEnc, msgAwareness);
      encoding.writeVarUint8Array(
        awEnc,
        awarenessProtocol.encodeAwarenessUpdate(room.awareness, Array.from(states.keys()))
      );
      ws.send(encoding.toUint8Array(awEnc));
    }

    wss.emit("connection", ws, request, slug);
  });
});

wss.on("connection", (ws, _req, slug) => {
  const room = rooms.get(slug);
  if (!room) { ws.close(); return; }

  ws.on("message", (data) => {
    const decoder = decoding.createDecoder(new Uint8Array(data));
    const encoder = encoding.createEncoder();
    const messageType = decoding.readVarUint(decoder);

    switch (messageType) {
      case msgSync: {
        encoding.writeVarUint(encoder, msgSync);
        syncProtocol.readSyncMessage(decoder, encoder, room.doc, ws);
        break;
      }
      case msgAwareness: {
        awarenessProtocol.applyAwarenessUpdate(
          room.awareness,
          decoding.readVarUint8Array(decoder),
          ws
        );
        break;
      }
    }

    if (encoding.length(encoder) > 1) {
      ws.send(encoding.toUint8Array(encoder));
    }
  });

  ws.on("close", () => {
    room.clients.delete(ws);
    if (room.clients.size === 0) {
      room.persist();
      setTimeout(() => {
        const r = rooms.get(slug);
        if (r && r.clients.size === 0) {
          r.persist();
          r.destroy();
          rooms.delete(slug);
        }
      }, 30000);
    }
  });

  ws.on("error", () => room.clients.delete(ws));
});

// Periodic persistence
setInterval(() => {
  for (const room of rooms.values()) {
    if (room.clients.size > 0) room.persist();
  }
}, 30000);

// Graceful shutdown
const shutdown = () => {
  for (const room of rooms.values()) room.persist();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
