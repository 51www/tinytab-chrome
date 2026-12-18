import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { createApp } from '../src/server.js';
import { createUser, resetPassword } from '../src/users.js';

let server, base, db;

before(async () => {
  db = openDb(':memory:');
  const app = createApp({ db, config: { port: 0 } });
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

const postJson = (path, body, headers = {}) =>
  fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });

/** 管理员在服务端创建账号并登录，返回 { id, token } */
async function seedUser(username, password = 'secret123') {
  const user = createUser(db, username, password);
  const res = await postJson('/api/auth/login', { username, password });
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.ok(json.token);
  return { id: user.id, token: json.token };
}

test('不开放自助注册；管理员建号后可登录、/api/me、退出登录只吊销当前 token', async () => {
  // 自助注册入口已不存在
  let res = await postJson('/api/auth/register', { username: 'hacker', password: 'hacker123' });
  assert.equal(res.status, 404);

  // 管理员建号（CLI 走同一函数）
  const created = createUser(db, 'alice', 'pass1234');
  assert.equal(created.username, 'alice');
  assert.throws(() => createUser(db, 'Alice', 'another1'), (e) => e.code === 'username_taken');
  assert.throws(() => createUser(db, 'a b', 'another1'), (e) => e.code === 'invalid_username');
  assert.throws(() => createUser(db, 'shortpw', '123'), (e) => e.code === 'invalid_password');

  res = await postJson('/api/auth/login', { username: 'alice', password: 'pass1234' });
  assert.equal(res.status, 200);
  const login = await res.json();
  assert.ok(login.token);
  assert.deepEqual(login.user, { id: created.id, username: 'alice' });

  res = await fetch(`${base}/api/me`, { headers: { Authorization: `Bearer ${login.token}` } });
  assert.equal(res.status, 200);
  const me = await res.json();
  assert.deepEqual(me.user, { id: created.id, username: 'alice' });
  assert.equal(me.rev, 0);

  // 用户名大小写不敏感：同一账号
  res = await postJson('/api/auth/login', { username: 'ALICE', password: 'pass1234' });
  assert.equal(res.status, 200);
  const login2 = await res.json();

  // 退出只吊销当前 token
  res = await postJson('/api/auth/logout', {}, { Authorization: `Bearer ${login.token}` });
  assert.equal(res.status, 200);
  res = await fetch(`${base}/api/me`, { headers: { Authorization: `Bearer ${login.token}` } });
  assert.equal(res.status, 401);
  res = await fetch(`${base}/api/me`, { headers: { Authorization: `Bearer ${login2.token}` } });
  assert.equal(res.status, 200);
});

test('登录校验：错误密码、不存在的账号、弱密码、非法用户名、无 token', async () => {
  await seedUser('bob', 'bobpass1');

  let res = await postJson('/api/auth/login', { username: 'bob', password: 'wrong-pass' });
  assert.equal(res.status, 401);
  assert.equal((await res.json()).error, 'invalid_credentials');

  res = await postJson('/api/auth/login', { username: 'nobody', password: 'bobpass1' });
  assert.equal(res.status, 401);
  assert.equal((await res.json()).error, 'invalid_credentials');

  res = await postJson('/api/auth/login', { username: 'carol', password: '123' });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'invalid_password');

  res = await postJson('/api/auth/login', { username: 'a b', password: '123456' });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'invalid_username');

  res = await fetch(`${base}/api/sync`);
  assert.equal(res.status, 401);
  res = await fetch(`${base}/api/sync`, { headers: { Authorization: 'Bearer not-a-real-token' } });
  assert.equal(res.status, 401);
});

test('登录后修改自己的密码：当前设备保持登录，其它设备下线，新密码生效', async () => {
  const a = await seedUser('carol_pwd', 'oldpass1');
  const res2 = await postJson('/api/auth/login', { username: 'carol_pwd', password: 'oldpass1' });
  const bToken = (await res2.json()).token;

  const authA = { Authorization: `Bearer ${a.token}` };
  // 未登录不能改密
  let res = await postJson('/api/auth/password', { oldPassword: 'oldpass1', newPassword: 'newpass1' });
  assert.equal(res.status, 401);

  // 新密码不合规 / 与原密码相同 / 原密码错误
  res = await postJson('/api/auth/password', { oldPassword: 'oldpass1', newPassword: '123' }, authA);
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'invalid_password');
  res = await postJson('/api/auth/password', { oldPassword: 'oldpass1', newPassword: 'oldpass1' }, authA);
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'same_password');
  res = await postJson('/api/auth/password', { oldPassword: 'wrong-old', newPassword: 'newpass1' }, authA);
  assert.equal(res.status, 401);
  assert.equal((await res.json()).error, 'invalid_old_password');

  // 正确修改
  res = await postJson('/api/auth/password', { oldPassword: 'oldpass1', newPassword: 'newpass1' }, authA);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });

  // 当前设备 token 仍有效；另一台设备的 token 被吊销
  res = await fetch(`${base}/api/me`, { headers: authA });
  assert.equal(res.status, 200);
  res = await fetch(`${base}/api/me`, { headers: { Authorization: `Bearer ${bToken}` } });
  assert.equal(res.status, 401);

  // 旧密码不能登录，新密码可以
  res = await postJson('/api/auth/login', { username: 'carol_pwd', password: 'oldpass1' });
  assert.equal(res.status, 401);
  res = await postJson('/api/auth/login', { username: 'carol_pwd', password: 'newpass1' });
  assert.equal(res.status, 200);
});

test('管理员在服务端重置密码：该账号全部 token 失效，旧密码不能登录', async () => {
  const d = await seedUser('dora', 'dorapass1');
  const reset = resetPassword(db, 'dora', 'dorapass2');
  assert.equal(reset.username, 'dora');
  assert.throws(() => resetPassword(db, 'nobody', 'whatever1'), (e) => e.code === 'not_found');
  assert.throws(() => resetPassword(db, 'dora', '123'), (e) => e.code === 'invalid_password');

  let res = await fetch(`${base}/api/me`, { headers: { Authorization: `Bearer ${d.token}` } });
  assert.equal(res.status, 401);
  res = await postJson('/api/auth/login', { username: 'dora', password: 'dorapass1' });
  assert.equal(res.status, 401);
  res = await postJson('/api/auth/login', { username: 'dora', password: 'dorapass2' });
  assert.equal(res.status, 200);
});

test('连续输错密码触发限流 429', async () => {
  createUser(db, 'dave', 'davepass1');
  for (let i = 0; i < 10; i += 1) {
    const res = await postJson('/api/auth/login', { username: 'dave', password: `wrong-${i}-pass` });
    assert.equal(res.status, 401);
  }
  const res = await postJson('/api/auth/login', { username: 'dave', password: 'davepass1' });
  assert.equal(res.status, 429);
  assert.equal((await res.json()).error, 'too_many_attempts');
});

test('同步：空文档、ETag 304、乐观锁冲突、数据隔离', async () => {
  const a = (await seedUser('sync-a')).token;
  const h = { Authorization: `Bearer ${a}`, 'Content-Type': 'application/json' };

  let res = await fetch(`${base}/api/sync`, { headers: h });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('etag'), '"rev-0"');
  assert.deepEqual(await res.json(), { rev: 0, updatedAt: 0, data: {} });

  res = await fetch(`${base}/api/sync`, { headers: { ...h, 'If-None-Match': '"rev-0"' } });
  assert.equal(res.status, 304);

  res = await fetch(`${base}/api/sync`, {
    method: 'PUT',
    headers: h,
    body: JSON.stringify({ baseRev: 0, data: { updatedAt: 100, theme: 'dark', size: 12 } }),
  });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).rev, 1);
  assert.equal(res.headers.get('etag'), '"rev-1"');

  res = await fetch(`${base}/api/sync`, {
    method: 'PUT',
    headers: h,
    body: JSON.stringify({ baseRev: 0, data: { theme: 'light' } }),
  });
  assert.equal(res.status, 409);
  const conflict = await res.json();
  assert.equal(conflict.conflict, true);
  assert.equal(conflict.rev, 1);
  assert.equal(conflict.data.theme, 'dark');

  res = await fetch(`${base}/api/sync`, {
    method: 'PUT',
    headers: h,
    body: JSON.stringify({ baseRev: 1, data: { updatedAt: 200, theme: 'dark', size: 14 } }),
  });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).rev, 2);

  const b = (await seedUser('sync-b')).token;
  const other = await fetch(`${base}/api/sync`, { headers: { Authorization: `Bearer ${b}` } }).then((r) => r.json());
  assert.deepEqual(other.data, {});
  assert.equal(other.rev, 0);
});

test('参数校验', async () => {
  const a = (await seedUser('validate')).token;
  const h = { Authorization: `Bearer ${a}`, 'Content-Type': 'application/json' };
  let res = await fetch(`${base}/api/sync`, { method: 'PUT', headers: h, body: JSON.stringify({ baseRev: 'x', data: {} }) });
  assert.equal(res.status, 400);
  res = await fetch(`${base}/api/sync`, { method: 'PUT', headers: h, body: JSON.stringify({ baseRev: 0, data: [1, 2] }) });
  assert.equal(res.status, 400);
  res = await fetch(`${base}/api/sync`, { method: 'PUT', headers: h, body: '{bad json' });
  assert.equal(res.status, 400);
  res = await fetch(`${base}/healthz`);
  assert.equal(res.status, 200);
});