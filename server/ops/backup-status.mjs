import { readFile } from 'node:fs/promises';
import path from 'node:path';

export async function readBackupState(directory) {
  try {
    return JSON.parse(await readFile(path.join(directory, 'backup-status.json'), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw error;
  }
}

export const backupStatusFile = 'backup-status.json';
export const stages = { createdAt: 192, verifiedAt: 192 };

export function staleBackupStages(state, now = Date.now()) {
  return Object.entries(stages).filter(([field, hours]) => {
    const age = now - Date.parse(state[field]);
    return !Number.isFinite(age) || age < 0 || age > hours * 3600000;
  }).map(([field]) => field);
}

export function weeklyBackupDue(state, now = Date.now()) {
  const age = now - Date.parse(state.createdAt);
  return !state.filename?.endsWith('.zip') || !Number.isFinite(age) || age < 0 || age >= 7 * 24 * 3600000;
}
