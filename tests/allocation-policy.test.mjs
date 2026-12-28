import test from "node:test";
import assert from "node:assert/strict";
import { allocateWeeklyContribution } from "../src/allocation-policy.mjs";

test("unknown expenses conservatively send the full contribution to the reserve", () => {
  const result = allocateWeeklyContribution({
    weeklyContributionToman: 1_000_000,
    emergencyReserveBalanceToman: 0
  });

  assert.equal(result.phase, "reserve_building_under_one_month");
  assert.deepEqual(result.allocationToman, {
    emergency_reserve: 1_000_000,
    mofid_bourse_accumulation: 0,
    tabdeal_crypto_accumulation: 0
  });
  assert.equal(result.reserveCoverageMonthsAfterContribution, null);
  assert.equal(result.orderAuthorized, false);
});

test("one to three months of ring-fenced reserve changes the contribution split", () => {
  const result = allocateWeeklyContribution({
    weeklyContributionToman: 1_000_000,
    emergencyReserveBalanceToman: 15_000_000,
    monthlyEssentialExpensesToman: 10_000_000
  });

  assert.equal(result.phase, "reserve_between_one_and_three_months");
  assert.deepEqual(result.allocationToman, {
    emergency_reserve: 700_000,
    mofid_bourse_accumulation: 300_000,
    tabdeal_crypto_accumulation: 0
  });
});

test("three months or more of reserve moves to the growth-phase contribution split", () => {
  const result = allocateWeeklyContribution({
    weeklyContributionToman: 1_000_000,
    emergencyReserveBalanceToman: 30_000_000,
    monthlyEssentialExpensesToman: 10_000_000
  });

  assert.equal(result.phase, "reserve_at_least_three_months");
  assert.deepEqual(result.allocationToman, {
    emergency_reserve: 200_000,
    mofid_bourse_accumulation: 600_000,
    tabdeal_crypto_accumulation: 200_000
  });
});

test("20 percent drawdown pauses new risk contributions without auto-selling", () => {
  const result = allocateWeeklyContribution({
    weeklyContributionToman: 1_000_000,
    emergencyReserveBalanceToman: 30_000_000,
    monthlyEssentialExpensesToman: 10_000_000,
    portfolioDrawdownPct: 20
  });

  assert.equal(result.phase, "drawdown_protection");
  assert.deepEqual(result.allocationToman, {
    emergency_reserve: 1_000_000,
    mofid_bourse_accumulation: 0,
    tabdeal_crypto_accumulation: 0
  });
  assert.equal(result.deploymentStatus, "risk_contributions_paused");
  assert.equal(result.automaticOrdersEnabled, false);
});

test("good data alone is insufficient without a strategy passing qualification", () => {
  const result = allocateWeeklyContribution({
    weeklyContributionToman: 1_000_000,
    emergencyReserveBalanceToman: 20_000_000,
    monthlyEssentialExpensesToman: 10_000_000,
    marketDataReady: true,
    strategyQualified: false
  });

  assert.equal(result.investmentEvidenceReady, false);
  assert.equal(result.deploymentStatus, "waiting_for_data_and_strategy_validation");
  assert.equal(result.orderAuthorized, false);
});

test("all allocated buckets sum exactly to the weekly contribution", () => {
  for (const budget of [0, 1, 9_999, 10_000, 123_456, 500_000, 1_000_000, 1_234_567]) {
    const result = allocateWeeklyContribution({
      weeklyContributionToman: budget,
      emergencyReserveBalanceToman: 0
    });
    const sum = Object.values(result.allocationToman).reduce((total, value) => total + value, 0);
    assert.equal(sum, budget);
  }
});

test("invalid contribution and expense inputs are rejected", () => {
  assert.throws(() => allocateWeeklyContribution({ weeklyContributionToman: -1 }), TypeError);
  assert.throws(() => allocateWeeklyContribution({ weeklyContributionToman: 1.5 }), TypeError);
  assert.throws(() => allocateWeeklyContribution({
    weeklyContributionToman: 1_000_000,
    monthlyEssentialExpensesToman: 0
  }), TypeError);
});


test("crypto allocation is redirected to reserve when projected exposure exceeds 20 percent", () => {
  const result = allocateWeeklyContribution({
    weeklyContributionToman: 1_000_000,
    emergencyReserveBalanceToman: 30_000_000,
    monthlyEssentialExpensesToman: 10_000_000,
    currentInvestedAssetsToman: 300_000,
    currentCryptoAssetsToman: 100_000
  });

  assert.equal(result.cryptoCapApplied, true);
  assert.equal(result.allocationToman.tabdeal_crypto_accumulation, 0);
  assert.equal(result.allocationToman.emergency_reserve, 400_000);
  assert.ok(result.projectedCryptoShareBasisPoints <= 2_000);
});

test("strategy and market readiness do not bypass missing portfolio risk snapshots", () => {
  const result = allocateWeeklyContribution({
    weeklyContributionToman: 1_000_000,
    emergencyReserveBalanceToman: 10_000_000,
    monthlyEssentialExpensesToman: 10_000_000,
    portfolioDrawdownPct: 0,
    marketDataReady: true,
    strategyQualified: true
  });

  assert.equal(result.deploymentStatus, "waiting_for_portfolio_risk_and_exposure_snapshot");
  assert.equal(result.orderAuthorized, false);
});

test("an explicitly unknown reserve is not treated as an actual zero balance", () => {
  const result = allocateWeeklyContribution({
    weeklyContributionToman: 500_000,
    emergencyReserveBalanceToman: null,
    monthlyEssentialExpensesToman: 40_000_000,
    marketDataReady: true,
    strategyQualified: true,
    portfolioDrawdownPct: 0,
    currentInvestedAssetsToman: 0,
    currentCryptoAssetsToman: 0
  });

  assert.equal(result.emergencyReserveBalanceKnown, false);
  assert.equal(result.phase, "reserve_building_under_one_month");
  assert.deepEqual(result.allocationToman, {
    emergency_reserve: 500_000,
    mofid_bourse_accumulation: 0,
    tabdeal_crypto_accumulation: 0
  });
  assert.equal(result.emergencyReserveBalanceAfterContributionToman, null);
  assert.equal(result.reserveCoverageMonthsBeforeContribution, null);
  assert.equal(result.reserveCoverageMonthsAfterContribution, null);
  assert.equal(result.deploymentStatus, "waiting_for_reserve_reconciliation");
  assert.equal(result.orderAuthorized, false);
});

test("a verified zero reserve is distinct from an unknown reserve", () => {
  const result = allocateWeeklyContribution({
    weeklyContributionToman: 500_000,
    emergencyReserveBalanceToman: 0,
    monthlyEssentialExpensesToman: 40_000_000
  });

  assert.equal(result.emergencyReserveBalanceKnown, true);
  assert.equal(result.reserveCoverageMonthsBeforeContribution, 0);
  assert.equal(result.emergencyReserveBalanceAfterContributionToman, 500_000);
  assert.equal(result.reserveCoverageMonthsAfterContribution, 0.0125);
});
