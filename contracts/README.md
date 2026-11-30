# Canonical Contracts (`contracts/`)

This directory holds the **single source of truth** for shared data structures and API payloads across Time-to-Safety V3.0:

- `contracts/python/tts_contracts/` — Canonical Pydantic v2 models (`tts-contracts`).
- `contracts/json_schema/` — Draft 2020-12 JSON Schemas generated directly from `tts_contracts`.

## Governance Rules

1. Never edit files in `contracts/json_schema/` by hand. Regenerate them with:
   ```bash
   python scripts/export_json_schemas.py
   ```
2. Keep `fixtures/api/` and `frontend/src/types/contracts.ts` synchronized whenever `tts_contracts` changes.
3. Validate contracts and fixtures with:
   ```bash
   python scripts/validate_foundation.py
   ```
