"""Save players dataframe from nflreadpy to parquet."""

import polars as pl
import nflreadpy as nfl
from pathlib import Path


def save_players(output_path: Path | None = None):
    base_dir = Path(__file__).parent.parent
    
    if output_path is None:
        output_path = base_dir / "players" / "players.parquet"
    
    output_path.parent.mkdir(parents=True, exist_ok=True)
    
    print("Loading players data from nflreadpy...")
    players_df = nfl.load_players()
    print(f"Loaded {len(players_df)} players")
    
    print(f"Saving to {output_path}...")
    players_df.write_parquet(output_path, compression="zstd")
    
    file_size_bytes = output_path.stat().st_size
    file_size_mb = file_size_bytes / (1024**2)
    
    print(f"Done! Output file: {output_path}")
    print(f"File size: {file_size_bytes:,} bytes ({file_size_mb:.2f} MB)")


if __name__ == "__main__":
    import argparse
    
    parser = argparse.ArgumentParser(description="Save players dataframe to parquet")
    parser.add_argument(
        "--output",
        type=str,
        default=None,
        help="Output file path (default: data/players/players.parquet)"
    )
    
    args = parser.parse_args()
    
    output_path = Path(args.output) if args.output else None
    save_players(output_path)
