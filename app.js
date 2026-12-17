/* Captures : l'app (lecture seule en V1)
 * Elle lit les captures et les listes au « comptoir » Apps Script.
 * L'adresse du comptoir et le code secret sont saisis une fois et gardés
 * dans ce téléphone (localStorage). Ils ne sont jamais écrits dans ce code.
 */
(function () {
  'use strict';

  const CLE_CONFIG = 'captures.config';
  const CLE_DONNEES = 'captures.donnees';
  const app = document.getElementById('app');

  let config = lire(CLE_CONFIG);
  let donnees = lire(CLE_DONNEES); // { captures, dossiers, themes, at }
  if (donnees && donnees.captures) donnees.captures = donnees.captures.filter(c => c.Fichier || c.Nom || c['Lien image']);
  let chargement = false;
  let erreurChargement = '';
  let precedent = '#/';
  const defilements = {};

  /* ---------- Petits outils ---------- */

  function lire(cle) { try { return JSON.parse(localStorage.getItem(cle)); } catch (e) { return null; } }
  function ecrire(cle, v) { try { localStorage.setItem(cle, JSON.stringify(v)); } catch (e) { /* stockage plein : tant pis */ } }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function sansAccent(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’']/g, "'").toLowerCase(); }
  function memeDossier(a, b) { return sansAccent(a).trim() === sansAccent(b).trim(); }
  function prixTexte(p) {
    if (p === '' || p == null) return '';
    const s = String(p).trim();
    return /€/.test(s) ? s : s.replace('.', ',') + ' €';
  }
  function dateCourte(iso) {
    const d = new Date(iso);
    return isNaN(d) ? '' : d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  }
  function estRecente(iso) { const d = new Date(iso); return !isNaN(d) && (Date.now() - d) < 7 * 864e5; }
  function themesDe(c) { return String(c.Theme || '').split(',').map(t => t.trim()).filter(t => t && t !== 'Aucun'); }
  function estPhare(c) { return c.Phare === true || String(c.Phare).toUpperCase() === 'TRUE'; }
  function idDe(c) { return c.Fichier || c['Lien image'] || c.Date; }
  function lienHttp(u) { return /^https?:\/\//i.test(String(u || '').trim()) ? String(u).trim() : ''; }
  function pluriel(n, mot) { return n + ' ' + mot + (n > 1 ? 's' : ''); }

  const ICONES = {
    retour: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#16161A" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
    fermer: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#16161A" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    loupe: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2D5BE3" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
    maison: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/></svg>',
    dossiers: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/></svg>',
    loupeMenu: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
    tableur: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="2.5"/><path d="M4 10h16M4 15h16M10 10v10"/></svg>',
    lien: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>'
  };
  function image(c, alt) {
    const src = lienHttp(c['Lien image']);
    return src ? '<img src="' + esc(src) + '" alt="' + esc(alt || '') + '" loading="lazy" decoding="async">' : '';
  }

  /* ---------- Parler au comptoir ---------- */

  async function appel(action) {
    // Envoi en texte simple : le navigateur ne bloque pas (règle CORS).
    const rep = await fetch(config.url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: action, code: config.code })
    });
    const j = await rep.json();
    if (!j.ok) throw new Error(j.erreur || 'Réponse inattendue du comptoir');
    return j;
  }

  async function charger() {
    if (!config || chargement) return;
    chargement = true;
    erreurChargement = '';
    try {
      const [l, s] = await Promise.all([appel('lister'), appel('listes')]);
      donnees = {
        // Les cases à cocher « Phare » créent des lignes vides jusqu'à 1000 : on ne garde que les vraies captures.
        captures: (l.captures || []).filter(c => c.Fichier || c.Nom || c['Lien image']),
        dossiers: s.dossiers || [],
        themes: (s.themes || []).filter(t => t !== 'Aucun'),
        at: Date.now()
      };
      ecrire(CLE_DONNEES, donnees);
    } catch (e) {
      erreurChargement = String(e.message || e);
    }
    chargement = false;
    const r = route();
    if (r.nom === 'reglages') return;           // ne pas effacer un formulaire en cours
    if (r.nom === 'recherche' && document.getElementById('q')) { majPastillesRech(); majResultats(); return; }
    afficher(true);
  }

  /* ---------- Navigation ---------- */

  function route() {
    const h = location.hash || '#/';
    const [chemin, requete] = h.slice(1).split('?');
    const morceaux = chemin.split('/').filter(Boolean).map(decodeURIComponent);
    const params = new URLSearchParams(requete || '');
    return { nom: morceaux[0] || 'accueil', arg: morceaux[1] || '', params: params, hash: h };
  }
  function aller(h) { location.hash = h; }

  window.addEventListener('hashchange', function (e) {
    const avant = e.oldURL ? e.oldURL.split('#')[1] : '';
    if (avant !== undefined && !/^\/fiche\//.test(avant || '')) precedent = '#' + (avant || '/');
    afficher();
  });
  window.addEventListener('scroll', function () { defilements[location.hash || '#/'] = window.scrollY; }, { passive: true });
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') charger(); });

  // Un seul écouteur pour tous les boutons : data-aller="#/..." ou data-action="..."
  app.addEventListener('click', function (e) {
    const el = e.target.closest('[data-aller],[data-action]');
    if (!el) return;
    if (el.dataset.aller) { aller(el.dataset.aller); return; }
    const a = el.dataset.action;
    if (a === 'fermer-fiche') aller(precedent || '#/');
    if (a === 'theme') { filtreTheme = filtreTheme === el.dataset.v ? '' : el.dataset.v; majFiltreDossier(); }
    if (a === 'theme-rech') { themeRech = themeRech === el.dataset.v ? '' : el.dataset.v; majPastillesRech(); majResultats(); }
    if (a === 'recharger') charger();
    if (a === 'ouvrir-dossiers') document.getElementById('panneau').hidden = false;
    if (a === 'fermer-panneau' && e.target === el) document.getElementById('panneau').hidden = true;
  });

  /* ---------- Écrans ---------- */

  let filtreTheme = '';
  let themeRech = '';
  let dossierCourant = '';

  function afficher(garderDefilement) {
    if (!config) { app.innerHTML = ecranReglages(); brancherReglages(); return; }
    const r = route();
    const y = garderDefilement ? window.scrollY : (defilements[r.hash] || 0);
    if (r.nom === 'reglages') { app.innerHTML = ecranReglages(); brancherReglages(); return; }
    if (!donnees) { app.innerHTML = ecranAttente(); return; }
    if (r.nom === 'dossier') app.innerHTML = ecranDossier(r.arg);
    else if (r.nom === 'fiche') app.innerHTML = ecranFiche(r.arg);
    else if (r.nom === 'recherche') { app.innerHTML = ecranRecherche(r.params.get('theme') || ''); brancherRecherche(); }
    else app.innerHTML = ecranAccueil();
    app.insertAdjacentHTML('beforeend', menu(r.nom));
    window.scrollTo(0, r.nom === 'fiche' ? 0 : y);
  }

  function bandeauErreur() {
    if (!erreurChargement) return '';
    return '<p class="erreur">Impossible de mettre à jour : ' + esc(erreurChargement) +
      ' <button class="discret" data-action="recharger" style="text-decoration:underline">Réessayer</button></p>';
  }

  function ecranAttente() {
    return '<main class="ecran"><div class="entete"><div class="vide44"></div><h1>Captures</h1><div class="vide44"></div></div>' +
      (erreurChargement ? bandeauErreur() + '<a class="lien-bas" href="#/reglages">Vérifier l’adresse et le code</a>' : '<p class="discret" style="text-align:center">Chargement de tes captures…</p>') +
      '</main>';
  }

  function capturesDu(dossier) { return donnees.captures.filter(c => memeDossier(c.Dossier, dossier)); }

  function ecranAccueil() {
    const tuiles = donnees.dossiers.map(function (d) {
      const its = capturesDu(d);
      const phare = its.find(estPhare) || its[0];
      const autres = its.filter(c => c !== phare);
      const pile = [phare, autres[0], autres[1]];
      const cartes = [3, 2, 1].map(i => '<div class="c c' + i + '">' + (pile[i - 1] ? image(pile[i - 1], '') : '') + '</div>').join('');
      const nouv = its.filter(c => estRecente(c.Date)).length;
      const info = pluriel(its.length, 'capture') + (nouv ? ' · +' + nouv + ' cette semaine' : '');
      return '<button class="tuile" data-aller="#/dossier/' + esc(encodeURIComponent(d)) + '">' +
        '<div class="pile" aria-hidden="true">' + cartes + '</div>' +
        '<div><div class="nom">' + esc(d) + '</div><div class="info">' + esc(info) + '</div></div></button>';
    }).join('');
    const themes = donnees.themes.map(t =>
      '<button class="pastille" data-aller="#/recherche?theme=' + esc(encodeURIComponent(t)) + '">' + esc(t) + '</button>').join('');
    return '<main class="ecran">' +
      '<div class="entete"><div class="vide44"></div><h1>Captures</h1><div class="compteur">' + donnees.captures.length + '</div></div>' +
      bandeauErreur() +
      '<div class="tuiles">' + tuiles + '</div>' +
      (themes ? '<h2>Thèmes</h2><div class="pastilles">' + themes + '</div>' : '') +
      '<a class="lien-bas" href="#/reglages">Réglages</a>' +
      '</main>';
  }

  // Menu en bas de tous les écrans + panneau « Dossiers »
  function menu(nom) {
    const actif = n => nom === n ? ' on' : '';
    const dossiers = donnees.dossiers.map(d =>
      '<button class="ligne-dossier" data-aller="#/dossier/' + esc(encodeURIComponent(d)) + '"><span>' + esc(d) + '</span><span class="discret">' + capturesDu(d).length + '</span></button>').join('');
    return '<nav class="menu" aria-label="Menu">' +
      '<button class="m' + actif('accueil') + '" data-aller="#/">' + ICONES.maison + '<span>Accueil</span></button>' +
      '<button class="m' + actif('dossier') + '" data-action="ouvrir-dossiers">' + ICONES.dossiers + '<span>Dossiers</span></button>' +
      '<button class="m' + actif('recherche') + '" data-aller="#/recherche">' + ICONES.loupeMenu + '<span>Rechercher</span></button>' +
      (lienHttp(config.sheet) ? '<a class="m" href="' + esc(config.sheet) + '" target="_blank" rel="noopener">' + ICONES.tableur + '<span>Sheet</span></a>' : '') +
      '</nav>' +
      '<div class="panneau-fond" id="panneau" data-action="fermer-panneau" hidden><div class="panneau" role="dialog" aria-label="Dossiers">' +
      '<div class="etiquette" style="margin:0 4px 8px">Dossiers</div>' + dossiers + '</div></div>';
  }

  function vignette(c) {
    return '<button class="vignette" data-aller="#/fiche/' + esc(encodeURIComponent(idDe(c))) + '">' +
      '<div class="img">' + image(c, c.Nom) + '</div>' +
      '<div class="nom">' + esc(c.Nom || 'Sans nom') + '</div>' +
      (prixTexte(c.Prix) ? '<div class="prix">' + esc(prixTexte(c.Prix)) + '</div>' : '') + '</button>';
  }

  function ecranDossier(nom) {
    if (dossierCourant !== nom) { dossierCourant = nom; filtreTheme = ''; }
    const its = capturesDu(nom);
    return '<main class="ecran">' +
      '<div class="entete"><button class="rond" data-aller="#/" aria-label="Retour">' + ICONES.retour + '</button>' +
      '<h1>' + esc(nom) + '</h1><div class="compteur">' + its.length + '</div></div>' +
      '<div class="pastilles defile" id="filtres">' + pastillesDossier(its) + '</div>' +
      '<div id="contenu-dossier">' + contenuDossier(its) + '</div></main>';
  }
  function pastillesDossier(its) {
    const themes = Array.from(new Set(its.flatMap(themesDe))).sort((a, b) => sansAccent(a).localeCompare(sansAccent(b)));
    return ['<button class="pastille' + (filtreTheme ? '' : ' on') + '" data-action="theme" data-v="">Tous</button>']
      .concat(themes.map(t => '<button class="pastille' + (filtreTheme === t ? ' on' : '') + '" data-action="theme" data-v="' + esc(t) + '">' + esc(t) + '</button>'))
      .join('');
  }
  function contenuDossier(its) {
    const vis = its.filter(c => !filtreTheme || themesDe(c).includes(filtreTheme));
    if (!vis.length) return '<p class="discret">' + (its.length ? 'Aucune capture avec ce thème ici.' : 'Pas encore de capture dans ce dossier.') + '</p>';
    const groupes = [['Cette semaine', vis.filter(c => estRecente(c.Date))], ['Plus tôt', vis.filter(c => !estRecente(c.Date))]];
    return groupes.filter(g => g[1].length).map(g =>
      '<section class="groupe"><h2>' + g[0] + '</h2><div class="grille">' + g[1].map(vignette).join('') + '</div></section>').join('');
  }
  function majFiltreDossier() {
    const its = capturesDu(dossierCourant);
    document.getElementById('filtres').innerHTML = pastillesDossier(its);
    document.getElementById('contenu-dossier').innerHTML = contenuDossier(its);
  }

  function ecranFiche(id) {
    const c = donnees.captures.find(x => String(idDe(x)) === id);
    if (!c) return '<main class="ecran"><div class="entete"><button class="rond" data-action="fermer-fiche" aria-label="Fermer">' + ICONES.fermer +
      '</button><h1>Introuvable</h1><div class="vide44"></div></div><p class="discret">Cette capture n’existe plus.</p></main>';
    const lien = lienHttp(c['Lien source']);
    const themes = themesDe(c).map(t => '<button class="pastille douce" data-aller="#/recherche?theme=' + esc(encodeURIComponent(t)) + '">' + esc(t) + '</button>').join('');
    return '<main class="ecran">' +
      '<div class="entete"><button class="rond" data-action="fermer-fiche" aria-label="Fermer">' + ICONES.fermer + '</button>' +
      '<div class="fiche-titre"><div class="t">' + esc(c.Nom || 'Sans nom') + '</div><div class="s">' + esc(c.Dossier) + ' · ' + esc(dateCourte(c.Date)) + '</div></div>' +
      '<div class="vide44"></div></div>' +
      '<div class="grande-image">' + image(c, c.Nom) + '</div>' +
      '<div class="carte">' +
        '<div class="ligne-nom"><div class="n">' + esc(c.Nom || 'Sans nom') + '</div>' + (prixTexte(c.Prix) ? '<div class="p">' + esc(prixTexte(c.Prix)) + '</div>' : '') + '</div>' +
        (themes ? '<div class="pastilles">' + themes + '</div>' : '') +
        '<div><div class="etiquette">Note</div><div class="texte">' + esc(c.Note || 'Pas de note.') + '</div></div>' +
        (c.Legende ? '<div><div class="etiquette">Légende</div><div class="texte">' + esc(c.Legende) + '</div></div>' : '') +
      '</div></main>' +
      (lien ? '<a class="flottant bouton-bleu au-dessus" href="' + esc(lien) + '" target="_blank" rel="noopener">' + ICONES.lien + 'Ouvrir le lien</a>' : '');
  }

  function ecranRecherche(theme) {
    themeRech = theme;
    return '<main class="ecran">' +
      '<div class="entete" style="justify-content:flex-start"><button class="rond" data-aller="#/" aria-label="Retour">' + ICONES.retour + '</button>' +
      '<label class="champ">' + ICONES.loupe + '<span style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)">Rechercher</span>' +
      '<input id="q" type="search" enterkeyhint="search" autocomplete="off" placeholder="Nom, note, thème, légende…"></label></div>' +
      '<div class="pastilles" id="pastilles-rech" style="margin-bottom:18px">' + pastillesRech() + '</div>' +
      '<div class="etiquette" id="titre-res" style="margin-bottom:10px"></div>' +
      '<div class="resultats" id="resultats"></div></main>';
  }
  function pastillesRech() {
    return donnees.themes.map(t => '<button class="pastille' + (themeRech === t ? ' on' : '') + '" data-action="theme-rech" data-v="' + esc(t) + '">' + esc(t) + '</button>').join('');
  }
  function majPastillesRech() { const el = document.getElementById('pastilles-rech'); if (el) el.innerHTML = pastillesRech(); }
  function brancherRecherche() {
    const champ = document.getElementById('q');
    champ.addEventListener('input', majResultats);
    majResultats();
    if (!themeRech) champ.focus();
  }
  function majResultats() {
    const champ = document.getElementById('q');
    if (!champ || !donnees) return;
    const q = sansAccent(champ.value.trim());
    let res = donnees.captures.filter(function (c) {
      if (themeRech && !themesDe(c).includes(themeRech)) return false;
      if (!q) return true;
      return sansAccent([c.Nom, c.Note, c.Theme, c.Legende, c.Dossier].join(' ')).includes(q);
    });
    const actif = q || themeRech;
    if (!actif) res = res.slice(0, 12);
    document.getElementById('titre-res').textContent = actif ? pluriel(res.length, 'résultat') : 'Récentes';
    document.getElementById('resultats').innerHTML = res.length ? res.map(c =>
      '<button class="resultat" data-aller="#/fiche/' + esc(encodeURIComponent(idDe(c))) + '">' +
        '<div class="mini">' + image(c, '') + '</div>' +
        '<div class="corps"><div class="t">' + esc(c.Nom || 'Sans nom') + '</div><div class="s">' + esc(c.Dossier + (themesDe(c).length ? ' · ' + themesDe(c).join(', ') : '')) + '</div></div>' +
        (prixTexte(c.Prix) ? '<div class="p">' + esc(prixTexte(c.Prix)) + '</div>' : '') + '</button>').join('')
      : '<p class="discret">Rien trouvé. Essaie un autre mot ou un autre thème.</p>';
  }

  function ecranReglages() {
    return '<main class="ecran"><div class="entete">' +
      (config ? '<button class="rond" data-aller="#/" aria-label="Retour">' + ICONES.retour + '</button>' : '<div class="vide44"></div>') +
      '<h1>Réglages</h1><div class="vide44"></div></div>' +
      '<form class="reglages" id="form-reglages">' +
      '<p class="discret">À faire une seule fois sur ce téléphone. L’adresse et le code restent ici, ils ne sont envoyés qu’à ton comptoir.</p>' +
      '<label>Adresse du comptoir (se termine par /exec)<input id="r-url" type="url" required autocomplete="off" value="' + esc(config ? config.url : '') + '"></label>' +
      '<label>Code secret<input id="r-code" type="password" required autocomplete="off" value="' + esc(config ? config.code : '') + '"></label>' +
      '<label>Lien du Google Sheet (facultatif, ajoute un bouton « Sheet » au menu)<input id="r-sheet" type="url" autocomplete="off" value="' + esc(config && config.sheet ? config.sheet : '') + '"></label>' +
      '<button class="valider" type="submit">Enregistrer</button>' +
      '<p class="erreur" id="r-erreur"></p></form></main>';
  }
  function brancherReglages() {
    document.getElementById('form-reglages').addEventListener('submit', async function (e) {
      e.preventDefault();
      const ancien = config;
      config = { url: document.getElementById('r-url').value.trim(), code: document.getElementById('r-code').value, sheet: document.getElementById('r-sheet').value.trim() };
      const err = document.getElementById('r-erreur');
      err.textContent = 'Vérification…';
      try {
        await appel('listes');
        ecrire(CLE_CONFIG, config);
        if (ancien && ancien.url !== config.url) { donnees = null; localStorage.removeItem(CLE_DONNEES); }
        aller('#/');
        afficher();
        charger();
      } catch (x) {
        config = ancien;
        err.textContent = 'Ça ne marche pas : ' + (x.message || x) + '. Vérifie l’adresse et le code.';
      }
    });
  }

  /* ---------- Démarrage ---------- */

  afficher();
  charger();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function () {});
})();
