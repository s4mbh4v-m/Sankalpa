/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  ActivityRecord,
  ActivityStreakConfig,
  ActivityTypeConfig,
  AppBackupData,
  ConsumptionRecord,
  ConsumptionTypeConfig,
  IdempotencyReceipt,
  LedgerTransaction,
  PointsEngineSettings,
  UserPreferences,
} from '../types';
import {
  DEFAULT_SETTINGS,
  normalizeStreakConfig,
  sortByTimestampDesc,
  validateStreakConfig,
} from '../engine/pointsEngine';
import { SettingsStoreRecord, STORES } from '../db/indexedDB';

export const CURRENT_BACKUP_SCHEMA_VERSION = 3 as const;

export interface CompleteBackupInput {
  activities: ActivityRecord[];
  consumptions: ConsumptionRecord[];
  transactions: LedgerTransaction[];
  idempotencyReceipts: IdempotencyReceipt[];
  settings: PointsEngineSettings;
  preferences: UserPreferences;
  settingsStoreRecords?: SettingsStoreRecord[];
  uiState?: {
    welcomeCompleted?: boolean;
    altarSection?: string;
  };
  exportedAt?: string;
}

export interface BackupCompletenessSummary {
  isComplete: boolean;
  label: 'Complete Backup Ready' | 'Legacy / Partial Backup';
  missingSections: string[];
  hasEngineSettings: boolean;
  hasPreferences: boolean;
  hasReceipts: boolean;
  streakConfigsCount: number;
  alcoholConfiguredCount: number;
}

export interface BackupImportPreview {
  valid: boolean;
  error?: string;
  schemaVersion: number;
  completeness: 'complete' | 'legacy';
  completenessLabel: string;
  exportedAt: string;
  activitiesCount: number;
  consumptionsCount: number;
  transactionsCount: number;
  receiptsCount: number;
  activityTypesCount: number;
  consumptionTypesCount: number;
  streakEnabledCount: number;
  alcoholConfiguredCount: number;
  hasExplicitActivityTypes: boolean;
  hasExplicitConsumptionTypes: boolean;
  hasEngineSettings: boolean;
  hasPreferences: boolean;
  mergeNewActivitiesCount: number;
  mergeNewConsumptionsCount: number;
  mergeNewTransactionsCount: number;
  existingTotalRecordsCount: number;
  warnings: string[];
}

export interface PreparedRestorePlan {
  activities: ActivityRecord[];
  consumptions: ConsumptionRecord[];
  transactions: LedgerTransaction[];
  idempotencyReceipts: IdempotencyReceipt[];
  settings: PointsEngineSettings;
  preferences: UserPreferences;
  settingsRecords: SettingsStoreRecord[];
  uiState?: {
    welcomeCompleted?: boolean;
    altarSection?: string;
  };
  summaryMessage: string;
}

function readLocalUiState(): { welcomeCompleted?: boolean; altarSection?: string } {
  try {
    if (typeof localStorage === 'undefined') return {};
    const welcomeRaw = localStorage.getItem('sankalpa_welcome_completed');
    const altarRaw = localStorage.getItem('sankalpa_altar_section');
    return {
      welcomeCompleted: welcomeRaw ? welcomeRaw === 'true' : undefined,
      altarSection: altarRaw || undefined,
    };
  } catch {
    return {};
  }
}

function sanitizeActivityConfig(act: ActivityTypeConfig): ActivityTypeConfig {
  return {
    ...act,
    streakConfig: act.streakConfig ? normalizeStreakConfig(act.streakConfig) : undefined,
  };
}

function sanitizeEngineSettings(
  raw: Partial<PointsEngineSettings> | undefined,
  fallbackSettings: PointsEngineSettings,
  allowEmptyExplicitArrays: boolean
): PointsEngineSettings {
  if (!raw) return fallbackSettings;

  const activityTypes = Array.isArray(raw.activityTypes)
    ? allowEmptyExplicitArrays
      ? raw.activityTypes.map(sanitizeActivityConfig)
      : raw.activityTypes.map(sanitizeActivityConfig)
    : fallbackSettings.activityTypes.map(sanitizeActivityConfig);

  const consumptionTypes = Array.isArray(raw.consumptionTypes)
    ? allowEmptyExplicitArrays
      ? raw.consumptionTypes.map((c) => ({ ...c }))
      : raw.consumptionTypes.map((c) => ({ ...c }))
    : fallbackSettings.consumptionTypes.map((c) => ({ ...c }));

  return {
    intensityMultipliers: {
      ...fallbackSettings.intensityMultipliers,
      ...(raw.intensityMultipliers || {}),
    },
    bonusRules: {
      ...fallbackSettings.bonusRules,
      ...(raw.bonusRules || {}),
    },
    activityTypes,
    consumptionTypes,
  };
}

function mergeTypeListsById<T extends { id: string }>(existing: T[], incoming: T[]): T[] {
  const byId = new Map<string, T>();
  for (const item of existing) {
    byId.set(item.id, item);
  }
  // Incoming configured types from backup restore custom settings for matching IDs and add new custom IDs,
  // while preserving any extra local-only IDs not present in the backup.
  for (const item of incoming) {
    byId.set(item.id, item);
  }
  // Preserve order: incoming order first, then extra local-only entries
  const incomingIds = new Set(incoming.map((i) => i.id));
  const extras = existing.filter((e) => !incomingIds.has(e.id));
  return [...incoming, ...extras];
}

/**
 * Evaluates current live app state completeness before export.
 */
export function evaluateCurrentBackupReadiness(params: {
  settings: PointsEngineSettings;
  preferences: UserPreferences;
  idempotencyReceiptsCount?: number;
}): BackupCompletenessSummary {
  const missingSections: string[] = [];
  const hasEngineSettings = Boolean(
    params.settings &&
      Array.isArray(params.settings.activityTypes) &&
      Array.isArray(params.settings.consumptionTypes) &&
      params.settings.intensityMultipliers &&
      params.settings.bonusRules
  );
  if (!hasEngineSettings) missingSections.push('Configuration Settings');

  const hasPreferences = Boolean(params.preferences && params.preferences.volumeUnit);
  if (!hasPreferences) missingSections.push('User Preferences');

  const streakConfigsCount = (params.settings?.activityTypes || []).filter(
    (a) => a.streakConfig?.enabled
  ).length;
  const alcoholConfiguredCount = (params.settings?.consumptionTypes || []).filter(
    (c) =>
      c.category === 'alcohol' &&
      typeof c.standardDrinksPerUnit === 'number' &&
      c.standardDrinksPerUnit > 0
  ).length;

  const isComplete = missingSections.length === 0;
  return {
    isComplete,
    label: isComplete ? 'Complete Backup Ready' : 'Legacy / Partial Backup',
    missingSections,
    hasEngineSettings,
    hasPreferences,
    hasReceipts: true,
    streakConfigsCount,
    alcoholConfiguredCount,
  };
}

/**
 * Builds the complete Schema v3 backup payload containing all IndexedDB stores,
 * configuration entities, streak thresholds, alcohol configs, preferences, and UI state.
 */
export function buildCompleteBackupPayload(input: CompleteBackupInput): AppBackupData {
  const exportedAt = input.exportedAt || new Date().toISOString();

  const normalizedSettings: PointsEngineSettings = {
    intensityMultipliers: {
      ...DEFAULT_SETTINGS.intensityMultipliers,
      ...(input.settings?.intensityMultipliers || {}),
    },
    bonusRules: {
      ...DEFAULT_SETTINGS.bonusRules,
      ...(input.settings?.bonusRules || {}),
    },
    activityTypes: Array.isArray(input.settings?.activityTypes)
      ? input.settings.activityTypes.map(sanitizeActivityConfig)
      : [],
    consumptionTypes: Array.isArray(input.settings?.consumptionTypes)
      ? input.settings.consumptionTypes.map((c) => ({ ...c }))
      : [],
  };

  const normalizedPrefs: UserPreferences = {
    volumeUnit: input.preferences?.volumeUnit || 'ml',
    firstDayOfWeek: input.preferences?.firstDayOfWeek ?? 1,
    theme: 'dark',
    hasCompletedOnboarding: Boolean(input.preferences?.hasCompletedOnboarding),
    highContrast: Boolean(input.preferences?.highContrast),
    altarSection: input.preferences?.altarSection,
    defaultStatsPeriod: input.preferences?.defaultStatsPeriod,
  };

  const extraSettingsRecords = (input.settingsStoreRecords || []).filter(
    (r) => r && r.key !== 'engine_settings' && r.key !== 'user_preferences'
  );

  const fullSettingsRecords: SettingsStoreRecord[] = [
    { key: 'engine_settings', value: normalizedSettings },
    { key: 'user_preferences', value: normalizedPrefs },
    ...extraSettingsRecords,
  ];

  const streakConfigurations = normalizedSettings.activityTypes
    .filter((a): a is ActivityTypeConfig & { streakConfig: ActivityStreakConfig } => Boolean(a.streakConfig))
    .map((a) => ({
      activityTypeId: a.id,
      activityName: a.name,
      streakConfig: a.streakConfig,
    }));

  const sortedActivities = sortByTimestampDesc(input.activities);
  const sortedConsumptions = sortByTimestampDesc(input.consumptions);
  const sortedTransactions = sortByTimestampDesc(input.transactions);
  const receipts = [...input.idempotencyReceipts];
  const uiState = input.uiState || readLocalUiState();

  return {
    schemaVersion: CURRENT_BACKUP_SCHEMA_VERSION,
    exportedAt,
    appName: 'Nasha Ledger',
    appId: 'com.sankalpa.personal',
    metadata: {
      backupVersion: CURRENT_BACKUP_SCHEMA_VERSION,
      appId: 'com.sankalpa.personal',
      appDisplayName: 'SANKALPA',
      indexedDbName: 'nasha_ledger_db',
      indexedDbVersion: 2,
      exportedAt,
      storeNames: Object.values(STORES),
      completeness: 'complete',
    },
    // Top-level compatibility fields (also readable by legacy tooling)
    activities: sortedActivities,
    consumptions: sortedConsumptions,
    transactions: sortedTransactions,
    settings: normalizedSettings,
    preferences: normalizedPrefs,
    idempotencyReceipts: receipts,
    settingsStoreRecords: fullSettingsRecords,
    // Structured v3 canonical sections
    ledger: {
      activities: sortedActivities,
      consumptions: sortedConsumptions,
      transactions: sortedTransactions,
      idempotencyReceipts: receipts,
    },
    configurations: {
      engineSettings: normalizedSettings,
      activityTypes: normalizedSettings.activityTypes,
      consumptionTypes: normalizedSettings.consumptionTypes,
      intensityMultipliers: normalizedSettings.intensityMultipliers,
      bonusRules: normalizedSettings.bonusRules,
      streakConfigurations,
      additionalSettings: extraSettingsRecords,
    },
    uiState,
  };
}

/**
 * Validates that a serialized export payload contains all required sections before saving/downloading.
 */
export function validateBackupPayloadBeforeExport(payload: AppBackupData): { valid: boolean; error?: string } {
  if (!payload || payload.appName !== 'Nasha Ledger' || payload.schemaVersion !== 3) {
    return { valid: false, error: 'Backup header metadata is incomplete.' };
  }
  if (
    !Array.isArray(payload.activities) ||
    !Array.isArray(payload.consumptions) ||
    !Array.isArray(payload.transactions) ||
    !Array.isArray(payload.idempotencyReceipts)
  ) {
    return { valid: false, error: 'Required ledger collections are missing from backup payload.' };
  }
  if (
    !payload.settings ||
    !Array.isArray(payload.settings.activityTypes) ||
    !Array.isArray(payload.settings.consumptionTypes)
  ) {
    return { valid: false, error: 'Activity and consumption configurations are missing from backup payload.' };
  }
  if (!payload.preferences || !payload.metadata || !payload.configurations || !payload.ledger) {
    return { valid: false, error: 'Backup structural sections are incomplete.' };
  }
  return { valid: true };
}

function extractCanonicalBackupSections(parsed: any): {
  activities: ActivityRecord[];
  consumptions: ConsumptionRecord[];
  transactions: LedgerTransaction[];
  idempotencyReceipts: IdempotencyReceipt[];
  rawSettings?: Partial<PointsEngineSettings>;
  rawPreferences?: Partial<UserPreferences>;
  extraSettingsRecords: SettingsStoreRecord[];
  hasExplicitActivityTypes: boolean;
  hasExplicitConsumptionTypes: boolean;
} {
  const activities: ActivityRecord[] = Array.isArray(parsed.ledger?.activities)
    ? parsed.ledger.activities
    : Array.isArray(parsed.activities)
    ? parsed.activities
    : [];

  const consumptions: ConsumptionRecord[] = Array.isArray(parsed.ledger?.consumptions)
    ? parsed.ledger.consumptions
    : Array.isArray(parsed.consumptions)
    ? parsed.consumptions
    : [];

  const transactions: LedgerTransaction[] = Array.isArray(parsed.ledger?.transactions)
    ? parsed.ledger.transactions
    : Array.isArray(parsed.transactions)
    ? parsed.transactions
    : [];

  const idempotencyReceipts: IdempotencyReceipt[] = Array.isArray(parsed.ledger?.idempotencyReceipts)
    ? parsed.ledger.idempotencyReceipts
    : Array.isArray(parsed.idempotencyReceipts)
    ? parsed.idempotencyReceipts
    : [];

  // Prefer structured configurations section (v3), fall back to top-level settings or settingsStoreRecords
  const storeEngineEntry = Array.isArray(parsed.settingsStoreRecords)
    ? parsed.settingsStoreRecords.find((r: any) => r?.key === 'engine_settings')?.value
    : undefined;
  const storePrefsEntry = Array.isArray(parsed.settingsStoreRecords)
    ? parsed.settingsStoreRecords.find((r: any) => r?.key === 'user_preferences')?.value
    : undefined;

  let rawSettings: Partial<PointsEngineSettings> | undefined =
    parsed.configurations?.engineSettings || parsed.settings || storeEngineEntry;

  if (parsed.configurations && (parsed.configurations.activityTypes || parsed.configurations.consumptionTypes)) {
    rawSettings = {
      ...(rawSettings || {}),
      ...(parsed.configurations.intensityMultipliers
        ? { intensityMultipliers: parsed.configurations.intensityMultipliers }
        : {}),
      ...(parsed.configurations.bonusRules ? { bonusRules: parsed.configurations.bonusRules } : {}),
      ...(Array.isArray(parsed.configurations.activityTypes)
        ? { activityTypes: parsed.configurations.activityTypes }
        : {}),
      ...(Array.isArray(parsed.configurations.consumptionTypes)
        ? { consumptionTypes: parsed.configurations.consumptionTypes }
        : {}),
    };
  }

  // Merge streakConfigurations if stored independently in v3 configurations section
  if (rawSettings && Array.isArray(rawSettings.activityTypes) && Array.isArray(parsed.configurations?.streakConfigurations)) {
    const streakMap = new Map<string, ActivityStreakConfig>();
    for (const sc of parsed.configurations.streakConfigurations) {
      if (sc?.activityTypeId && sc?.streakConfig) {
        streakMap.set(sc.activityTypeId, sc.streakConfig);
      }
    }
    rawSettings = {
      ...rawSettings,
      activityTypes: rawSettings.activityTypes.map((a) =>
        a.streakConfig ? a : streakMap.has(a.id) ? { ...a, streakConfig: streakMap.get(a.id) } : a
      ),
    };
  }

  const hasExplicitActivityTypes = Boolean(rawSettings && Array.isArray(rawSettings.activityTypes));
  const hasExplicitConsumptionTypes = Boolean(rawSettings && Array.isArray(rawSettings.consumptionTypes));

  const rawPreferences: Partial<UserPreferences> | undefined = parsed.preferences || storePrefsEntry;

  const extraMap = new Map<string, SettingsStoreRecord>();
  if (Array.isArray(parsed.settingsStoreRecords)) {
    for (const r of parsed.settingsStoreRecords) {
      if (r && typeof r.key === 'string' && r.key !== 'engine_settings' && r.key !== 'user_preferences') {
        extraMap.set(r.key, { key: r.key, value: r.value });
      }
    }
  }
  if (Array.isArray(parsed.configurations?.additionalSettings)) {
    for (const r of parsed.configurations.additionalSettings) {
      if (r && typeof r.key === 'string' && r.key !== 'engine_settings' && r.key !== 'user_preferences') {
        extraMap.set(r.key, { key: r.key, value: r.value });
      }
    }
  }

  return {
    activities,
    consumptions,
    transactions,
    idempotencyReceipts,
    rawSettings,
    rawPreferences,
    extraSettingsRecords: Array.from(extraMap.values()),
    hasExplicitActivityTypes,
    hasExplicitConsumptionTypes,
  };
}

/**
 * Validates raw backup JSON before applying any mutations and computes an explicit import preview.
 */
export function analyzeBackupForImport(
  rawJson: string,
  currentState?: {
    activities: ActivityRecord[];
    consumptions: ConsumptionRecord[];
    transactions: LedgerTransaction[];
  }
): BackupImportPreview {
  const emptyError = (error: string): BackupImportPreview => ({
    valid: false,
    error,
    schemaVersion: 0,
    completeness: 'legacy',
    completenessLabel: 'Invalid Backup',
    exportedAt: '',
    activitiesCount: 0,
    consumptionsCount: 0,
    transactionsCount: 0,
    receiptsCount: 0,
    activityTypesCount: 0,
    consumptionTypesCount: 0,
    streakEnabledCount: 0,
    alcoholConfiguredCount: 0,
    hasExplicitActivityTypes: false,
    hasExplicitConsumptionTypes: false,
    hasEngineSettings: false,
    hasPreferences: false,
    mergeNewActivitiesCount: 0,
    mergeNewConsumptionsCount: 0,
    mergeNewTransactionsCount: 0,
    existingTotalRecordsCount:
      (currentState?.activities.length || 0) +
      (currentState?.consumptions.length || 0) +
      (currentState?.transactions.length || 0),
    warnings: [],
  });

  if (!rawJson || !rawJson.trim()) {
    return emptyError('Backup file is empty.');
  }

  let parsed: any;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return emptyError('Corrupt JSON file: Unable to parse.');
  }

  if (!parsed || typeof parsed !== 'object' || parsed.appName !== 'Nasha Ledger') {
    return emptyError('Unrecognized backup file format (missing Nasha Ledger signature).');
  }

  const schemaVersion = Number(parsed.schemaVersion || 1);
  if (![1, 2, 3].includes(schemaVersion)) {
    return emptyError(`Unsupported backup schema version (${parsed.schemaVersion}).`);
  }

  const hasActsArray = Array.isArray(parsed.ledger?.activities) || Array.isArray(parsed.activities);
  const hasConsArray = Array.isArray(parsed.ledger?.consumptions) || Array.isArray(parsed.consumptions);
  const hasTxsArray = Array.isArray(parsed.ledger?.transactions) || Array.isArray(parsed.transactions);
  if (!hasActsArray || !hasConsArray || !hasTxsArray) {
    return emptyError('Invalid backup file: Missing required activities, consumptions, or transactions collections.');
  }

  const extracted = extractCanonicalBackupSections(parsed);

  // Structural item validation on critical identifiers/timestamps
  for (const a of extracted.activities) {
    if (!a || typeof a.id !== 'string' || typeof a.timestamp !== 'string') {
      return emptyError('Corrupt activity entry found in backup (missing id or timestamp).');
    }
  }
  for (const c of extracted.consumptions) {
    if (!c || typeof c.id !== 'string' || typeof c.timestamp !== 'string') {
      return emptyError('Corrupt consumption entry found in backup (missing id or timestamp).');
    }
  }
  for (const t of extracted.transactions) {
    if (!t || typeof t.id !== 'string' || typeof t.timestamp !== 'string' || typeof t.points !== 'number') {
      return emptyError('Corrupt transaction entry found in backup (missing id, timestamp, or Karma value).');
    }
  }

  const hasEngineSettings = Boolean(
    extracted.rawSettings &&
      extracted.hasExplicitActivityTypes &&
      extracted.hasExplicitConsumptionTypes
  );
  const hasPreferences = Boolean(extracted.rawPreferences);
  const isComplete = schemaVersion >= 3 && hasEngineSettings && hasPreferences && parsed.metadata?.completeness === 'complete';

  const activityTypes = extracted.hasExplicitActivityTypes ? extracted.rawSettings!.activityTypes! : [];
  for (const act of activityTypes) {
    if (act && act.streakConfig) {
      const streakCheck = validateStreakConfig(act.streakConfig);
      if (!streakCheck.valid) {
        return emptyError(
          `Invalid streak configuration for "${act.name || act.id || 'activity'}" in backup: ${streakCheck.error}`
        );
      }
    }
  }
  const consumptionTypes = extracted.hasExplicitConsumptionTypes ? extracted.rawSettings!.consumptionTypes! : [];
  const streakEnabledCount = activityTypes.filter((a) => a.streakConfig?.enabled).length;
  const alcoholConfiguredCount = consumptionTypes.filter(
    (c) => c.category === 'alcohol' && typeof c.standardDrinksPerUnit === 'number' && c.standardDrinksPerUnit > 0
  ).length;

  const existingActIds = new Set((currentState?.activities || []).map((a) => a.id));
  const existingConIds = new Set((currentState?.consumptions || []).map((c) => c.id));
  const existingTxIds = new Set((currentState?.transactions || []).map((t) => t.id));

  const mergeNewActivitiesCount = extracted.activities.filter((a) => !existingActIds.has(a.id)).length;
  const mergeNewConsumptionsCount = extracted.consumptions.filter((c) => !existingConIds.has(c.id)).length;
  const mergeNewTransactionsCount = extracted.transactions.filter((t) => !existingTxIds.has(t.id)).length;

  const warnings: string[] = [];
  if (!hasEngineSettings) {
    warnings.push(
      'Legacy backup without configuration snapshot: existing Activity Types & Consumption Types on this device will be preserved rather than reset to defaults.'
    );
  }
  if (!hasPreferences) {
    warnings.push('Preferences missing from backup: existing device preferences will remain unchanged.');
  }
  if (extracted.hasExplicitActivityTypes && activityTypes.length === 0) {
    warnings.push('Backup intentionally contains 0 Activity Types and will preserve that empty configuration.');
  }
  if (extracted.hasExplicitConsumptionTypes && consumptionTypes.length === 0) {
    warnings.push('Backup intentionally contains 0 Consumption Types and will preserve that empty configuration.');
  }

  return {
    valid: true,
    schemaVersion,
    completeness: isComplete ? 'complete' : 'legacy',
    completenessLabel: isComplete
      ? 'Complete State Backup (Schema v3)'
      : `Legacy Backup (Schema v${schemaVersion})`,
    exportedAt: String(parsed.exportedAt || ''),
    activitiesCount: extracted.activities.length,
    consumptionsCount: extracted.consumptions.length,
    transactionsCount: extracted.transactions.length,
    receiptsCount: extracted.idempotencyReceipts.length,
    activityTypesCount: activityTypes.length,
    consumptionTypesCount: consumptionTypes.length,
    streakEnabledCount,
    alcoholConfiguredCount,
    hasExplicitActivityTypes: extracted.hasExplicitActivityTypes,
    hasExplicitConsumptionTypes: extracted.hasExplicitConsumptionTypes,
    hasEngineSettings,
    hasPreferences,
    mergeNewActivitiesCount,
    mergeNewConsumptionsCount,
    mergeNewTransactionsCount,
    existingTotalRecordsCount:
      (currentState?.activities.length || 0) +
      (currentState?.consumptions.length || 0) +
      (currentState?.transactions.length || 0),
    warnings,
  };
}

function dedupeByKey<T>(items: T[], getKey: (item: T) => string): T[] {
  const map = new Map<string, T>();
  for (const item of items) {
    map.set(getKey(item), item);
  }
  return Array.from(map.values());
}

/**
 * Prepares the full target state for atomic write in Replace or Merge mode,
 * ensuring:
 * - Zero data loss or fallback to default settings when custom configs exist
 * - Full configuration restoration (custom types, streak configs, alcohol configs, multipliers, bonus rules, preferences)
 * - Duplicate prevention across activities, consumptions, transactions, and receipts
 */
export function prepareRestorePlan(params: {
  rawJson: string;
  mode: 'merge' | 'replace';
  currentActivities: ActivityRecord[];
  currentConsumptions: ConsumptionRecord[];
  currentTransactions: LedgerTransaction[];
  currentReceipts: IdempotencyReceipt[];
  currentSettings: PointsEngineSettings;
  currentPreferences: UserPreferences;
  currentSettingsRecords: SettingsStoreRecord[];
}): { success: true; plan: PreparedRestorePlan } | { success: false; error: string } {
  const preview = analyzeBackupForImport(params.rawJson, {
    activities: params.currentActivities,
    consumptions: params.currentConsumptions,
    transactions: params.currentTransactions,
  });

  if (!preview.valid) {
    return { success: false, error: preview.error || 'Invalid backup file.' };
  }

  const parsed = JSON.parse(params.rawJson);
  const extracted = extractCanonicalBackupSections(parsed);

  const normalizedImportedActs = dedupeByKey(
    extracted.activities.map((a) => ({
      ...a,
      calculationMethod: a.calculationMethod || 'duration',
    })),
    (a) => a.id
  );

  const normalizedImportedCons = dedupeByKey(
    extracted.consumptions.map((c) => ({
      ...c,
      typeId: c.typeId || (c.category === 'cigarette' ? 'cigarette' : 'alcohol'),
      typeName: c.typeName || (c.category === 'cigarette' ? 'Cigarettes' : 'Alcoholic Drink'),
      unitName: c.unitName || (c.category === 'cigarette' ? 'cigarette' : 'drink'),
      pointsCharged: c.pointsCharged !== undefined ? c.pointsCharged : 0,
      transactionId: c.transactionId || `tx_imp_${c.id}`,
    })),
    (c) => c.id
  );

  const normalizedImportedTxs = dedupeByKey(extracted.transactions, (t) => t.id);
  const normalizedImportedReceipts = dedupeByKey(
    extracted.idempotencyReceipts,
    (r) => r.clientRequestId
  );

  if (params.mode === 'replace') {
    const restoredSettings = extracted.rawSettings
      ? sanitizeEngineSettings(extracted.rawSettings, params.currentSettings, true)
      : params.currentSettings;

    const restoredPreferences: UserPreferences = extracted.rawPreferences
      ? { ...params.currentPreferences, ...extracted.rawPreferences }
      : params.currentPreferences;

    const mergedExtraMap = new Map<string, SettingsStoreRecord>();
    for (const r of extracted.extraSettingsRecords) {
      mergedExtraMap.set(r.key, r);
    }

    const settingsRecords: SettingsStoreRecord[] = [
      { key: 'engine_settings', value: restoredSettings },
      { key: 'user_preferences', value: restoredPreferences },
      ...Array.from(mergedExtraMap.values()),
    ];

    const sortedActs = sortByTimestampDesc(normalizedImportedActs);
    const sortedCons = sortByTimestampDesc(normalizedImportedCons);
    const sortedTxs = sortByTimestampDesc(normalizedImportedTxs);

    return {
      success: true,
      plan: {
        activities: sortedActs,
        consumptions: sortedCons,
        transactions: sortedTxs,
        idempotencyReceipts: normalizedImportedReceipts,
        settings: restoredSettings,
        preferences: restoredPreferences,
        settingsRecords,
        uiState: parsed.uiState,
        summaryMessage: `Restored ${sortedActs.length} activities, ${sortedCons.length} consumptions, ${sortedTxs.length} transactions, and ${restoredSettings.activityTypes.length + restoredSettings.consumptionTypes.length} configured item types.`,
      },
    };
  }

  // Merge mode: preserve existing records + add missing records + restore/merge custom configs
  const existingActIds = new Set(params.currentActivities.map((a) => a.id));
  const newActs = normalizedImportedActs.filter((a) => !existingActIds.has(a.id));

  const existingConIds = new Set(params.currentConsumptions.map((c) => c.id));
  const newCons = normalizedImportedCons.filter((c) => !existingConIds.has(c.id));

  const existingTxIds = new Set(params.currentTransactions.map((t) => t.id));
  const newTxs = normalizedImportedTxs.filter((t) => !existingTxIds.has(t.id));

  const existingReceiptIds = new Set(params.currentReceipts.map((r) => r.clientRequestId));
  const newReceipts = normalizedImportedReceipts.filter(
    (r) => !existingReceiptIds.has(r.clientRequestId)
  );

  let mergedSettings = params.currentSettings;
  if (extracted.rawSettings) {
    const incomingSanitized = sanitizeEngineSettings(
      extracted.rawSettings,
      params.currentSettings,
      true
    );
    mergedSettings = {
      intensityMultipliers: incomingSanitized.intensityMultipliers,
      bonusRules: incomingSanitized.bonusRules,
      activityTypes: extracted.hasExplicitActivityTypes
        ? mergeTypeListsById(params.currentSettings.activityTypes, incomingSanitized.activityTypes)
        : params.currentSettings.activityTypes,
      consumptionTypes: extracted.hasExplicitConsumptionTypes
        ? mergeTypeListsById(params.currentSettings.consumptionTypes, incomingSanitized.consumptionTypes)
        : params.currentSettings.consumptionTypes,
    };
  }

  const mergedPreferences: UserPreferences = extracted.rawPreferences
    ? { ...params.currentPreferences, ...extracted.rawPreferences }
    : params.currentPreferences;

  const extraMap = new Map<string, SettingsStoreRecord>();
  for (const r of params.currentSettingsRecords) {
    if (r.key !== 'engine_settings' && r.key !== 'user_preferences') {
      extraMap.set(r.key, r);
    }
  }
  for (const r of extracted.extraSettingsRecords) {
    extraMap.set(r.key, r);
  }

  const settingsRecords: SettingsStoreRecord[] = [
    { key: 'engine_settings', value: mergedSettings },
    { key: 'user_preferences', value: mergedPreferences },
    ...Array.from(extraMap.values()),
  ];

  return {
    success: true,
    plan: {
      activities: sortByTimestampDesc([...params.currentActivities, ...newActs]),
      consumptions: sortByTimestampDesc([...params.currentConsumptions, ...newCons]),
      transactions: sortByTimestampDesc([...params.currentTransactions, ...newTxs]),
      idempotencyReceipts: [...params.currentReceipts, ...newReceipts],
      settings: mergedSettings,
      preferences: mergedPreferences,
      settingsRecords,
      uiState: parsed.uiState,
      summaryMessage: `Merged ${newActs.length} activities, ${newCons.length} consumptions, ${newTxs.length} transactions, and restored custom configurations.`,
    },
  };
}
