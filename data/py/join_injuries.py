"""Join all injury CSV files and save to parquet format."""

import polars as pl
from pathlib import Path
import re


def main():
    base_dir = Path(__file__).parent.parent
    injuries_dir = base_dir / "injuries"
    output_dir = base_dir / "injuries" / "joined"
    
    output_dir.mkdir(parents=True, exist_ok=True)
    
    MAX_SEASON = 2023
    
    print(f"Reading injury CSVs up to season {MAX_SEASON}...")
    injury_files = list(injuries_dir.glob("injuries_*.csv"))
    
    if not injury_files:
        raise ValueError(f"No CSV files found in {injuries_dir}")
    
    injury_dfs = []
    pattern = re.compile(r"injuries_(\d{4})\.csv")
    
    for file in injury_files:
        match = pattern.match(file.name)
        if match:
            season = int(match.group(1))
            if season <= MAX_SEASON:
                df = pl.read_csv(file)
                injury_dfs.append(df)
                print(f"  Loaded {file.name} ({len(df)} rows)")
    
    if not injury_dfs:
        raise ValueError(f"No injury files found with season <= {MAX_SEASON}")
    
    print("Concatenating injury data...")
    injuries_df = pl.concat(injury_dfs)
    print(f"Total rows: {len(injuries_df)}")
    
    print("Sorting by season (descending) and week (descending)...")
    injuries_df = injuries_df.sort(["season", "week"], descending=[True, True])
    
    output_path = output_dir / "injuries.parquet"
    print(f"Saving to {output_path}...")
    injuries_df.write_parquet(output_path, compression="zstd")
    
    print(f"Done! Output file: {output_path}")
    print(f"File size: {output_path.stat().st_size / (1024**2):.2f} MB")


if __name__ == "__main__":
    main()
