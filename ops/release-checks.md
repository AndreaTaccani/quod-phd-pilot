# Quod release and privacy checks

The live project is quod-phd-pilot on Cloudflare. Do not copy any account data, postal address or keys into Git or build logs.

## Authentication

Use Supabase custom SMTP with sender Quod <login@auth.usequod.com>, host smtp.resend.com, SSL port 465 and username resend. Set the password only in Supabase, using a sending-only key restricted to auth.usequod.com. Keep link tracking off. Preserve both {{ .ConfirmationURL }} and {{ .Token }} in the signup, magic-link and recovery templates. Verify delivery through a separate approved mailbox and recheck MFA after changes. Check usage and bounces in Resend before invitations. Stay on free plans. Never assume that EU sending infrastructure means all logs remain in the EU.

## Distribution

1. Set QUOD_PROVIDER_ADDRESS in Cloudflare production to a service address authorized by the operator. This text is PUBLIC after the next build, including on the immutable release URL. Update old deployment access if it changes. Check /privacy#provider. Keep this value out of Git.
2. Run npm run test:release with Chromium. For WebKit run QUOD_WEBKIT=1 npm run test:mobile with a matching Playwright WebKit installation. Keep fixtures synthetic. On physical Android Chrome and iPhone Safari, add Quod to Home Screen, launch from the icon online, make a guest task, close, reopen in airplane mode, edit it and reopen. Repeat while signed in using a test account, reconnect and check sync on a second device. Verify that guest data is offered for explicit import only. Never clear live browser storage for a test.
3. Before expanding beyond the pilot, verify jurisdiction, the public service address and any additional applicable disclosure requirements, legal bases, processor contracts, retention periods, transfer safeguards and actual consent behavior. Document applicable agreements and provider locations privately. Check changes to email, analytics or calendar processing before shipping. This checklist is not a legal determination.
4. Review the GDPR, especially articles 5, 6, 12–22, 28, 32–34 and 44–49, German MStV §18, DDG §5 and TDDDG §25. See https://eur-lex.europa.eu/eli/reg/2016/679/oj and https://www.gesetze-im-internet.de/ddg/__5.html and https://www.gesetze-im-internet.de/tdddg/__25.html .

## Verified erasure requests

1. Treat the mail as a request only. Record the date privately. Confirm the request through the registered mailbox or another proportionate ownership check. Never ask for a password, token or MFA code. Determine the exact account ID privately, offer export and establish which records are covered, any legal exceptions and any shared data.
2. Before removal, stop any owner-specific monitoring and scheduled writers for the affected ID only. Record the minimal ID needed to exclude the account from restores privately, separate from the backup, until every relevant copy expires. Check any non-cascading monitor history, processor copies, support correspondence and exports. Revoke active sessions. A signed JWT can remain valid until expiry, so block access during the remaining validity window and confirm no writes were accepted.
3. After explicit confirmation and authorization use Supabase Auth admin deletion for the verified ID only. Never expose a privileged credential to a client. Confirm removal from auth.users, public.quod_workspaces, public.quod_workspace_versions and quod_ops.weeks and check that other accounts are unchanged. Purge any attributable monitoring data and notify processors where required.
4. Do not restore excluded IDs from backups. Verify expiry within 30 days and then remove temporary exclusions if no other copy exists. Explain on-device cleanup and confirm completion or exceptions to the requester. Respond without undue delay, normally within a month. If necessary give reasons for an extension within that first month.
