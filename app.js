/* ==========================================================
   app.js : logique (points, clôture) et rendu des 5 onglets
   ========================================================== */
(() => {
'use strict';

/* ---------- Outils ---------- */
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const signe = n => (n > 0 ? '+' : '') + n;
const duree = min => `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`;
const minutes = hhmm => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
const avant23h = hhmm => { const t = minutes(hhmm); return t >= 18 * 60 && t < 23 * 60; }; // 00h–05h = après 23h
const parse = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const decaler = (iso, n) => { const d = parse(iso); d.setDate(d.getDate() + n); return DB.dateLocale(d); };
const concerne = (a, iso) => !a.jours || a.jours.includes(parse(iso).getDay());

let aujourdhui = DB.dateLocale();
let actions = [];
let cloturee = false;      // la journée affichée est-elle verrouillée ?
let periode = 7;           // période du graphique (7 ou 30 jours)
let etat = { score: 0 };   // dernier calcul du jour (partagé avec l'onglet Évolution)

/* ---------- Calcul des points d'une journée ---------- */
async function calculer(iso) {
  const [logs, planifiees, habitudes, hlogs, nuit] = await Promise.all([
    DB.parIndex('action_logs', 'date', iso),
    DB.parIndex('tasks', 'date', iso).then(t => t.filter(x => x.type !== 'eisen')),
    DB.tout('habits'),
    DB.parIndex('habit_logs', 'date', iso),
    DB.obtenir('sleep_entries', iso)
  ]);
  const comptes = {};
  logs.forEach(l => { comptes[l.actionId] = (comptes[l.actionId] || 0) + 1; });
  const cochees = new Set(hlogs.map(h => h.habitId));
  const detail = [];
  let bonus = 0, malus = 0, possibles = 0, valides = 0;

  for (const a of actions) {
    if (!concerne(a, iso)) continue;
    let b = 0, m = 0, ok = false, existe = true, n = 0;
    if (a.type === 'standard') {
      n = comptes[a.id] || 0; ok = n > 0; b = n * a.bonus; m = ok ? 0 : a.malus;
    } else if (a.type === 'taches') {
      const f = planifiees.filter(t => t.fait).length;
      existe = planifiees.length > 0; b = f * a.bonus; m = (planifiees.length - f) * a.malus; ok = existe && m === 0;
    } else if (a.type === 'habitudes') {
      const f = habitudes.filter(h => cochees.has(h.id)).length;
      existe = habitudes.length > 0; b = f * a.bonus; m = (habitudes.length - f) * a.malus; ok = existe && m === 0;
    } else if (a.type === 'sommeil') {
      ok = !!(nuit && avant23h(nuit.coucher)); b = ok ? a.bonus : 0; m = ok ? 0 : a.malus; // sans saisie : malus
    }
    if (existe) { possibles++; if (ok) valides++; }
    bonus += b; malus += m;
    detail.push({ a, b, m, n, ok });
  }
  return { bonus, malus, detail, planifiees, habitudes, cochees, nuit,
           taux: possibles ? Math.round(valides / possibles * 100) : 0 };
}

/* ---------- Clôture ---------- */
async function cloturer(iso) {
  if (await DB.obtenir('day_closures', iso)) return;            // une seule clôture par jour
  const c = await calculer(iso);
  const score = c.bonus - c.malus;                               // les malus s'appliquent ici, une seule fois
  const prev = await DB.obtenir('day_closures', decaler(iso, -1));
  const indice = prev && prev.score !== 0 ? (score - prev.score) / prev.score * 100 : null;
  await DB.mettre('day_closures', { date: iso, score, bonus: c.bonus, malus: c.malus, taux: c.taux, indice });
}

/** Rattrapage : clôture automatiquement les jours passés non clôturés. */
async function rattrapage() {
  const clos = (await DB.tout('day_closures')).map(c => c.date).sort();
  let d;
  if (clos.length) d = decaler(clos[clos.length - 1], 1);
  else {
    const dates = (await DB.tout('action_logs')).map(l => l.date).sort();
    if (!dates.length) return;                                   // rien d'utilisé : pas de malus fantômes
    d = dates[0];
  }
  for (let i = 0; d < aujourdhui && i < 90; i++, d = decaler(d, 1)) await cloturer(d);
}

/* ---------- Rendu : ACCUEIL ---------- */
function afficherScore(sel, n) { const e = $(sel); e.textContent = n; e.classList.toggle('negatif', n < 0); }

function texteIndice(score, prev) {
  if (prev === null || prev === undefined || prev === 0) return { t: '—', c: '' };
  const v = (score - prev) / prev * 100;
  return { t: `${v > 0 ? '+' : ''}${v.toFixed(0)} % vs hier`, c: v >= 0 ? 'hausse' : 'baisse' };
}

async function serie(score) {
  if (cloturee && score <= 0) return 0;
  const clos = new Map((await DB.tout('day_closures')).map(c => [c.date, c.score]));
  let n = score > 0 ? 1 : 0, d = decaler(aujourdhui, -1);
  while (clos.has(d) && clos.get(d) > 0) { n++; d = decaler(d, -1); }
  return n;
}

async function rendreAccueil() {
  const c = await calculer(aujourdhui);
  const clos = await DB.obtenir('day_closures', aujourdhui);
  cloturee = !!clos;
  const score = clos ? clos.score : c.bonus;
  const prev = await DB.obtenir('day_closures', decaler(aujourdhui, -1));
  etat = { score, taux: c.taux, indice: texteIndice(score, prev && prev.score) };

  $('#date-jour').textContent = parse(aujourdhui).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  $('#etat-jour').textContent = cloturee ? 'Journée clôturée (lecture seule)' : 'Journée en cours';
  afficherScore('#score-jour', score);
  const ind = $('#indice-jour'); ind.textContent = etat.indice.t; ind.className = 'indice ' + etat.indice.c;
  $('#taux-jour').textContent = c.taux + ' %';
  etat.serie = await serie(score);
  $('#streak-jour').textContent = etat.serie;

  const off = cloturee ? 'disabled' : '';
  $('#liste-actions').innerHTML = c.detail.filter(x => x.a.type === 'standard').map(({ a, n }) => `
    <div class="action ${n ? 'fait' : ''}">
      <span class="nom">${esc(a.nom)}</span>
      <span class="pts">+${a.bonus}${a.malus ? ` · malus −${a.malus}` : ''}</span>
      <span class="compteur">×${n}</span>
      <div class="ctrl">
        <button class="moins" data-act="moins" data-id="${a.id}" ${n ? off : 'disabled'} aria-label="Retirer une validation de ${esc(a.nom)}">−</button>
        <button data-act="plus" data-id="${a.id}" ${off} aria-label="Valider ${esc(a.nom)}">+</button>
      </div>
    </div>`).join('');

  const malus = c.detail.filter(x => x.m > 0);
  $('#liste-malus').innerHTML = malus.length
    ? malus.map(({ a, m }) => `<li class="malus"><span>${esc(a.nom)}</span><b>−${m}</b></li>`).join('')
    : '<li class="vide">Aucun malus prévu : tout est validé.</li>';

  $('#liste-taches-jour').innerHTML = c.planifiees.length
    ? c.planifiees.map(t => `<li class="${t.fait ? 'fait' : ''}">
        <label><input type="checkbox" data-act="tache" data-id="${t.id}" ${t.fait ? 'checked' : ''} ${off}><span>${esc(t.titre)}</span></label>
        <button class="btn-mini" data-act="suppr-tache" data-id="${t.id}" ${off} aria-label="Supprimer">✕</button></li>`).join('')
    : '<li class="vide">Aucune tâche planifiée pour aujourd\'hui.</li>';

  $('#liste-habitudes').innerHTML = c.habitudes.length
    ? c.habitudes.map(h => `<li class="${c.cochees.has(h.id) ? 'fait' : ''}">
        <label><input type="checkbox" data-act="habitude" data-id="${h.id}" ${c.cochees.has(h.id) ? 'checked' : ''} ${off}><span>${esc(h.nom)}</span></label>
        <button class="btn-mini" data-act="suppr-habitude" data-id="${h.id}" aria-label="Supprimer l'habitude">✕</button></li>`).join('')
    : '<li class="vide">Ajoute une habitude (+5 si cochée, −10 sinon).</li>';

  const bc = $('#btn-cloturer');
  bc.disabled = cloturee; bc.textContent = cloturee ? 'Journée clôturée' : 'Clôturer la journée';
  ['#ajout-tache-jour', '#ajout-habitude', '#ajout-sommeil'].forEach(s => { $(s).disabled = cloturee; });
}

/* ---------- Rendu : NOTES & MOYENNE ---------- */
async function rendreNotes() {
  const [matieres, objectif, poids, seuil] = await Promise.all([
    DB.tout('subjects'), DB.objectif('moyenne', 15), DB.objectif('poids-cc', 40), DB.objectif('seuil-validation', 10)]);
  $('#objectif-moyenne').value = objectif; $('#poids-cc').value = poids; $('#seuil-validation').value = seuil;

  let somme = 0, credits = 0, validees = 0, evaluees = 0;
  const lignes = matieres.map(m => {
    const aCC = m.cc != null, aP = m.partiel != null;
    // Les deux notes : moyenne pondérée. Une seule note : elle sert de moyenne provisoire.
    const moy = aCC && aP ? (m.cc * poids + m.partiel * (100 - poids)) / 100 : aCC ? m.cc : aP ? m.partiel : null;
    const provisoire = aCC !== aP;
    if (moy !== null) { somme += moy * m.credits; credits += m.credits; evaluees++; if (moy >= seuil) validees++; }
    return { m, moy, provisoire };
  });
  const moy = credits ? somme / credits : null;                  // matières sans aucune note exclues
  $('#moyenne').textContent = moy === null ? '—' : moy.toFixed(2);
  const ecart = $('#ecart-objectif');
  if (moy === null) { ecart.textContent = 'Saisis au moins une note'; ecart.className = 'indice'; }
  else { const e = moy - objectif; ecart.textContent = `${e >= 0 ? '+' : ''}${e.toFixed(2)} par rapport à l'objectif (${objectif})`; ecart.className = 'indice ' + (e >= 0 ? 'hausse' : 'baisse'); }
  $('#bilan-validation').textContent = evaluees ? `${validees} matière${validees > 1 ? 's' : ''} validée${validees > 1 ? 's' : ''} sur ${evaluees}` : '';

  $('#note-matiere').innerHTML = matieres.map(m => `<option value="${m.id}">${esc(m.nom)}</option>`).join('') || '<option value="">Aucune matière</option>';
  $('#liste-matieres').innerHTML = matieres.length ? `<h2>Matières</h2><ul class="liste">${lignes.map(({ m, moy, provisoire }) => {
    const note = (v, act) => v != null ? `${v}/20 <a href="#" class="lien" data-act="${act}" data-id="${m.id}" aria-label="Effacer cette note">✕</a>` : '—';
    const badge = moy === null ? '<span class="badge att">En attente</span>'
      : moy >= seuil ? '<span class="badge ok">Validée</span>' : '<span class="badge ko">Non validée</span>';
    return `<li><div><b>${esc(m.nom)}</b> <span class="sous">${m.credits} crédits</span>
      <span class="sous">CC : ${note(m.cc, 'suppr-cc')} · Partiel : ${note(m.partiel, 'suppr-partiel')}</span>
      <span class="sous">Moyenne de la matière : <b>${moy === null ? '—' : moy.toFixed(2)}</b>${provisoire ? ` <i>(provisoire : il manque ${m.cc == null ? 'le CC' : 'le partiel'})</i>` : ''}</span></div>
      <div>${badge}<button class="btn-mini" data-act="suppr-matiere" data-id="${m.id}" aria-label="Supprimer la matière">✕</button></div></li>`;
  }).join('')}</ul>` : '';
}

/* ---------- Rendu : TRAVAIL ---------- */
async function rendreTravail() {
  const taches = await DB.tout('tasks');
  const item = (t, extra = '') => `<li class="${t.fait ? 'fait' : ''}">
    <label><input type="checkbox" data-act="tache" data-id="${t.id}" ${t.fait ? 'checked' : ''}><span>${esc(t.titre)}${extra}</span></label>
    <button class="btn-mini" data-act="suppr-tache" data-id="${t.id}" aria-label="Supprimer">✕</button></li>`;
  $$('.quad').forEach(q => {
    q.querySelector('ul').innerHTML = taches.filter(t => t.type === 'eisen' && t.quadrant === q.dataset.q).map(t => item(t)).join('')
      || '<li class="vide">Vide</li>';
  });
  const todo = taches.filter(t => t.type === 'todo').sort((a, b) => (a.date || '9').localeCompare(b.date || '9'));
  $('#liste-todo').innerHTML = todo.map(t => {
    const retard = t.date && t.date < aujourdhui && !t.fait;
    return item(t, t.date ? `<span class="sous">${parse(t.date).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}${retard ? ' (en retard)' : ''}</span>` : '')
      .replace('<li class="', `<li class="${retard ? 'retard ' : ''}`);
  }).join('') || '<li class="vide">Aucune tâche.</li>';
}

/* Pomodoro */
const pomo = { phase: 'travail', restant: 1500, fin: 0, timer: null };
const lirePomo = () => DB.objectif('pomodoro', { travail: 25, repos: 5 });
function majPomo() {
  const m = Math.floor(pomo.restant / 60), s = pomo.restant % 60;
  $('#pomodoro-temps').textContent = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  $('#pomodoro-phase').textContent = pomo.phase === 'travail' ? 'Travail' : 'Pause';
}
async function majCompteurPomo() {
  const n = await DB.objectif('pomo-' + aujourdhui, 0);
  $('#pomodoro-compteur').textContent = `${n} session${n > 1 ? 's' : ''} aujourd'hui`;
}
function arreterPomo() { clearInterval(pomo.timer); pomo.timer = null; }
async function tickPomo() {
  pomo.restant = Math.max(0, Math.round((pomo.fin - Date.now()) / 1000));
  majPomo();
  if (pomo.restant > 0) return;
  arreterPomo();
  const p = await lirePomo();
  if (pomo.phase === 'travail') {
    await DB.definirObjectif('pomo-' + aujourdhui, (await DB.objectif('pomo-' + aujourdhui, 0)) + 1);
    pomo.phase = 'repos'; pomo.restant = p.repos * 60;
  } else { pomo.phase = 'travail'; pomo.restant = p.travail * 60; }
  if (navigator.vibrate) navigator.vibrate([300, 150, 300]);
  majPomo(); majCompteurPomo();
}
async function reinitPomo() {
  arreterPomo();
  const p = await lirePomo();
  $('#pomo-travail').value = p.travail; $('#pomo-repos').value = p.repos;
  pomo.phase = 'travail'; pomo.restant = p.travail * 60; majPomo(); majCompteurPomo();
}

/* ---------- Rendu : ÉVOLUTION ---------- */
async function rendreEvolution() {
  $('#evo-score').textContent = etat.score;
  $('#evo-indice').textContent = etat.indice ? etat.indice.t.replace(' vs hier', '') : '—';
  $('#evo-taux').textContent = (etat.taux || 0) + ' %';
  $('#evo-streak').textContent = etat.serie || 0;
  $$('.periode').forEach(b => { const on = +b.dataset.jours === periode; b.classList.toggle('actif', on); b.classList.toggle('clair', !on); });

  const clos = await DB.tout('day_closures');
  const map = new Map(clos.map(c => [c.date, c.score]));
  const points = [];
  for (let i = periode - 1; i >= 0; i--) {
    const d = decaler(aujourdhui, -i);
    if (d === aujourdhui) points.push({ date: d, score: etat.score });
    else if (map.has(d)) points.push({ date: d, score: map.get(d) });
  }
  dessiner(points);
  $('#historique-jours').innerHTML = clos.sort((a, b) => b.date.localeCompare(a.date)).map(c => `
    <li><div>${parse(c.date).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })}
      <span class="sous">bonus +${c.bonus} · malus −${c.malus} · réussite ${c.taux} %</span></div>
      <b style="color:var(${c.score >= 0 ? '--vert' : '--alerte'})">${signe(c.score)}</b></li>`).join('')
    || '<li class="vide">Aucune journée clôturée pour l\'instant.</li>';
}

/** Courbe simple en canvas (sans librairie). */
function dessiner(points) {
  const cv = $('#courbe'), g = cv.getContext('2d'), W = cv.width, H = cv.height, P = 40;
  const css = getComputedStyle(document.documentElement);
  const col = n => css.getPropertyValue(n).trim();
  g.clearRect(0, 0, W, H);
  g.font = '16px system-ui'; g.fillStyle = col('--doux'); g.strokeStyle = col('--trait');
  if (points.length < 2) { g.fillText('La courbe apparaît après 2 jours de données.', P, H / 2); return; }
  const vals = points.map(p => p.score);
  const min = Math.min(0, ...vals), max = Math.max(1, ...vals);
  const X = i => P + i * (W - 2 * P) / (points.length - 1);
  const Y = v => H - P - (v - min) / (max - min) * (H - 2 * P);
  g.beginPath(); g.moveTo(P, Y(0)); g.lineTo(W - P, Y(0)); g.stroke();          // ligne du zéro
  g.fillText('0', 8, Y(0) + 5); g.fillText(max, 8, Y(max) + 5);
  if (min < 0) g.fillText(min, 8, Y(min) + 5);
  g.strokeStyle = col('--accent'); g.lineWidth = 3; g.beginPath();
  points.forEach((p, i) => i ? g.lineTo(X(i), Y(p.score)) : g.moveTo(X(i), Y(p.score)));
  g.stroke();
  points.forEach((p, i) => { g.fillStyle = p.score >= 0 ? col('--accent') : col('--alerte'); g.beginPath(); g.arc(X(i), Y(p.score), 5, 0, 7); g.fill(); });
  g.fillStyle = col('--doux');
  g.fillText(points[0].date.slice(5), P, H - 10);
  g.fillText(points[points.length - 1].date.slice(5), W - P - 44, H - 10);
}

/* ---------- Rendu : SOMMEIL ---------- */
async function rendreSommeil() {
  const [entrees, objectif] = await Promise.all([DB.tout('sleep_entries'), DB.objectif('sommeil', 8)]);
  entrees.sort((a, b) => b.date.localeCompare(a.date));
  $('#objectif-sommeil').value = objectif;
  $('#sommeil-duree').textContent = entrees.length ? duree(entrees[0].duree) : '—';
  const r = entrees.slice(0, 7).map(e => { const m = minutes(e.coucher); return m < 720 ? m + 1440 : m; });
  let txt = 'Pas assez de données pour la régularité';
  if (r.length >= 2) {
    const moy = r.reduce((a, b) => a + b) / r.length;
    const ecart = Math.round(Math.sqrt(r.reduce((s, v) => s + (v - moy) ** 2, 0) / r.length));
    txt = `Régularité : écart de ${ecart} min sur l'heure de coucher (${ecart <= 30 ? 'très régulier' : ecart <= 60 ? 'assez régulier' : 'irrégulier'})`;
  }
  $('#sommeil-regularite').textContent = txt;
  $('#historique-sommeil').innerHTML = entrees.map(e => `
    <li><div>${parse(e.date).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })}
      <span class="sous">${e.coucher} → ${e.lever}${avant23h(e.coucher) ? ' · avant 23h ✓' : ' · après 23h'}</span></div>
      <b style="color:var(${e.duree >= objectif * 60 ? '--vert' : '--alerte'})">${duree(e.duree)}</b></li>`).join('')
    || '<li class="vide">Aucune nuit enregistrée.</li>';
}

async function toutRendre() {
  await rendreAccueil();
  await Promise.all([rendreNotes(), rendreTravail(), rendreEvolution(), rendreSommeil()]);
}

/* ---------- Actions de l'utilisateur ---------- */
const texte = id => { const e = $(id); const v = e.value.trim(); return v; };
const vider = id => { $(id).value = ''; };

document.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]');
  if (!b || b.matches('input')) return;
  e.preventDefault();
  const id = b.dataset.id, act = b.dataset.act;
  if (cloturee && ['plus', 'moins'].includes(act)) return;      // journée verrouillée
  if (act === 'plus') await DB.ajouter('action_logs', { date: aujourdhui, actionId: id, heure: new Date().toISOString() });
  else if (act === 'moins') {
    const l = (await DB.parIndex('action_logs', 'date', aujourdhui)).filter(x => x.actionId === id).pop();
    if (l) await DB.supprimer('action_logs', l.id);
  } else if (act === 'suppr-tache') await DB.supprimer('tasks', +id);
  else if (act === 'suppr-habitude') {
    await DB.supprimer('habits', +id);
    for (const l of await DB.parIndex('habit_logs', 'habitId', +id)) await DB.supprimer('habit_logs', l.id);
  } else if (act === 'suppr-cc' || act === 'suppr-partiel') {
    const m = await DB.obtenir('subjects', +id); m[act === 'suppr-cc' ? 'cc' : 'partiel'] = null; await DB.mettre('subjects', m);
  }
  else if (act === 'suppr-matiere') {
    await DB.supprimer('subjects', +id);
    for (const n of await DB.parIndex('grades', 'subjectId', +id)) await DB.supprimer('grades', n.id);
  }
  await toutRendre();
});

document.addEventListener('change', async e => {
  const i = e.target.closest('input[data-act]');
  if (!i) return;
  const id = +i.dataset.id;
  if (i.dataset.act === 'tache') {
    const t = await DB.obtenir('tasks', id);
    const verrou = cloturee && t.date === aujourdhui;
    if (verrou) { i.checked = !i.checked; return; }
    t.fait = i.checked; await DB.mettre('tasks', t);
  } else if (i.dataset.act === 'habitude') {
    if (cloturee) { i.checked = !i.checked; return; }
    const ex = (await DB.parIndex('habit_logs', 'date', aujourdhui)).find(l => l.habitId === id);
    if (ex) await DB.supprimer('habit_logs', ex.id); else await DB.ajouter('habit_logs', { date: aujourdhui, habitId: id });
  }
  await toutRendre();
});

const clic = (sel, fn) => $(sel).addEventListener('click', async () => { await fn(); await toutRendre(); });

clic('#ajout-tache-jour', async () => {
  const t = texte('#saisie-tache-jour'); if (!t || cloturee) return;
  await DB.ajouter('tasks', { titre: t, type: 'jour', date: aujourdhui, fait: false }); vider('#saisie-tache-jour');
});
clic('#ajout-habitude', async () => {
  const t = texte('#saisie-habitude'); if (!t) return;
  await DB.ajouter('habits', { nom: t }); vider('#saisie-habitude');
});
clic('#btn-cloturer', async () => {
  if (cloturee || !confirm('Clôturer la journée ? Les malus seront appliqués et la journée sera verrouillée.')) return;
  await cloturer(aujourdhui);
});
clic('#ajout-matiere', async () => {
  const nom = texte('#matiere-nom'), cr = parseFloat($('#matiere-credits').value);
  if (!nom || !(cr > 0)) return alert('Indique un nom et un nombre de crédits supérieur à 0.');
  await DB.ajouter('subjects', { nom, credits: cr }); vider('#matiere-nom'); vider('#matiere-credits');
});
clic('#ajout-note', async () => {
  const id = +$('#note-matiere').value;
  const lire = s => { const v = $(s).value.trim(); return v === '' ? undefined : parseFloat(v); };
  const cc = lire('#note-cc'), p = lire('#note-partiel');
  if (!id || (cc === undefined && p === undefined)) return alert('Choisis une matière et saisis au moins une note.');
  if ([cc, p].some(v => v !== undefined && !(v >= 0 && v <= 20))) return alert('Chaque note doit être entre 0 et 20.');
  const m = await DB.obtenir('subjects', id);
  if (cc !== undefined) m.cc = cc;
  if (p !== undefined) m.partiel = p;
  await DB.mettre('subjects', m); vider('#note-cc'); vider('#note-partiel');
});
clic('#ajout-eisen', async () => {
  const t = texte('#eisen-titre'); if (!t) return;
  await DB.ajouter('tasks', { titre: t, type: 'eisen', quadrant: $('#eisen-quadrant').value, fait: false, date: null }); vider('#eisen-titre');
});
clic('#ajout-todo', async () => {
  const t = texte('#todo-titre'); if (!t) return;
  await DB.ajouter('tasks', { titre: t, type: 'todo', date: $('#todo-echeance').value || null, fait: false });
  vider('#todo-titre'); vider('#todo-echeance');
});
clic('#ajout-sommeil', async () => {
  const c = $('#sommeil-coucher').value, l = $('#sommeil-lever').value;
  if (!c || !l || cloturee) return alert(cloturee ? 'La journée est clôturée.' : 'Renseigne l\'heure de coucher et de lever.');
  let d = minutes(l) - minutes(c); if (d <= 0) d += 1440;
  await DB.mettre('sleep_entries', { date: aujourdhui, coucher: c, lever: l, duree: d });
});

$('#objectif-moyenne').addEventListener('change', async e => { await DB.definirObjectif('moyenne', parseFloat(e.target.value) || 15); rendreNotes(); });
const nombre = (v, defaut) => isNaN(parseFloat(v)) ? defaut : parseFloat(v);
$('#poids-cc').addEventListener('change', async e => { await DB.definirObjectif('poids-cc', Math.min(100, Math.max(0, nombre(e.target.value, 40)))); rendreNotes(); });
$('#seuil-validation').addEventListener('change', async e => { await DB.definirObjectif('seuil-validation', Math.min(20, Math.max(0, nombre(e.target.value, 10)))); rendreNotes(); });
$('#objectif-sommeil').addEventListener('change', async e => { await DB.definirObjectif('sommeil', parseFloat(e.target.value) || 8); rendreSommeil(); });
['#pomo-travail', '#pomo-repos'].forEach(s => $(s).addEventListener('change', async () => {
  await DB.definirObjectif('pomodoro', { travail: Math.max(1, +$('#pomo-travail').value || 25), repos: Math.max(1, +$('#pomo-repos').value || 5) });
  if (!pomo.timer) reinitPomo();
}));
$('#pomo-demarrer').addEventListener('click', () => { if (pomo.timer) return; pomo.fin = Date.now() + pomo.restant * 1000; pomo.timer = setInterval(tickPomo, 500); });
$('#pomo-pause').addEventListener('click', () => { if (pomo.timer) { tickPomo(); arreterPomo(); } });
$('#pomo-reset').addEventListener('click', reinitPomo);

$$('.periode').forEach(b => b.addEventListener('click', () => { periode = +b.dataset.jours; rendreEvolution(); }));
$$('.onglet').forEach(o => o.addEventListener('click', () => {
  $$('.onglet').forEach(x => x.classList.toggle('actif', x === o));
  $$('.vue').forEach(v => v.classList.toggle('actif', v.id === 'vue-' + o.dataset.vue));
  window.scrollTo(0, 0);
}));

/* ---------- Réglages : export / import ---------- */
$('#btn-reglages').addEventListener('click', () => $('#dlg-reglages').showModal());
$('#btn-fermer').addEventListener('click', () => $('#dlg-reglages').close());
$('#btn-export').addEventListener('click', async () => {
  const blob = new Blob([await DB.exporter()], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `cockpit-sauvegarde-${aujourdhui}.json`; a.click();
  URL.revokeObjectURL(a.href);
  $('#msg-reglages').textContent = 'Sauvegarde téléchargée.';
});
$('#fichier-import').addEventListener('change', async e => {
  const f = e.target.files[0]; if (!f) return;
  if (!confirm('Importer remplacera toutes les données actuelles. Continuer ?')) { e.target.value = ''; return; }
  try { await DB.importer(await f.text()); location.reload(); }
  catch (err) { $('#msg-reglages').textContent = 'Import impossible : ' + err.message; }
});

/* ---------- Démarrage ---------- */
async function demarrer() {
  await DB.ouvrir();
  actions = await DB.tout('actions');
  await rattrapage();
  await reinitPomo();
  await toutRendre();
  // Passage à minuit : clôture automatique de la veille
  setInterval(async () => {
    if (DB.dateLocale() === aujourdhui) return;
    aujourdhui = DB.dateLocale(); await rattrapage(); await toutRendre();
  }, 30000);
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('service-worker.js');
}
demarrer().catch(err => { document.body.insertAdjacentHTML('afterbegin', `<p style="padding:16px;color:#ff8a3d">Erreur : ${esc(err.message)}</p>`); });
})();
