import { Chess } from 'chess.js';
import type { EngineEval } from '../types/chess';

interface ParsedInfoLine {
  depth: number;
  multipv: number;
  cp: number | null;
  mate: number | null;
  pv: string[];
  isBound: boolean;
}

function parseInfoLine(line: string): ParsedInfoLine | null {
  if (!line.startsWith('info ')) return null;
  const scoreMatch = line.match(/\bscore (cp|mate) (-?\d+)/);
  const pvMatch = line.match(/\bpv (.+)$/);
  if (!scoreMatch || !pvMatch) return null;

  const depthMatch = line.match(/\bdepth (\d+)/);
  const multipvMatch = line.match(/\bmultipv (\d+)/);
  const isBound = /\b(upperbound|lowerbound)\b/.test(line);

  const kind = scoreMatch[1];
  const rawVal = parseInt(scoreMatch[2], 10);

  return {
    depth: depthMatch ? parseInt(depthMatch[1], 10) : 0,
    multipv: multipvMatch ? parseInt(multipvMatch[1], 10) : 1,
    cp: kind === 'cp' ? rawVal : null,
    mate: kind === 'mate' ? rawVal : null,
    pv: pvMatch[1].trim().split(/\s+/),
    isBound,
  };
}

function uciListToSan(fen: string, uciMoves: string[], maxMoves = 5): string[] {
  const chess = new Chess(fen);
  const sanMoves: string[] = [];
  for (const uci of uciMoves.slice(0, maxMoves)) {
    if (uci.length < 4) break;
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    const promotion = uci.length > 4 ? uci[4] : undefined;
    try {
      const moved = chess.move({ from, to, promotion });
      if (!moved) break;
      sanMoves.push(moved.san);
    } catch {
      break;
    }
  }
  return sanMoves;
}

class StockfishEngineService {
  private worker: Worker | null = null;
  private initPromise: Promise<void> | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private messageListeners = new Set<(line: string) => void>();

  private ensureWorker(): Promise<void> {
    if (this.initPromise) return this.initPromise;

    this.initPromise = new Promise<void>((resolve, reject) => {
      try {
        const worker = new Worker(
          `${import.meta.env.BASE_URL}stockfish/stockfish-19-lite-single.js`,
        );
        this.worker = worker;

        let uciReady = false;
        const timeoutId = window.setTimeout(() => {
          if (!uciReady) {
            reject(new Error('Stockfish engine timed out while initializing.'));
          }
        }, 20000);

        const onInitMsg = (ev: MessageEvent<string>) => {
          const line = typeof ev.data === 'string' ? ev.data : String(ev.data);
          if (line === 'uciok') {
            worker.postMessage('setoption name MultiPV value 2');
            worker.postMessage('setoption name Hash value 32');
            worker.postMessage('isready');
          } else if (line === 'readyok') {
            uciReady = true;
            window.clearTimeout(timeoutId);
            worker.removeEventListener('message', onInitMsg);
            worker.addEventListener('message', (e: MessageEvent<string>) => {
              const msg = typeof e.data === 'string' ? e.data : String(e.data);
              for (const listener of this.messageListeners) {
                listener(msg);
              }
            });
            resolve();
          }
        };

        worker.addEventListener('message', onInitMsg);
        worker.addEventListener('error', (err) => {
          window.clearTimeout(timeoutId);
          reject(new Error(`Stockfish worker error: ${err.message}`));
        });

        worker.postMessage('uci');
      } catch (err) {
        reject(err instanceof Error ? err : new Error('Failed to start Stockfish worker.'));
      }
    });

    return this.initPromise;
  }

  public async warmup(): Promise<void> {
    await this.ensureWorker();
  }

  public evaluatePosition(
    fen: string,
    depth = 14,
    signal?: AbortSignal,
  ): Promise<EngineEval> {
    const task = async (): Promise<EngineEval> => {
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }

      const chess = new Chess(fen);
      const turn = chess.turn(); // 'w' | 'b'

      // Handle terminal positions without spinning the engine
      if (chess.isCheckmate()) {
        // Side to move is checkmated, so the opposite side won
        return {
          cp: turn === 'w' ? -10000 : 10000,
          mate: turn === 'w' ? -1 : 1,
          bestMoveUci: '',
          bestMoveSan: '',
          pvUci: [],
          pvSan: [],
          depth,
        };
      }
      if (chess.isStalemate() || chess.isDraw()) {
        return {
          cp: 0,
          mate: null,
          bestMoveUci: '',
          bestMoveSan: '',
          pvUci: [],
          pvSan: [],
          depth,
        };
      }

      await this.ensureWorker();
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }

      const worker = this.worker!;

      return new Promise<EngineEval>((resolve, reject) => {
        let pv1: ParsedInfoLine | null = null;
        let pv2: ParsedInfoLine | null = null;
        let finished = false;

        const cleanup = () => {
          this.messageListeners.delete(onLine);
          signal?.removeEventListener('abort', onAbort);
        };

        const onAbort = () => {
          if (finished) return;
          finished = true;
          worker.postMessage('stop');
          cleanup();
          reject(new DOMException('Aborted', 'AbortError'));
        };

        const onLine = (line: string) => {
          if (finished) return;

          if (line.startsWith('info ')) {
            const parsed = parseInfoLine(line);
            if (!parsed) return;
            if (parsed.multipv === 1) {
              if (!pv1 || parsed.depth >= pv1.depth || (!parsed.isBound && pv1.isBound)) {
                pv1 = parsed;
              }
            } else if (parsed.multipv === 2) {
              if (!pv2 || parsed.depth >= pv2.depth || (!parsed.isBound && pv2.isBound)) {
                pv2 = parsed;
              }
            }
          } else if (line.startsWith('bestmove ')) {
            finished = true;
            cleanup();

            const parts = line.split(/\s+/);
            const rawBest = parts[1] && parts[1] !== '(none)' ? parts[1] : '';
            const pvUci = pv1?.pv?.length ? pv1.pv : rawBest ? [rawBest] : [];
            const pvSan = uciListToSan(fen, pvUci, 6);
            const bestMoveUci = rawBest || pvUci[0] || '';
            const bestMoveSan =
              pvSan[0] ?? (bestMoveUci ? uciListToSan(fen, [bestMoveUci], 1)[0] ?? bestMoveUci : '');

            const flip = turn === 'b' ? -1 : 1;
            const normalizeVal = (v: number | null | undefined) =>
              v === null || v === undefined ? null : v * flip;

            resolve({
              cp: normalizeVal(pv1?.cp),
              mate: normalizeVal(pv1?.mate),
              bestMoveUci,
              bestMoveSan,
              pvUci,
              pvSan,
              secondBestCp: normalizeVal(pv2?.cp),
              secondBestMate: normalizeVal(pv2?.mate),
              depth: pv1?.depth ?? depth,
            });
          }
        };

        signal?.addEventListener('abort', onAbort, { once: true });
        this.messageListeners.add(onLine);

        worker.postMessage(`position fen ${fen}`);
        worker.postMessage(`go depth ${depth}`);
      });
    };

    const next = this.queue.then(task, task);
    this.queue = next.catch(() => undefined);
    return next;
  }

  public newGame(): void {
    if (this.worker) {
      this.worker.postMessage('ucinewgame');
    }
  }
}

export const stockfishEngine = new StockfishEngineService();
