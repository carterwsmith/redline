import type { TrackingDataRow, TrackingWithPbpRow, InjuryRow } from './parquet';
import {
  getPlaysByPlayerWithPbp,
  groupPlaysByGameId,
  groupPlaysByPlayIdWithPbp,
  sortPlaysChronologically,
} from './data-utils';

/**
 * Calculates Mechanical Load (ML) for a single play for a specific player.
 * ML is the sum of acceleration values across all frames in a play.
 */
export function calculateMechanicalLoad(plays: TrackingDataRow[]): number {
  return plays.reduce((sum, play) => sum + play.a, 0);
}

/**
 * Calculates Kinematic Distance (D) for a single play for a specific player.
 * Distance is calculated as sum of speed/10 across all frames (tracking is 10 fps).
 */
export function calculateKinematicDistance(plays: TrackingDataRow[]): number {
  return plays.reduce((sum, play) => sum + play.s / 10, 0);
}

/**
 * Calculates Acceleration Decay (AD) for a play for a specific player.
 * AD = avg(a) for current play / avg(a) for first 10 plays.
 * Returns null if there are fewer than 10 plays before this one.
 * allPlayerPlays should be sorted chronologically.
 */
export function calculateAccelerationDecay(
  currentPlay: TrackingDataRow[],
  allPlayerPlays: TrackingDataRow[],
  currentPlayId: number
): number | null {
  if (currentPlay.length === 0) return null;

  const currentAvgAccel =
    currentPlay.reduce((sum, frame) => sum + frame.a, 0) / currentPlay.length;

  const playIds = [...new Set(allPlayerPlays.map((p) => typeof p.play_id === 'bigint' ? Number(p.play_id) : p.play_id))];
  const currentPlayIndex = playIds.indexOf(currentPlayId);

  if (currentPlayIndex < 10) return null;

  const first10PlayIds = playIds.slice(0, 10);
  const first10Frames = allPlayerPlays.filter((p) => {
    const playId = typeof p.play_id === 'bigint' ? Number(p.play_id) : p.play_id;
    return first10PlayIds.includes(playId);
  });

  if (first10Frames.length === 0) return null;

  const first10AvgAccel =
    first10Frames.reduce((sum, frame) => sum + frame.a, 0) /
    first10Frames.length;

  if (first10AvgAccel === 0) return null;

  return currentAvgAccel / first10AvgAccel;
}

/**
 * Calculates the "Jerk" (Movement Smoothness) for a play for a specific player.
 * Jerk is the derivative of acceleration (change in acceleration between frames).
 * Returns the sum of absolute jerk values across all frames.
 */
export function calculateJerk(plays: TrackingDataRow[]): number {
  if (plays.length < 2) return 0;

  const sortedPlays = [...plays].sort((a, b) => {
    const aFrameId = typeof a.frame_id === 'bigint' ? Number(a.frame_id) : a.frame_id;
    const bFrameId = typeof b.frame_id === 'bigint' ? Number(b.frame_id) : b.frame_id;
    return aFrameId - bFrameId;
  });
  let totalJerk = 0;

  for (let i = 1; i < sortedPlays.length; i++) {
    const jerk = sortedPlays[i].a - sortedPlays[i - 1].a;
    totalJerk += Math.abs(jerk);
  }

  return totalJerk;
}

/**
 * Calculates Acute-to-Chronic Workload Ratio (ACWR) for a game for a specific player.
 * ACWR = Rolling Avg Load (Last 3 Games) / Rolling Avg Load (Season to Date)
 * Returns null if there's insufficient data.
 */
export function calculateACWR(
  allPlayerPlays: TrackingWithPbpRow[],
  currentGameId: string,
  nflId: number
): number | null {
  const playerPlays = getPlaysByPlayerWithPbp(allPlayerPlays, nflId);
  const playsByGame = groupPlaysByGameId(playerPlays);

  const gameIds = Array.from(playsByGame.keys()).sort();
  const currentGameIndex = gameIds.indexOf(currentGameId);

  if (currentGameIndex === -1) return null;

  const mechanicalLoadsByGame: number[] = [];
  for (const gameId of gameIds) {
    const gamePlays = playsByGame.get(gameId)!;
    const ml = calculateMechanicalLoad(gamePlays);
    mechanicalLoadsByGame.push(ml);
  }

  const last3Games = mechanicalLoadsByGame.slice(
    Math.max(0, currentGameIndex - 2),
    currentGameIndex + 1
  );
  const seasonToDate = mechanicalLoadsByGame.slice(0, currentGameIndex + 1);

  if (last3Games.length === 0 || seasonToDate.length === 0) return null;

  const last3Avg =
    last3Games.reduce((sum, ml) => sum + ml, 0) / last3Games.length;
  const seasonAvg =
    seasonToDate.reduce((sum, ml) => sum + ml, 0) / seasonToDate.length;

  if (seasonAvg === 0) return null;

  return last3Avg / seasonAvg;
}

/**
 * Calculates High-Intensity Effort Count (HIE) for a play for a specific player.
 * HIE = Count of frames where speed > 0.75 * player's max speed.
 * Requires all player data to determine max speed first.
 */
export function calculateHIE(
  playPlays: TrackingDataRow[],
  allPlayerPlays: TrackingDataRow[]
): number {
  if (playPlays.length === 0) return 0;

  const nflId = playPlays[0].nfl_id;
  const playerPlays = allPlayerPlays.filter((p) => p.nfl_id === nflId);

  if (playerPlays.length === 0) return 0;

  const maxSpeed = Math.max(...playerPlays.map((p) => p.s));
  const threshold = 0.75 * maxSpeed;

  return playPlays.filter((p) => p.s > threshold).length;
}

/**
 * Calculates Load Factor (L) based on ACWR.
 * L = 0 if 0.8 ≤ ACWR ≤ 1.3 (sweet spot)
 * L = 100 if ACWR > 1.5 or ACWR < 0.7 (danger zone)
 * Linear interpolation between these ranges.
 */
function calculateLoadFactor(acwr: number | null): number {
  if (acwr === null) return 0;

  if (acwr >= 0.8 && acwr <= 1.3) {
    return 0;
  }

  if (acwr > 1.5) {
    return 100;
  }

  if (acwr < 0.7) {
    return 100;
  }

  if (acwr < 0.8) {
    return ((0.8 - acwr) / 0.1) * 100;
  }

  return ((acwr - 1.3) / 0.2) * 100;
}

/**
 * Calculates Fatigue Factor (F) by comparing current quarter max speed to Q1 max speed.
 * F = (1 - MaxSpeed_Q1 / MaxSpeed_QtrCurrent) * 100
 */
function calculateFatigueFactor(
  currentQuarterPlays: TrackingWithPbpRow[],
  q1Plays: TrackingWithPbpRow[]
): number {
  if (currentQuarterPlays.length === 0 || q1Plays.length === 0) {
    return 0;
  }

  const q1MaxSpeed = Math.max(...q1Plays.map((p) => p.s));
  const currentQtrMaxSpeed = Math.max(...currentQuarterPlays.map((p) => p.s));

  if (q1MaxSpeed === 0) return 0;

  const ratio = currentQtrMaxSpeed / q1MaxSpeed;
  return Math.max(0, (1 - ratio) * 100);
}

/**
 * Calculates average jerk for a set of plays.
 * Average is calculated as total jerk divided by number of frame transitions.
 */
function calculateAverageJerk(plays: TrackingDataRow[]): number {
  if (plays.length < 2) return 0;
  const totalJerk = calculateJerk(plays);
  return totalJerk / (plays.length - 1);
}

/**
 * Calculates Biomechanical Stress (B) by comparing play jerk to season baseline.
 * B = (AvgJerk_Play / AvgJerk_SeasonBaseline) * 100 (capped at 100)
 */
function calculateBiomechanicalStress(
  playPlays: TrackingDataRow[],
  seasonBaselinePlays: TrackingDataRow[]
): number {
  if (playPlays.length === 0 || seasonBaselinePlays.length === 0) {
    return 0;
  }

  const playAvgJerk = calculateAverageJerk(playPlays);
  const seasonAvgJerk = calculateAverageJerk(seasonBaselinePlays);

  if (seasonAvgJerk === 0) return 0;

  return Math.min(100, (playAvgJerk / seasonAvgJerk) * 100);
}

/**
 * Calculates Contextual Factor (C) based on surface, injury history, and age.
 * Returns a score from 0-100.
 */
function calculateContextualFactor(
  surface: string | undefined,
  playerBirthDate: string | undefined,
  injuryCount: number
): number {
  let score = 0;

  if (surface && (surface.toLowerCase() !== 'grass')) {
    score += 30;
  }

  if (playerBirthDate) {
    const birthDate = new Date(playerBirthDate);
    const age = (new Date().getTime() - birthDate.getTime()) / (1000 * 60 * 60 * 24 * 365.25);
    if (age > 30) {
      score += 30;
    }
  }

  score += Math.min(40, injuryCount * 10);

  return Math.min(100, score);
}

/**
 * Calculates Overall Risk Score (IRS) for a player after a tracked play.
 * IRS = (w1 * L) + (w2 * F) + (w3 * B) + (w4 * C)
 * where:
 * - w1 = 0.30 (Load Factor)
 * - w2 = 0.25 (Fatigue Factor)
 * - w3 = 0.25 (Biomechanical Stress)
 * - w4 = 0.20 (Contextual Factor)
 *
 * Returns risk scores per player per play as a Map<nflId, Map<playId, score>>.
 * Scores are between 0 and 100, with 70+ representing high risk.
 */
export function calculateOverallRiskScore(
  plays: TrackingWithPbpRow[],
  allPlayerPlays: TrackingWithPbpRow[],
  injuries: InjuryRow[],
  playerGsisIdMap?: Map<number, string>
): Map<number, Map<number, number>> {
  const results = new Map<number, Map<number, number>>();
  const sortedPlays = sortPlaysChronologically(plays);
  const playsByPlayer = new Map<number, TrackingWithPbpRow[]>();

  for (const play of sortedPlays) {
    const nflId = typeof play.nfl_id === 'bigint' ? Number(play.nfl_id) : play.nfl_id;
    if (!playsByPlayer.has(nflId)) {
      playsByPlayer.set(nflId, []);
    }
    playsByPlayer.get(nflId)!.push(play);
  }

  for (const [nflId, playerPlays] of playsByPlayer.entries()) {
    const playerResults = new Map<number, number>();
    const allPlaysForPlayer = getPlaysByPlayerWithPbp(allPlayerPlays, nflId);
    const playsByPlayId = groupPlaysByPlayIdWithPbp(playerPlays);

    const firstPlay = playerPlays[0];
    const playerBirthDate = firstPlay?.player_birth_date;
    const gsisId = playerGsisIdMap?.get(nflId);
    const playerInjuries = gsisId
      ? injuries.filter((inj) => inj.gsis_id === gsisId)
      : [];
    const injuryCount = playerInjuries.length;

    for (const [playId, playFrames] of playsByPlayId.entries()) {
      if (playFrames.length === 0) continue;

      const firstFrame = playFrames[0];
      const gameId = firstFrame.game_id;
      const frameQtr = (firstFrame as TrackingWithPbpRow)['qtr'] as number | undefined;
      const currentQtr = typeof frameQtr === 'number' ? frameQtr : 1;
      const surface = (firstFrame as TrackingWithPbpRow)['surface'] as string | undefined;

      const acwr = calculateACWR(allPlaysForPlayer, gameId, nflId);
      const loadFactor = calculateLoadFactor(acwr);

      const q1Plays = allPlaysForPlayer.filter(
        (p) => {
          const qtr = (p as TrackingWithPbpRow)['qtr'] as number | undefined;
          return typeof qtr === 'number' && qtr === 1 && p.game_id === gameId;
        }
      );
      const currentQtrPlays = allPlaysForPlayer.filter(
        (p) => {
          const qtr = (p as TrackingWithPbpRow)['qtr'] as number | undefined;
          return typeof qtr === 'number' && qtr === currentQtr && p.game_id === gameId;
        }
      );
      const fatigueFactor = calculateFatigueFactor(currentQtrPlays, q1Plays);

      const biomechanicalStress = calculateBiomechanicalStress(
        playFrames,
        allPlaysForPlayer
      );

      const contextualFactor = calculateContextualFactor(
        surface,
        playerBirthDate,
        injuryCount
      );

      const riskScore =
        loadFactor * 0.3 +
        fatigueFactor * 0.25 +
        biomechanicalStress * 0.25 +
        contextualFactor * 0.2;

      playerResults.set(playId, Math.min(100, Math.max(0, riskScore)));
    }

    if (playerResults.size > 0) {
      results.set(nflId, playerResults);
    }
  }

  return results;
}

export interface RiskFactors {
  loadFactor: number;
  fatigueFactor: number;
  biomechanicalStress: number;
  contextualFactor: number;
  acwr: number | null;
  surface: string | undefined;
  quarter: number;
  injuryCount: number;
  playerAge: number | null;
}

export function calculateRiskFactors(
  playFrames: TrackingWithPbpRow[],
  allPlayerPlays: TrackingWithPbpRow[],
  nflId: number,
  injuries: InjuryRow[],
  playerGsisIdMap?: Map<number, string>
): RiskFactors | null {
  if (playFrames.length === 0) return null;

  const firstFrame = playFrames[0];
  const gameId = firstFrame.game_id;
  const frameQtr = (firstFrame as TrackingWithPbpRow)['qtr'] as number | undefined;
  const currentQtr = typeof frameQtr === 'number' ? frameQtr : 1;
  const surface = (firstFrame as TrackingWithPbpRow)['surface'] as string | undefined;

  const allPlaysForPlayer = getPlaysByPlayerWithPbp(allPlayerPlays, nflId);
  const acwr = calculateACWR(allPlaysForPlayer, gameId, nflId);
  const loadFactor = calculateLoadFactor(acwr);

  const q1Plays = allPlaysForPlayer.filter(
    (p) => {
      const qtr = (p as TrackingWithPbpRow)['qtr'] as number | undefined;
      return typeof qtr === 'number' && qtr === 1 && p.game_id === gameId;
    }
  );
  const currentQtrPlays = allPlaysForPlayer.filter(
    (p) => {
      const qtr = (p as TrackingWithPbpRow)['qtr'] as number | undefined;
      return typeof qtr === 'number' && qtr === currentQtr && p.game_id === gameId;
    }
  );
  const fatigueFactor = calculateFatigueFactor(currentQtrPlays, q1Plays);

  const biomechanicalStress = calculateBiomechanicalStress(
    playFrames,
    allPlaysForPlayer
  );

  const firstPlay = playFrames[0];
  const playerBirthDate = firstPlay?.player_birth_date;
  const gsisId = playerGsisIdMap?.get(nflId);
  const playerInjuries = gsisId
    ? injuries.filter((inj) => inj.gsis_id === gsisId)
    : [];
  const injuryCount = playerInjuries.length;

  let playerAge: number | null = null;
  if (playerBirthDate) {
    const birthDate = new Date(playerBirthDate);
    playerAge = (new Date().getTime() - birthDate.getTime()) / (1000 * 60 * 60 * 24 * 365.25);
  }

  const contextualFactor = calculateContextualFactor(
    surface,
    playerBirthDate,
    injuryCount
  );

  return {
    loadFactor,
    fatigueFactor,
    biomechanicalStress,
    contextualFactor,
    acwr,
    surface,
    quarter: currentQtr,
    injuryCount,
    playerAge,
  };
}
