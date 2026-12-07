# Route, component and API inventory

This inventory describes the December 4 release and the quality branch. The runtime matrix and interaction tests have different coverage. See the verification section of the quality review.

## Routed screens

| Route pattern | Rendered entry | Availability |
|---|---|---|
| `/` | `Home` | Public |
| `/wrapped` | `WrappedIndex` | Campaign state and visibility apply |
| `/wrapped/:year` | `WrappedPersonal` | Member or signed-out state |
| `/wrapped/:year/community` | `WrappedPublic` | Campaign state and visibility apply |
| `/wrapped/:year/driver/:slug` | `WrappedPublic` | Campaign state and visibility apply |
| `/schedule` | `SchedulePage` | Public |
| `/donate` | `DonatePage` | Public |
| `/pages/grr-cup-series` | `CupLandingPage` | Public |
| `/pages/cup-series-sporting-code` | `CupSportingCodePage` | Public |
| `/pages/cupstandings` | `CupStandingsPage` | Public |
| `/pages/cup-series-schedule` | `CupSchedulePage` | Public |
| `/pages/cup-latest-race-results` | `CupResultsPage` | Public |
| `/pages/cup-stats` | `CupStatsPage` | Public |
| `/pages/cup-archive` | `CupArchivePage` | Public |
| `/pages/broadcast` | `CupBroadcastPage` | Public |
| `/pages/gt-broadcast` | `GtBroadcastPage` | Public |
| `/pages/gt-league` | `GtLandingPage` | Public |
| `/pages/gt-rules` | `GtRulesPage` | Public |
| `/pages/gt-schedule` | `GtSchedulePage` | Public |
| `/pages/gt-standings` | `GtStandingsPage` | Public |
| `/pages/gt-league-team-standings` | `Navigate` → `/pages/gt-standings` | Compatibility URL |
| `/pages/gt-team-standings` | `Navigate` → `/pages/gt-standings` | Compatibility URL |
| `/pages/gt-race-results` | `GtResultsPage` | Public |
| `/pages/gt-stats` | `GtStatsPage` | Public |
| `/pages/gt-records` | `Navigate` → `/pages/gt-stats?view=records` | Compatibility URL |
| `/pages/gt-archive` | `GtArchivePage` | Public |
| `/pages/indycar` | `IndyLandingPage` | Historical and directly reachable when inactive |
| `/pages/indycar-sporting-code` | `IndySportingCodePage` | Historical and directly reachable when inactive |
| `/pages/indycar-standings` | `IndyStandingsPage` | Historical and directly reachable when inactive |
| `/pages/indycar-schedule` | `IndySchedulePage` | Historical and directly reachable when inactive |
| `/pages/indycar-results` | `IndyResultsPage` | Historical and directly reachable when inactive |
| `/gallery` | `GalleryPage` | Public |
| `/driver-comparison` | `DriverComparisonPage` | Compatibility URL |
| `/driver-profile` | `DriverProfilePage` | Public |
| `/driver-history` | `DriverComparisonPage` | Public |
| `/my-grr` | `MemberPage` | Member experience with signed-out prompt |
| `/my-grr/settings` | `MemberPage` | Member experience with signed-out prompt |
| `/privacy` | `AccountPrivacyPage` | Public |
| `/admin` | `AdminPage` | Administrator |
| `/admin/accounts` | `MemberAdminPage` | Administrator |
| `/admin/wrapped` | `WrappedAdminPage` | Administrator |
| `/admin/sign-in` | `MemberAdminSignIn` | Sign-in entry |
| `/admin/indycar/:tool?` | `IndycarAdminPage` | Administrator |
| `/admin/cup/:tool?` | `CupAdminPage` | Administrator |
| `/admin/gt/:tool?` | `GtAdminPage` | Administrator |
| `/admin/gallery` | `GalleryAdminPage` | Administrator |
| `/admin/sponsorships` | `SponsorshipAdminPage` | Administrator |
| `/*` | `Missing` | Unmatched path |

The Pages middleware also redirects the legacy driver-comparison path to driver-history. The bare production host redirects to www. Its Wrapped preview handler uses a share identifier and can serve a 1200 × 630 PNG.

### League administration

| Section | Routable tools |
|---|---|
| Cup | `seasons`, `schedule`, `penalties`, `sporting-code` |
| GT | `sporting-code`, `seasons`, `assignments`, `teams`, `points`, `schedule`, `results`, `discord-announcements` |
| IndyCar | `seasons`, `points`, `schedule`, `results` |

## Components and styles

| Source group | Implementations |
|---|---|
| `src/pages` | `AdminPage`, `CupAdminPage`, `DriverComparisonPage`, `DriverProfilePage`, `GalleryAdminPage`, `GalleryPage`, `GtAdminPage`, `MemberAdminPage`, `MemberPage`, `SchedulePage`, `SponsorshipAdminPage`, `WrappedAdminPage`, `WrappedPage` |
| `src/pages/league` | `LeaguePages` |
| `src/components` | `DriverAchievementBadges`, `DriverLocation`, `DriverProfileLink`, `HomeStats`, `LeagueStatusProvider`, `MemberDriverStats`, `MemberNavigation`, `OverlayDialog`, `RacingProfileSettings`, `Seo`, `SimpaticoSplash`, `SponsorMarquee`, `WrappedStory` |
| `src/components/league` | `ChampionshipLeaders`, `CupPenaltyReport`, `CupSchedule`, `CupSportingCode`, `DataTable`, `GtSchedule`, `GtSportingCode`, `LeagueCountdown`, `LeagueNav`, `LeagueOverview`, `LeaguePhotoRails`, `LiveDataTable`, `RaceResultsExplorer`, `ScheduleDriverMark`, `SeasonChampionCelebration`, `SportingCode`, `States` |
| `src/components/gallery` | `HomeGallery`, `PhotoLightbox`, `TurnstileWidget` |
| `src/components/admin` | `CupPenaltyAdmin`, `CupScheduleAdmin`, `GtDiscordAnnouncements`, `GtScheduleLogoEditor`, `ImportSourceViewer`, `LeagueAdminNav`, `LeagueStatusSwitch`, `SponsorPopupSwitch`, `SportingCodeAdmin`, `useAdminSave` |

The root shell in `src/App.tsx` contains the header, primary navigation, homepage, sponsor form, donation page and footer. LeaguePages composes overview, schedule, sporting code, archive, broadcast, statistics, standings and results screens. Account settings and racing identity are separate entities. The league tables retain their compact, horizontally scrollable layout.

- `src/styles/donate.css` uses media-query widths in CSS pixels 800.
- `src/styles/global.css` uses media-query widths in CSS pixels 360, 390, 480, 520, 580, 600, 640, 700, 760, 768, 800, 900, 901, 960, 961, 1020, 1100, 1101, 1560.
- `src/styles/member.css` uses media-query widths in CSS pixels 480, 540, 600, 1100, 1101.
- `src/styles/wrapped.css` uses media-query widths in CSS pixels 600, 640, 1101, 1180.

Global custom properties define the content width, display typeface, surfaces, borders, muted text, green accents and radii. Member and Wrapped screens have scoped styles. The shared action color, dense table affordances and native overlay remain compatible with those styles.

## Cloudflare Functions

| File-based endpoint | Request entry | Dispatch values visible in the handler |
|---|---|---|
| `/admin/api/accounts/*` | method dispatch | `config`, `index`, `approve`, `deny`, `permission`, `refresh`, `link`, `unlink`, `suspend`, `reinstate`, `complete_deletion`, `revoke_sessions`, `session` |
| `/admin/api/cup-penalties/*` | GET, POST | `createPenalty`, `updatePenalty`, `updateSanction` |
| `/admin/api/cup/*` | GET, POST | `discover`, `sync`, `setActive`, `setComplete`, `configure` |
| `/admin/api/cup/schedule` | method dispatch | See route handler |
| `/admin/api/gallery/*` | GET, POST | `approveAll`, `approve`, `reject`, `update`, `delete` |
| `/admin/api/gt/*` | GET, POST | `saveSeason`, `savePoints`, `saveTeam`, `deleteTeam`, `saveEvent`, `deleteEvent`, `saveAssignment`, `moveAssignmentClass`, `saveAssignments`, `deleteAssignment`, `deleteResults`, `publishResults`, `saveResults` |
| `/admin/api/gt/announcements` | method dispatch | `retry`, `post` |
| `/admin/api/gt/schedule-logo` | method dispatch | See route handler |
| `/admin/api/indycar/*` | GET, POST | `saveSeason`, `savePoints`, `saveEvent`, `deleteEvent`, `deleteResults`, `publishResults`, `saveResults` |
| `/admin/api/league-status` | PUT | See route handler |
| `/admin/api/sponsor-popup` | PUT | See route handler |
| `/admin/api/sponsorships/*` | GET, POST | `update`, `delete` |
| `/admin/api/sporting-code` | GET, POST | `saveDraft`, `publish`, `restoreRevision` |
| `/admin/api/wrapped` | method dispatch | `save`, `generate`, `regenerate_driver`, `resume`, `launch`, `correct`, `banner`, `state` |
| `/api/account/*` | method dispatch | `auth/start`, `auth/callback`, `sign-out`, `sync`, `delete`, `session`, `link-matches`, `hometowns`, `racing-profile`, `drivers`, `claims`, `withdraw` |
| `/api/cup-logo/:id` | GET | See route handler |
| `/api/cup-penalties` | GET | See route handler |
| `/api/cup` | GET | `history` |
| `/api/driver-comparison` | GET | See route handler |
| `/api/driver-profile` | GET | See route handler |
| `/api/gallery/*` | GET, POST | See route handler |
| `/api/grr-stats` | GET | See route handler |
| `/api/gt-logo/:id` | GET | See route handler |
| `/api/gt` | GET | `history`, `career` |
| `/api/indycar` | GET | See route handler |
| `/api/league-status` | GET | See route handler |
| `/api/sponsor-popup` | GET | See route handler |
| `/api/sponsorship` | POST | See route handler |
| `/api/sporting-code` | GET | See route handler |
| `/api/wrapped/*` | method dispatch | `unlock`, `visibility`, `shared_entry`, `community_view`, `me`, `event`, `catalog`, `profile`, `avatar`, `community`, `driver` |

A wildcard denotes a Pages catch-all. Request bodies or query parameters can select multiple operations on one route. The account and Wrapped families combine public reads, session-specific reads and authenticated writes. Actions in this table are source inventory only.

## Data, integrations and test suites

| Group | Source files |
|---|---|
| `src/config` | `countryCodes.ts`, `gtCars.ts`, `gtRoster.ts`, `integrations.ts`, `schedules.ts`, `site.ts` |
| `functions/_shared` | `cupPenalties.js`, `cupSchedule.js`, `cupSrh.js`, `d1Observability.js`, `geonames-index.js`, `gt-schedule-logo.js`, `gtCarNames.js`, `gtDiscord.js`, `gtDropWeeks.js`, `gtTrackNames.js`, `member-auth.js`, `member-drivers.js`, `member-location.js`, `member-security.js`, `publicCache.js`, `schedule-logo.js`, `turnstile.js`, `wrapped-social.js`, `wrapped-source.js`, `wrapped-stats.js`, `wrapped.js` |
| `tests` | `member-accounts.test.mjs`, `season-review.test.mjs`, `wrapped.test.mjs` |
| `src/services` | `combinedSchedule.test.ts`, `cupChase.test.ts`, `cupHistoryStats.test.ts`, `cupPenaltyLogic.test.ts`, `cupResultMapping.test.ts`, `cupScheduleApi.test.ts`, `cupSrhParser.test.ts`, `cupSync.test.ts`, `driverComparisonStats.test.ts`, `gtCars.test.ts`, `gtScheduleApi.test.ts`, `raceSessionSelection.test.ts`, `simpaticoSplash.test.ts` |

The read-only database plan and access-control findings are in the quality review. Existing source documents in docs describe the historical migration and integrations. The release code takes precedence where earlier documentation disagrees.
