import { chromium } from "playwright";

const browser = await chromium.launch({ headless: true });
const errors = [];
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, serviceWorkers: "block" });
page.on("pageerror", error => errors.push(error.message));
await page.route("https://cdn.jsdelivr.net/**", route => route.abort());
await page.route("https://vdzxrywggbnyuhjejlvt.supabase.co/functions/v1/muathime-api", async route => {
  const body = JSON.parse(route.request().postData() || "{}");
  let data = {};
  if (body.action === "loginWithCode") {
    data = {
      token: "smoke-test-session",
      user: { id: "smoke-member", name: "Test Owner", role: "ceo" },
      organisation: { id: "smoke-org", name: "Test Shop", category: "Business", currency: "KES" }
    };
  } else if (body.action === "api" && body.apiAction === "bootstrap") {
    data = {
      user: { id: "smoke-member", name: "Test Owner", role: "ceo" },
      organisation: { id: "smoke-org", name: "Test Shop", category: "Business", currency: "KES" },
      statistics: { sales: 0, expenses: 0, profit: 0, saleCount: 0 },
      dailySummary: null,
      products: [{ id: "smoke-water", name: "Test Water", sku: "12345", qty: 2, price: 50, unit: "bottle" }],
      credits: [],
      permissions: {
        makeSales: true, manageInventory: true, manageExpenses: true, viewSalesActivity: true,
        manageTeam: true, viewFinance: true, viewAudit: true, viewAccounting: true, manageSuppliers: true
      }
    };
  } else if (body.action === "api" && body.apiAction === "listPairedDevices") {
    data = { devices: [] };
  } else if (body.action === "api" && body.apiAction === "sale") {
    data = { success: true, receiptNumber: "SMOKE-001", id: "SMOKE-001", createdAt: new Date().toISOString(), items: [], payments: [] };
  }
  await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(data) });
});

try {
  await page.goto("http://127.0.0.1:4173/", { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#loginButton", { state: "visible" });
  await page.waitForTimeout(1900);

  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(80);
    const metrics = await page.evaluate(() => ({
      width: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      card: document.querySelector("#authentication .auth-card").getBoundingClientRect().width
    }));
    if (metrics.scrollWidth > metrics.width + 1) throw new Error("Login screen overflows at " + width + "px: " + JSON.stringify(metrics));
    if (metrics.card > metrics.width + 1) throw new Error("Login card exceeds viewport at " + width + "px");
  }

  await page.locator("#registerTab").click();
  if (!(await page.locator("#registerPane").isVisible())) throw new Error("Create-workspace tab did not open.");
  await page.locator("#loginTab").click();
  await page.locator("#loginCode").fill("CEO-SMOKE-TEST");
  await page.locator("#loginButton").click();
  await page.waitForSelector("#application:not(.hidden)", { timeout: 15000 });
  await page.waitForSelector("#mainContent .welcome-strip", { timeout: 10000 });

  await page.locator('[data-page="sale"]').click();
  await page.waitForSelector("#barcodeInput", { timeout: 10000 });
  await page.locator("#barcodeInput").fill("12345");
  await page.locator("#barcodeInput").press("Enter");
  await page.waitForFunction(() => document.querySelector("#saleBasket")?.innerText.includes("Test Water × 1"));
  await page.locator("#barcodeInput").fill("12345");
  await page.locator("#barcodeInput").press("Enter");
  await page.waitForFunction(() => document.querySelector("#saleBasket")?.innerText.includes("Test Water × 2"));
  await page.locator("#barcodeInput").fill("12345");
  await page.locator("#barcodeInput").press("Enter");
  await page.waitForTimeout(150);
  const basket = await page.locator("#saleBasket").innerText();
  if (!basket.includes("Test Water × 2")) throw new Error("Stock limit allowed an extra scanned item.");

  await page.locator("#themeButton").click();
  if (!(await page.locator("body").evaluate(el => el.classList.contains("dark")))) throw new Error("Dark theme toggle did not apply.");
  const darkColors = await page.locator("#navigation").evaluate(el => {
    const style = getComputedStyle(el);
    return { background: style.backgroundColor, color: style.color };
  });
  if (darkColors.background === darkColors.color) throw new Error("Navigation text and background are indistinguishable in dark mode.");

  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(80);
    const layout = await page.evaluate(() => ({
      width: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      navPosition: getComputedStyle(document.querySelector("#navigation")).position
    }));
    if (layout.scrollWidth > layout.width + 1) throw new Error("Workspace overflows at " + width + "px: " + JSON.stringify(layout));
    if (width <= 1120 && layout.navPosition === "fixed") throw new Error("Navigation covers content on a small screen.");
  }

  if (errors.length) throw new Error("Browser JavaScript errors: " + errors.join(" | "));
  console.log("PASS: login/register, workspace render, barcode repeat quantity, stock ceiling, theme, and 5 responsive widths.");
} finally {
  await browser.close();
}
