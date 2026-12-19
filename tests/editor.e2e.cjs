// Run node build.mjs first. Requires Playwright and Chrome, or set RIFT_BROWSER.
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { pathToFileURL } = require('node:url');
const { resolve } = require('node:path');
const { chromium } = require('playwright');

test('离线版 · 成组移动、撤销、保存重开、快捷键、拖动和锁轨', async t => {
  const browser = await chromium.launch(process.env.RIFT_BROWSER
    ? { executablePath: process.env.RIFT_BROWSER } : { channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage({ offline: true, viewport: { width: 1366, height: 768 } });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const click = selector => page.locator(selector).click();
  const project = () => page.evaluate(() => doc);
  const samples = () => page.evaluate(() => Array.from({ length: sel().d }, (_, i) => at(sel(), 'scale', i)));
  const preview = () => page.evaluate(() => live(sel()).keys);
  async function selectRange(both = true) {
    await click('[data-panel="tools"]');
    for (const [id, frame] of [['#rangeStart', '27'], ['#rangeEnd', '60']]) {
      const field = page.locator(id);
      await field.fill(frame);
      await field.blur();
    }
    await page.locator('#axis-x').check();
    await page.locator('#axis-scale').setChecked(both);
  }
  async function dragGroup(delta = 8) {
    const band = page.locator('#moveBand');
    await band.scrollIntoViewIfNeeded();
    const { x, y, width, height } = await band.boundingBox();
    const lanes = await page.locator('#keyLanes').boundingBox();
    await page.mouse.move(x + width / 2, y + height / 2);
    await page.mouse.down();
    await page.mouse.move(x + width / 2 + (lanes.width - 16) * delta / 119, y + height / 2, { steps: 6 });
  }

  await page.goto(pathToFileURL(resolve(__dirname, '../RIFT.html')).href);
  const initial = await project();
  assert.equal(await page.evaluate(() => sel().id), 4);
  await click('[data-panel="tools"]');
  assert.equal(await page.locator('#rangeStart').inputValue(), '27');
  assert.equal(await page.locator('#rangeEnd').inputValue(), '60');
  await click('#configureKeys');
  await page.locator('.binding').first().click();
  await page.keyboard.press('s'); // Already bound to split.
  await page.keyboard.press(']');
  assert.ok(await page.locator('#dialog').isVisible());
  await page.keyboard.press('q');
  assert.equal(await page.locator('#earlierKey').textContent(), 'Q');
  assert.deepEqual(await project(), initial, '绑定按键不能触发移动');
  await page.reload();
  await click('[data-panel="tools"]');
  await page.keyboard.press('q');
  assert.equal((await project()).clips[3].keys.x[1][0], 29);
  await click('#undo');
  await click('#configureKeys');
  await click('#resetBindings');
  await click('[data-edge="start"]');
  await click('[data-edge="end"]');
  assert.equal(await page.locator('#rangeStart').inputValue(), '27');
  assert.equal(await page.locator('#rangeEnd').inputValue(), '60');
  await page.locator('#rangeStart').fill('');
  await page.locator('#axis-scale').press('Space');
  assert.equal(await page.locator('#axis-scale').isChecked(), false);
  const ruler = await page.locator('.key-ruler').boundingBox();
  const atFrame = n => page.mouse.move(ruler.x + ruler.width * n / 119, ruler.y + ruler.height / 2);
  await atFrame(61);
  await page.mouse.down();
  await atFrame(23);
  await page.mouse.up();
  await click('#earlier');
  assert.equal((await project()).clips[3].keys.x[1][0], 29);
  assert.deepEqual((await project()).clips[3].keys.scale, initial.clips[3].keys.scale);
  await page.reload();
  await selectRange();
  await page.locator('#rangeStart').fill('1');
  await page.locator('#rangeEnd').fill('88');
  await click('#later');
  await click('[data-edge="end"]');
  await click('#later');
  for (const axis of ['x','scale']) {
    const points = (await project()).clips[3].keys[axis];
    assert.equal(points[1][0], initial.clips[3].keys[axis][1][0] + 2);
    assert.equal(points[3][0], 89, '点击把手不应吸入路过的点');
  }
  await page.reload();
  await selectRange();
  await click('#earlier');
  const once = await project();
  assert.equal(once.clips[3].keys.x[1][0], 29);
  assert.equal(once.clips[3].keys.scale[1][0], 26);
  await click('#earlier');
  const twice = structuredClone(initial);
  const keys = twice.clips[3].keys;
  keys.x = [[0,0],[28,-55],[58,48],[89,-24],[119,0]];
  keys.scale = [[0,104],[25,121],[57,108],[89,117],[119,104]];
  assert.deepEqual(await project(), twice);
  await click('#undo');
  assert.deepEqual(await project(), once);
  await click('#redo');
  assert.deepEqual(await project(), twice);

  await click('#export');
  const [download] = await Promise.all([page.waitForEvent('download'), click('#saveJson')]);
  const file = await download.path();
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')).doc, twice);
  await page.reload();
  assert.deepEqual(await project(), initial);
  await click('#projectMenu');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), click('#openJson')]);
  await chooser.setFiles(file);
  await page.getByText('已载入工程', { exact: true }).waitFor();
  assert.deepEqual(await project(), twice);

  await page.reload();
  const scale = await samples();
  assert.equal(scale.length, 120);
  await selectRange(false);
  await page.locator('#earlier').focus();
  await page.keyboard.press('[');
  await page.keyboard.press('[');
  assert.deepEqual((await project()).clips[3].keys.x, keys.x);
  assert.deepEqual(await samples(), scale);
  await page.keyboard.press(']');
  await click('#later');
  assert.deepEqual(await project(), initial);

  await page.reload();
  await selectRange();
  await dragGroup(-27); // The scale key would collide with frame 0.
  await page.mouse.up();
  assert.deepEqual(await project(), initial);
  assert.equal(await page.locator('#undo').isDisabled(), true);
  await page.locator('#rangeStart').fill('0');
  await click('#earlier');
  assert.deepEqual(await project(), initial);
  await page.locator('#rangeStart').fill('27');
  await page.locator('#rangeStart').blur();
  await dragGroup();
  const shifted = await preview();
  assert.notDeepEqual(shifted.x, initial.clips[3].keys.x);
  assert.notDeepEqual(shifted.scale, initial.clips[3].keys.scale);
  assert.deepEqual(await project(), initial);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  assert.deepEqual(await preview(), initial.clips[3].keys);
  assert.deepEqual(await project(), initial);
  assert.equal(await page.locator('#undo').isDisabled(), true);
  await dragGroup();
  await page.mouse.up();
  assert.deepEqual((await project()).clips[3].keys, shifted);
  await page.keyboard.press('Control+z');
  assert.deepEqual(await project(), initial);
  assert.equal(await page.locator('#undo').isDisabled(), true);

  await click('[data-lock="fx"]');
  const locked = await project();
  assert.equal(locked.lock.fx, true);
  if (await page.locator('#earlier').isEnabled()) await click('#earlier');
  await page.keyboard.press('[');
  assert.deepEqual(await project(), locked);
  assert.deepEqual(errors, []);
});
