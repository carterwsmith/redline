'use client';

import { useEffect, useState } from 'react';
import { loadTrackingWithPbp, type TrackingWithPbpRow } from '@/lib/parquet';
import { getUniquePlayerNames } from '@/lib/data-utils';

const GAME_FILE = '/game_2024010710.parquet';
const ONLY_SHOW_PLAYS_WITH_TRACKING = true;

interface PlayInfo {
	play_id: number;
	desc: string;
}

function getUniquePlays(data: TrackingWithPbpRow[], playsWithTrackingIds?: Set<number>): PlayInfo[] {
	const playMap = new Map<number, PlayInfo>();
	
	for (const row of data) {
		const playId = typeof row.play_id === 'bigint' ? Number(row.play_id) : row.play_id;
		if (!playMap.has(playId)) {
			const desc = typeof row.desc === 'string' ? row.desc : '';
			if (desc.startsWith('(')) {
				if (!playsWithTrackingIds || playsWithTrackingIds.has(playId)) {
					playMap.set(playId, {
						play_id: playId,
						desc,
					});
				}
			}
		}
	}
	
	return Array.from(playMap.values()).sort((a, b) => a.play_id - b.play_id);
}

export default function Home() {
	const [playerNames, setPlayerNames] = useState<string[]>([]);
	const [plays, setPlays] = useState<PlayInfo[]>([]);
	const [currentPlayIndex, setCurrentPlayIndex] = useState(0);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		async function loadGameData() {
			try {
				setLoading(true);
				const gameData = await loadTrackingWithPbp(GAME_FILE);
				const playsWithTracking = gameData.filter((row) => row.player_name != null && row.player_name !== '');
				const uniqueNames = getUniquePlayerNames(playsWithTracking).sort();
				
				const playsWithTrackingIds = ONLY_SHOW_PLAYS_WITH_TRACKING
					? new Set(playsWithTracking.map((row) => {
							const playId = typeof row.play_id === 'bigint' ? Number(row.play_id) : row.play_id;
							return playId;
						}))
					: undefined;
				
				const uniquePlays = getUniquePlays(gameData, playsWithTrackingIds);
				
				setPlayerNames(uniqueNames);
				setPlays(uniquePlays);
			} catch (err) {
				const errorMessage = err instanceof Error ? err.message : String(err);
				console.error('Error loading game data:', err);
				setError(`Failed to load game data: ${errorMessage}`);
			} finally {
				setLoading(false);
			}
		}

		loadGameData();
	}, []);

	const handlePreviousPlay = () => {
		setCurrentPlayIndex((prev) => (prev > 0 ? prev - 1 : prev));
	};

	const handleNextPlay = () => {
		setCurrentPlayIndex((prev) => (prev < plays.length - 1 ? prev + 1 : prev));
	};

	const currentPlay = plays[currentPlayIndex];

	return (
		<div className="font-sans min-h-screen p-8 pb-20 sm:p-20">
			<main className="flex flex-col gap-8">
				<h1 className="text-2xl font-bold">Game View</h1>
				{error && <div className="text-red-600">Error: {error}</div>}
				{loading && <div>Loading player data...</div>}
				{!loading && !error && (
					<>
						{plays.length > 0 && (
							<div className="flex flex-col gap-4">
								<h2 className="text-xl font-semibold">Play Navigation</h2>
								<div className="flex items-center gap-4">
									<button
										onClick={handlePreviousPlay}
										disabled={currentPlayIndex === 0}
										className="text-black px-4 py-2 bg-gray-200 rounded disabled:opacity-50 disabled:cursor-not-allowed hover:bg-gray-300"
										aria-label="Previous play"
									>
										←
									</button>
									<div className="flex-1 p-4 bg-gray-50 rounded">
										<div className="text-sm text-gray-600 mb-1">
											Play {currentPlayIndex + 1} of {plays.length}
										</div>
										<div className="text-base text-black">{currentPlay?.desc || 'No description available'}</div>
									</div>
									<button
										onClick={handleNextPlay}
										disabled={currentPlayIndex === plays.length - 1}
										className="text-black px-4 py-2 bg-gray-200 rounded disabled:opacity-50 disabled:cursor-not-allowed hover:bg-gray-300"
										aria-label="Next play"
									>
										→
									</button>
								</div>
							</div>
						)}
						<div className="flex flex-col gap-4">
							<h2 className="text-xl font-semibold">Players with Tracking ({playerNames.length})</h2>
							<div className="flex flex-col gap-2">
								{playerNames.map((name) => (
									<div key={name}>{name}</div>
								))}
							</div>
						</div>
					</>
				)}
			</main>
		</div>
	);
}
