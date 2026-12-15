import React from 'react';
import type { ReviewedMove } from '../types/chess';
import {
  CLASSIFICATION_META,
  evalToWhiteWinPct,
  formatEvalLabel,
} from '../services/reviewClassifier';

interface EvalGraphProps {
  moves: ReviewedMove[];
  currentPly: number;
  onSelectPly: (ply: number) => void;
}

export const EvalGraph: React.FC<EvalGraphProps> = ({
  moves,
  currentPly,
  onSelectPly,
}) => {
  if (moves.length === 0) return null;

  const width = 400;
  const height = 88;
  const totalPoints = moves.length + 1;

  // Map ply 0..N to (x, y) where y=0 is 100% White win, y=height is 0% White win
  const points = [
    { ply: 0, pct: 50, label: '0.0', move: undefined as ReviewedMove | undefined },
    ...moves.map((m) => ({
      ply: m.ply,
      pct: m.isCheckmate
        ? m.color === 'w'
          ? 100
          : 0
        : evalToWhiteWinPct(m.evalAfter.cp, m.evalAfter.mate),
      label: m.isCheckmate ? (m.color === 'w' ? '1-0' : '0-1') : formatEvalLabel(m.evalAfter),
      move: m,
    })),
  ];

  const toX = (ply: number) => (ply / Math.max(1, totalPoints - 1)) * width;
  const toY = (pct: number) => ((100 - pct) / 100) * height;

  const lineCoords = points
    .map((p) => `${toX(p.ply).toFixed(1)},${toY(p.pct).toFixed(1)}`)
    .join(' ');

  const areaPath = `M 0,${height} L ${points
    .map((p) => `${toX(p.ply).toFixed(1)},${toY(p.pct).toFixed(1)}`)
    .join(' L ')} L ${width},${height} Z`;

  const currentX = toX(currentPly);
  const currentPoint = points[currentPly] ?? points[0];

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const targetPly = Math.round(ratio * (totalPoints - 1));
    onSelectPly(targetPly);
  };

  return (
    <div className="eval-graph-card">
      <div className="eval-graph-header">
        <span className="eval-graph-title">Advantage Graph</span>
        <span className="eval-graph-current">
          {currentPly === 0
            ? 'Start'
            : `${currentPoint.move?.moveNumber}${
                currentPoint.move?.color === 'w' ? '.' : '...'
              } ${currentPoint.move?.san}`}{' '}
          <strong>{currentPoint.label}</strong>
        </span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="eval-graph-svg"
        role="img"
        aria-label="Game evaluation chart. Click anywhere to jump to that move."
        onClick={handleSvgClick}
      >
        <rect x="0" y="0" width={width} height={height} className="eval-graph-bg" />
        <path d={areaPath} className="eval-graph-area" />
        <line
          x1="0"
          y1={height / 2}
          x2={width}
          y2={height / 2}
          className="eval-graph-midline"
        />
        <polyline points={lineCoords} fill="none" className="eval-graph-line" />

        {/* Highlight critical moves (Blunder, Mistake, Miss, Brilliant, Great) */}
        {points.map((p) => {
          if (!p.move) return null;
          const cls = p.move.classification;
          if (
            cls !== 'blunder' &&
            cls !== 'mistake' &&
            cls !== 'miss' &&
            cls !== 'brilliant' &&
            cls !== 'great'
          ) {
            return null;
          }
          const meta = CLASSIFICATION_META[cls];
          return (
            <circle
              key={p.ply}
              cx={toX(p.ply)}
              cy={toY(p.pct)}
              r={3.5}
              fill={meta.color}
              stroke="#161512"
              strokeWidth={1}
            />
          );
        })}

        {/* Active ply cursor */}
        <line
          x1={currentX}
          y1="0"
          x2={currentX}
          y2={height}
          className="eval-graph-cursor"
        />
        <circle
          cx={currentX}
          cy={toY(currentPoint.pct)}
          r={4.5}
          className="eval-graph-dot"
        />
      </svg>
    </div>
  );
};
