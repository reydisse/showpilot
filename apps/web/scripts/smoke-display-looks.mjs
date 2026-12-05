// Settings › Looks against the built app: create a look, change it, apply it,
// and check that a display link carrying that look draws it. Real Chrome, real auth,
// disposable D1. Set SHOWPILOT_SMOKE_SCREENSHOTS=<dir> to keep screenshots.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { withLocalSmokeFixture } from './local-smoke-fixture.mjs';
import { poll, withRealBrowser } from './real-browser-fixture.mjs';

const shots = process.env.SHOWPILOT_SMOKE_SCREENSHOTS;

await withLocalSmokeFixture(async ({ origin, orgId, pass, operatorCookie, queryFixture }) => {
  await withRealBrowser({ origin, cookie: operatorCookie }, async ({ page, evaluate }) => {
    await page('Page.enable');
    await page('Page.addScriptToEvaluateOnNewDocument', { source: `window.__errors=[];addEventListener('error',e=>window.__errors.push(String(e.message)));addEventListener('unhandledrejection',e=>window.__errors.push(String(e.reason && (e.reason.stack || e.reason.message) || e.reason)));const ce=console.error;console.error=(...a)=>{window.__errors.push(a.map(String).join(' ').slice(0,400));ce(...a);};` });
    const size = (width, height) => page('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    const go = (url) => page('Page.navigate', { url });
    const check = async (expression, label, timeout) => {
      try { return await poll(() => evaluate(expression), label, timeout); } catch (error) {
        await shot(`failed-${label.replace(/[^a-z0-9]+/gi, '-')}`);
        console.log(JSON.stringify({ failed: label, url: await evaluate('location.href'), status: await evaluate(`[...document.querySelectorAll('[role="status"],[role="alert"]')].map((node) => node.textContent).filter(Boolean)`), selects: await evaluate(`[...document.querySelectorAll('select')].map((node) => [node.getAttribute('aria-label'), node.value, node.disabled])`), errors: await evaluate('window.__errors') }));
        throw error;
      }
    };
    const shot = async (name) => {
      if (!shots) return;
      const { data } = await page('Page.captureScreenshot', { format: 'png' });
      await writeFile(`${shots}/${name}.png`, Buffer.from(data, 'base64'));
    };
    const click = (selectorText) => evaluate(`(() => {
      const [role, text] = ${JSON.stringify(selectorText)};
      const node = [...document.querySelectorAll(role)].find((candidate) => candidate.textContent.trim() === text || candidate.getAttribute('aria-label') === text);
      if (!node) return false; node.click(); return true;
    })()`);
    const stored = async () => {
      const rows = await queryFixture(`SELECT value FROM app_setting WHERE orgId='${orgId}' AND key='display-looks'`);
      return rows[0] ? JSON.parse(rows[0].value) : null;
    };

    await size(1440, 900);
    await go(`${origin}/${orgId}/settings?section=looks`);
    await check(`[...document.querySelectorAll('h1')].some((h) => h.textContent === 'Looks')`, 'Looks page');
    await check(`Object.keys(document.querySelector('select') ?? {}).some((key) => key.startsWith('__reactProps'))`, 'Page hydrated');
    await check(`['Default looks', 'Operator looks', 'Stage looks', 'Start from a built-in look'].every((text) => document.body.textContent.includes(text))`, 'First run: defaults and both lists');
    await check(`document.querySelectorAll('iframe[title^="Preview of"]').length === 2`, 'Row previews for both built-ins');
    await shot('looks-first-run');

    // New look → operator, named; it opens in the editor.
    assert.ok(await click(['button', 'New look']));
    await check(`!!document.querySelector('[role="dialog"]')`, 'New look dialog');
    await evaluate(`(() => {
      const input = [...document.querySelectorAll('[role="dialog"] input:not([type])')].pop();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'FOH booth');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    assert.ok(await click(['button', 'Create look']));
    await check(`document.querySelector('input[aria-label="Look name"]')?.value === 'FOH booth'`, 'Editor opens on the new look');
    const created = await stored();
    assert.equal(created.looks.length, 1);
    assert.equal(created.looks[0].audience, 'operator');
    assert.equal(created.defaults.operator, 'operator', 'A new look does not change the default');
    const id = created.looks[0].id;

    // Turn Elapsed and Chat cues off; nothing is saved until Apply.
    assert.ok(await click(['button[role="switch"]', 'Elapsed']));
    assert.ok(await click(['button[role="switch"]', 'Chat cues']));
    await check(`document.body.textContent.includes('Unsaved changes') && document.body.textContent.includes('Elapsed turned off')`, 'Draft bar names the change');
    assert.equal((await stored()).looks[0].blocks.elapsed, true, 'Draft is not saved before Apply');
    await shot('look-editor-draft');
    assert.ok(await click(['button', 'Apply to screens']));
    await check(`document.body.textContent.includes('Applied to screens using this look')`, 'Applied');
    const applied = (await stored()).looks[0];
    assert.equal(applied.blocks.elapsed, false);
    assert.equal(applied.blocks['chat-cues'], false);

    // A display link carrying the look draws it: no Elapsed.
    await size(1920, 1080);
    await go(`${origin}/timer/${orgId}?displayPass=${pass('timer')}&look=${id}`);
    await check(`!!document.querySelector('.tda')`, 'Display draws', 30_000);
    await check(`!document.body.textContent.includes('ELAPSED') && !document.body.innerText.toLowerCase().includes('elapsed')`, 'Look without Elapsed has no Elapsed');
    await shot('display-with-look');
    // Without a look the org default (built-in Operator) applies.
    await go(`${origin}/timer/${orgId}?displayPass=${pass('timer')}`);
    await check(`!!document.querySelector('.tda')`, 'Default display draws', 30_000);

    // Make it the default: a link without a look now draws it.
    await size(1440, 900);
    await go(`${origin}/${orgId}/settings?section=looks`);
    await check(`document.body.textContent.includes('FOH booth')`, 'List again');
    await check(`Object.keys(document.querySelector('select') ?? {}).some((key) => key.startsWith('__reactProps'))`, 'Page hydrated');
    await evaluate(`(() => {
      const select = document.querySelector('select');
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, ${JSON.stringify(id)});
      select.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await check(`document.body.textContent.includes('Default look changed')`, 'Default changed');
    assert.equal((await stored()).defaults.operator, id);
    await shot('looks-list');

    // Narrow screens keep every action reachable.
    await size(768, 1024);
    await go(`${origin}/${orgId}/settings?section=looks`);
    await check(`document.body.textContent.includes('FOH booth') && document.documentElement.scrollWidth <= innerWidth + 1`, 'Narrow list without horizontal scroll');
    await shot('looks-narrow');
  });
  console.log('Display looks smoke passed.');
});
