import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import { ArrowLeft, Crown, Moon, Sun } from 'lucide-react';
import type {
  EngineEval,
  GameReviewSummary,
  ImportedGame,
  ReviewedMove,
} from './types/chess';
import { stockfishEngine } from './services/stockfishEngine';
import {
  buildGameReviewSummary,
  classifyMove,
} from './services/reviewClassifier';
import { ImportPanel } from './components/ImportPanel';
import { ReviewBoard } from './components/ReviewBoard';
import { ReviewSidebar } from './components/ReviewSidebar';

interface ParsedPly {
  ply: number;
  moveNumber: number;
  color: 'w' | 'b';
  san: string;
  uci: string;
  from: string;
  to: string;
  fenBefore: string;
  fenAfter: string;
  isCapture: boolean;
  isCheck: boolean;
  isCheckmate: boolean;
  clock?: string;
}

interface CachedReview {
  startEval: EngineEval;
  moves: ReviewedMove[];
  summary: GameReviewSummary;
}

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

function formatClockText(comment: string): string | undefined {
  const match = comment.match(/\[%clk\s+(\d+):(\d{2}):(\d{2})(?:\.\d+)?\]/);
  if (!match) return undefined;
  const hrs = Number(match[1]);
  const mins = match[2];
  const secs = match[3];
  return hrs > 0 ? `${hrs}:${mins}:${secs}` : `${Number(mins)}:${secs}`;
}

function extractPliesFromPgn(pgn: string): ParsedPly[] {
  const loader = new Chess();
  loader.loadPgn(pgn);
  const verboseMoves = loader.history({ verbose: true });

  const clockByFen = new Map<string, string>();
  for (const item of loader.getComments()) {
    const clk = formatClockText(item.comment);
    if (clk) clockByFen.set(item.fen, clk);
  }

  const replay = new Chess();
  const plies: ParsedPly[] = [];

  for (let i = 0; i < verboseMoves.length; i++) {
    const m = verboseMoves[i];
    const fenBefore = replay.fen();
    const moved = replay.move({
      from: m.from,
      to: m.to,
      promotion: m.promotion,
    });
    const fenAfter = replay.fen();
    plies.push({
      ply: i + 1,
      moveNumber: Math.floor(i / 2) + 1,
      color: moved.color,
      san: moved.san,
      uci: `${moved.from}${moved.to}${moved.promotion ?? ''}`,
      from: moved.from,
      to: moved.to,
      fenBefore,
      fenAfter,
      isCapture: Boolean(moved.captured),
      isCheck: replay.inCheck(),
      isCheckmate: replay.isCheckmate(),
      clock: clockByFen.get(fenAfter),
    });
  }

  return plies;
}

export function App() {
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    if (typeof window !== 'undefined' && window.matchMedia) {
      return window.matchMedia('(prefers-color-scheme: light)').matches
        ? 'light'
        : 'dark';
    }
    return 'dark';
  });

  const [depth, setDepth] = useState<number>(13);
  const [selectedGame, setSelectedGame] = useState<ImportedGame | null>(null);
  const [showPicker, setShowPicker] = useState<boolean>(true);

  const [plies, setPlies] = useState<ParsedPly[]>([]);
  const [reviewedMoves, setReviewedMoves] = useState<ReviewedMove[]>([]);
  const [startEval, setStartEval] = useState<EngineEval | null>(null);
  const [summary, setSummary] = useState<GameReviewSummary | null>(null);

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [progressCurrent, setProgressCurrent] = useState(0);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const [currentPly, setCurrentPly] = useState(0);
  const [orientation, setOrientation] = useState<'white' | 'black'>('white');
  const [isPlaying, setIsPlaying] = useState(false);
  const [showBestArrow, setShowBestArrow] = useState(true);

  // Sandbox exploration state
  const [sandboxFen, setSandboxFen] = useState<string | null>(null);
  const [sandboxEval, setSandboxEval] = useState<EngineEval | null>(null);

  const analysisAbortRef = useRef<AbortController | null>(null);
  const sandboxAbortRef = useRef<AbortController | null>(null);
  const reviewCacheRef = useRef<Map<string, CachedReview>>(new Map());

  // Apply color-scheme on root element
  useEffect(() => {
    document.documentElement.style.colorScheme = theme;
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  // Warm up Stockfish WASM silently on mount
  useEffect(() => {
    void stockfishEngine.warmup().catch(() => undefined);
  }, []);

  const runAnalysis = useCallback(
    async (game: ImportedGame, parsedPlies: ParsedPly[], targetDepth: number) => {
      analysisAbortRef.current?.abort();

      const cacheKey = `${game.id}:${targetDepth}`;
      const cached = reviewCacheRef.current.get(cacheKey);
      if (cached) {
        setIsAnalyzing(false);
        setAnalysisError(null);
        setStartEval(cached.startEval);
        setReviewedMoves(cached.moves);
        setSummary(cached.summary);
        setProgressCurrent(parsedPlies.length);
        return;
      }

      const controller = new AbortController();
      analysisAbortRef.current = controller;

      setIsAnalyzing(true);
      setAnalysisError(null);
      setReviewedMoves([]);
      setSummary(null);
      setProgressCurrent(0);

      try {
        stockfishEngine.newGame();
        const initialFen = parsedPlies[0]?.fenBefore ?? START_FEN;
        const eval0 = await stockfishEngine.evaluatePosition(
          initialFen,
          targetDepth,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        setStartEval(eval0);

        let prevEval = eval0;
        const builtMoves: ReviewedMove[] = [];

        for (let i = 0; i < parsedPlies.length; i++) {
          const p = parsedPlies[i];
          // Use shallower depth in completely decided mop-up positions (|cp| >= 900 or mate)
          const isDecided =
            prevEval.mate !== null || Math.abs(prevEval.cp ?? 0) >= 900;
          const moveDepth = isDecided ? Math.min(targetDepth, 8) : targetDepth;

          const evalAfter = await stockfishEngine.evaluatePosition(
            p.fenAfter,
            moveDepth,
            controller.signal,
          );
          if (controller.signal.aborted) return;

          const classified = classifyMove({
            ply: p.ply,
            san: p.san,
            uci: p.uci,
            from: p.from,
            to: p.to,
            color: p.color,
            fenBefore: p.fenBefore,
            fenAfter: p.fenAfter,
            evalBefore: prevEval,
            evalAfter,
            prevMove: builtMoves[builtMoves.length - 1],
            isCapture: p.isCapture,
            isCheck: p.isCheck,
            isCheckmate: p.isCheckmate,
            openingName: game.openingName,
          });

          const reviewed: ReviewedMove = {
            ...classified,
            moveNumber: p.moveNumber,
            clock: p.clock,
          };

          builtMoves.push(reviewed);
          prevEval = evalAfter;

          setReviewedMoves([...builtMoves]);
          setProgressCurrent(i + 1);
        }

        const finalSummary = buildGameReviewSummary(
          builtMoves,
          game.openingName ?? 'Standard Chess',
          game.white.rating,
          game.black.rating,
        );
        setSummary(finalSummary);
        reviewCacheRef.current.set(cacheKey, {
          startEval: eval0,
          moves: builtMoves,
          summary: finalSummary,
        });
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setAnalysisError(
          err instanceof Error
            ? err.message
            : 'Engine analysis encountered an unexpected error.',
        );
      } finally {
        if (analysisAbortRef.current === controller) {
          setIsAnalyzing(false);
        }
      }
    },
    [],
  );

  const handleSelectGame = useCallback(
    (game: ImportedGame) => {
      try {
        const parsedPlies = extractPliesFromPgn(game.pgn);
        setSelectedGame(game);
        setPlies(parsedPlies);
        setCurrentPly(0);
        setIsPlaying(false);
        setSandboxFen(null);
        setSandboxEval(null);
        setOrientation(game.userColor === 'b' ? 'black' : 'white');
        setShowPicker(false);

        void runAnalysis(game, parsedPlies, depth);
      } catch (err) {
        setAnalysisError(
          err instanceof Error ? err.message : 'Unable to parse selected game.',
        );
      }
    },
    [depth, runAnalysis],
  );

  const handleDepthChange = (newDepth: number) => {
    setDepth(newDepth);
    if (selectedGame && plies.length > 0) {
      void runAnalysis(selectedGame, plies, newDepth);
    }
  };

  const handleStep = useCallback(
    (targetPly: number) => {
      setSandboxFen(null);
      setSandboxEval(null);
      sandboxAbortRef.current?.abort();
      setCurrentPly(Math.max(0, Math.min(plies.length, targetPly)));
    },
    [plies.length],
  );

  // Auto-play timer
  useEffect(() => {
    if (!isPlaying) return;
    const id = window.setInterval(() => {
      setCurrentPly((prev) => {
        if (prev >= plies.length) {
          setIsPlaying(false);
          return prev;
        }
        const next = prev + 1;
        if (next >= plies.length) {
          setIsPlaying(false);
        }
        return next;
      });
    }, 1100);
    return () => window.clearInterval(id);
  }, [isPlaying, plies.length]);

  // Global keyboard shortcuts when reviewing
  useEffect(() => {
    if (!selectedGame || showPicker) return;

    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setIsPlaying(false);
        handleStep(currentPly - 1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setIsPlaying(false);
        handleStep(currentPly + 1);
      } else if (e.key === 'Home') {
        e.preventDefault();
        setIsPlaying(false);
        handleStep(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        setIsPlaying(false);
        handleStep(plies.length);
      } else if (e.key === 'f' || e.key === 'F') {
        setOrientation((o) => (o === 'white' ? 'black' : 'white'));
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedGame, showPicker, currentPly, plies.length, handleStep]);

  const currentBoardFen = useMemo(() => {
    if (sandboxFen) return sandboxFen;
    if (currentPly === 0) return plies[0]?.fenBefore ?? START_FEN;
    return plies[currentPly - 1]?.fenAfter ?? START_FEN;
  }, [sandboxFen, currentPly, plies]);

  const evaluateSandboxFen = useCallback(
    (nextFen: string) => {
      sandboxAbortRef.current?.abort();
      const ctrl = new AbortController();
      sandboxAbortRef.current = ctrl;
      void stockfishEngine
        .evaluatePosition(nextFen, Math.min(depth, 13), ctrl.signal)
        .then((ev) => {
          if (!ctrl.signal.aborted) setSandboxEval(ev);
        })
        .catch(() => undefined);
    },
    [depth],
  );

  const handlePieceDrop = useCallback(
    (sourceSquare: string, targetSquare: string | null): boolean => {
      if (!targetSquare) return false;
      const board = new Chess(currentBoardFen);
      try {
        const move = board.move({
          from: sourceSquare,
          to: targetSquare,
          promotion: 'q',
        });
        if (!move) return false;
        const nextFen = board.fen();
        setIsPlaying(false);
        setSandboxFen(nextFen);
        setSandboxEval(null);
        evaluateSandboxFen(nextFen);
        return true;
      } catch {
        return false;
      }
    },
    [currentBoardFen, evaluateSandboxFen],
  );

  const handlePreviewBestMove = useCallback(
    (move: ReviewedMove) => {
      const uci = move.evalBefore.bestMoveUci;
      if (!uci || uci.length < 4) return;
      const board = new Chess(move.fenBefore);
      try {
        board.move({
          from: uci.slice(0, 2),
          to: uci.slice(2, 4),
          promotion: uci[4],
        });
        const nextFen = board.fen();
        setIsPlaying(false);
        setSandboxFen(nextFen);
        setSandboxEval(null);
        evaluateSandboxFen(nextFen);
      } catch {
        // ignore invalid move
      }
    },
    [evaluateSandboxFen],
  );

  const activeReviewedMove =
    currentPly > 0 ? reviewedMoves[currentPly - 1] : undefined;
  const activeParsedPly = currentPly > 0 ? plies[currentPly - 1] : undefined;
  const currentEval =
    currentPly === 0
      ? startEval
      : activeReviewedMove?.evalAfter ?? null;

  let whiteClock: string | undefined;
  let blackClock: string | undefined;
  for (let i = Math.min(currentPly, plies.length) - 1; i >= 0; i--) {
    const p = plies[i];
    if (p.color === 'w' && !whiteClock && p.clock) whiteClock = p.clock;
    if (p.color === 'b' && !blackClock && p.clock) blackClock = p.clock;
    if (whiteClock && blackClock) break;
  }

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand">
          <span className="brand-icon" aria-hidden="true">
            <Crown size={20} />
          </span>
          <div>
            <h1 className="brand-title">RookReview</h1>
            <span className="brand-sub">Free Stockfish 19 Game Review</span>
          </div>
        </div>

        <div className="header-actions">
          {selectedGame && (
            <button
              type="button"
              className="btn btn--secondary btn--sm"
              onClick={() => setShowPicker((prev) => !prev)}
            >
              {showPicker ? (
                <span>Back to Review</span>
              ) : (
                <>
                  <ArrowLeft size={15} aria-hidden="true" />
                  <span>Games / Import</span>
                </>
              )}
            </button>
          )}

          <div className="depth-picker">
            <label htmlFor="engine-depth" className="depth-label">
              Depth
            </label>
            <select
              id="engine-depth"
              value={depth}
              onChange={(e) => handleDepthChange(Number(e.target.value))}
              className="depth-select"
            >
              <option value={10}>Fast (d=10)</option>
              <option value={13}>Balanced (d=13)</option>
              <option value={16}>Deep (d=16)</option>
            </select>
          </div>

          <button
            type="button"
            className="btn btn--ghost btn--icon"
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          >
            {theme === 'dark' ? (
              <Sun size={18} aria-hidden="true" />
            ) : (
              <Moon size={18} aria-hidden="true" />
            )}
          </button>
        </div>
      </header>

      <main className="app-main">
        {analysisError && (
          <div className="error-banner" role="alert">
            {analysisError}
          </div>
        )}

        {/* Keep ImportPanel mounted so fetched game list is preserved when switching games */}
        <div hidden={!showPicker && Boolean(selectedGame)}>
          <ImportPanel
            onSelectGame={handleSelectGame}
            selectedGameId={selectedGame?.id}
          />
        </div>

        {selectedGame && !showPicker && (
          <div className="review-workspace">
            <ReviewBoard
              game={selectedGame}
              fen={currentBoardFen}
              orientation={orientation}
              activeMove={activeReviewedMove}
              currentEval={currentEval}
              isCheckmate={Boolean(activeParsedPly?.isCheckmate)}
              winnerColor={activeParsedPly?.color}
              currentPly={currentPly}
              totalPlies={plies.length}
              isPlaying={isPlaying}
              showBestArrow={showBestArrow}
              isSandbox={Boolean(sandboxFen)}
              sandboxEval={sandboxEval}
              whiteClock={whiteClock}
              blackClock={blackClock}
              onStep={handleStep}
              onTogglePlay={() => {
                if (!isPlaying && currentPly >= plies.length) {
                  setCurrentPly(0);
                }
                setIsPlaying((p) => !p);
              }}
              onFlip={() =>
                setOrientation((o) => (o === 'white' ? 'black' : 'white'))
              }
              onToggleBestArrow={() => setShowBestArrow((s) => !s)}
              onPieceDrop={handlePieceDrop}
              onExitSandbox={() => {
                setSandboxFen(null);
                setSandboxEval(null);
              }}
            />

            <ReviewSidebar
              game={selectedGame}
              moves={reviewedMoves}
              summary={summary}
              currentPly={currentPly}
              isAnalyzing={isAnalyzing}
              progressCurrent={progressCurrent}
              progressTotal={plies.length}
              onSelectPly={(ply) => {
                setIsPlaying(false);
                handleStep(ply);
              }}
              onPreviewBestMove={handlePreviewBestMove}
            />
          </div>
        )}
      </main>
    </div>
  );
}

export default App;
