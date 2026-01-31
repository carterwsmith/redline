import {
  asyncBufferFromUrl,
  parquetReadObjects,
  parquetMetadataAsync,
  type AsyncBuffer,
} from 'hyparquet';
import { compressors } from 'hyparquet-compressors';

export interface ParquetConfig {
  trackingUrl?: string;
  trackingWithPbpUrl?: string;
  injuriesUrl?: string;
}

function getParquetUrl(
  defaultPath: string,
  envUrl?: string,
  r2PublicUrl?: string
): string {
  if (envUrl) return envUrl;
  if (r2PublicUrl) return `${r2PublicUrl}${defaultPath}`;
  return defaultPath;
}

export function getParquetUrls(config?: ParquetConfig): {
  tracking: string;
  trackingWithPbp: string;
  injuries: string;
} {
  const r2PublicUrl =
    typeof process !== 'undefined' && process.env
      ? process.env.NEXT_PUBLIC_R2_PUBLIC_URL
      : undefined;

  return {
    tracking: getParquetUrl(
      '/data/tracking/joined/tracking_data.parquet',
      config?.trackingUrl,
      r2PublicUrl
    ),
    trackingWithPbp: getParquetUrl(
      '/data/tracking/joined/tracking_with_pbp.parquet',
      config?.trackingWithPbpUrl,
      r2PublicUrl
    ),
    injuries: getParquetUrl(
      '/data/injuries/joined/injuries.parquet',
      config?.injuriesUrl,
      r2PublicUrl
    ),
  };
}

export const DEFAULT_PARQUET_URLS = {
  tracking: '/data/tracking/joined/tracking_data.parquet',
  trackingWithPbp: '/data/tracking/joined/tracking_with_pbp.parquet',
  injuries: '/data/injuries/joined/injuries.parquet',
} as const;

export interface TrackingDataRow {
  game_id: string;
  play_id: number;
  player_to_predict: number;
  nfl_id: number;
  frame_id: number;
  play_direction: string;
  absolute_yardline_number: number;
  player_name: string;
  player_height: string;
  player_weight: number;
  player_birth_date: string;
  player_position: string;
  player_side: string;
  player_role: string;
  x: number;
  y: number;
  s: number;
  a: number;
  dir: number;
  o: number;
  num_frames_output: number;
  ball_land_x: number;
  ball_land_y: number;
  x_postthrow?: number;
  y_postthrow?: number;
}

export interface TrackingWithPbpRow extends TrackingDataRow {
  [key: string]: unknown;
}

export interface InjuryRow {
  season: number;
  game_type: string;
  team: string;
  week: number;
  gsis_id: string;
  position: string;
  full_name: string;
  first_name: string;
  last_name: string;
  report_primary_injury: string;
  report_secondary_injury: string;
  report_status: string;
  practice_primary_injury: string;
  practice_secondary_injury: string;
  practice_status: string;
  date_modified: string;
}

export interface PlayerRow {
  gsis_id?: string;
  nfl_id?: number;
  headshot?: string;
  [key: string]: unknown;
}

export interface ParquetMetadata {
  num_rows: bigint;
  schema: unknown;
}

async function loadParquetFile(url: string): Promise<AsyncBuffer> {
  return asyncBufferFromUrl({ url });
}

export async function loadTrackingData(
  url: string,
  options?: {
    columns?: string[];
    rowStart?: number;
    rowEnd?: number;
  }
): Promise<TrackingDataRow[]> {
  const file = await loadParquetFile(url);
  const data = await parquetReadObjects({
    file,
    compressors,
    columns: options?.columns,
    rowStart: options?.rowStart,
    rowEnd: options?.rowEnd,
  });
  return data as TrackingDataRow[];
}

export async function loadTrackingWithPbp(
  url: string,
  options?: {
    columns?: string[];
    rowStart?: number;
    rowEnd?: number;
  }
): Promise<TrackingWithPbpRow[]> {
  const file = await loadParquetFile(url);
  const data = await parquetReadObjects({
    file,
    compressors,
    columns: options?.columns,
    rowStart: options?.rowStart,
    rowEnd: options?.rowEnd,
  });
  return data as TrackingWithPbpRow[];
}

export async function loadInjuries(
  url: string,
  options?: {
    columns?: string[];
    rowStart?: number;
    rowEnd?: number;
  }
): Promise<InjuryRow[]> {
  const file = await loadParquetFile(url);
  const data = await parquetReadObjects({
    file,
    compressors,
    columns: options?.columns,
    rowStart: options?.rowStart,
    rowEnd: options?.rowEnd,
  });
  return data as InjuryRow[];
}

export async function loadPlayers(
  url: string,
  options?: {
    columns?: string[];
    rowStart?: number;
    rowEnd?: number;
  }
): Promise<PlayerRow[]> {
  const file = await loadParquetFile(url);
  const data = await parquetReadObjects({
    file,
    compressors,
    columns: options?.columns,
    rowStart: options?.rowStart,
    rowEnd: options?.rowEnd,
  });
  return data as PlayerRow[];
}

export async function getParquetMetadata(url: string): Promise<ParquetMetadata> {
  const file = await loadParquetFile(url);
  return parquetMetadataAsync(file);
}
