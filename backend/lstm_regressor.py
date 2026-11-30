"""Scikit-learn compatible Keras estimator for flattened LSTM windows."""

from __future__ import annotations

from typing import Any, Dict

import numpy as np
from sklearn.base import BaseEstimator, RegressorMixin
from sklearn.preprocessing import MinMaxScaler
from sklearn.utils.validation import check_is_fitted


class LSTMRegressor(RegressorMixin, BaseEstimator):
    """Train a univariate regressor over flattened, fixed-length sequences."""

    def __init__(
        self,
        sequence_length: int = 12,
        architecture: str = "single",
        units: int = 32,
        dropout: float = 0.0,
        learning_rate: float = 0.001,
        epochs: int = 200,
        batch_size: int = 32,
        random_state: int = 42,
    ):
        self.sequence_length = sequence_length
        self.architecture = architecture
        self.units = units
        self.dropout = dropout
        self.learning_rate = learning_rate
        self.epochs = epochs
        self.batch_size = batch_size
        self.random_state = random_state

    def fit(self, X, y):
        import tensorflow as tf

        X_values = np.asarray(X, dtype=np.float32)
        y_values = np.asarray(y, dtype=np.float32).reshape(-1, 1)
        if X_values.ndim != 2 or X_values.shape[1] % self.sequence_length:
            raise ValueError(
                "Input LSTM harus berupa matriks dengan kolom kelipatan "
                "sequence_length."
            )
        if self.architecture not in {"single", "stacked"}:
            raise ValueError("Arsitektur LSTM harus 'single' atau 'stacked'.")

        self.n_features_per_step_ = X_values.shape[1] // self.sequence_length
        self.n_features_in_ = X_values.shape[1]
        if hasattr(X, "columns"):
            self.feature_names_in_ = np.asarray(X.columns, dtype=object)
        self.x_scaler_ = MinMaxScaler()
        self.y_scaler_ = MinMaxScaler()
        X_scaled = self.x_scaler_.fit_transform(X_values)
        y_scaled = self.y_scaler_.fit_transform(y_values)
        X_sequence = X_scaled.reshape(
            -1, self.sequence_length, self.n_features_per_step_
        )

        tf.keras.backend.clear_session()
        tf.keras.utils.set_random_seed(self.random_state)
        inputs = tf.keras.Input(
            shape=(self.sequence_length, self.n_features_per_step_)
        )
        if self.architecture == "stacked":
            x = tf.keras.layers.LSTM(64, return_sequences=True)(inputs)
            if self.dropout:
                x = tf.keras.layers.Dropout(self.dropout)(x)
            x = tf.keras.layers.LSTM(32, return_sequences=False)(x)
        else:
            x = tf.keras.layers.LSTM(self.units, return_sequences=False)(inputs)
        if self.dropout:
            x = tf.keras.layers.Dropout(self.dropout)(x)
        outputs = tf.keras.layers.Dense(1)(x)
        self.model_ = tf.keras.Model(inputs=inputs, outputs=outputs)
        self.model_.compile(
            optimizer=tf.keras.optimizers.Adam(
                learning_rate=self.learning_rate
            ),
            loss="mse",
            metrics=["mae"],
        )
        self.model_.fit(
            X_sequence,
            y_scaled,
            epochs=self.epochs,
            batch_size=self.batch_size,
            shuffle=False,
            verbose=0,
        )
        return self

    def predict(self, X):
        check_is_fitted(self, ["model_", "x_scaler_", "y_scaler_"])
        X_values = np.asarray(X, dtype=np.float32)
        if X_values.ndim != 2 or X_values.shape[1] != self.n_features_in_:
            raise ValueError(
                f"Input LSTM harus memiliki {self.n_features_in_} kolom."
            )
        X_scaled = self.x_scaler_.transform(X_values)
        X_sequence = X_scaled.reshape(
            -1, self.sequence_length, self.n_features_per_step_
        )
        predictions = self.model_.predict(X_sequence, verbose=0)
        return self.y_scaler_.inverse_transform(predictions).ravel()

    def __getstate__(self) -> Dict[str, Any]:
        state = self.__dict__.copy()
        model = state.pop("model_", None)
        if model is not None:
            state["_model_json"] = model.to_json()
            state["_model_weights"] = model.get_weights()
        return state

    def __setstate__(self, state: Dict[str, Any]) -> None:
        model_json = state.pop("_model_json", None)
        model_weights = state.pop("_model_weights", None)
        self.__dict__.update(state)
        if model_json is not None:
            import tensorflow as tf

            self.model_ = tf.keras.models.model_from_json(model_json)
            self.model_.set_weights(model_weights)
