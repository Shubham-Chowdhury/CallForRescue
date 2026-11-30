# Scenario & Historical Datasets (`data/`)

**Owner Track**: `dev/engines`

- `data/historical/` — Curated historical disaster replay datasets (`data_provenance = "historical_replay"`, `is_simulated = true`).
- `data/scenarios/` — Synthetic disaster scenarios and stress-test networks (`data_provenance = "simulated"`, `is_simulated = true`).

All datasets MUST conform to `ScenarioDataset` (`contracts/python/tts_contracts/scenarios.py`) and never be labeled as live real-world emergency telemetry.
