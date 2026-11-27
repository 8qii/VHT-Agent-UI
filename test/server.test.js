import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createServer, targets } from '../server.js';

test('grouped services route to distinct upstreams with streaming and no arbitrary URL proxy',async()=>{
 const seen=[], upstreams=[];
 for(const arm of ['native-grouped','mcp-grouped','native-real','native-full-real']){
  const server=http.createServer((req,res)=>{seen.push([arm,req.headers['x-demo-user']]);res.writeHead(200,{'Content-Type':'text/event-stream'});res.write('data: '+arm+'\n\n');setTimeout(()=>res.end('data: done\n\n'),50);});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));upstreams.push(server);
 }
 const before={...targets};targets['native-grouped']=`http://127.0.0.1:${upstreams[0].address().port}`;targets['mcp-grouped']=`http://127.0.0.1:${upstreams[1].address().port}`;targets['native-real']=`http://127.0.0.1:${upstreams[2].address().port}`;
 targets['native-full-real']=`http://127.0.0.1:${upstreams[3].address().port}`;
 const ui=createServer();await new Promise(r=>ui.listen(0,'127.0.0.1',r));const base=`http://127.0.0.1:${ui.address().port}`;
 try{
  const config=await(await fetch(base+'/ui-config')).json();assert.deepEqual(Object.keys(config.targets),['goose','mcp-real']);assert.equal(config.services.goose.label,'Local · localhost');assert.equal(config.services.goose.transport,'native');assert.equal(config.services['mcp-real'].transport,'native');assert.equal(config.services['mcp-real'].label,'Server · 35.0.0.102');
  for(const arm of ['native-grouped','mcp-grouped','native-real','native-full-real']){
   const r=await fetch(base+'/backend/'+arm+'/api/chat/runs/r/events',{headers:{'X-Demo-User':arm}});const reader=r.body.getReader();
   assert.equal(new TextDecoder().decode((await reader.read()).value),'data: '+arm+'\n\n');await reader.cancel();
  }
  assert.deepEqual(seen,[['native-grouped','native-grouped'],['mcp-grouped','mcp-grouped'],['native-real','native-real'],['native-full-real','native-full-real']]);
  assert.equal((await fetch(base+'/backend/arbitrary/api/chat/sessions')).status,404);
  assert.equal((await fetch(base+'/backend/native-grouped/internal/evidence')).status,404);
 }finally{Object.assign(targets,before);for(const s of [ui,...upstreams]){s.closeAllConnections();await new Promise(r=>s.close(r));}}
});

test('Server 102 authenticates via Identity and forwards only the issued token to the Agent Gateway', async () => {
  const id = '00000000-0000-0000-0000-000000000005', otherId = '00000000-0000-0000-0000-000000000006';
  const encode = data => Buffer.from(JSON.stringify(data)).toString('base64url');
  const token = `${encode({ alg: 'HS256' })}.${encode({ sub: id })}.fixture-signature`;
  const seen = [];
  const gateway = http.createServer(async (req, res) => {
    const call = { url: req.url, method: req.method, headers: req.headers };
    seen.push(call);
    if (req.url === '/identity/api/auth/login') {
      let body = '';
      for await (const chunk of req) body += chunk;
      call.body = JSON.parse(body);
      res.writeHead(200, { 'Content-Type': 'application/json', 'Set-Cookie': 'refresh_token=fixture; HttpOnly' });
      return res.end(JSON.stringify({ accessToken: token, refreshToken: 'fixture-refresh' }));
    }
    if (req.url === '/chatbot/api/chat/runs/r/events?cursor=0') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write('data: snapshot\n\n');
      setTimeout(() => res.end('data: terminal\n\n'), 100);
      return;
    }
    res.writeHead(404); res.end();
  });
  await new Promise(resolve => gateway.listen(0, '127.0.0.1', resolve));
  const before = targets['mcp-real']; targets['mcp-real'] = `http://127.0.0.1:${gateway.address().port}`;
  const previousKey = process.env.VHT_UI_LOCAL_ADMIN_KEY;
  process.env.VHT_UI_LOCAL_ADMIN_KEY = 'local-fixture-key-for-test-only-123456';
  const ui = createServer();
  await new Promise(resolve => ui.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${ui.address().port}`;
  const login = (userId, headers) => fetch(base + '/gateway/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ userId, username: 'fixture', password: 'fixture-password' }),
  });
  const events = base + '/backend/mcp-real/api/chat/runs/r/events?cursor=0';
  try {
    const config = await (await fetch(base + '/ui-config')).json();
    assert.equal(config.localAdmin, true);
    assert.deepEqual(Object.keys(config.targets), ['goose', 'mcp-real']);
    assert.equal((await fetch(events, { headers: { 'X-User-Id': id } })).status, 401);
    assert.equal((await login(id, { Origin: 'https://unrelated.test' })).status, 403);
    assert.equal((await login('invalid-uuid')).status, 400);
    assert.equal(seen.length, 0);
    const mismatch = await login(otherId);
    assert.equal(mismatch.status, 403);
    assert(!Object.hasOwn(await mismatch.json(), 'accessToken'));
    const result = await login(id);
    assert.equal(result.status, 200);
    assert.equal(result.headers.get('cache-control'), 'no-store');
    assert.equal(result.headers.get('set-cookie'), null);
    assert.deepEqual(await result.json(), { accessToken: token });
    assert.deepEqual(seen[1].body, { username: 'fixture', password: 'fixture-password' });
    assert.equal((await fetch(events, { headers: { 'X-User-Id': otherId, Authorization: `Bearer ${token}` } })).status, 403);
    assert.equal(seen.length, 2);
    const stream = await fetch(events, { headers: {
      'X-User-Id': id, Authorization: `Bearer ${token}`, Cookie: 'unrelated=sensitive', 'X-Demo-User': otherId, 'Last-Event-ID': '4',
    } });
    const reader = stream.body.getReader();
    assert.equal(new TextDecoder().decode((await reader.read()).value), 'data: snapshot\n\n');
    await reader.cancel();
    assert.equal(seen[2].headers.authorization, `Bearer ${token}`);
    assert.equal(seen[2].headers['last-event-id'], '4');
    for (const key of ['cookie', 'x-user-id', 'x-demo-user']) assert.equal(seen[2].headers[key], undefined);
    assert.equal((await fetch(base + '/backend/dsh/api/chat/sessions')).status, 404);
  } finally {
    targets['mcp-real'] = before;
    if (previousKey === undefined) delete process.env.VHT_UI_LOCAL_ADMIN_KEY; else process.env.VHT_UI_LOCAL_ADMIN_KEY = previousKey;
    for (const server of [ui, gateway]) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
  }
});

test('local proxy forwards auth, streams incrementally and rejects cross-origin writes', async () => {
  const calls = [];
  const backend = http.createServer((req, res) => {
    calls.push({ path: req.url, user: req.headers['x-demo-user'], auth: req.headers.authorization });
    res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.flushHeaders();
    res.write(': heartbeat\n\n'); setTimeout(() => res.end('event: snapshot\ndata: {}\n\n'), 100);
  });
  await new Promise(resolve => backend.listen(0, '127.0.0.1', resolve));
  const before = targets.goose; targets.goose = `http://127.0.0.1:${backend.address().port}`;
  const ui = createServer(); await new Promise(resolve => ui.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${ui.address().port}`;
  try {
    const response = await fetch(base + '/backend/goose/api/chat/runs/r/events', { headers: { 'X-Demo-User': 'fixture-owner', Authorization: 'Bearer fixture-token' } });
    const reader = response.body.getReader(); const first = await reader.read();
    assert.equal(new TextDecoder().decode(first.value), ': heartbeat\n\n');
    assert.equal(calls[0].user, 'fixture-owner'); assert.equal(calls[0].auth, 'Bearer fixture-token'); assert.equal(calls[0].path, '/api/chat/runs/r/events'); await reader.cancel();
    const denied = await fetch(base + '/backend/goose/api/chat/sessions', { method: 'POST', headers: { Origin: 'https://other.test' }, body: '{}' });
    assert.equal(denied.status, 403); assert.equal(calls.length, 1);
    assert.equal((await fetch(base + '/backend/goose/internal/config')).status, 404);
    const html = await fetch(base); assert.equal(html.status, 200); assert(html.headers.get('content-security-policy').includes("object-src 'none'"));
  } finally { targets.goose = before; ui.closeAllConnections(); backend.closeAllConnections(); await Promise.all([new Promise(resolve => ui.close(resolve)), new Promise(resolve => backend.close(resolve))]); }
});

test('Library proxy forwards upload idempotency and conditional headers without exposing internal routes',async()=>{
 let seen;
 const backend=http.createServer((req,res)=>{let body='';req.on('data',b=>body+=b);req.on('end',()=>{seen={path:req.url,key:req.headers['idempotency-key'],match:req.headers['if-match'],user:req.headers['x-demo-user'],body};res.writeHead(201,{'Content-Type':'application/json'});res.end('{"file":{"id":"fixture"}}');});});
 await new Promise(r=>backend.listen(0,'127.0.0.1',r));const old=targets['native-real'];targets['native-real']=`http://127.0.0.1:${backend.address().port}`;
 const ui=createServer();await new Promise(r=>ui.listen(0,'127.0.0.1',r));const base=`http://127.0.0.1:${ui.address().port}`;
 try{
  const r=await fetch(base+'/backend/native-real/api/library/uploads',{method:'POST',headers:{'X-Demo-User':'owner','Idempotency-Key':'one-upload','If-Match':'"v1"','Content-Type':'multipart/form-data; boundary=f'},body:'fixture-body'});
  assert.equal(r.status,201);assert.deepEqual(seen,{path:'/api/library/uploads',key:'one-upload',match:'"v1"',user:'owner',body:'fixture-body'});
  assert.equal((await fetch(base+'/backend/native-real/internal/documents')).status,404);
 }finally{targets['native-real']=old;for(const s of[ui,backend]){s.closeAllConnections();await new Promise(r=>s.close(r));}}
});


test('comparison-only config keeps legacy primary routes available to existing tabs', async () => {
 const previous=process.env.VHT_COMPARE_ONLY;process.env.VHT_COMPARE_ONLY='true';
 const upstream=http.createServer((req,res)=>{res.writeHead(200,{'Content-Type':'application/json'});res.end('{"status":"ready"}');});
 await new Promise(r=>upstream.listen(0,'127.0.0.1',r));const old=targets.goose;targets.goose=`http://127.0.0.1:${upstream.address().port}`;
 const ui=createServer();await new Promise(r=>ui.listen(0,'127.0.0.1',r));const base=`http://127.0.0.1:${ui.address().port}`;
 try {
  const config=await(await fetch(base+'/ui-config')).json();assert.deepEqual(Object.keys(config.targets),['goose','mcp-real']);
  assert.equal((await fetch(base+'/backend/goose/health/ready')).status,200);
  assert.equal((await fetch(base+'/ui-config')).status,200);
 } finally {
  targets.goose=old;if(previous===undefined)delete process.env.VHT_COMPARE_ONLY;else process.env.VHT_COMPARE_ONLY=previous;
  for(const server of [ui,upstream]){server.closeAllConnections();await new Promise(r=>server.close(r));}
 }
});
