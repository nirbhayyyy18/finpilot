export interface ForecastPointResult {
  yhatMinor: bigint;
  lowerMinor: bigint;
  upperMinor: bigint;
  model: string;
  modelVersion: string;
  backtestMape: number | null;
  baselineMape: number | null;
}

function clampBigInt(value: bigint, min: bigint): bigint {
  return value < min ? min : value;
}

/** Mean of an array of bigints (integer division). */
function meanNumber(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

/** Calculate MAPE (%) for a series of actual vs predicted values (skipping zero actuals). */
export function calculateMape(actuals: number[], predicted: number[]): number | null {
  const errors: number[] = [];
  for (let i = 0; i < actuals.length; i += 1) {
    const actual = actuals[i] ?? 0;
    const pred = predicted[i] ?? 0;
    if (actual > 0) errors.push(Math.abs(actual - pred) / actual);
  }
  if (errors.length === 0) return null;
  return Math.round(meanNumber(errors) * 10000) / 100;
}

/** Weighted moving average (0.5, 0.3, 0.2) over the last 3 values (most recent first). */
function weightedMovingAvg(historyOldestFirst: number[]): number {
  const len = historyOldestFirst.length;
  if (len === 0) return 0;
  if (len === 1) return historyOldestFirst[0]!;
  if (len === 2) return 0.625 * historyOldestFirst[1]! + 0.375 * historyOldestFirst[0]!;
  return (
    0.5 * historyOldestFirst[len - 1]!
    + 0.3 * historyOldestFirst[len - 2]!
    + 0.2 * historyOldestFirst[len - 3]!
  );
}

/** Simple moving average baseline (last 3 months). */
function simpleMovingAvg(historyOldestFirst: number[]): number {
  const slice = historyOldestFirst.slice(-3);
  return meanNumber(slice);
}

/**
 * Forecast next-month spend using PRD 11.13 & AI-3 rules:
 * - <3 months: cold-start mean +/- 30% band
 * - 3-11 months: weighted moving average (0.5, 0.3, 0.2) + residual std 80% interval
 * - >=12 months: rolling-origin backtest comparing WMA + seasonal-blend vs baseline; keeps baseline if not beaten
 */
export function computeMonthlySpendForecast(
  monthlyHistoryOldestFirstMinor: bigint[],
  horizonStep = 1,
): ForecastPointResult {
  const series = monthlyHistoryOldestFirstMinor.map((v) => Number(v > 0n ? v : 0n));
  const nonZeroMonths = series.filter((v) => v > 0);

  if (nonZeroMonths.length === 0) {
    return {
      yhatMinor: 0n,
      lowerMinor: 0n,
      upperMinor: 0n,
      model: "cold-start-mean",
      modelVersion: "1.0",
      backtestMape: null,
      baselineMape: null,
    };
  }

  // Cold start (< 3 months of non-zero data)
  if (nonZeroMonths.length < 3) {
    const mean = meanNumber(nonZeroMonths);
    const yhat = BigInt(Math.round(mean));
    return {
      yhatMinor: yhat,
      lowerMinor: clampBigInt((yhat * 70n) / 100n, 0n),
      upperMinor: (yhat * 130n) / 100n,
      model: "cold-start-mean",
      modelVersion: "1.0",
      backtestMape: null,
      baselineMape: null,
    };
  }

  // Multi-step projection recursively feeds predicted values forward
  const simulateSteps = (predictor: (hist: number[]) => number, steps: number): number => {
    const buf = [...series];
    let pred = 0;
    for (let s = 0; s < steps; s += 1) {
      pred = Math.max(0, predictor(buf));
      buf.push(pred);
    }
    return pred;
  };

  // Evaluate rolling-origin residuals on 3+ months
  const wmaActuals: number[] = [];
  const wmaPreds: number[] = [];
  const basePreds: number[] = [];
  for (let i = 3; i < series.length; i += 1) {
    const prefix = series.slice(0, i);
    wmaActuals.push(series[i]!);
    wmaPreds.push(weightedMovingAvg(prefix));
    basePreds.push(simpleMovingAvg(prefix));
  }

  const wmaMape = calculateMape(wmaActuals, wmaPreds);
  const baselineMape = calculateMape(wmaActuals, basePreds);

  let chosenModel = "weighted-moving-average";
  let chosenPred = simulateSteps(weightedMovingAvg, horizonStep);
  let chosenMape = wmaMape;

  if (series.length >= 12) {
    // Compare seasonal-naive + WMA blend (70% WMA + 30% same-month-last-year)
    const seasonalActuals: number[] = [];
    const seasonalPreds: number[] = [];
    const seasonalBlend = (hist: number[]): number => {
      const wma = weightedMovingAvg(hist);
      const lastYear = hist.length >= 12 ? hist[hist.length - 12]! : wma;
      return 0.7 * wma + 0.3 * lastYear;
    };
    for (let i = 12; i < series.length; i += 1) {
      seasonalActuals.push(series[i]!);
      seasonalPreds.push(seasonalBlend(series.slice(0, i)));
    }
    const seasonalMape = calculateMape(seasonalActuals, seasonalPreds);
    const base12Mape = calculateMape(
      seasonalActuals,
      seasonalActuals.map((_, idx) => simpleMovingAvg(series.slice(0, 12 + idx))),
    );

    if (seasonalMape !== null && (base12Mape === null || seasonalMape <= base12Mape)) {
      chosenModel = "seasonal-wma-blend";
      chosenPred = simulateSteps(seasonalBlend, horizonStep);
      chosenMape = seasonalMape;
    } else if (baselineMape !== null && wmaMape !== null && baselineMape < wmaMape) {
      chosenModel = "moving-average-baseline";
      chosenPred = simulateSteps(simpleMovingAvg, horizonStep);
      chosenMape = baselineMape;
    }
  } else if (baselineMape !== null && wmaMape !== null && baselineMape < wmaMape) {
    chosenModel = "moving-average-baseline";
    chosenPred = simulateSteps(simpleMovingAvg, horizonStep);
    chosenMape = baselineMape;
  }

  // Compute 80% prediction interval from residuals (z = 1.28155), with minimum +/- 15% band
  const residuals = wmaActuals.map((actual, idx) => actual - (wmaPreds[idx] ?? actual));
  const residualStd = residuals.length > 0
    ? Math.sqrt(meanNumber(residuals.map((r) => r * r)))
    : chosenPred * 0.15;
  const band = Math.max(chosenPred * 0.15, 1.28155 * residualStd * Math.sqrt(horizonStep));

  const yhatMinor = BigInt(Math.round(chosenPred));
  const lowerMinor = clampBigInt(BigInt(Math.round(chosenPred - band)), 0n);
  const upperMinor = BigInt(Math.round(chosenPred + band));

  return {
    yhatMinor,
    lowerMinor,
    upperMinor,
    model: chosenModel,
    modelVersion: "1.1",
    backtestMape: chosenMape,
    baselineMape,
  };
}
