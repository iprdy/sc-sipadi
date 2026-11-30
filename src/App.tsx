import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { FilterProvider } from './context/FilterContext';
import { ModelRunProvider } from './context/ModelRunContext';
import { DashboardLayout } from './components/layout/DashboardLayout';

// Pages
import { Homepage } from './pages/Homepage';
import { LoginPage } from './pages/LoginPage';
import { RegisterPage } from './pages/RegisterPage';
import { UnifiedMonitoringPage } from './pages/UnifiedMonitoringPage';
import { PredictionModelPage } from './pages/PredictionModelPage';
import { AboutPage } from './pages/AboutPage';
import { AdminPage } from './pages/AdminPage';
import { ModelComparisonPage } from './pages/ModelComparisonPage';

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <FilterProvider>
          <ModelRunProvider>
            <Routes>
              {/* Public Routes */}
              <Route path="/" element={<Homepage />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/register" element={<RegisterPage />} />
              <Route path="/about" element={<Navigate to="/dashboard/about" replace />} />

              {/* Dashboard Protected/Simulated Routes */}
              <Route path="/dashboard" element={<DashboardLayout />}>
                <Route index element={<Navigate to="/dashboard/monitoring" replace />} />
                <Route path="monitoring" element={<UnifiedMonitoringPage />} />
                <Route path="monitoring-terpadu" element={<Navigate to="/dashboard/monitoring" replace />} />
                <Route path="analysis" element={<Navigate to="/dashboard/monitoring?tab=xai" replace />} />
                <Route path="insight" element={<Navigate to="/dashboard/monitoring?tab=overview" replace />} />
                <Route path="prediction-model" element={<PredictionModelPage />} />
                <Route path="model-comparison" element={<ModelComparisonPage />} />
                <Route path="admin" element={<AdminPage />} />
                <Route path="about" element={<AboutPage />} />
              </Route>

              {/* Fallback */}
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </ModelRunProvider>
        </FilterProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
