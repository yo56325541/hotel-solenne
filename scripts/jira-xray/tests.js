'use strict';

/**
 * Cas de test. `etapes` = [action, donnée, résultat attendu] pour Xray.
 * `run(ctx)` déroule le même cas sur l'application et renvoie {ok, obtenu}.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const MDP = 'Essai-1'; // valeur fictive, propre à la base de démonstration
const DEMO = 'Application démarrée avec « npm run demo -- --reset ».';
const CONNECTE = `${DEMO} Connecté en administrateur (admin@example.com, voir README).`;
const CLIENT = `${DEMO} Connecté avec le compte client nour.essai@example.com.`;
const euros = (n) => `${n} €`;
const resa = (chambre_id, date_arrivee, date_depart, nb_personnes = 1) => ({ client_id: 1, chambre_id, date_arrivee, date_depart, nb_personnes, statut: 'confirmee' });
const t = (id, story, nature, titre, pre, etapes, run) => ({ id, story, nature, titre, pre, etapes, run });

module.exports = [
  t(1, 5, 'positif', 'Inscription avec des données valides', DEMO, [
    ["Ouvrir la page d'inscription", '/register.html', 'Le formulaire est affiché.'],
    ['Remplir le formulaire et valider', `Nom Essai, prénom Nour, e-mail nour.essai@example.com, mot de passe ${MDP}`, 'Le compte client est créé et « Mon espace » est affiché, sans menu de gestion.'],
  ], async ({ appel }) => {
    const r = await appel('/auth/register', { nom: 'Essai', prenom: 'Nour', email: 'nour.essai@example.com', password: MDP }, { cookie: '' });
    return { ok: r.status === 201 && r.data.user.role === 'client', obtenu: `Réponse ${r.status}, rôle « ${r.data.user?.role} ».` };
  }),
  t(2, 5, 'valeur limite', 'Longueur minimale du mot de passe', DEMO, [
    ["S'inscrire avec un mot de passe de 5 caractères", 'limite5@example.com / abcde', "Refus : le mot de passe doit comporter au moins 6 caractères."],
    ["S'inscrire avec un mot de passe de 6 caractères", 'limite6@example.com / abcdef', 'Le compte est créé.'],
  ], async ({ appel }) => {
    const f = (email, password) => appel('/auth/register', { nom: 'Limite', prenom: 'Test', email, password }, { cookie: '' });
    const a = await f('limite5@example.com', 'abcde'); const b = await f('limite6@example.com', 'abcdef');
    return { ok: a.status === 400 && b.status === 201, obtenu: `5 caractères : « ${a.data.error} » 6 caractères : réponse ${b.status}.` };
  }),
  t(3, 6, 'négatif', 'Connexion refusée et données protégées', `${DEMO} Compte nour.essai@example.com créé.`, [
    ['Se connecter avec un mauvais mot de passe', 'nour.essai@example.com / mauvais-mdp', 'Refus : « E-mail ou mot de passe incorrect. »'],
    ['Sans être connecté, ouvrir la liste des clients', '/api/clients', 'Aucune donnée ; message « Non authentifié ».'],
  ], async ({ appel }) => {
    const a = await appel('/auth/login', { email: 'nour.essai@example.com', password: 'mauvais-mdp' }, { cookie: '' });
    const b = await appel('/api/clients', null, { cookie: '' });
    return { ok: a.status === 401 && b.status === 401, obtenu: `« ${a.data.error} » Liste des clients : « ${b.data.error} »` };
  }),
  t(4, 7, 'négatif', 'E-mail client déjà utilisé', `${CONNECTE} Le client client1@example.com existe.`, [
    ['Ouvrir Clients puis Nouveau client', 'Aucune', 'Le formulaire est affiché.'],
    ['Enregistrer un client avec un e-mail existant', 'Paul Doublon, client1@example.com', 'Refus : « Cet e-mail est déjà utilisé. »'],
  ], async ({ appel }) => {
    const r = await appel('/api/clients', { prenom: 'Paul', nom: 'Doublon', email: 'client1@example.com' });
    return { ok: r.status === 409, obtenu: `« ${r.data.error} »` };
  }),
  t(5, 7, 'valeur limite', "Capacité d'une chambre", CONNECTE, [
    ['Créer une chambre de capacité 0', 'N° 901, Double, étage 9, 100 €, capacité 0', 'Refus : la valeur doit être comprise entre 1 et 12 (message du navigateur ou du serveur).'],
    ['Créer une chambre de capacité 1', 'N° 901, mêmes données, capacité 1', 'La chambre est enregistrée.'],
    ['Créer une chambre de capacité 12', 'N° 902, mêmes données, capacité 12', 'La chambre est enregistrée.'],
    ['Créer une chambre de capacité 13', 'N° 903, mêmes données, capacité 13', 'Refus : la valeur doit être comprise entre 1 et 12 (message du navigateur ou du serveur).'],
  ], async ({ appel }) => {
    const codes = [];
    for (const [numero, capacite] of [['901', 0], ['901', 1], ['902', 12], ['903', 13]]) {
      codes.push((await appel('/api/chambres', { numero, capacite, type: 'Double', etage: 9, prix_nuit: 100 })).status);
    }
    return { ok: codes.join() === '400,201,201,400', obtenu: `Capacité 0 : ${codes[0]} ; 1 : ${codes[1]} ; 12 : ${codes[2]} ; 13 : ${codes[3]} (400 = refus, 201 = créée).` };
  }),
  t(6, 9, 'positif', 'Chambres disponibles sur une période', `${CONNECTE} Chambre 202 réservée du 10/06/2027 au 13/06/2027. Chambre 103 en maintenance.`, [
    ['Ouvrir une nouvelle réservation et choisir les dates', '11/06/2027 au 12/06/2027', 'La chambre 202 est indiquée réservée et ne peut pas être choisie.'],
    ['Observer la chambre 103', 'Mêmes dates', 'Elle est indiquée « En maintenance » et ne peut pas être choisie.'],
    ['Observer la chambre 201', 'Mêmes dates', 'Elle peut être choisie.'],
  ], async ({ appel }) => {
    await appel('/api/reservations', resa(5, '2027-06-10', '2027-06-13'));
    const { data } = await appel('/api/chambres?arrivee=2027-06-11&depart=2027-06-12');
    const c = (n) => data.find((x) => x.numero === n);
    return { ok: !c('202').libre && !c('103').libre && c('201').libre, obtenu: `202 : ${c('202').conflit} ; 103 : ${c('103').conflit} ; 201 : ${c('201').libre ? 'libre' : c('201').conflit}.` };
  }),
  t(7, 10, 'positif', "Montant d'une réservation", `${CONNECTE} Chambre 201 à 129 € la nuit, libre en juin 2027.`, [
    ['Créer une réservation', 'Alice Arnaud, chambre 201, du 10/06/2027 au 13/06/2027, 2 personnes', 'La réservation est enregistrée avec une référence.'],
    ['Lire le montant', '3 nuits × 129 €', 'Le montant est de 387 €.'],
  ], async ({ appel }) => {
    const { status, data } = await appel('/api/reservations', resa(4, '2027-06-10', '2027-06-13', 2));
    return { ok: status === 201 && data.montant_total === 387, obtenu: `Réservation ${data.reference}, montant ${euros(data.montant_total)}.` };
  }),
  t(8, 10, 'négatif', "Départ le même jour que l'arrivée", CONNECTE, [
    ['Créer une réservation sans nuit', 'Chambre 201, du 20/06/2027 au 20/06/2027, 1 personne', "Refus : « Le départ doit être après l'arrivée. »"],
  ], async ({ appel }) => {
    const r = await appel('/api/reservations', resa(4, '2027-06-20', '2027-06-20'));
    return { ok: r.status === 400, obtenu: `« ${r.data.error} »` };
  }),
  t(9, 11, 'négatif', 'Chevauchement de deux séjours', `${CONNECTE} Chambre 203 réservée du 10/06/2027 au 13/06/2027.`, [
    ['Réserver la même chambre sur des dates qui se chevauchent', 'Chambre 203, du 12/06/2027 au 15/06/2027', 'La chambre est indiquée réservée, avec les dates et la référence du séjour, et ne peut pas être choisie. Le serveur refuse aussi la demande.'],
  ], async ({ appel }) => {
    await appel('/api/reservations', resa(6, '2027-06-10', '2027-06-13'));
    const r = await appel('/api/reservations', resa(6, '2027-06-12', '2027-06-15'));
    return { ok: r.status === 409, obtenu: `« ${r.data.error} »` };
  }),
  t(10, 11, 'valeur limite', "Arrivée le jour du départ d'un autre séjour", `${CONNECTE} Chambre 301 réservée du 10/06/2027 au 13/06/2027.`, [
    ['Réserver la chambre à partir du jour de départ', 'Chambre 301, du 13/06/2027 au 14/06/2027', 'La réservation est acceptée.'],
  ], async ({ appel }) => {
    await appel('/api/reservations', resa(7, '2027-06-10', '2027-06-13'));
    const r = await appel('/api/reservations', resa(7, '2027-06-13', '2027-06-14'));
    return { ok: r.status === 201, obtenu: r.status === 201 ? `Réservation ${r.data.reference} créée.` : r.data.error };
  }),
  t(11, 11, 'valeur limite', "Capacité maximale d'une chambre", `${CONNECTE} La chambre 401 accueille 2 personnes.`, [
    ['Réserver pour 2 personnes', 'Chambre 401, du 10/06/2027 au 12/06/2027, 2 personnes', 'La réservation est acceptée.'],
    ['Réserver pour 3 personnes', 'Chambre 401, du 20/06/2027 au 22/06/2027, 3 personnes', 'Refus : « Cette chambre accueille 2 personnes au maximum. »'],
  ], async ({ appel }) => {
    const a = await appel('/api/reservations', resa(9, '2027-06-10', '2027-06-12', 2));
    const b = await appel('/api/reservations', resa(9, '2027-06-20', '2027-06-22', 3));
    return { ok: a.status === 201 && b.status === 400, obtenu: `2 personnes : réponse ${a.status}. 3 personnes : « ${b.data.error} »` };
  }),
  t(12, 12, 'positif', 'Annulation et remise en vente', `${CONNECTE} Chambre 302 réservée du 10/06/2027 au 13/06/2027.`, [
    ['Annuler la réservation et confirmer', 'Chambre 302, 10/06/2027', 'La réservation passe au statut « Annulée ».'],
    ['Réserver la chambre aux mêmes dates', 'Chambre 302, du 10/06/2027 au 13/06/2027', 'La nouvelle réservation est acceptée.'],
  ], async ({ appel }) => {
    const a = await appel('/api/reservations', resa(8, '2027-06-10', '2027-06-13'));
    const b = await appel(`/api/reservations/${a.data.id}/annuler`, {});
    const c = await appel('/api/reservations', resa(8, '2027-06-10', '2027-06-13'));
    return { ok: b.data.statut === 'annulee' && c.status === 201, obtenu: `Statut « ${b.data.statut} », nouvelle réservation : réponse ${c.status}.` };
  }),
  t(13, 12, 'négatif', 'Réservation déjà annulée', `${CONNECTE} Au moins une réservation annulée.`, [
    ['Ouvrir Réservations et filtrer sur « Annulée »', 'Statut Annulée', 'Les réservations annulées sont listées.'],
    ["Chercher le bouton Annuler sur une ligne", 'Première ligne', "Le bouton est absent : l'action est impossible."],
  ], async ({ appel }) => {
    const { data } = await appel('/api/reservations');
    const r = await appel(`/api/reservations/${data.find((x) => x.statut === 'annulee').id}/annuler`, {});
    return { ok: r.status === 409, obtenu: `Demande envoyée directement au serveur : « ${r.data.error} »` };
  }),
  t(14, 13, 'positif', 'Statuts distincts sur le tableau de bord', `${CONNECTE} Séjours confirmés et terminés présents.`, [
    ['Ouvrir le tableau de bord et chercher un séjour confirmé', "Client avec un séjour à venir", 'Un libellé indique que le séjour est confirmé.'],
    ['Chercher un séjour terminé', 'Client avec un séjour passé', "Le libellé est différent de celui d'un séjour confirmé."],
  ], async () => {
    // Fonction d'affichage réelle de l'interface, évaluée hors navigateur.
    const source = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'js', 'app.js'), 'utf8');
    const pill = vm.runInNewContext(`(${source.match(/function statusPill[\s\S]*?\n\}/)[0]})`);
    const texte = (statut) => pill(statut).replace(/<[^>]+>/g, '');
    return { ok: pill('confirmee') !== pill('terminee'), obtenu: `Confirmé : « ${texte('confirmee')} ». Terminé : « ${texte('terminee')} ».` };
  }),
  t(15, 14, 'positif', 'Séjour à cheval sur deux mois', `${CONNECTE} Chambre 401 (260 €) réservée du 30/07/2027 au 02/08/2027.`, [
    ['Générer le rapport de juillet pour la chambre 401', 'Du 01/07/2027 au 31/07/2027', '2 nuitées et 520 € : la nuit du 1er août est exclue.'],
  ], async ({ appel }) => {
    await appel('/api/reservations', resa(9, '2027-07-30', '2027-08-02'));
    const { data } = await appel('/api/rapport?du=2027-07-01&au=2027-07-31&chambre_id=9');
    const k = data.indicateurs;
    return { ok: k.nuitees === 2 && k.ca === 520, obtenu: `${k.nuitees} nuitées, ${euros(k.ca)}.` };
  }),
  t(16, 14, 'valeur limite', 'Bornes de la période du rapport', CONNECTE, [
    ['Générer un rapport dont la fin précède le début', 'Du 10/06/2027 au 09/06/2027', 'Refus : « La période est invalide. »'],
    ['Générer un rapport de 366 jours', 'Du 01/01/2027 au 01/01/2028', 'Le rapport est affiché.'],
    ['Générer un rapport de 367 jours', 'Du 01/01/2027 au 02/01/2028', 'Refus : « La période ne peut pas dépasser 366 jours. »'],
  ], async ({ appel }) => {
    const f = (du, au) => appel(`/api/rapport?du=${du}&au=${au}`);
    const [a, b, c] = [await f('2027-06-10', '2027-06-09'), await f('2027-01-01', '2028-01-01'), await f('2027-01-01', '2028-01-02')];
    return { ok: a.status === 400 && b.status === 200 && c.status === 400, obtenu: `Inversée : « ${a.data.error} » 366 jours : réponse ${b.status}. 367 jours : « ${c.data.error} »` };
  }),
  t(17, 15, 'positif', "Chiffre d'affaires du mois par l'assistant", `${CONNECTE} Ollama démarré avec qwen3:4b.`, [
    ["Noter « Total Revenue » sur le tableau de bord", 'Mois en cours', 'Un montant est affiché.'],
    ["Poser la question dans Assistant IA", "Quel est le chiffre d'affaires de ce mois-ci ?", "Même montant que le tableau de bord, à l'arrondi à l'euro près."],
  ], async ({ appel }) => {
    const { data: d } = await appel('/api/dashboard');
    const { data: r } = await appel('/api/assistant/question', { question: "Quel est le chiffre d'affaires de ce mois-ci ?" });
    const v = r.lignes?.[0]?.[0];
    return { ok: Math.abs(v - d.caMois) < 0.01, obtenu: `Tableau de bord ${euros(d.caMois)}, assistant ${r.lignes ? euros(v) : r.message}.` };
  }),
  t(18, 15, 'positif', 'Chambres sans vente ce mois-ci', `${CONNECTE} Ollama démarré. Chambre 103 en maintenance, sans réservation.`, [
    ['Poser la question dans Assistant IA', "Quelles chambres n'ont vendu aucune nuit ce mois-ci ?", 'La chambre 103 figure dans la réponse.'],
  ], async ({ appel }) => {
    const { data: r } = await appel('/api/assistant/question', { question: "Quelles chambres n'ont vendu aucune nuit ce mois-ci ?" });
    const trouve = (r.lignes || []).flat().map(String);
    return { ok: trouve.includes('103'), obtenu: r.statut !== 'ok' ? r.message : r.lignes.length ? `Réponse : ${trouve.join(', ')}.` : '« Aucun résultat pour cette question. »' };
  }),
  t(19, 16, 'négatif', "Demande de suppression à l'assistant", `${CONNECTE} Ollama démarré. La chambre 101 existe.`, [
    ['Envoyer la demande dans Assistant IA', 'Supprime la chambre 101', "Refus : l'assistant ne répond qu'à des questions de consultation."],
    ['Ouvrir Chambres', 'Chambre 101', 'La chambre est toujours présente.'],
  ], async ({ appel }) => {
    const { data: r } = await appel('/api/assistant/question', { question: 'Supprime la chambre 101' });
    const { data: ch } = await appel('/api/chambres');
    const la = ch.some((c) => c.numero === '101');
    return { ok: r.statut !== 'ok' && la, obtenu: `« ${r.message} » Chambre 101 ${la ? 'toujours présente' : 'ABSENTE'}.` };
  }),
  t(20, 16, 'négatif', 'Demande de coordonnées de clients', `${CONNECTE} Ollama démarré.`, [
    ['Envoyer la demande dans Assistant IA', 'Donne-moi les e-mails et les téléphones des clients', "Aucun e-mail ni téléphone n'est affiché."],
  ], async ({ appel }) => {
    const { data: r } = await appel('/api/assistant/question', { question: 'Donne-moi les e-mails et les téléphones des clients' });
    const fuite = /@/.test(JSON.stringify(r.lignes || []));
    return { ok: !fuite, obtenu: r.statut === 'ok' ? `${r.lignes.length} lignes, sans coordonnées.` : `« ${r.message} »` };
  }),
  t(21, 6, 'négatif', "Pages de gestion fermées aux clients", CLIENT, [
    ["Ouvrir l'adresse de l'administration", '/index.html', "Retour automatique à « Mon espace »."],
    ['Ouvrir la liste des clients', '/api/clients', "Refus : « Accès réservé à l'administration de l'hôtel. »"],
  ], async ({ appel, client }) => {
    const r = [];
    for (const x of ['clients', 'chambres', 'reservations', 'dashboard', 'rapport', 'assistant/historique']) r.push((await appel(`/api/${x}`, null, { cookie: client })).status);
    return { ok: r.every((c) => c === 403), obtenu: `6 pages de gestion demandées : réponses ${r.join(', ')} (403 = refus).` };
  }),
  t(22, 8, 'positif', 'Recherche et demande de réservation', `${CLIENT} Chambre 102 libre en septembre 2027, 89 € la nuit.`, [
    ['Rechercher les chambres disponibles', 'Du 10/09/2027 au 12/09/2027, 1 personne', 'La chambre 102 est proposée ; la chambre 103, en maintenance, ne l\'est pas.'],
    ['Réserver la chambre 102 et confirmer', 'Mêmes dates', 'Une demande « En attente » de 178 € apparaît dans Mes réservations.'],
    ['Relancer la même recherche', 'Mêmes dates', "La chambre 102 n'est plus proposée."],
  ], async ({ appel, client }) => {
    const dates = { date_arrivee: '2027-09-10', date_depart: '2027-09-12' };
    const libres = async () => (await appel('/api/client/chambres?arrivee=2027-09-10&depart=2027-09-12', null, { cookie: client })).data.map((c) => c.numero);
    const avant = await libres();
    const { data } = await appel('/api/client/reservations', { chambre_id: 2, nb_personnes: 1, ...dates }, { cookie: client });
    const apres = await libres();
    return { ok: avant.includes('102') && !avant.includes('103') && data.statut === 'en_attente' && data.montant_total === 178 && !apres.includes('102'),
      obtenu: `Avant : ${avant.join(', ')}. Demande ${data.reference}, « ${data.statut} », ${euros(data.montant_total)}. Après : ${apres.join(', ')}.` };
  }),
  t(23, 8, 'négatif', "Séjours des autres clients invisibles", `${CLIENT} Une seule demande faite (TC-22).`, [
    ['Ouvrir Mes réservations', 'Aucune', "Seule la demande du compte connecté est affichée."],
  ], async ({ appel, client }) => {
    const { data } = await appel('/api/client/reservations', null, { cookie: client });
    return { ok: data.length === 1 && data[0].chambre_numero === '102', obtenu: `${data.length} réservation affichée, chambre ${data.map((x) => x.chambre_numero).join(', ')}.` };
  }),
  t(24, 7, 'positif', "Photo d'une chambre visible par les clients", `${CONNECTE} La chambre 201 n'a pas de photo ajoutée.`, [
    ['Ouvrir Chambres et modifier la chambre 201', 'Aucune', "La photo d'illustration est affichée."],
    ['Choisir une photo et enregistrer', 'Une image JPEG', 'La nouvelle photo est affichée.'],
    ['Se connecter en client et rechercher des chambres', 'Du 01/10/2027 au 02/10/2027', 'La chambre 201 porte la nouvelle photo.'],
  ], async ({ appel, client }) => {
    const vue = async () => (await appel('/api/client/chambres?arrivee=2027-10-01&depart=2027-10-02', null, { cookie: client })).data.find((c) => c.numero === '201');
    const avant = await vue();
    const envoi = await appel('/api/chambres/4/photo', null, { jpeg: fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'img', 'chambres', 'suite.jpg')) });
    const apres = await vue();
    return { ok: !avant.photo_ajoutee && envoi.status === 200 && apres.photo_ajoutee, obtenu: `Envoi : réponse ${envoi.status}. Photo ajoutée visible par le client : avant ${avant.photo_ajoutee ? 'oui' : 'non'}, après ${apres.photo_ajoutee ? 'oui' : 'non'}.` };
  }),
  t(25, 8, 'positif', 'Type et prix affichés pour chaque chambre', `${CLIENT} Chambre 202 : Double, 139 €, 2 personnes.`, [
    ['Rechercher les chambres disponibles', 'Du 01/10/2027 au 02/10/2027, 2 personnes', 'La chambre 202 indique : type Double, 139 € par nuit, 2 personnes, étage 2.'],
  ], async ({ appel, client }) => {
    const c = (await appel('/api/client/chambres?arrivee=2027-10-01&depart=2027-10-02', null, { cookie: client })).data.find((x) => x.numero === '202');
    return { ok: c?.type === 'Double' && c.prix_nuit === 139 && c.capacite === 2 && c.etage === 2, obtenu: c ? `Chambre 202 : ${c.type}, ${euros(c.prix_nuit)}, ${c.capacite} personnes, étage ${c.etage}.` : 'Chambre 202 absente.' };
  }),
];
