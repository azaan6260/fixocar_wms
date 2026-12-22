import schemaSql from '../../schema.sql?raw';

/**
 * Supabase SQL Schema Exporter
 * Single source of truth: re-exports the root schema.sql directly so schema docs never drift.
 */
export const SUPABASE_SQL_SCHEMA = schemaSql;
