#!/usr/bin/env node

/**
 * Calculate risk score distributions per position and save to disk.
 * 
 * This script:
 * 1. Loads tracking and injury data from local parquet files
 * 2. Calculates risk scores for all players using existing metrics logic
 * 3. Groups scores by player position
 * 4. Calculates percentile distributions (0, 10, 20, ..., 100) per position
 * 5. Saves distributions to src/lib/risk-distributions.json
 * 
 * Usage: 
 *   npx tsx scripts/calculate-risk-distributions.ts
 *   or: node --loader tsx scripts/calculate-risk-distributions.ts
 */

import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { readFileSync, writeFileSync, existsSync } from 'fs';
import type { TrackingWithPbpRow, InjuryRow } from '../src/lib/parquet';
import { calculateOverallRiskScore } from '../src/lib/metrics';
import { sortPlaysChronologically, groupPlaysByGameId, getPlaysByPlayerWithPbp } from '../src/lib/data-utils';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const projectRoot = join(__dirname, '..');
const dataRoot = join(projectRoot, '..', 'data');

interface RiskDistribution {
  position: string;
  percentiles: Record<number, number>;
  count: number;
}

function loadParquetFileLocal(filePath: string): ArrayBuffer {
  if (!existsSync(filePath)) {
    throw new Error(`File not found: ${filePath}`);
  }
  const buffer = readFileSync(filePath);
  return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
}

async function getParquetRowCount(filePath: string): Promise<number> {
  const hyparquet = await import('hyparquet');
  const file = loadParquetFileLocal(filePath);
  const metadata = await hyparquet.parquetMetadataAsync(file);
  return Number(metadata.num_rows);
}

async function loadTrackingWithPbpLocalChunk(
  filePath: string,
  rowStart: number,
  rowEnd: number,
  columns?: string[]
): Promise<TrackingWithPbpRow[]> {
  const hyparquet = await import('hyparquet');
  const compressorsModule = await import('hyparquet-compressors');
  const file = loadParquetFileLocal(filePath);
  const data = await hyparquet.parquetReadObjects({
    file,
    compressors: compressorsModule.compressors,
    rowStart,
    rowEnd,
    columns
  });
  return data as TrackingWithPbpRow[];
}

async function loadInjuriesLocal(filePath: string): Promise<InjuryRow[]> {
  const hyparquet = await import('hyparquet');
  const compressorsModule = await import('hyparquet-compressors');
  const file = loadParquetFileLocal(filePath);
  const data = await hyparquet.parquetReadObjects({
    file,
    compressors: compressorsModule.compressors,
    columns: ['gsis_id', 'week', 'report_primary_injury', 'practice_status']
  });
  return data as InjuryRow[];
}

function calculatePercentiles(scores: number[]): Record<number, number> {
  if (scores.length === 0) {
    return {};
  }

  const sorted = [...scores].sort((a, b) => a - b);
  const percentiles: Record<number, number> = {};

  for (let p = 0; p <= 100; p += 10) {
    const index = Math.ceil((p / 100) * (sorted.length - 1));
    percentiles[p] = sorted[index] ?? sorted[sorted.length - 1] ?? 0;
  }

  return percentiles;
}

async function main() {
  const CHUNK_SIZE = 50000;
  
  console.log('Loading injuries...');
  const injuriesPath = join(dataRoot, 'injuries', 'joined', 'injuries.parquet');
  const injuries = await loadInjuriesLocal(injuriesPath);
  console.log(`Loaded ${injuries.length.toLocaleString()} injuries`);

  const trackingPath = join(
    dataRoot,
    'tracking',
    'joined',
    'tracking_with_pbp.parquet'
  );

  console.log('Getting parquet metadata...');
  const totalRows = await getParquetRowCount(trackingPath);
  console.log(`Total rows: ${totalRows.toLocaleString()}`);

  console.log('Building player index...');
  const indexPath = join(dataRoot, 'player_index.json');
  let playerIndex: Map<number, { position: string; games: Record<number, { rowStart: number; rowEnd: number }> }>;

  if (existsSync(indexPath)) {
    console.log('Loading player index from cache...');
    const cached = JSON.parse(readFileSync(indexPath, 'utf-8'));
    playerIndex = new Map(Object.entries(cached).map(([k, v]) => [Number(k), v as any]));
  } else {
    playerIndex = new Map<number, { position: string; games: Record<number, { rowStart: number; rowEnd: number }> }>();
    const hyparquet = await import('hyparquet');
    const compressorsModule = await import('hyparquet-compressors');
    const file = loadParquetFileLocal(trackingPath);
    
    console.log('Streaming parquet rows to build index (player + week)...');
    let rowCount = 0;
    await hyparquet.parquetRead({
      file,
      compressors: compressorsModule.compressors,
      columns: ['nfl_id', 'player_position', 'week'],
      rowFormat: 'array',
      onComplete: (rows: any[][]) => {
        for (let i = 0; i < rows.length; i++) {
          const [nflId, position, week] = rows[i];
          const currentRow = rowCount + i;
          
          if (!playerIndex.has(nflId)) {
            playerIndex.set(nflId, { 
              position,
              games: {}
            });
          }
          
          const entry = playerIndex.get(nflId)!;
          if (!entry.games[week]) {
            entry.games[week] = { rowStart: currentRow, rowEnd: currentRow };
          } else {
            entry.games[week].rowEnd = currentRow;
          }
        }
        rowCount += rows.length;
        if (rowCount % 100000 === 0) {
          console.log(`  Indexed ${rowCount.toLocaleString()} rows...`);
        }
      }
    });

    writeFileSync(indexPath, JSON.stringify(Object.fromEntries(playerIndex)));
    console.log(`Saved player index to ${indexPath}`);
  }
  console.log(`Found ${playerIndex.size.toLocaleString()} unique players`);

  console.log('Calculating risk scores per player per game...');
  const scoresByPosition = new Map<string, number[]>();
  let processedPlayers = 0;
  const playerIds = Array.from(playerIndex.keys());

  for (const nflId of playerIds) {
    const entry = playerIndex.get(nflId)!;
    const position = entry.position;
    if (!position) continue;

    const weeks = Object.keys(entry.games).map(Number).sort((a, b) => a - b);
    const playerPlaysUpToCurrent: TrackingWithPbpRow[] = [];
    
    for (let i = 0; i < weeks.length; i++) {
      const week = weeks[i];
      if (week === 18) continue;

      const gameRange = entry.games[week];
      const hyparquet = await import('hyparquet');
      const compressorsModule = await import('hyparquet-compressors');
      const file = loadParquetFileLocal(trackingPath);
      
      const gamePlaysRaw = await hyparquet.parquetReadObjects({
        file,
        compressors: compressorsModule.compressors,
        rowStart: gameRange.rowStart,
        rowEnd: gameRange.rowEnd + 1
      }) as TrackingWithPbpRow[];

      const currentGamePlays = gamePlaysRaw.filter(p => p.nfl_id === nflId);
      gamePlaysRaw.length = 0;

      if (currentGamePlays.length === 0) continue;

      playerPlaysUpToCurrent.push(...currentGamePlays);
      
      if (i === 0) continue; // Skip first game for baseline
      
      const sortedPlayerPlaysUpToCurrent = sortPlaysChronologically(playerPlaysUpToCurrent);
      const riskScores = calculateOverallRiskScore(
        currentGamePlays,
        sortedPlayerPlaysUpToCurrent,
        injuries
      );
      
      const gameScores = riskScores.get(nflId);
      if (gameScores && gameScores.size > 0) {
        const gameScoreValues = Array.from(gameScores.values());
        const avgGameScore = gameScoreValues.reduce((sum, s) => sum + s, 0) / gameScoreValues.length;
        
        if (!scoresByPosition.has(position)) {
          scoresByPosition.set(position, []);
        }
        scoresByPosition.get(position)!.push(avgGameScore);
      }
    }
    
    playerPlaysUpToCurrent.length = 0;

    processedPlayers++;
    if (processedPlayers % 50 === 0 || processedPlayers === playerIds.length) {
      console.log(`  Processed ${processedPlayers.toLocaleString()}/${playerIds.length.toLocaleString()} players`);
      if (typeof global !== 'undefined' && global.gc) {
        global.gc();
      }
    }
  }
  
  playerIndex.clear();

  console.log('Calculating percentiles per position...');
  const distributions: RiskDistribution[] = [];

  for (const [position, scores] of scoresByPosition.entries()) {
    const percentiles = calculatePercentiles(scores);
    distributions.push({
      position,
      percentiles,
      count: scores.length,
    });
    console.log(
      `  ${position}: ${scores.length.toLocaleString()} scores, p50=${percentiles[50]?.toFixed(2) ?? 'N/A'}`
    );
  }

  const outputPath = join(projectRoot, 'src', 'lib', 'risk-distributions.json');
  writeFileSync(outputPath, JSON.stringify(distributions, null, 2));
  console.log(`\nSaved distributions to ${outputPath}`);

  const summary = {
    totalPositions: distributions.length,
    totalScores: Array.from(scoresByPosition.values()).reduce(
      (sum, scores) => sum + scores.length,
      0
    ),
    positions: distributions.map((d) => ({
      position: d.position,
      count: d.count,
      p50: d.percentiles[50],
    })),
  };

  console.log('\nSummary:');
  console.log(JSON.stringify(summary, null, 2));
}

main().catch((error) => {
  console.error('Error:', error);
  process.exit(1);
});
