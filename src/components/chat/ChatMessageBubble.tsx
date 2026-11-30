import React from 'react';
import { BookOpen } from 'lucide-react';
import { ChatClarificationItem } from '../../types';

interface ChatMessageBubbleProps {
  item: ChatClarificationItem;
  onSelectFollowup: (question: string) => void;
  disabled?: boolean;
}

export const ChatMessageBubble: React.FC<ChatMessageBubbleProps> = ({
  item,
  onSelectFollowup,
  disabled = false,
}) => {
  const paragraphs = item.reply
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);

  return (
    <div className="flex flex-col gap-3">
      {/* Pertanyaan pengguna */}
      <div className="flex justify-end">
        <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-[#164A32] px-4 py-3 text-[14px] sm:text-[15px] leading-relaxed text-white shadow-sm">
          {item.question}
        </div>
      </div>

      {/* Jawaban penjelas asisten */}
      <div className="flex justify-start">
        <div className="w-full rounded-2xl rounded-bl-sm border border-[#CAD8C9] bg-[#ECF3EC] px-4 py-3.5 text-[#1E2E23] shadow-sm">
          <div className="flex flex-col gap-2 text-[14px] sm:text-[15px] leading-relaxed">
            {paragraphs.map((line, index) => (
              <p key={index} className="text-[#1E2E23]">
                {line}
              </p>
            ))}
          </div>

          {/* Sitasi sumber fakta */}
          {item.citations.length > 0 && (
            <div className="mt-3 pt-2.5 border-t border-[#D3E1D2] flex flex-wrap gap-1.5">
              {item.citations.map((cite, idx) => (
                <div
                  key={`${cite.label}-${idx}`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#C7D9C6] bg-white px-2.5 py-1 text-[12px] text-[#284B36]"
                  title={cite.detail}
                >
                  <BookOpen className="w-3.5 h-3.5 text-[#164A32] shrink-0" />
                  <span className="font-medium">{cite.label}:</span>
                  <span className="text-[#455F4D]">{cite.detail}</span>
                </div>
              ))}
            </div>
          )}

          {/* Tombol tanya lanjut bila masih ingin mendalami */}
          {item.suggestedFollowups.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {item.suggestedFollowups.map((followup) => (
                <button
                  key={followup}
                  type="button"
                  disabled={disabled}
                  onClick={() => onSelectFollowup(followup)}
                  className="rounded-xl border border-[#DFD1B5] bg-[#F5EBD6] px-3 py-1.5 text-left text-[13px] font-medium text-[#4A3818] transition-colors hover:bg-[#EDE0C4] disabled:opacity-50"
                >
                  {followup}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
