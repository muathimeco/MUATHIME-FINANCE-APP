import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const sourceHtml = fs.readFileSync("public/index.html", "utf8");
const apiSource = fs.readFileSync("supabase/functions/muathime-api/index.ts", "utf8");
const checkoutMigration = fs.readFileSync("supabase/migrations/20261209103948_harden_checkout_payment_methods_and_private_table_grants.sql", "utf8");
assert.ok(apiSource.includes("if(existingProduct){") && !apiSource.includes("if(d.id&&!existingProduct)throw new Error('Product not found.')"),
  "new client-generated product IDs must be allowed to create products");
assert.ok(apiSource.includes("if(canViewFinance)patch.cost_price=cost;"),
  "non-finance inventory roles must never overwrite a product's real cost with a redacted zero");
assert.ok(apiSource.includes("return await readJsonBody_(req,isManu?22000000:1048576,bodyStream)") &&
  apiSource.includes("await requireSession_(tokenMatch[1])"),
  "large Manu uploads must use the larger body limit only after early session validation");
assert.ok(apiSource.includes("if(!clientTxId)throw new Error('A refund reference is required."),
  "refund requests must carry an idempotency reference rather than inventing a new one on every retry");
assert.ok(apiSource.includes("Only authorised finance roles can create purchase orders with supplier costs."),
  "non-finance staff must not create purchase orders that set supplier costs");

assert.ok(sourceHtml.includes("state.refundAttempt.clientTxId") && sourceHtml.includes("Refund queued · pending sync"),
  "refund retries and offline queueing must reuse the same idempotency reference");


assert.ok(apiSource.includes("&member_id=eq.'+ctx.memberId+'&id=eq.'+enc_(id)") ,
  "customer display updates must be scoped to the cashier who owns the display");
assert.ok(checkoutMigration.includes("Bank Transfer") && checkoutMigration.includes("organisation_payment_settings") &&
  checkoutMigration.includes("REVOKE ALL PRIVILEGES ON TABLE public.accounting_posting_exceptions"),
  "checkout method validation and private table grants must remain hardened");
assert.ok(sourceHtml.includes('id="saleQuantity" type="number" min="0.001" max="1000000"') &&
  sourceHtml.includes("quantity > 1000000"),
  "the sales quantity control must match the server's one-million-unit transaction limit");
assert.ok(apiSource.includes("qty:quantityNumber_(x.qty,'Quantity',0.001,1000000)"),
  "customer display must support fractional stock units");
assert.ok(apiSource.includes("const sales=await readRows_('sales'") &&
  apiSource.includes("const saleItems=await readRows_('sale_items'") &&
  apiSource.includes("const journalEntries=await readRows_('journal_entries'") &&
  apiSource.includes("const journalLines=await readRows_('journal_lines'"),
  "the CEO backup must include sales, line items and accounting ledgers");
const paginationMatch=apiSource.match(/async function sbSelectAll_\([\s\S]*?\n}\n/);
assert.ok(paginationMatch,"large REST collections must use the shared pagination helper");
const pageRows=Array.from({length:10000},(_,i)=>({id:String(i)}));
const pageQueries=[];
const paginationSandbox={sbSelect_:async(table,query)=>{
  pageQueries.push(query);
  const offset=Number((query.match(/&offset=(\d+)/)||[])[1]||0);
  const limit=Number((query.match(/&limit=(\d+)/)||[])[1]||1000);
  return pageRows.slice(offset,offset+limit);
}};
vm.runInNewContext(paginationMatch[0]+"\nthis.testSelectAll=sbSelectAll_;",paginationSandbox);
const tenThousandProducts=await paginationSandbox.testSelectAll("products","select=*&organisation_id=eq.test&order=product_name.asc&limit=5000",1000,20000);
assert.equal(tenThousandProducts.length,10000,"pagination must retrieve all 10,000 products rather than stopping at the first 1,000");
assert.ok(pageQueries.length>=11 && pageQueries[0].includes("id.asc") && pageQueries[1].includes("offset=1000"),
  "pagination must use stable ordering and successive offsets");


const inlineScripts = [...sourceHtml.matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)]
  .filter(match => {
    const tag = match[0].slice(0, match[0].indexOf(">"));
    const type = (tag.match(/\btype=["']([^"']+)["']/i) || [])[1] || "";
    return !type || /^(text|application)\/javascript$|^module$/i.test(type);
  });
assert.ok(inlineScripts.length > 0, "the app must contain its inline application script");
for (const [index, match] of inlineScripts.entries()) {
  new vm.Script(match[1], { filename: "public/index.html inline script " + index });
}

const browser = await chromium.launch({ headless: true });
const errors = [];
try {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, serviceWorkers: "block" });
  const page = await context.newPage();
  page.on("pageerror", error => errors.push(error.message));
  await page.goto("http://127.0.0.1:4173/index.html", { waitUntil: "domcontentloaded" });
  await page.locator("#loginCode").waitFor({ state: "visible", timeout: 15000 });
  await page.locator("#loginPane button").first().waitFor({ state: "visible" });
  assert.equal(await page.locator("#loginPane h2").innerText(), "Sign in", "the login should use the short, simple heading");
  assert.equal(await page.locator("#loginPane .form-heading p").innerText(), "Enter your access code to continue.", "the login helper text should stay short");
  assert.equal(await page.locator("#loginButton").innerText(), "Sign in", "the login action should have a short label");
  assert.match(await page.locator(".auth-code-hint").innerText(), /CEO or staff code, not the business code/, "the login must distinguish personal access codes from organisation codes");

  // The sign-in card and its controls must resize without clipping on narrow,
  // portrait, tablet and wide displays before a user even enters the app.
  for (const [width,height] of [[280,640],[320,720],[375,812],[430,932],[768,1024],[1024,768],[1440,900]]) {
    await page.setViewportSize({width,height});
    const authLayout=await page.evaluate(()=>{
      const card=document.querySelector("#authentication .auth-card");
      const input=document.querySelector("#authentication input:not([type=checkbox])");
      const r=card?.getBoundingClientRect();
      return {viewport:document.documentElement.clientWidth,page:document.documentElement.scrollWidth,
        cardLeft:r?.left??-1,cardRight:r?.right??99999,inputWidth:input?.getBoundingClientRect().width??0};
    });
    assert.ok(authLayout.page<=width+2,`login must not overflow at ${width}px: ${JSON.stringify(authLayout)}`);
    assert.ok(authLayout.cardLeft>=-1&&authLayout.cardRight<=width+2,
      `login card must fit at ${width}px: ${JSON.stringify(authLayout)}`);
    assert.ok(authLayout.inputWidth>0,`login input must remain visible at ${width}px`);
  }
  await page.setViewportSize({width:1366,height:768});
  assert.equal(await page.locator(".auth-hero").count(), 0, "the previous split-screen login concept should be removed");
  assert.equal(await page.locator("#publicAbout").count(), 0, "the public explainer below sign-in should be removed");

  // Exercise both public authentication actions with deterministic server replies.
  await page.route("https://vdzxrywggbnyuhjejlvt.supabase.co/functions/v1/muathime-api", async route => {
    if (route.request().method() !== "POST") return route.continue();
    const body = route.request().postDataJSON();
    if (body.action === "loginWithCode") {
      return route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ error: "Invalid personal access code. Check and try again." }) });
    }
    if (body.action === "registerOrganisation") {
      assert.equal(body.payload.name, "Smoke Test Shop", "workspace name must reach the API");
      assert.equal(body.payload.ceoName, "Test Owner", "owner name must reach the API");
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, organisationCode: "BIZ-TEST-CODE", ceoCode: "CEO-TEST-CODE" }) });
    }
    return route.continue();
  });
  await page.locator("#loginCode").fill("CEO-INVALID-TEST");
  await page.locator("#loginButton").click();
  await page.locator("#toast").waitFor({ state: "visible" });
  assert.match(await page.locator("#toast").innerText(), /Invalid personal access code/);
  assert.equal(await page.locator("#loginButton").innerText(), "Sign in", "failed sign-in must restore its original button label");
  await page.locator("#registerTab").click();
  await page.locator("#organisationName").fill("Smoke Test Shop");
  await page.locator("#ceoName").fill("Test Owner");
  await page.locator("#registerButton").click();
  await page.getByText("BIZ-TEST-CODE", { exact: true }).waitFor({ state: "visible" });
  assert.match(await page.locator("#registerPane").innerText(), /CEO-TEST-CODE/, "workspace creation must display the generated owner code");
  await page.unrouteAll({ behavior: "wait" });

  await page.evaluate(() => {
    const s = eval("state");
    s.token = "UI-TEST-ONLY";
    s.user = { id: "ui-test-member", name: "Test Owner", role: "CEO" };
    s.organisation = { id: "ui-test", name: "Test Shop", category: "Business", currency: "KES" };
    s.permissions = {
      viewFinance: true, manageInventory: true, manageTeam: true, makeSales: true,
      viewSalesActivity: true, manageExpenses: true, viewAudit: true, createDeniSale: true
    };
    s.statistics = { sales: 1200, expenses: 300, profit: 900 };
    s.accountingSettings = { automaticPostingEnabled: false, openingBalancesVerified: false };
    s.accountingExceptions = [];
    s.accountingReport = {
      success: true, report: "overview", from: "2026-01-01", to: "2026-12-08",
      accounts: [
        { id: "11111111-1111-4111-8111-111111111111", code: "1000", name: "Cash", type: "ASSET", normalBalance: "DEBIT", balance: 0, debits: 0, credits: 0 },
        { id: "22222222-2222-4222-8222-222222222222", code: "3000", name: "Capital", type: "EQUITY", normalBalance: "CREDIT", balance: 0, debits: 0, credits: 0 }
      ],
      entries: [], totals: { income: 0, costOfSales: 0, expenses: 0 }, netProfit: 0
    };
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
    const authScreen=document.getElementById("authentication");
    if(getComputedStyle(authScreen).display!=="none") throw new Error("Hidden login screen must collapse completely after sign-in.");
    const appShell=document.querySelector("#application>.page-shell");
    const appTop=appShell.getBoundingClientRect().top;
    if(appTop>4) throw new Error("Signed-in workspace must start at the top of the screen; got "+appTop+"px.");

    document.getElementById("organisationLabel").textContent = "Test Shop";
    buildNavigation();
    renderPage();
  });


  const main = page.locator("#mainContent");

  // Spacious-layout regression: navigation and feature cards must not be squeezed.
  for (const [width,height] of [[1440,900],[1024,768],[768,1024],[390,844]]) {
    await page.setViewportSize({width,height});
    const layoutCheck=await page.evaluate(()=>{
      const nav=document.querySelector("#navigation");
      const content=document.querySelector("#mainContent");
      const shell=document.querySelector("#application>.page-shell");
      const dashboard=document.querySelector("#mainContent .dashboard-grid");
      const navItem=nav?.querySelector(".nav-button");
      const action=document.querySelector("#mainContent .action-tile");
      const rect=e=>{const r=e?.getBoundingClientRect();return r?{x:r.x,y:r.y,width:r.width,height:r.height}:null};
      return {
        shell:rect(shell),nav:rect(nav),content:rect(content),navItem:rect(navItem),action:rect(action),
        navFont:navItem?parseFloat(getComputedStyle(navItem).fontSize):0,
        actionFont:action?parseFloat(getComputedStyle(action).fontSize):0,
        dashboardColumns:dashboard?getComputedStyle(dashboard).gridTemplateColumns:""
      };
    });
    assert.ok(layoutCheck.content?.width >= width*.72,
      `workspace content must use at least 72% of the viewport at ${width}px: ${JSON.stringify(layoutCheck)}`);
    assert.ok(layoutCheck.navItem?.height >= (width>1200?60:width>700?60:58),
      `navigation targets must remain generously sized at ${width}px: ${JSON.stringify(layoutCheck)}`);
    assert.ok(layoutCheck.actionFont >= (width>700?13:11),
      `feature actions must remain readable at ${width}px: ${JSON.stringify(layoutCheck)}`);
  }
  await page.setViewportSize({width:1366,height:768});


  // Editing an existing item must never resubmit its stale stock quantity.
  // Non-finance roles must not see or overwrite the hidden unit cost.
  await page.evaluate(() => {
    window.__savedPermissions = state.permissions;
    state.permissions = Object.assign({}, state.permissions, { manageInventory: true, viewFinance: false });
    state.products = [{ id:"edit-product", name:"Original Name", sku:"KEEP-BARCODE-01", qty:10000, price:120, cost:0, wholesalePrice:100, reorderAt:5, unit:"pcs" }];
    state.currentPage = "inventory";
    state.offlineMode = false;
    window.__productSaveCalls = [];
    window.callServer = async function(action,payload) {
      window.__productSaveCalls.push({action:action,payload:payload||{}});
      if(action==="updateProductDetails") return {success:true,products:state.products};
      if(action==="batches") return [];
      throw new Error("Unexpected product test action: "+action);
    };
    renderPage();
    editProduct("edit-product");
  });
  assert.equal(await main.locator("#productCost").count(),0,"non-finance inventory roles must not see unit cost");
  assert.equal(await main.locator("#productQty").isDisabled(),true,"editing a product must not allow stock to be silently overwritten");
  assert.match(await main.locator("#productQtyLabel").innerText(),/Physical stocktake/,"the edit screen must explain how to adjust stock");

  assert.equal(await main.locator("thead th").filter({hasText:"Cost"}).count(),0,"non-finance inventory roles must not see the cost column");
  await main.locator("#productName").fill("Updated Name");
  await main.locator("#saveProductButton").click();
  await page.waitForFunction(() => (window.__productSaveCalls||[]).length >= 2);
  const productEditCall = await page.evaluate(() => window.__productSaveCalls[0]);
  assert.equal(productEditCall.action,"updateProductDetails","editing an item must use the quantity-preserving update endpoint");
  assert.equal(productEditCall.payload.sku,"KEEP-BARCODE-01","blank barcode edits must preserve the saved barcode");
  assert.equal(Object.hasOwn(productEditCall.payload,"qty"),false,"product detail edits must not send stock quantity");
  assert.equal(Object.hasOwn(productEditCall.payload.expected,"cost"),false,"redacted finance fields must not be used for offline conflict checks");
  assert.equal(await page.evaluate(() => state.products[0].qty),10000,"editing product details must not change stock");

  // A new product gets a client-generated UUID. The server must treat an
  // unknown UUID as a new product, not reject it as a missing existing row.
  await page.evaluate(() => {
    state.products=[];
    state.offlineMode=false;
    window.__productSaveCalls=[];
    window.callServer=async function(action,payload) {
      window.__productSaveCalls.push({action:action,payload:payload||{}});
      if(action==="saveProduct") return {success:true,products:[{id:payload.id,name:payload.name,sku:payload.sku,qty:Number(payload.qty||0),price:Number(payload.price),cost:0,reorderAt:Number(payload.reorderAt||0)}]};
      if(action==="batches") return [];
      throw new Error("Unexpected new-product test action: "+action);
    };
    renderPage();
  });
  await main.locator("#productName").fill("New Regression Item");
  await main.locator("#productSku").fill("NEW-ITEM-900");
  await main.locator("#productQty").fill("9000");
  await main.locator("#productPrice").fill("15");
  await main.locator("#saveProductButton").click();
  await page.waitForFunction(() => (window.__productSaveCalls||[]).length >= 2);
  const newProductCall=await page.evaluate(()=>window.__productSaveCalls[0]);
  assert.equal(newProductCall.action,"saveProduct","new products must use the create endpoint");
  assert.ok(newProductCall.payload.id,"new products must carry their client-generated ID");
  assert.equal(newProductCall.payload.qty,"9000","new product opening stock must be retained");
  assert.equal(await page.evaluate(()=>state.products[0]?.sku),"NEW-ITEM-900","new product barcode must be retained");
  await page.evaluate(()=>{state.offlineMode=true;});

  await page.evaluate(() => {
    state.permissions = Object.assign({}, state.permissions, {manageInventory:true,viewFinance:false});
    state.supplierData = {suppliers:[{id:"supplier-1",name:"Test Supplier",phone:"",email:"",balanceDue:0}],orders:[],supplierPayments:[]};
    state.currentPage = "suppliers";
    renderPage();
  });
  assert.equal(await main.locator("#poCost").count(),0,"non-finance staff must not see supplier unit costs");
  assert.equal(await main.locator("#createPurchaseOrderButton").count(),0,"non-finance staff must not create purchase orders");
  assert.match(await main.locator(".panel").filter({hasText:"Create purchase order"}).innerText(),/Only an authorised finance role/,"the restriction must be explained clearly");
  await page.evaluate(() => {
    state.permissions = window.__savedPermissions;
    state.supplierData = {suppliers:[],orders:[],supplierPayments:[]};
    state.currentPage = "overview";
    renderPage();
  });


  await page.evaluate(() => {
    state.permissions = window.__savedPermissions;
    state.offlineMode = true;
    state.currentPage = "overview";
    state.products = [{id:"p1",name:"Test Sugar",sku:"TEST-001",qty:20,price:100,cost:70,reorderAt:3,category:"Grocery"}];
    renderPage();
  });

  await main.locator(".welcome-strip").waitFor({ state: "visible" });
  assert.match(await main.innerText(), /Business control centre/);
  assert.ok(await main.locator(".metric").count() >= 2, "overview metrics should render");
  const desktopGeometry = await page.evaluate(() => ({
    shell: document.querySelector("#application > .page-shell").getBoundingClientRect().width,
    content: document.querySelector("#mainContent").getBoundingClientRect().width,
    navPosition: getComputedStyle(document.querySelector("#navigation")).position
  }));
  assert.ok(desktopGeometry.content > desktopGeometry.shell * .55, "desktop dashboard must use the available workspace width");
  assert.notEqual(desktopGeometry.navPosition, "fixed", "desktop navigation must stay in the page sidebar, not float over content");
  const desktopLayout = await page.evaluate(() => ({
    columns: getComputedStyle(document.querySelector("#application .layout")).gridTemplateColumns,
    navTop: getComputedStyle(document.querySelector("#navigation")).top,
    navWidth: document.querySelector("#navigation").getBoundingClientRect().width,
    mainLeft: document.querySelector("#mainContent").getBoundingClientRect().left,
    navRight: document.querySelector("#navigation").getBoundingClientRect().right
  }));
  assert.match(desktopLayout.columns, /236px/, "desktop must retain the full-size 236px left navigation rail");
  assert.ok(desktopLayout.navWidth >= 232, "desktop sidebar must not collapse into a narrow icon strip");
  const desktopNavButtons = await page.locator("#navigation .nav-button").evaluateAll(items => items.map(el => ({
    height: el.getBoundingClientRect().height,
    labelSize: parseFloat(getComputedStyle(el.querySelector("small")).fontSize),
    label: (el.innerText || "").trim()
  })));
  assert.ok(desktopNavButtons.length >= 5, "CEO sidebar must expose the full set of permitted sections");
  assert.ok(desktopNavButtons.every(item => item.height >= 56 && item.labelSize >= 13 && item.label.length > 0),
    "desktop navigation labels and touch targets must be large and readable");
  assert.ok(desktopLayout.mainLeft >= desktopLayout.navRight, "desktop sidebar must not overlap the workspace");
  assert.equal(desktopLayout.navTop, "88px", "desktop sidebar must remain sticky below the header");

  await page.evaluate(() => navigate("manu"));
  await main.locator(".manu-hero").waitFor({ state: "visible" });
  assert.ok(await main.locator(".manu-chat").count() === 1, "Manu AI chat must render");
  assert.ok(await main.locator(".manu-compose textarea").isVisible(), "Manu AI composer must remain usable");
  const manuTheme = await main.locator(".manu-hero").evaluate(el => getComputedStyle(el).backgroundImage);
  assert.match(manuTheme, /gradient/, "Manu AI should retain its distinct modern visual treatment");
  await page.evaluate(() => navigate("overview"));

  // Dark mode must switch the palette, retain readable surface text and persist
  // the same preference for both the header toggle and Settings screen.
  await page.locator("#themeButton").click();
  assert.equal(await page.locator("html").getAttribute("data-mf-theme"), "dark", "quick toggle must activate dark theme");
  assert.ok(await page.locator("body").evaluate(el => el.classList.contains("dark")), "body dark class must match the theme state");
  assert.match(await page.locator("#themeButton").innerText(), /Light mode/, "toggle label must describe the next action");
  const darkContrast = await main.locator(".panel").first().evaluate(el => {
    const bg = getComputedStyle(el).backgroundColor;
    const fg = getComputedStyle(el).color;
    return { bg, fg, surface: getComputedStyle(document.body).getPropertyValue("--surface").trim() };
  });
  assert.notEqual(darkContrast.bg, darkContrast.fg, "dark-mode panel text must not have the same colour as its background");
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("mf_app_preferences") || "{}").theme), "dark", "quick toggle must persist the Settings preference");
  await page.evaluate(() => navigate("settings"));
  assert.equal(await page.locator("#prefTheme").inputValue(), "dark", "Settings must reflect the quick-toggle theme");
  await page.locator("#prefTheme").selectOption("light");
  await page.getByRole("button", { name: "Save appearance" }).click();
  assert.equal(await page.locator("html").getAttribute("data-mf-theme"), "light", "saving light theme in Settings must apply immediately");
  await page.locator("#themeButton").click();
  assert.equal(await page.locator("html").getAttribute("data-mf-theme"), "dark", "quick toggle must work after saving Settings");
  await page.locator("#themeButton").click();
  assert.equal(await page.locator("html").getAttribute("data-mf-theme"), "light", "theme can be switched back to light");

  // Expanded theme regression matrix: header, navigation, dashboard cards, fields and theme state.
  await page.evaluate(() => navigate("overview"));
  async function themeSnapshot() {
    return page.evaluate(() => {
      const pick = selector => {
        const el = document.querySelector(selector);
        if (!el) return null;
        const cs = getComputedStyle(el);
        return { bg: cs.backgroundColor, fg: cs.color, border: cs.borderColor };
      };
      return {
        htmlTheme: document.documentElement.dataset.mfTheme,
        bodyTheme: document.body.dataset.mfTheme,
        bodyDark: document.body.classList.contains("dark"),
        header: pick("#application .app-header"),
        headerBrand: pick("#application .app-header .brand"),
        headerButton: pick("#themeButton"),
        sidebar: pick("#navigation"),
        navItem: pick("#navigation .nav-button"),
        activeNav: pick("#navigation .nav-button.active"),
        panel: pick("#mainContent .panel"),
        metric: pick("#mainContent .metric"),
        field: pick("#mainContent input, #mainContent select, #mainContent textarea")
      };
    });
  }
  for (const expected of ["light", "dark", "light", "dark"]) {
    await page.evaluate(value => applyTheme(value), expected);
    const snap = await themeSnapshot();
    assert.equal(snap.htmlTheme, expected, "html theme attribute must match " + expected);
    assert.equal(snap.bodyTheme, expected, "body theme attribute must match " + expected);
    assert.equal(snap.bodyDark, expected === "dark", "body class must match " + expected);
    for (const key of ["header","headerButton","sidebar","activeNav","panel","metric"]) {
      assert.ok(snap[key], key + " must exist in " + expected + " mode");
      assert.notEqual(snap[key].fg, snap[key].bg, key + " foreground must differ from its background in " + expected + " mode");
      assert.notEqual(snap[key].bg, "rgba(0, 0, 0, 0)", key + " must have an explicit surface in " + expected + " mode");
    }
    if (snap.field) assert.notEqual(snap.field.fg, snap.field.bg, "form controls must remain readable in " + expected + " mode");
  }
  // Theme must survive a full page reload and keep the settings selector in sync.
  await page.evaluate(() => applyTheme("dark"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator("#loginCode").waitFor({ state: "visible" });
  assert.equal(await page.locator("html").getAttribute("data-mf-theme"), "dark", "dark mode must persist across reload");
  await page.evaluate(() => applyTheme("light"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator("#loginCode").waitFor({ state: "visible" });
  assert.equal(await page.locator("html").getAttribute("data-mf-theme"), "light", "light mode must persist across reload");
  await page.evaluate(() => {
    const s = eval("state");
    s.token = "UI-TEST-ONLY";
    s.user = { id: "ui-test-member", name: "Test Owner", role: "CEO" };
    s.organisation = { id: "ui-test", name: "Test Shop", category: "Business", currency: "KES" };
    s.permissions = { viewFinance:true, manageInventory:true, manageTeam:true, makeSales:true, viewSalesActivity:true, manageExpenses:true, viewAudit:true, createDeniSale:true };
    s.statistics = { sales:1200, expenses:300, profit:900 };
    s.accountingSettings = { automaticPostingEnabled:false, openingBalancesVerified:false };
    s.accountingExceptions = [];
    s.accountingReport = { success:true, report:"overview", from:"2026-01-01", to:"2026-12-08", accounts:[
      {id:"11111111-1111-4111-8111-111111111111",code:"1000",name:"Cash",type:"ASSET",normalBalance:"DEBIT",balance:0,debits:0,credits:0},
      {id:"22222222-2222-4222-8222-222222222222",code:"3000",name:"Capital",type:"EQUITY",normalBalance:"CREDIT",balance:0,debits:0,credits:0}
    ], entries:[], totals:{income:0,costOfSales:0,expenses:0}, netProfit:0 };
    s.dailySummary = null;
    s.products = [{ id:"p1", name:"Test Sugar", sku:"TEST-001", qty:20, price:100, cost:70, reorderAt:3, category:"Grocery" }];
    s.members=[];s.credits=[];s.saleItems=[];s.batches=[];s.stocktakeHistory=[];
    s.supplierData={suppliers:[],orders:[]};s.salesActivity=[];s.audit=null;s.pairedDevices=[];
    s.customerDisplayIds=[];s.paymentSettings={receiveMethods:[]};s.promotionSettings={enabled:false,discountType:"PERCENT",discountValue:0,version:0};
    s.offlineMode=true;s.currentPage="overview";
    document.getElementById("authentication").classList.add("hidden");
    document.getElementById("application").classList.remove("hidden");
    buildNavigation();renderPage();
  });
  await page.locator("#mainContent .panel").first().waitFor({state:"visible"});
  for (const mode of ["light","dark"]) {
    await page.evaluate(value => applyTheme(value),mode);
    const snap=await themeSnapshot();
    assert.equal(snap.htmlTheme,mode);
    assert.notEqual(snap.headerBrand.fg,snap.headerBrand.bg,"header brand text must be readable in "+mode);
    assert.notEqual(snap.activeNav.fg,snap.activeNav.bg,"active navigation text must be readable in "+mode);
    assert.notEqual(snap.panel.fg,snap.panel.bg,"dashboard panel text must be readable in "+mode);
  }
  console.log("PASS: theme matrix (4 toggles), theme persistence (2 reloads), header/sidebar/dashboard/form contrast.");
  // Explicitly exercise the three exact areas marked in the user's screenshot.
  await page.evaluate(() => { state.products = []; navigate("overview"); });
  await main.locator(".mf-setup-panel .quick-actions .action-tile").first().waitFor({ state: "visible" });
  assert.ok(await main.locator(".mf-setup-panel .quick-actions .action-tile").count() >= 2,
    "quick-start tiles must be present for a new business");
  const contrastRatio = (a,b) => {
    const rgb = value => {
      const m = value.match(/rgba?\((\d+(?:\.\d+)?),\s*(\d+(?:\.\d+)?),\s*(\d+(?:\.\d+)?)/);
      if (!m) return null;
      return m.slice(1,4).map(Number).map(v => {
        v /= 255; return v <= .04045 ? v/12.92 : ((v+.055)/1.055)**2.4;
      });
    };
    const x=rgb(a), y=rgb(b); if(!x||!y) return 0;
    const lum=v=>.2126*v[0]+.7152*v[1]+.0722*v[2];
    const l1=lum(x),l2=lum(y); return (Math.max(l1,l2)+.05)/(Math.min(l1,l2)+.05);
  };
  const highlightedSnapshot = async () => page.evaluate(() => {
    const style = (selector) => {
      const el = document.querySelector(selector);
      if (!el) return null;
      const cs = getComputedStyle(el);
      return { bg: cs.backgroundColor, fg: cs.color, opacity: Number(cs.opacity), text: (el.innerText || "").trim() };
    };
    const nav = document.querySelector("#navigation");
    const welcome = document.querySelector("#mainContent .welcome-strip");
    const tiles = [...document.querySelectorAll("#mainContent .mf-setup-panel .quick-actions .action-tile")];
    const contrast = (a,b) => {
      const rgb = value => {
        const m = value.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)/);
        if (!m) return null;
        return m.slice(1,4).map(Number).map(v => {
          v /= 255; return v <= .04045 ? v/12.92 : ((v+.055)/1.055)**2.4;
        });
      };
      const x=rgb(a), y=rgb(b); if(!x||!y) return 0;
      const lum=v=>.2126*v[0]+.7152*v[1]+.0722*v[2];
      const l1=lum(x),l2=lum(y); return (Math.max(l1,l2)+.05)/(Math.min(l1,l2)+.05);
    };
    const navBg=getComputedStyle(nav).backgroundColor;
    const navItems=[...nav.querySelectorAll(".nav-button")].filter(el=>el.offsetParent!==null).map(el=>{
      const cs=getComputedStyle(el), label=el.querySelector("small")||el;
      return {text:(label.innerText||"").trim(),fg:getComputedStyle(label).color,bg:cs.backgroundColor,opacity:Number(cs.opacity),inline:label.getAttribute("style"),buttonInline:el.getAttribute("style")};
    });
    const welcomeTitle=welcome?.querySelector("h2");
    const welcomeMuted=welcome?.querySelector(".muted");
    return {
      navBg,
      navItems,
      welcome:style("#mainContent .welcome-strip"),
      welcomeTitle:welcomeTitle?getComputedStyle(welcomeTitle).color:null,
      welcomeMuted:welcomeMuted?getComputedStyle(welcomeMuted).color:null,
      tiles:tiles.map(el=>{
        const cs=getComputedStyle(el), icon=el.querySelector(".action-icon");
        return {text:(el.innerText||"").trim(),bg:cs.backgroundColor,fg:cs.color,opacity:Number(cs.opacity),
          iconBg:icon?getComputedStyle(icon).backgroundColor:null,iconFg:icon?getComputedStyle(icon).color:null};
      }),
      contrast
    };
  });
  for (const mode of ["light","dark"]) {
    await page.evaluate(value => applyTheme(value),mode);
    await page.waitForTimeout(250); // let the CSS colour transitions settle before measuring contrast
    const snap=await highlightedSnapshot();
    assert.notEqual(snap.navBg,"rgba(0, 0, 0, 0)","sidebar must have a real surface in "+mode);
    console.log("THEME_SIDEBAR_SNAPSHOT "+mode+" "+JSON.stringify({navBg:snap.navBg,navItems:snap.navItems}));
    assert.ok(snap.navItems.length>=5,"sidebar navigation items must render in "+mode);
    for(const item of snap.navItems){
      assert.ok(item.text.length>0,"sidebar labels must not be blank");
      assert.equal(item.opacity,1,"sidebar labels must not be faded in "+mode);
      const itemSurface=item.bg==="rgba(0, 0, 0, 0)"?snap.navBg:item.bg;
      assert.ok(contrastRatio(item.fg,itemSurface)>=4.5,
        "sidebar label contrast must meet 4.5:1 in "+mode+": "+item.text+" foreground "+item.fg+" on "+itemSurface);
    }
    assert.ok(snap.welcome,"workspace banner must render in "+mode);
    assert.notEqual(snap.welcome.bg,"rgba(0, 0, 0, 0)","workspace banner must have a real surface in "+mode);
    assert.ok(contrastRatio(snap.welcomeTitle,snap.welcome.bg)>=4.5,"workspace heading contrast must meet 4.5:1 in "+mode);
    assert.ok(contrastRatio(snap.welcomeMuted,snap.welcome.bg)>=4.5,"workspace helper text contrast must meet 4.5:1 in "+mode);
    for(const tile of snap.tiles){
      assert.ok(tile.text.length>0,"quick-start tile labels must not be blank");
      assert.equal(tile.opacity,1,"quick-start tiles must not be faded in "+mode);
      assert.ok(contrastRatio(tile.fg,tile.bg)>=4.5,"quick-start tile text contrast must meet 4.5:1 in "+mode);
      assert.ok(contrastRatio(tile.iconFg,tile.iconBg)>=4.5,"quick-start tile icon contrast must meet 4.5:1 in "+mode);
    }
  }
  await page.evaluate(() => { state.products = [{id:"p1",name:"Test Sugar",sku:"TEST-001",qty:20,price:100,cost:70,reorderAt:3,category:"Grocery"}]; navigate("overview"); });
  console.log("PASS: screenshot-specific sidebar, welcome banner and quick-start tile contrast in light and dark modes (WCAG AA 4.5:1).");

  const routes = [
    ["sale", "#saleProductSearch"],
    ["inventory", "body"],
    ["expense", "body"],
    ["salesActivity", "body"],
    ["team", "body"],
    ["audit", "body"],
    ["accounting", "body"],
    ["manu", "body"]
  ];
  for (const [route, selector] of routes) {
    await page.evaluate(routeName => navigate(routeName), route);
    await page.waitForTimeout(50);
    assert.ok((await main.innerText()).trim().length > 20, route + " screen must not be blank");
    if (route === "sale") await main.locator(selector).waitFor({ state: "visible" });
  }

  await page.evaluate(() => navigate("manu"));
  assert.match(await main.innerText(), /Ask Manu anything|Meet Manu/, "Manu AI screen should render");
  assert.ok(await main.locator("#manuQuestion").count() === 1, "Manu AI question box should be available");
  assert.ok(await main.getByRole("button", { name: "Send" }).count() === 1, "Manu AI send button should be available");
  await main.locator("#manuQuestion").fill("Where can I add a product?");
  await main.getByRole("button", { name: "Send" }).click();
  await main.getByRole("button", { name: "Open Stock →" }).waitFor({ state: "visible" });
  assert.match(await main.locator(".manu-message.assistant").last().innerText(), /You can do that in Stock/, "Manu should identify the correct app section");
  await main.getByRole("button", { name: "Open Stock →" }).click();
  assert.equal(await page.evaluate(() => state.currentPage), "inventory", "Manu's action should navigate to the requested app section");
  await page.evaluate(() => navigate("manu"));

  // A malformed or empty device-list response must become an empty list, not
  // a misleading "Device already added" error or a JavaScript exception.
  await page.evaluate(async () => {
    const originalCallServer = window.callServer;
    window.callServer = async action => action === "listPairedDevices" ? null : originalCallServer(action);
    try { await loadPairedDevices(false); }
    finally { window.callServer = originalCallServer; }
  });
  assert.equal(await page.evaluate(() => state.pairedDevices.length), 0, "a null device-list response should be handled safely");

  // Three progressively harder accountant error runs. These use an isolated UI fixture;
  // the third simulates the server rejecting a closed period / unavailable account.
  await page.evaluate(() => {
    state.offlineMode = false;
    state.currentPage = "accounting";
    state.accountingJournalOpen = false;
    state.accountingReport = { success:true, report:"overview", from:"2026-01-01", to:"2026-12-08", accounts:[{id:"11111111-1111-4111-8111-111111111111",code:"1000",name:"Cash",type:"ASSET",normalBalance:"DEBIT",balance:0,debits:0,credits:0},{id:"22222222-2222-4222-8222-222222222222",code:"3000",name:"Capital",type:"EQUITY",normalBalance:"CREDIT",balance:0,debits:0,credits:0}], entries:[], totals:{income:0,costOfSales:0,expenses:0}, netProfit:0 };
    renderPage();
  });
  await main.getByRole("button", { name: "New journal" }).click();
  await main.getByRole("button", { name: "Validate and post journal" }).click();
  assert.match(await page.locator("#toast").innerText(), /Enter a description and date\./, "Run 1: missing journal details must be rejected");
  await main.locator("#journalDescription").fill("Test journal");
  await main.locator("#journalDate").fill("2026-12-08");
  const journalRows = main.locator("#journalLines [data-journal-line]");
  await journalRows.nth(0).locator(".journal-debit").fill("100");
  await journalRows.nth(1).locator(".journal-credit").fill("99");
  await main.getByRole("button", { name: "Validate and post journal" }).click();
  assert.match(await page.locator("#toast").innerText(), /totals must balance exactly/, "Run 2: unbalanced journal must be rejected before posting");
  await journalRows.nth(1).locator(".journal-credit").fill("100");
  await page.evaluate(() => {
    window.__accountingServerCalls = 0;
    window.callServer = async (action, payload) => {
      if (action === "postManualJournal") {
        window.__accountingServerCalls++;
        throw new Error("The journal date is inside a closed accounting period.");
      }
      throw new Error("Unexpected test server action: " + action);
    };
  });
  await main.getByRole("button", { name: "Validate and post journal" }).click();
  await page.waitForTimeout(100);
  assert.equal(await page.evaluate(() => window.__accountingServerCalls), 1, "Run 3: balanced journal reaches the server exactly once");
  assert.match(await page.locator("#toast").innerText(), /closed accounting period/, "Run 3: server-side period rejection must be shown to the accountant");
  assert.deepEqual(errors, [], "accounting error runs must not cause browser exceptions");

  // Offline run: cached reports remain readable and a balanced manual journal
  // is saved to the durable outbox, never falsely labelled as posted.
  await context.setOffline(true);
  await page.evaluate(async () => {
    state.user.id = "ui-test-member";
    state.organisation.id = "ui-test";
    state.offlineMode = true;
    state.accountingReportCache = { overview: state.accountingReport };
    state.accountingReportSavedAt = Date.now();
    window.__accountingServerCalls = 0;
    await loadAccountingReport("overview");
    if (!state.offlineMode) throw new Error("Offline accounting fixture unexpectedly left offline mode.");
  });
  assert.equal(await page.evaluate(() => state.offlineMode), true, "offline mode must remain active before journal submission");
  assert.match(await main.innerText(), /Quick ledgers/, "accounting screen should expose quick control-ledger links");
  assert.equal(await main.locator("#accountingOpeningVerified").count(), 1, "the owner should see the opening-balance verification control");
  assert.equal(await main.locator("#accountingAutoPosting").count(), 1, "the owner should see the automatic-posting control");
  await main.getByRole("button", { name: "New journal" }).click();
  await main.locator("#journalDescription").fill("Offline test journal");
  await main.locator("#journalDate").fill("2026-12-08");
  const offlineRows = main.locator("#journalLines [data-journal-line]");
  await offlineRows.nth(0).locator(".journal-debit").fill("25");
  await offlineRows.nth(1).locator(".journal-credit").fill("25");
  const offlineSubmitState = await page.evaluate(async () => {
    const before = { offline: state.offlineMode, online: navigator.onLine, description: document.getElementById("journalDescription")?.value, date: document.getElementById("journalDate")?.value, rows: [...document.querySelectorAll("#journalLines [data-journal-line]")].map(row => ({ account: row.querySelector(".journal-account")?.value, debit: row.querySelector(".journal-debit")?.value, credit: row.querySelector(".journal-credit")?.value })) };
    await submitAccountingJournal();
    return { before, after: state.offlineMode, queued: (await readAllOfflineActions()).filter(x => x.action === "postManualJournal").length };
  });
  console.log("OFFLINE ACCOUNTING TEST", JSON.stringify(offlineSubmitState));
  assert.match(await page.locator("#toast").innerText(), /pending sync and is NOT posted/, "offline journal must be clearly marked pending");
  assert.equal(await page.evaluate(async () => (await readAllOfflineActions()).filter(x => x.action === "postManualJournal").length), 1, "offline journal must be stored in the durable outbox");

  // Reconnection run: suppress the automatic online-login listener in this isolated
  // fixture, then reconnect and explicitly exercise the real outbox synchronizer.
  await page.evaluate(() => { window.__savedTestToken=state.token; state.token=""; });
  await context.setOffline(false);
  await page.evaluate(async () => {
    state.token=window.__savedTestToken;
    state.offlineMode = false;
    window.__accountingServerCalls = 0;
    window.callServer = async (action, payload) => {
      if (action === "postManualJournal") { window.__accountingServerCalls++; return { success: true, duplicate: false }; }
      if (action === "getAccountingReport") return { success: true, report: payload.report, from: "2026-01-01", to: "2026-12-08", accounts: state.accountingReport.accounts, entries: [], totals: {}, netProfit: 0 };
      if (action === "saveAccountingSettings") return { success: true, settings: { openingBalancesVerified: true, automaticPostingEnabled: true } };
      if (action === "getAccountingSettings") return { success: true, settings: { openingBalancesVerified: true, automaticPostingEnabled: true }, exceptions: [] };
      throw new Error("Unexpected sync action: " + action);
    };
    await syncOfflineActions();
  });
  assert.equal(await page.evaluate(() => window.__accountingServerCalls), 1, "reconnection must post the queued journal exactly once");
  assert.equal(await page.evaluate(async () => (await readAllOfflineActions()).filter(x => x.action === "postManualJournal").length), 0, "confirmed journal must be removed from the pending queue");
  await main.locator("#accountingOpeningVerified").check();
  await main.locator("#accountingAutoPosting").check();
  await main.getByRole("button", { name: "Save accounting setup" }).click();
  await page.waitForTimeout(50);
  assert.equal(await page.evaluate(() => state.accountingSettings.automaticPostingEnabled), true, "the owner accounting setup should save successfully");
  assert.deepEqual(errors, [], "offline accounting and reconnection must not cause browser exceptions");

  // Sales checkout: customer name is a first-class field, not hidden in the
  // collapsed extra-details disclosure. The explicit payment reveal animates,
  // while a fresh sale amount is rendered without a stage animation.
  await page.evaluate(() => { state.saleItems=[]; state.saleCustomerNameDraft=""; state.salePaymentDetailsVisible=false; state.currentPage="sale"; renderPage(); });
  await main.locator("#saleCustomerName").waitFor({state:"visible"});
  assert.equal(await main.locator("#saleCustomerName").evaluate(el=>el.closest("details")),null,
    "customer name must be visible outside the collapsed extra-details section");
  await main.locator("#saleCustomerName").fill("Jane Customer");
  assert.equal(await page.evaluate(()=>state.saleCustomerNameDraft),"Jane Customer",
    "customer name must be retained in the sale draft");

  await page.evaluate(() => {
    state.products=[{id:"bulk-product",name:"Bulk stock",sku:"BULK-1",qty:10000,price:1,cost:0,unit:"pcs"}];
    state.saleItems=[];state.selectedSaleProductId="bulk-product";
    document.getElementById("saleQuantity").value="9000";
    addSaleItem();
  });
  assert.equal(await page.evaluate(()=>state.saleItems[0]?.qty),9000,
    "a valid 9,000 quantity must be accepted when stock is 10,000");

  await page.evaluate(() => {
    state.saleItems=[{id:"p1",name:"Test Sugar",qty:1,price:100,originalPrice:100,discountAmount:0}];
    const box=document.createElement("div");box.id="localCustomerDisplay";document.getElementById("application").appendChild(box);
    syncCustomerDisplay();
  });
  await main.locator("#toggleSalePaymentDetails").click();
  await page.waitForTimeout(80);
  assert.ok(await page.locator("#localCustomerDisplay .payment-details-reveal").count()===1,
    "Show Payment Details must reveal the payment panel with the dedicated animation class");
  assert.equal(await page.locator("#localCustomerDisplay .payment-poster").evaluate(el=>getComputedStyle(el).animationName),
    "mfPaymentReveal","payment instructions should animate only when explicitly revealed");
  await page.evaluate(() => { state.salePaymentDetailsVisible=false; state.customerDisplayStage="amount"; syncCustomerDisplay(); });
  await page.waitForTimeout(40);
  assert.equal(await page.locator("#localCustomerDisplay .payment-poster").count(),0,
    "payment details should be hidden when the cashier turns the control off");
  await page.evaluate(() => {
    state.saleItems=[];state.saleCustomerNameDraft="";state.salePaymentDetailsVisible=false;
    document.getElementById("localCustomerDisplay")?.remove();syncCustomerDisplay();
  });

  // A network interruption after a server-side refund must not create a new
  // refund ID when the cashier retries the exact same request.
  await page.evaluate(() => {
    state.offlineMode=false;
    state.receiptCheckResult={verified:true,saleId:"sale-regression-1",currency:"KES",items:[{id:"sale-item-regression-1"}]};
    const box=document.createElement("div");box.className="receipt-refund-box";
    box.innerHTML='<input id="receiptRefundSelect_0" type="checkbox" checked><input id="receiptRefundQty_0" value="1"><input id="receiptRefundReason" value="Damaged item"><select id="receiptRefundMethod"><option value="Cash" selected>Cash</option></select><input id="receiptRefundRestock" type="checkbox"><button type="button">Confirm selected refund</button>';
    document.body.appendChild(box);
    window.__refundIds=[];
    window.callServer=async function(action,payload){if(action==="refundSale"){window.__refundIds.push(payload.clientTxId);throw new Error("Simulated connection interruption");}throw new Error("Unexpected refund test action: "+action);};
  });
  await page.evaluate(()=>submitReceiptRefund());
  await page.evaluate(()=>submitReceiptRefund());
  const refundIds=await page.evaluate(()=>window.__refundIds.slice());
  assert.equal(refundIds.length,2,"the test must attempt the same refund twice");
  assert.equal(refundIds[0],refundIds[1],"a retry after a network interruption must reuse the same refund id");
  await page.evaluate(()=>{document.querySelector(".receipt-refund-box")?.remove();state.receiptCheckResult=null;state.refundAttempt=null;state.offlineMode=true;});


  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => { state.currentPage = "sale"; renderPage(); });
  await main.locator("#saleProductSearch").waitFor({ state: "visible" });
  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    page: document.documentElement.scrollWidth,
    main: document.getElementById("mainContent").getBoundingClientRect().width
  }));
  assert.ok(dimensions.page <= dimensions.viewport + 2, "mobile page should not overflow horizontally: " + JSON.stringify(dimensions));
  const mobileNav = await page.evaluate(() => {
    const nav=document.querySelector("#navigation"),main=document.getElementById("mainContent");
    return {
      position:getComputedStyle(nav).position,
      width:nav.getBoundingClientRect().width,
      viewport:document.documentElement.clientWidth,
      navBottom:nav.getBoundingClientRect().bottom,
      mainTop:main.getBoundingClientRect().top,
      mainWidth:main.getBoundingClientRect().width
    };
  });
  assert.equal(mobileNav.position, "static", "mobile navigation must remain in page flow instead of covering content");
  assert.ok(mobileNav.width <= mobileNav.viewport, "mobile navigation must fit the viewport");
  assert.ok(mobileNav.mainWidth > 0 && mobileNav.navBottom <= mobileNav.mainTop + 1,
    "mobile navigation must sit above the workspace without covering it");
  await page.setViewportSize({ width: 320, height: 720 });
  await page.waitForTimeout(100);
  const narrow = await page.evaluate(() => ({ viewport:document.documentElement.clientWidth, page:document.documentElement.scrollWidth }));
  assert.ok(narrow.page <= narrow.viewport + 2, "320px phone layout must not create horizontal page overflow: " + JSON.stringify(narrow));

  // Test fluid resizing across narrow phones, foldables, tablets, laptops,
  // desktop monitors, short landscape displays and browser zoom-like widths.
  const viewportCases = [
    [280, 640], [320, 720], [350, 780], [360, 800], [375, 812],
    [390, 844], [430, 932], [540, 720], [600, 900], [720, 900],
    [768, 1024], [820, 1180], [900, 600], [1024, 768],
    [1100, 700], [1280, 720], [1440, 900], [1920, 1080],
    [844, 390], [915, 412], [1024, 480]
  ];
  for (const [width, height] of viewportCases) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(30);
    const layout = await page.evaluate(() => {
      const nav = document.getElementById("navigation");
      const main = document.getElementById("mainContent");
      const shell = document.querySelector("#application>.page-shell");
      const nr = nav?.getBoundingClientRect();
      return {
        viewport: document.documentElement.clientWidth,
        page: document.documentElement.scrollWidth,
        viewportHeight: window.innerHeight,
        main: main?.getBoundingClientRect().width || 0,
        shell: shell?.getBoundingClientRect().width || 0,
        navWidth: nr?.width || 0,
        navTop: nr?.top || 0,
        navBottom: nr?.bottom || 0,
        navPosition: nav ? getComputedStyle(nav).position : ""
      };
    });
    assert.ok(layout.page <= layout.viewport + 2,
      `responsive layout must not overflow at ${width}x${height}: ${JSON.stringify(layout)}`);
    assert.ok(layout.main > 0 && layout.shell > 0,
      `main workspace must remain visible at ${width}x${height}: ${JSON.stringify(layout)}`);
    assert.ok(layout.navWidth > 0 && layout.navWidth <= layout.viewport + 2,
      `navigation must fit the viewport at ${width}x${height}: ${JSON.stringify(layout)}`);
    if (layout.navPosition === "fixed" || layout.navPosition === "sticky") {
      assert.ok(layout.navBottom > 0 && layout.navTop < height + 2,
        `positioned navigation must intersect the visible height at ${width}x${height}: ${JSON.stringify(layout)}`);
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  assert.deepEqual(errors, [], "browser runtime errors: " + errors.join("; "));
  console.log("PASS: login screen, overview, sales, stock, expenses, sales history, staff, reports, accounting, Manu AI, mobile layout, no page errors.");
  await context.close();
} finally {
  await browser.close();
}
