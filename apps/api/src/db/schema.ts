import type { CounterName, Envelope, KdfParams, RememberDevice } from '@terafolio/shared';
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  customType,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

export const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return 'bytea';
  },
});

export const users = pgTable('users', {
  id: uuid('id').primaryKey(),
  email: text('email').notNull().unique(),
  emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
  authHash: text('auth_hash').notNull(),
  kdfSalt: bytea('kdf_salt').notNull(),
  kdfParams: jsonb('kdf_params').$type<KdfParams>().notNull(),
  wrappedDekPassword: jsonb('wrapped_dek_password').$type<Envelope>().notNull(),
  wrappedDekRecovery: jsonb('wrapped_dek_recovery').$type<Envelope>(),
  recoverySalt: bytea('recovery_salt'),
  recoverySetAt: timestamp('recovery_set_at', { withTimezone: true }),
  keyVersion: smallint('key_version').notNull().default(1),
  dekProofHash: bytea('dek_proof_hash').notNull(),
  totpSecretEnc: bytea('totp_secret_enc'),
  totpPendingEnc: bytea('totp_pending_enc'),
  totpEnabledAt: timestamp('totp_enabled_at', { withTimezone: true }),
  // Only an explicit choice during the first email verification permits password-only login.
  passwordOnly: boolean('password_only').notNull().default(false),
  totpLastCounter: bigint('totp_last_counter', { mode: 'number' }),
  lastSeq: bigint('last_seq', { mode: 'number' }).notNull().default(0),
  storageBytes: bigint('storage_bytes', { mode: 'number' }).notNull().default(0),
  disabledAt: timestamp('disabled_at', { withTimezone: true }),
  /** Latest authenticated contact from full sessions already removed by maintenance. */
  lastSessionAt: timestamp('last_session_at', { withTimezone: true }),
  loginCount: bigint('login_count', { mode: 'number' }).notNull().default(0),
  visibleMs: bigint('visible_ms', { mode: 'number' }).notNull().default(0),
  /** Calendar bounds for deduplicating anonymous totals. No page or visit history. */
  firstVisibleDay: date('first_visible_day'),
  lastVisibleDay: date('last_visible_day'),
  /** Versiunea documentelor legale acceptate în mod expres și momentul acceptării (dovada). */
  termsVersion: text('terms_version'),
  termsAcceptedAt: timestamp('terms_accepted_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const totpBackupCodes = pgTable('totp_backup_codes', {
  id: uuid('id').primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  codeHash: bytea('code_hash').notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
});

export const sessions = pgTable(
  'sessions',
  {
    id: bytea('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    stage: text('stage').$type<'onboarding' | 'full'>().notNull(),
    rememberDevice: text('remember_device').$type<RememberDevice>(),
    adminVerifiedAt: timestamp('admin_verified_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull(),
    idleExpiresAt: timestamp('idle_expires_at', { withTimezone: true }).notNull(),
    absoluteExpiresAt: timestamp('absolute_expires_at', { withTimezone: true }).notNull(),
    ipTrunc: text('ip_trunc').notNull(),
    userAgent: text('user_agent').notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (table) => [check('sessions_stage_check', sql`${table.stage} in ('onboarding', 'full')`)],
);

export const emailCodes = pgTable(
  'email_codes',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    purpose: text('purpose')
      .$type<'verify' | 'recovery' | 'device_reset' | 'totp_lost'>()
      .notNull(),
    codeHash: bytea('code_hash').notNull(),
    attempts: smallint('attempts').notNull().default(0),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    usedAt: timestamp('used_at', { withTimezone: true }),
    requestId: uuid('request_id'),
  },
  (table) => [
    check(
      'email_codes_purpose_check',
      sql`${table.purpose} in ('verify', 'recovery', 'device_reset', 'totp_lost')`,
    ),
  ],
);

export const records = pgTable(
  'records',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    id: uuid('id').notNull(),
    seq: bigint('seq', { mode: 'number' }).notNull(),
    envelope: jsonb('envelope').$type<Envelope | null>(),
    deleted: boolean('deleted').notNull().default(false),
    size: integer('size').notNull().default(0),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.id] }),
    index('records_user_seq_idx').on(table.userId, table.seq),
  ],
);

// The linked record is opaque. The API can verify its owner and liveness but
// cannot distinguish dossier data from other kinds of encrypted records.
export const portals = pgTable(
  'patient_portals',
  {
    userId: uuid('user_id').notNull(),
    recordId: uuid('record_id').notNull(),
    locator: text('locator').notNull().unique(),
    proofHash: bytea('proof_hash').notNull(),
    wrap: jsonb('wrap').$type<Envelope>().notNull(),
    page: jsonb('page').$type<Envelope>().notNull(),
    reply: jsonb('reply').$type<Envelope>(),
    revision: integer('revision').notNull().default(1),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.recordId] }),
    foreignKey({
      columns: [table.userId, table.recordId],
      foreignColumns: [records.userId, records.id],
    }).onDelete('cascade'),
    index('patient_portals_expiry_idx').on(table.userId, table.expiresAt),
    check('patient_portals_locator', sql`${table.locator} ~ '^[A-Za-z0-9_-]{43}$'`),
    check('patient_portals_proof', sql`octet_length(${table.proofHash}) = 32`),
    check('patient_portals_revision', sql`${table.revision} > 0`),
    check('patient_portals_wrap', sql`octet_length(${table.wrap}->>'ct') between 22 and 2048`),
    check('patient_portals_page', sql`octet_length(${table.page}->>'ct') between 22 and 65536`),
    check('patient_portals_reply', sql`octet_length(${table.reply}->>'ct') between 22 and 32768`),
  ],
);

export const auditEvents = pgTable('audit_events', {
  id: uuid('id').primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  type: text('type').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  ipTrunc: text('ip_trunc').notNull(),
  userAgent: text('user_agent').notNull(),
});

export const totpResetRequests = pgTable('totp_reset_requests', {
  id: uuid('id').primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  requestedAt: timestamp('requested_at', { withTimezone: true }).notNull(),
  effectiveAt: timestamp('effective_at', { withTimezone: true }).notNull(),
  reminder3At: timestamp('reminder3_at', { withTimezone: true }),
  reminder6At: timestamp('reminder6_at', { withTimezone: true }),
  cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
  completedAt: timestamp('completed_at', { withTimezone: true }),
});

export const rateLimits = pgTable('rate_limits', {
  key: text('key').primaryKey(),
  windowStart: timestamp('window_start', { withTimezone: true }).notNull(),
  count: integer('count').notNull(),
});

export const counters = pgTable(
  'counters',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').$type<CounterName>().notNull(),
    value: integer('value').notNull().default(0),
    allocationId: uuid('allocation_id'),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.name] }),
    check('counters_name_check', sql`${table.name} in ('client', 'protocol', 'receipt')`),
  ],
);

export const blobs = pgTable(
  'blobs',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    id: uuid('id').notNull(),
    ciphertext: bytea('ciphertext').notNull(),
    iv: bytea('iv').notNull(),
    size: integer('size').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.id] })],
);

/**
 * Tombstones for session token hashes of deleted accounts, so other devices learn
 * „account_deleted” instead of a generic 401. No user id, no email: nothing links back.
 */
export const deletedSessions = pgTable('deleted_sessions', {
  id: bytea('id').primaryKey(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
});

export const siteTotals = pgTable(
  'site_totals',
  {
    day: date('day').notNull(),
    metric: text('metric').notNull(),
    total: bigint('total', { mode: 'number' }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.day, table.metric] })],
);

export const flowHistory = pgTable('site_flow_history', {
  metric: text('metric').primaryKey(),
  total: bigint('total', { mode: 'number' }).notNull(),
});

// Single deployment-wide row. No individual assignments or exposure log.
export const siteExperiments = pgTable(
  'site_experiments',
  {
    id: smallint('id').primaryKey(),
    revision: integer('revision').notNull(),
    feedbackPercent: smallint('feedback_percent').notNull(),
    lineChart: boolean('line_chart').notNull(),
  },
  (table) => [
    check('site_experiments_singleton', sql`${table.id} = 1`),
    check('site_experiments_revision', sql`${table.revision} > 0`),
    check('site_experiments_percent', sql`${table.feedbackPercent} between 0 and 100`),
  ],
);
