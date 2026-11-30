import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { useFilter } from '../context/FilterContext';
import { useModelRun } from '../context/ModelRunContext';
import { apiService } from '../services/apiService';
import { ChatClarificationItem } from '../types';

function resolveActiveTab(pathname: string, tabParam: string | null): string {
  if (pathname.includes('/monitoring')) {
    if (tabParam === 'trends' || tabParam === 'xai') return tabParam;
    return 'overview';
  }
  if (pathname.includes('/prediction-model')) return 'prediction';
  if (pathname.includes('/model-comparison')) return 'comparison';
  return 'overview';
}

export function useSipadiChat() {
  const { selectedRegion, selectedYear, currentRegionName } = useFilter();
  const { selectedRunId, selectedRun } = useModelRun();
  const location = useLocation();
  const [searchParams] = useSearchParams();

  const activeTab = useMemo(
    () => resolveActiveTab(location.pathname, searchParams.get('tab')),
    [location.pathname, searchParams],
  );

  // Temporary in-memory clarification entries only (no session or chat history persistence)
  const [entries, setEntries] = useState<ChatClarificationItem[]>([]);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    apiService
      .getChatSuggestions(selectedRegion, selectedYear, selectedRunId, activeTab)
      .then((res) => {
        if (active) setSuggestions(res.suggestions || []);
      })
      .catch(() => {
        if (active) {
          setSuggestions([
            `Jelaskan kondisi panen ${currentRegionName} tahun ${selectedYear} secara sederhana`,
            `Daerah mana yang paling tinggi dan terendah di Bali ${selectedYear}?`,
            'Apa bedanya satuan ku/ha dan ton/ha?',
          ]);
        }
      });
    return () => {
      active = false;
    };
  }, [isOpen, selectedRegion, selectedYear, selectedRunId, activeTab, currentRegionName]);

  const askQuestion = useCallback(
    async (rawQuestion: string) => {
      const cleaned = rawQuestion.trim();
      if (!cleaned || isSending) return;

      setIsSending(true);
      setError(null);
      try {
        const res = await apiService.askChatbot({
          message: cleaned,
          run_id: selectedRunId,
          region: selectedRegion,
          year: selectedYear,
          active_tab: activeTab,
        });

        const nextItem: ChatClarificationItem = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          question: cleaned,
          reply: res.reply,
          citations: res.citations || [],
          suggestedFollowups: res.suggestedFollowups || [],
          outOfScope: res.outOfScope,
          contextLabel: `${res.resolvedContext.regionName} • ${res.resolvedContext.year}`,
          aiMeta: res.aiMeta,
        };
        setEntries((prev) => [...prev, nextItem]);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Maaf, asisten sedang sibuk. Silakan coba lagi sebentar.',
        );
      } finally {
        setIsSending(false);
      }
    },
    [isSending, selectedRunId, selectedRegion, selectedYear, activeTab],
  );

  const clearEntries = useCallback(() => {
    setEntries([]);
    setError(null);
  }, []);

  return {
    isOpen,
    setIsOpen,
    entries,
    suggestions,
    isSending,
    error,
    askQuestion,
    clearEntries,
    currentRegionName,
    selectedYear,
    modelName: selectedRun?.modelName || 'XGBoost - Model B',
    activeTab,
  };
}
