// Token Launch Radar — the page. Renders window.RADAR (written by main.ts beside this page) with no
// network and no framework: a sortable, filterable board, a detail view per protocol, the set of
// protocols that already trade, and the model stated in full.
(function () {
  'use strict';
  var R = window.RADAR;
  var main = document.getElementById('board');
  if (!R) { main.textContent = 'No data: run main.ts first — it writes data.js beside this page.'; return; }

  // ————— formatting —————
  function money(v) {
    if (v === null || v === undefined) return '—';
    if (v >= 1e12) return '$' + (v / 1e12).toFixed(2) + 'T';
    if (v >= 1e9) return '$' + (v / 1e9).toFixed(2) + 'B';
    if (v >= 1e6) return '$' + (v / 1e6).toFixed(1) + 'M';
    if (v >= 1e3) return '$' + (v / 1e3).toFixed(1) + 'K';
    return '$' + v;
  }
  function moneyFull(v) { return v === null || v === undefined ? '—' : '$' + Math.round(v).toLocaleString('en-US'); }
  function pct(v) { return v === null || v === undefined ? '—' : (v > 0 ? '+' : '') + v.toFixed(1) + '%'; }
  function ageText(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 730) return (days / 365).toFixed(1) + ' y';
    if (days >= 60) return Math.round(days / 30.4) + ' mo';
    return days + ' d';
  }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function chip(text, cls) { return el('span', 'chip' + (cls ? ' ' + cls : ''), text); }

  var bySlug = {};
  R.rows.forEach(function (r) { bySlug[r.slug] = r; });
  var catComp = {};
  R.categories.forEach(function (c) { catComp[c.category] = c; });

  // ————— state —————
  var state = { q: '', cat: '', chain: '', wl: false, sort: 'rank', dir: 1 };

  function header() {
    var h = el('header', 'masthead');
    h.appendChild(el('div', 'rings'));
    h.appendChild(el('p', 'eyebrow', 'Token Launch Radar · model ' + R.model_version + ' · snapshot ' + R.as_of));
    h.appendChild(el('h1', null, 'Protocols whose token does not exist yet, ranked by what it could be worth'));
    var lede = el('p', 'lede');
    lede.appendChild(document.createTextNode('Every protocol in the sealed DefiLlama snapshot was checked. Those that record no token — and are not a wrapped, staked or bridged product of one that trades — are ranked by an '));
    var b = el('strong', null, 'implied value'); lede.appendChild(b);
    lede.appendChild(document.createTextNode(' calibrated on the snapshot\u2019s own trading protocols, category by category. Each row carries the steps to farm it. Implied value is the model\u2019s claim, not a prediction that a token will ever be issued.'));
    h.appendChild(lede);
    var stats = el('div', 'stats');
    [[R.scanned, 'protocols scanned'], [R.watchlist_size, 'on the watchlist'], [R.board_size, 'ranked on the board'], [R.early_size, 'early, below the floor'], [R.live_size, 'already trading, set aside']].forEach(function (s) {
      var d = el('div', 'stat'); d.appendChild(el('b', null, String(s[0]))); d.appendChild(el('span', null, s[1])); stats.appendChild(d);
    });
    h.appendChild(stats);
    return h;
  }

  function tabs(active) {
    var nav = el('nav', 'tabs');
    [['board', 'The board'], ['live', 'Already trading'], ['model', 'The model']].forEach(function (t) {
      var btn = el('button', null, t[1]);
      btn.setAttribute('aria-selected', active === t[0] ? 'true' : 'false');
      btn.addEventListener('click', function () { location.hash = t[0] === 'board' ? '#/' : '#/' + t[0]; });
      nav.appendChild(btn);
    });
    return nav;
  }

  function footer() {
    var f = el('footer');
    f.textContent = 'Source: ' + R.source + '. A protocol here "records no token" in that snapshot — the record is not proof none exists. Nothing on this page is financial advice; a farm position can lose its whole value.';
    return f;
  }

  // ————— board —————
  function filteredRows() {
    var q = state.q.trim().toLowerCase();
    return R.rows.filter(function (r) {
      if (state.wl && !r.on_watchlist) return false;
      if (state.cat && r.category !== state.cat) return false;
      if (state.chain && r.chains.indexOf(state.chain) === -1) return false;
      if (q && r.name.toLowerCase().indexOf(q) === -1 && r.slug.indexOf(q) === -1) return false;
      return true;
    });
  }
  function sortedRows(rows) {
    var k = state.sort, d = state.dir;
    var val = function (r) {
      if (k === 'tvl') return r.tvl_usd;
      if (k === 'change') return r.change_7d === null ? -Infinity : r.change_7d;
      if (k === 'age') return r.age_days === null ? -1 : r.age_days;
      if (k === 'implied') return r.implied_value_usd;
      return r.rank;
    };
    return rows.slice().sort(function (a, b) { return (val(a) - val(b)) * d || a.rank - b.rank; });
  }

  function renderBoard() {
    main.innerHTML = '';
    main.appendChild(header());
    main.appendChild(tabs('board'));

    var bar = el('div', 'filters');
    var search = document.createElement('input');
    search.type = 'search'; search.placeholder = 'Search name or slug…'; search.value = state.q;
    search.setAttribute('aria-label', 'Search protocols');
    search.addEventListener('input', function () { state.q = search.value; drawTable(); });
    bar.appendChild(search);

    var cats = []; var seen = {};
    R.rows.forEach(function (r) { if (r.category && !seen[r.category]) { seen[r.category] = 1; cats.push(r.category); } });
    cats.sort();
    var catSel = document.createElement('select'); catSel.setAttribute('aria-label', 'Filter by category');
    catSel.appendChild(el('option', null, 'All categories')); catSel.options[0].value = '';
    cats.forEach(function (c) { var o = el('option', null, c); o.value = c; catSel.appendChild(o); });
    catSel.value = state.cat;
    catSel.addEventListener('change', function () { state.cat = catSel.value; drawTable(); });
    bar.appendChild(catSel);

    var chains = []; seen = {};
    R.rows.forEach(function (r) { r.chains.forEach(function (c) { if (!seen[c]) { seen[c] = 1; chains.push(c); } }); });
    chains.sort();
    var chainSel = document.createElement('select'); chainSel.setAttribute('aria-label', 'Filter by chain');
    chainSel.appendChild(el('option', null, 'All chains')); chainSel.options[0].value = '';
    chains.forEach(function (c) { var o = el('option', null, c); o.value = c; chainSel.appendChild(o); });
    chainSel.value = state.chain;
    chainSel.addEventListener('change', function () { state.chain = chainSel.value; drawTable(); });
    bar.appendChild(chainSel);

    var wlLabel = el('label', 'check');
    var wlBox = document.createElement('input'); wlBox.type = 'checkbox'; wlBox.checked = state.wl;
    wlBox.addEventListener('change', function () { state.wl = wlBox.checked; drawTable(); });
    wlLabel.appendChild(wlBox); wlLabel.appendChild(document.createTextNode('Watchlist only'));
    bar.appendChild(wlLabel);

    var reset = el('button', 'reset', 'Reset');
    reset.addEventListener('click', function () {
      state = { q: '', cat: '', chain: '', wl: false, sort: 'rank', dir: 1 };
      renderBoard();
    });
    bar.appendChild(reset);
    var count = el('span', 'count'); count.id = 'rowcount'; bar.appendChild(count);
    main.appendChild(bar);

    var wrap = el('div', 'tablewrap'); wrap.id = 'tablewrap';
    main.appendChild(wrap);
    main.appendChild(footer());
    drawTable();

    function drawTable() {
      var rows = sortedRows(filteredRows());
      count.textContent = rows.length + ' of ' + R.rows.length + ' protocols';
      wrap.innerHTML = '';
      if (rows.length === 0) { wrap.appendChild(el('div', 'empty', 'No protocol matches those filters. Loosen one and the radar sweeps again.')); return; }
      var table = el('table');
      var thead = el('thead'); var tr = el('tr');
      var cols = [
        ['rank', '#', 'num'], ['name', 'Protocol', ''], ['category', 'Category', ''],
        ['chains', 'Chains', ''], ['tvl', 'TVL', 'num'], ['change', '7d', 'num'],
        ['age', 'Tokenless for', 'num'], ['implied', 'Implied value', 'num'], ['grade', 'Grade', '']
      ];
      cols.forEach(function (c) {
        var th = el('th', c[2]);
        if (c[0] === 'name' || c[0] === 'category' || c[0] === 'chains' || c[0] === 'grade') { th.textContent = c[1]; }
        else {
          var btn = el('button', null, c[1] + (state.sort === c[0] ? (state.dir === 1 ? ' ↑' : ' ↓') : ''));
          btn.addEventListener('click', function () {
            if (state.sort === c[0]) state.dir = -state.dir; else { state.sort = c[0]; state.dir = c[0] === 'rank' ? 1 : -1; }
            renderBoard();
          });
          th.appendChild(btn);
        }
        tr.appendChild(th);
      });
      thead.appendChild(tr); table.appendChild(thead);
      var tbody = el('tbody');
      rows.forEach(function (r) {
        var tr2 = el('tr');
        tr2.addEventListener('click', function () { location.hash = '#/p/' + r.slug; });
        tr2.appendChild(el('td', 'rank', String(r.rank)));
        var nameTd = el('td');
        nameTd.appendChild(el('div', 'pname', r.name));
        nameTd.appendChild(el('div', 'pslug', r.slug));
        tr2.appendChild(nameTd);
        tr2.appendChild(el('td', null, r.category || '—'));
        tr2.appendChild(el('td', 'chains', r.chains.slice(0, 3).join(', ') + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '')));
        tr2.appendChild(el('td', 'money num', money(r.tvl_usd)));
        var chTd = el('td', 'pct num ' + (r.change_7d === null ? 'flat' : r.change_7d > 0 ? 'up' : r.change_7d < 0 ? 'down' : 'flat'), pct(r.change_7d));
        tr2.appendChild(chTd);
        tr2.appendChild(el('td', 'age num', ageText(r.age_days)));
        tr2.appendChild(el('td', 'money num implied', money(r.implied_value_usd)));
        var gTd = el('td');
        var g = el('span', 'grade ' + r.grade, r.grade); gTd.appendChild(g);
        gTd.appendChild(document.createTextNode(' '));
        gTd.appendChild(r.on_watchlist ? chip('watchlist', 'wl') : chip('early', 'early'));
        tr2.appendChild(gTd);
        tbody.appendChild(tr2);
      });
      table.appendChild(tbody);
      wrap.appendChild(table);
    }
  }

  // ————— detail —————
  function renderDetail(slug) {
    var r = bySlug[slug];
    if (!r) { location.hash = '#/'; return; }
    main.innerHTML = '';
    var slim = el('header', 'masthead');
    slim.style.paddingBottom = '4px';
    slim.appendChild(el('p', 'eyebrow', 'Token Launch Radar · model ' + R.model_version + ' · snapshot ' + R.as_of));
    main.appendChild(slim);
    main.appendChild(tabs('board'));
    var back = el('button', 'back', '← Back to the board');
    back.addEventListener('click', function () { location.hash = '#/'; });
    main.appendChild(back);

    var d = el('section', 'detail');
    d.appendChild(el('h2', null, r.name));
    var sub = el('p', 'sub');
    sub.appendChild(r.on_watchlist ? chip('on the watchlist', 'wl') : chip('early — below the watchlist floor', 'early'));
    sub.appendChild(el('span', null, (r.category || 'Uncategorised') + ' · ' + (r.chains.join(', ') || 'no chains recorded') + ' · records no token in the snapshot'));
    d.appendChild(sub);

    var cards = el('div', 'cards');
    [['Implied value', moneyFull(r.implied_value_usd)], ['TVL', moneyFull(r.tvl_usd)], ['TVL change, 7d', pct(r.change_7d)],
     ['Tokenless for', ageText(r.age_days)], ['Tracking since', r.listed_at || 'not recorded'], ['Confidence grade', r.grade]].forEach(function (c) {
      var card = el('div', 'card'); card.appendChild(el('span', null, c[0])); card.appendChild(el('b', null, c[1])); cards.appendChild(card);
    });
    d.appendChild(cards);

    var panel = el('div', 'panel');
    panel.appendChild(el('h3', null, 'How this implied value is derived'));
    var math = el('div', 'math');
    var comp = r.category ? catComp[r.category] : undefined;
    var compText = comp
      ? 'median ' + comp.median_ratio.toFixed(4) + ' over ' + comp.comps + ' trading protocol' + (comp.comps === 1 ? '' : 's') + ' in ' + r.category + ', shrunk toward the global median ' + R.global_median_ratio.toFixed(4)
      : 'no trading protocol in this category: the global median ' + R.global_median_ratio.toFixed(4) + ' is used';
    math.appendChild(document.createTextNode('TVL ' + moneyFull(r.tvl_usd)));
    math.appendChild(el('span', 'op', '  ×  category multiple ' + r.model.category_multiple.toFixed(4) + ' (' + compText + ')'));
    math.appendChild(document.createElement('br'));
    math.appendChild(el('span', 'op', '×  momentum ' + r.model.momentum_multiplier.toFixed(4) + ' (7-day TVL change ' + pct(r.change_7d) + ', clamped and weighted at 0.35)'));
    math.appendChild(document.createElement('br'));
    math.appendChild(el('span', 'op', '×  seasoning ' + r.model.seasoning_multiplier.toFixed(4) + ' (' + ageText(r.age_days) + ' with no token; longer track records earn less discount)'));
    math.appendChild(document.createElement('br'));
    math.appendChild(el('span', 'res', '=  implied value ' + moneyFull(r.implied_value_usd)));
    panel.appendChild(math);
    var note = el('p', 'note', 'The grade scores the evidence behind the number, not the protocol: ' +
      (r.model.category_comps >= 8 ? 'deep category comps' : r.model.category_comps >= 4 ? 'a fair set of category comps' : r.model.category_comps >= 1 ? 'thin category comps' : 'no category comps') +
      ', ' + (r.change_7d !== null ? 'a reported 7-day change' : 'no reported 7-day change') +
      ', ' + (r.listed_at !== null ? 'a known listing date' : 'an unknown listing date') + '.');
    panel.appendChild(note);
    d.appendChild(panel);

    var farmPanel = el('div', 'panel');
    farmPanel.appendChild(el('h3', null, 'How to farm it'));
    var ol = el('ol', 'farm');
    r.farm.forEach(function (s) {
      var li = el('li');
      li.appendChild(document.createTextNode(s.action + '.'));
      var meta = el('div', 'meta');
      var c1 = el('span'); c1.appendChild(el('b', null, 'Cost ')); c1.appendChild(document.createTextNode(s.cost)); meta.appendChild(c1);
      var c2 = el('span'); c2.appendChild(el('b', null, 'Time ')); c2.appendChild(document.createTextNode(s.time)); meta.appendChild(c2);
      li.appendChild(meta);
      ol.appendChild(li);
    });
    farmPanel.appendChild(ol);
    farmPanel.appendChild(el('p', 'note', 'Farming is a bet on a points programme the protocol has not promised. Size every position as money that can be lost in full, and pre-commit the exit written in the last step.'));
    d.appendChild(farmPanel);
    main.appendChild(d);
    main.appendChild(footer());
    window.scrollTo(0, 0);
  }

  // ————— live set —————
  function renderLive() {
    main.innerHTML = '';
    main.appendChild(header());
    main.appendChild(tabs('live'));
    var s = el('section', 'live');
    s.appendChild(el('h2', null, 'Already trading — set aside, never ranked'));
    s.appendChild(el('p', null, 'These protocols\u2019 tokens already trade, so the board does not guess at their value: the market has one. They are shown with their real market caps, apart from the ranked board, and they are the comparables the model calibrates on. The ' + R.live_size + ' largest by market cap:'));
    var wrap = el('div', 'tablewrap');
    var table = el('table'); var thead = el('thead'); var tr = el('tr');
    ['Protocol', 'Symbol', 'Category', 'TVL', 'Market cap (real)', '7d'].forEach(function (h, i) {
      var th = el('th', i >= 3 ? 'num' : '', h); tr.appendChild(th);
    });
    thead.appendChild(tr); table.appendChild(thead);
    var tbody = el('tbody');
    R.live.forEach(function (r) {
      var tr2 = el('tr'); tr2.style.cursor = 'default';
      var n = el('td'); n.appendChild(el('div', 'pname', r.name)); n.appendChild(el('div', 'pslug', r.slug)); tr2.appendChild(n);
      tr2.appendChild(el('td', null, r.symbol || '—'));
      tr2.appendChild(el('td', null, r.category || '—'));
      tr2.appendChild(el('td', 'money num', money(r.tvl_usd)));
      tr2.appendChild(el('td', 'money num', money(r.mcap_usd)));
      tr2.appendChild(el('td', 'pct num ' + (r.change_7d === null ? 'flat' : r.change_7d > 0 ? 'up' : r.change_7d < 0 ? 'down' : 'flat'), pct(r.change_7d)));
      tbody.appendChild(tr2);
    });
    table.appendChild(tbody); wrap.appendChild(table); s.appendChild(wrap);
    main.appendChild(s);
    main.appendChild(footer());
  }

  // ————— model —————
  function renderModel() {
    main.innerHTML = '';
    main.appendChild(header());
    main.appendChild(tabs('model'));
    var s = el('section', 'model');
    s.appendChild(el('h2', null, 'The model, stated in full'));
    s.appendChild(el('p', null, 'No protocol is scored by name. Every implied value on the board comes out of the same arithmetic, fed only by the snapshot\u2019s own figures: a protocol\u2019s TVL, its category, its seven-day TVL change, and how long it has run with no token.'));
    var f = el('div', 'formula');
    f.textContent = 'multiple(category) = (n × category median of mcap/TVL + 4 × global median) / (n + 4), clamped to [0.02, 2.50]\n' +
      'momentum = 1 + 0.35 × clamp(7d change, −50%, +100%)\n' +
      'seasoning = 0.70 + 0.30 × sqrt(min(tokenless days, 1095) / 1095)   (unknown age: 0.85)\n' +
      'implied value = TVL × multiple × momentum × seasoning';
    f.style.whiteSpace = 'pre';
    s.appendChild(f);
    s.appendChild(el('p', null, 'The comparables are the snapshot\u2019s own trading protocols — every protocol that records both a market cap and a TVL. The global median mcap/TVL across all of them is ' + R.global_median_ratio.toFixed(4) + '. A category\u2019s median is shrunk toward it in proportion to how few comps the category has, so a single rich outlier cannot carry a whole category.'));
    s.appendChild(el('h2', null, 'Calibration by category'));
    var wrap = el('div', 'tablewrap');
    var table = el('table'); var thead = el('thead'); var tr = el('tr');
    ['Category', 'Trading comps', 'Median mcap / TVL', 'Multiple used'].forEach(function (h, i) {
      tr.appendChild(el('th', i > 0 ? 'num' : '', h));
    });
    thead.appendChild(tr); table.appendChild(thead);
    var tbody = el('tbody');
    R.categories.slice().sort(function (a, b) { return b.comps - a.comps; }).forEach(function (c) {
      var tr2 = el('tr'); tr2.style.cursor = 'default';
      tr2.appendChild(el('td', null, c.category));
      tr2.appendChild(el('td', 'num', String(c.comps)));
      tr2.appendChild(el('td', 'money num', c.median_ratio === null ? '—' : c.median_ratio.toFixed(4)));
      tr2.appendChild(el('td', 'money num implied', c.multiple.toFixed(4)));
      tbody.appendChild(tr2);
    });
    table.appendChild(tbody); wrap.appendChild(table); s.appendChild(wrap);
    s.appendChild(el('h2', null, 'Confidence grades'));
    s.appendChild(el('p', null, 'Each row\u2019s grade scores the evidence behind its number: A — deep comps, complete data, calm TVL; B — fair comps and mostly complete data; C — thin comps or missing figures; D — little more than a TVL and a name. The grade never moves a rank; it tells the reader how far to trust the number beside it.'));
    s.appendChild(el('h2', null, 'What the board leaves out'));
    s.appendChild(el('p', null, 'Wrapped, staked, bridged and exchange products of tokens that already trade (WBTC and its kin) are excluded by the same rule that built the watchlist, applied to the whole snapshot — they are not launches still to come. Protocols whose token already trades are never ranked; they sit in the Already trading set at the market\u2019s own value.'));
    main.appendChild(s);
    main.appendChild(footer());
  }

  // ————— routing —————
  function route() {
    var h = location.hash || '#/';
    if (h.indexOf('#/p/') === 0) renderDetail(decodeURIComponent(h.slice(4)));
    else if (h === '#/live') renderLive();
    else if (h === '#/model') renderModel();
    else renderBoard();
    main.setAttribute('aria-busy', 'false');
  }
  window.addEventListener('hashchange', route);
  route();
})();
