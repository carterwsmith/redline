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
    
    print("Aligning column schemas...")
    prethrow_cols = set(prethrow_df.columns)
    postthrow_cols = set(postthrow_df.columns)
    prethrow_count = len(prethrow_df)
    postthrow_count = len(postthrow_df)
    
    all_cols = sorted(prethrow_cols | postthrow_cols)
    prethrow_only_cols = prethrow_cols - postthrow_cols
    postthrow_only_cols = postthrow_cols - prethrow_cols
    
    if prethrow_only_cols or postthrow_only_cols:
        print(f"Column mismatch detected. Prethrow-only: {len(prethrow_only_cols)}, Postthrow-only: {len(postthrow_only_cols)}")
        print(f"Adding missing columns as null...")
        
        for col in prethrow_only_cols:
            dtype = prethrow_df[col].dtype
            postthrow_df = postthrow_df.with_columns(pl.lit(None, dtype=dtype).alias(col))
        
        for col in postthrow_only_cols:
            dtype = postthrow_df[col].dtype
            prethrow_df = prethrow_df.with_columns(pl.lit(None, dtype=dtype).alias(col))
        
        prethrow_df = prethrow_df.select(all_cols)
        postthrow_df = postthrow_df.select(all_cols)
    
    print("Adding phase markers...")
    prethrow_df = prethrow_df.with_columns(pl.lit(0).alias("_phase"))
    postthrow_df = postthrow_df.with_columns(pl.lit(1).alias("_phase"))
    
    print("Concatenating prethrow and postthrow frames...")
    joined_df = pl.concat([prethrow_df, postthrow_df])
    
    print(f"Sorting by game_id, play_id, _phase, frame_id...")
    joined_df = joined_df.sort(["game_id", "play_id", "_phase", "frame_id"])
    
    print("Creating sequential frame_id across pre and post throw...")
    joined_df = joined_df.with_columns(
        (pl.struct(["_phase", "frame_id"])
         .rank(method="dense")
         .over(["game_id", "play_id"]) - 1)
        .alias("frame_id")
    )
    
    print("Removing phase marker...")
    joined_df = joined_df.drop("_phase")
    
    print(f"Concatenated data: {len(joined_df)} rows (prethrow: {prethrow_count}, postthrow: {postthrow_count})")
    
    output_path = output_dir / "tracking_data.parquet"
    print(f"Saving to {output_path}...")
    joined_df.write_parquet(output_path, compression="zstd")
    
    print(f"Done! Output file: {output_path}")
    print(f"File size: {output_path.stat().st_size / (1024**2):.2f} MB")


if __name__ == "__main__":
    main()
