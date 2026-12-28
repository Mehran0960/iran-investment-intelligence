const BASIS_POINTS = 10_000;
const MAX_CRYPTO_SHARE_BPS = 2_000;
const DRAWDOWN_PAUSE_PCT = 20;

const WEIGHTS = Object.freeze({
  reserve_building_under_one_month: Object.freeze({
    emergency_reserve: 10_000,
    mofid_bourse_accumulation: 0,
    tabdeal_crypto_accumulation: 0
  }),
  reserve_between_one_and_three_months: Object.freeze({
    emergency_reserve: 7_000,
    mofid_bourse_accumulation: 3_000,
    tabdeal_crypto_accumulation: 0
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
  emergencyReserveBalanceToman = null,
  monthlyEssentialExpensesToman = null,
  portfolioDrawdownPct = null,
  currentInvestedAssetsToman = null,
  currentCryptoAssetsToman = null,
  marketDataReady = false,
  strategyQualified = false,
  allocationStepToman = 10_000
}) {
  assertNonNegativeInteger(weeklyContributionToman, "weeklyContributionToman");
  const emergencyReserveBalanceKnown = emergencyReserveBalanceToman !== null;
  if (emergencyReserveBalanceKnown) {
    assertNonNegativeInteger(emergencyReserveBalanceToman, "emergencyReserveBalanceToman");
  }
  const verifiedEmergencyReserveBalanceToman = emergencyReserveBalanceKnown
    ? emergencyReserveBalanceToman
    : 0;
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

  if (
    portfolioDrawdownPct !== null &&
    (!Number.isFinite(portfolioDrawdownPct) || portfolioDrawdownPct < 0)
  ) {
    throw new TypeError("portfolioDrawdownPct must be null or a non-negative finite number");
  }

  const exposureInputsProvided =
    currentInvestedAssetsToman !== null || currentCryptoAssetsToman !== null;
  if (exposureInputsProvided) {
    assertNonNegativeInteger(currentInvestedAssetsToman, "currentInvestedAssetsToman");
    assertNonNegativeInteger(currentCryptoAssetsToman, "currentCryptoAssetsToman");
    if (currentCryptoAssetsToman > currentInvestedAssetsToman) {
      throw new RangeError("currentCryptoAssetsToman cannot exceed currentInvestedAssetsToman");
    }
  }

  const reserveCoverageMonths = !emergencyReserveBalanceKnown || monthlyEssentialExpensesToman === null
    ? null
    : verifiedEmergencyReserveBalanceToman / monthlyEssentialExpensesToman;

  let phase;
  if (portfolioDrawdownPct !== null && portfolioDrawdownPct >= DRAWDOWN_PAUSE_PCT) {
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

  const allocation = {};
  let assigned = 0;
  for (const [bucket, basisPoints] of Object.entries(weights)) {
    const proportional = Math.floor((weeklyContributionToman * basisPoints) / BASIS_POINTS);
    const rounded = Math.floor(proportional / allocationStepToman) * allocationStepToman;
    allocation[bucket] = rounded;
    assigned += rounded;
  }

  // Put rounding remainder in the emergency reserve, never in a risk bucket.
  allocation.emergency_reserve += weeklyContributionToman - assigned;

  let cryptoCapApplied = false;
  let projectedCryptoShareBps = null;
  if (exposureInputsProvided) {
    const projectedInvested = currentInvestedAssetsToman +
      allocation.mofid_bourse_accumulation +
      allocation.tabdeal_crypto_accumulation;
    const projectedCrypto = currentCryptoAssetsToman +
      allocation.tabdeal_crypto_accumulation;
    projectedCryptoShareBps = projectedInvested === 0
      ? 0
      : Math.round((projectedCrypto * BASIS_POINTS) / projectedInvested);

    if (projectedCryptoShareBps > MAX_CRYPTO_SHARE_BPS) {
      allocation.emergency_reserve += allocation.tabdeal_crypto_accumulation;
      allocation.tabdeal_crypto_accumulation = 0;
      cryptoCapApplied = true;
      projectedCryptoShareBps = projectedInvested === 0
        ? 0
        : Math.round((currentCryptoAssetsToman * BASIS_POINTS) /
          (currentInvestedAssetsToman + allocation.mofid_bourse_accumulation));
    }
  }

  const investmentEvidenceReady = marketDataReady === true && strategyQualified === true;
  const reserveBalanceAfterContribution = emergencyReserveBalanceKnown
    ? verifiedEmergencyReserveBalanceToman + allocation.emergency_reserve
    : null;
  const coverageAfterContribution =
    !emergencyReserveBalanceKnown || monthlyEssentialExpensesToman === null
      ? null
      : reserveBalanceAfterContribution / monthlyEssentialExpensesToman;

  let deploymentStatus = "accumulate_only";
  if (portfolioDrawdownPct !== null && portfolioDrawdownPct >= DRAWDOWN_PAUSE_PCT) {
    deploymentStatus = "risk_contributions_paused";
  } else if (!emergencyReserveBalanceKnown) {
    deploymentStatus = "waiting_for_reserve_reconciliation";
  } else if (!investmentEvidenceReady) {
    deploymentStatus = "waiting_for_data_and_strategy_validation";
  } else if (portfolioDrawdownPct === null || !exposureInputsProvided) {
    deploymentStatus = "waiting_for_portfolio_risk_and_exposure_snapshot";
  } else if (coverageAfterContribution === null || coverageAfterContribution < 1) {
    deploymentStatus = "emergency_reserve_below_minimum";
  } else {
    deploymentStatus = "eligible_for_separate_manual_review";
  }

  return Object.freeze({
    phase,
    weeklyContributionToman,
    weightsBasisPoints: weights,
    allocationToman: Object.freeze(allocation),
    emergencyReserveBalanceKnown,
    emergencyReserveBalanceAfterContributionToman: reserveBalanceAfterContribution,
    reserveCoverageMonthsBeforeContribution: reserveCoverageMonths,
    reserveCoverageMonthsAfterContribution: coverageAfterContribution,
    investmentEvidenceReady,
    portfolioExposureSnapshotProvided: exposureInputsProvided,
    projectedCryptoShareBasisPoints: projectedCryptoShareBps,
    cryptoCapApplied,
    deploymentStatus,
    automaticTransfersEnabled: false,
    automaticOrdersEnabled: false,
    liveTradingEnabled: false,
    orderAuthorized: false
  });
}

export { WEIGHTS, MAX_CRYPTO_SHARE_BPS, DRAWDOWN_PAUSE_PCT };
