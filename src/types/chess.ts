export type Platform = 'chesscom' | 'lichess' | 'pgn';

export type MoveClassification =
  | 'book'
  | 'brilliant'
  | 'great'
  | 'best'
  | 'excellent'
  | 'good'
  | 'inaccuracy'
  | 'mistake'
  | 'miss'
  | 'blunder';

export interface PlayerInfo {
  username: string;
  rating?: number;
}

export interface ImportedGame {
  id: string;
  platform: Platform;
  url?: string;
  pgn: string;
  white: PlayerInfo;
  black: PlayerInfo;
  result: '1-0' | '0-1' | '1/2-1/2' | '*';
  timeControl: string;
  timeClass: 'bullet' | 'blitz' | 'rapid' | 'classical' | 'daily' | 'unknown';
  endTime: number; // unix ms
  openingName?: string;
  termination?: string;
  userColor?: 'w' | 'b';
}

export interface EngineEval {
  /** Centipawns from White's perspective (+ = White better, - = Black better) */
  cp: number | null;
  /** Mate in N from White's perspective (+ = White mates, - = Black mates) */
  mate: number | null;
  bestMoveUci: string;
  bestMoveSan: string;
  pvUci: string[];
  pvSan: string[];
  secondBestCp?: number | null;
  secondBestMate?: number | null;
  depth: number;
}

export interface ReviewedMove {
  ply: number; // 1-indexed
  moveNumber: number;
  color: 'w' | 'b';
  san: string;
  uci: string;
  from: string;
  to: string;
  fenBefore: string;
  fenAfter: string;
  evalBefore: EngineEval;
  evalAfter: EngineEval;
  /** Win probability [0, 100] from the mover's perspective before the move */
  winPctBefore: number;
  /** Win probability [0, 100] from the mover's perspective after the move */
  winPctAfter: number;
  /** Expected win percentage lost by playing this move (>= 0) */
  winPctLoss: number;
  classification: MoveClassification;
  accuracy: number;
  coachNote: string;
  isCapture: boolean;
  isCheck: boolean;
  isCheckmate: boolean;
  clock?: string;
}

export type ClassificationCounts = Record<MoveClassification, number>;

export interface GameReviewSummary {
  whiteAccuracy: number;
  blackAccuracy: number;
  whiteEstimatedElo: number;
  blackEstimatedElo: number;
  whiteCounts: ClassificationCounts;
  blackCounts: ClassificationCounts;
  moves: ReviewedMove[];
  openingName: string;
}
