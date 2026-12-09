// AchaProfissional — servidor Node.js + Express + SQLite (node:sqlite, sem dependências nativas)
// Banco em data/achaprofissional.db (persistente). Senhas com bcryptjs.
// Recuperação de senha: gera código de 6 dígitos. Em produção, envie o código
// por e-mail (ver README/DEPLOY.md). Por padrão, em ambiente local/de dev, o
// código é devolvido na resposta para teste — desative com
// ALLOW_RESET_CODE_IN_RESPONSE=false em produção.
const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { DatabaseSync } = require('node:sqlite');

const PORT = process.env.PORT || 3000;
const DB_PATH = process.env.DATABASE_PATH || path.join(__dirname, 'data', 'achaprofissional.db');
const UPLOAD_DIR = path.join(__dirname, 'public', 'uploads');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const app = express();
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(session({
  secret: process.env.SESSION_SECRET || 'achaprofissional-troque-em-producao',
  resave: false, saveUninitialized: false,
  cookie: { httpOnly: true, maxAge: 7 * 24 * 60 * 60 * 1000, sameSite: 'lax' }
}));
app.use(express.static(path.join(__dirname, 'public')));
// Fallback: aceita também os arquivos do site na raiz (caso o upload no
// GitHub pelo celular tenha enviado index.html/app.js/style.css/cities.js
// soltos na raiz, sem a pasta public/). A pasta public/ continua valendo.
app.use(express.static(path.join(__dirname)));

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA foreign_keys = ON');
db.exec(`
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'client', created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS professionals (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE, profession TEXT NOT NULL, city TEXT NOT NULL, neighbourhood TEXT, phone TEXT, description TEXT, price TEXT, price_type TEXT DEFAULT 'faixa', age INTEGER, available INTEGER NOT NULL DEFAULT 1, plan TEXT NOT NULL DEFAULT 'gratuito', verified INTEGER NOT NULL DEFAULT 0, verification_status TEXT NOT NULL DEFAULT 'nao_enviado', document_path TEXT, photo_path TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS work_photos (id INTEGER PRIMARY KEY AUTOINCREMENT, professional_id INTEGER NOT NULL REFERENCES professionals(id) ON DELETE CASCADE, path TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS reviews (id INTEGER PRIMARY KEY AUTOINCREMENT, professional_id INTEGER NOT NULL REFERENCES professionals(id) ON DELETE CASCADE, client_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, client_name TEXT NOT NULL, rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5), comment TEXT NOT NULL, reply TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS contacts (id INTEGER PRIMARY KEY AUTOINCREMENT, client_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, professional_id INTEGER NOT NULL REFERENCES professionals(id) ON DELETE CASCADE, kind TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS favorites (id INTEGER PRIMARY KEY AUTOINCREMENT, client_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, professional_id INTEGER NOT NULL REFERENCES professionals(id) ON DELETE CASCADE, UNIQUE(client_id, professional_id));
CREATE TABLE IF NOT EXISTS quotes (id INTEGER PRIMARY KEY AUTOINCREMENT, professional_id INTEGER NOT NULL REFERENCES professionals(id) ON DELETE CASCADE, client_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, client_name TEXT NOT NULL, city TEXT, description TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'aberto', response TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS reports (id INTEGER PRIMARY KEY AUTOINCREMENT, target_type TEXT NOT NULL, target_id INTEGER NOT NULL, reporter_id INTEGER, reason TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'aberto', created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS reset_codes (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL, code TEXT NOT NULL, expires_at INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS push_subscriptions (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, endpoint TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE(user_id, endpoint));
`);

// ---------- helpers ----------
const q = (sql, ...p) => db.prepare(sql);
const profRow = (r) => {
  if (!r) return null;
  const photos = q('SELECT id, path FROM work_photos WHERE professional_id=?').all(r.id).map(x => x.path);
  const rev = q('SELECT COUNT(*) c, COALESCE(AVG(rating),0) avg FROM reviews WHERE professional_id=?').get(r.id);
  return { ...r, photos, totalReviews: rev.c, avgRating: Math.round(rev.avg * 10) / 10, available: !!r.available, verified: !!r.verified };
};
const getProfessional = (id) => profRow(q(`SELECT p.*, u.name, u.email FROM professionals p JOIN users u ON u.id=p.user_id WHERE p.id=?`).get(id));
const listProfessionals = () => q(`SELECT p.*, u.name, u.email FROM professionals p JOIN users u ON u.id=p.user_id`).all().map(profRow);
const requireAuth = (req, res, next) => req.session.user ? next() : res.status(401).json({ error: 'Faça login para continuar.' });
const requireAdmin = (req, res, next) => (req.session.user && req.session.user.role === 'admin') ? next() : res.status(403).json({ error: 'Acesso restrito ao administrador.' });
const storage = multer.diskStorage({ destination: UPLOAD_DIR, filename: (req, f, cb) => cb(null, Date.now() + '-' + Math.random().toString(36).slice(2, 8) + path.extname(f.originalname || '.jpg')) });
const upload = multer({ storage, limits: { fileSize: 5 * 1024 * 1024 }, fileFilter: (req, f, cb) => /image|pdf/.test(f.mimetype) ? cb(null, true) : cb(new Error('Envie uma imagem ou PDF.')) });
// ---------- notificações push (Web Push / VAPID) ----------
// Sem as chaves VAPID o envio fica desativado e só é registrado em log —
// ver README (npx web-push generate-vapid-keys). Nunca invente chaves aqui.
let webpush = null, pushReady = false;
try {
  webpush = require('web-push');
  const pub = process.env.VAPID_PUBLIC_KEY, priv = process.env.VAPID_PRIVATE_KEY;
  if (pub && priv) {
    webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:admin@achaprofissional.com.br', pub, priv);
    pushReady = true;
  }
} catch (e) { console.log('[push] web-push não instalado ou sem chaves VAPID — notificações desativadas.'); }
function sendPushToUser(userId, payload) {
  const subs = q('SELECT * FROM push_subscriptions WHERE user_id=?').all(userId);
  if (!subs.length) return;
  if (!pushReady) { console.log(`[push] (sem VAPID) notificaria o usuário ${userId}:`, payload.title, '-', payload.body); return; }
  subs.forEach((sub) => {
    webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify(payload))
      .catch((err) => { if (err.statusCode === 410 || err.statusCode === 404) q('DELETE FROM push_subscriptions WHERE id=?').run(sub.id); });
  });
}
const PROFESSIONS = ['Eletricista','Pintor','Pedreiro','Soldador','Encanador','Marceneiro','Diarista','Técnico de ar-condicionado','Gesseiro','Encanador','Jardineiro','Montador de móveis','Serralheiro','Vidraceiro','Chaveiro','Dedetizador','Pedreiro','Pintor'];

// ---------- auth ----------
app.post('/api/auth/register', (req, res) => {
  const { name, email, password, passwordConfirm, role } = req.body || {};
  if (!name || !email || !password) return res.status(400).json({ error: 'Preencha nome, e-mail e senha.' });
  if (password !== passwordConfirm) return res.status(400).json({ error: 'A confirmação da senha não confere.' });
  if (password.length < 6) return res.status(400).json({ error: 'A senha precisa ter ao menos 6 caracteres.' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'E-mail inválido.' });
  const r = (role === 'professional') ? 'professional' : 'client';
  try {
    const info = q('INSERT INTO users (name, email, password_hash, role) VALUES (?,?,?,?)')
      .run(name.trim(), email.trim().toLowerCase(), bcrypt.hashSync(password, 10), r);
    req.session.user = { id: info.lastInsertRowid, name: name.trim(), email: email.trim().toLowerCase(), role: r };
    res.json({ ok: true, user: req.session.user });
  } catch (e) { res.status(400).json({ error: 'Este e-mail já está cadastrado.' }); }
});
app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  const u = q('SELECT * FROM users WHERE email=?').get((email || '').trim().toLowerCase());
  if (!u || !bcrypt.compareSync(password || '', u.password_hash)) return res.status(401).json({ error: 'E-mail ou senha incorretos.' });
  req.session.user = { id: u.id, name: u.name, email: u.email, role: u.role };
  // "Manter conectado": 30 dias. Sem marcar: 7 dias (padrão do app).
  if (req.body?.rememberMe) req.session.cookie.maxAge = 30 * 24 * 60 * 60 * 1000;
  res.json({ ok: true, user: req.session.user });
});
app.post('/api/auth/logout', (req, res) => req.session.destroy(() => res.json({ ok: true })));
app.post('/api/auth/change-password', (req, res) => {
  const u = req.session.user; if (!u) return res.status(401).json({ error: 'Faça login.' });
  const { currentPassword, password, passwordConfirm } = req.body || {};
  if (!password || password.length < 6 || password !== passwordConfirm) return res.status(400).json({ error: 'A nova senha precisa ter ao menos 6 caracteres e a confirmação precisa ser igual.' });
  const dbUser = q('SELECT * FROM users WHERE id=?').get(u.id);
  if (!dbUser || !bcrypt.compareSync(currentPassword || '', dbUser.password_hash)) return res.status(401).json({ error: 'A senha atual está incorreta.' });
  q('UPDATE users SET password_hash=? WHERE id=?').run(bcrypt.hashSync(password, 10), u.id);
  res.json({ ok: true, message: 'Senha alterada com sucesso.' });
});
app.get('/api/auth/me', (req, res) => {
  const u = req.session.user; if (!u) return res.json({ user: null });
  const p = q('SELECT id FROM professionals WHERE user_id=?').get(u.id);
  res.json({ user: { ...u, professionalId: p ? p.id : null } });
});
// Recuperação de senha por código (ver topo do arquivo / README para ligar o e-mail)
app.post('/api/auth/forgot', (req, res) => {
  const { email } = req.body || {};
  const u = q('SELECT * FROM users WHERE email=?').get((email || '').trim().toLowerCase());
  if (!u) return res.json({ ok: true, message: 'Se o e-mail existir, um código foi enviado.' });
  const code = String(Math.floor(100000 + Math.random() * 900000));
  q('INSERT INTO reset_codes (email, code, expires_at) VALUES (?,?,?)').run(u.email, code, Date.now() + 30 * 60 * 1000);
  console.log(`[AchaProfissional] Código de recuperação para ${u.email}: ${code} (ligue o envio por e-mail em produção)`);
  const expose = process.env.ALLOW_RESET_CODE_IN_RESPONSE !== 'false';
  res.json({ ok: true, message: 'Se o e-mail existir, um código foi enviado.', ...(expose ? { demoCode: code, aviso: 'Sem serviço de e-mail configurado, o código aparece aqui apenas para teste. Em produção, envie-o por e-mail.' } : {}) });
});
app.post('/api/auth/reset', (req, res) => {
  const { email, code, password, passwordConfirm } = req.body || {};
  if (password !== passwordConfirm || (password || '').length < 6) return res.status(400).json({ error: 'Senha inválida ou confirmação diferente.' });
  const row = q('SELECT * FROM reset_codes WHERE email=? AND code=? AND used=0 AND expires_at>? ORDER BY id DESC').get((email || '').trim().toLowerCase(), code, Date.now());
  if (!row) return res.status(400).json({ error: 'Código inválido ou expirado.' });
  q('UPDATE reset_codes SET used=1 WHERE id=?').run(row.id);
  q('UPDATE users SET password_hash=? WHERE email=?').run(bcrypt.hashSync(password, 10), row.email);
  res.json({ ok: true });
});

// ---------- push: chave pública, inscrição e teste ----------
app.get('/api/push/public-key', (req, res) => res.json({ publicKey: process.env.VAPID_PUBLIC_KEY || null, configured: pushReady }));
app.post('/api/push/subscribe', requireAuth, (req, res) => {
  const sub = req.body || {};
  if (!sub.endpoint || !sub.keys?.p256dh || !sub.keys?.auth) return res.status(400).json({ error: 'Inscrição de notificação inválida.' });
  q('INSERT OR REPLACE INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES (?,?,?,?)').run(req.session.user.id, sub.endpoint, sub.keys.p256dh, sub.keys.auth);
  res.json({ ok: true });
});
app.delete('/api/push/subscribe', requireAuth, (req, res) => {
  if (req.body?.endpoint) q('DELETE FROM push_subscriptions WHERE user_id=? AND endpoint=?').run(req.session.user.id, req.body.endpoint);
  else q('DELETE FROM push_subscriptions WHERE user_id=?').run(req.session.user.id);
  res.json({ ok: true });
});

// ---------- excluir minha conta (LGPD / lojas) ----------
app.delete('/api/account', requireAuth, (req, res) => {
  const u = q('SELECT * FROM users WHERE id=?').get(req.session.user.id);
  const { password } = req.body || {};
  if (!u || !bcrypt.compareSync(password || '', u.password_hash)) return res.status(401).json({ error: 'Senha incorreta. A conta não foi excluída.' });
  deleteUserById(u.id);
  req.session.destroy(() => res.json({ ok: true }));
});
function deleteUserById(userId) {
  const pro = q('SELECT id FROM professionals WHERE user_id=?').get(userId);
  if (pro) {
    q('DELETE FROM quotes WHERE professional_id=?').run(pro.id);
    q('DELETE FROM work_photos WHERE professional_id=?').run(pro.id);
    q('DELETE FROM reviews WHERE professional_id=?').run(pro.id);
  }
  q('DELETE FROM quotes WHERE client_id=?').run(userId);
  q('DELETE FROM contacts WHERE client_id=?').run(userId);
  q('DELETE FROM favorites WHERE client_id=?').run(userId);
  q('DELETE FROM reviews WHERE client_id=?').run(userId);
  q('DELETE FROM reports WHERE reporter_id=?').run(userId);
  q('DELETE FROM reset_codes WHERE email=(SELECT email FROM users WHERE id=?)').run(userId);
  q('DELETE FROM push_subscriptions WHERE user_id=?').run(userId);
  q('DELETE FROM professionals WHERE user_id=?').run(userId);
  q('DELETE FROM users WHERE id=?').run(userId);
}

// ---------- professionals / search ----------
app.get('/api/professionals', (req, res) => {
  const { q: term, profession, city, minRating, available } = req.query;
  let list = listProfessionals();
  const norm = s => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (term) list = list.filter(p => norm(p.name + ' ' + p.profession + ' ' + p.description).includes(norm(term)));
  if (profession) list = list.filter(p => p.profession === profession);
  if (city) list = list.filter(p => p.city === city || p.city === city.replace(/ \([^)]+\)$/, ''));
  if (minRating) list = list.filter(p => p.avgRating >= Number(minRating));
  if (available === '1' || available === 'true') list = list.filter(p => p.available);
  // Plano Destaque primeiro, depois maior nota
  list.sort((a, b) => (b.plan === 'destaque') - (a.plan === 'destaque') || b.avgRating - a.avgRating || b.totalReviews - a.totalReviews);
  res.json(list);
});
app.get('/api/professionals/:id', (req, res) => {
  const p = getProfessional(req.params.id);
  if (!p) return res.status(404).json({ error: 'Profissional não encontrado.' });
  p.reviews = q('SELECT * FROM reviews WHERE professional_id=? ORDER BY id DESC').all(p.id);
  res.json(p);
});
app.get('/api/professions', (req, res) => res.json([...new Set(listProfessionals().map(p => p.profession))].sort()));
// (continuação de server.js — perfil, contato, avaliações, favoritos, orçamentos, denúncias, planos, admin)
app.post('/api/professionals', requireAuth, upload.fields([{ name: 'photo', maxCount: 1 }, { name: 'works', maxCount: 10 }, { name: 'document', maxCount: 1 }]), (req, res) => {
  if (req.session.user.role !== 'professional') return res.status(403).json({ error: 'Somente profissionais criam perfil.' });
  const b = req.body || {};
  if (!b.profession || !b.city) return res.status(400).json({ error: 'Informe a profissão e a cidade de atendimento.' });
  const exists = q('SELECT id FROM professionals WHERE user_id=?').get(req.session.user.id);
  if (exists) return res.status(400).json({ error: 'Você já tem um perfil. Edite-o no painel.' });
  const photo = req.files?.photo?.[0] ? '/uploads/' + req.files.photo[0].filename : null;
  const doc = req.files?.document?.[0] ? '/uploads/' + req.files.document[0].filename : null;
  const info = q(`INSERT INTO professionals (user_id, profession, city, neighbourhood, phone, description, price, price_type, age, available, document_path, photo_path, verification_status) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(req.session.user.id, b.profession, b.city, b.neighbourhood || '', b.phone || '', b.description || '', b.price || '', b.price_type || 'faixa', b.age ? Number(b.age) : null, b.available === '0' ? 0 : 1, doc, photo, doc ? 'pendente' : 'nao_enviado');
  const pid = info.lastInsertRowid;
  (req.files?.works || []).slice(0, 3).forEach(f => q('INSERT INTO work_photos (professional_id, path) VALUES (?,?)').run(pid, '/uploads/' + f.filename));
  res.json({ ok: true, id: pid });
});
app.put('/api/professionals/me', requireAuth, upload.fields([{ name: 'photo', maxCount: 1 }, { name: 'works', maxCount: 10 }, { name: 'document', maxCount: 1 }]), (req, res) => {
  const p = q('SELECT * FROM professionals WHERE user_id=?').get(req.session.user.id);
  if (!p) return res.status(404).json({ error: 'Perfil não encontrado.' });
  const b = req.body || {};
  const maxWorks = p.plan === 'destaque' ? 10 : 3;
  const current = q('SELECT COUNT(*) c FROM work_photos WHERE professional_id=?').get(p.id).c;
  const photo = req.files?.photo?.[0] ? '/uploads/' + req.files.photo[0].filename : p.photo_path;
  const doc = req.files?.document?.[0] ? '/uploads/' + req.files.document[0].filename : p.document_path;
  q(`UPDATE professionals SET profession=?, city=?, neighbourhood=?, phone=?, description=?, price=?, price_type=?, age=?, available=?, photo_path=?, document_path=?, verification_status=? WHERE id=?`)
    .run(b.profession || p.profession, b.city || p.city, b.neighbourhood ?? p.neighbourhood, b.phone ?? p.phone, b.description ?? p.description, b.price ?? p.price, b.price_type || p.price_type, b.age ? Number(b.age) : p.age, b.available === '0' ? 0 : 1, photo, doc, req.files?.document?.[0] ? 'pendente' : p.verification_status, p.id);
  (req.files?.works || []).slice(0, Math.max(0, maxWorks - current)).forEach(f => q('INSERT INTO work_photos (professional_id, path) VALUES (?,?)').run(p.id, '/uploads/' + f.filename));
  res.json({ ok: true, professional: getProfessional(p.id) });
});
app.get('/api/me/professional', requireAuth, (req, res) => {
  const p = q('SELECT * FROM professionals WHERE user_id=?').get(req.session.user.id);
  res.json(p ? getProfessional(p.id) : null);
});

// Contato (registra que o cliente entrou em contato — é isso que libera a avaliação)
app.post('/api/contact/:id', requireAuth, (req, res) => {
  const pid = Number(req.params.id); if (!getProfessional(pid)) return res.status(404).json({ error: 'Profissional não encontrado.' });
  q('INSERT INTO contacts (client_id, professional_id, kind) VALUES (?,?,?)').run(req.session.user.id, pid, req.body?.kind || 'whatsapp');
  res.json({ ok: true });
});

// Avaliações — só quem entrou em contato pelo site (contato ou orçamento)
app.post('/api/professionals/:id/reviews', requireAuth, (req, res) => {
  const pid = Number(req.params.id); const { rating, comment } = req.body || {};
  if (!rating || rating < 1 || rating > 5 || !comment) return res.status(400).json({ error: 'Informe nota de 1 a 5 e um comentário.' });
  const contacted = q('SELECT id FROM contacts WHERE client_id=? AND professional_id=?').get(req.session.user.id, pid)
    || q('SELECT id FROM quotes WHERE client_id=? AND professional_id=?').get(req.session.user.id, pid);
  if (!contacted) return res.status(403).json({ error: 'Só pode avaliar quem entrou em contato com o profissional pelo site (WhatsApp pelo site ou pedido de orçamento).' });
  q('INSERT INTO reviews (professional_id, client_id, client_name, rating, comment) VALUES (?,?,?,?,?)').run(pid, req.session.user.id, req.session.user.name, Number(rating), comment.trim());
  const proOwner = q('SELECT user_id FROM professionals WHERE id=?').get(pid);
  if (proOwner) sendPushToUser(proOwner.user_id, { title: 'Nova avaliação', body: `${req.session.user.name} avaliou você com ${Number(rating)} estrela(s).`, url: '/#/profissional/' + pid });
  res.json({ ok: true });
});
app.post('/api/reviews/:id/reply', requireAuth, (req, res) => {
  const r = q('SELECT * FROM reviews WHERE id=?').get(req.params.id); if (!r) return res.status(404).json({ error: 'Avaliação não encontrada.' });
  const p = q('SELECT * FROM professionals WHERE id=?').get(r.professional_id);
  if (!p || p.user_id !== req.session.user.id) return res.status(403).json({ error: 'Somente o profissional avaliado pode responder.' });
  q('UPDATE reviews SET reply=? WHERE id=?').run((req.body?.reply || '').trim(), r.id);
  sendPushToUser(r.client_id, { title: 'O profissional respondeu sua avaliação', body: (req.body?.reply || '').trim().slice(0, 100), url: '/#/profissional/' + r.professional_id });
  res.json({ ok: true });
});

// Favoritos
app.get('/api/favorites', requireAuth, (req, res) => res.json(q('SELECT professional_id FROM favorites WHERE client_id=?').all(req.session.user.id).map(x => x.professional_id)));
app.post('/api/favorites/:id', requireAuth, (req, res) => { q('INSERT OR IGNORE INTO favorites (client_id, professional_id) VALUES (?,?)').run(req.session.user.id, req.params.id); res.json({ ok: true }); });
app.delete('/api/favorites/:id', requireAuth, (req, res) => { q('DELETE FROM favorites WHERE client_id=? AND professional_id=?').run(req.session.user.id, req.params.id); res.json({ ok: true }); });

// Orçamentos
app.post('/api/quotes', requireAuth, (req, res) => {
  const { professionalId, city, description } = req.body || {};
  if (!professionalId || !description) return res.status(400).json({ error: 'Descreva o serviço.' });
  const p = getProfessional(professionalId); if (!p) return res.status(404).json({ error: 'Profissional não encontrado.' });
  q('INSERT INTO quotes (professional_id, client_id, client_name, city, description) VALUES (?,?,?,?,?)').run(p.id, req.session.user.id, req.session.user.name, city || p.city, description.trim());
  q('INSERT INTO contacts (client_id, professional_id, kind) VALUES (?,?,?)').run(req.session.user.id, p.id, 'quote');
  sendPushToUser(p.user_id, { title: 'Novo pedido de orçamento', body: `${req.session.user.name} pediu um orçamento: ${(description || '').trim().slice(0, 80)}`, url: '/#/painel' });
  res.json({ ok: true });
});
app.get('/api/quotes/mine', requireAuth, (req, res) => {
  const p = q('SELECT id FROM professionals WHERE user_id=?').get(req.session.user.id);
  const asClient = q('SELECT q.*, u.name AS professional_name FROM quotes q JOIN professionals pr ON pr.id=q.professional_id JOIN users u ON u.id=pr.user_id WHERE q.client_id=? ORDER BY q.id DESC').all(req.session.user.id);
  const asPro = p ? q('SELECT * FROM quotes WHERE professional_id=? ORDER BY id DESC').all(p.id) : [];
  res.json({ asClient, asPro });
});
app.post('/api/quotes/:id/reply', requireAuth, (req, res) => {
  const row = q('SELECT * FROM quotes WHERE id=?').get(req.params.id); if (!row) return res.status(404).json({ error: 'Pedido não encontrado.' });
  const p = q('SELECT * FROM professionals WHERE id=?').get(row.professional_id);
  if (!p || p.user_id !== req.session.user.id) return res.status(403).json({ error: 'Somente o profissional pode responder.' });
  q('UPDATE quotes SET response=?, status=? WHERE id=?').run((req.body?.response || '').trim(), 'respondido', row.id);
  sendPushToUser(row.client_id, { title: 'Resposta ao seu pedido de orçamento', body: (req.body?.response || '').trim().slice(0, 100), url: '/#/painel' });
  res.json({ ok: true });
});

// Denúncias
app.post('/api/reports', (req, res) => {
  const { targetType, targetId, reason } = req.body || {};
  if (!targetType || !targetId || !reason) return res.status(400).json({ error: 'Informe o motivo da denúncia.' });
  q('INSERT INTO reports (target_type, target_id, reporter_id, reason) VALUES (?,?,?,?)').run(targetType, Number(targetId), req.session.user?.id || null, reason.trim());
  res.json({ ok: true });
});

// Planos (Destaque R$ 29,90/mês — demonstração: ativa o plano; ligue um gateway como Mercado Pago/Stripe em produção)
app.post('/api/plans/upgrade', requireAuth, (req, res) => {
  const p = q('SELECT * FROM professionals WHERE user_id=?').get(req.session.user.id);
  if (!p) return res.status(404).json({ error: 'Crie seu perfil de profissional primeiro.' });
  q("UPDATE professionals SET plan='destaque' WHERE id=?").run(p.id);
  res.json({ ok: true, message: 'Plano Destaque ativado (demonstração — integre o pagamento em produção).' });
});
app.post('/api/plans/downgrade', requireAuth, (req, res) => {
  const p = q('SELECT * FROM professionals WHERE user_id=?').get(req.session.user.id);
  if (p) q("UPDATE professionals SET plan='gratuito' WHERE id=?").run(p.id);
  res.json({ ok: true });
});

// ---------- admin ----------
app.get('/api/admin/overview', requireAdmin, (req, res) => {
  res.json({
    totalUsers: q('SELECT COUNT(*) c FROM users').get().c,
    totalProfessionals: q('SELECT COUNT(*) c FROM professionals').get().c,
    pendingVerification: q("SELECT COUNT(*) c FROM professionals WHERE verification_status='pendente'").get().c,
    openReports: q("SELECT COUNT(*) c FROM reports WHERE status='aberto'").get().c,
    totalReviews: q('SELECT COUNT(*) c FROM reviews').get().c,
    professionals: listProfessionals(),
    reports: q('SELECT * FROM reports ORDER BY id DESC').all(),
    pendingDocs: q(`SELECT p.*, u.name, u.email FROM professionals p JOIN users u ON u.id=p.user_id WHERE p.verification_status='pendente'`).all()
  });
});
app.post('/api/admin/verify/:id', requireAdmin, (req, res) => {
  const approve = req.body?.approve !== false;
  q('UPDATE professionals SET verified=?, verification_status=? WHERE id=?').run(approve ? 1 : 0, approve ? 'aprovado' : 'recusado', req.params.id);
  res.json({ ok: true });
});
app.post('/api/admin/reports/:id/resolve', requireAdmin, (req, res) => { q("UPDATE reports SET status='resolvido' WHERE id=?").run(req.params.id); res.json({ ok: true }); });
app.delete('/api/admin/reviews/:id', requireAdmin, (req, res) => { q('DELETE FROM reviews WHERE id=?').run(req.params.id); res.json({ ok: true }); });
app.delete('/api/admin/users/:id', requireAdmin, (req, res) => {
  const target = Number(req.params.id);
  if (target === req.session.user.id) return res.status(400).json({ error: 'O administrador não pode excluir a própria conta por aqui.' });
  if (!q('SELECT id FROM users WHERE id=?').get(target)) return res.status(404).json({ error: 'Usuário não encontrado.' });
  deleteUserById(target);
  res.json({ ok: true });
});
app.delete('/api/admin/professionals/:id', requireAdmin, (req, res) => {
  const p = q('SELECT user_id FROM professionals WHERE id=?').get(req.params.id);
  if (p) { q('DELETE FROM professionals WHERE id=?').run(req.params.id); q('DELETE FROM users WHERE id=? AND role=?').run(p.user_id, 'professional'); }
  res.json({ ok: true });
});

// ---------- seed ----------
function seed() {
  if (q('SELECT COUNT(*) c FROM users').get().c > 0) return;
  const mkUser = (name, email, role, password = 'senha123') => q('INSERT INTO users (name, email, password_hash, role) VALUES (?,?,?,?)').run(name, email, bcrypt.hashSync(password, 10), role).lastInsertRowid;
  const admin = mkUser('Administrador', 'admin@achaprofissional.com.br', 'admin', 'admin123');
  const clients = ['Ana Souza', 'Bruno Lima', 'Carla Mendes', 'Diego Rocha', 'Fernanda Alves', 'Lucas Prado'].map((n, i) => ({ id: mkUser(n, `cliente${i + 1}@exemplo.com.br`, 'client'), name: n }));
  const pros = [
    ['Carlos Silva', 'carlos.eletricista@exemplo.com.br', 'Eletricista', 'São Paulo (SP)', 'Vila Mariana', '(11) 98765-4321', 'Eletricista há 12 anos. Instalações, quadros de luz, tomadas e reparos com garantia.', 'R$ 80 - R$ 200', 'destaque', 1],
    ['João Pereira', 'joao.pintor@exemplo.com.br', 'Pintor', 'São Paulo (SP)', 'Mooca', '(11) 97654-3210', 'Pintura residencial e comercial, massa corrida e textura. Orçamento grátis.', 'Orçamento grátis', 'gratuito', 1],
    ['Marcos Santos', 'marcos.pedreiro@exemplo.com.br', 'Pedreiro', 'Rio de Janeiro (RJ)', 'Tijuca', '(21) 96543-2109', 'Pedreiro experiente: reformas, alvenaria, pisos e acabamento.', 'R$ 150 - R$ 350 / dia', 'gratuito', 0],
    ['Rafael Costa', 'rafael.soldador@exemplo.com.br', 'Soldador', 'Belo Horizonte (MG)', 'Savassi', '(31) 95432-1098', 'Solda em portões, grades, estruturas metálicas e reparos.', 'R$ 120 - R$ 300', 'destaque', 1],
    ['Paulo Ferreira', 'paulo.encanador@exemplo.com.br', 'Encanador', 'Salvador (BA)', 'Pituba', '(71) 94321-0987', 'Encanador: vazamentos, desentupimento, troca de torneiras e instalações hidráulicas.', 'R$ 90 - R$ 250', 'gratuito', 1],
    ['Antônio Ribeiro', 'antonio.marceneiro@exemplo.com.br', 'Marceneiro', 'Curitiba (PR)', 'Batel', '(41) 93210-9876', 'Marcenaria sob medida: armários, cozinhas, portas e móveis planejados.', 'Orçamento grátis', 'gratuito', 0],
    ['Maria Oliveira', 'maria.diarista@exemplo.com.br', 'Diarista', 'Fortaleza (CE)', 'Meireles', '(85) 92109-8765', 'Diarista caprichosa e de confiança. Limpeza residencial e pós-obra.', 'R$ 120 - R$ 180 / dia', 'gratuito', 1],
    ['Felipe Almeida', 'felipe.ar@exemplo.com.br', 'Técnico de ar-condicionado', 'Porto Alegre (RS)', 'Moinhos de Vento', '(51) 91098-7654', 'Instalação, limpeza e manutenção de ar-condicionado split.', 'R$ 150 - R$ 400', 'destaque', 1],
  ];
  const reviewsData = [
    [0, [[0, 5, 'Ótimo trabalho, pontual e caprichoso. Recomendo!'], [1, 5, 'Resolveu o problema da fiação no mesmo dia.'], [2, 4, 'Bom preço e serviço bem feito.']]],
    [1, [[3, 5, 'Pintou meu apartamento inteiro, ficou perfeito.'], [4, 4, 'Trabalho limpo e dentro do prazo.']]],
    [2, [[0, 5, 'Reforma bem feita, sem sujeira.'], [5, 4, 'Bom pedreiro, recomendo.']]],
    [3, [[1, 5, 'Soldou meu portão, ficou firme e bonito.'], [2, 5, 'Excelente profissional.']]],
    [4, [[3, 5, 'Achou o vazamento rapidinho e resolveu.'], [4, 5, 'Atendimento ótimo, preço justo.']]],
    [5, [[0, 4, 'Armário ficou ótimo, só demorou um pouco.'], [5, 5, 'Móvel sob medida perfeito!']]],
    [6, [[1, 5, 'Limpeza impecável, muito caprichosa.'], [2, 5, 'De confiança, recomendo demais.']]],
    [7, [[3, 5, 'Instalou o ar rapidinho, tudo funcionando.'], [4, 4, 'Bom técnico, preço justo.']]],
  ];
  pros.forEach(([name, email, prof, city, bairro, phone, desc, price, plan, verified]) => {
    const uid = mkUser(name, email, 'professional');
    q('INSERT INTO professionals (user_id, profession, city, neighbourhood, phone, description, price, plan, verified, verification_status) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(uid, prof, city, bairro, phone, desc, price, plan, verified, verified ? 'aprovado' : 'nao_enviado');
  });
  reviewsData.forEach(([pi, revs]) => {
    const pid = pi + 1;
    revs.forEach(([ci, rating, comment]) => {
      const c = clients[ci];
      q('INSERT INTO contacts (client_id, professional_id, kind) VALUES (?,?,?)').run(c.id, pid, 'quote');
      q('INSERT INTO reviews (professional_id, client_id, client_name, rating, comment) VALUES (?,?,?,?,?)').run(pid, c.id, c.name, rating, comment);
    });
  });
  console.log('Banco criado com 8 profissionais de exemplo e avaliações. Admin: admin@achaprofissional.com.br / admin123');
}
seed();

app.get('/api/health', (req, res) => res.json({ ok: true, professionals: q('SELECT COUNT(*) c FROM professionals').get().c }));
app.get('*', (req, res) => {
  const publicIndex = path.join(__dirname, 'public', 'index.html');
  const rootIndex = path.join(__dirname, 'index.html');
  res.sendFile(fs.existsSync(publicIndex) ? publicIndex : rootIndex);
});
app.listen(PORT, () => console.log(`AchaProfissional no ar em http://localhost:${PORT}`));
