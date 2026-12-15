import React, { useMemo } from 'react';
import { Chessboard } from 'react-chessboard';
import {
  ArrowLeftRight,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Compass,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react';
import type { EngineEval, ImportedGame, ReviewedMove } from '../types/chess';
import { CLASSIFICATION_META } from '../services/reviewClassifier';
import { EvalBar } from './EvalBar';

interface ReviewBoardProps {
  game: ImportedGame;
  fen: string;
  orientation: 'white' | 'black';
  activeMove?: ReviewedMove;
  nextEval?: EngineEval | null;
  currentEval: Pick<EngineEval, 'cp' | 'mate'> | null;
  isCheckmate: boolean;
  winnerColor?: 'w' | 'b';
  currentPly: number;
  totalPlies: number;
  isPlaying: boolean;
  showBestArrow: boolean;
  isSandbox: boolean;
  sandboxEval: EngineEval | null;
  whiteClock?: string;
  blackClock?: string;
  onStep: (ply: number) => void;
  onTogglePlay: () => void;
  onFlip: () => void;
  onToggleBestArrow: () => void;
  onPieceDrop: (sourceSquare: string, targetSquare: string | null) => boolean;
  onExitSandbox: () => void;
}

export const ReviewBoard: React.FC<ReviewBoardProps> = ({
  game,
  fen,
  orientation,
  activeMove,
  currentEval,
  isCheckmate,
  winnerColor,
  currentPly,
  totalPlies,
  isPlaying,
  showBestArrow,
  isSandbox,
  sandboxEval,
  whiteClock,
  blackClock,
  onStep,
  onTogglePlay,
  onFlip,
  onToggleBestArrow,
  onPieceDrop,
  onExitSandbox,
}) => {
  const topPlayer = orientation === 'white' ? game.black : game.white;
  const bottomPlayer = orientation === 'white' ? game.white : game.black;
  const topColor = orientation === 'white' ? 'black' : 'white';
  const bottomColor = orientation === 'white' ? 'white' : 'black';
  const topClock = orientation === 'white' ? blackClock : whiteClock;
  const bottomClock = orientation === 'white' ? whiteClock : blackClock;

  const squareStyles = useMemo(() => {
    const styles: Record<string, React.CSSProperties> = {};
    if (!isSandbox && activeMove) {
      const clsMeta = CLASSIFICATION_META[activeMove.classification];
      styles[activeMove.from] = {
        backgroundColor: 'rgba(245, 224, 92, 0.36)',
      };
      styles[activeMove.to] = {
        backgroundColor:
          activeMove.classification === 'blunder' ||
          activeMove.classification === 'mistake' ||
          activeMove.classification === 'miss' ||
          activeMove.classification === 'brilliant'
            ? clsMeta.bg
            : 'rgba(245, 224, 92, 0.45)',
      };
    }
    return styles;
  }, [activeMove, isSandbox]);

  const arrows = useMemo(() => {
    if (!showBestArrow) return [];
    const uci = isSandbox
      ? sandboxEval?.bestMoveUci
      : activeMove && activeMove.uci !== activeMove.evalBefore.bestMoveUci
        ? activeMove.evalBefore.bestMoveUci
        : undefined;

    if (!uci || uci.length < 4) return [];
    return [
      {
        startSquare: uci.slice(0, 2),
        endSquare: uci.slice(2, 4),
        color: 'rgba(129, 182, 76, 0.85)',
      },
    ];
  }, [activeMove, isSandbox, sandboxEval, showBestArrow]);

  const badgeSquare = !isSandbox && activeMove ? activeMove.to : null;
  const badgeMeta =
    !isSandbox && activeMove ? CLASSIFICATION_META[activeMove.classification] : null;

  return (
    <div className="board-stage">
      {/* Top Player Bar */}
      <div className="player-bar">
        <div className="player-bar-id">
          <span
            className={`player-avatar player-avatar--${topColor}`}
            aria-hidden="true"
          >
            {topPlayer.username.slice(0, 1).toUpperCase()}
          </span>
          <span className="player-bar-name">{topPlayer.username}</span>
          {topPlayer.rating && (
            <span className="player-bar-rating">({topPlayer.rating})</span>
          )}
        </div>
        <div className="player-bar-right">
          {isSandbox && (
            <div className="sandbox-pill">
              <span>Sandbox Mode</span>
              <button
                type="button"
                className="sandbox-reset"
                onClick={onExitSandbox}
                aria-label="Return to reviewed game position"
              >
                <RotateCcw size={13} aria-hidden="true" />
                <span>Return to Game</span>
              </button>
            </div>
          )}
          {topClock && <span className="player-clock">{topClock}</span>}
        </div>
      </div>

      {/* Eval Bar + Chessboard */}
      <div className="board-with-eval">
        <EvalBar
          evaluation={isSandbox ? sandboxEval : currentEval}
          orientation={orientation}
          isCheckmate={!isSandbox && isCheckmate}
          winnerColor={winnerColor}
        />

        <div className="chessboard-shell">
          <Chessboard
            options={{
              id: 'review-board',
              position: fen,
              boardOrientation: orientation,
              animationDurationInMs: 180,
              allowDragging: true,
              allowDrawingArrows: true,
              arrows,
              squareStyles,
              darkSquareStyle: { backgroundColor: '#739552' },
              lightSquareStyle: { backgroundColor: '#ebecd0' },
              onPieceDrop: ({ sourceSquare, targetSquare }) =>
                onPieceDrop(sourceSquare, targetSquare),
              squareRenderer: ({ square, children }) => (
                <div
                  style={{
                    position: 'relative',
                    width: '100%',
                    height: '100%',
                    ...squareStyles[square],
                  }}
                >
                  {children}
                  {badgeSquare === square && badgeMeta && (
                    <span
                      className="board-move-badge"
                      style={{ backgroundColor: badgeMeta.color }}
                      title={badgeMeta.label}
                      aria-label={`${badgeMeta.label} move`}
                    >
                      {badgeMeta.symbol}
                    </span>
                  )}
                </div>
              ),
            }}
          />
        </div>
      </div>

      {/* Bottom Player Bar */}
      <div className="player-bar">
        <div className="player-bar-id">
          <span
            className={`player-avatar player-avatar--${bottomColor}`}
            aria-hidden="true"
          >
            {bottomPlayer.username.slice(0, 1).toUpperCase()}
          </span>
          <span className="player-bar-name">{bottomPlayer.username}</span>
          {bottomPlayer.rating && (
            <span className="player-bar-rating">({bottomPlayer.rating})</span>
          )}
        </div>
        <div className="player-bar-right">
          <span className="board-hint">
            {isSandbox && sandboxEval?.bestMoveSan
              ? `Engine best: ${sandboxEval.bestMoveSan}`
              : 'Drag pieces to explore · Arrow keys to step'}
          </span>
          {bottomClock && <span className="player-clock">{bottomClock}</span>}
        </div>
      </div>

      {/* Transport & Board Controls */}
      <div className="board-controls" role="toolbar" aria-label="Move navigation">
        <button
          type="button"
          className="ctrl-btn"
          onClick={() => onStep(0)}
          disabled={currentPly === 0 && !isSandbox}
          aria-label="First position"
        >
          <ChevronFirst size={18} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="ctrl-btn"
          onClick={() => onStep(Math.max(0, currentPly - 1))}
          disabled={currentPly === 0 && !isSandbox}
          aria-label="Previous move"
        >
          <ChevronLeft size={18} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="ctrl-btn ctrl-btn--play"
          onClick={onTogglePlay}
          disabled={totalPlies === 0}
          aria-label={isPlaying ? 'Pause auto-play' : 'Auto-play moves'}
        >
          {isPlaying ? (
            <Pause size={18} aria-hidden="true" />
          ) : (
            <Play size={18} aria-hidden="true" />
          )}
        </button>
        <button
          type="button"
          className="ctrl-btn"
          onClick={() => onStep(Math.min(totalPlies, currentPly + 1))}
          disabled={currentPly >= totalPlies && !isSandbox}
          aria-label="Next move"
        >
          <ChevronRight size={18} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="ctrl-btn"
          onClick={() => onStep(totalPlies)}
          disabled={currentPly >= totalPlies && !isSandbox}
          aria-label="Final position"
        >
          <ChevronLast size={18} aria-hidden="true" />
        </button>

        <div className="ctrl-divider" aria-hidden="true" />

        <button
          type="button"
          className="ctrl-btn"
          onClick={onFlip}
          aria-label="Flip board"
        >
          <ArrowLeftRight size={17} aria-hidden="true" />
        </button>
        <button
          type="button"
          className={`ctrl-btn ${showBestArrow ? 'is-active' : ''}`}
          onClick={onToggleBestArrow}
          aria-pressed={showBestArrow}
          aria-label="Toggle best-move arrow"
        >
          <Compass size={17} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};
