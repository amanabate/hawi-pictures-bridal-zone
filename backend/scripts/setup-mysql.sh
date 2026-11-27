#!/usr/bin/env bash
# One-time local database setup for the Laravel API.
#
# Creates the MySQL database + user from backend/.env (DB_DATABASE, DB_USERNAME,
# DB_PASSWORD), verifies the login, runs migrations + seeders, links public
# storage and installs the activity-log triggers. Safe to re-run.
#
# Usage (from anywhere):  bash backend/scripts/setup-mysql.sh
set -euo pipefail

cd "$(dirname "$0")/.."

env_value() { grep -E "^$1=" .env | tail -n1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//'; }

[ -f .env ] || { echo "backend/.env not found. Copy .env.example to .env first."; exit 1; }

DB=$(env_value DB_DATABASE)
USER=$(env_value DB_USERNAME)
PW=$(env_value DB_PASSWORD)

[ -n "$PW" ] || { echo "DB_PASSWORD is empty in backend/.env. Set one and re-run."; exit 1; }
case "$PW$DB$USER" in
  *"'"*|*'\'*) echo "Database name, user and password must not contain quotes or backslashes."; exit 1 ;;
esac

echo "==> Creating database '$DB' (+ '${DB}_test') and user '$USER' (sudo will ask for your password)"
sudo mysql <<SQL
CREATE DATABASE IF NOT EXISTS \`$DB\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE DATABASE IF NOT EXISTS \`${DB}_test\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS '$USER'@'localhost' IDENTIFIED BY '$PW';
ALTER USER '$USER'@'localhost' IDENTIFIED WITH caching_sha2_password BY '$PW';
GRANT ALL ON \`$DB\`.* TO '$USER'@'localhost';
GRANT ALL ON \`${DB}_test\`.* TO '$USER'@'localhost';
FLUSH PRIVILEGES;
SQL

echo "==> Checking the login from .env"
MYSQL_PWD="$PW" mysql -h 127.0.0.1 -u "$USER" -e "SELECT CURRENT_USER() AS connected_as;"

# Laravel prefers real environment variables over .env; make sure none override it.
unset DB_PASSWORD DB_USERNAME DB_DATABASE DB_HOST DB_PORT

echo "==> Migrating and seeding"
php artisan migrate --seed --force
[ -e public/storage ] || php artisan storage:link

echo "==> Installing activity-log immutability triggers"
sudo mysql "$DB" < database/sql/activity_log_triggers.sql

echo
echo "Done. Start the API with:  composer serve"
