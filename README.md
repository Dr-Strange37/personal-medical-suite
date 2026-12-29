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
- Service worker cache and medicine importer cache are aligned at **medical-suite-v20**.
- Dataset remains BDMedData snapshot **2025-12**, 51,755 records across 24 chunks; dataset files and manifest are unchanged.
- Static syntax and repository/deployment checks are required; this is not an iPad runtime test.


## Prescription workflow upgrade (2026-12-29)
- Prescription workspace redesigned around patient lookup, recent clinical history, reusable specialty templates, structured clinical notes, medicine catalogue suggestions, bilingual print labels, and a cleaner print layout.
- Existing prescription records remain readable: legacy medicine item field names are supported by the print view.
- IndexedDB schema remains version **7**; this update uses existing stores and does not migrate or clear patient data.
- Service worker cache and medicine importer cache are aligned at **medical-suite-v20**.

- Prescription validation also permits a documented non-drug management plan without forcing an unnecessary medicine order.
