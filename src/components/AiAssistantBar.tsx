import React, { useState } from 'react';
import { ArrowUp, Loader2, Sparkles } from 'lucide-react';

interface AiAssistantBarProps {
  onSubmitPrompt: (prompt: string) => Promise<void>;
  isBusy: boolean;
  lastMessage: string | null;
  errorMessage: string | null;
}

export const AiAssistantBar: React.FC<AiAssistantBarProps> = ({
  onSubmitPrompt,
  isBusy,
  lastMessage,
  errorMessage,
}) => {
  const [input, setInput] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isBusy) return;
    await onSubmitPrompt(trimmed);
    setInput('');
  };

  return (
    <div className="flex flex-col gap-2 p-3 bg-slate-50 border-t border-slate-200 shrink-0">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
          <Sparkles className="w-3.5 h-3.5 text-blue-600" />
          <span>Trợ lý hình học AI</span>
        </div>
        <span className="text-[11px] text-slate-500">Gemini 2.5 Flash</span>
      </div>

      {/* Feedback or error */}
      {errorMessage && (
        <div className="px-2.5 py-1.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md">
          {errorMessage}
        </div>
      )}
      {!errorMessage && lastMessage && (
        <div className="px-2.5 py-1.5 text-xs text-slate-700 bg-white border border-slate-200 rounded-md">
          {lastMessage}
        </div>
      )}

      {/* Input form */}
      <form onSubmit={handleSubmit} className="flex items-end gap-2">
        <textarea
          rows={2}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              handleSubmit(e);
            }
          }}
          disabled={isBusy}
          placeholder='Nhập yêu cầu (VD: "Vẽ tam giác đều ABC", "Thêm đường cao AH nét đứt" hoặc dán code TikZ)...'
          className="flex-1 px-3 py-2 text-xs text-slate-800 bg-white border border-slate-300 rounded-lg resize-none focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 disabled:bg-slate-100"
        />
        <button
          type="submit"
          disabled={isBusy || !input.trim()}
          aria-label="Gửi yêu cầu AI"
          className="inline-flex items-center justify-center w-9 h-9 text-white bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 rounded-lg transition-colors shrink-0 cursor-pointer"
        >
          {isBusy ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <ArrowUp className="w-4 h-4" />
          )}
        </button>
      </form>
    </div>
  );
};
