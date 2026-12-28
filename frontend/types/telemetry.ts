export interface CircuitInfo {
  id: number;
  name: string;
  country: string;
}

export interface RaceSummary {
  id: number;
  name: string;
  circuit_id: number;
  laps: number;
  circuit: CircuitInfo;
}

export interface StintItem {
  compound: string;
  start_lap: number;
  end_lap: number | null;
  tyre_age_start: number;
}

export interface TelemetryEntry {
  race_entry_id: number;
  driver_id: number;
  driver_name: string;
  driver_number: number;
  team: string;
  grid_position: number;
  finishing_position: number | null;
  position?: number | null;
  points: number;
  status: string;
  current_compound: string;
  stint_age: number;
  best_lap_time: number | null;
  last_lap_time: number | null;
  laps_completed: number;
  gap_to_leader?: number | null;
  interval?: number | null;
  s1?: number | null;
  s2?: number | null;
  s3?: number | null;
  speed_kmh?: number | null;
  gear?: number | null;
  rpm?: number | null;
  drs?: number | null;
  stints: StintItem[];
}

export type LiveSource = "replay" | "openf1";

export interface LiveStreamFrame {
  type: "lap_update" | "completed" | "error";
  source?: LiveSource;
  race_id?: number;
  race_name?: string;
  session_key?: string | number;
  session_name?: string;
  circuit?: CircuitInfo;
  lap?: number;
  total_laps?: number;
  speed?: number;
  paused?: boolean;
  entries?: TelemetryEntry[];
  detail?: string;
}

export type SimulatorCompound = "SOFT" | "MEDIUM" | "HARD";

export interface TrafficCar {
  driver_name: string;
  driver_number: number;
  team: string;
  position: number;
  gap_seconds: number;
}

export interface SimulatedLapPoint {
  lap_number: number;
  actual_lap_time: number | null;
  simulated_lap_time: number;
  actual_cumulative: number;
  simulated_cumulative: number;
  is_pit_lap: boolean;
}

export interface PitStopStrategyResponse {
  race_id: number;
  race_name: string;
  race_entry_id: number;
  driver_name: string;
  driver_number: number;
  team: string;
  pit_lap: number;
  new_compound: SimulatorCompound;
  pit_loss_seconds: number;
  actual_total_time: number;
  simulated_total_time: number;
  total_time_delta: number;
  actual_finish_position: number | null;
  projected_finish_position: number;
  predicted_rejoin_position: number;
  car_ahead: TrafficCar | null;
  car_behind: TrafficCar | null;
  selected_compound_deg_rate: number;
  compound_degradation_rates: Record<string, number>;
  lap_comparison: SimulatedLapPoint[];
}

export interface RaceTelemetryResponse {
  race: RaceSummary;
  entries: TelemetryEntry[];
}

export interface AiStrategyResponse {
  answer: string;
  model: string;
  race_id: number | null;
  tools_used: string[];
}

export interface StintSummary {
  stint_id: number;
  compound: string;
  start_lap: number;
  end_lap: number | null;
  tyre_age_start: number;
  lap_count: number;
  average_lap_time: number | null;
  best_lap_time: number | null;
  worst_lap_time: number | null;
  degradation_sec_per_lap: number | null;
}

export interface LapTelemetryPoint {
  lap_number: number;
  lap_time: number;
  compound: string;
  tyre_age: number;
  s1: number | null;
  s2: number | null;
  s3: number | null;
}

export interface SectorMetrics {
  s1: number | null;
  s2: number | null;
  s3: number | null;
}

export interface DriverChartProfile {
  race_entry_id: number;
  driver_id: number;
  driver_name: string;
  driver_number: number;
  team: string;
  finishing_position: number | null;
  grid_position: number;
  stints: StintSummary[];
  best_sectors: SectorMetrics;
  average_sectors: SectorMetrics;
  laps: LapTelemetryPoint[];
}

export interface PerLapDeltaPoint {
  lap_number: number;
  driver_a_lap_time: number;
  driver_b_lap_time: number;
  lap_delta_a_minus_b: number;
  cumulative_delta_a_minus_b: number;
  driver_a_compound: string;
  driver_b_compound: string;
  driver_a_tyre_age: number;
  driver_b_tyre_age: number;
}

export interface RaceTelemetryChartsResponse {
  race: {
    id: number;
    name: string;
    laps: number;
    circuit: CircuitInfo;
  };
  driver_a: DriverChartProfile | null;
  driver_b: DriverChartProfile | null;
  comparison: {
    per_lap_deltas: PerLapDeltaPoint[];
    best_sector_deltas_a_minus_b: SectorMetrics;
    average_sector_deltas_a_minus_b: SectorMetrics;
  };
}
