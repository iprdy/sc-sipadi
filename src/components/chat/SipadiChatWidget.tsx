import React, { useEffect, useRef, useState } from 'react';
import { HelpCircle, MessageCircle, RotateCcw, X } from 'lucide-react';
import { useSipadiChat } from '../../hooks/useSipadiChat';
import { ChatMessageBubble } from './ChatMessageBubble';

const TAB_TITLES: Record<string, string> = {
  overview: 'Ringkasan & Peta',
  trends: 'Tren & Evaluasi Model',
  xai: 'Analisis Faktor AI',
  prediction: 'Simulasi Prediksi',
  comparison: 'Perbandingan Model',
};

export const SipadiChatWidget: React.FC = () => {
  const {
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
    modelName,
    activeTab,
  } = useSipadiChat();

  const [draft, setDraft] = useState('');
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [entries, isSending, isOpen]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || isSending) return;
    setDraft('');
    await askQuestion(text);
  };

  return (
    <div className="fixed bottom-5 right-5 z-50 flex flex-col items-end gap-3">
      {isOpen && (
        <section
          aria-label="Asisten Penjelas Data SIPADI"
          className="w-[92vw] sm:w-[420px] max-h-[82vh] flex flex-col overflow-hidden rounded-2xl border border-[#C6D5C4] bg-[#FAF8F2] shadow-2xl"
        >
          {/* Header solid hijau hutan */}
          <div className="bg-[#164A32] px-4 py-3.5 text-white flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <div className="mt-0.5 rounded-xl bg-white/15 p-2">
                <MessageCircle className="w-5 h-5 text-white" />
              </div>
              <div>
                <h2 className="text-[16px] font-semibold leading-tight">
                  Asisten Penjelas Data SIPADI
                </h2>
                <p className="mt-0.5 text-[13px] text-[#D7E9DC]">
                  Gunakan jika masih bingung dengan angka atau grafik di layar.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {entries.length > 0 && (
                <button
                  type="button"
                  onClick={clearEntries}
                  title="Bersihkan tampilan"
                  className="inline-flex items-center gap-1 rounded-lg bg-white/15 px-2.5 py-1.5 text-[12px] font-medium text-white hover:bg-white/25 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Bersihkan</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Tutup asisten"
                className="rounded-lg bg-white/15 p-1.5 text-white hover:bg-white/25 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Bar konteks aktif (menggantikan session/history) */}
          <div className="border-b border-[#DCE5DA] bg-[#E9F0E7] px-4 py-2 text-[13px] text-[#244632] flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium">
              Layar aktif: {currentRegionName} • {selectedYear}
            </span>
            <span className="rounded-md border border-[#C7D8C5] bg-white px-2 py-0.5 text-[12px] text-[#355A43]">
              {TAB_TITLES[activeTab] || modelName}
            </span>
          </div>

          {/* Area tanya-jawab */}
          <div className="flex-1 overflow-y-auto px-4 py-4 flex flex-col gap-4">
            {entries.length === 0 ? (
              <div className="flex flex-col gap-3">
                <div className="rounded-2xl border border-[#CAD8C9] bg-[#ECF3EC] p-4 text-[14px] sm:text-[15px] leading-relaxed text-[#1E2E23]">
                  Halo, saya siap membantu menjelaskan arti angka, grafik, maupun saran sawah di layar{' '}
                  <span className="font-semibold">{currentRegionName} ({selectedYear})</span> dengan bahasa yang sederhana.
                </div>

                {suggestions.length > 0 && (
                  <div className="flex flex-col gap-2">
                    <p className="text-[13px] font-semibold text-[#3C5644]">
                      Contoh pertanyaan cepat:
                    </p>
                    <div className="flex flex-col gap-2">
                      {suggestions.map((question) => (
                        <button
                          key={question}
                          type="button"
                          disabled={isSending}
                          onClick={() => askQuestion(question)}
                          className="w-full rounded-xl border border-[#D4DFD2] bg-white px-3.5 py-2.5 text-left text-[14px] font-medium text-[#1F402D] transition-colors hover:bg-[#E1EFE2] disabled:opacity-50"
                        >
                          {question}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              entries.map((item) => (
                <ChatMessageBubble
                  key={item.id}
                  item={item}
                  onSelectFollowup={askQuestion}
                  disabled={isSending}
                />
              ))
            )}

            {isSending && (
              <div className="rounded-2xl border border-[#CAD8C9] bg-[#ECF3EC] px-4 py-3 text-[14px] text-[#284B36]">
                Sedang memeriksa data resmi SIPADI untuk menyusun penjelasan singkat...
              </div>
            )}

            {error && (
              <div className="rounded-xl border border-[#E5B8B8] bg-[#FDF1F1] px-3.5 py-2.5 text-[14px] text-[#7D2424]">
                {error}
              </div>
            )}

            <div ref={scrollEndRef} />
          </div>

          {/* Input pertanyaan */}
          <form
            onSubmit={handleSubmit}
            className="border-t border-[#DCE5DA] bg-white p-3 flex items-center gap-2"
          >
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              maxLength={400}
              placeholder={`Tanya seputar data ${currentRegionName} ${selectedYear}...`}
              className="flex-1 rounded-xl border border-[#C6D5C4] bg-[#FAF8F2] px-3.5 py-2.5 text-[14px] sm:text-[15px] text-[#1E2E23] placeholder:text-[#6B7E70] focus:border-[#164A32] focus:outline-none"
            />
            <button
              type="submit"
              disabled={!draft.trim() || isSending}
              className="rounded-xl bg-[#164A32] px-4 py-2.5 text-[14px] sm:text-[15px] font-semibold text-white transition-colors hover:bg-[#1E5E40] disabled:opacity-50 shrink-0"
            >
              Kirim
            </button>
          </form>
        </section>
      )}

      {/* Tombol pemicu mengambang tanpa ikon panah */}
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className="inline-flex items-center gap-2.5 rounded-full border border-[#0F3825] bg-[#164A32] px-5 py-3 text-[14px] sm:text-[15px] font-semibold text-white shadow-lg transition-transform hover:scale-[1.02] hover:bg-[#1D5C3F]"
      >
        <HelpCircle className="w-5 h-5 text-[#D8EEB8]" />
        <span>{isOpen ? 'Tutup Penjelas Data' : 'Masih Bingung? Tanya Data'}</span>
      </button>
    </div>
  );
};
