import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const staffKey = randomBytes(24).toString('hex');
const token = () => randomBytes(24).toString('hex');
let directory, child, origin, serverLog = '', dish, secondDish;

async function availablePort() {
  const probe = createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise((resolve, reject) => probe.close(error => error ? reject(error) : resolve()));
  return port;
}

before(async () => {
  directory = await mkdtemp(join(tmpdir(), 'hob-api-test-'));
  const port = await availablePort();
  origin = 'http://127.0.0.1:' + port;
  child = spawn(process.execPath, ['--experimental-sqlite', 'web/local.mjs'], {
    cwd: root,
    env: {
      ...process.env, PORT: String(port), TABLEFIRE_HOST: '127.0.0.1',
      TABLEFIRE_PUBLIC_ORIGIN: origin, TABLEFIRE_DB: join(directory, 'test.sqlite3'),
      TABLEFIRE_STAFF_KEY: staffKey
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  child.stdout.on('data', chunk => { serverLog += chunk; });
  child.stderr.on('data', chunk => { serverLog += chunk; });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(new Error('Local server startup timed out: ' + serverLog)), 10000);
    function finish(error) {
      clearTimeout(timer);
      child.stdout.off('data', ready);
      child.off('error', failed);
      child.off('exit', exited);
      error ? reject(error) : resolve();
    }
    function ready() { if (serverLog.includes('House Of Bamboo is running')) finish(); }
    function failed(error) { finish(error); }
    function exited(code) { finish(new Error('Server exited with code ' + code + ': ' + serverLog)); }
    child.stdout.on('data', ready);
    child.once('error', failed);
    child.once('exit', exited);
  });
  const menu = JSON.parse(await readFile(join(root, 'web/menu.json'), 'utf8'));
  dish = menu.find(item => item.id === 'bamboo-peri-peri-fries');
  secondDish = menu.find(item => item.id === 'bamboo-peanut-masala');
  assert.ok(dish?.price > 0 && secondDish?.price > 0, 'Expected priced food fixtures in menu');
});

after(async () => {
  if (child && child.exitCode === null && child.signalCode === null) {
    const done = once(child, 'exit');
    child.kill();
    const timer = setTimeout(() => child.kill('SIGKILL'), 3000);
    try { await done; } finally { clearTimeout(timer); }
  }
  if (directory) await rm(directory, { recursive: true, force: true });
});

async function api(path, { method = 'GET', body, cookie, headers = {} } = {}) {
  const response = await fetch(origin + path, {
    method, headers: { ...headers, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(cookie ? { Cookie: cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(5000)
  });
  return { status: response.status, data: await response.json(), headers: response.headers };
}

async function login() {
  const result = await api('/api/auth/admin', { method: 'POST', body: { key: staffKey } });
  assert.equal(result.status, 200);
  const cookie = result.headers.get('set-cookie')?.split(';')[0];
  assert.ok(cookie?.startsWith('tf_admin='));
  return cookie;
}

async function order({ table = 1, items = { [dish.id]: 2 }, checkout = token(), extra = {} } = {}) {
  return api('/api/orders', { method: 'POST', body: { table, items, token: checkout, ...extra } });
}

test('customer table page and public menu are served', async () => {
  const page = await fetch(origin + '/table/1');
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /text\/html/);
  assert.ok((await page.text()).length > 0);
  const menu = await api('/api/menu');
  assert.equal(menu.status, 200);
  assert.equal(menu.data.find(item => item.id === dish.id).price, dish.price);
});

test('order total uses stored menu prices and correct quantities', async () => {
  const result = await order({ items: { [dish.id]: 2, [secondDish.id]: 3 }, extra: { total: 1 } });
  assert.equal(result.status, 201);
  assert.equal(result.data.total, 2 * dish.price + 3 * secondDish.price);
  assert.equal(result.data.status, 'Received');
  assert.equal(result.data.items.length, 2);
  const fetched = await api('/api/orders/' + result.data.token);
  assert.equal(fetched.status, 200);
  assert.equal(fetched.data.total, result.data.total);
});

test('empty order, invalid table, unknown dish and invalid quantity are rejected', async () => {
  for (const invalid of [
    { items: {} }, { table: 7 }, { items: { nonexistent: 1 } },
    { items: { [dish.id]: 0 } }, { items: { [dish.id]: 21 } }, { items: { [dish.id]: 1.5 } }
  ]) {
    assert.equal((await order(invalid)).status, 400, JSON.stringify(invalid));
  }
});

test('identical checkout retry creates only one order', async () => {
  const checkout = token();
  const first = await order({ checkout });
  const retry = await order({ checkout });
  assert.equal(first.status, 201);
  assert.equal(retry.status, 201);
  assert.equal(first.data.id, retry.data.id);
  const changed = await order({ checkout, items: { [dish.id]: 3 } });
  assert.equal(changed.status, 409);
});

test('order edits recalculate total and reject stale revisions', async () => {
  const { data: created } = await order();
  const path = '/api/orders/' + created.token + '/items';
  const body = { revision: created.revision, lines: [{ line: 0, quantity: 3 }] };
  const edited = await api(path, { method: 'PATCH', body });
  assert.equal(edited.status, 200);
  assert.equal(edited.data.total, 3 * dish.price);
  assert.equal(edited.data.revision, created.revision + 1);
  assert.equal((await api(path, { method: 'PATCH', body })).status, 409);
});

test('cancellation requires explicit acknowledgement', async () => {
  const { data: created } = await order();
  const path = '/api/orders/' + created.token + '/items';
  const body = { revision: created.revision, lines: [] };
  assert.equal((await api(path, { method: 'PATCH', body })).status, 400);
  const cancelled = await api(path, { method: 'PATCH', body: { ...body, cancel: true } });
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.data.status, 'Cancelled');
  assert.equal(cancelled.data.total, 0);
});

test('staff actions require authentication and invalid keys are rejected', async () => {
  assert.equal((await api('/api/admin/orders')).status, 401);
  assert.equal((await api('/api/auth/admin', { method: 'POST', body: { key: 'invalid-test-key' } })).status, 401);
  const cookie = await login();
  const state = await api('/api/auth/state', { cookie });
  assert.equal(state.data.admin, true);
  assert.equal((await api('/api/auth/logout', { method: 'POST', cookie, body: { role: 'admin' } })).status, 200);
  assert.equal((await api('/api/admin/orders', { cookie })).status, 401);
});

test('kitchen progresses an order and guest bill remains accessible', async () => {
  const cookie = await login();
  const { data: created } = await order({ table: 4 });
  const list = await api('/api/admin/orders', { cookie });
  assert.equal(list.status, 200);
  const ticket = list.data.find(item => item.id === created.id);
  assert.equal(ticket.table_no, 4);
  assert.equal(ticket.status, 'Received');
  for (const [current, next] of [['Received', 'Preparing'], ['Preparing', 'Ready'], ['Ready', 'Served']]) {
    const result = await api('/api/admin/orders/' + created.id + '/status', { method: 'PATCH', cookie, body: { status: current } });
    assert.equal(result.status, 200);
    assert.equal(result.data.status, next);
  }
  const guest = await api('/api/orders/' + created.token);
  assert.equal(guest.data.status, 'Served');
  assert.equal(guest.data.total, created.total);
  const recent = await api('/api/admin/orders', { cookie });
  assert.ok(recent.data.some(item => item.id === created.id && item.status === 'Served'));
});

test('waiter calls are table-specific, acknowledged and resolved', async () => {
  const cookie = await login();
  const table = '/api/tables/5/waiter';
  const created = await api(table, { method: 'POST', body: { reason: 'Water' } });
  assert.equal(created.status, 200);
  assert.equal(created.data.status, 'Waiting');
  assert.equal((await api('/api/tables/6/waiter')).data, null);
  const queue = await api('/api/admin/waiter', { cookie });
  assert.ok(queue.data.some(call => call.id === created.data.id && call.table_no === 5));
  const path = '/api/admin/waiter/' + created.data.id;
  const accepted = await api(path, { method: 'PATCH', cookie, body: { status: 'Waiting' } });
  assert.equal(accepted.data.status, 'On the way');
  assert.equal((await api(table)).data.status, 'On the way');
  const resolved = await api(path, { method: 'PATCH', cookie, body: { status: 'On the way' } });
  assert.equal(resolved.data.status, 'Handled');
  assert.equal((await api(table)).data, null);
});

test('missing order returns 404 and invalid cross-origin write is rejected', async () => {
  assert.equal((await api('/api/orders/' + token())).status, 404);
  const result = await api('/api/orders', {
    method: 'POST', headers: { Origin: 'https://invalid.example' },
    body: { table: 1, items: { [dish.id]: 1 }, token: token() }
  });
  assert.equal(result.status, 403);
});
