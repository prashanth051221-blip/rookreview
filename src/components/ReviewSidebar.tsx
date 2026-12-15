import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, ExternalLink, Lightbulb, Sparkles } from 'lucide-react';
import type {
  GameReviewSummary,
  ImportedGame,
  MoveClassification,
  ReviewedMove,
} from '../types/chess';
import {
  CLASSIFICATION_META,
  formatEvalLabel,
} from '../services/reviewClassifier';
import { EvalGraph } from './EvalGraph';

interface ReviewSidebarProps {
  game: ImportedGame;
  moves: ReviewedMove[];
  summary: GameReviewSummary | null;
  currentPly: number;
  isAnalyzing: boolean;
  progressCurrent: number;
  progressTotal: number;
  onSelectPly: (ply: number) => void;
  onPreviewBestMove: (move: ReviewedMove) => void;
}

const SUMMARY_ORDER: MoveClassification[] = [
  'brilliant',
  'great',
  'best',
  'excellent',
  'good',
  'book',
  'inaccuracy',
  'mistake',
  'miss',
  'blunder',
];

export const ReviewSidebar: React.FC<ReviewSidebarProps> = ({
  game,
  moves,
  summary,
  currentPly,
  isAnalyzing,
  progressCurrent,
  progressTotal,
  onSelectPly,
  onPreviewBestMove,
}) => {
  const [tab, setTab] = useState<'review' | 'summary'>('review');
  const activeMoveRef = useRef<HTMLButtonElement | null>(null);

  const activeMove = currentPly > 0 ? moves[currentPly - 1] : undefined;

  useEffect(() => {
    if (tab === 'review' && activeMoveRef.current) {
      activeMoveRef.current.scrollIntoView({
        block: 'nearest',
        behavior: 'smooth',
      });
    }
  }, [currentPly, tab]);

  const movePairs: Array<{
    moveNumber: number;
    white?: ReviewedMove;
    black?: ReviewedMove;
  }> = [];

  for (let i = 0; i < moves.length; i += 2) {
    movePairs.push({
      moveNumber: Math.floor(i / 2) + 1,
      white: moves[i],
      black: moves[i + 1],
    });
  }

  const jumpToNextCritical = () => {
    const critical = new Set<MoveClassification>(['blunder', 'mistake', 'miss', 'brilliant']);
    const next =
      moves.find((m) => m.ply > currentPly && critical.has(m.classification)) ??
      moves.find((m) => critical.has(m.classification));
    if (next) {
      setTab('review');
      onSelectPly(next.ply);
    }
  };

  const progressPct =
    progressTotal > 0 ? Math.round((progressCurrent / progressTotal) * 100) : 0;

  return (
    <aside className="review-sidebar" aria-label="Game review details">
      {/* Header & Progress */}
      <div className="sidebar-top">
        <div className="sidebar-game-meta">
          <div>
            <h2 className="sidebar-title">Game Review</h2>
            {(game.openingName || game.termination || game.result !== '*') && (
              <p className="sidebar-opening">
                {game.openingName ? game.openingName : 'Standard Chess'}
                {game.termination
                  ? ` · ${game.termination}`
                  : game.result !== '*'
                    ? ` · ${game.result}`
                    : ''}
              </p>
            )}
          </div>
          {game.url && (
            <a
              href={game.url}
              target="_blank"
              rel="noreferrer"
              className="btn btn--ghost btn--xs"
            >
              <span>Source</span>
              <ExternalLink size={13} aria-hidden="true" />
            </a>
          )}
        </div>

        {isAnalyzing && (
          <div className="progress-box" aria-live="polite">
            <div className="progress-label-row">
              <span>Analyzing with Stockfish 19…</span>
              <span>
                {progressCurrent}/{progressTotal} ({progressPct}%)
              </span>
            </div>
            <div className="progress-track">
              <div
                className="progress-fill"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}

        {/* Sidebar Tabs */}
        <div className="sidebar-tabs" role="tablist" aria-label="Review views">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'review'}
            className={`sidebar-tab ${tab === 'review' ? 'is-active' : ''}`}
            onClick={() => setTab('review')}
          >
            Coach & Moves
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'summary'}
            className={`sidebar-tab ${tab === 'summary' ? 'is-active' : ''}`}
            onClick={() => setTab('summary')}
          >
            Summary
          </button>
        </div>
      </div>

      {tab === 'review' ? (
        <div className="sidebar-body">
          {/* Coach Card */}
          <div className="coach-card" aria-live="polite">
            {activeMove ? (
              <>
                <div className="coach-card-top">
                  <div className="coach-move-badge-row">
                    <span
                      className="cls-pill"
                      style={{
                        backgroundColor:
                          CLASSIFICATION_META[activeMove.classification].color,
                      }}
                    >
                      {CLASSIFICATION_META[activeMove.classification].symbol}
                    </span>
                    <span className="coach-move-title">
                      {activeMove.moveNumber}
                      {activeMove.color === 'w' ? '.' : '...'} {activeMove.san}
                    </span>
                    <span
                      className="coach-cls-name"
                      style={{
                        color: CLASSIFICATION_META[activeMove.classification].color,
                      }}
                    >
                      is {CLASSIFICATION_META[activeMove.classification].label}
                    </span>
                  </div>
                  <span className="coach-eval-shift">
                    {formatEvalLabel(activeMove.evalBefore)} →{' '}
                    <strong>
                      {activeMove.isCheckmate
                        ? activeMove.color === 'w'
                          ? '1-0'
                          : '0-1'
                        : formatEvalLabel(activeMove.evalAfter)}
                    </strong>
                  </span>
                </div>

                <p className="coach-note">{activeMove.coachNote}</p>

                {activeMove.evalBefore.bestMoveSan &&
                  activeMove.uci !== activeMove.evalBefore.bestMoveUci &&
                  activeMove.classification !== 'book' && (
                    <div className="coach-actions">
                      <button
                        type="button"
                        className="btn btn--secondary btn--xs"
                        onClick={() => onPreviewBestMove(activeMove)}
                      >
                        <Lightbulb size={14} aria-hidden="true" />
                        <span>Play Best ({activeMove.evalBefore.bestMoveSan})</span>
                      </button>
                      {activeMove.evalBefore.pvSan.length > 1 && (
                        <span className="pv-line">
                          Line: {activeMove.evalBefore.pvSan.slice(0, 4).join(' ')}
                        </span>
                      )}
                    </div>
                  )}
              </>
            ) : (
              <div className="coach-start">
                <Sparkles size={16} aria-hidden="true" />
                <p>
                  Starting position. Step forward with <strong>→</strong> or click any
                  move below to inspect the coach feedback.
                </p>
              </div>
            )}
          </div>

          {/* Eval Graph */}
          <EvalGraph
            moves={moves}
            currentPly={currentPly}
            onSelectPly={onSelectPly}
          />

          {/* Key Moments Jump */}
          {moves.some((m) =>
            ['blunder', 'mistake', 'miss', 'brilliant'].includes(m.classification),
          ) && (
            <button
              type="button"
              className="btn btn--ghost btn--sm key-moment-btn"
              onClick={jumpToNextCritical}
            >
              <span>Jump to Next Key Moment</span>
              <ArrowRight size={14} aria-hidden="true" />
            </button>
          )}

          {/* Move List */}
          <div className="move-list-wrap" aria-label="Move history">
            <div className="move-list">
              {movePairs.map((pair) => (
                <div key={pair.moveNumber} className="move-row">
                  <span className="move-num">{pair.moveNumber}.</span>
                  {pair.white && (
                    <button
                      ref={currentPly === pair.white.ply ? activeMoveRef : null}
                      type="button"
                      className={`move-cell ${
                        currentPly === pair.white.ply ? 'is-active' : ''
                      }`}
                      onClick={() => onSelectPly(pair.white!.ply)}
                    >
                      <span
                        className="move-dot"
                        style={{
                          color:
                            CLASSIFICATION_META[pair.white.classification].color,
                        }}
                        aria-label={
                          CLASSIFICATION_META[pair.white.classification].label
                        }
                      >
                        {CLASSIFICATION_META[pair.white.classification].symbol}
                      </span>
                      <span>{pair.white.san}</span>
                    </button>
                  )}
                  {pair.black ? (
                    <button
                      ref={currentPly === pair.black.ply ? activeMoveRef : null}
                      type="button"
                      className={`move-cell ${
                        currentPly === pair.black.ply ? 'is-active' : ''
                      }`}
                      onClick={() => onSelectPly(pair.black!.ply)}
                    >
                      <span
                        className="move-dot"
                        style={{
                          color:
                            CLASSIFICATION_META[pair.black.classification].color,
                        }}
                        aria-label={
                          CLASSIFICATION_META[pair.black.classification].label
                        }
                      >
                        {CLASSIFICATION_META[pair.black.classification].symbol}
                      </span>
                      <span>{pair.black.san}</span>
                    </button>
                  ) : (
                    <span />
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="sidebar-body">
          {summary ? (
            <>
              {/* Accuracy Cards */}
              <div className="accuracy-grid">
                <div className="accuracy-card accuracy-card--white">
                  <span className="accuracy-player">{game.white.username}</span>
                  <span className="accuracy-value">
                    {summary.whiteAccuracy.toFixed(1)}%
                  </span>
                  <span className="accuracy-elo">
                    Est. Rating: {summary.whiteEstimatedElo}
                  </span>
                </div>
                <div className="accuracy-card accuracy-card--black">
                  <span className="accuracy-player">{game.black.username}</span>
                  <span className="accuracy-value">
                    {summary.blackAccuracy.toFixed(1)}%
                  </span>
                  <span className="accuracy-elo">
                    Est. Rating: {summary.blackEstimatedElo}
                  </span>
                </div>
              </div>

              {/* Classification Breakdown Table */}
              <table className="summary-table">
                <caption className="visually-hidden">
                  Move classification counts for White and Black
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Classification</th>
                    <th scope="col">{game.white.username}</th>
                    <th scope="col">{game.black.username}</th>
                  </tr>
                </thead>
                <tbody>
                  {SUMMARY_ORDER.map((cls) => {
                    const meta = CLASSIFICATION_META[cls];
                    const wCount = summary.whiteCounts[cls];
                    const bCount = summary.blackCounts[cls];
                    return (
                      <tr key={cls}>
                        <th scope="row" className="summary-cls-cell">
                          <span
                            className="cls-pill cls-pill--sm"
                            style={{ backgroundColor: meta.color }}
                            aria-hidden="true"
                          >
                            {meta.symbol}
                          </span>
                          <span>{meta.label}</span>
                        </th>
                        <td className="num-cell">{wCount}</td>
                        <td className="num-cell">{bCount}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </>
          ) : (
            <p className="summary-pending">
              Summary accuracy and rating estimates will appear as soon as the
              engine finishes scanning the game.
            </p>
          )}
        </div>
      )}
    </aside>
  );
};
