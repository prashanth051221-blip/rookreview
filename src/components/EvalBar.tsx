import React from 'react';
import type { EngineEval } from '../types/chess';
import { evalToWhiteWinPct, formatEvalLabel } from '../services/reviewClassifier';

interface EvalBarProps {
  evaluation: Pick<EngineEval, 'cp' | 'mate'> | null;
  orientation: 'white' | 'black';
  isCheckmate?: boolean;
  winnerColor?: 'w' | 'b';
}

export const EvalBar: React.FC<EvalBarProps> = ({
  evaluation,
  orientation,
  isCheckmate,
  winnerColor,
}) => {
  let whitePct = 50;
  let label = '0.0';

  if (isCheckmate && winnerColor) {
    whitePct = winnerColor === 'w' ? 100 : 0;
    label = winnerColor === 'w' ? '1-0' : '0-1';
  } else if (evaluation) {
    whitePct = evalToWhiteWinPct(evaluation.cp, evaluation.mate);
    label = formatEvalLabel(evaluation);
  }

  // Clamp visually so a thin sliver remains visible unless checkmate
  const visualWhitePct = isCheckmate
    ? whitePct
    : Math.max(4, Math.min(96, whitePct));

  const whiteOnBottom = orientation === 'white';
  const whiteAdvantage = whitePct >= 50;

  return (
    <div
      className="eval-bar"
      role="img"
      aria-label={`Position evaluation: ${label}`}
    >
      <div
        className="eval-bar-track"
        style={{
          flexDirection: whiteOnBottom ? 'column' : 'column-reverse',
        }}
      >
        <div
          className="eval-bar-black"
          style={{ flexBasis: `${100 - visualWhitePct}%` }}
        />
        <div
          className="eval-bar-white"
          style={{ flexBasis: `${visualWhitePct}%` }}
        />
      </div>
      <span
        className={`eval-bar-label ${
          whiteAdvantage ? 'eval-bar-label--white' : 'eval-bar-label--black'
        }`}
        style={{
          bottom:
            (whiteOnBottom && whiteAdvantage) || (!whiteOnBottom && !whiteAdvantage)
              ? '6px'
              : 'auto',
          top:
            (whiteOnBottom && !whiteAdvantage) || (!whiteOnBottom && whiteAdvantage)
              ? '6px'
              : 'auto',
        }}
      >
        {label}
      </span>
    </div>
  );
};
