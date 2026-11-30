# Time-to-Safety V3.0 Backend (`backend/`)

Multi-track Python 3.12 + FastAPI backend package with strict directory boundaries:

- **Product (`dev/product`)**: `app/main.py`, `app/core/`, `app/api/`, `app/services/`, `tests/api/`
- **Intelligence (`dev/intelligence`)**: `app/chief/`, `app/divisions/`, `app/agents/`, `app/providers/`, `app/safety/`, `tests/intelligence/`
- **Engines (`dev/engines`)**: `app/engine_adapters/`

All shared request/response types originate from `contracts/python/tts_contracts/`.
