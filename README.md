# personal-medical-suite
Personal offline prescription and medical management app


## Application version audit (2026-12-29)
- IndexedDB schema version: **7**. Both the main application and module initializer open version 7; the main upgrade handler creates every required store and index before modules initialize.
- Service worker cache version: **medical-suite-v17**.
- Bangladesh medicine catalogue snapshot: **2025-12** (51,755 source records; not a live feed).
- Local AI, NAS backup, and multi-user/staff roles are not implemented.
- Static source validation does not replace testing on the target iPad/Safari installation.


## Application version audit (2026-12-29 — connection fix)
- Fixed a critical IndexedDB lifecycle bug: the module initializer no longer closes the main app's shared database connection.
- IndexedDB schema remains version **7**; no database schema migration was required.
- Service worker cache and medicine importer cache are aligned at **medical-suite-v18**.
- Dataset remains BDMedData snapshot **2025-12**, 51,755 records across 24 chunks; dataset files and manifest are unchanged.
- Static syntax and repository/deployment checks are required; this is not an iPad runtime test.
