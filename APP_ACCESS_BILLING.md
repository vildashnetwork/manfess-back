# MANFESS App Access

MANFESS uses a school-wide, manually confirmed server-payment cycle. A confirmed
$10 USD payment opens access to teachers, bursars, and other non-admin users for
30 days. The first 30-day period begins when the server first creates the access
record. After a period expires, non-admin API requests are blocked and the
mobile app asks users to contact an administrator. Administrators remain
exempt.

In **School Settings → App Access**, an administrator can:

- **Confirm $10 payment** after payment has actually been received. This starts
  a new 30-day period and removes any manual block.
- **Block app now** to block non-admin users immediately.
- **Remove manual block** to reverse a manual block. If the 30-day period has
  expired, payment still needs to be confirmed before access resumes.

Payment collection is not automated. The administrator records confirmation
after receiving payment.

The backend exposes `GET /api/access-status` for app status and protects
`PATCH /api/access-control` with administrator authentication. Access settings
are stored in the `AppAccessSettings` MongoDB collection.

The sign-in screen uses the read-only `GET /api/login-gallery` endpoint, which
returns at most eight recent media items so the login slideshow remains visible
even while the rest of the app is blocked.
