# Bangladesh medicine catalogue snapshot

**Dataset:** BDMedData | **Snapshot:** December 2025 | **Total:** 51,755 product records

Source: DGDA registered-products portal, compiled and standardized by the BDMedData research team. The dataset contains Allopathic (35,015), Unani (8,263), Ayurvedic (5,138), Homeopathic/Biochemic (2,481), and Herbal (858) records.

**Attribution:** Absar S, Ahmed I, Sakib S, et al. *BDMedData: A Multi-Therapeutic Drug Dataset for Pharmacoinformatics and Public Health in Bangladesh*. Scientific Data (2026). DOI: https://doi.org/10.1038/s41597-026-08643-9. Dataset DOI: https://doi.org/10.34740/kaggle/ds/8100082. Project: https://ccds.ai/projects/BDMedData.

The article's data-availability statement reports CC0 licensing for the five JSON files. This is a convenience copy split into smaller JSON arrays for the app importer.

**Important:** This is a December 2025 snapshot, not a live registry feed. The DGHS national FHIR implementation guide (v0.4.7, dated 2026-10-12) separately references 39,196 DGDA finished-product concepts. That is a different terminology extract/count and is not imported into this app; the published ValueSet guide states that full expansion is not supported because of its size. Therefore this bundled catalogue is not represented as the latest live registry. Prices here are snapshot values, not guaranteed current retail prices. Check current DGDA registration, pack, strength, manufacturer and price before use. Curex Informatics' public data-status page counted 68,800 listed medicine brands on 2026-11-24, of which 41,775 carried a DGDA registration number. This is a larger live directory, but it is a separate proprietary compilation and no open bulk-download licence was identified during this work; it has therefore not been copied into this repository. Use https://curex.bd/brands for online cross-checking. The DGHS terminology reference is at https://fhir.dghs.gov.bd/core/0.4.7/ValueSet-dgda-registered-drugs.html. The catalogue is not a clinical monograph or prescribing recommendation.
