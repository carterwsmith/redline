import { readFileSync } from 'fs';
import { join } from 'path';

interface PositionScores {
  sortedScores: number[];
  count: number;
}

let distributionsCache: Record<string, PositionScores> | null = null;

function getDistributionsPath(): string {
  if (typeof window === 'undefined') {
    return join(process.cwd(), '..', 'data', 'distributions', 'risk_scores_by_position.json');
  }
  return join('/data/distributions/risk_scores_by_position.json');
}

function loadDistributions(): Record<string, PositionScores> {
  if (distributionsCache) {
    return distributionsCache;
  }

  try {
    const distributionsPath = getDistributionsPath();
    const data = readFileSync(distributionsPath, 'utf-8');
    const rawData = JSON.parse(data) as Record<string, number[]>;
    
    distributionsCache = {};
    for (const [position, scores] of Object.entries(rawData)) {
      const sortedScores = [...scores].sort((a, b) => a - b);
      distributionsCache[position] = {
        sortedScores,
        count: scores.length,
      };
    }
    
    return distributionsCache;
  } catch (error) {
    console.warn('Failed to load risk distributions:', error);
    return {};
  }
}

/**
 * Gets the percentile rank of a risk score for a given position.
 * Returns a number between 0-100 representing the percentile.
 * Returns null if position not found or distributions not available.
 */
export function getRiskScorePercentile(
  position: string,
  riskScore: number
): number | null {
  const distributions = loadDistributions();
  const positionData = distributions[position];

  if (!positionData || positionData.count === 0) {
    return null;
  }

  const { sortedScores, count } = positionData;

  if (riskScore <= sortedScores[0]!) {
    return 0;
  }

  if (riskScore >= sortedScores[count - 1]!) {
    return 100;
  }

  let left = 0;
  let right = count - 1;
  
  while (left <= right) {
    const mid = Math.floor((left + right) / 2);
    if (sortedScores[mid]! <= riskScore) {
      left = mid + 1;
    } else {
      right = mid - 1;
    }
  }

  const percentile = (left / count) * 100;
  return Math.round(percentile);
}

/**
 * Gets all available positions in the risk distributions.
 */
export function getAvailablePositions(): string[] {
  const distributions = loadDistributions();
  return Object.keys(distributions);
}

/**
 * Gets the full distribution for a position.
 */
export function getPositionDistribution(
  position: string
): { position: string; scores: number[]; count: number } | null {
  const distributions = loadDistributions();
  const positionData = distributions[position];
  
  if (!positionData) {
    return null;
  }
  
  return {
    position,
    scores: positionData.sortedScores,
    count: positionData.count,
  };
}
