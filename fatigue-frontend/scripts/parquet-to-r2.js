#!/usr/bin/env node

/**
 * Upload parquet files to Cloudflare R2 using Wrangler
 * Usage: node scripts/parquet-to-r2.js [--remote]
 */

import { execSync } from 'child_process';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { existsSync } from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const projectRoot = join(__dirname, '..');
const dataRoot = join(projectRoot, '..', 'data');

const args = process.argv.slice(2);
const useRemote = args.includes('--remote');

const files = [
//   {
//     local: join(dataRoot, 'tracking', 'joined', 'tracking_data.parquet'),
//     remote: 'data/tracking/joined/tracking_data.parquet',
//   },
//   {
//     local: join(dataRoot, 'tracking', 'joined', 'tracking_with_pbp.parquet'),
//     remote: 'data/tracking/joined/tracking_with_pbp.parquet',
//   },
//   {
//     local: join(dataRoot, 'injuries', 'joined', 'injuries.parquet'),
//     remote: 'data/injuries/joined/injuries.parquet',
//   },
  {
    local: join(dataRoot, 'tracking', 'joined', 'games', 'game_2024010710.parquet'),
    remote: 'game2',
  }
];

for (const file of files) {
  if (!existsSync(file.local)) {
    console.error(`Error: File not found: ${file.local}`);
    process.exit(1);
  }

  console.log(`Uploading ${file.remote}...`);
  try {
    const remoteFlag = useRemote ? ' --remote' : '';
    execSync(
      `npx wrangler r2 object put "fatigue-parquet-data/${file.remote}" --file "${file.local}"${remoteFlag}`,
      { cwd: projectRoot, stdio: 'inherit' }
    );
    console.log(`✓ Uploaded ${file.remote}`);
  } catch (error) {
    console.error(`✗ Failed to upload ${file.remote}:`, error);
    process.exit(1);
  }
}

console.log('\nAll files uploaded successfully!');
