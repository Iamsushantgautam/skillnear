# SkillNear Dual PWA & Web Push Deployment Guide

## Architecture Overview
- **Customer App (`SkillNear`)**: served from `/` using `client/index.html`, `client/public/manifest.json` (`id: "/"`, `scope: "/"`), and `client/public/sw.js`.
- **Provider App (`SkillNear Provider`)**: served from `/provider-app/` using `client/provider-app/index.html`, `client/public/provider-app/manifest.json` (`id: "/provider-app/"`, `scope: "/provider-app/"`), and `client/public/provider-app/sw.js`.
- Both PWAs share the same Express backend, `SkillNear-DB`, JWT authentication, booking lifecycle, catalog, and Socket.IO infrastructure.

## Required Backend Environment Variables
Generate a VAPID key pair once per environment:
```bash
npx web-push generate-vapid-keys
```
Add to `backend/.env` (never commit private keys or expose them in `client/`):
```env
VAPID_PUBLIC_KEY=<public-key>
VAPID_PRIVATE_KEY=<private-key>
VAPID_SUBJECT=mailto:support@skillnear.in
```

## Production Hosting Rewrite Rules (Dual SPA)
Ensure `/provider-app/*` requests without a file extension rewrite to `/provider-app/index.html`, while all other non-file requests rewrite to `/index.html`.

### Nginx Example
```nginx
location /provider-app/assets/ {
  try_files $uri =404;
}
location = /provider-app/manifest.json {
  try_files $uri =404;
}
location = /provider-app/sw.js {
  add_header Service-Worker-Allowed "/provider-app/";
  try_files $uri =404;
}
location /provider-app {
  try_files $uri /provider-app/index.html;
}
location / {
  try_files $uri /index.html;
}
```

### Vercel (`client/vercel.json`)
```json
{
  "rewrites": [
    { "source": "/provider-app/((?!.*\\..*).*)", "destination": "/provider-app/index.html" },
    { "source": "/provider-app", "destination": "/provider-app/index.html" },
    { "source": "/((?!.*\\..*).*)", "destination": "/index.html" }
  ]
}
```

## Database Collections & Safe Migration
No destructive migration is required:
- `notifications` gains optional backward-compatible fields (`appType`, `eventId`, `pushStatus`, `meta`). Existing documents default cleanly to `CUSTOMER` queries via `{ appType: { $in: ['CUSTOMER', 'ALL', null] } }`.
- `pushSubscriptions` is a new collection created automatically on first subscription with unique index `{ endpoint: 1, appType: 1 }`.

## New API Endpoints
- `GET /api/notifications/vapid-public-key`
- `GET /api/notifications/unread-count?appType=CUSTOMER|PROVIDER`
- `GET /api/notifications/push-status?appType=CUSTOMER|PROVIDER&installationId=...`
- `POST /api/notifications/subscriptions` (authenticated + rate-limited)
- `DELETE /api/notifications/subscriptions` (authenticated + rate-limited)
- `POST /api/notifications/test-push` (authenticated + rate-limited)
- `POST /api/auth/logout` (detaches device push subscription)
- `GET /api/provider/dashboard-summary` (approved provider only, redacts unassigned customer PII)
- `POST /api/bookings/:id/decline` (approved provider only; removes self from broadcast pool)
