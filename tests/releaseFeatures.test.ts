/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import 'fake-indexeddb/auto';
import {
  DEFAULT_SETTINGS,
  calculateActivityPoints,
  createActivityWithTransaction,
  computeActivityStreakForTimestamp,
  getActivityStreakSummary,
  normalizeStreakConfig,
  resolveStreakMultiplier,
  shiftLocalDateKey,
  toLocalDateKey,
  validateStreakConfig,
} from '../src/engine/pointsEngine';
import {
  clearAllStores,
  executeAtomicBackupRestore,
  executeAtomicEntry,
  getAllFromStore,
  getAllSettingsEntries,
  resetDBInstanceForTesting,
  saveSetting,
  STORES,
} from '../src/db/indexedDB';
import {
  analyzeBackupForImport,
  buildCompleteBackupPayload,
  CURRENT_BACKUP_SCHEMA_VERSION,
  evaluateCurrentBackupReadiness,
  prepareRestorePlan,
  validateBackupPayloadBeforeExport,
} from '../src/services/backupIntegrity';
import {
  buildPeriodBuckets,
  computeComprehensiveStatistics,
  formatActivityRankingMetric,
  formatVolumeDisplay,
} from '../src/utils/statisticsEngine';
import {
  CURRENT_PROTOCOL_VERSION,
  watchBridgeService,
  WatchEntrySuccessPayload,
  WatchRequestEnvelope,
  WatchResponseEnvelope,
} from '../src/services/watchBridgeService';
import {
  ActivityRecord,
  ActivityTypeConfig,
  ConsumptionRecord,
  ConsumptionTypeConfig,
  IdempotencyReceipt,
  LedgerTransaction,
  PointsEngineSettings,
  UserPreferences,
} from '../src/types';

function makeLocalNoonIso(dateKey: string, hour: number = 12): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, m - 1, d, hour, 0, 0).toISOString();
}

async function runReleaseFeaturesTests() {
  console.log('\n--- Starting Sankalpa Release Features Test Suite ---');
  let passed = 0;
  let failed = 0;

  function assert(condition: boolean, testName: string) {
    if (condition) {
      console.log(`  ✓ ${testName}`);
      passed++;
    } else {
      console.error(`  ✗ ${testName}`);
      failed++;
    }
  }

  // =========================================================================
  // 1. Activity-Specific Streak Multipliers
  // =========================================================================
  console.log('\n[Test 1: Activity-Specific Streak Multipliers]');
  {
    const pranayamaConfig: ActivityTypeConfig = {
      id: 'pranayama_custom',
      name: 'Pranayama Breathwork',
      iconName: 'Sparkles',
      category: 'mindfulness',
      enabled: true,
      earnsPoints: true,
      calculationMethod: 'duration',
      durationIntervalMinutes: 10,
      pointsPerDurationInterval: 10,
      durationRounding: 'proportional',
      hasIntensityMultiplier: false,
      streakConfig: {
        enabled: true,
        thresholds: [
          { id: 't2', minDays: 29, multiplier: 1.5 },
          { id: 't1', minDays: 8, multiplier: 1.2 },
        ],
      },
    };

    const normalized = normalizeStreakConfig(pranayamaConfig.streakConfig)!;
    assert(
      normalized.thresholds[0].minDays === 8 && normalized.thresholds[1].minDays === 29,
      'Normalizes and sorts thresholds ascending by minDays'
    );

    // Non-stacking highest tier resolution
    assert(resolveStreakMultiplier(1, normalized).multiplier === 1.0, 'Days 1–7 default to 1.0x');
    assert(resolveStreakMultiplier(7, normalized).multiplier === 1.0, 'Day 7 remains 1.0x before Day 8 threshold');
    assert(resolveStreakMultiplier(8, normalized).multiplier === 1.2, 'Day 8 unlocks 1.2x tier');
    assert(resolveStreakMultiplier(28, normalized).multiplier === 1.2, 'Day 28 stays in 1.2x tier');
    assert(resolveStreakMultiplier(29, normalized).multiplier === 1.5, 'Day 29 upgrades to 1.5x (highest tier, not stacked 1.8x)');

    const baseDate = '2026-06-30';
    const historyActivities: ActivityRecord[] = [];

    // 7 consecutive prior days (June 23..29) for pranayama_custom
    for (let i = 7; i >= 1; i--) {
      const dk = shiftLocalDateKey(baseDate, -i);
      historyActivities.push({
        id: `act_p_${i}`,
        typeId: 'pranayama_custom',
        typeName: 'Pranayama Breathwork',
        calculationMethod: 'duration',
        durationMinutes: 10,
        timestamp: makeLocalNoonIso(dk, 9),
        pointsEarned: 10,
        transactionId: `tx_p_${i}`,
        createdAt: makeLocalNoonIso(dk, 9),
        updatedAt: makeLocalNoonIso(dk, 9),
      });
    }

    // Add unrelated running activity on even earlier day to verify independence
    historyActivities.push({
      id: 'act_run_unrelated',
      typeId: 'running',
      typeName: 'Running',
      calculationMethod: 'duration',
      durationMinutes: 15,
      timestamp: makeLocalDateKeyNoon('2026-06-22'),
      pointsEarned: 30,
      transactionId: 'tx_run_unrelated',
      createdAt: makeLocalDateKeyNoon('2026-06-22'),
      updatedAt: makeLocalDateKeyNoon('2026-06-22'),
    });

    const day8Calc = createActivityWithTransaction({
      id: 'act_p_day8_a',
      config: pranayamaConfig,
      durationMinutes: 20, // 20 base Karma
      timestamp: makeLocalNoonIso(baseDate, 8),
      existingActivities: historyActivities,
    });
    assert(
      day8Calc.activity.streakDays === 8 &&
        day8Calc.activity.streakMultiplierApplied === 1.2 &&
        day8Calc.transaction.points === 24,
      'Day 8 entry applies 1.2x streak multiplier independently (20 * 1.2 = 24 Karma)'
    );
    assert(
      !day8Calc.transaction.notes?.toLowerCase().includes('point') &&
        !day8Calc.transaction.notes?.toLowerCase().includes('pts'),
      'Activity streak breakdown uses Karma terminology without Points/pts'
    );

    // Same-day second entry shares Day 8 without advancing to Day 9
    const withFirstDay8 = [...historyActivities, day8Calc.activity];
    const day8Second = createActivityWithTransaction({
      id: 'act_p_day8_b',
      config: pranayamaConfig,
      durationMinutes: 20,
      timestamp: makeLocalNoonIso(baseDate, 19),
      existingActivities: withFirstDay8,
    });
    assert(
      day8Second.activity.streakDays === 8 &&
        day8Second.activity.streakMultiplierApplied === 1.2 &&
        day8Second.transaction.points === 24,
      'Multiple entries on same calendar day share Day 8 tier without incrementing >1/day'
    );

    // Unrelated running entry remains on Day 1 (1.0x)
    const runCfg: ActivityTypeConfig = {
      ...DEFAULT_SETTINGS.activityTypes.find((a) => a.id === 'running')!,
      streakConfig: {
        enabled: true,
        thresholds: [{ id: 'r1', minDays: 3, multiplier: 1.3 }],
      },
    };
    const runCalc = computeActivityStreakForTimestamp({
      activityTypeId: 'running',
      timestamp: makeLocalNoonIso(baseDate, 10),
      existingActivities: withFirstDay8,
    });
    assert(
      runCalc.streakDays === 1,
      'Other activity maintains independent streak counter (missed days reset running to Day 1)'
    );

    // Reversed activity breaks streak
    const reversedSet = new Set<string>(['act_p_1']); // Day June 29 reversed -> gap before June 30
    const brokenAfterReversal = computeActivityStreakForTimestamp({
      activityTypeId: 'pranayama_custom',
      timestamp: makeLocalNoonIso(baseDate, 12),
      existingActivities: historyActivities,
      reversedActivityIds: reversedSet,
    });
    assert(
      brokenAfterReversal.streakDays === 1,
      'Reversed transaction on previous day resets target day streak back to Day 1'
    );

    // Gap day reset check (July 2 after June 30 skips July 1)
    const gapCalc = computeActivityStreakForTimestamp({
      activityTypeId: 'pranayama_custom',
      timestamp: makeLocalNoonIso('2026-07-02', 12),
      existingActivities: withFirstDay8,
    });
    assert(
      gapCalc.streakDays === 1,
      'Missing one full calendar day resets consecutive streak to Day 1'
    );

    // Bridge online & offline entry with activity streak
    await resetDBInstanceForTesting();
    await clearAllStores();
    const bridgeSettings: PointsEngineSettings = {
      ...DEFAULT_SETTINGS,
      activityTypes: [pranayamaConfig, ...DEFAULT_SETTINGS.activityTypes],
    };
    watchBridgeService.updateSettings(bridgeSettings);

    for (const act of historyActivities.filter((a) => a.typeId === 'pranayama_custom')) {
      await executeAtomicEntry({
        storeName: STORES.ACTIVITIES,
        record: act,
        transaction: {
          id: act.transactionId,
          timestamp: act.timestamp,
          type: 'reward',
          points: act.pointsEarned,
          description: act.typeName,
          activityId: act.id,
          status: 'active',
          createdAt: act.createdAt,
          updatedAt: act.updatedAt,
        },
        clientRequestId: `seed_${act.id}`,
        currentBalance: 0,
      });
    }

    const watchOfflineReq: WatchRequestEnvelope = {
      protocolVersion: CURRENT_PROTOCOL_VERSION,
      messagePath: '/sankalpa/create_entry',
      clientRequestId: 'watch_streak_day8_001',
      payload: {
        category: 'punya',
        typeId: 'pranayama_custom',
        durationMinutes: 20, // 20 base -> Day 8 => 24 Karma
        timestamp: makeLocalNoonIso(baseDate, 14),
      },
    };
    const watchResp = (await watchBridgeService.handleIncomingMessage(
      'watch_node_1',
      '/sankalpa/create_entry',
      JSON.stringify(watchOfflineReq)
    )) as WatchResponseEnvelope<WatchEntrySuccessPayload>;

    assert(watchResp.status === 'success', 'Watch bridge commits offline-timestamped streak entry');
    assert(
      watchResp.payload?.pointsAwarded === 24,
      'Watch bridge applies activity streak multiplier (Day 8 -> 24 Karma) from IndexedDB history'
    );

    // Live streak summary helper
    const summary = getActivityStreakSummary({
      activityConfig: pranayamaConfig,
      existingActivities: withFirstDay8,
      referenceDate: new Date(2026, 5, 30, 18, 0, 0),
    });
    assert(
      summary.currentStreakDays === 8 &&
        summary.currentMultiplier === 1.2 &&
        summary.nextThreshold?.minDays === 29 &&
        summary.daysToNextThreshold === 21,
      'getActivityStreakSummary computes current streak, multiplier, next tier & days remaining'
    );

    // Direct calculation helper check
    const directRes = calculateActivityPoints(
      runCfg,
      { durationMinutes: 30, intensity: 'moderate' },
      DEFAULT_SETTINGS,
      { streakDays: 5 }
    );
    assert(directRes.streakMultiplier === 1.3 && directRes.totalPoints === 78, 'Duration activity applies streak multiplier to base + duration Karma');
  }

  // =========================================================================
  // 2. Complete Atomic Backup & Restore (Schema v3)
  // =========================================================================
  console.log('\n[Test 2: Complete Atomic Backup & Restore System]');
  {
    await resetDBInstanceForTesting();
    await clearAllStores();

    const customSettings: PointsEngineSettings = {
      intensityMultipliers: { low: 0.7, moderate: 1.0, high: 1.4, vigorous: 1.8 },
      bonusRules: {
        durationBonusThresholdMinutes: 60,
        durationBonusPoints: 25,
        dailyStreakBonusEnabled: false,
        dailyStreakBonusPoints: 0,
      },
      activityTypes: [
        {
          id: 'custom_kriya',
          name: 'Kriya Sadhana',
          iconName: 'Sparkles',
          category: 'mindfulness',
          enabled: true,
          earnsPoints: true,
          calculationMethod: 'duration',
          durationIntervalMinutes: 15,
          pointsPerDurationInterval: 45,
          durationRounding: 'proportional',
          hasIntensityMultiplier: false,
          streakConfig: {
            enabled: true,
            thresholds: [
              { id: 's1', minDays: 5, multiplier: 1.25 },
              { id: 's2', minDays: 21, multiplier: 1.75 },
            ],
          },
        },
      ],
      consumptionTypes: [
        {
          id: 'craft_ipa',
          name: 'Craft IPA Can',
          iconName: 'Wine',
          category: 'alcohol',
          enabled: true,
          unitName: 'can',
          chargingMethod: 'per_unit',
          pointsPerUnit: 18,
          allowDecimals: true,
          maxQuantity: 12,
          hasAlcoholDetails: true,
          standardDrinksPerUnit: 1.6,
        },
      ],
    };

    const customPrefs: UserPreferences = {
      volumeUnit: 'oz',
      firstDayOfWeek: 0,
      theme: 'dark',
      hasCompletedOnboarding: true,
      highContrast: true,
      altarSection: 'punya',
      defaultStatsPeriod: 'weekly',
    };

    const readiness = evaluateCurrentBackupReadiness({
      settings: customSettings,
      preferences: customPrefs,
      idempotencyReceiptsCount: 1,
    });
    assert(
      readiness.isComplete &&
        readiness.label === 'Complete Backup Ready' &&
        readiness.streakConfigsCount === 1 &&
        readiness.alcoholConfiguredCount === 1,
      'Backup readiness evaluator accurately reports completeness & config counts'
    );

    const sampleActivity: ActivityRecord = {
      id: 'act_bkp_1',
      typeId: 'custom_kriya',
      typeName: 'Kriya Sadhana',
      calculationMethod: 'duration',
      durationMinutes: 15,
      timestamp: '2026-06-15T07:00:00.000Z',
      pointsEarned: 45,
      transactionId: 'tx_bkp_1',
      streakDays: 1,
      streakMultiplierApplied: 1,
      createdAt: '2026-06-15T07:00:00.000Z',
      updatedAt: '2026-06-15T07:00:00.000Z',
    };
    const sampleConsumption: ConsumptionRecord = {
      id: 'cns_bkp_1',
      typeId: 'craft_ipa',
      typeName: 'Craft IPA Can',
      category: 'alcohol',
      quantity: 2,
      unitName: 'can',
      standardUnits: 3.2,
      volumeMl: 710,
      timestamp: '2026-06-15T20:00:00.000Z',
      pointsCharged: 36,
      transactionId: 'tx_bkp_2',
      createdAt: '2026-06-15T20:00:00.000Z',
      updatedAt: '2026-06-15T20:00:00.000Z',
    };
    const sampleTxs: LedgerTransaction[] = [
      {
        id: 'tx_bkp_2',
        timestamp: '2026-06-15T20:00:00.000Z',
        type: 'consumption',
        points: -36,
        description: 'Craft IPA Can (2 cans)',
        consumptionId: 'cns_bkp_1',
        status: 'active',
        createdAt: '2026-06-15T20:00:00.000Z',
        updatedAt: '2026-06-15T20:00:00.000Z',
      },
      {
        id: 'tx_bkp_1',
        timestamp: '2026-06-15T07:00:00.000Z',
        type: 'reward',
        points: 45,
        description: 'Kriya Sadhana (15m)',
        activityId: 'act_bkp_1',
        status: 'active',
        createdAt: '2026-06-15T07:00:00.000Z',
        updatedAt: '2026-06-15T07:00:00.000Z',
      },
    ];
    const sampleReceipts: IdempotencyReceipt[] = [
      {
        clientRequestId: 'watch_bkp_req_1',
        status: 'completed',
        actionType: 'activity',
        recordId: 'act_bkp_1',
        transactionId: 'tx_bkp_1',
        pointsAwarded: 45,
        resultingBalance: 45,
        createdAt: '2026-06-15T07:00:00.000Z',
      },
    ];

    const v3Payload = buildCompleteBackupPayload({
      activities: [sampleActivity],
      consumptions: [sampleConsumption],
      transactions: sampleTxs,
      idempotencyReceipts: sampleReceipts,
      settings: customSettings,
      preferences: customPrefs,
      settingsStoreRecords: [
        { key: 'custom_plugin_flag', value: { enabled: true } },
      ],
      uiState: { welcomeCompleted: true, altarSection: 'punya' },
    });

    const preExportCheck = validateBackupPayloadBeforeExport(v3Payload);
    assert(preExportCheck.valid && v3Payload.schemaVersion === CURRENT_BACKUP_SCHEMA_VERSION, 'Exports valid schemaVersion 3 backup');
    assert(
      v3Payload.configurations?.streakConfigurations.length === 1 &&
        v3Payload.configurations.consumptionTypes[0].standardDrinksPerUnit === 1.6 &&
        v3Payload.uiState?.altarSection === 'punya',
      'v3 backup captures custom activity/consumption configs, streak tiers, alcohol units, and uiState'
    );

    const rawBackupJson = JSON.stringify(v3Payload);
    const preview = analyzeBackupForImport(rawBackupJson);
    assert(
      preview.valid &&
        preview.completeness === 'complete' &&
        preview.activityTypesCount === 1 &&
        preview.consumptionTypesCount === 1 &&
        preview.streakEnabledCount === 1 &&
        preview.alcoholConfiguredCount === 1 &&
        preview.receiptsCount === 1,
      'Import analyzer accurately previews v3 custom configurations & record counts'
    );

    // Reject corrupt JSON cleanly
    const corruptPreview = analyzeBackupForImport('{"appName":"Nasha Ledger",');
    assert(!corruptPreview.valid && Boolean(corruptPreview.error), 'Corrupt backup JSON is rejected with clear error');

    // Simulate clean device (reinstall with defaults) -> Replace mode restore
    await saveSetting('engine_settings', DEFAULT_SETTINGS);
    const replaceRes = prepareRestorePlan({
      rawJson: rawBackupJson,
      mode: 'replace',
      currentActivities: [],
      currentConsumptions: [],
      currentTransactions: [],
      currentReceipts: [],
      currentSettings: DEFAULT_SETTINGS,
      currentPreferences: {
        volumeUnit: 'ml',
        firstDayOfWeek: 1,
        theme: 'dark',
        hasCompletedOnboarding: false,
        highContrast: false,
      },
      currentSettingsRecords: [],
    });
    assert(replaceRes.success, 'Replace restore plan succeeds');

    if (replaceRes.success) {
      await executeAtomicBackupRestore({
        activities: replaceRes.plan.activities,
        consumptions: replaceRes.plan.consumptions,
        transactions: replaceRes.plan.transactions,
        idempotencyReceipts: replaceRes.plan.idempotencyReceipts,
        settingsRecords: replaceRes.plan.settingsRecords,
      });
    }

    const restoredActs = await getAllFromStore<ActivityRecord>(STORES.ACTIVITIES);
    const restoredCons = await getAllFromStore<ConsumptionRecord>(STORES.CONSUMPTIONS);
    const restoredTxs = await getAllFromStore<LedgerTransaction>(STORES.TRANSACTIONS);
    const restoredReceipts = await getAllFromStore<IdempotencyReceipt>(STORES.IDEMPOTENCY_RECEIPTS);
    const restoredSettingsEntries = await getAllSettingsEntries();
    const restoredEngine = restoredSettingsEntries.find((e) => e.key === 'engine_settings')
      ?.value as PointsEngineSettings;
    const restoredPrefs = restoredSettingsEntries.find((e) => e.key === 'user_preferences')
      ?.value as UserPreferences;
    const restoredExtra = restoredSettingsEntries.find((e) => e.key === 'custom_plugin_flag')
      ?.value as { enabled: boolean };

    assert(
      restoredActs.length === 1 &&
        restoredCons.length === 1 &&
        restoredTxs.length === 2 &&
        restoredReceipts.length === 1,
      'Atomic Replace restore persists all ledger records & receipts into IndexedDB'
    );
    assert(
      restoredEngine?.activityTypes.length === 1 &&
        restoredEngine.activityTypes[0].id === 'custom_kriya' &&
        restoredEngine.activityTypes[0].streakConfig?.thresholds[1].multiplier === 1.75 &&
        restoredEngine.consumptionTypes[0].standardDrinksPerUnit === 1.6 &&
        restoredEngine.intensityMultipliers.vigorous === 1.8 &&
        restoredEngine.bonusRules.durationBonusPoints === 25,
      'Replace restore restores exact custom activity/consumption types, streak rules, alcohol drinks, multipliers & bonus rules (no reset to defaults)'
    );
    assert(
      restoredPrefs?.volumeUnit === 'oz' &&
        restoredPrefs.firstDayOfWeek === 0 &&
        restoredExtra?.enabled === true,
      'Replace restore preserves user preferences and extra settings store records'
    );

    // Intentionally empty array check (should NOT fall back to DEFAULT_ACTIVITY_TYPES)
    const emptyActPayload = buildCompleteBackupPayload({
      activities: [],
      consumptions: [],
      transactions: [],
      idempotencyReceipts: [],
      settings: { ...customSettings, activityTypes: [] },
      preferences: customPrefs,
    });
    const emptyPlan = prepareRestorePlan({
      rawJson: JSON.stringify(emptyActPayload),
      mode: 'replace',
      currentActivities: restoredActs,
      currentConsumptions: restoredCons,
      currentTransactions: restoredTxs,
      currentReceipts: restoredReceipts,
      currentSettings: restoredEngine,
      currentPreferences: restoredPrefs,
      currentSettingsRecords: restoredSettingsEntries,
    });
    assert(
      emptyPlan.success && emptyPlan.plan.settings.activityTypes.length === 0,
      'Intentionally empty activityTypes [] is preserved rather than replaced by defaults'
    );

    // Merge mode + Legacy v1 import without settings keeps current custom configs
    const legacyV1Json = JSON.stringify({
      schemaVersion: 1,
      exportedAt: '2026-01-05T10:00:00.000Z',
      appName: 'Nasha Ledger',
      activities: [
        sampleActivity, // duplicate ID already present on device -> should deduplicate
        {
          id: 'act_legacy_2',
          typeId: 'custom_kriya',
          typeName: 'Kriya Sadhana',
          calculationMethod: 'duration',
          durationMinutes: 15,
          timestamp: '2026-01-05T09:00:00.000Z',
          pointsEarned: 45,
          transactionId: 'tx_legacy_2',
          createdAt: '2026-01-05T09:00:00.000Z',
          updatedAt: '2026-01-05T09:00:00.000Z',
        },
      ],
      consumptions: [],
      transactions: [
        ...sampleTxs, // duplicate IDs -> deduplicated
        {
          id: 'tx_legacy_2',
          timestamp: '2026-01-05T09:00:00.000Z',
          type: 'reward',
          points: 45,
          description: 'Legacy Kriya',
          activityId: 'act_legacy_2',
          status: 'active',
          createdAt: '2026-01-05T09:00:00.000Z',
          updatedAt: '2026-01-05T09:00:00.000Z',
        },
      ],
    });
    const mergeLegacyPlan = prepareRestorePlan({
      rawJson: legacyV1Json,
      mode: 'merge',
      currentActivities: restoredActs,
      currentConsumptions: restoredCons,
      currentTransactions: restoredTxs,
      currentReceipts: restoredReceipts,
      currentSettings: restoredEngine,
      currentPreferences: restoredPrefs,
      currentSettingsRecords: restoredSettingsEntries,
    });
    assert(
      mergeLegacyPlan.success &&
        mergeLegacyPlan.plan.activities.length === 2 &&
        mergeLegacyPlan.plan.transactions.length === 3 &&
        mergeLegacyPlan.plan.settings.activityTypes[0].id === 'custom_kriya',
      'Merge mode deduplicates overlapping IDs and preserves custom device configurations on legacy v1 import'
    );

    // Transactional rollback safety on failed restore write (duplicate key missing on malformed record)
    let threwOnMalformedRestore = false;
    try {
      await executeAtomicBackupRestore({
        activities: [{ bad: true } as unknown as ActivityRecord], // missing 'id' keyPath triggers IDB DataError & aborts tx
        consumptions: [],
        transactions: [],
        idempotencyReceipts: [],
        settingsRecords: [{ key: 'engine_settings', value: DEFAULT_SETTINGS }],
      });
    } catch {
      threwOnMalformedRestore = true;
    }
    const actsAfterFailedRestore = await getAllFromStore<ActivityRecord>(STORES.ACTIVITIES);
    const engineAfterFailedRestore = (await getAllSettingsEntries()).find(
      (e) => e.key === 'engine_settings'
    )?.value as PointsEngineSettings;
    assert(
      threwOnMalformedRestore &&
        actsAfterFailedRestore.length === 1 &&
        actsAfterFailedRestore[0].id === 'act_bkp_1' &&
        engineAfterFailedRestore.activityTypes[0].id === 'custom_kriya',
      'Failed atomic backup restore rolls back completely without wiping prior data or reverting configs'
    );
  }

  // =========================================================================
  // 3. Statistics & Insights Engine
  // =========================================================================
  console.log('\n[Test 3: Statistics & Insights Engine]');
  {
    const refDate = new Date(2026, 6, 15, 12, 0, 0); // Wed Jul 15, 2026
    const sundayBuckets = buildPeriodBuckets('weekly', {
      firstDayOfWeek: 0,
      referenceDate: refDate,
      weeklyCount: 4,
    });
    const mondayBuckets = buildPeriodBuckets('weekly', {
      firstDayOfWeek: 1,
      referenceDate: refDate,
      weeklyCount: 4,
    });
    assert(
      sundayBuckets[sundayBuckets.length - 1].startKey === '2026-07-12' &&
        mondayBuckets[mondayBuckets.length - 1].startKey === '2026-07-13',
      'Weekly buckets respect firstDayOfWeek (Sunday Jul 12 vs Monday Jul 13)'
    );

    const dailyBuckets = buildPeriodBuckets('daily', { referenceDate: refDate, dailyCount: 14 });
    const monthlyBuckets = buildPeriodBuckets('monthly', { referenceDate: refDate, monthlyCount: 6 });
    assert(dailyBuckets.length === 14 && monthlyBuckets.length === 6, 'Daily (14) and Monthly (6) bucket builders return exact horizons');
    assert(
      formatVolumeDisplay(500, 'ml') === '500 ml' && formatVolumeDisplay(295.735, 'oz') === '10 oz',
      'Volume display honors ml and oz preference cleanly'
    );

    const medCfg: ActivityTypeConfig = {
      id: 'meditation',
      name: 'Meditation',
      iconName: 'Heart',
      category: 'mindfulness',
      enabled: true,
      earnsPoints: true,
      calculationMethod: 'duration',
      durationIntervalMinutes: 10,
      pointsPerDurationInterval: 10,
      durationRounding: 'proportional',
      streakConfig: {
        enabled: true,
        thresholds: [{ id: 'm1', minDays: 2, multiplier: 1.5 }],
      },
    };
    const pushCfg: ActivityTypeConfig = {
      id: 'pushups',
      name: 'Push-ups',
      iconName: 'Dumbbell',
      category: 'strength',
      enabled: true,
      earnsPoints: true,
      calculationMethod: 'repetition',
      repetitionIntervalCount: 20,
      pointsPerRepetitionInterval: 10,
      repetitionRounding: 'proportional',
    };

    const statsActs: ActivityRecord[] = [
      {
        id: 'sa_1',
        typeId: 'meditation',
        typeName: 'Meditation',
        calculationMethod: 'duration',
        durationMinutes: 30,
        timestamp: makeLocalNoonIso('2026-07-14', 8),
        pointsEarned: 30,
        transactionId: 'stx_1',
        createdAt: makeLocalNoonIso('2026-07-14', 8),
        updatedAt: makeLocalNoonIso('2026-07-14', 8),
      },
      {
        id: 'sa_2',
        typeId: 'meditation',
        typeName: 'Meditation',
        calculationMethod: 'duration',
        durationMinutes: 40,
        timestamp: makeLocalNoonIso('2026-07-15', 8),
        pointsEarned: 60,
        transactionId: 'stx_2',
        createdAt: makeLocalNoonIso('2026-07-15', 8),
        updatedAt: makeLocalNoonIso('2026-07-15', 8),
      },
      {
        id: 'sa_3',
        typeId: 'pushups',
        typeName: 'Push-ups',
        calculationMethod: 'repetition',
        repetitions: 100,
        timestamp: makeLocalNoonIso('2026-07-15', 9),
        pointsEarned: 50,
        transactionId: 'stx_3',
        createdAt: makeLocalNoonIso('2026-07-15', 9),
        updatedAt: makeLocalNoonIso('2026-07-15', 9),
      },
    ];

    const statsCons: ConsumptionRecord[] = [
      {
        id: 'sc_cig_1',
        typeId: 'cigarette',
        typeName: 'Cigarettes',
        category: 'smoking',
        quantity: 4,
        unitName: 'cigarette',
        timestamp: makeLocalNoonIso('2026-07-14', 18),
        pointsCharged: 40,
        transactionId: 'stx_c1',
        createdAt: makeLocalNoonIso('2026-07-14', 18),
        updatedAt: makeLocalNoonIso('2026-07-14', 18),
      },
      {
        id: 'sc_alc_tracked',
        typeId: 'alcohol',
        typeName: 'Alcoholic Drink',
        category: 'alcohol',
        quantity: 2,
        unitName: 'drink',
        volumeMl: 330,
        standardUnits: 2.6,
        pureAlcoholGrams: 26,
        timestamp: makeLocalNoonIso('2026-07-15', 21),
        pointsCharged: 30,
        transactionId: 'stx_c2',
        createdAt: makeLocalNoonIso('2026-07-15', 21),
        updatedAt: makeLocalNoonIso('2026-07-15', 21),
      },
      {
        id: 'sc_alc_unconfigured',
        typeId: 'alcohol',
        typeName: 'Alcoholic Drink',
        category: 'alcohol',
        quantity: 1,
        unitName: 'drink',
        // standardUnits intentionally undefined (unconfigured)
        timestamp: makeLocalNoonIso('2026-07-13', 21),
        pointsCharged: 15,
        transactionId: 'stx_c3',
        createdAt: makeLocalNoonIso('2026-07-13', 21),
        updatedAt: makeLocalNoonIso('2026-07-13', 21),
      },
    ];

    const statsTxs: LedgerTransaction[] = [
      { id: 'stx_1', timestamp: makeLocalNoonIso('2026-07-14', 8), type: 'reward', points: 30, description: 'Med', activityId: 'sa_1', status: 'active', createdAt: '', updatedAt: '' },
      { id: 'stx_2', timestamp: makeLocalNoonIso('2026-07-15', 8), type: 'reward', points: 60, description: 'Med', activityId: 'sa_2', status: 'active', createdAt: '', updatedAt: '' },
      { id: 'stx_3', timestamp: makeLocalNoonIso('2026-07-15', 9), type: 'reward', points: 50, description: 'Pushups', activityId: 'sa_3', status: 'active', createdAt: '', updatedAt: '' },
      { id: 'stx_c1', timestamp: makeLocalNoonIso('2026-07-14', 18), type: 'consumption', points: -40, description: 'Cig', consumptionId: 'sc_cig_1', status: 'active', createdAt: '', updatedAt: '' },
      { id: 'stx_c2', timestamp: makeLocalNoonIso('2026-07-15', 21), type: 'consumption', points: -30, description: 'Alc', consumptionId: 'sc_alc_tracked', status: 'active', createdAt: '', updatedAt: '' },
      { id: 'stx_c3', timestamp: makeLocalNoonIso('2026-07-13', 21), type: 'consumption', points: -15, description: 'Alc', consumptionId: 'sc_alc_unconfigured', status: 'active', createdAt: '', updatedAt: '' },
    ];

    const allRes = computeComprehensiveStatistics({
      mode: 'daily',
      firstDayOfWeek: 1,
      activities: statsActs,
      consumptions: statsCons,
      transactions: statsTxs,
      activityTypes: [medCfg, pushCfg],
      consumptionTypes: DEFAULT_SETTINGS.consumptionTypes,
      selectedActivityTypeId: 'all',
      referenceDate: refDate,
      dailyCount: 14,
    });

    assert(
      allRes.cigarettes.periodTotal === 4 &&
        allRes.cigarettes.zeroBucketsCount === 13 &&
        allRes.cigarettes.historicalTotal === 4,
      'Cigarettes stats accurately count period total and zero-cigarette days'
    );
    assert(
      allRes.alcohol.periodQuantity === 3 &&
        allRes.alcohol.periodStandardDrinks === 2.6 &&
        allRes.alcohol.periodVolumeMl === 660 &&
        allRes.alcohol.periodTrackedLogs === 1 &&
        allRes.alcohol.periodUntrackedLogs === 1 &&
        allRes.alcohol.soberBucketsCount === 12,
      'Alcohol stats separate tracked (2.6 std drinks, 660 ml) vs unconfigured logs without fabricating units or marking unconfigured days sober'
    );
    assert(
      allRes.activityStats.periodCount === 3 &&
        allRes.activityStats.periodKarma === 140 &&
        allRes.activityStats.personalRecords.longestStreakDays === 2 &&
        allRes.activityStats.personalRecords.bestKarmaSession?.value === 60 &&
        allRes.activityStats.personalRecords.longestDurationSession?.value === 40 &&
        allRes.activityStats.personalRecords.highestRepSession?.value === 100 &&
        allRes.activityStats.mostFrequentTop[0].typeId === 'meditation' &&
        allRes.activityStats.highestKarmaTop[0].typeId === 'meditation',
      'All-activity Insights compute personal records, rankings, and active streaks accurately'
    );

    const filteredPushRes = computeComprehensiveStatistics({
      mode: 'daily',
      firstDayOfWeek: 1,
      activities: statsActs,
      consumptions: statsCons,
      transactions: statsTxs,
      activityTypes: [medCfg, pushCfg],
      consumptionTypes: DEFAULT_SETTINGS.consumptionTypes,
      selectedActivityTypeId: 'pushups',
      referenceDate: refDate,
      dailyCount: 14,
    });
    assert(
      filteredPushRes.activityStats.periodCount === 1 &&
        filteredPushRes.activityStats.periodKarma === 50 &&
        filteredPushRes.activityStats.periodReps === 100 &&
        filteredPushRes.activityStats.mostFrequentTop.length === 2 &&
        filteredPushRes.activityStats.totalActiveCount === 3,
      'Individual activity Explorer filter narrows chart & totals to Push-ups while preserving global leaderboard & totalActiveCount'
    );

    // Reversed record exclusion in totalActiveCount + config-driven repetition/fixed/duration units
    const fixedCfg: ActivityTypeConfig = {
      id: 'med_fixed',
      name: 'Morning Silence',
      iconName: 'Heart',
      category: 'mindfulness',
      enabled: true,
      earnsPoints: true,
      calculationMethod: 'fixed',
      fixedPoints: 15,
    };
    const reversedStatsActs: ActivityRecord[] = [
      ...statsActs,
      {
        id: 'sa_reversed',
        typeId: 'meditation',
        typeName: 'Meditation',
        calculationMethod: 'duration',
        durationMinutes: 60,
        timestamp: makeLocalNoonIso('2026-07-15', 10),
        pointsEarned: 60,
        transactionId: 'stx_rev',
        createdAt: makeLocalNoonIso('2026-07-15', 10),
        updatedAt: makeLocalNoonIso('2026-07-15', 10),
      },
      {
        id: 'sa_fixed',
        typeId: 'med_fixed',
        typeName: 'Morning Silence',
        calculationMethod: 'fixed',
        timestamp: makeLocalNoonIso('2026-07-15', 11),
        pointsEarned: 15,
        transactionId: 'stx_fixed',
        createdAt: makeLocalNoonIso('2026-07-15', 11),
        updatedAt: makeLocalNoonIso('2026-07-15', 11),
      },
    ];
    const reversedStatsTxs: LedgerTransaction[] = [
      ...statsTxs,
      { id: 'stx_rev', timestamp: makeLocalNoonIso('2026-07-15', 10), type: 'reward', points: 60, description: 'Reversed', activityId: 'sa_reversed', status: 'reversed', createdAt: '', updatedAt: '' },
      { id: 'stx_fixed', timestamp: makeLocalNoonIso('2026-07-15', 11), type: 'reward', points: 15, description: 'Fixed', activityId: 'sa_fixed', status: 'active', createdAt: '', updatedAt: '' },
    ];
    const extraTypesWithStreaks: ActivityTypeConfig[] = [
      medCfg,
      pushCfg,
      fixedCfg,
      { ...medCfg, id: 's3', name: 'Breathwork', streakConfig: { enabled: true, thresholds: [{ id: 'b1', minDays: 2, multiplier: 1.1 }] } },
      { ...medCfg, id: 's4', name: 'Journaling', streakConfig: { enabled: true, thresholds: [{ id: 'j1', minDays: 3, multiplier: 1.2 }] } },
      { ...medCfg, id: 's5', name: 'Cold Plunge', streakConfig: { enabled: true, thresholds: [{ id: 'c1', minDays: 4, multiplier: 1.3 }] } },
      { ...medCfg, id: 's6', name: 'Reading', streakConfig: { enabled: true, thresholds: [{ id: 'r1', minDays: 5, multiplier: 1.4 }] } },
    ];
    const statsWithRevRes = computeComprehensiveStatistics({
      mode: 'daily',
      firstDayOfWeek: 1,
      activities: reversedStatsActs,
      consumptions: statsCons,
      transactions: reversedStatsTxs,
      activityTypes: extraTypesWithStreaks,
      consumptionTypes: DEFAULT_SETTINGS.consumptionTypes,
      selectedActivityTypeId: 'all',
      referenceDate: refDate,
      dailyCount: 14,
    });
    const pushRank = statsWithRevRes.activityStats.highestKarmaTop.find((r) => r.typeId === 'pushups')!;
    const medRank = statsWithRevRes.activityStats.highestKarmaTop.find((r) => r.typeId === 'meditation')!;
    const fixedRank = statsWithRevRes.activityStats.highestKarmaTop.find((r) => r.typeId === 'med_fixed')!;
    const applicableStreaks = statsWithRevRes.activityStats.streakSummaries.filter(
      (s) => s.enabled || s.currentStreakDays > 0 || s.longestStreakDays > 0
    );

    assert(
      statsWithRevRes.activityStats.totalActiveCount === 4 && statsWithRevRes.activityStats.historicalCount === 4,
      'All Disciplines active count excludes reversed records (4 active out of 5 stored)'
    );
    assert(
      applicableStreaks.length === 7,
      'Statistics engine exposes all 7 applicable streak summaries without silent 4-item truncation'
    );
    assert(
      formatActivityRankingMetric(pushRank) === '100 reps' &&
        formatActivityRankingMetric(medRank) === '70m' &&
        formatActivityRankingMetric(fixedRank) === 'Fixed',
      'Ranking metric formatter uses activity configuration (100 reps, 70m, Fixed)'
    );
  }

  // =========================================================================
  // 4. Streak Configuration Validation & Backup Rejection Guards
  // =========================================================================
  console.log('\n[Test 4: Streak Configuration Validation]');
  {
    assert(
      !validateStreakConfig({
        enabled: true,
        thresholds: [{ id: 't1', minDays: 8, multiplier: 0.9 }],
      }).valid,
      'Rejects streak multiplier below 1.0'
    );
    assert(
      !validateStreakConfig({
        enabled: true,
        thresholds: [],
      }).valid,
      'Rejects enabled streak configuration with zero thresholds'
    );
    assert(
      !validateStreakConfig({
        enabled: true,
        thresholds: [
          { id: 't1', minDays: 8, multiplier: 1.2 },
          { id: 't2', minDays: 8, multiplier: 1.5 },
        ],
      }).valid,
      'Rejects duplicate day thresholds'
    );
    assert(
      !validateStreakConfig({
        enabled: true,
        thresholds: [{ id: 't1', minDays: 2.5, multiplier: 1.2 }],
      }).valid,
      'Rejects fractional minDays'
    );
    assert(
      validateStreakConfig({
        enabled: false,
        thresholds: [{ id: 't1', minDays: 8, multiplier: 1.2 }],
      }).valid,
      'Allows disabled streak configuration while preserving existing valid thresholds'
    );
    assert(
      validateStreakConfig({
        enabled: true,
        thresholds: [
          { id: 't1', minDays: 3, multiplier: 1.1 },
          { id: 't2', minDays: 7, multiplier: 1.25 },
          { id: 't3', minDays: 14, multiplier: 1.4 },
          { id: 't4', minDays: 30, multiplier: 1.6 },
          { id: 't5', minDays: 60, multiplier: 2.0 },
        ],
      }).valid,
      'Supports arbitrary/unlimited number of valid streak thresholds (>= 1.0x)'
    );

    const invalidBackup = buildCompleteBackupPayload({
      activities: [],
      consumptions: [],
      transactions: [],
      idempotencyReceipts: [],
      settings: {
        ...DEFAULT_SETTINGS,
        activityTypes: [
          {
            ...DEFAULT_SETTINGS.activityTypes[0],
            streakConfig: {
              enabled: true,
              thresholds: [{ id: 'bad', minDays: 8, multiplier: 0.5 }],
            },
          },
        ],
      },
      preferences: {
        volumeUnit: 'ml',
        firstDayOfWeek: 1,
        theme: 'dark',
        hasCompletedOnboarding: true,
        highContrast: false,
      },
    });
    // Force raw invalid multiplier into serialized JSON (simulating tampered/external import)
    const rawInvalidBackup = JSON.parse(JSON.stringify(invalidBackup));
    rawInvalidBackup.settings.activityTypes[0].streakConfig.thresholds = [
      { id: 'bad', minDays: 8, multiplier: 0.5 },
    ];
    rawInvalidBackup.configurations.engineSettings.activityTypes[0].streakConfig.thresholds = [
      { id: 'bad', minDays: 8, multiplier: 0.5 },
    ];
    rawInvalidBackup.configurations.activityTypes[0].streakConfig.thresholds = [
      { id: 'bad', minDays: 8, multiplier: 0.5 },
    ];
    const invalidImportPreview = analyzeBackupForImport(JSON.stringify(rawInvalidBackup));
    assert(
      !invalidImportPreview.valid && Boolean(invalidImportPreview.error?.includes('1.0')),
      'Backup import rejects activity streak multipliers < 1.0 instead of silently converting them'
    );
  }

  console.log(`\nRelease Features Test Summary: ${passed} passed, ${failed} failed.`);
  if (failed > 0) {
    process.exit(1);
  }
}

function makeLocalDateKeyNoon(dateKey: string): string {
  return makeLocalNoonIso(dateKey, 12);
}

runReleaseFeaturesTests().catch((err) => {
  console.error('Fatal test failure:', err);
  process.exit(1);
});
