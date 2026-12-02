import type { HubData } from '../core.ts';

/** Where the Hub keeps its data. Every adapter loads and saves the whole HubData document; adapters that use
 * rows write only what changed. All methods are async so a networked database can be used. */
export interface Storage {
  readonly kind: 'sqlite' | 'postgres' | 'json';
  /** Returns null on a first start with nothing stored. */
  load(): Promise<HubData | null>;
  save(data: HubData): Promise<void>;
  /** Storage facts for health checks. lastBackupAt is an ISO time, or '' when none or not applicable. */
  status(): Promise<{ lastBackupAt: string }>;
  close(): Promise<void>;
}
