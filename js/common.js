/* Comportements partagés par toutes les pages (navigateur). */
(function () {
  const C = window.NSCore;
  const CONFIG = window.SITE_CONFIG;
  const { escapeHtml, img } = C;

  // Une seule adresse pour Google : www.nuitsinguliere.com → nuitsinguliere.com
  if (location.hostname.startsWith("www.")) {
    location.replace(location.href.replace("//www.", "//"));
    return;
  }

  /* ---------- Provenance du visiteur ----------
   * Les liens publiés sur Instagram / dans la newsletter portent ?src=instagram
   * ou ?src=newsletter. On la mémorise pour la session : la mesure d'audience
   * montre ainsi quel canal amène des visiteurs. */
  const SRC_KEY = "ns-source";
  (function captureSource() {
    const p = new URLSearchParams(location.search);
    const src = (p.get("src") || p.get("utm_source") || "").toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 30);
    if (src) try { sessionStorage.setItem(SRC_KEY, src); } catch { /* navigation privée */ }
  })();
  function getSource() {
    try { return sessionStorage.getItem(SRC_KEY) || ""; } catch { return ""; }
  }

  /* ---------- Dates de séjour (mémorisées d'une page à l'autre) ----------
   * Choisies sur une fiche ou un guide, elles sont ajoutées à tous les liens
   * de réservation : le visiteur arrive directement sur les bons tarifs. */
  const STAY_KEY = "ns-stay";
  function getStay() {
    try { return C.cleanStay(JSON.parse(localStorage.getItem(STAY_KEY))); } catch { return null; }
  }
  function setStay(stay) {
    const s = C.cleanStay(stay);
    try { s ? localStorage.setItem(STAY_KEY, JSON.stringify(s)) : localStorage.removeItem(STAY_KEY); } catch { /* navigation privée */ }
    refreshBookLinks();
    document.dispatchEvent(new CustomEvent("stay:change", { detail: s }));
  }
  const siteLink = (h) => C.siteLink(h);
  const hotelById = (id) => window.HOTELS.find((x) => x.id === id) || (window.HOTELS_CLOSED || []).find((x) => x.id === id);
  // Liens « Réserver en direct » : site officiel de l'établissement
  function refreshBookLinks(scope = document) {
    scope.querySelectorAll("a[data-book]").forEach((a) => {
      const h = hotelById(a.dataset.book);
      if (h) a.href = C.siteLink(h);
    });
  }
  const DATE_FMT = new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short" });
  const fmtDate = (iso) => DATE_FMT.format(new Date(`${iso}T12:00:00`));
  // Formulaires « Vos dates » (fiches et guides)
  function initStayForms(scope = document) {
    scope.querySelectorAll("form[data-stay]").forEach((form) => {
      if (form.dataset.ready) return;
      form.dataset.ready = "1";
      const inp = form.elements.checkin, out = form.elements.checkout, adults = form.elements.adults;
      const note = form.querySelector("[data-stay-note]");
      const h = form.dataset.hotel ? hotelById(form.dataset.hotel) : null;
      const today = C.todayIso();
      const fill = (s) => {
        inp.min = today;
        inp.value = s && s.checkin ? s.checkin : "";
        out.value = s && s.checkout ? s.checkout : "";
        out.min = C.addDays(inp.value || today, 1);
        if (adults && s) adults.value = String(s.adults);
        if (!note) return;
        if (C.hasDates(s)) {
          const n = C.nightsOf(s);
          const est = h ? C.stayEstimate(h, n) : "";
          note.innerHTML = `<strong>${n} nuit${n > 1 ? "s" : ""}</strong> · du ${escapeHtml(fmtDate(s.checkin))} au ${escapeHtml(fmtDate(s.checkout))}` +
            (est ? `<br><span>Budget indicatif : ${escapeHtml(est)} pour 2 personnes</span>` : "");
        } else note.textContent = form.dataset.empty || "Choisissez vos dates : vous arriverez directement sur les tarifs de votre séjour.";
        form.classList.toggle("has-dates", C.hasDates(s));
      };
      form.addEventListener("change", (e) => {
        if (e.target === inp && inp.value) {
          if (inp.value < today) inp.value = today;
          if (!out.value || out.value <= inp.value) out.value = C.addDays(inp.value, 1);
        }
        if (e.target === out && out.value && inp.value && out.value <= inp.value) out.value = C.addDays(inp.value, 1);
        if (e.target === out && out.value && !inp.value) inp.value = C.addDays(out.value, -1) < today ? today : C.addDays(out.value, -1);
        setStay({ checkin: inp.value, checkout: out.value, adults: adults ? adults.value : 2 });
        if (C.hasDates(getStay())) track("Dates", { hotel: form.dataset.hotel || "" });
      });
      form.addEventListener("submit", (e) => e.preventDefault());
      const clear = form.querySelector("[data-stay-clear]");
      if (clear) clear.addEventListener("click", () => setStay({ checkin: "", checkout: "", adults: adults ? adults.value : 2 }));
      document.addEventListener("stay:change", (e) => fill(e.detail));
      fill(getStay());
    });
  }

  /* ---------- Statistiques (Plausible) ---------- */
  if (CONFIG.analytics && CONFIG.analytics.plausibleDomain) {
    const s = document.createElement("script");
    s.defer = true;
    s.dataset.domain = CONFIG.analytics.plausibleDomain;
    s.src = "https://plausible.io/js/script.outbound-links.js";
    document.head.appendChild(s);
    window.plausible = window.plausible || function () { (window.plausible.q = window.plausible.q || []).push(arguments); };
  }
  /* Mesure d'audience maison (worker/index.js → base D1 « nuits-stats ») :
   * sans cookie ni identifiant, on n'enregistre que la page vue, le site
   * d'où vient le visiteur, le type d'écran et les clics utiles. */
  const STATS_ON = /(^|\.)nuitsinguliere\.com$/.test(location.hostname) && !navigator.webdriver;
  function hit(type, extra = {}) {
    if (!STATS_ON) return;
    const body = JSON.stringify({ t: type, p: location.pathname, s: getSource() || "", w: innerWidth, ...extra });
    try {
      if (!(navigator.sendBeacon && navigator.sendBeacon("/api/hit", new Blob([body], { type: "application/json" })))) {
        fetch("/api/hit", { method: "POST", body, headers: { "Content-Type": "application/json" }, keepalive: true }).catch(() => {});
      }
    } catch { /* statistiques indisponibles : sans conséquence */ }
  }
  (function pageView() {
    let first = 0;
    try { if (!sessionStorage.getItem("ns-v")) { sessionStorage.setItem("ns-v", "1"); first = 1; } } catch { /* navigation privée */ }
    let ref = "";
    try { const r = new URL(document.referrer); if (r.hostname !== location.hostname) ref = r.hostname; } catch { /* pas de provenance */ }
    hit("vue", { r: ref, v: first });
  })();
  function track(event, props) {
    if (typeof window.plausible === "function") window.plausible(event, { props });
    hit(event, { h: (props && props.hotel) || "" });
  }
  // Tout clic sur un lien marqué data-track est compté (ex. "Réservation", hôtel = …)
  document.addEventListener("click", (e) => {
    const a = e.target.closest("[data-track]");
    if (a) track(a.dataset.track, { hotel: a.dataset.hotel || "", source: getSource() || "direct" });
  });

  /* ---------- Newsletter ----------
   * Les inscriptions sont envoyées au Worker Cloudflare du site (worker/index.js),
   * qui les enregistre dans un stockage privé (KV « NEWSLETTER »). */
  async function submitForm(form) {
    if (location.protocol === "file:") throw new Error("hors ligne");
    const data = Object.fromEntries(new FormData(form).entries());
    data.source = getSource() || "direct";
    const res = await fetch("/api/newsletter", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok || !out.ok) throw new Error(out.error || String(res.status));
    return out;
  }
  document.addEventListener("submit", async (e) => {
    const form = e.target.closest("[data-nl]");
    if (!form) return;
    e.preventDefault();
    const msg = form.querySelector(".nl-msg");
    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    msg.textContent = "";
    try {
      const out = await submitForm(form);
      form.classList.add("sent");
      try { localStorage.setItem("ns-nl", "inscrit"); } catch { /* navigation privée */ }
      msg.textContent = out.already
        ? "Vous êtes déjà inscrit·e : à bientôt ✦"
        : "Merci ! Vous êtes bien inscrit·e. À bientôt ✦";
      track("Newsletter", { source: getSource() || "direct" });
      form.reset();
    } catch (err) {
      msg.textContent = location.protocol === "file:"
        ? "Les inscriptions fonctionneront une fois le site mis en ligne."
        : err.message === "invalid_email"
          ? "Cette adresse e-mail ne semble pas valide."
          : "Oups, l'inscription a échoué. Réessayez dans un instant.";
    } finally {
      btn.disabled = false;
    }
  });

  /* ---------- Fenêtre « La lettre de Jules » ----------
   * Une carte postale : photo d'une adresse testée, timbre, cachet (en bas de l'écran sur téléphone).
   * Quand : intention de quitter la page (ordinateur), à mi-lecture, ou après 25 s
   * (9 s dès la 2e page vue) ; jamais dans les 6 premières secondes, jamais pendant
   * une saisie, jamais pour un inscrit ; fermée, elle ne revient pas avant 14 jours.
   * Test : ajouter ?popup=1 à l'adresse d'une page. */
  function initNewsletterPopup() {
    const forced = /[?&]popup=1/.test(location.search);
    if (location.protocol === "file:" && !forced) return;
    if (/studio|mentions-legales|selection|liens|compte|signature|404/.test(location.pathname)) return;
    let state = null;
    try { state = localStorage.getItem("ns-nl"); } catch { return; }
    if (!forced && (state === "inscrit" || (state && Date.now() - Number(state) < 14 * 864e5))) return;
    let views = 1;
    try { views = Number(sessionStorage.getItem("ns-pv") || 0) + 1; sessionStorage.setItem("ns-pv", String(views)); } catch { /* rien */ }
    const t0 = Date.now();
    let shown = false, timer;
    const busy = () => !!document.querySelector(".drawer:not([hidden]), .menu-sheet:not([hidden]), .surprise.open")
      || (document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName));
    const rand = (a) => a[Math.floor(Math.random() * a.length)];
    const pickHotels = () => {
      const list = (C.data().HOTELS || []).filter((h) => h.images && h.images[0]);
      const tested = list.filter(C.isTested);
      const front = rand(tested.length ? tested : list.filter(C.isCoupDeCoeur)) || list[0];
      const stamp = rand(list.filter((h) => h !== front && (C.isCoupDeCoeur(h) || C.isTested(h)))) || rand(list.filter((h) => h !== front));
      return [front, stamp];
    };
    const cleanup = () => {
      clearTimeout(timer);
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("mouseout", onLeave);
    };
    const show = () => {
      if (shown) return;
      if (!forced && Date.now() - t0 < 6000) return;
      if (busy()) { clearTimeout(timer); timer = setTimeout(show, 8000); return; }
      shown = true;
      cleanup();
      const [h, st] = pickHotels();
      const E = C.escapeHtml;
      const back = document.activeElement;
      const box = document.createElement("div");
      box.className = "nl-modal";
      box.setAttribute("role", "dialog");
      box.setAttribute("aria-modal", "true");
      box.setAttribute("aria-labelledby", "nl-modal-title");
      box.innerHTML = `
        <div class="pc">
          <button type="button" class="nl-modal-close" aria-label="Fermer">×</button>
          ${h ? `<figure class="pc-photo">
            <img src="${C.img(h.images[0], 900)}" alt="${E(h.name)}" decoding="async">
            <figcaption>${E(h.city)}, ${E(h.name)}</figcaption>
          </figure>` : ""}
          ${st ? `<span class="pc-stamp" aria-hidden="true"><img src="${C.img(st.images[0], 400)}" alt=""></span>` : ""}
          <span class="pc-mark" aria-hidden="true">Nuits<br>Singulières<br>· ${new Date().getFullYear()} ·</span>
          <div class="pc-back">
            <div class="pc-content">
              <p class="nl-modal-kicker">Une carte postale par mois</p>
              <h3 id="nl-modal-title">Chaque mois, je vous écris d'un endroit hors du commun.</h3>
              <p class="pc-msg">Un lieu qui m'a marqué, la chambre à demander, et les nouvelles adresses du mois. <span class="pc-sign">— Jules</span></p>
              ${C.newsletterForm("fenetre", "nl-form-pop")}
              <button type="button" class="nl-modal-later">Non merci</button>
            </div>
          </div>
        </div>`;
      const submit = box.querySelector('button[type="submit"]');
      if (submit) submit.textContent = "Recevoir ma carte postale";
      document.body.appendChild(box);
      document.documentElement.classList.add("nl-lock");
      requestAnimationFrame(() => box.classList.add("open"));
      track("Fenêtre lettre", { source: getSource() || "direct" });
      if (matchMedia("(hover: hover) and (pointer: fine)").matches) box.querySelector('input[type="email"]').focus({ preventScroll: true });
      const close = () => {
        try { if (localStorage.getItem("ns-nl") !== "inscrit") localStorage.setItem("ns-nl", String(Date.now())); } catch { /* rien */ }
        document.removeEventListener("keydown", onKey);
        document.documentElement.classList.remove("nl-lock");
        box.classList.remove("open");
        setTimeout(() => box.remove(), 400);
        if (back && back.focus) back.focus({ preventScroll: true });
      };
      const onKey = (e) => { if (e.key === "Escape") close(); };
      document.addEventListener("keydown", onKey);
      box.addEventListener("click", (e) => { if (e.target === box) close(); });
      box.querySelector(".nl-modal-close").addEventListener("click", close);
      box.querySelector(".nl-modal-later").addEventListener("click", close);
      // Après l'inscription : remerciement et une première idée de lecture
      const form = box.querySelector("form");
      form.addEventListener("submit", () => {
        let n = 0;
        const wait = setInterval(() => {
          n++;
          if (form.classList.contains("sent")) {
            clearInterval(wait);
            box.querySelector(".pc-content").innerHTML = `
              <div class="nl-modal-thanks" role="status">
                <p class="nl-modal-kicker">C'est noté ✦</p>
                <h3 id="nl-modal-title">Merci ! Votre première carte arrive le mois prochain.</h3>
                <p class="pc-msg">En attendant, voici les adresses qui me marquent en ce moment. <span class="pc-sign">— Jules</span></p>
                <a class="btn btn-primary" href="${C.page("guides/coups-de-coeur-de-jules.html")}">Voir mon coup de cœur du moment</a>
                <button type="button" class="nl-modal-later">Fermer</button>
              </div>`;
            box.querySelector(".nl-modal-thanks .nl-modal-later").addEventListener("click", close);
          } else if (n > 40) clearInterval(wait);
        }, 250);
      });
    };
    const onScroll = () => {
      const max = document.documentElement.scrollHeight - innerHeight;
      if (max > 600 && scrollY / max > 0.5) show();
    };
    const onLeave = (e) => { if (!e.relatedTarget && e.clientY <= 0) show(); };
    timer = setTimeout(show, forced ? 300 : views >= 2 ? 9000 : 25000);
    window.addEventListener("scroll", onScroll, { passive: true });
    if (matchMedia("(hover: hover) and (pointer: fine)").matches) document.addEventListener("mouseout", onLeave);
  }

  /* ---------- « Une question pour Jules ? » ---------- */
  const DATE_LONG = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric" });
  async function loadQuestions(box) {
    const list = box.querySelector("[data-questions-list]");
    if (!list || location.protocol === "file:") return;
    try {
      const res = await fetch(`/api/questions?page=${encodeURIComponent(box.dataset.questions)}`);
      const out = await res.json();
      const qs = (out && out.questions) || [];
      list.innerHTML = qs.map((q) => `
        <article class="ask-item">
          <p class="ask-who"><strong>${escapeHtml(q.prenom)}</strong> · ${escapeHtml(DATE_LONG.format(new Date(q.date)))}</p>
          <p class="ask-text">${escapeHtml(q.question).replace(/\n/g, "<br>")}</p>
          <div class="ask-answer">
            <div><p class="ask-who"><strong>Jules</strong> a répondu</p><p>${escapeHtml(q.answer).replace(/\n/g, "<br>")}</p></div>
          </div>
        </article>`).join("");
    } catch { /* pas de réponses à afficher */ }
  }
  function initQuestions() {
    document.querySelectorAll("[data-questions]").forEach(loadQuestions);
  }
  document.addEventListener("submit", async (e) => {
    const form = e.target.closest("[data-ask]");
    if (!form) return;
    e.preventDefault();
    const box = form.closest("[data-questions]");
    const msg = form.querySelector(".ask-msg");
    const btn = form.querySelector('button[type="submit"]');
    const data = Object.fromEntries(new FormData(form).entries());
    if ((data.question || "").trim().length < 10) { msg.textContent = "Votre question est un peu courte : précisez-la en quelques mots."; return; }
    if ((data.prenom || "").trim().length < 2) { msg.textContent = "Indiquez votre prénom."; return; }
    if (location.protocol === "file:") { msg.textContent = "Les questions fonctionneront une fois le site en ligne."; return; }
    data.page = box.dataset.questions;
    data.title = box.dataset.title;
    btn.disabled = true;
    msg.textContent = "";
    try {
      const res = await fetch("/api/question", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out.ok) throw new Error(out.error || String(res.status));
      form.reset();
      form.classList.add("sent");
      msg.textContent = data.email
        ? "Merci ! Votre question m'est bien parvenue. Je vous préviens par e-mail dès que j'ai répondu."
        : "Merci ! Votre question m'est bien parvenue. Ma réponse sera publiée ici sous quelques jours.";
      track("Question", { hotel: data.page });
    } catch (err) {
      msg.textContent = err.message === "invalid_email" ? "Cette adresse e-mail ne semble pas valide."
        : err.message === "slow_down" ? "Une question vient d'être envoyée : patientez une minute avant d'en poser une autre."
        : "Oups, l'envoi a échoué. Réessayez dans un instant.";
    } finally {
      btn.disabled = false;
    }
  });

  /* ---------- Position de l'utilisateur (mémorisée entre les pages) ---------- */
  const LOC_KEY = "ns-user-location";
  function getUserLocation() {
    try { return JSON.parse(localStorage.getItem(LOC_KEY)) || null; } catch { return null; }
  }
  function setUserLocation(loc) {
    try { loc ? localStorage.setItem(LOC_KEY, JSON.stringify(loc)) : localStorage.removeItem(LOC_KEY); } catch { /* navigation privée */ }
  }

  // Géocodage d'adresses françaises via le service public de l'IGN (gratuit, sans clé)
  const GEOCODERS = ["https://data.geopf.fr/geocodage/search", "https://api-adresse.data.gouv.fr/search/"];
  async function geocode(query, limit = 5) {
    for (const base of GEOCODERS) {
      try {
        const res = await fetch(`${base}?q=${encodeURIComponent(query)}&limit=${limit}`);
        if (!res.ok) continue;
        const json = await res.json();
        return (json.features || []).map((f) => ({
          label: f.properties.label,
          city: f.properties.city,
          lat: f.geometry.coordinates[1],
          lng: f.geometry.coordinates[0],
        }));
      } catch { /* on essaie le service suivant */ }
    }
    return [];
  }
  function locateBrowser() {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) return reject(new Error("Géolocalisation non disponible"));
      navigator.geolocation.getCurrentPosition(
        (p) => resolve({ label: "Ma position actuelle", lat: p.coords.latitude, lng: p.coords.longitude }),
        () => reject(new Error("Impossible d'obtenir votre position")),
        { timeout: 10000 }
      );
    });
  }

  /* ---------- Photo de secours si une image ne charge pas ---------- */
  document.addEventListener("error", (e) => {
    const t = e.target;
    if (t && t.tagName === "IMG" && t.src !== C.FALLBACK) t.src = C.FALLBACK;
  }, true);

  /* ---------- Favoris (mémorisés dans le navigateur) ---------- */
  const FAV_KEY = "ns-favs";
  function getFavs() {
    try { return JSON.parse(localStorage.getItem(FAV_KEY)) || []; } catch { return []; }
  }
  const isFav = (id) => getFavs().includes(id);
  function toggleFav(id) {
    const favs = getFavs();
    const i = favs.indexOf(id);
    if (i >= 0) favs.splice(i, 1); else favs.unshift(id);
    try { localStorage.setItem(FAV_KEY, JSON.stringify(favs)); } catch { /* navigation privée */ }
    document.dispatchEvent(new CustomEvent("favs:change", { detail: { id, on: i < 0 } }));
    if (i < 0) track("Favori", { hotel: id });
  }
  const favButton = (h, extra = "") => C.favButton(h, extra, isFav(h.id));
  const card = (h, opts = {}) => C.card(h, { ...opts, fav: isFav(h.id) });
  function syncFavButtons(scope = document) {
    const favs = getFavs();
    scope.querySelectorAll("[data-fav]").forEach((b) => {
      const on = favs.includes(b.dataset.fav);
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on);
    });
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-fav]");
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    toggleFav(b.dataset.fav);
  });
  document.addEventListener("favs:change", ({ detail }) => {
    document.querySelectorAll("[data-fav]").forEach((b) => {
      if (b.dataset.fav !== detail.id) return;
      b.classList.toggle("on", detail.on);
      b.setAttribute("aria-pressed", detail.on);
      if (detail.on) { b.classList.remove("pop"); void b.offsetWidth; b.classList.add("pop"); }
    });
    updateFavCount();
    renderFavDrawer();
  });

  /* ---------- Petit message temporaire ---------- */
  // Bouton « Copier le lien » des blocs de partage
  document.addEventListener("click", async (ev) => {
    const btn = ev.target.closest("[data-copy-link]");
    if (!btn) return;
    try {
      await navigator.clipboard.writeText(btn.dataset.copyLink);
      toast("Lien copié : il ne reste plus qu'à le coller !");
    } catch {
      window.prompt("Copiez ce lien :", btn.dataset.copyLink);
    }
  });

  function toast(msg) {
    let t = document.getElementById("toast");
    if (!t) {
      t = document.createElement("div");
      t.id = "toast";
      t.className = "toast";
      t.setAttribute("role", "status");
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.classList.remove("show"); void t.offsetWidth; t.classList.add("show");
    clearTimeout(t._timer);
    t._timer = setTimeout(() => t.classList.remove("show"), 2600);
  }

  /* ---------- Comparateur (jusqu'à 3 lieux, mémorisés dans le navigateur) ---------- */
  const CMP_KEY = "ns-compare", CMP_MAX = 3;
  function getCompare() {
    try {
      const ids = JSON.parse(localStorage.getItem(CMP_KEY)) || [];
      return ids.filter((id) => window.HOTELS.some((h) => h.id === id)).slice(0, CMP_MAX);
    } catch { return []; }
  }
  function setCompare(ids) {
    try { localStorage.setItem(CMP_KEY, JSON.stringify(ids.slice(0, CMP_MAX))); } catch { /* navigation privée */ }
    syncCompare();
    document.dispatchEvent(new CustomEvent("compare:change", { detail: getCompare() }));
  }
  function toggleCompare(id) {
    const ids = getCompare();
    const i = ids.indexOf(id);
    if (i >= 0) { ids.splice(i, 1); setCompare(ids); return; }
    if (ids.length >= CMP_MAX) { toast(`Le comparateur contient déjà ${CMP_MAX} lieux : retirez-en un pour en ajouter un autre.`); return; }
    ids.push(id);
    setCompare(ids);
    track("Comparateur", { hotel: id });
    if (ids.length === 1) toast("Ajouté au comparateur. Choisissez un ou deux autres lieux !");
  }
  function syncCompare() {
    const ids = getCompare();
    document.querySelectorAll("[data-compare]").forEach((b) => {
      const on = ids.includes(b.dataset.compare);
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on);
    });
    renderCompareBar(ids);
  }
  function renderCompareBar(ids = getCompare()) {
    if (document.body.classList.contains("compare-page")) return;
    let bar = document.getElementById("compare-bar");
    if (!ids.length) { if (bar) bar.hidden = true; document.body.classList.remove("has-compare"); return; }
    if (!bar) {
      bar = document.createElement("div");
      bar.id = "compare-bar";
      bar.className = "compare-bar";
      bar.setAttribute("aria-label", "Comparateur");
      document.body.appendChild(bar);
      bar.addEventListener("click", (e) => { if (e.target.closest("[data-compare-clear]")) setCompare([]); });
    }
    const list = ids.map((id) => window.HOTELS.find((h) => h.id === id));
    bar.innerHTML = `
      <div class="compare-thumbs">${list.map((h) => `<img src="${img(h.images[0], 400)}" alt="${escapeHtml(h.name)}" title="${escapeHtml(h.name)}">`).join("")}${"<i></i>".repeat(CMP_MAX - list.length)}</div>
      <p><strong>${ids.length} lieu${ids.length > 1 ? "x" : ""}</strong> <span>à comparer</span></p>
      <a class="btn btn-primary" href="${C.page("comparer.html")}">Comparer →</a>
      <button type="button" class="compare-clear" data-compare-clear aria-label="Vider le comparateur">×</button>`;
    bar.hidden = false;
    document.body.classList.add("has-compare");
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-compare]");
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    toggleCompare(b.dataset.compare);
  });

  /* ---------- Mini-diaporama des cartes ---------- */
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-slide]");
    if (!b) return;
    e.preventDefault();
    const slides = b.closest(".card-media").querySelector(".card-slides");
    const n = slides.children.length;
    const i = Math.round(slides.scrollLeft / slides.clientWidth);
    slides.scrollTo({ left: ((i + Number(b.dataset.slide) + n) % n) * slides.clientWidth, behavior: "smooth" });
  });
  document.addEventListener("scroll", (e) => {
    const t = e.target;
    if (!(t instanceof Element) || !t.classList.contains("card-slides")) return;
    const i = Math.round(t.scrollLeft / t.clientWidth);
    t.parentElement.querySelectorAll(".card-dots span").forEach((d, k) => d.classList.toggle("on", k === i));
  }, true);

  /* ---------- Rails horizontaux (flèches) ---------- */
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-rail]");
    if (!b) return;
    const rail = document.getElementById(b.dataset.rail);
    if (rail) rail.scrollBy({ left: Number(b.dataset.dir) * rail.clientWidth * 0.8, behavior: "smooth" });
  });

  /* ---------- Apparition au défilement ---------- */
  const revealObserver = "IntersectionObserver" in window
    ? new IntersectionObserver((entries) => entries.forEach((en) => {
        if (en.isIntersecting) { en.target.classList.add("in"); revealObserver.unobserve(en.target); }
      }), { rootMargin: "0px 0px -6% 0px", threshold: 0.06 })
    : null;
  function observeReveal(scope = document) {
    scope.querySelectorAll(".reveal:not(.in)").forEach((el, i) => {
      el.style.setProperty("--d", `${Math.min(i % 6, 5) * 70}ms`);
      if (revealObserver) revealObserver.observe(el); else el.classList.add("in");
    });
  }

  /* ---------- Menus déroulants sur mesure ----------
   * Remplace l'apparence des <select data-fancy> tout en gardant le vrai
   * <select> (caché) : les formulaires et le code existant continuent de
   * fonctionner, et le clavier (flèches, Entrée, Échap, lettres) est géré. */
  const CHEVRON = `<svg class="select-chevron" viewBox="0 0 20 20" aria-hidden="true"><path d="M5 7.5l5 5 5-5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  let selectUid = 0;
  function enhanceSelect(sel) {
    if (sel.dataset.enhanced) return;
    sel.dataset.enhanced = "1";
    const uid = `sel-${++selectUid}`;
    const wrap = document.createElement("div");
    wrap.className = `select ${sel.dataset.fancy || ""}`.trim();
    sel.parentNode.insertBefore(wrap, sel);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "select-btn";
    btn.setAttribute("aria-haspopup", "listbox");
    btn.setAttribute("aria-expanded", "false");
    btn.setAttribute("aria-controls", `${uid}-list`);
    const label = sel.getAttribute("aria-label");
    if (label) btn.setAttribute("aria-label", label);
    btn.innerHTML = `<span class="select-value"></span>${CHEVRON}`;
    const list = document.createElement("ul");
    list.className = "select-list";
    list.id = `${uid}-list`;
    list.setAttribute("role", "listbox");
    list.hidden = true;
    wrap.append(btn, list);
    wrap.appendChild(sel);
    sel.classList.add("select-native");
    sel.tabIndex = -1;
    sel.setAttribute("aria-hidden", "true");

    let active = -1;
    const options = () => [...sel.options];
    const refresh = () => {
      const o = sel.options[sel.selectedIndex];
      btn.querySelector(".select-value").textContent = o ? o.textContent : "";
      btn.disabled = sel.disabled;
      wrap.classList.toggle("is-disabled", sel.disabled);
      wrap.classList.toggle("has-value", !!sel.value);
    };
    const renderList = () => {
      list.innerHTML = options().map((o, i) => `
        <li role="option" id="${uid}-${i}" data-i="${i}" aria-selected="${o.selected}" class="${o.disabled ? "is-disabled" : ""}${o.selected ? " is-selected" : ""}"${o.disabled ? ' aria-disabled="true"' : ""}>
          <span>${escapeHtml(o.textContent)}</span>
        </li>`).join("");
    };
    const highlight = (i) => {
      active = i;
      list.querySelectorAll("li").forEach((li, k) => li.classList.toggle("is-active", k === i));
      const li = list.children[i];
      if (li) { btn.setAttribute("aria-activedescendant", li.id); li.scrollIntoView({ block: "nearest" }); }
    };
    const move = (dir) => {
      const opts = options();
      let i = active;
      for (let n = 0; n < opts.length; n++) {
        i = (i + dir + opts.length) % opts.length;
        if (!opts[i].disabled) return highlight(i);
      }
    };
    const open = () => {
      if (sel.disabled || !list.hidden) return;
      document.querySelectorAll(".select.is-open").forEach((w) => w !== wrap && w._close && w._close());
      renderList();
      list.hidden = false;
      wrap.classList.add("is-open");
      btn.setAttribute("aria-expanded", "true");
      const r = btn.getBoundingClientRect();
      const need = Math.min(list.scrollHeight, 320) + 12;
      wrap.classList.toggle("drop-up", r.bottom + need > window.innerHeight && r.top > need);
      highlight(sel.selectedIndex);
    };
    const close = () => {
      if (list.hidden) return;
      list.hidden = true;
      wrap.classList.remove("is-open", "drop-up");
      btn.setAttribute("aria-expanded", "false");
      btn.removeAttribute("aria-activedescendant");
    };
    wrap._close = close;
    const choose = (i) => {
      const o = sel.options[i];
      if (!o || o.disabled) return;
      const changed = sel.selectedIndex !== i;
      sel.selectedIndex = i;
      refresh();
      close();
      btn.focus();
      if (changed) {
        sel.dispatchEvent(new Event("input", { bubbles: true }));
        sel.dispatchEvent(new Event("change", { bubbles: true }));
      }
    };

    btn.addEventListener("click", (e) => {
      e.preventDefault();
      if (list.hidden) open(); else close();
    });
    list.addEventListener("mousedown", (e) => e.preventDefault()); // garde le focus sur le bouton
    list.addEventListener("click", (e) => {
      e.preventDefault(); // évite qu'un <label> parent ne rouvre le menu
      e.stopPropagation();
      const li = e.target.closest("li[data-i]");
      if (li) choose(Number(li.dataset.i));
    });
    list.addEventListener("mousemove", (e) => {
      const li = e.target.closest("li[data-i]");
      if (li && Number(li.dataset.i) !== active && !li.classList.contains("is-disabled")) highlight(Number(li.dataset.i));
    });
    let typed = "", typedTimer;
    btn.addEventListener("keydown", (e) => {
      const isOpen = !list.hidden;
      if (["ArrowDown", "ArrowUp"].includes(e.key)) {
        e.preventDefault();
        if (!isOpen) open(); else move(e.key === "ArrowDown" ? 1 : -1);
      } else if (e.key === "Home" && isOpen) { e.preventDefault(); active = -1; move(1); }
      else if (e.key === "End" && isOpen) { e.preventDefault(); active = options().length; move(-1); }
      else if ((e.key === "Enter" || e.key === " ") && isOpen) { e.preventDefault(); choose(active); }
      else if (e.key === "Escape" && isOpen) { e.preventDefault(); e.stopPropagation(); close(); }
      else if (e.key === "Tab") close();
      else if (e.key.length === 1 && /\S/.test(e.key)) {
        clearTimeout(typedTimer);
        typed += e.key.toLowerCase();
        typedTimer = setTimeout(() => (typed = ""), 600);
        const norm = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/^[^a-z0-9€]+/, "");
        const i = options().findIndex((o) => !o.disabled && norm(o.textContent).startsWith(norm(typed)));
        if (i >= 0) { if (isOpen) highlight(i); else choose(i); }
      }
    });
    document.addEventListener("click", (e) => { if (!wrap.contains(e.target)) close(); });
    window.addEventListener("resize", close);

    // Mise à jour quand le code modifie la valeur, l'état ou les options du <select>
    const proto = HTMLSelectElement.prototype;
    for (const prop of ["value", "selectedIndex", "disabled"]) {
      const d = Object.getOwnPropertyDescriptor(proto, prop);
      Object.defineProperty(sel, prop, {
        configurable: true,
        get() { return d.get.call(this); },
        set(v) { d.set.call(this, v); refresh(); },
      });
    }
    new MutationObserver(refresh).observe(sel, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled", "selected"] });
    sel.addEventListener("change", refresh);
    refresh();
  }
  const enhanceSelects = (scope = document) => scope.querySelectorAll("select[data-fancy]").forEach(enhanceSelect);

  /* ---------- « Surprenez-moi » ---------- */
  /* Tirage « paquet de cartes » : tous les lieux passent une fois, dans un ordre
   * mélangé, avant qu'un même lieu ne revienne. Le paquet est mémorisé dans le
   * navigateur (il survit aux changements de page) ; sans stockage, il vit en mémoire. */
  const BAG_KEY = "ns-surprise";
  let memoryBag = null;
  function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  function nextSurprise(list) {
    const ids = new Set(list.map((h) => h.id));
    let bag = null, last = "";
    try { ({ bag, last } = JSON.parse(localStorage.getItem(BAG_KEY)) || {}); } catch { /* navigation privée */ }
    if (!Array.isArray(bag)) ({ bag, last } = memoryBag || { bag: [], last: "" });
    bag = bag.filter((id) => ids.has(id));
    if (!bag.length) {
      bag = shuffle([...ids]);
      // pas deux fois le même lieu d'affilée, même d'un paquet à l'autre
      if (bag.length > 1 && bag[0] === last) bag.push(bag.shift());
    }
    const id = bag.shift();
    memoryBag = { bag, last: id };
    try { localStorage.setItem(BAG_KEY, JSON.stringify(memoryBag)); } catch { /* navigation privée */ }
    return list.find((h) => h.id === id) || list[0];
  }
  function surprise() {
    const list = window.HOTELS;
    let box = document.getElementById("surprise");
    if (!box) {
      box = document.createElement("div");
      box.id = "surprise";
      box.className = "surprise";
      box.hidden = true;
      box.innerHTML = `
        <div class="surprise-card" role="dialog" aria-modal="true" aria-label="Un lieu au hasard">
          <button type="button" class="surprise-close" aria-label="Fermer">×</button>
          <div class="surprise-media"><img alt=""></div>
          <div class="surprise-body">
            <p class="card-type"></p>
            <h3></h3>
            <p class="card-place"></p>
            <p class="surprise-tagline"></p>
            <div class="surprise-actions">
              <a class="btn btn-primary" href="#">Découvrir ce lieu</a>
              <button type="button" class="btn btn-ghost" data-surprise>🎲 Relancer</button>
            </div>
          </div>
        </div>`;
      document.body.appendChild(box);
      box.addEventListener("click", (e) => { if (e.target === box || e.target.closest(".surprise-close")) closeSurprise(); });
    }
    box.hidden = false;
    document.body.classList.add("no-scroll");
    requestAnimationFrame(() => box.classList.add("open"));
    const sCard = box.querySelector(".surprise-card");
    const image = box.querySelector("img");
    const cta = box.querySelector("a.btn");
    sCard.classList.add("rolling");
    cta.setAttribute("aria-disabled", "true");
    const pick = nextSurprise(list);
    // Défilement rapide de photos qui ralentit, comme une machine à sous
    let step = 0;
    const steps = 14;
    clearTimeout(box._timer);
    const spin = () => {
      const h = step < steps ? list[Math.floor(Math.random() * list.length)] : pick;
      image.src = img(h.images[0], 900);
      if (step++ < steps) box._timer = setTimeout(spin, 45 + step * step * 1.1);
      else {
        const T = window.TYPES[pick.type];
        sCard.classList.remove("rolling");
        box.querySelector(".card-type").textContent = `${T.icon} ${T.label}`;
        box.querySelector("h3").textContent = pick.name;
        box.querySelector(".card-place").textContent = `${pick.city} · ${pick.region}`;
        box.querySelector(".surprise-tagline").textContent = pick.tagline;
        cta.href = C.hotelUrl(pick);
        cta.removeAttribute("aria-disabled");
      }
    };
    spin();
    track("Surprise", {});
  }
  function closeSurprise() {
    const box = document.getElementById("surprise");
    if (!box || box.hidden) return;
    clearTimeout(box._timer);
    box.classList.remove("open");
    document.body.classList.remove("no-scroll");
    setTimeout(() => (box.hidden = true), 250);
  }
  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-surprise]")) { e.preventDefault(); surprise(); }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { closeSurprise(); toggleDrawer(false); }
  });

  /* ---------- Compte lecteur : retrouver ses favoris sur tous ses appareils ----------
   * Le Worker (worker/index.js, /api/compte…) garde le compte et les favoris ;
   * le cookie de session est inaccessible au JavaScript. Ici, on mémorise
   * seulement qu'on est connecté, pour ne pas interroger le serveur pour rien. */
  const ACCT_KEY = "ns-acct";
  let account = null;
  async function accountApi(method, path, body) {
    const r = await fetch("/api/compte" + path, {
      method, credentials: "same-origin",
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    const d = await r.json().catch(() => ({}));
    return { ...d, status: r.status };
  }
  function setLocalFavs(favs) {
    try { localStorage.setItem(FAV_KEY, JSON.stringify(favs)); } catch { /* navigation privée */ }
    syncFavButtons(); updateFavCount(); renderFavDrawer();
  }
  function setAccount(a) {
    account = a;
    try { if (a) localStorage.setItem(ACCT_KEY, "1"); else localStorage.removeItem(ACCT_KEY); } catch { /* navigation privée */ }
    document.querySelectorAll(".nav-account").forEach((el) => el.classList.toggle("on", !!a));
    renderFavDrawer();
    document.dispatchEvent(new CustomEvent("account:change", { detail: a }));
  }
  const accountReady = (async () => {
    await new Promise((r) => (document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", r) : r()));
    let hint = null;
    try { hint = localStorage.getItem(ACCT_KEY); } catch { /* navigation privée */ }
    if (!hint || location.protocol === "file:") return null;
    try {
      const r = await accountApi("GET", "");
      if (r.ok) { setLocalFavs(r.account.favs); setAccount(r.account); return account; }
      if (r.status === 401) setAccount(null);
    } catch { /* hors ligne : on garde les favoris de l'appareil */ }
    return null;
  })();
  let favSave;
  document.addEventListener("favs:change", () => {
    if (!account) return;
    clearTimeout(favSave);
    favSave = setTimeout(() => accountApi("PUT", "/favoris", { favs: getFavs() }).then((r) => { if (r.ok) account.favs = r.favs; }).catch(() => {}), 400);
  });
  async function accountEnter(kind, data) {
    const r = await accountApi("POST", kind === "signup" ? "/inscription" : "/connexion", { ...data, favs: getFavs() });
    if (r.ok) {
      setLocalFavs(r.account.favs); setAccount(r.account);
      if (kind === "signup") track("Compte");
      if (data.newsletter) { try { localStorage.setItem("ns-nl", "inscrit"); } catch { /* navigation privée */ } }
    }
    return r;
  }
  async function accountLogout() {
    try { await accountApi("POST", "/deconnexion", {}); } catch { /* déjà déconnecté */ }
    setAccount(null);
  }
  async function accountDelete() {
    const r = await accountApi("DELETE", "");
    if (r.ok) setAccount(null);
    return r;
  }
  const getAccount = () => account;

  /* ---------- Tiroir des favoris ---------- */
  function updateFavCount() {
    const n = getFavs().length;
    document.querySelectorAll(".fav-count").forEach((el) => { el.textContent = n; el.hidden = !n; });
  }
  function renderFavDrawer() {
    const list = document.getElementById("fav-list");
    if (!list) return;
    const favs = getFavs().map(hotelById).filter(Boolean);
    list.innerHTML = favs.length
      ? favs.map((h) => `
          <div class="fav-item">
            <a href="${C.hotelUrl(h)}"><img src="${img(h.images[0], 400)}" alt=""></a>
            <a href="${C.hotelUrl(h)}"><strong>${escapeHtml(h.name)}</strong><span>${escapeHtml(h.city)} · ${escapeHtml(window.TYPES[h.type].label)}</span></a>
            ${favButton(h, "fav-mini")}
          </div>`).join("")
      : `<p class="muted fav-empty">Touchez le ♡ d'un lieu pour le garder ici. Pratique pour comparer et partager vos envies.</p>`;
    list.insertAdjacentHTML("beforeend", account
      ? `<p class="fav-account">✓ Enregistrés dans votre compte, sur tous vos appareils. <a href="${C.page("compte.html")}">Mon compte</a></p>`
      : `<p class="fav-account">Créez un compte gratuit pour retrouver vos favoris sur tous vos appareils. <a href="${C.page("compte.html")}">Créer mon compte →</a></p>`);
  }
  function toggleDrawer(open) {
    const d = document.getElementById("fav-drawer");
    if (!d) return;
    if (open) {
      renderFavDrawer();
      d.hidden = false;
      requestAnimationFrame(() => d.classList.add("open"));
      document.body.classList.add("no-scroll");
      setTimeout(() => d.querySelector(".drawer-close").focus(), 50);
    } else if (!d.hidden) {
      d.classList.remove("open");
      document.body.classList.remove("no-scroll");
      setTimeout(() => (d.hidden = true), 300);
    }
  }

  /* ---------- En-tête et pied de page ----------
   * Les pages générées (fiches, guides) les contiennent déjà : on ne fait
   * alors qu'activer leurs comportements. */
  function renderChrome() {
    const header = document.getElementById("site-header");
    if (header) {
      if (!header.children.length) header.innerHTML = C.header();
      const onScroll = () => header.classList.toggle("scrolled", window.scrollY > 40);
      window.addEventListener("scroll", onScroll, { passive: true });
      onScroll();

      const drawer = document.createElement("aside");
      drawer.id = "fav-drawer";
      drawer.className = "drawer";
      drawer.hidden = true;
      drawer.innerHTML = `
        <div class="drawer-panel" role="dialog" aria-modal="true" aria-label="Mes favoris">
          <div class="drawer-head"><h3>Mes favoris</h3><button type="button" class="drawer-close" aria-label="Fermer">×</button></div>
          <div id="fav-list" class="fav-list"></div>
        </div>`;
      document.body.appendChild(drawer);
      // Menu mobile
      const menuBtn = header.querySelector("#menu-open"), sheet = header.querySelector("#menu-sheet");
      if (menuBtn && sheet) {
        document.body.appendChild(sheet); // hors de l'en-tête (dont le flou crée un nouveau repère)
        const setMenu = (open) => {
          menuBtn.setAttribute("aria-expanded", open);
          menuBtn.setAttribute("aria-label", open ? "Fermer le menu" : "Ouvrir le menu");
          header.classList.toggle("menu-open", open);
          if (open) { sheet.hidden = false; requestAnimationFrame(() => sheet.classList.add("open")); }
          else { sheet.classList.remove("open"); setTimeout(() => { if (!sheet.classList.contains("open")) sheet.hidden = true; }, 300); }
        };
        menuBtn.addEventListener("click", () => setMenu(menuBtn.getAttribute("aria-expanded") !== "true"));
        sheet.addEventListener("click", (e) => { if (e.target === sheet || e.target.closest("a")) setMenu(false); });
        document.addEventListener("keydown", (e) => { if (e.key === "Escape" && menuBtn.getAttribute("aria-expanded") === "true") { setMenu(false); menuBtn.focus(); } });
      }
      const favOpen = header.querySelector("#fav-open");
      if (favOpen) favOpen.addEventListener("click", () => toggleDrawer(true));
      drawer.addEventListener("click", (e) => { if (e.target === drawer || e.target.closest(".drawer-close")) toggleDrawer(false); });
      updateFavCount();
    }
    const footer = document.getElementById("site-footer");
    if (footer && !footer.children.length) footer.innerHTML = C.footer();

    // Liens de réservation des pages générées : provenance du visiteur et dates choisies
    refreshBookLinks();
    initStayForms();
    initQuestions();
    initNewsletterPopup();
    syncCompare();
    syncFavButtons();
    enhanceSelects();
    observeReveal();
  }

  window.NS = {
    ...C,
    CONFIG, getSource, track, siteLink, getStay, setStay, refreshBookLinks, initStayForms, getUserLocation, setUserLocation, geocode, locateBrowser,
    getFavs, isFav, toggleFav, favButton, card, syncFavButtons, observeReveal, enhanceSelects, surprise,
    toast, getCompare, setCompare, toggleCompare, syncCompare,
    accountReady, getAccount, accountEnter, accountLogout, accountDelete, hotelById,
  };
  document.addEventListener("DOMContentLoaded", renderChrome);
})();
