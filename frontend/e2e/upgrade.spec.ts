import { test, expect, type Page, type APIRequestContext } from '@playwright/test';
import { randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';

const headers = { 'X-CloudVault': '1' };
const password = () => randomBytes(18).toString('hex');
const db = (sql: string) =>
  execFileSync(
    'docker',
    [
      'compose',
      'exec',
      '-T',
      'db',
      'psql',
      '-U',
      process.env.DB_USERNAME!,
      '-d',
      'cloudvault',
      '-Atc',
      sql,
    ],
    { cwd: '..', encoding: 'utf8' },
  ).trim();
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const mine = new Map<APIRequestContext, { email: string; id: string }>();
async function register(api: APIRequestContext) {
  const email = 'upgrade-' + randomUUID() + '@example.test',
    pass = password();
  const r = await api.post('/api/auth/register', {
    headers,
    data: { email, password: pass, name: 'Maya Kapoor' },
  });
  expect(r.status()).toBe(201);
  const { id } = await r.json();
  mine.set(api, { email, id });
  return { email, id, pass };
}
async function snap(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: '../docs/screenshots/' + name + '.png', animations: 'disabled' });
  expect(
    await page.evaluate(() =>
      [...document.querySelectorAll('body,.content,.top,dialog,.public')].every(
        (n) => n.scrollWidth <= n.clientWidth + 1,
      ),
    ),
  ).toBe(true);
}
async function layouts(page: Page, name: string) {
  await snap(page, name);
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(results.violations.map((v) => v.id)).toEqual([]);
  await button(page, 'Dark mode').click();
  await page.setViewportSize({ width: 390, height: 844 });
  await snap(page, name + '-mobile');
  await page.setViewportSize({ width: 1024, height: 768 });
  await snap(page, name + '-tablet');
  await button(page, 'Light mode').click();
  await page.setViewportSize({ width: 1440, height: 900 });
}
test.afterEach(async () => {
  for (const [api, { email, id }] of mine) {
    const me = await api.get('/api/auth/me');
    if (me.ok() && (await me.json()).id === id) {
      const state = await api.get('/api/vault');
      if (state.ok())
        for (const item of (await state.json()).files)
          await api.delete('/api/vault/files/' + item.id, { headers });
      for (const item of await (await api.get('/api/items')).json())
        if (!item.parentId && !item.deleted) await api.delete('/api/items/' + item.id, { headers });
      await api.delete('/api/trash', { headers });
      db(
        "delete from accounts where email='" +
          email +
          "' and id='" +
          id +
          "' and not exists (select 1 from items where owner_id='" +
          id +
          "') and not exists(select 1 from sealed_files where owner_id='" +
          id +
          "')",
      );
    }
  }
  mine.clear();
});
test('Vault encrypts names and contents and rejects damaged data', async ({ page, request }) => {
  const owner = await register(page.request);
  await register(request);
  const pass = password();
  const bytes = Buffer.from('Private test file ' + randomUUID() + '\nUTF-8 sample');
  let leaked = false;
  page.on('request', (req) => {
    const body = req.postDataBuffer();
    if (body && (body.includes(pass) || body.includes(bytes) || body.includes('Confidential.txt')))
      leaked = true;
  });
  await page.goto('/vault');
  await page.locator('[name=passphrase]').fill(pass);
  await page.locator('[name=repeat]').fill(pass);
  await button(page, 'Create vault').click();
  await expect(button(page, 'Lock')).toBeVisible();
  await page
    .getByLabel('Encrypt files')
    .setInputFiles({ name: 'Confidential.txt', mimeType: 'text/plain', buffer: bytes });
  await expect(page.getByText('Confidential.txt')).toBeVisible();
  const data = await (await page.request.get('/api/vault')).json();
  const f = data.files[0];
  expect(JSON.stringify(data)).not.toContain('Confidential.txt');
  const url = '/api/vault/files/' + f.id;
  const cipher = await (await page.request.get(url)).body();
  // The tiny local fixture is stored inline in this pinned MinIO version.
  const objectKey = db(
    "select object_key from sealed_files where owner_id='" + owner.id + "' and id='" + f.id + "'",
  );
  expect(objectKey).toMatch(/^objects\/vault\/[a-f0-9-]+$/);
  const onDisk = execFileSync(
    'docker',
    ['compose', 'exec', '-T', 'minio', 'cat', '/data/cloudvault/' + objectKey + '/xl.meta'],
    { cwd: '..' },
  );
  expect(onDisk.includes(cipher)).toBe(true);
  expect(onDisk.includes(bytes)).toBe(false);
  expect(cipher.length).toBe(bytes.length + 28);
  expect(cipher.includes(bytes)).toBe(false);
  expect(db("select count(*) from vault_nonces where owner_id='" + owner.id + "'")).toBe('3');
  expect((await request.get(url)).status()).toBe(404);
  expect(
    (
      await page.request.post('/api/files/' + f.id + '/shares', { headers, data: { hours: 1 } })
    ).status(),
  ).toBe(404);
  expect(await (await page.request.get('/api/items')).json()).toEqual([]);
  await button(page, 'Lock').click();
  await page.locator('[name=passphrase]').fill(password());
  await button(page, 'Unlock vault').click();
  await expect(page.getByText(/Incorrect passphrase/)).toBeVisible();
  await page.locator('[name=passphrase]').fill(pass);
  await button(page, 'Unlock vault').click();
  await expect(page.getByText('Confidential.txt')).toBeVisible();
  const download = page.waitForEvent('download');
  await button(page, 'Decrypt and download').click();
  const attachment = await download;
  expect(attachment.suggestedFilename()).toBe('Confidential.txt');
  expect(readFileSync(await attachment.path())).toEqual(bytes);
  await layouts(page, 'private-vault');
  cipher[cipher.length - 1] ^= 1;
  await page.route('**' + url, (route) => route.fulfill({ status: 200, body: cipher }));
  await button(page, 'Decrypt and download').click();
  await expect(page.getByText(/Could not verify/)).toBeVisible();
  expect(leaked).toBe(false);
  await page.clock.setFixedTime(new Date(Date.now() + 301000));
  await expect(button(page, 'Unlock vault')).toBeVisible();
  await expect(page.getByText('Confidential.txt')).toHaveCount(0);
  await snap(page, 'vault-locked');
  const timeline = await (await page.request.get('/api/activity?category=Vault')).json();
  expect(timeline.events.map((v: { action: string }) => v.action)).toEqual(
    expect.arrayContaining([
      'Private Vault created',
      'Encrypted file uploaded',
      'Encrypted download authorized',
    ]),
  );
  expect(JSON.stringify(timeline)).not.toContain('Confidential.txt');
  expect(JSON.stringify(timeline)).not.toContain(pass);
});

async function ordinary(api: APIRequestContext, name: string, bytes: Buffer, params = '') {
  return api.post('/api/files/upload' + params, {
    headers,
    multipart: { file: { name, mimeType: 'text/plain', buffer: bytes } },
  });
}
test('Sharing gates previews, password, expiration and concurrent downloads', async ({
  page,
  request,
  browser,
  baseURL,
}) => {
  await register(page.request);
  const bytes = Buffer.from('Project proposal test ' + randomUUID());
  const file = await (await ordinary(page.request, 'Proposal.txt', bytes)).json();
  await page.goto('/files');
  await button(page, 'Actions for Proposal.txt').click();
  await button(page, 'Share').click();
  await page.getByLabel('Download limit').selectOption('custom');
  await page.getByLabel('Maximum downloads').fill('2');
  await page.getByLabel('Require a password').check();
  const secret = password();
  await page.locator('input[name=linkPassword]').fill(secret);
  await snap(page, 'limited-dialog');
  await button(page, 'Create link').click();
  const url = await page.locator('dialog input[readonly]').inputValue();
  const path = '/api/public/shares/' + url.split('/s/')[1];
  await button(page, 'Done').click();
  const metadata = await (await request.get(path)).json();
  expect(metadata.remaining).toBe(2);
  expect(JSON.stringify(metadata)).not.toContain('Proposal.txt');
  for (const endpoint of ['/preview', '/content', '/download'])
    expect((await request.get(path + endpoint)).status()).toBe(403);
  const download = (p: string) => request.post(path + '/download', { headers, data: { password: p } });
  expect((await download('incorrect')).status()).toBe(403);
  const context = await browser.newContext({ baseURL });
  const guest = await context.newPage();
  await guest.goto(url);
  await expect(guest.getByText(/2 downloads remaining/)).toBeVisible();
  await guest.locator('input[name=password]').fill(secret);
  const attachment = guest.waitForEvent('download');
  await button(guest, 'Download').click();
  expect(readFileSync(await (await attachment).path())).toEqual(bytes);
  await context.close();
  const results = await Promise.all(Array.from({ length: 6 }, () => download(secret)));
  expect(results.filter((r) => r.status() === 200)).toHaveLength(1);
  expect(results.filter((r) => r.status() === 410)).toHaveLength(5);
  expect((await (await page.request.get('/api/shares')).json())[0]).toMatchObject({
    status: 'Exhausted',
    downloads: 2,
    remaining: 0,
  });
  const newLink = await page.request.post('/api/files/' + file.id + '/shares', {
    headers,
    data: { hours: 1, limit: 1 },
  });
  const [expired] = await (await page.request.get('/api/shares')).json();
  db("update links set expires_at=now()-interval '1 second' where id='" + expired.id + "'");
  const token = (await newLink.json()).url.split('/s/')[1];
  expect(
    (await request.post('/api/public/shares/' + token + '/download', { headers, data: {} })).status(),
  ).toBe(410);
  expect((await page.request.get('/api/files/' + file.id + '/download')).status()).toBe(200);
  await page.goto('/shared');
  await expect(page.getByText('Exhausted', { exact: true })).toBeVisible();
  await layouts(page, 'managed-links');
});

test('Duplicates are owner scoped, concurrent and reference counted', async ({ page, request }) => {
  const { id } = await register(page.request);
  await register(request);
  const bytes = Buffer.from('Content based duplicate ' + randomUUID());
  const folder = await (
    await page.request.post('/api/folders', { headers, data: { name: 'Reports' } })
  ).json();
  const first = await (
    await ordinary(page.request, 'Summary.txt', bytes, '?parentId=' + folder.id)
  ).json();
  expect((await ordinary(request, 'Other.txt', bytes)).status()).toBe(201);
  await page.goto('/files');
  // Model V4's lazy upgrade state on a fixture owned by this test.
  db("update stored_objects set sha256=null where owner_id='" + id + "'");
  const file = { name: 'Revised.txt', mimeType: 'text/plain', buffer: bytes };
  const input = page.locator('input[type=file]');
  await input.setInputFiles(file);
  await expect(page.getByText('My Files / Reports')).toBeVisible();
  await expect(page.getByText('Summary.txt', { exact: true })).toBeVisible();
  await snap(page, 'duplicate-warning');
  await button(page, 'Skip upload').click();
  expect(await (await page.request.get('/api/items')).json()).toHaveLength(2);
  await input.setInputFiles(file);
  await button(page, 'Keep a copy').click();
  await expect(button(page, 'Revised.txt')).toBeVisible();
  const usage = async () => await (await page.request.get('/api/storage/usage')).json();
  expect(await usage()).toMatchObject({ used: bytes.length, saved: bytes.length });
  const copy = (await (await page.request.get('/api/items')).json()).find(
    (i: { name: string }) => i.name === 'Revised.txt',
  );
  const refs = () => db("select refs from stored_objects where owner_id='" + id + "'");
  expect(refs()).toBe('2');
  async function purge(file: string) {
    expect((await page.request.delete('/api/items/' + file, { headers })).status()).toBe(204);
    expect((await page.request.delete('/api/items/' + file + '/permanent', { headers })).status()).toBe(
      204,
    );
  }
  await purge(first.id);
  expect(refs()).toBe('1');
  expect(await (await page.request.get('/api/files/' + copy.id + '/preview')).body()).toEqual(bytes);
  await purge(copy.id);
  expect(refs()).toBe('');
  expect(await usage()).toMatchObject({ used: 0, saved: 0 });
  const attempts = await Promise.all(
    ['One', 'Two', 'Three'].map((n) => ordinary(page.request, n + '.txt', bytes)),
  );
  expect(attempts.map((r) => r.status()).sort()).toEqual([201, 409, 409]);
  const initial = await attempts.find((r) => r.status() === 201)!.json();
  const [, second] = await Promise.all([
    purge(initial.id),
    ordinary(page.request, 'Last.txt', bytes, '?keepCopy=true'),
  ]);
  expect(second.status()).toBe(201);
  expect(refs()).toBe('1');
  expect(
    await (await page.request.get('/api/files/' + (await second.json()).id + '/preview')).body(),
  ).toEqual(bytes);
});

test('Portal limits submissions and keeps the destination private', async ({
  page,
  request,
  browser,
  baseURL,
}) => {
  const { id } = await register(page.request);
  const folder = await (
    await page.request.post('/api/folders', { headers, data: { name: 'Applications' } })
  ).json();
  const secret = password();
  await page.goto('/requests');
  await button(page, 'New request').click();
  await page.locator('input[name=title]').fill('Design internship');
  await page.locator('textarea').fill('Please submit your cover letter by Friday.');
  await page.locator('[name=mb]').fill('0.001');
  await page.locator('[name=count]').fill('2');
  await page.locator('[value=txt]').check();
  await page.locator('[name=password]').fill(secret);
  await button(page, 'Create request').click();
  const url = await page.locator('dialog input[readonly]').inputValue();
  await button(page, 'Done').click();
  const path = '/api/public/requests/' + url.split('/r/')[1];
  const [record] = await (await page.request.get('/api/requests')).json();
  const info = await (await request.get(path)).json();
  expect(Object.keys(info).sort()).toEqual([
    'allowed',
    'description',
    'expires',
    'maxBytes',
    'protectedByPassword',
    'title',
  ]);
  expect((await request.get('/api/items')).status()).toBe(401);
  const history = '/api/requests/' + record.id + '/submissions';
  expect((await request.get(history)).status()).toBe(401);
  const submit = (name: string, buffer: Buffer, pass = secret, endpoint = path) =>
    request.post(endpoint, {
      headers,
      multipart: { file: { name, buffer, mimeType: 'text/plain' }, password: pass },
    });
  const bytes = Buffer.from('My cover letter ' + randomUUID());
  expect((await submit('Submit.txt', bytes, 'incorrect')).status()).toBe(403);
  expect((await submit('Script.html', bytes)).status()).toBe(400);
  expect((await submit('Forgery.pdf', bytes)).status()).toBe(400);
  expect((await submit('Data.txt', Buffer.alloc(60))).status()).toBe(400);
  expect((await submit('Large.txt', Buffer.alloc(1050))).status()).toBe(413);
  await button(page, 'Pause').click();
  await expect(button(page, 'Activate')).toBeVisible();
  expect((await submit('Submit.txt', bytes)).status()).toBe(410);
  await button(page, 'Activate').click();
  await expect(button(page, 'Pause')).toBeVisible();
  const context = await browser.newContext({ baseURL });
  const guest = await context.newPage();
  await guest.goto(url);
  await guest
    .getByLabel('Choose file')
    .setInputFiles({ name: 'Letter.txt', buffer: bytes, mimeType: 'text/plain' });
  await layouts(guest, 'request-portal');
  await guest.locator('input[name=password]').fill(secret);
  await button(guest, 'Submit file').click();
  await expect(guest.getByText('File submitted')).toBeVisible();
  await context.close();
  const first = (await (await page.request.get('/api/items')).json()).find(
    (i: { name: string }) => i.name === 'Letter.txt',
  );
  expect(first.parentId).toBe(folder.id);
  const preview = '/api/files/' + first.id + '/preview';
  expect(await (await page.request.get(preview)).body()).toEqual(bytes);
  expect((await request.get(preview)).status()).toBe(401);
  db('update accounts set quota=' + bytes.length + " where id='" + id + "'");
  expect((await submit('More.txt', Buffer.from('extra'))).status()).toBe(413);
  db("update accounts set quota=1000000 where id='" + id + "'");
  const attempts = await Promise.all([submit('Letter.txt', bytes), submit('Final.txt', bytes)]);
  expect(attempts.map((a) => a.status()).sort()).toEqual([204, 410]);
  expect(await (await page.request.get(history)).json()).toHaveLength(2);
  await page.reload();
  await expect(page.getByText('Full', { exact: true })).toBeVisible();
  await layouts(page, 'file-requests');
  await button(page, 'History').click();
  await expect(page.getByText('Letter.txt', { exact: true }).first()).toBeVisible();
  const create = async () => {
    const r = await page.request.post('/api/requests', {
      headers,
      data: {
        title: 'Short collection',
        description: '',
        folderId: folder.id,
        expires: new Date(Date.now() + 60000).toISOString(),
        maximum: 1,
        maxBytes: 100,
        allowed: ['txt'],
      },
    });
    const token = (await r.json()).url.split('/r/')[1];
    const [next] = await (await page.request.get('/api/requests')).json();
    return { endpoint: '/api/public/requests/' + token, id: next.id };
  };
  const open = await create();
  expect(
    (
      await request.post(open.endpoint, {
        headers,
        multipart: { file: { name: 'Brief.txt', buffer: bytes, mimeType: 'text/plain' } },
      })
    ).status(),
  ).toBe(204);
  const submissions = await (
    await page.request.get('/api/activity?category=Requests&q=Submission')
  ).json();
  expect(submissions.events).toHaveLength(3);
  const revoked = await create();
  expect((await page.request.delete('/api/requests/' + revoked.id, { headers })).status()).toBe(204);
  expect((await request.get(revoked.endpoint)).status()).toBe(410);
  const expired = await create();
  db("update file_requests set expires_at=now()-interval '1 second' where id='" + expired.id + "'");
  expect((await submit('File.txt', bytes, '', expired.endpoint)).status()).toBe(410);
  await register(request);
  expect((await request.get(history)).status()).toBe(404);
  expect((await request.get(preview)).status()).toBe(404);
});

test('Activity records real events and isolates filtered CSV by account', async ({ page, request }) => {
  const api = page.request;
  const { email, id, pass } = await register(api);
  expect((await request.get('/api/activity')).status()).toBe(401);
  const wrong = password(),
    changed = password();
  expect(
    (await request.post('/api/auth/login', { headers, data: { email, password: wrong } })).status(),
  ).toBe(401);
  expect(
    (await api.post('/api/auth/login', { headers, data: { email, password: pass } })).status(),
  ).toBe(200);
  const bytes = Buffer.from('Secret sample ' + randomUUID());
  const f = await (await ordinary(api, 'Project budget.txt', bytes)).json();
  const link = await (
    await api.post('/api/files/' + f.id + '/shares', { headers, data: { hours: 1, limit: 3 } })
  ).json();
  const token = link.url.split('/s/')[1];
  const path = '/api/public/shares/' + token;
  expect((await request.get(path)).status()).toBe(200);
  expect((await request.post(path + '/download', { headers, data: {} })).status()).toBe(200);
  const [share] = await (await api.get('/api/shares')).json();
  expect((await api.delete('/api/shares/' + share.id, { headers })).status()).toBe(204);
  expect((await api.get('/api/files/' + f.id + '/download')).status()).toBe(200);
  expect((await api.delete('/api/items/' + f.id, { headers })).status()).toBe(204);
  expect((await api.post('/api/items/' + f.id + '/restore', { headers })).status()).toBe(204);
  expect(
    (await api.post('/api/auth/password', { headers, data: { current: pass, password: changed } })).ok(),
  ).toBe(true);
  const list = async (q = '') => await (await api.get('/api/activity' + q)).json();
  const { events } = await list();
  expect(events.map((v: { action: string }) => v.action)).toEqual([
    'Password changed',
    'Restored from Trash',
    'Moved to Trash',
    'Download authorized',
    'Link revoked',
    'Shared download authorized',
    'Link opened',
    'Link created',
    'File uploaded',
    'Signed in',
    'Failed sign-in',
    'Account created',
  ]);
  expect((await list('?category=Sharing')).events).toHaveLength(4);
  expect((await list('?q=budget')).events).toHaveLength(8);
  expect((await list('?from=2090-01-01T00:00:00Z')).events).toEqual([]);
  expect((await list('?to=2020-01-01T00:00:00Z')).events).toEqual([]);
  await page.goto('/activity');
  await expect(page.getByText('Failed sign-in', { exact: true })).toBeVisible();
  await layouts(page, 'activity');
  expect((await ordinary(api, '=Budget,2026.txt', Buffer.from('CSV safety'))).status()).toBe(201);
  const csv = await (await api.get('/api/activity/export')).text();
  expect(csv).toContain('"\'=Budget,2026.txt"');
  for (const value of [bytes.toString(), pass, wrong, changed, token, email])
    expect(csv + JSON.stringify(events)).not.toContain(value);
  await register(request);
  const other = await (await request.get('/api/activity?owner=' + id)).json();
  expect(other.events).toHaveLength(1);
  expect(await (await request.get('/api/activity/export?owner=' + id)).text()).not.toContain('Budget');
  await page.goto('/activity');
  await expect(page.getByText('Failed sign-in', { exact: true })).toBeVisible();
  await page.getByLabel('Event type').selectOption('Security');
  await expect(page.locator('.event')).toHaveCount(4);
  await page.getByLabel('Search activity').fill('failed');
  await expect(page.locator('.event')).toHaveCount(1);
  const finished = page.waitForEvent('download');
  await button(page, 'Export CSV').click();
  const exported = readFileSync(await (await finished).path(), 'utf8');
  expect(exported).toContain('Failed sign-in');
  expect(exported.toLowerCase()).not.toContain('budget');
  await page.getByLabel('From', { exact: true }).fill('2090-01-01');
  await expect(page.getByText('No matching events')).toBeVisible();
});
