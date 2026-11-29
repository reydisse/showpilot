// Compiled app, real Chrome/auth/D1, disposable organization. Browser replies
// and the isolated email provider are faulted; application endpoints run unchanged.
import assert from "node:assert/strict";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { withLocalSmokeFixture } from "./local-smoke-fixture.mjs";
import { poll, withRealBrowser } from "./real-browser-fixture.mjs";
const assets = resolve(import.meta.dirname, "../dist/server/assets"), ids = {};
const functions = ["inviteMember", "retryTeamInvitationDelivery", "getOrgInvitations"];
for (const name of (await readdir(assets)).filter(name => name.endsWith(".js"))) {
  const source = await readFile(resolve(assets, name), "utf8");
  for (const fn of functions) ids[fn] ??= source.match(new RegExp(`const ${fn}_createServerFn_handler = createServerRpc\\(\\{\\s*id: "([^"]+)"`))?.[1];
}
for (const fn of functions) assert.ok(ids[fn], fn);
await withLocalSmokeFixture(async ({ origin, orgId, operatorCookie, stopServer, queryFixture, configureEmail, capturedEmails }) => {
  await withRealBrowser({ origin, cookie: operatorCookie }, async ({ page, evaluate }) => {
    await page("Emulation.setFocusEmulationEnabled", { enabled: true }); await page("Page.enable");
    await page("Page.addScriptToEvaluateOnNewDocument", { source: `window.teamErrors=[];window.teamRequests=[];window.teamHold=null;window.teamReplies=[];
      addEventListener('error',e=>window.teamErrors.push(e.message));addEventListener('unhandledrejection',e=>window.teamErrors.push(String(e.reason)));
      const original=window.fetch;window.fetch=(input,options)=>{const url=input instanceof Request?input.url:String(input);const kind=Object.entries(${JSON.stringify(ids)}).find(([kind,id])=>url.includes(id))?.[0];if(!kind)return original(input,options);window.teamRequests.push({kind,body:options?.body});const held=window.teamHold===kind;return original(input,options).then(async response=>{if(!held)return response;const body=await response.text();return new Promise(resolve=>window.teamReplies.push({kind,status:response.status,release:()=>resolve(new Response(body,{status:response.status,headers:response.headers}))}));});};` });
    const check = (code, label) => poll(() => evaluate(code), label).catch(async error => {
      console.log(JSON.stringify({ label, body: await evaluate("document.body?.innerText"), errors: await evaluate("window.teamErrors") }));
      await writeFile("/tmp/showpilot-team-invitations-failure.png", Buffer.from((await page("Page.captureScreenshot", { format: "png" })).data, "base64")); throw error;
    });
    const button = name => `[...([...document.querySelectorAll('[role=dialog],[role=menu]')].at(-1)??(window.invitationTarget?[...document.querySelectorAll('article')].find(n=>n.getAttribute('aria-label')==='Invitation for '+window.invitationTarget):document)).querySelectorAll('button,a,[role=menuitem]')].find(n=>(n.textContent.trim()===${JSON.stringify(name)}||n.getAttribute('aria-label')===${JSON.stringify(name)})&&n.getBoundingClientRect().height>0&&!n.disabled&&n.getAttribute('aria-disabled')!=='true')`;
    const click = async name => {
      const point = await check(`(async()=>{const n=${button(name)};if(!n||!Object.keys(n).some(k=>k.startsWith('__reactProps'))||n.closest('[role=dialog]')?.getAnimations().some(a=>a.playState==='running'))return null;n.scrollIntoView({block:'center'});await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));const b=n.getBoundingClientRect(),x=b.x+b.width/2,y=b.y+b.height/2;return !n.disabled&&n.contains(document.elementFromPoint(x,y))?{x,y}:null;})()`, name);
      await page("Input.dispatchMouseEvent", { type: "mousePressed", ...point, button: "left", clickCount: 1 }); await page("Input.dispatchMouseEvent", { type: "mouseReleased", ...point, button: "left", clickCount: 1 });
    };
    const key = async (key, code, windowsVirtualKeyCode) => { await page("Input.dispatchKeyEvent", { type: "keyDown", key, code, windowsVirtualKeyCode, ...(key === "Enter" ? { text: "\r" } : {}) }); await page("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode }); };
    const ready = () => check("!document.querySelector('[role=dialog]')&&!document.querySelector('[aria-label=\"Team change\"]')&&!document.body.innerText.includes('Refreshing team')&&!document.body.innerText.includes('Refreshing invitations')", "team confirmed and refreshed");
    const hold = kind => evaluate(`window.teamHold=${JSON.stringify(kind)}`);
    const retry = async kind => {
      await check(`${button("Retry change")}!=null`, "bounded Team failure"); await hold(null); await click("Retry change"); await ready();
      const bodies = await evaluate(`window.teamRequests.filter(r=>r.kind===${JSON.stringify(kind)}).map(r=>r.body)`);
      assert.equal(bodies.at(-1), bodies.at(-2), `${kind} retains its exact retry payload`);
    };
    const selectRole = async role => {
      await check("document.querySelector('select[aria-label=\"Role for Second fixture operator\"]')?.disabled===false", "role control ready");
      await evaluate(`(()=>{const n=document.querySelector('select[aria-label="Role for Second fixture operator"]');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(n,${JSON.stringify(role)});n.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    };
    const tab = async label => { await evaluate(`(()=>{const n=[...document.querySelectorAll('[role=tab]')].find(n=>n.textContent.includes(${JSON.stringify(label)}));n.focus();})()`); await key("Enter", "Enter", 13); await check(`document.querySelector('[role=tab][aria-selected=true]')?.textContent.includes(${JSON.stringify(label)})`, `${label} selected`); };
    const target = email => evaluate(`window.invitationTarget=${JSON.stringify(email)}`);
    const fill = email => evaluate(`(()=>{const n=[...document.querySelectorAll('form input[type=email]')].find(n=>n.getBoundingClientRect().height>0);Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(n,${JSON.stringify(email)});n.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    // An accepted email shows no delivery warning; problems name what to do.
    const accepted = email => check(`[...document.querySelectorAll('article')].some(n=>n.getAttribute('aria-label')==='Invitation for '+${JSON.stringify(email)}&&!/needs attention|could not be sent/.test(n.textContent))`, `${email}: accepted`);
    const rowText = (email, text) => check(`[...document.querySelectorAll('article')].some(n=>n.getAttribute('aria-label')==='Invitation for '+${JSON.stringify(email)}&&n.textContent.includes(${JSON.stringify(text)}))`, `${email}: ${text}`);
    await page("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    // Invitations live in Settings › Team & Roles (the Team page links there).
    const menu = async (email, item) => { await target(email); await click(`Actions for invitation to ${email}`); await check("!!document.querySelector('[role=menu]')", "invitation menu open"); await click(item); };
    const closeDrawer = async () => { await click("Close invitation form"); await check("!document.querySelector('[role=dialog]')", "invitation drawer closed"); };
    await page("Page.navigate", { url: `${origin}/${orgId}/settings?section=team` });
    await check("!!document.body?.innerText.includes('Team & Roles')", "Settings team section");
    await click("Invitations"); await check("[...document.querySelectorAll('[role=tab][aria-selected=true]')].some(n=>n.textContent.trim()==='Invitations')", "Invitations selected"); await ready();
    await click("Invite people"); await fill("first@display-smoke.invalid");
    await closeDrawer(); await click("Invite people");
    assert.equal(await evaluate("document.querySelector('input[type=email]').value"), "first@display-smoke.invalid");
    await hold("inviteMember"); await click("Create invitation");
    await check("window.teamReplies.some(r=>r.kind==='inviteMember'&&r.status===200)", "creation committed with reply withheld");
    // Retry is offered inside the open drawer, not hidden behind it.
    await check(`!!document.querySelector('[role=dialog]')&&${button("Retry change")}?.closest('[role=dialog]')!=null`, "Retry inside drawer");
    await hold(null); await click("Retry change");
    await check("!document.querySelector('[aria-label=\"Team change\"]')", "retried inside drawer");
    { const bodies = await evaluate("window.teamRequests.filter(r=>r.kind==='inviteMember').map(r=>r.body)"); assert.equal(bodies.at(-1), bodies.at(-2), "inviteMember retains its exact retry payload"); }
    await closeDrawer(); await ready();
    await evaluate("window.teamReplies.forEach(r=>r.release())"); await ready();
    assert.equal((await capturedEmails()).length, 1);
    await accepted("first@display-smoke.invalid");
    // A provider that accepted mail but lost its reply is retried with the same
    // body/key; the isolated provider records one accepted email, two requests.
    await configureEmail("lose-reply"); await click("Invite people"); await fill("second@display-smoke.invalid"); await click("Create invitation");
    await check("window.teamRequests.filter(r=>r.kind==='inviteMember').length>=3", "second invitation sent"); await closeDrawer(); await ready();
    await rowText("second@display-smoke.invalid", "needs attention");
    await configureEmail("success"); await menu("second@display-smoke.invalid", "Retry email"); await target(null); await ready();
    await accepted("second@display-smoke.invalid");
    let emails = await capturedEmails(); assert.equal(emails.length, 3); assert.equal(emails[2].replayed, true); assert.equal(emails[1].idempotencyKey, emails[2].idempotencyKey);
    await menu("second@display-smoke.invalid", "Send again"); await target(null); await check("!!document.querySelector('[role=dialog],[role=alertdialog]')", "resend confirmation");
    await key("Escape", "Escape", 27); await ready(); assert.equal((await capturedEmails()).length, 3);
    await hold("getOrgInvitations"); await menu("second@display-smoke.invalid", "Send again"); await target(null); await click("Send again");
    await check(`${button("Retry refresh")}!=null`, "acknowledged resend with lost list refresh");
    await hold(null); await click("Retry refresh"); await ready();
    emails = await capturedEmails(); assert.equal(emails.length, 4); assert.notEqual(emails[3].idempotencyKey, emails[2].idempotencyKey);
    await evaluate("window.teamReplies.forEach(r=>r.release())");
    await target("first@display-smoke.invalid");
    await evaluate("Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:()=>Promise.reject(new Error('Fixture clipboard denied'))}})");
    await click("Copy invitation link for first@display-smoke.invalid"); await rowText("first@display-smoke.invalid", "Could not copy");
    await evaluate("navigator.clipboard.writeText=async value=>{window.copiedInvitation=value}"); await click("Copy invitation link for first@display-smoke.invalid");
    await rowText("first@display-smoke.invalid", "Copied"); assert.ok((await evaluate("window.copiedInvitation")).startsWith(`${origin}/invite/`));
    await target(null);
    for (const [width,height] of [[320,780],[768,1024],[1440,1000]]) {
      await page("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
      await check(width < 1024 ? "!!document.querySelector('button[aria-label=\"Open menu\"]')" : "!document.querySelector('button[aria-label=\"Open menu\"]')", `navigation layout ${width}`);
      await ready();
      await check("(()=>{const nodes=[...document.querySelectorAll('article button')].filter(n=>n.getBoundingClientRect().height>0);return nodes.length>=4&&nodes.every(n=>{const b=n.getBoundingClientRect();return !n.disabled&&b.height>=(innerWidth<1024?44:24)&&b.width>=(innerWidth<1024?44:24)&&b.left>=0&&b.right<=innerWidth;})&&document.documentElement.scrollWidth<=innerWidth+1;})()", `invitation controls ${width}`);
      await click("Invite people"); await fill("layout@display-smoke.invalid");
      await check("(()=>{const nodes=[...document.querySelectorAll('[role=dialog] form input,[role=dialog] form select,[role=dialog] form button')].filter(n=>n.getBoundingClientRect().height>0);return nodes.length>=3&&nodes.every(n=>{const b=n.getBoundingClientRect();return !n.disabled&&b.height>=(innerWidth<1024?44:24)&&b.left>=0&&b.right<=innerWidth;});})()", `invitation form ${width}`);
      if(width===320)await writeFile("/tmp/showpilot-team-invitations-320.png", Buffer.from((await page("Page.captureScreenshot",{format:"png"})).data,"base64"));
      await closeDrawer();
    }
    await click("Invite people"); await fill("");
    await check("[...document.querySelectorAll('button')].some(n=>n.textContent.trim()==='Create invitation'&&n.disabled)", "layout draft cleared");
    await closeDrawer();
    assert.deepEqual(await evaluate("window.teamErrors"), []);
    // A definite provider rejection is reported on the row and retried from its menu.
    await configureEmail("fail");
    await click("Invite people"); await fill("settings@display-smoke.invalid"); await closeDrawer();
    await click("Organization"); await check("!!document.body?.innerText.includes('Leave Settings?')", "Settings draft blocks accidental navigation"); await click("Stay");
    await click("Invite people"); await click("Create invitation");
    await check("[...document.querySelectorAll('article')].some(n=>n.getAttribute('aria-label')==='Invitation for settings@display-smoke.invalid')", "settings invitation listed"); await closeDrawer(); await ready();
    await rowText("settings@display-smoke.invalid", "could not be sent");
    await configureEmail("success"); await menu("settings@display-smoke.invalid", "Retry email"); await target(null); await ready(); await accepted("settings@display-smoke.invalid");
    assert.deepEqual(await evaluate("window.teamErrors"), []);
  });
  const emails = await capturedEmails();
  assert.equal(emails.length, 6); assert.equal(emails.filter(email=>email.delivered&&!email.replayed).length, 4);
  await stopServer();
  const invitations = await queryFixture("SELECT id,email,status FROM invitation WHERE organizationId='display-smoke'"); assert.equal(invitations.length, 3); assert.ok(invitations.every(row=>row.status==='pending'));
  const deliveries = await queryFixture("SELECT state FROM team_invitation_delivery WHERE orgId='display-smoke'"); assert.equal(deliveries.length, 4); assert.ok(deliveries.every(row=>row.state==='accepted'));
  const receipts = await queryFixture("SELECT requestId FROM team_invitation_request WHERE orgId='display-smoke'"); assert.equal(receipts.length, 4);
  console.log(JSON.stringify({ invitations: invitations.length, deliveries: deliveries.length, receipts: receipts.length, providerRequests: emails.length, acceptedEmails: 4, checks: "Settings Team & Roles: lost creation/provider replies, exact retry, explicit resend, refresh-only retry, clipboard recovery, draft navigation block, 320/768/1440px" }));
}, { captureEmail: true, paidPlan: true });
