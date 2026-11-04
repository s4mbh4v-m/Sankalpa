/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import 'fake-indexeddb/auto';
import {
  watchBridgeService,
  WatchRequestEnvelope,
  WatchResponseEnvelope,
  WatchConfigPayload,
  WatchEntrySuccessPayload,
  CURRENT_PROTOCOL_VERSION,
} from '../src/services/watchBridgeService';
import {
  resetDBInstanceForTesting,
  clearAllStores,
  getAllFromStore,
  STORES,
} from '../src/db/indexedDB';
import { DEFAULT_SETTINGS } from '../src/engine/pointsEngine';
import { ActivityTypeConfig, ConsumptionTypeConfig } from '../src/types';

async function runWatchProtocolTestSuite() {
  console.log('\n--- Starting Phase 3 Wear OS Protocol & Handshake Test Suite ---');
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

  // Reset DB
  resetDBInstanceForTesting();
  await clearAllStores();

  const customActivities: ActivityTypeConfig[] = [
    {
      id: 'act-meditation',
      name: 'Meditation',
      description: 'Mindful practice',
      iconName: 'Activity',
      category: 'spiritual',
      calculationMethod: 'duration',
      durationIntervalMinutes: 15,
      pointsPerDurationInterval: 25,
      enabled: true,
      earnsPoints: true,
      hasIntensityMultiplier: false,
    },
    {
      id: 'act-disabled',
      name: 'Old Workout',
      description: 'Inactive workout',
      iconName: 'Activity',
      category: 'physical',
      calculationMethod: 'duration',
      durationIntervalMinutes: 30,
      pointsPerDurationInterval: 50,
      enabled: false,
      earnsPoints: true,
      hasIntensityMultiplier: false,
    },
  ];

  const customConsumptions: ConsumptionTypeConfig[] = [
    {
      id: 'con-sugar',
      name: 'Sugar Snack',
      description: 'Sugary sweets',
      iconName: 'Coffee',
      category: 'diet',
      chargingMethod: 'per_unit',
      unitName: 'item',
      pointsPerUnit: 15,
      allowDecimals: false,
      enabled: true,
    },
  ];

  watchBridgeService.updateSettings({
    ...DEFAULT_SETTINGS,
    activityTypes: customActivities,
    consumptionTypes: customConsumptions,
  });

  // -------------------------------------------------------------------------
  // Test 1: Handshake Ping Protocol
  // -------------------------------------------------------------------------
  console.log('\n[Test 1: Watch Handshake Ping Protocol]');
  {
    const pingEnvelope: WatchRequestEnvelope = {
      protocolVersion: 1,
      messagePath: '/sankalpa/ping',
      clientRequestId: 'ping-wear-123',
    };

    const res = await watchBridgeService.handleIncomingMessage('galaxy_watch_8', '/sankalpa/ping', JSON.stringify(pingEnvelope));
    assert(res.protocolVersion === 1, 'Protocol version is 1');
    assert(res.clientRequestId === 'ping-wear-123', 'Preserves clientRequestId');
    assert(res.status === 'success', 'Status is success');
    assert(res.messagePath === '/sankalpa/ping_response', 'MessagePath is /sankalpa/ping_response');
    assert((res.payload as any)?.pong === true, 'Pong is true');
  }

  // -------------------------------------------------------------------------
  // Test 2: Configuration Delivery & Disabled Filtering
  // -------------------------------------------------------------------------
  console.log('\n[Test 2: Configuration Delivery & Disabled Filtering]');
  {
    const configEnvelope: WatchRequestEnvelope = {
      protocolVersion: 1,
      messagePath: '/sankalpa/get_configs',
      clientRequestId: 'cfg-req-001',
    };

    const res = await watchBridgeService.handleIncomingMessage('galaxy_watch_8', '/sankalpa/get_configs', JSON.stringify(configEnvelope));
    assert(res.status === 'success', 'Config fetch succeeds');
    const payload = res.payload as WatchConfigPayload;
    assert(typeof payload.configVersion === 'string' && payload.configVersion.length > 0, 'Includes valid configVersion');
    assert(payload.punyaTypes.length === 1, 'Only enabled Punya types returned');
    assert(payload.punyaTypes[0].id === 'act-meditation', 'Returned Punya item is Meditation');
    assert(payload.papaTypes.length === 1, 'Only enabled Papa types returned');
    assert(payload.papaTypes[0].id === 'con-sugar', 'Returned Papa item is Sugar Snack');
  }

  // -------------------------------------------------------------------------
  // Test 3: Disabled or Non-existent Type Submission Rejection
  // -------------------------------------------------------------------------
  console.log('\n[Test 3: Disabled Type Submission Rejection]');
  {
    const entryEnvelope: WatchRequestEnvelope = {
      protocolVersion: 1,
      messagePath: '/sankalpa/create_entry',
      clientRequestId: 'entry-disabled-001',
      payload: {
        category: 'punya',
        typeId: 'act-disabled',
        durationMinutes: 30,
        timestamp: new Date().toISOString(),
      },
    };

    const res = await watchBridgeService.handleIncomingMessage('galaxy_watch_8', '/sankalpa/create_entry', JSON.stringify(entryEnvelope));
    assert(res.status === 'error', 'Disabled type rejected with error status');
    assert(res.error?.code === 'TYPE_DISABLED', 'Error code is TYPE_DISABLED');
  }

  // -------------------------------------------------------------------------
  // Test 4: Authoritative Entry Creation & Scoring on Phone
  // -------------------------------------------------------------------------
  console.log('\n[Test 4: Authoritative Entry Creation & Scoring]');
  {
    const clientRequestId = 'watch-req-' + Date.now();
    const entryEnvelope: WatchRequestEnvelope = {
      protocolVersion: 1,
      messagePath: '/sankalpa/create_entry',
      clientRequestId,
      payload: {
        category: 'punya',
        typeId: 'act-meditation',
        durationMinutes: 30,
        timestamp: new Date().toISOString(),
      },
    };

    const res = await watchBridgeService.handleIncomingMessage('galaxy_watch_8', '/sankalpa/create_entry', JSON.stringify(entryEnvelope));
    assert(res.status === 'success', 'Entry creation succeeds');
    assert(res.clientRequestId === clientRequestId, 'Matches clientRequestId');
    const payload = res.payload as WatchEntrySuccessPayload;
    assert(payload.pointsAwarded === 50, 'Awards 50 points (30 min / 15 * 25 pts)');
    assert(payload.resultingBalance === 50, 'Resulting balance is 50');
    assert(payload.isDuplicate === false, 'isDuplicate is false');
    assert(typeof payload.transactionId === 'string' && payload.transactionId.length > 0, 'Includes transaction ID');
  }

  // -------------------------------------------------------------------------
  // Test 5: Idempotent Retries Reusing ClientRequestId
  // -------------------------------------------------------------------------
  console.log('\n[Test 5: Idempotent Retries Reusing ClientRequestId]');
  {
    const clientRequestId = 'retry-client-req-' + Date.now();
    const entryEnvelope: WatchRequestEnvelope = {
      protocolVersion: 1,
      messagePath: '/sankalpa/create_entry',
      clientRequestId,
      payload: {
        category: 'papa',
        typeId: 'con-sugar',
        quantity: 2,
        timestamp: new Date().toISOString(),
      },
    };

    // First attempt
    const firstRes = await watchBridgeService.handleIncomingMessage('galaxy_watch_8', '/sankalpa/create_entry', JSON.stringify(entryEnvelope));
    assert(firstRes.status === 'success', 'First attempt succeeds');
    const firstPayload = firstRes.payload as WatchEntrySuccessPayload;
    assert(firstPayload.isDuplicate === false, 'First attempt isDuplicate is false');
    assert(firstPayload.pointsAwarded === -30, 'Charges -30 points for 2 units');
    assert(firstPayload.resultingBalance === 20, 'Balance drops to 50 - 30 = 20');

    // Watch timeout retry: exact same clientRequestId
    const retryRes = await watchBridgeService.handleIncomingMessage('galaxy_watch_8', '/sankalpa/create_entry', JSON.stringify(entryEnvelope));
    assert(retryRes.status === 'success', 'Retry succeeds');
    assert(retryRes.clientRequestId === clientRequestId, 'Retry preserves clientRequestId');
    const retryPayload = retryRes.payload as WatchEntrySuccessPayload;
    assert(retryPayload.isDuplicate === true, 'Retry detects duplicate receipt');
    assert(retryPayload.transactionId === firstPayload.transactionId, 'Returns original transactionId');
    assert(retryPayload.pointsAwarded === firstPayload.pointsAwarded, 'Returns original points');
    assert(retryPayload.resultingBalance === firstPayload.resultingBalance, 'Returns original resulting balance (20)');

    // Ensure no additional transaction was inserted
    const allTxs = await getAllFromStore(STORES.TRANSACTIONS);
    assert(allTxs.length === 2, 'DB still contains exactly 2 transactions (no duplicate inserted)');
  }

  console.log('\n======================================================');
  console.log(`Phase 3 Test Results: ${passed} passed, ${failed} failed.`);
  console.log('======================================================\n');

  if (failed > 0) {
    process.exit(1);
  }
}

runWatchProtocolTestSuite().catch((err) => {
  console.error('Test suite failed with unhandled exception:', err);
  process.exit(1);
});
