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
	return (
		<div
			className="flex items-center gap-3"
			style={{
				opacity: 0,
				animation: `fadeIn 0.4s ease-in-out ${index * 0.05}s forwards`,
			}}
		>
			{headshotUrl ? (
				<img
					src={headshotUrl}
					alt={name}
					className="w-10 h-10 rounded-full object-cover border border-gray-300"
				/>
			) : (
				<div className="w-10 h-10 rounded-full bg-gray-200 border border-gray-300 flex items-center justify-center text-xs text-gray-500">
					{name.charAt(0)}
				</div>
			)}
			{position && <span className="text-sm text-gray-600">{position}</span>}
			<span>{name}</span>
			<span className="text-sm text-white">
				({riskScore.toFixed(1)}
				{percentile !== undefined && `, ${percentile}th percentile`})
			</span>
		</div>
	);
}
