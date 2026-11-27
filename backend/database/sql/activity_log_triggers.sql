-- Makes activity_log append-only at the database level.
-- The app user normally lacks the SUPER privilege MySQL requires for triggers
-- when binary logging is on, so apply this once as an administrator:
--   sudo mysql hawi < database/sql/activity_log_triggers.sql
DROP TRIGGER IF EXISTS trg_activity_log_no_update;
DROP TRIGGER IF EXISTS trg_activity_log_no_delete;

CREATE TRIGGER trg_activity_log_no_update BEFORE UPDATE ON activity_log
FOR EACH ROW SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'activity_log is immutable. Updates and deletions are forbidden.';

CREATE TRIGGER trg_activity_log_no_delete BEFORE DELETE ON activity_log
FOR EACH ROW SIGNAL SQLSTATE '45000'
SET MESSAGE_TEXT = 'activity_log is immutable. Updates and deletions are forbidden.';
