import { useEffect, useRef, useState } from 'react';
import {
  login, exchangeCode, searchTracks, getTopTracks, getTopArtists,
  getDiscoveryQueue, pausePlayback, getMyProfile, createPlaylist, addTracksToPlaylist,
  type ArtistInfo, type DiscoveryResult,
} from './spotify';
import { useSpotifyPlayer } from './useSpotifyPlayer';
import './App.css';

type Track = {
  id: string;
  uri: string;
  name: string;
  artists: { id: string; name: string }[];
  album: { name: string; images: { url: string }[] };
};

type Phase = 'login' | 'onboarding' | 'swiping' | 'results';

function formatListeners(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M monthly listeners`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}K monthly listeners`;
  return `${n} monthly listeners`;
}

export default function App() {
  const [token, setToken] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>('login');
  const [queue, setQueue] = useState<Track[]>([]);
  const [likedTracks, setLikedTracks] = useState<Track[]>([]);
  const [allSeen, setAllSeen] = useState<Track[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Track[]>([]);
  const [seedTracks, setSeedTracks] = useState<Track[]>([]);
  const [seedArtistIds, setSeedArtistIds] = useState<string[]>([]);
  const [seedArtistNames, setSeedArtistNames] = useState<string[]>([]);
  const [artistInfoMap, setArtistInfoMap] = useState<Map<string, ArtistInfo>>(new Map());
  const [swipeAnim, setSwipeAnim] = useState<'left' | 'right' | null>(null);
  const [loading, setLoading] = useState(false);
  const [playlistStatus, setPlaylistStatus] = useState<'idle' | 'creating' | 'done' | 'error'>('idle');
  const [playlistUrl, setPlaylistUrl] = useState<string | null>(null);
  const { ready, play } = useSpotifyPlayer(token);
  const dragStart = useRef<number | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const [dragX, setDragX] = useState(0);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    if (code) {
      window.history.replaceState({}, '', '/');
      exchangeCode(code).then((t) => { setToken(t); setPhase('onboarding'); });
    }
  }, []);

  useEffect(() => {
    if (phase === 'swiping' && ready && queue.length > 0) play(queue[0].uri);
  }, [queue[0]?.id, ready, phase]);

  useEffect(() => {
    if (phase !== 'swiping' || !token || queue.length > 3 || seedArtistIds.length === 0) return;
    getDiscoveryQueue(seedArtistIds, token, seedArtistNames).then(({ tracks, artistInfoMap: newMap }: DiscoveryResult) => {
      setArtistInfoMap((m) => new Map([...m, ...newMap]));
      setQueue((q) => [...q, ...tracks.filter((t: Track) => !q.find((x: Track) => x.id === t.id) && !allSeen.find((x) => x.id === t.id))]);
    });
  }, [queue.length]);

  const handleSearch = async () => {
    if (!searchQuery.trim() || !token) return;
    setSearchResults(await searchTracks(searchQuery, token));
  };

  const addSeed = (track: Track) => {
    if (seedTracks.find((t) => t.id === track.id)) return;
    setSeedTracks((s) => [...s, track]);
    setSearchResults([]);
    setSearchQuery('');
  };

  const startSwiping = async () => {
    if (!token) return;
    setLoading(true);
    try {
      let artistIds: string[] = seedTracks.flatMap((t) => t.artists.map((a) => a.id));
      let artistNames: string[] = seedTracks.map((t) => t.artists[0]?.name).filter(Boolean);
      if (artistIds.length === 0) {
        const topArtists = await getTopArtists(token);
        artistIds = topArtists.map((a: any) => a.id);
        artistNames = topArtists.map((a: any) => a.name);
        if (artistIds.length === 0) {
          const topTracks = await getTopTracks(token);
          artistIds = topTracks.flatMap((t: any) => t.artists.map((a: any) => a.id));
          artistNames = topTracks.map((t: any) => t.artists[0]?.name).filter(Boolean);
        }
      }
      const { tracks, artistInfoMap: infoMap }: DiscoveryResult = await getDiscoveryQueue(artistIds.slice(0, 5), token, artistNames.slice(0, 3));
      setSeedArtistIds(artistIds.slice(0, 5));
      setSeedArtistNames(artistNames.slice(0, 3));
      setArtistInfoMap(infoMap);
      setQueue(tracks);
      setAllSeen(tracks);
      setPhase('swiping');
    } finally {
      setLoading(false);
    }
  };

  const swipe = (direction: 'left' | 'right') => {
    if (queue.length === 0) return;
    const current = queue[0];
    setSwipeAnim(direction);
    if (direction === 'right') setLikedTracks((l) => [...l, current]);
    setAllSeen((s) => [...s, current]);
    setTimeout(() => {
      setQueue((q) => q.slice(1));
      setSwipeAnim(null);
      setDragX(0);
    }, 350);
  };

  const finish = () => {
    pausePlayback(token!);
    setPhase('results');
  };

  const handleCreatePlaylist = async () => {
    if (!token || likedTracks.length === 0) return;
    setPlaylistStatus('creating');
    try {
      const profile = await getMyProfile(token);
      const playlistId = await createPlaylist(profile.id, 'Swipe Tune Likes', token);
      await addTracksToPlaylist(playlistId, likedTracks.map((t) => t.uri), token);
      setPlaylistUrl(`https://open.spotify.com/playlist/${playlistId}`);
      setPlaylistStatus('done');
    } catch {
      setPlaylistStatus('error');
    }
  };

  const onPointerDown = (e: React.PointerEvent) => {
    dragStart.current = e.clientX;
    cardRef.current?.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (dragStart.current === null) return;
    setDragX(e.clientX - dragStart.current);
  };
  const onPointerUp = () => {
    if (dragStart.current === null) return;
    dragStart.current = null;
    if (dragX > 80) swipe('right');
    else if (dragX < -80) swipe('left');
    else setDragX(0);
  };

  // ---- Login ----
  if (phase === 'login') {
    return (
      <div className="center-screen">
        <div className="logo">🎵 Swipe Tune</div>
        <p className="tagline">Discover music you'll love, one swipe at a time.</p>
        <button className="btn-primary" onClick={login}>Login with Spotify</button>
      </div>
    );
  }

  // ---- Onboarding ----
  if (phase === 'onboarding') {
    return (
      <div className="center-screen onboarding">
        <h1>What music do you love?</h1>
        <p>Search for a few songs or artists to get started. Or skip and we'll use your Spotify history.</p>
        <div className="search-row">
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
            placeholder="Search songs or artists..."
          />
          <button className="btn-secondary" onClick={handleSearch}>Search</button>
        </div>
        {searchResults.length > 0 && (
          <ul className="search-results">
            {searchResults.map((t) => (
              <li key={t.id} onClick={() => addSeed(t)}>
                <img src={t.album.images[2]?.url} alt="" />
                <span className="track-name">{t.name}</span>
                <span className="artist-name">{t.artists.map((a) => a.name).join(', ')}</span>
              </li>
            ))}
          </ul>
        )}
        {seedTracks.length > 0 && (
          <div className="seed-list">
            <p>Added:</p>
            {seedTracks.map((t) => (
              <span key={t.id} className="seed-chip">
                {t.name}
                <button onClick={() => setSeedTracks((s) => s.filter((x) => x.id !== t.id))}>×</button>
              </span>
            ))}
          </div>
        )}
        <button className="btn-primary" style={{ marginTop: 24 }} onClick={startSwiping} disabled={loading}>
          {loading ? 'Finding songs...' : seedTracks.length === 0 ? 'Use My Spotify History →' : 'Start Swiping →'}
        </button>
      </div>
    );
  }

  // ---- Results ----
  if (phase === 'results') {
    return (
      <div className="center-screen results">
        <div className="logo">🎵 Swipe Tune</div>
        <h2>You liked {likedTracks.length} {likedTracks.length === 1 ? 'song' : 'songs'}</h2>

        {likedTracks.length > 0 ? (
          <>
            <ul className="liked-list">
              {likedTracks.map((t) => (
                <li key={t.id}>
                  <img src={t.album.images[2]?.url} alt="" />
                  <div>
                    <div className="track-name">{t.name}</div>
                    <div className="artist-name">{t.artists.map((a) => a.name).join(', ')}</div>
                  </div>
                </li>
              ))}
            </ul>

            {playlistStatus === 'idle' && (
              <button className="btn-primary" onClick={handleCreatePlaylist}>
                Save as Spotify Playlist
              </button>
            )}
            {playlistStatus === 'creating' && <p className="player-status">Creating playlist...</p>}
            {playlistStatus === 'done' && (
              <a className="btn-primary" href={playlistUrl!} target="_blank" rel="noreferrer">
                Open Playlist in Spotify ↗
              </a>
            )}
            {playlistStatus === 'error' && <p className="player-status">Something went wrong. Try again.</p>}
          </>
        ) : (
          <p style={{ color: '#888' }}>No likes yet — swipe right on songs you enjoy!</p>
        )}

        <button className="btn-secondary" style={{ marginTop: 16 }} onClick={() => { setPhase('swiping'); }}>
          Keep Swiping
        </button>
      </div>
    );
  }

  // ---- Swiping ----
  const current = queue[0];
  const next = queue[1];
  const currentArtistInfo = current ? artistInfoMap.get(current.artists[0]?.id) : null;

  const cardStyle = swipeAnim
    ? {
        transform: `translateX(${swipeAnim === 'right' ? 120 : -120}%) rotate(${swipeAnim === 'right' ? 20 : -20}deg)`,
        opacity: 0,
        transition: 'transform 0.35s ease, opacity 0.35s ease',
      }
    : dragX !== 0
    ? { transform: `translateX(${dragX}px) rotate(${dragX * 0.05}deg)`, transition: 'none' }
    : {};

  const likeOpacity = Math.min(Math.max(dragX / 80, 0), 1);
  const nopeOpacity = Math.min(Math.max(-dragX / 80, 0), 1);

  return (
    <div className="swipe-screen">
      <div className="swipe-header">
        <span className="logo-small">🎵 Swipe Tune</span>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <span className="liked-count">❤️ {likedTracks.length}</span>
          <button className="btn-finish" onClick={finish}>Done</button>
        </div>
      </div>

      <div className="card-stack">
        {!current && <div className="card empty-card"><p>Loading more songs...</p></div>}
        {next && (
          <div className="card card-behind">
            <img src={next.album.images[0]?.url} alt={next.album.name} />
          </div>
        )}
        {current && (
          <div
            className="card card-front"
            ref={cardRef}
            style={cardStyle}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
          >
            <div className="stamp like" style={{ opacity: likeOpacity }}>LIKE</div>
            <div className="stamp nope" style={{ opacity: nopeOpacity }}>NOPE</div>
            <img src={current.album.images[0]?.url} alt={current.album.name} draggable={false} />
            <div className="card-info">
              <div className="card-track">{current.name}</div>
              <div className="card-artist">{current.artists.map((a) => a.name).join(', ')}</div>
              <div className="card-album">{current.album.name}</div>
              {currentArtistInfo && (
                <div className="card-listeners">{formatListeners(currentArtistInfo.followers)}</div>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="swipe-buttons">
        <button className="btn-nope" onClick={() => { pausePlayback(token!); swipe('left'); }}>✕</button>
        <button className="btn-like" onClick={() => swipe('right')}>♥</button>
      </div>

      {!ready && <p className="player-status">Connecting to Spotify player...</p>}
    </div>
  );
}
