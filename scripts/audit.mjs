#!/usr/bin/env node
/**
 * Static safety checks for the Muathime migration workspace.
 * This does not claim to test a live Supabase deployment.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";

const root = process.cwd();
let failed = false;
const fail = (message) => { failed = true; console.error(`FAIL: ${message}`); };
const pass = (message) => console.log(`PASS: ${message}`);

const html = readFileSync(join(root, "public/index.html"), "utf8");
const inlineScripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
  .filter((match) => !/\bsrc\s*=/.test(match[1]))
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
if (inlineScripts.length && !failed) pass(`Parsed ${inlineScripts.length} inline JavaScript block(s).`);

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
const suspicious = /(?:sb_secret_[A-Za-z0-9_-]{12,}|service_role\s*[:=]|SUPABASE_SECRET_KEY\s*[:=])/i;
for (const path of walk(publicRoot)) {
  if (suspicious.test(readFileSync(path, "utf8"))) {
    fail(`Potential server credential found in public asset: ${path.slice(root.length + 1)}`);
  }
}
if (!failed) pass("No obvious Supabase server credentials found in public assets.");

const hasLegacyBridge = /google\.script\.run/.test(html);
let hasEdgeFunction = false;
try {
  statSync(join(root, "supabase/functions/muathime-api/index.ts"));
  hasEdgeFunction = true;
} catch { /* Missing backend is a release blocker, not a script crash. */ }

if (hasLegacyBridge) console.warn("BLOCKER: public/index.html still depends on google.script.run.");
if (!hasEdgeFunction) console.warn("BLOCKER: supabase/functions/muathime-api/index.ts is not implemented.");
if (hasLegacyBridge || !hasEdgeFunction) {
  console.warn("Release readiness: NOT READY. Keep the existing Apps Script deployment as the production fallback.");
} else {
  pass("Required frontend/backend source files are present; live integration tests are still required.");
}
if (failed) process.exitCode = 1;
