# RoboDash Admin Panel Guide

This guide is for people who manage the RoboDash public dashboard. The admin
panel is at `/login` on the deployed site, or `http://localhost:3000/login`
when running the local Node.js server. After signing in, use **View dashboard**
to open the public display in a separate tab.

## Before the event

- Make sure you can sign in and that the connection indicator says **Connected**.
- Confirm the event title, venue, start time, and time zone.
- Test the live stream and any emergency or secondary video.
- Check that team names, statuses, sponsor items, messages, and organisation
  information are current.
- Test the public dashboard on the actual display/browser. Autoplay with sound
  may require a user click; the live stream starts muted by default.
- Use your own administrator account. Do not share passwords or put them in
  messages, documents, or source control.

## How saving and syncing work

Each section has its own **Save** or create/update action. Changes are saved
without restarting the dashboard and are reflected on connected public screens
as they refresh. Check for the success message after saving. If you see an
error, correct it and try again.

The connection indicator shows whether the admin panel can reach the server.
It checks periodically and retries after a connection returns. If another
administrator changes dashboard data, the panel offers **Reload updates**.
Reloading discards unsaved edits in open form fields, so copy or save your work
before accepting.

Use the **Switch to light mode** / **Switch to dark mode** button in the header
to change both the admin panel and all public screens. The selection is saved
with shared dashboard settings and public screens apply it on their next sync.

## Panel sections

### Live stream

Enter the public stream link, optional standby title/message, and select
**Stream is ON** to show the stream. Select **Save** to publish the settings.
Use a supported HTTPS stream link; YouTube watch/live and short links and
Twitch channel links are accepted. Private stream keys do not belong here.
Only enter the public viewing link.

### Emergency video

Prepare either a YouTube video link or an uploaded MP4, then select **Save video
setup**. When ready, use the prominent **Start emergency video** button in the
header to take over the main player. Use **Stop emergency video** to return to
the normal live-stream display. Saving the setup alone does not start the
override.

### Secondary video

This controls a separate bottom-right player and does not replace the live
stream. Choose a YouTube link or MP4, select **Show on public dashboard**, and
save. Turn it off by clearing that option and saving.

### Event & timing

Update the event title, subtitle, venue, start time, dashboard logo, time zone,
and rotation durations for teams, organisation content, ads, and messages.
Select **Save** to publish the event and timing settings.

Event presets are saved in the current browser only, with up to 10 presets.
They are not shared with other administrators or devices. **Apply preset**
fills the form but does not publish it; select **Save** afterwards.

**Restore event & timing defaults** restores the event text, start time, time
zone, and rotation durations. It does not change teams, media, stream settings,
or the uploaded logo.

### Advertisements

Add or edit sponsor cards with text, an image/GIF, an uploaded MP4, or a
YouTube video. Use the enabled option to show or hide an ad, and the move
buttons to change its order. Save each card after editing. Deleting an ad
removes it from the dashboard.

### Teams

Create or update team names, university, country, members, robot details,
description, photo, and status. **Show on dashboard** controls visibility.
Use the selection boxes to apply a status or show/hide multiple teams together.
Review the selected count before applying bulk changes.
Team statuses are **Upcoming**, **Be ready**, **Now**, and **Finished**. The
admin-only registry is shared with the public dashboard; changing a team's
status updates its public slide.

For many teams, use **Import teams from Excel** in the Teams section. Upload an
`.xlsx` workbook (up to 5 MB) with no more than 200 team rows on its first
worksheet. Include a `Name` column; useful optional headings are `University`,
`Country`, `CountryCode`, `Members`, `Robot`, `Description`, `Photo URL`,
`Video URL`, `Status`, and `Active`. Put the full HTTPS photo URL and full
YouTube video URL in the cells; linked display text alone is not imported.
Separate member names with semicolons or `|`.
The status values are Upcoming, Be ready, Now, or Finished. Download the
[sample Excel workbook](../public/templates/team-import-template.xlsx) from
the Teams import panel and replace its example row with real team information.

The import validates every row before saving anything. If one row has an
invalid name, photo/video link, status, or value, the complete import is
rejected and the error identifies the worksheet row. Matching team name and
university (case-insensitive) updates that team; unmatched rows are added and
teams omitted from the workbook are kept. A photo URL is loaded directly from
its HTTPS host on each public screen, so use a reliable public image link. A
valid YouTube video link appears as a **Watch team video** link on that team's
slide; it opens YouTube in a new tab.

### Messages

Add, edit, enable/disable, or delete short messages shown on the public
dashboard. Their rotation interval is set under **Event & timing**.

### Organisation

Manage campus, course, news, and photo items, including their title,
description, image, and dashboard visibility. Save each change.

### Audit log

Review the latest administrator actions, including the time, administrator,
action, and any available details. Select **Refresh audit log** for an updated
list. The panel displays up to 100 recent entries.

### Admin users

Only the super administrator can manage accounts on the Cloudflare/Supabase
deployment. They can invite an administrator by email; the invited person
sets their password through the secure invitation link. On a local Node.js
installation, an administrator can create another local account with a
username and a password of at least 12 characters.

For Cloudflare auth links, set Supabase **Authentication → URL Configuration**
Site URL to `https://robodash-web-dashboard.simaneth.workers.dev/login` and
allow `https://robodash-web-dashboard.simaneth.workers.dev/login*`. Do not
leave `localhost` as the Site URL; it may remain as an additional redirect for
local development. In the **Invite user** and **Reset password** email
templates, use `{{ .ConfirmationURL }}` so Supabase verifies the link before
redirecting. Do not link directly to `/login`; that opens the ordinary
sign-in form without verification. An invitation should open **Set up admin
access**, and a reset link should open **Reset password**. If either reports
missing verification details, check the template and redirect allow-list, then
send a new link.

Revoking an account removes its admin access. Do not revoke the only account
you can use to manage the installation. For Cloudflare deployments, admin
accounts are managed through the configured Supabase authentication setup.

## Media uploads

Uploaded media supports PNG, JPG, WEBP, and GIF images up to 4 MB, and MP4
videos up to 50 MB. SVG files are not accepted. Choose media through the upload
button and wait for the upload to finish before saving the item. Check the
preview and ensure the item is enabled if it should appear. Team photo URLs
from the Excel import are public HTTPS links loaded directly by each screen,
not uploaded files.

## Security and good operating practice

- Sign out when finished, especially on a shared computer.
- Use HTTPS for remote access. Do not sign in over an untrusted plain-HTTP
  connection.
- Keep administrator accounts limited to trusted event staff; use individual
  accounts rather than sharing one login.
- Do not add stream keys or other secrets to dashboard fields.
- Confirm the target and current status before using the emergency override,
  bulk team controls, deleting content, or restoring defaults.
- Report unexpected changes or failed sign-ins to the dashboard owner.
