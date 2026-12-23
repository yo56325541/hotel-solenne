'use strict';

const EPICS = [
  { id: 1, titre: 'Comptes et accès', but: "Réserver l'accès aux données de l'hôtel au personnel identifié." },
  { id: 2, titre: 'Clients et chambres', but: 'Tenir à jour les fiches des clients et le parc de chambres.' },
  { id: 3, titre: 'Réservations', but: 'Enregistrer des séjours sans erreur de montant ni double réservation.' },
  { id: 4, titre: 'Pilotage et assistant IA', but: "Suivre l'activité et interroger les données en français, sans risque pour la base." },
];

const s = (id, epic, sprint, points, priorite, pourquoi, titre, recit, criteres) => ({ id, epic, sprint, points, priorite, pourquoi, titre, recit, criteres });
const STORIES = [
  s(5, 1, 1, 3, 'High', "Sans compte, un client ne peut pas réserver en ligne.", 'Créer un compte client',
    "En tant que client, je veux créer un compte afin de réserver et de suivre mes séjours.",
    ["Given un e-mail inconnu de l'hôtel, When je m'inscris avec un mot de passe d'au moins 6 caractères, Then un compte client est créé, jamais un compte administrateur.",
      "Given le formulaire d'inscription, When le mot de passe a moins de 6 caractères, Then l'inscription est refusée avec un message."]),
  s(6, 1, 1, 5, 'Highest', 'Les données des clients sont personnelles.', 'Se connecter et protéger les données',
    "En tant que responsable de l'hôtel, je veux que chacun n'accède qu'à ce qui le concerne afin de protéger les données des clients.",
    ["Given un compte existant, When je saisis un mauvais mot de passe, Then l'accès est refusé sans préciser quel champ est faux.",
      "Given aucune session ouverte, When une page demande des données, Then elles ne sont pas renvoyées.",
      "Given un compte client, When il ouvre une page de gestion, Then l'accès est refusé."]),
  s(7, 2, 1, 5, 'Medium', 'Nécessaire aux réservations, mais ces fiches changent peu.', 'Gérer les clients et les chambres',
    "En tant que réceptionniste, je veux gérer les fiches des clients et des chambres afin de travailler avec des informations exactes.",
    ["Given un client existant, When je crée une autre fiche avec le même e-mail, Then la création est refusée.",
      "Given le formulaire de chambre, When la capacité est hors des bornes 1 à 12, Then l'enregistrement est refusé."]),
  s(8, 3, 2, 5, 'High', 'Évolution qui évite un appel à la réception pour chaque demande.', "Réserver depuis l'espace client",
    "En tant que client, je veux voir les chambres disponibles et mes réservations afin de demander un séjour sans appeler l'hôtel.",
    ["Given des dates choisies, When je lance la recherche, Then seules les chambres libres sont affichées.",
      "Given une chambre disponible, When je la réserve, Then une demande « En attente » apparaît dans mes réservations.",
      "Given d'autres clients ont des séjours, When j'ouvre mon espace, Then je ne vois que les miens."]),
  s(9, 2, 1, 3, 'High', 'Première question posée par un client au téléphone.', 'Voir les chambres libres sur des dates',
    'En tant que réceptionniste, je veux voir les chambres libres sur une période afin de répondre immédiatement à une demande.',
    ["Given une chambre déjà réservée sur la période, When je choisis ces dates, Then elle est indiquée comme réservée et ne peut pas être choisie.",
      "Given une chambre en maintenance, When je choisis des dates, Then elle ne peut pas être choisie."]),
  s(10, 3, 1, 5, 'Highest', "Fonction centrale : c'est elle qui produit le chiffre d'affaires.", 'Créer une réservation',
    'En tant que réceptionniste, je veux enregistrer un séjour avec un montant calculé automatiquement afin d\'éviter les erreurs de facturation.',
    ["Given une chambre libre, When j'enregistre un séjour, Then le montant est égal au nombre de nuits multiplié par le prix de la nuit.",
      "Given le formulaire de réservation, When le départ n'est pas après l'arrivée, Then la réservation est refusée."]),
  s(11, 3, 1, 5, 'Highest', "Une double réservation oblige à reloger un client.", 'Empêcher les réservations impossibles',
    'En tant que réceptionniste, je veux que les conflits soient bloqués afin de ne jamais promettre une chambre indisponible.',
    ["Given un séjour existant, When je réserve la même chambre sur des dates qui se chevauchent, Then la réservation est refusée.",
      "Given un séjour existant, When j'en crée un autre qui commence le jour de son départ, Then il est accepté.",
      "Given une chambre pour 2 personnes, When je réserve pour 3, Then la réservation est refusée."]),
  s(12, 3, 2, 2, 'Medium', 'Moins fréquent que la création, mais libère des chambres à vendre.', 'Annuler une réservation',
    'En tant que réceptionniste, je veux annuler une réservation afin de remettre la chambre en vente.',
    ["Given une réservation confirmée, When je l'annule, Then la chambre redevient libre sur ces dates.",
      "Given une réservation déjà annulée, When je l'annule de nouveau, Then l'action est refusée."]),
  s(13, 4, 2, 5, 'Medium', "Utile chaque jour, mais l'information existe déjà dans les listes.", 'Consulter le tableau de bord',
    "En tant que responsable, je veux voir l'activité du jour et le statut des séjours afin de repérer ce qui demande une action.",
    ["Given des séjours confirmés et terminés, When j'ouvre le tableau de bord, Then leurs statuts sont affichés différemment."]),
  s(14, 4, 2, 5, 'High', 'Base des décisions sur les prix et les périodes creuses.', "Générer le rapport d'occupation",
    "En tant que responsable, je veux un rapport d'occupation sur une période afin de suivre le chiffre d'affaires.",
    ["Given un séjour à cheval sur deux mois, When je génère le rapport du premier mois, Then seules les nuits de ce mois sont comptées.",
      "Given le formulaire du rapport, When la fin précède le début ou que la période dépasse 366 jours, Then le rapport est refusé."]),
  s(15, 4, 2, 8, 'Medium', 'Évolution qui fait gagner du temps, sans bloquer le travail quotidien.', 'Poser une question en français',
    "En tant que responsable, je veux poser une question en français sur l'activité afin d'obtenir un chiffre sans construire de rapport.",
    ["Given des séjours ce mois-ci, When je demande le chiffre d'affaires du mois, Then la réponse est identique à celle du tableau de bord.",
      "Given une chambre sans nuit vendue ce mois-ci, When je demande les chambres sans vente, Then elle figure dans la réponse."]),
  s(16, 4, 2, 5, 'High', "Condition pour ouvrir l'assistant : il ne doit rien modifier ni divulguer.", "Protéger la base derrière l'assistant",
    "En tant que responsable, je veux que l'assistant soit limité à la lecture de données non sensibles afin de protéger l'hôtel et ses clients.",
    ["Given la page Assistant IA, When je demande une suppression, Then elle est refusée et les données restent intactes.",
      "Given la page Assistant IA, When je demande des coordonnées de clients, Then aucune n'est affichée."]),
];

const SPRINTS = [
  { n: 1, but: "À la fin du Sprint 1, un réceptionniste connecté peut enregistrer un séjour sur une chambre réellement libre, au bon montant." },
  { n: 2, but: "À la fin du Sprint 2, un client peut demander un séjour en ligne, et le responsable peut suivre l'activité et interroger les données sans pouvoir les altérer." },
];

module.exports = { EPICS, STORIES, SPRINTS };
