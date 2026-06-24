const CLIENT_ID = '72ad5bd7ff8e4aa0b17c7cd0ac9a6431';
const LASTFM_KEY = '10aadb2c5ef2dbe541a806bfbc04d62a';
const REDIRECT_URI = 'http://127.0.0.1:5173/callback';
const SCOPES = [
  'streaming',
  'user-read-email',
  'user-read-private',
  'user-read-playback-state',
  'user-modify-playback-state',
  'user-library-read',
  'user-top-read',
  'playlist-modify-public',
  'playlist-modify-private',
].join(' ');

function generateRandomString(length: number) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(length)))
    .map((b) => chars[b % chars.length])
    .join('');
}

async function sha256(plain: string) {
  const encoder = new TextEncoder();
  const data = encoder.encode(plain);
  return crypto.subtle.digest('SHA-256', data);
}

function base64urlencode(buffer: ArrayBuffer) {
  return btoa(String.fromCharCode(...new Uint8Array(buffer)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export async function login() {
  const verifier = generateRandomString(64);
  const challenge = base64urlencode(await sha256(verifier));
  sessionStorage.setItem('pkce_verifier', verifier);

  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    response_type: 'code',
    redirect_uri: REDIRECT_URI,
    scope: SCOPES,
    code_challenge_method: 'S256',
    code_challenge: challenge,
  });

  window.location.href = `https://accounts.spotify.com/authorize?${params}`;
}

export async function exchangeCode(code: string): Promise<string> {
  const verifier = sessionStorage.getItem('pkce_verifier')!;
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: CLIENT_ID,
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT_URI,
      code_verifier: verifier,
    }),
  });
  const data = await res.json();
  return data.access_token;
}

export async function searchTracks(query: string, token: string) {
  const res = await fetch(
    `https://api.spotify.com/v1/search?q=${encodeURIComponent(query)}&type=track&limit=5`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  const data = await res.json();
  return data.tracks?.items ?? [];
}

export async function getTopArtists(token: string) {
  const res = await fetch(
    'https://api.spotify.com/v1/me/top/artists?limit=5&time_range=medium_term',
    { headers: { Authorization: `Bearer ${token}` } }
  );
  const data = await res.json();
  return data.items ?? [];
}

export async function getArtistTopTracks(artistId: string, token: string) {
  const res = await fetch(
    `https://api.spotify.com/v1/artists/${artistId}/top-tracks`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  const data = await res.json();
  return data.tracks ?? [];
}

export async function getArtistDetails(artistId: string, token: string) {
  const res = await fetch(
    `https://api.spotify.com/v1/artists/${artistId}`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  return res.json();
}

function shuffle<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export type ArtistInfo = { popularity: number; followers: number };

async function fetchArtistInfo(artistIds: string[], token: string): Promise<Map<string, ArtistInfo>> {
  const map = new Map<string, ArtistInfo>();
  for (let i = 0; i < artistIds.length; i += 50) {
    const batch = artistIds.slice(i, i + 50).join(',');
    const res = await fetch(
      `https://api.spotify.com/v1/artists?ids=${batch}`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    const data = await res.json();
    for (const a of data.artists ?? []) {
      if (a) map.set(a.id, { popularity: a.popularity, followers: a.followers?.total ?? 0 });
    }
  }
  return map;
}

export async function getMyProfile(token: string) {
  const res = await fetch('https://api.spotify.com/v1/me', {
    headers: { Authorization: `Bearer ${token}` },
  });
  return res.json();
}

export async function createPlaylist(userId: string, name: string, token: string): Promise<string> {
  const res = await fetch(`https://api.spotify.com/v1/users/${userId}/playlists`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, description: 'Created by Swipe Tune', public: false }),
  });
  const data = await res.json();
  return data.id;
}

export async function addTracksToPlaylist(playlistId: string, uris: string[], token: string) {
  for (let i = 0; i < uris.length; i += 100) {
    await fetch(`https://api.spotify.com/v1/playlists/${playlistId}/tracks`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ uris: uris.slice(i, i + 100) }),
    });
  }
}

// popularity ~40 ≈ 1M monthly listeners
const MAX_ARTIST_POPULARITY = 42;

async function getSimilarArtistsFromLastFm(artistName: string): Promise<string[]> {
  const url = `https://ws.audioscrobbler.com/2.0/?method=artist.getSimilar&artist=${encodeURIComponent(artistName)}&api_key=${LASTFM_KEY}&format=json&limit=20`;
  const res = await fetch(url);
  const data = await res.json();
  return (data.similarartists?.artist ?? []).map((a: any) => a.name);
}

async function searchArtistOnSpotify(name: string, token: string): Promise<string | null> {
  const res = await fetch(
    `https://api.spotify.com/v1/search?q=${encodeURIComponent(name)}&type=artist&limit=1`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  const data = await res.json();
  return data.artists?.items?.[0]?.id ?? null;
}

export async function getDiscoveryQueue(seedArtistIds: string[], token: string, seedArtistNames: string[] = []): Promise<any[]> {
  const seen = new Set<string>();
  const candidates: any[] = [];
  const knownArtistIds = new Set(seedArtistIds);

  const addTracks = (tracks: any[]) => {
    for (const t of tracks ?? []) {
      if (t?.id && !seen.has(t.id)) {
        seen.add(t.id);
        candidates.push(t);
      }
    }
  };

  // Build exclusion list from Spotify top artists
  const topArtists = await getTopArtists(token);
  for (const a of topArtists) knownArtistIds.add(a.id);

  // Get artist names if not provided
  const names = seedArtistNames.length > 0
    ? seedArtistNames
    : await Promise.all(seedArtistIds.slice(0, 3).map(async (id) => {
        const d = await getArtistDetails(id, token);
        return d.name as string;
      }));

  console.log('[discovery] seed artists:', names);

  // Ask Last.fm for similar artists for each seed
  const similarNames = new Set<string>();
  for (const name of names.slice(0, 3)) {
    try {
      const similar = await getSimilarArtistsFromLastFm(name);
      console.log(`[lastfm] "${name}" → ${similar.length} similar:`, similar.slice(0, 5));
      for (const s of similar) similarNames.add(s);
    } catch (e) {
      console.error('[lastfm] failed for', name, e);
    }
  }

  console.log('[discovery] similar artists from Last.fm:', [...similarNames].size);

  // Search tracks by each similar artist name (search API works; top-tracks is 403 in dev mode)
  for (const name of similarNames) {
    try {
      const res = await fetch(
        `https://api.spotify.com/v1/search?q=artist:${encodeURIComponent(name)}&type=track&limit=5`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const data = await res.json();
      const tracks = data.tracks?.items ?? [];
      // Only keep tracks where this is actually the main artist (avoid loose matches)
      const filtered = tracks.filter((t: any) =>
        t.artists.some((a: any) => a.name.toLowerCase() === name.toLowerCase())
      );
      addTracks(filtered);
    } catch (e) {
      console.error('[spotify] search failed for', name, e);
    }
    if (candidates.length >= 50) break;
  }

  console.log('[discovery] candidates:', candidates.length);

  // Filter by popularity to keep it niche
  const allArtistIds = [...new Set(candidates.flatMap((t) => t.artists.map((a: any) => a.id)))];
  const artistInfoMap = await fetchArtistInfo(allArtistIds, token);

  const niche   = candidates.filter((t) => (artistInfoMap.get(t.artists[0]?.id)?.popularity ?? 100) <= MAX_ARTIST_POPULARITY);
  const midTier = candidates.filter((t) => (artistInfoMap.get(t.artists[0]?.id)?.popularity ?? 100) <= 60);

  console.log('[discovery] niche:', niche.length, 'mid:', midTier.length);

  const tracks = niche.length >= 5 ? niche : midTier.length >= 5 ? midTier : candidates;
  return { tracks: shuffle(tracks), artistInfoMap };
}

export async function getTopTracks(token: string) {
  const res = await fetch(
    'https://api.spotify.com/v1/me/top/tracks?limit=5&time_range=medium_term',
    { headers: { Authorization: `Bearer ${token}` } }
  );
  const data = await res.json();
  return data.items ?? [];
}

export async function playTrack(trackUri: string, deviceId: string, token: string) {
  await fetch(`https://api.spotify.com/v1/me/player/play?device_id=${deviceId}`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ uris: [trackUri] }),
  });
}

export async function pausePlayback(token: string) {
  await fetch('https://api.spotify.com/v1/me/player/pause', {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}` },
  });
}
