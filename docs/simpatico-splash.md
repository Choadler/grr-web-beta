# Simpatico sponsor splash

The shared app shell mounts `SimpaticoSplash.tsx` on every route. The splash opens on the initial route once per tab session, including direct arrivals on league pages. It does not reopen on internal navigation or refresh. Route changes and page hiding close the modal and clean up its effects.

The guarded sessionStorage key is `grr:simpatico-splash:tab-seen`. It is written and verified at opening. The previous lifetime localStorage marker (`grr:simpatico-splash:seen`) is ignored and left untouched. No account or server tracking is involved. Storage failures skip the splash.

A new independent browser tab starts with fresh sessionStorage. Browser Duplicate Tab, restored sessions, and tabs explicitly created with an opener may inherit sessionStorage, depending on the browser, and can retain the seen marker. The website cannot reliably distinguish every browser-created clone from a refresh using sessionStorage alone.

The document gate and component claim ref preserve Strict Mode behavior and prevent duplicate openings. Initial-route checks prevent late opening after navigation. Native modal behavior, explicit background inertness, focus trapping, and scroll cleanup are retained. Dismissal returns focus to the previously focused element or the current main content. Continue simply dismisses on the current page; external anchors preserve their original destinations.

## Local testing

Open the development site in a new independent tab to see the splash again. To reset an existing local development tab in its browser console:

```js
sessionStorage.removeItem('grr:simpatico-splash:tab-seen')
location.reload()
```

The source export was decoded as data. Its two logos and used Aktiv Grotesk bold faces are under `public/assets/simpatico/`; no bundled runtime or preview controls are shipped. Scoped splash styles remain in `src/styles/global.css`.

## Checks

Six focused Node tests cover initial Home and non-Home arrivals, refresh/remount suppression, independent tab storage, route matching, existing markers, and failed storage. Typecheck, lint, and production build are also run. The existing full suite has an unrelated `combinedSchedule.test.ts` module-resolution failure noted during the original integration.
