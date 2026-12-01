/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ConsumptionRecord, ConsumptionTypeConfig } from '../types';
import { roundTo2 } from '../engine/pointsEngine';

export interface AlcoholConfigStatus {
  unconfiguredConfigs: ConsumptionTypeConfig[];
  configuredConfigs: ConsumptionTypeConfig[];
}

export function getAlcoholConfigStatus(
  consumptionTypes: ConsumptionTypeConfig[]
): AlcoholConfigStatus {
  const alcoholConfigs = consumptionTypes.filter(
    (c) => c.category === 'alcohol' || c.id === 'alcohol'
  );
  const unconfiguredConfigs: ConsumptionTypeConfig[] = [];
  const configuredConfigs: ConsumptionTypeConfig[] = [];

  for (const cfg of alcoholConfigs) {
    if (
      typeof cfg.standardDrinksPerUnit === 'number' &&
      Number.isFinite(cfg.standardDrinksPerUnit) &&
      cfg.standardDrinksPerUnit > 0
    ) {
      configuredConfigs.push(cfg);
    } else {
      unconfiguredConfigs.push(cfg);
    }
  }

  return { unconfiguredConfigs, configuredConfigs };
}

export function isAlcoholConsumptionRecord(
  record: ConsumptionRecord,
  alcoholTypeIds: Set<string>
): boolean {
  return (
    record.typeId === 'alcohol' ||
    record.category === 'alcohol' ||
    alcoholTypeIds.has(record.typeId)
  );
}

export interface AlcoholDayBucketSummary {
  alcoholUnits: number;
  alcoholVolume: number;
  alcoholLogCount: number;
  trackedAlcoholLogs: number;
  untrackedAlcoholLogs: number;
}

export function summarizeAlcoholRecordIntoBucket(
  bucket: AlcoholDayBucketSummary,
  record: ConsumptionRecord
): void {
  bucket.alcoholLogCount += 1;

  if (typeof record.standardUnits === 'number' && Number.isFinite(record.standardUnits)) {
    bucket.alcoholUnits = roundTo2(bucket.alcoholUnits + record.standardUnits);
    bucket.trackedAlcoholLogs += 1;
  } else {
    bucket.untrackedAlcoholLogs += 1;
  }

  if (typeof record.volumeMl === 'number' && Number.isFinite(record.volumeMl) && record.volumeMl > 0) {
    bucket.alcoholVolume += record.volumeMl * record.quantity;
  }
}
