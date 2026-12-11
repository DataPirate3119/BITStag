/**
 * The newest migration this build of the app needs. A unit test checks it
 * matches the newest file in supabase/migrations, and /api/health compares it
 * with the database, so a deploy that is ahead of its database is caught.
 */
export const EXPECTED_SCHEMA_VERSION = "20261221000100";
