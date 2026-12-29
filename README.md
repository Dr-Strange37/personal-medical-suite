# personal-medical-suite
Personal offline prescription and medical management app


## Application version audit (2026-12-29)
- IndexedDB schema version: **7**. Both the main application and module initializer open version 7; the main upgrade handler creates every required store and index before modules initialize.
- Service worker cache version: **medical-suite-v17**.
- Bangladesh medicine catalogue snapshot: **2025-12** (51,755 source records; not a live feed).
- Local AI, NAS backup, and multi-user/staff roles are not implemented.
- Static source validation does not replace testing on the target iPad/Safari installation.
