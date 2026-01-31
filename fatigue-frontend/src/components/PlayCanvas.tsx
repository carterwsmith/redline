'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { RotateCcw } from 'lucide-react';
import type { TrackingWithPbpRow } from '@/lib/parquet';

interface PlayCanvasProps {
	playFrames: TrackingWithPbpRow[];
	playerRiskScores: Map<string, number>;
	playerPercentiles: Map<string, number>;
	onPlayerHover?: (playerName: string | null) => void;
}

const FIELD_WIDTH = 53.3;

function getRiskColor(percentile: number | undefined): string {
	if (percentile === undefined) {
		return 'rgb(0, 0, 0)';
	}
	const normalizedPercentile = Math.max(0, Math.min(100, percentile)) / 100;
	const r = Math.round(255 * normalizedPercentile);
	const g = 0;
	const b = 0;
	return `rgb(${r}, ${g}, ${b})`;
}

export default function PlayCanvas({
	playFrames,
	playerRiskScores,
	playerPercentiles,
	onPlayerHover,
}: PlayCanvasProps) {
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const animationFrameRef = useRef<number | null>(null);
	const [currentFrame, setCurrentFrame] = useState(0);
	const [isAnimating, setIsAnimating] = useState(false);
	const [hoveredPlayer, setHoveredPlayer] = useState<string | null>(null);
	const [isHoveringReplay, setIsHoveringReplay] = useState(false);

	const framesByPlayer = useRef<Map<number, TrackingWithPbpRow[]>>(new Map());
	const nflIdToPlayerName = useRef<Map<number, string>>(new Map());
	const allFrameIds = useRef<number[]>([]);
	const sortedFramesRef = useRef<TrackingWithPbpRow[]>([]);
	const playViewBounds = useRef<{
		lineOfScrimmage: number;
		shouldFlip: boolean;
		displayMinX: number;
		displayMaxX: number;
	} | null>(null);
	const lastPlayFramesLength = useRef<number>(0);
	const lastFirstFrameId = useRef<number | bigint | null>(null);

	useEffect(() => {
		if (playFrames.length === 0) {
			setCurrentFrame(0);
			setIsAnimating(false);
			return;
		}

		// Check if playFrames have actually changed
		const firstFrameId = playFrames[0]?.frame_id;
		if (
			playFrames.length === lastPlayFramesLength.current &&
			firstFrameId === lastFirstFrameId.current
		) {
			// Frames haven't changed, don't reset animation
			return;
		}

		lastPlayFramesLength.current = playFrames.length;
		lastFirstFrameId.current = firstFrameId;

		const sortedFrames = [...playFrames].sort((a, b) => {
			const aFrameId = typeof a.frame_id === 'bigint' ? Number(a.frame_id) : a.frame_id;
			const bFrameId = typeof b.frame_id === 'bigint' ? Number(b.frame_id) : b.frame_id;
			return aFrameId - bFrameId;
		});

		sortedFramesRef.current = sortedFrames;
		
		const frameIndicesToShow: number[] = [];
		let lastFrameId: number | null = null;
		for (let i = 0; i < sortedFrames.length; i++) {
			const frame = sortedFrames[i];
			const frameId = typeof frame.frame_id === 'bigint' ? Number(frame.frame_id) : frame.frame_id;
			if (frameId !== lastFrameId) {
				frameIndicesToShow.push(i);
				lastFrameId = frameId;
			}
		}
		allFrameIds.current = frameIndicesToShow;

		const byPlayer = new Map<number, TrackingWithPbpRow[]>();
		const nflIdToName = new Map<number, string>();
		
		for (const frame of sortedFrames) {
			const nflId = typeof frame.nfl_id === 'bigint' ? Number(frame.nfl_id) : frame.nfl_id;
			if (nflId == null || isNaN(nflId)) continue;
			
			if (!byPlayer.has(nflId)) {
				byPlayer.set(nflId, []);
			}
			byPlayer.get(nflId)!.push(frame);
			
			if (frame.player_name && !nflIdToName.has(nflId)) {
				nflIdToName.set(nflId, frame.player_name);
			}
		}
		framesByPlayer.current = byPlayer;
		nflIdToPlayerName.current = nflIdToName;

		// Calculate view bounds once for the entire play using all frames
		let allMinX = Infinity;
		let allMaxX = -Infinity;
		let allSumX = 0;
		let allCountX = 0;
		
		for (const frame of sortedFrames) {
			const x = typeof frame.x === 'number' ? frame.x : 0;
			if (x < allMinX) allMinX = x;
			if (x > allMaxX) allMaxX = x;
			allSumX += x;
			allCountX++;
		}

		const firstFrame = sortedFrames[0];
		const lineOfScrimmage = firstFrame?.absolute_yardline_number 
			? (typeof firstFrame.absolute_yardline_number === 'bigint' 
				? Number(firstFrame.absolute_yardline_number) 
				: firstFrame.absolute_yardline_number)
			: allMinX;

		const avgX = allCountX > 0 ? allSumX / allCountX : lineOfScrimmage;
		const shouldFlip = avgX > lineOfScrimmage;

		const padding = 5;
		const displayMinX = Math.min(allMinX, lineOfScrimmage - 10) - padding;
		const displayMaxX = Math.max(allMaxX, lineOfScrimmage + 10) + padding;

		playViewBounds.current = {
			lineOfScrimmage,
			shouldFlip,
			displayMinX,
			displayMaxX,
		};

		setCurrentFrame(0);
		setIsAnimating(true);
	}, [playFrames]);

	useEffect(() => {
		if (!isAnimating || allFrameIds.current.length === 0) return;

		let lastTime = performance.now();
		const frameDelay = 100;
		let shouldContinue = true;

		const animate = (currentTime: number) => {
			if (!shouldContinue) return;

			if (currentTime - lastTime >= frameDelay) {
				setCurrentFrame((prev) => {
					const next = prev + 1;
					if (next >= allFrameIds.current.length) {
						shouldContinue = false;
						setIsAnimating(false);
						return prev;
					}
					lastTime = currentTime;
					return next;
				});
			}
			animationFrameRef.current = requestAnimationFrame(animate);
		};

		animationFrameRef.current = requestAnimationFrame(animate);

		return () => {
			shouldContinue = false;
			if (animationFrameRef.current !== null) {
				cancelAnimationFrame(animationFrameRef.current);
			}
		};
	}, [isAnimating]);

	const draw = useCallback(() => {
		const canvas = canvasRef.current;
		if (!canvas) return;

		const ctx = canvas.getContext('2d');
		if (!ctx) return;

		const width = canvas.width;
		const height = canvas.height;

		ctx.clearRect(0, 0, width, height);

		if (allFrameIds.current.length === 0) return;

		const frameIndexToShow = allFrameIds.current[currentFrame];
		if (frameIndexToShow === undefined || frameIndexToShow >= sortedFramesRef.current.length) return;

		const frameToShow = sortedFramesRef.current[frameIndexToShow];
		if (!frameToShow) return;

		const frameIdToShow = typeof frameToShow.frame_id === 'bigint' ? Number(frameToShow.frame_id) : frameToShow.frame_id;
		const playerPositions = new Map<number, { x: number; y: number; nflId: number; playerName: string | null }>();
		
		for (const frame of sortedFramesRef.current) {
			const fFrameId = typeof frame.frame_id === 'bigint' ? Number(frame.frame_id) : frame.frame_id;
			
			if (fFrameId === frameIdToShow) {
				const nflId = typeof frame.nfl_id === 'bigint' ? Number(frame.nfl_id) : frame.nfl_id;
				if (nflId != null && !isNaN(nflId) && !playerPositions.has(nflId)) {
					const x = typeof frame.x === 'number' ? frame.x : 0;
					const y = typeof frame.y === 'number' ? frame.y : 0;
					const playerName = nflIdToPlayerName.current.get(nflId) || null;
					playerPositions.set(nflId, { x, y, nflId, playerName });
				}
			}
		}

		// Use pre-calculated view bounds for the entire play
		if (!playViewBounds.current) return;
		
		const { lineOfScrimmage, shouldFlip, displayMinX, displayMaxX } = playViewBounds.current;

		const scaleX = width / FIELD_WIDTH;
		const scaleY = height / (displayMaxX - displayMinX);

		ctx.strokeStyle = '#1f2937';
		ctx.lineWidth = 3;
		const losY = shouldFlip 
			? height - (lineOfScrimmage - displayMinX) * scaleY
			: (lineOfScrimmage - displayMinX) * scaleY;
		ctx.beginPath();
		ctx.moveTo(0, losY);
		ctx.lineTo(width, losY);
		ctx.stroke();

		ctx.strokeStyle = '#e5e7eb';
		ctx.lineWidth = 1;
		
		const customFontFamily = typeof window !== 'undefined' 
			? getComputedStyle(document.body).fontFamily 
			: 'sans-serif';
		
		for (let yardOffset = -50; yardOffset <= 50; yardOffset += 10) {
			if (yardOffset === 0) continue;
			const yardLine = lineOfScrimmage + yardOffset;
			if (yardLine < displayMinX || yardLine > displayMaxX) continue;
			
			const y = shouldFlip
				? height - (yardLine - displayMinX) * scaleY
				: (yardLine - displayMinX) * scaleY;
			ctx.beginPath();
			ctx.moveTo(0, y);
			ctx.lineTo(width, y);
			ctx.stroke();

			// When flipped, invert the sign for the label so markers above LOS are always positive
			const displayOffset = shouldFlip ? yardOffset : -yardOffset;
			ctx.fillStyle = '#6b7280';
			ctx.font = `12px ${customFontFamily}`;
			ctx.textAlign = 'left';
			ctx.fillText((displayOffset > 0 ? '+' : '') + displayOffset.toString(), 5, y - 5);
		}

		for (const [nflId, pos] of playerPositions.entries()) {
			const playerName = pos.playerName;
			const percentile = playerName ? playerPercentiles.get(playerName) : undefined;
			const color = getRiskColor(percentile);
			const hoveredNflId = hoveredPlayer ? (() => {
				for (const [id, name] of nflIdToPlayerName.current.entries()) {
					if (name === hoveredPlayer) return id;
				}
				return null;
			})() : null;
			const isHovered = hoveredNflId === nflId;

			const canvasX = pos.y * scaleX;
			const canvasY = shouldFlip
				? height - (pos.x - displayMinX) * scaleY
				: (pos.x - displayMinX) * scaleY;

			if (isHovered) {
				const rgbMatch = color.match(/rgb\((\d+),\s*(\d+),\s*(\d+)\)/);
				if (rgbMatch) {
					ctx.fillStyle = `rgba(${rgbMatch[1]}, ${rgbMatch[2]}, ${rgbMatch[3]}, 0.7)`;
				} else {
					ctx.fillStyle = color;
				}
			} else {
				ctx.fillStyle = color;
			}
			ctx.beginPath();
			ctx.arc(canvasX, canvasY, 7, 0, Math.PI * 2);
			ctx.fill();

			// ctx.strokeStyle = '#ffffff';
			// ctx.lineWidth = 3;
			// ctx.stroke();

			ctx.strokeStyle = '#000000';
			ctx.lineWidth = 1;
			ctx.stroke();

			if (isHovered) {
				ctx.strokeStyle = color;
				ctx.lineWidth = 3;
				ctx.stroke();
			}
		}
	}, [currentFrame, playerPercentiles, hoveredPlayer]);

	useEffect(() => {
		draw();
	}, [draw]);

	useEffect(() => {
		const handleResize = () => {
			draw();
		};

		window.addEventListener('resize', handleResize);
		return () => window.removeEventListener('resize', handleResize);
	}, [draw]);

	const handleMouseMove = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
		const canvas = canvasRef.current;
		if (!canvas) return;

		const rect = canvas.getBoundingClientRect();
		const scaleXDisplay = rect.width / canvas.width;
		const scaleYDisplay = rect.height / canvas.height;
		
		const canvasX = (e.clientX - rect.left) / scaleXDisplay;
		const canvasY = (e.clientY - rect.top) / scaleYDisplay;

		const hoverRadius = 10;

		let closestPlayer: string | null = null;
		let closestDistance = Infinity;

		if (allFrameIds.current.length > 0 && playViewBounds.current) {
			const frameIndexToShow = allFrameIds.current[currentFrame];
			if (frameIndexToShow !== undefined && frameIndexToShow < sortedFramesRef.current.length) {
				const frameToShow = sortedFramesRef.current[frameIndexToShow];
				if (frameToShow) {
					const frameIdToShow = typeof frameToShow.frame_id === 'bigint' ? Number(frameToShow.frame_id) : frameToShow.frame_id;
					
					const tempPositions: Array<{ x: number; y: number; nflId: number }> = [];
					
					for (const frame of sortedFramesRef.current) {
						const fFrameId = typeof frame.frame_id === 'bigint' ? Number(frame.frame_id) : frame.frame_id;
						if (fFrameId === frameIdToShow) {
							const nflId = typeof frame.nfl_id === 'bigint' ? Number(frame.nfl_id) : frame.nfl_id;
							if (nflId != null && !isNaN(nflId)) {
								const playerX = typeof frame.x === 'number' ? frame.x : 0;
								const playerY = typeof frame.y === 'number' ? frame.y : 0;
								tempPositions.push({ x: playerX, y: playerY, nflId });
							}
						}
					}

					// Use pre-calculated view bounds for the entire play
					const { shouldFlip, displayMinX, displayMaxX } = playViewBounds.current;

					const scaleX = canvas.width / FIELD_WIDTH;
					const scaleY = canvas.height / (displayMaxX - displayMinX);

					for (const pos of tempPositions) {
						const playerCanvasX = pos.y * scaleX;
						const playerCanvasY = shouldFlip
							? canvas.height - (pos.x - displayMinX) * scaleY
							: (pos.x - displayMinX) * scaleY;
						
						const distance = Math.sqrt(
							Math.pow(canvasX - playerCanvasX, 2) + Math.pow(canvasY - playerCanvasY, 2)
						);

						if (distance < hoverRadius && distance < closestDistance) {
							closestDistance = distance;
							closestPlayer = nflIdToPlayerName.current.get(pos.nflId) || null;
						}
					}
				}
			}
		}

		setHoveredPlayer(closestPlayer);
		onPlayerHover?.(closestPlayer);
		setIsHoveringReplay(false);
	}, [currentFrame, onPlayerHover, isAnimating]);

	const handleMouseLeave = useCallback(() => {
		setHoveredPlayer(null);
		onPlayerHover?.(null);
		setIsHoveringReplay(false);
	}, [onPlayerHover]);

	const handleReplayClick = useCallback(() => {
		setCurrentFrame(0);
		setIsAnimating(true);
	}, []);

	const isPlayFinished = !isAnimating && allFrameIds.current.length > 0 && currentFrame >= allFrameIds.current.length - 1;

	return (
		<div className="relative">
			<canvas
				ref={canvasRef}
				width={800}
				height={360}
				onMouseMove={handleMouseMove}
				onMouseLeave={handleMouseLeave}
			/>
			{isPlayFinished && (
				<button
					onClick={handleReplayClick}
					onMouseEnter={() => setIsHoveringReplay(true)}
					onMouseLeave={() => setIsHoveringReplay(false)}
					className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-14 h-14 rounded-full bg-black/70 hover:bg-black/80 flex items-center justify-center transition-colors cursor-pointer border-2 border-white"
					aria-label="Replay play"
				>
					<RotateCcw className="w-6 h-6 text-white" />
				</button>
			)}
		</div>
	);
}
