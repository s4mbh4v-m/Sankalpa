/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import 'fake-indexeddb/auto';
import {
  getDB,
  executeAtomicEntry,
  getIdempotencyReceipt,
  resetDBInstanceForTesting,
  getAllFromStore,
  clearAllStores,
  STORES,
} from '../src/db/indexedDB';
import {
  createActivityWithTransaction,
  createConsumptionWithTransaction,
  calculateLedgerBalance,
  reverseTransaction,
  DEFAULT_SETTINGS,
} from '../src/engine/pointsEngine';
import { ActivityRecord, ConsumptionRecord, LedgerTransaction } from '../src/types';

async function runIdempotencyTestSuite() {
  console.log('\n--- Starting Phase 1 Atomic IndexedDB & Idempotency Test Suite ---');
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

  // -------------------------------------------------------------------------
  // Test 1: Successful Atomic Punya Entry
  // -------------------------------------------------------------------------
  console.log('\n[Test 1: Successful Atomic Punya Entry]');
  {
    const runningConfig = DEFAULT_SETTINGS.activityTypes.find((a) => a.id === 'running')!;
    const { activity, transaction } = createActivityWithTransaction({
      config: runningConfig,
      durationMinutes: 30, // 30 min running = 60 pts
      timestamp: new Date().toISOString(),
      settings: DEFAULT_SETTINGS,
    });

    const clientRequestId = 'req_punya_test_001';
    activity.clientRequestId = clientRequestId;
    transaction.clientRequestId = clientRequestId;

    const initialBalance = 0;
    const result = await executeAtomicEntry({
      clientRequestId,
      record: activity,
      transaction,
      storeName: STORES.ACTIVITIES,
      currentBalance: initialBalance,
    });

    assert(result.isDuplicate === false, 'Fresh Punya entry reports isDuplicate = false');
    assert(result.receipt.status === 'completed', 'Receipt status is "completed"');
    assert(result.receipt.clientRequestId === clientRequestId, 'Receipt matches clientRequestId');
    assert(result.receipt.pointsAwarded === 60, 'Receipt awards 60 points for 30m running');
    assert(result.receipt.resultingBalance === 60, 'Receipt resulting balance is exactly 60');
    assert(result.receipt.actionType === 'activity', 'Receipt actionType is "activity"');

    // Verify stored entities in IndexedDB
    const storedActivities = await getAllFromStore<ActivityRecord>(STORES.ACTIVITIES);
    const storedTransactions = await getAllFromStore<LedgerTransaction>(STORES.TRANSACTIONS);
    const storedReceipt = await getIdempotencyReceipt(clientRequestId);

    assert(storedActivities.length === 1, 'Exactly 1 activity persisted in IndexedDB');
    assert(storedActivities[0].id === activity.id, 'Persisted activity ID matches');
    assert(storedTransactions.length === 1, 'Exactly 1 transaction persisted in IndexedDB');
    assert(storedTransactions[0].points === 60, 'Persisted transaction points = 60');
    assert(storedTransactions[0].clientRequestId === clientRequestId, 'Persisted transaction has clientRequestId');
    assert(storedReceipt !== null, 'Idempotency receipt is persisted');
    assert(storedReceipt?.resultingBalance === 60, 'Persisted receipt resulting balance = 60');
  }

  // -------------------------------------------------------------------------
  // Test 2: Successful Atomic Papa Entry
  // -------------------------------------------------------------------------
  console.log('\n[Test 2: Successful Atomic Papa Entry]');
  {
    const cigConfig = DEFAULT_SETTINGS.consumptionTypes.find((c) => c.id === 'cigarette')!;
    const { consumption, transaction } = createConsumptionWithTransaction({
      config: cigConfig,
      quantity: 2, // 2 cigarettes = 20 pts charged
      timestamp: new Date().toISOString(),
    });

    const clientRequestId = 'req_papa_test_002';
    consumption.clientRequestId = clientRequestId;
    transaction.clientRequestId = clientRequestId;

    const currentBalance = 60; // following Test 1
    const result = await executeAtomicEntry({
      clientRequestId,
      record: consumption,
      transaction,
      storeName: STORES.CONSUMPTIONS,
      currentBalance,
    });

    assert(result.isDuplicate === false, 'Fresh Papa entry reports isDuplicate = false');
    assert(result.receipt.status === 'completed', 'Receipt status is "completed"');
    assert(result.receipt.pointsAwarded === -20, 'Receipt records -20 points charged');
    assert(result.receipt.resultingBalance === 40, 'Resulting balance is 60 - 20 = 40');
    assert(result.receipt.actionType === 'consumption', 'Receipt actionType is "consumption"');

    // Verify stored entities in IndexedDB
    const storedConsumptions = await getAllFromStore<ConsumptionRecord>(STORES.CONSUMPTIONS);
    const storedTransactions = await getAllFromStore<LedgerTransaction>(STORES.TRANSACTIONS);

    assert(storedConsumptions.length === 1, 'Exactly 1 consumption persisted in IndexedDB');
    assert(storedTransactions.length === 2, 'Total transactions in ledger = 2');
    const balance = calculateLedgerBalance(storedTransactions);
    assert(balance === 40, 'Calculated ledger balance matches receipt resulting balance of 40');
  }

  // -------------------------------------------------------------------------
  // Test 3: Duplicate Request ID
  // -------------------------------------------------------------------------
  console.log('\n[Test 3: Duplicate Request ID]');
  {
    const cigConfig = DEFAULT_SETTINGS.consumptionTypes.find((c) => c.id === 'cigarette')!;
    // Attempt to resubmit with the same clientRequestId as Test 2
    const { consumption, transaction } = createConsumptionWithTransaction({
      config: cigConfig,
      quantity: 5, // Try to submit 5 cigarettes with same ID
      timestamp: new Date().toISOString(),
    });

    const duplicateRequestId = 'req_papa_test_002'; // Already used in Test 2

    const result = await executeAtomicEntry({
      clientRequestId: duplicateRequestId,
      record: consumption,
      transaction,
      storeName: STORES.CONSUMPTIONS,
      currentBalance: 40,
    });

    assert(result.isDuplicate === true, 'Duplicate request is flagged with isDuplicate = true');
    assert(result.receipt.pointsAwarded === -20, 'Original receipt points (-20) returned');
    assert(result.receipt.resultingBalance === 40, 'Original resulting balance (40) returned');

    // Ensure no duplicate records were added to the stores
    const storedConsumptions = await getAllFromStore<ConsumptionRecord>(STORES.CONSUMPTIONS);
    const storedTransactions = await getAllFromStore<LedgerTransaction>(STORES.TRANSACTIONS);

    assert(storedConsumptions.length === 1, 'No additional consumption record was created');
    assert(storedTransactions.length === 2, 'No additional ledger transaction was created');
    assert(calculateLedgerBalance(storedTransactions) === 40, 'Ledger balance remains completely unchanged');
  }

  // -------------------------------------------------------------------------
  // Test 4: IndexedDB Transaction Failure & Rollback
  // -------------------------------------------------------------------------
  console.log('\n[Test 4: IndexedDB Transaction Failure & Rollback]');
  {
    const db = await getDB();
    const abortRequestId = 'req_abort_test_004';

    // Verify atomic abort: start a transaction, put record, and abort
    const beforeActs = await getAllFromStore<ActivityRecord>(STORES.ACTIVITIES);
    const beforeTxs = await getAllFromStore<LedgerTransaction>(STORES.TRANSACTIONS);

    let errorCaught = false;
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([STORES.ACTIVITIES, STORES.TRANSACTIONS, STORES.IDEMPOTENCY_RECEIPTS], 'readwrite');
        const actStore = tx.objectStore(STORES.ACTIVITIES);
        const txStore = tx.objectStore(STORES.TRANSACTIONS);

        actStore.put({
          id: 'act_aborted',
          typeName: 'Aborted Activity',
          timestamp: new Date().toISOString(),
        } as any);

        txStore.put({
          id: 'tx_aborted',
          points: 100,
          timestamp: new Date().toISOString(),
        } as any);

        tx.onabort = () => {
          reject(new Error('Explicit transaction abort'));
        };
        tx.onerror = () => {
          reject(tx.error);
        };
        tx.oncomplete = () => {
          resolve();
        };

        // Explicitly trigger abort
        tx.abort();
      });
    } catch (e: any) {
      errorCaught = true;
    }

    assert(errorCaught === true, 'Transaction failure was captured cleanly');

    // Verify nothing was persisted
    const afterActs = await getAllFromStore<ActivityRecord>(STORES.ACTIVITIES);
    const afterTxs = await getAllFromStore<LedgerTransaction>(STORES.TRANSACTIONS);
    const abortedReceipt = await getIdempotencyReceipt(abortRequestId);

    assert(afterActs.length === beforeActs.length, 'No partial activity record was saved on abort');
    assert(afterTxs.length === beforeTxs.length, 'No partial transaction record was saved on abort');
    assert(abortedReceipt === null, 'No receipt was saved on abort');
  }

  // -------------------------------------------------------------------------
  // Test 5: Retry After a Committed Transaction (Simulating Lost Response Packet)
  // -------------------------------------------------------------------------
  console.log('\n[Test 5: Retry After Committed Transaction with Lost Network Response]');
  {
    const pushupConfig = DEFAULT_SETTINGS.activityTypes.find((a) => a.id === 'pushups')!;
    const { activity, transaction } = createActivityWithTransaction({
      config: pushupConfig,
      repetitions: 40, // 40 reps = 20 points
      timestamp: new Date().toISOString(),
      settings: DEFAULT_SETTINGS,
    });

    const networkLostRequestId = 'req_lost_packet_005';
    activity.clientRequestId = networkLostRequestId;
    transaction.clientRequestId = networkLostRequestId;

    // First attempt: succeeds on phone DB, but watch network drops before receiving response
    const firstAttempt = await executeAtomicEntry({
      clientRequestId: networkLostRequestId,
      record: activity,
      transaction,
      storeName: STORES.ACTIVITIES,
      currentBalance: 40,
    });

    assert(firstAttempt.isDuplicate === false, 'First attempt commits successfully');
    assert(firstAttempt.receipt.pointsAwarded === 20, 'First attempt awards 20 points');
    assert(firstAttempt.receipt.resultingBalance === 60, 'Balance moves to 60');

    // Simulated Watch Retry: User taps "Retry" on watch, reusing networkLostRequestId
    const retryAttempt = await executeAtomicEntry({
      clientRequestId: networkLostRequestId,
      record: activity,
      transaction,
      storeName: STORES.ACTIVITIES,
      currentBalance: 60,
    });

    assert(retryAttempt.isDuplicate === true, 'Retry detects already committed transaction');
    assert(retryAttempt.receipt.transactionId === firstAttempt.receipt.transactionId, 'Retry returns original transaction ID');
    assert(retryAttempt.receipt.pointsAwarded === 20, 'Retry returns original points');
    assert(retryAttempt.receipt.resultingBalance === 60, 'Retry returns original resulting balance');

    // Confirm that the ledger balance is still 60 and not 80!
    const allTxs = await getAllFromStore<LedgerTransaction>(STORES.TRANSACTIONS);
    assert(calculateLedgerBalance(allTxs) === 60, 'Double-rewarding was prevented; balance is strictly 60');
  }

  // -------------------------------------------------------------------------
  // Test 6: Existing Ledger Operations Still Work
  // -------------------------------------------------------------------------
  console.log('\n[Test 6: Existing Ledger Operations Preservation]');
  {
    const transactions = await getAllFromStore<LedgerTransaction>(STORES.TRANSACTIONS);
    assert(transactions.length === 3, 'Ledger contains exactly 3 active transactions');

    // Test reversal on one transaction
    const targetTx = transactions[0];
    const { updatedTransactions, reversedTx } = reverseTransaction(
      targetTx.id,
      transactions,
      'Test user reversal'
    );

    assert(reversedTx.status === 'reversed', 'Reversal marks transaction as reversed');
    assert(reversedTx.reversalReason === 'Test user reversal', 'Reversal reason is captured');
    const newBal = calculateLedgerBalance(updatedTransactions);
    assert(newBal === 0, 'Balance correctly excludes reversed transaction (60 - 60 = 0)');
  }

  console.log('\n======================================================');
  console.log(`Phase 1 Test Results: ${passed} passed, ${failed} failed.`);
  console.log('======================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runIdempotencyTestSuite().catch((err) => {
  console.error('Test suite uncaught error:', err);
  process.exit(1);
});
