"""Build risk score distributions by position from tracking_with_pbp parquet."""

import polars as pl
from pathlib import Path
from collections import defaultdict
from datetime import datetime
import json
from typing import Dict, List, Optional, Tuple
from tqdm import tqdm
from concurrent.futures import ThreadPoolExecutor, as_completed
import random


def calculate_mechanical_load(plays: List[Dict]) -> float:
    """Calculates Mechanical Load (ML) for a single play for a specific player."""
    return sum(play['a'] for play in plays)


def calculate_kinematic_distance(plays: List[Dict]) -> float:
    """Calculates Kinematic Distance (D) for a single play for a specific player."""
    return sum(play['s'] / 10 for play in plays)


def calculate_acceleration_decay(
    current_play: List[Dict],
    all_player_plays: List[Dict],
    current_play_id: int
) -> Optional[float]:
    """Calculates Acceleration Decay (AD) for a play for a specific player."""
    if len(current_play) == 0:
        return None

    current_avg_accel = sum(frame['a'] for frame in current_play) / len(current_play)

    play_ids = list(set(p['play_id'] for p in all_player_plays))
    current_play_index = play_ids.index(current_play_id) if current_play_id in play_ids else -1

    if current_play_index < 10:
        return None

    first_10_play_ids = play_ids[:10]
    first_10_frames = [p for p in all_player_plays if p['play_id'] in first_10_play_ids]

    if len(first_10_frames) == 0:
        return None

    first_10_avg_accel = sum(frame['a'] for frame in first_10_frames) / len(first_10_frames)

    if first_10_avg_accel == 0:
        return None

    return current_avg_accel / first_10_avg_accel


def calculate_jerk(plays: List[Dict]) -> float:
    """Calculates the 'Jerk' (Movement Smoothness) for a play for a specific player."""
    if len(plays) < 2:
        return 0

    sorted_plays = sorted(plays, key=lambda x: x['frame_id'])
    total_jerk = 0

    for i in range(1, len(sorted_plays)):
        jerk = sorted_plays[i]['a'] - sorted_plays[i - 1]['a']
        total_jerk += abs(jerk)

    return total_jerk


def calculate_acwr(
    all_player_plays: List[Dict],
    current_game_id: str,
    nfl_id: int
) -> Optional[float]:
    """Calculates Acute-to-Chronic Workload Ratio (ACWR) for a game for a specific player."""
    player_plays = [p for p in all_player_plays if p['nfl_id'] == nfl_id]
    
    plays_by_game: Dict[str, List[Dict]] = defaultdict(list)
    for play in player_plays:
        plays_by_game[play['game_id']].append(play)

    game_ids = sorted(plays_by_game.keys())
    current_game_index = game_ids.index(current_game_id) if current_game_id in game_ids else -1

    if current_game_index == -1:
        return None

    mechanical_loads_by_game: List[float] = []
    for game_id in game_ids:
        game_plays = plays_by_game[game_id]
        ml = calculate_mechanical_load(game_plays)
        mechanical_loads_by_game.append(ml)

    last_3_games = mechanical_loads_by_game[max(0, current_game_index - 2):current_game_index + 1]
    season_to_date = mechanical_loads_by_game[:current_game_index + 1]

    if len(last_3_games) == 0 or len(season_to_date) == 0:
        return None

    last_3_avg = sum(last_3_games) / len(last_3_games)
    season_avg = sum(season_to_date) / len(season_to_date)

    if season_avg == 0:
        return None

    return last_3_avg / season_avg


def calculate_hie(
    play_plays: List[Dict],
    all_player_plays: List[Dict]
) -> int:
    """Calculates High-Intensity Effort Count (HIE) for a play for a specific player."""
    if len(play_plays) == 0:
        return 0

    nfl_id = play_plays[0]['nfl_id']
    player_plays = [p for p in all_player_plays if p['nfl_id'] == nfl_id]

    if len(player_plays) == 0:
        return 0

    max_speed = max(p['s'] for p in player_plays)
    threshold = 0.75 * max_speed

    return len([p for p in play_plays if p['s'] > threshold])


def calculate_load_factor(acwr: Optional[float]) -> float:
    """Calculates Load Factor (L) based on ACWR."""
    if acwr is None:
        return 0

    if 0.8 <= acwr <= 1.3:
        return 0

    if acwr > 1.5:
        return 100

    if acwr < 0.7:
        return 100

    if acwr < 0.8:
        return ((0.8 - acwr) / 0.1) * 100

    return ((acwr - 1.3) / 0.2) * 100


def calculate_fatigue_factor(
    current_quarter_plays: List[Dict],
    q1_plays: List[Dict]
) -> float:
    """Calculates Fatigue Factor (F) by comparing current quarter max speed to Q1 max speed."""
    if len(current_quarter_plays) == 0 or len(q1_plays) == 0:
        return 0

    q1_max_speed = max(p['s'] for p in q1_plays)
    current_qtr_max_speed = max(p['s'] for p in current_quarter_plays)

    if q1_max_speed == 0:
        return 0

    ratio = current_qtr_max_speed / q1_max_speed
    return max(0, (1 - ratio) * 100)


def calculate_average_jerk(plays: List[Dict]) -> float:
    """Calculates average jerk for a set of plays."""
    if len(plays) < 2:
        return 0
    total_jerk = calculate_jerk(plays)
    return total_jerk / (len(plays) - 1)


def calculate_biomechanical_stress(
    play_plays: List[Dict],
    season_baseline_plays: List[Dict]
) -> float:
    """Calculates Biomechanical Stress (B) by comparing play jerk to season baseline."""
    if len(play_plays) == 0 or len(season_baseline_plays) == 0:
        return 0

    play_avg_jerk = calculate_average_jerk(play_plays)
    season_avg_jerk = calculate_average_jerk(season_baseline_plays)

    if season_avg_jerk == 0:
        return 0

    return min(100, (play_avg_jerk / season_avg_jerk) * 100)


def calculate_contextual_factor(
    surface: Optional[str],
    player_birth_date: Optional[str],
    injury_count: int
) -> float:
    """Calculates Contextual Factor (C) based on surface, injury history, and age."""
    score = 0

    if surface and surface.lower() != 'grass':
        score += 30

    if player_birth_date:
        try:
            date_formats = ['%Y-%m-%d', '%m/%d/%Y', '%Y-%m-%dT%H:%M:%S', '%Y-%m-%d %H:%M:%S']
            birth_date = None
            for fmt in date_formats:
                try:
                    birth_date = datetime.strptime(str(player_birth_date), fmt)
                    break
                except ValueError:
                    continue
            
            if birth_date:
                age = (datetime.now() - birth_date).days / 365.25
                if age > 30:
                    score += 30
        except (ValueError, TypeError):
            pass

    score += min(40, injury_count * 10)

    return min(100, score)


def sort_plays_chronologically(plays: List[Dict]) -> List[Dict]:
    """Sorts plays chronologically by game_id, play_id, and frame_id."""
    return sorted(plays, key=lambda x: (x['game_id'], x['play_id'], x['frame_id']))


def get_plays_by_player_with_pbp(
    plays: List[Dict],
    nfl_id: int
) -> List[Dict]:
    """Filters tracking data with pbp to get all plays for a specific player."""
    return [play for play in plays if play['nfl_id'] == nfl_id]


def group_plays_by_play_id_with_pbp(
    plays: List[Dict]
) -> Dict[int, List[Dict]]:
    """Groups plays with PBP by play_id for metric calculations."""
    grouped: Dict[int, List[Dict]] = defaultdict(list)
    for play in plays:
        grouped[play['play_id']].append(play)
    return dict(grouped)


def calculate_overall_risk_score(
    plays: List[Dict],
    all_player_plays: List[Dict],
    injuries: List[Dict],
    player_gsis_id_map: Optional[Dict[int, str]] = None
) -> Dict[int, Dict[int, float]]:
    """Calculates Overall Risk Score (IRS) for a player after a tracked play."""
    results: Dict[int, Dict[int, float]] = {}
    sorted_plays = sort_plays_chronologically(plays)
    plays_by_player: Dict[int, List[Dict]] = defaultdict(list)

    for play in sorted_plays:
        plays_by_player[play['nfl_id']].append(play)

    for nfl_id, player_plays in plays_by_player.items():
        player_results: Dict[int, float] = {}
        all_plays_for_player = get_plays_by_player_with_pbp(all_player_plays, nfl_id)
        plays_by_play_id = group_plays_by_play_id_with_pbp(player_plays)

        first_play = player_plays[0]
        player_birth_date = first_play.get('player_birth_date')
        gsis_id = player_gsis_id_map.get(nfl_id) if player_gsis_id_map is not None else None
        player_injuries = [inj for inj in injuries if inj.get('gsis_id') == gsis_id] if gsis_id else []
        injury_count = len(player_injuries)

        for play_id, play_frames in plays_by_play_id.items():
            if len(play_frames) == 0:
                continue

            first_frame = play_frames[0]
            game_id = first_frame['game_id']
            frame_qtr = first_frame.get('qtr')
            current_qtr = frame_qtr if isinstance(frame_qtr, (int, float)) else 1
            surface = first_frame.get('surface')

            acwr = calculate_acwr(all_plays_for_player, game_id, nfl_id)
            load_factor = calculate_load_factor(acwr)

            q1_plays = [
                p for p in all_plays_for_player
                if isinstance(p.get('qtr'), (int, float)) and p.get('qtr') == 1 and p['game_id'] == game_id
            ]
            current_qtr_plays = [
                p for p in all_plays_for_player
                if isinstance(p.get('qtr'), (int, float)) and p.get('qtr') == current_qtr and p['game_id'] == game_id
            ]
            fatigue_factor = calculate_fatigue_factor(current_qtr_plays, q1_plays)

            biomechanical_stress = calculate_biomechanical_stress(
                play_frames,
                all_plays_for_player
            )

            contextual_factor = calculate_contextual_factor(
                surface,
                player_birth_date,
                injury_count
            )

            risk_score = (
                load_factor * 0.3 +
                fatigue_factor * 0.25 +
                biomechanical_stress * 0.25 +
                contextual_factor * 0.2
            )

            player_results[play_id] = min(100, max(0, risk_score))

        if len(player_results) > 0:
            results[nfl_id] = player_results

    return results


def process_combination(args: Tuple[int, int, pl.DataFrame, str, List[Dict]]) -> Optional[Tuple[str, List[float]]]:
    """Process a single (nfl_id, week) combination and return position and risk scores."""
    nfl_id, week, tracking_df, week_col, injuries = args
    
    week_df = tracking_df.filter(
        (pl.col("nfl_id") == nfl_id) & (pl.col(week_col) == week)
    )
    
    if len(week_df) == 0:
        return None
    
    first_row = week_df.row(0, named=True)
    position = first_row.get('player_position')
    if not position:
        return None
    
    week_plays = week_df.to_dicts()
    all_player_plays_df = tracking_df.filter(pl.col("nfl_id") == nfl_id)
    all_player_plays = all_player_plays_df.to_dicts()
    
    player_gsis_id_map = None
    
    risk_scores = calculate_overall_risk_score(
        week_plays,
        all_player_plays,
        injuries,
        player_gsis_id_map
    )
    
    if nfl_id not in risk_scores:
        return None
    
    scores = [score for score in risk_scores[nfl_id].values()]
    return (position, scores)


def main():
    base_dir = Path(__file__).parent.parent
    tracking_path = base_dir / "tracking" / "joined" / "tracking_with_pbp.parquet"
    injuries_path = base_dir / "injuries" / "joined" / "injuries.parquet"
    output_dir = base_dir / "distributions"
    
    output_dir.mkdir(parents=True, exist_ok=True)
    
    if not tracking_path.exists():
        raise FileNotFoundError(f"Tracking file not found: {tracking_path}")
    
    print("Loading tracking_with_pbp parquet...")
    tracking_df = pl.read_parquet(tracking_path)
    print(f"Loaded {len(tracking_df)} rows")
    #print(f"Columns: {tracking_df.columns}")
    
    week_col = None
    for col in tracking_df.columns:
        if col.lower() == 'week':
            week_col = col
            break
    
    if week_col is None:
        print("Warning: 'week' column not found. Checking for similar columns...")
        week_candidates = [c for c in tracking_df.columns if 'week' in c.lower()]
        if week_candidates:
            print(f"Found potential week columns: {week_candidates}")
            week_col = week_candidates[0]
            print(f"Using '{week_col}' as week column")
        else:
            raise ValueError("No 'week' column found in tracking_with_pbp parquet")
    
    print(f"\nDebugging {week_col} column:")
    print(f"  Total rows: {len(tracking_df)}")
    print(f"  Null count: {tracking_df.select(pl.col(week_col).is_null().sum()).item()}")
    print(f"  Non-null count: {tracking_df.select(pl.col(week_col).is_not_null().sum()).item()}")
    if tracking_df.select(pl.col(week_col).is_not_null().sum()).item() > 0:
        unique_weeks = tracking_df.filter(pl.col(week_col).is_not_null()).select(pl.col(week_col).unique().sort())
        print(f"  Unique week values (first 20): {unique_weeks.head(20).to_series().to_list()}")
        print(f"  Total unique weeks: {len(unique_weeks)}")
    print()
    
    print("Loading injuries parquet...")
    injuries = []
    if injuries_path.exists():
        injuries_df = pl.read_parquet(injuries_path)
        injuries = injuries_df.to_dicts()
        print(f"Loaded {len(injuries)} injury records")
    else:
        print(f"Injuries file not found at {injuries_path}, continuing without injury data")
    
    print(f"Filtering rows with valid {week_col}...")
    tracking_df = tracking_df.filter(pl.col(week_col).is_not_null())
    print(f"Rows after filtering: {len(tracking_df)}")
    
    print(f"Grouping by (nfl_id, {week_col})...")
    unique_combinations = tracking_df.select(["nfl_id", week_col, "player_position"]).unique()
    
    print(f"Found {len(unique_combinations)} unique (nfl_id, {week_col}) combinations")
    
    print("Sampling representative combinations by position...")
    combinations_by_position: Dict[str, List[Tuple[int, int]]] = defaultdict(list)
    for row in unique_combinations.iter_rows(named=True):
        position = row.get("player_position")
        if position:
            combinations_by_position[position].append((row["nfl_id"], row[week_col]))
    
    sampled_combinations = []
    max_per_position = 200
    for position, combos in combinations_by_position.items():
        if len(combos) > max_per_position:
            sampled = random.sample(combos, max_per_position)
            print(f"  {position}: sampled {max_per_position} from {len(combos)} combinations")
        else:
            sampled = combos
            print(f"  {position}: using all {len(combos)} combinations")
        sampled_combinations.extend(sampled)
    
    print(f"Processing {len(sampled_combinations)} sampled combinations (from {len(unique_combinations)} total)")
    
    print("Calculating risk scores...")
    risk_scores_by_position: Dict[str, List[float]] = defaultdict(list)
    
    num_workers = 10
    print(f"Using {num_workers} parallel workers")
    
    combinations_list = [
        (nfl_id, week, tracking_df, week_col, injuries)
        for nfl_id, week in sampled_combinations
    ]
    
    with ThreadPoolExecutor(max_workers=num_workers) as executor:
        futures = [executor.submit(process_combination, combo) for combo in combinations_list]
        
        for future in tqdm(as_completed(futures), total=len(futures), desc="Calculating risk scores"):
            result = future.result()
            if result is not None:
                position, scores = result
                risk_scores_by_position[position].extend(scores)
    
    print(f"Calculated risk scores for {sum(len(scores) for scores in risk_scores_by_position.values())} plays")
    print(f"Positions found: {sorted(risk_scores_by_position.keys())}")
    
    output_data = {
        position: scores
        for position, scores in risk_scores_by_position.items()
    }
    
    output_path = output_dir / "risk_scores_by_position.json"
    print(f"Saving to {output_path}...")
    with open(output_path, 'w') as f:
        json.dump(output_data, f, indent=2)
    
    print(f"Done! Output file: {output_path}")
    print(f"File size: {output_path.stat().st_size / (1024**2):.2f} MB")
    
    for position, scores in sorted(output_data.items()):
        print(f"  {position}: {len(scores)} risk scores")


if __name__ == "__main__":
    main()
