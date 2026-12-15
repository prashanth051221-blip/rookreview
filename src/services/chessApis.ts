import { Chess } from 'chess.js';
import type { ImportedGame } from '../types/chess';

interface ChessComArchiveGame {
  url: string;
  pgn?: string;
  time_control: string;
  end_time: number;
  rated: boolean;
  time_class?: string;
  rules?: string;
  eco?: string;
  white: { username: string; rating?: number; result?: string };
  black: { username: string; rating?: number; result?: string };
}

interface LichessNdjsonGame {
  id: string;
  rated?: boolean;
  variant?: string;
  speed?: string;
  perf?: string;
  createdAt?: number;
  lastMoveAt?: number;
  status?: string;
  winner?: 'white' | 'black';
  pgn?: string;
  clock?: { initial?: number; increment?: number };
  opening?: { eco?: string; name?: string; ply?: number };
  players?: {
    white?: { user?: { name?: string; id?: string }; rating?: number };
    black?: { user?: { name?: string; id?: string }; rating?: number };
  };
}

function formatOpeningFromUrl(url?: string): string | undefined {
  if (!url) return undefined;
  try {
    const slug = url.split('/openings/')[1];
    if (!slug) return undefined;
    const cleanedSlug = decodeURIComponent(slug)
      // Remove Chess.com trailing move notation like -1...e5, -2.Nf3-d5, ...e5
      .replace(/-\d+(?:\.\.\.|\.).*$/, '')
      .replace(/\.\.\..*$/, '');
    return cleanedSlug.replace(/-/g, ' ').trim() || undefined;
  } catch {
    return undefined;
  }
}

function extractPgnTag(pgn: string, tag: string): string | undefined {
  const match = pgn.match(new RegExp(`\\[${tag}\\s+"([^"]+)"\\]`));
  return match?.[1];
}

function formatLichessTermination(
  status?: string,
  winner?: 'white' | 'black',
): string | undefined {
  if (!status) return undefined;
  const winnerLabel = winner === 'white' ? 'White' : winner === 'black' ? 'Black' : '';
  switch (status) {
    case 'mate':
      return winnerLabel ? `${winnerLabel} won by checkmate` : 'Checkmate';
    case 'resign':
      return winnerLabel ? `${winnerLabel} won by resignation` : 'Resignation';
    case 'outoftime':
      return winnerLabel ? `${winnerLabel} won on time` : 'Time forfeit';
    case 'stalemate':
      return 'Draw by stalemate';
    case 'repetition':
      return 'Draw by threefold repetition';
    case 'insufficientMaterial':
      return 'Draw by insufficient material';
    case 'draw':
      return 'Game drawn';
    default:
      return undefined;
  }
}

function mapChessComResult(
  whiteResult?: string,
  blackResult?: string,
): ImportedGame['result'] {
  if (whiteResult === 'win') return '1-0';
  if (blackResult === 'win') return '0-1';
  const drawResults = new Set([
    'agreed',
    'repetition',
    'stalemate',
    'insufficient',
    '50move',
    'timevsinsufficient',
  ]);
  if (
    (whiteResult && drawResults.has(whiteResult)) ||
    (blackResult && drawResults.has(blackResult))
  ) {
    return '1/2-1/2';
  }
  return '*';
}

function normalizeTimeClass(raw?: string): ImportedGame['timeClass'] {
  switch (raw) {
    case 'bullet':
    case 'blitz':
    case 'rapid':
    case 'classical':
    case 'daily':
      return raw;
    case 'correspondence':
      return 'daily';
    default:
      return 'unknown';
  }
}

function formatTimeControl(raw: string): string {
  if (!raw) return '—';
  if (raw.includes('/')) {
    const parts = raw.split('/');
    const days = Math.round(Number(parts[1]) / 86400);
    return days > 0 ? `${days}d` : 'Daily';
  }
  const [baseStr, incStr] = raw.split('+');
  const baseSec = Number(baseStr);
  if (Number.isNaN(baseSec)) return raw;
  const mins = baseSec >= 60 ? `${Math.round(baseSec / 60)}` : `${baseSec}s`;
  return incStr && Number(incStr) > 0 ? `${mins}+${incStr}` : `${mins} min`;
}

export interface ChessComPageResult {
  games: ImportedGame[];
  archives: string[];
  nextArchiveIndex: number;
  hasMore: boolean;
}

export async function fetchChessComArchives(username: string): Promise<string[]> {
  const clean = username.trim().toLowerCase();
  if (!clean) throw new Error('Please enter a Chess.com username.');

  const archivesRes = await fetch(
    `https://api.chess.com/pub/player/${encodeURIComponent(clean)}/games/archives`,
  );

  if (archivesRes.status === 404) {
    throw new Error(`Chess.com player "${username.trim()}" was not found.`);
  }
  if (archivesRes.status === 429) {
    throw new Error('Chess.com rate limit reached. Please wait a few seconds and try again.');
  }
  if (!archivesRes.ok) {
    throw new Error(`Chess.com API error (${archivesRes.status}).`);
  }

  const archivesData = (await archivesRes.json()) as { archives?: string[] };
  return (archivesData.archives ?? []).slice().reverse();
}

export async function fetchChessComGamesPage(
  username: string,
  archives: string[],
  startIndex = 0,
  limit = 40,
): Promise<ChessComPageResult> {
  const clean = username.trim().toLowerCase();
  const collected: ImportedGame[] = [];
  let idx = startIndex;

  while (idx < archives.length && collected.length < limit) {
    const archiveUrl = archives[idx];
    idx++;
    const monthRes = await fetch(archiveUrl);
    if (!monthRes.ok) continue;

    const monthData = (await monthRes.json()) as { games?: ChessComArchiveGame[] };
    const games = (monthData.games ?? []).slice().reverse();

    for (const g of games) {
      if (g.rules && g.rules !== 'chess') continue;
      if (!g.pgn) continue;

      const whiteName = g.white?.username ?? 'White';
      const blackName = g.black?.username ?? 'Black';
      const userColor =
        whiteName.toLowerCase() === clean
          ? 'w'
          : blackName.toLowerCase() === clean
            ? 'b'
            : undefined;

      collected.push({
        id: `chesscom-${g.url.split('/').pop() ?? g.end_time}`,
        platform: 'chesscom',
        url: g.url,
        pgn: g.pgn,
        white: { username: whiteName, rating: g.white?.rating },
        black: { username: blackName, rating: g.black?.rating },
        result: mapChessComResult(g.white?.result, g.black?.result),
        timeControl: formatTimeControl(g.time_control),
        timeClass: normalizeTimeClass(g.time_class),
        endTime: (g.end_time ?? 0) * 1000,
        openingName: formatOpeningFromUrl(g.eco),
        termination: extractPgnTag(g.pgn, 'Termination'),
        userColor,
      });
    }
  }

  return {
    games: collected,
    archives,
    nextArchiveIndex: idx,
    hasMore: idx < archives.length,
  };
}

export async function fetchChessComGames(
  username: string,
  limit = 35,
): Promise<ImportedGame[]> {
  const archives = await fetchChessComArchives(username);
  if (archives.length === 0) return [];
  const page = await fetchChessComGamesPage(username, archives, 0, limit);
  return page.games.slice(0, limit);
}

export async function fetchLichessGames(
  username: string,
  limit = 30,
): Promise<ImportedGame[]> {
  const clean = username.trim();
  if (!clean) throw new Error('Please enter a Lichess username.');

  const url = `https://lichess.org/api/games/user/${encodeURIComponent(
    clean,
  )}?max=${limit}&pgnInJson=true&opening=true&clocks=true`;

  const res = await fetch(url, {
    headers: {
      Accept: 'application/x-ndjson',
    },
  });

  if (res.status === 404) {
    throw new Error(`Lichess player "${clean}" was not found.`);
  }
  if (res.status === 429) {
    throw new Error('Lichess rate limit reached. Please wait a moment and try again.');
  }
  if (!res.ok) {
    throw new Error(`Lichess API error (${res.status}).`);
  }

  const text = await res.text();
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  const cleanLower = clean.toLowerCase();
  const games: ImportedGame[] = [];

  for (const line of lines) {
    let g: LichessNdjsonGame;
    try {
      g = JSON.parse(line) as LichessNdjsonGame;
    } catch {
      continue;
    }

    if (g.variant && g.variant !== 'standard') continue;
    if (!g.pgn) continue;

    const whiteName = g.players?.white?.user?.name ?? 'Anonymous';
    const blackName = g.players?.black?.user?.name ?? 'Anonymous';
    const userColor =
      whiteName.toLowerCase() === cleanLower
        ? 'w'
        : blackName.toLowerCase() === cleanLower
          ? 'b'
          : undefined;

    let result: ImportedGame['result'] = '*';
    if (g.winner === 'white') result = '1-0';
    else if (g.winner === 'black') result = '0-1';
    else if (
      g.status &&
      ['draw', 'stalemate', 'repetition', 'insufficientMaterial', '50moves'].includes(
        g.status,
      )
    ) {
      result = '1/2-1/2';
    }

    const tc =
      g.clock?.initial !== undefined
        ? formatTimeControl(`${g.clock.initial}+${g.clock.increment ?? 0}`)
        : '—';

    games.push({
      id: `lichess-${g.id}`,
      platform: 'lichess',
      url: `https://lichess.org/${g.id}`,
      pgn: g.pgn,
      white: { username: whiteName, rating: g.players?.white?.rating },
      black: { username: blackName, rating: g.players?.black?.rating },
      result,
      timeControl: tc,
      timeClass: normalizeTimeClass(g.speed ?? g.perf),
      endTime: g.lastMoveAt ?? g.createdAt ?? Date.now(),
      openingName: g.opening?.name,
      termination: formatLichessTermination(g.status, g.winner),
      userColor,
    });
  }

  return games;
}

export function parseRawPgn(pgnText: string): ImportedGame {
  const trimmed = pgnText.trim();
  if (!trimmed) {
    throw new Error('Please paste a PGN or move list to analyze.');
  }

  const chess = new Chess();
  try {
    chess.loadPgn(trimmed);
  } catch {
    throw new Error('Could not parse that PGN. Check that the moves are valid standard notation.');
  }

  if (chess.history().length === 0) {
    throw new Error('No valid chess moves were found in the pasted PGN.');
  }

  const headers = chess.header();
  const whiteName = headers.White && headers.White !== '?' ? headers.White : 'White';
  const blackName = headers.Black && headers.Black !== '?' ? headers.Black : 'Black';
  const whiteRating = headers.WhiteElo ? Number(headers.WhiteElo) : undefined;
  const blackRating = headers.BlackElo ? Number(headers.BlackElo) : undefined;
  const rawResult = headers.Result;
  const result: ImportedGame['result'] =
    rawResult === '1-0' || rawResult === '0-1' || rawResult === '1/2-1/2'
      ? rawResult
      : '*';

  return {
    id: `pgn-${Date.now()}`,
    platform: 'pgn',
    pgn: trimmed,
    white: {
      username: whiteName,
      rating: Number.isFinite(whiteRating) ? whiteRating : undefined,
    },
    black: {
      username: blackName,
      rating: Number.isFinite(blackRating) ? blackRating : undefined,
    },
    result,
    timeControl: headers.TimeControl ? formatTimeControl(headers.TimeControl) : 'Custom',
    timeClass: 'unknown',
    endTime: Date.now(),
    openingName:
      headers.Opening ??
      formatOpeningFromUrl(headers.ECOUrl ?? undefined) ??
      (headers.ECO ? `ECO ${headers.ECO}` : undefined),
    termination: headers.Termination ?? undefined,
  };
}

export const SAMPLE_GAME_PGN = `[Event "Paris Opera Game (Sample Review)"]
[Site "Paris, France"]
[White "Paul Morphy"]
[Black "Duke Karl / Count Isouard"]
[WhiteElo "2600"]
[BlackElo "1800"]
[Result "1-0"]
[Opening "Philidor Defense"]

1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0`;
