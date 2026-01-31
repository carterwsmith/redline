"""Join tracking data with NFL play-by-play data and save to parquet format."""

import polars as pl
import nflreadpy as nfl
from pathlib import Path


def main():
    base_dir = Path(__file__).parent.parent
    tracking_path = base_dir / "tracking" / "joined" / "tracking_data.parquet"
    output_dir = base_dir / "tracking" / "joined"
    
    output_dir.mkdir(parents=True, exist_ok=True)
    
    print("Loading tracking data...")
    tracking_df = pl.read_parquet(tracking_path)
    print(f"Loaded {len(tracking_df)} rows from tracking data")
    
    print("Loading play-by-play data...")
    pbp_df = nfl.load_pbp(seasons=2023)
    print(f"Loaded {len(pbp_df)} rows from play-by-play data")
    
    print("Casting game_id to string for join...")
    tracking_df = tracking_df.with_columns(pl.col("game_id").cast(pl.Utf8))
    
    print("Casting play_id to integer for join...")
    pbp_df = pbp_df.with_columns(pl.col("play_id").cast(pl.Int64))
    
    print("Joining tracking data with play-by-play...")
    joined_df = tracking_df.join(
        pbp_df,
        left_on=["game_id", "play_id"],
        right_on=["old_game_id", "play_id"],
        how="left"
    )
    
    if "old_game_id" not in joined_df.columns:
        print("old_game_id not found after join, adding it from pbp lookup...")
        pbp_old_game_id_lookup = pbp_df.select(["old_game_id", "play_id"]).unique()
        joined_df = joined_df.join(
            pbp_old_game_id_lookup,
            on="play_id",
            how="left"
        )
        joined_df = joined_df.with_columns(
            pl.coalesce([pl.col("old_game_id"), pl.col("game_id")]).alias("old_game_id")
        )
    else:
        print("old_game_id preserved in join")
    
    matched_count = joined_df.select(pl.col("week").is_not_null().sum()).item()
    print(f"Joined data: {len(joined_df)} rows")
    print(f"Matched rows with week: {matched_count}")
    
    output_path = output_dir / "tracking_with_pbp.parquet"
    print(f"Saving to {output_path}...")
    joined_df.write_parquet(output_path, compression="zstd")
    
    print(f"Done! Output file: {output_path}")
    print(f"File size: {output_path.stat().st_size / (1024**2):.2f} MB")


if __name__ == "__main__":
    main()
