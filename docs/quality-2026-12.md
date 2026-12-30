# GRR release review · December 30, 2026

## Progress

- [x] 0 · Verify remote, worktrees, deployments, source snapshots and migrations. Save recoverable commits.
- [x] 1 · Inventory source files, routes and conditional controls. Preserve production build for comparisons.
- [x] 2 · Benchmark public conventions and document decisions.
- [x] 3–6 · Tokens, typography, controls and layout
- [x] 7–8 · Tables, results, search, filters and pagination
- [x] 9–11 · Navigation, viewport sweep and page review
- [x] 12–14 · Administration, recovery paths, keyboard, axe and overlays
- [x] 15–17 · Performance, browser engines and metadata
- [x] 18–20 · Stress cases, code review and visual regression
- [x] 21 · Independent review and retest
- [x] 22 · Fetch, diff, release checks and fixture preview. External preview verification is recorded in the handoff. Live release remains unapproved.

## Release boundary

The public GitHub repository Choadler/grr-web-beta had main at 01c8d74deeac3033f8179e70f3f88f937287fedc (package 0.1.0, newest tag cup-schedule-2026-12-03). The original main checkout at 4cd2b7e was 53 commits behind with local work. It remains untouched. One open scoring PR predates the current release. No newer remote branch was found.

Cloudflare Pages production 8f52ceef-0d89-45e4-a005-9ff05a9ccf54 identified itself as main 01c8d74. Local Wrangler deployment logs and a byte comparison of the public JS and CSS revealed an additional six-file GT patch, recovered in 91c5d60. Releases 546747b2, 7947deeb and 2c67ab94 had Rally. From fcccb709 through 8f52ceef the GT releases lacked it. The earlier 2c67ab94 JS matched the local Rally release byte for byte. 67f6d4f combines the two non-overlapping sets. These source checks do not independently attest every deployed Function. The read-only production ledger listed 0001–0023, 0025–0042 and 0044. Recovered SQL is existing history. Do not reapply it. No production database changes are part of the review.

Unreleased local Race Weekend (0024), the car backfill (0043), driver verification recovery fd94021 and the older visual branch remain separate. The production sources showed no release of those versions. No scoring or membership policy decision is implied.

## Benchmark

Public reference pages and help material informed this review. No private competitor dashboards were tested.

| Reference | Observation and GRR decision |
|---|---|
| [NASCAR](https://www.nascar.com/nascar-cup-series/2026/schedule/) | Keep calendar export close to past and upcoming events. |
| [IMSA](https://www.imsa.com/weathertech/standings/) | Use compact headers, explicit class context, aligned points and gaps. |
| [Formula 1](https://www.formula1.com/en/results/2025/races) | Preserve season and race context for direct links and back navigation. |
| [INDYCAR](https://www.indycar.com/Drivers) | Keep timing zones visible and lead profiles with driver identity. |
| [iRacing](https://www.iracing.com/series/) and [SimRacerHub](https://www.simracerhub.com/scoring/league_series.php?league_id=980) | Organize repeated destinations by series and keep historical pages reachable. |
| [Garage 61](https://garage61.net/docs/usage/filtering) | Distinguish locating a driver from sorting the field. Keep original positions visible. |
| [Grid Finder](https://www.gridfinder.com/) and [SimGrid](https://www.thesimgrid.com/) | Group search with filters and reset. Distinguish joining from administration. |
| [Low Fuel Motorsport](https://support.lowfuelmotorsport.com/hc/lfm/en/articles/what-can-be-the-reasons-for-not-being-able-to-create-a-new-report) | Explain why an action is unavailable and how to recover. |

## Design system and implementation

The repository guidelines, existing theme in `src/styles/global.css` and page-specific Wrapped, member and donation sheets were the design references. No separate approved visual specification was found.

| Area | Guidance for future work |
|---|---|
| Color | Use the olive background, charcoal and four numbered surfaces, text and muted text, border and strong border. Reserve green for active states and primary actions. Pair success, warning and danger colors with text. Keep existing championship and fastest-lap markers. |
| Type | Use the existing condensed display stack and system fallbacks. Labels use the shared size, weight, tracking and line-height variables. Preserve natural case for people, team names, help and regulations. Use tabular numerals in racing data. |
| Spacing | Use the 1240px content measure, fluid gutter and panel padding, .75rem gap and fluid page spacing. Use 3px or 6px corners and existing shadows only where separation is needed. |
| Controls | Use existing button variants, 2.75rem standard targets, 1.25rem icons and compact table variants. Include visible focus, accessible names, explicit pending and disabled states. Use text and retry actions for recoverable failures. |
| Data | Use DataTable and LiveDataTable for public grids. A 2.875rem base row gives dense controls room. Let the page scroll vertically through all rows. Keep horizontal scrolling inside labelled regions when columns need it. Keep name columns readable. Opt out of sticky columns where actions would be covered. Do not recalculate positions when filtering. |
| Navigation | Use LeagueNav. The site header holds one row down to 56rem (896px at default text size). The navigation measures its own space after the logo and account controls. Gallery, Driver Search and Partners move into More first. Wrapped joins them only if space is tighter. Below 56rem the drawer takes over. Test with all four leagues and an account avatar. Calendar layout uses its available container at 54, 38 and 21rem. Use the existing layer variables for the header, menu, panel and toggle. Respect reduced motion and the 150ms transition token. |
| Shared UI | Pagination uses first and last number buttons, adjacent pages and ellipses when totals are known. Retain cursor controls where the API supplies only a next page. Reuse GalleryImage, DriverAvatar, WrappedPeriod, AdminSection, useResultFile and useRaceReview. |

### Findings and changes

- With all leagues and member controls, 1280px and 1440px cut off Discord and account actions across all 82 cases. The header now switches to a drawer and the active league link stays in view on rotation. Short landscape screens regain usable space. The homepage groups league cards and keeps broadcast and registration actions distinct. The footer, sponsor strip, splash, photo viewer and menus have keyboard, focus and narrow-screen improvements.
- Selecting a Saturday could put the calendar export beyond the grid. Events now expand in place, with an agenda in narrower containers. Times and time zones are visible. Eastern calendar boundaries, invalid seasons, rapid selection changes, retry and empty cases have focused coverage. Results, Cup stages, GT classes, driver/team modes and record views preserve useful query state. Existing legacy aliases remain.
- Reworked table search, reset, counts, export guards, screen-reader labels, sorting of formatted durations, dates, numeric values and missing values. Long names and multi-class schedules can wrap. Sporting-code navigation and search work with published and fallback content. Official regulations and legal wording were left intact.
- Restored presentation for the recovered Rally release, including season, roster, heat and feature views, provisional states, archive links, empty rosters and admin editors. Inactive series retain historical access. No new heat, points or classification rules.
- Driver comparison handles stale links, suggestions, keyboard selection, filters, missing portraits, long races and link copying. Profile settings retain drafts on errors with undo. Wrapped has clearer periods, sharing, focus and retry. Privacy and account actions expose pending states. Gallery pagination, upload validation, fallbacks and filtering recover from failures.
- Switching admin rounds previously left the old driver's editable penalties under the new heading. Editors now mount per race. Malformed replacement uploads clear the prior preview. Failed saves keep the attempted edit. A GT schedule draft could mark a cleared result completed. Only editable schedule fields now override the current event. Removal prompts identify the round, track and related data. Official-event controls match deployed protections.
- Improved Cup ledger recovery, class and team controls, stewardship search, point editing, moderation, inquiries, account management, partner controls and publication confirmations. Reused full-state responses for GT and IndyCar saves. Kept credentials, permissions, calculations, imports and authoritative storage on their existing paths.
- Valid donation and Rally routes could return HTTP 404. Middleware now follows the public SEO route list, retains safe legacy filters and distinguishes missing pages. Fixed the GT Stewarding spelling, including future notification titles. All 34 generated pages passed local metadata, image, sitemap, structured data and loader checks.
- Vite now splits large page bundles behind a recoverable route boundary and a deferred, Cloudflare-compatible entry. Gallery panels and Rally leaders/countdowns share concurrent reads. The gallery retains active groups during status resolution. Photo rails wait for enough space, timers pause when hidden and the GT decision archive avoids unnecessary keystroke requests. The Rally homepage uses the existing showcase query for its hero, limited to one approved photo when the rails are hidden. No new polling, analytics or runtime dependencies were introduced.


## Verification

### Measured homepage performance

Seven alternating cold Chrome contexts per build at each size. Playwright served the built application with identical intercepted API fixtures, no remote media or CAPTCHA, reduced motion, no CPU emulation or network throttling. Medians are per viewport. Payloads are decoded bytes measured at the browser, excluding API bodies and without estimating compression.

| Metric | 390 × 844 before | After | 1440 × 900 before | After |
|---|---:|---:|---:|---:|
| First contentful paint, ms | 32 | 28 | 32 | 32 |
| Largest contentful paint, ms | 132 | 144 | 152 | 140 |
| Cumulative layout shift | 0.07645 | 0.02557 | 0.01696 | 0.01731 |
| JS, bytes | 851,341 | 427,735 | 851,341 | 427,735 |
| CSS, bytes | 179,316 | 209,277 | 179,316 | 209,277 |
| Total asset bytes | 1,631,205 | 1,237,560 | 1,631,205 | 1,237,560 |
| API requests | 20 | 14 | 20 | 14 |

The mobile LCP increase of 12 ms and desktop CLS increase of 0.00035 warrant field monitoring. The larger CSS includes the missing Rally presentation and new responsive states. No eligible interaction duration was observed for the navigation click. No field INP, real-user Core Web Vitals, Lighthouse score or production D1 read savings were measured. The HTML load event now precedes some asynchronous code execution, so comparing load events would be misleading.

Driver comparison still loads substantial history on a cold request. The combined calendar fans out for historical seasons. Existing public GT and comparison revision checks, cache-key fragmentation, fallback age and session refresh are cost risks. Monitor read metadata per endpoint on warm and cold requests, particularly after publishing official results. Preserve private no-store, public freshness and authorization checks. Query redesign and historical backfills require separate data validation.

### Test coverage and boundaries

| Test | Result |
|---|---|
| Build, typecheck, lint, service and Function tests | Production build passed. 63 service and 44 additional Node tests passed. No dependency changes. |
| Chrome | 82 cases at 93 widths, 7,626 layouts with zero flagged overflows, clipped controls, broken loaded images or missing mock routes. The 13-width baseline had 164 failures. |
| Firefox, WebKit, Edge | 82 cases at 13 widths per browser, 1,066 layouts each. No layout flags. These were review builds during polishing. |
| Touch emulation | Playwright iPad Mini 768 × 1024, iPhone 14 390 × 664 and Pixel 7 412 × 839, with landscape rotations. All 164 layouts per device passed. Verified tap through mobile league navigation. |
| Zoom and text | 656 Chrome checks. Effective CSS layout sizes of a 1440 × 900 window at 80, 100, 125, 150 and 200 percent and separate 200 percent root font tests at 320, 390 and 768. 19 enlarged text failures fixed and retested. Native browser zoom commands were not tested. |
| Accessibility | axe WCAG A and AA tags through 2.2, 82 Chrome cases at 390 × 844, no violations on retest. Separate keyboard, focus, scrolling, modal, shortcut, contrast and reduced-motion checks. No formal conformance certification. |
| Schedule | All seven days expanded with bulk calendar open. 23 widths × 2 text sizes × 2 views per engine. Chromium and Firefox passed. WebKit passed with select wrapping injected, then integrated. Export filename and Escape focus checked. |
| Functional | 23 general journeys, public workflow tests, member, Rally, partner and stewarding scenarios. 24 specialized admin checkpoints each on Chrome 390 × 844, Firefox 768 × 1024 and WebKit 320 × 844. Includes retries, duplicate submissions, disabled official edits, activating and deactivating IndyCar and cancellation. |
| Variants | 1–5 GT classes, stage and session changes, completed, empty, partial, historical and inactive data, long names, 96-driver grids, 240-start careers, request failures, missing portraits, invalid selections, DST boundaries. Mocked PNG, PDF, CSV and calendar flows include download or clipboard checks where supported. |
| Navigation | Collected 208 distinct hrefs in the audit fixture. Same-origin pathnames mapped to the review set or account login. Public Discord, partner, YouTube, shop and GeoNames returned 200 to HEAD. Twitch refused HEAD and returned 200 to GET. This does not verify membership, invite acceptance or payment. Donation targets were left alone. |

The review used multiple builds. Screenshots cover top-of-page views at 390, 768 and 1440 and selected populated interactions. Browser matrices do not prove every action or data permutation. Two 404 responses for sporting codes deliberately tested the built-in official documents. Turnstile was blocked in fixture mode. No unexpected console errors in the reflow pass.

No changes to live records, media, DNS, authentication, deployed bindings or webhooks were requested or made in the QA runs. No production login, OAuth callback, real CAPTCHA, Discord delivery, email, payment, account destruction, live upload, real steward publication or moderation was exercised. Windows browser engines do not reproduce physical Safari, iOS keyboards, Android system UI, hardware rigs, screen readers or browser chrome. Real-world packet loss, multiple-tab races, OS share sheets, all role combinations, every edge status and all historical payloads remain unverified. A navigation warning cannot guarantee draft retention on every route. Schedule safety applies to the current editor state, without a cross-tab transaction lock.

### Reproduction

Use a separate checkout with a frozen install, the project's public build configuration and `pnpm build`. Run `pnpm typecheck`, `pnpm lint`, `pnpm test`, `node --test tests/*.test.mjs`, and `node tests/browser/metadata.mjs`. The browser helpers accept a separately installed Playwright via PLAYWRIGHT_MODULE and axe via AXE_SCRIPT. REVIEW_BROWSER specifies a compatible executable and REVIEW_ENGINE selects the browser. PLAYWRIGHT_BROWSERS_PATH may be needed. Provide an empty evidence folder outside the release tree.

- `node tests/browser/inventory.mjs inventory.json` captures file, JSX, text and condition inventories. Append a commit to examine a historical tree.
- `node tests/browser/review.mjs matrix` uses fixtures. Set REVIEW_FULL and REVIEW_SHOTS to 1 for every requested width, integer CSS media breakpoint neighbours and screenshots. Set REVIEW_DEVICE separately for emulation.
- `node tests/browser/reflow.mjs matrix/results.json reflow.json` runs zoom and text checks. Point REVIEW_MATRIX to matrix/results.json for `node tests/browser/accessibility.mjs axe.json`.
- Under tests/browser, run workflows.mjs with a JSON path, then public-quality.mjs, admin-quality.mjs, partners.mjs and stewarding.mjs with individual output directories. Run profile-quality.mjs and rally-quality.mjs without arguments. These scripts intercept network access. Use REVIEW_WIDTH of 390 and 1440 for performance.mjs with the two builds and an output JSON path.


## Page inventory and browser matrix

The implementation is commit 7f53c6e after baseline 67f6d4f on codex/grr-quality-20261230. The local coverage CSV links roles and viewport checks to workflow results. The source inventory records controls and text by file and line. Fixture names, event IDs and dates have no production meaning. Legacy aliases exercise navigation to a canonical destination. The dynamic GT decision detail route was exercised separately by the stewarding suite. The missing URL exercises the catch-all. Additional overlays and account panels are part of their parent routes.

Chrome widths were 320, 359, 360, 361, 375, 389, 390, 391, 393, 412, 430, 479, 480, 481, 519, 520, 521, 539, 540, 541, 559, 560, 561, 579, 580, 581, 599, 600, 601, 639, 640, 641, 642, 699, 700, 701, 719, 720, 721, 759, 760, 761, 762, 767, 768, 769, 770, 799, 800, 801, 802, 810, 820, 834, 899, 900, 901, 902, 912, 959, 960, 961, 962, 979, 980, 981, 1019, 1020, 1021, 1023, 1024, 1025, 1099, 1100, 1101, 1102, 1179, 1180, 1181, 1279, 1280, 1281, 1366, 1440, 1536, 1558, 1559, 1560, 1561, 1600, 1920, 2560, 3440 CSS pixels. The matrix checks each listed location at each width and at 320, 360, 375, 390, 414, 430, 768, 820, 1024, 1280, 1440, 1920 and 2560 in Edge, Firefox and WebKit. Pass refers to the layout checks. Guest, alternate permissions and populated workflows are covered separately.

| Location | Session context | Layout |
|---|---|---|
| `/` | Signed-in fixture | Pass |
| `/wrapped` | Signed-in fixture | Pass |
| `/wrapped/2026` | Signed-in fixture | Pass |
| `/wrapped/2026/community` | Signed-in fixture | Pass |
| `/wrapped/2026/driver/40000000-0000-4000-8000-000000000001` | Signed-in fixture | Pass |
| `/schedule` | Signed-in fixture | Pass |
| `/donate` | Signed-in fixture | Pass |
| `/pages/grr-cup-series` | Signed-in fixture | Pass |
| `/pages/cup-series-sporting-code` | Signed-in fixture | Pass |
| `/pages/cupstandings` | Signed-in fixture | Pass |
| `/pages/cup-series-schedule` | Signed-in fixture | Pass |
| `/pages/cup-latest-race-results` | Signed-in fixture | Pass |
| `/pages/cup-stats` | Signed-in fixture | Pass |
| `/pages/cup-archive` | Signed-in fixture | Pass |
| `/pages/broadcast` | Signed-in fixture | Pass |
| `/pages/gt-broadcast` | Signed-in fixture | Pass |
| `/pages/gt-league` | Signed-in fixture | Pass |
| `/pages/gt-rules` | Signed-in fixture | Pass |
| `/pages/gt-schedule` | Signed-in fixture | Pass |
| `/pages/gt-standings` | Signed-in fixture | Pass |
| `/pages/gt-league-team-standings` | Signed-in fixture | Pass |
| `/pages/gt-team-standings` | Signed-in fixture | Pass |
| `/pages/gt-stewarding` | Signed-in fixture | Pass |
| `/pages/gt-race-results` | Signed-in fixture | Pass |
| `/pages/gt-stats` | Signed-in fixture | Pass |
| `/pages/gt-records` | Signed-in fixture | Pass |
| `/pages/gt-archive` | Signed-in fixture | Pass |
| `/pages/indycar` | Signed-in fixture | Pass |
| `/pages/indycar-sporting-code` | Signed-in fixture | Pass |
| `/pages/indycar-standings` | Signed-in fixture | Pass |
| `/pages/indycar-schedule` | Signed-in fixture | Pass |
| `/pages/indycar-results` | Signed-in fixture | Pass |
| `/grrx-rally` | Signed-in fixture | Pass |
| `/grrx-rally/rules` | Signed-in fixture | Pass |
| `/grrx-rally/schedule` | Signed-in fixture | Pass |
| `/grrx-rally/standings` | Signed-in fixture | Pass |
| `/grrx-rally/results` | Signed-in fixture | Pass |
| `/gallery` | Signed-in fixture | Pass |
| `/partners` | Signed-in fixture | Pass |
| `/driver-comparison` | Signed-in fixture | Pass |
| `/driver-profile` | Signed-in fixture | Pass |
| `/driver-history` | Signed-in fixture | Pass |
| `/my-grr` | Account fixture | Pass |
| `/my-grr/settings` | Account fixture | Pass |
| `/privacy` | Signed-in fixture | Pass |
| `/admin` | Administrator fixture | Pass |
| `/admin/accounts` | Administrator fixture | Pass |
| `/admin/wrapped` | Administrator fixture | Pass |
| `/admin/sign-in` | Administrator fixture | Pass |
| `/admin/indycar` | Administrator fixture | Pass |
| `/admin/grrx-rally` | Administrator fixture | Pass |
| `/admin/cup` | Administrator fixture | Pass |
| `/admin/gt` | Administrator fixture | Pass |
| `/admin/gallery` | Administrator fixture | Pass |
| `/admin/partners` | Administrator fixture | Pass |
| `/admin/sponsorships` | Administrator fixture | Pass |
| `/missing-review-route` | Signed-in fixture | Pass |
| `/admin/indycar/seasons` | Administrator fixture | Pass |
| `/admin/indycar/points` | Administrator fixture | Pass |
| `/admin/indycar/schedule` | Administrator fixture | Pass |
| `/admin/indycar/results` | Administrator fixture | Pass |
| `/admin/gt/sporting-code` | Administrator fixture | Pass |
| `/admin/gt/seasons` | Administrator fixture | Pass |
| `/admin/gt/classes` | Administrator fixture | Pass |
| `/admin/gt/assignments` | Administrator fixture | Pass |
| `/admin/gt/teams` | Administrator fixture | Pass |
| `/admin/gt/points` | Administrator fixture | Pass |
| `/admin/gt/schedule` | Administrator fixture | Pass |
| `/admin/gt/results` | Administrator fixture | Pass |
| `/admin/gt/stewarding` | Administrator fixture | Pass |
| `/admin/gt/discord-announcements` | Administrator fixture | Pass |
| `/admin/cup/seasons` | Administrator fixture | Pass |
| `/admin/cup/schedule` | Administrator fixture | Pass |
| `/admin/cup/penalties` | Administrator fixture | Pass |
| `/admin/cup/sporting-code` | Administrator fixture | Pass |
| `/admin/grrx-rally/rules` | Administrator fixture | Pass |
| `/admin/grrx-rally/seasons` | Administrator fixture | Pass |
| `/admin/grrx-rally/roster` | Administrator fixture | Pass |
| `/admin/grrx-rally/formats` | Administrator fixture | Pass |
| `/admin/grrx-rally/scoring` | Administrator fixture | Pass |
| `/admin/grrx-rally/schedule` | Administrator fixture | Pass |
| `/admin/grrx-rally/results` | Administrator fixture | Pass |

## Release and rollback

1. Review the three code commits individually. Compare 01c8d74 to 91c5d60 for GT recovery, 91c5d60 to 67f6d4f for the previously deployed Rally files and 67f6d4f to 7f53c6e for this UI and QA pass. The older main checkout has independent local edits. Keep it intact.
2. Use an isolated checkout. Fetch again, verify main and the latest Pages production deployment, and reconcile any new release. Run all checks described above. Confirm the current migration ledger includes 0040, 0041, 0042 and 0044 before an approved release. Never reapply recovered migrations or fill 0024 and 0043 from an unrelated draft.
3. The default and production Wrangler sections name the same D1 database and gallery bucket. Treat hosted previews as read-only. Perform mutation testing only with the local fixture interceptors or separately provisioned storage. Verify public HTML, script loader, module, CSS, account boundary and API availability before considering release.
4. Only with explicit production approval, use the established reviewed main release process for grr-web-beta with the existing bindings, public Turnstile build key, pnpm build and dist. Keep the prior successful production deployment ID. Check public and authenticated navigation, standings, historical links, GT official results, Rally activation and cache freshness, then watch error and D1 metrics.
5. Before production release, closing the preview or leaving it unmerged has no production effect. After a separately approved release, the Pages rollback target is the previously verified successful production deployment, originally 8f52ceef-0d89-45e4-a005-9ff05a9ccf54. Recheck that ID at release time. This restores its exact GT release and its lack of Rally. For a code rollback retaining both series, rebuild the reconciled baseline in an isolated checkout and review first. No database reversal, force push or asset deletion belongs to either procedure.

### Review handoff

The [branch preview](https://codex-grr-quality-20261230.grr-web-beta.pages.dev/) uses the tested production-mode build. Automatic Git deployment 8bc91c06 failed. The deployment listing did not expose a build log or establish why. The direct Pages preview [283f9bbf](https://283f9bbf.grr-web-beta.pages.dev/) for 8357a31 succeeded. The loader, main JavaScript, stylesheet, league pages and GT admin files matched local SHA-256 hashes. Chrome at 768 × 1024 rendered home, GT standings, Rally results, Cup results, IndyCar standings, schedule, driver search and the catch-all with the proper HTTP statuses. All API responses in that browser check came from fixtures. Use the hosted preview for read-only review.

The last GT regression revealed an intermittent test failure because both the old and new tables could match the same driver and penalty during a session change. The check now waits for the selected session and verifies the profile URL. Three consecutive runs passed. This final adjustment affects the test and report only.

## Production readiness follow-up

The earlier handoff describes the initial QA builds. Commit 272a23f was subsequently previewed directly as c9c44a56. Its automatic preview build log identified the missing VITE_TURNSTILE_SITE_KEY. The preview environment now has that public build key. The value matched the live bundle and the widget's configured production domain. No server validation secret was added to preview. The existing production configuration includes both build and server variables. Key matching alone does not test a real submission.

The immutable and branch preview subdomains share D1 and R2 with production. The new preview code rejects API writes, omits the member session poll and Wrapped telemetry, and explains why submissions are disabled. Test account, administrative and submission flows using local intercepted fixtures. Older deployment URLs retain their original code.

The public route helper preserves the four driver IDs, class, season and team mode on old links. The footer uses the canonical Driver Search URL. The route boundary now resets errors after navigation without remounting a healthy administration dashboard at every tool change. In Chrome, Firefox and WebKit each five-visit GT and IndyCar administration journey made one initial state GET, preserved the historical season and recovered after a simulated route load failure. Run tests/browser/route-boundary.mjs against a production build to repeat these checks, including preview and live-host behavior under intercepted requests.

After the build key was present, the Pages Git builder reached Functions and failed on JSON import attributes in Wrangler 3.114.17. Middleware and sitemap now load the same route manifest through a small CommonJS module. Exercise both Wrangler 3.114.17 and current Wrangler when changing that boundary. In compiled worker tests, browser requests accepting both HTML and XML exposed a valid sitemap with a 404 status. The missing-page rule now applies only to actual HTML responses. Regression tests cover both sitemap and robots responses.

All 42 tracked migration names matched the remote ledger. No migrations or data writes are needed for this review branch. The local service and Function test totals are 63 and 47. Recheck main, the deployment and ledger before releasing. Production Git deployment is enabled. Merging the branch can publish the live site and requires explicit release approval. Use the existing Pages rollback target after checking that it still corresponds to the last successful production release.

## Follow-up preview checklist after 3ef81a5

- [x] Remove the 25-row height caps on public and administrative tables. Check wheel scrolling on Cup, GT, assignment and account tables, plus narrow-screen horizontal access.
- [x] Remove the video and sponsor pause buttons. Keep muted autoplay, the sponsor link, and the static reduced-motion presentation. Users without reduced motion enabled no longer have individual pause controls.
- [x] Reuse the Cup and GT hero, link grid, report cards and Discord callout for Rally. Keep season selection, the next race, provisional results, archive links and inactive views. Share the approved showcase list with the photo rails. Use a patterned fallback when no image is available.
- [x] Keep the Discord button in the navigation row or in the drawer. Run `node tests/browser/header-quality.mjs` for signed-in and signed-out users, three and four active leagues, enlarged text, open-drawer resize and motion preferences.
- [x] Align GT decision navigation, version selection, download, print and copy controls with the official document. Check narrow layouts, historical version recovery, race links and local exports via `tests/browser/stewarding.mjs`.

For the revised header, run tests/browser/header-quality.mjs in Chromium, Firefox and WebKit. Check keyboard focus, Escape, touch navigation and rotation at 768 × 1024 and 1024 × 768.

The deployment IDs and performance measurements above describe earlier review builds. Use the latest commit on the review branch to verify these five adjustments. No live release is included.
