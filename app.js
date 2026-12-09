// AchaProfissional — frontend (SPA, sem build). Cidades: window.CIDADES (5.571 municípios do IBGE).
const app = document.getElementById('app');
let ME = null, FAVS = new Set();
let deferredInstall = null, pushOn = false;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const stars = (n, total) => '★'.repeat(Math.round(n)) + '☆'.repeat(5 - Math.round(n)) + (total != null ? ` <span class="muted">${n.toFixed(1)} (${total} avaliações)</span>` : '');
const initials = n => (n || '?').split(' ').map(x => x[0]).slice(0, 2).join('').toUpperCase();
async function api(path, opts = {}) {
  const r = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...opts, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || 'Erro no servidor.'); return d;
}
async function refreshMe() { const d = await api('/api/auth/me'); ME = d.user; if (ME) { try { FAVS = new Set(await api('/api/favorites')); } catch { FAVS = new Set(); } } renderNav(); }
function setBottomNav() {
  const h = location.hash || '#/';
  const map = { '#/': 'home', '#/buscar': 'buscar', '#/favoritos': 'favoritos', '#/painel': 'perfil', '#/login': 'perfil', '#/cadastro': 'perfil' };
  let key = 'home';
  for (const k in map) if (h === k || h.startsWith(k + '?') || h.startsWith(k + '/')) key = map[k];
  document.querySelectorAll('#bottomNav a').forEach(a => a.classList.toggle('active', a.dataset.nav === key));
}
function renderNav() {
  setBottomNav();
  document.getElementById('navUser').innerHTML = ME
    ? `Olá, ${esc(ME.name.split(' ')[0])} · <a href="#/painel">Meu painel</a> · <a href="#" onclick="logout(event)">Sair</a>`
    : `<a href="#/login">Entrar</a> · <a href="#/cadastro">Cadastrar</a>`;
}
async function logout(e) { e.preventDefault(); await api('/api/auth/logout', { method: 'POST' }); ME = null; location.hash = '#/'; render(); }
function cityOptions(sel) { return `<option value="">Todas as cidades</option>` + (window.CIDADES || []).map(c => `<option ${sel === c ? 'selected' : ''}>${esc(c)}</option>`).join(''); }
function cityDatalist() { document.getElementById('cidades').innerHTML = (window.CIDADES || []).map(c => `<option value="${esc(c)}">`).join(''); }
function card(p) {
  return `<div class="card ${p.plan === 'destaque' ? 'destaque' : ''}">
  ${p.plan === 'destaque' ? '<span class="badge gold">★ DESTAQUE</span> ' : ''}${p.verified ? '<span class="badge">✓ Verificado</span>' : ''}
  <div style="display:flex;gap:12px;align-items:center;margin-top:8px">
  ${p.photo_path ? `<img src="${esc(p.photo_path)}" style="width:64px;height:64px;border-radius:50%;object-fit:cover">` : `<div class="avatar">${initials(p.name)}</div>`}
  <div><strong>${esc(p.name)}</strong><br><span class="muted">${esc(p.profession)} · ${esc(p.city)}</span><br><span class="stars">${stars(p.avgRating, p.totalReviews)}</span></div></div>
  <p class="muted">${esc(p.description || '')}</p>
  <p><span class="price">${esc(p.price || 'Orçamento grátis')}</span> · ${esc(p.neighbourhood || '')}</p>
  <a class="btn small" href="#/profissional/${p.id}">Ver perfil</a>
  ${ME ? `<button class="btn ghost small" onclick="toggleFav(${p.id},this)">${FAVS.has(p.id) ? '♥ Favoritado' : '♡ Favoritar'}</button>` : ''}</div>`;
}
async function toggleFav(id, btn) { try { if (FAVS.has(id)) { await api('/api/favorites/' + id, { method: 'DELETE' }); FAVS.delete(id); } else { await api('/api/favorites/' + id, { method: 'POST' }); FAVS.add(id); } render(); } catch (e) { alert(e.message); } }
async function contactWhats(p) {
  if (!ME) { alert('Faça login como cliente para entrar em contato pelo site — é isso que libera a avaliação depois.'); location.hash = '#/login'; return; }
  try { await api('/api/contact/' + p.id, { method: 'POST', body: { kind: 'whatsapp' } }); } catch (e) { /* segue */ }
  window.open('https://wa.me/55' + (p.phone || '').replace(/\D/g, '') + '?text=' + encodeURIComponent('Olá ' + p.name + '! Vi seu perfil no AchaProfissional e quero um orçamento.'), '_blank');
}
async function report(targetType, targetId) { const reason = prompt('Descreva o motivo da denúncia:'); if (!reason) return; try { await api('/api/reports', { method: 'POST', body: { targetType, targetId, reason } }); alert('Denúncia enviada. O administrador vai analisar. Obrigado!'); } catch (e) { alert(e.message); } }

// ---------- páginas ----------
async function home() {
  const profs = await api('/api/professions').catch(() => []);
  const top = ['Eletricista', 'Pintor', 'Pedreiro', 'Encanador', 'Soldador', 'Diarista'];
  app.innerHTML = `<section class="hero" style="margin:0 -16px;padding-left:16px;padding-right:16px">
  <h1>Qual profissional você procura?</h1><p>Profissionais autônomos avaliados por clientes de verdade, perto de você.</p>
  <div class="searchbox"><input id="q" placeholder="Ex.: eletricista, pintor, encanador..." onkeydown="if(event.key==='Enter')goSearch()">
  <select id="prof"><option value="">Todas as profissões</option>${profs.map(p => `<option>${esc(p)}</option>`).join('')}</select>
  <button class="btn gold" onclick="goSearch()">Buscar</button></div>
  <div class="chips">${top.map(p => `<button class="chip" onclick="location.hash='#/buscar?profession='+encodeURIComponent('${p}')">${p}</button>`).join('')}</div></section>
  <h2>Profissões mais buscadas</h2><div class="chips" style="justify-content:flex-start">${profs.map(p => `<button class="chip" style="background:#fff;color:#0f2a3d;border-color:#cbd5e1" onclick="location.hash='#/buscar?profession='+encodeURIComponent('${p}')">${esc(p)}</button>`).join('')}</div>
  <h2>Profissionais em destaque</h2><div id="list" class="grid"><p class="muted">Carregando...</p></div>
  <p class="muted">São ${(window.CIDADES || []).length.toLocaleString('pt-BR')} cidades do Brasil na busca — de A a Z, com UF para não confundir cidades de mesmo nome.</p>`;
  const list = await api('/api/professionals');
  document.getElementById('list').innerHTML = list.slice(0, 6).map(card).join('') || '<p>Nenhum profissional ainda.</p>';
}
function goSearch() { const q = document.getElementById('q')?.value || '', p = document.getElementById('prof')?.value || ''; location.hash = '#/buscar?' + new URLSearchParams({ q, profession: p }).toString(); }
async function buscar() {
  const sp = new URLSearchParams(location.hash.split('?')[1] || '');
  const profs = await api('/api/professions').catch(() => []);
  app.innerHTML = `<h1>Buscar profissionais</h1>
  <div class="filters">
  <input id="f-q" placeholder="Nome ou palavra-chave" value="${esc(sp.get('q') || '')}">
  <select id="f-prof"><option value="">Todas as profissões</option>${profs.map(p => `<option ${sp.get('profession') === p ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select>
  <input id="f-city" list="cidades" placeholder="Cidade (UF) — digite para filtrar" value="${esc(sp.get('city') || '')}">
  <select id="f-rating"><option value="">Qualquer nota</option>${[5, 4, 3].map(n => `<option value="${n}" ${sp.get('minRating') == n ? 'selected' : ''}>${n} estrelas ou mais</option>`).join('')}</select>
  <label style="display:flex;align-items:center;gap:6px"><input type="checkbox" id="f-avail" style="width:auto" ${sp.get('available') ? 'checked' : ''}> Disponível agora</label>
  <button class="btn" onclick="doFilter()">Filtrar</button></div>
  <div id="res" class="grid"></div>`;
  doFilter(true);
}
async function doFilter(first) {
  const params = new URLSearchParams({ q: document.getElementById('f-q').value, profession: document.getElementById('f-prof').value, city: document.getElementById('f-city').value, minRating: document.getElementById('f-rating').value });
  if (document.getElementById('f-avail').checked) params.set('available', '1');
  const list = await api('/api/professionals?' + params.toString());
  document.getElementById('res').innerHTML = list.map(card).join('') || '<p>Nenhum profissional encontrado com esses filtros. Tente outra cidade ou profissão.</p>';
}
async function perfil(id) {
  const p = await api('/api/professionals/' + id);
  const fav = FAVS.has(p.id);
  app.innerHTML = `<p><a href="#/buscar">← Voltar à busca</a></p>
  <div class="card ${p.plan === 'destaque' ? 'destaque' : ''}">
  ${p.plan === 'destaque' ? '<span class="badge gold">★ DESTAQUE</span> ' : ''}${p.verified ? '<span class="badge">✓ Verificado</span>' : '<span class="badge gray">Não verificado</span>'}
  <div style="display:flex;gap:14px;align-items:center;margin:12px 0">${p.photo_path ? `<img src="${esc(p.photo_path)}" style="width:90px;height:90px;border-radius:50%;object-fit:cover">` : `<div class="avatar" style="width:90px;height:90px;font-size:32px">${initials(p.name)}</div>`}
  <div><h1 style="margin:0">${esc(p.name)}</h1><p class="muted" style="margin:4px 0">${esc(p.profession)} · ${esc(p.city)}${p.neighbourhood ? ' · ' + esc(p.neighbourhood) : ''}</p>
  <span class="stars">${stars(p.avgRating, p.totalReviews)}</span><p><span class="price">${esc(p.price || 'Orçamento grátis')}</span> · ${p.available ? 'Disponível' : 'Indisponível no momento'}</p></div></div>
  <p>${esc(p.description || '')}</p>
  <button class="btn" onclick='contactWhats(${JSON.stringify(p)})'>💬 Chamar no WhatsApp</button>
  ${ME ? `<button class="btn ghost" onclick="toggleFav(${p.id},this)">${fav ? '♥ Favoritado' : '♡ Favoritar'}</button>` : `<a class="btn ghost" href="#/login">♡ Favoritar (faça login)</a>`}
  <button class="btn ghost" onclick="report('profile',${p.id})">Denunciar perfil</button></div>
  <h2>Fotos de trabalhos</h2><div class="photos">${p.photos.length ? p.photos.map(x => `<img class="photo" src="${esc(x)}">`).join('') : '<p class="muted">Este profissional ainda não enviou fotos de trabalhos.</p>'}</div>
  <h2>Pedir orçamento</h2>
  <form class="card" onsubmit="sendQuote(event,${p.id})"><label>Descreva o serviço que você precisa</label><textarea id="quote-desc" rows="4" required placeholder="Ex.: trocar 3 tomadas da sala e instalar um chuveiro novo..."></textarea>
  <label>Sua cidade</label><input id="quote-city" list="cidades" value="${esc(p.city)}"><br><br><button class="btn">Enviar pedido de orçamento</button>
  <p class="muted">O profissional da região recebe seu pedido e responde pelo site. Pedir orçamento também libera sua avaliação depois.</p></form>
  <h2>Avaliações (${p.totalReviews})</h2>
  ${p.reviews.map(r => `<div class="card"><span class="stars">${stars(r.rating)}</span> <strong>${esc(r.client_name)}</strong> <span class="muted">${esc(r.created_at)}</span><p>${esc(r.comment)}</p>${r.reply ? `<p style="background:#f0fdfa;padding:10px;border-radius:8px"><strong>Resposta do profissional:</strong> ${esc(r.reply)}</p>` : ''}<button class="btn ghost small" onclick="report('review',${r.id})">Denunciar avaliação</button></div>`).join('') || '<p class="muted">Ainda não há avaliações.</p>'}
  <h3>Deixe sua avaliação</h3><p class="muted">Só pode avaliar quem entrou em contato com o profissional pelo site (botão de WhatsApp ou pedido de orçamento). Isso evita avaliações falsas.</p>
  <form class="card" onsubmit="sendReview(event,${p.id})"><label>Nota</label><select id="rev-rating"><option value="5">5 — Excelente</option><option value="4">4 — Muito bom</option><option value="3">3 — Bom</option><option value="2">2 — Ruim</option><option value="1">1 — Péssimo</option></select>
  <label>Comentário</label><textarea id="rev-comment" rows="3" required></textarea><br><br><button class="btn">Enviar avaliação</button></form>
  <div id="msg"></div>`;
}
async function sendQuote(e, id) { e.preventDefault(); if (!ME) { alert('Faça login para pedir orçamento.'); location.hash = '#/login'; return; } try { await api('/api/quotes', { method: 'POST', body: { professionalId: id, city: document.getElementById('quote-city').value, description: document.getElementById('quote-desc').value } }); alert('Pedido enviado! O profissional vai responder.'); e.target.reset(); } catch (err) { alert(err.message); } }
async function sendReview(e, id) { e.preventDefault(); if (!ME) { alert('Faça login para avaliar.'); location.hash = '#/login'; return; } try { await api('/api/professionals/' + id + '/reviews', { method: 'POST', body: { rating: Number(document.getElementById('rev-rating').value), comment: document.getElementById('rev-comment').value } }); alert('Avaliação enviada. Obrigado!'); render(); } catch (err) { alert(err.message); } }
function authPage(mode) {
  const isLogin = mode === 'login';
  app.innerHTML = `<form class="card" onsubmit="doAuth(event,'${mode}')">
  <h1>${isLogin ? 'Entrar' : 'Criar conta'}</h1>
  ${!isLogin ? `<label>Você é</label><select id="role"><option value="client">Cliente — quero contratar</option><option value="professional">Profissional — quero ser encontrado</option></select>` : ''}
  <label>Nome completo</label>${isLogin ? '' : '<input id="name" required>'}
  <label>E-mail</label><input id="email" type="email" required>
  <label>Senha</label><input id="password" type="password" required minlength="6">
  ${isLogin ? '<label style="display:flex;align-items:center;gap:8px;font-weight:400"><input type="checkbox" id="rememberMe" style="width:auto" checked> Manter conectado neste aparelho</label>' : ''}
  ${!isLogin ? '<label>Confirme a senha</label><input id="passwordConfirm" type="password" required minlength="6">' : ''}
  <br><br><button class="btn" style="width:100%">${isLogin ? 'Entrar' : 'Criar minha conta'}</button>
  <p class="muted">${isLogin ? 'Esqueceu a senha? <a href="#/recuperar">Recuperar senha</a> · ' : ''}Não tem conta? <a href="#/${isLogin ? 'cadastro' : 'login'}">${isLogin ? 'Cadastre-se' : 'Entrar'}</a></p>
  <div id="msg"></div></form>`;
}
async function doAuth(e, mode) {
  e.preventDefault();
  const body = { email: document.getElementById('email').value, password: document.getElementById('password').value, rememberMe: !!document.getElementById('rememberMe')?.checked };
  if (mode !== 'login') { body.name = document.getElementById('name').value; body.passwordConfirm = document.getElementById('passwordConfirm').value; body.role = document.getElementById('role').value; }
  try { const d = await api('/api/auth/' + mode, { method: 'POST', body }); ME = d.user; renderNav(); location.hash = d.user.role === 'admin' ? '#/admin' : '#/painel'; render(); }
  catch (err) { document.getElementById('msg').innerHTML = `<div class="msg err">${esc(err.message)}</div>`; }
}
function recuperar() {
  app.innerHTML = `<form class="card" onsubmit="doForgot(event)"><h1>Recuperar senha</h1>
  <p class="muted">Enviamos um código de 6 dígitos para o seu e-mail. <strong>Em produção, é preciso ligar um serviço de e-mail</strong> (ver README). Em ambiente local, o código aparece na tela apenas para teste.</p>
  <label>E-mail</label><input id="email" type="email" required><br><br><button class="btn">Enviar código</button><div id="msg"></div></form>
  <form class="card" onsubmit="doReset(event)"><h2>Já tenho o código</h2>
  <label>E-mail</label><input id="email2" type="email" required><label>Código</label><input id="code" required>
  <label>Nova senha</label><input id="password" type="password" required minlength="6"><label>Confirme a nova senha</label><input id="passwordConfirm" type="password" required minlength="6">
  <br><br><button class="btn">Redefinir senha</button><div id="msg2"></div></form>`;
}
async function doForgot(e) { e.preventDefault(); const d = await api('/api/auth/forgot', { method: 'POST', body: { email: document.getElementById('email').value } }); document.getElementById('msg').innerHTML = `<div class="msg ok">${esc(d.message)}${d.demoCode ? `<br>Código (teste): <strong>${d.demoCode}</strong>` : ''}</div>`; }
async function doReset(e) { e.preventDefault(); try { await api('/api/auth/reset', { method: 'POST', body: { email: document.getElementById('email2').value, code: document.getElementById('code').value, password: document.getElementById('password').value, passwordConfirm: document.getElementById('passwordConfirm').value } }); document.getElementById('msg2').innerHTML = '<div class="msg ok">Senha redefinida! <a href="#/login">Entrar</a></div>'; } catch (err) { document.getElementById('msg2').innerHTML = `<div class="msg err">${esc(err.message)}</div>`; } }
async function painel() {
  if (!ME) { location.hash = '#/login'; return; }
  const pro = ME.role === 'professional' ? await api('/api/me/professional') : null;
  const quotes = await api('/api/quotes/mine');
  app.innerHTML = `<h1>Meu painel</h1><p>Olá, <strong>${esc(ME.name)}</strong> (${esc(ME.role === 'professional' ? 'Profissional' : ME.role === 'admin' ? 'Administrador' : 'Cliente')})</p>
  ${ME.role === 'admin' ? '<p><a class="btn" href="#/admin">Abrir painel do administrador</a></p>' : ''}
  <div class="card"><h2>Notificações e conta</h2>
  <p><button class="btn ghost" id="pushBtn" onclick="togglePush()">Ativar notificações</button> <span class="muted" id="pushState"></span></p>
  <p class="muted">Receba aviso quando chegar um pedido de orçamento, uma avaliação nova ou uma resposta. Para funcionar de verdade, o site precisa das chaves de notificação configuradas (ver README).</p>
  <p><button class="btn danger" onclick="deleteAccount()">Excluir minha conta</button></p>
  <p class="muted">Excluir a conta apaga seu perfil, avaliações, favoritos e pedidos. Não dá para desfazer. Você vai precisar confirmar com a sua senha.</p>
  <h3>Trocar minha senha</h3>
  <form onsubmit="changePassword(event)"><label>Senha atual</label><input id="curPass" type="password" required minlength="6"><label>Nova senha</label><input id="newPass" type="password" required minlength="6"><label>Confirme a nova senha</label><input id="newPass2" type="password" required minlength="6"><br><button class="btn">Trocar senha</button><div id="passMsg"></div></form></div>
  ${ME.role === 'professional' ? (pro ? `
  <div class="card"><h2>Meu perfil profissional</h2><p>${esc(pro.profession)} · ${esc(pro.city)} · Plano: <strong>${esc(pro.plan)}</strong> ${pro.verified ? '· <span class="badge">✓ Verificado</span>' : '· <span class="badge gray">Não verificado</span>'} · Nota ${pro.avgRating.toFixed(1)} (${pro.totalReviews})</p>
  <p class="muted">Plano gratuito: até 3 fotos de trabalhos. Plano Destaque: até 10 fotos, topo da busca e mais pedidos de orçamento. <a href="#/planos">Ver planos</a></p>
  <form onsubmit="saveProfile(event)" enctype="multipart/form-data">
  <label>Profissão</label><input name="profession" value="${esc(pro.profession)}" required>
  <label>Cidade de atendimento</label><input name="city" list="cidades" value="${esc(pro.city)}" required>
  <label>Bairro</label><input name="neighbourhood" value="${esc(pro.neighbourhood || '')}">
  <label>Telefone / WhatsApp</label><input name="phone" value="${esc(pro.phone || '')}">
  <label>Descrição curta</label><textarea name="description" rows="3">${esc(pro.description || '')}</textarea>
  <label>Faixa de preço (ou deixe "Orçamento grátis")</label><input name="price" value="${esc(pro.price || '')}">
  <label>Idade (opcional — não aparece na busca)</label><input name="age" type="number" value="${esc(pro.age || '')}">
  <label><input type="checkbox" name="available" value="1" style="width:auto" ${pro.available ? 'checked' : ''}> Disponível para novos serviços</label>
  <label>Foto de perfil</label><input type="file" name="photo" accept="image/*">
  <label>Fotos de trabalhos</label><input type="file" name="works" accept="image/*" multiple>
  <label>Documento para verificação (RG/CNH — só o administrador vê)</label><input type="file" name="document" accept="image/*,.pdf">
  <br><br><button class="btn">Salvar perfil</button></form></div>
  <h2>Pedidos de orçamento recebidos</h2>${quotes.asPro.map(qo => `<div class="card"><strong>${esc(qo.client_name)}</strong> · ${esc(qo.city || '')} · ${esc(qo.created_at)}<p>${esc(qo.description)}</p>${qo.response ? `<p><strong>Sua resposta:</strong> ${esc(qo.response)}</p>` : `<form onsubmit="replyQuote(event,${qo.id})"><textarea id="qr-${qo.id}" rows="2" required placeholder="Responda com valor e prazo..."></textarea><br><button class="btn small">Responder</button></form>`}</div>`).join('') || '<p class="muted">Nenhum pedido ainda.</p>'}
  <h2>Responder avaliações</h2><p class="muted">Abra seu <a href="#/profissional/${pro.id}">perfil público</a> para ver as avaliações. A resposta é feita pelo administrador? Não — use o formulário abaixo com o nº da avaliação.</p>
  <form class="card" onsubmit="replyReview(event)"><label>Nº da avaliação</label><input id="rev-id" type="number" required><label>Sua resposta</label><textarea id="rev-reply" rows="2" required></textarea><br><button class="btn small">Responder avaliação</button></form>`
  : `<div class="card"><h2>Criar meu perfil profissional</h2><p>Preencha seus dados para aparecer na busca.</p>
  <form onsubmit="createProfile(event)" enctype="multipart/form-data">
  <label>Profissão</label><input name="profession" required placeholder="Ex.: Eletricista">
  <label>Cidade de atendimento</label><input name="city" list="cidades" required placeholder="Digite e escolha a cidade (UF)">
  <label>Bairro</label><input name="neighbourhood"><label>Telefone / WhatsApp</label><input name="phone" required>
  <label>Descrição curta</label><textarea name="description" rows="3" required></textarea>
  <label>Faixa de preço</label><input name="price" placeholder="Ex.: R$ 80 - R$ 200 ou Orçamento grátis">
  <label>Idade (opcional)</label><input name="age" type="number">
  <label>Foto de perfil</label><input type="file" name="photo" accept="image/*">
  <label>Fotos de trabalhos</label><input type="file" name="works" accept="image/*" multiple>
  <label>Documento para verificação</label><input type="file" name="document" accept="image/*,.pdf">
  <br><br><button class="btn">Criar perfil</button></form></div>`) : ''}
  <h2>Meus favoritos</h2><div id="favlist" class="grid"></div>
  <h2>Meus pedidos de orçamento</h2>${quotes.asClient.map(qo => `<div class="card"><strong>${esc(qo.professional_name)}</strong><p>${esc(qo.description)}</p>${qo.response ? `<p><strong>Resposta:</strong> ${esc(qo.response)}</p>` : '<p class="muted">Aguardando resposta do profissional.</p>'}</div>`).join('') || '<p class="muted">Você ainda não pediu orçamentos.</p>'}`;
  const favIds = [...FAVS]; const all = favIds.length ? await api('/api/professionals') : [];
  document.getElementById('favlist').innerHTML = all.filter(p => FAVS.has(p.id)).map(card).join('') || '<p class="muted">Nenhum favorito ainda.</p>';
}
async function submitProfileForm(e, url, method) {
  e.preventDefault(); const fd = new FormData(e.target);
  const r = await fetch(url, { method, body: fd }); const d = await r.json().catch(() => ({}));
  if (!r.ok) { alert(d.error || 'Erro ao salvar.'); return; } alert('Perfil salvo!'); render();
}
function createProfile(e) { submitProfileForm(e, '/api/professionals', 'POST'); }
function saveProfile(e) { submitProfileForm(e, '/api/professionals/me', 'PUT'); }
async function replyQuote(e, id) { e.preventDefault(); await api('/api/quotes/' + id + '/reply', { method: 'POST', body: { response: document.getElementById('qr-' + id).value } }); alert('Resposta enviada!'); render(); }
async function replyReview(e) { e.preventDefault(); try { await api('/api/reviews/' + document.getElementById('rev-id').value + '/reply', { method: 'POST', body: { reply: document.getElementById('rev-reply').value } }); alert('Resposta enviada!'); } catch (err) { alert(err.message); } }
function planos() {
  app.innerHTML = `<h1>Planos e preços</h1><p>Grátis para o cliente, sempre. Para o profissional:</p>
  <div class="plans"><div class="plan"><h2>Gratuito</h2><p class="price">R$ 0 / mês</p><ul><li>Perfil básico na busca</li><li>Até 3 fotos de trabalhos</li><li>Recebe pedidos de orçamento</li><li>Avaliações e respostas</li></ul><button class="btn ghost" onclick="location.hash='#/cadastro'">Começar grátis</button></div>
  <div class="plan hot"><h2>⭐ Destaque</h2><p class="price">R$ 29,90 / mês</p><ul><li>Aparece no topo da busca, com destaque</li><li>Até 10 fotos de trabalhos</li><li>Mais pedidos de orçamento</li><li>Selo de destaque no perfil</li></ul><button class="btn gold" onclick="upgrade()">Assinar Destaque</button><p class="muted">Demonstração: a assinatura é ativada na hora. Em produção, ligue um gateway de pagamento (Mercado Pago ou Stripe) — ver README.</p></div></div>`;
}
async function upgrade() { if (!ME) { alert('Faça login como profissional.'); location.hash = '#/login'; return; } try { const d = await api('/api/plans/upgrade', { method: 'POST' }); alert(d.message); } catch (e) { alert(e.message); } }
async function admin() {
  if (!ME || ME.role !== 'admin') { app.innerHTML = `<h1>Painel do Administrador</h1><p>Faça login com a conta de administrador.</p><a class="btn" href="#/login">Entrar</a>`; return; }
  const o = await api('/api/admin/overview');
  app.innerHTML = `<h1>Painel do Administrador</h1>
  <p>Usuários: <strong>${o.totalUsers}</strong> · Profissionais: <strong>${o.totalProfessionals}</strong> · Verificações pendentes: <strong>${o.pendingVerification}</strong> · Denúncias abertas: <strong>${o.openReports}</strong> · Avaliações: <strong>${o.totalReviews}</strong></p>
  <h2>Verificações de documento pendentes</h2>${o.pendingDocs.map(p => `<div class="card"><strong>${esc(p.name)}</strong> — ${esc(p.profession)} · ${esc(p.city)}<br>${p.document_path ? `<a href="${esc(p.document_path)}" target="_blank">Ver documento enviado</a>` : 'Sem documento'}<br><button class="btn small" onclick="verify(${p.id},true)">Aprovar selo verificado</button> <button class="btn ghost small" onclick="verify(${p.id},false)">Recusar</button></div>`).join('') || '<p class="muted">Nenhuma verificação pendente.</p>'}
  <h2>Denúncias</h2>${o.reports.map(r => `<div class="card"><strong>${esc(r.target_type)} #${r.target_id}</strong> — ${esc(r.status)}<p>${esc(r.reason)}</p>${r.status === 'aberto' ? `<button class="btn small" onclick="resolveReport(${r.id})">Marcar como resolvida</button>` : ''}</div>`).join('') || '<p class="muted">Nenhuma denúncia.</p>'}
  <h2>Profissionais cadastrados</h2><table><tr><th>Nome</th><th>Profissão</th><th>Cidade</th><th>Nota</th><th>Plano</th><th></th></tr>
  ${o.professionals.map(p => `<tr><td>${esc(p.name)}</td><td>${esc(p.profession)}</td><td>${esc(p.city)}</td><td>${p.avgRating.toFixed(1)} (${p.totalReviews})</td><td>${esc(p.plan)}</td><td><a href="#/profissional/${p.id}">Ver</a> · <a href="#" onclick="delPro(event,${p.id})">Remover</a></td></tr>`).join('')}</table>`;
}
async function verify(id, ok) { await api('/api/admin/verify/' + id, { method: 'POST', body: { approve: ok } }); render(); }
async function resolveReport(id) { await api('/api/admin/reports/' + id + '/resolve', { method: 'POST' }); render(); }
async function delPro(e, id) { e.preventDefault(); if (!confirm('Remover este profissional?')) return; await api('/api/admin/professionals/' + id, { method: 'DELETE' }); render(); }
function legal(kind) {
  const priv = `<h1>Política de Privacidade</h1><p><strong>Última atualização:</strong> dezembro de 2026. O AchaProfissional trata dados pessoais conforme a LGPD (Lei nº 13.709/2018).</p>
  <h2>Dados que coletamos</h2><p>Nome, e-mail, telefone/WhatsApp, cidade e bairro de atendimento, profissão, descrição, fotos e documentos de verificação (profissionais); avaliações, pedidos de orçamento e favoritos.</p>
  <h2>Para que usamos</h2><p>Para exibir perfis na busca, permitir contato via WhatsApp, pedidos de orçamento, avaliações e administração da plataforma. Não vendemos seus dados.</p>
  <h2>Seus direitos</h2><p>Você pode pedir acesso, correção ou exclusão dos seus dados e revogar o consentimento. Documentos de verificação são vistos apenas pelo administrador e usados somente para o selo de verificado.</p>
  <h2>Segurança</h2><p>Senhas são guardadas com hash (bcrypt) e nunca em texto claro. Para exercer seus direitos, fale com o administrador da plataforma.</p>`;
  const termos = `<h1>Termos de Uso</h1><p><strong>Última atualização:</strong> dezembro de 2026.</p>
  <h2>1. O serviço</h2><p>O AchaProfissional conecta clientes a profissionais autônomos. Não somos parte do contrato entre cliente e profissional nem garantimos o serviço prestado.</p>
  <h2>2. Cadastro</h2><p>Você é responsável pela veracidade das informações do seu perfil. Perfis falsos ou com conteúdo ofensivo podem ser removidos pelo administrador.</p>
  <h2>3. Avaliações</h2><p>Só pode avaliar quem entrou em contato com o profissional pelo site. Avaliações falsas podem ser removidas.</p>
  <h2>4. Planos</h2><p>O uso é gratuito para clientes. O profissional pode usar o plano gratuito ou assinar o Destaque (R$ 29,90/mês), com cancelamento a qualquer momento.</p>
  <h2>5. Responsabilidade</h2><p>Negociações, valores e prazos são combinados diretamente entre cliente e profissional.</p>`;
  app.innerHTML = kind === 'privacidade' ? priv : termos;
}
async function render() {
  const h = location.hash || '#/';
  if (!ME) await refreshMe(); else renderNav();
  try {
    if (h === '#/' || h === '') await home();
    else if (h.startsWith('#/buscar')) await buscar();
    else if (h.startsWith('#/profissional/')) await perfil(h.split('/')[2]);
    else if (h === '#/favoritos') await favoritos();
    else if (h === '#/login') authPage('login');
    else if (h === '#/cadastro') authPage('cadastro');
    else if (h === '#/recuperar') recuperar();
    else if (h === '#/painel') await painel();
    else if (h === '#/planos') planos();
    else if (h === '#/admin') await admin();
    else if (h === '#/privacidade') legal('privacidade');
    else if (h === '#/termos') legal('termos');
    else await home();
  } catch (e) { app.innerHTML = !navigator.onLine ? `<div class="card"><h1>Você está sem internet</h1><p>Não foi possível carregar esta página agora. Verifique a conexão e toque em tentar de novo.</p><button class="btn" onclick="render()">Tentar de novo</button></div>` : `<div class="msg err">${esc(e.message)}</div><p><a href="#/">Voltar à página inicial</a></p>`; }
  window.scrollTo(0, 0);
}
// ---------- Favoritos ----------
async function favoritos() {
  if (!ME) { app.innerHTML = `<h1>Favoritos</h1><p>Faça login para ver seus profissionais favoritados.</p><a class="btn" href="#/login">Entrar</a>`; return; }
  const all = await api('/api/professionals');
  const favs = all.filter(p => FAVS.has(p.id));
  app.innerHTML = `<h1>Meus favoritos</h1>${favs.length ? '<div class="grid">' + favs.map(card).join('') + '</div>' : '<p class="muted">Você ainda não favoritou ninguém. Toque no coração ♡ no perfil de um profissional.</p><a class="btn" href="#/buscar">Buscar profissionais</a>'}`;
}

// ---------- PWA: instalar o aplicativo ----------
function isIOS() { return /iphone|ipad|ipod/i.test(navigator.userAgent); }
function showInstallBar() {
  const bar = document.getElementById('installBar');
  if (!bar || localStorage.getItem('ap-install-dismissed')) return;
  bar.style.display = 'block';
  bar.innerHTML = `<div class="card"><strong>📲 Instalar o aplicativo</strong><span class="muted">Use o AchaProfissional como app, sem ocupar quase nada.</span><button class="btn small gold" onclick="installApp()">Instalar</button><button class="btn ghost small" onclick="dismissInstall()">Agora não</button></div>`;
}
function dismissInstall() { localStorage.setItem('ap-install-dismissed', '1'); document.getElementById('installBar').style.display = 'none'; }
function installApp() {
  if (deferredInstall) { deferredInstall.prompt(); deferredInstall.userChoice.then(() => { deferredInstall = null; document.getElementById('installBar').style.display = 'none'; }); return; }
  openInstallHelp();
}
function openInstallHelp() {
  const m = document.getElementById('installModal');
  m.style.display = 'flex';
  m.innerHTML = `<div class="sheet"><h1>Como instalar o aplicativo</h1>
  <h2>Android (Chrome)</h2><ol><li>Abra o site no <strong>Chrome</strong>.</li><li>Toque nos <strong>três pontinhos ⋮</strong> no canto superior direito.</li><li>Toque em <strong>“Instalar aplicativo”</strong> ou <strong>“Adicionar à tela inicial”</strong>.</li><li>Confirme em <strong>Instalar</strong>. Pronto: o ícone aparece na tela inicial.</li></ol>
  <h2>iPhone (Safari)</h2><ol><li>Abra o site no <strong>Safari</strong> (no iPhone não funciona pelo Chrome).</li><li>Toque no botão <strong>Compartilhar</strong> (o quadrado com a seta para cima, embaixo da tela).</li><li>Role e toque em <strong>“Adicionar à Tela de Início”</strong>.</li><li>Toque em <strong>Adicionar</strong>. Pronto: o ícone aparece na tela inicial.</li></ol>
  <p class="muted">No iPhone não aparece botão automático de instalar — é sempre por esse caminho do Safari. Depois de instalado, o app abre em tela cheia, como um aplicativo normal.</p>
  <button class="btn" style="width:100%" onclick="document.getElementById('installModal').style.display='none'">Entendi</button></div>`;
}
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e; showInstallBar(); });
window.addEventListener('appinstalled', () => { deferredInstall = null; document.getElementById('installBar').style.display = 'none'; });
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
  if (isIOS() && !window.matchMedia('(display-mode: standalone)').matches) setTimeout(showInstallBar, 1500);
}

// ---------- Notificações push (Web Push) ----------
function urlBase64ToUint8Array(s) { const p = '='.repeat((4 - s.length % 4) % 4); const b = (s + p).replace(/-/g, '+').replace(/_/g, '/'); return Uint8Array.from(atob(b), c => c.charCodeAt(0)); }
async function togglePush() {
  const btn = document.getElementById('pushBtn'), st = document.getElementById('pushState');
  try {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) { alert('Este navegador não suporta notificações push. Tente no Chrome do Android.'); return; }
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') { alert('Você precisa permitir as notificações para receber avisos.'); return; }
    const k = await api('/api/push/public-key');
    if (!k.publicKey) { alert('As notificações ainda não foram configuradas no servidor (faltam as chaves VAPID — ver README).'); return; }
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(k.publicKey) });
    await api('/api/push/subscribe', { method: 'POST', body: sub.toJSON() });
    pushOn = true; if (btn) btn.textContent = 'Notificações ativadas ✓'; if (st) st.textContent = 'Você vai receber avisos de orçamentos, avaliações e respostas.';
  } catch (e) { alert('Não foi possível ativar as notificações: ' + e.message); }
}

// ---------- Trocar senha ----------
async function changePassword(e) { e.preventDefault(); try { await api('/api/auth/change-password', { method: 'POST', body: { currentPassword: document.getElementById('curPass').value, password: document.getElementById('newPass').value, passwordConfirm: document.getElementById('newPass2').value } }); document.getElementById('passMsg').innerHTML = '<div class="msg ok">Senha trocada com sucesso! Guarde a nova senha, só você sabe ela.</div>'; e.target.reset(); } catch (err) { document.getElementById('passMsg').innerHTML = `<div class="msg err">${esc(err.message)}</div>`; } }
// ---------- Excluir minha conta ----------
async function deleteAccount() {
  if (!confirm('Tem certeza? Isso apaga sua conta, seu perfil, suas avaliações, favoritos e pedidos. Não dá para desfazer.')) return;
  const password = prompt('Para confirmar, digite a sua senha:');
  if (!password) return;
  try {
    await api('/api/account', { method: 'DELETE', body: { password } });
    ME = null; alert('Sua conta foi excluída. Obrigado por usar o AchaProfissional.');
    location.hash = '#/'; render();
  } catch (e) { alert(e.message); }
}

cityDatalist();
window.addEventListener('hashchange', render);
render();
