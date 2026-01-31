interface PlayerRowComponentProps {
	name: string;
	riskScore: number;
	percentile?: number;
	position?: string;
	headshotUrl?: string;
	index: number;
}

export default function PlayerRowComponent({
	name,
	riskScore,
	percentile,
	position,
	headshotUrl,
	index,
}: PlayerRowComponentProps) {
	const nameParts = name.trim().split(/\s+/);
	const firstName = nameParts.slice(0, -1).join(' ');
	const lastName = nameParts[nameParts.length - 1] || '';

	return (
		<div
			className="relative flex items-end border border-gray-300 h-24 overflow-hidden -mt-px -ml-px"
			style={{
				opacity: 0,
				animation: `fadeIn 0.4s ease-in-out ${index * 0.05}s forwards`,
			}}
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
				<span className="text-3xl font-bold">{riskScore.toFixed(1)}</span>
				{percentile !== undefined && position && (
					<span className="text-xs text-gray-600">{percentile}% for {position}</span>
				)}
			</div>
		</div>
	);
}
