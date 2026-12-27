# MANFESS Gallery setup

The gallery reads posts without requiring an administrator session. Adding,
editing, and removing posts requires a signed administrator token.

## Server configuration

For best practice, set `JWT_SECRET` in the backend's deployment environment to
a long, randomly generated secret. Keep it private and do not add it to the web
app's `VITE_*` variables. If it is not set, gallery tokens use the backend's
private MongoDB connection string as a signing secret. Sign out and back in
after deploying so administrators receive a gallery access token.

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
