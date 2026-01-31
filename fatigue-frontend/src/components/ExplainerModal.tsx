'use client';

import { ArrowUp } from 'lucide-react';
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
} from '@/components/ui/dialog';

interface ExplainerModalProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

function getRiskColor(percentile: number): string {
	const normalizedPercentile = Math.max(0, Math.min(100, percentile)) / 100;
	const r = Math.round(255 * normalizedPercentile);
	const g = 0;
	const b = 0;
	return `rgb(${r}, ${g}, ${b})`;
}

export default function ExplainerModal({ open, onOpenChange }: ExplainerModalProps) {
	const placeholderRiskScore = 30.2;
	const placeholderPercentile = 85;
	const riskColor = getRiskColor(placeholderPercentile);

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="max-w-2xl">
				<DialogHeader>
					<DialogTitle>Understanding Risk Score</DialogTitle>
				</DialogHeader>
				<div className="mt-4 space-y-6">
					<div className="flex items-center gap-4">
						<div className="relative flex items-end border border-gray-300 h-24 overflow-hidden max-w-[300px]">
							<img
								alt="Kyle Juszczyk"
								className="absolute left-0 bottom-0 h-24 w-24 object-cover"
								src="https://static.www.nfl.com/image/upload/f_auto,q_auto/league/qflumv1aag7yw9mgwpga"
							/>
							<div className="flex items-end h-full px-3 ml-24 w-40 overflow-hidden">
								<div className="flex flex-col justify-end min-w-0 w-full pb-2">
									<span className="text-xs text-gray-600 mb-1">FB</span>
									<span className="text-xs font-medium leading-tight">Kyle</span>
									<span className="text-xs font-medium uppercase leading-tight">Juszczyk</span>
								</div>
							</div>
							<div className="flex flex-col items-end justify-end h-full px-3 pb-2 w-24 flex-shrink-0">
								<div className="flex flex-col items-end">
									<div className="mb-1">
										<ArrowUp className="h-4 w-4 text-green-600" />
									</div>
									<span className="text-3xl font-bold" style={{ color: riskColor }}>{placeholderRiskScore.toFixed(1)}</span>
								</div>
								<span className="text-xs text-gray-600">{placeholderPercentile}% for FB</span>
							</div>
						</div>
						<ul className="text-sm space-y-1">
							<li>• Increased from last play</li>
							<li>• Latest risk score: {placeholderRiskScore.toFixed(1)}</li>
							<li>• {placeholderPercentile}% for position</li>
						</ul>
					</div>
					<div className="space-y-4">
						<p className="text-sm">
							Tracking live player movement in real-time allows us to detect subtle changes in biomechanics, speed, and workload patterns that signal increased injury risk before visible performance decline occurs.
						</p>
						<h3 className="font-semibold text-base">Risk Score Factors</h3>
						<ul className="space-y-3 text-sm">
							<li>
								<span className="font-bold">Load Factor (30% weight):</span> Measures workload balance using Acute-to-Chronic Workload Ratio (ACWR), comparing recent 3-game average to season average. Optimal range is 0.8-1.3; deviations indicate increased injury risk from overuse or underpreparedness.
							</li>
							<li>
								<span className="font-bold">Fatigue Factor (25% weight):</span> Compares current quarter max speed to Q1 max speed. Speed decline indicates accumulated fatigue, which increases injury susceptibility as neuromuscular control degrades.
							</li>
							<li>
								<span className="font-bold">Biomechanical Stress (25% weight):</span> Compares movement smoothness (jerk) in current play to season baseline. Higher values indicate more erratic movement patterns, suggesting compromised movement quality and increased injury risk.
							</li>
							<li>
								<span className="font-bold">Contextual Factor (20% weight):</span> Considers playing surface (non-grass adds risk), age (30+ adds risk), and injury history. These factors reflect cumulative tissue stress and recovery capacity limitations.
							</li>
						</ul>
					</div>
				</div>
			</DialogContent>
		</Dialog>
	);
}
