const express = require('express');
const path = require('path');
const crypto = require('crypto');
require('dotenv').config();

const app = express();
app.use(express.json());

const CLIENT_ID = process.env.SPOTIFY_CLIENT_ID;
const CLIENT_SECRET = process.env.SPOTIFY_CLIENT_SECRET;
const REDIRECT_URI = process.env.REDIRECT_URI;
const REFRESH_TOKEN = process.env.SPOTIFY_REFRESH_TOKEN;
const ADMIN_SECRET = process.env.ADMIN_SECRET;

const KV_URL = process.env.KV_REST_API_URL;
const KV_TOKEN = process.env.KV_REST_API_TOKEN;

const AUTH_BASE = 'https://accounts.' + 'spotify.com';
const API_BASE = 'https://api.' + 'spotify.com' + '/v1';

async function getActiveCode() {
  if (!KV_URL || !KV_TOKEN) return process.env.DEFAULT_CODE || 'open';
  const res = await fetch(`${KV_URL}/get/active_code`, {
    headers: { Authorization: `Bearer ${KV_TOKEN}` },
  });
  const data = await res.json();
  return data.result;
}

async function setActiveCode(code) {
  if (!KV_URL || !KV_TOKEN) return;
  if (code === null) {
    await fetch(`${KV_URL}/del/active_code`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${KV_TOKEN}` },
    });
  } else {
    await fetch(`${KV_URL}/set/active_code/${encodeURIComponent(code)}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${KV_TOKEN}` },
    });
  }
}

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

// Stream Deck Switch: Kick everyone off (state=off) or Generate New Code (state=on)
app.get('/api/toggle', async (req, res) => {
  if (!ADMIN_SECRET || req.query.key !== ADMIN_SECRET) {
    return res.status(401).json({ error: 'Invalid admin key' });
  }
  if (req.query.state === 'off') {
    await setActiveCode(null);
    return res.json({ enabled: false, message: 'All users kicked and link disabled.' });
  }
  const newCode = crypto.randomBytes(3).toString('hex');
  await setActiveCode(newCode);
  res.json({ enabled: true, code: newCode });
});

// Admin endpoint for your OBS Browser Source to fetch the current active code
app.get('/api/admin-code', async (req, res) => {
  if (!ADMIN_SECRET || req.query.key !== ADMIN_SECRET) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  const activeCode = await getActiveCode();
  res.json({ code: activeCode });
});

// Live OBS Browser Source Overlay Page
app.get('/qr', (req, res) => {
  if (!ADMIN_SECRET || req.query.key !== ADMIN_SECRET) {
    return res.status(401).send('Unauthorized');
  }
  res.sendFile(path.join(__dirname, 'public', 'qr.html'));
});

// Live heartbeat check for viewers
app.get('/api/verify', async (req, res) => {
  const activeCode = await getActiveCode();
  const userCode = req.query.code || '';
  if (!activeCode || userCode !== activeCode) {
    return res.status(404).json({ valid: false });
  }
  res.json({ valid: true });
});

// Protect main webpage
app.get('/', async (req, res) => {
  const activeCode = await getActiveCode();
  const userCode = req.query.code || '';
  if (!activeCode || userCode !== activeCode) {
    return res.status(404).send('404: NOT_FOUND');
  }
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.get('/api/search', async (req, res) => {
  const activeCode = await getActiveCode();
  if (!activeCode || req.query.code !== activeCode) {
    return res.status(404).json({ error: 'Not found' });
  }
  const query = req.query.q;
  if (!query) return res.json([]);

  const token = await getAccessToken();
  const response = await fetch(`${API_BASE}/search?q=${encodeURIComponent(query)}&type=track&limit=8`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await response.json();
  res.json(data.tracks ? data.tracks.items : []);
});

app.post('/api/queue', async (req, res) => {
  const activeCode = await getActiveCode();
  const { uri, code } = req.body;
  if (!activeCode || code !== activeCode) {
    return res.status(404).json({ error: 'Not found' });
  }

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

app.post('/api/play', async (req, res) => {
  const activeCode = await getActiveCode();
  const { uri, code } = req.body;
  if (!activeCode || code !== activeCode) {
    return res.status(404).json({ error: 'Not found' });
  }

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
