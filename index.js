const express = require('express');
const path = require('path');
require('dotenv').config();

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const CLIENT_ID = process.env.SPOTIFY_CLIENT_ID;
const CLIENT_SECRET = process.env.SPOTIFY_CLIENT_SECRET;
const REDIRECT_URI = process.env.REDIRECT_URI;
const REFRESH_TOKEN = process.env.SPOTIFY_REFRESH_TOKEN;
const ADMIN_SECRET = process.env.ADMIN_SECRET;

const AUTH_BASE = 'https://accounts.' + 'spotify.com';
const API_BASE = 'https://api.' + 'spotify.com' + '/v1';

// Tracks whether requests are enabled in memory
let requestsEnabled = process.env.REQUESTS_ENABLED !== 'false';

async function getAccessToken() {
  const auth = Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64');
  const res = await fetch(`${AUTH_BASE}/api/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: REFRESH_TOKEN,
    }),
  });
  const data = await res.json();
  return data.access_token;
}

app.get('/login', (req, res) => {
  const scope = 'user-modify-playback-state user-read-playback-state';
  const url = `${AUTH_BASE}/authorize?response_type=code&client_id=${CLIENT_ID}&scope=${encodeURIComponent(scope)}&redirect_uri=${encodeURIComponent(REDIRECT_URI)}`;
  res.redirect(url);
});

app.get('/callback', async (req, res) => {
  const code = req.query.code;
  const auth = Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64');
  const response = await fetch(`${AUTH_BASE}/api/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT_URI,
    }),
  });
  const data = await response.json();
  res.send(`<h3>Copy this Refresh Token and add it to Vercel as SPOTIFY_REFRESH_TOKEN:</h3><textarea rows="5" cols="60">${data.refresh_token}</textarea>`);
});

// Stream Deck Toggle Endpoint (ON / OFF / TOGGLE)
app.get('/api/toggle', (req, res) => {
  if (!ADMIN_SECRET || req.query.key !== ADMIN_SECRET) {
    return res.status(401).json({ error: 'Invalid admin key' });
  }
  if (req.query.state === 'on') requestsEnabled = true;
  else if (req.query.state === 'off') requestsEnabled = false;
  else requestsEnabled = !requestsEnabled;

  res.json({ enabled: requestsEnabled });
});

// Public status check for the webpage
app.get('/api/status', (req, res) => {
  res.json({ enabled: requestsEnabled });
});

// Search Spotify tracks
app.get('/api/search', async (req, res) => {
  if (!requestsEnabled) return res.status(403).json({ error: 'Song requests are currently paused.' });
  if (!REFRESH_TOKEN) return res.status(500).json({ error: 'Host not connected yet.' });
  const query = req.query.q;
  if (!query) return res.json([]);

  const token = await getAccessToken();
  const response = await fetch(`${API_BASE}/search?q=${encodeURIComponent(query)}&type=track&limit=8`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await response.json();
  res.json(data.tracks ? data.tracks.items : []);
});

// Add track to end of queue
app.post('/api/queue', async (req, res) => {
  if (!requestsEnabled) return res.status(403).json({ error: 'Song requests are currently paused.' });
  if (!REFRESH_TOKEN) return res.status(500).json({ error: 'Host not connected yet.' });
  const { uri } = req.body;
  if (!uri) return res.status(400).json({ error: 'Missing track URI' });

  const token = await getAccessToken();
  const response = await fetch(`${API_BASE}/me/player/queue?uri=${encodeURIComponent(uri)}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });

  if (response.status === 204) {
    res.json({ success: true });
  } else {
    res.status(400).json({ error: 'Make sure Spotify is actively playing a song on your PC.' });
  }
});

// Immediately play track now
app.post('/api/play', async (req, res) => {
  if (!requestsEnabled) return res.status(403).json({ error: 'Song requests are currently paused.' });
  if (!REFRESH_TOKEN) return res.status(500).json({ error: 'Host not connected yet.' });
  const { uri } = req.body;
  if (!uri) return res.status(400).json({ error: 'Missing track URI' });

  const token = await getAccessToken();
  const response = await fetch(`${API_BASE}/me/player/play`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ uris: [uri] }),
  });

  if (response.status === 204) {
    res.json({ success: true });
  } else {
    res.status(400).json({ error: 'Make sure Spotify is open on your PC.' });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
module.exports = app;
