'use strict';

const TYPES = ['Simple', 'Double', 'Twin', 'Suite', 'Familiale', 'Prestige'];
const STATUT_LABEL = {
  confirmee: 'Confirmée',
  en_attente: 'En attente',
  terminee: 'Terminée',
  annulee: 'Annulée',
};

const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const state = {
  view: 'dashboard',
  viewMounted: '',
  search: '',
  resStatut: '',
  roomState: '',
  chartMetric: 'bookings',
  dashboard: null,
  clients: [],
  chambres: [],
  reservations: [],
  formRooms: [],
  editingReservation: null,
};

let seq = 0;
const moneyFmt = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[char]));
}

function money(value) {
  return moneyFmt.format(Number(value) || 0);
}

function pct(value) {
  return `${new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value)} %`;
}

function frDate(iso) {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

function longDate(iso) {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS_EN[m - 1]} ${y}`;
}

function templateMoney(value) {
  const rounded = Math.round(Number(value) || 0);
  return `€ ${String(rounded).replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
}

function monthKey(iso) {
  return String(iso || '').slice(0, 7);
}

function shiftMonth(ym, delta) {
  const [y, m] = ym.split('-').map(Number);
  const date = new Date(y, m - 1 + delta, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function addIsoDays(iso, amount) {
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  date.setDate(date.getDate() + amount);
  return isoLocal(date);
}

function pctChange(current, previous) {
  if (!previous) return current ? 100 : 0;
  return Math.round(((current - previous) / previous) * 100);
}

function revenueInMonth(rows, ym) {
  const [y, m] = ym.split('-').map(Number);
  const du = `${ym}-01`;
  const au = `${ym}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`;
  const end = addIsoDays(au, 1);
  return rows.reduce((sum, row) => {
    if (row.statut === 'annulee') return sum;
    const start = row.date_arrivee > du ? row.date_arrivee : du;
    const stop = row.date_depart < end ? row.date_depart : end;
    const nights = nightsBetween(start, stop);
    return sum + (nights > 0 ? nights * Number(row.prix_nuit) : 0);
  }, 0);
}

function statusPill(statut) {
  if (statut === 'annulee') return '<span class="pill canceled">Annulée</span>';
  if (statut === 'en_attente') return '<span class="pill pending">En attente</span>';
  if (statut === 'terminee') return '<span class="pill done">Terminée</span>';
  return '<span class="pill booked">Confirmée</span>';
}

function isoLocal(date) {
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${m}-${day}`;
}

function monthRange() {
  const now = new Date();
  return {
    du: isoLocal(new Date(now.getFullYear(), now.getMonth(), 1)),
    au: isoLocal(new Date(now.getFullYear(), now.getMonth() + 1, 0)),
  };
}

function nightsBetween(a, b) {
  if (!a || !b) return 0;
  const [ay, am, ad] = a.split('-').map(Number);
  const [by, bm, bd] = b.split('-').map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86400000);
}

function norm(value) {
  return String(value || '').toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '');
}

function badge(statut) {
  return `<span class="badge ${esc(statut)}">${esc(STATUT_LABEL[statut] || statut)}</span>`;
}

function iconEdit(action, id) {
  return `<button type="button" class="icon-btn" data-action="${action}" data-id="${id}" aria-label="Modifier" title="Modifier"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3z"/><path d="M13.5 6.5l3 3"/></svg></button>`;
}

function iconDelete(action, id) {
  return `<button type="button" class="icon-btn danger" data-action="${action}" data-id="${id}" aria-label="Supprimer" title="Supprimer"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14"/><path d="M9 7V5h6v2"/><path d="M8 7l.7 12h6.6L16 7"/><path d="M10 11v5M14 11v5"/></svg></button>`;
}

/** Une fenêtre ouverte passe devant les notifications : l'erreur s'affiche alors dans la fenêtre. */
function showModalError(message) {
  const form = document.querySelector('#modal[open] form');
  if (!form) return false;
  clearModalError();
  const box = document.createElement('p');
  box.className = 'form-error';
  box.setAttribute('role', 'alert');
  box.textContent = message;
  form.querySelector('.modal-foot').before(box);
  box.scrollIntoView({ block: 'nearest' });
  return true;
}

function clearModalError() {
  document.querySelector('#modal .form-error')?.remove();
}

function toast(message, type) {
  if (type === 'err' && showModalError(message)) return;
  const el = document.createElement('div');
  el.className = `toast${type === 'err' ? ' err' : ''}`;
  el.textContent = message;
  document.getElementById('toasts').appendChild(el);
  setTimeout(() => el.remove(), 3400);
}

async function api(path, { method = 'GET', body } = {}) {
  const opts = { method, headers: {} };
  if (body instanceof Blob) {
    opts.headers['Content-Type'] = body.type;
    opts.body = body;
  } else if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(path, opts);
  } catch {
    throw new Error('Serveur injoignable.');
  }
  const text = await res.text();
  let data = {};
  if (text) {
    try { data = JSON.parse(text); } catch { data = {}; }
  }
  if (!res.ok) throw new Error(data.error || 'Erreur serveur.');
  return data;
}

function setChrome() {
  const titles = {
    dashboard: 'Admin Reservation Dashboard',
    reservations: 'Réservations',
    clients: 'Clients',
    chambres: 'Chambres',
    rapport: 'Rapport',
    assistant: 'Assistant IA',
  };
  const actions = {
    dashboard: ['Nouvelle réservation', 'new-res'],
    reservations: ['Nouvelle réservation', 'new-res'],
    clients: ['Nouveau client', 'new-client'],
    chambres: ['Nouvelle chambre', 'new-room'],
    rapport: ['Imprimer', 'print'],
    assistant: ['', ''],
  };
  const title = titles[state.view];
  const [label, action] = actions[state.view];
  document.getElementById('page-title').textContent = title;
  document.title = `${title} — Solenne`;
  const btn = document.getElementById('primary-action');
  btn.textContent = label;
  btn.dataset.action = action;
  btn.hidden = state.view === 'dashboard' || state.view === 'assistant';
  const search = document.getElementById('global-search');
  search?.closest('.search').toggleAttribute('hidden', ['assistant', 'rapport'].includes(state.view));
  if (search && search.value !== state.search) search.value = state.search;
  document.querySelectorAll('.nav-btn').forEach((el) => {
    el.classList.toggle('active', el.dataset.view === state.view);
  });
}

const VIEWS = ['dashboard', 'reservations', 'clients', 'chambres', 'rapport', 'assistant'];

/** La page courante est dans l'adresse (#reservations) : elle survit au rafraîchissement et au bouton Retour. */
function viewFromUrl() {
  const view = window.location.hash.slice(1);
  return VIEWS.includes(view) ? view : 'dashboard';
}

function goTo(view) {
  if (viewFromUrl() === view) navigate(view);
  else window.location.hash = view; // déclenche hashchange, qui affiche la page
}

/** Les derniers ajouts d'abord. */
function newestFirst(rows) {
  return rows.sort((a, b) => b.id - a.id);
}

async function navigate(view) {
  const ticket = ++seq;
  if (view !== state.view) state.search = ''; // une recherche ne concerne que sa page
  state.view = view;
  setChrome();
  const root = document.getElementById('view');
  if (view === 'rapport') {
    await showReport(ticket);
    return;
  }
  state.viewMounted = view;
  if (view === 'assistant') {
    await showAssistant(ticket);
    return;
  }
  root.innerHTML = '<p class="muted">Chargement…</p>';
  try {
    if (view === 'dashboard') {
      const [data, reservations] = await Promise.all([
        api('/api/dashboard'),
        api('/api/reservations'),
      ]);
      if (ticket !== seq) return;
      state.dashboard = data;
      state.reservations = newestFirst(reservations);
      renderDashboard();
    } else if (view === 'reservations') {
      state.reservations = newestFirst(await api('/api/reservations'));
      if (ticket !== seq) return;
      renderReservations();
    } else if (view === 'clients') {
      state.clients = newestFirst(await api('/api/clients'));
      if (ticket !== seq) return;
      renderClients();
    } else if (view === 'chambres') {
      state.chambres = newestFirst(await api('/api/chambres'));
      if (ticket !== seq) return;
      renderRooms();
    }
  } catch (err) {
    if (ticket !== seq) return;
    root.innerHTML = `<p class="error">${esc(err.message)}</p>`;
  }
}

function renderDashboard() {
  const data = state.dashboard;
  const current = monthKey(data.date);
  const previous = shiftMonth(current, -1);
  const rows = state.reservations.filter((row) => row.statut !== 'annulee');
  const bookingsNow = rows.filter((row) => monthKey(row.date_arrivee) === current).length;
  const bookingsPrev = rows.filter((row) => monthKey(row.date_arrivee) === previous).length;
  const revenuePrev = revenueInMonth(state.reservations, previous);
  const ago = addIsoDays(data.date, -30);
  const occupiedAgo = state.reservations.filter((row) => row.statut === 'confirmee' && row.date_arrivee <= ago && row.date_depart > ago).length;
  document.getElementById('view').innerHTML = `
    <div class="dash">
      <div class="kpi-row">
        ${kpiCard('purple', 'New Booking', bookingsNow, pctChange(bookingsNow, bookingsPrev), 'reservations')}
        ${kpiCard('orange', 'Total Revenue', templateMoney(data.caMois), pctChange(data.caMois, revenuePrev), 'rapport')}
        ${kpiCard('blue', 'Total Reserved', `${data.occupees} <em>/ ${data.chambres}</em>`, pctChange(data.occupees, occupiedAgo), 'chambres', true)}
      </div>
      <section class="card chart-card">
        <div class="chart-head">
          <h2>Visitor Statistics</h2>
          <select id="chart-metric" aria-label="Monthly">
            <option value="bookings" ${state.chartMetric === 'bookings' ? 'selected' : ''}>Monthly</option>
            <option value="revenue" ${state.chartMetric === 'revenue' ? 'selected' : ''}>Revenue</option>
          </select>
        </div>
        <div class="chart-wrap">${visitorChart(state.reservations, Number(data.date.slice(0, 4)), state.chartMetric)}</div>
      </section>
      <section class="card table-card" id="dash-table"></section>
    </div>`;
  paintDashTable();
}

function kpiCard(tone, label, value, change, view, htmlValue) {
  const up = change >= 0;
  const arrow = up
    ? '<svg viewBox="0 0 16 16"><path d="M8 12V4M5 6.5 8 3.5 11 6.5"/></svg>'
    : '<svg viewBox="0 0 16 16"><path d="M8 4v8M5 9.5 8 12.5 11 9.5"/></svg>';
  const chartIcon = '<svg viewBox="0 0 16 16"><path d="M2 11c2.2-3.5 3-1.2 4.6-4.2C8 4.2 8.6 5 10 7.2 11.2 9 12 8.2 14 4"/></svg>';
  return `<article class="card kpi">
    <div class="kpi-top">
      <span class="kpi-label"><span class="bubble ${tone}">${chartIcon}</span>${label}</span>
      <span class="trend ${up ? 'up' : 'down'} ${tone}">${arrow}${up ? '+' : ''}${change}%</span>
    </div>
    <b>${htmlValue ? value : esc(value)}</b>
    <button type="button" class="details" data-view="${view}">Details &gt;</button>
  </article>`;
}

function visitorChart(rows, year, metric) {
  const values = Array.from({ length: 12 }, (_, index) => {
    const ym = `${year}-${String(index + 1).padStart(2, '0')}`;
    if (metric === 'revenue') return Math.round(revenueInMonth(rows, ym));
    return rows.filter((row) => row.statut !== 'annulee' && monthKey(row.date_arrivee) === ym).length;
  });
  const width = 980;
  const height = 300;
  const left = 24;
  const right = 24;
  const top = 48;
  const bottom = 42;
  const max = Math.max(...values, 1);
  const step = (width - left - right) / 11;
  const points = values.map((value, index) => ({
    x: left + step * index,
    y: top + (1 - value / max) * (height - top - bottom),
    value,
  }));
  const line = smoothPath(points);
  const area = `${line} L ${points[11].x} ${height - bottom} L ${points[0].x} ${height - bottom} Z`;
  let peak = 0;
  values.forEach((value, index) => { if (value >= values[peak]) peak = index; });
  const spot = points[peak];
  const tip = Math.max(46, Math.min(spot.x, width - 46));
  return `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Visitor statistics">
    <defs>
      <linearGradient id="lineGrad" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stop-color="#ff6a6a"/>
        <stop offset="0.45" stop-color="#ff4ea2"/>
        <stop offset="0.75" stop-color="#7a5cff"/>
        <stop offset="1" stop-color="#4c94f6"/>
      </linearGradient>
      <linearGradient id="areaGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#ff7aa2" stop-opacity="0.28"/>
        <stop offset="1" stop-color="#7a5cff" stop-opacity="0"/>
      </linearGradient>
    </defs>
    <path d="${area}" fill="url(#areaGrad)"/>
    <path d="${line}" fill="none" stroke="url(#lineGrad)" stroke-width="4" stroke-linecap="round"/>
    <line x1="${spot.x}" y1="${spot.y}" x2="${spot.x}" y2="${height - bottom}" stroke="#d9d4f5" stroke-dasharray="4 4"/>
    <circle cx="${spot.x}" cy="${spot.y}" r="6" fill="#fff" stroke="#7a5cff" stroke-width="3"/>
    <g transform="translate(${tip - 28} ${Math.max(spot.y - 46, 8)})">
      <rect width="56" height="30" rx="10" fill="#fff" stroke="#efeafd"/>
      <text x="28" y="20" text-anchor="middle" font-size="14" font-weight="800" fill="#1d2433">${spot.value}</text>
    </g>
    ${MONTHS_SHORT.map((label, index) => {
      const x = points[index].x;
      if (index === peak) {
        return `<g transform="translate(${x} ${height - 16})"><rect x="-18" y="-16" width="36" height="22" rx="11" fill="#6d5df6"/><text class="month-label on" x="0" y="0" text-anchor="middle">${label}</text></g>`;
      }
      return `<text class="month-label" x="${x}" y="${height - 12}" text-anchor="middle">${label}</text>`;
    }).join('')}
  </svg>`;
}

function smoothPath(points) {
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i - 1] || points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] || p2;
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${c1x} ${c1y}, ${c2x} ${c2y}, ${p2.x} ${p2.y}`;
  }
  return d;
}

function paintDashTable() {
  const host = document.getElementById('dash-table');
  if (!host || state.view !== 'dashboard') return;
  const q = norm(state.search);
  const rows = state.reservations.filter((row) => {
    if (!q) return true;
    return norm(`${row.client_nom} ${row.chambre_numero} ${row.chambre_type} ${row.reference}`).includes(q);
  }).slice(0, 8);
  host.innerHTML = `<div class="table-wrap"><table>
    <thead>
      <tr>
        <th class="caret">Booking Name</th>
        <th class="caret">Status</th>
        <th class="caret">Venue</th>
        <th class="caret">Date</th>
        <th class="caret">Time</th>
      </tr>
    </thead>
    <tbody>
      ${rows.length ? rows.map((row) => `<tr>
        <td><button type="button" class="name-btn" data-action="edit-res" data-id="${row.id}">${esc(row.client_nom)}</button></td>
        <td>${statusPill(row.statut)}</td>
        <td>${esc(row.chambre_type)} ${esc(row.chambre_numero)}</td>
        <td>${esc(longDate(row.date_arrivee))}</td>
        <td>14.00-11.00</td>
      </tr>`).join('') : '<tr><td colspan="5"><p class="empty">Aucune réservation ne correspond.</p></td></tr>'}
    </tbody>
  </table></div>`;
}

function renderReservations() {
  const root = document.getElementById('view');
  root.innerHTML = `
    <div class="toolbar">
      <select id="f-statut">
        <option value="">Tous les statuts</option>
        ${Object.entries(STATUT_LABEL).map(([key, label]) => `<option value="${key}" ${state.resStatut === key ? 'selected' : ''}>${label}</option>`).join('')}
      </select>
      <span class="count" id="res-count"></span>
    </div>
    <div class="panel" id="list"></div>`;
  paintReservations();
}

function filteredReservations() {
  const q = norm(state.search);
  return state.reservations.filter((row) => {
    if (state.resStatut && row.statut !== state.resStatut) return false;
    if (!q) return true;
    return norm(`${row.reference} ${row.client_nom} ${row.chambre_numero} ${row.chambre_type}`).includes(q);
  });
}

function paintReservations() {
  const list = document.getElementById('list');
  if (!list || state.view !== 'reservations') return;
  const rows = filteredReservations();
  const count = document.getElementById('res-count');
  if (count) count.textContent = `${rows.length} réservation${rows.length > 1 ? 's' : ''}`;
  list.innerHTML = rows.length
    ? reservationTable(rows, true)
    : '<p class="empty">Aucune réservation ne correspond.</p>';
}

function reservationTable(rows, withActions) {
  return `<div class="table-wrap"><table>
    <thead>
      <tr>
        <th>Référence</th><th>Client</th><th>Chambre</th><th>Arrivée</th><th>Départ</th>
        <th class="num">Nuits</th><th class="num">Montant</th><th>Statut</th>${withActions ? '<th></th>' : ''}
      </tr>
    </thead>
    <tbody>
      ${rows.map((row) => `<tr>
        <td>${esc(row.reference)}</td>
        <td>${esc(row.client_nom)}</td>
        <td>${esc(row.chambre_numero)} · ${esc(row.chambre_type)}</td>
        <td class="num">${frDate(row.date_arrivee)}</td>
        <td class="num">${frDate(row.date_depart)}</td>
        <td class="num">${nightsBetween(row.date_arrivee, row.date_depart)}</td>
        <td class="num">${money(row.montant_total)}</td>
        <td>${badge(row.statut)}</td>
        ${withActions ? `<td class="row-actions">
          ${iconEdit('edit-res', row.id)}
          ${['confirmee', 'en_attente'].includes(row.statut) ? `<button type="button" class="btn small ghost" data-action="cancel-res" data-id="${row.id}">Annuler</button>` : ''}
          ${iconDelete('delete-res', row.id)}
        </td>` : ''}
      </tr>`).join('')}
    </tbody>
  </table></div>`;
}

function renderClients() {
  document.getElementById('view').innerHTML = `
    <div class="toolbar">
      <span class="count" id="client-count"></span>
    </div>
    <div class="panel" id="list"></div>`;
  paintClients();
}

function paintClients() {
  const list = document.getElementById('list');
  if (!list || state.view !== 'clients') return;
  const q = norm(state.search);
  const rows = state.clients.filter((row) => !q || norm(`${row.prenom} ${row.nom} ${row.email} ${row.ville} ${row.telephone}`).includes(q));
  const count = document.getElementById('client-count');
  if (count) count.textContent = `${rows.length} client${rows.length > 1 ? 's' : ''}`;
  list.innerHTML = rows.length ? `<div class="table-wrap"><table>
    <thead><tr><th>Client</th><th>E-mail</th><th>Téléphone</th><th>Ville</th><th class="num">Séjours</th><th class="num">Dépensé</th><th></th></tr></thead>
    <tbody>
      ${rows.map((row) => `<tr>
        <td>${esc(row.prenom)} ${esc(row.nom)}</td>
        <td>${esc(row.email)}</td>
        <td>${esc(row.telephone || '—')}</td>
        <td>${esc(row.ville || '—')}</td>
        <td class="num">${row.nb_reservations}</td>
        <td class="num">${money(row.total_depense)}</td>
        <td class="row-actions">
          ${iconEdit('edit-client', row.id)}
          ${iconDelete('delete-client', row.id)}
        </td>
      </tr>`).join('')}
    </tbody>
  </table></div>` : '<p class="empty">Aucun client ne correspond.</p>';
}

function renderRooms() {
  document.getElementById('view').innerHTML = `
    <div class="toolbar">
      <select id="f-room">
        <option value="">Toutes</option>
        <option value="libre" ${state.roomState === 'libre' ? 'selected' : ''}>Libres aujourd'hui</option>
        <option value="occupee" ${state.roomState === 'occupee' ? 'selected' : ''}>Occupées</option>
        <option value="maintenance" ${state.roomState === 'maintenance' ? 'selected' : ''}>Maintenance</option>
      </select>
      <span class="count" id="room-count"></span>
    </div>
    <div id="list"></div>`;
  paintRooms();
}

function paintRooms() {
  const list = document.getElementById('list');
  if (!list || state.view !== 'chambres') return;
  const q = norm(state.search);
  const rows = state.chambres.filter((room) => {
    if (q && !norm(`${room.numero} ${room.type} ${room.description}`).includes(q)) return false;
    if (state.roomState === 'maintenance') return room.statut === 'maintenance';
    if (state.roomState === 'occupee') return Boolean(room.occupant);
    if (state.roomState === 'libre') return room.statut !== 'maintenance' && !room.occupant;
    return true;
  });
  const count = document.getElementById('room-count');
  if (count) count.textContent = `${rows.length} chambre${rows.length > 1 ? 's' : ''}`;
  list.innerHTML = rows.length ? `<div class="cards">${rows.map(roomCard).join('')}</div>` : '<p class="empty">Aucune chambre ne correspond.</p>';
}

function roomCard(room) {
  let cls = 'libre';
  if (room.statut === 'maintenance') cls = 'maintenance';
  else if (room.occupant) cls = 'occupee';
  const tags = String(room.equipements || '').split(',').map((tag) => tag.trim()).filter(Boolean);
  return `<article class="room-card ${cls}">
    <div class="photo-cadre"><img class="room-photo" src="${esc(room.photo)}" alt="${room.photo_ajoutee ? `Photo de la chambre ${esc(room.numero)}` : `Exemple de chambre ${esc(room.type)}`}" loading="lazy" />
        ${room.photo_ajoutee ? '' : '<span class="photo-note">Photo d\'illustration</span>'}</div>
    <div class="room-top">
      <div>
        <p class="room-no">${esc(room.numero)}</p>
      </div>
      <div class="room-side">
        <span class="badge ${cls}">${room.statut === 'maintenance' ? 'Maintenance' : room.occupant ? 'Occupée' : 'Libre'}</span>
      </div>
    </div>
    <dl class="room-details">
          <div><dt>Type</dt><dd>${esc(room.type)}</dd></div>
          <div><dt>Prix par nuit</dt><dd>${money(room.prix_nuit)}</dd></div>
          <div><dt>Capacité</dt><dd>${room.capacite} ${room.capacite > 1 ? 'personnes' : 'personne'}</dd></div>
          <div><dt>Étage</dt><dd>${room.etage}</dd></div>
        </dl>
    ${room.description ? `<p>${esc(room.description)}</p>` : ''}
    ${room.occupant ? `<p class="muted">En ce moment : ${esc(room.occupant)}</p>` : ''}
    <p class="muted">${room.nb_reservations > 1 ? `${room.nb_reservations} séjours` : room.nb_reservations === 1 ? '1 séjour' : 'Aucun séjour'}</p>
    ${tags.length ? `<div class="tags">${tags.map((tag) => `<span>${esc(tag)}</span>`).join('')}</div>` : ''}
    <div class="card-actions">
      ${iconEdit('edit-room', room.id)}
      ${iconDelete('delete-room', room.id)}
    </div>
  </article>`;
}

function reportShell(range) {
  return `
    <form id="report-filters" class="filters no-print">
      <label class="field"><span>Du</span><input type="date" name="du" value="${range.du}" required /></label>
      <label class="field"><span>Au</span><input type="date" name="au" value="${range.au}" required /></label>
      <label class="field"><span>Chambre</span><select name="chambre_id"><option value="">Toutes les chambres</option></select></label>
      <button type="submit" class="btn primary">Générer le rapport</button>
      <button type="button" class="btn ghost" data-action="range" data-range="month">Mois en cours</button>
      <button type="button" class="btn ghost" data-action="range" data-range="30">30 derniers jours</button>
      <button type="button" class="btn ghost" data-action="range" data-range="next">30 prochains jours</button>
    </form>
    <div id="report-output"><p class="muted">Génération du rapport…</p></div>`;
}

async function showReport(ticket) {
  const root = document.getElementById('view');
  if (state.viewMounted !== 'rapport') {
    state.viewMounted = 'rapport';
    root.innerHTML = reportShell(monthRange());
    try {
      const rooms = await api('/api/chambres');
      if (ticket !== seq || state.view !== 'rapport') return;
      const select = document.querySelector('#report-filters select[name="chambre_id"]');
      if (select) {
        select.insertAdjacentHTML('beforeend', rooms.map((room) => `<option value="${room.id}">${esc(room.numero)} · ${esc(room.type)}</option>`).join(''));
      }
    } catch (err) {
      if (ticket !== seq) return;
      state.viewMounted = '';
      root.innerHTML = `<p class="error">${esc(err.message)}</p>`;
      return;
    }
  }
  if (ticket !== seq || state.view !== 'rapport') return;
  await loadReport();
}

async function loadReport() {
  if (state.view !== 'rapport') return;
  const form = document.getElementById('report-filters');
  const out = document.getElementById('report-output');
  if (!form || !out) return;
  const params = new URLSearchParams(new FormData(form));
  if (!params.get('chambre_id')) params.delete('chambre_id');
  out.innerHTML = '<p class="muted">Génération du rapport…</p>';
  try {
    const data = await api(`/api/rapport?${params.toString()}`);
    if (state.view !== 'rapport') return;
    out.innerHTML = reportHtml(data);
  } catch (err) {
    if (state.view !== 'rapport') return;
    out.innerHTML = `<p class="error">${esc(err.message)}</p>`;
  }
}

function applyRange(kind) {
  const form = document.getElementById('report-filters');
  if (!form) return;
  const end = new Date();
  if (kind === '30') {
    const start = new Date();
    start.setDate(end.getDate() - 29);
    form.du.value = isoLocal(start);
    form.au.value = isoLocal(end);
  } else if (kind === 'next') {
    const to = new Date();
    to.setDate(end.getDate() + 30);
    form.du.value = isoLocal(end);
    form.au.value = isoLocal(to);
  } else {
    const range = monthRange();
    form.du.value = range.du;
    form.au.value = range.au;
  }
  loadReport();
}

function reportHtml(data) {
  const k = data.indicateurs;
  return `<article class="report-sheet">
    <p class="kicker">Hôtel Solenne · 12 quai Saint-Antoine, 69002 Lyon</p>
    <h2>Rapport d'occupation des chambres</h2>
    <p class="muted">Du ${esc(frDate(data.periode.du))} au ${esc(frDate(data.periode.au))} · ${data.periode.jours} nuit${data.periode.jours > 1 ? 's' : ''} · généré le ${esc(data.generatedAt)}</p>
    ${data.paragraphes.map((p) => `<p>${esc(p)}</p>`).join('')}
    <div class="kpis">
      <div class="kpi"><span>Séjours fermes</span><strong>${k.reservations}</strong></div>
      <div class="kpi"><span>Nuitées</span><strong>${k.nuitees}</strong></div>
      <div class="kpi"><span>Chiffre d'affaires</span><strong>${money(k.ca)}</strong></div>
      <div class="kpi"><span>Taux d'occupation</span><strong>${k.tauxOccupation == null ? '—' : pct(k.tauxOccupation)}</strong></div>
    </div>
    <h3>Ce qu'il faut retenir</h3>
    <ul class="obs">${data.observations.map((item) => `<li>${esc(item)}</li>`).join('')}</ul>
    <h3>Chambre par chambre</h3>
    ${data.chambres.map((room) => `<section class="room-block">
      <h3>Chambre ${esc(room.numero)} · ${esc(room.type)}</h3>
      <p>${esc(room.intro)}</p>
      <ul>${room.details.map((line) => `<li>${esc(line)}</li>`).join('')}</ul>
    </section>`).join('') || '<p>Aucune réservation sur cette période.</p>'}
    ${data.chambresCalmes.length ? `<p>Chambres sans réservation sur la période : ${esc(data.chambresCalmes.map((room) => `${room.numero} (${room.type}${room.statut === 'maintenance' ? ', maintenance' : ''})`).join(', '))}.</p>` : ''}
    <h3>Séjours confirmés ou terminés</h3>
    ${stayReportTable(data.sejoursFermes)}
    ${data.sejoursEnAttente.length ? `<h3>Demandes en attente</h3>${stayReportTable(data.sejoursEnAttente)}` : ''}
    ${data.sejoursAnnules.length ? `<h3>Annulations</h3>${stayReportTable(data.sejoursAnnules)}` : ''}
  </article>`;
}

function stayReportTable(rows) {
  if (!rows.length) return '<p class="muted">Aucun séjour dans cette catégorie.</p>';
  return `<div class="table-wrap"><table>
    <thead>
      <tr>
        <th>Réf.</th><th>Client</th><th>Chambre</th><th>Arrivée</th><th>Départ</th>
        <th class="num">Nuits période</th><th class="num">Nuits séjour</th><th class="num">CA période</th><th>Statut</th>
      </tr>
    </thead>
    <tbody>
      ${rows.map((row) => `<tr>
        <td>${esc(row.reference)}</td>
        <td>${esc(row.client)}</td>
        <td>${esc(row.chambre)} · ${esc(row.type)}</td>
        <td class="num">${frDate(row.date_arrivee)}</td>
        <td class="num">${frDate(row.date_depart)}</td>
        <td class="num">${row.nuits_periode}</td>
        <td class="num">${row.nuits_total}</td>
        <td class="num">${money(row.ca_periode)}</td>
        <td>${badge(row.statut)}</td>
      </tr>`).join('')}
    </tbody>
  </table></div>`;
}

const QUESTIONS_EXEMPLES = [
  "Quel est le chiffre d'affaires de ce mois-ci ?",
  'Quelles sont les cinq chambres les plus réservées cette année ?',
  "Quels clients sont présents à l'hôtel aujourd'hui ?",
  'Combien de nuits ont été vendues le mois dernier ?',
];
const ISSUE_LABEL = { ok: 'Répondu', refusee: 'Hors sujet', bloquee: 'Bloquée', erreur: 'Échec' };
const ISSUE_BADGE = { ok: 'confirmee', refusee: 'terminee', bloquee: 'annulee', erreur: 'en_attente' };

async function showAssistant(ticket) {
  document.getElementById('view').innerHTML = `
    <div class="dash">
      <section class="card ask-card">
        <p class="error ask-alert" id="ask-alert" role="alert" hidden></p>
        <form id="ask-form" class="ask-form">
          <label class="field"><span>Votre question</span>
            <input name="question" required minlength="3" maxlength="300" autocomplete="off" placeholder="Ex. : Quels clients partent demain ?" />
          </label>
          <button type="submit" class="btn primary">Demander</button>
        </form>
        <div class="ask-examples">
          ${QUESTIONS_EXEMPLES.map((q) => `<button type="button" class="btn ghost small" data-action="ask" data-question="${esc(q)}">${esc(q)}</button>`).join('')}
        </div>
        <p class="hint">Un modèle local (Ollama) traduit la question en requête de lecture. Il n'a pas accès aux e-mails, téléphones ni adresses, et ne peut rien modifier. Il peut se tromper : la requête exécutée est affichée avec le résultat.</p>
      </section>
      <section class="card ask-card" id="ask-result" aria-live="polite" hidden></section>
      <section class="card ask-card" id="ask-history" hidden></section>
    </div>`;
  loadAskHistory(ticket);
  try {
    const etat = await api('/api/assistant/statut');
    if (ticket !== seq || etat.pret) return;
    const alerte = document.getElementById('ask-alert');
    alerte.textContent = etat.message;
    alerte.hidden = false;
  } catch { /* la question affichera l'erreur */ }
}

async function loadAskHistory(ticket) {
  try {
    const rows = await api('/api/assistant/historique');
    const box = document.getElementById('ask-history');
    if (ticket !== seq || !box || !rows.length) return;
    box.hidden = false;
    box.innerHTML = `<h2>Vos dernières questions</h2><ul class="linked">${rows.map((row) => `<li>
      <button type="button" class="name-btn" data-action="ask" data-question="${esc(row.question)}">${esc(row.question)}</button>
      <span class="badge ${ISSUE_BADGE[row.statut]}">${ISSUE_LABEL[row.statut]}</span></li>`).join('')}</ul>`;
  } catch { /* historique facultatif */ }
}

async function askAssistant(question) {
  const form = document.getElementById('ask-form');
  const out = document.getElementById('ask-result');
  if (!form || !out || form.dataset.busy) return;
  const ticket = seq;
  const boutons = document.querySelectorAll('#ask-form button, [data-action="ask"]');
  form.question.value = question;
  form.dataset.busy = '1';
  boutons.forEach((b) => { b.disabled = true; });
  out.hidden = false;
  out.innerHTML = '<p class="muted">Recherche en cours… La première question peut prendre une quinzaine de secondes, le temps de charger le modèle.</p>';
  try {
    const data = await api('/api/assistant/question', { method: 'POST', body: { question } });
    if (ticket !== seq) return;
    out.innerHTML = askHtml(data);
  } catch (err) {
    if (ticket !== seq) return;
    out.innerHTML = `<p class="error">${esc(err.message)}</p>`;
  } finally {
    delete form.dataset.busy;
    boutons.forEach((b) => { b.disabled = false; });
  }
  loadAskHistory(ticket);
}

function askCell(value, colonne) {
  if (value == null) return '—';
  if (typeof value === 'number') {
    if (/chiffre|montant|prix|revenu|tarif|(^|_)ca(_|$)/i.test(colonne)) return money(value);
    return new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(value);
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return frDate(value);
  return esc(STATUT_LABEL[value] || value);
}

function askHtml(data) {
  const sql = data.sql ? `<details class="ask-sql"><summary>Requête SQL ${data.statut === 'ok' ? 'exécutée' : 'refusée'}</summary><pre>${esc(data.sql)}</pre></details>` : '';
  if (data.statut !== 'ok') return `<h2>${esc(data.question)}</h2><p>${esc(data.message)}</p>${sql}`;
  const noms = data.colonnes.map((c) => { const t = c.replace(/_/g, ' '); return t.charAt(0).toUpperCase() + t.slice(1); });
  let corps;
  if (!data.lignes.length) {
    corps = '<p>Aucun résultat pour cette question.</p>';
  } else if (data.lignes.length === 1 && data.colonnes.length === 1) {
    corps = `<p class="ask-value">${askCell(data.lignes[0][0], data.colonnes[0])}</p><p class="muted">${esc(noms[0])}</p>`;
  } else {
    const num = data.colonnes.map((_, i) => data.lignes.some((l) => typeof l[i] === 'number'));
    corps = `<div class="table-wrap"><table><thead><tr>${noms.map((n, i) => `<th class="${num[i] ? 'num' : ''}">${esc(n)}</th>`).join('')}</tr></thead>
      <tbody>${data.lignes.map((l) => `<tr>${l.map((v, i) => `<td class="${num[i] ? 'num' : ''}">${askCell(v, data.colonnes[i])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      ${data.tronque ? `<p class="muted">Seules les ${data.lignes.length} premières lignes sont affichées.</p>` : ''}`;
  }
  return `<h2>${esc(data.question)}</h2>${corps}${sql}`;
}

function field(name, label, input, wide) {
  return `<label class="field ${wide ? 'full' : ''}"><span>${label}</span>${input}</label>`;
}

function openModal(html) {
  const modal = document.getElementById('modal');
  modal.innerHTML = html;
  modal.showModal();
  return modal;
}

function modalFrame(title, formHtml) {
  return `
    <div class="modal-head">
      <h2>${title}</h2>
      <button type="button" class="icon-x" data-action="close-modal" aria-label="Fermer">×</button>
    </div>
    ${formHtml}`;
}

/** Réduit l'image dans le navigateur ; la conversion retire aussi les données GPS d'une photo de téléphone. */
async function photoReduite(fichier) {
  let image;
  try {
    image = await createImageBitmap(fichier);
  } catch {
    throw new Error("Cette image n'est pas lisible. Choisissez un fichier JPEG, PNG ou WebP.");
  }
  const echelle = Math.min(1, 1200 / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * echelle));
  canvas.height = Math.max(1, Math.round(image.height * echelle));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return new Promise((ok, ko) => {
    canvas.toBlob((blob) => (blob ? ok(blob) : ko(new Error('Conversion de la photo impossible.'))), 'image/jpeg', 0.82);
  });
}

function linkedStays(rows, mode) {
  if (!rows) return '';
  const items = rows.length
    ? `<ul class="linked">${rows.map((row) => `<li><strong>${esc(row.reference)}</strong> · ${mode === 'client' ? `ch. ${esc(row.chambre_numero)}` : esc(row.client_nom)} · ${frDate(row.date_arrivee)} → ${frDate(row.date_depart)} · ${badge(row.statut)} · ${money(row.montant_total)}</li>`).join('')}</ul>`
    : '<p class="muted">Aucun séjour.</p>';
  return `<div class="full"><p class="block-title">Séjours liés</p>${items}</div>`;
}

async function openClient(id) {
  try {
    const row = id ? await api(`/api/clients/${id}`) : null;
    const value = (key) => esc(row?.[key] || '');
    openModal(modalFrame(row ? 'Modifier le client' : 'Nouveau client', `
      <form data-form="client">
        <input type="hidden" name="row_id" value="${row ? row.id : ''}" />
        <div class="modal-body form-grid">
          ${field('prenom', 'Prénom', `<input name="prenom" required value="${value('prenom')}" />`)}
          ${field('nom', 'Nom', `<input name="nom" required value="${value('nom')}" />`)}
          ${field('email', 'E-mail', `<input name="email" type="email" required value="${value('email')}" />`)}
          ${field('telephone', 'Téléphone', `<input name="telephone" value="${value('telephone')}" />`)}
          ${field('adresse', 'Adresse', `<input name="adresse" value="${value('adresse')}" />`, true)}
          ${field('ville', 'Ville', `<input name="ville" value="${value('ville')}" />`)}
          ${row ? linkedStays(row.sejours, 'client') : ''}
        </div>
        <div class="modal-foot">
          <button type="button" class="btn ghost" data-action="close-modal">Fermer</button>
          <button type="submit" class="btn primary">Enregistrer</button>
        </div>
      </form>`));
  } catch (err) {
    toast(err.message, 'err');
  }
}

async function openRoom(id) {
  try {
    const row = id ? await api(`/api/chambres/${id}`) : null;
    const types = row && !TYPES.includes(row.type) ? [...TYPES, row.type] : TYPES;
    openModal(modalFrame(row ? 'Modifier la chambre' : 'Nouvelle chambre', `
      <form data-form="chambre">
        <input type="hidden" name="row_id" value="${row ? row.id : ''}" />
        <div class="modal-body form-grid">
          ${field('numero', 'Numéro', `<input name="numero" required value="${esc(row?.numero || '')}" />`)}
          ${field('type', 'Type', `<select name="type">${types.map((type) => `<option ${row?.type === type ? 'selected' : ''}>${esc(type)}</option>`).join('')}</select>`)}
          ${field('etage', 'Étage', `<input name="etage" type="number" min="0" max="40" required value="${row?.etage ?? 1}" />`)}
          ${field('capacite', 'Capacité', `<input name="capacite" type="number" min="1" max="12" required value="${row?.capacite ?? 2}" />`)}
          ${field('prix_nuit', 'Prix / nuit (€)', `<input name="prix_nuit" type="number" min="1" step="0.01" required value="${row?.prix_nuit ?? 120}" />`)}
          ${field('statut', 'Statut', `<select name="statut">
            <option value="disponible" ${row?.statut !== 'maintenance' ? 'selected' : ''}>Disponible</option>
            <option value="maintenance" ${row?.statut === 'maintenance' ? 'selected' : ''}>Maintenance</option>
          </select>`)}
          ${field('description', 'Description', `<textarea name="description">${esc(row?.description || '')}</textarea>`, true)}
          ${field('equipements', 'Équipements', `<input name="equipements" value="${esc(row?.equipements || '')}" placeholder="Wi-Fi, climatisation, coffre" />`, true)}
          <div class="field full photo-field">
            <img class="room-photo" id="photo-apercu" src="${esc(row?.photo || '/img/chambres/simple.jpg')}" alt="Aperçu de la photo" />
            <label class="field"><span>Photo (JPEG, PNG ou WebP)</span><input name="photo" type="file" accept="image/jpeg,image/png,image/webp" /></label>
            ${row?.photo_ajoutee ? '<label class="photo-retirer"><input name="photo_retirer" type="checkbox" value="1" /> Retirer la photo actuelle</label>' : ''}
          </div>
          ${row ? linkedStays(row.sejours, 'room') : ''}
        </div>
        <div class="modal-foot">
          <button type="button" class="btn ghost" data-action="close-modal">Fermer</button>
          <button type="submit" class="btn primary">Enregistrer</button>
        </div>
      </form>`));
  } catch (err) {
    toast(err.message, 'err');
  }
}

async function openReservation(id) {
  try {
    const [row, clients] = await Promise.all([
      id ? api(`/api/reservations/${id}`) : Promise.resolve(null),
      api('/api/clients'),
    ]);
    if (!clients.length) {
      toast('Ajoutez un client avant de créer une réservation.', 'err');
      return;
    }
    state.editingReservation = row;
    const today = isoLocal(new Date());
    const tomorrowDate = new Date();
    tomorrowDate.setDate(tomorrowDate.getDate() + 1);
    const tomorrow = isoLocal(tomorrowDate);
    openModal(modalFrame(row ? `Réservation ${esc(row.reference)}` : 'Nouvelle réservation', `
      <form data-form="reservation">
        <input type="hidden" name="row_id" value="${row ? row.id : ''}" />
        <div class="modal-body form-grid">
          ${field('client_id', 'Client', `<select name="client_id" required>
            ${clients.map((client) => `<option value="${client.id}" ${row?.client_id === client.id ? 'selected' : ''}>${esc(client.prenom)} ${esc(client.nom)}</option>`).join('')}
          </select>`, true)}
          ${field('date_arrivee', 'Arrivée', `<input type="date" name="date_arrivee" required value="${row?.date_arrivee || today}" />`)}
          ${field('date_depart', 'Départ', `<input type="date" name="date_depart" required value="${row?.date_depart || tomorrow}" />`)}
          ${field('chambre_id', 'Chambre', `<select name="chambre_id" required><option value="">Chargement…</option></select>`, true)}
          ${field('nb_personnes', 'Personnes', `<input name="nb_personnes" type="number" min="1" max="12" required value="${row?.nb_personnes || 1}" />`)}
          ${field('statut', 'Statut', `<select name="statut">
            ${Object.entries(STATUT_LABEL).map(([key, label]) => `<option value="${key}" ${(row?.statut || 'confirmee') === key ? 'selected' : ''}>${label}</option>`).join('')}
          </select>`)}
          ${field('notes', 'Notes', `<textarea name="notes">${esc(row?.notes || '')}</textarea>`, true)}
          <div class="estimate full" id="estimate">Calcul…</div>
          <p class="hint full">Le montant suit le nombre de nuits et le prix enregistré. Une demande en attente bloque déjà la chambre. La nuit du départ n'est pas facturée.</p>
        </div>
        <div class="modal-foot">
          <button type="button" class="btn ghost" data-action="close-modal">Fermer</button>
          <button type="submit" class="btn primary">Enregistrer</button>
        </div>
      </form>`));
    await fillRoomOptions(document.querySelector('#modal form'));
  } catch (err) {
    toast(err.message, 'err');
  }
}

async function fillRoomOptions(form) {
  if (!form) return;
  const arrivee = form.date_arrivee.value;
  const depart = form.date_depart.value;
  const params = new URLSearchParams();
  if (arrivee && depart && depart > arrivee) {
    params.set('arrivee', arrivee);
    params.set('depart', depart);
  }
  if (form.row_id.value) params.set('exclude', form.row_id.value);
  const rooms = await api(`/api/chambres${params.toString() ? `?${params}` : ''}`);
  state.formRooms = rooms;
  const current = form.chambre_id.value || (state.editingReservation ? String(state.editingReservation.chambre_id) : '');
  const free = rooms.filter((room) => room.libre !== false);
  const selected = rooms.find((room) => String(room.id) === current && room.libre !== false) || free[0];
  const options = rooms.map((room) => {
    const label = `${room.numero} · ${room.type} · ${money(room.prix_nuit)} · ${room.capacite} pers.${room.conflit ? ` — ${room.conflit}` : ''}`;
    const picked = selected && selected.id === room.id;
    return `<option value="${room.id}" ${room.libre === false ? 'disabled' : ''} ${picked ? 'selected' : ''}>${esc(label)}</option>`;
  }).join('');
  form.chambre_id.innerHTML = free.length
    ? options
    : `<option value="">Aucune chambre libre sur ces dates</option>${options}`;
  updateEstimate(form);
}

function updateEstimate(form) {
  const box = form.querySelector('#estimate');
  if (!box) return;
  const room = state.formRooms.find((item) => String(item.id) === form.chambre_id.value);
  const nuits = nightsBetween(form.date_arrivee.value, form.date_depart.value);
  if (!room || nuits <= 0) {
    box.innerHTML = '<span>Choisissez des dates et une chambre libre.</span>';
    return;
  }
  const personnes = Number(form.nb_personnes.value);
  if (personnes > room.capacite) {
    box.innerHTML = `<span>Capacité dépassée : ${room.capacite} pers. maximum.</span>`;
    return;
  }
  const edit = state.editingReservation;
  const prix = edit && Number(edit.chambre_id) === Number(room.id) ? edit.prix_nuit : room.prix_nuit;
  box.innerHTML = `<span>${nuits} nuit${nuits > 1 ? 's' : ''} · chambre ${esc(room.numero)}</span><strong>${money(prix * nuits)}</strong>`;
}

function payloadFrom(form) {
  return Object.fromEntries(new FormData(form).entries());
}

async function saveClient(form) {
  const data = payloadFrom(form);
  const body = {
    prenom: data.prenom, nom: data.nom, email: data.email,
    telephone: data.telephone, adresse: data.adresse, ville: data.ville,
  };
  if (data.row_id) await api(`/api/clients/${data.row_id}`, { method: 'PUT', body });
  else await api('/api/clients', { method: 'POST', body });
}

async function saveRoom(form) {
  const data = payloadFrom(form);
  const body = {
    numero: data.numero, type: data.type, etage: data.etage, capacite: data.capacite,
    prix_nuit: data.prix_nuit, statut: data.statut, description: data.description, equipements: data.equipements,
  };
  const photo = data.photo?.size ? await photoReduite(data.photo) : null;
  let id = data.row_id;
  if (id) await api(`/api/chambres/${id}`, { method: 'PUT', body });
  else {
    id = (await api('/api/chambres', { method: 'POST', body })).id;
    form.row_id.value = id; // si la photo échoue, un nouvel envoi ne recrée pas la chambre
  }
  if (photo) await api(`/api/chambres/${id}/photo`, { method: 'PUT', body: photo });
  else if (data.photo_retirer) await api(`/api/chambres/${id}/photo`, { method: 'DELETE' });
}

async function saveReservation(form) {
  const data = payloadFrom(form);
  if (!data.chambre_id) throw new Error('Choisissez une chambre disponible.');
  const body = {
    client_id: data.client_id,
    chambre_id: data.chambre_id,
    date_arrivee: data.date_arrivee,
    date_depart: data.date_depart,
    nb_personnes: data.nb_personnes,
    statut: data.statut,
    notes: data.notes,
  };
  if (data.row_id) await api(`/api/reservations/${data.row_id}`, { method: 'PUT', body });
  else await api('/api/reservations', { method: 'POST', body });
}

async function removeEntity(kind, id, message) {
  if (!window.confirm(message)) return;
  try {
    await api(`/api/${kind}/${id}`, { method: 'DELETE' });
    toast('Supprimé.');
    await navigate(state.view);
  } catch (err) {
    toast(err.message, 'err');
  }
}

document.addEventListener('click', (event) => {
  const go = event.target.closest('[data-view]');
  if (go) {
    goTo(go.dataset.view);
    return;
  }
  const btn = event.target.closest('[data-action]');
  if (!btn) return;
  const { action, id } = btn.dataset;
  if (action === 'new-client') openClient();
  else if (action === 'edit-client') openClient(id);
  else if (action === 'delete-client') removeEntity('clients', id, 'Supprimer ce client ?');
  else if (action === 'new-room') openRoom();
  else if (action === 'edit-room') openRoom(id);
  else if (action === 'delete-room') removeEntity('chambres', id, 'Supprimer cette chambre ?');
  else if (action === 'new-res') openReservation();
  else if (action === 'edit-res') openReservation(id);
  else if (action === 'delete-res') removeEntity('reservations', id, 'Supprimer cette réservation ?');
  else if (action === 'cancel-res') cancelReservation(id);
  else if (action === 'close-modal') document.getElementById('modal').close();
  else if (action === 'print') window.print();
  else if (action === 'range') applyRange(btn.dataset.range);
  else if (action === 'ask') askAssistant(btn.dataset.question);
  else if (action === 'logout') handleLogout();
});

async function cancelReservation(id) {
  if (!window.confirm('Annuler cette réservation ? La chambre sera libérée sur ces dates.')) return;
  try {
    await api(`/api/reservations/${id}/annuler`, { method: 'POST' });
    toast('Réservation annulée.');
    await navigate(state.view);
  } catch (err) {
    toast(err.message, 'err');
  }
}

document.addEventListener('submit', async (event) => {
  const form = event.target;
  if (form.id === 'report-filters') {
    event.preventDefault();
    loadReport();
    return;
  }
  if (form.id === 'ask-form') {
    event.preventDefault();
    askAssistant(form.question.value.trim());
    return;
  }
  const kind = form.dataset.form;
  if (!kind) return;
  event.preventDefault();
  const submit = form.querySelector('[type="submit"]');
  submit.disabled = true;
  clearModalError();
  try {
    if (kind === 'client') await saveClient(form);
    else if (kind === 'chambre') await saveRoom(form);
    else await saveReservation(form);
    document.getElementById('modal').close();
    toast('Enregistré.');
    await navigate(state.view);
  } catch (err) {
    toast(err.message, 'err');
    submit.disabled = false;
  }
});

document.addEventListener('input', (event) => {
  if (event.target.id === 'global-search') {
    state.search = event.target.value;
    if (state.view === 'dashboard') paintDashTable();
    else if (state.view === 'reservations') paintReservations();
    else if (state.view === 'clients') paintClients();
    else if (state.view === 'chambres') paintRooms();
  } else if (event.target.form?.dataset.form === 'reservation' && event.target.name === 'nb_personnes') {
    updateEstimate(event.target.form);
  }
});

document.addEventListener('change', async (event) => {
  if (event.target.id === 'f-statut') {
    state.resStatut = event.target.value;
    paintReservations();
    return;
  }
  if (event.target.id === 'f-room') {
    state.roomState = event.target.value;
    paintRooms();
    return;
  }
  if (event.target.id === 'chart-metric') {
    state.chartMetric = event.target.value;
    const wrap = document.querySelector('.chart-wrap');
    if (wrap && state.dashboard) {
      wrap.innerHTML = visitorChart(state.reservations, Number(state.dashboard.date.slice(0, 4)), state.chartMetric);
    }
    return;
  }
  if (event.target.name === 'photo') {
    const fichier = event.target.files[0];
    const apercu = document.getElementById('photo-apercu');
    if (fichier) {
      const url = URL.createObjectURL(fichier);
      apercu.onload = () => URL.revokeObjectURL(url);
      apercu.src = url;
    }
    return;
  }
  const form = event.target.form;
  if (!form || form.dataset.form !== 'reservation') return;
  if (event.target.name === 'date_arrivee' || event.target.name === 'date_depart') {
    try {
      await fillRoomOptions(form);
    } catch (err) {
      toast(err.message, 'err');
    }
  } else if (event.target.name === 'chambre_id' || event.target.name === 'nb_personnes') {
    updateEstimate(form);
  }
});

window.addEventListener('hashchange', () => {
  const modal = document.getElementById('modal');
  if (modal.open) modal.close();
  navigate(viewFromUrl());
});
navigate(viewFromUrl());

async function handleLogout() {
  try {
    await fetch('/auth/logout', { method: 'POST' });
  } catch { /* ignore */ }
  window.location.replace('/landing.html');
}
