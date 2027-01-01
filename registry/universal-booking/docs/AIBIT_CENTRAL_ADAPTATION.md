# Central AiBit adaptation

The canonical distribution source is `registry/universal-booking/`.

The original standalone project remains unchanged.

Imported production source omits development demo fixtures, the demo role toolbar, environment files, and credentials.

Admin and staff UIs remain nested under `src/modules/universal-booking/` so relative imports to `../../booking/` continue to resolve.

Frontend-only installations require `--backend-url` pointing at a compatible Universal Booking API. The host must still provide authentication through the booking auth adapter.

Generated Next.js pages import the booking module through relative paths and wrap `useSearchParams()` in `Suspense` so production builds do not require a host `@/` alias.

Shared-core migrations `019` and `020` stay installed even when payment or package features are disabled, because core booking repositories depend on those columns and tables. Migration `020` skips package-table alterations when `package-booking` omitted those tables. Enabling `package-booking` later applies `008` and `022`. Databases that already applied the original `020` keep that stored checksum; migrate accepts only that verified historical checksum after confirming the original `020` schema, including package tables and columns.

The production reminder worker is `backend/jobs/reminderWorker.js`. Standalone development scripts such as `scripts/worker.js` remain development-only and are not part of the packaged production inventory. Preset catalog seeding uses `backend/seedPresetCatalog.js`.

Staff Portal and Admin both require host authentication through the booking auth adapter. Unauthenticated users cannot open the staff workspace. Feature disable is non-destructive: fresh installs may omit independently owned optional files, while later disable keeps installed files and data and only turns the feature off.
