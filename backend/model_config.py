"""
Model registry for SI-PADI.

Each experiment has an independent configuration. Feature engineering,
preprocessing, temporal evaluation, SHAP/ALE and artifact handling remain
in ml_engine.py.
"""

from copy import deepcopy
from typing import Any, Dict

from sklearn.ensemble import RandomForestRegressor
from sklearn.svm import SVR
from xgboost import XGBRegressor

try:
    from catboost import CatBoostRegressor
except ImportError:
    CatBoostRegressor = None  # type: ignore[assignment,misc]

try:
    from lightgbm import LGBMRegressor
except ImportError:
    LGBMRegressor = None  # type: ignore[assignment,misc]

try:
    from .lstm_regressor import LSTMRegressor
except ImportError:
    from lstm_regressor import LSTMRegressor


MODEL_REGISTRY = {
    "xgboost": XGBRegressor,
    "random_forest": RandomForestRegressor,
    "svr": SVR,
    "lstm": LSTMRegressor,
}
if CatBoostRegressor is not None:
    MODEL_REGISTRY["catboost"] = CatBoostRegressor
if LGBMRegressor is not None:
    MODEL_REGISTRY["lightgbm"] = LGBMRegressor

BASELINE_MODEL_KEY = "xgboost_baseline"
TUNED_MODEL_KEY = "xgboost_tuned"
RANDOM_FOREST_MODEL_KEY = "random_forest"

MODEL_CONFIGS: Dict[str, Dict[str, Any]] = {
    BASELINE_MODEL_KEY: {
        "model_key": BASELINE_MODEL_KEY,
        "name": "XGBoost Baseline - Model B",
        "algorithm": "xgboost",
        "params": {
            "n_estimators": 100,
            "learning_rate": 0.1,
            "max_depth": 3,
            "objective": "reg:squarederror",
            "random_state": 42,
            "n_jobs": 1,
        },
    },
    TUNED_MODEL_KEY: {
        "model_key": TUNED_MODEL_KEY,
        "name": "XGBoost Tuned - Model B",
        "algorithm": "xgboost",
        "params": {
            "n_estimators": 500,
            "learning_rate": 0.01,
            "max_depth": 7,
            "subsample": 0.9,
            "colsample_bytree": 0.9,
            "min_child_weight": 3,
            "reg_alpha": 1,
            "reg_lambda": 3,
            "objective": "reg:squarederror",
            "random_state": 42,
            "n_jobs": 1,
        },
    },
    RANDOM_FOREST_MODEL_KEY: {
        "model_key": RANDOM_FOREST_MODEL_KEY,
        "name": "Random Forest - Model B",
        "algorithm": "random_forest",
        "params": {
            "n_estimators": 300,
            "max_depth": None,
            "min_samples_split": 2,
            "min_samples_leaf": 1,
            "max_features": 1.0,
            "random_state": 42,
            "n_jobs": 1,
        },
        "tuning": {
            "n_iter": 40,
            "cv_splits": 5,
            "scoring": "neg_mean_absolute_error",
            "param_distributions": {
                "model__n_estimators": [300, 500, 700],
                "model__max_depth": [None, 5, 8, 10, 15, 20],
                "model__min_samples_split": [2, 5, 10],
                "model__min_samples_leaf": [1, 2, 4],
            },
        },
    },
    "catboost": {
        "model_key": "catboost",
        "name": "CatBoost",
        "algorithm": "catboost",
        "params": {
            "loss_function": "RMSE",
            "bootstrap_type": "Bernoulli",
            "iterations": 300,
            "depth": 6,
            "learning_rate": 0.05,
            "l2_leaf_reg": 3,
            "subsample": 0.8,
            "rsm": 0.8,
            "random_strength": 1,
            "random_seed": 42,
            "thread_count": 1,
            "verbose": 0,
            "allow_writing_files": False,
        },
        "tuning": {
            "n_iter": 30,
            "cv_splits": 5,
            "scoring": "neg_mean_absolute_error",
            "param_distributions": {
                "model__iterations": [100, 200, 300, 500, 700],
                "model__depth": [2, 3, 4, 5, 6, 8],
                "model__learning_rate": [0.01, 0.03, 0.05, 0.1],
                "model__l2_leaf_reg": [1, 3, 5, 7, 10],
                "model__subsample": [0.7, 0.8, 0.9, 1.0],
                "model__rsm": [0.7, 0.8, 0.9, 1.0],
                "model__random_strength": [0.5, 1, 2],
            },
        },
    },
    "lightgbm": {
        "model_key": "lightgbm",
        "name": "LightGBM",
        "algorithm": "lightgbm",
        "params": {
            "objective": "regression",
            "n_estimators": 300,
            "max_depth": -1,
            "num_leaves": 31,
            "learning_rate": 0.05,
            "subsample": 0.8,
            "colsample_bytree": 0.8,
            "min_child_samples": 20,
            "reg_alpha": 0,
            "reg_lambda": 1,
            "subsample_freq": 1,
            "random_state": 42,
            "n_jobs": 1,
            "verbose": -1,
        },
        "tuning": {
            "n_iter": 40,
            "cv_splits": 5,
            "scoring": "neg_mean_absolute_error",
            "param_distributions": {
                "model__n_estimators": [100, 200, 300, 500, 700],
                "model__max_depth": [-1, 3, 4, 5, 7],
                "model__num_leaves": [4, 7, 15, 31],
                "model__learning_rate": [0.01, 0.03, 0.05, 0.1],
                "model__subsample": [0.7, 0.8, 0.9, 1.0],
                "model__colsample_bytree": [0.7, 0.8, 0.9, 1.0],
                "model__min_child_samples": [5, 10, 20, 30],
                "model__reg_alpha": [0, 0.01, 0.1, 1],
                "model__reg_lambda": [0, 1, 3, 5, 10],
            },
        },
    },
    "svr": {
        "model_key": "svr",
        "name": "SVR",
        "algorithm": "svr",
        "params": {
            "C": 3,
            "epsilon": 0.1,
            "gamma": "scale",
        },
        "tuning": {
            "n_iter": 40,
            "cv_splits": 5,
            "scoring": "neg_mean_absolute_error",
            "param_distributions": {
                "model__regressor__C": [0.1, 0.3, 1, 3, 10, 30, 100],
                "model__regressor__epsilon": [0.01, 0.05, 0.1, 0.2, 0.3],
                "model__regressor__gamma": [
                    "scale", 0.003, 0.01, 0.03, 0.1, 0.3
                ],
            },
        },
    },
    "lstm": {
        "model_key": "lstm",
        "name": "LSTM (12 Bulan)",
        "algorithm": "lstm",
        "params": {
            "sequence_length": 12,
            "architecture": "single",
            "units": 32,
            "dropout": 0.0,
            "learning_rate": 0.001,
            "epochs": 200,
            "batch_size": 32,
            "random_state": 42,
        },
        "sequence": {
            "sequence_length": 12,
            "features": [
                "Produktivitas_lag1",
                "Produktivitas_roll3_lag1",
                "NDVI",
                "LST",
                "Rainfall",
                "sin_month",
                "cos_month",
                "one_hot_Kabupaten",
            ],
            "rolling_window": 3,
            "lag": 1,
            "scaler_x": "MinMaxScaler",
            "scaler_y": "MinMaxScaler",
            "epochs": 200,
            "batch_size": 32,
            "shuffle": False,
            "early_stopping": None,
        },
        "interpretation": {
            "shap_n_background": 40,
            "ale_n_bins": 6,
            "ale_max_pairs_per_bin": 250,
        },
        "tuning": {
            "n_iter": 20,
            "cv_splits": 5,
            "scoring": "neg_mean_absolute_error",
            "param_distributions": [
                {
                    "model__architecture": ["single"],
                    "model__units": [16, 32, 64],
                    "model__dropout": [0.0, 0.2, 0.4],
                    "model__learning_rate": [0.001, 0.01],
                    "model__batch_size": [16, 32, 64],
                },
                {
                    "model__architecture": ["stacked"],
                    "model__dropout": [0.0, 0.2, 0.4],
                    "model__learning_rate": [0.001, 0.01],
                    "model__batch_size": [16, 32, 64],
                },
            ],
        },
    },
}


def get_model_config(model_key: str) -> Dict[str, Any]:
    """Return a defensive copy of one registered experiment configuration."""
    try:
        return deepcopy(MODEL_CONFIGS[model_key])
    except KeyError:
        raise ValueError(
            f"Model key '{model_key}' tidak terdaftar. "
            f"Pilihan: {sorted(MODEL_CONFIGS)}"
        ) from None


def get_all_model_configs() -> Dict[str, Dict[str, Any]]:
    """Return defensive copies of all registered experiment configurations."""
    return deepcopy(MODEL_CONFIGS)


def get_active_model_config() -> Dict[str, Any]:
    """Backward-compatible default configuration: XGBoost Baseline."""
    return get_model_config(BASELINE_MODEL_KEY)
