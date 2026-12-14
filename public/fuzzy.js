// Unscharfer Vergleich von Phrasen – wird von Server und App gemeinsam genutzt.
// "Synergien" = "synergie", "Win-Win" = "win win", "Lass uns das offline besprechen!" = "lass uns das ofline besprechen"
(function (root) {
  // Vereinheitlichen: klein, ß->ss, Akzente weg, Satzzeichen/Bindestriche zu Leerzeichen, Leerzeichen zusammenfassen
  function norm(s) {
    return String(s || '')
      .toLowerCase()
      .replace(/ß/g, 'ss')
      .normalize('NFKD').replace(/[̀-ͯ]/g, '')
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
  }
  // Ohne Leerzeichen, damit "win win" und "winwin" gleich sind
  const tight = n => n.replace(/ /g, '');
  const digits = n => (n.match(/\d+/g) || []).join(',');

  // Wie viele Tippfehler bei dieser Länge noch als "dieselbe Phrase" gelten
  function allowed(len) {
    if (len <= 4) return 0;
    if (len <= 8) return 1;
    if (len <= 16) return 2;
    return Math.min(5, Math.floor(len * 0.12));
  }

  // Levenshtein-Abstand mit Abbruch, sobald er größer als max wird
  function dist(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let prev = new Array(b.length + 1), cur = new Array(b.length + 1);
    for (let j = 0; j <= b.length; j++) prev[j] = j;
    for (let i = 1; i <= a.length; i++) {
      cur[0] = i; let rowMin = i;
      for (let j = 1; j <= b.length; j++) {
        const c = a[i - 1] === b[j - 1] ? 0 : 1;
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + c);
        if (cur[j] < rowMin) rowMin = cur[j];
      }
      if (rowMin > max) return max + 1;
      [prev, cur] = [cur, prev];
    }
    return prev[b.length];
  }

  // Sind zwei (bereits mit norm() vereinheitlichte) Phrasen gleich genug?
  function sameNorm(na, nb) {
    if (na === nb) return true;
    if (!na || !nb) return false;
    if (digits(na) !== digits(nb)) return false; // "Phase 1" ≠ "Phase 2"
    const ta = tight(na), tb = tight(nb);
    if (ta === tb) return true;
    const max = allowed(Math.min(ta.length, tb.length));
    return max > 0 && dist(ta, tb, max) <= max;
  }
  const same = (a, b) => sameNorm(norm(a), norm(b));

  // Erstes Element der Liste, das zu text passt (oder -1)
  function indexOf(list, text, get) {
    const n = norm(text);
    for (let i = 0; i < list.length; i++) if (sameNorm(n, norm(get ? get(list[i]) : list[i]))) return i;
    return -1;
  }

  // Erstes Paar ähnlicher Phrasen in einer Liste, z. B. für eine Karte
  function firstDuplicate(words) {
    const ns = words.map(norm);
    for (let i = 0; i < ns.length; i++)
      for (let j = i + 1; j < ns.length; j++)
        if (ns[i] && ns[j] && sameNorm(ns[i], ns[j])) return [i, j];
    return null;
  }

  // Index für viele Phrasen: findet zu einem Text schnell den passenden Eintrag
  function makeIndex() {
    const exact = new Map();   // tight -> item
    const byLen = new Map();   // Länge von tight -> [{ t, d, item }]
    return {
      find(text) {
        const n = norm(text); if (!n) return null;
        const t = tight(n), d = digits(n);
        if (exact.has(t)) return exact.get(t);
        const max = allowed(t.length);
        for (let L = t.length - max; L <= t.length + max; L++) {
          for (const e of byLen.get(L) || []) {
            if (e.d !== d) continue;
            const m = allowed(Math.min(t.length, e.t.length));
            if (m > 0 && dist(t, e.t, m) <= m) return e.item;
          }
        }
        return null;
      },
      add(text, item) {
        const n = norm(text); if (!n) return;
        const t = tight(n);
        if (exact.has(t)) return;
        exact.set(t, item);
        if (!byLen.has(t.length)) byLen.set(t.length, []);
        byLen.get(t.length).push({ t, d: digits(n), item });
      },
    };
  }

  const Fuzzy = { norm, same, sameNorm, indexOf, firstDuplicate, makeIndex };
  if (typeof module !== 'undefined' && module.exports) module.exports = Fuzzy;
  else root.Fuzzy = Fuzzy;
})(typeof self !== 'undefined' ? self : this);
