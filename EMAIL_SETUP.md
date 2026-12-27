# MANFESS email setup

## Configure Brevo

In the backend host environment (for example, Render), add:

```text
BREVO_API_KEY=<Brevo SMTP/API key>
```

Do not add the API key to source control, a mobile/web environment variable, or a committed `.env` file. The backend sends through Brevo's transactional email API.

The default sender is `MANFESS Evening School <manfessschool@gmail.com>`. Verify that address or its sending domain in Brevo before sending. Optional backend-only overrides are:

```text
BREVO_SENDER_EMAIL=manfessschool@gmail.com
BREVO_SENDER_NAME=MANFESS Evening School
```

The sender address must still be verified in Brevo. Restart/redeploy the backend after changing environment variables.

## Bursar expense updates

The backend schedules expense emails daily at **09:00 and 17:00 Africa/Douala**. Each update goes to active bursar accounts that have valid email addresses. It summarizes expenses recorded since the previous successful update, includes up to 50 recent entries and the full interval total, and reminds bursars to enter any outstanding expenses. A reminder is sent even when no new expenses were recorded.

The last successful send time and each scheduled run are stored in MongoDB so a failed email does not advance the digest window and a scheduled slot is not sent twice by multiple backend instances.

## Teacher timetable reminders

Active teachers with valid email addresses receive a daily timetable at **07:00 Africa/Douala**, plus individual reminders **one hour** and **10 minutes** before each of their active class periods. Each message includes the period time, subject, class, cycle, and room when available. Only active timetable entries for the current calendar-based academic year (`YYYY-YYYY`) are included.

Reminder runs are claimed in MongoDB with a unique key so multiple backend instances do not send the same reminder twice. Ensure the backend has `BREVO_API_KEY` configured and teachers have email addresses saved on their MANFESS accounts.

## Admin Email Center

Administrators and super administrators can open **School Settings → Email Center** in the web or mobile app. They can send a branded email to one or more staff roles, selected staff members, or both. Recipients without a valid email are skipped; duplicate addresses are sent only once. Each recipient receives a separate message version, so other recipients' addresses are not exposed.

Only staff roles are supported (`teacher`, `bursar`, `admin`, and `super_admin`). Parent email addresses are not collected by the current MANFESS account model.

## Gallery and fee notifications

When an administrator publishes a new gallery post, active staff with valid email addresses receive a branded update. Photos are shown in the email using an optimized Cloudinary image. Videos use a thumbnail with a link to play the video, since most email apps do not support embedded video playback. Gallery edits and removals do not send new-post notifications.

After a fee payment is successfully recorded, active admins, super admins, and bursars in the school's section receive an immediate email with the student, payment amount/type, date, and remaining balance. If Brevo is unavailable or not configured, the payment/gallery post is still saved; the app reports that the email update could not be sent and the backend logs the cause.
