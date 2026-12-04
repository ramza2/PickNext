/**
 * Mocked-API browser regression for COL-UX-03 Collection create popup.
 * Requires Chromium via playwright. Run:
 *   node scripts/verify-collection-picker-create-browser.mjs
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForUrl(url, timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok || response.status === 404) return;
    } catch {
      // retry
    }
    await sleep(250);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

function countCollectionPosts(apiLog) {
  return apiLog.filter((entry) => {
    if (entry.method !== "POST") return false;
    let pathname = entry.url;
    try {
      pathname = new URL(entry.url, "http://local.invalid").pathname;
    } catch {
      // keep raw
    }
    return pathname === "/api/v1/collections" || pathname === "/api/v1/collections/";
  }).length;
}

function countItemWrites(apiLog) {
  return apiLog.filter(
    (entry) =>
      (entry.method === "POST" || entry.method === "PATCH")
      && /\/api\/v1\/items(\/|$)/.test(entry.url),
  ).length;
}

async function main() {
  let chromium;
  try {
    ({ chromium } = await import("playwright"));
  } catch {
    try {
      ({ chromium } = await import("playwright-core"));
    } catch {
      console.error(
        "verify-collection-picker-create-browser: playwright not installed",
      );
      process.exit(2);
    }
  }

  const viteBin = path.join(root, "node_modules/vite/bin/vite.js");
  const configPath = path.join(root, "harness/vite.config.ts");
  const vite = spawn(
    process.execPath,
    [viteBin, "--config", configPath],
    {
      cwd: root,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, BROWSER: "none" },
    },
  );

  let viteLog = "";
  vite.stdout.on("data", (chunk) => {
    viteLog += chunk.toString();
  });
  vite.stderr.on("data", (chunk) => {
    viteLog += chunk.toString();
  });

  const base = "http://127.0.0.1:5179";
  try {
    await waitForUrl(`${base}/collection-create.html`);

    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();

    // --- select mode: create via button ---
    await page.goto(`${base}/collection-create.html?mode=select`);
    await page.getByRole("button", { name: "Collection 선택" }).click();
    await page.getByRole("button", { name: "새 Collection 만들기" }).click();
    await page.locator("#collection-picker-create-name").fill("신규 셀렉트");
    await page.getByRole("button", { name: "생성 후 선택" }).click();
    await page.waitForFunction(
      () => document.querySelector("[data-testid='selected-collection']")?.textContent?.includes("신규 셀렉트"),
    );
    assert.equal(
      await page.locator("[data-testid='parent-submit-count']").textContent(),
      "0",
    );
    assert.equal(
      await page.locator("[data-testid='parent-title-value']").textContent(),
      "부모 폼 제목",
    );
    let apiLog = await page.evaluate(() => window.__apiLog);
    assert.equal(countCollectionPosts(apiLog), 1, "button create must POST /collections once");
    assert.equal(countItemWrites(apiLog), 0, "parent item write must not run");

    // portal is outside parent form
    const portalOutside = await page.evaluate(() => {
      const portal = document.querySelector("[data-collection-picker-portal]");
      const parent = document.querySelector("[data-testid='parent-item-form']");
      if (!portal) {
        // closed after select — reopen briefly
        return null;
      }
      return !parent?.contains(portal);
    });
    // After successful select the portal closes; reopen to assert DOM placement.
    await page.getByRole("button", { name: "변경" }).click();
    await page.waitForSelector("[data-collection-picker-portal='true']");
    const nested = await page.evaluate(() => {
      const portal = document.querySelector("[data-collection-picker-portal='true']");
      const parent = document.querySelector("[data-testid='parent-item-form']");
      return {
        inBody: portal?.parentElement === document.body,
        notInForm: !parent?.contains(portal),
      };
    });
    assert.equal(nested.inBody, true);
    assert.equal(nested.notInForm, true);
    assert.equal(portalOutside == null || portalOutside === true, true);
    await page.keyboard.press("Escape");
    await page.waitForSelector("[data-collection-picker-portal='true']", {
      state: "detached",
    });

    // --- Enter key create (exactly one POST) ---
    await page.evaluate(() => {
      window.__apiLog = [];
    });
    await page.getByRole("button", { name: "변경" }).click();
    await page.getByRole("button", { name: "새 Collection 만들기" }).click();
    await page.locator("#collection-picker-create-name").fill("엔터 생성");
    await page.locator("#collection-picker-create-name").press("Enter");
    await page.waitForFunction(
      () => document.querySelector("[data-testid='selected-collection']")?.textContent?.includes("엔터 생성"),
    );
    apiLog = await page.evaluate(() => window.__apiLog);
    assert.equal(countCollectionPosts(apiLog), 1, "Enter create must POST /collections once");
    assert.equal(countItemWrites(apiLog), 0, "Enter must not submit parent item form");
    assert.equal(
      await page.locator("[data-testid='parent-submit-count']").textContent(),
      "0",
    );

    // --- empty name validation ---
    await page.getByRole("button", { name: "변경" }).click();
    await page.getByRole("button", { name: "새 Collection 만들기" }).click();
    await page.evaluate(() => {
      window.__apiLog = [];
    });
    await page.getByRole("button", { name: "생성 후 선택" }).click();
    await page.getByRole("alert").waitFor();
    apiLog = await page.evaluate(() => window.__apiLog);
    assert.equal(countCollectionPosts(apiLog), 0, "empty name must not POST");

    // ESC from create returns to picker (parent form stays)
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "새 Collection 만들기" }).waitFor();
    assert.equal(
      await page.locator("[data-testid='parent-submit-count']").textContent(),
      "0",
    );
    await page.keyboard.press("Escape");
    await page.waitForSelector("[data-collection-picker-portal='true']", {
      state: "detached",
    });

    // --- duplicate name 409 ---
    await page.getByRole("button", { name: "변경" }).click();
    await page.getByRole("button", { name: "새 Collection 만들기" }).click();
    await page.evaluate(() => {
      window.__apiLog = [];
      window.__duplicateNames.add("중복이름");
    });
    await page.locator("#collection-picker-create-name").fill("중복이름");
    await page.getByRole("button", { name: "생성 후 선택" }).click();
    await page.getByRole("alert").waitFor();
    apiLog = await page.evaluate(() => window.__apiLog);
    assert.equal(countCollectionPosts(apiLog), 1);
    assert.equal(
      await page.locator("[data-testid='parent-submit-count']").textContent(),
      "0",
    );

    // --- API failure then retry ---
    await page.evaluate(() => {
      window.__apiLog = [];
      window.__failNextCreate = true;
    });
    await page.locator("#collection-picker-create-name").fill("재시도컬렉션");
    await page.getByRole("button", { name: "생성 후 선택" }).click();
    await page.getByRole("alert").waitFor();
    apiLog = await page.evaluate(() => window.__apiLog);
    assert.equal(countCollectionPosts(apiLog), 1);
    await page.getByRole("button", { name: "생성 후 선택" }).click();
    await page.waitForFunction(
      () => document.querySelector("[data-testid='selected-collection']")?.textContent?.includes("재시도컬렉션"),
    );
    apiLog = await page.evaluate(() => window.__apiLog);
    assert.equal(countCollectionPosts(apiLog), 2, "retry after failure");
    assert.equal(countItemWrites(apiLog), 0);

    // --- cancel / clear existing selection ---
    await page.getByRole("button", { name: "제거" }).click();
    assert.equal(
      await page.locator("[data-testid='selected-collection']").textContent(),
      "",
    );
    await page.getByRole("button", { name: "Collection 선택" }).click();
    await page.getByRole("option", { name: /기존 컬렉션/ }).click();
    await page.getByRole("button", { name: "선택", exact: true }).click();
    await page.waitForFunction(
      () => document.querySelector("[data-testid='selected-collection']")?.textContent?.includes("기존 컬렉션"),
    );
    await page.getByRole("button", { name: "변경" }).click();
    await page.getByRole("button", { name: "취소" }).click();
    await page.waitForSelector("[data-collection-picker-portal='true']", {
      state: "detached",
    });

    // double-click create should still be single in-flight guarded (pending)
    await page.evaluate(() => {
      window.__apiLog = [];
    });
    await page.getByRole("button", { name: "변경" }).click();
    await page.getByRole("button", { name: "새 Collection 만들기" }).click();
    await page.locator("#collection-picker-create-name").fill("연속클릭");
    await Promise.all([
      page.getByRole("button", { name: "생성 후 선택" }).click(),
      page.getByRole("button", { name: "생성 후 선택" }).click().catch(() => {}),
    ]);
    await page.waitForFunction(
      () => document.querySelector("[data-testid='selected-collection']")?.textContent?.includes("연속클릭"),
    );
    apiLog = await page.evaluate(() => window.__apiLog);
    assert.equal(countCollectionPosts(apiLog), 1, "rapid clicks must POST once");

    // --- ESC during pending create must keep parent + picker open ---
    await page.evaluate(() => {
      window.__apiLog = [];
      window.__createDelayMs = 900;
    });
    await page.getByRole("button", { name: "변경" }).click();
    await page.getByRole("button", { name: "새 Collection 만들기" }).click();
    await page.locator("#collection-picker-create-name").fill("지연생성ESC");
    await page.getByRole("button", { name: "생성 후 선택" }).click();
    await page.getByRole("button", { name: "생성 중..." }).waitFor();
    await page.keyboard.press("Escape");
    // Parent item dialog must remain (bubble ESC swallowed by capture while pending).
    await page.locator("[data-testid='parent-item-form']").waitFor();
    assert.equal(
      await page.locator("[data-testid='parent-closed']").count(),
      0,
      "parent form must stay open during pending ESC",
    );
    // Collection create popup must stay open (no view change / close while pending).
    await page.locator("[data-collection-picker-portal='true']").waitFor();
    await page.locator("#collection-picker-create-name").waitFor();
    await page.waitForFunction(
      () => document.querySelector("[data-testid='selected-collection']")?.textContent?.includes("지연생성ESC"),
    );
    assert.equal(
      await page.locator("[data-testid='parent-item-form']").count(),
      1,
      "parent form must still be open after delayed create completes",
    );
    apiLog = await page.evaluate(() => window.__apiLog);
    assert.equal(countCollectionPosts(apiLog), 1, "delayed create must POST once");
    assert.equal(countItemWrites(apiLog), 0);
    await page.evaluate(() => {
      window.__createDelayMs = 0;
    });

    // --- immediate mode ---
    await page.goto(`${base}/collection-create.html?mode=immediate`);
    await page.getByRole("button", { name: "새 Collection 만들기" }).click();
    await page.evaluate(() => {
      window.__apiLog = [];
    });
    await page.locator("#collection-picker-create-name").fill("즉시생성");
    await page.getByRole("button", { name: "생성 후 추가" }).click();
    await page.waitForFunction(
      () => document.querySelector("[data-testid='immediate-collection']")?.textContent?.includes("즉시생성"),
    );
    apiLog = await page.evaluate(() => window.__apiLog);
    assert.equal(countCollectionPosts(apiLog), 1);
    const patchCount = apiLog.filter(
      (entry) => entry.method === "PATCH" && entry.url.includes("/api/v1/items/"),
    ).length;
    assert.equal(patchCount, 1, "immediate mode assigns item once");

    await browser.close();
    console.log("verify-collection-picker-create-browser: ok");
  } catch (err) {
    console.error(viteLog);
    throw err;
  } finally {
    vite.kill("SIGTERM");
    await sleep(300);
    if (!vite.killed) vite.kill("SIGKILL");
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
