/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Capacitor, registerPlugin } from '@capacitor/core';
import {
  ActivityRecord,
  ActivityTypeConfig,
  ConsumptionRecord,
  ConsumptionTypeConfig,
  IdempotencyReceipt,
  IntensityLevel,
  AlcoholDrinkType,
  LedgerTransaction,
  PointsEngineSettings,
} from '../types';
import {
  calculateAlcoholMetrics,
  calculateLedgerBalance,
  calculateStandardDrinks,
  createActivityWithTransaction,
  createConsumptionWithTransaction,
  validateActivityInput,
  validateAlcoholDetails,
  validateConsumptionInput,
} from '../engine/pointsEngine';
import { executeAtomicEntry, getAllFromStore, STORES } from '../db/indexedDB';

export const CURRENT_PROTOCOL_VERSION = 1;

export interface SankalpaWatchBridgePluginType {
  isForeground(): Promise<{ isForeground: boolean }>;
  sendWatchResponse(options: {
    nodeId: string;
    path: string;
    responseJson: string;
  }): Promise<{ success: boolean; messageId?: number }>;
  addListener(
    eventName: 'watchMessage',
    listenerFunc: (event: { nodeId: string; path: string; rawJson: string }) => void
  ): Promise<{ remove: () => Promise<void> }>;
}

export const SankalpaWatchBridge = registerPlugin<SankalpaWatchBridgePluginType>('SankalpaWatchBridge');

// Standard Request & Response Envelopes
export interface WatchRequestEnvelope {
  protocolVersion: number;
  messagePath: string;
  clientRequestId: string;
  payload?: any;
}

export interface WatchResponseEnvelope<T = any> {
  protocolVersion: number;
  messagePath: string;
  clientRequestId: string;
  status: 'success' | 'error';
  payload?: T;
  error?: {
    code:
      | 'PHONE_APP_NOT_ACTIVE'
      | 'TYPE_DISABLED'
      | 'VALIDATION_FAILED'
      | 'DUPLICATE_REQUEST'
      | 'DB_ERROR'
      | 'UNSUPPORTED_PROTOCOL'
      | 'MALFORMED_REQUEST';
    message: string;
  };
}

export interface WatchConfigPayload {
  configVersion: string;
  punyaTypes: Array<{
    id: string;
    name: string;
    category: string;
    iconName: string;
    calculationMethod: 'duration' | 'repetition' | 'fixed';
    durationIntervalMinutes?: number;
    pointsPerDurationInterval?: number;
    durationRounding?: 'proportional' | 'round_down' | 'round_nearest';
    hasIntensityMultiplier?: boolean;
    repetitionIntervalCount?: number;
    pointsPerRepetitionInterval?: number;
    repetitionRounding?: 'proportional' | 'round_down' | 'round_nearest';
    fixedPoints?: number;
  }>;
  papaTypes: Array<{
    id: string;
    name: string;
    category: string;
    iconName: string;
    unitName: string;
    chargingMethod: 'per_unit' | 'per_quantity' | 'per_interval' | 'fixed_cost';
    pointsPerUnit?: number;
    quantityInterval?: number;
    pointsPerQuantityInterval?: number;
    timeIntervalMinutes?: number;
    pointsPerTimeInterval?: number;
    intervalRounding?: 'proportional' | 'round_down' | 'round_nearest';
    fixedCost?: number;
    allowDecimals: boolean;
    minQuantity?: number;
    maxQuantity?: number;
    hasAlcoholDetails?: boolean;
    standardDrinksPerUnit?: number;
  }>;
  intensityMultipliers: Record<string, number>;
  bonusRules: {
    durationBonusThresholdMinutes: number;
    durationBonusPoints: number;
  };
}

export interface WatchEntryRequestPayload {
  category: 'punya' | 'papa';
  typeId: string;
  configVersion?: string;
  timestamp?: string;
  durationMinutes?: number;
  repetitions?: number;
  intensity?: IntensityLevel;
  quantity?: number;
  drinkType?: AlcoholDrinkType;
  volumeMl?: number;
  abv?: number;
  brandOrType?: string;
  notes?: string;
}

export interface WatchEntrySuccessPayload {
  recordId: string;
  transactionId: string;
  pointsAwarded: number;
  resultingBalance: number;
  breakdown: string;
  isDuplicate: boolean;
  staleConfig?: boolean;
}

export type OnEntrySavedCallback = (
  entry: ActivityRecord | ConsumptionRecord,
  tx: LedgerTransaction,
  isActivity: boolean,
  receipt: IdempotencyReceipt
) => void;

/**
 * Service orchestrating communications between the native watch bridge
 * and the phone's React / IndexedDB scoring engine.
 */
class WatchBridgeService {
  private currentSettings: PointsEngineSettings | null = null;
  private settingsVersion: string = 'v1_initial';
  private onEntrySavedListeners: Set<OnEntrySavedCallback> = new Set();
  private isListening = false;
  private messageQueue: Promise<void> = Promise.resolve();

  /**
   * Updates the active in-memory settings used for config delivery and validation.
   */
  public updateSettings(settings: PointsEngineSettings): void {
    this.currentSettings = settings;
    // Generate deterministic version hash/timestamp
    this.settingsVersion = `v_${Date.now()}`;
  }

  /**
   * Registers a callback invoked whenever an entry is saved to IndexedDB from the watch,
   * allowing LedgerContext to update React state and UI immediately.
   */
  public onEntrySaved(callback: OnEntrySavedCallback): () => void {
    this.onEntrySavedListeners.add(callback);
    return () => {
      this.onEntrySavedListeners.delete(callback);
    };
  }

  /**
   * Initializes the native message listener if running in a native Capacitor environment.
   */
  public initNativeListener(): void {
    if (this.isListening || !Capacitor.isNativePlatform()) return;

    try {
      if (typeof (SankalpaWatchBridge as any).addListener === 'function') {
        SankalpaWatchBridge.addListener('watchMessage', (event) => {
          // Chain onto promise queue to process incoming watch messages serially
          this.messageQueue = this.messageQueue
            .then(async () => {
              await this.handleIncomingMessage(event.nodeId, event.path, event.rawJson);
            })
            .catch((err) => {
              console.error('[WatchBridgeService] Error in message queue:', err);
            });
        });
        this.isListening = true;
      }
    } catch (e) {
      console.warn('[WatchBridgeService] Native watch bridge not active or not supported:', e);
    }
  }

  /**
   * Internal message dispatcher.
   */
  public async handleIncomingMessage(
    nodeId: string,
    path: string,
    rawJson: string
  ): Promise<WatchResponseEnvelope> {
    let envelope: WatchRequestEnvelope;
    try {
      envelope = JSON.parse(rawJson);
    } catch {
      const errResp: WatchResponseEnvelope = {
        protocolVersion: CURRENT_PROTOCOL_VERSION,
        messagePath: this.getResponsePath(path),
        clientRequestId: '',
        status: 'error',
        error: {
          code: 'MALFORMED_REQUEST',
          message: 'Failed to parse JSON request body.',
        },
      };
      await this.sendResponseToNative(nodeId, errResp);
      return errResp;
    }

    const { clientRequestId = '', protocolVersion = 1, messagePath = path, payload } = envelope;
    const responsePath = this.getResponsePath(messagePath);

    if (protocolVersion !== CURRENT_PROTOCOL_VERSION) {
      const errResp: WatchResponseEnvelope = {
        protocolVersion: CURRENT_PROTOCOL_VERSION,
        messagePath: responsePath,
        clientRequestId,
        status: 'error',
        error: {
          code: 'UNSUPPORTED_PROTOCOL',
          message: `Protocol version ${protocolVersion} is not supported. Expected ${CURRENT_PROTOCOL_VERSION}.`,
        },
      };
      await this.sendResponseToNative(nodeId, errResp);
      return errResp;
    }

    let response: WatchResponseEnvelope;

    try {
      switch (messagePath) {
        case '/sankalpa/ping':
          response = {
            protocolVersion: CURRENT_PROTOCOL_VERSION,
            messagePath: responsePath,
            clientRequestId,
            status: 'success',
            payload: { pong: true, timestamp: new Date().toISOString() },
          };
          break;

        case '/sankalpa/get_configs':
          response = await this.handleGetConfigs(clientRequestId, responsePath);
          break;

        case '/sankalpa/create_entry':
          response = await this.handleCreateEntry(clientRequestId, responsePath, payload);
          break;

        default:
          response = {
            protocolVersion: CURRENT_PROTOCOL_VERSION,
            messagePath: responsePath,
            clientRequestId,
            status: 'error',
            error: {
              code: 'MALFORMED_REQUEST',
              message: `Unknown message path: ${messagePath}`,
            },
          };
      }
    } catch (e: any) {
      console.error('[WatchBridgeService] Internal error handling watch message:', e);
      response = {
        protocolVersion: CURRENT_PROTOCOL_VERSION,
        messagePath: responsePath,
        clientRequestId,
        status: 'error',
        error: {
          code: 'DB_ERROR',
          message: 'An internal error occurred while processing the request.',
        },
      };
    }

    await this.sendResponseToNative(nodeId, response);
    return response;
  }

  private async handleGetConfigs(
    clientRequestId: string,
    responsePath: string
  ): Promise<WatchResponseEnvelope<WatchConfigPayload>> {
    if (!this.currentSettings) {
      return {
        protocolVersion: CURRENT_PROTOCOL_VERSION,
        messagePath: responsePath,
        clientRequestId,
        status: 'error',
        error: {
          code: 'DB_ERROR',
          message: 'Phone settings are still initializing. Please try again shortly.',
        },
      };
    }

    const enabledActivities = (this.currentSettings.activityTypes || [])
      .filter((a) => a.enabled)
      .map((a) => ({
        id: a.id,
        name: a.name,
        category: a.category,
        iconName: a.iconName,
        calculationMethod: a.calculationMethod,
        durationIntervalMinutes: a.durationIntervalMinutes,
        pointsPerDurationInterval: a.pointsPerDurationInterval,
        durationRounding: a.durationRounding,
        hasIntensityMultiplier: a.hasIntensityMultiplier,
        repetitionIntervalCount: a.repetitionIntervalCount,
        pointsPerRepetitionInterval: a.pointsPerRepetitionInterval,
        repetitionRounding: a.repetitionRounding,
        fixedPoints: a.fixedPoints,
      }));

    const enabledConsumptions = (this.currentSettings.consumptionTypes || [])
      .filter((c) => c.enabled)
      .map((c) => ({
        id: c.id,
        name: c.name,
        category: c.category,
        iconName: c.iconName,
        unitName: c.unitName,
        chargingMethod: c.chargingMethod,
        pointsPerUnit: c.pointsPerUnit,
        quantityInterval: c.quantityInterval,
        pointsPerQuantityInterval: c.pointsPerQuantityInterval,
        timeIntervalMinutes: c.timeIntervalMinutes,
        pointsPerTimeInterval: c.pointsPerTimeInterval,
        intervalRounding: c.intervalRounding,
        fixedCost: c.fixedCost,
        allowDecimals: c.allowDecimals,
        minQuantity: c.minQuantity,
        maxQuantity: c.maxQuantity,
        hasAlcoholDetails: c.hasAlcoholDetails,
        standardDrinksPerUnit: c.standardDrinksPerUnit,
      }));

    const payload: WatchConfigPayload = {
      configVersion: this.settingsVersion,
      punyaTypes: enabledActivities,
      papaTypes: enabledConsumptions,
      intensityMultipliers: this.currentSettings.intensityMultipliers,
      bonusRules: this.currentSettings.bonusRules,
    };

    return {
      protocolVersion: CURRENT_PROTOCOL_VERSION,
      messagePath: responsePath,
      clientRequestId,
      status: 'success',
      payload,
    };
  }

  private async handleCreateEntry(
    clientRequestId: string,
    responsePath: string,
    payload: WatchEntryRequestPayload
  ): Promise<WatchResponseEnvelope<WatchEntrySuccessPayload>> {
    if (!clientRequestId) {
      return {
        protocolVersion: CURRENT_PROTOCOL_VERSION,
        messagePath: responsePath,
        clientRequestId: '',
        status: 'error',
        error: {
          code: 'MALFORMED_REQUEST',
          message: 'clientRequestId is required.',
        },
      };
    }

    if (!payload || !payload.category || !payload.typeId) {
      return {
        protocolVersion: CURRENT_PROTOCOL_VERSION,
        messagePath: responsePath,
        clientRequestId,
        status: 'error',
        error: {
          code: 'MALFORMED_REQUEST',
          message: 'category and typeId are required in payload.',
        },
      };
    }

    if (!this.currentSettings) {
      return {
        protocolVersion: CURRENT_PROTOCOL_VERSION,
        messagePath: responsePath,
        clientRequestId,
        status: 'error',
        error: {
          code: 'DB_ERROR',
          message: 'Phone settings are not loaded yet.',
        },
      };
    }

    const timestamp = payload.timestamp || new Date().toISOString();
    const isStale = payload.configVersion !== undefined && payload.configVersion !== this.settingsVersion;

    // Load active ledger transactions to compute authoritative balance & prevent engine collisions
    const existingTransactions = await getAllFromStore<LedgerTransaction>(STORES.TRANSACTIONS);
    const currentBalance = calculateLedgerBalance(existingTransactions);

    if (payload.category === 'punya') {
      const config = this.currentSettings.activityTypes.find((a) => a.id === payload.typeId);
      if (!config || !config.enabled) {
        return {
          protocolVersion: CURRENT_PROTOCOL_VERSION,
          messagePath: responsePath,
          clientRequestId,
          status: 'error',
          error: {
            code: 'TYPE_DISABLED',
            message: 'The selected activity type is disabled or not found.',
          },
        };
      }

      const validation = validateActivityInput(config, {
        durationMinutes: payload.durationMinutes,
        repetitions: payload.repetitions,
        timestamp,
      });

      if (!validation.isValid) {
        return {
          protocolVersion: CURRENT_PROTOCOL_VERSION,
          messagePath: responsePath,
          clientRequestId,
          status: 'error',
          error: {
            code: 'VALIDATION_FAILED',
            message: validation.error || 'Activity input validation failed.',
          },
        };
      }

      const { activity, transaction } = createActivityWithTransaction({
        config,
        durationMinutes: payload.durationMinutes,
        repetitions: payload.repetitions,
        intensity: payload.intensity,
        timestamp,
        notes: 'Logged from Galaxy Watch 8',
        settings: this.currentSettings,
        existingTransactions,
      });

      activity.clientRequestId = clientRequestId;
      transaction.clientRequestId = clientRequestId;

      const atomicResult = await executeAtomicEntry({
        clientRequestId,
        record: activity,
        transaction,
        storeName: STORES.ACTIVITIES,
        currentBalance,
      });

      if (!atomicResult.isDuplicate) {
        this.notifyEntrySaved(activity, transaction, true, atomicResult.receipt);
      }

      return {
        protocolVersion: CURRENT_PROTOCOL_VERSION,
        messagePath: responsePath,
        clientRequestId,
        status: 'success',
        payload: {
          recordId: atomicResult.receipt.recordId,
          transactionId: atomicResult.receipt.transactionId,
          pointsAwarded: atomicResult.receipt.pointsAwarded,
          resultingBalance: atomicResult.receipt.resultingBalance,
          breakdown: transaction.notes || '',
          isDuplicate: atomicResult.isDuplicate,
          staleConfig: isStale,
        },
      };
    } else if (payload.category === 'papa') {
      const config = this.currentSettings.consumptionTypes.find((c) => c.id === payload.typeId);
      if (!config || !config.enabled) {
        return {
          protocolVersion: CURRENT_PROTOCOL_VERSION,
          messagePath: responsePath,
          clientRequestId,
          status: 'error',
          error: {
            code: 'TYPE_DISABLED',
            message: 'The selected consumption type is disabled or not found.',
          },
        };
      }

      const quantity = payload.quantity ?? 1;
      const validation = validateConsumptionInput(config, quantity, timestamp);
      if (!validation.isValid) {
        return {
          protocolVersion: CURRENT_PROTOCOL_VERSION,
          messagePath: responsePath,
          clientRequestId,
          status: 'error',
          error: {
            code: 'VALIDATION_FAILED',
            message: validation.error || 'Consumption input validation failed.',
          },
        };
      }

      if (config.hasAlcoholDetails && payload.volumeMl && payload.abv) {
        const alcVal = validateAlcoholDetails(payload.volumeMl, payload.abv);
        if (!alcVal.isValid) {
          return {
            protocolVersion: CURRENT_PROTOCOL_VERSION,
            messagePath: responsePath,
            clientRequestId,
            status: 'error',
            error: {
              code: 'VALIDATION_FAILED',
              message: alcVal.error || 'Alcohol volume/ABV validation failed.',
            },
          };
        }
      }

      let pureAlcoholGrams: number | undefined;
      let standardUnits: number | undefined;
      if (config.category === 'alcohol' && config.standardDrinksPerUnit !== undefined && config.standardDrinksPerUnit > 0) {
        standardUnits = calculateStandardDrinks(quantity, config.standardDrinksPerUnit);
      }
      if (config.hasAlcoholDetails && payload.volumeMl && payload.abv) {
        const metrics = calculateAlcoholMetrics(quantity, payload.volumeMl, payload.abv);
        pureAlcoholGrams = metrics.pureAlcoholGrams;
        if (standardUnits === undefined) {
          standardUnits = metrics.standardUnits;
        }
      }

      const { consumption, transaction } = createConsumptionWithTransaction({
        config,
        quantity,
        timestamp,
        drinkType: payload.drinkType,
        volumeMl: payload.volumeMl,
        abv: payload.abv,
        pureAlcoholGrams,
        standardUnits,
        brandOrType: payload.brandOrType,
        notes: payload.notes || 'Logged from Galaxy Watch 8',
        existingTransactions,
      });

      consumption.clientRequestId = clientRequestId;
      transaction.clientRequestId = clientRequestId;

      const atomicResult = await executeAtomicEntry({
        clientRequestId,
        record: consumption,
        transaction,
        storeName: STORES.CONSUMPTIONS,
        currentBalance,
      });

      if (!atomicResult.isDuplicate) {
        this.notifyEntrySaved(consumption, transaction, false, atomicResult.receipt);
      }

      return {
        protocolVersion: CURRENT_PROTOCOL_VERSION,
        messagePath: responsePath,
        clientRequestId,
        status: 'success',
        payload: {
          recordId: atomicResult.receipt.recordId,
          transactionId: atomicResult.receipt.transactionId,
          pointsAwarded: atomicResult.receipt.pointsAwarded,
          resultingBalance: atomicResult.receipt.resultingBalance,
          breakdown: transaction.notes || '',
          isDuplicate: atomicResult.isDuplicate,
          staleConfig: isStale,
        },
      };
    } else {
      return {
        protocolVersion: CURRENT_PROTOCOL_VERSION,
        messagePath: responsePath,
        clientRequestId,
        status: 'error',
        error: {
          code: 'MALFORMED_REQUEST',
          message: `Unknown category "${payload.category}". Must be "punya" or "papa".`,
        },
      };
    }
  }

  private notifyEntrySaved(
    entry: ActivityRecord | ConsumptionRecord,
    tx: LedgerTransaction,
    isActivity: boolean,
    receipt: IdempotencyReceipt
  ): void {
    this.onEntrySavedListeners.forEach((listener) => {
      try {
        listener(entry, tx, isActivity, receipt);
      } catch (e) {
        console.error('[WatchBridgeService] Error in onEntrySaved listener:', e);
      }
    });
  }

  private async sendResponseToNative(nodeId: string, response: WatchResponseEnvelope): Promise<void> {
    if (!Capacitor.isNativePlatform()) {
      return;
    }

    try {
      const responseJson = JSON.stringify(response);
      if (typeof (SankalpaWatchBridge as any).sendWatchResponse === 'function') {
        await SankalpaWatchBridge.sendWatchResponse({
          nodeId,
          path: response.messagePath,
          responseJson,
        });
      }
    } catch (e) {
      console.error('[WatchBridgeService] Failed to send response back to native bridge:', e);
    }
  }

  private getResponsePath(requestPath: string): string {
    if (requestPath === '/sankalpa/create_entry') return '/sankalpa/entry_response';
    if (requestPath === '/sankalpa/get_configs') return '/sankalpa/configs_response';
    if (requestPath === '/sankalpa/ping') return '/sankalpa/ping_response';
    return `${requestPath}_response`;
  }
}

export const watchBridgeService = new WatchBridgeService();
