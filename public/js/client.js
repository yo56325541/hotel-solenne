'use strict';

const STATUTS = { confirmee: 'Confirmée', en_attente: 'En attente', terminee: 'Terminée', annulee: 'Annulée' };
const moneyFmt = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
const $ = (id) => document.getElementById(id);
const form = $('recherche');
let recherche = null; // dates et personnes de la liste affichée

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const frDate = (iso) => iso.split('-').reverse().join('/');
const nuits = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? 's' : ''}`;

function isoDans(jours) {
  const d = new Date();
  d.setDate(d.getDate() + jours);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function toast(message) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  $('toasts').appendChild(el);
  setTimeout(() => el.remove(), 4000);
}

function erreur(message) {
  $('erreur').textContent = message || '';
  $('erreur').hidden = !message;
}

async function api(chemin, body) {
  let res;
  try {
    res = await fetch(chemin, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw new Error('Serveur injoignable.');
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) window.location.replace('/login.html');
  if (!res.ok) throw new Error(data.error || 'Erreur serveur.');
  return data;
}

async function chercher() {
  erreur('');
  const voulu = { arrivee: form.arrivee.value, depart: form.depart.value, personnes: Number(form.personnes.value) };
  try {
    const chambres = await api(`/api/client/chambres?${new URLSearchParams({ arrivee: voulu.arrivee, depart: voulu.depart })}`);
    recherche = voulu;
    const n = nuits(voulu.arrivee, voulu.depart);
    const ok = chambres.filter((c) => c.capacite >= voulu.personnes);
    $('chambres').innerHTML = ok.length ? `<div class="cards">${ok.map((c) => `
      <article class="room-card libre">
        <div class="photo-cadre"><img class="room-photo" src="${esc(c.photo)}" alt="${c.photo_ajoutee ? `Photo de la chambre ${esc(c.numero)}` : `Exemple de chambre ${esc(c.type)}`}" loading="lazy" />
        ${c.photo_ajoutee ? '' : '<span class="photo-note">Photo d\'illustration</span>'}</div>
        <div class="room-top">
          <p class="room-no">Chambre ${esc(c.numero)}</p>
        </div>
        <dl class="room-details">
          <div><dt>Type</dt><dd>${esc(c.type)}</dd></div>
          <div><dt>Prix par nuit</dt><dd>${moneyFmt.format(c.prix_nuit)}</dd></div>
          <div><dt>Capacité</dt><dd>${c.capacite} ${c.capacite > 1 ? 'personnes' : 'personne'}</dd></div>
          <div><dt>Étage</dt><dd>${c.etage}</dd></div>
        </dl>
        ${c.description ? `<p>${esc(c.description)}</p>` : ''}
        ${c.equipements ? `<div class="tags">${c.equipements.split(',').map((t) => `<span>${esc(t.trim())}</span>`).join('')}</div>` : ''}
        <div class="client-book"><strong>${moneyFmt.format(c.prix_nuit * n)}</strong> <span class="muted">pour ${pluriel(n, 'nuit')}</span>
          <button type="button" class="btn primary" data-reserver="${c.id}" data-numero="${esc(c.numero)}">Réserver</button></div>
      </article>`).join('')}</div>` : '<p class="empty">Aucune chambre disponible pour ces dates et ce nombre de personnes.</p>';
  } catch (err) {
    $('chambres').innerHTML = '';
    erreur(err.message);
  }
}

async function chargerReservations() {
  try {
    const rows = await api('/api/client/reservations');
    $('reservations').innerHTML = rows.length ? `<div class="table-wrap"><table>
      <thead><tr><th>Référence</th><th>Chambre</th><th>Arrivée</th><th>Départ</th><th class="num">Personnes</th><th class="num">Montant</th><th>Statut</th><th></th></tr></thead>
      <tbody>${rows.map((r) => `<tr>
        <td>${esc(r.reference)}</td><td>${esc(r.chambre_numero)} · ${esc(r.chambre_type)}</td>
        <td>${frDate(r.date_arrivee)}</td><td>${frDate(r.date_depart)}</td>
        <td class="num">${r.nb_personnes}</td><td class="num">${moneyFmt.format(r.montant_total)}</td>
        <td><span class="badge ${esc(r.statut)}">${STATUTS[r.statut]}</span></td>
        <td>${r.statut === 'en_attente' ? `<button type="button" class="btn ghost small" data-annuler="${r.id}">Annuler</button>` : ''}</td>
      </tr>`).join('')}</tbody></table></div>` : '<p class="empty">Vous n\'avez pas encore de réservation.</p>';
  } catch (err) {
    $('reservations').innerHTML = `<p class="error">${esc(err.message)}</p>`;
  }
}

async function agir(bouton, action, message) {
  erreur('');
  bouton.disabled = true;
  let echec = '';
  try {
    await action();
    toast(message);
  } catch (err) {
    echec = err.message;
  }
  await Promise.all([chercher(), chargerReservations()]);
  if (echec) {
    erreur(echec);
    $('erreur').scrollIntoView({ block: 'center' });
  }
}

form.addEventListener('submit', (e) => { e.preventDefault(); chercher(); });
form.arrivee.addEventListener('change', () => {
  if (form.arrivee.value && form.depart.value <= form.arrivee.value) {
    form.depart.value = new Date(Date.parse(form.arrivee.value) + 86400000).toISOString().slice(0, 10);
  }
});

document.addEventListener('click', (e) => {
  const reserver = e.target.closest('[data-reserver]');
  const annuler = e.target.closest('[data-annuler]');
  if (reserver) {
    const { arrivee, depart, personnes } = recherche;
    if (!window.confirm(`Demander la chambre ${reserver.dataset.numero} du ${frDate(arrivee)} au ${frDate(depart)} pour ${pluriel(personnes, 'personne')} ?`)) return;
    agir(reserver, () => api('/api/client/reservations', {
      chambre_id: Number(reserver.dataset.reserver), date_arrivee: arrivee, date_depart: depart, nb_personnes: personnes,
    }), "Demande envoyée. L'hôtel doit la confirmer.");
  } else if (annuler) {
    if (!window.confirm('Annuler cette demande ?')) return;
    agir(annuler, () => api(`/api/client/reservations/${annuler.dataset.annuler}/annuler`, {}), 'Demande annulée.');
  }
});

$('logout').addEventListener('click', async () => {
  await fetch('/auth/logout', { method: 'POST' }).catch(() => {});
  window.location.replace('/landing.html');
});

(async () => {
  const moi = await fetch('/auth/me').then((r) => r.json()).catch(() => ({}));
  if (!moi.authenticated) return window.location.replace('/login.html');
  if (moi.user.role === 'admin') return window.location.replace('/index.html');
  $('client-nom').textContent = moi.user.nom;
  form.arrivee.min = isoDans(0);
  form.depart.min = isoDans(1);
  form.arrivee.value = isoDans(1);
  form.depart.value = isoDans(2);
  chercher();
  chargerReservations();
})();
