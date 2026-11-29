// Compiled app, real Chrome/auth/D1, disposable organization. Only the browser
// transport is faulted; all Team commands run against the real endpoints.
import assert from "node:assert/strict";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { withLocalSmokeFixture } from "./local-smoke-fixture.mjs";
import { poll, withRealBrowser } from "./real-browser-fixture.mjs";
const assets = resolve(import.meta.dirname, "../dist/server/assets"), ids = {};
const functions = ["closeContentReport", "getContentReports"];
for (const name of (await readdir(assets)).filter(name => name.endsWith(".js"))) {
  const source = await readFile(resolve(assets, name), "utf8");
  for (const fn of functions) ids[fn] ??= source.match(new RegExp(`const ${fn}_createServerFn_handler = createServerRpc\\(\\{\\s*id: "([^"]+)"`))?.[1];
}
for (const fn of functions) assert.ok(ids[fn], fn);
await withLocalSmokeFixture(async ({ origin, orgId, operatorCookie, stopServer, queryFixture }) => {
  await withRealBrowser({ origin, cookie: operatorCookie }, async ({ page, evaluate }) => {
    await page("Emulation.setFocusEmulationEnabled", { enabled: true }); await page("Page.enable");
    await page("Page.addScriptToEvaluateOnNewDocument", { source: `window.teamErrors=[];window.teamRequests=[];window.teamHold=null;window.teamReplies=[];
      addEventListener('error',e=>window.teamErrors.push(e.message));addEventListener('unhandledrejection',e=>window.teamErrors.push(String(e.reason)));
      const original=window.fetch;window.fetch=(input,options)=>{const url=input instanceof Request?input.url:String(input);const kind=Object.entries(${JSON.stringify(ids)}).find(([kind,id])=>url.includes(id))?.[0];if(!kind)return original(input,options);window.teamRequests.push({kind,body:options?.body});const held=window.teamHold===kind;return original(input,options).then(async response=>{if(!held)return response;const body=await response.text();return new Promise(resolve=>window.teamReplies.push({kind,status:response.status,release:()=>resolve(new Response(body,{status:response.status,headers:response.headers}))}));});};` });
    const check = (code, label) => poll(() => evaluate(code), label).catch(async error => {
      console.log(JSON.stringify({ label, body: await evaluate("document.body?.innerText"), errors: await evaluate("window.teamErrors") }));
      await writeFile("/tmp/showpilot-team-recovery-failure.png", Buffer.from((await page("Page.captureScreenshot", { format: "png" })).data, "base64")); throw error;
    });
    const button = name => `[...([...document.querySelectorAll('[role=dialog]')].at(-1)??document).querySelectorAll('button,a,[role=menuitem]')].find(n=>(n.textContent.trim()===${JSON.stringify(name)}||n.getAttribute('aria-label')===${JSON.stringify(name)})&&n.getBoundingClientRect().height>0&&!n.disabled)`;
    const click = async name => {
      const point = await check(`(async()=>{const n=${button(name)};if(!n||!Object.keys(n).some(k=>k.startsWith('__reactProps'))||n.closest('[role=dialog]')?.getAnimations().some(a=>a.playState==='running'))return null;n.scrollIntoView({block:'center'});await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));const b=n.getBoundingClientRect(),x=b.x+b.width/2,y=b.y+b.height/2;return !n.disabled&&n.contains(document.elementFromPoint(x,y))?{x,y}:null;})()`, name);
      await page("Input.dispatchMouseEvent", { type: "mousePressed", ...point, button: "left", clickCount: 1 }); await page("Input.dispatchMouseEvent", { type: "mouseReleased", ...point, button: "left", clickCount: 1 });
    };
    const key = async (key, code, windowsVirtualKeyCode) => { await page("Input.dispatchKeyEvent", { type: "keyDown", key, code, windowsVirtualKeyCode, ...(key === "Enter" ? { text: "\r" } : {}) }); await page("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode }); };
    const ready = () => check("!document.querySelector('[role=dialog]')&&!document.querySelector('[aria-label=\"Team change\"]')&&!document.body.innerText.includes('Refreshing team')", "team confirmed and refreshed");
    const hold = kind => evaluate(`window.teamHold=${JSON.stringify(kind)}`);
    const retry = async kind => {
      await check(`${button("Retry change")}!=null`, "bounded Team failure"); await hold(null); await click("Retry change"); await ready();
      const bodies = await evaluate(`window.teamRequests.filter(r=>r.kind===${JSON.stringify(kind)}).map(r=>r.body)`);
      assert.equal(bodies.at(-1), bodies.at(-2), `${kind} retains its exact retry payload`);
    };
    const tab = async label => { await evaluate(`(()=>{const n=[...document.querySelectorAll('[role=tab]')].find(n=>n.textContent.includes(${JSON.stringify(label)}));n.focus();})()`); await key("Enter", "Enter", 13); await check(`document.querySelector('[role=tab][aria-selected=true]')?.textContent.includes(${JSON.stringify(label)})`, `${label} selected`); };
    await page("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    // Workspace members moved to Settings › Team & Roles; old links redirect there.
    await page("Page.navigate", { url: `${origin}/${orgId}/team?tab=members` });
    await check("location.pathname.endsWith('/settings')&&location.search.includes('section=team')&&!!document.body?.innerText.includes('Team & Roles')", "old members link opens Settings team");
    await page("Page.navigate", { url: `${origin}/${orgId}/team` });
    await check("!!document.querySelector('[role=tablist]')", "Team rendered"); await ready();
    await check("![...document.querySelectorAll('[role=tab]')].some(n=>n.textContent.includes('Workspace members'))", "no Workspace members tab");
    for (const [width, height] of [[320,780],[768,1024],[1440,1000]]) {
      await page("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
      await check(width < 1024 ? "!!document.querySelector('button[aria-label=\"Open menu\"]')&&!document.querySelector('aside[aria-hidden=\"false\"]')" : "!document.querySelector('button[aria-label=\"Open menu\"]')", `responsive navigation ${width}`);
      await ready();
      await check(`(()=>{const nodes=[...document.querySelectorAll('[role=tabpanel]:not([hidden]) button,[role=tabpanel]:not([hidden]) select')].filter(n=>n.getBoundingClientRect().height>0);return nodes.length>=1&&nodes.every(n=>{const b=n.getBoundingClientRect();return !n.disabled&&b.height>=(innerWidth<1024?44:24)&&b.width>=(innerWidth<1024?44:24)&&b.left>=0&&b.right<=innerWidth+1;})&&document.documentElement.scrollWidth<=innerWidth+1;})()`, `team controls ${width}`);
      if (width === 320) await writeFile("/tmp/showpilot-team-recovery-320.png", Buffer.from((await page("Page.captureScreenshot", { format: "png" })).data, "base64"));
    }
    await tab("Crew roster"); await key("End", "End", 35);
    await check("document.activeElement?.getAttribute('role')==='tab'&&document.activeElement.textContent.includes('Content reports')&&document.activeElement.getAttribute('aria-selected')==='true'", "End selects and focuses Content reports");
    await key("Home", "Home", 36); await check("document.activeElement.textContent.includes('Crew roster')", "Home returns to Crew roster");
    await key("ArrowLeft", "ArrowLeft", 37); await check("document.activeElement.textContent.includes('Content reports')", "Left wraps to Content reports");
    await hold("closeContentReport"); await click("Mark resolved");
    await check("!!document.querySelector('[role=alertdialog],[role=dialog]')", "moderation confirmation opens"); await key("Tab", "Tab", 9);
    await check("!!document.activeElement.closest('[role=dialog]')", "moderation confirmation traps focus");
    await key("Escape", "Escape", 27); await ready(); assert.equal(await evaluate("window.teamRequests.filter(r=>r.kind==='closeContentReport').length"), 0);
    await click("Mark resolved"); await click("Resolve report");
    await check(`${button("Retry change")}!=null`, "moderation reply deadline");
    await click("Songs"); await check("document.body.innerText.includes('Leave Team?')", "unconfirmed change blocks navigation"); await click("Stay");
    await retry("closeContentReport");
    await check("document.body.innerText.includes('No open content reports')", "report closes after confirmation");
    assert.deepEqual(await evaluate("window.teamErrors"), []);
  });
  await stopServer();
  const reports = await queryFixture("SELECT status,reviewedBy FROM content_report WHERE orgId='display-smoke'"); assert.deepEqual(reports, [{ status: "resolved", reviewedBy: "smoke-operator" }]);
  console.log(JSON.stringify({ checks: "members redirect, lost moderation reply, exact retry, confirmation, keyboard, navigation block, 320/768/1440px" }));
}, { secondOperator: true, secondOperatorMember: true, teamRecovery: true });
