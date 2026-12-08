import { chromium } from "playwright";
import assert from "node:assert/strict";

const browser = await chromium.launch({ headless: true });
const errors = [];
try {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, serviceWorkers: "block" });
  const page = await context.newPage();
  page.on("pageerror", error => errors.push(error.message));
  await page.goto("http://127.0.0.1:4173/index.html", { waitUntil: "domcontentloaded" });
  await page.locator("#loginCode").waitFor({ state: "visible", timeout: 15000 });
  await page.locator("#loginPane button").first().waitFor({ state: "visible" });

  await page.evaluate(() => {
    const s = eval("state");
    s.token = "UI-TEST-ONLY";
    s.user = { name: "Test Owner", role: "owner" };
    s.organisation = { id: "ui-test", name: "Test Shop", category: "Business", currency: "KES" };
    s.permissions = {
      viewFinance: true, manageInventory: true, manageTeam: true, makeSales: true,
      viewSalesActivity: true, manageExpenses: true, viewAudit: true, createDeniSale: true
    };
    s.statistics = { sales: 1200, expenses: 300, profit: 900 };
    s.dailySummary = null;
    s.products = [{ id: "p1", name: "Test Sugar", sku: "TEST-001", qty: 20, price: 100, cost: 70, reorderAt: 3, category: "Grocery" }];
    s.members = [];
    s.credits = [];
    s.saleItems = [];
    s.batches = [];
    s.stocktakeHistory = [];
    s.supplierData = { suppliers: [], orders: [] };
    s.salesActivity = [];
    s.audit = null;
    s.pairedDevices = [];
    s.customerDisplayIds = [];
    s.paymentSettings = { receiveMethods: [] };
    s.promotionSettings = { enabled: false, discountType: "PERCENT", discountValue: 0, version: 0 };
    s.offlineMode = true;
    s.currentPage = "overview";
    document.getElementById("authentication").classList.add("hidden");
    document.getElementById("application").classList.remove("hidden");
    document.getElementById("organisationLabel").textContent = "Test Shop";
    buildNavigation();
    renderPage();
  });

  const main = page.locator("#mainContent");
  await main.locator(".welcome-strip").waitFor({ state: "visible" });
  assert.match(await main.innerText(), /Business control centre/);
  assert.ok(await main.locator(".metric").count() >= 2, "overview metrics should render");

  const routes = [
    ["sale", "#saleProductSearch"],
    ["inventory", "body"],
    ["expense", "body"],
    ["salesActivity", "body"],
    ["team", "body"],
    ["audit", "body"],
    ["accounting", "body"]
  ];
  for (const [route, selector] of routes) {
    await page.evaluate(routeName => navigate(routeName), route);
    await page.waitForTimeout(50);
    assert.ok((await main.innerText()).trim().length > 20, route + " screen must not be blank");
    if (route === "sale") await main.locator(selector).waitFor({ state: "visible" });
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => { state.currentPage = "sale"; renderPage(); });
  await main.locator("#saleProductSearch").waitFor({ state: "visible" });
  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    page: document.documentElement.scrollWidth,
    main: document.getElementById("mainContent").getBoundingClientRect().width
  }));
  assert.ok(dimensions.page <= dimensions.viewport + 2, "mobile page should not overflow horizontally: " + JSON.stringify(dimensions));
  assert.deepEqual(errors, [], "browser runtime errors: " + errors.join("; "));
  console.log("PASS: login screen, overview, sales, stock, expenses, sales history, staff, reports, accounting, mobile layout, no page errors.");
  await context.close();
} finally {
  await browser.close();
}
