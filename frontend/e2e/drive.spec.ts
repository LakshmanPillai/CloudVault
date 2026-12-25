import { test, expect, type Page } from '@playwright/test';
import { randomUUID, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';

const database = (sql: string) =>
  execFileSync(
    'docker',
    [
      'compose',
      'exec',
      '-T',
      'db',
      'psql',
      '-d',
      'cloudvault',
      '-U',
      process.env.DB_USERNAME!,
      '-Atc',
      sql,
    ],
    { cwd: '..', encoding: 'utf8' },
  ).trim();
const snap = async (page: Page, name: string) => {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: '../docs/screenshots/' + name + '.png', animations: 'disabled' });
  expect(
    await page.evaluate(() =>
      [...document.querySelectorAll('body,.content,.top,.sidebar')].every(
        (n) => n.scrollWidth <= n.clientWidth + 1,
      ),
    ),
  ).toBe(true);
};
function pdf() {
  let s = '%PDF-1.4\n',
    offsets = '';
  const stream = 'BT /F1 24 Tf 40 290 Td (Project brief) Tj ET';
  const objects = [
    '<</Type/Catalog/Pages 2 0 R>>',
    '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 500 350]/Resources<</Font<</F1 4 0 R>>>>/Contents 5 0 R>>',
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>',
    '<</Length ' + stream.length + '>>\nstream\n' + stream + '\nendstream',
  ];
  objects.forEach((o, i) => {
    offsets += String(s.length).padStart(10, '0') + ' 00000 n \n';
    s += i + 1 + ' 0 obj\n' + o + '\nendobj\n';
  });
  return Buffer.from(
    s +
      'xref\n0 6\n0000000000 65535 f \n' +
      offsets +
      'trailer<</Root 1 0 R/Size 6>>\nstartxref\n' +
      s.length +
      '\n%%EOF',
  );
}
test('private drive, public sharing and responsive layouts', async ({ page, browser, baseURL }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const email = 'maya.kapoor+' + randomUUID() + '@example.test',
    other = 'other-' + randomUUID() + '@example.test';
  const password = randomBytes(18).toString('hex');
  const btn = (name: string) => page.getByRole('button', { name, exact: true });
  const link = (name: string) => page.getByRole('link', { name, exact: true });
  const headers = { 'X-CloudVault': '1' };
  const api = page.request;
  const anon = await browser.newContext({ baseURL });
  try {
    page.on('console', (m) => {
      if (m.text().includes('worker')) console.log(m.text().slice(0, 120));
    });
    await page.goto('/login');
    await expect(btn('Sign in')).toBeVisible();
    await snap(page, 'login');
    await link('Create account').click();
    await page.getByLabel('Full name').fill('Maya Kapoor');
    await page.getByLabel('Email address').fill(email);
    await page.locator('input[name=password]').fill(password);
    await page.locator('input[name=confirm]').fill(password);
    await btn('Create account').click();
    await expect(page.getByText('Your vault is ready')).toBeVisible();
    await btn('Profile menu').click();
    await btn('Sign out').click();
    await page.getByLabel('Email address').fill(email);
    await page.locator('input[name=password]').fill(password);
    await btn('Sign in').click();
    await link('My Files').click();
    const folder = async (name: string) => {
      await btn('New folder').click();
      await page.getByPlaceholder('Untitled folder').fill(name);
      await btn('Create folder').click();
      await expect(btn(name)).toBeVisible();
    };
    await folder('Engineering');
    await btn('Engineering').click();
    await folder('Research');
    await btn('Research').click();
    const note = Buffer.from('CloudVault browser round trip\nPrivate project notes.\n');
    const upload = page.locator('input[type=file]');
    await upload.setInputFiles({ name: 'Notes.txt', mimeType: 'text/plain', buffer: note });
    await expect(page.getByText('Notes.txt').first()).toBeVisible();
    await expect(btn('Close uploads')).toBeVisible();
    await btn('Close uploads').click();
    const entries = await (await api.get('/api/items')).json();
    const file = entries.find((i: { name: string }) => i.name === 'Notes.txt');
    expect(file.bytes).toEqual(note.length);
    expect(file.parentId).toBe(entries.find((i: { name: string }) => i.name === 'Research').id);
    const key = database(
      "select object_key from items where id='" + file.id + "' and bytes=" + note.length,
    );
    expect(key).toMatch(/^objects\/[a-f\d-]+$/);
    const object = execFileSync(
      'docker',
      ['compose', 'exec', '-T', 'minio', 'ls', '/data/cloudvault/' + key],
      { cwd: '..', encoding: 'utf8' },
    );
    expect(object).toContain('xl.meta');
    const signed = await (await api.get('/api/files/' + file.id + '/download')).json();
    expect(new URL(signed.url).hostname).toBe('localhost');
    const content = await anon.request.get(signed.url);
    expect(content.ok()).toBeTruthy();
    expect(await content.body()).toEqual(note);
    expect(content.headers()['content-disposition']).toContain('Notes.txt');
    expect((await anon.request.get(signed.url.split('?')[0])).ok()).toBeFalsy();
    console.log('PostgreSQL metadata, private MinIO object, signed filename and byte comparison passed');
    await btn('Notes.txt').click();
    await expect(page.locator('pre')).toContainText('Private project notes.');
    const downloaded = page.waitForEvent('download');
    await btn('Download').click();
    const attachment = await downloaded;
    expect(attachment.suggestedFilename()).toBe('Notes.txt');
    expect(readFileSync(await attachment.path())).toEqual(note);
    await btn('Close').click();
    await btn('Star Notes.txt').click();
    await expect(btn('Unstar Notes.txt')).toBeVisible();
    await link('Starred').click();
    await expect(btn('Notes.txt')).toBeVisible();
    await btn('Notes.txt').click({ button: 'right' });
    await btn('Share').click();
    await snap(page, 'share-dialog');
    await btn('Create link').click();
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await btn('Copy link').click();
    await expect(btn('Copied')).toBeVisible();
    const url = await page.locator('dialog input[readonly]').inputValue();
    await btn('Done').click();
    await anon.grantPermissions(['clipboard-read', 'clipboard-write']);
    const guest = await anon.newPage();
    await guest.goto(url);
    await expect(guest.locator('pre')).toContainText('Private project notes.');
    await snap(guest, 'public-share');
    const shared = '/api/public/shares/' + url.split('/s/')[1];
    const publicDownload = await (await anon.request.get(shared + '/download')).json();
    expect(await (await anon.request.get(publicDownload.url)).body()).toEqual(note);
    await link('Shared Links').click();
    await btn('Revoke').click();
    await btn('Revoke link').click();
    await expect(page.getByText('Revoked', { exact: true })).toBeVisible();
    expect((await anon.request.get(shared + '/download')).status()).toBe(410);
    await guest.reload();
    await expect(guest.getByText('This link has been revoked.')).toBeVisible();
    const created = await anon.request.post('/api/auth/register', {
      headers,
      data: { name: 'Other User', email: other, password },
    });
    expect(created.status()).toBe(201);
    expect((await anon.request.get('/api/files/' + file.id + '/download')).status()).toBe(404);
    expect(
      (
        await anon.request.patch('/api/items/' + file.id, { headers, data: { starred: false } })
      ).status(),
    ).toBe(404);
    expect(await (await anon.request.get('/api/items')).json()).toEqual([]);
    await page.keyboard.press('Control+k');
    await page.getByLabel('Search files').fill('notes');
    await expect(btn('Notes.txt')).toBeVisible();
    await btn('Actions for Notes.txt').click();
    await btn('Move to trash').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Move to trash' }).click();
    await expect(btn('Notes.txt')).not.toBeVisible();
    await link('Trash').click();
    await btn('Actions for Notes.txt').click();
    await btn('Restore').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Restore' }).click();
    await expect(page.getByText('Trash is empty')).toBeVisible();
    await link('Recent').click();
    await btn('Actions for Notes.txt').click();
    await btn('Move to trash').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Move to trash' }).click();
    await expect(btn('Notes.txt')).not.toBeVisible();
    await link('Trash').click();
    await btn('Actions for Notes.txt').click();
    await btn('Delete forever').click();
    await btn('Delete permanently').click();
    await expect(page.getByText('Trash is empty')).toBeVisible();
    expect((await (await api.get('/api/auth/me')).json()).used).toBe(0);
    await expect
      .poll(async () => (await anon.request.get(signed.url)).status(), { timeout: 15000 })
      .toBe(404);
    console.log(
      'Public download, revocation, second-account isolation, restore, permanent cleanup and quota passed',
    );
    await link('My Files').click();
    for (const name of ['Coursework', 'Design', 'Personal']) await folder(name);
    const fixtures = [
      { name: 'Project brief.pdf', mimeType: 'application/pdf', buffer: pdf() },
      {
        name: 'Quarterly budget.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from('Category,Amount\nHosting,0\n'),
      },
      {
        name: 'Architecture notes.md',
        mimeType: 'text/plain',
        buffer: readFileSync('../DEVELOPMENT_LOG.md'),
      },
      {
        name: 'Design review.png',
        mimeType: 'image/png',
        buffer: readFileSync('../docs/screenshots/login.png'),
      },
      {
        name: 'Storage client.java',
        mimeType: 'text/plain',
        buffer: readFileSync('../backend/src/main/java/com/cloudvault/storage/S3Storage.java'),
      },
      { name: 'Meeting notes.txt', mimeType: 'text/plain', buffer: note },
    ];
    await upload.setInputFiles(fixtures);
    await expect(btn('Close uploads')).toBeVisible();
    await btn('Close uploads').click();
    await expect(btn('Project brief.pdf')).toBeVisible();
    await btn('Project brief.pdf').click();
    await expect(page.locator('canvas')).toBeVisible();
    await expect(page.getByText('1 / 1')).toBeVisible();
    await btn('Close').click();
    await btn('Star Project brief.pdf').click();
    await expect(btn('Unstar Project brief.pdf')).toBeVisible();
    await btn('Star Design').click();
    await expect(btn('Unstar Design')).toBeVisible();
    await btn('Actions for Meeting notes.txt').click();
    await btn('Rename').click();
    await page.getByLabel('Rename', { exact: true }).fill('Sprint notes.txt');
    await page.keyboard.press('Enter');
    await expect(btn('Sprint notes.txt')).toBeVisible();
    await page.getByLabel('Select Sprint notes.txt').check();
    await page.getByLabel('Select Storage client.java').check();
    await btn('Move').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Personal' }).click();
    await btn('Move here').click();
    await expect(btn('Sprint notes.txt')).not.toBeVisible();
    await link('Home').click();
    await expect(page.getByText('Recent folders')).toBeVisible();
    await page
      .locator('.toast button')
      .click({ timeout: 1500 })
      .catch(() => {});
    await snap(page, 'home');
    await link('My Files').click();
    const audit = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    console.log(
      'Desktop accessibility',
      audit.violations.map((v) => [
        v.id,
        v.nodes
          .slice(0, 2)
          .map((n) => n.target)
          .flat()
          .join(','),
      ]),
    );
    expect(audit.violations).toEqual([]);
    await snap(page, 'files');
    await btn('Filter files').click();
    await btn('PDF').click();
    await expect(page.locator('.file:not(.table-top)')).toHaveCount(1);
    await btn('Filter files').click();
    await btn('All types').click();
    await btn('Sort').click();
    await btn('Descending').click();
    await expect(page.locator('.filename').first()).toHaveText(/Personal/);
    await btn('Sort').click();
    await btn('Ascending').click();
    await btn('Collapse sidebar').click();
    await btn('Expand sidebar').click();
    await btn('Grid view').click();
    await expect(page.locator('.thumb img')).toBeVisible();
    await snap(page, 'grid');
    await btn('List view').click();
    await btn('Dark mode').click();
    await snap(page, 'dark');
    await page.setViewportSize({ width: 1024, height: 768 });
    await snap(page, 'tablet-dark');
    await btn('Light mode').click();
    await snap(page, 'tablet');
    await page.setViewportSize({ width: 390, height: 844 });
    await snap(page, 'mobile');
    await btn('Open navigation').click();
    await btn('Dark mode').click();
    await btn('Close').click();
    await snap(page, 'mobile-dark');
    await btn('Actions for Project brief.pdf').click();
    await btn('Details').click();
    await expect(page.getByLabel('Item details')).toBeVisible();
    await btn('Close details').click();
    await btn('Engineering').click();
    await btn('Research').click();
    await btn('Engineering').click();
    await expect(page.getByRole('heading', { name: 'Engineering' })).toBeVisible();
    await page.setViewportSize({ width: 1440, height: 900 });
    // One second of solid color, encoded as VP8. Avoid relying on headless camera support.
    const media = [...readFileSync('e2e/sample.webm')];
    const wav = Buffer.alloc(8044);
    wav.write('RIFF');
    wav.writeUInt32LE(8036, 4);
    wav.write('WAVEfmt ', 8);
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(8000, 24);
    wav.writeUInt32LE(8000, 28);
    wav.writeUInt16LE(1, 32);
    wav.writeUInt16LE(8, 34);
    wav.write('data', 36);
    wav.writeUInt32LE(8000, 40);
    wav.fill(128, 44);
    const dt = await page.evaluateHandle(
      ([video, sound]) => {
        const data = new DataTransfer();
        data.items.add(new File([new Uint8Array(video)], 'Clip.webm', { type: 'video/webm' }));
        data.items.add(new File([new Uint8Array(sound)], 'Audio.wav', { type: 'audio/wav' }));
        data.items.add(new File(['<h1>HTML is download-only</h1>'], 'Page.html', { type: 'text/html' }));
        return data;
      },
      [media, [...wav]],
    );
    await page.locator('.workspace').dispatchEvent('dragover', { dataTransfer: dt });
    await page.locator('.drop').dispatchEvent('drop', { dataTransfer: dt });
    await btn('Close uploads').click();
    for (const [name, tag] of [
      ['Clip.webm', 'video'],
      ['Audio.wav', 'audio'],
    ]) {
      await btn(name).click();
      await expect
        .poll(() => page.locator(tag).evaluate((el) => (el as HTMLMediaElement).readyState))
        .toBeGreaterThan(0);
      await page.keyboard.press('Escape');
    }
    await btn('Page.html').click();
    await expect(page.getByText(/Preview unavailable/)).toBeVisible();
    await btn('Close').click();
    await page.getByLabel('Select all').check();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Delete');
    await page.getByRole('dialog').getByRole('button', { name: 'Move to trash' }).click();
    await expect(page.getByText('This folder is empty')).toBeVisible();
    await link('Trash').click();
    await btn('Empty trash').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Empty trash' }).click();
    await expect(page.getByText('Trash is empty')).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await btn('Open navigation').click();
    await link('Settings').click();
    await expect(page.getByText('Workspace theme')).toBeVisible();
    await page.locator('input[name=name]').fill('Maya K');
    await btn('Save changes').click();
    await expect(page.getByText('Profile saved')).toBeVisible();
    await page.locator('input[name=current]').fill(password);
    await page.locator('input[name=password]').fill(password + 'new');
    await page.locator('input[name=confirm]').fill(password + 'new');
    await btn('Change password').click();
    await expect(page.getByText(/Password changed/)).toBeVisible();
    expect((await (await api.get('/api/auth/me')).json()).name).toBe('Maya K');
    expect(errors).toEqual([]);
  } finally {
    for (const context of [page.context(), anon]) {
      const me = await context.request.get('/api/auth/me');
      if (me.ok() && [email, other].includes((await me.json()).email)) {
        const items = await (await context.request.get('/api/items')).json();
        for (const i of items)
          if (!i.parentId && !i.deleted) await context.request.delete('/api/items/' + i.id, { headers });
        await context.request.delete('/api/trash', { headers });
      }
    }
    database(
      "delete from accounts a where email in ('" +
        email +
        "','" +
        other +
        "') and not exists(select 1 from items where owner_id=a.id)",
    );
    await anon.close();
  }
});
