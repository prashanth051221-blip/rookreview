import { Chess, type PieceSymbol } from 'chess.js';
import type {
  ClassificationCounts,
  EngineEval,
  GameReviewSummary,
  MoveClassification,
  ReviewedMove,
} from '../types/chess';

const PIECE_VALUES: Record<PieceSymbol, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

const COMMON_BOOK_FENS = new Set<string>([
  // Starting & 1st moves
  'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq -',
  'rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR b KQkq -',
  'rnbqkbnr/pppppppp/8/8/2P5/8/PP1PPPPP/RNBQKBNR b KQkq -',
  'rnbqkbnr/pppppppp/8/8/8/5N2/PPPPPPPP/RNBQKB1R b KQkq -',
  // Responses to 1.e4
  'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq -',
  'rnbqkbnr/pp1ppppp/8/2p5/4P3/8/PPPP1PPP/RNBQKBNR w KQkq -',
  'rnbqkbnr/pppp1ppp/4p3/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq -',
  'rnbqkbnr/pp1ppppp/2p5/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq -',
  'rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq -',
  // 2.Nf3 & responses
  'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq -',
  'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq -',
  'rnbqkb1r/pppp1ppp/5n2/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq -',
  'rnbqkbnr/ppp2ppp/3p4/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq -',
  // Ruy Lopez / Italian / Scotch / Sicilian
  'r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq -',
  'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq -',
  'r1bqkbnr/pppp1ppp/2n5/4p3/3PP3/5N2/PPP2PPP/RNBQKB1R b KQkq -',
  'rnbqkbnr/pp1ppppp/8/2p5/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq -',
  'rnbqkbnr/pp2pppp/3p4/2p5/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq -',
  'r1bqkbnr/pp1ppppp/2n5/2p5/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq -',
  // Responses to 1.d4
  'rnbqkbnr/ppp1pppp/8/3p4/3P4/8/PPP1PPPP/RNBQKBNR w KQkq -',
  'rnbqkb1r/pppppppp/5n2/8/3P4/8/PPP1PPPP/RNBQKBNR w KQkq -',
  'rnbqkbnr/ppp1pppp/8/3p4/2PP4/8/PP2PPPP/RNBQKBNR b KQkq -',
  'rnbqkbnr/ppp2ppp/4p3/3p4/2PP4/8/PP2PPPP/RNBQKBNR w KQkq -',
  'rnbqkbnr/pp2pppp/2p5/3p4/2PP4/8/PP2PPPP/RNBQKBNR w KQkq -',
  'rnbqkb1r/pppppp1p/5np1/8/2PP4/8/PP2PPPP/RNBQKBNR w KQkq -',
  'rnbqkbnr/ppp1pppp/8/3p4/3P1B2/8/PPP1PPPP/RN1QKBNR b KQkq -',
]);

function normalizeFenKey(fen: string): string {
  return fen.split(' ').slice(0, 4).join(' ');
}

export function evalToWhiteWinPct(cp: number | null, mate: number | null): number {
  if (mate !== null && mate !== 0) {
    return mate > 0 ? 100 : 0;
  }
  if (cp === null) return 50;
  const clamped = Math.max(-2500, Math.min(2500, cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamped)) - 1);
}

export function evalToMoverWinPct(
  ev: { cp: number | null; mate: number | null },
  color: 'w' | 'b',
): number {
  const whitePct = evalToWhiteWinPct(ev.cp, ev.mate);
  return color === 'w' ? whitePct : 100 - whitePct;
}

export function winLossToAccuracy(winPctLoss: number): number {
  if (winPctLoss <= 0.4) return 100;
  const raw = 103.1668 * Math.exp(-0.04354 * winPctLoss) - 3.1669;
  return Math.max(0, Math.min(100, raw));
}

export function formatEvalLabel(ev: { cp: number | null; mate: number | null }): string {
  if (ev.mate !== null && ev.mate !== 0) {
    return `${ev.mate > 0 ? '+' : '-'}M${Math.abs(ev.mate)}`;
  }
  if (ev.cp === null) return '0.0';
  const pawns = ev.cp / 100;
  if (Math.abs(pawns) < 0.05) return '0.0';
  return `${pawns > 0 ? '+' : ''}${pawns.toFixed(1)}`;
}

function getMaterialSum(chess: Chess, color: 'w' | 'b'): number {
  let sum = 0;
  for (const row of chess.board()) {
    for (const sq of row) {
      if (sq && sq.color === color) {
        sum += PIECE_VALUES[sq.type];
      }
    }
  }
  return sum;
}

function isTrivialFreeCapture(
  fenBefore: string,
  fenAfter: string,
  moveTo: string,
  moverColor: 'w' | 'b',
): boolean {
  const beforeBoard = new Chess(fenBefore);
  const captured = beforeBoard.get(moveTo as Parameters<Chess['get']>[0]);
  if (!captured || captured.type === 'p') return false;
  const oppColor = moverColor === 'w' ? 'b' : 'w';
  const afterBoard = new Chess(fenAfter);
  // If the captured non-pawn piece wasn't even defended (destination square is safe), it's a free capture
  return !afterBoard.isAttacked(moveTo as Parameters<Chess['isAttacked']>[0], oppColor);
}

function isBrilliantMove(params: {
  fenBefore: string;
  fenAfter: string;
  moveFrom: string;
  moveTo: string;
  color: 'w' | 'b';
  evalAfter: EngineEval;
  winPctBefore: number;
  winPctAfter: number;
  winPctLoss: number;
  isCheckmate: boolean;
}): boolean {
  const {
    fenBefore,
    fenAfter,
    moveFrom,
    moveTo,
    color,
    evalAfter,
    winPctBefore,
    winPctAfter,
    winPctLoss,
    isCheckmate,
  } = params;

  if (isCheckmate) return false;
  if (winPctLoss > 2.2) return false;
  if (winPctBefore >= 86) return false; // already completely winning
  if (winPctAfter < 50) return false; // must keep at least equal/winning chances

  const beforeBoard = new Chess(fenBefore);
  // Forced single legal move is never Brilliant
  if (beforeBoard.moves().length <= 1) return false;

  // Skip if mover is already massively up in material (+4 or more)
  const oppColor = color === 'w' ? 'b' : 'w';
  if (getMaterialSum(beforeBoard, color) - getMaterialSum(beforeBoard, oppColor) >= 4) {
    return false;
  }

  const movedPiece = beforeBoard.get(moveFrom as Parameters<Chess['get']>[0]);
  if (!movedPiece || movedPiece.type === 'p' || movedPiece.type === 'k') {
    return false;
  }

  const capturedPiece = beforeBoard.get(moveTo as Parameters<Chess['get']>[0]);
  const capturedVal = capturedPiece ? PIECE_VALUES[capturedPiece.type] : 0;
  const movedVal = PIECE_VALUES[movedPiece.type];

  const afterBoard = new Chess(fenAfter);
  const targetIsAttacked = afterBoard.isAttacked(
    moveTo as Parameters<Chess['isAttacked']>[0],
    oppColor,
  );

  // Genuine sacrifice onto an attacked square where moved piece is worth >= 2 pts more than captured piece
  const bestReplyUci = evalAfter.pvUci[0] ?? '';
  const replyCapturesMovedPiece =
    targetIsAttacked &&
    movedVal - capturedVal >= 2 &&
    bestReplyUci.length >= 4 &&
    bestReplyUci.slice(2, 4) === moveTo;

  if (replyCapturesMovedPiece) return true;

  // Or leaves a minor/major piece hanging for a genuine tactical sacrifice (opponent's best reply wins >= 3 pts)
  if (bestReplyUci.length >= 4) {
    const netBefore =
      getMaterialSum(afterBoard, color) - getMaterialSum(afterBoard, oppColor);

    try {
      const replyMove = afterBoard.move({
        from: bestReplyUci.slice(0, 2),
        to: bestReplyUci.slice(2, 4),
        promotion: bestReplyUci[4],
      });
      if (replyMove?.captured) {
        const netAfter =
          getMaterialSum(afterBoard, color) - getMaterialSum(afterBoard, oppColor);
        if (netBefore - netAfter >= 3) {
          return true;
        }
      }
    } catch {
      // ignore invalid PV
    }
  }

  return false;
}

function buildCoachNote(params: {
  classification: MoveClassification;
  san: string;
  uci: string;
  color: 'w' | 'b';
  evalBefore: EngineEval;
  evalAfter: EngineEval;
  isCapture: boolean;
  isCheck: boolean;
  isCheckmate: boolean;
  openingName?: string;
}): string {
  const {
    classification,
    san,
    color,
    evalBefore,
    evalAfter,
    isCheckmate,
    openingName,
  } = params;

  const moverLabel = color === 'w' ? 'White' : 'Black';
  const oppLabel = color === 'w' ? 'Black' : 'White';
  const bestAlt = evalBefore.bestMoveSan;
  const oppReply = evalAfter.pvSan[0];

  if (isCheckmate) {
    return `${san} delivers checkmate! Game over.`;
  }

  switch (classification) {
    case 'book':
      return openingName
        ? `${san} is standard opening theory (${openingName}).`
        : `${san} follows standard opening theory.`;

    case 'brilliant':
      return `Brilliant sacrifice! ${san} gives up material while keeping a strong edge${
        evalAfter.mate ? ` (leading to mate in ${Math.abs(evalAfter.mate)})` : ''
      }.`;

    case 'great':
      return `Great move! ${san} was the only move to hold the advantage${
        oppReply ? `, keeping pressure even after ${oppReply}` : ''
      }.`;

    case 'best':
      return `${san} is the engine's top choice in this position.`;

    case 'excellent':
      return `${san} is a very strong move${
        bestAlt && bestAlt !== san ? ` (${bestAlt} was marginally sharper)` : ''
      }.`;

    case 'good':
      return `${san} is playable, though ${bestAlt || 'another continuation'} offered slightly more.`;

    case 'inaccuracy':
      return `Inaccuracy. ${bestAlt ? `${bestAlt} was better` : 'A stronger move was available'}${
        oppReply ? `; ${oppLabel} can respond with ${oppReply}` : ''
      }.`;

    case 'mistake': {
      if (evalAfter.mate !== null && Math.sign(evalAfter.mate) !== (color === 'w' ? 1 : -1)) {
        return `Mistake — ${san} walks into a forced mate in ${Math.abs(evalAfter.mate)}. ${
          bestAlt ? `${bestAlt} was needed.` : ''
        }`;
      }
      return `Mistake by ${moverLabel}. ${bestAlt ? `${bestAlt} was much stronger` : 'Gives away significant advantage'}${
        oppReply ? `, as ${oppLabel} now has ${oppReply}` : ''
      }.`;
    }

    case 'miss': {
      if (evalBefore.mate !== null && Math.sign(evalBefore.mate) === (color === 'w' ? 1 : -1)) {
        return `Missed win! ${moverLabel} had a forced mate in ${Math.abs(
          evalBefore.mate,
        )} starting with ${bestAlt}.`;
      }
      return `Missed opportunity! ${bestAlt ? `${bestAlt} would have punished the opponent's last move.` : 'A winning tactic was missed.'}`;
    }

    case 'blunder': {
      if (evalBefore.mate !== null && Math.sign(evalBefore.mate) === (color === 'w' ? 1 : -1)) {
        return `Blunder! ${san} throws away a forced mate — ${bestAlt} was winning on the spot.`;
      }
      if (evalAfter.mate !== null && Math.sign(evalAfter.mate) !== (color === 'w' ? 1 : -1)) {
        return `Blunder! ${san} allows forced checkmate in ${Math.abs(evalAfter.mate)}${
          oppReply ? ` starting with ${oppReply}` : ''
        }.`;
      }
      return `Blunder! ${san} drops serious material or position${
        oppReply ? ` after ${oppReply}` : ''
      }. ${bestAlt ? `${bestAlt} was best.` : ''}`;
    }
  }
}

export function classifyMove(params: {
  ply: number;
  san: string;
  uci: string;
  from: string;
  to: string;
  color: 'w' | 'b';
  fenBefore: string;
  fenAfter: string;
  evalBefore: EngineEval;
  evalAfter: EngineEval;
  prevMove?: ReviewedMove;
  isCapture: boolean;
  isCheck: boolean;
  isCheckmate: boolean;
  openingName?: string;
}): Omit<ReviewedMove, 'moveNumber'> {
  const {
    ply,
    san,
    uci,
    from,
    to,
    color,
    fenBefore,
    fenAfter,
    evalBefore,
    evalAfter,
    prevMove,
    isCapture,
    isCheck,
    isCheckmate,
    openingName,
  } = params;

  const winPctBefore = evalToMoverWinPct(evalBefore, color);
  const winPctAfter = isCheckmate ? 100 : evalToMoverWinPct(evalAfter, color);
  const winPctLoss = Math.max(0, winPctBefore - winPctAfter);
  const accuracy = isCheckmate ? 100 : winLossToAccuracy(winPctLoss);

  let classification: MoveClassification;

  const isBookPosition =
    ply <= 10 &&
    COMMON_BOOK_FENS.has(normalizeFenKey(fenAfter)) &&
    winPctLoss <= 3.0;

  if (isBookPosition) {
    classification = 'book';
  } else if (isCheckmate || (uci === evalBefore.bestMoveUci && winPctLoss <= 2.5)) {
    // Top engine move: check if Brilliant or Great!
    if (
      isBrilliantMove({
        fenBefore,
        fenAfter,
        moveFrom: from,
        moveTo: to,
        color,
        evalAfter,
        winPctBefore,
        winPctAfter,
        winPctLoss,
        isCheckmate,
      })
    ) {
      classification = 'brilliant';
    } else if (
      !isCheckmate &&
      evalBefore.secondBestCp !== undefined &&
      evalBefore.secondBestCp !== null &&
      winPctBefore >= 22 &&
      winPctBefore <= 85 &&
      winPctLoss <= 1.2 &&
      !isTrivialFreeCapture(fenBefore, fenAfter, to, color)
    ) {
      const secondWinPct = evalToMoverWinPct(
        { cp: evalBefore.secondBestCp, mate: evalBefore.secondBestMate ?? null },
        color,
      );
      const gap = winPctBefore - secondWinPct;
      classification = gap >= 15 ? 'great' : 'best';
    } else {
      classification = 'best';
    }
  } else if (
    isBrilliantMove({
      fenBefore,
      fenAfter,
      moveFrom: from,
      moveTo: to,
      color,
      evalAfter,
      winPctBefore,
      winPctAfter,
      winPctLoss,
      isCheckmate,
    })
  ) {
    classification = 'brilliant';
  } else if (winPctLoss <= 1.2) {
    classification = 'best';
  } else if (winPctLoss <= 3.2) {
    classification = 'excellent';
  } else if (winPctLoss <= 6.5) {
    classification = 'good';
  } else {
    // Check for "Miss" (opponent just blundered/erred, and mover had a winning chance >= 65% that dropped below 62%)
    const oppJustErred =
      prevMove !== undefined &&
      (prevMove.classification === 'blunder' ||
        prevMove.classification === 'mistake' ||
        prevMove.winPctLoss >= 10);

    const missedForcedMate =
      evalBefore.mate !== null &&
      Math.sign(evalBefore.mate) === (color === 'w' ? 1 : -1) &&
      evalAfter.mate === null &&
      winPctLoss >= 10;

    if ((oppJustErred && winPctBefore >= 65 && winPctAfter < 62) || missedForcedMate) {
      classification = 'miss';
    } else if (winPctLoss <= 12.0) {
      classification = 'inaccuracy';
    } else if (winPctLoss <= 22.0) {
      classification = 'mistake';
    } else {
      classification = 'blunder';
    }
  }

  const coachNote = buildCoachNote({
    classification,
    san,
    uci,
    color,
    evalBefore,
    evalAfter,
    isCapture,
    isCheck,
    isCheckmate,
    openingName,
  });

  return {
    ply,
    color,
    san,
    uci,
    from,
    to,
    fenBefore,
    fenAfter,
    evalBefore,
    evalAfter,
    winPctBefore,
    winPctAfter,
    winPctLoss,
    classification,
    accuracy,
    coachNote,
    isCapture,
    isCheck,
    isCheckmate,
  };
}

function emptyCounts(): ClassificationCounts {
  return {
    brilliant: 0,
    great: 0,
    best: 0,
    excellent: 0,
    good: 0,
    book: 0,
    inaccuracy: 0,
    mistake: 0,
    miss: 0,
    blunder: 0,
  };
}

function computeSideAccuracy(moves: ReviewedMove[]): number {
  if (moves.length === 0) return 100;

  let weightedSum = 0;
  let harmonicDenom = 0;
  let weightTotal = 0;
  let lossTotal = 0;

  for (const m of moves) {
    // Downweight garbage-time moves when the game is already completely decided
    const decidedPos = m.winPctBefore < 6 || m.winPctBefore > 94;
    const volatility = decidedPos
      ? 0.25
      : m.winPctBefore >= 20 && m.winPctBefore <= 80
        ? 1.45
        : 0.9;
    const errorWeight = m.winPctLoss >= 18 ? 1.5 : m.winPctLoss >= 8 ? 1.25 : 1.0;
    const w = volatility * errorWeight;

    weightedSum += m.accuracy * w;
    harmonicDenom += w / Math.max(8, m.accuracy);
    weightTotal += w;
    lossTotal += m.winPctLoss * w;
  }

  if (weightTotal <= 0) return 100;

  const weightedMean = weightedSum / weightTotal;
  const harmonicMean = weightTotal / harmonicDenom;
  const avgLoss = lossTotal / weightTotal;
  const blunderPenalty = Math.max(0, (avgLoss - 6) * 0.45);

  const combined = Math.max(
    0,
    Math.min(100, weightedMean * 0.55 + harmonicMean * 0.45 - blunderPenalty),
  );
  return Math.round(combined * 10) / 10;
}

function estimatePerformanceElo(accuracy: number, knownRating?: number): number {
  // Calibrated curve: 45%->400, 60%->650, 72%->950, 82%->1350, 90%->1850, 96%->2350
  const clamped = Math.max(35, Math.min(99, accuracy));
  const t = (clamped - 35) / 64;
  const rawPerf = 300 + Math.pow(t, 1.9) * 2300;
  if (knownRating && Number.isFinite(knownRating)) {
    const anchored = rawPerf * 0.4 + knownRating * 0.6;
    const bounded = Math.max(knownRating - 450, Math.min(knownRating + 450, anchored));
    return Math.max(200, Math.round(bounded / 50) * 50);
  }
  return Math.max(200, Math.round(rawPerf / 50) * 50);
}

export function buildGameReviewSummary(
  moves: ReviewedMove[],
  openingName: string,
  whiteRating?: number,
  blackRating?: number,
): GameReviewSummary {
  const whiteMoves = moves.filter((m) => m.color === 'w');
  const blackMoves = moves.filter((m) => m.color === 'b');

  const whiteCounts = emptyCounts();
  const blackCounts = emptyCounts();

  for (const m of whiteMoves) whiteCounts[m.classification]++;
  for (const m of blackMoves) blackCounts[m.classification]++;

  const whiteAccuracy = computeSideAccuracy(whiteMoves);
  const blackAccuracy = computeSideAccuracy(blackMoves);

  return {
    whiteAccuracy,
    blackAccuracy,
    whiteEstimatedElo: estimatePerformanceElo(whiteAccuracy, whiteRating),
    blackEstimatedElo: estimatePerformanceElo(blackAccuracy, blackRating),
    whiteCounts,
    blackCounts,
    moves,
    openingName,
  };
}

export const CLASSIFICATION_META: Record<
  MoveClassification,
  { label: string; symbol: string; color: string; bg: string }
> = {
  brilliant: { label: 'Brilliant', symbol: '!!', color: '#26c2a3', bg: 'rgba(38, 194, 163, 0.16)' },
  great: { label: 'Great', symbol: '!', color: '#5c8bb0', bg: 'rgba(92, 139, 176, 0.16)' },
  best: { label: 'Best', symbol: '★', color: '#81b64c', bg: 'rgba(129, 182, 76, 0.16)' },
  excellent: { label: 'Excellent', symbol: '✓', color: '#96bc4b', bg: 'rgba(150, 188, 75, 0.16)' },
  good: { label: 'Good', symbol: '•', color: '#95af8a', bg: 'rgba(149, 175, 138, 0.16)' },
  book: { label: 'Book', symbol: '📖', color: '#a88865', bg: 'rgba(168, 136, 101, 0.16)' },
  inaccuracy: { label: 'Inaccuracy', symbol: '?!', color: '#f7c631', bg: 'rgba(247, 198, 49, 0.16)' },
  mistake: { label: 'Mistake', symbol: '?', color: '#e6912c', bg: 'rgba(230, 145, 44, 0.18)' },
  miss: { label: 'Miss', symbol: '×', color: '#ff7769', bg: 'rgba(255, 119, 105, 0.18)' },
  blunder: { label: 'Blunder', symbol: '??', color: '#ca3431', bg: 'rgba(202, 52, 49, 0.2)' },
};
