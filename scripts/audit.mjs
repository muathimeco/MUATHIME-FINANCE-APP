#!/usr/bin/env node
/**
 * Static safety checks for the Muathime migration workspace.
 * This intentionally does not pretend to test a live Supabase deployment.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";

const root = process.cwd();
const fail = (message) => { console.error(`FAIL: ${message}`); process.exitCode = 1; };
const pass = (message) => console.log(`PASS: ${message}`);

const htmlPath = join(root, "public/index.html");
const html = readFileSync(htmlPath, "utf8");
const inlineScripts = [...html.matchAll(/<script\\b([^>]*)>([\\s\\S]*?)<\\/script>/gi)]
  .filter((match) => !/\\bsrc\\s*=/.test(match[1]))
  .map((match) => match[2])
  .filter((source) => source.trim());

if (!inlineScripts.length) fail("No inline application scripts found.");
for (let i = 0; i < inlineScripts.length; i++) {
  try {
    new vm.Script(inlineScripts[i], { filename: `public/index.html:inline-script-${i + 1}` });
  } catch (error) {
    fail(`Inline JavaScript block ${i + 1} does not parse: ${error.message}`);
  }
}
if (process.exitCode !== 1) pass(`Parsed ${inlineScripts.length} inline JavaScript block(s).`);

try {
  JSON.parse(readFileSync(join(root, "migration/backend-inventory.json"), "utf8"));
  pass("Backend inventory is valid JSON.");
} catch (error) {
  fail(`Backend inventory is invalid JSON: ${error.message}`);
}

const publicRoot = join(root, "public");
function walk(directory) {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}
const suspicious = /(?:sb_secret_[A-Za-z0-9_-]{12,}|service_role\\s*[:=]|SUPABASE_SECRET_KEY\\s*[:=])/i;
for (const path of walk(publicRoot)) {
  const source = readFileSync(path, "utf8");
  if (suspicious.test(source)) fail(`Potential server credential found in public asset: ${path.slice(root.length + 1)}`);
}
if (process.exitCode !== 1) pass("No obvious Supabase server credentials found in public assets.");

const hasLegacyBridge = /google\\.script\\.run/.test(html);
const hasEdgeFunction = statSync(join(root, "supabase/functions"), { throwIfNoEntry: false })?.isDirectory()
  && (() => { try { statSync(join(root, "supabase/functions/muathime-api/index.ts")); return true; } catch { return false; } })();

if (hasLegacyBridge) console.warn("BLOCKER: public/index.html still depends on google.script.run.");
if (!hasEdgeFunction) console.warn("BLOCKER: supabase/functions/muathime-api/index.ts is not implemented.");
if (hasLegacyBridge || !hasEdgeFunction) {
  console.warn("Release readiness: NOT READY. Keep the existing Apps Script deployment as the production fallback.");
} else {
  pass("Frontend bridge and Edge Function files are present; live integration tests are still required.");
}
