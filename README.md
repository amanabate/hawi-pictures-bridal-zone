# Hawi Pictures & Bridal Zone

Wedding photography, bridal salon and Aadaa cultural wear studio in Addis Ababa, Ethiopia.
Public website with online booking, plus a studio admin dashboard (bookings, packages,
gallery, activity log, reports). Trilingual: Afaan Oromoo, English, Amharic.

## Architecture

| Component | Technology |
|---|---|
| Frontend | React 19 + TypeScript, Vite 8, React Router 7, Tailwind CSS 4 (`frontend/`) |
| Backend | PHP 8.5, Laravel 13 (`backend/`) |
| Database | MySQL 8 |
| ORM | Laravel Eloquent |
| Auth | Laravel Sanctum bearer tokens (12-hour expiry) |

The browser only talks to the frontend origin. `/api/*` and uploaded files under `/storage/*`
are proxied to Laravel (Vite dev/preview proxy locally; your web server in production).

```
frontend/   React app: src/ (entry, routes, layouts, pages), components/, lib/ (API client + stores), constants/, locales/
backend/    Laravel API: app/ (controllers, services, models), database/ (migrations, seeders, seed data), tests/
```

## Local setup

Requirements: PHP 8.3+ (8.5 used) with `pdo_mysql mbstring xml curl zip bcmath gd intl`, Composer,
MySQL 8, Node.js 20.19+ (or 22.12+) with npm.

### 1. Database

```bash
sudo mysql -e "CREATE DATABASE hawi CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'hawi'@'localhost' IDENTIFIED BY 'choose-a-password';
GRANT ALL ON hawi.* TO 'hawi'@'localhost'; FLUSH PRIVILEGES;"
```

### 2. Backend

```bash
cd backend
composer install
cp .env.example .env            # set DB_PASSWORD (and DB_HOST/PORT if different)
php artisan key:generate
php artisan migrate --seed      # schema + packages, services, gallery, settings, reviews, admin accounts
php artisan storage:link
sudo mysql hawi < database/sql/activity_log_triggers.sql   # once: makes the audit log append-only in MySQL
composer serve                  # API on http://127.0.0.1:8000 (12 MB upload limit)
php artisan schedule:work       # separate terminal: expires stale booking holds every 15 minutes
```

The trigger step is separate because MySQL requires the SUPER privilege to create triggers when
binary logging is on; the migration creates them itself when the app user is allowed to, and the
application refuses audit-log edits either way.

### 3. Frontend

```bash
cd frontend
npm install
npm run dev                     # http://127.0.0.1:3000, proxies /api and /storage to BACKEND_URL
```

`BACKEND_URL` (default `http://127.0.0.1:8000`) can be set in `frontend/.env.local`.

### Shortcuts from the project root

The root `package.json` forwards commands, so these work from the top folder:

| Command | Does |
|---|---|
| `npm install` | Installs the frontend packages |
| `npm run dev` | Frontend dev server on http://127.0.0.1:3000 |
| `npm run api` | Laravel API on http://127.0.0.1:8000 (`composer serve`) |
| `npm run schedule` | Booking-hold expiry scheduler (`php artisan schedule:work`) |
| `npm run build` / `npm run lint` | Frontend production build / lint |
| `npm test` | Backend test suite |

Run `npm run api` and `npm run dev` in two terminals.

### Admin sign-in

Seeded accounts (local environment, unless `ADMIN_*_PASSWORD` is set in `backend/.env` before seeding):

| Username / email / phone | Password | Role |
|---|---|---|
| `admin` / `admin@hawipictures.com` / `0988018016` | `admin123` | Studio Owner |
| `receptionist` / `reception@hawipictures.com` / `0914878007` | `reception123` | Receptionist |

Outside the local environment, seeding generates random passwords and prints them once. Change
local passwords before going live.

`HAWI_DEMO_MODE=true` also seeds sample bookings and enables "Reset demo bookings" in the dashboard.
Never enable it on a live studio: the reset deletes all bookings.

## Roles

Logins are `owner`, `receptionist` or `staff`. An employee's login follows their job in My Employees:
receptionists get `receptionist`; camera men, makeup artists and cleaners get `staff` and use the employee portal.

| Sidebar | Pages |
|---|---|
| Owner | Dashboard, Bookings, Calendar, Customers, Assignments, Finance & Reports, Packages, Gallery, Activity Log, My Employees, Stock Management, Notifications, Settings |
| Receptionist | Dashboard, Customers, Bookings, Calendar, Payments, Notifications, My Salary |
| Camera Man | Dashboard, My Assigned, Notifications, My Salary |
| Makeup Artist | Dashboard, My Bookings, Notifications, My Salary |
| Cleaner | Dashboard, Notifications, My Salary |

Everyone reaches Profile & Password from the card at the bottom of the sidebar.

| Action | Owner | Receptionist | Camera man / makeup artist | Cleaner |
|---|---|---|---|---|
| Customers: register, search, update contact, booking history | ✓ | ✓ | | |
| Bookings: create, confirm, reject, cancel, reschedule, edit details, assign team | ✓ | ✓ | | |
| Record customer payments and refunds | ✓ | when the owner allows (Settings → Staff permissions) | | |
| Customer payment ledger (price, deposit, balance, history) | ✓ | ✓ | | |
| Own assignments: customer, contact, date, place, requirements; start / mark completed | | | ✓ (own only) | |
| Assignment tracking (who did what, when) | ✓ | | | |
| Own salary (read-only) | | ✓ | ✓ | ✓ |
| Own notifications | ✓ | ✓ | ✓ | ✓ |
| Send announcements / work instructions | ✓ | | | |
| Stock Management (products, purchases, usage, suppliers, history, reports) | ✓ | | | |
| Report products used (waits for the owner's approval) | | ✓ | ✓ | ✓ |
| Delete bookings, packages, gallery, Finance & Reports, Activity Log, My Employees, salaries | ✓ | | | |
| Change studio phone numbers and deposit accounts (Settings) | ✓ | | | |

All rules are enforced by the API; hiding a sidebar link is only the visible half.

## API

Responses use `{ "success": true, "data": ... }`, or
`{ "success": false, "error": { "code", "messageKey", "message" } }` on failure.

Public:

| Method | Path | Notes |
|---|---|---|
| GET | `/api/server-date` | Current date/time in Africa/Addis_Ababa |
| GET | `/api/public/packages` | Active packages |
| GET | `/api/public/services` | Visible services |
| GET | `/api/public/gallery?category=` | Visible gallery items |
| GET | `/api/public/settings/public` | Phone numbers, deposit accounts, social links, address, hours, policies |
| POST | `/api/public/bookings` | Multipart (optional JPG/PNG/WEBP screenshot, max 10 MB) or JSON; 5/min per IP and per phone |
| GET | `/api/public/availability?month=YYYY-MM` | Per-day booked count and status (available / full / closed); no customer data |
| GET | `/api/public/bookings/check?code=&phone=` | Booking status (code and phone must both match) |
| GET, POST | `/api/public/reviews` | Approved reviews; new reviews wait for moderation |
| GET | `/api/admin/settings` | Booking policies (read by the booking form) |

Admin (send `Authorization: Bearer <token>`):

| Method | Path |
|---|---|
| POST | `/api/admin/login` (`identifier`, `password`), `/api/admin/auth` (PIN, disabled unless `ADMIN_*_PIN` set), `/api/admin/logout` |
| GET | `/api/admin/me` |
| GET, POST | `/api/admin/bookings` |
| PATCH, DELETE | `/api/admin/bookings/{id}` (`action`: confirm, reject, cancel, reschedule, record_balance, assign_staff (`employeeIds`), update_details, mark_notified, admin_notes, mark_completed) |
| GET, POST, PATCH | `/api/admin/customers`, `/api/admin/customers/{id}` (owner + receptionist) |
| GET | `/api/admin/assignments` (`status`, `employeeId`, `role`, `search`; summary and per-employee history; owner + receptionist) |
| GET | `/api/admin/me/dashboard`, `/api/admin/me/salary?month=YYYY-MM`, `/api/admin/me/assignments`; PATCH `/api/admin/me/assignments/{id}` (`status`: in_progress / completed, `note`) — own data only |
| GET, POST | `/api/admin/notifications`, `…/unread-count`, `…/{id}/read`, `…/read-all` (own); POST `/api/admin/announcements` (owner) |
| GET, PUT | `/api/admin/staff-permissions` (PUT owner) |
| GET | `/api/admin/stock/overview`, `/api/admin/stock/meta`; PUT `/api/admin/stock/settings` (expiry alert days) — owner |
| POST, PATCH | `/api/admin/stock/categories[/{id}]`, `/api/admin/stock/units[/{id}]` — owner |
| GET, POST, PATCH | `/api/admin/stock/products[/{id}]` (`search`, `categoryId`, `stockStatus`, `status`); POST `/api/admin/stock/products/{id}/adjust` (`type`: adjustment / return / damaged / expired) — owner |
| GET, POST | `/api/admin/stock/purchases[/{id}]` (several products per invoice, `requestId` against double submits) — owner |
| GET, POST | `/api/admin/stock/usages`; POST `…/{id}/approve`, `…/{id}/reject` — owner |
| GET, POST, PATCH | `/api/admin/stock/suppliers[/{id}]` (with purchase history and totals) — owner |
| GET | `/api/admin/stock/movements`; POST `/api/admin/stock/movements/{id}/reverse` — owner |
| GET | `/api/admin/stock/reports?type=inventory\|low_stock\|out_of_stock\|purchases\|usage\|employee_usage\|supplier_purchases\|expiring\|valuation` (`productId`, `categoryId`, `employeeId`, `supplierId`, `from`, `to`, `export=csv`) — owner |
| GET, POST | `/api/admin/me/stock/products`, `/api/admin/me/stock/usages` (employees: report own usage, see own reports) |
| GET | `/api/admin/bookings/{id}/screenshot` (15-minute signed link) |
| POST | `/api/admin/bookings/expire`, `/api/admin/bookings/reset-demo` |
| GET, POST, PATCH | `/api/admin/packages`; PATCH, DELETE `/api/admin/packages/{id}` |
| GET, POST, PATCH | `/api/admin/gallery`; PATCH `/api/admin/gallery/{id}` |
| GET | `/api/admin/activity-log`, `/api/admin/reports` (`?export=csv`) |
| GET | `/api/admin/finance` (revenue today / week / month / year, history, by method, awaiting, to collect) |
| GET | `/api/admin/finance/payments?tab=pending\|completed` (`search`, `state`, `bookingStatus`, `method`, `from`, `to`, `page`, `perPage` 10/25/50): bookings classified from their payments — received < price → pending, received ≥ price → completed |
| GET, PUT, POST, DELETE | `/api/admin/schedule`, `/api/admin/schedule/limit` (owner), `/api/admin/schedule/closed-dates[/{date}]`, `/api/admin/schedule/day-limits/{date}` (owner) |
| PUT | `/api/admin/settings` (booking policies), `/api/admin/studio-contact` (phone numbers and deposit accounts; owner) |
| GET, POST, PATCH | `/api/admin/employees`, `/api/admin/employees/{id}`, `/api/admin/employees/{id}/salary`, `/api/admin/employees/{id}/salary-month?month=YYYY-MM`, `/api/admin/employees/stats` (owner) |
| GET | `/api/admin/employees/directory` (`bookingId` or `date`+`period`: who is busy then; owner + receptionist) |
| GET, POST | `/api/admin/salaries?month=YYYY-MM` (opens the month), `/api/admin/salaries/{salaryMonth}/transactions` (owner) |
| GET, POST | `/api/admin/employee-invitations`, `…/{id}/resend`, `…/{id}/revoke` (owner); public `/api/public/invitations/{token}` and `…/accept` |
| GET, POST | `/api/cron/expire-bookings` (needs `Authorization: Bearer $CRON_SECRET`; only for external schedulers) |

## Business rules

- Booking days: each day takes up to the owner's daily limit of customer bookings (Admin → Settings →
  Booking Days, default 2); the owner can give any day its own limit instead. Pending and confirmed bookings count; rejected, cancelled and expired ones free
  their place. Owner and receptionist can close days (holidays). The booking form shows a calendar where
  only open days can be picked, and the server re-checks under a per-date lock so two customers cannot
  take the last place. Bookings the studio adds itself are not limited.
- Unpaid (pending) bookings expire automatically after 48 hours (`HAWI_HOLD_HOURS` in `backend/.env`),
  or if the event date passes unconfirmed.
- Booking codes are `HAWI-<year>-<sequence>`. A deposit is snapshotted at booking time (30% unless the
  package defines one). Duplicate payment reference numbers are flagged.
- Payments: received = verified deposits + balance payments − refunds. Finance → Pending Payments lists
  pending/confirmed/completed bookings with received < package price (unpaid or partially paid); Completed
  Payments lists received ≥ price (paid in full or overpaid). Payments can be recorded on confirmed or completed
  bookings only (a pending booking's submitted deposit counts once it is confirmed), and a transaction
  reference can be recorded only once.
- My Employees (owner only): employees are created directly or by single-use invitation links (`/join/{token}`,
  7 days by default, resend = new link). Receptionists get a **receptionist** login; everyone else a **staff**
  login (own assignments, notifications and salary only). Employees never get owner, salary-management or
  business-finance access. Salaries are dated rates that are only ever added; a change applies from
  its effective date's month and cannot start in a past month. Each employee has one salary record per month
  (unique), created when the month is opened (Salary Management or the daily scheduler). Paid = advances +
  payments + withdrawals; adjustments (+ bonus / − deduction, reason required) change what is owed; a payout
  cannot exceed what is still owed for that month. Unpaid balances stay on their own month.
- Assignments: only active camera men and makeup artists can be assigned. One person cannot work two active
  bookings at the same date and overlapping period (a full-day booking overlaps the whole day); a clash is
  refused. Only the assigned employee can move their own work forward (pending → in progress → completed);
  completion records who and when, notifies the owner and receptionists, and cannot be unassigned afterwards.
- Notifications are in-app (and a push alert on devices with alerts on): new assignment, assignment change or
  removal, date change, cancellation, new booking, customer contact update, completed work, announcements, and a
  daily "tomorrow's appointments" reminder at 18:00 (Addis Ababa) from the scheduler.
- Customers: one record per phone number; each booking links to it (created with the first booking, or
  registered first). Updating contact details updates the customer's bookings too.
- Stock: a product's quantity changes only together with an insert-only stock movement (before, change, after,
  who, why), inside a transaction that locks the product row, so parallel operations cannot produce a wrong or
  negative quantity (the database also refuses negative stock). Mistakes are corrected with an adjustment or a
  reversal, never by editing history. Purchases raise stock, keep the latest unit cost and write exactly one
  Finance expense; usage, damage and expiry lower stock and count as consumption (not a second expense).
  Employee usage reports wait for the owner's approval before stock changes. Low-stock, out-of-stock, expiring
  (configurable days ahead, checked daily at 07:00) and expired alerts notify the owner once per condition.
- Finance shows expenses (stock purchases) apart from revenue, plus inventory value and monthly consumption.
- The activity log is append-only.

## Tests

```bash
cd backend && php artisan test     # 111 feature tests against MySQL database `hawi_test`
cd frontend && npm run build       # type check + production build
cd frontend && npm run lint
```

The backend tests need a `hawi_test` database that the `.env` database user can access.

## Progressive Web App

The site is installable and works offline after the first visit.

- `frontend/public/manifest.webmanifest` holds the app name, icons (`public/icons/`), shortcuts and screenshots.
- `frontend/public/sw.js` is the service worker. `npm run build` writes the build id and the list of
  JS/CSS bundles into `dist/sw.js` (plugin in `vite.config.ts`), so each deploy precaches the new app
  and shows the "new version available" prompt to returning visitors.
- Offline, every public page renders from the cached app (built-in package and gallery data, offline
  banner, booking disabled). The admin area, API responses, receipts and booking data are never cached.

Test it with `npm run build && npm run preview`. Service workers need HTTPS in production (or `localhost`).

### Push notifications for new bookings

Owners and receptionists can turn on **Settings → Notify me about new bookings** in the dashboard.
When a customer submits a booking, Laravel sends a Web Push to every device that opted in
(`backend/app/Services/PushNotifier.php`, using `minishlink/web-push`). Devices the push service
reports as gone are removed automatically, and signing out turns alerts off on that device.

One-time setup on each server:

```bash
cd backend
php artisan migrate            # creates push_subscriptions
php artisan hawi:vapid-keys    # prints VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY for .env
```

Put both keys and `VAPID_SUBJECT` (a `mailto:` address or the site's `https://` URL) in `backend/.env`,
then `php artisan config:clear`. Keep the private key secret and don't change the keys afterwards:
new keys disconnect every device, and each one has to turn notifications on again. Push needs HTTPS
(or `localhost`). On iPhone/iPad it only works after the site is added to the Home Screen (iOS 16.4+).

## Production

1. Backend: run under PHP-FPM with `APP_ENV=production`, `APP_DEBUG=false`, and real passwords in `.env`.
   Set `upload_max_filesize=12M` and `post_max_size=16M`. Add the scheduler cron:
   `* * * * * cd /path/backend && php artisan schedule:run`.
2. Frontend: `npm run build`, then serve `frontend/dist/`. Send unknown paths to `index.html` and
   proxy `/api/` and `/storage/` to Laravel. Example nginx:

```nginx
server {
    root /path/frontend/dist;
    location /api/     { proxy_pass http://127.0.0.1:8000; proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for; client_max_body_size 16m; }
    location /storage/ { proxy_pass http://127.0.0.1:8000; }
    location = /sw.js  { add_header Cache-Control "no-cache"; }
    location /         { try_files $uri /index.html; }
}
```

If the proxy is not on the same machine as Laravel, add its address to `trustProxies` in
`backend/bootstrap/app.php` so rate limiting sees real client IPs.
