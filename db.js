/* ==========================================================
   db.js : couche IndexedDB (aucune dépendance)
   Expose un objet global `DB` utilisé par app.js.
   ========================================================== */
const DB = (() => {
  const NOM = 'tableau-de-bord';
  const VERSION = 1;
  let base = null;

  // Définition des object stores : clé, auto-incrément, index
  const STORES = {
    actions:       { keyPath: 'id' },
    action_logs:   { keyPath: 'id', autoIncrement: true, index: ['date', 'actionId'] },
    tasks:         { keyPath: 'id', autoIncrement: true, index: ['date', 'type'] },
    habits:        { keyPath: 'id', autoIncrement: true },
    habit_logs:    { keyPath: 'id', autoIncrement: true, index: ['date', 'habitId'] },
    subjects:      { keyPath: 'id', autoIncrement: true },
    grades:        { keyPath: 'id', autoIncrement: true, index: ['subjectId'] },
    goals:         { keyPath: 'cle' },
    sleep_entries: { keyPath: 'date' },
    day_closures:  { keyPath: 'date' },
    projects:      { keyPath: 'id', autoIncrement: true }
  };

  // Jours : 0 = dimanche, 1 = lundi ... 6 = samedi (convention JavaScript)
  // type : 'standard' | 'habitudes' | 'taches' | 'sommeil'
  // malus = 0 : pas de malus. jours = null : tous les jours.
  const ACTIONS_PAR_DEFAUT = [
    { id: 'maths',      nom: 'Faire des maths',          bonus: 15, malus: 20, jours: null, type: 'standard' },
    { id: 'lecture',    nom: 'Lire un livre',            bonus: 5,  malus: 10, jours: null, type: 'standard' },
    { id: 'cours',      nom: 'Réviser les cours',        bonus: 10, malus: 20, jours: null, type: 'standard' },
    { id: 'lever4h',    nom: 'Se lever à 4h',            bonus: 5,  malus: 20, jours: null, type: 'standard' },
    { id: 'taches',     nom: 'Finir une tâche planifiée', bonus: 10, malus: 5, jours: null, type: 'taches' },
    { id: 'devoirs',    nom: 'Faire ses devoirs',        bonus: 10, malus: 5,  jours: null, type: 'standard' },
    { id: 'anglais10',  nom: '10 min d\'anglais',        bonus: 5,  malus: 5,  jours: null, type: 'standard' },
    { id: 'video-en',   nom: 'Vidéo en anglais',         bonus: 2,  malus: 0,  jours: null, type: 'standard' },
    { id: 'shadowing',  nom: 'Shadowing',                bonus: 3,  malus: 1,  jours: null, type: 'standard' },
    { id: 'python',     nom: 'Coder en Python',          bonus: 5,  malus: 5,  jours: null, type: 'standard' },
    { id: 'sql',        nom: 'SQL',                      bonus: 3,  malus: 1,  jours: null, type: 'standard' },
    { id: 'arduino',    nom: 'Arduino',                  bonus: 5,  malus: 3,  jours: null, type: 'standard' },
    { id: 'refaire-td', nom: 'Refaire un TD',            bonus: 25, malus: 25, jours: null, type: 'standard' },
    { id: 'sommeil23',  nom: 'Dormir avant 23h',         bonus: 1,  malus: 5,  jours: null, type: 'sommeil' },
    { id: 'habitudes',  nom: 'Habitudes',                bonus: 5,  malus: 10, jours: null, type: 'habitudes' },
    { id: 'priere',     nom: 'Prière',                   bonus: 10, malus: 15, jours: null, type: 'standard' },
    { id: 'ifc',        nom: 'Aller à IFC',              bonus: 15, malus: 20, jours: [2, 4, 5, 6], type: 'standard' },
    { id: 'eglise',     nom: 'Église',                   bonus: 10, malus: 10, jours: [0], type: 'standard' },
    { id: 'lundi-en',   nom: 'Lundi anglais',            bonus: 10, malus: 5,  jours: [1], type: 'standard' },
    { id: 'expose',     nom: 'Finir un exposé',          bonus: 5,  malus: 5,  jours: [0], type: 'standard' }
  ];

  const OBJECTIFS_PAR_DEFAUT = [
    { cle: 'moyenne', valeur: 15 },
    { cle: 'sommeil', valeur: 8 },
    { cle: 'pomodoro', valeur: { travail: 25, repos: 5 } }
  ];

  /** Date locale au format AAAA-MM-JJ (évite le décalage UTC de toISOString). */
  function dateLocale(d = new Date()) {
    const p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  /** Transforme une IDBRequest en Promise. */
  const promesse = req => new Promise((ok, ko) => {
    req.onsuccess = () => ok(req.result);
    req.onerror = () => ko(req.error);
  });

  /** Ouvre la base, crée les stores et insère les actions par défaut. */
  function ouvrir() {
    return new Promise((ok, ko) => {
      const req = indexedDB.open(NOM, VERSION);
      req.onupgradeneeded = () => {
        const bd = req.result;
        for (const [nom, def] of Object.entries(STORES)) {
          if (bd.objectStoreNames.contains(nom)) continue;
          const s = bd.createObjectStore(nom, { keyPath: def.keyPath, autoIncrement: !!def.autoIncrement });
          (def.index || []).forEach(i => s.createIndex(i, i));
        }
        const tx = req.transaction;
        ACTIONS_PAR_DEFAUT.forEach(a => tx.objectStore('actions').put(a));
        OBJECTIFS_PAR_DEFAUT.forEach(g => tx.objectStore('goals').put(g));
      };
      req.onsuccess = () => { base = req.result; ok(base); };
      req.onerror = () => ko(req.error);
    });
  }

  const store = (nom, mode = 'readonly') => base.transaction(nom, mode).objectStore(nom);

  // ----- CRUD générique -----
  const tout       = nom => promesse(store(nom).getAll());
  const obtenir    = (nom, cle) => promesse(store(nom).get(cle));
  const ajouter    = (nom, obj) => promesse(store(nom, 'readwrite').add(obj));   // renvoie l'id
  const mettre     = (nom, obj) => promesse(store(nom, 'readwrite').put(obj));
  const supprimer  = (nom, cle) => promesse(store(nom, 'readwrite').delete(cle));
  const parIndex   = (nom, index, valeur) => promesse(store(nom).index(index).getAll(valeur));

  // ----- Objectifs (store goals) -----
  async function objectif(cle, parDefaut) {
    const g = await obtenir('goals', cle);
    return g ? g.valeur : parDefaut;
  }
  const definirObjectif = (cle, valeur) => mettre('goals', { cle, valeur });

  // ----- Sauvegarde / restauration -----
  async function exporter() {
    const donnees = {};
    for (const nom of Object.keys(STORES)) donnees[nom] = await tout(nom);
    return JSON.stringify({ application: NOM, version: VERSION, exporteLe: new Date().toISOString(), donnees }, null, 2);
  }

  /** Remplace toutes les données par celles du fichier (une seule transaction : tout ou rien). */
  async function importer(texte) {
    const fichier = JSON.parse(texte);
    if (fichier.application !== NOM || !fichier.donnees) throw new Error('Fichier non reconnu.');
    const noms = Object.keys(STORES);
    const tx = base.transaction(noms, 'readwrite');
    for (const nom of noms) {
      const s = tx.objectStore(nom);
      s.clear();
      (fichier.donnees[nom] || []).forEach(ligne => s.put(ligne));
    }
    await new Promise((ok, ko) => { tx.oncomplete = ok; tx.onerror = () => ko(tx.error); tx.onabort = () => ko(tx.error); });
  }

  return { ouvrir, dateLocale, tout, obtenir, ajouter, mettre, supprimer, parIndex,
           objectif, definirObjectif, exporter, importer, ACTIONS_PAR_DEFAUT };
})();
