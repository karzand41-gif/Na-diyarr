const http = require("http"), fs = require("fs"), path = require("path");
const { WebSocketServer } = require("ws");

const PORT = process.env.PORT || 3000;
const page = fs.readFileSync(path.join(__dirname, "public", "index.html"));

const server = http.createServer((req, res) => {
  if (req.url === "/healthz") return res.end("ok");
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  res.end(page);
});

const wss = new WebSocketServer({ server, maxPayload: 300 * 1024 });
const waiting = [];

const send = (c, o) => c.ws.readyState === 1 && c.ws.send(JSON.stringify(o));
const unwait = (c) => { const i = waiting.indexOf(c); if (i > -1) waiting.splice(i, 1); };
const count = () => {
  const n = wss.clients.size;
  wss.clients.forEach((w) => w.readyState === 1 && w.send(JSON.stringify({ t: "count", n })));
};

function leave(c) {
  unwait(c);
  const p = c.partner;
  if (p) {
    c.partner = null; p.partner = null;
    c.last = p; p.last = c;
    send(p, { t: "left" });
  }
}

function search(c, g) {
  leave(c);
  if (g) c.g = g === "f" ? "f" : "m";
  const i = waiting.findIndex((w) => w !== c && w !== c.last && c !== w.last);
  if (i > -1) {
    const p = waiting.splice(i, 1)[0];
    c.partner = p; p.partner = c;
    send(c, { t: "match", g: p.g });
    send(p, { t: "match", g: c.g });
  } else {
    waiting.push(c);
  }
}

wss.on("connection", (ws) => {
  const c = { ws, partner: null, g: "m", hits: 0, last: null };
  const iv = setInterval(() => (c.hits = 0), 1000);
  count();

  ws.on("message", (raw) => {
    if (++c.hits > 20) return;
    let m; try { m = JSON.parse(raw); } catch { return; }
    switch (m.t) {
      case "search": search(c, m.g); break;
      case "next": search(c); break;
      case "cancel": leave(c); break;
      case "ty": c.partner && send(c.partner, { t: "ty" }); break;
      case "m":
        if (c.partner && typeof m.x === "string") send(c.partner, { t: "m", x: m.x.slice(0, 500) });
        break;
      case "media":
        if (c.partner && typeof m.d === "string" && m.d.length < 250000 &&
          ((m.k === "i" && m.d.startsWith("data:image/jpeg;base64,")) ||
           (m.k === "a" && m.d.startsWith("data:audio/"))))
          send(c.partner, { t: "media", k: m.k, d: m.d });
        break;
    }
  });

  ws.on("close", () => { clearInterval(iv); leave(c); count(); });
});

server.listen(PORT, () => console.log("nadiyar running on :" + PORT));
