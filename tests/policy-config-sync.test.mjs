import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { WEIGHTS } from "../src/allocation-policy.mjs";

test("public JSON policy weights match the executable allocation engine", async () => {
  const policy = JSON.parse(await readFile(
    new URL("../config/portfolio-policy.json", import.meta.url),
    "utf8"
  ));
  assert.equal(policy.policy_version, 4);
  assert.equal(
    policy.reserve.unknown_balance_policy,
    "allocate_new_contributions_to_reserve_but_keep_actual_balance_and_coverage_unknown_until_reconciled"
  );
  const expected = {
    reserve_building_under_one_month: { emergency_reserve: 10000, mofid_bourse_accumulation: 0, tabdeal_crypto_accumulation: 0 },
    reserve_between_one_and_three_months: { emergency_reserve: 7000, mofid_bourse_accumulation: 3000, tabdeal_crypto_accumulation: 0 },
    reserve_at_least_three_months: { emergency_reserve: 2000, mofid_bourse_accumulation: 6000, tabdeal_crypto_accumulation: 2000 },
    drawdown_protection: { emergency_reserve: 10000, mofid_bourse_accumulation: 0, tabdeal_crypto_accumulation: 0 }
  };
  assert.deepEqual(policy.contribution_weights_basis_points, expected);
  assert.deepEqual(
    Object.fromEntries(Object.entries(WEIGHTS).map(([phase, weights]) => [phase, {
      emergency_reserve: weights.emergency_reserve,
      mofid_bourse_accumulation: weights.mofid_bourse_accumulation,
      tabdeal_crypto_accumulation: weights.tabdeal_crypto_accumulation
    }])),
    expected
  );
});
