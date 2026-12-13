import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.HOST || '';
const TRACE_DIR = path.join(__dirname, 'data', 'trace');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  const relPath = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const fullPath = path.resolve(__dirname, relPath);

  if (!fullPath.startsWith(__dirname)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  fs.stat(fullPath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    const ext = path.extname(fullPath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    fs.createReadStream(fullPath).pipe(res);
  });
});

/* ------------------------------------------------------------------
 * 零依赖 WebSocket 消息中枢 (/ws)
 * 孪生、判定内核、固定端与移动基准 ESP32 采集终端都连到这里；任一方发来的 JSON 消息
 * 原样广播给其余所有连接，并追加写入 data/trace/<日期>.jsonl 作为留痕。
 * 消息格式见 docs/sentinel/protocol.md
 * ------------------------------------------------------------------ */
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const clients = new Set();

function encodeFrame(payload, opcode = 0x1) {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(payload, 'utf8');
  const len = data.length;
  let header;
  if (len < 126) {
    header = Buffer.from([0x80 | opcode, len]);
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, data]);
}

function traceWrite(line) {
  const day = new Date().toISOString().slice(0, 10);
  fs.mkdir(TRACE_DIR, { recursive: true }, () => {
    fs.appendFile(path.join(TRACE_DIR, `${day}.jsonl`), line + '\n', () => {});
  });
}

function broadcast(text, from) {
  const frame = encodeFrame(text);
  for (const c of clients) {
    if (c !== from && !c.socket.destroyed) c.socket.write(frame);
  }
}

function handleMessage(client, text) {
  let msg;
  try {
    msg = JSON.parse(text);
  } catch (e) {
    client.socket.write(encodeFrame(JSON.stringify({ type: 'error', reason: 'invalid_json' })));
    return;
  }
  if (!msg || typeof msg.type !== 'string') return;
  if (!msg.ts) msg.ts = Date.now();
  if (msg.type === 'hello') {
    client.role = String(msg.role || 'unknown');
    client.name = String(msg.name || client.role);
  }
  msg.from = client.role;
  const out = JSON.stringify(msg);
  traceWrite(out);
  broadcast(out, client);
}

server.on('upgrade', (req, socket) => {
  const urlPath = (req.url || '').split('?')[0];
  const key = req.headers['sec-websocket-key'];
  if (urlPath !== '/ws' || !key) {
    socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
    return;
  }
  const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
  );
  socket.setNoDelay(true);

  const client = { socket, role: 'unknown', name: 'unknown' };
  clients.add(client);
  let buf = Buffer.alloc(0);
  let fragments = [];

  socket.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 2) {
      const fin = (buf[0] & 0x80) !== 0;
      const opcode = buf[0] & 0x0f;
      const masked = (buf[1] & 0x80) !== 0;
      let len = buf[1] & 0x7f;
      let offset = 2;
      if (len === 126) {
        if (buf.length < 4) return;
        len = buf.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (buf.length < 10) return;
        len = Number(buf.readBigUInt64BE(2));
        offset = 10;
      }
      const maskLen = masked ? 4 : 0;
      if (buf.length < offset + maskLen + len) return;
      const mask = masked ? buf.subarray(offset, offset + 4) : null;
      const payload = Buffer.from(buf.subarray(offset + maskLen, offset + maskLen + len));
      if (mask) for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
      buf = buf.subarray(offset + maskLen + len);

      if (opcode === 0x8) {
        socket.end(encodeFrame(Buffer.alloc(0), 0x8));
        return;
      }
      if (opcode === 0x9) {
        socket.write(encodeFrame(payload, 0xa));
        continue;
      }
      if (opcode === 0xa) continue;
      if (opcode === 0x1 || opcode === 0x0) {
        fragments.push(payload);
        if (fin) {
          const text = Buffer.concat(fragments).toString('utf8');
          fragments = [];
          handleMessage(client, text);
        }
      }
    }
  });

  const drop = () => {
    const wasEdge = client.role === 'terminal' || client.role === 'kernel';
    clients.delete(client);
    if (wasEdge) {
      const stillHasEdge = Array.from(clients).some((c) => c.role === 'terminal' || c.role === 'kernel');
      if (!stillHasEdge) {
        const offlineMsg = JSON.stringify({
          type: 'link',
          from: 'hub',
          state: 'offline',
          reason: 'terminal_disconnected',
          ts: Date.now(),
        });
        traceWrite(offlineMsg);
        broadcast(offlineMsg, client);
      }
    }
  };
  socket.on('close', drop);
  socket.on('error', drop);
});

function getLanIPv4List() {
  const res = [];
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        res.push(net.address);
      }
    }
  }
  return res;
}

const onListening = () => {
  const hostLabel = HOST || '127.0.0.1';
  console.log(`Sentinel twin serving at http://${hostLabel}:${PORT}  (WebSocket hub: ws://${hostLabel}:${PORT}/ws)`);
  const lans = getLanIPv4List();
  if (lans.length > 0) {
    lans.forEach((ip) => console.log(`  LAN WebSocket for ESP32: ws://${ip}:${PORT}/ws`));
  }
};
if (HOST) {
  server.listen(PORT, HOST, onListening);
} else {
  server.listen(PORT, onListening);
}
