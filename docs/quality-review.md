# Grassroots Racing website quality review

December 6, 2026 · Dedicated branch `codex/site-quality-review`

The branch implements changes to public racing pages, the member experience, Wrapped and administration. The main release decision is an existing privacy issue in the driver-comparison API. Its public response may include result rows associated with draft seasons. The issue requires an authorized backend change and a separate release decision.

## Source and release boundary

The original developer checkout had uncommitted work. This review used a separate linked Git worktree. Upstream commit `d1b7d59` predates Wrapped. The production homepage served the same hashed JS and CSS filenames as the December 4 release directory. Commit `e170d6d` records that release source to give the review a reproducible starting point. Matching frontend assets establish provenance for the frontend. They do not independently verify every deployed Function or migration.

Review the quality delta with `git diff e170d6d..codex/site-quality-review`. The quality commits require **zero new migrations, configuration changes, environment variables or runtime dependencies** relative to that release. Its pre-existing Wrapped Functions and migrations 0035 and 0036 appear in the separate baseline commit. Check release ancestry before integrating with a branch that predates Wrapped. This assignment made no deployment or production writes.

[Route, component, API and test inventory](quality-inventory.md)

## Implemented changes and evidence

| Priority | Problem in the release | Change and verification |
|---|---|---|
| P1 | The GT overview, championship leaders and standings assumed a fixed class list. An unfamiliar key could select the wrong data or render nothing. | Use the selected season’s class keys and display labels for both driver and team standings. Keep legacy AM/Pro lookup aliases. Exercised one through five classes, an unusually long label, a different historical class set, an empty class, a missing class and a 96-driver grid. |
| P1 | An unavailable class could remove other class leaders or recent results from the league overview. | Load standings groups independently and preserve the race panel. A failing group reports its own problem. A published class with zero rows gets an empty message. The fixture verifies all three states on the same page. |
| P1 | The public header logo had a WebP filename but AVIF content. The baseline Windows WebKit browser could not display it. | Encode the original artwork as a transparent WebP at its original dimensions. The updated logo decoded on every route in all three browser engines. |
| P1 | A small sponsor marquee downloaded a 1,882,106-byte original. Reduced-motion visitors also instantiated the homepage video. | Deliver an 18,078-byte lossless WebP derivative of the sponsor image. Retain the original asset. Render the existing Cup photograph for reduced motion and expose play/pause when the video is playable. |
| P1 | Keyboard focus could stay behind the mobile menu and photo overlay. | Focus the open menu, support Tab in both directions and Escape, restore focus and handle outside clicks, route changes and resize. The desktop league menu supports Escape. The photo lightbox and winner certificate share a native dialog. Verified gallery arrow navigation and restoration to its opener. |
| P1 | Schedule controls and long GT class filters exceeded the viewport. | Wrap filter groups, allow grid children to shrink and preserve horizontal scrolling inside statistical tables. The baseline had 22 route/width combinations with controls outside the viewport, including two aliases to GT standings. The revised matrix recorded zero. |
| P1 | Bright green buttons and selected states had insufficient text contrast. | Use a shared dark foreground on bright green controls and the established light green for the section label. Added explicit sort/selection semantics on the affected tables and filters. The 14-route automated audit fell from 14 flagged elements on seven routes to zero. |
| P1 | Wrapped scaled text and interactives down on short screens. Long names competed with branding in landscape exports. | Let tall slides flow and scroll, retain readable text and visible progress, distinguish vertical scrolling from horizontal swiping and preserve arrow-key controls. Adjust logo/avatar bounds and wrap long graphic row labels. Verified downloads in all three original sizes. |
| P1 | GT/Indy season-save failures could leave the form without a recoverable state. | Preserve entered values, disable duplicate saves while pending and re-enable controls with an error. Both mobile workflows failed one save and succeeded on retry. An in-memory test exercises the real GT save handler and its selected carry-over flags twice. |
| P2 | Mobile admin tool navigation consumed much of the viewport before the form. | Add a labeled native tool selector with the same destination and season query. Retain direct links on desktop. Make the roster and season table scroll regions keyboard-accessible. |
| P2 | No completed race, an unavailable service and a missing session had confusingly similar outcomes. | Give request failures an explicit retry, reserve the empty message for a valid season with no results and keep the selector available when a session is missing. Exercised stage selection and retry. |
| P2 | Long profile headers and closely named deletion controls were hard to use on phones. | Allow long names to wrap without displacing the initials fallback and make the final account deletion action distinguishable from the initial request. Verified cancellation and a profile with no photo and three league affiliations. |
| P2 | Valid driver profiles and some client-side entry points showed a “Page Not Found” title. | Correct the page title, description and social title for driver profiles, the driver comparison alias and the Wrapped index. Preserve existing search indexing directives. Verified profiles, the comparison alias and the true missing-page case. |

The existing GRR colors, compact tables, established display typography, photography and league identities remain visible throughout. Shared changes are confined to components with common behavior, including the overlay dialog, standings-group loading, season class lookup and administrative save feedback. The change to active selection includes programmatic state as well as color. The dark table and scroll containers retain the complete set of statistics.

## Racing, accounts and integrations

- **Cup and historical IndyCar.** The browser covered both active and historical league destinations, including schedules, rules and results. The Cup fixture exercises a completed event link and stage selection. Existing automated tests exercise playoff cutoffs, stage points, roster identity and penalty calculations. Historical IndyCar remains directly available when hidden in active navigation.
- **GT configuration.** A read-only check of the live public class list returned GT3 AM, GT3 Pro and GTP. The fixtures separately exercise the requested GTP, Gold, Silver and Bronze labels plus a fifth long name. The frontend follows the selected season’s configuration. An unavailable class catalog retains the legacy three-class fallback for compatibility. The review did not change the live season configuration.
- **Home, sponsor and gallery.** Tested Cup/GT active together, a single active league, all three active leagues, sponsor first visit and session dismissal, partial data and the gallery lightbox. Actual gallery submissions and partner messages were outside the live verification.
- **Driver history and My GRR.** Verified a long name, missing photo, one-race history, 240 starts each in Cup, GT and inactive IndyCar, guest access, unclaimed guidance and cancellation of an account deletion request. Existing backend tests cover account persistence, OAuth state and membership, permission renewal, claims, ambiguity, unlinking and selected profile-field visibility. Real Discord sign-in and private member accounts were not used.
- **Wrapped.** Tested opening a public story, next/previous state, short landscape layout, keyboard progress, replay and three downloaded PNG formats. Existing backend tests cover tied percentiles, small classes, historical results, eligibility, generation, launch/correction, public visibility and social preview output. The private administration screens were rendered with local fixtures.
- **Administrative scope.** The matrix covers every registered admin entry and league tool, including roster, results, schedules, points, Cup penalties, accounts/claims, gallery, sponsorships and Wrapped. Successful rendering is separate from testing each mutation. Database round trips specifically covered league activation and GT season creation/carry-over. Real roster updates, gallery moderation, external imports and admin writes were not performed on production.
- **Feature availability.** The release source has no separate member notification center, incident protest submission, penalty appeal submission or attendance workflow. Cup administrative penalties include appeals. An alternate dirty developer checkout contained additional race-weekend work. Bringing those features into this release requires a separate integration decision.

## Verification

| Check | Result |
|---|---|
| Build, lint, TypeScript | Passed on both builds. Frozen pnpm install. |
| Service regression tests | 51/51 passing. Covers Cup/GT schedules, standings-related logic, history, stage selection, sponsor session behavior and integration parsing. |
| Account, Wrapped and database tests | 28/28 at baseline, 30/30 on the review branch. The two added tests use a temporary in-memory SQLite database with release migrations. |
| Browser workflows | 23/23 passing in Chromium. Includes historical class selection, driver/team tables, sort/search, CSV/PNG, partial responses, zoomed text, member states, Wrapped, navigation and failed GT/Indy season saves. |
| Desktop browser engines | chromium 832, firefox 832, webkit 832. Each checked 64 route cases at 13 widths from 320 to 2560 pixels, including 820 × 390 landscape. |
| Touch emulation | iPhone 13 128, Pixel 7 128 route/orientation checks. Each device also opened the touch menu and navigated to GT standings. |
| Total revised layout checks | 2,752 passed. Zero recorded offscreen-control diagnostics, unexpected page-wide overflow, missing fixture paths or broken images. The prior Chromium baseline had 22 offscreen-control cases. |
| Accessibility | axe-core 4.10.3 checked WCAG A/AA tags across 14 representative states at 390 px. 14 baseline elements flagged for contrast, 0 on the review branch. Keyboard and focus checks ran separately. |

The screenshot viewer contains 42 matched pairs across 14 pages at 390, 768 and 1440 CSS pixels. The snapshots show the viewport with identical local data and reduced-motion preference. Visual inspection covered phone, tablet and desktop comparisons, the published home and GT standings pages, and the generated graphics. Automatic checks also inspect content, document width, image decoding, missing API fixtures, errors and controls extending outside the viewport. Horizontally scrollable table regions are intentional. Browser automation does not catch every pixel-level overlap or replace assistive-technology testing.

## Before and after performance

Seven alternating cold Chrome contexts per build, 390 × 844, reduced motion, local fixtures and no network or CPU throttling. Values below are medians. Asset bytes are decoded response bodies for unique same-origin static assets.

| Homepage metric | December 4 release | Review branch |
|---|---:|---:|
| Decoded static assets | 3,328,438 bytes | 1,480,009 bytes |
| First contentful paint | 36 ms | 36 ms |
| Largest contentful paint | 100 ms | 136 ms |
| Load event end | 52 ms | 53.5 ms |
| Cumulative layout shift | 0.0765 | 0.0765 |
| Long-task time above 50 ms through network idle | 0 ms | 0 ms |
| DOM elements | 295 | 301 |

The revised home loaded 1,848,429 fewer decoded asset bytes (55.5%). Median LCP increased by 36 ms in this run. These local samples do not measure field INP, network transfer after compression, CDN behavior or device battery cost.

The sponsor image saved 1,864,028 bytes per uncached use. The cross-browser logo weighs 21,750 bytes, up from 11,863. The TypeScript/Vite main JS grew from 707.09 to 711.47 kB (200.39 to 201.73 kB gzip). CSS changed from 166.65 to 167.98 kB (32.98 to 33.20 kB gzip). Vite still reports a main chunk above 500 kB. A reduced-motion home visit requests the photo and avoids constructing the video element. Normal-motion video transfer on a real mobile connection was not measured.

## Database, caching and privacy

| Priority and status | Evidence | Follow-up before changing behavior |
|---|---|---|
| **P0 · Open** | In `functions/api/driver-comparison.js`, season and race lists apply publication checks. Separate Cup, GT and Indy result reads do not consistently apply those checks, and their arrays are returned directly in a publicly cacheable response. GT’s display view also lacks the season publication predicate. This establishes a possible disclosure of draft results. Actual exposure in production was not verified. | Have the backend owner confirm the publication policy across all three series. With authorization, restrict result sets to eligible published events, add draft-versus-published isolation tests, and review already-cached responses as part of rollout. |
| **P1 · Open** | Driver Search and profile history retrieve whole-series result arrays. The SQLite query plans for the shipped result reads scan the GT and Indy event indexes. The Cup plan scans session entries, materializes stage totals and uses temporary B-trees. In the client, results are filtered again for each event. | Measure payload growth and D1 rows read with the existing observability helpers for representative seasons. Assess response scoping and grouping rows by event. Offline plans establish shape, not production latency or cardinality. |
| **P2 · Open** | The production build includes a single large JS entry. Global CSS combines historical and newer rules, with multiple breakpoints near one another. | Profile route loading on lower-end hardware before splitting bundles. Keep legacy paths, classes and assets until usage and deployment dependencies have been checked. |
| **P2 · Open** | Driver-comparison history has a legacy class-label map and falls back to the raw class key for unfamiliar historic labels. GT tables now read the season catalog, but the comparison dataset does not supply equivalent labels throughout. | Confirm historical label provenance with the data owner before changing historical presentation or the API contract. |
| **P2 · Open** | The first cold homepage paint/interactive timing is environment-sensitive. Asset savings did not establish a field Core Web Vitals improvement. | Measure real-device LCP and INP and review CLS attribution before expanding performance changes. |
| **P3 · Open** | Some existing architecture notes describe Cloudflare Access and an earlier admin origin. Fresh npm installation encountered optional platform package inconsistencies. | Reconcile release documentation and lockfile policy separately. The frozen pnpm install worked for this branch. |

The existing public cache keys include the complete request URL. Member/session responses and administrative pages use separate access checks and private/no-store handling. Source review included `functions/_middleware.js`, member security/auth helpers, public cache, Wrapped share handling, CSP headers, Turnstile and rendering of published sporting-code HTML. Static browser configuration references the public Turnstile key and storefront settings. Production administrators authenticate on the canonical host through the server’s role check. The account test suite exercised same-origin mutation checks and staff/super-admin role boundaries. This was a defensive source review, not a certification of all paths. The performance code uses the existing read and cache behavior.

The HTTP data client already supports a timeout, content-size limit and conditional reuse of successful reads. GT Discord delivery already implements request identifiers, constrained retries and timeouts. The Cup integration has parser and synchronization tests. Fourthwall, Discord, SimRacerHub, Twitch, YouTube, donations, remote image hosts and Cloudflare bindings retained their existing contracts. Live webhook delivery, checkout, streaming, account callbacks and cache invalidation were outside the local harness. No production D1 telemetry was collected.

## Reproduction and release review

1. Use Node 24 and a frozen pnpm install. Build with the repository’s public Turnstile site-key setting. An offline build can point `GRR_GEONAMES_SOURCE_DIR` at a complete local copy of its GeoNames source files. The review used the public test key and indexed 226,437 places.
2. Run `pnpm typecheck`, `pnpm lint`, `pnpm test`, `node --test tests/*.test.mjs` and `pnpm build`. The latter runs TypeScript, Vite, static SEO generation and the GeoNames indexer.
3. Supply Playwright and the browser binaries through the test environment. Set `PLAYWRIGHT_MODULE` if Playwright is outside the repo and `REVIEW_BROWSER` only when overriding the engine’s executable. For non-Chromium runs set `REVIEW_ENGINE` to `firefox` or `webkit`. Set `PLAYWRIGHT_BROWSERS_PATH` when using a separate browser cache. No browser tooling is a website runtime dependency.
4. Run `node tests/browser/review.mjs <output-directory>`. Use the same runner with `REVIEW_DIST` pointing to the baseline build and `REVIEW_BASELINE=1` to collect the comparison. Separate directories keep the evidence intact. `REVIEW_DEVICE` accepts the Playwright descriptors “iPhone 13” or “Pixel 7”.
5. Run `node tests/browser/workflows.mjs <output.json>`. Set `REVIEW_EXPORTS` to keep the actual graphics. With `AXE_SCRIPT` pointing to axe-core’s browser script, run `node tests/browser/accessibility.mjs <output.json>`. The revised audits fail for unexpected axe violations or missing API fixtures.
6. Run `node tests/browser/performance.mjs <baseline-dist> <revised-dist> <output.json>` after other browser jobs finish. All review harnesses use local generated data and intercepted requests. The distinct live inspections used public reads only.

**Manual release checkpoint.** Review the P0 publication boundary, reconcile the production baseline, compare the images and rehearse a GT season save in an authorized staging environment. Physical iOS/Android, mobile browser toolbar and on-screen keyboard behavior, VoiceOver/NVDA, the native share sheet, clipboard permissions and real provider integrations remain manual checks. Production field INP and real cache invalidation also remain unverified. The branch is ready for manual review.
