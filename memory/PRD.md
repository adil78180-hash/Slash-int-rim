# PRD – FlexiWork (Mobile Interim Agency App)

## Overview
A mobile application (Expo / React Native) for a French interim staffing agency. Two user roles, candidate and company, share the same app and access role-specific flows. Companies publish staffing missions; candidates apply; companies accept candidates and a booking (reservation) is created.

## Tech stack
- **Frontend**: Expo SDK 54, expo-router, expo-secure-store for token storage, @expo/vector-icons (Ionicons).
- **Backend**: FastAPI + Motor (MongoDB), JWT auth (HS256), bcrypt password hashing (passlib).
- **DB**: MongoDB (`users`, `missions`, `applications`, `bookings`).

## Features
1. **Auth (JWT)**: register/login with role selection (`candidate` / `company`), persisted token in SecureStore. Demo accounts seeded on startup.
2. **Home dashboard**: greeting, role badge, stats (bookings, missions open, estimated earnings for candidates), next-mission feature card, recommended missions, quick "publish" CTA for companies.
3. **Missions feed**: filter chips by sector (sticky horizontal row, non-wrapping), search by title, sector filter. Companies see their own published missions.
4. **Mission detail**: hero block with rate, dates, location, posts; description; requirements list; sticky "Candidater" CTA for candidates; for the company owner, list of applicants with accept/reject; accepting creates a booking.
5. **Bookings tab**: candidate sees pending applications + confirmed bookings; company sees confirmed reservations.
6. **Profile tab**: editable name/company/city/phone/bio/skills; sign-out.
7. **Create mission** (company only): full form with sector chips, dates, hourly rate, posts, requirements.

## API
- `POST /api/auth/register` / `POST /api/auth/login` / `GET /api/auth/me`
- `PATCH /api/profile`
- `GET /api/missions` (filters: sector, city, q) / `GET /api/missions/{id}` / `POST /api/missions` (company) / `GET /api/missions/mine/list` (company)
- `POST /api/missions/{id}/apply` (candidate) / `GET /api/applications/me` (candidate) / `GET /api/missions/{id}/applications` (owner company)
- `POST /api/applications/{id}/accept` (creates Booking) / `POST /api/applications/{id}/reject`
- `GET /api/bookings/me`
- `GET /api/sectors`

## Out of scope (MVP)
- AI matching, in-app messaging, push notifications, payments, document upload, ratings.
