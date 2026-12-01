# Phase 1 member accounts

The React/Vite site uses Cloudflare Pages Functions and the shared `INDYCAR_DB` binding. The public site stays at `www.grassrootsracing.org`. Administration stays at `grassrootsracing.org`. Existing Access protection remains the default during migration.

Cup stores SimRacerHub driver IDs in `cup_drivers`. GT tracks iRacing customer IDs in season/class-specific assignments and results. Historical IndyCar uses customer IDs in results. Driver History currently presents records using name-based keys, with alias reconciliation using source IDs. Account linking uses the source IDs and leaves the existing presentation unchanged. Cup and iRacing records with the same name require a human review because the underlying identifiers are independent.

## Implementation

- `functions/api/account/[[path]].js` provides public-origin sign-in and authenticated account, search, claim, withdrawal, refresh, sign-out and deletion-request APIs.
- `functions/admin/api/accounts/[[path]].js` provides bare-origin Discord sign-in plus account management, role mappings, review, ownership correction and audit APIs. Existing admin routes remain in place. The common middleware gates legacy routes server-side in Discord mode. The existing production GT announcement Function continues using its signed Cloudflare Access identity. Verify that its authorization is updated before retiring Access.
- `functions/_shared/member-security.js`, `member-auth.js` and `member-drivers.js` handle sessions, OAuth and driver association. OAuth uses the existing application, `identify` and `guilds.members.read`, S256 PKCE and a five-minute, browser-bound, single-use state. Evidence for departure is Discord's Unknown Member response. A Discord outage or unknown guild keeps the last known member state.
- Cookies are host-only Secure, HttpOnly and SameSite=Lax. Member sessions expire after 30 days and administrator sessions after eight hours. Permission changes require a Super Admin session issued within the last hour. Account mutations require the exact same origin. D1 stores token hashes and AES-GCM-encrypted Discord credentials. Cookies and OAuth credentials are excluded from application logs.
- The server checks Discord during sign-in and at most every configured interval during normal active requests. Manual refresh is throttled. Recent verification permits regular access during temporary outages up to the configured cutoff. Sensitive mutations require verification within the sync interval. Discord rate limits delay further synchronization. Confirmed departure revokes website sessions while preserving account and racing associations. No additional bot or Gateway connection is required. A future Gateway integration could use guild member changes to invalidate snapshots early.
- My GRR and Member Accounts use the existing site and admin shells. New routes, UI and account types live in `src/pages/MemberPage.tsx`, `src/pages/MemberAdminPage.tsx`, `src/components/MemberNavigation.tsx`, `src/services/memberAccount.ts`, `src/services/useMemberProfile.ts` and `src/styles/member.css`. Existing integration points are `src/App.tsx`, `src/pages/AdminPage.tsx`, `functions/_middleware.js`, the GT announcement Function and `public/_headers`.
- Account deletion is a staff-reviewed request. It immediately disables access and revokes sessions. A Super Admin can remove Discord profile details and claim explanations. The restricted Discord ID, link history and audit trail are retained to enforce suspensions and prevent duplicate ownership. A suspended account cannot regain access by signing up again. The account privacy page explains this. Discord’s Authorized Apps settings let a member revoke the OAuth grant at Discord.

## Database

`migrations/0029_member_accounts.sql` adds `member_accounts`, `member_sessions`, `member_oauth_states`, `member_limits`, `member_settings`, `member_driver_names`, `member_driver_links`, `member_claims` and `member_audit`. The migration seeds an indexed driver-name lookup from existing tables. Insert and name/ID update triggers add search aliases for future imports and roster adjustments. Historical aliases remain discoverable. The name index is bounded at request time and keeps racing history reads out of the login path. Staff can normalize batches from Member Accounts. Login, session and Discord-ID lookup use primary or unique indexes. Stale OAuth states, expired sessions and rate-limit records are cleaned during sign-in.

Normalize names using Unicode compatibility normalization, normalization of curly marks and dashes, bracketed or quoted nickname removal, explicit short car tags, punctuation cleanup and case folding. Preserve accents, apostrophes, hyphens, digits in untagged names and suffixes. The default is manual approval. Automatic approval needs trusted staff-controlled nickname configuration, a matching league role, member confirmation, a fully normalized search index and a unique compatible ownership result. Cup and iRacing collisions stay manual even when the names are identical. Claims use one pending request per league per account and D1 constraints enforce exclusive ownership. GT and historical IndyCar with the same customer ID can belong to the same website account. Claim approval, link creation and audit commit together.

## Cloudflare settings

Configure these under **Workers & Pages → grr-web-beta → Settings → Variables and Secrets**, separately for each environment. Keep preview on its own D1 database and use test credentials where available.

| Setting | Production value |
| --- | --- |
| OAuth Client ID | `1577439253086863571`, already in server code |
| `GRR_ACCOUNT_ORIGIN` | `https://www.grassrootsracing.org`, already the server default |
| `GRR_ADMIN_ORIGIN` | `https://grassrootsracing.org`, already the server default |
| `GRR_ADMIN_AUTH_MODE` | Leave unset or set `access` during migration. Set `discord` only for the approved cutover or isolated preview. |
| `GRR_DISCORD_GUILD_ID` | GRR server ID, required |
| `GRR_DISCORD_ROLE_MAPPINGS` | For example `{"cup":["CUP_ROLE_ID"],"gt":["GT_ROLE_ID"],"gt3-am":["GT3_AM_ROLE_ID"]}`, with actual snowflake IDs. Valid keys are `cup`, `gt`, `indycar`, `gt3-am`, `gt3-pro`, `gtp`. Multiple IDs per key are supported. Settings saved in the admin UI take precedence. |
| `GRR_SUPER_ADMIN_DISCORD_ID` | Explicitly verified Discord user ID. Delete this variable after first successful bootstrap. |
| `GRR_DISCORD_SYNC_SECONDS` | Default `300`, range 60–3600 seconds |
| `GRR_MEMBERSHIP_MAX_AGE_SECONDS` | Default `3600`, between the configured sync interval and 86400 seconds |
| `GRR_TRUST_DISCORD_NICKNAMES` | Default `false`. Enable only after verifying that roles authorized for automatic verification cannot change their own guild nicknames. Admin configuration must separately enable automatic claims. |
| `GRR_DISCORD_CLIENT_SECRET` | **Secret.** Copy the OAuth2 Client Secret from Discord directly to the Cloudflare Secret field. |
| `GRR_OAUTH_ENCRYPTION_KEY` | **Secret.** Generate 32 random bytes encoded as base64url, for example with `node -p "require('node:crypto').randomBytes(32).toString('base64url')"` in a private terminal. |

The existing site invitation is `https://discord.gg/grassrootsracing`, centralized in `src/config/site.ts`. Check that it still opens the same server before launch. Use `.dev.vars.example` for local Pages Functions. Vite alone renders the frontend but does not run the Pages Functions.

## Owner checklist

1. Open the existing [Discord application’s OAuth2 page](https://discord.com/developers/applications/1577439253086863571/oauth2). Under **Redirects**, add `https://www.grassrootsracing.org/api/account/auth/callback` and `https://grassrootsracing.org/admin/api/accounts/auth/callback`. These are exact URLs. For local Pages Functions on port 8788, add `http://localhost:8788/api/account/auth/callback` and `http://localhost:8788/admin/api/accounts/auth/callback`. For a stable preview origin, use that exact origin for both callbacks and configure both origin variables accordingly.
2. Copy or reset the **Client Secret** under OAuth2, then enter it as the Cloudflare secret `GRR_DISCORD_CLIENT_SECRET`. The application public key is used for a different purpose. Generate and enter `GRR_OAUTH_ENCRYPTION_KEY` separately. Keep both values private.
3. In Discord, enable **User Settings → Advanced → Developer Mode**. Right-click the GRR server and choose **Copy Server ID**. Copy each league and optional GT class role ID from server settings. Copy your Discord user ID from your server profile. Store the server and role IDs under the settings above, and enter your verified user ID as `GRR_SUPER_ADMIN_DISCORD_ID`.
4. Apply migration 0029 to isolated preview D1, build with `pnpm build`, and deploy only to a stable preview origin. Sign in through My GRR and confirm that the expected league roles appear. Use a separate test account outside the server to verify the join prompt and retry after joining. Confirm that changing the Discord username preserves the account. Use a test guild and preview D1 for destructive scenarios.
5. Sign in with the bootstrap account, then open **Admin Dashboard → Member Accounts** and complete Discord administrator sign-in. Verify the Super Admin role. Remove `GRR_SUPER_ADMIN_DISCORD_ID` after successful bootstrap. Establish a second verified operational Super Admin before cutover. Have each existing administrator sign in as a general member and verify their Discord user ID out of band before granting the existing equivalent access level.
6. In preview, test each existing admin section, including Cup, GT, IndyCar, gallery and sponsorships. Include GT announcement access and avoid posting to production Discord channels from preview. Test regular-user denial on the admin page and APIs, revocation, suspension, claim approval, manual unlinking and existing public pages at mobile and desktop widths.
7. After reviewing the preview and approving a production release, take a D1 recovery point and keep the current Access policy. Apply 0029 to production D1, deploy and verify public/member routes and existing Access-protected tools. Keep `GRR_ADMIN_AUTH_MODE=access` for this first release. Verify both production Super Admins and their recovery access.
8. For the separately approved cutover, set `GRR_ADMIN_AUTH_MODE=discord` and deploy **while Access is still enabled**. Verify both Discord administrators can reach legacy tools and verify regular-user denial with a controlled test. Only then retire the Access gate so Discord becomes the sole administrator sign-in. Keep the prior Access settings available for recovery.

## Rollback and recovery

For an administrator lockout, restore the Access policy first and then set `GRR_ADMIN_AUTH_MODE=access` and redeploy. These steps restore the original route boundary while member account tools still require their Discord administrator session. If all Super Admins are unavailable, an authorized infrastructure owner can use the protected Cloudflare D1 console to grant `super` to an independently verified, active member's exact Discord ID and write an audit entry for the recovery. The bootstrap token stays consumed. Revalidate the newly restored administrator and remove any temporary privileges before another cutover.

For an application rollback, redeploy the previous known-good Pages release with Access protection in place. Migration 0029 is additive. Leave its tables in place during an application rollback to preserve claims and audit events. For a suspected credential exposure, rotate the Discord secret, revoke affected grants at Discord, clear the affected encrypted OAuth material and sessions, and require users to sign in again. Rotating the encryption key makes existing encrypted credentials unreadable and requires a planned reauthentication.

## Verification

Run `node --test tests/member-accounts.test.mjs` for SQLite migration and ownership checks and stubbed Discord OAuth and Pages Function tests. The five account test groups and nine GT announcement regression tests passed. Type checking, the production build and lint across `src` and `functions` passed. The build reported a large JavaScript chunk. The repository-wide test command hit an existing extensionless import from `combinedSchedule.ts`, and full lint hit an existing generated file under `tmp/gt-discord-production-release`.

Chrome rendered the member dashboard, membership-required onboarding and member administration with mocked account data at 1440, 768 and 390 pixels. The mobile review found an inherited table-hiding rule and prompted a scoped override so admin tables scroll horizontally. The local checks used SQLite and mocked Discord. Live Discord, Cloudflare Access, actual Pages routing, a populated preview D1 and production configuration remain to be tested.
