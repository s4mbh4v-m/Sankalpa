/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Capacitor, registerPlugin } from '@capacitor/core';

export interface BackupLocationInfo {
  hasLocation: boolean;
  isAccessible: boolean;
  folderName?: string;
  providerLabel?: string;
  displayLabel?: string;
  treeUri?: string;
  invalidReason?: string;
}

export interface ChooseBackupLocationResult extends BackupLocationInfo {
  cancelled?: boolean;
}

export interface WriteBackupFileResult {
  success: boolean;
  fileName: string;
  fileUri: string;
  folderName: string;
  providerLabel?: string;
  displayLabel: string;
  byteSize: number;
}

export interface SankalpaBackupPluginType {
  getBackupLocation(): Promise<BackupLocationInfo>;
  chooseBackupLocation(): Promise<ChooseBackupLocationResult>;
  writeBackupFile(options: { fileName: string; content: string }): Promise<WriteBackupFileResult>;
  openOrShareBackupFile(options: { fileUri: string; mode?: 'share' | 'open' }): Promise<{ success: boolean }>;
}

export const SankalpaBackup = registerPlugin<SankalpaBackupPluginType>('SankalpaBackup');

export interface BackupExportOutcome {
  status: 'success' | 'cancelled' | 'error';
  fileName?: string;
  fileUri?: string;
  folderName?: string;
  providerLabel?: string;
  displayLabel?: string;
  byteSize?: number;
  exportedAt?: string;
  isWebFallback?: boolean;
  errorCode?: string;
  message: string;
}

export interface BackupEnvironmentAdapter {
  isNativeAndroid: () => boolean;
  plugin: SankalpaBackupPluginType;
  webDownload?: (fileName: string, content: string) => number;
}

/**
 * Formats a unique timestamped JSON backup filename:
 * Sankalpa_Backup_YYYY-MM-DD_HHMMSS.json
 */
export function formatBackupFilename(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const yyyy = date.getFullYear();
  const mm = pad(date.getMonth() + 1);
  const dd = pad(date.getDate());
  const hh = pad(date.getHours());
  const min = pad(date.getMinutes());
  const ss = pad(date.getSeconds());
  return `Sankalpa_Backup_${yyyy}-${mm}-${dd}_${hh}${min}${ss}.json`;
}

export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const defaultWebDownload = (fileName: string, content: string): number => {
  const blob = new Blob([content], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
  return blob.size;
};

const defaultAdapter: BackupEnvironmentAdapter = {
  isNativeAndroid: () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android',
  plugin: SankalpaBackup,
  webDownload: defaultWebDownload,
};

function extractPluginError(err: any): { code: string; message: string } {
  const code =
    (typeof err?.code === 'string' && err.code) ||
    (typeof err?.errorMessage === 'string' && err.errorMessage) ||
    'WRITE_FAILED';
  const message =
    (typeof err?.message === 'string' && err.message) ||
    'Backup export failed due to a storage or permission error.';
  return { code, message };
}

export function createBackupService(adapter: BackupEnvironmentAdapter = defaultAdapter) {
  return {
    isNativeAndroid(): boolean {
      return adapter.isNativeAndroid();
    },

    async getBackupLocation(): Promise<BackupLocationInfo> {
      if (!adapter.isNativeAndroid()) {
        return {
          hasLocation: false,
          isAccessible: false,
        };
      }
      try {
        return await adapter.plugin.getBackupLocation();
      } catch (err: any) {
        const { code, message } = extractPluginError(err);
        return {
          hasLocation: false,
          isAccessible: false,
          invalidReason: code || message,
        };
      }
    },

    async chooseBackupLocation(): Promise<ChooseBackupLocationResult> {
      if (!adapter.isNativeAndroid()) {
        return {
          cancelled: true,
          hasLocation: false,
          isAccessible: false,
        };
      }
      return await adapter.plugin.chooseBackupLocation();
    },

    async exportBackup(
      jsonContent: string,
      options?: { date?: Date }
    ): Promise<BackupExportOutcome> {
      if (!jsonContent || jsonContent.trim().length === 0) {
        return {
          status: 'error',
          errorCode: 'EMPTY_PAYLOAD',
          message: 'Backup payload is empty and cannot be exported.',
        };
      }

      const fileName = formatBackupFilename(options?.date || new Date());

      if (!adapter.isNativeAndroid()) {
        try {
          const byteSize = adapter.webDownload ? adapter.webDownload(fileName, jsonContent) : new TextEncoder().encode(jsonContent).length;
          if (!byteSize || byteSize <= 0) {
            return {
              status: 'error',
              errorCode: 'VERIFICATION_FAILED',
              message: 'Generated backup file was empty.',
            };
          }
          return {
            status: 'success',
            fileName,
            folderName: 'Browser Downloads',
            providerLabel: 'Web Browser',
            displayLabel: 'Browser Downloads',
            byteSize,
            exportedAt: new Date().toISOString(),
            isWebFallback: true,
            message: `Downloaded ${fileName} (${formatByteSize(byteSize)}).`,
          };
        } catch (err: any) {
          return {
            status: 'error',
            errorCode: 'WEB_DOWNLOAD_FAILED',
            message: err?.message || 'Browser backup download failed.',
          };
        }
      }

      // Native Android SAF flow
      try {
        let location = await adapter.plugin.getBackupLocation();
        if (!location.hasLocation || !location.isAccessible) {
          const picked = await adapter.plugin.chooseBackupLocation();
          if (picked.cancelled || !picked.hasLocation || !picked.isAccessible) {
            return {
              status: 'cancelled',
              message: 'Backup cancelled — no destination folder was selected.',
            };
          }
          location = picked;
        }

        const writeResult = await adapter.plugin.writeBackupFile({
          fileName,
          content: jsonContent,
        });

        if (!writeResult || !writeResult.success || !writeResult.byteSize || writeResult.byteSize <= 0 || !writeResult.fileUri) {
          return {
            status: 'error',
            errorCode: 'VERIFICATION_FAILED',
            message: 'Backup write could not be verified as a non-empty file.',
          };
        }

        return {
          status: 'success',
          fileName: writeResult.fileName || fileName,
          fileUri: writeResult.fileUri,
          folderName: writeResult.folderName || location.folderName,
          providerLabel: writeResult.providerLabel || location.providerLabel,
          displayLabel: writeResult.displayLabel || location.displayLabel || location.folderName,
          byteSize: writeResult.byteSize,
          exportedAt: new Date().toISOString(),
          isWebFallback: false,
          message: `Saved ${writeResult.fileName || fileName} (${formatByteSize(writeResult.byteSize)}) to ${writeResult.displayLabel || writeResult.folderName}.`,
        };
      } catch (err: any) {
        const { code, message } = extractPluginError(err);
        return {
          status: 'error',
          errorCode: code,
          message,
        };
      }
    },

    async openOrShareBackup(fileUri: string, mode: 'share' | 'open' = 'share'): Promise<{ success: boolean; error?: string }> {
      if (!adapter.isNativeAndroid()) {
        return { success: false, error: 'Native share is only available on Android.' };
      }
      try {
        await adapter.plugin.openOrShareBackupFile({ fileUri, mode });
        return { success: true };
      } catch (err: any) {
        const { message } = extractPluginError(err);
        return { success: false, error: message };
      }
    },
  };
}

export const backupService = createBackupService();
