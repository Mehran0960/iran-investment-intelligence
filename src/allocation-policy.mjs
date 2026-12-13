const BASIS_POINTS = 10_000;

const WEIGHTS = Object.freeze({
  reserve_building_under_one_month: Object.freeze({
    emergency_reserve: 7_000,
    mofid_bourse_accumulation: 2_000,
    tabdeal_crypto_accumulation: 1_000
  }),
  reserve_between_one_and_three_months: Object.freeze({
    emergency_reserve: 4_000,
    mofid_bourse_accumulation: 4_500,
    tabdeal_crypto_accumulation: 1_500
  }),
  reserve_at_least_three_months: Object.freeze({
    emergency_reserve: 2_000,
    mofid_bourse_accumulation: 6_000,
    tabdeal_crypto_accumulation: 2_000
  }),
  drawdown_protection: Object.freeze({
    emergency_reserve: 10_000,
    mofid_bourse_accumulation: 0,
    tabdeal_crypto_accumulation: 0
  })
});

function assertNonNegativeInteger(value, name) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new TypeError(`${name} must be a non-negative safe integer`);
  }
}

function assertWeights(weights) {
  const total = Object.values(weights).reduce((sum, value) => sum + value, 0);
  if (total !== BASIS_POINTS) {
    throw new Error(`Allocation weights must total ${BASIS_POINTS} basis points`);
  }
}

/**
 * Distribute a contribution into accounting buckets only.
 * This function never places orders, moves funds, or chooses securities.
 */
export function allocateWeeklyContribution({
  weeklyContributionToman,
  emergencyReserveBalanceToman = 0,
  monthlyEssentialExpensesToman = null,
  portfolioDrawdownPct = 0,
  marketDataReady = false,
  strategyQualified = false,
  allocationStepToman = 10_000
}) {
  assertNonNegativeInteger(weeklyContributionToman, "weeklyContributionToman");
  assertNonNegativeInteger(emergencyReserveBalanceToman, "emergencyReserveBalanceToman");
  assertNonNegativeInteger(allocationStepToman, "allocationStepToman");

  if (allocationStepToman === 0) {
    throw new TypeError("allocationStepToman must be greater than zero");
  }

  if (
    monthlyEssentialExpensesToman !== null &&
    (!Number.isSafeInteger(monthlyEssentialExpensesToman) || monthlyEssentialExpensesToman <= 0)
  ) {
    throw new TypeError("monthlyEssentialExpensesToman must be null or a positive safe integer");
  }

  if (!Number.isFinite(portfolioDrawdownPct) || portfolioDrawdownPct < 0) {
    throw new TypeError("portfolioDrawdownPct must be a non-negative finite number");
  }

  const reserveCoverageMonths = monthlyEssentialExpensesToman === null
    ? null
    : emergencyReserveBalanceToman / monthlyEssentialExpensesToman;

  let phase;
  if (portfolioDrawdownPct >= 20) {
    phase = "drawdown_protection";
  } else if (reserveCoverageMonths === null || reserveCoverageMonths < 1) {
    phase = "reserve_building_under_one_month";
  } else if (reserveCoverageMonths < 3) {
    phase = "reserve_between_one_and_three_months";
  } else {
    phase = "reserve_at_least_three_months";
  }

  const weights = WEIGHTS[phase];
  assertWeights(weights);

  const raw = {};
  let assigned = 0;
  for (const [bucket, basisPoints] of Object.entries(weights)) {
    const proportional = Math.floor((weeklyContributionToman * basisPoints) / BASIS_POINTS);
    const rounded = Math.floor(proportional / allocationStepToman) * allocationStepToman;
    raw[bucket] = rounded;
    assigned += rounded;
  }

  // Put rounding remainder in the emergency reserve, never in a risk bucket.
  raw.emergency_reserve += weeklyContributionToman - assigned;

  const investmentEvidenceReady = marketDataReady === true && strategyQualified === true;
  const reserveBalanceAfterContribution =
    emergencyReserveBalanceToman + raw.emergency_reserve;
  const coverageAfterContribution = monthlyEssentialExpensesToman === null
    ? null
    : reserveBalanceAfterContribution / monthlyEssentialExpensesToman;

  let deploymentStatus = "accumulate_only";
  if (portfolioDrawdownPct >= 20) {
    deploymentStatus = "risk_contributions_paused";
  } else if (
    coverageAfterContribution !== null &&
    coverageAfterContribution >= 1 &&
    investmentEvidenceReady
  ) {
    deploymentStatus = "eligible_for_separate_manual_review";
  } else if (!investmentEvidenceReady) {
    deploymentStatus = "waiting_for_data_and_strategy_validation";
  }

  return Object.freeze({
    phase,
    weeklyContributionToman,
    weightsBasisPoints: weights,
    allocationToman: Object.freeze(raw),
    emergencyReserveBalanceAfterContributionToman: reserveBalanceAfterContribution,
    reserveCoverageMonthsBeforeContribution: reserveCoverageMonths,
    reserveCoverageMonthsAfterContribution: coverageAfterContribution,
    investmentEvidenceReady,
    deploymentStatus,
    automaticTransfersEnabled: false,
    automaticOrdersEnabled: false,
    liveTradingEnabled: false,
    orderAuthorized: false
  });
}

export { WEIGHTS };
