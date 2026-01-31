'use client';

import { useState, useEffect, useRef } from 'react';
import ReactMarkdown from 'react-markdown';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import type { RiskFactors } from '@/lib/metrics';
import { calculateMechanicalLoad, calculateKinematicDistance, calculateJerk } from '@/lib/metrics';
import { getPlaysByPlayerWithPbp, groupPlaysByGameId } from '@/lib/data-utils';
import type { TrackingWithPbpRow } from '@/lib/parquet';

interface PlayerModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  playerName: string;
  position: string | undefined;
  riskFactors: RiskFactors | null;
  currentPlay: TrackingWithPbpRow[];
  allPlayerPlays: TrackingWithPbpRow[];
  playDescription: string;
  gameId: string;
}

function calculatePlayMetrics(playFrames: TrackingWithPbpRow[]) {
  if (playFrames.length === 0) {
    return null;
  }

  const speeds = playFrames.map(f => f.s);
  const accelerations = playFrames.map(f => f.a);
  
  const maxSpeed = Math.max(...speeds);
  const minSpeed = Math.min(...speeds);
  const avgSpeed = speeds.reduce((sum, s) => sum + s, 0) / speeds.length;
  
  const maxAccel = Math.max(...accelerations);
  const minAccel = Math.min(...accelerations);
  const avgAccel = accelerations.reduce((sum, a) => sum + a, 0) / accelerations.length;
  
  const mechanicalLoad = calculateMechanicalLoad(playFrames);
  const kinematicDistance = calculateKinematicDistance(playFrames);
  const totalJerk = calculateJerk(playFrames);
  const avgJerk = playFrames.length > 1 ? totalJerk / (playFrames.length - 1) : 0;
  
  return {
    frames: playFrames.length,
    maxSpeed,
    minSpeed,
    avgSpeed,
    maxAccel,
    minAccel,
    avgAccel,
    mechanicalLoad,
    kinematicDistance,
    totalJerk,
    avgJerk,
  };
}

function calculateComparativeMetrics(
  currentPlay: TrackingWithPbpRow[],
  allPlayerPlays: TrackingWithPbpRow[],
  gameId: string,
  currentQtr: number,
  nflId: number
) {
  const q1Plays = allPlayerPlays.filter((p) => {
    const qtr = (p as TrackingWithPbpRow)['qtr'] as number | undefined;
    return typeof qtr === 'number' && qtr === 1 && p.game_id === gameId;
  });
  
  const currentQtrPlays = allPlayerPlays.filter((p) => {
    const qtr = (p as TrackingWithPbpRow)['qtr'] as number | undefined;
    return typeof qtr === 'number' && qtr === currentQtr && p.game_id === gameId;
  });

  const q1MaxSpeed = q1Plays.length > 0 ? Math.max(...q1Plays.map(p => p.s)) : null;
  const currentQtrMaxSpeed = currentQtrPlays.length > 0 ? Math.max(...currentQtrPlays.map(p => p.s)) : null;

  const playerPlays = getPlaysByPlayerWithPbp(allPlayerPlays, nflId);
  const playsByGame = groupPlaysByGameId(playerPlays);
  const gameIds = Array.from(playsByGame.keys()).sort();
  const currentGameIndex = gameIds.indexOf(gameId);

  let acwrDetails = null;
  if (currentGameIndex !== -1) {
    const mechanicalLoadsByGame: number[] = [];
    for (const gId of gameIds) {
      const gamePlays = playsByGame.get(gId)!;
      const ml = calculateMechanicalLoad(gamePlays);
      mechanicalLoadsByGame.push(ml);
    }

    const last3Games = mechanicalLoadsByGame.slice(
      Math.max(0, currentGameIndex - 2),
      currentGameIndex + 1
    );
    const seasonToDate = mechanicalLoadsByGame.slice(0, currentGameIndex + 1);

    if (last3Games.length > 0 && seasonToDate.length > 0) {
      const last3Avg = last3Games.reduce((sum, ml) => sum + ml, 0) / last3Games.length;
      const seasonAvg = seasonToDate.reduce((sum, ml) => sum + ml, 0) / seasonToDate.length;
      acwrDetails = {
        last3GamesAvg: last3Avg,
        seasonAvg,
        acwr: seasonAvg > 0 ? last3Avg / seasonAvg : null,
      };
    }
  }

  const seasonBaselineJerk = allPlayerPlays.length > 1 
    ? calculateJerk(allPlayerPlays) / (allPlayerPlays.length - 1)
    : null;

  return {
    q1MaxSpeed,
    currentQtrMaxSpeed,
    acwrDetails,
    seasonBaselineJerk,
  };
}

function assemblePrompt(
  playerName: string,
  position: string | undefined,
  riskFactors: RiskFactors | null,
  playDescription: string,
  gameId: string,
  currentPlay: TrackingWithPbpRow[],
  allPlayerPlays: TrackingWithPbpRow[],
  nflId: number
): string {
  let prompt = `You are analyzing an NFL player's injury risk status. Provide a brief, concise overview of the player's current status.\n\n`;
  
  prompt += `Player Information:\n`;
  prompt += `- Name: ${playerName}\n`;
  if (position) {
    prompt += `- Position: ${position}\n`;
  }
  if (riskFactors?.playerAge !== null && riskFactors?.playerAge !== undefined) {
    prompt += `- Age: ${Math.round(riskFactors.playerAge)} years old\n`;
  }
  prompt += `\n`;

  const playMetrics = calculatePlayMetrics(currentPlay);
  if (playMetrics) {
    prompt += `Current Play Tracking Data:\n`;
    prompt += `- Frames tracked: ${playMetrics.frames}\n`;
    prompt += `- Speed: max=${playMetrics.maxSpeed.toFixed(2)} yds/s, min=${playMetrics.minSpeed.toFixed(2)} yds/s, avg=${playMetrics.avgSpeed.toFixed(2)} yds/s\n`;
    prompt += `- Acceleration: max=${playMetrics.maxAccel.toFixed(2)} yds/s², min=${playMetrics.minAccel.toFixed(2)} yds/s², avg=${playMetrics.avgAccel.toFixed(2)} yds/s²\n`;
    prompt += `- Mechanical Load (sum of acceleration): ${playMetrics.mechanicalLoad.toFixed(2)}\n`;
    prompt += `- Distance traveled: ${playMetrics.kinematicDistance.toFixed(2)} yards\n`;
    prompt += `- Movement smoothness (jerk): total=${playMetrics.totalJerk.toFixed(2)}, avg=${playMetrics.avgJerk.toFixed(2)}\n`;
    prompt += `\n`;
  }

  const comparativeMetrics = riskFactors 
    ? calculateComparativeMetrics(currentPlay, allPlayerPlays, gameId, riskFactors.quarter, nflId)
    : null;

  if (comparativeMetrics) {
    prompt += `Comparative Metrics:\n`;
    if (comparativeMetrics.q1MaxSpeed !== null) {
      prompt += `- Q1 max speed: ${comparativeMetrics.q1MaxSpeed.toFixed(2)} yds/s\n`;
    }
    if (comparativeMetrics.currentQtrMaxSpeed !== null) {
      prompt += `- Current quarter (Q${riskFactors?.quarter}) max speed: ${comparativeMetrics.currentQtrMaxSpeed.toFixed(2)} yds/s\n`;
      if (comparativeMetrics.q1MaxSpeed !== null && comparativeMetrics.q1MaxSpeed > 0) {
        const speedDecline = ((comparativeMetrics.q1MaxSpeed - comparativeMetrics.currentQtrMaxSpeed) / comparativeMetrics.q1MaxSpeed) * 100;
        prompt += `- Speed decline from Q1: ${speedDecline.toFixed(1)}%\n`;
      }
    }
    if (comparativeMetrics.acwrDetails) {
      prompt += `- ACWR components: Last 3 games avg load=${comparativeMetrics.acwrDetails.last3GamesAvg.toFixed(2)}, Season avg load=${comparativeMetrics.acwrDetails.seasonAvg.toFixed(2)}\n`;
    }
    if (comparativeMetrics.seasonBaselineJerk !== null && playMetrics) {
      prompt += `- Season baseline avg jerk: ${comparativeMetrics.seasonBaselineJerk.toFixed(2)}\n`;
      if (comparativeMetrics.seasonBaselineJerk > 0) {
        const jerkRatio = playMetrics.avgJerk / comparativeMetrics.seasonBaselineJerk;
        prompt += `- Current play jerk vs baseline: ${(jerkRatio * 100).toFixed(1)}%\n`;
      }
    }
    prompt += `\n`;
  }

  prompt += `Risk Factors (0-100 scale, higher = higher risk):\n`;
  if (riskFactors) {
    prompt += `- Load Factor: ${riskFactors.loadFactor.toFixed(1)} (based on ACWR: ${riskFactors.acwr !== null ? riskFactors.acwr.toFixed(2) : 'N/A'})\n`;
    prompt += `  Definition: Measures workload balance. ACWR compares recent 3-game average to season average. Optimal range is 0.8-1.3.\n`;
    
    prompt += `- Fatigue Factor: ${riskFactors.fatigueFactor.toFixed(1)}\n`;
    prompt += `  Definition: Compares current quarter max speed to Q1 max speed. Higher values indicate speed decline.\n`;
    
    prompt += `- Biomechanical Stress: ${riskFactors.biomechanicalStress.toFixed(1)}\n`;
    prompt += `  Definition: Compares movement smoothness (jerk) in current play to season baseline. Higher values indicate more erratic movement.\n`;
    
    prompt += `- Contextual Factor: ${riskFactors.contextualFactor.toFixed(1)}\n`;
    prompt += `  Definition: Considers playing surface (non-grass adds risk), age (30+ adds risk), and injury history.\n`;
    prompt += `  - Surface: ${riskFactors.surface || 'Unknown'}\n`;
    prompt += `  - Injury History: ${riskFactors.injuryCount} previous injuries\n`;
    prompt += `  - Current Quarter: Q${riskFactors.quarter}\n`;
  }
  prompt += `\n`;

  prompt += `Game Context:\n`;
  prompt += `- Game ID: ${gameId}\n`;
  prompt += `- Current Play: ${playDescription}\n`;
  prompt += `\n`;

  prompt += `Please provide a brief (2-3 sentences) overview of this player's current injury risk status, highlighting the most significant risk factors and any concerns. Be specific about which factors are elevated and what they might indicate. Reference the underlying tracking data (speed, acceleration, jerk) when relevant.`;

  return prompt;
}

export default function PlayerModal({
  open,
  onOpenChange,
  playerName,
  position,
  riskFactors,
  currentPlay,
  allPlayerPlays,
  playDescription,
  gameId,
}: PlayerModalProps) {
  const [loading, setLoading] = useState(false);
  const [response, setResponse] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (open && riskFactors) {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }

      setLoading(true);
      setResponse(null);
      setError(null);

      const abortController = new AbortController();
      abortControllerRef.current = abortController;

      const nflId = currentPlay.length > 0 
        ? (typeof currentPlay[0].nfl_id === 'bigint' ? Number(currentPlay[0].nfl_id) : currentPlay[0].nfl_id)
        : 0;
      
      const prompt = assemblePrompt(
        playerName,
        position,
        riskFactors,
        playDescription,
        gameId,
        currentPlay,
        allPlayerPlays,
        nflId
      );

      fetch('/api/gemini', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ prompt }),
        signal: abortController.signal,
      })
        .then((res) => res.json() as Promise<{ error?: string; text?: string }>)
        .then((data) => {
          if (abortController.signal.aborted) return;
          
          if (data.error) {
            setError(data.error);
          } else {
            setResponse(data.text || null);
          }
        })
        .catch((err) => {
          if (err.name !== 'AbortError') {
            console.error('Error fetching Gemini response:', err);
            setError('Failed to generate analysis');
          }
        })
        .finally(() => {
          setLoading(false);
        });

      return () => {
        abortController.abort();
        abortControllerRef.current = null;
      };
    } else if (!open) {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }
      setResponse(null);
      setError(null);
      setLoading(false);
    }
  }, [open, playerName, position, riskFactors, playDescription, gameId, currentPlay, allPlayerPlays]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Player Analysis: {playerName}</DialogTitle>
          {position && (
            <DialogDescription>{position}</DialogDescription>
          )}
        </DialogHeader>
        <div className="mt-4">
          {(loading || (!response && !error)) && (
            <div className="flex items-center justify-center py-8">
              <Spinner className="h-8 w-8" />
              <span className="ml-3 text-sm text-muted-foreground">
                Generating analysis...
              </span>
            </div>
          )}
          {error && (
            <div className="text-red-600 py-4">
              Error: {error}
            </div>
          )}
          {response && (
            <div className="text-sm leading-relaxed markdown-content">
              <ReactMarkdown
                components={{
                  p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
                  ul: ({ children }) => <ul className="list-disc list-inside mb-2 space-y-1">{children}</ul>,
                  ol: ({ children }) => <ol className="list-decimal list-inside mb-2 space-y-1">{children}</ol>,
                  li: ({ children }) => <li className="ml-2">{children}</li>,
                  strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
                  em: ({ children }) => <em className="italic">{children}</em>,
                  code: ({ children }) => <code className="bg-gray-200 dark:bg-gray-700 px-1 py-0.5 rounded text-xs font-mono">{children}</code>,
                  pre: ({ children }) => <pre className="bg-gray-200 dark:bg-gray-700 p-2 rounded overflow-x-auto mb-2">{children}</pre>,
                  h1: ({ children }) => <h1 className="text-lg font-bold mb-2">{children}</h1>,
                  h2: ({ children }) => <h2 className="text-base font-bold mb-2">{children}</h2>,
                  h3: ({ children }) => <h3 className="text-sm font-bold mb-1">{children}</h3>,
                }}
              >
                {response}
              </ReactMarkdown>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
