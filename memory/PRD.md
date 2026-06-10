# PRD – Slash Intérim (Mobile + Admin)

## Overview
Mobile application (Expo / React Native) for a French interim staffing agency with three roles sharing the same login:
- **Candidate**: browses & applies to missions, manages profile & bookings.
- **Company**: publishes missions, reviews applicants, books candidates.
- **Admin (agency manager)**: monitors the whole platform, moderates users & missions, manages sectors, exports data.

## Tech stack
- **Frontend**: Expo SDK 54, expo-router, expo-secure-store for tokens, @expo/vector-icons (Ionicons).
- **Backend**: FastAPI + Motor (MongoDB), JWT (HS256), bcrypt via passlib.
- **DB collections**: `users`, `missions`, `applications`, `bookings`, `sectors`, `activity_logs`.

## End-user features (candidate / company)
1. JWT auth with role selection at signup.
2. Mission feed (filters: sector chips, search, city).
3. Mission detail with sticky "Candidater" CTA (candidate) or applicants list + accept/reject (owner company).
4. Bookings tab: candidate sees applications + bookings; company sees confirmed reservations.
5. Editable profile (skills for candidates).
6. Company "publish mission" form.

## Admin features
1. **Dashboard** `/(admin)`
   - KPI cards: users (split candidates/companies), open missions, applications, bookings.
   - Revenue card: gross CA + 12 % commission proxy.
   - Trend bar chart, 7/30 days toggle, switch series: registrations / missions / applications / bookings.
   - Top sectors and top cities ranked bars.
2. **Users** `/(admin)/users`
   - Search by name/email/city/company.
   - Filter chips: All / Candidates / Companies / Admins / Deactivated.
   - Detail screen with profile + linked missions/applications/bookings.
   - Actions: deactivate / reactivate (blocks login), promote to admin.
3. **Missions** `/(admin)/missions`
   - Search + status chips (Open / Suspended / Closed).
   - Detail screen with all applications + bookings + status actions (open / suspend / close).
4. **More** `/(admin)/more`
   - CSV exports: users, missions, bookings (web direct download, native opens URL).
   - Sectors management (add / delete custom sectors — surfaced in candidate filters).
   - Activity log feed (last 30) with enriched actor info.
   - Logout.

## API map
### Public + JWT
- `POST /api/auth/register` `POST /api/auth/login` `GET /api/auth/me`
- `PATCH /api/profile`
- Missions: `GET /api/missions` (filters), `GET /api/missions/{id}`, `POST /api/missions` (company), `GET /api/missions/mine/list`
- Applications: `POST /api/missions/{id}/apply`, `GET /api/applications/me`, `GET /api/missions/{id}/applications`, `POST /api/applications/{id}/accept|reject`
- Bookings: `GET /api/bookings/me`
- Sectors: `GET /api/sectors`

### Admin (all behind `require_admin`)
- `GET /api/admin/stats` `GET /api/admin/trends?days` `GET /api/admin/top-sectors` `GET /api/admin/top-cities`
- `GET /api/admin/users` (filters: role, q, active) `GET /api/admin/users/{id}` `PATCH /api/admin/users/{id}/active` `POST /api/admin/users/{id}/promote`
- `GET /api/admin/missions` (filters: status, q) `GET /api/admin/missions/{id}/full` `PATCH /api/admin/missions/{id}/status`
- `GET /api/admin/bookings`
- `GET|POST|DELETE /api/admin/sectors`
- `GET /api/admin/logs`
- `GET /api/admin/export/{users|missions|bookings}` (CSV)

## Tests
- `tests/test_backend.py`: 39 backend tests.
- `tests/test_admin.py`: 40 admin tests.
- **79 / 79 pass.**

## Out of scope (next)
- Geolocation, AI matching, in-app messaging, push notifications, Stripe Connect payouts.
