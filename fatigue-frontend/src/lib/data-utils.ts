import type { TrackingDataRow, TrackingWithPbpRow } from './parquet';

/**
 * Filters tracking data to get all plays for a specific player.
 */
export function getPlaysByPlayer(
  plays: TrackingDataRow[],
  nflId: number
): TrackingDataRow[] {
  return plays.filter((play) => play.nfl_id === nflId);
}

/**
 * Filters tracking data with pbp to get all plays for a specific player.
 */
export function getPlaysByPlayerWithPbp(
  plays: TrackingWithPbpRow[],
  nflId: number
): TrackingWithPbpRow[] {
  return plays.filter((play) => {
    const playNflId = typeof play.nfl_id === 'bigint' ? Number(play.nfl_id) : play.nfl_id;
    return playNflId === nflId;
  });
}

/**
 * Groups plays by play_id for metric calculations.
 */
export function groupPlaysByPlayId(
  plays: TrackingDataRow[]
): Map<number, TrackingDataRow[]> {
  const grouped = new Map<number, TrackingDataRow[]>();
  for (const play of plays) {
    const playId = typeof play.play_id === 'bigint' ? Number(play.play_id) : play.play_id;
    if (!grouped.has(playId)) {
      grouped.set(playId, []);
    }
    grouped.get(playId)!.push(play);
  }
  return grouped;
}

/**
 * Groups plays with PBP by play_id for metric calculations.
 */
export function groupPlaysByPlayIdWithPbp(
  plays: TrackingWithPbpRow[]
): Map<number, TrackingWithPbpRow[]> {
  const grouped = new Map<number, TrackingWithPbpRow[]>();
  for (const play of plays) {
    const playId = typeof play.play_id === 'bigint' ? Number(play.play_id) : play.play_id;
    if (!grouped.has(playId)) {
      grouped.set(playId, []);
    }
    grouped.get(playId)!.push(play);
  }
  return grouped;
}

/**
 * Groups plays by game_id.
 */
export function groupPlaysByGameId(
  plays: TrackingWithPbpRow[]
): Map<string, TrackingWithPbpRow[]> {
  const grouped = new Map<string, TrackingWithPbpRow[]>();
  for (const play of plays) {
    const gameId = play.game_id;
    if (!grouped.has(gameId)) {
      grouped.set(gameId, []);
    }
    grouped.get(gameId)!.push(play);
  }
  return grouped;
}

/**
 * Groups plays by quarter for acceleration decay calculations.
 */
export function groupPlaysByQuarter(
  plays: TrackingWithPbpRow[]
): TrackingWithPbpRow[][] {
  const sorted = [...plays].sort((a, b) => {
    const aQtr = typeof a.qtr === 'number' ? a.qtr : 0;
    const bQtr = typeof b.qtr === 'number' ? b.qtr : 0;
    if (aQtr !== bQtr) return aQtr - bQtr;
    const aFrameId = typeof a.frame_id === 'bigint' ? Number(a.frame_id) : a.frame_id;
    const bFrameId = typeof b.frame_id === 'bigint' ? Number(b.frame_id) : b.frame_id;
    return aFrameId - bFrameId;
  });

  const grouped: TrackingWithPbpRow[][] = [];
  let currentQtr: TrackingWithPbpRow[] = [];
  let lastQtr: number | null = null;

  for (const play of sorted) {
    const playQtr = typeof play.qtr === 'number' ? play.qtr : 0;
    if (lastQtr !== null && playQtr !== lastQtr) {
      grouped.push(currentQtr);
      currentQtr = [];
    }
    currentQtr.push(play);
    lastQtr = playQtr;
  }

  if (currentQtr.length > 0) {
    grouped.push(currentQtr);
  }

  return grouped;
}

/**
 * Gets all unique player IDs from tracking data.
 */
export function getUniquePlayerIds(plays: TrackingDataRow[]): number[] {
  return [...new Set(plays.map((play) => play.nfl_id))];
}

/**
 * Sorts plays chronologically by game_id, play_id, and frame_id.
 */
export function sortPlaysChronologically(
  plays: TrackingWithPbpRow[]
): TrackingWithPbpRow[] {
  return [...plays].sort((a, b) => {
    if (a.game_id !== b.game_id) {
      return a.game_id.localeCompare(b.game_id);
    }
    if (a.play_id !== b.play_id) {
      const aPlayId = typeof a.play_id === 'bigint' ? Number(a.play_id) : a.play_id;
      const bPlayId = typeof b.play_id === 'bigint' ? Number(b.play_id) : b.play_id;
      return aPlayId - bPlayId;
    }
    const aFrameId = typeof a.frame_id === 'bigint' ? Number(a.frame_id) : a.frame_id;
    const bFrameId = typeof b.frame_id === 'bigint' ? Number(b.frame_id) : b.frame_id;
    return aFrameId - bFrameId;
  });
}

/**
 * Filters tracking data to get all plays for a specific game.
 */
export function getPlaysByGameId(
  plays: TrackingWithPbpRow[],
  gameId: string
): TrackingWithPbpRow[] {
  return plays.filter((play) => play.game_id === gameId);
}

/**
 * Gets unique play IDs from tracking data (plays that have tracking).
 */
export function getUniquePlayIds(plays: TrackingWithPbpRow[]): number[] {
  return [...new Set(plays.map((play) => typeof play.play_id === 'bigint' ? Number(play.play_id) : play.play_id))];
}

/**
 * Gets all unique player names from tracking data.
 */
export function getUniquePlayerNames(plays: TrackingWithPbpRow[]): string[] {
  return [...new Set(plays.map((play) => play.player_name).filter((name) => name))];
}
