import type { TerrainMotif } from '../types/domain';

interface TerrainArtProps {
  motif: TerrainMotif;
  label: string;
  elevation: string;
  score: number;
  isBenchmark?: boolean;
  className?: string;
}

const PALETTES: Record<TerrainMotif, { bg: string; stroke: string; accent: string }> = {
  himalaya: { bg: 'from-[#0c1a24] via-[#102536] to-[#0a111a]', stroke: '#38bdf8', accent: '#2dd4bf' },
  stepwell: { bg: 'from-[#1f1610] via-[#2a1d12] to-[#0d111a]', stroke: '#f59e0b', accent: '#fbbf24' },
  coast: { bg: 'from-[#0a1d24] via-[#0e2a35] to-[#09121a]', stroke: '#2dd4bf', accent: '#38bdf8' },
  deccan: { bg: 'from-[#1a1518] via-[#221a1c] to-[#0d1119]', stroke: '#f59e0b', accent: '#94a3b8' },
  forest: { bg: 'from-[#0c1f1a] via-[#112a22] to-[#0a1214]', stroke: '#34d399', accent: '#2dd4bf' },
  desert: { bg: 'from-[#22190e] via-[#2d2011] to-[#111319]', stroke: '#fbbf24', accent: '#f97316' },
  river: { bg: 'from-[#0d1a22] via-[#122630] to-[#0a111a]', stroke: '#2dd4bf', accent: '#60a5fa' },
};

export function TerrainArt({ motif, label, elevation, score, isBenchmark, className = 'h-32' }: TerrainArtProps) {
  const pal = isBenchmark
    ? { bg: 'from-[#241317] via-[#2e161b] to-[#101219]', stroke: '#f43f5e', accent: '#fb7185' }
    : PALETTES[motif] ?? PALETTES.deccan;

  return (
    <div
      className={`relative overflow-hidden rounded-lg bg-gradient-to-br ${pal.bg} ${className} select-none`}
      aria-hidden="true"
    >
      <svg viewBox="0 0 360 140" className="absolute inset-0 h-full w-full opacity-40" preserveAspectRatio="xMidYMid slice">
        {motif === 'stepwell' && (
          <g fill="none" stroke={pal.stroke} strokeWidth="1.2">
            {[0, 1, 2, 3, 4].map((i) => (
              <rect key={i} x={30 + i * 24} y={14 + i * 11} width={300 - i * 48} height={112 - i * 22} rx="2" opacity={0.9 - i * 0.14} />
            ))}
            <line x1="180" y1="14" x2="180" y2="126" strokeDasharray="3 4" opacity="0.4" />
            <line x1="30" y1="70" x2="330" y2="70" strokeDasharray="3 4" opacity="0.4" />
          </g>
        )}
        {motif === 'himalaya' && (
          <g fill="none" stroke={pal.stroke} strokeWidth="1.3">
            <path d="M0 112 L55 58 L98 86 L160 28 L224 78 L272 44 L360 105" />
            <path d="M0 124 L68 78 L112 98 L168 50 L236 92 L290 64 L360 118" opacity="0.65" />
            <path d="M0 136 L75 98 L135 112 L195 76 L265 108 L315 88 L360 130" opacity="0.35" />
          </g>
        )}
        {(motif === 'coast' || motif === 'river') && (
          <g fill="none" stroke={pal.stroke} strokeWidth="1.3">
            {[28, 48, 68, 88, 108, 126].map((y, idx) => (
              <path
                key={y}
                d={`M-10 ${y} Q 70 ${y - 16 + idx * 2}, 150 ${y} T 310 ${y} T 410 ${y}`}
                opacity={0.85 - idx * 0.1}
              />
            ))}
          </g>
        )}
        {motif === 'forest' && (
          <g fill="none" stroke={pal.stroke} strokeWidth="1.2">
            {[40, 88, 140, 192, 245, 300].map((cx, idx) => (
              <g key={cx} opacity={0.75 - (idx % 2) * 0.2}>
                <circle cx={cx} cy={55 + (idx % 3) * 18} r={22 + (idx % 2) * 12} />
                <circle cx={cx} cy={55 + (idx % 3) * 18} r={10 + (idx % 2) * 6} opacity="0.6" />
              </g>
            ))}
          </g>
        )}
        {(motif === 'desert' || motif === 'deccan') && (
          <g fill="none" stroke={pal.stroke} strokeWidth="1.25">
            <path d="M-20 96 Q 90 50, 200 84 T 380 68" />
            <path d="M-20 112 Q 110 66, 220 98 T 380 86" opacity="0.65" />
            <path d="M-20 128 Q 120 88, 240 114 T 380 104" opacity="0.38" />
            <circle cx="290" cy="36" r="14" stroke={pal.accent} opacity="0.7" />
          </g>
        )}
      </svg>

      {/* Subtle scrim and minimal elevation / score typography */}
      <div className="relative z-10 flex h-full flex-col justify-between p-3.5 bg-gradient-to-t from-black/55 via-black/15 to-transparent">
        <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-white/80">
          <span className="truncate">{elevation}</span>
          <span className="shrink-0 font-semibold" style={{ color: pal.accent }}>
            {score}/100
          </span>
        </div>
        <div className="text-sm font-medium tracking-tight text-white/95 line-clamp-1 font-display">
          {label}
        </div>
      </div>
    </div>
  );
}
