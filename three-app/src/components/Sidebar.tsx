import React from 'react';
import { Image as ImageIcon } from 'lucide-react';
import { GenHistoryItem } from '../types';

interface Props {
  history: GenHistoryItem[];
  onRestore: (item: GenHistoryItem) => void;
}

export const Sidebar: React.FC<Props> = ({ history, onRestore }) => {
  return (
    <div className="w-96 border border-[#27272a] bg-zinc-900/30 rounded-[32px] flex flex-col h-full overflow-hidden shadow-2xl">
      <div className="flex-1 overflow-y-auto p-4 space-y-3 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
        
        {history.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-zinc-700 gap-2">
            <ImageIcon size={32} strokeWidth={1.5} />
            <p className="text-[10px] font-bold uppercase tracking-widest">Empty History</p>
          </div>
        ) : (
          history.map((item) => (
            <div
              key={item.id}
              onClick={() => onRestore(item)}
              className="group bg-zinc-900 border border-[#27272a] rounded-3xl overflow-hidden shadow-lg transition-all duration-300 cursor-pointer hover:border-zinc-500"
            >
              <div className="relative aspect-video bg-zinc-900 overflow-hidden">
                {item.isPending ? (
                  <div className="w-full h-full relative overflow-hidden bg-zinc-900">
                    <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/5 to-transparent -translate-x-full animate-shimmer" />
                  </div>
                ) : item.generatedImage ? (
                  <img src={item.generatedImage} className="w-full h-full object-cover" alt="Generated" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center bg-zinc-900 text-zinc-500 opacity-60">
                    <ImageIcon size={24} strokeWidth={1} />
                  </div>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
