/* Shared data shapes. Items are open objects on purpose: the legacy dashboard stores many optional fields
 * per initiative, tool and server. Tighten these as each page is ported. */
export type Id = string;
export interface Item { id: Id; _rev?: number; [k: string]: any }

export interface Initiative extends Item { name: string; track?: string; cap?: string; status?: string; stage?: number; prov?: { type?: string; capId?: string }[]; cons?: Id[]; reg?: any[]; flags?: any[]; tagged?: boolean }
export interface Capability extends Item { name: string; cat?: string; dom?: string; state?: string; mat?: string; common?: { by: string; at: string; tracks: string[]; n: number } | null }
export interface Tool extends Item { name: string; capId: Id; exposedAs?: ExposeKind; serverId?: Id; domains?: string[]; owner?: string }
export interface McpServer extends Item { name: string; exposedAs?: ExposeKind }
export type ExposeKind = 'MCP' | 'API' | 'Agent' | 'Library';

export interface HubRegistry { tools: Tool[]; servers: McpServer[]; decisions?: Item[]; [k: string]: any }
export interface HubState {
  P: Initiative[]; CAPS: Capability[]; TAX: Item[]; REG: HubRegistry;
  TYPE_INFO: Record<string, { dom?: string; in?: string; out?: string; _rev?: number }>;
  EVENTS: any[]; [k: string]: any;
}

export interface Perms { add: boolean; edit: boolean; delete: boolean }
export type Role = 'viewer' | 'user' | 'admin';
export interface Me { role: Role; name: string; perms: Perms; open?: boolean }
export interface StoredUser { id: string; name: string; keyHash: string; perms: Perms; disabled?: boolean; created: string; keyAt?: string; lastUsed?: string }
export type PublicUser = Omit<StoredUser, 'keyHash'>;
/** One line of the activity log. Entries are hash-chained: `hash` covers the entry and the previous hash, so editing or removing an earlier entry is detectable. */
export interface AuditEntry { n?: number; t: string; who: string; what: string; ids?: string[]; prev?: string; hash?: string }
export interface Finding { id: string; key: string; kind: string; severity: 'high' | 'warn' | 'info'; title: string; detail: string; refs: string[]; status: 'open' | 'acknowledged' | 'closed'; [k: string]: any }
export interface AgentState { findings: Finding[]; nextId: number; runs: number; lastRun: string; [k: string]: any }

/** Everything the service persists. */
/** A person's request for an access key. The requester is not verified; the admin decides. */
export interface AccessRequest { id: string; name: string; email: string; team: string; perms: Perms; reason: string; at: string; status: 'pending' | 'approved' | 'rejected'; decidedAt?: string; note?: string; userId?: string }
export interface HubData { rev: number; createdAt: string; state: HubState; agent: AgentState; users: StoredUser[]; audit: AuditEntry[]; auditBase?: string; accessReview?: { at: string; by: string }; accessRequests?: AccessRequest[]; settings?: { showTools?: boolean; trackOwners?: Record<string, { name?: string; email?: string; deputyName?: string; deputyEmail?: string }> }; sessionEpoch?: number; revokedUsers?: Record<string, number>; ssoPeople?: Record<string, { name: string; at: string }>; notifications?: { at: string; channel: 'teams' | 'jira'; kind: string; ref: string; text: string; state: 'sent' | 'failed' | 'not connected'; detail?: string }[] }

export type Collection = 'P' | 'CAPS' | 'tools' | 'servers' | 'TAX' | 'types' | 'decisions';
/** `bases` holds, for items being changed, the copy the saver started from. It lets the server merge by field instead of rejecting. */
export interface Patch { base?: number; up: Partial<Record<Collection, Item[]>>; del: Partial<Record<Collection, Id[]>>; bases?: Partial<Record<Collection, Record<Id, Item>>>; who?: string }
export type Need = 'add' | 'edit' | 'delete';
