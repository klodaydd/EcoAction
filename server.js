const express = require('express');
const cors = require('cors');
const app = express();

app.use(express.json({ limit: '5mb' }));
app.use(cors());

// ============================================================
// PENYIMPANAN DATA (In-Memory)
// Untuk produksi → ganti dengan MongoDB Atlas / Supabase
// ============================================================
let users = [];        // { id, name, kelas, avatar, registeredAt, lastSeen }
let submissions = [];  // { id, userId, userName, kelas, type, data, createdAt }

// ============================================================
// HELPER
// ============================================================
function genId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}
function checkAdmin(req, res) {
  const key = req.headers['x-admin-key'] || req.query.key;
  if (key !== process.env.ADMIN_KEY) {
    res.status(401).json({ error: 'Unauthorized' });
    return false;
  }
  return true;
}

// ============================================================
// ROOT
// ============================================================
app.get('/', (req, res) => {
  res.json({ status: 'ok', message: 'EcoAction Indonesia Backend 🌿', users: users.length, submissions: submissions.length });
});

// ============================================================
// USER ENDPOINTS (dipanggil dari web user)
// ============================================================

// POST /api/register → saat siswa daftar
app.post('/api/register', (req, res) => {
  const { name, kelas, avatar } = req.body;
  if (!name) return res.status(400).json({ error: 'Nama wajib diisi' });

  // Cek apakah sudah ada user dengan nama + kelas sama
  const existing = users.find(u => u.name === name && u.kelas === kelas);
  if (existing) {
    // Update lastSeen saja
    existing.lastSeen = new Date().toISOString();
    if (avatar) existing.avatar = avatar;
    return res.json({ success: true, userId: existing.id, message: 'User sudah terdaftar, data diperbarui' });
  }

  const newUser = {
    id: genId(),
    name,
    kelas: kelas || 'Tidak diisi',
    avatar: avatar || '🧑',
    points: 0,
    challengesDone: 0,
    registeredAt: new Date().toISOString(),
    lastSeen: new Date().toISOString()
  };
  users.push(newUser);
  res.json({ success: true, userId: newUser.id, message: 'Pendaftaran berhasil!' });
});

// POST /api/challenge → saat siswa selesai tantangan
app.post('/api/challenge', (req, res) => {
  const { userId, userName, kelas, challengeName, points, totalPoints, streak } = req.body;
  if (!userName) return res.status(400).json({ error: 'userName wajib diisi' });

  // Update user points
  const user = users.find(u => u.id === userId || u.name === userName);
  if (user) {
    user.points = totalPoints || user.points;
    user.challengesDone = (user.challengesDone || 0) + 1;
    user.lastSeen = new Date().toISOString();
  }

  submissions.push({
    id: genId(),
    userId,
    userName,
    kelas: kelas || '-',
    type: 'challenge',
    data: { challengeName, points, totalPoints, streak },
    createdAt: new Date().toISOString()
  });

  res.json({ success: true, message: 'Tantangan tercatat!' });
});

// POST /api/carbon → saat siswa simpan hasil kalkulator karbon
app.post('/api/carbon', (req, res) => {
  const { userId, userName, kelas, carbonValue, listrik, kendaraan, plastik, daging } = req.body;
  if (!userName) return res.status(400).json({ error: 'userName wajib diisi' });

  // Update lastSeen
  const user = users.find(u => u.id === userId || u.name === userName);
  if (user) user.lastSeen = new Date().toISOString();

  submissions.push({
    id: genId(),
    userId,
    userName,
    kelas: kelas || '-',
    type: 'carbon',
    data: { carbonValue, listrik, kendaraan, plastik, daging },
    createdAt: new Date().toISOString()
  });

  res.json({ success: true, message: 'Data karbon tersimpan!' });
});

// POST /api/sync → sync state lengkap (dipanggil periodik atau saat logout)
app.post('/api/sync', (req, res) => {
  const { userId, userName, kelas, avatar, points, challengesDone, streak } = req.body;
  if (!userName) return res.status(400).json({ error: 'userName wajib diisi' });

  const user = users.find(u => u.id === userId || u.name === userName);
  if (user) {
    user.points = points ?? user.points;
    user.kelas = kelas || user.kelas;
    user.avatar = avatar || user.avatar;
    user.challengesDone = challengesDone ?? user.challengesDone;
    user.streak = streak ?? user.streak;
    user.lastSeen = new Date().toISOString();
  }

  res.json({ success: true });
});

// ============================================================
// ADMIN ENDPOINTS (dilindungi ADMIN_KEY)
// ============================================================

// GET /api/admin/users → daftar semua user + poin
app.get('/api/admin/users', (req, res) => {
  if (!checkAdmin(req, res)) return;
  const sorted = [...users].sort((a, b) => (b.points || 0) - (a.points || 0));
  res.json({ total: sorted.length, users: sorted });
});

// GET /api/admin/submissions → semua aktivitas
app.get('/api/admin/submissions', (req, res) => {
  if (!checkAdmin(req, res)) return;
  const { type, userName } = req.query;
  let result = [...submissions].reverse(); // terbaru dulu
  if (type) result = result.filter(s => s.type === type);
  if (userName) result = result.filter(s => s.userName.toLowerCase().includes(userName.toLowerCase()));
  res.json({ total: result.length, submissions: result });
});

// GET /api/admin/summary → ringkasan statistik
app.get('/api/admin/summary', (req, res) => {
  if (!checkAdmin(req, res)) return;
  const totalUsers = users.length;
  const totalChallenges = submissions.filter(s => s.type === 'challenge').length;
  const totalCarbon = submissions.filter(s => s.type === 'carbon').length;
  const avgCarbon = totalCarbon > 0
    ? Math.round(submissions.filter(s => s.type === 'carbon').reduce((sum, s) => sum + (s.data.carbonValue || 0), 0) / totalCarbon * 10) / 10
    : 0;
  const topUser = [...users].sort((a, b) => (b.points || 0) - (a.points || 0))[0];
  res.json({ totalUsers, totalChallenges, totalCarbon, avgCarbon, topUser: topUser ? { name: topUser.name, points: topUser.points } : null });
});

// DELETE /api/admin/reset → hapus semua data (hati-hati!)
app.delete('/api/admin/reset', (req, res) => {
  if (!checkAdmin(req, res)) return;
  users = [];
  submissions = [];
  res.json({ success: true, message: 'Semua data dihapus' });
});

// ============================================================
// START
// ============================================================
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`🌿 EcoAction Backend berjalan di port ${PORT}`);
  console.log(`🔑 Admin Key: ${process.env.ADMIN_KEY ? '✅ Disetel' : '❌ BELUM DISETEL!'}`);
});
