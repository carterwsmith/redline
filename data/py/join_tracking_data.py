"""Join prethrow and postthrow tracking data and save to parquet format."""

import polars as pl
from pathlib import Path


def main():
    base_dir = Path(__file__).parent.parent
    prethrow_dir = base_dir / "tracking" / "unjoined" / "prethrow"
    postthrow_dir = base_dir / "tracking" / "unjoined" / "postthrow"
    output_dir = base_dir / "tracking" / "joined"
    
    output_dir.mkdir(parents=True, exist_ok=True)
    
    print("Reading prethrow CSVs...")
    prethrow_files = list(prethrow_dir.glob("*.csv"))
    if not prethrow_files:
        raise ValueError(f"No CSV files found in {prethrow_dir}")
    
    prethrow_dfs = []
    for file in prethrow_files:
        df = pl.read_csv(file)
        prethrow_dfs.append(df)
    
    prethrow_df = pl.concat(prethrow_dfs)
    print(f"Loaded {len(prethrow_df)} rows from {len(prethrow_files)} prethrow files")
    
    print("Reading postthrow CSVs...")
    postthrow_files = list(postthrow_dir.glob("*.csv"))
    if not postthrow_files:
        raise ValueError(f"No CSV files found in {postthrow_dir}")
    
    postthrow_dfs = []
    for file in postthrow_files:
        df = pl.read_csv(file)
        postthrow_dfs.append(df)
    
    postthrow_df = pl.concat(postthrow_dfs)
    print(f"Loaded {len(postthrow_df)} rows from {len(postthrow_files)} postthrow files")
    
    print("Joining data...")
    joined_df = prethrow_df.join(
        postthrow_df,
        on=["game_id", "play_id", "nfl_id", "frame_id"],
        how="left",
        suffix="_postthrow"
    )
    
    print(f"Joined data: {len(joined_df)} rows")
    
    output_path = output_dir / "tracking_data.parquet"
    print(f"Saving to {output_path}...")
    joined_df.write_parquet(output_path, compression="zstd")
    
    print(f"Done! Output file: {output_path}")
    print(f"File size: {output_path.stat().st_size / (1024**2):.2f} MB")


if __name__ == "__main__":
    main()
