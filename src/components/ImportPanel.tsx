import React, { useId, useState } from 'react';
import {
  Clock,
  FileText,
  Loader2,
  Search as SearchIcon,
  Sparkles,
  Trophy,
  User,
} from 'lucide-react';
import type { ImportedGame, Platform } from '../types/chess';
import {
  fetchChessComArchives,
  fetchChessComGamesPage,
  fetchLichessGames,
  parseRawPgn,
  SAMPLE_GAME_PGN,
} from '../services/chessApis';

interface ImportPanelProps {
  onSelectGame: (game: ImportedGame) => void;
  selectedGameId?: string;
}

type TimeFilter = 'all' | 'rapid' | 'blitz' | 'bullet' | 'daily';

const RECENT_USERS_KEY = 'rookreview_recent_users_v1';

interface SavedUser {
  platform: 'chesscom' | 'lichess';
  username: string;
}

function loadRecentUsers(): SavedUser[] {
  try {
    const raw = localStorage.getItem(RECENT_USERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 6) : [];
  } catch {
    return [];
  }
}

function saveRecentUser(entry: SavedUser): SavedUser[] {
  const existing = loadRecentUsers().filter(
    (u) =>
      !(
        u.platform === entry.platform &&
        u.username.toLowerCase() === entry.username.toLowerCase()
      ),
  );
  const updated = [entry, ...existing].slice(0, 6);
  try {
    localStorage.setItem(RECENT_USERS_KEY, JSON.stringify(updated));
  } catch {
    // ignore storage quota
  }
  return updated;
}

function formatRelativeDate(ms: number): string {
  if (!ms) return '';
  const diffDays = Math.floor((Date.now() - ms) / 86400000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays}d ago`;
  return new Date(ms).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}

function getGameOutcomeForUser(
  game: ImportedGame,
): { label: string; tone: 'win' | 'loss' | 'draw' | 'neutral' } {
  if (game.result === '1/2-1/2') return { label: 'Draw', tone: 'draw' };
  if (game.result === '*') return { label: '—', tone: 'neutral' };
  if (!game.userColor) {
    return { label: game.result, tone: 'neutral' };
  }
  const won =
    (game.userColor === 'w' && game.result === '1-0') ||
    (game.userColor === 'b' && game.result === '0-1');
  return won ? { label: 'Win', tone: 'win' } : { label: 'Loss', tone: 'loss' };
}

export const ImportPanel: React.FC<ImportPanelProps> = ({
  onSelectGame,
  selectedGameId,
}) => {
  const [platform, setPlatform] = useState<Platform>('chesscom');
  const [username, setUsername] = useState('');
  const [pgnText, setPgnText] = useState('');
  const [games, setGames] = useState<ImportedGame[]>([]);
  const [recentUsers, setRecentUsers] = useState<SavedUser[]>(loadRecentUsers);
  const [timeFilter, setTimeFilter] = useState<TimeFilter>('all');
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchedLabel, setSearchedLabel] = useState<string | null>(null);
  const [activeSearch, setActiveSearch] = useState<{
    platform: 'chesscom' | 'lichess';
    username: string;
  } | null>(null);
  const [chessComArchives, setChessComArchives] = useState<string[]>([]);
  const [nextArchiveIndex, setNextArchiveIndex] = useState(0);
  const [hasMoreGames, setHasMoreGames] = useState(false);

  const usernameInputId = useId();
  const usernameHelpId = useId();
  const pgnInputId = useId();

  const runUserSearch = async (
    targetPlatform: 'chesscom' | 'lichess',
    targetUser: string,
  ) => {
    const clean = targetUser.trim();
    if (!clean) {
      setError('Please enter a username.');
      return;
    }

    setLoading(true);
    setError(null);
    setTimeFilter('all');
    setChessComArchives([]);
    setNextArchiveIndex(0);
    setHasMoreGames(false);

    try {
      let fetched: ImportedGame[] = [];
      if (targetPlatform === 'chesscom') {
        const archives = await fetchChessComArchives(clean);
        if (archives.length > 0) {
          const page = await fetchChessComGamesPage(clean, archives, 0, 35);
          fetched = page.games;
          setChessComArchives(page.archives);
          setNextArchiveIndex(page.nextArchiveIndex);
          setHasMoreGames(page.hasMore);
        }
      } else {
        fetched = await fetchLichessGames(clean, 30);
        setHasMoreGames(fetched.length >= 30);
      }

      setGames(fetched);
      setActiveSearch({ platform: targetPlatform, username: clean });
      setSearchedLabel(
        `${clean} on ${targetPlatform === 'chesscom' ? 'Chess.com' : 'Lichess'}`,
      );
      setRecentUsers(saveRecentUser({ platform: targetPlatform, username: clean }));

      if (fetched.length === 0) {
        setError(`No recent standard chess games found for "${clean}".`);
      }
    } catch (err) {
      setGames([]);
      setError(err instanceof Error ? err.message : 'Failed to fetch games.');
    } finally {
      setLoading(false);
    }
  };

  const handleLoadOlder = async () => {
    if (!activeSearch || loadingMore) return;
    setLoadingMore(true);
    setError(null);

    try {
      if (activeSearch.platform === 'chesscom') {
        const page = await fetchChessComGamesPage(
          activeSearch.username,
          chessComArchives,
          nextArchiveIndex,
          35,
        );
        setGames((prev) => {
          const seen = new Set(prev.map((g) => g.id));
          return [...prev, ...page.games.filter((g) => !seen.has(g.id))];
        });
        setNextArchiveIndex(page.nextArchiveIndex);
        setHasMoreGames(page.hasMore);
      } else {
        const nextLimit = games.length + 30;
        const fetched = await fetchLichessGames(activeSearch.username, nextLimit);
        setGames(fetched);
        setHasMoreGames(fetched.length >= nextLimit);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load older games.');
    } finally {
      setLoadingMore(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (platform === 'pgn') {
      setError(null);
      try {
        const parsed = parseRawPgn(pgnText);
        onSelectGame(parsed);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Invalid PGN.');
      }
      return;
    }
    void runUserSearch(platform, username);
  };

  const handleLoadSample = () => {
    setError(null);
    const sample = parseRawPgn(SAMPLE_GAME_PGN);
    onSelectGame(sample);
  };

  const filteredGames =
    timeFilter === 'all'
      ? games
      : games.filter((g) => g.timeClass === timeFilter);

  return (
    <section className="import-panel" aria-labelledby="import-heading">
      <div className="import-header">
        <div>
          <h2 id="import-heading" className="panel-title">
            Import a Game
          </h2>
          <p className="panel-subtitle">
            Enter your Chess.com or Lichess username to load past games, or paste any PGN.
          </p>
        </div>
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          onClick={handleLoadSample}
        >
          <Sparkles size={15} aria-hidden="true" />
          <span>Try Sample Game</span>
        </button>
      </div>

      {/* Platform segmented control */}
      <div className="platform-tabs" role="tablist" aria-label="Import source">
        <button
          type="button"
          role="tab"
          aria-selected={platform === 'chesscom'}
          className={`platform-tab ${platform === 'chesscom' ? 'is-active' : ''}`}
          onClick={() => {
            setPlatform('chesscom');
            setError(null);
          }}
        >
          Chess.com
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={platform === 'lichess'}
          className={`platform-tab ${platform === 'lichess' ? 'is-active' : ''}`}
          onClick={() => {
            setPlatform('lichess');
            setError(null);
          }}
        >
          Lichess
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={platform === 'pgn'}
          className={`platform-tab ${platform === 'pgn' ? 'is-active' : ''}`}
          onClick={() => {
            setPlatform('pgn');
            setError(null);
          }}
        >
          Paste PGN
        </button>
      </div>

      {platform !== 'pgn' ? (
        <search>
          <form className="import-form" onSubmit={handleSubmit}>
            <div className="field-group">
              <label htmlFor={usernameInputId} className="field-label">
                {platform === 'chesscom' ? 'Chess.com Username' : 'Lichess Username'}
              </label>
              <div className="input-row">
                <div className="input-wrap">
                  <User size={16} className="input-icon" aria-hidden="true" />
                  <input
                    id={usernameInputId}
                    name="username"
                    type="search"
                    value={username}
                    onChange={(e) => {
                      setUsername(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder={
                      platform === 'chesscom' ? 'e.g. Hikaru or MagnusCarlsen' : 'e.g. DrNykterstein'
                    }
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    enterKeyHint="search"
                    aria-describedby={usernameHelpId}
                    aria-invalid={error ? 'true' : undefined}
                    required
                  />
                </div>
                <button
                  type="submit"
                  className="btn btn--primary"
                  disabled={loading}
                >
                  {loading ? (
                    <Loader2 size={16} className="spin" aria-hidden="true" />
                  ) : (
                    <SearchIcon size={16} aria-hidden="true" />
                  )}
                  <span>{loading ? 'Loading...' : 'Find Games'}</span>
                </button>
              </div>
              <span id={usernameHelpId} className="field-hint">
                Public games load directly — no login required.
              </span>
            </div>
          </form>

          {recentUsers.length > 0 && (
            <div className="recent-chips" aria-label="Recent usernames">
              <span className="recent-label">Recent:</span>
              {recentUsers.map((u) => (
                <button
                  key={`${u.platform}-${u.username}`}
                  type="button"
                  className="chip"
                  onClick={() => {
                    setPlatform(u.platform);
                    setUsername(u.username);
                    void runUserSearch(u.platform, u.username);
                  }}
                >
                  <span className="chip-badge">
                    {u.platform === 'chesscom' ? 'C' : 'L'}
                  </span>
                  <span>{u.username}</span>
                </button>
              ))}
            </div>
          )}
        </search>
      ) : (
        <form className="import-form" onSubmit={handleSubmit}>
          <div className="field-group">
            <label htmlFor={pgnInputId} className="field-label">
              Paste PGN or Move List
            </label>
            <textarea
              id={pgnInputId}
              name="pgn"
              rows={5}
              value={pgnText}
              onChange={(e) => {
                setPgnText(e.target.value);
                if (error) setError(null);
              }}
              placeholder="1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 ..."
              spellCheck={false}
              required
            />
          </div>
          <div className="form-actions">
            <button type="submit" className="btn btn--primary">
              <FileText size={16} aria-hidden="true" />
              <span>Analyze PGN</span>
            </button>
          </div>
        </form>
      )}

      {/* Status & errors */}
      <div aria-live="polite" className="status-region">
        {error && (
          <p className="error-banner" role="alert">
            {error}
          </p>
        )}
      </div>

      {/* Fetched Games List */}
      {games.length > 0 && platform !== 'pgn' && (
        <div className="games-section">
          <div className="games-toolbar">
            <span className="games-count">
              {filteredGames.length} games {searchedLabel ? `for ${searchedLabel}` : ''}
            </span>
            <div className="filter-pills" role="group" aria-label="Filter by time control">
              {(['all', 'rapid', 'blitz', 'bullet', 'daily'] as TimeFilter[]).map((tf) => (
                <button
                  key={tf}
                  type="button"
                  aria-pressed={timeFilter === tf}
                  className={`filter-pill ${timeFilter === tf ? 'is-active' : ''}`}
                  onClick={() => setTimeFilter(tf)}
                >
                  {tf === 'all' ? 'All' : tf[0].toUpperCase() + tf.slice(1)}
                </button>
              ))}
            </div>
          </div>

          <ul className="games-list">
            {filteredGames.map((game) => {
              const outcome = getGameOutcomeForUser(game);
              const isSelected = game.id === selectedGameId;
              return (
                <li key={game.id} className="games-list-item">
                  <button
                    type="button"
                    className={`game-row ${isSelected ? 'is-selected' : ''}`}
                    onClick={() => onSelectGame(game)}
                  >
                    <div className="game-row-main">
                      <div className="game-players">
                        <span className="player-line">
                          <span className="color-dot color-dot--white" aria-hidden="true" />
                          <span className="player-name">{game.white.username}</span>
                          {game.white.rating && (
                            <span className="player-rating">({game.white.rating})</span>
                          )}
                        </span>
                        <span className="player-line">
                          <span className="color-dot color-dot--black" aria-hidden="true" />
                          <span className="player-name">{game.black.username}</span>
                          {game.black.rating && (
                            <span className="player-rating">({game.black.rating})</span>
                          )}
                        </span>
                      </div>
                      {game.openingName && (
                        <span className="game-opening">{game.openingName}</span>
                      )}
                    </div>

                    <div className="game-row-meta">
                      <span className={`outcome-badge outcome-badge--${outcome.tone}`}>
                        {outcome.tone === 'win' && <Trophy size={12} aria-hidden="true" />}
                        <span>{outcome.label}</span>
                      </span>
                      <span className="game-time">
                        <Clock size={12} aria-hidden="true" />
                        <span>
                          {game.timeClass !== 'unknown'
                            ? `${game.timeClass} · ${game.timeControl}`
                            : game.timeControl}
                        </span>
                      </span>
                      <span className="game-date">{formatRelativeDate(game.endTime)}</span>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>

          {hasMoreGames && (
            <div className="load-more-wrap">
              <button
                type="button"
                className="btn btn--secondary btn--sm"
                onClick={handleLoadOlder}
                disabled={loadingMore}
              >
                {loadingMore ? (
                  <>
                    <Loader2 size={14} className="spin" aria-hidden="true" />
                    <span>Loading older games…</span>
                  </>
                ) : (
                  <span>Load Older Games</span>
                )}
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
