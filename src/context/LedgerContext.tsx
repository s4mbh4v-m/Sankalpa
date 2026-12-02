/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { createContext, useContext, useEffect, useState, useMemo, useCallback } from 'react';
import {
  ActivityRecord,
  ConsumptionRecord,
  ActivityTypeConfig,
  ConsumptionTypeConfig,
  IdempotencyReceipt,
  LedgerTransaction,
  PointsEngineSettings,
  UserPreferences,
  IntensityLevel,
  AlcoholDrinkType,
  AppBackupData,
} from '../types';
import {
  DEFAULT_SETTINGS,
  DEFAULT_ACTIVITY_TYPES,
  DEFAULT_CONSUMPTION_TYPES,
  calculateActivityPoints,
  calculateConsumptionPoints,
  calculateAlcoholMetrics,
  calculateStandardDrinks,
  calculateLedgerBalance,
  calculatePointsEarnedOnDay,
  calculatePointsSpentOnDay,
  computeActivityStreakForTimestamp,
  createActivityWithTransaction,
  createConsumptionWithTransaction,
  reverseTransaction,
  validateActivityInput,
  validateConsumptionInput,
  validateAlcoholDetails,
  sortByTimestampDesc,
  roundTo2,
  validateStreakConfig,
} from '../engine/pointsEngine';
import {
  getAllFromStore,
  getAllSettingsEntries,
  putIntoStore,
  deleteFromStore,
  bulkPutIntoStore,
  clearAllStores,
  loadSetting,
  saveSetting,
  executeAtomicEntry,
  executeAtomicBackupRestore,
  STORES,
} from '../db/indexedDB';
import {
  buildCompleteBackupPayload,
  prepareRestorePlan,
  validateBackupPayloadBeforeExport,
} from '../services/backupIntegrity';
import { watchBridgeService } from '../services/watchBridgeService';
import { generateSampleData } from '../data/sampleData';

interface ToastState {
  id: string;
  message: string;
  type?: 'success' | 'info' | 'warning' | 'error';
  undoAction?: () => void;
}

interface LedgerContextType {
  // State
  activities: ActivityRecord[];
  consumptions: ConsumptionRecord[];
  transactions: LedgerTransaction[];
  settings: PointsEngineSettings;
  preferences: UserPreferences;
  isLoading: boolean;
  toast: ToastState | null;

  // Computed
  totalPointsBalance: number;
  pointsEarnedToday: number;
  pointsSpentToday: number;
  todayActivityDuration: number;
  todayCigarettesCount: number;
  todayAlcoholVolume: number;
  todayAlcoholUnits: number;
  todayAlcoholPureGrams: number;

  // Config Management
  addActivityType: (config: Omit<ActivityTypeConfig, 'id'>) => Promise<string>;
  updateActivityType: (id: string, updates: Partial<ActivityTypeConfig>) => Promise<void>;
  deleteActivityType: (id: string) => Promise<void>;
  toggleActivityTypeEnabled: (id: string) => Promise<void>;

  addConsumptionType: (config: Omit<ConsumptionTypeConfig, 'id'>) => Promise<string>;
  updateConsumptionType: (id: string, updates: Partial<ConsumptionTypeConfig>) => Promise<void>;
  deleteConsumptionType: (id: string) => Promise<void>;
  toggleConsumptionTypeEnabled: (id: string) => Promise<void>;

  // Activity Actions
  addActivity: (params: {
    typeId: string;
    durationMinutes?: number;
    repetitions?: number;
    intensity?: IntensityLevel;
    timestamp: string;
    notes?: string;
    clientRequestId?: string;
  }) => Promise<{ success: boolean; isDuplicate?: boolean; receipt?: IdempotencyReceipt; error?: string }>;

  updateActivity: (
    id: string,
    params: {
      typeId: string;
      durationMinutes?: number;
      repetitions?: number;
      intensity?: IntensityLevel;
      timestamp: string;
      notes?: string;
      recalculatePoints?: boolean;
    }
  ) => Promise<{ success: boolean; error?: string }>;

  deleteActivity: (id: string, reverseTransactionToo?: boolean) => Promise<void>;

  // Consumption Actions
  addConsumption: (params: {
    typeId: string;
    quantity: number;
    timestamp: string;
    drinkType?: AlcoholDrinkType;
    volumeMl?: number;
    abv?: number;
    brandOrType?: string;
    notes?: string;
    clientRequestId?: string;
  }) => Promise<{ success: boolean; isDuplicate?: boolean; receipt?: IdempotencyReceipt; error?: string; warning?: string }>;

  updateConsumption: (
    id: string,
    updated: Partial<ConsumptionRecord>,
    recalculatePoints?: boolean
  ) => Promise<{ success: boolean; error?: string }>;

  deleteConsumption: (id: string) => Promise<void>;

  // Transaction Ledger Actions
  editTransaction: (
    id: string,
    updates: { points?: number; description?: string; notes?: string }
  ) => Promise<{ success: boolean; error?: string }>;

  reverseTransactionAction: (id: string, reason?: string) => Promise<{ success: boolean; error?: string }>;

  deleteTransaction: (id: string) => Promise<void>;

  recalculateTransaction: (txId: string) => Promise<{ success: boolean; error?: string }>;

  addManualAdjustment: (params: {
    points: number;
    description: string;
    notes?: string;
    timestamp?: string;
  }) => Promise<void>;

  // Settings & System
  updateSettings: (newSettings: PointsEngineSettings) => Promise<void>;
  updatePreferences: (newPrefs: Partial<UserPreferences>) => Promise<void>;

  loadSampleDataset: () => Promise<void>;
  clearAllData: () => Promise<void>;
  exportBackupJSON: () => string;
  exportFullBackupJSON: () => Promise<string>;
  importBackupJSON: (
    rawJson: string,
    mode: 'merge' | 'replace'
  ) => Promise<{ success: boolean; message: string }>;

  showToast: (
    message: string,
    options?: { type?: 'success' | 'info' | 'warning' | 'error'; undoAction?: () => void }
  ) => void;
  hideToast: () => void;
}

const DEFAULT_PREFERENCES: UserPreferences = {
  volumeUnit: 'ml',
  firstDayOfWeek: 1,
  theme: 'dark',
  hasCompletedOnboarding: false,
  highContrast: false,
};

const LedgerContext = createContext<LedgerContextType | null>(null);

export const LedgerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [activities, setActivities] = useState<ActivityRecord[]>([]);
  const [consumptions, setConsumptions] = useState<ConsumptionRecord[]>([]);
  const [transactions, setTransactions] = useState<LedgerTransaction[]>([]);
  const [settings, setSettings] = useState<PointsEngineSettings>(DEFAULT_SETTINGS);
  const [preferences, setPreferences] = useState<UserPreferences>(DEFAULT_PREFERENCES);
  const [isLoading, setIsLoading] = useState(true);
  const [toast, setToast] = useState<ToastState | null>(null);

  const showToast = useCallback(
    (
      message: string,
      options?: { type?: 'success' | 'info' | 'warning' | 'error'; undoAction?: () => void }
    ) => {
      setToast({
        id: Math.random().toString(),
        message,
        type: options?.type || 'success',
        undoAction: options?.undoAction,
      });
    },
    []
  );

  const hideToast = useCallback(() => {
    setToast(null);
  }, []);

  // Auto-dismiss toast
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => {
      setToast(null);
    }, toast.undoAction ? 6000 : 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  // Initial Data Load & Migration
  useEffect(() => {
    async function init() {
      try {
        const [loadedActs, loadedCons, loadedTxs, allSettingRows, loadedPrefs] = await Promise.all([
          getAllFromStore<ActivityRecord>(STORES.ACTIVITIES),
          getAllFromStore<ConsumptionRecord>(STORES.CONSUMPTIONS),
          getAllFromStore<LedgerTransaction>(STORES.TRANSACTIONS),
          getAllSettingsEntries(),
          loadSetting<UserPreferences>('user_preferences', DEFAULT_PREFERENCES),
        ]);

        const storedEngineRow = allSettingRows.find((r) => r.key === 'engine_settings');
        const hasStoredEngineSettings = Boolean(storedEngineRow && storedEngineRow.value);
        const loadedSettings: PointsEngineSettings = hasStoredEngineSettings
          ? (storedEngineRow!.value as PointsEngineSettings)
          : DEFAULT_SETTINGS;

        // Migrate Settings if consumptionTypes or custom activity calculation fields are missing,
        // while never overwriting intentionally empty restored configuration arrays.
        let settingsChanged = false;
        let migratedSettings: PointsEngineSettings = {
          ...DEFAULT_SETTINGS,
          ...loadedSettings,
          intensityMultipliers: {
            ...DEFAULT_SETTINGS.intensityMultipliers,
            ...(loadedSettings?.intensityMultipliers || {}),
          },
          bonusRules: {
            ...DEFAULT_SETTINGS.bonusRules,
            ...(loadedSettings?.bonusRules || {}),
          },
        };
        if (!hasStoredEngineSettings || !Array.isArray(migratedSettings.consumptionTypes)) {
          migratedSettings.consumptionTypes = DEFAULT_CONSUMPTION_TYPES;
          settingsChanged = true;
        }
        if (!hasStoredEngineSettings || !Array.isArray(migratedSettings.activityTypes)) {
          migratedSettings.activityTypes = DEFAULT_ACTIVITY_TYPES;
          settingsChanged = true;
        }
        // Ensure all activity types have calculationMethod
        migratedSettings.activityTypes = migratedSettings.activityTypes.map((act) => {
          if (!act.calculationMethod) {
            settingsChanged = true;
            return {
              ...act,
              calculationMethod: 'duration',
              durationIntervalMinutes: 15,
              pointsPerDurationInterval: (act as any).basePointsPerMinute
                ? (act as any).basePointsPerMinute * 15
                : 30,
              durationRounding: 'proportional',
              enabled: true,
              earnsPoints: true,
            };
          }
          return act;
        });

        // Migrate consumptionTypes so Papa entries allow fractional quantities (< 1)
        // and default built-in alcohol type carries standardDrinksPerUnit: 1 (preserving custom configs).
        migratedSettings.consumptionTypes = migratedSettings.consumptionTypes.map((cns) => {
          let updated = cns;
          if (!cns.allowDecimals) {
            updated = { ...updated, allowDecimals: true };
            settingsChanged = true;
          }
          if (updated.minQuantity === 1 || updated.minQuantity === 0.5) {
            updated = { ...updated, minQuantity: undefined };
            settingsChanged = true;
          }
          return updated;
        });

        // Migrate existing activities if missing calculationMethod
        const migratedActs: ActivityRecord[] = loadedActs.map((act) => {
          if (!act.calculationMethod) {
            return {
              ...act,
              calculationMethod: 'duration',
              updatedAt: act.updatedAt || act.createdAt,
            };
          }
          return act;
        });

        // Migrate existing consumptions to include typeId and pointsCharged if old schema.
        // Do NOT invent standardUnits for historical alcohol records that did not record them.
        const migratedCons: ConsumptionRecord[] = loadedCons.map((con) => {
          const typeId = con.typeId || (con.category === 'cigarette' ? 'cigarette' : 'alcohol');
          const typeName =
            con.typeName || (con.category === 'cigarette' ? 'Cigarettes' : 'Alcoholic Drink');
          const unitName =
            con.unitName || (con.category === 'cigarette' ? 'cigarette' : 'drink');
          const pointsCharged =
            con.pointsCharged !== undefined
              ? con.pointsCharged
              : con.category === 'cigarette'
              ? con.quantity * 10
              : con.quantity * 15;
          const transactionId = con.transactionId || `tx_mig_${con.id}`;

          return {
            ...con,
            typeId,
            typeName,
            unitName,
            pointsCharged,
            transactionId,
          };
        });

        // Persist default or migrated settings only if missing from storage or schema upgraded
        if (!hasStoredEngineSettings || settingsChanged) {
          await saveSetting('engine_settings', migratedSettings);
        }

        // An existing user is someone who already has transactions, activity logs, consumption logs,
        // or has previously saved preferences/sections.
        const isExistingUser =
          loadedTxs.length > 0 ||
          migratedActs.length > 0 ||
          migratedCons.length > 0 ||
          loadedPrefs.hasCompletedOnboarding ||
          Boolean(localStorage.getItem('sankalpa_altar_section')) ||
          Boolean(localStorage.getItem('sankalpa_welcome_completed'));

        let finalPrefs = { ...loadedPrefs };

        // If existing user has not yet flagged onboarding in preferences or localStorage, preserve their existing state
        if (isExistingUser) {
          try {
            localStorage.setItem('sankalpa_welcome_completed', 'true');
          } catch {
            // ignore
          }
          if (!finalPrefs.hasCompletedOnboarding) {
            finalPrefs = { ...finalPrefs, hasCompletedOnboarding: true };
            await saveSetting('user_preferences', finalPrefs);
          }
        }

        // A fresh installation starts with an empty personal ledger (zero activities, consumptions, or transactions).
        // Sort all entries newest-first in descending chronological order by recorded timestamp.
        setActivities(sortByTimestampDesc(migratedActs));
        setConsumptions(sortByTimestampDesc(migratedCons));
        setTransactions(sortByTimestampDesc(loadedTxs));
        setSettings(migratedSettings);
        setPreferences(finalPrefs);
      } catch (err) {
        console.error('Failed to initialize local data', err);
      } finally {
        setIsLoading(false);
      }
    }

    init();
  }, []);

  // Sync settings with watch bridge service & drain any offline watch entries buffered in native SQLite
  useEffect(() => {
    watchBridgeService.initNativeListener();
  }, []);

  useEffect(() => {
    if (isLoading) return;
    watchBridgeService.updateSettings(settings);
    void watchBridgeService.drainPendingNativeEntries();
  }, [settings, isLoading]);

  useEffect(() => {
    if (isLoading) return;
    const handleForeground = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        void watchBridgeService.drainPendingNativeEntries();
      }
    };
    window.addEventListener('focus', handleForeground);
    document.addEventListener('visibilitychange', handleForeground);
    return () => {
      window.removeEventListener('focus', handleForeground);
      document.removeEventListener('visibilitychange', handleForeground);
    };
  }, [isLoading]);

  // Handle watch entries saved directly through watch bridge
  useEffect(() => {
    const unsubscribe = watchBridgeService.onEntrySaved((entry, tx, isActivity) => {
      if (isActivity) {
        setActivities((prev) =>
          sortByTimestampDesc([entry as ActivityRecord, ...prev.filter((a) => a.id !== entry.id)])
        );
      } else {
        setConsumptions((prev) =>
          sortByTimestampDesc([entry as ConsumptionRecord, ...prev.filter((c) => c.id !== entry.id)])
        );
      }
      setTransactions((prev) => sortByTimestampDesc([tx, ...prev.filter((t) => t.id !== tx.id)]));

      showToast(
        isActivity
          ? `+${tx.points} Karma (Punya) recorded from Watch!`
          : `-${Math.abs(tx.points)} Karma (Papa) recorded from Watch!`
      );
    });
    return unsubscribe;
  }, [showToast]);

  // Computed Values
  const totalPointsBalance = useMemo(() => calculateLedgerBalance(transactions), [transactions]);
  const pointsEarnedToday = useMemo(() => calculatePointsEarnedOnDay(transactions, new Date()), [transactions]);
  const pointsSpentToday = useMemo(() => calculatePointsSpentOnDay(transactions, new Date()), [transactions]);

  const { todayActivityDuration, todayCigarettesCount, todayAlcoholVolume, todayAlcoholUnits, todayAlcoholPureGrams } = useMemo(() => {
    const today = new Date();
    const tYear = today.getFullYear();
    const tMonth = today.getMonth();
    const tDate = today.getDate();

    const isToday = (ts: string) => {
      const d = new Date(ts);
      return d.getFullYear() === tYear && d.getMonth() === tMonth && d.getDate() === tDate;
    };

    const smokingTypeIds = new Set(
      settings.consumptionTypes.filter((t) => t.category === 'smoking').map((t) => t.id)
    );
    const alcoholTypeIds = new Set(
      settings.consumptionTypes.filter((t) => t.category === 'alcohol').map((t) => t.id)
    );

    let duration = 0;
    for (const a of activities) {
      if (isToday(a.timestamp) && a.durationMinutes) {
        duration += a.durationMinutes;
      }
    }

    let cigs = 0;
    let alcVol = 0;
    let alcUnits = 0;
    let alcPureGrams = 0;

    for (const c of consumptions) {
      if (isToday(c.timestamp)) {
        if (c.typeId === 'cigarette' || c.category === 'cigarette' || c.category === 'smoking' || smokingTypeIds.has(c.typeId)) {
          cigs += c.quantity;
        } else if (c.typeId === 'alcohol' || c.category === 'alcohol' || alcoholTypeIds.has(c.typeId)) {
          alcVol += c.volumeMl ? c.volumeMl * c.quantity : 0;
          alcUnits += c.standardUnits || 0;
          alcPureGrams += c.pureAlcoholGrams || 0;
        }
      }
    }

    return {
      todayActivityDuration: duration,
      todayCigarettesCount: roundTo2(cigs),
      todayAlcoholVolume: Math.round(alcVol),
      todayAlcoholUnits: roundTo2(alcUnits),
      todayAlcoholPureGrams: roundTo2(alcPureGrams),
    };
  }, [activities, consumptions, settings.consumptionTypes]);

  // CONFIG MANAGEMENT: Activity Types
  const addActivityType = async (config: Omit<ActivityTypeConfig, 'id'>): Promise<string> => {
    const streakCheck = validateStreakConfig(config.streakConfig);
    if (!streakCheck.valid) {
      throw new Error(streakCheck.error || 'Invalid streak configuration.');
    }
    const id = `act_type_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const newType: ActivityTypeConfig = { ...config, id };
    const updatedTypes = [...settings.activityTypes, newType];
    const newSettings = { ...settings, activityTypes: updatedTypes };
    await updateSettings(newSettings);
    showToast(`Created activity type "${newType.name}"`);
    return id;
  };

  const updateActivityType = async (id: string, updates: Partial<ActivityTypeConfig>) => {
    const updatedTypes = settings.activityTypes.map((t) => {
      if (t.id !== id) return t;
      const merged = { ...t, ...updates };
      const streakCheck = validateStreakConfig(merged.streakConfig);
      if (!streakCheck.valid) {
        throw new Error(streakCheck.error || 'Invalid streak configuration.');
      }
      return merged;
    });
    const newSettings = { ...settings, activityTypes: updatedTypes };
    await updateSettings(newSettings);
    showToast('Activity type updated');
  };

  const deleteActivityType = async (id: string) => {
    const target = settings.activityTypes.find((t) => t.id === id);
    if (!target) return;
    // Remove or archive
    const updatedTypes = settings.activityTypes.filter((t) => t.id !== id);
    const newSettings = { ...settings, activityTypes: updatedTypes };
    await updateSettings(newSettings);
    showToast(`Deleted activity type "${target.name}"`);
  };

  const toggleActivityTypeEnabled = async (id: string) => {
    const target = settings.activityTypes.find((t) => t.id === id);
    if (!target) return;
    await updateActivityType(id, { enabled: !target.enabled });
  };

  // CONFIG MANAGEMENT: Consumption Types
  const addConsumptionType = async (config: Omit<ConsumptionTypeConfig, 'id'>): Promise<string> => {
    const id = `cns_type_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const newType: ConsumptionTypeConfig = { ...config, id };
    const updatedTypes = [...settings.consumptionTypes, newType];
    const newSettings = { ...settings, consumptionTypes: updatedTypes };
    await updateSettings(newSettings);
    showToast(`Created consumption type "${newType.name}"`);
    return id;
  };

  const updateConsumptionType = async (id: string, updates: Partial<ConsumptionTypeConfig>) => {
    const updatedTypes = settings.consumptionTypes.map((t) => (t.id === id ? { ...t, ...updates } : t));
    const newSettings = { ...settings, consumptionTypes: updatedTypes };
    await updateSettings(newSettings);
    showToast('Consumption type updated');
  };

  const deleteConsumptionType = async (id: string) => {
    const target = settings.consumptionTypes.find((t) => t.id === id);
    if (!target) return;
    const updatedTypes = settings.consumptionTypes.filter((t) => t.id !== id);
    const newSettings = { ...settings, consumptionTypes: updatedTypes };
    await updateSettings(newSettings);
    showToast(`Deleted consumption type "${target.name}"`);
  };

  const toggleConsumptionTypeEnabled = async (id: string) => {
    const target = settings.consumptionTypes.find((t) => t.id === id);
    if (!target) return;
    await updateConsumptionType(id, { enabled: !target.enabled });
  };

  // ACTIVITY LOGGING & ACTIONS
  const addActivity = async (params: {
    typeId: string;
    durationMinutes?: number;
    repetitions?: number;
    intensity?: IntensityLevel;
    timestamp: string;
    notes?: string;
    clientRequestId?: string;
  }): Promise<{ success: boolean; isDuplicate?: boolean; receipt?: IdempotencyReceipt; error?: string }> => {
    const config = settings.activityTypes.find((a) => a.id === params.typeId);
    if (!config) {
      return { success: false, error: 'Selected activity type does not exist' };
    }

    const validation = validateActivityInput(config, params);
    if (!validation.isValid) {
      return { success: false, error: validation.error };
    }

    try {
      const { activity, transaction } = createActivityWithTransaction({
        config,
        durationMinutes: params.durationMinutes,
        repetitions: params.repetitions,
        intensity: params.intensity,
        timestamp: params.timestamp,
        notes: params.notes,
        settings,
        existingTransactions: transactions,
        existingActivities: activities,
      });

      const effectiveRequestId = params.clientRequestId || `local_act_${activity.id}`;
      activity.clientRequestId = effectiveRequestId;
      transaction.clientRequestId = effectiveRequestId;

      const atomicResult = await executeAtomicEntry({
        clientRequestId: effectiveRequestId,
        record: activity,
        transaction,
        storeName: STORES.ACTIVITIES,
        currentBalance: totalPointsBalance,
      });

      if (atomicResult.isDuplicate) {
        return { success: true, isDuplicate: true, receipt: atomicResult.receipt };
      }

      setActivities((prev) => sortByTimestampDesc([activity, ...prev]));
      setTransactions((prev) => sortByTimestampDesc([transaction, ...prev]));

      showToast(`+${activity.pointsEarned} Karma awarded for ${activity.typeName}!`, {
        undoAction: () => {
          deleteActivity(activity.id, true);
        },
      });

      return { success: true, isDuplicate: false, receipt: atomicResult.receipt };
    } catch (err: any) {
      return { success: false, error: err.message || 'Failed to save activity' };
    }
  };

  const updateActivity = async (
    id: string,
    params: {
      typeId: string;
      durationMinutes?: number;
      repetitions?: number;
      intensity?: IntensityLevel;
      timestamp: string;
      notes?: string;
      recalculatePoints?: boolean;
    }
  ) => {
    const actIndex = activities.findIndex((a) => a.id === id);
    if (actIndex === -1) return { success: false, error: 'Activity not found' };

    const oldAct = activities[actIndex];
    const config = settings.activityTypes.find((a) => a.id === params.typeId);
    if (!config) return { success: false, error: 'Activity type not found' };

    const validation = validateActivityInput(config, params);
    if (!validation.isValid) return { success: false, error: validation.error };

    const now = new Date().toISOString();
    let pointsEarned = oldAct.pointsEarned;
    let breakdown = '';
    let streakFields: Pick<
      ActivityRecord,
      'streakDays' | 'streakMultiplierApplied' | 'streakTierLabel' | 'basePointsBeforeStreak'
    > = {
      streakDays: oldAct.streakDays,
      streakMultiplierApplied: oldAct.streakMultiplierApplied,
      streakTierLabel: oldAct.streakTierLabel,
      basePointsBeforeStreak: oldAct.basePointsBeforeStreak,
    };
    let txStreakMetadata = transactions.find((t) => t.id === oldAct.transactionId)?.streakMetadata;

    // Only recalculate points if explicitly requested
    if (params.recalculatePoints) {
      const reversedIds = new Set(
        transactions.filter((t) => t.activityId && t.status === 'reversed').map((t) => t.activityId!)
      );
      const streakContext = config.streakConfig?.enabled
        ? {
            streakDays: computeActivityStreakForTimestamp({
              activityTypeId: config.id,
              timestamp: params.timestamp,
              existingActivities: activities,
              excludeActivityId: oldAct.id,
              reversedActivityIds: reversedIds,
            }).streakDays,
          }
        : undefined;
      const calc = calculateActivityPoints(
        config,
        {
          durationMinutes: params.durationMinutes,
          repetitions: params.repetitions,
          intensity: params.intensity,
        },
        settings,
        streakContext
      );
      pointsEarned = calc.totalPoints;
      breakdown = calc.breakdown;
      if (calc.streakDays !== undefined) {
        streakFields = {
          streakDays: calc.streakDays,
          streakMultiplierApplied: calc.streakMultiplier,
          streakTierLabel: calc.streakTierLabel,
          basePointsBeforeStreak: calc.basePointsBeforeStreak,
        };
        txStreakMetadata = {
          activityTypeId: config.id,
          streakDays: calc.streakDays,
          multiplier: calc.streakMultiplier,
          basePoints: calc.basePointsBeforeStreak,
          thresholdMinDays: calc.thresholdMinDays,
        };
      } else {
        streakFields = {};
        txStreakMetadata = undefined;
      }
    }

    const updatedAct: ActivityRecord = {
      ...oldAct,
      typeId: config.id,
      typeName: config.name,
      calculationMethod: config.calculationMethod,
      durationMinutes: params.durationMinutes,
      repetitions: params.repetitions,
      intensity: params.intensity,
      timestamp: params.timestamp,
      notes: params.notes,
      pointsEarned,
      ...streakFields,
      updatedAt: now,
    };

    // Update matching transaction
    const txIndex = transactions.findIndex((t) => t.id === oldAct.transactionId);
    let updatedTx: LedgerTransaction | null = null;
    if (txIndex !== -1) {
      updatedTx = {
        ...transactions[txIndex],
        timestamp: params.timestamp,
        points: pointsEarned,
        description: `${config.name} (${params.durationMinutes ? `${params.durationMinutes}m` : `${params.repetitions} reps`})`,
        notes: breakdown || transactions[txIndex].notes,
        streakMetadata: txStreakMetadata,
        updatedAt: now,
      };
    }

    await putIntoStore(STORES.ACTIVITIES, updatedAct);
    if (updatedTx) {
      await putIntoStore(STORES.TRANSACTIONS, updatedTx);
    }

    setActivities((prev) => {
      const copy = [...prev];
      copy[actIndex] = updatedAct;
      return sortByTimestampDesc(copy);
    });

    if (updatedTx) {
      setTransactions((prev) => {
        const copy = [...prev];
        copy[txIndex] = updatedTx!;
        return sortByTimestampDesc(copy);
      });
    }

    if (oldAct.clientRequestId && updatedTx) {
      const nextTxs = transactions.map((t, i) => (i === txIndex ? updatedTx! : t));
      void watchBridgeService.reconcilePhoneLedgerChanges({
        latestBalance: calculateLedgerBalance(nextTxs),
        committedReceipts: [
          {
            clientRequestId: oldAct.clientRequestId,
            recordId: updatedAct.id,
            transactionId: updatedTx.id,
            pointsAwarded: updatedTx.points,
            resultingBalance: calculateLedgerBalance(nextTxs),
            breakdown: updatedTx.notes,
            updatedAt: now,
          },
        ],
      });
    }

    showToast('Activity record updated');
    return { success: true };
  };

  const deleteActivity = async (id: string, reverseTransactionToo: boolean = true) => {
    const act = activities.find((a) => a.id === id);
    if (!act) return;

    const previousActs = [...activities];
    const previousTxs = [...transactions];
    const nextTxs =
      reverseTransactionToo && act.transactionId
        ? previousTxs.filter((t) => t.id !== act.transactionId)
        : previousTxs;

    await deleteFromStore(STORES.ACTIVITIES, id);
    setActivities((prev) => sortByTimestampDesc(prev.filter((a) => a.id !== id)));

    if (reverseTransactionToo && act.transactionId) {
      await deleteFromStore(STORES.TRANSACTIONS, act.transactionId);
      setTransactions(sortByTimestampDesc(nextTxs));
    }

    if (act.clientRequestId) {
      void watchBridgeService.reconcilePhoneLedgerChanges({
        latestBalance: calculateLedgerBalance(nextTxs),
        deletedClientRequestIds: [act.clientRequestId],
      });
    }

    showToast(`Deleted ${act.typeName}`, {
      undoAction: async () => {
        await Promise.all([
          bulkPutIntoStore(STORES.ACTIVITIES, previousActs),
          bulkPutIntoStore(STORES.TRANSACTIONS, previousTxs),
        ]);
        setActivities(sortByTimestampDesc(previousActs));
        setTransactions(sortByTimestampDesc(previousTxs));
      },
    });
  };

  // CONSUMPTION LOGGING & ACTIONS
  const addConsumption = async (params: {
    typeId: string;
    quantity: number;
    timestamp: string;
    drinkType?: AlcoholDrinkType;
    volumeMl?: number;
    abv?: number;
    brandOrType?: string;
    notes?: string;
    clientRequestId?: string;
  }): Promise<{ success: boolean; isDuplicate?: boolean; receipt?: IdempotencyReceipt; error?: string; warning?: string }> => {
    const config = settings.consumptionTypes.find((c) => c.id === params.typeId);
    if (!config) {
      return { success: false, error: 'Selected consumption type does not exist' };
    }

    const validation = validateConsumptionInput(config, params.quantity, params.timestamp);
    if (!validation.isValid) {
      return { success: false, error: validation.error };
    }

    if (config.hasAlcoholDetails && params.volumeMl && params.abv) {
      const alcVal = validateAlcoholDetails(params.volumeMl, params.abv);
      if (!alcVal.isValid) return { success: false, error: alcVal.error };
    }

    try {
      let pureAlcoholGrams: number | undefined;
      let standardUnits: number | undefined;

      if (config.category === 'alcohol' && config.standardDrinksPerUnit !== undefined && config.standardDrinksPerUnit > 0) {
        standardUnits = calculateStandardDrinks(params.quantity, config.standardDrinksPerUnit);
      }

      if (config.hasAlcoholDetails && params.volumeMl && params.abv) {
        const alcMetrics = calculateAlcoholMetrics(params.quantity, params.volumeMl, params.abv);
        pureAlcoholGrams = alcMetrics.pureAlcoholGrams;
        if (standardUnits === undefined) {
          standardUnits = alcMetrics.standardUnits;
        }
      }

      const { consumption, transaction } = createConsumptionWithTransaction({
        config,
        quantity: params.quantity,
        timestamp: params.timestamp,
        drinkType: params.drinkType,
        volumeMl: params.volumeMl,
        abv: params.abv,
        pureAlcoholGrams,
        standardUnits,
        brandOrType: params.brandOrType,
        notes: params.notes,
        existingTransactions: transactions,
      });

      const effectiveRequestId = params.clientRequestId || `local_cns_${consumption.id}`;
      consumption.clientRequestId = effectiveRequestId;
      transaction.clientRequestId = effectiveRequestId;

      const atomicResult = await executeAtomicEntry({
        clientRequestId: effectiveRequestId,
        record: consumption,
        transaction,
        storeName: STORES.CONSUMPTIONS,
        currentBalance: totalPointsBalance,
      });

      if (atomicResult.isDuplicate) {
        return { success: true, isDuplicate: true, receipt: atomicResult.receipt };
      }

      setConsumptions((prev) => sortByTimestampDesc([consumption, ...prev]));
      setTransactions((prev) => sortByTimestampDesc([transaction, ...prev]));

      // Check balance condition (honesty warning if zero or negative)
      const newBalance = atomicResult.receipt.resultingBalance;
      let warning: string | undefined;
      if (newBalance <= 0) {
        warning = `Note: Karma balance is now ${newBalance} Karma. Record saved honestly.`;
      }

      const unitLabel = `${consumption.unitName}${consumption.quantity !== 1 ? 's' : ''}`;
      showToast(
        warning
          ? `Logged ${consumption.quantity} ${unitLabel} (-${consumption.pointsCharged} Karma). ${warning}`
          : `Logged ${consumption.quantity} ${unitLabel} (-${consumption.pointsCharged} Karma)`,
        {
          type: warning ? 'warning' : 'success',
          undoAction: () => {
            deleteConsumption(consumption.id);
          },
        }
      );

      return { success: true, isDuplicate: false, receipt: atomicResult.receipt, warning };
    } catch (err: any) {
      return { success: false, error: err.message || 'Failed to log consumption' };
    }
  };

  const updateConsumption = async (
    id: string,
    updated: Partial<ConsumptionRecord>,
    recalculatePoints?: boolean
  ) => {
    const idx = consumptions.findIndex((c) => c.id === id);
    if (idx === -1) return { success: false, error: 'Record not found' };

    const existing = consumptions[idx];
    const config = settings.consumptionTypes.find((c) => c.id === (updated.typeId || existing.typeId));
    if (!config) return { success: false, error: 'Consumption type not found' };

    const newQuantity = updated.quantity ?? existing.quantity;
    const newTimestamp = updated.timestamp ?? existing.timestamp;

    const v = validateConsumptionInput(config, newQuantity, newTimestamp);
    if (!v.isValid) return { success: false, error: v.error };

    let newCost = existing.pointsCharged;
    let newBreakdown = '';
    if (recalculatePoints) {
      const calc = calculateConsumptionPoints(config, newQuantity);
      newCost = calc.totalCost;
      newBreakdown = calc.breakdown;
    }

    const now = new Date().toISOString();
    let standardUnits = existing.standardUnits;
    if (config.category === 'alcohol' && config.standardDrinksPerUnit !== undefined && config.standardDrinksPerUnit > 0) {
      standardUnits = calculateStandardDrinks(newQuantity, config.standardDrinksPerUnit);
    }

    const merged: ConsumptionRecord = {
      ...existing,
      ...updated,
      typeId: config.id,
      typeName: config.name,
      category: config.category,
      unitName: config.unitName,
      quantity: newQuantity,
      standardUnits,
      pointsCharged: newCost,
      updatedAt: now,
    };

    // Update matching transaction in ledger
    const txIndex = transactions.findIndex((t) => t.id === existing.transactionId);
    let updatedTx: LedgerTransaction | null = null;
    if (txIndex !== -1) {
      updatedTx = {
        ...transactions[txIndex],
        timestamp: newTimestamp,
        points: -newCost,
        description: `${config.name} (${newQuantity} ${config.unitName}${newQuantity !== 1 ? 's' : ''})`,
        notes: newBreakdown || transactions[txIndex].notes,
        updatedAt: now,
      };
    }

    await putIntoStore(STORES.CONSUMPTIONS, merged);
    if (updatedTx) {
      await putIntoStore(STORES.TRANSACTIONS, updatedTx);
    }

    setConsumptions((prev) => {
      const c = [...prev];
      c[idx] = merged;
      return sortByTimestampDesc(c);
    });

    if (updatedTx) {
      setTransactions((prev) => {
        const copy = [...prev];
        copy[txIndex] = updatedTx!;
        return sortByTimestampDesc(copy);
      });
    }

    if (existing.clientRequestId && updatedTx) {
      const nextTxs = transactions.map((t, i) => (i === txIndex ? updatedTx! : t));
      void watchBridgeService.reconcilePhoneLedgerChanges({
        latestBalance: calculateLedgerBalance(nextTxs),
        committedReceipts: [
          {
            clientRequestId: existing.clientRequestId,
            recordId: merged.id,
            transactionId: updatedTx.id,
            pointsAwarded: updatedTx.points,
            resultingBalance: calculateLedgerBalance(nextTxs),
            breakdown: updatedTx.notes,
            updatedAt: now,
          },
        ],
      });
    }

    showToast('Consumption record updated');
    return { success: true };
  };

  const deleteConsumption = async (id: string) => {
    const target = consumptions.find((c) => c.id === id);
    if (!target) return;

    const previousCons = [...consumptions];
    const previousTxs = [...transactions];
    const nextTxs = target.transactionId
      ? previousTxs.filter((t) => t.id !== target.transactionId)
      : previousTxs;

    await deleteFromStore(STORES.CONSUMPTIONS, id);
    setConsumptions((prev) => sortByTimestampDesc(prev.filter((c) => c.id !== id)));

    if (target.transactionId) {
      await deleteFromStore(STORES.TRANSACTIONS, target.transactionId);
      setTransactions(sortByTimestampDesc(nextTxs));
    }

    if (target.clientRequestId) {
      void watchBridgeService.reconcilePhoneLedgerChanges({
        latestBalance: calculateLedgerBalance(nextTxs),
        deletedClientRequestIds: [target.clientRequestId],
      });
    }

    showToast(`Removed ${target.typeName} log`, {
      undoAction: async () => {
        await Promise.all([
          bulkPutIntoStore(STORES.CONSUMPTIONS, previousCons),
          bulkPutIntoStore(STORES.TRANSACTIONS, previousTxs),
        ]);
        setConsumptions(sortByTimestampDesc(previousCons));
        setTransactions(sortByTimestampDesc(previousTxs));
      },
    });
  };

  // TRANSACTION LEDGER ACTIONS
  const editTransaction = async (
    id: string,
    updates: { points?: number; description?: string; notes?: string }
  ) => {
    const idx = transactions.findIndex((t) => t.id === id);
    if (idx === -1) return { success: false, error: 'Transaction not found' };

    const existing = transactions[idx];
    const now = new Date().toISOString();
    const updatedTx: LedgerTransaction = {
      ...existing,
      points: updates.points !== undefined ? updates.points : existing.points,
      description: updates.description !== undefined ? updates.description : existing.description,
      notes: updates.notes !== undefined ? updates.notes : existing.notes,
      updatedAt: now,
    };

    await putIntoStore(STORES.TRANSACTIONS, updatedTx);
    setTransactions((prev) => {
      const copy = [...prev];
      copy[idx] = updatedTx;
      return sortByTimestampDesc(copy);
    });

    showToast('Transaction edited successfully');
    return { success: true };
  };

  const reverseTransactionAction = async (id: string, reason?: string) => {
    try {
      const { updatedTransactions, reversedTx } = reverseTransaction(
        id,
        transactions,
        reason || 'Manual user reversal'
      );

      await putIntoStore(STORES.TRANSACTIONS, reversedTx);
      setTransactions(sortByTimestampDesc(updatedTransactions));

      showToast(`Reversed: ${reversedTx.description}`, {
        undoAction: async () => {
          const restoredTx: LedgerTransaction = {
            ...reversedTx,
            status: 'active',
            reversedAt: undefined,
            reversalReason: undefined,
          };
          await putIntoStore(STORES.TRANSACTIONS, restoredTx);
          setTransactions((prev) =>
            sortByTimestampDesc(prev.map((t) => (t.id === id ? restoredTx : t)))
          );
        },
      });

      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message || 'Failed to reverse transaction' };
    }
  };

  const deleteTransaction = async (id: string) => {
    const target = transactions.find((t) => t.id === id);
    if (!target) return;

    const previousTxs = [...transactions];
    const nextTxs = previousTxs.filter((t) => t.id !== id);
    await deleteFromStore(STORES.TRANSACTIONS, id);
    setTransactions(sortByTimestampDesc(nextTxs));

    if (target.clientRequestId) {
      void watchBridgeService.reconcilePhoneLedgerChanges({
        latestBalance: calculateLedgerBalance(nextTxs),
        deletedClientRequestIds: [target.clientRequestId],
      });
    }

    showToast(`Deleted transaction #${target.id.slice(0, 8)}`, {
      undoAction: async () => {
        await bulkPutIntoStore(STORES.TRANSACTIONS, previousTxs);
        setTransactions(sortByTimestampDesc(previousTxs));
      },
    });
  };

  const addManualAdjustment = async (params: {
    points: number;
    description: string;
    notes?: string;
    timestamp?: string;
  }) => {
    const now = new Date().toISOString();
    const ts = params.timestamp || now;
    const newTx: LedgerTransaction = {
      id: `tx_man_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: ts,
      type: 'adjustment',
      points: roundTo2(params.points),
      description: params.description.trim(),
      status: 'active',
      notes: params.notes?.trim() ? params.notes.trim() : 'Manual ledger adjustment',
      createdAt: now,
      updatedAt: now,
    };

    await putIntoStore(STORES.TRANSACTIONS, newTx);
    setTransactions((prev) => sortByTimestampDesc([newTx, ...prev]));
    showToast(`Inscribed manual adjustment (${newTx.points >= 0 ? `+${newTx.points}` : newTx.points} Karma)`);
  };

  // Recalculates an old transaction only upon explicit request
  const recalculateTransaction = async (txId: string) => {
    const tx = transactions.find((t) => t.id === txId);
    if (!tx) return { success: false, error: 'Transaction not found' };

    if (tx.activityId) {
      const act = activities.find((a) => a.id === tx.activityId);
      if (!act) return { success: false, error: 'Linked activity not found' };
      const config = settings.activityTypes.find((a) => a.id === act.typeId);
      if (!config) return { success: false, error: 'Activity type not found' };

      const reversedIds = new Set(
        transactions.filter((t) => t.activityId && t.status === 'reversed').map((t) => t.activityId!)
      );
      const streakContext = config.streakConfig?.enabled
        ? {
            streakDays: computeActivityStreakForTimestamp({
              activityTypeId: config.id,
              timestamp: act.timestamp,
              existingActivities: activities,
              excludeActivityId: act.id,
              reversedActivityIds: reversedIds,
            }).streakDays,
          }
        : undefined;

      const calc = calculateActivityPoints(
        config,
        {
          durationMinutes: act.durationMinutes,
          repetitions: act.repetitions,
          intensity: act.intensity,
        },
        settings,
        streakContext
      );

      await editTransaction(txId, {
        points: calc.totalPoints,
        notes: `Recalculated: ${calc.breakdown}`,
      });
      return { success: true };
    }

    if (tx.consumptionId) {
      const con = consumptions.find((c) => c.id === tx.consumptionId);
      if (!con) return { success: false, error: 'Linked consumption not found' };
      const config = settings.consumptionTypes.find((c) => c.id === con.typeId);
      if (!config) return { success: false, error: 'Consumption type not found' };

      const calc = calculateConsumptionPoints(config, con.quantity);
      await editTransaction(txId, {
        points: -calc.totalCost,
        notes: `Recalculated: ${calc.breakdown}`,
      });
      return { success: true };
    }

    return { success: false, error: 'Transaction is not linked to an activity or consumption' };
  };

  // SETTINGS & PERSISTENCE
  const updateSettings = async (newSettings: PointsEngineSettings) => {
    for (const actType of newSettings.activityTypes || []) {
      const streakCheck = validateStreakConfig(actType.streakConfig);
      if (!streakCheck.valid) {
        throw new Error(
          `Invalid streak configuration for "${actType.name || actType.id}": ${streakCheck.error}`
        );
      }
    }
    setSettings(newSettings);
    await saveSetting('engine_settings', newSettings);
  };

  const updatePreferences = async (newPrefs: Partial<UserPreferences>) => {
    const updated = { ...preferences, ...newPrefs };
    setPreferences(updated);
    await saveSetting('user_preferences', updated);
  };

  const loadSampleDataset = async () => {
    const sample = generateSampleData();
    await Promise.all([
      bulkPutIntoStore(STORES.ACTIVITIES, sample.activities),
      bulkPutIntoStore(STORES.CONSUMPTIONS, sample.consumptions),
      bulkPutIntoStore(STORES.TRANSACTIONS, sample.transactions),
    ]);
    setActivities(sortByTimestampDesc(sample.activities));
    setConsumptions(sortByTimestampDesc(sample.consumptions));
    setTransactions(sortByTimestampDesc(sample.transactions));
    showToast('Sample dataset loaded');
  };

  const clearAllData = async () => {
    await clearAllStores();
    setActivities([]);
    setConsumptions([]);
    setTransactions([]);
    showToast('All activity, consumption and ledger records cleared', { type: 'info' });
  };

  // BACKUP & RESTORE
  const exportBackupJSON = (): string => {
    const payload = buildCompleteBackupPayload({
      activities,
      consumptions,
      transactions,
      idempotencyReceipts: [],
      settings,
      preferences,
    });
    return JSON.stringify(payload, null, 2);
  };

  const exportFullBackupJSON = async (): Promise<string> => {
    const [
      idempotencyReceipts,
      storeActivities,
      storeConsumptions,
      storeTransactions,
      settingsStoreRecords,
    ] = await Promise.all([
      getAllFromStore<IdempotencyReceipt>(STORES.IDEMPOTENCY_RECEIPTS),
      getAllFromStore<ActivityRecord>(STORES.ACTIVITIES),
      getAllFromStore<ConsumptionRecord>(STORES.CONSUMPTIONS),
      getAllFromStore<LedgerTransaction>(STORES.TRANSACTIONS),
      getAllSettingsEntries(),
    ]);

    const payload = buildCompleteBackupPayload({
      activities: storeActivities.length > 0 || activities.length === 0 ? storeActivities : activities,
      consumptions: storeConsumptions.length > 0 || consumptions.length === 0 ? storeConsumptions : consumptions,
      transactions: storeTransactions.length > 0 || transactions.length === 0 ? storeTransactions : transactions,
      idempotencyReceipts,
      settings,
      preferences,
      settingsStoreRecords,
    });

    const validation = validateBackupPayloadBeforeExport(payload);
    if (!validation.valid) {
      throw new Error(validation.error || 'Failed to construct complete backup payload.');
    }

    return JSON.stringify(payload, null, 2);
  };

  const importBackupJSON = async (
    rawJson: string,
    mode: 'merge' | 'replace'
  ): Promise<{ success: boolean; message: string }> => {
    try {
      const [
        currentActs,
        currentCons,
        currentTxs,
        currentReceipts,
        currentSettingsRecords,
      ] = await Promise.all([
        getAllFromStore<ActivityRecord>(STORES.ACTIVITIES),
        getAllFromStore<ConsumptionRecord>(STORES.CONSUMPTIONS),
        getAllFromStore<LedgerTransaction>(STORES.TRANSACTIONS),
        getAllFromStore<IdempotencyReceipt>(STORES.IDEMPOTENCY_RECEIPTS),
        getAllSettingsEntries(),
      ]);

      const prepared = prepareRestorePlan({
        rawJson,
        mode,
        currentActivities: currentActs.length > 0 || activities.length === 0 ? currentActs : activities,
        currentConsumptions: currentCons.length > 0 || consumptions.length === 0 ? currentCons : consumptions,
        currentTransactions: currentTxs.length > 0 || transactions.length === 0 ? currentTxs : transactions,
        currentReceipts,
        currentSettings: settings,
        currentPreferences: preferences,
        currentSettingsRecords,
      });

      if (prepared.success === false) {
        return { success: false, message: prepared.error };
      }

      const { plan } = prepared;

      // Single multi-store atomic write with snapshot rollback protection
      await executeAtomicBackupRestore({
        activities: plan.activities,
        consumptions: plan.consumptions,
        transactions: plan.transactions,
        idempotencyReceipts: plan.idempotencyReceipts,
        settingsRecords: plan.settingsRecords,
      });

      // Restore UI localStorage hints cleanly
      try {
        if (
          plan.preferences.hasCompletedOnboarding ||
          plan.uiState?.welcomeCompleted ||
          plan.activities.length > 0 ||
          plan.consumptions.length > 0 ||
          plan.transactions.length > 0
        ) {
          localStorage.setItem('sankalpa_welcome_completed', 'true');
        }
        if (plan.uiState?.altarSection) {
          localStorage.setItem('sankalpa_altar_section', plan.uiState.altarSection);
        }
      } catch {
        // ignore localStorage restrictions
      }

      setActivities(plan.activities);
      setConsumptions(plan.consumptions);
      setTransactions(plan.transactions);
      setSettings(plan.settings);
      setPreferences(plan.preferences);

      return {
        success: true,
        message: plan.summaryMessage,
      };
    } catch (e: any) {
      return { success: false, message: `Import error: ${e.message || 'Corrupt JSON data'}` };
    }
  };

  const value = {
    activities,
    consumptions,
    transactions,
    settings,
    preferences,
    isLoading,
    toast,
    totalPointsBalance,
    pointsEarnedToday,
    pointsSpentToday,
    todayActivityDuration,
    todayCigarettesCount,
    todayAlcoholVolume,
    todayAlcoholUnits,
    todayAlcoholPureGrams,
    addActivityType,
    updateActivityType,
    deleteActivityType,
    toggleActivityTypeEnabled,
    addConsumptionType,
    updateConsumptionType,
    deleteConsumptionType,
    toggleConsumptionTypeEnabled,
    addActivity,
    updateActivity,
    deleteActivity,
    addConsumption,
    updateConsumption,
    deleteConsumption,
    editTransaction,
    reverseTransactionAction,
    deleteTransaction,
    recalculateTransaction,
    addManualAdjustment,
    updateSettings,
    updatePreferences,
    loadSampleDataset,
    clearAllData,
    exportBackupJSON,
    exportFullBackupJSON,
    importBackupJSON,
    showToast,
    hideToast,
  };

  return <LedgerContext.Provider value={value}>{children}</LedgerContext.Provider>;
};

export function useLedger() {
  const context = useContext(LedgerContext);
  if (!context) {
    throw new Error('useLedger must be used within a LedgerProvider');
  }
  return context;
}
