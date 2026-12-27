# MANFESS Gallery setup

The gallery reads posts without requiring an administrator session. Adding,
editing, and removing posts requires a signed administrator token.

## Server configuration

For best practice, set `JWT_SECRET` in the backend's deployment environment to
a long, randomly generated secret. Keep it private and do not add it to the web
app's `VITE_*` variables. If it is not set, gallery tokens use the backend's
private MongoDB connection string as a signing secret. Sign out and back in
after deploying so users receive a fresh API access token. The mobile Google
link flow uses that token to verify which signed-in MANFESS account receives
the Google email.

`CLOUDINARY_CLOUD_NAME` defaults to `dbq5gkepx`, matching the current web
upload configuration. If the Cloudinary account changes, set the same cloud
name in the backend and the web app.

## Cloudinary upload preset

The web app uses the unsigned preset `vildash` by default. In Cloudinary, make
sure this preset permits unsigned uploads of both images and videos. The web
app accepts photos up to 20 MB and videos up to 100 MB.

The existing MANFESS sign-in flow uses a username without a password. Gallery
management checks the account's current database role and requires a signed
token, but the username-only sign-in itself does not prove account ownership.

## Google email linking (mobile)

Add these backend environment variables using the values in the supplied Google
OAuth **Web application** client JSON:

- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`
- `GOOGLE_REDIRECT_URI=https://auth.manfess.vildashnetwork.com/auth/callback`

Keep the client secret only in the backend's environment (for example, Render
Environment settings). Never put it in `EXPO_PUBLIC_*`, the mobile bundle, or
source control. The `auth.manfess.vildashnetwork.com` callback must route
`/auth/callback` to this backend. The Google OAuth client must authorize that
exact redirect URI. Its JavaScript origin is not used by the native mobile flow.

The app opens Google in a browser and sends its current callback URL with the
link request. This supports Expo Go's development URL as well as the `manfess://`
scheme in installed builds. The Google-link flow stores only verified Google
email addresses and rejects an address already linked to another MANFESS user.

Administrators can also view, change, or clear staff email addresses in School
Settings → User Management. Directly changing an address clears its previous
Google identity link; an email entered by an administrator is not Google
verified. These management endpoints require an administrator session token.

The app currently identifies MANFESS users by username only. Google confirms
the email address, but cannot prove the user owns the MANFESS username entered
at sign-in. Do not use this username-only flow as proof of staff identity for
password recovery or other sensitive access.
