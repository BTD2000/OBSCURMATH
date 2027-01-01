import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("failed login cannot inherit an existing session", async () => {
  const source = readFileSync("neon-bootstrap.js", "utf8");
  const window = {};
  const failure = new Error("Rejected");
  const auth = {
    signIn: { email: async () => ({ error: failure }) },
    getSession: async () => ({ data: { user: { id: "previous" } } })
  };
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  await new AsyncFunction("window", "document", "location", "sdk",
    source.replace("await import(SDK_URL)", "sdk"))(
    window, { querySelectorAll: () => [] }, { hostname: "localhost" }, { createClient: () => ({ auth }) }
  );
  const result = await window.db.auth.signInWithPassword({});
  assert.equal(result.error, failure);
  assert.equal(result.data.user, null);
});

test("profile solutions load in two pages and keep the user filter", async () => {
  const source = readFileSync("solution-cards.js", "utf8");
  const rows = [];
  const button = { addEventListener: (_, fn) => { button.click = fn; } };
  const list = { after() {}, append: (...items) => rows.push(...items) };
  const document = {
    getElementById: id => id === "solutionList" ? list : {},
    createElement: () => button
  };
  const filters = [];
  const db = {
    from() { return this; }, select() { return this; }, order() { return this; },
    eq(key, value) { filters.push([key, value]); return this; },
    range(a, b) {
      return { count: 26, data: Array.from({ length: 26 }, (_, id) => ({ id })).slice(a, b + 1) };
    }
  };
  const show = new Function("db", "document", "typesetMath", "makeSolutionCard",
    source.slice(source.indexOf("async function showPublicSolutions")) + ";return showPublicSolutions"
  )(db, document, () => {}, row => row.id);
  await show({ id: "test" });
  assert.equal(rows.length, 25);
  await button.click();
  assert.equal(new Set(rows).size, 26);
  assert.equal(button.hidden, true);
  assert.deepEqual(filters, [["is_public", true], ["user_id", "test"], ["is_public", true], ["user_id", "test"]]);
});
