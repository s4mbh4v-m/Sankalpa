/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import 'fake-indexeddb/auto';
import {
  DEFAULT_ACTIVITY_TYPES,
  DEFAULT_CONSUMPTION_TYPES,
  DEFAULT_SETTINGS,
  calculateActivityPoints,
  calculateConsumptionPoints,
  calculateLedgerBalance,
  calculateStandardDrinks,
  createConsumptionWithTransaction,
  sortByTimestampDesc,
  validateActivityInput,
  validateConsumptionInput,
} from '../src/engine/pointsEngine';
import {
  executeAtomicEntry,
  getAllFromStore,
  clearAllStores,
  resetDBInstanceForTesting,
  STORES,
} from '../src/db/indexedDB';
import {
  watchBridgeService,
  CURRENT_PROTOCOL_VERSION,
  WatchRequestEnvelope,
  WatchResponseEnvelope,
  WatchEntrySuccessPayload,
} from '../src/services/watchBridgeService';
import {
  createBackupService,
  formatBackupFilename,
  formatByteSize,
  BackupEnvironmentAdapter,
  SankalpaBackupPluginType,
} from '../src/services/backupService';
import {
  getAlcoholConfigStatus,
  isAlcoholConsumptionRecord,
  summarizeAlcoholRecordIntoBucket,
} from '../src/utils/alcoholInsights';
import {
  AppBackupData,
  ConsumptionRecord,
  ConsumptionTypeConfig,
  LedgerTransaction,
  PointsEngineSettings,
} from '../src/types';

async function runEnhancementsTestSuite() {
  console.log('\n--- Starting Sankalpa Enhancements Test Suite ---');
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
  // 1. Ledger Sorting: Newest to Oldest
  // =========================================================================
  console.log('\n[Test 1: Ledger Chronological Sorting (Newest to Oldest)]');
  {
    const txOldest: LedgerTransaction = {
      id: 'tx_1',
      timestamp: '2026-01-10T08:00:00.000Z',
      type: 'reward',
      points: 20,
      description: 'Morning Run',
      status: 'active',
      createdAt: '2026-01-10T08:05:00.000Z',
      updatedAt: '2026-01-10T08:05:00.000Z',
    };
    const txMidPapa: LedgerTransaction = {
      id: 'tx_2',
      timestamp: '2026-01-11T19:30:00.000Z',
      type: 'consumption',
      points: -7.5,
      description: 'Alcohol (0.5 drink)',
      status: 'active',
      createdAt: '2026-01-11T19:31:00.000Z',
      updatedAt: '2026-01-11T19:31:00.000Z',
    };
    const txNewestSameTsA: LedgerTransaction = {
      id: 'tx_3a',
      timestamp: '2026-01-12T22:00:00.000Z',
      type: 'consumption',
      points: -5,
      description: 'Cigarettes (0.5 cigarette)',
      status: 'active',
      createdAt: '2026-01-12T22:00:01.000Z',
      updatedAt: '2026-01-12T22:00:01.000Z',
    };
    const txNewestSameTsB: LedgerTransaction = {
      id: 'tx_3b',
      timestamp: '2026-01-12T22:00:00.000Z',
      type: 'reward',
      points: 15,
      description: 'Daily Meditation',
      status: 'active',
      createdAt: '2026-01-12T22:00:05.000Z',
      updatedAt: '2026-01-12T22:00:05.000Z',
    };

    const unsorted = [txOldest, txNewestSameTsA, txMidPapa, txNewestSameTsB];
    const sorted = sortByTimestampDesc(unsorted);

    assert(sorted[0].id === 'tx_3b', 'Newest entry with later createdAt appears first');
    assert(sorted[1].id === 'tx_3a', 'Identical timestamp tie breaks deterministically by createdAt');
    assert(sorted[2].id === 'tx_2', 'Middle Papa entry appears in descending order');
    assert(sorted[3].id === 'tx_1', 'Oldest Punya entry appears last');

    // Timestamps must remain untouched
    assert(
      sorted[0].timestamp === '2026-01-12T22:00:00.000Z' &&
        sorted[3].timestamp === '2026-01-10T08:00:00.000Z',
      'Original recorded timestamps are preserved without modification'
    );

    // Same timestamp & same createdAt falls back to id desc
    const tieA: LedgerTransaction = { ...txOldest, id: 'tx_a', createdAt: '2026-01-10T08:05:00.000Z' };
    const tieB: LedgerTransaction = { ...txOldest, id: 'tx_b', createdAt: '2026-01-10T08:05:00.000Z' };
    const tieSorted = sortByTimestampDesc([tieA, tieB]);
    assert(tieSorted[0].id === 'tx_b', 'Identical timestamp and createdAt tie-break deterministically by id');
  }

  // =========================================================================
  // 2. Fractional Papa Consumption Entries & Punya Integer Restriction Check
  // =========================================================================
  console.log('\n[Test 2: Fractional Papa Consumption & Unchanged Punya Validation]');
  {
    const cigConfig = DEFAULT_CONSUMPTION_TYPES.find((c) => c.id === 'cigarette')!;
    const alcoholConfig = DEFAULT_CONSUMPTION_TYPES.find((c) => c.id === 'alcohol')!;
    const ts = new Date().toISOString();

    for (const q of [0.25, 0.5, 0.75, 1.25]) {
      const cigVal = validateConsumptionInput(cigConfig, q, ts);
      const alcVal = validateConsumptionInput(alcoholConfig, q, ts);
      assert(cigVal.isValid, `Cigarettes allow fractional quantity ${q}`);
      assert(alcVal.isValid, `Alcohol allows fractional quantity ${q}`);
    }

    assert(!validateConsumptionInput(cigConfig, 0, ts).isValid, 'Rejects quantity 0');
    assert(!validateConsumptionInput(cigConfig, -0.25, ts).isValid, 'Rejects negative fractional quantity');
    assert(!validateConsumptionInput(cigConfig, Number.NaN, ts).isValid, 'Rejects NaN quantity');
    assert(!validateConsumptionInput(cigConfig, Number.POSITIVE_INFINITY, ts).isValid, 'Rejects Infinity quantity');
    assert(!validateConsumptionInput(alcoholConfig, 25, ts).isValid, 'Enforces maxQuantity constraint');

    const cQuarterCig = calculateConsumptionPoints(cigConfig, 0.25);
    assert(cQuarterCig.totalCost === 2.5, '0.25 cigarette @ 10 pts = 2.5 pts');

    const cHalfAlc = calculateConsumptionPoints(alcoholConfig, 0.5);
    assert(cHalfAlc.totalCost === 7.5, '0.5 drink @ 15 pts = 7.5 pts');

    const cQuarterAlc = calculateConsumptionPoints(alcoholConfig, 0.25);
    assert(cQuarterAlc.totalCost === 3.75, '0.25 drink @ 15 pts = 3.75 pts');

    const cThreeQuarterAlc = calculateConsumptionPoints(alcoholConfig, 0.75);
    assert(cThreeQuarterAlc.totalCost === 11.25, '0.75 drink @ 15 pts = 11.25 pts');

    const cOneQuarterCig = calculateConsumptionPoints(cigConfig, 1.25);
    assert(cOneQuarterCig.totalCost === 12.5, '1.25 cigarettes @ 10 pts = 12.5 pts');

    // Ledger balance with fractional deductions
    const earnTx: LedgerTransaction = {
      id: 'tx_earn_50',
      timestamp: ts,
      type: 'reward',
      points: 50,
      description: 'Run',
      status: 'active',
      createdAt: ts,
      updatedAt: ts,
    };
    const { transaction: spendQuarter } = createConsumptionWithTransaction({
      config: alcoholConfig,
      quantity: 0.25,
      timestamp: ts,
    });
    const { transaction: spendThreeQuarter } = createConsumptionWithTransaction({
      config: alcoholConfig,
      quantity: 0.75,
      timestamp: ts,
    });
    assert(
      calculateLedgerBalance([earnTx, spendQuarter, spendThreeQuarter]) === 35,
      'Balance equals 50 - 3.75 - 11.25 = 35'
    );

    // Punya repetition integer restriction remains intact
    const pushups = DEFAULT_ACTIVITY_TYPES.find((a) => a.id === 'pushups')!;
    const punyaRepCheck = validateActivityInput(pushups, { repetitions: 10.5, timestamp: ts });
    assert(
      !punyaRepCheck.isValid && punyaRepCheck.error === 'Repetitions must be a whole number.',
      'Punya repetition integer-only validation remains intact'
    );
  }

  // =========================================================================
  // 3. Alcohol Standard Drinks Calculation, Persistence & Historical Safety
  // =========================================================================
  console.log('\n[Test 3: Alcohol Standard Drinks Configuration & Historical Safety]');
  {
    const defaultAlcohol = DEFAULT_CONSUMPTION_TYPES.find((c) => c.id === 'alcohol')!;
    assert(
      defaultAlcohol.standardDrinksPerUnit === undefined,
      'Built-in alcohol config does not silently assume standardDrinksPerUnit = 1'
    );

    const defaultCig = DEFAULT_CONSUMPTION_TYPES.find((c) => c.id === 'cigarette')!;
    assert(defaultCig.standardDrinksPerUnit === undefined, 'Non-alcohol configs do not set standardDrinksPerUnit');

    assert(calculateStandardDrinks(0.5, 6) === 3, '0.5 bottle @ 6 std drinks/unit = 3 std drinks');
    assert(calculateStandardDrinks(1, 2) === 2, '1 glass @ 2 std drinks/unit = 2 std drinks');
    assert(calculateStandardDrinks(0.25, 1.5) === 0.38, '0.25 @ 1.5 std drinks/unit = 0.38 std drinks');
    assert(calculateStandardDrinks(2, undefined) === undefined, 'Unconfigured item returns undefined (no invented value)');
    assert(calculateStandardDrinks(2, 0) === undefined, 'Zero/invalid std drinks returns undefined');

    // End-to-end IndexedDB + WatchBridge test with custom wine bottle (6 standard drinks, 20 Papa pts)
    resetDBInstanceForTesting();
    await clearAllStores();

    const wineConfig: ConsumptionTypeConfig = {
      id: 'wine_bottle',
      name: 'Bottle of Wine',
      iconName: 'Wine',
      category: 'alcohol',
      enabled: true,
      unitName: 'bottle',
      chargingMethod: 'per_unit',
      pointsPerUnit: 20,
      allowDecimals: true,
      standardDrinksPerUnit: 6,
    };

    const customSettings: PointsEngineSettings = {
      ...DEFAULT_SETTINGS,
      consumptionTypes: [...DEFAULT_CONSUMPTION_TYPES, wineConfig],
    };
    watchBridgeService.updateSettings(customSettings);

    // Log 0.5 bottle via bridge
    const req: WatchRequestEnvelope = {
      protocolVersion: CURRENT_PROTOCOL_VERSION,
      messagePath: '/sankalpa/create_entry',
      clientRequestId: 'alc_frac_001',
      payload: {
        category: 'papa',
        typeId: 'wine_bottle',
        quantity: 0.5,
        timestamp: '2026-02-01T21:00:00.000Z',
      },
    };
    const resp = (await watchBridgeService.handleIncomingMessage(
      'watch_node_1',
      '/sankalpa/create_entry',
      JSON.stringify(req)
    )) as WatchResponseEnvelope<WatchEntrySuccessPayload>;

    assert(resp.status === 'success', 'Fractional custom alcohol entry succeeds via bridge');
    assert(resp.payload?.pointsAwarded === -10, 'Papa points remain unaffected by standardDrinks (0.5 * 20 = -10 pts)');

    const storedConsumptions = await getAllFromStore<ConsumptionRecord>(STORES.CONSUMPTIONS);
    assert(storedConsumptions.length === 1, '1 consumption stored in IndexedDB');
    assert(storedConsumptions[0].standardUnits === 3, 'Stored consumption records 3 standardUnits (0.5 * 6)');

    // Historical alcohol record without standardUnits remains untouched during aggregation
    const historicalAlcohol: ConsumptionRecord = {
      id: 'cns_hist_1',
      typeId: 'alcohol',
      typeName: 'Alcoholic Drink',
      category: 'alcohol',
      quantity: 2,
      unitName: 'drink',
      timestamp: '2025-12-01T20:00:00.000Z',
      pointsCharged: 30,
      transactionId: 'tx_hist_1',
      createdAt: '2025-12-01T20:00:00.000Z',
      updatedAt: '2025-12-01T20:00:00.000Z',
    };
    await executeAtomicEntry({
      storeName: STORES.CONSUMPTIONS,
      record: historicalAlcohol,
      transaction: {
        id: 'tx_hist_1',
        timestamp: '2025-12-01T20:00:00.000Z',
        type: 'consumption',
        points: -30,
        description: 'Alcoholic Drink (2 drinks)',
        consumptionId: 'cns_hist_1',
        status: 'active',
        createdAt: '2025-12-01T20:00:00.000Z',
        updatedAt: '2025-12-01T20:00:00.000Z',
      },
      clientRequestId: 'hist_req_001',
      currentBalance: -10,
    });

    const allConsumptions = await getAllFromStore<ConsumptionRecord>(STORES.CONSUMPTIONS);
    const totalTrackedStandardUnits = allConsumptions.reduce((sum, c) => sum + (c.standardUnits || 0), 0);
    const reloadedHist = allConsumptions.find((c) => c.id === 'cns_hist_1')!;
    assert(reloadedHist.standardUnits === undefined, 'Historical alcohol record retains undefined standardUnits');
    assert(totalTrackedStandardUnits === 3, 'Aggregation sums recorded standardUnits without inventing values for historical entries');

    // Descending order check across persisted records
    const allTxs = sortByTimestampDesc(await getAllFromStore<LedgerTransaction>(STORES.TRANSACTIONS));
    assert(
      allTxs[0].timestamp === '2026-02-01T21:00:00.000Z' &&
        allTxs[1].timestamp === '2025-12-01T20:00:00.000Z',
      'Persisted transactions sort newest-to-oldest without altering timestamps'
    );

    // Unconfigured alcohol config detection & logging without inventing standardUnits
    const alcStatus = getAlcoholConfigStatus(customSettings.consumptionTypes);
    assert(
      alcStatus.unconfiguredConfigs.some((c) => c.id === 'alcohol') &&
        alcStatus.configuredConfigs.some((c) => c.id === 'wine_bottle'),
      'getAlcoholConfigStatus distinguishes unconfigured built-in alcohol from configured items'
    );

    const unconfiguredReq: WatchRequestEnvelope = {
      protocolVersion: CURRENT_PROTOCOL_VERSION,
      messagePath: '/sankalpa/create_entry',
      clientRequestId: 'alc_unconf_001',
      payload: {
        category: 'papa',
        typeId: 'alcohol',
        quantity: 1,
        timestamp: '2026-02-02T21:00:00.000Z',
      },
    };
    const unconfResp = (await watchBridgeService.handleIncomingMessage(
      'watch_node_1',
      '/sankalpa/create_entry',
      JSON.stringify(unconfiguredReq)
    )) as WatchResponseEnvelope<WatchEntrySuccessPayload>;
    assert(unconfResp.status === 'success', 'Unconfigured alcohol item can still be logged for Papa Karma');
    assert(unconfResp.payload?.pointsAwarded === -15, 'Papa Karma deduction (-15) works for unconfigured alcohol');

    const latestConsumptions = await getAllFromStore<ConsumptionRecord>(STORES.CONSUMPTIONS);
    const unconfRecord = latestConsumptions.find((c) => c.id === unconfResp.payload?.recordId)!;
    assert(
      unconfRecord !== undefined && unconfRecord.standardUnits === undefined,
      'Unconfigured alcohol record leaves standardUnits undefined instead of inventing 1'
    );

    // Insights bucket summarization preserves alcoholLogCount so unconfigured days are not counted alcohol-free
    const alcoholIds = new Set(
      customSettings.consumptionTypes
        .filter((c) => c.category === 'alcohol' || c.id === 'alcohol')
        .map((c) => c.id)
    );
    assert(isAlcoholConsumptionRecord(unconfRecord, alcoholIds), 'Identifies alcohol record cleanly');

    const untrackedDayBucket = {
      alcoholUnits: 0,
      alcoholVolume: 0,
      alcoholLogCount: 0,
      trackedAlcoholLogs: 0,
      untrackedAlcoholLogs: 0,
    };
    summarizeAlcoholRecordIntoBucket(untrackedDayBucket, unconfRecord);
    assert(
      untrackedDayBucket.alcoholLogCount === 1 &&
        untrackedDayBucket.untrackedAlcoholLogs === 1 &&
        untrackedDayBucket.trackedAlcoholLogs === 0 &&
        untrackedDayBucket.alcoholUnits === 0,
      'Insights day bucket marks unconfigured alcohol day as non-sober (alcoholLogCount=1) without inventing standardUnits'
    );
  }

  // =========================================================================
  // 4. Backup Filename, Payload Compatibility & Android SAF Service Flow
  // =========================================================================
  console.log('\n[Test 4: Backup Filename, Payload & Android SAF Verification]');
  {
    const sampleDate = new Date(2026, 2, 5, 9, 4, 7); // 2026-03-05 09:04:07 local
    assert(
      formatBackupFilename(sampleDate) === 'Sankalpa_Backup_2026-03-05_090407.json',
      'Formats unique timestamped backup filename correctly'
    );
    assert(formatByteSize(1536) === '1.5 KB', 'Formats byte size readably');

    // 4a: No location yet -> prompts picker -> writes non-empty file -> success
    let pickerCalled = false;
    const successPlugin: SankalpaBackupPluginType = {
      async getBackupLocation() {
        return { hasLocation: false, isAccessible: false };
      },
      async chooseBackupLocation() {
        pickerCalled = true;
        return {
          hasLocation: true,
          isAccessible: true,
          folderName: 'Backups',
          providerLabel: 'Internal Storage',
          displayLabel: 'Internal Storage / Backups',
          treeUri: 'content://com.android.externalstorage.documents/tree/primary%3ABackups',
        };
      },
      async writeBackupFile({ fileName, content }) {
        return {
          success: true,
          fileName,
          fileUri: 'content://com.android.externalstorage.documents/document/123',
          folderName: 'Backups',
          providerLabel: 'Internal Storage',
          displayLabel: 'Internal Storage / Backups',
          byteSize: new TextEncoder().encode(content).length,
        };
      },
      async openOrShareBackupFile() {
        return { success: true };
      },
    };
    const nativeAdapter: BackupEnvironmentAdapter = {
      isNativeAndroid: () => true,
      plugin: successPlugin,
    };
    const backupSvc = createBackupService(nativeAdapter);

    const payloadObj: AppBackupData = {
      schemaVersion: 2,
      exportedAt: '2026-03-05T09:04:07.000Z',
      appName: 'Nasha Ledger',
      activities: [],
      consumptions: [],
      transactions: [],
      settings: {
        ...DEFAULT_SETTINGS,
      },
      preferences: {
        volumeUnit: 'ml',
        firstDayOfWeek: 1,
        theme: 'dark',
        hasCompletedOnboarding: true,
        highContrast: false,
      },
      idempotencyReceipts: [
        {
          clientRequestId: 'req_sample_1',
          status: 'completed',
          actionType: 'consumption',
          recordId: 'cns_1',
          transactionId: 'tx_1',
          pointsAwarded: -7.5,
          resultingBalance: 42.5,
          createdAt: '2026-03-05T09:00:00.000Z',
        },
      ],
    };

    const outcomeSuccess = await backupSvc.exportBackup(JSON.stringify(payloadObj), { date: sampleDate });
    assert(pickerCalled, 'Prompts SAF folder picker when no destination is configured');
    assert(outcomeSuccess.status === 'success', 'SAF export returns success after verified non-empty write');
    assert(
      outcomeSuccess.fileName === 'Sankalpa_Backup_2026-03-05_090407.json',
      'Returns exact unique filename'
    );
    assert(outcomeSuccess.byteSize !== undefined && outcomeSuccess.byteSize > 0, 'Reports verified positive byteSize');
    assert(outcomeSuccess.displayLabel === 'Internal Storage / Backups', 'Returns human-readable destination label');

    // 4b: Picker cancelled -> cancelled outcome, write never called
    let writeCalledOnCancel = false;
    const cancelSvc = createBackupService({
      isNativeAndroid: () => true,
      plugin: {
        ...successPlugin,
        async chooseBackupLocation() {
          return { cancelled: true, hasLocation: false, isAccessible: false };
        },
        async writeBackupFile(opts) {
          writeCalledOnCancel = true;
          return successPlugin.writeBackupFile(opts);
        },
      },
    });
    const outcomeCancel = await cancelSvc.exportBackup('{"ok":true}');
    assert(outcomeCancel.status === 'cancelled', 'Cancelling SAF picker returns cancelled outcome');
    assert(!writeCalledOnCancel, 'Does not write or fake success when picker is cancelled');

    // 4c: Revoked permissions / missing folder surfaces real error
    const revokedSvc = createBackupService({
      isNativeAndroid: () => true,
      plugin: {
        ...successPlugin,
        async getBackupLocation() {
          return {
            hasLocation: true,
            isAccessible: true,
            folderName: 'Backups',
            displayLabel: 'Internal Storage / Backups',
          };
        },
        async writeBackupFile() {
          const err: any = new Error('Backup folder permission was revoked. Please re-select the backup location.');
          err.code = 'PERMISSION_REVOKED';
          throw err;
        },
      },
    });
    const outcomeRevoked = await revokedSvc.exportBackup('{"ok":true}');
    assert(outcomeRevoked.status === 'error', 'Revoked permission returns error status');
    assert(outcomeRevoked.errorCode === 'PERMISSION_REVOKED', 'Preserves real PERMISSION_REVOKED error code');

    // 4d: Zero-byte file verification failure does not fake success
    const zeroByteSvc = createBackupService({
      isNativeAndroid: () => true,
      plugin: {
        ...successPlugin,
        async getBackupLocation() {
          return { hasLocation: true, isAccessible: true, folderName: 'Backups' };
        },
        async writeBackupFile({ fileName }) {
          return {
            success: true,
            fileName,
            fileUri: 'content://doc/empty',
            folderName: 'Backups',
            displayLabel: 'Backups',
            byteSize: 0,
          };
        },
      },
    });
    const outcomeZeroByte = await zeroByteSvc.exportBackup('{"ok":true}');
    assert(
      outcomeZeroByte.status === 'error' && outcomeZeroByte.errorCode === 'VERIFICATION_FAILED',
      'Zero-byte write fails verification instead of reporting false success'
    );
  }

  // =========================================================================
  // 5. Karma Breakdown Terminology (No "Points"/"pts" in user-facing breakdowns)
  // =========================================================================
  console.log('\n[5. Karma Terminology in Calculation Breakdowns]');
  {
    const noPointsRegex = /\bpoints?\b|\bpts\b/i;

    const running = DEFAULT_ACTIVITY_TYPES.find((a) => a.id === 'running')!;
    const pushups = DEFAULT_ACTIVITY_TYPES.find((a) => a.id === 'pushups')!;
    const coldPlunge = DEFAULT_ACTIVITY_TYPES.find((a) => a.id === 'coldplunge')!;

    const b1 = calculateActivityPoints(running, { durationMinutes: 45 }, DEFAULT_SETTINGS);
    const b2 = calculateActivityPoints(pushups, { repetitions: 20 }, DEFAULT_SETTINGS);
    const b3 = calculateActivityPoints(coldPlunge, {}, DEFAULT_SETTINGS);
    const b4 = calculateActivityPoints({ ...coldPlunge, earnsPoints: false }, {}, DEFAULT_SETTINGS);

    for (const [label, res] of [
      ['duration activity', b1],
      ['repetition activity', b2],
      ['fixed activity', b3],
      ['disabled earning activity', b4],
    ] as const) {
      assert(
        res.breakdown.includes('Karma') && !noPointsRegex.test(res.breakdown),
        `${label} breakdown uses Karma terminology (${res.breakdown})`
      );
    }

    const cig = DEFAULT_CONSUMPTION_TYPES.find((c) => c.id === 'cigarette')!;
    const gaming = DEFAULT_CONSUMPTION_TYPES.find((c) => c.id === 'gaming')!;
    const takeaway = DEFAULT_CONSUMPTION_TYPES.find((c) => c.id === 'takeaway')!;

    const c1 = calculateConsumptionPoints(cig, 1);
    const c2 = calculateConsumptionPoints(gaming, 30);
    const c3 = calculateConsumptionPoints(takeaway, 1);
    const c4 = calculateConsumptionPoints({ ...cig, chargingMethod: 'per_quantity', quantityInterval: 2, pointsPerQuantityInterval: 10 }, 2);

    for (const [label, res] of [
      ['per-unit consumption', c1],
      ['per-interval consumption', c2],
      ['fixed-cost consumption', c3],
      ['per-quantity consumption', c4],
    ] as const) {
      assert(
        res.breakdown.includes('Karma') && !noPointsRegex.test(res.breakdown),
        `${label} breakdown uses Karma terminology (${res.breakdown})`
      );
    }
  }

  console.log('\n======================================================');
  console.log(`Enhancements Test Results: ${passed} passed, ${failed} failed.`);
  console.log('======================================================\n');

  if (failed > 0) {
    process.exit(1);
  }
}

runEnhancementsTestSuite().catch((err) => {
  console.error('Enhancements test suite uncaught error:', err);
  process.exit(1);
});
