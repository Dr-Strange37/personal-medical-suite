# personal-medical-suite
Personal offline prescription and medical management app


## Application version audit (2026-12-29)
- IndexedDB schema version: **7**. Both the main application and module initializer open version 7; the main upgrade handler creates every required store and index before modules initialize.
- Service worker cache version at that audit point: **medical-suite-v17** (superseded by the v20 and v21 audits below).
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


## Shifa branding and ZilSoft-inspired rebuild (2026-12-29)
- Public-facing application name and PWA name changed to **Shifa**. Repository slug and IndexedDB database name intentionally remain unchanged to preserve the installed app origin and existing local records.
- Service worker and medicine-import cache aligned at **medical-suite-v21**; module importer cache updated to the same version.
- Next rebuild scope follows ZilSoft's publicly documented workflows: automatic patient registration identifiers, barcode-ready patient lookup (ID / registration / mobile / address), patient autofill, disease suggestions, brand/generic/indication medicine search, Bangla/English prescription templates, custom pad and headerless printing, file/image attachments, backup/restore, appointments/serial workflow, and optional SMS integration where a supported provider is available.
- ZilSoft's proprietary source and authenticated internal UI are not publicly available; Shifa will reproduce documented workflows and provide its own implementation, not copy private code or claim pixel-identical parity.
- No patient/clinical data stores were cleared or migrated. IndexedDB schema remains version **7**.


## Shifa patient registry update (2026-12-29)
- Added address to patient registration and made patient lookup match name, mobile, address, numeric patient ID, and registration number.
- New patients receive a deterministic human-readable registration number in the format **SHF-YYYY-000001**, derived from the auto-incremented patient ID. Existing patients retain their original IDs; missing registration numbers are generated for display and when that patient is next edited.
- Patient profiles now show patient ID, registration number, and address. Existing patient records are updated additively; no store clearing or schema migration.
- Latest IndexedDB schema remains **7**. Service worker and importer cache remain aligned at **medical-suite-v21**. PWA manifest name is **Shifa**.


## Shifa chamber workflow and prescription-pad update (2026-12-29)
- Appointments now support patient lookup by name, mobile, registration number, ID and address; chamber/date-specific automatic serial numbers; new/follow-up/report-review/procedure visit types; scheduled/arrived/completed/cancelled statuses; daily queue counts; print-ready serial tokens; and searchable appointment history.
- Serial numbers are not reused after a cancellation within the same chamber/date. Existing appointments without serials remain visible in history.
- Added local doctor/chamber profile fields (doctor, qualification, BMDC registration, chamber, address, phone, custom pad header and footer) in Settings. New prescription forms can reuse saved practice details.
- Prescription printing now supports custom-header or blank-paper layout, and includes patient demographic/registration details. Previously saved prescriptions remain compatible; older records use the default print layout.
- Medicine catalogue matching now includes the dataset's "Use for" indication text, in addition to brand, generic, strength, form, manufacturer and DAR. Diagnosis suggestions are derived only from the user's previously saved local clinical records and prescriptions.
- No IndexedDB schema change: version **7**. Service Worker and importer cache aligned at **medical-suite-v22**.


## Shifa ZilSoft-inspired workspace and payment ledger (2026-12-29)
- Reworked desktop navigation into a compact horizontal clinical toolbar; prescription workspace uses a patient/history panel alongside the clinical writing and medicine order panel, with a stacked responsive layout on narrower screens.
- Added A4, A5 and Letter prescription page sizes, custom pad-header / blank-paper printing, saved doctor/chamber profile defaults, patient demographic snapshot, and local diagnosis suggestions from the user's own prior clinical records and prescriptions.
- Added a Payments module for patient-linked consultation fee records, amount, method, status, optional appointment/serial linkage, search, and collected/unpaid totals.
- IndexedDB schema upgraded from 7 to 8 additively to create the payments store with patient/date/appointment indexes. Existing stores and patient records are retained. Older encrypted backups without a payments array remain restorable (payments restore as empty).
- Service Worker and importer cache aligned at medical-suite-v27; modules.js remains in the precache.
- ZilSoft's public screenshots and feature pages informed the compact top-toolbar, patient-details/clinical-note/medicine-order split, appointments/serials and payment workflow. Private source code and undocumented internals are not available, so this is a Shifa-native implementation of the public workflow.

- Final cache revision for the schema-v8 payments release: **medical-suite-v27**.

- Patient profiles now render a standards-based Code 39 barcode for the registration number, suitable for compatible barcode scanners. Final cache revision: **medical-suite-v27**.

- Prescription patient context now shows visit number and last-visit date based on the local visit history; the visit number is saved with each new prescription. Payment entry now requires an entered amount. Final cache revision: **medical-suite-v27**.

- Encrypted backups now include the local doctor/chamber profile stored in appMeta as well as payments; older backup files without these optional stores remain compatible. Final cache revision: **medical-suite-v27**.


## Shifa completion pass (2026-12-29)
- Current IndexedDB schema is **8** in both the main application and module initializer. The payments store and appMeta store are present; no schema migration or patient-data deletion was performed in this pass.
- Service Worker cache and medicine importer cache are both **medical-suite-v27**. modules.js is included in the Service Worker precache.
- Added multiple chamber / prescription-pad profiles stored in appMeta (no schema change). Appointment chamber input offers saved chamber names; prescription creation can select a chamber-specific header and footer. Existing appointments and prescriptions are retained.
- Added Shifa Arabic wordmark SVG and registered it as the PWA icon. App name remains Shifa; repository slug and IndexedDB database name remain unchanged.
- Medicine dataset manifest remains BDMedData snapshot **2025-12**, 51,755 records across 24 JSON chunks. It is a static snapshot, not live pricing or a live DGDA feed.
- GitHub Actions push workflow and commit status endpoints returned no runs/statuses for the prior release; Pages deployment remains unverified until the live URL is checked.
- Live IndexedDB data is not encrypted at rest. Encrypted backup protects exported backup files only. Do not store real patient information until an independently reviewed encryption and recovery design has been implemented and tested.
- Not implemented in this offline-only release: cloud sync, NAS backup automation, built-in AI, staff/role permissions, and direct SMS gateway sending. These require additional infrastructure, credentials, or security design and cannot safely be represented as completed.

- Final post-branding cache revision: **medical-suite-v28** in both the Service Worker and medicine importer; the Arabic SVG mark is included in the offline precache.


## Prescription editor correction (2026-12-29)
- Rebuilt the prescription workspace around writing and editing saved prescriptions. Existing prescription records can be reopened in the editor, updated in place, duplicated as a new prescription, printed, or deleted without deleting patient/clinical records.
- Editor includes patient search and history, clinical templates, editable clinical sections, multiple reorderable medicine rows with local catalogue suggestions, chamber/pad selection, blank-paper or custom-header printing, paper-size selection, and a searchable saved-prescription list.
- Medicine rows can be added, removed, duplicated, and reordered. Existing saved prescriptions remain in the same IndexedDB store; no schema change.
- Prescription editor CSS was updated for a two-column desktop layout and responsive tablet/mobile layout. Service Worker and medicine importer caches aligned to **medical-suite-v29**.
- Static syntax validation performed after this correction; runtime and iPad print behavior still require user-side testing.

- Final prescription-editor cache revision: **medical-suite-v30**. The Save & Print control has a single save handler to prevent duplicate submissions.
