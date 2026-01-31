'use client';

import { useEffect, useState } from 'react';
import { getParquetMetadata } from '@/lib/parquet';

export default function Home() {
	const [trackingRows, setTrackingRows] = useState<number | null>(null);
	const [injuriesRows, setInjuriesRows] = useState<number | null>(null);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		async function fetchRowCounts() {
			try {
				const trackingUrl = '/api/parquet/data/tracking/joined/tracking_with_pbp.parquet';
				const injuriesUrl = '/api/parquet/data/injuries/joined/injuries.parquet';

				const [trackingMetadata, injuriesMetadata] = await Promise.all([
					getParquetMetadata(trackingUrl),
					getParquetMetadata(injuriesUrl),
				]);

				setTrackingRows(Number(trackingMetadata.num_rows));
				setInjuriesRows(Number(injuriesMetadata.num_rows));
			} catch (err) {
				setError(err instanceof Error ? err.message : 'Failed to fetch parquet files');
			}
		}

		fetchRowCounts();
	}, []);

	return (
		<div className="font-sans min-h-screen p-8 pb-20 sm:p-20">
			<main className="flex flex-col gap-8">
				{error && <div className="text-red-600">Error: {error}</div>}
				<div className="flex flex-col gap-4">
					<div>
						{trackingRows !== null ? (
							<p>tracking_with_pbp.parquet: {trackingRows.toLocaleString()} rows</p>
						) : (
							<p>tracking_with_pbp.parquet: Loading...</p>
						)}
					</div>
					<div>
						{injuriesRows !== null ? (
							<p>injuries.parquet: {injuriesRows.toLocaleString()} rows</p>
						) : (
							<p>injuries.parquet: Loading...</p>
						)}
					</div>
				</div>
			</main>
		</div>
	);
}
