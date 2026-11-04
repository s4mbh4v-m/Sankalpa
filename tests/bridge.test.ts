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
import { ActivityRecord, ConsumptionRecord, LedgerTransaction } from '../src/types';

async function runBridgeTestSuite() {
  console.log('\n--- Starting Phase 2 Phone Native Bridge & Plugin Test Suite ---');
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

  // Clean state
  resetDBInstanceForTesting();
  await clearAllStores();

  // Initialize service with default settings
  watchBridgeService.updateSettings(DEFAULT_SETTINGS);

  // -------------------------------------------------------------------------
  // Test 1: Ping / Health Check
  // -------------------------------------------------------------------------
  console.log('\n[Test 1: Bridge Ping / Health Check]');
  {
    const pingReq: WatchRequestEnvelope = {
      protocolVersion: CURRENT_PROTOCOL_VERSION,
      messagePath: '/sankalpa/ping',
      clientRequestId: 'ping_001',
    };

    const resp = await watchBridgeService.handleIncomingMessage('watch_node_1', '/sankalpa/ping', JSON.stringify(pingReq));
    assert(resp.status === 'success', 'Ping returns success');
    assert(resp.clientRequestId === 'ping_001', 'Ping preserves clientRequestId');
    assert(resp.messagePath === '/sankalpa/ping_response', 'Response path matches ping_response');
    assert(resp.payload?.pong === true, 'Payload contains pong: true');
  }

  // -------------------------------------------------------------------------
  // Test 2: Configuration Delivery & Synchronization
  // -------------------------------------------------------------------------
  console.log('\n[Test 2: Configuration Delivery & Synchronization]');
  {
    const configReq: WatchRequestEnvelope = {
      protocolVersion: CURRENT_PROTOCOL_VERSION,
      messagePath: '/sankalpa/get_configs',
      clientRequestId: 'cfg_req_001',
    };

    const resp = (await watchBridgeService.handleIncomingMessage(
      'watch_node_1',
      '/sankalpa/get_configs',
      JSON.stringify(configReq)
    )) as WatchResponseEnvelope<WatchConfigPayload>;

    assert(resp.status === 'success', 'Config response is success');
    assert(resp.clientRequestId === 'cfg_req_001', 'Preserves clientRequestId');
    assert(resp.messagePath === '/sankalpa/configs_response', 'Response path is configs_response');
    assert(Boolean(resp.payload?.configVersion), 'Includes non-empty configVersion');

    const punya = resp.payload!.punyaTypes;
    const papa = resp.payload!.papaTypes;

    assert(punya.length > 0, 'Returns configured Punya types');
    assert(papa.length > 0, 'Returns configured Papa types');

    // Verify all calculation parameters are present
    const running = punya.find((p) => p.id === 'running')!;
    assert(running !== undefined, 'Running activity is present');
    assert(running.calculationMethod === 'duration', 'Running calculationMethod is duration');
    assert(running.durationIntervalMinutes === 15, 'durationIntervalMinutes = 15');
    assert(running.pointsPerDurationInterval === 30, 'pointsPerDurationInterval = 30');
    assert(running.hasIntensityMultiplier === true, 'hasIntensityMultiplier is preserved');

    const pushups = punya.find((p) => p.id === 'pushups')!;
    assert(pushups.calculationMethod === 'repetition', 'Pushups calculationMethod is repetition');
    assert(pushups.repetitionIntervalCount === 20, 'repetitionIntervalCount = 20');

    const cigs = papa.find((c) => c.id === 'cigarette')!;
    assert(cigs !== undefined, 'Cigarettes consumption is present');
    assert(cigs.chargingMethod === 'per_unit', 'Cigarettes chargingMethod is per_unit');
    assert(cigs.pointsPerUnit === 10, 'pointsPerUnit = 10');

    // Intensity multipliers & bonus rules
    assert(resp.payload!.intensityMultipliers.high === 1.3, 'Includes intensity multipliers');
    assert(resp.payload!.bonusRules.durationBonusPoints === 10, 'Includes bonus rules');
  }

  // -------------------------------------------------------------------------
  // Test 3: Authoritative Entry Creation (Punya)
  // -------------------------------------------------------------------------
  console.log('\n[Test 3: Authoritative Entry Creation (Punya)]');
  {
    const entryReq: WatchRequestEnvelope = {
      protocolVersion: CURRENT_PROTOCOL_VERSION,
      messagePath: '/sankalpa/create_entry',
      clientRequestId: 'entry_punya_001',
      payload: {
        category: 'punya',
        typeId: 'running',
        durationMinutes: 45, // 45 min running = (45/15)*30 = 90 pts + 10 milestone bonus = 100 pts
        timestamp: new Date().toISOString(),
      },
    };

    const resp = (await watchBridgeService.handleIncomingMessage(
      'watch_node_1',
      '/sankalpa/create_entry',
      JSON.stringify(entryReq)
    )) as WatchResponseEnvelope<WatchEntrySuccessPayload>;

    assert(resp.status === 'success', 'Punya entry creation succeeds');
    assert(resp.clientRequestId === 'entry_punya_001', 'clientRequestId preserved');
    assert(resp.payload?.pointsAwarded === 100, 'Scoring engine awards 100 points authoritative');
    assert(resp.payload?.resultingBalance === 100, 'Resulting balance is 100');
    assert(resp.payload?.isDuplicate === false, 'isDuplicate = false');

    // Confirm persisted in IndexedDB
    const acts = await getAllFromStore<ActivityRecord>(STORES.ACTIVITIES);
    const txs = await getAllFromStore<LedgerTransaction>(STORES.TRANSACTIONS);
    assert(acts.length === 1, '1 activity persisted in IndexedDB');
    assert(txs.length === 1, '1 transaction persisted in IndexedDB');
    assert(txs[0].clientRequestId === 'entry_punya_001', 'Transaction stores clientRequestId');
  }

  // -------------------------------------------------------------------------
  // Test 4: Duplicate Request Preservation & Idempotency
  // -------------------------------------------------------------------------
  console.log('\n[Test 4: Duplicate Request Preservation & Idempotency]');
  {
    // Re-send the exact same clientRequestId with different duration attempt
    const duplicateReq: WatchRequestEnvelope = {
      protocolVersion: CURRENT_PROTOCOL_VERSION,
      messagePath: '/sankalpa/create_entry',
      clientRequestId: 'entry_punya_001',
      payload: {
        category: 'punya',
        typeId: 'running',
        durationMinutes: 90,
      },
    };

    const resp = (await watchBridgeService.handleIncomingMessage(
      'watch_node_1',
      '/sankalpa/create_entry',
      JSON.stringify(duplicateReq)
    )) as WatchResponseEnvelope<WatchEntrySuccessPayload>;

    assert(resp.status === 'success', 'Duplicate request returns success');
    assert(resp.clientRequestId === 'entry_punya_001', 'clientRequestId preserved');
    assert(resp.payload?.isDuplicate === true, 'isDuplicate is flagged true');
    assert(resp.payload?.pointsAwarded === 100, 'Returns original 100 points');
    assert(resp.payload?.resultingBalance === 100, 'Returns original 100 balance');

    // Ensure no new transaction was added
    const txs = await getAllFromStore<LedgerTransaction>(STORES.TRANSACTIONS);
    assert(txs.length === 1, 'No duplicate transaction created in DB');
  }

  // -------------------------------------------------------------------------
  // Test 5: Authoritative Entry Creation (Papa)
  // -------------------------------------------------------------------------
  console.log('\n[Test 5: Authoritative Entry Creation (Papa)]');
  {
    const papaReq: WatchRequestEnvelope = {
      protocolVersion: CURRENT_PROTOCOL_VERSION,
      messagePath: '/sankalpa/create_entry',
      clientRequestId: 'entry_papa_002',
      payload: {
        category: 'papa',
        typeId: 'cigarette',
        quantity: 3, // 3 * 10 = 30 pts charged
        timestamp: new Date().toISOString(),
      },
    };

    const resp = (await watchBridgeService.handleIncomingMessage(
      'watch_node_1',
      '/sankalpa/create_entry',
      JSON.stringify(papaReq)
    )) as WatchResponseEnvelope<WatchEntrySuccessPayload>;

    assert(resp.status === 'success', 'Papa entry creation succeeds');
    assert(resp.clientRequestId === 'entry_papa_002', 'clientRequestId preserved');
    assert(resp.payload?.pointsAwarded === -30, 'Points charged is -30');
    assert(resp.payload?.resultingBalance === 70, 'Resulting balance is 100 - 30 = 70');
    assert(resp.payload?.isDuplicate === false, 'isDuplicate = false');

    const consumptions = await getAllFromStore<ConsumptionRecord>(STORES.CONSUMPTIONS);
    const txs = await getAllFromStore<LedgerTransaction>(STORES.TRANSACTIONS);
    assert(consumptions.length === 1, '1 consumption persisted');
    assert(txs.length === 2, '2 total transactions in DB');
  }

  // -------------------------------------------------------------------------
  // Test 6: Error Handling & Stale Configuration Detection
  // -------------------------------------------------------------------------
  console.log('\n[Test 6: Error Handling & Stale Config Detection]');
  {
    // 6a: Malformed JSON
    const malformed = await watchBridgeService.handleIncomingMessage('watch_node_1', '/sankalpa/create_entry', 'INVALID{JSON');
    assert(malformed.status === 'error', 'Malformed JSON returns error status');
    assert(malformed.error?.code === 'MALFORMED_REQUEST', 'Error code is MALFORMED_REQUEST');

    // 6b: Unsupported protocol version
    const badProtoReq: WatchRequestEnvelope = {
      protocolVersion: 99,
      messagePath: '/sankalpa/ping',
      clientRequestId: 'bad_proto_001',
    };
    const badProto = await watchBridgeService.handleIncomingMessage('watch_node_1', '/sankalpa/ping', JSON.stringify(badProtoReq));
    assert(badProto.status === 'error', 'Bad protocol returns error status');
    assert(badProto.error?.code === 'UNSUPPORTED_PROTOCOL', 'Error code is UNSUPPORTED_PROTOCOL');

    // 6c: Disabled or missing type
    const disabledTypeReq: WatchRequestEnvelope = {
      protocolVersion: CURRENT_PROTOCOL_VERSION,
      messagePath: '/sankalpa/create_entry',
      clientRequestId: 'err_disabled_001',
      payload: {
        category: 'punya',
        typeId: 'non_existent_type_xyz',
      },
    };
    const disabledResp = await watchBridgeService.handleIncomingMessage(
      'watch_node_1',
      '/sankalpa/create_entry',
      JSON.stringify(disabledTypeReq)
    );
    assert(disabledResp.status === 'error', 'Missing type returns error');
    assert(disabledResp.error?.code === 'TYPE_DISABLED', 'Error code is TYPE_DISABLED');

    // 6d: Input validation failure (negative quantity)
    const invalidInputReq: WatchRequestEnvelope = {
      protocolVersion: CURRENT_PROTOCOL_VERSION,
      messagePath: '/sankalpa/create_entry',
      clientRequestId: 'err_val_001',
      payload: {
        category: 'papa',
        typeId: 'cigarette',
        quantity: -5,
      },
    };
    const invalidResp = await watchBridgeService.handleIncomingMessage(
      'watch_node_1',
      '/sankalpa/create_entry',
      JSON.stringify(invalidInputReq)
    );
    assert(invalidResp.status === 'error', 'Invalid quantity returns error');
    assert(invalidResp.error?.code === 'VALIDATION_FAILED', 'Error code is VALIDATION_FAILED');

    // 6e: Stale config detection
    const staleConfigReq: WatchRequestEnvelope = {
      protocolVersion: CURRENT_PROTOCOL_VERSION,
      messagePath: '/sankalpa/create_entry',
      clientRequestId: 'stale_cfg_001',
      payload: {
        category: 'punya',
        typeId: 'pushups',
        repetitions: 20,
        configVersion: 'old_outdated_version_hash',
      },
    };
    const staleResp = (await watchBridgeService.handleIncomingMessage(
      'watch_node_1',
      '/sankalpa/create_entry',
      JSON.stringify(staleConfigReq)
    )) as WatchResponseEnvelope<WatchEntrySuccessPayload>;

    assert(staleResp.status === 'success', 'Valid entry with stale config succeeds');
    assert(staleResp.payload?.staleConfig === true, 'staleConfig is flagged true');
    assert(staleResp.payload?.pointsAwarded === 10, 'Calculated using phone authoritative settings (10 pts for 20 pushups)');
  }

  console.log('\n======================================================');
  console.log(`Phase 2 Test Results: ${passed} passed, ${failed} failed.`);
  console.log('======================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runBridgeTestSuite().catch((err) => {
  console.error('Bridge test suite uncaught error:', err);
  process.exit(1);
});
