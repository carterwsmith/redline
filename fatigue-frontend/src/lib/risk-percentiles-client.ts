interface PositionScores {
  sortedScores: number[];
  count: number;
}

let distributionsCache: Record<string, PositionScores> | null = null;
let distributionsPromise: Promise<Record<string, PositionScores>> | null = null;

async function loadDistributions(): Promise<Record<string, PositionScores>> {
  if (distributionsCache) {
    return distributionsCache;
  }

  if (distributionsPromise) {
    return distributionsPromise;
  }

  distributionsPromise = (async () => {
    try {
      const response = await fetch('/api/distributions/risk_scores_by_position');
      if (!response.ok) {
        throw new Error(`Failed to load distributions: ${response.statusText}`);
      }
      const rawData = (await response.json()) as Record<string, number[]>;
      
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
  })();

  return distributionsPromise;
}

/**
 * Gets the percentile rank of a risk score for a given position.
 * Returns a number between 0-100 representing the percentile.
 * Returns null if position not found or distributions not available.
 */
export async function getRiskScorePercentile(
  position: string,
  riskScore: number
): Promise<number | null> {
  const distributions = await loadDistributions();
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
