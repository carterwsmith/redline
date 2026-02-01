'use client';

import { useEffect, useState, useMemo } from 'react';
import { ChevronLeft, ChevronRight, Activity, HelpCircle, MessageSquare } from 'lucide-react';
import { loadTrackingWithPbp, loadPlayers, type TrackingWithPbpRow, type InjuryRow, type PlayerRow } from '@/lib/parquet';
import { getUniquePlayerNames, sortPlaysChronologically, getPlaysByPlayerWithPbp } from '@/lib/data-utils';
import { calculateOverallRiskScore, calculateRiskFactors, type RiskFactors } from '@/lib/metrics';
import { getRiskScorePercentile } from '@/lib/risk-percentiles-client';
import PlayerRowComponent from '@/components/PlayerRow';
import PlayerModal from '@/components/PlayerModal';
import PlayCanvas from '@/components/PlayCanvas';
import ExplainerModal from '@/components/ExplainerModal';
import ChatbotModal from '@/components/ChatbotModal';
import { Spinner } from '@/components/ui/spinner';

const GAME_FILE = '/game_2024010710.parquet';
const PLAYERS_FILE = '/players.parquet';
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
	const [gameData, setGameData] = useState<TrackingWithPbpRow[]>([]);
	const [playerRiskScores, setPlayerRiskScores] = useState<Map<string, number>>(new Map());
	const [playerPercentiles, setPlayerPercentiles] = useState<Map<string, number>>(new Map());
	const [nflIdToHeadshot, setNflIdToHeadshot] = useState<Map<number, string>>(new Map());
	const [headshotsLoaded, setHeadshotsLoaded] = useState(false);
	const [previousRiskScores, setPreviousRiskScores] = useState<Map<string, number>>(new Map());
	const [riskScoreChanges, setRiskScoreChanges] = useState<Map<string, 'up' | 'down' | 'same' | 'first'>>(new Map());
	const [selectedPlayerName, setSelectedPlayerName] = useState<string | null>(null);
	const [selectedPlayerRiskFactors, setSelectedPlayerRiskFactors] = useState<RiskFactors | null>(null);
	const [hoveredPlayerName, setHoveredPlayerName] = useState<string | null>(null);
	const [explainerOpen, setExplainerOpen] = useState(false);
	const [chatbotOpen, setChatbotOpen] = useState(false);

	useEffect(() => {
		async function loadGameData() {
			try {
				setLoading(true);
				const [loadedGameData, playersData] = await Promise.all([
					loadTrackingWithPbp(GAME_FILE),
					loadPlayers(PLAYERS_FILE).catch((err) => {
						console.error('Error loading players:', err);
						return [] as PlayerRow[];
					}),
				]);
				
				const playsWithTracking = loadedGameData.filter((row) => row.player_name != null && row.player_name !== '');
				const uniqueNames = getUniquePlayerNames(playsWithTracking).sort();
				
				const playsWithTrackingIds = ONLY_SHOW_PLAYS_WITH_TRACKING
					? new Set(playsWithTracking.map((row) => {
							const playId = typeof row.play_id === 'bigint' ? Number(row.play_id) : row.play_id;
							return playId;
						}))
					: undefined;
				
				const uniquePlays = getUniquePlays(loadedGameData, playsWithTrackingIds);
				
				const headshotMap = new Map<number, string>();
				
				for (const player of playersData) {
					if (player.nfl_id == null) continue;
					
					let nflId: number | null = null;
					if (typeof player.nfl_id === 'string') {
						const parsed = parseInt(player.nfl_id, 10);
						if (!isNaN(parsed)) {
							nflId = parsed;
						}
					} else if (typeof player.nfl_id === 'bigint') {
						nflId = Number(player.nfl_id);
					} else if (typeof player.nfl_id === 'number') {
						nflId = player.nfl_id;
					}
					
					if (nflId == null || isNaN(nflId)) continue;
					
					const headshot = player.headshot;
					if (headshot && typeof headshot === 'string' && headshot.trim() !== '') {
						headshotMap.set(nflId, headshot);
					}
				}
				
				console.log(`Loaded ${playersData.length} players, ${headshotMap.size} with nfl_id and headshots`);
				if (headshotMap.size > 0) {
					console.log(`Sample headshot map entries:`, Array.from(headshotMap.entries()).slice(0, 5));
				}
				
				setGameData(loadedGameData);
				setPlayerNames(uniqueNames);
				setPlays(uniquePlays);
				setNflIdToHeadshot(headshotMap);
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

	const scoreboardData = useMemo(() => {
		if (!currentPlay || gameData.length === 0) {
			return null;
		}
		const currentPlayId = typeof currentPlay.play_id === 'bigint' ? Number(currentPlay.play_id) : currentPlay.play_id;
		const firstRow = gameData.find((row) => {
			const playId = typeof row.play_id === 'bigint' ? Number(row.play_id) : row.play_id;
			return playId === currentPlayId;
		});
		if (!firstRow) return null;
		
		const homeTeam = firstRow.home_team as string | undefined;
		const awayTeam = firstRow.away_team as string | undefined;
		const totalHomeScore = typeof firstRow.total_home_score === 'number' ? firstRow.total_home_score : (typeof firstRow.total_home_score === 'bigint' ? Number(firstRow.total_home_score) : 0);
		const totalAwayScore = typeof firstRow.total_away_score === 'number' ? firstRow.total_away_score : (typeof firstRow.total_away_score === 'bigint' ? Number(firstRow.total_away_score) : 0);
		const qtr = typeof firstRow.qtr === 'number' ? firstRow.qtr : (typeof firstRow.qtr === 'bigint' ? Number(firstRow.qtr) : undefined);
		const quarterSecondsRemaining = typeof firstRow.quarter_seconds_remaining === 'number' ? firstRow.quarter_seconds_remaining : (typeof firstRow.quarter_seconds_remaining === 'bigint' ? Number(firstRow.quarter_seconds_remaining) : undefined);
		
		return {
			homeTeam: homeTeam || '',
			awayTeam: awayTeam || '',
			totalHomeScore,
			totalAwayScore,
			qtr,
			quarterSecondsRemaining,
		};
	}, [currentPlay, gameData]);

	const playerNameToNflId = useMemo(() => {
		const map = new Map<string, number>();
		for (const row of gameData) {
			if (row.player_name && !map.has(row.player_name)) {
				const nflId = typeof row.nfl_id === 'bigint' ? Number(row.nfl_id) : row.nfl_id;
				map.set(row.player_name, nflId);
			}
		}
		return map;
	}, [gameData]);

	const playerNameToPosition = useMemo(() => {
		const map = new Map<string, string>();
		for (const row of gameData) {
			if (row.player_name && row.player_position && !map.has(row.player_name)) {
				map.set(row.player_name, row.player_position);
			}
		}
		return map;
	}, [gameData]);

	useEffect(() => {
		if (!currentPlay || gameData.length === 0) {
			setPlayerRiskScores(new Map());
			setPlayerPercentiles(new Map());
			setHeadshotsLoaded(false);
			return;
		}

		const currentPlayId = typeof currentPlay.play_id === 'bigint' ? Number(currentPlay.play_id) : currentPlay.play_id;
		const currentPlayRows = gameData.filter((row) => {
			const playId = typeof row.play_id === 'bigint' ? Number(row.play_id) : row.play_id;
			return playId === currentPlayId && row.player_name != null && row.player_name !== '';
		});

		if (currentPlayRows.length === 0) {
			setPlayerRiskScores(new Map());
			setPlayerPercentiles(new Map());
			return;
		}

		const playersInCurrentPlay = new Set<string>();
		for (const row of currentPlayRows) {
			if (row.player_name) {
				playersInCurrentPlay.add(row.player_name);
			}
		}

		const newRiskScores = new Map<string, number>();
		const injuries: InjuryRow[] = [];

		for (const playerName of playersInCurrentPlay) {
			const nflId = playerNameToNflId.get(playerName);
			if (!nflId) continue;

			const allPlayerPlays = getPlaysByPlayerWithPbp(gameData, nflId);
			const sortedAllPlayerPlays = sortPlaysChronologically(allPlayerPlays);

			const currentPlayFrames = currentPlayRows.filter((row) => {
				const rowNflId = typeof row.nfl_id === 'bigint' ? Number(row.nfl_id) : row.nfl_id;
				return rowNflId === nflId;
			});

			if (currentPlayFrames.length === 0) continue;

			const riskScores = calculateOverallRiskScore(
				currentPlayFrames,
				sortedAllPlayerPlays,
				injuries
			);

			const playerScores = riskScores.get(nflId);
			if (playerScores) {
				const normalizedPlayId = typeof currentPlayId === 'bigint' ? Number(currentPlayId) : currentPlayId;
				const score = playerScores.get(normalizedPlayId);
				if (score !== undefined) {
					newRiskScores.set(playerName, score);
				}
			}
		}

		const changes = new Map<string, 'up' | 'down' | 'same' | 'first'>();
		for (const [playerName, currentScore] of newRiskScores.entries()) {
			const previousScore = previousRiskScores.get(playerName);
			if (previousScore === undefined) {
				changes.set(playerName, 'first');
			} else if (currentScore > previousScore) {
				changes.set(playerName, 'up');
			} else if (currentScore < previousScore) {
				changes.set(playerName, 'down');
			} else {
				changes.set(playerName, 'same');
			}
		}

		setRiskScoreChanges(changes);
		setPreviousRiskScores(new Map(newRiskScores));
		setPlayerRiskScores(newRiskScores);

		async function preloadHeadshots() {
			setHeadshotsLoaded(false);
			const headshotUrls: string[] = [];
			for (const playerName of newRiskScores.keys()) {
				const nflId = playerNameToNflId.get(playerName);
				if (nflId !== undefined) {
					const headshotUrl = nflIdToHeadshot.get(nflId);
					if (headshotUrl) {
						headshotUrls.push(headshotUrl);
					}
				}
			}

			if (headshotUrls.length === 0) {
				setHeadshotsLoaded(true);
				return;
			}

			const loadPromises = headshotUrls.map((url) => {
				return new Promise<void>((resolve) => {
					const img = new Image();
					img.onload = () => resolve();
					img.onerror = () => resolve();
					img.src = url;
				});
			});

			await Promise.all(loadPromises);
			setHeadshotsLoaded(true);
		}

		preloadHeadshots();

		async function calculatePercentiles() {
			const newPercentiles = new Map<string, number>();
			for (const [playerName, riskScore] of newRiskScores.entries()) {
				const position = playerNameToPosition.get(playerName);
				if (position) {
					const percentile = await getRiskScorePercentile(position, riskScore);
					if (percentile !== null) {
						newPercentiles.set(playerName, percentile);
					}
				}
			}
			setPlayerPercentiles(newPercentiles);
		}

		calculatePercentiles();
	}, [currentPlayIndex, currentPlay, gameData, playerNameToNflId, playerNameToPosition]);

	const handlePlayerClick = (playerName: string) => {
		if (!currentPlay) return;

		const nflId = playerNameToNflId.get(playerName);
		if (!nflId) return;

		const currentPlayId = typeof currentPlay.play_id === 'bigint' ? Number(currentPlay.play_id) : currentPlay.play_id;
		const currentPlayRows = gameData.filter((row) => {
			const playId = typeof row.play_id === 'bigint' ? Number(row.play_id) : row.play_id;
			return playId === currentPlayId && row.player_name === playerName;
		});

		if (currentPlayRows.length === 0) return;

		const allPlayerPlays = getPlaysByPlayerWithPbp(gameData, nflId);
		const sortedAllPlayerPlays = sortPlaysChronologically(allPlayerPlays);
		const injuries: InjuryRow[] = [];

		const riskFactors = calculateRiskFactors(
			currentPlayRows,
			sortedAllPlayerPlays,
			nflId,
			injuries
		);

		setSelectedPlayerName(playerName);
		setSelectedPlayerRiskFactors(riskFactors);
	};

	return (
		<div className="font-sans min-h-screen p-8 pb-20 sm:p-20">
			<main className="flex flex-col gap-8">
				<div className="flex items-center justify-between mb-2 -mt-8">
					<div className="flex items-center gap-2">
						<Activity className="h-6 w-6" />
						<h1 className="text-2xl font-bold">REDLINE</h1>
						<p className="text-sm text-gray-600 ml-2">Athlete intelligence</p>
					</div>
					<div className="flex items-center gap-2">
						<button
							onClick={() => setChatbotOpen(true)}
							className="flex items-center justify-center gap-2 px-3 h-8 bg-black hover:bg-gray-800 transition-colors cursor-pointer"
							aria-label="Open chatbot"
						>
							<MessageSquare className="h-5 w-5 text-white" />
							<span className="text-sm text-white">Game chat</span>
						</button>
						<button
							onClick={() => setExplainerOpen(true)}
							className="flex items-center justify-center w-8 h-8 bg-black hover:bg-gray-800 transition-colors cursor-pointer"
							aria-label="Open explainer"
						>
							<HelpCircle className="h-5 w-5 text-white" />
						</button>
					</div>
				</div>
				{error && <div className="text-red-600">Error: {error}</div>}
				{loading && (
					<div className="flex items-center justify-center min-h-[60vh]">
						<Spinner className="h-8 w-8" />
					</div>
				)}
				{!loading && !error && (
					<>
						{plays.length > 0 && (
							<div className="flex flex-col gap-4">
								{scoreboardData && (
									<div className="flex items-center justify-center gap-6 text-base">
										<div className="flex items-center gap-2">
											<span>{scoreboardData.awayTeam}</span>
											<span className="font-semibold">{scoreboardData.totalAwayScore}</span>
										</div>
										<span className="text-gray-400">@</span>
										<div className="flex items-center gap-2">
											<span>{scoreboardData.homeTeam}</span>
											<span className="font-semibold">{scoreboardData.totalHomeScore}</span>
										</div>
										{scoreboardData.qtr !== undefined && (
											<>
												<span className="text-gray-400">•</span>
												<span>Q{scoreboardData.qtr}</span>
											</>
										)}
										{scoreboardData.quarterSecondsRemaining !== undefined && (
											<>
												<span className="text-gray-400">•</span>
												<span>
													{Math.floor(scoreboardData.quarterSecondsRemaining / 60)}:
													{String(scoreboardData.quarterSecondsRemaining % 60).padStart(2, '0')}
												</span>
											</>
										)}
									</div>
								)}
								<div className="flex items-center justify-center gap-4 h-24">
									<button
										onClick={handlePreviousPlay}
										disabled={currentPlayIndex === 0}
										className="flex items-center justify-center w-12 h-12 rounded-full bg-gray-200 disabled:opacity-50 disabled:cursor-not-allowed hover:bg-gray-300 transition-colors cursor-pointer"
										aria-label="Previous play"
									>
										<ChevronLeft className="h-6 w-6 text-black" />
									</button>
									<div className="w-[80%] p-4 bg-gray-50 rounded h-full flex flex-col justify-center">
										<div className="text-sm text-gray-600 mb-1">
											Play {currentPlayIndex + 1} of {plays.length}
										</div>
										<div className="text-base text-black truncate">{currentPlay?.desc || 'No description available'}</div>
									</div>
									<button
										onClick={handleNextPlay}
										disabled={currentPlayIndex === plays.length - 1}
										className="flex items-center justify-center w-12 h-12 rounded-full bg-gray-200 disabled:opacity-50 disabled:cursor-not-allowed hover:bg-gray-300 transition-colors cursor-pointer"
										aria-label="Next play"
									>
										<ChevronRight className="h-6 w-6 text-black" />
									</button>
								</div>
								{currentPlay && (
									<div className="flex justify-center">
										<PlayCanvas
											playFrames={(() => {
												const currentPlayId = typeof currentPlay.play_id === 'bigint' ? Number(currentPlay.play_id) : currentPlay.play_id;
												return gameData.filter((row) => {
													const playId = typeof row.play_id === 'bigint' ? Number(row.play_id) : row.play_id;
													const nflId = typeof row.nfl_id === 'bigint' ? Number(row.nfl_id) : row.nfl_id;
													return playId === currentPlayId && nflId != null && !isNaN(nflId);
												});
											})()}
											playerRiskScores={playerRiskScores}
											playerPercentiles={playerPercentiles}
											onPlayerHover={setHoveredPlayerName}
										/>
									</div>
								)}
							</div>
						)}
						<div className="flex flex-col gap-4">
							<h2 className="text-xl font-semibold">Players involved ({playerRiskScores.size})</h2>
							{headshotsLoaded && (
								<div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
									{Array.from(playerRiskScores.entries())
										.sort(([, scoreA], [, scoreB]) => scoreB - scoreA)
										.map(([name, riskScore], index) => {
										const percentile = playerPercentiles.get(name);
										const nflId = playerNameToNflId.get(name);
										const headshotUrl = nflId !== undefined ? nflIdToHeadshot.get(nflId) : undefined;
										const position = playerNameToPosition.get(name);
										const playId = typeof currentPlay?.play_id === 'bigint' ? Number(currentPlay.play_id) : currentPlay?.play_id;
										const riskChange = riskScoreChanges.get(name);
										return (
											<PlayerRowComponent
												key={`${playId}-${name}`}
												name={name}
												riskScore={riskScore}
												percentile={percentile}
												position={position}
												headshotUrl={headshotUrl}
												index={index}
												riskChange={riskChange}
												isHovered={hoveredPlayerName === name}
												onClick={() => handlePlayerClick(name)}
											/>
										);
									})}
								</div>
							)}
						</div>
					</>
				)}
			</main>
			{selectedPlayerName && currentPlay && (
				<PlayerModal
					open={selectedPlayerName !== null}
					onOpenChange={(open) => {
						if (!open) {
							setSelectedPlayerName(null);
							setSelectedPlayerRiskFactors(null);
						}
					}}
					playerName={selectedPlayerName}
					position={playerNameToPosition.get(selectedPlayerName) || undefined}
					riskFactors={selectedPlayerRiskFactors}
					currentPlay={(() => {
						if (!currentPlay) return [];
						const currentPlayId = typeof currentPlay.play_id === 'bigint' ? Number(currentPlay.play_id) : currentPlay.play_id;
						const nflId = playerNameToNflId.get(selectedPlayerName);
						if (!nflId) return [];
						return gameData.filter((row) => {
							const playId = typeof row.play_id === 'bigint' ? Number(row.play_id) : row.play_id;
							const rowNflId = typeof row.nfl_id === 'bigint' ? Number(row.nfl_id) : row.nfl_id;
							return playId === currentPlayId && rowNflId === nflId;
						});
					})()}
					allPlayerPlays={(() => {
						const nflId = playerNameToNflId.get(selectedPlayerName);
						if (!nflId) return [];
						const allPlays = getPlaysByPlayerWithPbp(gameData, nflId);
						return sortPlaysChronologically(allPlays);
					})()}
					playDescription={currentPlay.desc || 'No description available'}
					gameId={(() => {
						if (!currentPlay) return '';
						const currentPlayId = typeof currentPlay.play_id === 'bigint' ? Number(currentPlay.play_id) : currentPlay.play_id;
						const firstRow = gameData.find((row) => {
							const playId = typeof row.play_id === 'bigint' ? Number(row.play_id) : row.play_id;
							return playId === currentPlayId;
						});
						return firstRow?.game_id || '';
					})()}
				/>
			)}
			<ExplainerModal
				open={explainerOpen}
				onOpenChange={setExplainerOpen}
			/>
			<ChatbotModal
				open={chatbotOpen}
				onOpenChange={setChatbotOpen}
				gameData={gameData}
				currentPlayId={currentPlay ? (typeof currentPlay.play_id === 'bigint' ? Number(currentPlay.play_id) : currentPlay.play_id) : 0}
				playDescriptions={new Map(plays.map(p => [p.play_id, p.desc]))}
			/>
		</div>
	);
}
