/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import { useLedger } from '../../context/LedgerContext';
import {
  ActivityTypeConfig,
  ConsumptionTypeConfig,
  IntensityLevel,
  RoundingRule,
  ActivityCalculationMethod,
  ConsumptionChargingMethod,
  StreakThreshold,
} from '../../types';
import {
  Sliders,
  Database,
  Download,
  Upload,
  RefreshCw,
  Trash2,
  CheckCircle,
  HelpCircle,
  Check,
  Play,
  Plus,
  Edit2,
  Flame,
  Dumbbell,
  Target,
  Shield,
  X,
  Power,
  ChevronRight,
  FolderOpen,
  Share2,
  AlertCircle,
  AlertTriangle,
  Wine,
} from 'lucide-react';
import {
  calculateActivityPoints,
  calculateConsumptionPoints,
  calculateLedgerBalance,
  createActivityWithTransaction,
  createConsumptionWithTransaction,
  getActivityStreakSummary,
  normalizeStreakConfig,
  validateStreakConfig,
  reverseTransaction,
  DEFAULT_SETTINGS,
} from '../../engine/pointsEngine';
import {
  backupService,
  BackupLocationInfo,
  BackupExportOutcome,
  formatByteSize,
} from '../../services/backupService';
import {
  analyzeBackupForImport,
  BackupImportPreview,
  evaluateCurrentBackupReadiness,
} from '../../services/backupIntegrity';
import { PunyaSymbol, PapaSymbol } from '../common/SacredSymbols';

export type SettingsSection = 'activities' | 'consumptions' | 'rules' | 'limits' | 'data';

interface StreakThresholdDraft {
  id: string;
  minDaysText: string;
  multiplierText: string;
}

interface SettingsScreenProps {
  onOpenInstallModal: () => void;
  activeSection?: SettingsSection;
  onSectionChange?: (section: SettingsSection) => void;
}

export const SettingsScreen: React.FC<SettingsScreenProps> = ({
  onOpenInstallModal,
  activeSection: propActiveSection,
  onSectionChange,
}) => {
  const {
    activities,
    consumptions,
    transactions,
    settings,
    preferences,
    updateSettings,
    addActivityType,
    updateActivityType,
    deleteActivityType,
    toggleActivityTypeEnabled,
    addConsumptionType,
    updateConsumptionType,
    deleteConsumptionType,
    toggleConsumptionTypeEnabled,
    exportBackupJSON,
    exportFullBackupJSON,
    importBackupJSON,
    loadSampleDataset,
    clearAllData,
    showToast,
  } = useLedger();

  // Navigation tab within Settings (persisted across refreshes)
  const [internalSection, setInternalSection] = useState<SettingsSection>(() => {
    try {
      return (localStorage.getItem('sankalpa_altar_section') as SettingsSection) || 'activities';
    } catch {
      return 'activities';
    }
  });

  const activeSection = propActiveSection ?? internalSection;

  const handleSelectSection = (sec: SettingsSection) => {
    setInternalSection(sec);
    try {
      localStorage.setItem('sankalpa_altar_section', sec);
    } catch {
      // ignore
    }
    onSectionChange?.(sec);
  };

  React.useEffect(() => {
    if (propActiveSection && propActiveSection !== internalSection) {
      setInternalSection(propActiveSection);
    }
  }, [propActiveSection]);

  // Activity Type Modal (Add / Edit)
  const [editingActivity, setEditingActivity] = useState<ActivityTypeConfig | null>(null);
  const [isActivityModalOpen, setIsActivityModalOpen] = useState(false);
  const [actName, setActName] = useState('');
  const [actCategory, setActCategory] = useState('cardio');
  const [actMethod, setActMethod] = useState<ActivityCalculationMethod>('duration');
  const [actDurationInterval, setActDurationInterval] = useState(15);
  const [actPointsPerDuration, setActPointsPerDuration] = useState(30);
  const [actDurationRounding, setActDurationRounding] = useState<RoundingRule>('proportional');
  const [actHasIntensity, setActHasIntensity] = useState(true);
  const [actRepetitionInterval, setActRepetitionInterval] = useState(20);
  const [actPointsPerRepetition, setActPointsPerRepetition] = useState(10);
  const [actRepetitionRounding, setActRepetitionRounding] = useState<RoundingRule>('proportional');
  const [actFixedPoints, setActFixedPoints] = useState(20);
  const [actEarnsPoints, setActEarnsPoints] = useState(true);
  const [actStreakEnabled, setActStreakEnabled] = useState(false);
  const [actStreakThresholds, setActStreakThresholds] = useState<StreakThresholdDraft[]>([]);
  const [actFormError, setActFormError] = useState<string | null>(null);

  // Consumption Type Modal (Add / Edit)
  const [editingConsumption, setEditingConsumption] = useState<ConsumptionTypeConfig | null>(null);
  const [isConsumptionModalOpen, setIsConsumptionModalOpen] = useState(false);
  const [cnsName, setCnsName] = useState('');
  const [cnsCategory, setCnsCategory] = useState('smoking');
  const [cnsUnitName, setCnsUnitName] = useState('unit');
  const [cnsMethod, setCnsMethod] = useState<ConsumptionChargingMethod>('per_unit');
  const [cnsPointsPerUnit, setCnsPointsPerUnit] = useState(10);
  const [cnsQuantityInterval, setCnsQuantityInterval] = useState(2);
  const [cnsPointsPerQuantity, setCnsPointsPerQuantity] = useState(10);
  const [cnsTimeIntervalMinutes, setCnsTimeIntervalMinutes] = useState(30);
  const [cnsPointsPerTimeInterval, setCnsPointsPerTimeInterval] = useState(5);
  const [cnsIntervalRounding, setCnsIntervalRounding] = useState<RoundingRule>('proportional');
  const [cnsFixedCost, setCnsFixedCost] = useState(20);
  const [cnsAllowDecimals, setCnsAllowDecimals] = useState(true);
  const [cnsMinQuantity, setCnsMinQuantity] = useState<number | undefined>(undefined);
  const [cnsMaxQuantity, setCnsMaxQuantity] = useState(100);
  const [cnsHasAlcohol, setCnsHasAlcohol] = useState(false);
  const [cnsStandardDrinksText, setCnsStandardDrinksText] = useState('');
  const [cnsFormError, setCnsFormError] = useState<string | null>(null);
  const [cnsHasBrand, setCnsHasBrand] = useState(false);
  const [cnsDailyLimit, setCnsDailyLimit] = useState<number | undefined>(undefined);
  const [cnsWeeklyLimit, setCnsWeeklyLimit] = useState<number | undefined>(undefined);

  // Global Rules Local State (synced with imported/updated settings)
  const [localMultipliers, setLocalMultipliers] = useState(settings.intensityMultipliers);
  const [localBonusThreshold, setLocalBonusThreshold] = useState(
    settings.bonusRules.durationBonusThresholdMinutes
  );
  const [localBonusPoints, setLocalBonusPoints] = useState(settings.bonusRules.durationBonusPoints);

  React.useEffect(() => {
    setLocalMultipliers(settings.intensityMultipliers);
    setLocalBonusThreshold(settings.bonusRules.durationBonusThresholdMinutes);
    setLocalBonusPoints(settings.bonusRules.durationBonusPoints);
  }, [settings]);

  // Import / Clear Modal States
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [importJsonText, setImportJsonText] = useState('');
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [importPreview, setImportPreview] = useState<BackupImportPreview | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [isClearConfirmOpen, setIsClearConfirmOpen] = useState(false);

  const backupReadiness = useMemo(
    () =>
      evaluateCurrentBackupReadiness({
        settings,
        preferences,
      }),
    [settings, preferences]
  );

  const activityStreakSummaries = useMemo(() => {
    const reversedIds = new Set(
      transactions.filter((t) => t.activityId && t.status === 'reversed').map((t) => t.activityId!)
    );
    const map = new Map<string, ReturnType<typeof getActivityStreakSummary>>();
    for (const actType of settings.activityTypes) {
      map.set(
        actType.id,
        getActivityStreakSummary({
          activityConfig: actType,
          existingActivities: activities,
          reversedActivityIds: reversedIds,
        })
      );
    }
    return map;
  }, [settings.activityTypes, activities, transactions]);

  // SAF Backup States
  const [backupLocation, setBackupLocation] = useState<BackupLocationInfo | null>(null);
  const [isBackupWorking, setIsBackupWorking] = useState(false);
  const [backupOutcome, setBackupOutcome] = useState<BackupExportOutcome | null>(null);

  const refreshBackupLocation = React.useCallback(async () => {
    const loc = await backupService.getBackupLocation();
    setBackupLocation(loc);
  }, []);

  React.useEffect(() => {
    if (activeSection === 'data') {
      refreshBackupLocation();
    }
  }, [activeSection, refreshBackupLocation]);

  // Test suite results
  const [testResults, setTestResults] = useState<{
    total: number;
    passed: number;
    failed: number;
    logs: string[];
  } | null>(null);

  // Open Activity Modal
  const openNewActivityModal = () => {
    setEditingActivity(null);
    setActName('');
    setActCategory('cardio');
    setActMethod('duration');
    setActDurationInterval(15);
    setActPointsPerDuration(30);
    setActDurationRounding('proportional');
    setActHasIntensity(true);
    setActRepetitionInterval(20);
    setActPointsPerRepetition(10);
    setActRepetitionRounding('proportional');
    setActFixedPoints(20);
    setActEarnsPoints(true);
    setActStreakEnabled(false);
    setActStreakThresholds([]);
    setActFormError(null);
    setIsActivityModalOpen(true);
  };

  const openEditActivityModal = (act: ActivityTypeConfig) => {
    setEditingActivity(act);
    setActName(act.name);
    setActCategory(act.category || 'cardio');
    setActMethod(act.calculationMethod || 'duration');
    setActDurationInterval(act.durationIntervalMinutes || 15);
    setActPointsPerDuration(act.pointsPerDurationInterval || 30);
    setActDurationRounding(act.durationRounding || 'proportional');
    setActHasIntensity(act.hasIntensityMultiplier ?? true);
    setActRepetitionInterval(act.repetitionIntervalCount || 20);
    setActPointsPerRepetition(act.pointsPerRepetitionInterval || 10);
    setActRepetitionRounding(act.repetitionRounding || 'proportional');
    setActFixedPoints(act.fixedPoints || 20);
    setActEarnsPoints(act.earnsPoints !== false);
    setActStreakEnabled(Boolean(act.streakConfig?.enabled));
    setActStreakThresholds(
      act.streakConfig?.thresholds
        ? act.streakConfig.thresholds.map((t) => ({
            id: t.id,
            minDaysText: String(t.minDays),
            multiplierText: String(t.multiplier),
          }))
        : []
    );
    setActFormError(null);
    setIsActivityModalOpen(true);
  };

  // Save Activity Form
  const handleSaveActivityType = async (e: React.FormEvent) => {
    e.preventDefault();
    setActFormError(null);
    if (!actName.trim()) return;

    let normalizedStreak: ActivityTypeConfig['streakConfig'];
    if (actStreakEnabled || actStreakThresholds.length > 0) {
      if (actStreakEnabled && actStreakThresholds.length === 0) {
        setActFormError('At least one streak threshold is required when streak bonus is enabled.');
        return;
      }

      const parsedThresholds: StreakThreshold[] = [];
      for (let i = 0; i < actStreakThresholds.length; i++) {
        const draft = actStreakThresholds[i];
        const daysStr = draft.minDaysText.trim();
        const multStr = draft.multiplierText.trim();

        if (!daysStr || !/^\d+$/.test(daysStr)) {
          setActFormError(`Tier ${i + 1}: Minimum days must be a whole number >= 1.`);
          return;
        }
        const minDays = Number(daysStr);
        if (!Number.isFinite(minDays) || !Number.isInteger(minDays) || minDays < 1) {
          setActFormError(`Tier ${i + 1}: Minimum days must be a whole number >= 1.`);
          return;
        }

        const multiplier = multStr ? Number(multStr) : NaN;
        if (!multStr || !Number.isFinite(multiplier)) {
          setActFormError(`Tier ${i + 1}: Multiplier must be a valid number of at least 1.0x.`);
          return;
        }
        if (multiplier < 1.0) {
          setActFormError(`Tier ${i + 1}: Streak multiplier must be at least 1.0x.`);
          return;
        }

        parsedThresholds.push({
          id: draft.id || `st_${minDays}`,
          minDays,
          multiplier,
        });
      }

      const validation = validateStreakConfig({
        enabled: actStreakEnabled,
        thresholds: parsedThresholds,
      });
      if (!validation.valid) {
        setActFormError(validation.error || 'Invalid streak configuration.');
        return;
      }

      normalizedStreak = normalizeStreakConfig({
        enabled: actStreakEnabled,
        thresholds: parsedThresholds,
      });
    }

    const payload: Omit<ActivityTypeConfig, 'id'> = {
      name: actName.trim(),
      category: actCategory,
      iconName: editingActivity?.iconName || 'Activity',
      enabled: editingActivity ? editingActivity.enabled : true,
      earnsPoints: actEarnsPoints,
      calculationMethod: actMethod,
      durationIntervalMinutes: actMethod === 'duration' ? actDurationInterval : undefined,
      pointsPerDurationInterval: actMethod === 'duration' ? actPointsPerDuration : undefined,
      durationRounding: actMethod === 'duration' ? actDurationRounding : undefined,
      hasIntensityMultiplier: actMethod === 'duration' ? actHasIntensity : undefined,
      repetitionIntervalCount: actMethod === 'repetition' ? actRepetitionInterval : undefined,
      pointsPerRepetitionInterval: actMethod === 'repetition' ? actPointsPerRepetition : undefined,
      repetitionRounding: actMethod === 'repetition' ? actRepetitionRounding : undefined,
      fixedPoints: actMethod === 'fixed' ? actFixedPoints : undefined,
      streakConfig: normalizedStreak,
    };

    try {
      if (editingActivity) {
        await updateActivityType(editingActivity.id, payload);
      } else {
        await addActivityType(payload);
      }
      setIsActivityModalOpen(false);
    } catch (err: any) {
      setActFormError(err?.message || 'Unable to save activity configuration.');
    }
  };

  // Open Consumption Modal
  const openNewConsumptionModal = () => {
    setEditingConsumption(null);
    setCnsName('');
    setCnsCategory('custom');
    setCnsUnitName('unit');
    setCnsMethod('per_unit');
    setCnsPointsPerUnit(10);
    setCnsQuantityInterval(2);
    setCnsPointsPerQuantity(10);
    setCnsTimeIntervalMinutes(30);
    setCnsPointsPerTimeInterval(5);
    setCnsIntervalRounding('proportional');
    setCnsFixedCost(20);
    setCnsAllowDecimals(true);
    setCnsMinQuantity(undefined);
    setCnsMaxQuantity(100);
    setCnsHasAlcohol(false);
    setCnsStandardDrinksText('');
    setCnsFormError(null);
    setCnsHasBrand(false);
    setCnsDailyLimit(undefined);
    setCnsWeeklyLimit(undefined);
    setIsConsumptionModalOpen(true);
  };

  const openEditConsumptionModal = (cns: ConsumptionTypeConfig) => {
    setEditingConsumption(cns);
    setCnsName(cns.name);
    setCnsCategory(cns.category || 'custom');
    setCnsUnitName(cns.unitName || 'unit');
    setCnsMethod(cns.chargingMethod || 'per_unit');
    setCnsPointsPerUnit(cns.pointsPerUnit || 10);
    setCnsQuantityInterval(cns.quantityInterval || 2);
    setCnsPointsPerQuantity(cns.pointsPerQuantityInterval || 10);
    setCnsTimeIntervalMinutes(cns.timeIntervalMinutes || 30);
    setCnsPointsPerTimeInterval(cns.pointsPerTimeInterval || 5);
    setCnsIntervalRounding(cns.intervalRounding || 'proportional');
    setCnsFixedCost(cns.fixedCost || 20);
    setCnsAllowDecimals(true);
    setCnsMinQuantity(cns.minQuantity === 1 || cns.minQuantity === 0.5 ? undefined : cns.minQuantity);
    setCnsMaxQuantity(cns.maxQuantity || 100);
    setCnsHasAlcohol(cns.hasAlcoholDetails || false);
    setCnsStandardDrinksText(
      cns.standardDrinksPerUnit !== undefined ? String(cns.standardDrinksPerUnit) : ''
    );
    setCnsFormError(null);
    setCnsHasBrand(cns.hasBrandOrType || false);
    setCnsDailyLimit(cns.dailyLimit);
    setCnsWeeklyLimit(cns.weeklyLimit);
    setIsConsumptionModalOpen(true);
  };

  // Save Consumption Form
  const handleSaveConsumptionType = async (e: React.FormEvent) => {
    e.preventDefault();
    setCnsFormError(null);
    if (!cnsName.trim()) return;

    let parsedStandardDrinks: number | undefined;
    if (cnsCategory === 'alcohol') {
      const trimmed = cnsStandardDrinksText.trim();
      const parsed = Number(trimmed);
      if (!trimmed || !Number.isFinite(parsed) || parsed <= 0) {
        setCnsFormError('Standard Drinks is required for Alcohol categories and must be greater than 0.');
        return;
      }
      parsedStandardDrinks = Math.round(parsed * 100) / 100;
    }

    const payload: Omit<ConsumptionTypeConfig, 'id'> = {
      name: cnsName.trim(),
      category: cnsCategory,
      iconName: 'Flame',
      enabled: editingConsumption ? editingConsumption.enabled : true,
      unitName: cnsUnitName.trim() || 'unit',
      chargingMethod: cnsMethod,
      pointsPerUnit: cnsMethod === 'per_unit' ? cnsPointsPerUnit : undefined,
      quantityInterval: cnsMethod === 'per_quantity' ? cnsQuantityInterval : undefined,
      pointsPerQuantityInterval: cnsMethod === 'per_quantity' ? cnsPointsPerQuantity : undefined,
      timeIntervalMinutes: cnsMethod === 'per_interval' ? cnsTimeIntervalMinutes : undefined,
      pointsPerTimeInterval: cnsMethod === 'per_interval' ? cnsPointsPerTimeInterval : undefined,
      intervalRounding:
        cnsMethod === 'per_quantity' || cnsMethod === 'per_interval' ? cnsIntervalRounding : undefined,
      fixedCost: cnsMethod === 'fixed_cost' ? cnsFixedCost : undefined,
      allowDecimals: true,
      minQuantity: cnsMinQuantity,
      maxQuantity: cnsMaxQuantity,
      hasAlcoholDetails: cnsHasAlcohol,
      standardDrinksPerUnit: parsedStandardDrinks,
      hasBrandOrType: cnsHasBrand,
      dailyLimit: cnsDailyLimit ? Number(cnsDailyLimit) : undefined,
      weeklyLimit: cnsWeeklyLimit ? Number(cnsWeeklyLimit) : undefined,
    };

    if (editingConsumption) {
      await updateConsumptionType(editingConsumption.id, payload);
    } else {
      await addConsumptionType(payload);
    }
    setIsConsumptionModalOpen(false);
  };

  // Native SAF Backup Handlers
  const handleChooseBackupLocation = async () => {
    setIsBackupWorking(true);
    try {
      const result = await backupService.chooseBackupLocation();
      if (!result.cancelled && result.hasLocation) {
        setBackupLocation(result);
        setBackupOutcome(null);
        showToast(`Backup folder set to ${result.displayLabel || result.folderName}`);
      } else if (result.cancelled) {
        showToast('Folder selection cancelled', { type: 'info' });
      }
    } catch (err: any) {
      const msg = err?.message || 'Unable to select backup folder.';
      showToast(msg, { type: 'error' });
      setBackupOutcome({
        status: 'error',
        message: msg,
        errorCode: err?.code || 'PICKER_FAILED',
      });
    } finally {
      setIsBackupWorking(false);
      await refreshBackupLocation();
    }
  };

  const handleExportBackup = async () => {
    setIsBackupWorking(true);
    setBackupOutcome(null);
    try {
      const jsonStr = await exportFullBackupJSON();
      const outcome = await backupService.exportBackup(jsonStr);
      setBackupOutcome(outcome);
      await refreshBackupLocation();

      if (outcome.status === 'success') {
        showToast(outcome.message, { type: 'success' });
      } else if (outcome.status === 'cancelled') {
        showToast(outcome.message, { type: 'info' });
      } else {
        showToast(outcome.message, { type: 'error' });
      }
    } catch (err: any) {
      const msg = err?.message || 'Unexpected error exporting backup.';
      setBackupOutcome({
        status: 'error',
        errorCode: 'EXPORT_ERROR',
        message: msg,
      });
      showToast(msg, { type: 'error' });
    } finally {
      setIsBackupWorking(false);
    }
  };

  // Save Global Rules
  const handleSaveGlobalRules = async (e: React.FormEvent) => {
    e.preventDefault();
    const updated = {
      ...settings,
      intensityMultipliers: localMultipliers,
      bonusRules: {
        ...settings.bonusRules,
        durationBonusThresholdMinutes: localBonusThreshold,
        durationBonusPoints: localBonusPoints,
      },
    };
    await updateSettings(updated);
    showToast('Saved Karma calculation rules');
  };

  // In-browser test runner
  const handleRunInAppTests = () => {
    const logs: string[] = [];
    let passed = 0;
    let failed = 0;

    const tAssert = (cond: boolean, desc: string) => {
      if (cond) {
        logs.push(`✓ ${desc}`);
        passed++;
      } else {
        logs.push(`✗ ${desc}`);
        failed++;
      }
    };

    try {
      // 1. Duration calculation
      const c1: ActivityTypeConfig = {
        id: 't_act1',
        name: 'Running',
        iconName: 'Activity',
        category: 'cardio',
        enabled: true,
        earnsPoints: true,
        calculationMethod: 'duration',
        durationIntervalMinutes: 15,
        pointsPerDurationInterval: 30,
        durationRounding: 'proportional',
      };
      const p1 = calculateActivityPoints(c1, { durationMinutes: 30 }, settings);
      tAssert(p1.basePoints === 60, 'Duration 30m @ 30 Karma/15m = 60 base Karma');

      // 2. Repetition calculation
      const c2: ActivityTypeConfig = {
        id: 't_act2',
        name: 'Pushups',
        iconName: 'Dumbbell',
        category: 'strength',
        enabled: true,
        earnsPoints: true,
        calculationMethod: 'repetition',
        repetitionIntervalCount: 20,
        pointsPerRepetitionInterval: 10,
        repetitionRounding: 'proportional',
      };
      const p2 = calculateActivityPoints(c2, { repetitions: 40 }, settings);
      tAssert(p2.totalPoints === 20, 'Repetitions 40 reps @ 10 Karma/20 reps = 20 Karma');

      // 3. Fixed reward
      const c3: ActivityTypeConfig = {
        id: 't_act3',
        name: 'Meditation',
        iconName: 'Heart',
        category: 'mindfulness',
        enabled: true,
        earnsPoints: true,
        calculationMethod: 'fixed',
        fixedPoints: 25,
      };
      const p3 = calculateActivityPoints(c3, {}, settings);
      tAssert(p3.totalPoints === 25, 'Fixed reward = 25 Karma flat');

      // 4. Consumption calculation
      const cc1: ConsumptionTypeConfig = {
        id: 't_cns1',
        name: 'Cigarettes',
        iconName: 'Cigarette',
        category: 'smoking',
        enabled: true,
        unitName: 'cigarette',
        chargingMethod: 'per_unit',
        pointsPerUnit: 10,
        allowDecimals: false,
      };
      const cp1 = calculateConsumptionPoints(cc1, 3);
      tAssert(cp1.totalCost === 30, 'Consumption 3 units @ 10 Karma = 30 Karma cost');

      // 5. Signed ledger balance
      const pair = createActivityWithTransaction({
        config: c1,
        durationMinutes: 15,
        timestamp: new Date().toISOString(),
      });
      const cPair = createConsumptionWithTransaction({
        config: cc1,
        quantity: 1,
        timestamp: new Date().toISOString(),
      });
      const bal = calculateLedgerBalance([pair.transaction, cPair.transaction]);
      tAssert(bal === 20, 'Signed balance: +30 reward -10 consumption = 20 Karma net');
    } catch (e: any) {
      logs.push(`Error: ${e.message}`);
      failed++;
    }

    setTestResults({ total: passed + failed, passed, failed, logs });
  };

  return (
    <div className="space-y-4 pb-24 animate-in fade-in duration-150">
      <div>
        <h2 className="text-base font-bold text-[#F2EBDD] font-serif uppercase tracking-wider">
          SANKALPA Altar of Will
        </h2>
        <p className="text-xs text-[#8e8578]">
          Configurable Disciplines, Temptation Costs, Calculation Rules &amp; Local Vault
        </p>
      </div>

      {/* Horizontal configuration navigation ribbon with styled scrollbar */}
      <div className="p-1 rounded-2xl bg-[#120f16]/90 border border-[#2b2433] backdrop-blur-md shadow-lg">
        <div
          role="tablist"
          aria-label="Altar configuration sections"
          tabIndex={0}
          className={`flex items-center gap-1.5 overflow-x-auto pb-2 pt-1 px-1 text-xs altar-ribbon-scroll ${
            activeSection === 'consumptions' ? 'theme-papa' : ''
          }`}
          style={{
            WebkitOverflowScrolling: 'touch',
            touchAction: 'pan-x',
          }}
        >
          {/* Section 1: Activity Types */}
          <button
            role="tab"
            aria-selected={activeSection === 'activities'}
            onClick={() => handleSelectSection('activities')}
            className={`min-h-[42px] px-3.5 py-1.5 rounded-xl border text-xs whitespace-nowrap transition-all flex items-center gap-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C6A45C] shrink-0 ${
              activeSection === 'activities'
                ? 'bg-gradient-to-r from-[#2a2218] to-[#1e1912] border-[#C6A45C]/80 text-[#F2EBDD] font-serif font-bold shadow-[0_0_12px_rgba(198,164,92,0.22)]'
                : 'bg-[#15131a]/60 border-transparent text-[#9a9184] hover:text-[#F2EBDD] hover:bg-[#1c1922]'
            }`}
          >
            <PunyaSymbol size={14} color={activeSection === 'activities' ? '#C6A45C' : '#8a8276'} />
            <span>Activity Types ({settings.activityTypes.length})</span>
          </button>

          {/* Section 2: Consumption Types */}
          <button
            role="tab"
            aria-selected={activeSection === 'consumptions'}
            onClick={() => handleSelectSection('consumptions')}
            className={`min-h-[42px] px-3.5 py-1.5 rounded-xl border text-xs whitespace-nowrap transition-all flex items-center gap-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C94750] shrink-0 ${
              activeSection === 'consumptions'
                ? 'bg-gradient-to-r from-[#2e141d] to-[#200e15] border-[#C94750]/80 text-[#E9E0DB] font-serif font-bold shadow-[0_0_12px_rgba(201,71,80,0.25)]'
                : 'bg-[#15131a]/60 border-transparent text-[#9a8c90] hover:text-[#E9E0DB] hover:bg-[#1c1922]'
            }`}
          >
            <PapaSymbol size={14} color={activeSection === 'consumptions' ? '#C94750' : '#8a7d81'} />
            <span>Consumption Types ({settings.consumptionTypes.length})</span>
          </button>

          {/* Section 3: Karma Rules */}
          <button
            role="tab"
            aria-selected={activeSection === 'rules'}
            onClick={() => handleSelectSection('rules')}
            className={`min-h-[42px] px-3.5 py-1.5 rounded-xl border text-xs whitespace-nowrap transition-all flex items-center gap-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C6A45C] shrink-0 ${
              activeSection === 'rules'
                ? 'bg-gradient-to-r from-[#242122] to-[#1a181b] border-[#C6A45C]/60 text-[#F2EBDD] font-serif font-bold shadow-[0_0_10px_rgba(198,164,92,0.18)]'
                : 'bg-[#15131a]/60 border-transparent text-[#9a9184] hover:text-[#F2EBDD] hover:bg-[#1c1922]'
            }`}
          >
            <Sliders className={`w-3.5 h-3.5 ${activeSection === 'rules' ? 'text-[#C6A45C]' : 'text-[#8a8276]'}`} />
            <span>Karma Rules</span>
          </button>

          {/* Section 4: Personal Limits */}
          <button
            role="tab"
            aria-selected={activeSection === 'limits'}
            onClick={() => handleSelectSection('limits')}
            className={`min-h-[42px] px-3.5 py-1.5 rounded-xl border text-xs whitespace-nowrap transition-all flex items-center gap-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#9CA3AF] shrink-0 ${
              activeSection === 'limits'
                ? 'bg-gradient-to-r from-[#1c1e28] to-[#14151e] border-[#9CA3AF]/60 text-[#F2EBDD] font-serif font-bold shadow-[0_0_10px_rgba(156,163,175,0.18)]'
                : 'bg-[#15131a]/60 border-transparent text-[#9a9184] hover:text-[#F2EBDD] hover:bg-[#1c1922]'
            }`}
          >
            <Shield className={`w-3.5 h-3.5 ${activeSection === 'limits' ? 'text-[#9CA3AF]' : 'text-[#8a8276]'}`} />
            <span>Personal Limits</span>
          </button>

          {/* Section 5: Data & Backup */}
          <button
            role="tab"
            aria-selected={activeSection === 'data'}
            onClick={() => handleSelectSection('data')}
            className={`min-h-[42px] px-3.5 py-1.5 rounded-xl border text-xs whitespace-nowrap transition-all flex items-center gap-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C6A45C] shrink-0 ${
              activeSection === 'data'
                ? 'bg-gradient-to-r from-[#1b2029] to-[#11161d] border-[#C6A45C]/60 text-[#F2EBDD] font-serif font-bold shadow-[0_0_10px_rgba(198,164,92,0.18)]'
                : 'bg-[#15131a]/60 border-transparent text-[#9a9184] hover:text-[#F2EBDD] hover:bg-[#1c1922]'
            }`}
          >
            <Database className={`w-3.5 h-3.5 ${activeSection === 'data' ? 'text-[#C6A45C]' : 'text-[#8a8276]'}`} />
            <span>Data &amp; Backup</span>
          </button>

          {/* End spacing element so the last tab is never clipped on mobile */}
          <div className="w-2 shrink-0" aria-hidden="true" />
        </div>
      </div>

      {/* ========================================================================= */}
      {/* SECTION 1: ACTIVITY TYPES */}
      {/* ========================================================================= */}
      {activeSection === 'activities' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-400">
              Configure Karma calculation methods for each activity independently.
            </span>
            <button
              onClick={openNewActivityModal}
              className="px-3 py-1.5 bg-gradient-to-r from-[#C6A45C] to-[#82683A] text-[#12100d] rounded-xl text-xs font-serif font-bold tracking-wide flex items-center gap-1 shadow-md shadow-[#C6A45C]/20 transition active:scale-95"
            >
              <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>Add Discipline</span>
            </button>
          </div>

          <div className="space-y-2">
            {settings.activityTypes.map((type) => {
              let methodSummary = '';
              if (type.calculationMethod === 'duration') {
                methodSummary = `${type.pointsPerDurationInterval} Karma / ${type.durationIntervalMinutes}m (${type.durationRounding || 'proportional'})`;
              } else if (type.calculationMethod === 'repetition') {
                methodSummary = `${type.pointsPerRepetitionInterval} Karma / ${type.repetitionIntervalCount} reps (${type.repetitionRounding || 'proportional'})`;
              } else {
                methodSummary = `Fixed ${type.fixedPoints} Karma`;
              }

              const streakSummary = activityStreakSummaries.get(type.id);

              return (
                <div
                  key={type.id}
                  className={`border rounded-2xl p-3.5 flex items-center justify-between gap-3 transition-colors ${
                    type.enabled !== false
                      ? 'virtuous-gradient-card'
                      : 'bg-[#151210]/60 border-[#2a2218] opacity-60'
                  }`}
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-[#F2EBDD] font-serif text-xs">{type.name}</span>
                      <span className="text-[10px] uppercase font-bold text-[#A69B89] font-sans">
                        {type.calculationMethod}
                      </span>
                      {type.enabled === false && (
                        <span className="text-[10px] text-amber-400 bg-amber-950/40 px-1.5 py-0.5 rounded border border-amber-800/30">
                          Disabled
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[#C6A45C] font-mono mt-0.5 font-medium">{methodSummary}</p>
                    {type.streakConfig?.enabled && streakSummary && (
                      <p className="text-[10px] text-[#E6DAC3] mt-1 font-mono tabular-nums flex items-center gap-1 flex-wrap">
                        <Flame className="w-3 h-3 text-[#C6A45C] shrink-0" />
                        <span>
                          Streak: {streakSummary.currentStreakDays}d ({streakSummary.currentMultiplier}x)
                        </span>
                        {streakSummary.nextThreshold && streakSummary.daysToNextThreshold && (
                          <span className="text-[#A69B89]">
                            · Next {streakSummary.nextThreshold.minDays}d ({streakSummary.nextThreshold.multiplier}x) in{' '}
                            {streakSummary.daysToNextThreshold}d
                          </span>
                        )}
                        {streakSummary.atRiskToday && (
                          <span className="text-amber-300/90">
                            · Log today for Day {streakSummary.streakIfLoggedToday}
                          </span>
                        )}
                      </p>
                    )}
                    {type.description && (
                      <p className="text-[10px] text-slate-400 mt-0.5">{type.description}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => toggleActivityTypeEnabled(type.id)}
                      className={`p-2 rounded-lg border text-xs transition ${
                        type.enabled !== false
                          ? 'bg-[#16251e] border-[#22362b] text-emerald-400'
                          : 'bg-[#16251e] border-[#22362b] text-slate-500'
                      }`}
                      title={type.enabled !== false ? 'Disable activity' : 'Enable activity'}
                    >
                      <Power className="w-3.5 h-3.5" />
                    </button>

                    <button
                      onClick={() => openEditActivityModal(type)}
                      className="p-2 bg-[#16251e] hover:bg-[#1d3026] border border-[#22362b] rounded-lg text-slate-300 hover:text-white transition"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>

                    <button
                      onClick={() => deleteActivityType(type.id)}
                      className="p-2 bg-rose-950/30 hover:bg-rose-950/60 border border-rose-800/30 rounded-lg text-rose-400 hover:text-rose-300 transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SECTION 2: CONSUMPTION TYPES (KARMA COSTS) */}
      {/* ========================================================================= */}
      {activeSection === 'consumptions' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-400">
              Configure Karma cost categories (smoking, alcohol, gaming, food, etc.).
            </span>
            <button
              onClick={openNewConsumptionModal}
              className="px-3 py-1.5 bg-gradient-to-r from-[#C94750] to-[#8f242d] text-white rounded-xl text-xs font-serif font-bold tracking-wide flex items-center gap-1 shadow-md shadow-[#C94750]/20 transition active:scale-95"
            >
              <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>Add Temptation Type</span>
            </button>
          </div>

          <div className="space-y-2">
            {settings.consumptionTypes.map((cns) => {
              let rateDesc = '';
              if (cns.chargingMethod === 'fixed_cost') {
                rateDesc = `Fixed cost: ${cns.fixedCost} Karma per entry`;
              } else if (cns.chargingMethod === 'per_unit') {
                rateDesc = `${cns.pointsPerUnit} Karma per ${cns.unitName}`;
              } else if (cns.chargingMethod === 'per_quantity') {
                rateDesc = `${cns.pointsPerQuantityInterval} Karma per ${cns.quantityInterval} ${cns.unitName}s`;
              } else {
                rateDesc = `${cns.pointsPerTimeInterval} Karma per ${cns.timeIntervalMinutes}m`;
              }

              return (
                <div
                  key={cns.id}
                  className={`border rounded-2xl p-3.5 flex items-center justify-between gap-3 transition-colors ${
                    cns.enabled !== false
                      ? 'shadow-gradient-card'
                      : 'bg-[#160f14]/60 border-[#28161f] opacity-60'
                  }`}
                >
                  <div className="flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-[#E9E0DB] font-serif text-xs">{cns.name}</span>
                      <span className="text-[10px] uppercase font-bold text-[#E77A56] font-sans">
                        {cns.chargingMethod.replace('_', ' ')}
                      </span>
                      {cns.enabled === false && (
                        <span className="text-[10px] text-amber-400 bg-amber-950/40 px-1.5 py-0.5 rounded border border-amber-800/30">
                          Disabled
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[#E77A56] font-mono mt-0.5 font-medium">{rateDesc}</p>
                    <p className="text-[10px] text-slate-400 mt-0.5">
                      Unit: {cns.unitName}
                      {cns.category === 'alcohol' ? (
                        typeof cns.standardDrinksPerUnit === 'number' && cns.standardDrinksPerUnit > 0 ? (
                          ` · ${cns.standardDrinksPerUnit} std drink${cns.standardDrinksPerUnit !== 1 ? 's' : ''}/${cns.unitName}`
                        ) : (
                          <span className="text-amber-300 font-medium">
                            {' '}
                            · Standard drinks: Unconfigured
                          </span>
                        )
                      ) : (
                        ''
                      )}
                      {cns.dailyLimit ? ` · Daily limit: ${cns.dailyLimit}` : ''}
                      {cns.weeklyLimit ? ` · Weekly limit: ${cns.weeklyLimit}` : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => toggleConsumptionTypeEnabled(cns.id)}
                      className={`p-2 rounded-lg border text-xs transition ${
                        cns.enabled !== false
                          ? 'bg-[#16251e] border-[#22362b] text-amber-400'
                          : 'bg-[#16251e] border-[#22362b] text-slate-500'
                      }`}
                      title={cns.enabled !== false ? 'Disable' : 'Enable'}
                    >
                      <Power className="w-3.5 h-3.5" />
                    </button>

                    <button
                      onClick={() => openEditConsumptionModal(cns)}
                      className="p-2 bg-[#27151e] hover:bg-[#341b28] border border-[#3f1f2e] rounded-lg text-[#E9E0DB] hover:text-white transition"
                    >
                      <Edit2 className="w-3.5 h-3.5 text-[#E77A56]" />
                    </button>

                    <button
                      onClick={() => deleteConsumptionType(cns.id)}
                      className="p-2 bg-rose-950/30 hover:bg-rose-950/60 border border-rose-800/30 rounded-lg text-rose-400 hover:text-rose-300 transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SECTION 3: KARMA RULES & BONUSES */}
      {/* ========================================================================= */}
      {activeSection === 'rules' && (
        <form onSubmit={handleSaveGlobalRules} className="bg-[#151419]/90 border border-[#30293b] rounded-3xl p-5 space-y-4 shadow-xl backdrop-blur-md">
          <div className="flex items-center justify-between pb-2 border-b border-[#292233]">
            <div className="flex items-center gap-2">
              <Sliders className="w-4 h-4 text-[#C6A45C]" />
              <h3 className="text-xs font-serif font-bold text-[#F2EBDD] uppercase tracking-wider">
                Global Intensity &amp; Milestone Rules
              </h3>
            </div>
            <button
              type="submit"
              className="px-3.5 py-1.5 bg-gradient-to-r from-[#C6A45C] to-[#82683A] text-[#12100d] text-xs font-serif font-bold rounded-xl shadow-md hover:brightness-110 active:scale-95 transition"
            >
              Save Rules
            </button>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-serif font-semibold text-[#c4baa9] block">Intensity Multipliers</label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(['low', 'moderate', 'high', 'vigorous'] as IntensityLevel[]).map((lvl) => (
                <div key={lvl} className="p-2.5 bg-[#1a1820] border border-[#2e2638] rounded-xl text-center">
                  <span className="font-serif font-semibold text-[#c4baa9] capitalize text-xs block mb-1">{lvl}</span>
                  <input
                    type="number"
                    step="0.05"
                    min="0.1"
                    max="10"
                    value={localMultipliers[lvl]}
                    onChange={(e) =>
                      setLocalMultipliers((prev) => ({
                        ...prev,
                        [lvl]: parseFloat(e.target.value) || 1,
                      }))
                    }
                    className="w-full h-8 bg-[#100f13] border border-[#30283a] rounded-lg text-center font-mono text-[#F2EBDD] font-bold focus:outline-none focus:border-[#C6A45C]"
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="pt-2 border-t border-[#292233] space-y-2">
            <label className="text-xs font-serif font-bold text-[#F2EBDD] uppercase tracking-wider block">Duration Milestone Bonus</label>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <span className="text-[11px] text-[#9a9184] block mb-1">Duration Threshold (minutes)</span>
                <input
                  type="number"
                  min="0"
                  max="300"
                  value={localBonusThreshold}
                  onChange={(e) => setLocalBonusThreshold(parseInt(e.target.value) || 0)}
                  className="w-full h-9 bg-[#100f13] border border-[#30283a] rounded-xl px-3 font-mono text-xs text-[#F2EBDD] focus:outline-none focus:border-[#C6A45C]"
                />
              </div>
              <div>
                <span className="text-[11px] text-[#9a9184] block mb-1">Bonus Karma Awarded</span>
                <input
                  type="number"
                  min="0"
                  max="500"
                  value={localBonusPoints}
                  onChange={(e) => setLocalBonusPoints(parseInt(e.target.value) || 0)}
                  className="w-full h-9 bg-[#100f13] border border-[#30283a] rounded-xl px-3 font-mono text-xs text-[#C6A45C] font-bold focus:outline-none focus:border-[#C6A45C]"
                />
              </div>
            </div>
          </div>
        </form>
      )}

      {/* ========================================================================= */}
      {/* SECTION 4: PERSONAL LIMITS */}
      {/* ========================================================================= */}
      {activeSection === 'limits' && (
        <div className="bg-[#13141d]/90 border border-[#272b3d] rounded-3xl p-5 space-y-3 shadow-xl backdrop-blur-md">
          <div className="flex items-center gap-2 pb-2 border-b border-[#232738]">
            <Shield className="w-4 h-4 text-[#9CA3AF]" />
            <h3 className="text-xs font-serif font-bold text-[#F2EBDD] uppercase tracking-wider">Personal Consumption Limits</h3>
          </div>

          <p className="text-xs text-[#9a9ba8] leading-relaxed">
            Set voluntary daily and weekly limits on any consumption category to monitor balance.
          </p>

          <div className="space-y-2.5">
            {settings.consumptionTypes.map((cns) => (
              <div
                key={cns.id}
                className="p-3 bg-[#191b26] border border-[#272b3d] rounded-2xl flex items-center justify-between"
              >
                <div>
                  <span className="text-xs font-serif font-semibold text-[#F2EBDD]">{cns.name}</span>
                  <div className="text-[11px] text-[#9a9ba8] mt-0.5 font-mono">
                    {cns.dailyLimit ? `Daily: ${cns.dailyLimit} ${cns.unitName}s` : 'No daily limit'} ·{' '}
                    {cns.weeklyLimit ? `Weekly: ${cns.weeklyLimit} ${cns.unitName}s` : 'No weekly limit'}
                  </div>
                </div>

                <button
                  onClick={() => openEditConsumptionModal(cns)}
                  className="px-3 py-1.5 text-xs text-[#F2EBDD] bg-[#222536] hover:bg-[#2b2f45] border border-[#393f5a] rounded-xl font-serif font-medium transition"
                >
                  Adjust Limit
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SECTION 5: DATA, BACKUP & TESTS */}
      {/* ========================================================================= */}
      {activeSection === 'data' && (
        <div className="space-y-4">
          {/* Backup Box with Technology-Inspired Styling */}
          <div className="bg-[#0e1118]/90 border border-[#202738] rounded-3xl p-5 space-y-4 shadow-xl backdrop-blur-md relative overflow-hidden">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#1c2333]">
              <div className="flex items-center gap-2">
                <Database className="w-4 h-4 text-[#C6A45C]" />
                <h3 className="text-xs font-serif font-bold text-[#F2EBDD] uppercase tracking-wider">
                  JSON Backup &amp; Recovery
                </h3>
              </div>
              <span
                className={`text-[10px] font-mono font-semibold flex items-center gap-1 ${
                  backupReadiness.isComplete ? 'text-emerald-400' : 'text-amber-300'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    backupReadiness.isComplete ? 'bg-emerald-400' : 'bg-amber-300'
                  }`}
                />
                <span>{backupReadiness.label}</span>
              </span>
            </div>

            <div className="space-y-1.5">
              <p className="text-xs text-[#8e95a5]">
                Exports complete application state (Schema v3) including ledger history, custom Activity &amp; Consumption configurations, streak multipliers, rules, preferences, and receipts.
              </p>
              <p className="text-[11px] font-mono text-[#a3abbd]">
                Snapshot scope: {activities.length} activities · {consumptions.length} consumptions · {transactions.length} txs · {settings.activityTypes.length} disciplines ({backupReadiness.streakConfigsCount} w/ streaks) · {settings.consumptionTypes.length} temptations
              </p>
            </div>

            {/* Backup Destination Selector (Android Storage Access Framework) */}
            {backupService.isNativeAndroid() && (
              <div className="p-3.5 rounded-2xl bg-[#090d14] border border-[#1d273b] space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-[10px] uppercase tracking-wider font-bold text-[#8e95a5] block">
                      Backup Destination
                    </span>
                    {backupLocation?.hasLocation ? (
                      <>
                        <p className="text-xs font-semibold text-[#F2EBDD] truncate mt-0.5">
                          {backupLocation.folderName || 'Selected Folder'}
                        </p>
                        <p className="text-[11px] text-[#8e95a5]">
                          {backupLocation.providerLabel || 'Device Storage'}
                          {backupLocation.isAccessible ? (
                            <span className="text-emerald-400 ml-1.5 font-medium">· Ready</span>
                          ) : (
                            <span className="text-rose-400 ml-1.5 font-medium">
                              · {backupLocation.invalidReason === 'PERMISSION_REVOKED'
                                ? 'Permission revoked'
                                : 'Folder unavailable'}
                            </span>
                          )}
                        </p>
                      </>
                    ) : (
                      <p className="text-xs text-amber-300/90 mt-0.5">
                        No backup location chosen yet. Select a folder to save backups safely.
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={isBackupWorking}
                    onClick={handleChooseBackupLocation}
                    className="shrink-0 px-3 py-1.5 bg-[#161f2f] hover:bg-[#1e2a3f] border border-[#2c3b59] rounded-xl text-[11px] font-serif font-semibold text-[#F2EBDD] flex items-center gap-1.5 transition disabled:opacity-50"
                  >
                    <FolderOpen className="w-3.5 h-3.5 text-[#C6A45C]" />
                    <span>{backupLocation?.hasLocation ? 'Change Location' : 'Choose Backup Location'}</span>
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={isBackupWorking}
                onClick={handleExportBackup}
                className="min-h-[44px] p-2.5 bg-[#151a24] hover:bg-[#1c2330] border border-[#273248] rounded-xl flex items-center justify-center gap-2 text-xs font-serif font-semibold text-[#F2EBDD] transition shadow-sm disabled:opacity-50"
              >
                <Download className="w-4 h-4 text-[#C6A45C]" />
                <span>{isBackupWorking ? 'Exporting...' : 'Export JSON'}</span>
              </button>

              <button
                type="button"
                disabled={isBackupWorking}
                onClick={() => {
                  setImportError(null);
                  setImportPreview(null);
                  setImportJsonText('');
                  setIsImportModalOpen(true);
                }}
                className="min-h-[44px] p-2.5 bg-[#151a24] hover:bg-[#1c2330] border border-[#273248] rounded-xl flex items-center justify-center gap-2 text-xs font-serif font-semibold text-[#F2EBDD] transition shadow-sm disabled:opacity-50"
              >
                <Upload className="w-4 h-4 text-[#C6A45C]" />
                <span>Import JSON</span>
              </button>
            </div>

            {/* Verified Backup Result / Error Feedback */}
            {backupOutcome && backupOutcome.status === 'success' && (
              <div className="p-3.5 rounded-2xl bg-emerald-950/35 border border-emerald-700/40 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-emerald-300 flex items-center gap-1.5">
                    <CheckCircle className="w-4 h-4 shrink-0" />
                    <span>Backup Verified &amp; Saved</span>
                  </span>
                  {backupOutcome.byteSize !== undefined && (
                    <span className="font-mono text-[11px] text-emerald-200/90">
                      {formatByteSize(backupOutcome.byteSize)}
                    </span>
                  )}
                </div>

                <div className="text-[11px] text-slate-300 space-y-0.5 font-mono break-all">
                  <div>File: {backupOutcome.fileName}</div>
                  {backupOutcome.displayLabel && <div>Location: {backupOutcome.displayLabel}</div>}
                  {backupOutcome.exportedAt && (
                    <div>Completed: {new Date(backupOutcome.exportedAt).toLocaleString()}</div>
                  )}
                </div>

                {backupOutcome.fileUri && backupService.isNativeAndroid() && (
                  <div className="pt-1 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await backupService.openOrShareBackup(backupOutcome.fileUri!, 'share');
                        if (!res.success && res.error) {
                          showToast(res.error, { type: 'error' });
                        }
                      }}
                      className="px-3 py-1.5 bg-emerald-900/50 hover:bg-emerald-800/60 border border-emerald-600/40 rounded-lg text-[11px] font-semibold text-emerald-100 flex items-center gap-1.5 transition"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      <span>Share Backup</span>
                    </button>

                    <button
                      type="button"
                      onClick={async () => {
                        const res = await backupService.openOrShareBackup(backupOutcome.fileUri!, 'open');
                        if (!res.success && res.error) {
                          showToast(res.error, { type: 'error' });
                        }
                      }}
                      className="px-3 py-1.5 bg-[#151a24] hover:bg-[#1c2330] border border-[#273248] rounded-lg text-[11px] font-medium text-slate-200 transition"
                    >
                      Open
                    </button>
                  </div>
                )}
              </div>
            )}

            {backupOutcome && backupOutcome.status === 'cancelled' && (
              <div className="p-3 rounded-xl bg-[#141821] border border-[#273042] text-xs text-[#9aa3b5]">
                {backupOutcome.message}
              </div>
            )}

            {backupOutcome && backupOutcome.status === 'error' && (
              <div className="p-3.5 rounded-2xl bg-rose-950/40 border border-rose-700/50 text-xs text-rose-200 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold text-rose-300">Backup Export Failed</p>
                  <p className="text-[11px] text-rose-200/90 mt-0.5">{backupOutcome.message}</p>
                </div>
              </div>
            )}

            <div className="pt-2 border-t border-[#1c2333] flex items-center justify-between">
              <button
                onClick={loadSampleDataset}
                className="text-xs text-[#8e95a5] hover:text-[#F2EBDD] flex items-center gap-1.5 transition"
              >
                <RefreshCw className="w-3.5 h-3.5 text-[#C6A45C]" />
                <span>Reload Sample Data</span>
              </button>

              <button
                onClick={() => setIsClearConfirmOpen(true)}
                className="text-xs text-rose-400 hover:text-rose-300 flex items-center gap-1.5 transition"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear All Data</span>
              </button>
            </div>
          </div>

          {/* Automated Tests Runner */}
          <div className="bg-[#0e1118]/90 border border-[#202738] rounded-3xl p-5 space-y-3 shadow-xl backdrop-blur-md">
            <div className="flex items-center justify-between pb-2 border-b border-[#1c2333]">
              <div className="flex items-center gap-2">
                <CheckCircle className="w-4 h-4 text-[#C6A45C]" />
                <h3 className="text-xs font-serif font-bold text-[#F2EBDD] uppercase tracking-wider">System Integrity &amp; Tests</h3>
              </div>
              <button
                onClick={handleRunInAppTests}
                className="px-2.5 py-1 bg-[#151a24] hover:bg-[#1c2330] border border-[#273248] rounded-lg text-xs font-serif font-medium text-[#C6A45C] flex items-center gap-1 transition"
              >
                <Play className="w-3 h-3" />
                <span>Run In-App Tests</span>
              </button>
            </div>

            <p className="text-xs text-[#8e95a5]">
              Verifies duration/repetition/fixed calculations, consumption charging, and signed balance integrity.
            </p>

            {testResults && (
              <div className="bg-[#090b10] p-3 rounded-xl border border-[#1c2333] text-xs font-mono space-y-1">
                <div className="flex items-center justify-between text-[#C6A45C] font-bold mb-1">
                  <span>Automated Verification</span>
                  <span>
                    {testResults.passed}/{testResults.total} Passed
                  </span>
                </div>
                {testResults.logs.map((log, idx) => (
                  <div
                    key={idx}
                    className={log.startsWith('✓') ? 'text-emerald-400/90' : 'text-rose-400'}
                  >
                    {log}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* ACTIVITY MODAL (CREATE / EDIT) */}
      {/* ========================================================================= */}
      {isActivityModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in duration-150"
        >
          <div className="w-full max-w-md bg-[#121c17] border border-[#21352a] rounded-3xl p-5 shadow-2xl text-slate-100 max-h-[90vh] overflow-y-auto space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-[#1c2e24]">
              <h3 className="text-sm font-semibold text-slate-100">
                {editingActivity ? `Edit ${editingActivity.name}` : 'Create New Activity Type'}
              </h3>
              <button onClick={() => setIsActivityModalOpen(false)} className="text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveActivityType} className="space-y-3 text-xs">
              <div>
                <label className="font-semibold text-slate-200 block mb-1">Activity Name</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Pull-ups, Jump Rope, Trail Run"
                  value={actName}
                  onChange={(e) => setActName(e.target.value)}
                  className="w-full h-10 bg-[#0e1712] border border-[#1d3025] rounded-xl px-3 text-slate-200 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="font-semibold text-slate-200 block mb-1">Category</label>
                <select
                  value={actCategory}
                  onChange={(e) => setActCategory(e.target.value)}
                  className="w-full h-10 bg-[#0e1712] border border-[#1d3025] rounded-xl px-3 text-slate-200 focus:outline-none focus:border-emerald-500"
                >
                  <option value="cardio">Cardio</option>
                  <option value="strength">Strength</option>
                  <option value="flexibility">Flexibility</option>
                  <option value="mindfulness">Mindfulness</option>
                  <option value="sports">Sports</option>
                  <option value="custom">Custom</option>
                </select>
              </div>

              <div>
                <label className="font-semibold text-slate-200 block mb-1">Karma Calculation Method</label>
                <div className="grid grid-cols-3 gap-2">
                  {(['duration', 'repetition', 'fixed'] as ActivityCalculationMethod[]).map((m) => (
                    <button
                      type="button"
                      key={m}
                      onClick={() => setActMethod(m)}
                      className={`py-2 text-center rounded-xl border capitalize transition ${
                        actMethod === m
                          ? 'bg-emerald-950 border-emerald-500 text-emerald-200 font-semibold'
                          : 'bg-[#15231c] border-[#22372b] text-slate-400'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              {/* DURATION CONFIG */}
              {actMethod === 'duration' && (
                <div className="p-3 bg-[#15241c] rounded-2xl border border-[#22382c] space-y-3">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <span className="text-[11px] text-slate-400 block mb-1">Karma Awarded</span>
                      <input
                        type="number"
                        min="1"
                        value={actPointsPerDuration}
                        onChange={(e) => setActPointsPerDuration(parseInt(e.target.value) || 1)}
                        className="w-full h-9 bg-[#0c1410] border border-[#233b2e] rounded-lg px-2 font-mono text-emerald-300 font-bold text-center"
                      />
                    </div>
                    <div>
                      <span className="text-[11px] text-slate-400 block mb-1">Per Time Interval (mins)</span>
                      <input
                        type="number"
                        min="1"
                        value={actDurationInterval}
                        onChange={(e) => setActDurationInterval(parseInt(e.target.value) || 1)}
                        className="w-full h-9 bg-[#0c1410] border border-[#233b2e] rounded-lg px-2 font-mono text-white text-center"
                      />
                    </div>
                  </div>

                  <div>
                    <span className="text-[11px] text-slate-400 block mb-1">Partial Interval Rounding</span>
                    <select
                      value={actDurationRounding}
                      onChange={(e) => setActDurationRounding(e.target.value as RoundingRule)}
                      className="w-full h-8 bg-[#0c1410] border border-[#233b2e] rounded-lg px-2 text-slate-200"
                    >
                      <option value="proportional">Proportional (exact fraction)</option>
                      <option value="round_down">Round Down (completed intervals only)</option>
                      <option value="round_nearest">Round to Nearest Interval</option>
                    </select>
                  </div>

                  <label className="flex items-center gap-2 cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={actHasIntensity}
                      onChange={(e) => setActHasIntensity(e.target.checked)}
                      className="rounded accent-emerald-500"
                    />
                    <span className="text-slate-300">Enable workout intensity multiplier</span>
                  </label>
                </div>
              )}

              {/* REPETITION CONFIG */}
              {actMethod === 'repetition' && (
                <div className="p-3 bg-[#15241c] rounded-2xl border border-[#22382c] space-y-3">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <span className="text-[11px] text-slate-400 block mb-1">Karma Awarded</span>
                      <input
                        type="number"
                        min="1"
                        value={actPointsPerRepetition}
                        onChange={(e) => setActPointsPerRepetition(parseInt(e.target.value) || 1)}
                        className="w-full h-9 bg-[#0c1410] border border-[#233b2e] rounded-lg px-2 font-mono text-emerald-300 font-bold text-center"
                      />
                    </div>
                    <div>
                      <span className="text-[11px] text-slate-400 block mb-1">Per Number of Reps</span>
                      <input
                        type="number"
                        min="1"
                        value={actRepetitionInterval}
                        onChange={(e) => setActRepetitionInterval(parseInt(e.target.value) || 1)}
                        className="w-full h-9 bg-[#0c1410] border border-[#233b2e] rounded-lg px-2 font-mono text-white text-center"
                      />
                    </div>
                  </div>

                  <div>
                    <span className="text-[11px] text-slate-400 block mb-1">Partial Repetitions Rounding</span>
                    <select
                      value={actRepetitionRounding}
                      onChange={(e) => setActRepetitionRounding(e.target.value as RoundingRule)}
                      className="w-full h-8 bg-[#0c1410] border border-[#233b2e] rounded-lg px-2 text-slate-200"
                    >
                      <option value="proportional">Proportional</option>
                      <option value="round_down">Round Down</option>
                      <option value="round_nearest">Round to Nearest</option>
                    </select>
                  </div>
                </div>
              )}

              {/* FIXED REWARD CONFIG */}
              {actMethod === 'fixed' && (
                <div className="p-3 bg-[#15241c] rounded-2xl border border-[#22382c] space-y-2">
                  <span className="text-[11px] text-slate-400 block">Fixed Reward Karma</span>
                  <input
                    type="number"
                    min="1"
                    value={actFixedPoints}
                    onChange={(e) => setActFixedPoints(parseInt(e.target.value) || 1)}
                    className="w-full h-9 bg-[#0c1410] border border-[#233b2e] rounded-lg px-2 font-mono text-emerald-300 font-bold text-center"
                  />
                  <p className="text-[10px] text-slate-400">
                    Awarded flat each time this activity is logged without requiring duration or repetitions.
                  </p>
                </div>
              )}

              {/* ACTIVITY-SPECIFIC STREAK MULTIPLIER CONFIG */}
              <div className="p-3 bg-[#15241c] rounded-2xl border border-[#22382c] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={actStreakEnabled}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setActStreakEnabled(checked);
                        setActFormError(null);
                        if (checked && actStreakThresholds.length === 0) {
                          setActStreakThresholds([
                            { id: 'st_8', minDaysText: '8', multiplierText: '1.2' },
                            { id: 'st_29', minDaysText: '29', multiplierText: '1.5' },
                          ]);
                        }
                      }}
                      className="rounded accent-emerald-500"
                    />
                    <span className="font-semibold text-slate-200 flex items-center gap-1.5">
                      <Flame className="w-3.5 h-3.5 text-[#C6A45C]" />
                      <span>Enable Streak Bonus</span>
                    </span>
                  </label>

                  {actStreakEnabled && (
                    <button
                      type="button"
                      onClick={() => {
                        setActFormError(null);
                        const maxMinDay = actStreakThresholds.reduce((max, t) => {
                          const parsed = parseInt(t.minDaysText.trim(), 10);
                          return Number.isFinite(parsed) && parsed > max ? parsed : max;
                        }, 0);
                        setActStreakThresholds((prev) => [
                          ...prev,
                          {
                            id: `st_${Date.now()}_${prev.length}`,
                            minDaysText: String(maxMinDay > 0 ? maxMinDay + 7 : 8),
                            multiplierText: '1.2',
                          },
                        ]);
                      }}
                      className="px-2.5 py-1 bg-[#1b3326] hover:bg-[#234131] border border-emerald-700/40 rounded-lg text-[11px] font-semibold text-emerald-300 flex items-center gap-1"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Add Tier</span>
                    </button>
                  )}
                </div>

                {!actStreakEnabled && actStreakThresholds.length > 0 && (
                  <p className="text-[10px] text-slate-400">
                    Streak tracking is disabled ({actStreakThresholds.length} saved tier
                    {actStreakThresholds.length === 1 ? '' : 's'} preserved).
                  </p>
                )}

                {actStreakEnabled && (
                  <div className="space-y-2 pt-1">
                    {actStreakThresholds.length === 0 ? (
                      <p className="text-[11px] text-amber-300/90 italic">
                        Add at least one threshold (Day &gt;= 1, Multiplier &gt;= 1.0x) to enable streak bonuses, or uncheck Enable Streak Bonus.
                      </p>
                    ) : (
                      <div className="space-y-1.5">
                        <div className="grid grid-cols-[1fr_1fr_auto] gap-2 text-[10px] uppercase tracking-wider text-slate-400 px-1">
                          <span>From Day (&gt;=)</span>
                          <span>Multiplier (x, min 1.0)</span>
                          <span className="w-7" />
                        </div>
                        {actStreakThresholds.map((tier, idx) => (
                          <div key={tier.id} className="grid grid-cols-[1fr_1fr_auto] gap-2 items-center">
                            <input
                              type="number"
                              inputMode="numeric"
                              min="1"
                              step="1"
                              value={tier.minDaysText}
                              onChange={(e) => {
                                setActFormError(null);
                                const raw = e.target.value;
                                setActStreakThresholds((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, minDaysText: raw } : row
                                  )
                                );
                              }}
                              onBlur={() => {
                                setActStreakThresholds((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, minDaysText: row.minDaysText.trim() } : row
                                  )
                                );
                              }}
                              aria-label={`Threshold ${idx + 1} minimum days`}
                              className="w-full h-8 bg-[#0c1410] border border-[#233b2e] rounded-lg px-2 font-mono text-white text-center"
                            />
                            <input
                              type="number"
                              inputMode="decimal"
                              min="1.0"
                              step="0.05"
                              value={tier.multiplierText}
                              onChange={(e) => {
                                setActFormError(null);
                                const raw = e.target.value;
                                setActStreakThresholds((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, multiplierText: raw } : row
                                  )
                                );
                              }}
                              onBlur={() => {
                                setActStreakThresholds((prev) =>
                                  prev.map((row, i) =>
                                    i === idx
                                      ? { ...row, multiplierText: row.multiplierText.trim() }
                                      : row
                                  )
                                );
                              }}
                              aria-label={`Threshold ${idx + 1} multiplier`}
                              className="w-full h-8 bg-[#0c1410] border border-[#233b2e] rounded-lg px-2 font-mono text-emerald-300 font-bold text-center"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                setActFormError(null);
                                setActStreakThresholds((prev) => prev.filter((_, i) => i !== idx));
                              }}
                              aria-label={`Delete threshold ${idx + 1}`}
                              className="w-7 h-8 flex items-center justify-center rounded-lg bg-rose-950/30 hover:bg-rose-950/60 border border-rose-800/30 text-rose-400"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                    <p className="text-[10px] text-slate-400 leading-relaxed">
                      Highest matching tier applies (no stacking, min 1.0x). Consecutive days advance at most once per calendar day; missing a day resets to Day 1.
                    </p>
                  </div>
                )}
              </div>

              {actFormError && (
                <p className="text-xs text-rose-300 bg-rose-950/50 border border-rose-700/50 rounded-xl p-2.5">
                  {actFormError}
                </p>
              )}

              <p className="text-[10px] text-slate-400 italic pt-1">
                Note: Updating settings applies to future activity logs. Historical transactions retain their original values.
              </p>

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsActivityModalOpen(false)}
                  className="flex-1 h-10 bg-[#17251f] hover:bg-[#1d3026] text-slate-300 font-medium rounded-xl"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 h-10 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold rounded-xl"
                >
                  Save Activity Type
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* CONSUMPTION MODAL (CREATE / EDIT) */}
      {/* ========================================================================= */}
      {isConsumptionModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in duration-150"
        >
          <div className="w-full max-w-md bg-[#121c17] border border-[#21352a] rounded-3xl p-5 shadow-2xl text-slate-100 max-h-[90vh] overflow-y-auto space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-[#1c2e24]">
              <h3 className="text-sm font-semibold text-slate-100">
                {editingConsumption ? `Edit ${editingConsumption.name}` : 'Create Consumption Type'}
              </h3>
              <button onClick={() => setIsConsumptionModalOpen(false)} className="text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveConsumptionType} className="space-y-3 text-xs">
              <div>
                <label className="font-semibold text-slate-200 block mb-1">Category Name</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Cigarettes, Craft Beer, Gaming, Takeaway"
                  value={cnsName}
                  onChange={(e) => setCnsName(e.target.value)}
                  className="w-full h-10 bg-[#0e1712] border border-[#1d3025] rounded-xl px-3 text-slate-200 focus:outline-none focus:border-amber-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="font-semibold text-slate-200 block mb-1">Unit of Consumption</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. cigarette, drink, hour, order"
                    value={cnsUnitName}
                    onChange={(e) => setCnsUnitName(e.target.value)}
                    className="w-full h-9 bg-[#0e1712] border border-[#1d3025] rounded-xl px-3 text-slate-200 focus:outline-none focus:border-amber-500"
                  />
                </div>

                <div>
                  <label className="font-semibold text-slate-200 block mb-1">Category Group</label>
                  <select
                    value={cnsCategory}
                    onChange={(e) => {
                      setCnsCategory(e.target.value);
                      setCnsFormError(null);
                    }}
                    className="w-full h-9 bg-[#0e1712] border border-[#1d3025] rounded-xl px-2 text-slate-200 focus:outline-none focus:border-amber-500"
                  >
                    <option value="smoking">Smoking</option>
                    <option value="alcohol">Alcohol</option>
                    <option value="digital">Digital / Screen</option>
                    <option value="food">Food &amp; Dining</option>
                    <option value="lifestyle">Lifestyle</option>
                    <option value="custom">Custom</option>
                  </select>
                </div>
              </div>

              {/* Mandatory Standard Drinks field (Alcohol category only) */}
              {cnsCategory === 'alcohol' && (
                <div className="p-3 bg-[#1d1418] rounded-2xl border border-[#C94750]/40 space-y-1.5">
                  <label
                    htmlFor="cns-standard-drinks-input"
                    className="font-semibold text-[#F2EBDD] flex items-center gap-1.5"
                  >
                    <Wine className="w-3.5 h-3.5 text-[#E77A56]" />
                    <span>Standard Drinks</span>
                    <span className="text-[#C94750]">*</span>
                  </label>
                  <input
                    id="cns-standard-drinks-input"
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0.01"
                    required
                    placeholder="e.g. 1 (Beer/Shot), 1.5, 6 (Bottle of Wine)"
                    value={cnsStandardDrinksText}
                    onChange={(e) => {
                      setCnsFormError(null);
                      setCnsStandardDrinksText(e.target.value);
                    }}
                    className="w-full h-9 bg-[#120b0e] border border-[#3a1d28] rounded-lg px-3 font-mono text-amber-300 font-bold focus:outline-none focus:border-[#E77A56]"
                  />
                  <p className="text-[10px] text-slate-400">
                    Standard drinks represented by 1 {cnsUnitName || 'unit'} (e.g. Beer = 1, Bottle of Wine = 6, Pint = 1.5). Does not alter Papa Karma.
                  </p>
                </div>
              )}

              <div>
                <label className="font-semibold text-slate-200 block mb-1">Charging Method</label>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { id: 'per_unit' as ConsumptionChargingMethod, label: 'Per Unit' },
                    { id: 'per_quantity' as ConsumptionChargingMethod, label: 'Per Quantity Interval' },
                    { id: 'per_interval' as ConsumptionChargingMethod, label: 'Per Time Interval' },
                    { id: 'fixed_cost' as ConsumptionChargingMethod, label: 'Fixed Cost' },
                  ].map((m) => (
                    <button
                      type="button"
                      key={m.id}
                      onClick={() => setCnsMethod(m.id)}
                      className={`py-2 text-center rounded-xl border text-[11px] transition ${
                        cnsMethod === m.id
                          ? 'bg-amber-950/70 border-amber-500 text-amber-200 font-semibold'
                          : 'bg-[#15231c] border-[#22372b] text-slate-400'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Method Pricing Fields */}
              {cnsMethod === 'per_unit' && (
                <div className="p-3 bg-[#17241d] rounded-2xl border border-[#233b2e] space-y-2">
                  <span className="text-[11px] text-slate-400 block">Karma Deducted Per Single {cnsUnitName}</span>
                  <input
                    type="number"
                    step="any"
                    min="0.1"
                    value={cnsPointsPerUnit}
                    onChange={(e) => setCnsPointsPerUnit(parseFloat(e.target.value) || 1)}
                    className="w-full h-9 bg-[#0c1410] border border-[#233b2e] rounded-lg px-2 font-mono text-amber-300 font-bold text-center"
                  />
                </div>
              )}

              {cnsMethod === 'per_quantity' && (
                <div className="p-3 bg-[#17241d] rounded-2xl border border-[#233b2e] space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <span className="text-[11px] text-slate-400 block mb-1">Karma Deducted</span>
                      <input
                        type="number"
                        step="any"
                        min="0.1"
                        value={cnsPointsPerQuantity}
                        onChange={(e) => setCnsPointsPerQuantity(parseFloat(e.target.value) || 1)}
                        className="w-full h-9 bg-[#0c1410] border border-[#233b2e] rounded-lg px-2 font-mono text-amber-300 font-bold text-center"
                      />
                    </div>
                    <div>
                      <span className="text-[11px] text-slate-400 block mb-1">Per Quantity</span>
                      <input
                        type="number"
                        step="any"
                        min="0.1"
                        value={cnsQuantityInterval}
                        onChange={(e) => setCnsQuantityInterval(parseFloat(e.target.value) || 1)}
                        className="w-full h-9 bg-[#0c1410] border border-[#233b2e] rounded-lg px-2 font-mono text-white text-center"
                      />
                    </div>
                  </div>
                </div>
              )}

              {cnsMethod === 'per_interval' && (
                <div className="p-3 bg-[#17241d] rounded-2xl border border-[#233b2e] space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <span className="text-[11px] text-slate-400 block mb-1">Karma Deducted</span>
                      <input
                        type="number"
                        step="any"
                        min="0.1"
                        value={cnsPointsPerTimeInterval}
                        onChange={(e) => setCnsPointsPerTimeInterval(parseFloat(e.target.value) || 1)}
                        className="w-full h-9 bg-[#0c1410] border border-[#233b2e] rounded-lg px-2 font-mono text-amber-300 font-bold text-center"
                      />
                    </div>
                    <div>
                      <span className="text-[11px] text-slate-400 block mb-1">Per Time Interval (mins)</span>
                      <input
                        type="number"
                        min="1"
                        value={cnsTimeIntervalMinutes}
                        onChange={(e) => setCnsTimeIntervalMinutes(parseInt(e.target.value) || 1)}
                        className="w-full h-9 bg-[#0c1410] border border-[#233b2e] rounded-lg px-2 font-mono text-white text-center"
                      />
                    </div>
                  </div>
                </div>
              )}

              {cnsMethod === 'fixed_cost' && (
                <div className="p-3 bg-[#17241d] rounded-2xl border border-[#233b2e] space-y-2">
                  <span className="text-[11px] text-slate-400 block">Fixed Karma Cost per Entry</span>
                  <input
                    type="number"
                    step="any"
                    min="0.1"
                    value={cnsFixedCost}
                    onChange={(e) => setCnsFixedCost(parseFloat(e.target.value) || 1)}
                    className="w-full h-9 bg-[#0c1410] border border-[#233b2e] rounded-lg px-2 font-mono text-amber-300 font-bold text-center"
                  />
                </div>
              )}

              {/* Personal Limits */}
              <div className="grid grid-cols-2 gap-2 pt-1 border-t border-[#1c2e24]">
                <div>
                  <span className="text-[11px] text-slate-400 block mb-1">Daily Limit (Optional)</span>
                  <input
                    type="number"
                    step="any"
                    placeholder="None"
                    value={cnsDailyLimit || ''}
                    onChange={(e) => setCnsDailyLimit(e.target.value ? parseFloat(e.target.value) : undefined)}
                    className="w-full h-9 bg-[#0c1410] border border-[#1d3025] rounded-xl px-2 font-mono text-xs text-white"
                  />
                </div>
                <div>
                  <span className="text-[11px] text-slate-400 block mb-1">Weekly Limit (Optional)</span>
                  <input
                    type="number"
                    step="any"
                    placeholder="None"
                    value={cnsWeeklyLimit || ''}
                    onChange={(e) => setCnsWeeklyLimit(e.target.value ? parseFloat(e.target.value) : undefined)}
                    className="w-full h-9 bg-[#0c1410] border border-[#1d3025] rounded-xl px-2 font-mono text-xs text-white"
                  />
                </div>
              </div>

              {/* Additional Context Flags */}
              <div className="space-y-1.5 pt-1 border-t border-[#1c2e24]">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cnsAllowDecimals}
                    onChange={(e) => setCnsAllowDecimals(e.target.checked)}
                    className="rounded accent-amber-500"
                  />
                  <span className="text-slate-300">Allow fractional &amp; decimal entries (e.g. 0.25, 0.5, 1.5)</span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cnsHasAlcohol}
                    onChange={(e) => setCnsHasAlcohol(e.target.checked)}
                    className="rounded accent-amber-500"
                  />
                  <span className="text-slate-300">Enable optional beverage volume (ml) &amp; ABV (%) fields</span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cnsHasBrand}
                    onChange={(e) => setCnsHasBrand(e.target.checked)}
                    className="rounded accent-amber-500"
                  />
                  <span className="text-slate-300">Enable brand / blend name field</span>
                </label>
              </div>

              {cnsFormError && (
                <p className="text-xs text-rose-300 bg-rose-950/50 border border-rose-700/50 rounded-xl p-2.5">
                  {cnsFormError}
                </p>
              )}

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsConsumptionModalOpen(false)}
                  className="flex-1 h-10 bg-[#17251f] hover:bg-[#1d3026] text-slate-300 font-medium rounded-xl"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 h-10 bg-amber-600 hover:bg-amber-500 text-white font-semibold rounded-xl"
                >
                  Save Consumption Type
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* IMPORT BACKUP MODAL */}
      {isImportModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in duration-150"
        >
          <div className="w-full max-w-md bg-[#121c17] border border-[#21352a] rounded-3xl p-5 shadow-2xl text-slate-100 max-h-[90vh] overflow-y-auto space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-100">Safe Backup Recovery</h3>
              <button
                type="button"
                onClick={() => setIsImportModalOpen(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <input
              type="file"
              accept=".json"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                setImportError(null);
                setImportPreview(null);
                const r = new FileReader();
                r.onload = (ev) => {
                  const txt = ev.target?.result as string;
                  setImportJsonText(txt);
                  const analyzed = analyzeBackupForImport(txt, {
                    activities,
                    consumptions,
                    transactions,
                  });
                  if (!analyzed.valid) {
                    setImportError(analyzed.error || 'Unrecognized backup file format.');
                    return;
                  }
                  setImportPreview(analyzed);
                };
                r.readAsText(file);
              }}
              className="w-full text-xs text-slate-400"
            />

            {importError && (
              <div className="p-3 bg-rose-950/40 border border-rose-700/50 rounded-xl text-xs text-rose-200">
                {importError}
              </div>
            )}

            {importPreview && (
              <div className="space-y-2.5 text-xs">
                <div className="p-3 bg-[#17251f] border border-[#233a2f] rounded-xl space-y-1.5">
                  <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#233a2f]">
                    <span
                      className={`font-semibold ${
                        importPreview.completeness === 'complete' ? 'text-emerald-300' : 'text-amber-300'
                      }`}
                    >
                      {importPreview.completenessLabel}
                    </span>
                    {importPreview.exportedAt && (
                      <span className="text-[10px] font-mono text-slate-400">
                        {new Date(importPreview.exportedAt).toLocaleDateString()}
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-x-3 gap-y-1 font-mono text-[11px] tabular-nums text-slate-200">
                    <div>Activities: {importPreview.activitiesCount}</div>
                    <div>Consumptions: {importPreview.consumptionsCount}</div>
                    <div>Ledger Txs: {importPreview.transactionsCount}</div>
                    <div>Receipts: {importPreview.receiptsCount}</div>
                    <div>
                      Disciplines:{' '}
                      {importPreview.hasExplicitActivityTypes
                        ? `${importPreview.activityTypesCount} (${importPreview.streakEnabledCount} streaks)`
                        : 'Not in file'}
                    </div>
                    <div>
                      Temptations:{' '}
                      {importPreview.hasExplicitConsumptionTypes
                        ? `${importPreview.consumptionTypesCount} (${importPreview.alcoholConfiguredCount} alc)`
                        : 'Not in file'}
                    </div>
                  </div>
                </div>

                {importPreview.warnings.length > 0 && (
                  <div className="p-2.5 bg-amber-950/30 border border-amber-700/40 rounded-xl text-[11px] text-amber-200 space-y-1">
                    {importPreview.warnings.map((w, idx) => (
                      <p key={idx}>· {w}</p>
                    ))}
                  </div>
                )}

                {importMode === 'replace' && importPreview.existingTotalRecordsCount > 0 ? (
                  <div className="p-2.5 bg-rose-950/35 border border-rose-700/45 rounded-xl text-[11px] text-rose-200 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    <span>
                      Replace mode overwrites all {importPreview.existingTotalRecordsCount} existing ledger records and applies all backup configurations atomically.
                    </span>
                  </div>
                ) : (
                  <div className="p-2.5 bg-emerald-950/30 border border-emerald-700/40 rounded-xl text-[11px] text-emerald-200">
                    {importMode === 'merge'
                      ? `Merge adds +${importPreview.mergeNewActivitiesCount} activities, +${importPreview.mergeNewConsumptionsCount} consumptions, +${importPreview.mergeNewTransactionsCount} txs (deduped) and restores custom configurations.`
                      : 'Replace restores an exact clean snapshot of ledger records & configurations.'}
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 text-xs">
              <button
                type="button"
                onClick={() => setImportMode('merge')}
                className={`p-2.5 rounded-xl border text-left ${
                  importMode === 'merge'
                    ? 'bg-emerald-950 border-emerald-500 text-emerald-200 font-semibold'
                    : 'bg-[#15231c] border-[#22372b] text-slate-400'
                }`}
              >
                <div>Merge</div>
                <div className="text-[10px] font-normal opacity-80">Add missing + configs</div>
              </button>
              <button
                type="button"
                onClick={() => setImportMode('replace')}
                className={`p-2.5 rounded-xl border text-left ${
                  importMode === 'replace'
                    ? 'bg-amber-950 border-amber-500 text-amber-200 font-semibold'
                    : 'bg-[#15231c] border-[#22372b] text-slate-400'
                }`}
              >
                <div>Replace</div>
                <div className="text-[10px] font-normal opacity-80">Clean full restore</div>
              </button>
            </div>

            <div className="flex items-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsImportModalOpen(false)}
                className="flex-1 h-10 bg-[#17251f] text-slate-300 rounded-xl text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!importPreview}
                onClick={async () => {
                  const res = await importBackupJSON(importJsonText, importMode);
                  if (res.success) {
                    setIsImportModalOpen(false);
                    showToast(res.message);
                  } else {
                    setImportError(res.message);
                  }
                }}
                className={`flex-1 h-10 rounded-xl text-xs font-semibold ${
                  importPreview ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-500'
                }`}
              >
                Confirm Import
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CLEAR CONFIRM MODAL */}
      {isClearConfirmOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in duration-150"
        >
          <div className="w-full max-w-sm bg-[#121c17] border border-[#21352a] rounded-2xl p-5 shadow-2xl text-slate-100 space-y-4">
            <h3 className="text-sm font-semibold text-rose-400 flex items-center gap-1.5">
              <Trash2 className="w-4 h-4" />
              <span>Clear All Data?</span>
            </h3>
            <p className="text-xs text-slate-300">
              Permanently clears all activity records, consumption entries, and transactions from local storage.
            </p>
            <div className="flex items-center gap-2 pt-2">
              <button
                onClick={() => setIsClearConfirmOpen(false)}
                className="flex-1 h-10 bg-[#17251f] text-slate-300 text-xs rounded-xl"
              >
                Cancel
              </button>
              <button
                onClick={async () => {
                  await clearAllData();
                  setIsClearConfirmOpen(false);
                }}
                className="flex-1 h-10 bg-rose-600 text-white text-xs font-semibold rounded-xl"
              >
                Clear Everything
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
