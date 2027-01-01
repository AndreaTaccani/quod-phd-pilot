# Quod

Quod is a planning workspace for doctoral researchers. Open **Today**, write a task, and choose **Start now**. An account, project structure, work-hours settings, and a goal questionnaire are optional.

## Working in Quod

- **Today** shows the next task, quick task entry, the day's plan, research time, and the focus timer. The four main sections are Today, Research, Plan and Review. Library, Programma and Academic pipeline are available under Tools. Supporting tools remain available through contextual navigation and More tools.
- **Timer sound** plays two notes when a focus session or break reaches its deadline. Keep Quod open in an unmuted tab with the device awake. A closed browser keeps the saved deadline and Quod catches up on reopening. If the countdown is still running, choose **Enable sound in this tab** to hear it there. The checkbox in **Timer settings** turns the chime off.
- **Quick tasks** need only a title. Text such as `Read one section tomorrow for 30 minutes` supplies a date, duration, and work type. The preview shows the interpretation before saving; Adjust details overrides it. Save for later leaves the task unscheduled. The `C` shortcut opens the same form.
- **Meetings** can be added with **Add task → Work type → Meeting** or by typing `Meet with my advisor tomorrow at 14:30 for 45 minutes`. A timed meeting reserves calendar time, leaving the research budget intact. Open **Plan → Meeting notes** to review the agenda or turn individual lines of notes into tasks. Listing attendees sends no invitations.
- **Editable defaults** let people start immediately. Duration estimates learn from at least three comparable completed tasks with recorded time. Research budgets and teaching estimates use recorded history when sufficient data exists. Explicit dated budgets and daily totals take precedence. Capacity is advice and does not prevent someone from adding or starting work.
- **Suggest my day** previews unscheduled work that fits the remaining research budget, working hours, existing reservations, and imported events. It accounts for effort already recorded today. The user chooses which suggestions to apply; existing scheduled tasks remain in place.
- **Optional suggestions** offer a smaller starter for repeatedly postponed work, a return task from a restart note, recurrence for repeated tasks, and project links. Suggestions require an explicit action. Parsing and planning run in the browser without an AI service.

## Guest work and accounts

New visitors enter a persistent guest workspace on the current device. Sign-in is optional; a returning signed-in user opens their own account workspace. Guest work and each account use separate browser storage. Clearing site data removes local copies, so exports remain useful for device-only work.

After signing in or creating an account, open **Account** to review guest records and choose **Add this work to my account**. Import adds records to the account without replacing existing work, remaps their links, and retains the guest copy until cloud saving succeeds. Interrupted or offline transfers can resume without importing the same records again. If the device copy changes during transfer, it is retained.

**Account → Import pilot backup** also accepts a JSON export from the original pilot and shows a preview. The app keeps unuploaded edits on the device. When two devices edit different versions of the same workspace, Quod offers a download of the device copy before loading the cloud copy. The example uses separate browser storage.

## Storage, synchronization and recovery

The Cloudflare account build uses IndexedDB. On first opening an existing device workspace, it writes the legacy document and sync checkpoint in one transaction, verifies both, then removes the original localStorage entries. Don't clear site data during an upgrade. Export a JSON backup before changing devices, origins or application versions.

Signed-in accounts still use the version-1 document and the existing revision-checked save function. The application polls for the revision while visible, downloads changed collections, and uploads changed records when practical. First sync, unavailable checkpoints and large replacements can use whole documents. The account limit is 8,000,000 bytes. A conflicting save preserves the device copy for download.

Use **Account → Version history** to review and restore earlier cloud saves. The database keeps 20 recent revisions plus one daily checkpoint for up to 14 days. The same history covers the daily monitor. A JSON export is an independent backup. These revisions live in the workspace database and share its availability.

**Account → Two-step sign-in** supports an authenticator app. Back up your authenticator before enrolling. The extra verification protects cloud access. Existing offline copies remain available on a signed-in device, so sign out after syncing on a shared device.

## Calendar

Calendar shows planned tasks, meetings, deadlines, and imported `.ics` events in Day, Week and Agenda views. Select a date heading or use the date picker to open a full-width day. Choose an open time to prefill a task, or use Add task for untimed work. Suggest my day previews work for the selected date. Week returns to the week containing that date. Import previews events and warnings before saving; repeating an import updates recognized events rather than duplicating them. Imported events constrain suggested time slots. Import alone does not change task dates or research budgets; the available-time review applies a dated budget only when requested.

The importer handles timed and all-day events, UTC and IANA time zones, daily and weekly recurrence, exclusions, moved instances, and cancellations. Monthly and yearly calendar recurrence are currently unsupported and appear as skipped series in the preview. Quod task recurrence remains a separate feature.

**Export Quod calendar** downloads planned work, meetings, and deadlines for the coming year. Imported external events are excluded. Imports and exports are snapshots; this build does not provide a continuous Google Calendar or Outlook connection.

## Set up the account site

1. Create or choose a Supabase project. A free project is sufficient for testing. In the SQL editor apply `supabase/migrations/202611230001_workspace.sql` once, or apply it with the Supabase migration CLI. The migration creates the workspace table, access policy and revision-checked save operation. A signed-in user can only read and write their own workspace.
   Apply `supabase/migrations/202612260001_workspace_history.sql` once after the first migration. This adds recovery points, incremental sync and checks for enrolled accounts. Existing clients remain compatible with the original document format.
2. In Cloudflare Pages, connect this repository and select the branch containing this build. Use Node 24, the build command `npm run build` and output directory `dist`. The build needs `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` from the same Supabase project. The public key starts with `sb_publishable_`. The optional public `TURNSTILE_SITE_KEY` enables the Turnstile widget. Pair it with the matching private key in Supabase Auth only. Keep all private credentials out of Pages and Git.
3. In Supabase Authentication, enable email sign-in. Set Site URL to the deployed HTTPS origin and add its exact `/app.html` URL to the redirect allowlist. Cloudflare Pages serves HTML through extensionless routes, so also allow `/app`. Keep the default magic-link email template with `{{ .ConfirmationURL }}`.
4. To deliver links to pilot participants, configure custom SMTP in Supabase using your verified sending domain. Keep the SMTP password in Supabase. For an invite-only pilot, disable new signups and provision the permitted accounts before handing out the URL.
5. Verify delivery to a real test mailbox, open the link in the requesting browser, import a disposable pilot export, and sign in from another device to verify the saved project. Check the backup and retention settings for your chosen database plan before inviting people to rely on it.

## Local verification

Use Node 24. The production build runs the database and unit tests before packaging. The full local release command also exercises Chromium and accessibility checks.

```sh
npm ci
node node_modules/playwright-core/cli.js install chromium
npm run test:release
```

`npm test` covers PostgreSQL permissions and revision checks, task parsing, learned estimates, scheduling, and calendar import/export. `npm run test:browser` runs both account and workspace browser suites. Set `CHROME_PATH` only when supplying a different browser executable. `npm run test:workspace` runs the workspace suite on its own.

The account suite builds assets for a temporary local service, uses synthetic accounts and the real Supabase client, and covers guest transfer, signup, sign-in, offline saving, account isolation, and conflicts. The workspace suite covers task entry, timer start, optional details, planning previews, calendar handling, and desktop/mobile layouts. Screenshots are written to the ignored `test-artifacts/` directory. These tests do not verify real email delivery or production authentication. Run the production build with the intended Supabase settings before deploying. Test services are never part of the output.

## Accessibility and stress checks

Quod supports a visible keyboard focus indicator, larger interaction targets, mobile menu keyboard navigation, and reduced-motion preferences. Disable the single-letter C shortcut in Settings & export. The 100 seeded stress scenarios in `tests/stress.test.mjs` exercise parsing, calendar round trips, repeat imports, and conflict-free scheduling without any production data. They are part of `npm test`. The accessibility browser checks use the static workspace on a loopback server and are run with `npm run test:accessibility`. These checks do not constitute a complete WCAG conformance audit or production authentication test.

The daily research budget is a target, not a maximum. Manual task creation, starting, and rescheduling keep the full chosen duration even when it exceeds the budget. The quick-entry preview and Today show the projected excess. Automatic day suggestions normally stay within the target; select **Include work beyond budget** to opt into additional suggestions that still fit available calendar slots. This does not change the stored budget.

Today displays remaining planned research separately from recorded effort and the daily budget. Checking off a task releases its unfinished reservation immediately. A task completed without a timer or effort entry does not automatically create measured time. Reopening restores its remaining estimate; recorded time is kept, without double counting. Completed tasks remain in the history and no longer occupy future suggestion slots.

## Programma di ricerca

Open **Programma** from the workspace sidebar or use `/app?view=programma`. This Italian project view keeps verification records, milestones, sources, manuscripts, meetings and deadlines in the existing workspace. Attach a programme to a project or import an optional private JSON template. The import preview links a single matching project name and preserves its current fields. Existing programmes and ambiguous titles are skipped. Do not commit personal templates.

A template has the format `{"format":"quod-programme-1","projects":[{"title":"Studio","outcome":"Obiettivo","obstacle":"Passo decisivo","priority":"Alta","primary":true,"rows":[{"kind":"test","letter":"A","title":"Primo controllo","priority":"Alta","status":"Da verificare"}]}]}`. The ordinary JSON backup includes project data and history. Templates never confer verified status. Weekly reports use Monday through Sunday in the device calendar and separate logged evidence from administrative changes. Editing a task never proves a claim. A manual attestation is only a record of what the researcher confirmed.
