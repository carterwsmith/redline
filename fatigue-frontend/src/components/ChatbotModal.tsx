'use client';

import { useState, useRef, useEffect } from 'react';
import { Send } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
} from '@/components/ui/dialog';
import { type TrackingWithPbpRow, type InjuryRow } from '@/lib/parquet';
import { calculateRiskFactors, type RiskFactors } from '@/lib/metrics';
import { getPlaysByPlayerWithPbp, sortPlaysChronologically } from '@/lib/data-utils';

interface ChatbotModalProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	gameData: TrackingWithPbpRow[];
	currentPlayId: number;
	playDescriptions: Map<number, string>;
}

interface Message {
	role: 'user' | 'assistant';
	content: string;
}

export default function ChatbotModal({ 
	open, 
	onOpenChange, 
	gameData, 
	currentPlayId,
	playDescriptions 
}: ChatbotModalProps) {
	const [messages, setMessages] = useState<Message[]>([]);
	const [input, setInput] = useState('');
	const [isLoading, setIsLoading] = useState(false);
	const messagesEndRef = useRef<HTMLDivElement>(null);

	const scrollToBottom = () => {
		messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
	};

	useEffect(() => {
		scrollToBottom();
	}, [messages]);

	const buildContextPrompt = (userQuestion: string): string => {
		// Get all plays up to and including the current play
		const playsUpToCurrent = gameData.filter((row) => {
			const playId = typeof row.play_id === 'bigint' ? Number(row.play_id) : row.play_id;
			return playId <= currentPlayId;
		});

		// Group by play_id to get unique plays
		const playMap = new Map<number, TrackingWithPbpRow[]>();
		for (const row of playsUpToCurrent) {
			const playId = typeof row.play_id === 'bigint' ? Number(row.play_id) : row.play_id;
			if (!playMap.has(playId)) {
				playMap.set(playId, []);
			}
			playMap.get(playId)!.push(row);
		}

		// Sort plays chronologically
		const sortedPlayIds = Array.from(playMap.keys()).sort((a, b) => a - b);

		// Build context string with key information from each play
		let context = 'Game Context (plays leading up to and including the current play):\n\n';
		
		// Get game info from first row
		const firstRow = playsUpToCurrent[0];
		if (firstRow) {
			context += `Game: ${firstRow.away_team || 'Away'} @ ${firstRow.home_team || 'Home'}\n`;
			context += `Score: ${firstRow.away_team || 'Away'} ${firstRow.total_away_score || 0} - ${firstRow.home_team || 'Home'} ${firstRow.total_home_score || 0}\n\n`;
		}

		// Get players in current play for tool use
		const currentPlayPlayers = new Set<string>();
		const currentPlayRows = playMap.get(currentPlayId);
		if (currentPlayRows) {
			for (const row of currentPlayRows) {
				if (row.player_name) {
					currentPlayPlayers.add(row.player_name);
				}
			}
		}

		if (currentPlayPlayers.size > 0) {
			context += `Players in current play (you can get detailed risk factor information for these players using the getPlayerRiskFactors tool):\n`;
			context += `${Array.from(currentPlayPlayers).sort().join(', ')}\n\n`;
		}

		// Limit to last 20 plays to avoid context overflow
		const recentPlayIds = sortedPlayIds.slice(-20);
		
		context += 'Recent Plays:\n';
		for (const playId of recentPlayIds) {
			const playRows = playMap.get(playId)!;
			const description = playDescriptions.get(playId) || 'No description';
			const isCurrent = playId === currentPlayId;
			
			// Get key info from first frame of the play
			const firstFrame = playRows[0];
			const qtr = typeof firstFrame.qtr === 'bigint' ? Number(firstFrame.qtr) : firstFrame.qtr;
			const down = firstFrame.down;
			const yardsToGo = firstFrame.yards_to_go;
			
			context += `\nPlay ${playId}${isCurrent ? ' (CURRENT)' : ''}:\n`;
			context += `  Quarter: ${qtr || 'N/A'}, Down: ${down || 'N/A'}, Yards to Go: ${yardsToGo || 'N/A'}\n`;
			context += `  Description: ${description}\n`;
			
			// Get unique players in this play
			const players = new Set<string>();
			for (const row of playRows) {
				if (row.player_name) {
					players.add(row.player_name);
				}
			}
			
			if (players.size > 0) {
				context += `  Players: ${Array.from(players).slice(0, 10).join(', ')}${players.size > 10 ? '...' : ''}\n`;
			}
		}

		const prompt = `You are an AI assistant analyzing an NFL game with access to detailed player injury risk information. Answer the user's question based on the game context provided below.

${context}

User Question: ${userQuestion}

Instructions:
- If the user asks about a specific player's risk factors, injury risk, fatigue, workload, or biomechanics, use the getPlayerRiskFactors tool to get detailed information
- If the user asks about a position group (e.g., "Who are the wide receivers?", "Show me all offensive players"), use the getPlayersByPositionOrSide tool
- When users mention common football position group terms, infer the specific positions:
  * "secondary" or "defensive backs" refers to SS, CB, S, FS, DB positions
  * "linebackers" refers to LB, ILB, OLB, MLB positions
  * "skill players" refers to RB, FB, WR, TE positions
- When explaining risk factors, break down each component (load factor, fatigue factor, biomechanical stress, contextual factors) in an easy-to-understand way
- Provide helpful, concise answers based on the game context
- If the question cannot be answered with the provided context or tools, say so`;

		return prompt;
	};

	const getSideOfBall = (position: string): string => {
		const pos = position.toUpperCase();
		const offensivePositions = ['QB', 'RB', 'FB', 'WR', 'TE', 'OL', 'OT', 'OG', 'C', 'G', 'T'];
		const defensivePositions = ['DL', 'DT', 'DE', 'LB', 'ILB', 'OLB', 'MLB', 'CB', 'S', 'SS', 'FS', 'DB', 'NT'];
		
		if (offensivePositions.includes(pos)) return 'offense';
		if (defensivePositions.includes(pos)) return 'defense';
		return 'special teams';
	};

	const buildPlayersData = (): Array<{ name: string; position: string; sideOfBall: string }> => {
		const playersDataList: Array<{ name: string; position: string; sideOfBall: string }> = [];
		
		// Get current play rows
		const currentPlayRows = gameData.filter((row) => {
			const playId = typeof row.play_id === 'bigint' ? Number(row.play_id) : row.play_id;
			return playId === currentPlayId && row.player_name != null && row.player_name !== '';
		});

		// Get unique players with positions
		const playerMap = new Map<string, string>();
		for (const row of currentPlayRows) {
			if (row.player_name && row.player_position && !playerMap.has(row.player_name)) {
				playerMap.set(row.player_name, row.player_position);
			}
		}

		// Build players data list
		for (const [playerName, position] of playerMap.entries()) {
			playersDataList.push({
				name: playerName,
				position: position,
				sideOfBall: getSideOfBall(position),
			});
		}

		return playersDataList;
	};

	const calculatePlayerRiskFactors = (): Record<string, RiskFactors> => {
		const playerRiskFactorsMap: Record<string, RiskFactors> = {};
		
		// Get current play rows
		const currentPlayRows = gameData.filter((row) => {
			const playId = typeof row.play_id === 'bigint' ? Number(row.play_id) : row.play_id;
			return playId === currentPlayId && row.player_name != null && row.player_name !== '';
		});

		// Get unique players and their nfl_ids
		const playerMap = new Map<string, number>();
		for (const row of currentPlayRows) {
			if (row.player_name && !playerMap.has(row.player_name)) {
				const nflId = typeof row.nfl_id === 'bigint' ? Number(row.nfl_id) : row.nfl_id;
				playerMap.set(row.player_name, nflId);
			}
		}

		const injuries: InjuryRow[] = [];

		// Calculate risk factors for each player
		for (const [playerName, nflId] of playerMap.entries()) {
			const playerCurrentPlayRows = currentPlayRows.filter((row) => {
				const rowNflId = typeof row.nfl_id === 'bigint' ? Number(row.nfl_id) : row.nfl_id;
				return rowNflId === nflId;
			});

			if (playerCurrentPlayRows.length === 0) continue;

			const allPlayerPlays = getPlaysByPlayerWithPbp(gameData, nflId);
			const sortedAllPlayerPlays = sortPlaysChronologically(allPlayerPlays);

			const riskFactors = calculateRiskFactors(
				playerCurrentPlayRows,
				sortedAllPlayerPlays,
				nflId,
				injuries
			);

			if (riskFactors) {
				playerRiskFactorsMap[playerName] = riskFactors;
			}
		}

		return playerRiskFactorsMap;
	};

	const handleSend = async () => {
		if (!input.trim() || isLoading) return;

		const userMessage: Message = {
			role: 'user',
			content: input,
		};

		setMessages((prev) => [...prev, userMessage]);
		setInput('');
		setIsLoading(true);

		try {
			const prompt = buildContextPrompt(input);
			const playerRiskFactors = calculatePlayerRiskFactors();
			const playersData = buildPlayersData();
			
			// Define tools for the chatbot
			const tools = [
				{
					name: 'getPlayerRiskFactors',
					description: 'Get detailed risk factor information for a specific player in the current play, including load factor, fatigue factor, biomechanical stress, and contextual factors',
					parameters: {
						type: 'object',
						properties: {
							playerName: {
								type: 'string',
								description: 'The full name of the player (e.g., "Patrick Mahomes", "Travis Kelce")',
							},
						},
						required: ['playerName'],
					},
				},
				{
					name: 'getPlayersByPositionOrSide',
					description: 'Get all players filtered by position (e.g., "QB", "WR", "RB", "LB") or position group (e.g., "secondary", "linebackers", "skill players") or side of ball (offense, defense, special teams). Use this when the user asks about a position group or offensive/defensive players. Position groups: "secondary" = SS/CB/S/FS/DB, "linebackers" = LB/ILB/OLB/MLB, "skill players" = RB/FB/WR/TE',
					parameters: {
						type: 'object',
						properties: {
							position: {
								type: 'string',
								description: 'The position abbreviation to filter by (e.g., "QB", "WR", "RB", "LB") or position group name (e.g., "secondary", "linebackers", "skill players"). Optional.',
							},
							sideOfBall: {
								type: 'string',
								description: 'Filter by side of ball: "offense", "defense", or "special teams". Optional.',
								enum: ['offense', 'defense', 'special teams'],
							},
						},
					},
				},
			];
			
			const response = await fetch('/api/gemini', {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
				},
				body: JSON.stringify({ 
					prompt,
					tools,
					toolData: {
						playerRiskFactors,
						playersData,
					},
				}),
			});

			if (!response.ok) {
				throw new Error('Failed to get response');
			}

			const data = await response.json() as { text: string };
			
			const assistantMessage: Message = {
				role: 'assistant',
				content: data.text,
			};

			setMessages((prev) => [...prev, assistantMessage]);
		} catch (error) {
			console.error('Error sending message:', error);
			const errorMessage: Message = {
				role: 'assistant',
				content: 'Sorry, I encountered an error. Please try again.',
			};
			setMessages((prev) => [...prev, errorMessage]);
		} finally {
			setIsLoading(false);
		}
	};

	const handleKeyPress = (e: React.KeyboardEvent<HTMLInputElement>) => {
		if (e.key === 'Enter' && !e.shiftKey) {
			e.preventDefault();
			handleSend();
		}
	};

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="max-w-2xl h-[600px] flex flex-col">
				<DialogHeader>
					<DialogTitle>Game chat</DialogTitle>
				</DialogHeader>
				
				<div className="flex-1 overflow-y-auto space-y-4 p-4">
					{messages.length === 0 && (
						<div className="text-center text-gray-500 mt-8">
							Ask me anything about the game up to the current play!
						</div>
					)}
					{messages.map((message, index) => (
						<div
							key={index}
							className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}
						>
							<div
								className={`max-w-[80%] rounded-lg px-4 py-2 ${
									message.role === 'user'
										? 'bg-black text-white'
										: 'bg-gray-100 text-black'
								}`}
							>
								{message.role === 'assistant' ? (
									<div className="text-sm markdown-content">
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
											{message.content}
										</ReactMarkdown>
									</div>
								) : (
									<div className="text-sm whitespace-pre-wrap">{message.content}</div>
								)}
							</div>
						</div>
					))}
					{isLoading && (
						<div className="flex justify-start">
							<div className="bg-gray-100 rounded-lg px-4 py-2">
								<div className="text-sm text-gray-500">Thinking...</div>
							</div>
						</div>
					)}
					<div ref={messagesEndRef} />
				</div>

				<div className="border-t pt-4">
					<div className="flex gap-2">
						<input
							type="text"
							value={input}
							onChange={(e) => setInput(e.target.value)}
							onKeyPress={handleKeyPress}
							placeholder="Ask a question about the game..."
							className="flex-1 px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-black"
							disabled={isLoading}
						/>
						<button
							onClick={handleSend}
							disabled={!input.trim() || isLoading}
							className="px-4 py-2 bg-black text-white rounded-lg hover:bg-gray-800 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
							aria-label="Send message"
						>
							<Send className="h-4 w-4" />
						</button>
					</div>
				</div>
			</DialogContent>
		</Dialog>
	);
}
