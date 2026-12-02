/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  ActivityCalculationMethod,
  ActivityRecord,
  ActivityTypeConfig,
  ConsumptionRecord,
  ConsumptionTypeConfig,
  LedgerTransaction,
} from '../types';
import {
  ActivityStreakSummary,
  getActivityStreakSummary,
  roundTo2,
  shiftLocalDateKey,
  toLocalDateKey,
} from '../engine/pointsEngine';
import {
  isAlcoholConsumptionRecord,
  summarizeAlcoholRecordIntoBucket,
} from './alcoholInsights';

export type StatsPeriodMode = 'daily' | 'weekly' | 'monthly';

export interface PeriodBucket {
  key: string;
  shortLabel: string;
  fullLabel: string;
  startKey: string;
  endKey: string;
  daysCount: number;
}

export interface PeriodMetricsRow extends PeriodBucket {
  punyaKarma: number;
  papaKarma: number;
  activityCount: number;
  activityDurationMinutes: number;
  activityRepetitions: number;
  cigarettesCount: number;
  cigaretteLogsCount: number;
  alcoholQuantity: number;
  alcoholUnits: number;
  alcoholVolume: number;
  alcoholVolumeMl: number;
  alcoholPureGrams: number;
  alcoholLogCount: number;
  trackedAlcoholLogs: number;
  untrackedAlcoholLogs: number;
}

export interface CigaretteStatistics {
  periodTotal: number;
  periodLogsCount: number;
  periodAvgPerBucket: number;
  zeroBucketsCount: number;
  historicalTotal: number;
  historicalLogsCount: number;
  historicalActiveDays: number;
  historicalAvgPerActiveDay: number;
}

export interface AlcoholStatistics {
  periodQuantity: number;
  periodStandardDrinks: number;
  periodVolumeMl: number;
  periodPureGrams: number;
  periodLogsCount: number;
  periodTrackedLogs: number;
  periodUntrackedLogs: number;
  soberBucketsCount: number;
  historicalQuantity: number;
  historicalStandardDrinks: number;
  historicalVolumeMl: number;
  historicalPureGrams: number;
  historicalLogsCount: number;
  historicalTrackedLogs: number;
  historicalUntrackedLogs: number;
}

export interface ActivityRankingItem {
  typeId: string;
  name: string;
  calculationMethod?: ActivityCalculationMethod;
  count: number;
  totalKarma: number;
  totalMinutes: number;
  totalReps: number;
  avgKarmaPerSession: number;
}

export interface ActivityPersonalRecords {
  bestKarmaSession: { value: number; activityName: string; dateKey: string } | null;
  longestDurationSession: { value: number; activityName: string; dateKey: string } | null;
  highestRepSession: { value: number; activityName: string; dateKey: string } | null;
  bestDayKarma: { value: number; dateKey: string } | null;
  longestStreakDays: number;
  longestStreakActivityName: string | null;
}

export interface ActivityStatistics {
  selectedTypeId: string; // 'all' or specific ActivityTypeConfig.id
  totalActiveCount: number; // All non-reversed activities across all disciplines
  periodCount: number;
  periodKarma: number;
  periodMinutes: number;
  periodReps: number;
  historicalCount: number;
  historicalKarma: number;
  historicalMinutes: number;
  historicalReps: number;
  historicalUniqueDays: number;
  mostFrequentTop: ActivityRankingItem[];
  highestKarmaTop: ActivityRankingItem[];
  personalRecords: ActivityPersonalRecords;
  streakSummaries: ActivityStreakSummary[];
}

export function formatActivityRankingMetric(
  item: Pick<ActivityRankingItem, 'calculationMethod' | 'totalMinutes' | 'totalReps'>
): string {
  if (item.calculationMethod === 'repetition') {
    return `${item.totalReps} reps`;
  }
  if (item.calculationMethod === 'fixed') {
    if (item.totalMinutes > 0) return `${item.totalMinutes}m`;
    if (item.totalReps > 0) return `${item.totalReps} reps`;
    return 'Fixed';
  }
  return `${item.totalMinutes}m`;
}

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function formatShortDate(dateKey: string): string {
  const parts = dateKey.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return dateKey;
  return `${SHORT_MONTHS[parts[1] - 1] || ''} ${parts[2]}`;
}

export function formatVolumeDisplay(volumeMl: number, unit: 'ml' | 'oz'): string {
  if (!Number.isFinite(volumeMl) || volumeMl <= 0) {
    return unit === 'oz' ? '0 oz' : '0 ml';
  }
  if (unit === 'oz') {
    const oz = roundTo2(volumeMl / 29.5735);
    return `${oz} oz`;
  }
  return `${Math.round(volumeMl)} ml`;
}

/**
 * Generates contiguous local calendar buckets for Daily, Weekly (respecting firstDayOfWeek 0/1), or Monthly views.
 */
export function buildPeriodBuckets(
  mode: StatsPeriodMode,
  options?: {
    firstDayOfWeek?: 0 | 1;
    referenceDate?: Date;
    dailyCount?: number;
    weeklyCount?: number;
    monthlyCount?: number;
  }
): PeriodBucket[] {
  const ref = options?.referenceDate ? new Date(options.referenceDate) : new Date();
  ref.setHours(12, 0, 0, 0);
  const firstDay = options?.firstDayOfWeek ?? 1;

  if (mode === 'daily') {
    const count = options?.dailyCount ?? 14;
    const todayKey = toLocalDateKey(ref);
    const list: PeriodBucket[] = [];
    for (let i = count - 1; i >= 0; i--) {
      const key = shiftLocalDateKey(todayKey, -i);
      const dayNum = Number(key.slice(8, 10));
      list.push({
        key,
        shortLabel: String(dayNum),
        fullLabel: formatShortDate(key),
        startKey: key,
        endKey: key,
        daysCount: 1,
      });
    }
    return list;
  }

  if (mode === 'weekly') {
    const count = options?.weeklyCount ?? 8;
    const dow = ref.getDay(); // 0=Sun..6=Sat
    const diffFromWeekStart = (dow - firstDay + 7) % 7;
    const currentWeekStart = new Date(ref);
    currentWeekStart.setDate(ref.getDate() - diffFromWeekStart);
    currentWeekStart.setHours(12, 0, 0, 0);
    const currentStartKey = toLocalDateKey(currentWeekStart);

    const list: PeriodBucket[] = [];
    for (let i = count - 1; i >= 0; i--) {
      const startKey = shiftLocalDateKey(currentStartKey, -i * 7);
      const endKey = shiftLocalDateKey(startKey, 6);
      list.push({
        key: startKey,
        shortLabel: formatShortDate(startKey),
        fullLabel: `${formatShortDate(startKey)} – ${formatShortDate(endKey)}`,
        startKey,
        endKey,
        daysCount: 7,
      });
    }
    return list;
  }

  // Monthly
  const count = options?.monthlyCount ?? 6;
  const list: PeriodBucket[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(ref.getFullYear(), ref.getMonth() - i, 1, 12, 0, 0);
    const year = d.getFullYear();
    const month = d.getMonth();
    const lastDayDate = new Date(year, month + 1, 0, 12, 0, 0);
    const mm = String(month + 1).padStart(2, '0');
    const startKey = `${year}-${mm}-01`;
    const endKey = `${year}-${mm}-${String(lastDayDate.getDate()).padStart(2, '0')}`;
    const shortLabel = SHORT_MONTHS[month] || mm;
    list.push({
      key: `${year}-${mm}`,
      shortLabel,
      fullLabel: `${shortLabel} ${year}`,
      startKey,
      endKey,
      daysCount: lastDayDate.getDate(),
    });
  }
  return list;
}

function findBucketForDateKey(dateKey: string, buckets: PeriodBucket[]): number {
  if (!dateKey) return -1;
  for (let i = 0; i < buckets.length; i++) {
    if (dateKey >= buckets[i].startKey && dateKey <= buckets[i].endKey) {
      return i;
    }
  }
  return -1;
}

function isSmokingRecord(c: ConsumptionRecord, smokingTypeIds: Set<string>): boolean {
  return (
    c.typeId === 'cigarette' ||
    c.category === 'cigarette' ||
    c.category === 'smoking' ||
    smokingTypeIds.has(c.typeId)
  );
}

/**
 * Computes bucketed metrics and rich historical & period statistics for Punya Activities,
 * Cigarettes, and Alcohol without altering or fabricating any underlying record values.
 */
export function computeComprehensiveStatistics(params: {
  mode: StatsPeriodMode;
  firstDayOfWeek: 0 | 1;
  activities: ActivityRecord[];
  consumptions: ConsumptionRecord[];
  transactions: LedgerTransaction[];
  activityTypes: ActivityTypeConfig[];
  consumptionTypes: ConsumptionTypeConfig[];
  selectedActivityTypeId?: string;
  referenceDate?: Date;
  dailyCount?: number;
  weeklyCount?: number;
  monthlyCount?: number;
}): {
  buckets: PeriodMetricsRow[];
  cigarettes: CigaretteStatistics;
  alcohol: AlcoholStatistics;
  activityStats: ActivityStatistics;
} {
  const selectedTypeId = params.selectedActivityTypeId || 'all';
  const buckets = buildPeriodBuckets(params.mode, {
    firstDayOfWeek: params.firstDayOfWeek,
    referenceDate: params.referenceDate,
    dailyCount: params.dailyCount,
    weeklyCount: params.weeklyCount,
    monthlyCount: params.monthlyCount,
  });

  const rows: PeriodMetricsRow[] = buckets.map((b) => ({
    ...b,
    punyaKarma: 0,
    papaKarma: 0,
    activityCount: 0,
    activityDurationMinutes: 0,
    activityRepetitions: 0,
    cigarettesCount: 0,
    cigaretteLogsCount: 0,
    alcoholQuantity: 0,
    alcoholUnits: 0,
    alcoholVolume: 0,
    alcoholVolumeMl: 0,
    alcoholPureGrams: 0,
    alcoholLogCount: 0,
    trackedAlcoholLogs: 0,
    untrackedAlcoholLogs: 0,
  }));

  const reversedTxIds = new Set<string>();
  const reversedActivityIds = new Set<string>();
  const txById = new Map<string, LedgerTransaction>();

  for (const tx of params.transactions) {
    txById.set(tx.id, tx);
    if (tx.status === 'reversed') {
      reversedTxIds.add(tx.id);
      if (tx.activityId) reversedActivityIds.add(tx.activityId);
    }
  }

  const smokingTypeIds = new Set(
    params.consumptionTypes.filter((c) => c.category === 'smoking').map((c) => c.id)
  );
  const alcoholTypeIds = new Set(
    params.consumptionTypes
      .filter((c) => c.category === 'alcohol' || c.id === 'alcohol')
      .map((c) => c.id)
  );

  // Selected-activity & global activity tallies
  const activityConfigById = new Map<string, ActivityTypeConfig>(
    params.activityTypes.map((cfg) => [cfg.id, cfg])
  );
  const rankingMap = new Map<string, ActivityRankingItem>();
  const filteredDayKarmaMap = new Map<string, number>();
  const filteredUniqueDaySet = new Set<string>();

  let totalActiveCount = 0;
  let histActCount = 0;
  let histActKarma = 0;
  let histActMinutes = 0;
  let histActReps = 0;

  let bestKarmaSession: ActivityPersonalRecords['bestKarmaSession'] = null;
  let longestDurationSession: ActivityPersonalRecords['longestDurationSession'] = null;
  let highestRepSession: ActivityPersonalRecords['highestRepSession'] = null;

  for (const act of params.activities) {
    if (reversedActivityIds.has(act.id) || (act.transactionId && reversedTxIds.has(act.transactionId))) {
      continue;
    }

    totalActiveCount += 1;
    const linkedTx = act.transactionId ? txById.get(act.transactionId) : undefined;
    const effectiveKarma = linkedTx && linkedTx.status === 'active' ? linkedTx.points : act.pointsEarned;
    const dateKey = toLocalDateKey(act.timestamp);
    const configuredType = activityConfigById.get(act.typeId);

    // Overall ranking aggregation across all active activities
    const rankExisting = rankingMap.get(act.typeId) || {
      typeId: act.typeId,
      name: configuredType?.name || act.typeName,
      calculationMethod: configuredType?.calculationMethod || act.calculationMethod,
      count: 0,
      totalKarma: 0,
      totalMinutes: 0,
      totalReps: 0,
      avgKarmaPerSession: 0,
    };
    rankExisting.count += 1;
    rankExisting.totalKarma = roundTo2(rankExisting.totalKarma + effectiveKarma);
    rankExisting.totalMinutes += act.durationMinutes || 0;
    rankExisting.totalReps += act.repetitions || 0;
    rankExisting.avgKarmaPerSession = roundTo2(rankExisting.totalKarma / rankExisting.count);
    rankingMap.set(act.typeId, rankExisting);

    if (selectedTypeId !== 'all' && act.typeId !== selectedTypeId) {
      continue;
    }

    histActCount += 1;
    histActKarma = roundTo2(histActKarma + effectiveKarma);
    histActMinutes += act.durationMinutes || 0;
    histActReps += act.repetitions || 0;

    if (dateKey) {
      filteredUniqueDaySet.add(dateKey);
      filteredDayKarmaMap.set(dateKey, roundTo2((filteredDayKarmaMap.get(dateKey) || 0) + effectiveKarma));
    }

    if (!bestKarmaSession || effectiveKarma > bestKarmaSession.value) {
      bestKarmaSession = {
        value: roundTo2(effectiveKarma),
        activityName: act.typeName,
        dateKey,
      };
    }
    if (
      act.durationMinutes &&
      act.durationMinutes > 0 &&
      (!longestDurationSession || act.durationMinutes > longestDurationSession.value)
    ) {
      longestDurationSession = {
        value: act.durationMinutes,
        activityName: act.typeName,
        dateKey,
      };
    }
    if (
      act.repetitions &&
      act.repetitions > 0 &&
      (!highestRepSession || act.repetitions > highestRepSession.value)
    ) {
      highestRepSession = {
        value: act.repetitions,
        activityName: act.typeName,
        dateKey,
      };
    }

    const bucketIdx = findBucketForDateKey(dateKey, buckets);
    if (bucketIdx >= 0) {
      rows[bucketIdx].activityCount += 1;
      rows[bucketIdx].punyaKarma = roundTo2(rows[bucketIdx].punyaKarma + effectiveKarma);
      rows[bucketIdx].activityDurationMinutes += act.durationMinutes || 0;
      rows[bucketIdx].activityRepetitions += act.repetitions || 0;
    }
  }

  let bestDayKarma: ActivityPersonalRecords['bestDayKarma'] = null;
  for (const [dateKey, dayTotal] of filteredDayKarmaMap.entries()) {
    if (!bestDayKarma || dayTotal > bestDayKarma.value) {
      bestDayKarma = { value: roundTo2(dayTotal), dateKey };
    }
  }

  // Also include manual reward/adjustment transactions in Papa Karma spent tracking cleanly
  for (const tx of params.transactions) {
    if (tx.status !== 'active') continue;
    if (tx.points < 0) {
      const dateKey = toLocalDateKey(tx.timestamp);
      const bucketIdx = findBucketForDateKey(dateKey, buckets);
      if (bucketIdx >= 0) {
        rows[bucketIdx].papaKarma = roundTo2(rows[bucketIdx].papaKarma + Math.abs(tx.points));
      }
    }
  }

  // Consumptions: Cigarettes & Alcohol
  let histCigs = 0;
  let histCigLogs = 0;
  const histCigDaySet = new Set<string>();

  let histAlcQty = 0;
  let histAlcUnits = 0;
  let histAlcVolMl = 0;
  let histAlcPureGrams = 0;
  let histAlcLogs = 0;
  let histAlcTracked = 0;
  let histAlcUntracked = 0;

  for (const c of params.consumptions) {
    if (c.transactionId && reversedTxIds.has(c.transactionId)) continue;
    const dateKey = toLocalDateKey(c.timestamp);
    const bucketIdx = findBucketForDateKey(dateKey, buckets);

    if (isSmokingRecord(c, smokingTypeIds)) {
      histCigs = roundTo2(histCigs + c.quantity);
      histCigLogs += 1;
      if (dateKey) histCigDaySet.add(dateKey);

      if (bucketIdx >= 0) {
        rows[bucketIdx].cigarettesCount = roundTo2(rows[bucketIdx].cigarettesCount + c.quantity);
        rows[bucketIdx].cigaretteLogsCount += 1;
      }
    } else if (isAlcoholConsumptionRecord(c, alcoholTypeIds)) {
      histAlcQty = roundTo2(histAlcQty + c.quantity);
      histAlcLogs += 1;
      if (typeof c.standardUnits === 'number' && Number.isFinite(c.standardUnits)) {
        histAlcUnits = roundTo2(histAlcUnits + c.standardUnits);
        histAlcTracked += 1;
      } else {
        histAlcUntracked += 1;
      }
      if (typeof c.volumeMl === 'number' && Number.isFinite(c.volumeMl) && c.volumeMl > 0) {
        histAlcVolMl += c.volumeMl * c.quantity;
      }
      if (typeof c.pureAlcoholGrams === 'number' && Number.isFinite(c.pureAlcoholGrams)) {
        histAlcPureGrams = roundTo2(histAlcPureGrams + c.pureAlcoholGrams);
      }

      if (bucketIdx >= 0) {
        rows[bucketIdx].alcoholQuantity = roundTo2(rows[bucketIdx].alcoholQuantity + c.quantity);
        summarizeAlcoholRecordIntoBucket(rows[bucketIdx], c);
        if (typeof c.pureAlcoholGrams === 'number' && Number.isFinite(c.pureAlcoholGrams)) {
          rows[bucketIdx].alcoholPureGrams = roundTo2(
            rows[bucketIdx].alcoholPureGrams + c.pureAlcoholGrams
          );
        }
      }
    }
  }

  for (const row of rows) {
    row.alcoholVolumeMl = Math.round(row.alcoholVolume);
  }

  const periodCigs = roundTo2(rows.reduce((s, r) => s + r.cigarettesCount, 0));
  const periodCigLogs = rows.reduce((s, r) => s + r.cigaretteLogsCount, 0);
  const zeroCigBuckets = rows.filter((r) => r.cigarettesCount === 0).length;

  const periodAlcQty = roundTo2(rows.reduce((s, r) => s + r.alcoholQuantity, 0));
  const periodAlcUnits = roundTo2(rows.reduce((s, r) => s + r.alcoholUnits, 0));
  const periodAlcVolMl = Math.round(rows.reduce((s, r) => s + r.alcoholVolumeMl, 0));
  const periodAlcPureGrams = roundTo2(rows.reduce((s, r) => s + r.alcoholPureGrams, 0));
  const periodAlcLogs = rows.reduce((s, r) => s + r.alcoholLogCount, 0);
  const periodAlcTracked = rows.reduce((s, r) => s + r.trackedAlcoholLogs, 0);
  const periodAlcUntracked = rows.reduce((s, r) => s + r.untrackedAlcoholLogs, 0);
  const soberBucketsCount = rows.filter((r) => r.alcoholLogCount === 0).length;

  const periodActCount = rows.reduce((s, r) => s + r.activityCount, 0);
  const periodActKarma = roundTo2(rows.reduce((s, r) => s + r.punyaKarma, 0));
  const periodActMinutes = rows.reduce((s, r) => s + r.activityDurationMinutes, 0);
  const periodActReps = rows.reduce((s, r) => s + r.activityRepetitions, 0);

  // Activity streak summaries (include configured types + any historical orphan types)
  const knownTypeIds = new Set(params.activityTypes.map((a) => a.id));
  const streakTargets: ActivityTypeConfig[] = [...params.activityTypes];
  for (const act of params.activities) {
    if (!knownTypeIds.has(act.typeId)) {
      knownTypeIds.add(act.typeId);
      streakTargets.push({
        id: act.typeId,
        name: act.typeName,
        iconName: 'Activity',
        category: 'custom',
        enabled: true,
        earnsPoints: true,
        calculationMethod: act.calculationMethod,
      });
    }
  }

  const streakSummaries = streakTargets.map((cfg) =>
    getActivityStreakSummary({
      activityConfig: cfg,
      existingActivities: params.activities,
      reversedActivityIds,
      referenceDate: params.referenceDate,
    })
  );

  let longestStreakDays = 0;
  let longestStreakActivityName: string | null = null;
  for (const s of streakSummaries) {
    if (selectedTypeId !== 'all' && s.activityTypeId !== selectedTypeId) continue;
    if (s.longestStreakDays > longestStreakDays) {
      longestStreakDays = s.longestStreakDays;
      const matched = streakTargets.find((t) => t.id === s.activityTypeId);
      longestStreakActivityName = matched?.name || s.activityTypeId;
    }
  }

  const rankings = Array.from(rankingMap.values());
  const mostFrequentTop = [...rankings].sort((a, b) => b.count - a.count || b.totalKarma - a.totalKarma);
  const highestKarmaTop = [...rankings].sort((a, b) => b.totalKarma - a.totalKarma || b.count - a.count);

  return {
    buckets: rows,
    cigarettes: {
      periodTotal: periodCigs,
      periodLogsCount: periodCigLogs,
      periodAvgPerBucket: rows.length > 0 ? roundTo2(periodCigs / rows.length) : 0,
      zeroBucketsCount: zeroCigBuckets,
      historicalTotal: histCigs,
      historicalLogsCount: histCigLogs,
      historicalActiveDays: histCigDaySet.size,
      historicalAvgPerActiveDay:
        histCigDaySet.size > 0 ? roundTo2(histCigs / histCigDaySet.size) : 0,
    },
    alcohol: {
      periodQuantity: periodAlcQty,
      periodStandardDrinks: periodAlcUnits,
      periodVolumeMl: periodAlcVolMl,
      periodPureGrams: periodAlcPureGrams,
      periodLogsCount: periodAlcLogs,
      periodTrackedLogs: periodAlcTracked,
      periodUntrackedLogs: periodAlcUntracked,
      soberBucketsCount,
      historicalQuantity: histAlcQty,
      historicalStandardDrinks: histAlcUnits,
      historicalVolumeMl: Math.round(histAlcVolMl),
      historicalPureGrams: histAlcPureGrams,
      historicalLogsCount: histAlcLogs,
      historicalTrackedLogs: histAlcTracked,
      historicalUntrackedLogs: histAlcUntracked,
    },
    activityStats: {
      selectedTypeId,
      totalActiveCount,
      periodCount: periodActCount,
      periodKarma: periodActKarma,
      periodMinutes: periodActMinutes,
      periodReps: periodActReps,
      historicalCount: histActCount,
      historicalKarma: histActKarma,
      historicalMinutes: histActMinutes,
      historicalReps: histActReps,
      historicalUniqueDays: filteredUniqueDaySet.size,
      mostFrequentTop,
      highestKarmaTop,
      personalRecords: {
        bestKarmaSession,
        longestDurationSession,
        highestRepSession,
        bestDayKarma,
        longestStreakDays,
        longestStreakActivityName,
      },
      streakSummaries,
    },
  };
}
