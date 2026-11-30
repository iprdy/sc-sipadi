import json
import math
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

import numpy as np
import pandas as pd
from sklearn.base import clone
from sklearn.compose import ColumnTransformer
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.model_selection import RandomizedSearchCV
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder
from xgboost import XGBRegressor

BASE_DIR = Path(__file__).resolve().parent
ARTIFACT_DIR = BASE_DIR / "artifacts"
ARTIFACT_DIR.mkdir(parents=True, exist_ok=True)

HORIZONS = list(range(1, 13))
RANDOM_STATE = 42
USE_SEASONAL_LAG = True
N_ITER = 30
TARGET = "Produktivitas"
KEYS = ["Kabupaten", "Tahun", "Bulan"]

BASE_FEATURES = [
    "Kabupaten",
    "Tahun",
    "Bulan",
    "sin_month",
    "cos_month",
    "NDVI_o",
    "LST_o",
    "Rainfall_o",
    "NDVI_roll3_o",
    "LST_roll3_o",
    "Rainfall_roll3_o",
    "Prod_o",
    "Prod_roll3_o",
]
FORECAST_FEATURES = BASE_FEATURES + (["Prod_lag12_target"] if USE_SEASONAL_LAG else [])

PARAM_DISTRIBUTIONS = {
    "model__n_estimators": [100, 200, 300, 500, 700],
    "model__max_depth": [2, 3, 4, 5, 7],
    "model__learning_rate": [0.01, 0.03, 0.05, 0.1],
    "model__subsample": [0.7, 0.8, 0.9, 1.0],
    "model__colsample_bytree": [0.7, 0.8, 0.9, 1.0],
    "model__min_child_weight": [1, 3, 5, 7],
    "model__reg_alpha": [0, 0.01, 0.1, 1],
    "model__reg_lambda": [1, 3, 5, 10],
}


def _normalize_region_id(name: str) -> str:
    parts = name.casefold().replace("_", " ").replace("-", " ").split()
    if parts and parts[0] in {"kabupaten", "kota"}:
        parts = parts[1:]
    return "_".join(parts)


def _round_or_none(value: Any, digits: int = 3) -> Optional[float]:
    if value is None:
        return None
    fval = float(value)
    if not math.isfinite(fval):
        return None
    return round(fval, digits)


def _compute_metrics(y_true: np.ndarray, y_pred: np.ndarray) -> Dict[str, Optional[float]]:
    yt = np.asarray(y_true, dtype=float)
    yp = np.asarray(y_pred, dtype=float)
    err = yp - yt
    denom_wape = float(np.sum(np.abs(yt)))
    return {
        "mae": _round_or_none(mean_absolute_error(yt, yp), 4),
        "rmse": _round_or_none(np.sqrt(mean_squared_error(yt, yp)), 4),
        "r2": _round_or_none(r2_score(yt, yp) if len(yt) > 1 else np.nan, 4),
        "wapePct": _round_or_none(
            (np.sum(np.abs(err)) / denom_wape * 100.0) if denom_wape else np.nan, 4
        ),
    }


def _build_forecast_frame(df: pd.DataFrame, h: int) -> pd.DataFrame:
    d = df.sort_values(["Kabupaten", "Date"]).reset_index(drop=True)
    g = d.groupby("Kabupaten")
    tgt_date = (d["Date"].dt.to_period("M") + h).dt.to_timestamp()

    out = pd.DataFrame(
        {
            "Kabupaten": d["Kabupaten"],
            "Date_Origin": d["Date"],
            "Date_Target": tgt_date,
            "Tahun": tgt_date.dt.year,
            "Bulan": tgt_date.dt.month,
        }
    )
    out["sin_month"] = np.sin(2 * np.pi * (out["Bulan"] - 1) / 12.0)
    out["cos_month"] = np.cos(2 * np.pi * (out["Bulan"] - 1) / 12.0)

    for col in ("NDVI", "LST", "Rainfall"):
        out[f"{col}_o"] = d[col]
        out[f"{col}_roll3_o"] = g[col].transform(
            lambda s: s.rolling(3, min_periods=3).mean()
        )

    out["Prod_o"] = d[TARGET]
    out["Prod_roll3_o"] = g[TARGET].transform(
        lambda s: s.rolling(3, min_periods=3).mean()
    )
    out["Prod_lag12_target"] = g[TARGET].shift(12 - h)
    out[TARGET] = g[TARGET].shift(-h)
    return out


def _build_pipeline() -> Pipeline:
    categorical = ["Kabupaten"]
    numeric = [col for col in FORECAST_FEATURES if col != "Kabupaten"]
    preprocessor = ColumnTransformer(
        transformers=[
            (
                "kategori",
                OneHotEncoder(handle_unknown="ignore", sparse_output=False),
                categorical,
            ),
            ("numerik", "passthrough", numeric),
        ],
        sparse_threshold=0,
    )
    return Pipeline(
        [
            ("preprocessing", preprocessor),
            (
                "model",
                XGBRegressor(
                    objective="reg:squarederror",
                    random_state=RANDOM_STATE,
                    n_jobs=1,
                ),
            ),
        ]
    )


def compute_direct_multi_horizon_forecast(
    run_id: str,
    df_master: pd.DataFrame,
) -> Dict[str, Any]:
    if df_master.empty:
        raise ValueError("Dataset master kosong; tidak dapat menjalankan forecasting.")

    df_feat = df_master.copy()
    df_feat["Tahun"] = df_feat["Tahun"].astype(int)
    df_feat["Bulan"] = df_feat["Bulan"].astype(int)
    df_feat["Date"] = pd.to_datetime(
        {"year": df_feat["Tahun"], "month": df_feat["Bulan"], "day": 1}
    )
    df_feat = df_feat.sort_values(["Kabupaten", "Date"]).reset_index(drop=True)

    for kab, gk in df_feat.groupby("Kabupaten"):
        diff_m = gk["Date"].dt.to_period("M").astype(int).diff().dropna()
        if not (diff_m == 1).all():
            raise ValueError(f"Grid bulanan untuk {kab} tidak berurutan / ada celah.")

    origin_date = df_feat["Date"].max()
    forecast_year = int(origin_date.year) + 1
    prev_year = forecast_year - 1
    train_max_year = forecast_year - 2
    val_years = [forecast_year - 4, forecast_year - 3, forecast_year - 2]

    frames_all: Dict[int, pd.DataFrame] = {}
    data_h: Dict[int, pd.DataFrame] = {}
    for h in HORIZONS:
        fr = _build_forecast_frame(df_feat, h)
        frames_all[h] = fr
        data_h[h] = (
            fr.dropna(subset=FORECAST_FEATURES + [TARGET])
            .sort_values(["Tahun", "Bulan", "Kabupaten"])
            .reset_index(drop=True)
        )

    folds = [
        {"train_years": list(range(int(df_feat["Tahun"].min()), vy)), "val_year": vy}
        for vy in val_years
    ]

    train_h: Dict[int, pd.DataFrame] = {}
    test_h: Dict[int, pd.DataFrame] = {}
    cv_h: Dict[int, List[Any]] = {}
    searches: Dict[int, RandomizedSearchCV] = {}
    base_pipe = _build_pipeline()

    horizon_metrics: List[Dict[str, Any]] = []
    val_error_frames: List[pd.DataFrame] = []

    for h in HORIZONS:
        d = data_h[h]
        tr_all = d[d["Tahun"] <= train_max_year].reset_index(drop=True)
        te_all = d[d["Tahun"] == prev_year].reset_index(drop=True)
        if tr_all.empty or te_all.empty:
            raise ValueError(
                f"Data training/test tidak cukup untuk horizon h={h}."
            )
        train_h[h] = tr_all
        test_h[h] = te_all

        yrs = tr_all["Tahun"].to_numpy()
        folds_idx = []
        for f in folds:
            tr_idx = np.where(np.isin(yrs, f["train_years"]))[0]
            va_idx = np.where(yrs == f["val_year"])[0]
            if len(tr_idx) > 0 and len(va_idx) > 0:
                folds_idx.append((tr_idx, va_idx))
        if not folds_idx:
            raise ValueError(f"Fold validasi temporal kosong pada horizon h={h}.")
        cv_h[h] = folds_idx

        search = RandomizedSearchCV(
            estimator=clone(base_pipe),
            param_distributions=PARAM_DISTRIBUTIONS,
            n_iter=N_ITER,
            scoring="neg_mean_absolute_error",
            cv=folds_idx,
            random_state=RANDOM_STATE,
            n_jobs=1,
            verbose=0,
            refit=True,
        )
        search.fit(tr_all[FORECAST_FEATURES], tr_all[TARGET])
        searches[h] = search

        # Collect expanding-window validation errors for empirical 80% intervals
        for tr_idx, va_idx in folds_idx:
            fold_model = clone(search.best_estimator_).fit(
                tr_all.iloc[tr_idx][FORECAST_FEATURES],
                tr_all.iloc[tr_idx][TARGET],
            )
            preds_va = fold_model.predict(tr_all.iloc[va_idx][FORECAST_FEATURES])
            errs_va = preds_va - tr_all.iloc[va_idx][TARGET].to_numpy(dtype=float)
            val_error_frames.append(pd.DataFrame({"Horizon": h, "Error": errs_va}))

        # Evaluate on hold-out test year (prev_year, e.g., 2025)
        test_model = clone(search.best_estimator_).fit(
            tr_all[FORECAST_FEATURES], tr_all[TARGET]
        )
        test_preds = test_model.predict(te_all[FORECAST_FEATURES])
        test_m = _compute_metrics(te_all[TARGET].to_numpy(dtype=float), test_preds)
        horizon_metrics.append(
            {
                "horizon": h,
                "bestCvMae": _round_or_none(-search.best_score_, 4),
                **test_m,
            }
        )

    df_galat_val = pd.concat(val_error_frames, ignore_index=True)

    # Refit on all supervised rows up to origin_date and generate next-year forecasts
    kandidat: List[pd.DataFrame] = []
    for h in HORIZONS:
        full_h = data_h[h]
        final_model_h = clone(searches[h].best_estimator_).fit(
            full_h[FORECAST_FEATURES], full_h[TARGET]
        )
        fr = frames_all[h]
        cand = fr[
            (fr["Tahun"] == forecast_year) & (fr["Date_Origin"] <= origin_date)
        ].copy()
        cand = cand[cand[FORECAST_FEATURES].notna().all(axis=1)].copy()
        if cand.empty:
            continue
        cand["Prediksi"] = final_model_h.predict(cand[FORECAST_FEATURES])
        cand["Horizon_Used"] = h
        kandidat.append(
            cand[
                [
                    "Kabupaten",
                    "Date_Origin",
                    "Date_Target",
                    "Bulan",
                    "Horizon_Used",
                    "Prediksi",
                ]
            ]
        )

    if not kandidat:
        raise ValueError(f"Tidak ada baris kandidat forecast untuk tahun {forecast_year}.")

    df_kand = pd.concat(kandidat, ignore_index=True)
    df_forecast = (
        df_kand.sort_values(["Kabupaten", "Date_Target", "Horizon_Used"])
        .drop_duplicates(["Kabupaten", "Date_Target"], keep="first")
        .reset_index(drop=True)
    )

    quantiles = (
        df_galat_val.groupby("Horizon")["Error"]
        .quantile([0.10, 0.90])
        .unstack()
        .rename(columns={0.10: "q10", 0.90: "q90"})
    )
    df_forecast = df_forecast.merge(
        quantiles, left_on="Horizon_Used", right_index=True, how="left"
    )
    df_forecast["Lower_80"] = df_forecast["Prediksi"] - df_forecast["q90"]
    df_forecast["Upper_80"] = df_forecast["Prediksi"] - df_forecast["q10"]
    df_forecast["Origin_Used"] = df_forecast["Date_Origin"].dt.strftime("%Y-%m")
    df_forecast["Bulan_Target"] = df_forecast["Date_Target"].dt.strftime("%Y-%m")

    # Actuals from previous year (e.g. 2025) matched by Kabupaten + Bulan
    prev_actuals_df = df_feat.loc[
        df_feat["Tahun"] == prev_year, ["Kabupaten", "Bulan", TARGET]
    ].copy()
    prev_actuals_map: Dict[str, Dict[int, Optional[float]]] = {}
    for row in prev_actuals_df.to_dict(orient="records"):
        rid = _normalize_region_id(str(row["Kabupaten"]))
        val = None if pd.isna(row[TARGET]) else float(row[TARGET])
        prev_actuals_map.setdefault(rid, {})[int(row["Bulan"])] = val

    # Regional summary matching notebook cell 30
    akt_valid = prev_actuals_df.dropna().merge(
        df_forecast[["Kabupaten", "Bulan"]], on=["Kabupaten", "Bulan"]
    )
    aktual_prev = akt_valid.groupby("Kabupaten")[TARGET].agg(
        Rata2_Aktual_Prev="mean", N_Bulan_Aktual_Prev="count"
    )
    fc_cmp = (
        df_forecast.merge(akt_valid[["Kabupaten", "Bulan"]], on=["Kabupaten", "Bulan"])
        .groupby("Kabupaten")["Prediksi"]
        .mean()
        .rename("Rata2_Forecast_bulan_sama")
    )
    ringkas = (
        df_forecast.groupby("Kabupaten")
        .agg(
            Rata2_Forecast=("Prediksi", "mean"),
            Min_Forecast=("Prediksi", "min"),
            Max_Forecast=("Prediksi", "max"),
            N_Bulan_Forecast=("Prediksi", "count"),
        )
        .join(aktual_prev)
        .join(fc_cmp)
    )
    ringkas["Selisih_pct_vs_prev"] = (
        ringkas["Rata2_Forecast_bulan_sama"] / ringkas["Rata2_Aktual_Prev"] - 1.0
    ) * 100.0
    ringkas = ringkas.reset_index().sort_values("Rata2_Forecast", ascending=False)

    regional_summary = []
    for row in ringkas.to_dict(orient="records"):
        kab = str(row["Kabupaten"])
        avg_fc = float(row["Rata2_Forecast"])
        avg_prev = (
            None
            if pd.isna(row.get("Rata2_Aktual_Prev"))
            else float(row["Rata2_Aktual_Prev"])
        )
        regional_summary.append(
            {
                "regionId": _normalize_region_id(kab),
                "kabupaten": kab,
                "avgForecastKuHa": round(avg_fc, 3),
                "avgForecastTonHa": round(avg_fc / 10.0, 3),
                "minForecastKuHa": round(float(row["Min_Forecast"]), 3),
                "maxForecastKuHa": round(float(row["Max_Forecast"]), 3),
                "nMonthsForecast": int(row["N_Bulan_Forecast"]),
                "avgActualPrevYearKuHa": _round_or_none(avg_prev, 3),
                "avgActualPrevYearTonHa": _round_or_none(
                    avg_prev / 10.0 if avg_prev is not None else None, 3
                ),
                "diffPctVsPrevYear": _round_or_none(row.get("Selisih_pct_vs_prev"), 2),
            }
        )

    forecasts = []
    for row in df_forecast.sort_values(["Kabupaten", "Bulan"]).to_dict(
        orient="records"
    ):
        kab = str(row["Kabupaten"])
        rid = _normalize_region_id(kab)
        month = int(row["Bulan"])
        pred_ku = float(row["Prediksi"])
        low_ku = float(row["Lower_80"])
        up_ku = float(row["Upper_80"])
        prev_ku = prev_actuals_map.get(rid, {}).get(month)
        forecasts.append(
            {
                "regionId": rid,
                "kabupaten": kab,
                "year": forecast_year,
                "month": month,
                "bulanTarget": str(row["Bulan_Target"]),
                "predKuHa": round(pred_ku, 3),
                "predTonHa": round(pred_ku / 10.0, 3),
                "lower80KuHa": round(low_ku, 3),
                "upper80KuHa": round(up_ku, 3),
                "lower80TonHa": round(low_ku / 10.0, 3),
                "upper80TonHa": round(up_ku / 10.0, 3),
                "actualPrevYearKuHa": _round_or_none(prev_ku, 3),
                "actualPrevYearTonHa": _round_or_none(
                    prev_ku / 10.0 if prev_ku is not None else None, 3
                ),
                "originUsed": str(row["Origin_Used"]),
                "horizonUsed": int(row["Horizon_Used"]),
            }
        )

    return {
        "runId": run_id,
        "forecastYear": forecast_year,
        "previousYear": prev_year,
        "originPeriod": origin_date.strftime("%Y-%m"),
        "modelName": "XGBoost Direct Multi-Horizon (h=1..12)",
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "horizonMetrics": horizon_metrics,
        "regionalSummary": regional_summary,
        "forecasts": forecasts,
    }


def get_or_create_forecast(
    run_id: str,
    df_master: pd.DataFrame,
    force_refresh: bool = False,
) -> Dict[str, Any]:
    cache_path = ARTIFACT_DIR / f"forecast_{run_id}.json"
    if not force_refresh and cache_path.is_file():
        try:
            payload = json.loads(cache_path.read_text(encoding="utf-8"))
            payload["cached"] = True
            return payload
        except Exception:
            pass

    payload = compute_direct_multi_horizon_forecast(run_id=run_id, df_master=df_master)
    payload["cached"] = False
    try:
        cache_path.write_text(
            json.dumps(payload, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
    except OSError:
        pass
    return payload
