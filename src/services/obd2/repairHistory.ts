import { db } from '../../lib/db';
import type { PendingSyncItem } from '../../types/job';

export interface ObdRepairHistoryDatabasePort {
  isOpen: () => boolean;
  open: () => Promise<unknown>;
  archivedJobs: {
    where: (index: string) => {
      anyOf: (values: Array<'repair_note' | 'invoice'>) => {
        toArray: () => Promise<PendingSyncItem[]>;
      };
    };
  };
}

/** Read aged, locally archived repair notes and invoices for this device's vehicle-history view. */
export async function listArchivedRepairHistory(
  database: ObdRepairHistoryDatabasePort | null = db,
): Promise<PendingSyncItem[]> {
  if (!database) return [];
  if (!database.isOpen()) await database.open();
  return database.archivedJobs
    .where('type')
    .anyOf(['repair_note', 'invoice'])
    .toArray();
}
