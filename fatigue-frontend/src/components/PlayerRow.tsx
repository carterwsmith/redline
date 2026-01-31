import { ArrowUp, ArrowDown, Minus } from 'lucide-react';

interface PlayerRowComponentProps {
	name: string;
	riskScore: number;
	percentile?: number;
	position?: string;
	headshotUrl?: string;
	index: number;
	riskChange?: 'up' | 'down' | 'same' | 'first';
	isHovered?: boolean;
	onClick?: () => void;
}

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

export default function PlayerRowComponent({
	name,
	riskScore,
	percentile,
	position,
	headshotUrl,
	index,
	riskChange,
	isHovered,
	onClick,
}: PlayerRowComponentProps) {
	const nameParts = name.trim().split(/\s+/);
	const firstName = nameParts.slice(0, -1).join(' ');
	const lastName = nameParts[nameParts.length - 1] || '';
	const riskColor = getRiskColor(percentile);

	return (
		<div
			className={`relative flex items-end border border-gray-300 h-24 overflow-hidden -mt-px -ml-px cursor-pointer transition-colors ${
				isHovered ? 'bg-gray-100' : 'hover:bg-gray-50'
			}`}
			style={{
				opacity: 0,
				animation: `fadeIn 0.4s ease-in-out ${index * 0.05}s forwards`,
			}}
			onClick={onClick}
		>
			{headshotUrl ? (
				<img
					src={headshotUrl}
					alt={name}
					className="absolute left-0 bottom-0 h-24 w-24 object-cover"
				/>
			) : (
				<div className="absolute left-0 bottom-0 h-24 w-24 bg-gray-200 flex items-center justify-center text-xl font-semibold text-gray-500">
					{name.charAt(0)}
				</div>
			)}
			<div className="flex items-end h-full px-3 ml-24 w-40 overflow-hidden">
				<div className="flex flex-col justify-end min-w-0 w-full pb-2">
					{position && <span className="text-xs text-gray-600 mb-1">{position}</span>}
					<span className="text-xs font-medium leading-tight">{firstName}</span>
					<span className="text-xs font-medium uppercase leading-tight">{lastName}</span>
				</div>
			</div>
			<div className="flex flex-col items-end justify-end h-full px-3 pb-2 w-24 flex-shrink-0">
				<div className="flex flex-col items-end">
					{(riskChange === 'up' || riskChange === 'down' || riskChange === 'same') && (
						<div className="mb-1">
							{riskChange === 'up' && <ArrowUp className="h-4 w-4 text-green-600" />}
							{riskChange === 'down' && <ArrowDown className="h-4 w-4 text-red-600" />}
							{riskChange === 'same' && <Minus className="h-4 w-4 text-yellow-600" />}
						</div>
					)}
					<span className="text-3xl font-bold" style={{ color: riskColor }}>{riskScore.toFixed(1)}</span>
				</div>
				{percentile !== undefined && position && (
					<span className="text-xs text-gray-600">{percentile}% for {position}</span>
				)}
			</div>
		</div>
	);
}
