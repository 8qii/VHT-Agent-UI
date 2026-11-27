import http from 'node:http';
import https from 'node:https';
import { createHmac } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(fileURLToPath(new URL('./public/', import.meta.url)));
const mime = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.md': 'text/plain' };
const gateway = new URL(process.env.VHT_GATEWAY_URL || 'https://deploy.harriot.io.vn');
if (gateway.protocol !== 'https:' || gateway.href !== gateway.origin + '/') {
  throw new Error('VHT_GATEWAY_URL must be an HTTPS origin without credentials or a path.');
}
export const targets = {
  goose: process.env.VHT_BACKEND_URL || 'http://127.0.0.1:5062',
  dsh: process.env.VHT_DSH_BACKEND_URL || 'http://127.0.0.1:5062',
  'native-full-real': process.env.VHT_NATIVE_FULL_REAL_URL || 'http://127.0.0.1:5071',
  'native-real': process.env.VHT_NATIVE_REAL_URL || 'http://127.0.0.1:5069',
  'mcp-real': gateway.origin,
  'native-grouped': process.env.VHT_NATIVE_GROUPED_URL || 'http://127.0.0.1:5067',
  'mcp-grouped': process.env.VHT_MCP_GROUPED_URL || 'http://127.0.0.1:5068',
};
export const services = {
  goose: { transport: 'native', label: 'Local · localhost', caption: 'localhost:5062' },
  dsh: { label: 'VHT Backend DSH', caption: 'VHT-Agent-Backend-DSH' },
  'native-full-real': { transport: 'native', label: 'Native full · dữ liệu thật', caption: 'Native full · toàn bộ tool được cấp quyền', demoUser: '00000000-0000-0000-0000-000000000001', sourceNote: 'Native full · Nguồn khách hàng thật; nạp toàn bộ schema được cấp cho lượt chạy. DB, lịch sử và file riêng; Documents vẫn theo quyền đính kèm. Cùng handler và guard với MCP grouped.' },
  'native-real': { transport: 'native', label: 'Native grouped · dữ liệu thật', caption: 'Native grouped · nạp tool theo nhóm', demoUser: '00000000-0000-0000-0000-000000000001', sourceNote: 'Native grouped · Nguồn khách hàng thật; DB, file và bucket riêng. Hỗ trợ Query, Reporting, bản nháp Device Config và Documents qua API đính kèm. Accept là thao tác riêng, có thể TRY và tạo ConfigSetup Draft; không APPLY.' },
  'mcp-real': { transport: 'native', label: 'Server · 35.0.0.102', caption: 'Gateway · ' + gateway.host },
  'native-grouped': { transport: 'native', label: 'Native grouped', caption: 'Sandbox · JSONL → .NET worker', sandbox: true },
  'mcp-grouped': { label: 'MCP grouped', caption: 'Sandbox · MCP stdio → .NET server', sandbox: true },
};
for (const value of Object.values(targets)) {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('Backend URL must be an HTTP(S) origin without credentials.');
  }
}

function userId(value) {
  return typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)
    && value !== '00000000-0000-0000-0000-000000000000' ? value.toLowerCase() : null;
}
function tokenUserId(token) {
  if (typeof token !== 'string' || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) return null;
  // Compare the requested account locally; the Gateway verifies the signed token.
  try { return userId(JSON.parse(Buffer.from(token.split('.')[1], 'base64url')).sub); }
  catch { return null; }
}
function json(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(value));
}
async function loginToGateway(req, res) {
  const chunks = [];
  let size = 0, input;
  try {
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      if ((size += chunk.length) > 8192) {
        req.resume();
        return json(res, 413, { error: 'Thông tin đăng nhập quá dài.' });
      }
      chunks.push(chunk);
    }
    input = JSON.parse(Buffer.concat(chunks));
  } catch { return json(res, 400, { error: 'Thông tin đăng nhập không hợp lệ.' }); }
  const id = userId(input?.userId);
  const username = typeof input?.username === 'string' ? input.username.trim() : '';
  const password = typeof input?.password === 'string' ? input.password : '';
  if (!id || !username || !password) return json(res, 400, { error: 'Nhập x-user-id (UUID), tên đăng nhập và mật khẩu.' });
  try {
    const response = await fetch(new URL('/identity/api/auth/login', targets['mcp-real']), {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }),
    });
    if (!response.ok) {
      await response.body?.cancel();
      if ([400, 401, 403].includes(response.status)) return json(res, response.status, { error: 'Gateway từ chối đăng nhập. Kiểm tra tài khoản và mật khẩu.' });
      if (response.status === 429) return json(res, 429, { error: 'Quá nhiều lần đăng nhập. Vui lòng thử lại sau.' });
      return json(res, 502, { error: 'Gateway chưa thể xử lý đăng nhập.' });
    }
    const { accessToken } = await response.json();
    const actualId = tokenUserId(accessToken);
    if (!actualId) return json(res, 502, { error: 'Gateway không trả về thông tin xác thực hợp lệ.' });
    if (actualId !== id) return json(res, 403, { error: 'x-user-id không khớp với tài khoản đã đăng nhập.' });
    return json(res, 200, { accessToken });
  } catch { return json(res, 502, { error: 'Không kết nối được tới Identity qua Gateway.' }); }
}

export function createServer() {
  const gatewayOnly = process.env.VHT_UI_GATEWAY_ONLY === 'true';
  const serverBackend = 'http://127.0.0.1:5062';
  const publicUrl = process.env.VHT_UI_PUBLIC_HTTPS_ORIGIN
    ? new URL(process.env.VHT_UI_PUBLIC_HTTPS_ORIGIN) : null;
  if (publicUrl && (!gatewayOnly || publicUrl.protocol !== 'https:' || publicUrl.href !== publicUrl.origin + '/')) {
    throw new Error('VHT_UI_PUBLIC_HTTPS_ORIGIN requires Gateway-only mode and an HTTPS origin.');
  }
  const localKey = gatewayOnly ? undefined : process.env.VHT_UI_LOCAL_ADMIN_KEY;
  const localAdmin = Boolean(localKey);
  if (localAdmin && (Buffer.byteLength(localKey) < 32 || targets.goose !== 'http://127.0.0.1:5062')) {
    throw new Error('Local admin requires a dev-only signing key and the local Backend on 127.0.0.1:5062.');
  }
  const localToken = () => {
    const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
    const payload = encode({ iss: 'VHT.LocalDev', aud: 'VHT.LocalBackend', sub: '00000000-0000-0000-0000-000000000001', exp: Math.floor(Date.now() / 1000) + 300 });
    const unsigned = `${encode({ alg: 'HS256', typ: 'JWT' })}.${payload}`;
    return `${unsigned}.${createHmac('sha256', localKey).update(unsigned).digest('base64url')}`;
  };
  return http.createServer(async (req, res) => {
    if (localAdmin && (req.socket.remoteAddress !== '127.0.0.1' || req.socket.localAddress !== '127.0.0.1'
        || req.headers.host !== `127.0.0.1:${req.socket.localPort}` || req.headers['sec-fetch-site'] === 'cross-site')) {
      res.writeHead(403); res.end(); return;
    }
    const url = new URL(req.url, 'http://localhost');
    const loopback = req.socket.remoteAddress === '127.0.0.1' && req.socket.localAddress === '127.0.0.1';
    const loopbackLogin = loopback && /^127\.0\.0\.1(?::[0-9]{1,5})?$/.test(req.headers.host ?? '');
    // The local HTTPS proxy must preserve Host and set (not append) this header.
    const viaHttpsProxy = !!publicUrl && loopback && req.headers.host === publicUrl.host
      && req.headers['x-forwarded-proto'] === 'https';
    const gatewayLoginAvailable = loopbackLogin || viaHttpsProxy;
    const expectedOrigin = viaHttpsProxy ? publicUrl.origin : `http://${req.headers.host}`;
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (publicUrl && !gatewayLoginAvailable && url.pathname === '/' && ['GET', 'HEAD'].includes(req.method)) {
      res.writeHead(302, { Location: publicUrl.href, 'Cache-Control': 'no-store' });
      res.end();
      return;
    }
    if (url.pathname === '/ui-config' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      const visible = gatewayOnly ? ['mcp-real'] : ['goose', 'mcp-real'];
      const serviceInfo = gatewayOnly
        ? { 'mcp-real': { ...services['mcp-real'], caption: 'Backend Agent · 35.0.0.102:5062' } }
        : Object.fromEntries(visible.map(key => [key, services[key]]));
      res.end(JSON.stringify({ targets: gatewayOnly ? { 'mcp-real': serverBackend } : Object.fromEntries(visible.map(key => [key, targets[key]])), services: serviceInfo, ...(localAdmin ? { localAdmin } : {}), ...(gatewayOnly ? { gatewayOnly, gatewayLoginAvailable } : {}) }));
      return;
    }
    if (url.pathname === '/gateway/login' && req.method === 'POST') {
      // An SSH forward may use a different browser-side port.
      if (!gatewayLoginAvailable
          || (req.headers.origin && req.headers.origin !== expectedOrigin)
          || req.headers['sec-fetch-site'] === 'cross-site') {
        return json(res, 403, { error: publicUrl
          ? 'Mở ' + publicUrl.origin + ' để đăng nhập Gateway.'
          : 'Để đăng nhập Gateway trên UI server, mở UI qua tunnel SSH tại http://127.0.0.1:15173.' });
      }
      return loginToGateway(req, res);
    }
    const proxy = url.pathname.match(/^\/backend\/(goose|dsh|native-grouped|mcp-grouped|native-full-real|native-real|mcp-real)(\/api\/chat(?:\/.*)?|\/api\/library(?:\/.*)?|\/api\/search|\/health\/ready)$/);
    if (proxy) {
      // Browser supplies owner authentication. Never read the workspace's private env.
      if (req.headers.origin && req.headers.origin !== expectedOrigin) {
        res.writeHead(403); res.end('Cross-origin proxy access denied'); return;
      }
      const isGateway = proxy[1] === 'mcp-real';
      if (!targets[proxy[1]] || (gatewayOnly && !isGateway) || (localAdmin && proxy[1] !== 'goose' && !isGateway)) { res.writeHead(404); res.end('Unknown backend'); return; }
      if (gatewayOnly && !gatewayLoginAvailable) return json(res, 403, { error: 'Mở UI qua HTTPS hoặc tunnel SSH để kết nối Gateway.' });
      const directBackend = gatewayOnly && isGateway;
      const target = new URL(directBackend ? serverBackend : targets[proxy[1]]);
      if (isGateway && (!proxy[2].startsWith('/api/') || proxy[2].includes('%'))) {
        return json(res, 404, { error: 'Gateway route không được hỗ trợ.' });
      }
      target.pathname = (isGateway && !directBackend ? '/chatbot' : target.pathname.replace(/\/$/, '')) + proxy[2];
      target.search = url.search;
      const headers = {};
      for (const key of ['accept', 'content-type', 'authorization', 'x-demo-user', 'cookie', 'if-none-match', 'if-match', 'idempotency-key', 'last-event-id']) {
        if (req.headers[key]) headers[key] = req.headers[key];
      }
      if (isGateway) {
        const id = userId(req.headers['x-user-id']);
        const token = headers.authorization?.match(/^Bearer ([^\s]+)$/i)?.[1];
        if (!id || !token) return json(res, 401, { error: 'Đăng nhập tài khoản để kết nối Gateway.' });
        if (tokenUserId(token) !== id) return json(res, 403, { error: 'x-user-id không khớp với tài khoản đã đăng nhập.' });
        delete headers['x-demo-user'];
        delete headers.cookie;
      } else if (localAdmin) {
        delete headers['x-demo-user'];
        delete headers.cookie;
        headers.authorization = `Bearer ${localToken()}`;
      }
      const transport = target.protocol === 'https:' ? https : http;
      const upstream = transport.request(target, { method: req.method, headers }, response => {
        const out = {};
        for (const key of ['content-type', 'content-disposition', 'content-length', 'etag', 'retry-after']) {
          if (response.headers[key]) out[key] = response.headers[key];
        }
        res.writeHead(response.statusCode, { ...out, 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
        res.flushHeaders();
        response.on('error', () => res.destroy());
        response.pipe(res);
      });
      upstream.on('error', () => {
        if (res.headersSent) { res.destroy(); return; }
        res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Không kết nối được backend. Kiểm tra URL và khởi động stack đã chọn.' }));
      });
      // Closing a browser stream disconnects transport; it does not POST cancellation.
      res.on('close', () => upstream.destroy());
      req.pipe(upstream);
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); res.end(); return; }
    try {
      const pathname = decodeURIComponent(url.pathname);
      const file = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
      if (!file.startsWith(root + path.sep)) { res.writeHead(403); res.end(); return; }
      const body = await readFile(file);
      res.writeHead(200, {
        'Content-Type': mime[path.extname(file)] || 'application/octet-stream',
        'Cache-Control': 'no-cache',
        'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob:; connect-src 'self' http: https:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
      });
      res.end(req.method === 'HEAD' ? undefined : body);
    } catch {
      res.writeHead(404); res.end('Not found');
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const host = process.env.VHT_UI_LOCAL_ADMIN_KEY ? '127.0.0.1' : process.env.HOST || '127.0.0.1';
  const port = Number(process.env.PORT || 5173);
  createServer().listen(port, host, () => console.log(`VHT Agent UI: http://${host}:${port}`));
}
