# Sample API Fixtures (`fixtures/api/`)

All fixtures in this directory conform strictly to `contracts/python/tts_contracts/` and `contracts/json_schema/*.schema.json`.

- **Intelligence** uses these payloads to verify candidate plan structure and safety gate verdicts.
- **Engines** uses these payloads as reference schema targets for `EngineAdapterPort` outputs.
- **Product** uses these payloads in Phase 01 backend API contract tests and frontend fixture previews.

All scenario fixtures represent **simulated or historical replay prototype data** (`is_simulated: true`).
