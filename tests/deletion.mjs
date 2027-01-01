import test from "node:test";
import assert from "node:assert/strict";
import { removeAuthUser } from "../neon-functions/deleteaccount/index.mjs";

for (const [responses, expected] of [[[204], true], [[401], false], [[503, 404], true], [[500,500,500], false]]) {
  test("Auth deletion " + responses.join(", "), async () => {
    let calls = 0;
    const result = await removeAuthUser("mock", "mock", async () => {
      const status = responses[calls++];
      return { status, ok: status === 204 };
    });
    assert.equal(result, expected);
    assert.equal(calls, responses.length);
  });
}
