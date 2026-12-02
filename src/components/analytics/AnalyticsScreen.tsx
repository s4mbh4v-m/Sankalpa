/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import { useLedger } from '../../context/LedgerContext';
import {
  TrendingUp,
  Cigarette,
  Wine,
  Award,
  Sparkles,
  Flame,
  Trophy,
  BarChart3,
} from 'lucide-react';
import { roundTo2 } from '../../engine/pointsEngine';
import { getAlcoholConfigStatus } from '../../utils/alcoholInsights';
import {
  computeComprehensiveStatistics,
  formatActivityRankingMetric,
  formatVolumeDisplay,
  PeriodMetricsRow,
  StatsPeriodMode,
} from '../../utils/statisticsEngine';

export const AnalyticsScreen: React.FC = () => {
  const { activities, consumptions, transactions, settings, preferences, updatePreferences } =
    useLedger();

  const [periodMode, setPeriodMode] = useState<StatsPeriodMode>(
    preferences.defaultStatsPeriod || 'daily'
  );
  const [dailyWindow, setDailyWindow] = useState<14 | 30>(14);
  const [selectedActivityId, setSelectedActivityId] = useState<string>('all');
  const [rankingTab, setRankingTab] = useState<'karma' | 'frequency'>('karma');

  // Interactive selected bucket index (defaults to latest bucket when null/out-of-range)
  const [selectedBucketKey, setSelectedBucketKey] = useState<string | null>(null);

  const alcoholConfigStatus = useMemo(
    () => getAlcoholConfigStatus(settings.consumptionTypes),
    [settings.consumptionTypes]
  );

  // Build list of selectable activities (all configured types + any active orphan recorded types)
  const selectableActivityOptions = useMemo(() => {
    const reversedTxIds = new Set(
      transactions.filter((t) => t.status === 'reversed').map((t) => t.id)
    );
    const reversedActIds = new Set(
      transactions.filter((t) => t.status === 'reversed' && t.activityId).map((t) => t.activityId!)
    );
    const map = new Map<string, { id: string; name: string; calculationMethod?: string }>();
    for (const cfg of settings.activityTypes) {
      map.set(cfg.id, { id: cfg.id, name: cfg.name, calculationMethod: cfg.calculationMethod });
    }
    for (const act of activities) {
      if (reversedActIds.has(act.id) || (act.transactionId && reversedTxIds.has(act.transactionId))) {
        continue;
      }
      if (!map.has(act.typeId)) {
        map.set(act.typeId, {
          id: act.typeId,
          name: act.typeName,
          calculationMethod: act.calculationMethod,
        });
      }
    }
    return Array.from(map.values());
  }, [settings.activityTypes, activities, transactions]);

  const effectiveSelectedActivityId =
    selectedActivityId === 'all' ||
    selectableActivityOptions.some((o) => o.id === selectedActivityId)
      ? selectedActivityId
      : 'all';

  const selectedActivityOption = useMemo(
    () => selectableActivityOptions.find((o) => o.id === effectiveSelectedActivityId),
    [selectableActivityOptions, effectiveSelectedActivityId]
  );
  const isSelectedRepetition = selectedActivityOption?.calculationMethod === 'repetition';

  const stats = useMemo(
    () =>
      computeComprehensiveStatistics({
        mode: periodMode,
        firstDayOfWeek: preferences.firstDayOfWeek,
        activities,
        consumptions,
        transactions,
        activityTypes: settings.activityTypes,
        consumptionTypes: settings.consumptionTypes,
        selectedActivityTypeId: effectiveSelectedActivityId,
        dailyCount: dailyWindow,
        weeklyCount: 8,
        monthlyCount: 6,
      }),
    [
      periodMode,
      preferences.firstDayOfWeek,
      activities,
      consumptions,
      transactions,
      settings.activityTypes,
      settings.consumptionTypes,
      effectiveSelectedActivityId,
      dailyWindow,
    ]
  );

  const { buckets, cigarettes, alcohol, activityStats } = stats;

  const activeBucket: PeriodMetricsRow | undefined = useMemo(() => {
    if (buckets.length === 0) return undefined;
    const matched = selectedBucketKey
      ? buckets.find((b) => b.key === selectedBucketKey)
      : undefined;
    return matched || buckets[buckets.length - 1];
  }, [buckets, selectedBucketKey]);

  const handleModeChange = (nextMode: StatsPeriodMode) => {
    setPeriodMode(nextMode);
    setSelectedBucketKey(null);
    if (preferences.defaultStatsPeriod !== nextMode) {
      void updatePreferences({ defaultStatsPeriod: nextMode });
    }
  };

  const periodNoun =
    periodMode === 'daily' ? 'day' : periodMode === 'weekly' ? 'week' : 'month';
  const windowHeading =
    periodMode === 'daily'
      ? `Last ${dailyWindow} Days`
      : periodMode === 'weekly'
      ? `Last 8 Weeks (${preferences.firstDayOfWeek === 0 ? 'Sun' : 'Mon'} start)`
      : 'Last 6 Months';

  const maxPunyaKarma = Math.max(1, ...buckets.map((b) => b.punyaKarma));
  const maxCigs = Math.max(1, ...buckets.map((b) => b.cigarettesCount));
  const maxAlcUnits = Math.max(1, ...buckets.map((b) => b.alcoholUnits));
  const maxAlcQty = Math.max(1, ...buckets.map((b) => b.alcoholQuantity));
  const useQuantityBarsForAlcohol = alcohol.periodTrackedLogs === 0 && alcohol.periodLogsCount > 0;

  // Relevant streak summaries to surface (show all applicable streaks without silent truncation)
  const visibleStreaks = useMemo(() => {
    if (effectiveSelectedActivityId !== 'all') {
      return activityStats.streakSummaries.filter(
        (s) => s.activityTypeId === effectiveSelectedActivityId
      );
    }
    return activityStats.streakSummaries
      .filter((s) => s.enabled || s.currentStreakDays > 0 || s.longestStreakDays > 0)
      .sort((a, b) => b.currentStreakDays - a.currentStreakDays || b.longestStreakDays - a.longestStreakDays);
  }, [activityStats.streakSummaries, effectiveSelectedActivityId]);

  const activeRankings =
    rankingTab === 'karma' ? activityStats.highestKarmaTop : activityStats.mostFrequentTop;
  const maxRankValue = Math.max(
    1,
    ...activeRankings.map((r) => (rankingTab === 'karma' ? r.totalKarma : r.count))
  );

  return (
    <div className="space-y-5 pb-24 animate-in fade-in duration-150">
      {/* Header & Daily / Weekly / Monthly Period Selector */}
      <div className="space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-[#F2EBDD] font-serif uppercase tracking-wider">
              Sankalpa Insights
            </h2>
            <p className="text-xs text-[#8e8578]">{windowHeading}</p>
          </div>

          {periodMode === 'daily' && (
            <div className="flex items-center p-0.5 bg-[#141218] border border-[#26202c] rounded-lg text-[11px]">
              {([14, 30] as const).map((days) => (
                <button
                  key={days}
                  type="button"
                  onClick={() => {
                    setDailyWindow(days);
                    setSelectedBucketKey(null);
                  }}
                  className={`px-2 py-1 rounded-md font-mono font-semibold transition-colors ${
                    dailyWindow === days
                      ? 'bg-[#2a2218] text-[#C6A45C] border border-[#C6A45C]/40'
                      : 'text-[#8e8578] hover:text-[#F2EBDD]'
                  }`}
                >
                  {days}D
                </button>
              ))}
            </div>
          )}
        </div>

        <div
          role="tablist"
          aria-label="Statistics time period"
          className="grid grid-cols-3 gap-1 p-1 bg-[#141218] border border-[#26202c] rounded-2xl text-xs"
        >
          {(['daily', 'weekly', 'monthly'] as StatsPeriodMode[]).map((mode) => (
            <button
              key={mode}
              type="button"
              role="tab"
              aria-selected={periodMode === mode}
              onClick={() => handleModeChange(mode)}
              className={`min-h-[40px] rounded-xl font-serif tracking-wider text-xs font-semibold capitalize transition-colors ${
                periodMode === mode
                  ? 'bg-[#C6A45C] text-[#14120f] shadow-sm'
                  : 'text-[#8e8578] hover:text-[#F2EBDD]'
              }`}
            >
              {mode}
            </button>
          ))}
        </div>
      </div>

      {/* KPI Summary Cards (Period + Historical) */}
      <div className="grid grid-cols-3 gap-2.5">
        <div className="virtuous-gradient-card rounded-2xl p-3 shadow-md">
          <p className="text-[10px] text-[#C6A45C] font-bold uppercase tracking-wider font-serif flex items-center gap-1">
            <Sparkles className="w-3 h-3 shrink-0" />
            <span>Punya Karma</span>
          </p>
          <p className="text-lg font-bold text-[#F2EBDD] font-mono tabular-nums mt-1">
            +{activityStats.periodKarma}
          </p>
          <p className="text-[10px] text-[#A69B89] font-mono tabular-nums mt-0.5">
            {activityStats.periodCount} acts · all +{activityStats.historicalKarma}
          </p>
        </div>

        <div className="shadow-gradient-card rounded-2xl p-3 shadow-md">
          <p className="text-[10px] text-[#E77A56] font-bold uppercase tracking-wider font-serif flex items-center gap-1">
            <Cigarette className="w-3 h-3 text-[#C94750] shrink-0" />
            <span>Cigarettes</span>
          </p>
          <p className="text-lg font-bold text-[#E9E0DB] font-mono tabular-nums mt-1">
            {cigarettes.periodTotal}
          </p>
          <p className="text-[10px] text-[#9a858d] font-mono tabular-nums mt-0.5">
            {cigarettes.periodAvgPerBucket}/{periodNoun} · all {cigarettes.historicalTotal}
          </p>
        </div>

        <div className="shadow-gradient-card rounded-2xl p-3 shadow-md">
          <p className="text-[10px] text-[#C94750] font-bold uppercase tracking-wider font-serif flex items-center gap-1">
            <Wine className="w-3 h-3 text-[#E77A56] shrink-0" />
            <span>Alcohol</span>
          </p>
          <p className="text-lg font-bold text-[#E9E0DB] font-mono tabular-nums mt-1">
            {alcohol.periodTrackedLogs > 0
              ? `${alcohol.periodStandardDrinks} std`
              : `${alcohol.periodQuantity} drk`}
          </p>
          <p className="text-[10px] text-[#9a858d] font-mono tabular-nums mt-0.5">
            {alcohol.periodUntrackedLogs > 0
              ? `${alcohol.periodUntrackedLogs} untracked`
              : `${alcohol.soberBucketsCount}/${buckets.length} clean`}
          </p>
        </div>
      </div>

      {/* SECTION 1: PUNYA DISCIPLINE EXPLORER & TREND */}
      <div className="virtuous-gradient-card rounded-3xl p-4.5 shadow-lg space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-[#C6A45C]" />
            <h3 className="text-xs font-bold text-[#F2EBDD] font-serif uppercase tracking-wider">
              Discipline Trends
            </h3>
          </div>

          <select
            aria-label="Filter insights by activity"
            value={effectiveSelectedActivityId}
            onChange={(e) => setSelectedActivityId(e.target.value)}
            className="h-9 bg-[#14110d] border border-[#3a2f22] rounded-xl px-2.5 text-xs text-[#F2EBDD] font-serif focus:outline-none focus:border-[#C6A45C]"
          >
            <option value="all">All Disciplines ({activityStats.totalActiveCount})</option>
            {selectableActivityOptions.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.name}
              </option>
            ))}
          </select>
        </div>

        {/* Selected Period Inspector (touch-accessible, never hover-only) */}
        {activeBucket && (
          <div className="px-3 py-2 rounded-xl bg-[#15120d]/85 border border-[#2f261b] flex items-center justify-between text-[11px] font-mono tabular-nums">
            <span className="text-[#C6A45C] font-semibold">{activeBucket.fullLabel}</span>
            <span className="text-[#F2EBDD]">
              +{activeBucket.punyaKarma} Karma · {activeBucket.activityCount} acts ·{' '}
              {isSelectedRepetition
                ? `${activeBucket.activityRepetitions} reps`
                : `${activeBucket.activityDurationMinutes}m`}
            </span>
          </div>
        )}

        {/* Interactive Karma Trend Bars */}
        {activityStats.periodCount === 0 && activityStats.historicalCount === 0 ? (
          <p className="text-xs text-[#8e8578] py-6 text-center italic">
            No discipline sessions recorded for this selection yet.
          </p>
        ) : (
          <div className="h-36 pt-2 flex items-end gap-1.5 justify-between border-b border-[#2d251d] pb-2">
            {buckets.map((b) => {
              const heightPercent =
                b.punyaKarma > 0
                  ? Math.max(8, Math.round((b.punyaKarma / maxPunyaKarma) * 100))
                  : 4;
              const isSelected = activeBucket?.key === b.key;
              return (
                <button
                  key={b.key}
                  type="button"
                  onClick={() => setSelectedBucketKey(b.key)}
                  className="flex-1 flex flex-col items-center gap-1 h-full justify-end focus:outline-none"
                  aria-label={`${b.fullLabel}: ${b.punyaKarma} Karma, ${b.activityCount} sessions`}
                >
                  <div
                    style={{ height: `${heightPercent}%` }}
                    className={`w-full max-w-[24px] rounded-t-md transition-all ${
                      b.punyaKarma > 0
                        ? isSelected
                          ? 'bg-gradient-to-t from-[#a88644] to-[#F2EBDD] ring-1 ring-[#F2EBDD]'
                          : 'bg-gradient-to-t from-[#82683A] to-[#C6A45C]'
                        : isSelected
                        ? 'bg-[#2c241b]'
                        : 'bg-[#1e1914]'
                    }`}
                  />
                  <span
                    className={`text-[9px] truncate w-full text-center font-mono ${
                      isSelected ? 'text-[#F2EBDD] font-bold' : 'text-[#8e8578]'
                    }`}
                  >
                    {b.shortLabel}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Period vs All-Time Metrics Row */}
        <div className="grid grid-cols-4 gap-2 text-center pt-1">
          <div className="p-2 rounded-xl bg-[#15120d]/70">
            <p className="text-[10px] text-[#A69B89] uppercase">Period</p>
            <p className="text-xs font-mono font-bold text-[#F2EBDD] tabular-nums mt-0.5">
              {activityStats.periodCount} logs
            </p>
          </div>
          <div className="p-2 rounded-xl bg-[#15120d]/70">
            <p className="text-[10px] text-[#A69B89] uppercase">
              {isSelectedRepetition ? 'Reps' : 'Duration'}
            </p>
            <p className="text-xs font-mono font-bold text-[#F2EBDD] tabular-nums mt-0.5">
              {isSelectedRepetition
                ? `${activityStats.periodReps}`
                : `${roundTo2(activityStats.periodMinutes / 60)}h`}
            </p>
          </div>
          <div className="p-2 rounded-xl bg-[#15120d]/70">
            <p className="text-[10px] text-[#A69B89] uppercase">All-Time</p>
            <p className="text-xs font-mono font-bold text-[#C6A45C] tabular-nums mt-0.5">
              +{activityStats.historicalKarma}
            </p>
          </div>
          <div className="p-2 rounded-xl bg-[#15120d]/70">
            <p className="text-[10px] text-[#A69B89] uppercase">Active Days</p>
            <p className="text-xs font-mono font-bold text-[#F2EBDD] tabular-nums mt-0.5">
              {activityStats.historicalUniqueDays}d
            </p>
          </div>
        </div>

        {/* Live Streak Status & Threshold Progress */}
        {visibleStreaks.length > 0 && (
          <div className="pt-2 border-t border-[#2d251d] space-y-1.5">
            <p className="text-[10px] font-serif font-bold text-[#C6A45C] uppercase tracking-wider flex items-center gap-1.5">
              <Flame className="w-3.5 h-3.5" />
              <span>Consecutive Day Streaks</span>
            </p>
            <div className="space-y-1.5">
              {visibleStreaks.map((s) => {
                const name =
                  selectableActivityOptions.find((o) => o.id === s.activityTypeId)?.name ||
                  s.activityTypeId;
                return (
                  <div
                    key={s.activityTypeId}
                    className="flex items-center justify-between text-xs py-1 px-2.5 rounded-xl bg-[#15120d]/75 font-mono tabular-nums"
                  >
                    <div className="min-w-0 pr-2">
                      <span className="font-serif font-semibold text-[#F2EBDD]">{name}</span>
                      <span className="text-[10px] text-[#A69B89] ml-1.5">
                        {s.enabled && s.nextThreshold && s.daysToNextThreshold
                          ? `Next ${s.nextThreshold.minDays}d (${s.nextThreshold.multiplier}x) in ${s.daysToNextThreshold}d`
                          : `Best ${s.longestStreakDays}d`}
                      </span>
                    </div>
                    <span className="text-[#C6A45C] font-bold shrink-0">
                      {s.currentStreakDays}d{s.enabled ? ` · ${s.currentMultiplier}x` : ''}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* SECTION 2: PERSONAL RECORDS & ACTIVITY RANKINGS */}
      <div className="virtuous-gradient-card rounded-3xl p-4.5 shadow-lg space-y-4">
        <div>
          <div className="flex items-center gap-2 mb-2.5">
            <Trophy className="w-4 h-4 text-[#C6A45C]" />
            <h3 className="text-xs font-bold text-[#F2EBDD] font-serif uppercase tracking-wider">
              Personal Records
            </h3>
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="p-2.5 rounded-xl bg-[#15120d]/80 border border-[#2b2218]">
              <span className="text-[10px] text-[#A69B89] block">Best Single Session</span>
              {activityStats.personalRecords.bestKarmaSession ? (
                <>
                  <span className="font-mono font-bold text-[#C6A45C] tabular-nums">
                    +{activityStats.personalRecords.bestKarmaSession.value} Karma
                  </span>
                  <span className="text-[10px] text-[#8e8578] block truncate">
                    {activityStats.personalRecords.bestKarmaSession.activityName} ·{' '}
                    {activityStats.personalRecords.bestKarmaSession.dateKey}
                  </span>
                </>
              ) : (
                <span className="text-[11px] text-[#6d6459] italic">No sessions yet</span>
              )}
            </div>

            <div className="p-2.5 rounded-xl bg-[#15120d]/80 border border-[#2b2218]">
              <span className="text-[10px] text-[#A69B89] block">Best Day Karma</span>
              {activityStats.personalRecords.bestDayKarma ? (
                <>
                  <span className="font-mono font-bold text-[#F2EBDD] tabular-nums">
                    +{activityStats.personalRecords.bestDayKarma.value} Karma
                  </span>
                  <span className="text-[10px] text-[#8e8578] block">
                    {activityStats.personalRecords.bestDayKarma.dateKey}
                  </span>
                </>
              ) : (
                <span className="text-[11px] text-[#6d6459] italic">No records yet</span>
              )}
            </div>

            <div className="p-2.5 rounded-xl bg-[#15120d]/80 border border-[#2b2218]">
              <span className="text-[10px] text-[#A69B89] block">Longest Duration</span>
              {activityStats.personalRecords.longestDurationSession ? (
                <>
                  <span className="font-mono font-bold text-[#F2EBDD] tabular-nums">
                    {activityStats.personalRecords.longestDurationSession.value} min
                  </span>
                  <span className="text-[10px] text-[#8e8578] block truncate">
                    {activityStats.personalRecords.longestDurationSession.activityName} ·{' '}
                    {activityStats.personalRecords.longestDurationSession.dateKey}
                  </span>
                </>
              ) : (
                <span className="text-[11px] text-[#6d6459] italic">No timed logs</span>
              )}
            </div>

            <div className="p-2.5 rounded-xl bg-[#15120d]/80 border border-[#2b2218]">
              <span className="text-[10px] text-[#A69B89] block">Longest Streak</span>
              {activityStats.personalRecords.longestStreakDays > 0 ? (
                <>
                  <span className="font-mono font-bold text-[#C6A45C] tabular-nums">
                    {activityStats.personalRecords.longestStreakDays} days
                  </span>
                  <span className="text-[10px] text-[#8e8578] block truncate">
                    {activityStats.personalRecords.longestStreakActivityName || 'Discipline'}
                    {activityStats.personalRecords.highestRepSession
                      ? ` · Peak ${activityStats.personalRecords.highestRepSession.value} reps`
                      : ''}
                  </span>
                </>
              ) : (
                <span className="text-[11px] text-[#6d6459] italic">No streak yet</span>
              )}
            </div>
          </div>
        </div>

        {/* Most Frequent & Highest Karma Rankings */}
        <div className="pt-3 border-t border-[#2d251d] space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Award className="w-4 h-4 text-[#C6A45C]" />
              <h3 className="text-xs font-bold text-[#F2EBDD] font-serif uppercase tracking-wider">
                Discipline Rankings
              </h3>
            </div>
            <div className="flex items-center p-0.5 bg-[#14110d] border border-[#2c241b] rounded-lg text-[10px]">
              <button
                type="button"
                onClick={() => setRankingTab('karma')}
                className={`px-2 py-1 rounded-md font-serif font-semibold ${
                  rankingTab === 'karma' ? 'bg-[#C6A45C] text-[#14120f]' : 'text-[#A69B89]'
                }`}
              >
                Highest Karma
              </button>
              <button
                type="button"
                onClick={() => setRankingTab('frequency')}
                className={`px-2 py-1 rounded-md font-serif font-semibold ${
                  rankingTab === 'frequency' ? 'bg-[#C6A45C] text-[#14120f]' : 'text-[#A69B89]'
                }`}
              >
                Most Frequent
              </button>
            </div>
          </div>

          {activeRankings.length === 0 ? (
            <p className="text-xs text-[#8e8578] py-3 text-center italic">
              No discipline sessions inscribed yet.
            </p>
          ) : (
            <div className="space-y-2">
              {activeRankings.slice(0, 6).map((item, idx) => {
                const val = rankingTab === 'karma' ? item.totalKarma : item.count;
                const widthPct = Math.max(6, Math.round((val / maxRankValue) * 100));
                return (
                  <div key={item.typeId} className="space-y-1 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-serif text-[#F2EBDD] font-medium truncate pr-2">
                        {idx + 1}. {item.name}
                        <span className="text-[10px] text-[#8e8578] ml-1.5 font-mono tabular-nums">
                          {item.count}x · {formatActivityRankingMetric(item)}
                        </span>
                      </span>
                      <span className="font-mono font-bold text-[#C6A45C] tabular-nums shrink-0">
                        {rankingTab === 'karma'
                          ? `+${item.totalKarma} Karma`
                          : `${item.count} sessions`}
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-[#1a1510] overflow-hidden">
                      <div
                        style={{ width: `${widthPct}%` }}
                        className="h-full rounded-full bg-gradient-to-r from-[#82683A] to-[#C6A45C]"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* SECTION 3: CIGARETTES METRICS & TRENDS */}
      <div className="shadow-gradient-card rounded-3xl p-4.5 shadow-lg space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Cigarette className="w-4 h-4 text-[#C94750]" />
            <h3 className="text-xs font-bold text-[#E9E0DB] font-serif uppercase tracking-wider">
              Cigarettes &amp; Smoke-Free Trend
            </h3>
          </div>
          <span className="text-xs text-[#E77A56] font-mono font-bold tabular-nums">
            {cigarettes.periodTotal} sticks
          </span>
        </div>

        {activeBucket && (
          <div className="px-3 py-2 rounded-xl bg-[#180e13] border border-[#2c1821] flex items-center justify-between text-[11px] font-mono tabular-nums">
            <span className="text-[#E77A56] font-semibold">{activeBucket.fullLabel}</span>
            <span className="text-[#E9E0DB]">
              {activeBucket.cigarettesCount} sticks · {activeBucket.cigaretteLogsCount} log
              {activeBucket.cigaretteLogsCount === 1 ? '' : 's'}
            </span>
          </div>
        )}

        <div className="h-28 pt-2 flex items-end gap-1.5 justify-between border-b border-[#2b1720] pb-2">
          {buckets.map((b) => {
            const heightPercent =
              b.cigarettesCount > 0
                ? Math.max(8, Math.round((b.cigarettesCount / maxCigs) * 100))
                : 4;
            const isSelected = activeBucket?.key === b.key;
            return (
              <button
                key={b.key}
                type="button"
                onClick={() => setSelectedBucketKey(b.key)}
                className="flex-1 flex flex-col items-center gap-1 h-full justify-end focus:outline-none"
                aria-label={`${b.fullLabel}: ${b.cigarettesCount} cigarettes`}
              >
                <div
                  style={{ height: `${heightPercent}%` }}
                  className={`w-full max-w-[24px] rounded-t-md transition-all ${
                    b.cigarettesCount > 0
                      ? isSelected
                        ? 'bg-gradient-to-t from-[#a02833] to-[#ff8b94] ring-1 ring-[#ffccd0]'
                        : 'bg-gradient-to-t from-[#7a1f28] to-[#C94750]'
                      : isSelected
                      ? 'bg-[#2a1820]'
                      : 'bg-[#1b1216]'
                  }`}
                />
                <span
                  className={`text-[9px] truncate w-full text-center font-mono ${
                    isSelected ? 'text-[#E9E0DB] font-bold' : 'text-[#8e7a83]'
                  }`}
                >
                  {b.shortLabel}
                </span>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-4 gap-2 text-center">
          <div className="p-2 rounded-xl bg-[#180e13]">
            <p className="text-[10px] text-[#9a858d] uppercase">Clean</p>
            <p className="text-xs font-mono font-bold text-[#E9E0DB] tabular-nums mt-0.5">
              {cigarettes.zeroBucketsCount}/{buckets.length}
            </p>
          </div>
          <div className="p-2 rounded-xl bg-[#180e13]">
            <p className="text-[10px] text-[#9a858d] uppercase">Avg/{periodNoun}</p>
            <p className="text-xs font-mono font-bold text-[#E77A56] tabular-nums mt-0.5">
              {cigarettes.periodAvgPerBucket}
            </p>
          </div>
          <div className="p-2 rounded-xl bg-[#180e13]">
            <p className="text-[10px] text-[#9a858d] uppercase">All-Time</p>
            <p className="text-xs font-mono font-bold text-[#E9E0DB] tabular-nums mt-0.5">
              {cigarettes.historicalTotal}
            </p>
          </div>
          <div className="p-2 rounded-xl bg-[#180e13]">
            <p className="text-[10px] text-[#9a858d] uppercase">Smoke Days</p>
            <p className="text-xs font-mono font-bold text-[#E9E0DB] tabular-nums mt-0.5">
              {cigarettes.historicalActiveDays}d
            </p>
          </div>
        </div>
      </div>

      {/* SECTION 4: ALCOHOL CONSUMPTION, STANDARD DRINKS & VOLUME TRENDS */}
      <div className="shadow-gradient-card rounded-3xl p-4.5 shadow-lg space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Wine className="w-4 h-4 text-[#E77A56]" />
            <h3 className="text-xs font-bold text-[#E9E0DB] font-serif uppercase tracking-wider">
              Alcohol &amp; Standard Drinks
            </h3>
          </div>
          <span className="text-xs text-[#E77A56] font-mono font-bold tabular-nums text-right">
            {alcohol.periodTrackedLogs === 0 && alcohol.periodUntrackedLogs > 0
              ? `${alcohol.periodQuantity} drinks · ${alcohol.periodUntrackedLogs} untracked`
              : `${alcohol.periodStandardDrinks} std drinks`}
          </span>
        </div>

        {activeBucket && (
          <div className="px-3 py-2 rounded-xl bg-[#180e13] border border-[#2c1821] flex items-center justify-between text-[11px] font-mono tabular-nums">
            <span className="text-[#E77A56] font-semibold">{activeBucket.fullLabel}</span>
            <span className="text-[#E9E0DB]">
              {activeBucket.alcoholUnits > 0
                ? `${activeBucket.alcoholUnits} std`
                : activeBucket.untrackedAlcoholLogs > 0
                ? `${activeBucket.alcoholQuantity} drinks (untracked units)`
                : '0 drinks'}
              {activeBucket.alcoholVolumeMl > 0
                ? ` · ${formatVolumeDisplay(activeBucket.alcoholVolumeMl, preferences.volumeUnit)}`
                : ''}
            </span>
          </div>
        )}

        <div className="h-28 pt-2 flex items-end gap-1.5 justify-between border-b border-[#2b1720] pb-2">
          {buckets.map((b) => {
            const hasOnlyUntracked = b.alcoholUnits === 0 && b.untrackedAlcoholLogs > 0;
            const heightPercent = useQuantityBarsForAlcohol
              ? b.alcoholQuantity > 0
                ? Math.max(8, Math.round((b.alcoholQuantity / maxAlcQty) * 100))
                : 4
              : b.alcoholUnits > 0
              ? Math.max(8, Math.round((b.alcoholUnits / maxAlcUnits) * 100))
              : hasOnlyUntracked
              ? 14
              : 4;
            const isSelected = activeBucket?.key === b.key;

            return (
              <button
                key={b.key}
                type="button"
                onClick={() => setSelectedBucketKey(b.key)}
                className="flex-1 flex flex-col items-center gap-1 h-full justify-end focus:outline-none"
                aria-label={`${b.fullLabel}: ${b.alcoholUnits} standard drinks, ${b.alcoholQuantity} drinks`}
              >
                <div
                  style={{ height: `${heightPercent}%` }}
                  className={`w-full max-w-[24px] rounded-t-md transition-all ${
                    b.alcoholUnits > 0
                      ? isSelected
                        ? 'bg-gradient-to-t from-[#a33526] to-[#ffb294] ring-1 ring-[#ffd6c4]'
                        : 'bg-gradient-to-t from-[#6e231d] to-[#E77A56]'
                      : hasOnlyUntracked
                      ? isSelected
                        ? 'bg-[#3b2025] border border-dashed border-[#ffb294]'
                        : 'bg-[#2a1a1d] border border-dashed border-[#E77A56]/70'
                      : isSelected
                      ? 'bg-[#2a1820]'
                      : 'bg-[#1b1216]'
                  }`}
                />
                <span
                  className={`text-[9px] truncate w-full text-center font-mono ${
                    isSelected ? 'text-[#E9E0DB] font-bold' : 'text-[#8e7a83]'
                  }`}
                >
                  {b.shortLabel}
                </span>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-4 gap-2 text-center">
          <div className="p-2 rounded-xl bg-[#180e13]">
            <p className="text-[10px] text-[#9a858d] uppercase">Sober</p>
            <p className="text-xs font-mono font-bold text-[#E9E0DB] tabular-nums mt-0.5">
              {alcohol.soberBucketsCount}/{buckets.length}
            </p>
          </div>
          <div className="p-2 rounded-xl bg-[#180e13]">
            <p className="text-[10px] text-[#9a858d] uppercase">Volume</p>
            <p className="text-xs font-mono font-bold text-[#E9E0DB] tabular-nums mt-0.5">
              {formatVolumeDisplay(alcohol.periodVolumeMl, preferences.volumeUnit)}
            </p>
          </div>
          <div className="p-2 rounded-xl bg-[#180e13]">
            <p className="text-[10px] text-[#9a858d] uppercase">All Drinks</p>
            <p className="text-xs font-mono font-bold text-[#E9E0DB] tabular-nums mt-0.5">
              {alcohol.historicalQuantity}
            </p>
          </div>
          <div className="p-2 rounded-xl bg-[#180e13]">
            <p className="text-[10px] text-[#9a858d] uppercase">All Std</p>
            <p className="text-xs font-mono font-bold text-[#E77A56] tabular-nums mt-0.5">
              {alcohol.historicalTrackedLogs > 0 ? alcohol.historicalStandardDrinks : '—'}
            </p>
          </div>
        </div>

        {(alcoholConfigStatus.unconfiguredConfigs.length > 0 ||
          alcohol.historicalUntrackedLogs > 0) && (
          <div className="p-2.5 rounded-xl bg-[#211319]/80 border border-[#C94750]/30 text-[11px] text-[#cbb7bf] space-y-1">
            {alcoholConfigStatus.unconfiguredConfigs.length > 0 && (
              <p>
                <span className="text-amber-300 font-semibold">Unconfigured alcohol item(s):</span>{' '}
                {alcoholConfigStatus.unconfiguredConfigs.map((c) => c.name).join(', ')}. Set Standard
                Drinks per unit in Altar to track units on new logs.
              </p>
            )}
            {alcohol.historicalUntrackedLogs > 0 && (
              <p>
                {alcohol.historicalUntrackedLogs} logged alcohol entr
                {alcohol.historicalUntrackedLogs === 1 ? 'y lacks' : 'ies lack'} recorded standard-drink
                units (historical or unconfigured) and {alcohol.historicalUntrackedLogs === 1 ? 'is' : 'are'}{' '}
                excluded from unit totals without estimating values.
              </p>
            )}
          </div>
        )}
      </div>

      {/* SECTION 5: PAPA KARMA SUMMARY */}
      <div className="shadow-gradient-card rounded-2xl p-4 shadow-md">
        <div className="flex items-center justify-between mb-3 pb-2 border-b border-[#2b1720]">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-[#C94750]" />
            <h3 className="text-xs font-bold text-[#E9E0DB] font-serif uppercase tracking-wider">
              Karma Deducted by Indulgence (All-Time)
            </h3>
          </div>
        </div>
        {consumptions.length === 0 ? (
          <p className="text-xs text-[#8e7a83] py-3 text-center italic">No indulgences logged yet.</p>
        ) : (
          <div className="space-y-2">
            {Array.from(
              consumptions
                .reduce((map, c) => {
                  const key = c.typeName || (c.category === 'cigarette' ? 'Cigarettes' : 'Alcohol');
                  const curr = map.get(key) || {
                    name: key,
                    count: 0,
                    quantity: 0,
                    unitName: c.unitName || 'unit',
                    pointsSpent: 0,
                  };
                  curr.count += 1;
                  curr.quantity = roundTo2(curr.quantity + c.quantity);
                  curr.pointsSpent = roundTo2(curr.pointsSpent + (c.pointsCharged || 0));
                  map.set(key, curr);
                  return map;
                }, new Map<string, { name: string; count: number; quantity: number; unitName: string; pointsSpent: number }>())
                .values()
            )
              .sort((a, b) => b.pointsSpent - a.pointsSpent)
              .map((item) => (
                <div
                  key={item.name}
                  className="flex items-center justify-between text-xs py-1.5 border-b border-[#24131a] last:border-0"
                >
                  <div>
                    <span className="font-semibold text-[#E9E0DB] font-serif">{item.name}</span>
                    <span className="text-[10px] text-[#8e7a83] ml-2 font-mono tabular-nums">
                      {item.quantity} {item.unitName}
                      {item.quantity !== 1 ? 's' : ''} ({item.count} logs)
                    </span>
                  </div>
                  <span className="font-mono font-bold text-[#C94750] tabular-nums">
                    -{item.pointsSpent} Karma
                  </span>
                </div>
              ))}
          </div>
        )}
      </div>
    </div>
  );
};
