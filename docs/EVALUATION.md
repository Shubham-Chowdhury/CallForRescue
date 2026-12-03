# Automated evaluation

From the repository root with Python 3.12, install the workspace packages and run the evaluator:

```sh
python -m pip install -e ./contracts/python -e ./engines -e ./backend
python scripts/evaluate_scenario.py
```

Use the JSON `checks` and the process exit status as the automated rubric. The run uses `coastal-cyclone-demo-v3` with severity 1.0, a 10-minute safety buffer, and a disposable SQLite database. No account setup or service credentials are required.

| Check | Expected evidence |
| --- | --- |
| Baseline | 12,500 residents assigned and zero unresolved |
| Scheduled road closure at T+180 and immediate estuary bridge blockage | 10,700 assigned and 1,800 unresolved |
| Inland detour | The disrupted candidate route avoids the closing causeway and retains a 30.6-minute safety margin |
| Isolated estuary | Shelter-in-place status with no numeric time-to-safety estimate |
| Audit trail | All four deterministic engine IDs and six passing independent safety checks |
| World-state change | A new world-state version invalidates the earlier plan |
| Publication | Unauthenticated approval returns HTTP 401 and the briefing remains a draft |

For a UI check, follow the [project quickstart](../README.md#quickstart) and open the Command Centre. Apply the Demo V3 baseline and disruption presets in Schedule Closure. Inspect the map, evacuation receipts, shelter allocations, and safety review.

The rubric measures simulated behavior using CHIEF's deterministic fallback. Gemini quality, carrier delivery, and real-world forecasting accuracy require separate evidence.
