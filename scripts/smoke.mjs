// Headless smoke test: serves dist/ via `vite preview`, loads it in Edge (Chromium,
// same engine family as WebView2), fails on any console error / page error, and asserts
// the app shell + 3D viewport canvas actually mount.
// Usage: npm run smoke  (runs a production build first so dist/ is current)
import { spawn } from "node:child_process";
import { chromium } from "playwright-core";
import path from "node:path";

const PREVIEW_PORT = 4173;
// Spawn the local Vite binary directly (no shell lookup — works on Windows CI/dev boxes).
const preview = spawn(process.execPath, [
  path.join("node_modules", "vite", "bin", "vite.js"),
  "preview", "--port", String(PREVIEW_PORT), "--strictPort"
], { stdio: ["ignore", "pipe", "pipe"] });
await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error("preview server did not start in time")), 30000);
  preview.stdout.on("data", (d) => { if (String(d).includes(String(PREVIEW_PORT))) { clearTimeout(timer); resolve(null); } });
  preview.on("exit", (c) => reject(new Error(`preview exited with ${c}`)));
});

const browser = await chromium.launch({
  executablePath: "C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe",
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
});
const errors = [];
try {
  const page = await browser.newPage();
  page.on("console", (m) => { if (m.type() === "error") errors.push(`console.error: ${m.text()} @ ${m.location().url || "?"}`); });
  page.on("response", (r) => { if (r.status() >= 400) errors.push(`http ${r.status()}: ${r.url()}`); });
  page.on("pageerror", (e) => errors.push(`pageerror: ${String(e)}`));
  await page.goto(`http://localhost:${PREVIEW_PORT}/`, { waitUntil: "networkidle" });
  // App shell boots?
  await page.waitForFunction(() => document.title.includes("EmBeeMap") || document.body.innerText.includes("EmBeeMap"), null, { timeout: 15000 });
  // Lazy 3D viewport chunk loads and mounts a canvas?
  await page.waitForSelector("canvas", { timeout: 30000 });
  // Let the sample scene render + texture thumbnails attempt loading.
  await page.waitForTimeout(5000);
  await page.screenshot({ path: "scripts/smoke.png" });
  // Event graph + tabs render?
  const tabs = await page.getByRole("button", { name: "pack" }).count();
  if (tabs === 0) errors.push("pack tab button not found");
  if (await page.getByRole("button", { name: "scen. config" }).count() === 0) errors.push("scen. config tab button not found");
  // C1 reference images: the dock tab mounts (viewer stays hidden with no images).
  if (await page.getByRole("button", { name: "reference", exact: true }).count() === 0) errors.push("reference tab button not found");
  if (await page.getByTestId("reference-viewer").count() !== 0) errors.push("reference viewer should be hidden with no images");
  // C2: no overlay without pinning (canvas stays clickable by default).
  if (await page.getByTestId("reference-overlay").count() !== 0) errors.push("reference overlay should be hidden by default");
  // C4: no side pane or heatmap unless side-by-side layout is picked.
  if (await page.getByTestId("reference-side").count() !== 0) errors.push("reference side pane should be hidden by default");
  if (await page.getByTestId("reference-heatmap").count() !== 0) errors.push("reference heatmap should be hidden by default");
  for (const name of ["Save project", "Save as…", "Folder…", "Get q3map2…"]) {
    if (await page.getByRole("button", { name, exact: true }).count() === 0) errors.push(`header button missing: ${name}`);
  }
  // F3: BSP import action mounts (never clicked headless — native dialog).
  if (await page.getByRole("button", { name: "Import .bsp", exact: true }).count() === 0) errors.push("Import .bsp button missing");
  // A1/A2 music player: header now-playing strip mounts.
  if (await page.getByTestId("music-bar").count() === 0) errors.push("music bar missing");
  // A3: seek slider + repeat mode ride in the same strip (single header row).
  if (await page.getByLabel("music position").count() === 0) errors.push("music seek missing");
  if (await page.getByLabel("music repeat mode").count() === 0) errors.push("music repeat missing");
  // Phase 1 (first-impression): Floor slab pre-armed, coach banner visible on boot.
  try {
    if (await page.getByText("to drop slabs", { exact: false }).count() === 0) errors.push("coach banner (pre-armed brick) not visible on boot");
  } catch (e) {
    errors.push(`coach banner check failed: ${String(e).split("\n")[0]}`);
  }
  // Phase 5 (click-eating audit): a 6x4 grid over the canvas must reach the
  // canvas or a real control — never a passive overlay. Fails loudly on regressions.
  try {
    const bad = await page.evaluate(() => {
      const root = document.querySelector('[data-testid="viewport"]');
      const canvas = root ? root.querySelector("canvas") : null;
      if (!canvas) return ["no viewport canvas"];
      const r = canvas.getBoundingClientRect();
      const out = [];
      for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) {
        const x = r.left + (r.width * (i + 0.5)) / 6;
        const y = r.top + (r.height * (j + 0.5)) / 4;
        const el = document.elementFromPoint(x, y);
        if (!el) { out.push(Math.round(x) + "," + Math.round(y) + "->null"); continue; }
        if (el === canvas || (el.closest && el.closest('button,input,label,select,a,[role="button"]'))) continue;
        out.push(Math.round(x) + "," + Math.round(y) + "->" + el.tagName);
      }
      return out;
    });
    if (bad.length) errors.push("click-eaters over canvas: " + bad.join("; "));
  } catch (e) {
    errors.push(`click-eater audit failed: ${String(e).split("\n")[0]}`);
  }
  // Phase-2 palette: arm the first toolbox entry, drop it on the canvas.
  try {
    await page.getByRole("button", { name: "place", exact: true }).click();
    await page.waitForTimeout(500);
    // Ice surface: section mounts with the Breakable toggle (no drop — presence only).
    if (await page.getByText("Ice · slippery surface", { exact: false }).count() === 0) errors.push("Ice section missing in Place tab");
    if (await page.getByText("Breakable?", { exact: false }).count() === 0) errors.push("Ice Breakable toggle missing in Place tab");
    await page.locator("button[title='place func_timer']").first().click();
    await page.waitForTimeout(300);
    await page.mouse.click(500, 250);
    await page.waitForTimeout(1000);
    if (await page.getByText("nothing selected", { exact: true }).count() !== 0) errors.push("palette drop did not place/select an entity");
    await page.screenshot({ path: "scripts/smoke-place.png" });
    // Undo/redo: drop is journaled — Ctrl+Z removes it, redo restores it.
    // (Redo restores the entity but not the selection — assert the graph node.)
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(500);
    if (await page.getByText("nothing selected", { exact: true }).count() === 0) errors.push("undo did not remove the placed entity");
    // Drawer now defaults to checklist — open graph before asserting nodes.
    await page.getByRole("button", { name: "graph", exact: true }).click();
    await page.waitForTimeout(500);
    if (await page.locator(".react-flow__node", { hasText: "func_timer" }).count() !== 0) errors.push("undo left the graph node behind");
    await page.keyboard.down("Control");
    await page.keyboard.down("Shift");
    await page.keyboard.press("z");
    await page.keyboard.up("Shift");
    await page.keyboard.up("Control");
    await page.waitForTimeout(500);
    if (await page.locator(".react-flow__node", { hasText: "func_timer" }).count() === 0) errors.push("redo did not restore the placed entity");
    await page.keyboard.press("Escape"); // disarm (selection kept)
    await page.waitForTimeout(300);
  } catch (e) {
    errors.push(`palette drop failed: ${String(e).split("\n")[0]}`);
  }
  // Phase-3 kits: arm the first kit (hack terminal), drop it, expect a grouped multi-select.
  try {
    await page.locator("button[title^='place kit:']").first().click();
    await page.waitForTimeout(300);
    await page.mouse.click(700, 300);
    await page.waitForTimeout(1000);
    if (await page.getByText("3 selected", { exact: true }).count() === 0) errors.push("kit drop did not select its 3 entities as one group");
    await page.screenshot({ path: "scripts/smoke-kit.png" });
    await page.keyboard.press("Escape"); // disarm (group selection kept)
    await page.waitForTimeout(300);
  } catch (e) {
    errors.push(`kit drop failed: ${String(e).split("\n")[0]}`);
  }
  // Copy tool (select/place separation): C picks up the kit group, click stamps 3 clones.
  try {
    await page.keyboard.press("c");
    await page.waitForTimeout(300);
    await page.mouse.click(600, 300);
    await page.waitForTimeout(1000);
    if (await page.getByText("3 selected", { exact: true }).count() === 0) errors.push("copy stamp did not select the 3 clones");
    await page.screenshot({ path: "scripts/smoke-copy.png" });
    await page.keyboard.press("Escape"); // put the copy down (back to select)
    await page.waitForTimeout(300);
    await page.keyboard.press("Control+z"); // undo removes the 3 clones
    await page.waitForTimeout(500);
    if (await page.getByText("nothing selected", { exact: true }).count() === 0) errors.push("undo did not remove the stamped clones");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
  } catch (e) {
    errors.push(`copy stamp failed: ${String(e).split("\n")[0]}`);
  }
  // Camera mobility: hold arrows (pan path runs under rAF; any throw = pageerror).
  // Focus-independent — the window listener + typing guard decide, like all hotkeys.
  // The pan persists across edits now (no refit-on-edit), so re-fit before the
  // fixed-pixel legs below — same as a mapper hitting Reset view.
  try {
    await page.keyboard.down("ArrowRight");
    await page.waitForTimeout(400);
    await page.keyboard.up("ArrowRight");
    await page.keyboard.down("ArrowUp");
    await page.waitForTimeout(400);
    await page.keyboard.up("ArrowUp");
    await page.waitForTimeout(300);
    await page.getByRole("button", { name: "Reset view", exact: true }).click();
    await page.waitForTimeout(500);
  } catch (e) {
    errors.push(`arrow pan failed: ${String(e).split("\n")[0]}`);
  }
  // LEGO bricks: arm a floor slab, drop it, expect a selected world brush.
  try {
    await page.locator("button[title^='place brick:']").first().click();
    await page.waitForTimeout(300);
    await page.mouse.click(650, 250);
    await page.waitForTimeout(1000);
    // Status bar names the fresh selection ("Floor slab · solid #N") — the Inspector
    // tab isn't open, so assert there instead of on Inspector copy.
    if (await page.getByText(/solid #\d+/).count() === 0) errors.push("brick drop did not select a world brush");
    await page.screenshot({ path: "scripts/smoke-brick.png" });
    await page.keyboard.press("Escape"); // disarm (brush selection kept)
    await page.waitForTimeout(300);
    await page.keyboard.press("Control+z"); // undo removes the brick
    await page.waitForTimeout(500);
    if (await page.getByText(/solid #\d+/).count() !== 0) errors.push("undo did not remove the brick");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    // Composite brick: doorway drops 3 brushes as one multi-select.
    await page.locator("button[title^='place brick:doorway']").first().click();
    await page.waitForTimeout(300);
    await page.mouse.click(600, 250);
    await page.waitForTimeout(1000);
    if (await page.getByText("3 solid brushes", { exact: true }).count() === 0) errors.push("doorway drop did not select its 3 brushes");
    await page.screenshot({ path: "scripts/smoke-doorway.png" });
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(500);
    if (await page.getByText("3 solid brushes", { exact: true }).count() !== 0) errors.push("undo did not remove the doorway");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    // Yaw: hold R, wheel to 30°, drop names the angle in the status bar.
    await page.locator("button[title^='place brick:wall']").first().click();
    await page.waitForTimeout(300);
    await page.mouse.move(600, 250);
    await page.keyboard.down("r");
    await page.mouse.wheel(0, 120);
    await page.waitForTimeout(300);
    await page.keyboard.up("r");
    if (await page.getByText(/Wall · 30°/, { exact: false }).count() === 0) errors.push("R+wheel did not yaw the ghost to 30°");
    await page.mouse.click(600, 250);
    await page.waitForTimeout(800);
    if (await page.getByText(/Wall · 30° · solid #\d+/, { exact: false }).count() === 0) errors.push("yawed wall drop missing from status");
    await page.screenshot({ path: "scripts/smoke-yaw.png" });
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(500);
  } catch (e) {
    errors.push(`brick drop failed: ${String(e).split("\n")[0]}`);
  }
  // Overlap rule (default off): dropping the identical slab twice blocks the second.
  try {
    await page.locator("button[title^='place brick:floor']").first().click();
    await page.waitForTimeout(300);
    await page.mouse.click(500, 260);
    await page.waitForTimeout(800);
    await page.mouse.click(500, 260); // same spot: would interpenetrate
    await page.waitForTimeout(600);
    if (await page.getByText(/overlaps existing geometry/, { exact: false }).count() === 0) errors.push("overlap block toast missing");
    // Opt in via the Allow overlaps toggle — the same drop now lands.
    await page.getByText("Allow overlaps", { exact: false }).first().click();
    await page.waitForTimeout(300);
    await page.mouse.click(500, 260);
    await page.waitForTimeout(800);
    if (await page.getByText(/solid #\d+/, { exact: false }).count() === 0) errors.push("overlap-allowed drop did not land");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(400);
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(500);
    if (await page.getByText("nothing selected", { exact: true }).count() === 0) errors.push("overlap cleanup undo failed");
    await page.getByText("Allow overlaps", { exact: false }).first().click(); // back to default-off
    await page.waitForTimeout(300);
  } catch (e) {
    errors.push(`overlap toggle failed: ${String(e).split("\n")[0]}`);
  }
  // Drag paint (default on): hold LMB and sweep to stamp repeats; point mode off = clicks only.
  // NB: an armed brick's title flips to "placing … — click to disarm", so arm
  // idempotently (click only when the unarmed title is present).
  const armFloor = async () => {
    const unarmed = page.locator("button[title^='place brick:floor']");
    if (await unarmed.count() > 0) {
      await unarmed.first().scrollIntoViewIfNeeded();
      await unarmed.first().click({ timeout: 10000 });
      await page.waitForTimeout(300);
    }
  };
  try {
    await armFloor();
    const dragBox = page.getByRole("checkbox", { name: /Drag paint/ });
    if (await dragBox.count() === 0) errors.push("drag paint toggle missing");
    else if (!(await dragBox.isChecked())) errors.push("drag paint should default on");
    await page.mouse.move(450, 260);
    await page.mouse.down();
    for (let x = 500; x <= 700; x += 50) {
      await page.mouse.move(x, 260, { steps: 4 });
      await page.waitForTimeout(150);
    }
    await page.mouse.up();
    await page.waitForTimeout(800);
    if (await page.getByText(/solid #\d+/).count() === 0) errors.push("drag paint did not drop any slab");
    await page.screenshot({ path: "scripts/smoke-drag.png" });
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press("Control+z");
      await page.waitForTimeout(250);
    }
    // Point mode: unticked, the same sweep drops nothing (click-only).
    await armFloor();
    await dragBox.uncheck();
    await page.waitForTimeout(300);
    await page.mouse.move(450, 260);
    await page.mouse.down();
    for (let x = 500; x <= 700; x += 50) {
      await page.mouse.move(x, 260, { steps: 4 });
      await page.waitForTimeout(120);
    }
    await page.mouse.up();
    await page.waitForTimeout(600);
    if (await page.getByText(/solid #\d+/).count() !== 0) errors.push("point mode sweep should not have painted");
    await dragBox.check(); // back to default-on
    await page.waitForTimeout(300);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
  } catch (e) {
    errors.push(`drag paint failed: ${String(e).split("\n")[0]}`);
  }
  // Select + Delete: drop onto the room shell, disarm, clear, click-select the
  // slab at the same pixel (the camera no longer refits on edits, so the
  // click retraces the drop ray), Delete removes it. Then the same flow after
  // a stroke released off-canvas.
  try {
    // Phase 1 — pure click-select.
    await armFloor();
    await page.mouse.click(500, 200);
    await page.waitForTimeout(800);
    if (await page.getByText(/solid #\d+/).count() === 0) errors.push("select/delete setup: brick drop did not select");
    await page.screenshot({ path: "scripts/smoke-select-drop.png" });
    await page.keyboard.press("Escape"); // disarm → Select (keeps selection)
    await page.waitForTimeout(300);
    // Delete the auto-selected slab, then undo: the slab comes back but the
    // selection stays empty (selection lives outside the journal) — the exact
    // setup a mapper is in when they click a placed object.
    await page.keyboard.press("Delete");
    await page.waitForTimeout(600);
    if (await page.getByText("nothing selected", { exact: true }).count() === 0) errors.push("Delete did not remove the auto-selected brick");
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(500);
    if (await page.getByText("nothing selected", { exact: true }).count() === 0) errors.push("select/delete setup: undo unexpectedly re-selected");
    // The click itself must select the restored slab.
    await page.mouse.click(500, 200);
    await page.waitForTimeout(800);
    if (await page.getByText(/solid #\d+/).count() === 0) errors.push("select tool did not select the placed brick");
    await page.screenshot({ path: "scripts/smoke-select.png" });
    await page.keyboard.press("Delete");
    await page.waitForTimeout(600);
    if (await page.getByText("nothing selected", { exact: true }).count() === 0) errors.push("Delete did not remove the click-selected brick");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    // Phase 2 — stroke released over the dock, then click-select must still work.
    await armFloor();
    await page.mouse.move(450, 300);
    await page.mouse.down();
    for (let x = 500; x <= 650; x += 50) {
      await page.mouse.move(x, 300, { steps: 4 });
      await page.waitForTimeout(120);
    }
    await page.mouse.move(1100, 300, { steps: 4 }); // release over the dock
    await page.mouse.up();
    await page.waitForTimeout(500);
    await page.keyboard.press("Escape"); // disarm → Select
    await page.waitForTimeout(300);
    for (let i = 0; i < 15; i++) {
      await page.keyboard.press("Control+z");
      await page.waitForTimeout(150);
    }
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    await armFloor();
    await page.mouse.click(550, 230);
    await page.waitForTimeout(800);
    if (await page.getByText(/solid #\d+/).count() === 0) errors.push("select/delete setup2: brick drop did not select");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    await page.mouse.click(80, 70);
    await page.waitForTimeout(300);
    await page.mouse.click(550, 230);
    await page.waitForTimeout(800);
    if (await page.getByText(/solid #\d+/).count() === 0) errors.push("select tool did not select after off-canvas stroke");
    await page.keyboard.press("Delete");
    await page.waitForTimeout(600);
    if (await page.getByText("nothing selected", { exact: true }).count() === 0) errors.push("Delete did not remove after off-canvas stroke");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
  } catch (e) {
    errors.push(`select/delete failed: ${String(e).split("\n")[0]}`);
  }
  // Crash hardening: 10 rapid drops = 10 full rebuilds back-to-back. Any
  // leaked GL object, bad dispose, or context-recreation throw fails loudly.
  // Runs with Allow overlaps: at this zoom the spots tile closer than one
  // slab, so the no-overlap rule would (correctly) block most of them.
  try {
    await page.getByRole("button", { name: "place", exact: true }).click();
    await page.waitForTimeout(300);
    await armFloor();
    await page.waitForTimeout(300);
    const stressOverlap = page.getByRole("checkbox", { name: /Allow overlaps/ });
    const overlapWasOn = await stressOverlap.isChecked();
    if (!overlapWasOn) await stressOverlap.check();
    await page.waitForTimeout(300);
    const spots = [[450, 200], [550, 200], [650, 200], [750, 200], [450, 300], [550, 300], [650, 300], [750, 300], [500, 250], [700, 250]];
    for (const [x, y] of spots) {
      await page.mouse.click(x, y);
      await page.waitForTimeout(350);
    }
    if (await page.getByText(/solid #\d+/).count() === 0) errors.push("stress drops did not select world brushes");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    for (let i = 0; i < 10; i++) {
      await page.keyboard.press("Control+z");
      await page.waitForTimeout(250);
    }
    if (await page.getByText("nothing selected", { exact: true }).count() === 0) errors.push("stress undo did not clear the selection");
    if (!overlapWasOn) await stressOverlap.uncheck();
    await page.waitForTimeout(300);
  } catch (e) {
    errors.push(`stress drops failed: ${String(e).split("\n")[0]}`);
  }
  // Phase-5 context menu: right-click opens the mouse-first menu.
  try {
    await page.mouse.click(500, 200, { button: "right" });
    await page.waitForTimeout(500);
    if (await page.getByTestId("ctx-menu").count() === 0) errors.push("right-click did not open the context menu");
    await page.screenshot({ path: "scripts/smoke-menu.png" });
    await page.keyboard.press("Escape"); // close menu
    await page.waitForTimeout(300);
  } catch (e) {
    errors.push(`context menu failed: ${String(e).split("\n")[0]}`);
  }
  // Phase-6 hotkeys: the registry dispatches tool switches (2 = box, 1 = select).
  try {
    await page.keyboard.press("2");
    await page.waitForTimeout(300);
    if (await page.getByText("to build a", { exact: false }).count() === 0) errors.push("hotkey 2 did not switch to box tool");
    await page.keyboard.press("1");
    await page.waitForTimeout(300);
    if (await page.getByText("select only", { exact: false }).count() === 0) errors.push("hotkey 1 did not switch to select tool");
    // Item 1 (friction batch): V switches to the Move tool, 1 back to Select.
    await page.keyboard.press("v");
    await page.waitForTimeout(300);
    if (await page.getByText("drag the gizmo", { exact: false }).count() === 0) errors.push("hotkey V did not switch to move tool");
    await page.keyboard.press("1");
    await page.waitForTimeout(300);
  } catch (e) {
    errors.push(`hotkey switch failed: ${String(e).split("\n")[0]}`);
  }
  // Hotkey menu: dialog lists actions + the rotate modifier, all rebindable.
  try {
    await page.getByRole("button", { name: "Hotkey Shortcuts", exact: true }).click();
    await page.waitForTimeout(500);
    if (await page.getByText("Keyboard shortcuts", { exact: true }).count() === 0) errors.push("hotkey menu did not open");
    if (await page.getByText("Copy (stamp) tool", { exact: false }).count() === 0) errors.push("hotkey menu missing the copy action");
    if (await page.getByText("Rotate drop", { exact: false }).count() === 0) errors.push("hotkey menu missing the rotate modifier");
    if (await page.getByText("Toggle Allow overlaps", { exact: false }).count() === 0) errors.push("hotkey menu missing the overlap toggle");
    await page.screenshot({ path: "scripts/smoke-hotkeys.png" });
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await page.waitForTimeout(300);
    // O toggles the overlap rule end to end (checkbox reflects it).
    await page.getByRole("button", { name: "place", exact: true }).click();
    await page.waitForTimeout(300);
    const overlapBox = page.getByRole("checkbox", { name: /Allow overlaps/ });
    if (await overlapBox.isChecked()) errors.push("overlap toggle should start off");
    await page.keyboard.press("o");
    await page.waitForTimeout(300);
    if (!(await overlapBox.isChecked())) errors.push("hotkey O did not enable Allow overlaps");
    await page.keyboard.press("o");
    await page.waitForTimeout(300);
    if (await overlapBox.isChecked()) errors.push("hotkey O did not disable Allow overlaps");
  } catch (e) {
    errors.push(`hotkey menu failed: ${String(e).split("\n")[0]}`);
  }
  // Map Setup: World sky generation + Teams stock roster seeding.
  try {
    await page.getByRole("button", { name: "Map setup", exact: true }).click();
    await page.waitForTimeout(400);
    if (await page.getByText("Generate a sky from a description", { exact: true }).count() === 0) errors.push("Map Setup did not open on World tab");
    await page.getByPlaceholder(/dark stormy night with stars/).fill("night desert with stars");
    await page.getByRole("button", { name: /Generate .* use sky/ }).click();
    await page.waitForTimeout(400);
    if (await page.getByText(/skies\/gen_/).count() === 0) errors.push("sky generation did not add a selectable sky");
    await page.screenshot({ path: "scripts/smoke-world.png" });
    await page.getByRole("button", { name: "teams", exact: true }).click();
    await page.waitForTimeout(300);
    await page.getByRole("button", { name: /Seed stock MB2 roster \(Side 1\)/ }).click();
    await page.waitForTimeout(300);
    const seeded = await page.evaluate(() => [...document.querySelectorAll("input")].some((i) => i.value === "Siege_RebelInfantry"));
    if (!seeded) errors.push("stock roster seed did not populate Side 1 classes");
    await page.screenshot({ path: "scripts/smoke-setup.png" });
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await page.waitForTimeout(300);
  } catch (e) {
    errors.push(`map setup failed: ${String(e).split("\n")[0]}`);
  }
  // Corner handles (room resize): click the grey room shell, move tool, screenshot.
  try {
    const spots = [[400, 200], [600, 200], [500, 250]];
    let brushHit = false;
    for (const [x, y] of spots) {
      await page.mouse.click(x, y);
      await page.waitForTimeout(400);
      if (await page.getByText(/solid #\d+/, { exact: false }).count() > 0) { brushHit = true; break; }
      await page.keyboard.press("Escape");
      await page.waitForTimeout(200);
    }
    if (!brushHit) errors.push("no canvas click selected a world brush");
    await page.keyboard.press("v");
    await page.waitForTimeout(800);
    await page.screenshot({ path: "scripts/smoke-resize.png" });
    await page.keyboard.press("1");
    await page.waitForTimeout(300);
  } catch (e) {
    errors.push(`corner-handle check failed: ${String(e).split("\n")[0]}`);
  }
  // Phase A (RTS view plan): toggle to interior framing, screenshot for review.
  try {
    await page.getByRole("button", { name: /view:/ }).click();
    await page.waitForTimeout(1500);
    await page.screenshot({ path: "scripts/smoke-interior.png" });
    await page.getByRole("button", { name: /view:/ }).click();
    await page.waitForTimeout(1000);
  } catch (e) {
    errors.push(`view toggle failed: ${String(e).split("\n")[0]}`);
  }
  // Phase B: environment off (classic void) screenshot, then back on.
  try {
    await page.locator("button[title^='Environment']").click();
    await page.waitForTimeout(1000);
    await page.screenshot({ path: "scripts/smoke-noenv.png" });
    await page.locator("button[title^='Environment']").click();
    await page.waitForTimeout(1000);
  } catch (e) {
    errors.push(`env toggle failed: ${String(e).split("\n")[0]}`);
  }
  // D2 waypoint tool: drop two nodes (auto-link ≤400u), undo both.
  try {
    await page.locator("button[title^='Waypoint']").click();
    await page.waitForTimeout(300);
    await page.mouse.click(500, 250);
    await page.waitForTimeout(600);
    if (await page.getByText("1 node", { exact: false }).count() === 0) errors.push("waypoint drop did not create a node");
    await page.mouse.click(650, 250);
    await page.waitForTimeout(600);
    if (await page.getByText("2 nodes", { exact: false }).count() === 0) errors.push("second waypoint drop missing");
    await page.screenshot({ path: "scripts/smoke-waypoints.png" });
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(400);
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(400);
    if (await page.getByText("0 nodes", { exact: false }).count() === 0) errors.push("waypoint undo did not clear the nodes");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    await page.keyboard.press("1"); // back to select tool for the legs below
    await page.waitForTimeout(300);
  } catch (e) {
    errors.push(`waypoint tool failed: ${String(e).split("\n")[0]}`);
  }
  // B2: the Layers tab lists the detected rooms (sample map = one Room).
  try {
    const sketchBox = page.getByRole("checkbox", { name: /sketch/ }).first();
    await sketchBox.check();
    await page.waitForTimeout(1000);
    await page.getByRole("button", { name: "layers", exact: true }).click();
    await page.waitForTimeout(500);
    if (await page.getByText("Room 1", { exact: false }).count() === 0) errors.push("rooms list missing Room 1 in sketch view");
    // B4: SVG diagram downloads with a sensible filename.
    try {
      const [dl] = await Promise.all([
        page.waitForEvent("download", { timeout: 15000 }),
        page.getByRole("button", { name: "SVG", exact: true }).click(),
      ]);
      const fname = dl.suggestedFilename();
      if (!fname.endsWith("-diagram.svg")) errors.push(`diagram download misnamed: ${fname}`);
      await dl.path();
    } catch (e) {
      errors.push(`diagram export failed: ${String(e).split("\n")[0]}`);
    }
    await page.screenshot({ path: "scripts/smoke-sketch.png" });
    await sketchBox.uncheck();
    await page.waitForTimeout(1000);
    if (await sketchBox.isChecked()) errors.push("sketch toggle did not switch back off");
    // F2: BSP reference section mounts in Layers (no file picked headless — native dialogs).
    if (await page.getByText("BSP reference", { exact: false }).count() === 0) errors.push("BSP reference section missing in Layers");
    await page.getByRole("button", { name: "place", exact: true }).click();
    await page.waitForTimeout(300);
  } catch (e) {
    errors.push(`sketch toggle failed: ${String(e).split("\n")[0]}`);
  }
  // Item 3 (friction batch): drawer fully hideable, slim restore bar.
  try {
    await page.getByRole("button", { name: "▾ drawer", exact: true }).click();
    await page.waitForTimeout(500);
    if (await page.getByRole("button", { name: "▸ drawer", exact: true }).count() === 0) errors.push("drawer hide did not leave a restore bar");
    if (await page.getByRole("button", { name: "graph", exact: true }).count() !== 0) errors.push("drawer tab strip still visible after hide");
    await page.getByRole("button", { name: "▸ drawer", exact: true }).click();
    await page.waitForTimeout(500);
    if (await page.getByRole("button", { name: "graph", exact: true }).count() === 0) errors.push("drawer did not restore");
  } catch (e) {
    errors.push(`drawer toggle failed: ${String(e).split("\n")[0]}`);
  }
  // Items 5+6 (friction batch): bigger dock tabs + starter pack resolves with no scan.
  try {
    await page.getByRole("button", { name: "textures", exact: true }).click();
    await page.waitForTimeout(1500);
    if (await page.getByText("embeemap_starter", { exact: false }).count() === 0) errors.push("starter textures not browsable");
    if (await page.getByText("missing — scan", { exact: false }).count() !== 0) errors.push("a preset still reports missing textures");
    await page.screenshot({ path: "scripts/smoke-textures.png" });
  } catch (e) {
    errors.push(`textures tab failed: ${String(e).split("\n")[0]}`);
  }
  try {
    // Drawer may be on another tab — the graph must be open to click nodes.
    await page.getByRole("button", { name: "graph", exact: true }).click();
    await page.waitForTimeout(500);
    const nodeEls = page.locator(".react-flow__node");
    const n = await nodeEls.count();
    let selected = false;
    for (let i = 0; i < Math.min(n, 4) && !selected; i++) {
      await nodeEls.nth(i).click();
      await page.waitForTimeout(500);
      if (await page.getByText("nothing selected", { exact: true }).count() === 0) selected = true;
    }
    if (!selected) errors.push("graph click did not select an entity (gizmo path)");
    else {
      await page.waitForTimeout(1000);
      await page.screenshot({ path: "scripts/smoke-gizmo.png" });
      if (n >= 2) {
        await page.keyboard.down("Control");
        await nodeEls.nth(1).click();
        await page.keyboard.up("Control");
        await page.waitForTimeout(500);
        if (await page.getByText("selected", { exact: false }).count() === 0) errors.push("multi-select readout missing");
      }
    }
  } catch (e) {
    errors.push(`gizmo select failed: ${String(e).split("\n")[0]}`);
  }
  // EmBeeSim play mode: start, fly forward, confirm the HUD + no errors.
  try {
    await page.locator("button[title^='Play the map']").click();
    await page.waitForTimeout(1500);
    if (await page.getByText("hold E to hack", { exact: false }).count() === 0) errors.push("SimHud did not appear after Play");
    // E4: the recorder runs while playing (path pts + shot count).
    if (await page.getByTestId("playtest-rec").count() === 0) errors.push("playtest recorder missing during play");
    // Phase-4 pause: freeze, assert the paused HUD, resume.
    await page.keyboard.press("p");
    await page.waitForTimeout(500);
    if (await page.getByText("PAUSED", { exact: false }).count() === 0) errors.push("pause did not freeze the HUD");
    if (await page.getByRole("button", { name: "Resume" }).count() === 0) errors.push("resume button missing after pause");
    await page.screenshot({ path: "scripts/smoke-pause.png" });
    await page.keyboard.press("p");
    await page.waitForTimeout(500);
    if (await page.getByText("PAUSED", { exact: false }).count() !== 0) errors.push("resume did not unfreeze the HUD");
    await page.keyboard.down("KeyW");
    await page.waitForTimeout(2000);
    await page.keyboard.up("KeyW");
    await page.screenshot({ path: "scripts/smoke-play.png" });
    if (await page.getByText("hold E to hack", { exact: false }).count() === 0) errors.push("SimHud disappeared during fly");
  } catch (e) {
    errors.push(`play mode failed: ${String(e).split("\n")[0]}`);
  }
  // Phase 4 (safety nets): reload resurrects the sandbox from autosave.
  try {
    await page.reload({ waitUntil: "networkidle" });
    await page.waitForSelector("canvas", { timeout: 30000 });
    await page.waitForTimeout(2500);
    if (await page.getByText("Restored autosave", { exact: false }).count() === 0) errors.push("reload did not restore the autosave");
    await page.screenshot({ path: "scripts/smoke-restore.png" });
  } catch (e) {
    errors.push(`autosave restore failed: ${String(e).split("\n")[0]}`);
  }
} finally {
  await browser.close();
  preview.kill();
}

if (errors.length) {
  console.error(`SMOKE FAIL (${errors.length}):\n- ${errors.join("\n- ")}`);
  process.exit(1);
}
console.log("SMOKE OK: shell + viewport canvas mounted, zero console/page errors");
