/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  ActivityRecord,
  ActivityStreakConfig,
  ActivityTypeConfig,
  ConsumptionRecord,
  ConsumptionTypeConfig,
  IntensityLevel,
  LedgerTransaction,
  PointsEngineSettings,
  RoundingRule,
  StreakThreshold,
} from '../types';

export const DEFAULT_ACTIVITY_TYPES: ActivityTypeConfig[] = [
  {
    id: 'running',
    name: 'Running',
    description: 'Outdoor road or trail running',
    iconName: 'Activity',
    category: 'cardio',
    enabled: true,
    earnsPoints: true,
    calculationMethod: 'duration',
    durationIntervalMinutes: 15,
    pointsPerDurationInterval: 30, // 30 pts per 15 mins (= 2 pts/min)
    durationRounding: 'proportional',
    hasIntensityMultiplier: true,
  },
  {
    id: 'walking',
    name: 'Brisk Walking',
    description: 'Paced walking outdoors or treadmill',
    iconName: 'Footprints',
    category: 'cardio',
    enabled: true,
    earnsPoints: true,
    calculationMethod: 'duration',
    durationIntervalMinutes: 30,
    pointsPerDurationInterval: 30, // 30 pts per 30 mins (= 1 pt/min)
    durationRounding: 'proportional',
    hasIntensityMultiplier: false,
  },
  {
    id: 'cycling',
    name: 'Cycling',
    description: 'Road cycling or stationary bike',
    iconName: 'Bike',
    category: 'cardio',
    enabled: true,
    earnsPoints: true,
    calculationMethod: 'duration',
    durationIntervalMinutes: 30,
    pointsPerDurationInterval: 45, // 45 pts per 30 mins (= 1.5 pts/min)
    durationRounding: 'proportional',
    hasIntensityMultiplier: true,
  },
  {
    id: 'pushups',
    name: 'Push-ups',
    description: 'Chest & core push-up sets',
    iconName: 'Dumbbell',
    category: 'strength',
    enabled: true,
    earnsPoints: true,
    calculationMethod: 'repetition',
    repetitionIntervalCount: 20,
    pointsPerRepetitionInterval: 10, // 10 pts per 20 reps
    repetitionRounding: 'proportional',
  },
  {
    id: 'squats',
    name: 'Bodyweight Squats',
    description: 'Lower body repetition sets',
    iconName: 'Flame',
    category: 'strength',
    enabled: true,
    earnsPoints: true,
    calculationMethod: 'repetition',
    repetitionIntervalCount: 25,
    pointsPerRepetitionInterval: 15, // 15 pts per 25 reps
    repetitionRounding: 'proportional',
  },
  {
    id: 'swimming',
    name: 'Swimming',
    description: 'Lap swimming in pool or open water',
    iconName: 'Waves',
    category: 'cardio',
    enabled: true,
    earnsPoints: true,
    calculationMethod: 'duration',
    durationIntervalMinutes: 15,
    pointsPerDurationInterval: 33, // 2.2 pts/min
    durationRounding: 'proportional',
    hasIntensityMultiplier: true,
  },
  {
    id: 'yoga',
    name: 'Yoga & Mobility',
    description: 'Stretching and mobility flow',
    iconName: 'Sparkles',
    category: 'flexibility',
    enabled: true,
    earnsPoints: true,
    calculationMethod: 'duration',
    durationIntervalMinutes: 20,
    pointsPerDurationInterval: 24, // 1.2 pts/min
    durationRounding: 'proportional',
    hasIntensityMultiplier: false,
  },
  {
    id: 'meditation',
    name: 'Daily Meditation',
    description: 'Mindfulness & breathwork session',
    iconName: 'Heart',
    category: 'mindfulness',
    enabled: true,
    earnsPoints: true,
    calculationMethod: 'fixed',
    fixedPoints: 15, // 15 points flat
  },
  {
    id: 'coldplunge',
    name: 'Cold Plunge / Shower',
    description: 'Deliberate cold exposure',
    iconName: 'Zap',
    category: 'mindfulness',
    enabled: true,
    earnsPoints: true,
    calculationMethod: 'fixed',
    fixedPoints: 20,
  },
];

export const DEFAULT_CONSUMPTION_TYPES: ConsumptionTypeConfig[] = [
  {
    id: 'cigarette',
    name: 'Cigarettes',
    description: 'Tobacco smoking',
    iconName: 'Cigarette',
    category: 'smoking',
    enabled: true,
    unitName: 'cigarette',
    chargingMethod: 'per_unit',
    pointsPerUnit: 10, // 10 pts per cigarette
    allowDecimals: true,
    maxQuantity: 100,
    hasBrandOrType: true,
    dailyLimit: 5,
  },
  {
    id: 'alcohol',
    name: 'Alcoholic Drink',
    description: 'Beer, wine, spirits or cocktails',
    iconName: 'Wine',
    category: 'alcohol',
    enabled: true,
    unitName: 'drink',
    chargingMethod: 'per_unit',
    pointsPerUnit: 15, // 15 Karma per drink
    allowDecimals: true,
    maxQuantity: 20,
    hasAlcoholDetails: true,
    weeklyLimit: 14,
  },
  {
    id: 'gaming',
    name: 'Video Gaming',
    description: 'Console or PC gaming sessions',
    iconName: 'Gamepad2',
    category: 'digital',
    enabled: true,
    unitName: 'minute',
    chargingMethod: 'per_interval',
    timeIntervalMinutes: 30,
    pointsPerTimeInterval: 5, // 5 pts per 30 minutes
    intervalRounding: 'proportional',
    allowDecimals: true,
    dailyLimit: 120, // max 120 min
  },
  {
    id: 'takeaway',
    name: 'Takeaway / Fast Food',
    description: 'Fast food orders or takeout deliveries',
    iconName: 'ShoppingBag',
    category: 'food',
    enabled: true,
    unitName: 'order',
    chargingMethod: 'fixed_cost',
    fixedCost: 20, // 20 pts per order
    allowDecimals: true,
    maxQuantity: 5,
    weeklyLimit: 2,
  },
];

export const DEFAULT_SETTINGS: PointsEngineSettings = {
  intensityMultipliers: {
    low: 0.8,
    moderate: 1.0,
    high: 1.3,
    vigorous: 1.6,
  },
  activityTypes: DEFAULT_ACTIVITY_TYPES,
  consumptionTypes: DEFAULT_CONSUMPTION_TYPES,
  bonusRules: {
    durationBonusThresholdMinutes: 45,
    durationBonusPoints: 10,
    dailyStreakBonusEnabled: true,
    dailyStreakBonusPoints: 5,
  },
};

/**
 * Rounds a number cleanly to up to 2 decimal places to avoid floating-point artifacts.
 */
export function roundTo2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Sorts timestamped ledger/activity/consumption records newest-first (descending chronological order),
 * without modifying or regenerating any timestamps, with deterministic tie-breaking on identical timestamps.
 */
export function sortByTimestampDesc<T extends { timestamp: string; createdAt?: string; id: string }>(
  items: T[]
): T[] {
  return [...items].sort((a, b) => {
    const aTime = Date.parse(a.timestamp);
    const bTime = Date.parse(b.timestamp);
    const aValid = !Number.isNaN(aTime);
    const bValid = !Number.isNaN(bTime);

    if (aValid && bValid && bTime !== aTime) {
      return bTime - aTime;
    }
    if (aValid !== bValid) {
      return bValid ? 1 : -1;
    }

    const aCreated = a.createdAt ? Date.parse(a.createdAt) : NaN;
    const bCreated = b.createdAt ? Date.parse(b.createdAt) : NaN;
    const aCreatedValid = !Number.isNaN(aCreated);
    const bCreatedValid = !Number.isNaN(bCreated);
    if (aCreatedValid && bCreatedValid && bCreated !== aCreated) {
      return bCreated - aCreated;
    }

    return b.id.localeCompare(a.id);
  });
}

/**
 * Applies rounding rules (proportional, round_down, round_nearest).
 */
export function applyRounding(value: number, rule: RoundingRule = 'proportional'): number {
  if (rule === 'round_down') {
    return Math.floor(value);
  }
  if (rule === 'round_nearest') {
    return Math.round(value);
  }
  return value; // proportional
}

/**
 * Converts a Date or timestamp string to local calendar date key (YYYY-MM-DD).
 */
export function toLocalDateKey(input: Date | string): string {
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Shifts a YYYY-MM-DD local date key by deltaDays using local noon to remain immune to DST switches.
 */
export function shiftLocalDateKey(dateKey: string, deltaDays: number): string {
  const parts = dateKey.split('-').map((p) => Number(p));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return '';
  const [y, m, d] = parts;
  const shifted = new Date(y, m - 1, d + deltaDays, 12, 0, 0);
  return toLocalDateKey(shifted);
}

/**
 * Validates an activity-specific streak configuration without silently coercing invalid values.
 * - Rejects multipliers below 1.0
 * - Rejects non-integer or < 1 minimum days
 * - Rejects duplicate day thresholds
 * - Requires at least one valid threshold when enabled is true
 */
export function validateStreakConfig(config?: ActivityStreakConfig): {
  valid: boolean;
  error?: string;
} {
  if (!config) return { valid: true };

  const thresholds = Array.isArray(config.thresholds) ? config.thresholds : [];
  if (config.enabled && thresholds.length === 0) {
    return {
      valid: false,
      error: 'At least one streak threshold is required when streak bonus is enabled.',
    };
  }

  const seenDays = new Set<number>();
  for (const t of thresholds) {
    const minDays = Number(t?.minDays);
    if (!Number.isFinite(minDays) || !Number.isInteger(minDays) || minDays < 1) {
      return {
        valid: false,
        error: 'Streak threshold minimum days must be a whole number >= 1.',
      };
    }
    const multiplier = Number(t?.multiplier);
    if (!Number.isFinite(multiplier) || multiplier < 1.0) {
      return {
        valid: false,
        error: 'Streak multiplier must be at least 1.0x.',
      };
    }
    if (seenDays.has(minDays)) {
      return {
        valid: false,
        error: `Duplicate streak threshold on Day ${minDays}. Each tier must start on a unique day.`,
      };
    }
    seenDays.add(minDays);
  }

  return { valid: true };
}

/**
 * Validates and sorts activity-specific streak thresholds ascending by minDays.
 */
export function normalizeStreakConfig(config?: ActivityStreakConfig): ActivityStreakConfig | undefined {
  if (!config) return undefined;
  const deduped = new Map<number, StreakThreshold>();
  for (const t of config.thresholds || []) {
    const rawMinDays = Number(t.minDays);
    const multiplier = Number(t.multiplier);
    if (
      Number.isFinite(rawMinDays) &&
      Number.isInteger(rawMinDays) &&
      rawMinDays >= 1 &&
      Number.isFinite(multiplier) &&
      multiplier >= 1.0
    ) {
      deduped.set(rawMinDays, {
        id: t.id || `st_${rawMinDays}`,
        minDays: rawMinDays,
        multiplier: roundTo2(multiplier),
      });
    }
  }
  const sorted = Array.from(deduped.values()).sort((a, b) => a.minDays - b.minDays);
  return {
    enabled: Boolean(config.enabled),
    thresholds: sorted,
  };
}

/**
 * Resolves the highest applicable streak threshold for a given consecutive-day streak count.
 * Multiple thresholds never stack; only the single highest threshold matching minDays <= streakDays applies.
 */
export function resolveStreakMultiplier(
  streakDays: number,
  streakConfig?: ActivityStreakConfig
): {
  multiplier: number;
  appliedThreshold?: StreakThreshold;
  nextThreshold?: StreakThreshold;
  daysToNextThreshold?: number;
  tierLabel?: string;
} {
  const normalized = normalizeStreakConfig(streakConfig);
  if (!normalized || !normalized.enabled) {
    return { multiplier: 1.0 };
  }

  const effectiveDays = Math.max(0, Math.floor(streakDays));
  let appliedThreshold: StreakThreshold | undefined;
  let nextThreshold: StreakThreshold | undefined;

  for (const t of normalized.thresholds) {
    if (effectiveDays >= t.minDays) {
      appliedThreshold = t;
    } else if (!nextThreshold) {
      nextThreshold = t;
    }
  }

  const multiplier = appliedThreshold ? appliedThreshold.multiplier : 1.0;
  const daysToNextThreshold =
    nextThreshold && effectiveDays >= 0
      ? Math.max(1, nextThreshold.minDays - effectiveDays)
      : undefined;
  const tierLabel =
    effectiveDays >= 1 ? `Day ${effectiveDays} · ${multiplier}x` : undefined;

  return {
    multiplier,
    appliedThreshold,
    nextThreshold,
    daysToNextThreshold,
    tierLabel,
  };
}

/**
 * Computes consecutive calendar-day streak count anchored on a target entry's recorded local calendar day.
 * - Independent per activity typeId
 * - Reversed transactions are excluded from active streak history
 * - Same-day entries share the same streak day count and tier without advancing >1/day
 * - Missing at least one calendar day resets streak to Day 1
 */
export function computeActivityStreakForTimestamp(params: {
  activityTypeId: string;
  timestamp: string;
  existingActivities: ActivityRecord[];
  excludeActivityId?: string;
  reversedActivityIds?: Set<string>;
}): {
  streakDays: number;
  dateKey: string;
  recordedOnSameDayCount: number;
  previousDateKey: string | null;
} {
  const targetDateKey = toLocalDateKey(params.timestamp);
  if (!targetDateKey) {
    return {
      streakDays: 1,
      dateKey: '',
      recordedOnSameDayCount: 0,
      previousDateKey: null,
    };
  }

  const daySet = new Set<string>();
  let recordedOnSameDayCount = 0;

  for (const act of params.existingActivities) {
    if (act.typeId !== params.activityTypeId) continue;
    if (params.excludeActivityId && act.id === params.excludeActivityId) continue;
    if (params.reversedActivityIds && params.reversedActivityIds.has(act.id)) continue;

    const actDay = toLocalDateKey(act.timestamp);
    if (!actDay) continue;
    daySet.add(actDay);
    if (actDay === targetDateKey) {
      recordedOnSameDayCount += 1;
    }
  }

  let streakDays = 1;
  let cursor = shiftLocalDateKey(targetDateKey, -1);
  let previousDateKey: string | null = daySet.has(cursor) ? cursor : null;

  while (cursor && daySet.has(cursor)) {
    streakDays += 1;
    cursor = shiftLocalDateKey(cursor, -1);
  }

  return {
    streakDays,
    dateKey: targetDateKey,
    recordedOnSameDayCount,
    previousDateKey,
  };
}

export interface ActivityStreakSummary {
  activityTypeId: string;
  enabled: boolean;
  currentStreakDays: number;
  longestStreakDays: number;
  isLoggedToday: boolean;
  atRiskToday: boolean;
  streakIfLoggedToday: number;
  currentMultiplier: number;
  ifLoggedTodayMultiplier: number;
  ifLoggedTodayTierLabel?: string;
  appliedThreshold?: StreakThreshold;
  nextThreshold?: StreakThreshold;
  daysToNextThreshold?: number;
  totalUniqueDays: number;
}

/**
 * Computes current live streak status, next tier, days remaining, and longest streak for an activity type.
 */
export function getActivityStreakSummary(params: {
  activityConfig: ActivityTypeConfig;
  existingActivities: ActivityRecord[];
  reversedActivityIds?: Set<string>;
  referenceDate?: Date;
}): ActivityStreakSummary {
  const refDate = params.referenceDate || new Date();
  const todayKey = toLocalDateKey(refDate);
  const yesterdayKey = shiftLocalDateKey(todayKey, -1);
  const normalized = normalizeStreakConfig(params.activityConfig.streakConfig);
  const enabled = Boolean(normalized?.enabled);

  const daySet = new Set<string>();
  for (const act of params.existingActivities) {
    if (act.typeId !== params.activityConfig.id) continue;
    if (params.reversedActivityIds && params.reversedActivityIds.has(act.id)) continue;
    const key = toLocalDateKey(act.timestamp);
    if (key) daySet.add(key);
  }

  const isLoggedToday = Boolean(todayKey && daySet.has(todayKey));
  const hasYesterday = Boolean(yesterdayKey && daySet.has(yesterdayKey));

  let currentStreakDays = 0;
  if (isLoggedToday) {
    currentStreakDays = 1;
    let cursor = shiftLocalDateKey(todayKey, -1);
    while (cursor && daySet.has(cursor)) {
      currentStreakDays += 1;
      cursor = shiftLocalDateKey(cursor, -1);
    }
  } else if (hasYesterday) {
    currentStreakDays = 1;
    let cursor = shiftLocalDateKey(yesterdayKey, -1);
    while (cursor && daySet.has(cursor)) {
      currentStreakDays += 1;
      cursor = shiftLocalDateKey(cursor, -1);
    }
  }

  // Compute longest consecutive streak across all history
  let longestStreakDays = 0;
  const sortedDays = Array.from(daySet).sort();
  let run = 0;
  let prevDay = '';
  for (const day of sortedDays) {
    if (prevDay && shiftLocalDateKey(prevDay, 1) === day) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > longestStreakDays) longestStreakDays = run;
    prevDay = day;
  }

  const atRiskToday = !isLoggedToday && currentStreakDays > 0;
  const streakIfLoggedToday = isLoggedToday ? Math.max(1, currentStreakDays) : currentStreakDays + 1;

  const currentResolved = resolveStreakMultiplier(
    currentStreakDays > 0 ? currentStreakDays : 1,
    normalized
  );
  const todayResolved = resolveStreakMultiplier(streakIfLoggedToday, normalized);

  const effectiveCurrentMultiplier = currentStreakDays > 0 ? currentResolved.multiplier : 1.0;
  const referenceStreakForNext = currentStreakDays > 0 ? currentStreakDays : 0;
  const nextResolution = resolveStreakMultiplier(referenceStreakForNext, normalized);

  return {
    activityTypeId: params.activityConfig.id,
    enabled,
    currentStreakDays,
    longestStreakDays,
    isLoggedToday,
    atRiskToday,
    streakIfLoggedToday,
    currentMultiplier: effectiveCurrentMultiplier,
    ifLoggedTodayMultiplier: todayResolved.multiplier,
    ifLoggedTodayTierLabel: todayResolved.tierLabel,
    appliedThreshold: currentStreakDays > 0 ? currentResolved.appliedThreshold : undefined,
    nextThreshold: nextResolution.nextThreshold,
    daysToNextThreshold: nextResolution.daysToNextThreshold,
    totalUniqueDays: daySet.size,
  };
}

/**
 * Calculates activity Karma based on the activity's configured calculation method
 * and optional per-activity streak context.
 */
export function calculateActivityPoints(
  activityConfig: ActivityTypeConfig,
  params: {
    durationMinutes?: number;
    repetitions?: number;
    intensity?: IntensityLevel;
  },
  settings: PointsEngineSettings = DEFAULT_SETTINGS,
  streakContext?: {
    streakDays: number;
  }
): {
  basePoints: number;
  durationBonus: number;
  basePointsBeforeStreak: number;
  streakDays?: number;
  streakMultiplier: number;
  streakBonusPoints: number;
  streakTierLabel?: string;
  thresholdMinDays?: number;
  totalPoints: number;
  breakdown: string;
} {
  if (!activityConfig.earnsPoints) {
    return {
      basePoints: 0,
      durationBonus: 0,
      basePointsBeforeStreak: 0,
      streakMultiplier: 1.0,
      streakBonusPoints: 0,
      totalPoints: 0,
      breakdown: `${activityConfig.name} (Karma earning disabled)`,
    };
  }

  let basePoints = 0;
  let durationBonus = 0;
  let baseBreakdown = '';

  // Method 1: Fixed reward
  if (activityConfig.calculationMethod === 'fixed') {
    const fixedPts = activityConfig.fixedPoints ?? 0;
    basePoints = fixedPts;
    baseBreakdown = `Fixed reward: ${fixedPts} Karma`;
  } else if (activityConfig.calculationMethod === 'repetition') {
    // Method 2: Repetition-based
    const reps = params.repetitions ?? 0;
    if (reps <= 0) {
      return {
        basePoints: 0,
        durationBonus: 0,
        basePointsBeforeStreak: 0,
        streakMultiplier: 1.0,
        streakBonusPoints: 0,
        totalPoints: 0,
        breakdown: '0 repetitions',
      };
    }

    const intervalCount = activityConfig.repetitionIntervalCount || 1;
    const pointsPerInterval = activityConfig.pointsPerRepetitionInterval || 0;
    const intervals = reps / intervalCount;
    const effectiveIntervals = applyRounding(intervals, activityConfig.repetitionRounding || 'proportional');

    basePoints = Math.round(effectiveIntervals * pointsPerInterval * 10) / 10;
    baseBreakdown = `${reps} reps (${pointsPerInterval} Karma per ${intervalCount} reps, ${activityConfig.repetitionRounding || 'proportional'})`;
  } else {
    // Method 3: Duration-based
    const duration = params.durationMinutes ?? 0;
    if (duration <= 0) {
      return {
        basePoints: 0,
        durationBonus: 0,
        basePointsBeforeStreak: 0,
        streakMultiplier: 1.0,
        streakBonusPoints: 0,
        totalPoints: 0,
        breakdown: '0 minutes',
      };
    }

    const intervalMinutes = activityConfig.durationIntervalMinutes || 1;
    const pointsPerInterval = activityConfig.pointsPerDurationInterval || 0;
    const intervals = duration / intervalMinutes;
    const effectiveIntervals = applyRounding(intervals, activityConfig.durationRounding || 'proportional');

    const intensityMultiplier =
      activityConfig.hasIntensityMultiplier && params.intensity
        ? settings.intensityMultipliers[params.intensity] ?? 1.0
        : 1.0;

    const rawBasePoints = effectiveIntervals * pointsPerInterval * intensityMultiplier;
    basePoints = Math.round(rawBasePoints * 10) / 10;

    if (
      settings.bonusRules.durationBonusThresholdMinutes > 0 &&
      duration >= settings.bonusRules.durationBonusThresholdMinutes
    ) {
      durationBonus = settings.bonusRules.durationBonusPoints;
    }

    baseBreakdown = `${duration}m (${pointsPerInterval} Karma / ${intervalMinutes}m, ${activityConfig.durationRounding || 'proportional'})${
      intensityMultiplier !== 1.0 ? ` × ${intensityMultiplier}x` : ''
    }${durationBonus > 0 ? ` + ${durationBonus} Karma milestone` : ''}`;
  }

  const basePointsBeforeStreak = Math.round((basePoints + durationBonus) * 10) / 10;

  let streakMultiplier = 1.0;
  let streakTierLabel: string | undefined;
  let thresholdMinDays: number | undefined;
  let streakDays: number | undefined;

  if (activityConfig.streakConfig?.enabled && streakContext && streakContext.streakDays >= 1) {
    streakDays = streakContext.streakDays;
    const resolved = resolveStreakMultiplier(streakContext.streakDays, activityConfig.streakConfig);
    streakMultiplier = resolved.multiplier;
    streakTierLabel = resolved.tierLabel;
    thresholdMinDays = resolved.appliedThreshold?.minDays;
  }

  const totalPoints = Math.round(basePointsBeforeStreak * streakMultiplier * 10) / 10;
  const streakBonusPoints = Math.round((totalPoints - basePointsBeforeStreak) * 10) / 10;

  const breakdown =
    streakDays !== undefined && streakMultiplier !== 1.0
      ? `${baseBreakdown} × ${streakMultiplier}x streak (Day ${streakDays})`
      : streakDays !== undefined && activityConfig.streakConfig?.enabled
      ? `${baseBreakdown} · Day ${streakDays} streak (${streakMultiplier}x)`
      : baseBreakdown;

  return {
    basePoints,
    durationBonus,
    basePointsBeforeStreak,
    streakDays,
    streakMultiplier,
    streakBonusPoints,
    streakTierLabel,
    thresholdMinDays,
    totalPoints,
    breakdown,
  };
}

/**
 * Calculates point cost for a consumption item based on its configured charging method.
 */
export function calculateConsumptionPoints(
  consumptionConfig: ConsumptionTypeConfig,
  quantity: number
): {
  totalCost: number;
  breakdown: string;
} {
  if (!Number.isFinite(quantity) || quantity <= 0) {
    return { totalCost: 0, breakdown: '0 quantity' };
  }

  // Charging Method 1: Fixed cost per logged event
  if (consumptionConfig.chargingMethod === 'fixed_cost') {
    const cost = roundTo2(consumptionConfig.fixedCost ?? 0);
    return {
      totalCost: cost,
      breakdown: `Fixed cost: ${cost} Karma per entry`,
    };
  }

  // Charging Method 2: Per single item / unit
  if (consumptionConfig.chargingMethod === 'per_unit') {
    const unitRate = consumptionConfig.pointsPerUnit ?? 0;
    const cost = roundTo2(quantity * unitRate);
    return {
      totalCost: cost,
      breakdown: `${quantity} ${consumptionConfig.unitName}${quantity !== 1 ? 's' : ''} × ${unitRate} Karma`,
    };
  }

  // Charging Method 3: Per configurable quantity interval (e.g. 10 Karma per 2 units)
  if (consumptionConfig.chargingMethod === 'per_quantity') {
    const qInterval = consumptionConfig.quantityInterval || 1;
    const pointsPerInterval = consumptionConfig.pointsPerQuantityInterval || 0;
    const intervals = quantity / qInterval;
    const effectiveIntervals = applyRounding(intervals, consumptionConfig.intervalRounding || 'proportional');
    const cost = roundTo2(effectiveIntervals * pointsPerInterval);
    return {
      totalCost: cost,
      breakdown: `${quantity} ${consumptionConfig.unitName}${quantity !== 1 ? 's' : ''} (${pointsPerInterval} Karma per ${qInterval} ${consumptionConfig.unitName})`,
    };
  }

  // Charging Method 4: Per time interval (e.g. 5 Karma per 30 minutes)
  const tInterval = consumptionConfig.timeIntervalMinutes || 1;
  const pointsPerInterval = consumptionConfig.pointsPerTimeInterval || 0;
  const intervals = quantity / tInterval;
  const effectiveIntervals = applyRounding(intervals, consumptionConfig.intervalRounding || 'proportional');
  const cost = roundTo2(effectiveIntervals * pointsPerInterval);
  return {
    totalCost: cost,
    breakdown: `${quantity} min (${pointsPerInterval} Karma per ${tInterval} min)`,
  };
}

/**
 * Validates dynamic activity input based on calculation method.
 */
export function validateActivityInput(
  config: ActivityTypeConfig,
  params: {
    durationMinutes?: number;
    repetitions?: number;
    timestamp: string;
  }
): { isValid: boolean; error?: string } {
  const date = new Date(params.timestamp);
  if (isNaN(date.getTime())) {
    return { isValid: false, error: 'Valid date and time is required.' };
  }

  if (config.calculationMethod === 'duration') {
    if (typeof params.durationMinutes !== 'number' || isNaN(params.durationMinutes) || params.durationMinutes <= 0) {
      return { isValid: false, error: 'Duration must be greater than 0 minutes.' };
    }
    if (params.durationMinutes > 1440) {
      return { isValid: false, error: 'Duration cannot exceed 24 hours.' };
    }
  } else if (config.calculationMethod === 'repetition') {
    if (typeof params.repetitions !== 'number' || isNaN(params.repetitions) || params.repetitions <= 0) {
      return { isValid: false, error: 'Repetitions count must be greater than 0.' };
    }
    if (!Number.isInteger(params.repetitions)) {
      return { isValid: false, error: 'Repetitions must be a whole number.' };
    }
  }

  return { isValid: true };
}

/**
 * Validates dynamic consumption input based on config constraints.
 */
export function validateConsumptionInput(
  config: ConsumptionTypeConfig,
  quantity: number,
  timestamp: string
): { isValid: boolean; error?: string } {
  const date = new Date(timestamp);
  if (isNaN(date.getTime())) {
    return { isValid: false, error: 'Valid date and time is required.' };
  }

  if (typeof quantity !== 'number' || !Number.isFinite(quantity) || quantity <= 0) {
    return { isValid: false, error: `Quantity must be greater than 0 ${config.unitName}.` };
  }

  if (config.minQuantity !== undefined && config.minQuantity > 0 && quantity < config.minQuantity) {
    return { isValid: false, error: `Minimum quantity is ${config.minQuantity} ${config.unitName}.` };
  }

  if (config.maxQuantity !== undefined && quantity > config.maxQuantity) {
    return { isValid: false, error: `Maximum quantity is ${config.maxQuantity} ${config.unitName}.` };
  }

  return { isValid: true };
}

/**
 * Alcohol volume/ABV validation.
 */
export function validateAlcoholDetails(
  volumeMl?: number,
  abv?: number
): { isValid: boolean; error?: string } {
  if (volumeMl !== undefined && (isNaN(volumeMl) || volumeMl <= 0)) {
    return { isValid: false, error: 'Beverage volume must be greater than 0 ml.' };
  }
  if (abv !== undefined && (isNaN(abv) || abv < 0 || abv > 100)) {
    return { isValid: false, error: 'ABV must be between 0% and 100%.' };
  }
  return { isValid: true };
}

/**
 * Calculate pure alcohol grams & standard units.
 */
export function calculateAlcoholMetrics(
  quantity: number,
  volumeMl: number,
  abv: number
): { pureAlcoholGrams: number; standardUnits: number } {
  if (quantity <= 0 || volumeMl <= 0 || abv <= 0) {
    return { pureAlcoholGrams: 0, standardUnits: 0 };
  }
  const totalVolumeMl = quantity * volumeMl;
  const pureEthanolMl = totalVolumeMl * (abv / 100);
  const pureAlcoholGrams = Math.round(pureEthanolMl * 0.7892 * 10) / 10;
  const standardUnits = Math.round((pureEthanolMl / 10) * 10) / 10;

  return { pureAlcoholGrams, standardUnits };
}

/**
 * Calculate total standard drinks from quantity consumed and configured standardDrinksPerUnit.
 * Returns undefined if standardDrinksPerUnit is not configured (so historical or unconfigured items
 * do not have values silently invented).
 */
export function calculateStandardDrinks(
  quantity: number,
  standardDrinksPerUnit?: number
): number | undefined {
  if (
    typeof standardDrinksPerUnit !== 'number' ||
    !Number.isFinite(standardDrinksPerUnit) ||
    standardDrinksPerUnit <= 0 ||
    typeof quantity !== 'number' ||
    !Number.isFinite(quantity) ||
    quantity <= 0
  ) {
    return undefined;
  }
  return roundTo2(quantity * standardDrinksPerUnit);
}

/**
 * Calculates current points balance directly from all active transactions.
 * Positive transactions = points earned.
 * Negative transactions = points spent on consumption / adjustments.
 */
export function calculateLedgerBalance(transactions: LedgerTransaction[]): number {
  const sum = transactions.reduce((acc, tx) => {
    if (tx.status === 'active') {
      return acc + tx.points;
    }
    return acc;
  }, 0);
  return roundTo2(sum);
}

/**
 * Calculates positive points earned on a specific day.
 */
export function calculatePointsEarnedOnDay(
  transactions: LedgerTransaction[],
  dayDate: Date = new Date()
): number {
  const targetYear = dayDate.getFullYear();
  const targetMonth = dayDate.getMonth();
  const targetDay = dayDate.getDate();

  const sum = transactions.reduce((acc, tx) => {
    if (tx.status !== 'active' || tx.points <= 0) return acc;
    const txDate = new Date(tx.timestamp);
    if (
      txDate.getFullYear() === targetYear &&
      txDate.getMonth() === targetMonth &&
      txDate.getDate() === targetDay
    ) {
      return acc + tx.points;
    }
    return acc;
  }, 0);

  return roundTo2(sum);
}

/**
 * Calculates negative points spent on a specific day.
 */
export function calculatePointsSpentOnDay(
  transactions: LedgerTransaction[],
  dayDate: Date = new Date()
): number {
  const targetYear = dayDate.getFullYear();
  const targetMonth = dayDate.getMonth();
  const targetDay = dayDate.getDate();

  const sum = transactions.reduce((acc, tx) => {
    if (tx.status !== 'active' || tx.points >= 0) return acc;
    const txDate = new Date(tx.timestamp);
    if (
      txDate.getFullYear() === targetYear &&
      txDate.getMonth() === targetMonth &&
      txDate.getDate() === targetDay
    ) {
      return acc + Math.abs(tx.points);
    }
    return acc;
  }, 0);

  return roundTo2(sum);
}

/**
 * Check if an activity record is already rewarded by an active transaction.
 */
export function isActivityAlreadyRewarded(
  activityId: string,
  transactions: LedgerTransaction[]
): boolean {
  return transactions.some(
    (tx) => tx.activityId === activityId && tx.status === 'active'
  );
}

/**
 * Check if a consumption record is already charged by an active transaction.
 */
export function isConsumptionAlreadyCharged(
  consumptionId: string,
  transactions: LedgerTransaction[]
): boolean {
  return transactions.some(
    (tx) => tx.consumptionId === consumptionId && tx.status === 'active'
  );
}

/**
 * Creates an activity record paired with its unique reward transaction.
 */
export function createActivityWithTransaction(params: {
  id?: string;
  transactionId?: string;
  config: ActivityTypeConfig;
  durationMinutes?: number;
  repetitions?: number;
  intensity?: IntensityLevel;
  timestamp: string;
  notes?: string;
  settings?: PointsEngineSettings;
  existingTransactions?: LedgerTransaction[];
  existingActivities?: ActivityRecord[];
}): { activity: ActivityRecord; transaction: LedgerTransaction } {
  const now = new Date().toISOString();
  const activityId = params.id || `act_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  const transactionId = params.transactionId || `tx_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

  // Idempotency check
  if (params.existingTransactions && isActivityAlreadyRewarded(activityId, params.existingTransactions)) {
    throw new Error(`Activity ${activityId} already has an active reward transaction.`);
  }

  const reversedActivityIds = new Set<string>();
  if (params.existingTransactions) {
    for (const tx of params.existingTransactions) {
      if (tx.activityId && tx.status === 'reversed') {
        reversedActivityIds.add(tx.activityId);
      }
    }
  }

  let streakContext: { streakDays: number } | undefined;
  if (params.config.streakConfig?.enabled) {
    const computed = computeActivityStreakForTimestamp({
      activityTypeId: params.config.id,
      timestamp: params.timestamp,
      existingActivities: params.existingActivities || [],
      excludeActivityId: activityId,
      reversedActivityIds,
    });
    streakContext = { streakDays: computed.streakDays };
  }

  const {
    basePointsBeforeStreak,
    streakDays,
    streakMultiplier,
    streakTierLabel,
    thresholdMinDays,
    totalPoints,
    breakdown,
  } = calculateActivityPoints(
    params.config,
    {
      durationMinutes: params.durationMinutes,
      repetitions: params.repetitions,
      intensity: params.intensity,
    },
    params.settings,
    streakContext
  );

  let desc = params.config.name;
  if (params.config.calculationMethod === 'duration') {
    desc += ` (${params.durationMinutes}m${params.intensity ? `, ${params.intensity}` : ''})`;
  } else if (params.config.calculationMethod === 'repetition') {
    desc += ` (${params.repetitions} reps)`;
  } else {
    desc += ' (Fixed reward)';
  }

  const activity: ActivityRecord = {
    id: activityId,
    typeId: params.config.id,
    typeName: params.config.name,
    calculationMethod: params.config.calculationMethod,
    durationMinutes: params.durationMinutes,
    repetitions: params.repetitions,
    intensity: params.intensity,
    timestamp: params.timestamp,
    pointsEarned: totalPoints,
    notes: params.notes,
    transactionId: transactionId,
    ...(streakDays !== undefined
      ? {
          streakDays,
          streakMultiplierApplied: streakMultiplier,
          streakTierLabel,
          basePointsBeforeStreak,
        }
      : {}),
    createdAt: now,
    updatedAt: now,
  };

  const transaction: LedgerTransaction = {
    id: transactionId,
    timestamp: params.timestamp,
    type: 'reward',
    points: totalPoints,
    description: desc,
    activityId: activityId,
    status: 'active',
    notes: breakdown,
    ...(streakDays !== undefined
      ? {
          streakMetadata: {
            activityTypeId: params.config.id,
            streakDays,
            multiplier: streakMultiplier,
            basePoints: basePointsBeforeStreak,
            thresholdMinDays,
          },
        }
      : {}),
    createdAt: now,
    updatedAt: now,
  };

  return { activity, transaction };
}

/**
 * Creates a consumption record paired with its unique signed negative transaction.
 */
export function createConsumptionWithTransaction(params: {
  id?: string;
  transactionId?: string;
  config: ConsumptionTypeConfig;
  quantity: number;
  timestamp: string;
  drinkType?: any;
  volumeMl?: number;
  abv?: number;
  pureAlcoholGrams?: number;
  standardUnits?: number;
  brandOrType?: string;
  notes?: string;
  existingTransactions?: LedgerTransaction[];
}): { consumption: ConsumptionRecord; transaction: LedgerTransaction } {
  const now = new Date().toISOString();
  const consumptionId = params.id || `cns_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  const transactionId = params.transactionId || `tx_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

  // Idempotency check
  if (params.existingTransactions && isConsumptionAlreadyCharged(consumptionId, params.existingTransactions)) {
    throw new Error(`Consumption ${consumptionId} already has an active ledger transaction.`);
  }

  const { totalCost, breakdown } = calculateConsumptionPoints(params.config, params.quantity);

  const desc = `${params.config.name} (${params.quantity} ${params.config.unitName}${params.quantity !== 1 ? 's' : ''})`;

  const consumption: ConsumptionRecord = {
    id: consumptionId,
    typeId: params.config.id,
    typeName: params.config.name,
    category: params.config.category,
    quantity: params.quantity,
    unitName: params.config.unitName,
    timestamp: params.timestamp,
    pointsCharged: totalCost,
    transactionId: transactionId,
    drinkType: params.drinkType,
    volumeMl: params.volumeMl,
    abv: params.abv,
    pureAlcoholGrams: params.pureAlcoholGrams,
    standardUnits: params.standardUnits,
    brandOrType: params.brandOrType,
    notes: params.notes,
    createdAt: now,
    updatedAt: now,
  };

  // Signed negative point value for consumption spent!
  const transaction: LedgerTransaction = {
    id: transactionId,
    timestamp: params.timestamp,
    type: 'consumption',
    points: -totalCost, // negative points
    description: desc,
    consumptionId: consumptionId,
    status: 'active',
    notes: breakdown,
    createdAt: now,
    updatedAt: now,
  };

  return { consumption, transaction };
}

/**
 * Reverses a transaction and returns updated records.
 */
export function reverseTransaction(
  transactionId: string,
  transactions: LedgerTransaction[],
  reason: string = 'User reversed transaction'
): { updatedTransactions: LedgerTransaction[]; reversedTx: LedgerTransaction } {
  const txIndex = transactions.findIndex((t) => t.id === transactionId);
  if (txIndex === -1) {
    throw new Error(`Transaction ${transactionId} not found.`);
  }

  const targetTx = transactions[txIndex];
  if (targetTx.status === 'reversed') {
    throw new Error('Transaction is already reversed.');
  }

  const now = new Date().toISOString();
  const updatedTx: LedgerTransaction = {
    ...targetTx,
    status: 'reversed',
    reversedAt: now,
    reversalReason: reason,
    updatedAt: now,
  };

  const updatedList = [...transactions];
  updatedList[txIndex] = updatedTx;

  return { updatedTransactions: updatedList, reversedTx: updatedTx };
}
