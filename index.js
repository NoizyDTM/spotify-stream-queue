const express = require('express');
const path = require('path');
require('dotenv').config();

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const CLIENT_ID = process.env.SPOTIFY_CLIENT_ID;
const CLIENT_SECRET = process.env.SPOTIFY_CLIENT_SECRET;
const REDIRECT_URI = process.env.REDIRECT_URI;
let REFRESH_TOKEN = process.env.SPOTIFY_REFRESH_TOKEN;

// Helper to get a fresh access token using your Refresh Token
async function getAccessToken() {
  const auth = Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64');
  const res = await fetch('https://spotify.com', {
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

// One-time login route for YOU (the streamer) to get your Refresh Token
app.get('/login', (req, res) => {
  const scope = 'user-modify-playback-state user-read-playback-state';
  const url = `https://spotify.com{CLIENT_ID}&scope=${encodeURIComponent(scope)}&redirect_uri=${encodeURIComponent(REDIRECT_URI)}`;
  res.redirect(url);
});

app.get('/callback', async (req, res) => {
  const code = req.query.code;
  const auth = Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64');
  const response = await fetch('https://spotify.com', {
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
  res.send(`<h3>Copy this Refresh Token and add it to your Vercel Environment Variables as SPOTIFY_REFRESH_TOKEN:</h3><textarea rows="5" cols="60">${data.refresh_token}</textarea>`);
});

// Public endpoint for viewers to search tracks
app.get('/api/search', async (req, res) => {
  if (!REFRESH_TOKEN) return res.status(500).json({ error: 'Host not connected yet.' });
  const query = req.query.q;
  if (!query) return res.json([]);

  const token = await getAccessToken();
  const response = await fetch(`https://spotify.com{encodeURIComponent(query)}&type=track&limit=8`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await response.json();
  res.json(data.tracks ? data.tracks.items : []);
});

// Public endpoint for viewers to queue a track
app.post('/api/queue', async (req, res) => {
  if (!REFRESH_TOKEN) return res.status(500).json({ error: 'Host not connected yet.' });
  const { uri } = req.body;
  if (!uri) return res.status(400).json({ error: 'Missing track URI' });

  const token = await getAccessToken();
  const response = await fetch(`https://spotify.com{encodeURIComponent(uri)}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });

  if (response.status === 204) {
    res.json({ success: true });
  } else {
    res.status(400).json({ error: 'Make sure Spotify is actively playing a song on your PC.' });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
module.exports = app;
