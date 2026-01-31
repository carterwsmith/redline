"""Filter joined tracking and pbp parquet by old_game_id."""

import polars as pl
import nflreadpy as nfl
from pathlib import Path
import argparse


def filter_game_by_id(old_game_id: str, output_path: Path | None = None):
    base_dir = Path(__file__).parent.parent
    joined_path = base_dir / "tracking" / "joined" / "tracking_with_pbp.parquet"
    output_dir = base_dir / "tracking" / "joined" / "games"
    
    output_dir.mkdir(parents=True, exist_ok=True)
    
    if output_path is None:
        output_path = output_dir / f"game_{old_game_id}.parquet"
    
    print("Loading joined tracking and pbp data...")
    joined_df = pl.read_parquet(joined_path)
    print(f"Loaded {len(joined_df)} rows from joined data")
    
    print(f"Checking columns in joined data...")
    all_cols = joined_df.columns
    print(f"Total columns: {len(all_cols)}")
    print(f"Has 'game_id': {'game_id' in all_cols}")
    print(f"Has 'old_game_id': {'old_game_id' in all_cols}")
    
    if "game_id" in all_cols:
        print(f"Sample game_id values: {joined_df.select('game_id').unique().head(5)}")
        print(f"game_id dtype: {joined_df['game_id'].dtype}")
    
    if "old_game_id" in all_cols:
        print(f"Filtering joined data for old_game_id: {old_game_id}")
        joined_filtered = joined_df.filter(pl.col("old_game_id").cast(pl.Utf8) == old_game_id)
    else:
        print(f"old_game_id not found, filtering by game_id (cast to string): {old_game_id}")
        joined_filtered = joined_df.filter(pl.col("game_id").cast(pl.Utf8) == old_game_id)
    print(f"Found {len(joined_filtered)} rows from joined data for this game")
    
    if len(joined_filtered) == 0:
        print(f"No data found for game_id {old_game_id}")
        return
    
    unique_play_ids_with_tracking = joined_filtered.select("play_id").unique().sort("play_id")
    print(f"Found {len(unique_play_ids_with_tracking)} unique plays with tracking")
    
    print("Loading play-by-play data to get all plays...")
    pbp_df = nfl.load_pbp(seasons=[2023, 2024])
    pbp_filtered = pbp_df.filter(pl.col("old_game_id") == old_game_id)
    print(f"Found {len(pbp_filtered)} total plays in pbp data for this game")
    
    if len(pbp_filtered) == 0:
        print(f"Warning: No pbp data found for old_game_id {old_game_id}")
        print("Saving tracking data only...")
        result_df = joined_filtered
        plays_with_tracking_count = len(unique_play_ids_with_tracking)
    else:
        print("Preparing result: pbp rows (one per play) + tracking rows (many per play)...")
        
        pbp_cols = set(pbp_filtered.columns)
        joined_cols = set(joined_filtered.columns)
        tracking_only_cols = list(joined_cols - pbp_cols)
        common_cols = list(pbp_cols & joined_cols)
        
        cast_cols = []
        for col in common_cols:
            pbp_dtype = pbp_filtered[col].dtype
            joined_dtype = joined_filtered[col].dtype
            if pbp_dtype != joined_dtype:
                cast_cols.append(pl.col(col).cast(joined_dtype).alias(col))
        
        null_cols = [
            pl.lit(None, dtype=joined_filtered[col].dtype).alias(col)
            for col in tracking_only_cols
        ]
        
        all_new_cols = cast_cols + null_cols
        
        if all_new_cols:
            pbp_with_null_tracking = pbp_filtered.with_columns(all_new_cols)
        else:
            pbp_with_null_tracking = pbp_filtered
        
        pbp_with_null_tracking = pbp_with_null_tracking.select(
            [col for col in joined_filtered.columns]
        )
        
        result_df = pl.concat([pbp_with_null_tracking, joined_filtered])
        
        plays_with_tracking_count = len(unique_play_ids_with_tracking)
    
    print(f"Result: {len(result_df)} rows")
    print(f"  - PBP rows (one per play): {len(pbp_filtered) if len(pbp_filtered) > 0 else 0}")
    print(f"  - Tracking rows (many per play): {len(joined_filtered)}")
    print(f"Plays with tracking: {plays_with_tracking_count}")
    print(f"Plays without tracking: {len(pbp_filtered) - plays_with_tracking_count if len(pbp_filtered) > 0 else 0}")
    
    print(f"Saving to {output_path}...")
    result_df.write_parquet(output_path, compression="zstd")
    
    print(f"Done! Output file: {output_path}")
    print(f"File size: {output_path.stat().st_size / (1024**2):.2f} MB")


def main():
    parser = argparse.ArgumentParser(description="Filter tracking and pbp data by old_game_id")
    parser.add_argument("old_game_id", type=str, help="The old_game_id to filter by (e.g., 2024021100)")
    parser.add_argument(
        "--output",
        type=str,
        default=None,
        help="Output file path (default: data/tracking/joined/games/game_{old_game_id}.parquet)"
    )
    
    args = parser.parse_args()
    
    output_path = Path(args.output) if args.output else None
    filter_game_by_id(args.old_game_id, output_path)


if __name__ == "__main__":
    main()
