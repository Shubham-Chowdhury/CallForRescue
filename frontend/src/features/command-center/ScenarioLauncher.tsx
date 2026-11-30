import { Play, RefreshCw, SlidersHorizontal } from "lucide-react";
import { EmptyState, ErrorState, LoadingState } from "../../components/StatePanels";
import { getScenarioTopology } from "../../fixtures/scenarioTopologies";
import type {
  ProviderType,
  ScenarioMetadata,
  ScenarioRunRequest,
} from "../../types/contracts";

const MOCK_TOGGLEABLE_SEGMENTS = ["SEG-BRIDGE-SOUTH", "SEG-NORTH-OVERPASS"] as const;

export interface ScenarioLauncherProps {
  scenarios: ScenarioMetadata[];
  providerFilter: ProviderType | "ALL";
  onChangeProviderFilter: (value: ProviderType | "ALL") => void;
  selectedScenarioId: string;
  onSelectScenarioId: (scenarioId: string) => void;
  requestedBy: string;
  onChangeRequestedBy: (value: string) => void;
  severityMultiplier: number;
  onChangeSeverityMultiplier: (value: number) => void;
  safetyBufferMinutes: number;
  onChangeSafetyBufferMinutes: (value: number) => void;
  blockedSegments: string[];
  onToggleBlockedSegment: (segmentId: string) => void;
  onApplyDemoPreset?: (preset: {
    scenarioId: string;
    severityMultiplier: number;
    safetyBufferMinutes?: number;
    blockedSegments: string[];
  }) => void;
  isLoadingCatalog: boolean;
  isRunningScenario: boolean;
  error: { code?: string; message: string } | null;
  onReloadCatalog: () => void;
  onLaunchScenario: (request: ScenarioRunRequest) => void;
}

/**
 * Scenario Catalog & Launcher panel (`PRD-103` + Step 11 Demo Presets).
 */
export function ScenarioLauncher({
  scenarios,
  providerFilter,
  onChangeProviderFilter,
  selectedScenarioId,
  onSelectScenarioId,
  requestedBy,
  onChangeRequestedBy,
  severityMultiplier,
  onChangeSeverityMultiplier,
  safetyBufferMinutes,
  onChangeSafetyBufferMinutes,
  blockedSegments,
  onToggleBlockedSegment,
  onApplyDemoPreset,
  isLoadingCatalog,
  isRunningScenario,
  error,
  onReloadCatalog,
  onLaunchScenario,
}: ScenarioLauncherProps) {
  const selectedScenario = scenarios.find(
    (item) => item.scenario_id === selectedScenarioId
  );
  const selectedTopology = getScenarioTopology(selectedScenarioId);
  const toggleableSegments: readonly string[] = selectedTopology
    ? selectedTopology.road_segments.map((s) => s.segment_id)
    : MOCK_TOGGLEABLE_SEGMENTS;
  const usesIntegratedCatalog = scenarios.some(
    (s) => s.scenario_id === "coastal-cyclone-hist-01"
  );

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedScenario) {
      return;
    }
    onLaunchScenario({
      scenario_id: selectedScenario.scenario_id,
      provider_type: selectedScenario.provider_type,
      requested_by: requestedBy.trim() || "eoc-analyst-01",
      severity_multiplier: severityMultiplier,
      blocked_road_segment_ids: blockedSegments,
      safety_buffer_minutes: safetyBufferMinutes,
    });
  };

  return (
    <section
      className="tts-panel tts-stack"
      aria-label="Scenario catalog and launcher"
    >
      <div className="tts-panel__header">
        <h2 className="tts-panel__title">
          <SlidersHorizontal size={18} aria-hidden="true" />
          Scenario Catalog &amp; Launcher
        </h2>
        <button
          type="button"
          className="tts-btn-secondary"
          onClick={onReloadCatalog}
          disabled={isLoadingCatalog}
        >
          <RefreshCw size={14} aria-hidden="true" />
          Refresh
        </button>
      </div>

      {onApplyDemoPreset ? (
        <div className="tts-form-group">
          <span className="tts-label">Curated Demonstration Scenarios</span>
          <div className="tts-chip-group">
            <button
              type="button"
              className="tts-chip"
              onClick={() =>
                onApplyDemoPreset(
                  usesIntegratedCatalog
                    ? {
                        scenarioId: "coastal-cyclone-hist-01",
                        severityMultiplier: 0.5,
                        safetyBufferMinutes: 5,
                        blockedSegments: [],
                      }
                    : {
                        scenarioId: "coastal-cyclone-sim-01",
                        severityMultiplier: 1.0,
                        safetyBufferMinutes: 10,
                        blockedSegments: ["SEG-BRIDGE-SOUTH"],
                      }
                )
              }
            >
              1. Feasible Evacuation
            </button>
            <button
              type="button"
              className="tts-chip"
              onClick={() =>
                onApplyDemoPreset(
                  usesIntegratedCatalog
                    ? {
                        scenarioId: "coastal-cyclone-hist-01",
                        severityMultiplier: 0.5,
                        safetyBufferMinutes: 5,
                        blockedSegments: ["SEG-DIRECT-ESCAPE-4"],
                      }
                    : {
                        scenarioId: "riverine-flood-hist-2023",
                        severityMultiplier: 1.3,
                        safetyBufferMinutes: 10,
                        blockedSegments: ["SEG-BRIDGE-SOUTH"],
                      }
                )
              }
            >
              2. Tight-Margin Closure
            </button>
            <button
              type="button"
              className="tts-chip"
              onClick={() =>
                onApplyDemoPreset(
                  usesIntegratedCatalog
                    ? {
                        scenarioId: "flash-flood-sim-02",
                        severityMultiplier: 1.0,
                        safetyBufferMinutes: 10,
                        blockedSegments: ["SEG-EMBANKMENT-ACCESS-1"],
                      }
                    : {
                        scenarioId: "coastal-cyclone-sim-01",
                        severityMultiplier: 2.0,
                        safetyBufferMinutes: 10,
                        blockedSegments: ["SEG-BRIDGE-SOUTH", "SEG-NORTH-OVERPASS"],
                      }
                )
              }
            >
              3. Safety Gate Rejected
            </button>
          </div>
        </div>
      ) : null}

      <div className="tts-form-group">
        <label className="tts-label" htmlFor="provider-filter">
          Prediction Provider Filter
        </label>
        <select
          id="provider-filter"
          className="tts-select"
          value={providerFilter}
          onChange={(event) =>
            onChangeProviderFilter(event.target.value as ProviderType | "ALL")
          }
        >
          <option value="ALL">All Providers</option>
          <option value="synthetic_simulation">Synthetic Simulation</option>
          <option value="historical_replay">Historical Replay</option>
          <option value="external_adapter">External Adapter (Sandbox)</option>
        </select>
      </div>

      {error ? (
        <ErrorState
          code={error.code}
          message={error.message}
          onRetry={onReloadCatalog}
        />
      ) : null}

      {isLoadingCatalog ? (
        <LoadingState message="Loading registered scenario catalog..." />
      ) : scenarios.length === 0 ? (
        <EmptyState
          title="No scenarios match this provider"
          description="Select All Providers or refresh the catalog."
        />
      ) : (
        <div
          className="tts-scenario-list"
          role="group"
          aria-label="Available scenarios"
        >
          {scenarios.map((scenario) => {
            const isSelected = scenario.scenario_id === selectedScenarioId;
            return (
              <button
                key={scenario.scenario_id}
                type="button"
                className="tts-scenario-card"
                aria-pressed={isSelected}
                onClick={() => onSelectScenarioId(scenario.scenario_id)}
              >
                <div className="tts-scenario-card__top">
                  <span className="tts-scenario-card__title">
                    {scenario.title}
                  </span>
                  <span className="tts-badge tts-badge--warning">
                    {scenario.data_provenance}
                  </span>
                </div>
                <div
                  style={{
                    fontSize: "0.82rem",
                    color: "var(--tts-text-secondary)",
                  }}
                >
                  {scenario.summary}
                </div>
                <div className="tts-scenario-card__meta">
                  <span className="mono">{scenario.scenario_id}</span> &middot;{" "}
                  {scenario.region_name}
                </div>
              </button>
            );
          })}
        </div>
      )}

      <form className="tts-stack" onSubmit={handleSubmit}>
        <div className="tts-form-group">
          <label className="tts-label" htmlFor="requested-by-input">
            Operator Identifier
          </label>
          <input
            id="requested-by-input"
            className="tts-input"
            type="text"
            minLength={2}
            value={requestedBy}
            onChange={(event) => onChangeRequestedBy(event.target.value)}
            required
          />
        </div>

        <div className="tts-form-row">
          <div className="tts-form-group">
            <label className="tts-label" htmlFor="severity-multiplier-input">
              Severity Multiplier (0.5&ndash;2.5)
            </label>
            <input
              id="severity-multiplier-input"
              className="tts-input tabular"
              type="number"
              min={0.5}
              max={2.5}
              step={0.1}
              value={severityMultiplier}
              onChange={(event) =>
                onChangeSeverityMultiplier(Number(event.target.value))
              }
            />
          </div>

          <div className="tts-form-group">
            <label className="tts-label" htmlFor="safety-buffer-input">
              Safety Buffer (min)
            </label>
            <input
              id="safety-buffer-input"
              className="tts-input tabular"
              type="number"
              min={0}
              max={60}
              step={1}
              value={safetyBufferMinutes}
              onChange={(event) =>
                onChangeSafetyBufferMinutes(Number(event.target.value))
              }
            />
          </div>
        </div>

        <div className="tts-form-group">
          <span className="tts-label">Simulated Road Closure Drills</span>
          <div className="tts-chip-group">
            {toggleableSegments.map((segmentId) => {
              const active = blockedSegments.includes(segmentId);
              return (
                <button
                  key={segmentId}
                  type="button"
                  className="tts-chip mono"
                  aria-pressed={active}
                  onClick={() => onToggleBlockedSegment(segmentId)}
                >
                  {segmentId}
                </button>
              );
            })}
          </div>
        </div>

        <button
          type="submit"
          className="tts-btn-primary"
          disabled={!selectedScenario || isRunningScenario}
        >
          <Play size={16} aria-hidden="true" />
          {isRunningScenario
            ? "Running CHIEF & Safety Gate..."
            : "Launch Simulation Scenario"}
        </button>
      </form>
    </section>
  );
}
