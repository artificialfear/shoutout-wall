/* Director page: approve/hide shoutouts, manage walls */
(function () {
  'use strict';
  var SW = window.SW, el = SW.el, $ = function (id) { return document.getElementById(id); };
  SW.initTheme();

  var state = { key: '', walls: [], wall: null, items: [], tab: 'Pending', editing: null, busy: false };
  var base = location.origin + SW.siteDir();

  var getKey = SW.savedKey, saveKey = SW.saveKey, clearKey = SW.clearKey;

  function ymd(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function niceDate(d) { return d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }); }

  function post(body) {
    body.key = state.key;
    return SW.apiPost(body).then(function (res) {
      if (res && res.auth === false) { signOut(res.error); throw new Error('auth'); }
      return res;
    });
  }

  // ---------- Sign in ----------
  function signIn(k, remember, quiet) {
    state.key = k;
    $('loginBtn').disabled = true;
    return post({ action: 'adminLogin' }).then(function (res) {
      if (!res.ok) throw new Error(res.error);
      saveKey(k, remember);
      $('loginView').classList.add('hidden');
      $('mainView').classList.remove('hidden');
      $('signOut').classList.remove('hidden');
      setWalls(res.walls, res.active);
      loadItems();
    }).catch(function (err) {
      if (!quiet && err.message !== 'auth') { $('loginError').textContent = err.message === 'timeout' ? 'Couldn\'t reach the wall.' : err.message; $('loginError').classList.remove('hidden'); }
    }).then(function () { $('loginBtn').disabled = false; });
  }

  function signOut(msg) {
    clearKey(); state.key = '';
    $('mainView').classList.add('hidden'); $('signOut').classList.add('hidden');
    $('loginView').classList.remove('hidden');
    if (msg) { $('loginError').textContent = msg; $('loginError').classList.remove('hidden'); }
  }

  $('loginBtn').addEventListener('click', function () {
    $('loginError').classList.add('hidden');
    var k = $('key').value.trim();
    if (k) signIn(k, $('remember').checked);
  });
  $('key').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('loginBtn').click(); });
  $('signOut').addEventListener('click', function () { signOut(); });

  // ---------- Walls ----------
  function setWalls(walls, active) {
    state.walls = walls || [];
    var keepId = state.wall && state.wall.id;
    var pick = state.walls.filter(function (w) { return w.id === keepId; })[0] || active || state.walls[state.walls.length - 1] || null;
    state.wall = pick;
    var sel = $('wallSelect');
    sel.innerHTML = '';
    state.walls.slice().reverse().forEach(function (w) {
      sel.appendChild(el('option', { value: w.id, text: w.title + (w.active ? '  (active)' : '') }));
    });
    if (pick) sel.value = pick.id;
    renderWallPanel();
  }

  function renderWallPanel() {
    var w = state.wall;
    if (!w) { $('activeNote').textContent = 'No walls yet. Create one below.'; return; }
    $('openToggle').checked = !!w.open;
    $('revealToggle').checked = !!w.revealed;
    var until = w.publicUntil ? new Date(w.publicUntil) : null;
    $('publicRow').classList.toggle('hidden', !w.revealed);
    if (w.revealed && until) {
      $('publicNote').textContent = w.isPublic
        ? 'Students (and anyone with the link) can see this wall until ' + niceDate(until) + '. After that only you can, from this page or the wall preview.'
        : 'Public time ended ' + niceDate(until) + ': students can\'t see this wall anymore. Pick a new date to show it again.';
      $('publicUntil').value = ymd(until);
    }
    var today = new Date();
    $('publicUntil').min = ymd(today);
    $('publicUntil').max = ymd(new Date(today.getTime() + 90 * 24 * 60 * 60 * 1000));
    $('makeActive').classList.toggle('hidden', !!w.active);
    $('activeNote').textContent = w.active
      ? 'This is the active wall: new shoutouts from students land here.'
      : 'This is an older wall. Students are sending shoutouts to a different (active) wall.';
    $('studentLink').textContent = base;
    $('wallLink').textContent = base + 'wall.html' + (w.active ? '' : '?wall=' + w.id);
    $('openWall').href = 'wall.html' + (w.active ? '' : '?wall=' + w.id) + (location.search.indexOf('api=') >= 0 ? (w.active ? '?' : '&') + location.search.slice(1) : '');
  }

  function updateWall(changes, msg) {
    changes.action = 'adminUpdateWall';
    changes.wall = state.wall.id;
    return post(changes).then(function (res) {
      if (!res.ok) { SW.toast(res.error, 'bad'); return; }
      setWalls(res.walls, res.active);
      if (msg) SW.toast(msg, 'good');
    }).catch(function (err) { if (err.message !== 'auth') SW.toast('Couldn\'t save. Try again.', 'bad'); renderWallPanel(); });
  }

  $('wallSelect').addEventListener('change', function () {
    state.wall = state.walls.filter(function (w) { return w.id === $('wallSelect').value; })[0];
    renderWallPanel();
    loadItems();
  });
  $('openToggle').addEventListener('change', function () {
    updateWall({ open: this.checked }, this.checked ? 'Students can send shoutouts.' : 'Shoutouts closed.');
  });
  $('revealToggle').addEventListener('change', function () {
    updateWall({ revealed: this.checked }, this.checked ? 'Wall revealed! Students can see it on their devices.' : 'Wall hidden from student devices.');
  });
  $('publicUntil').addEventListener('change', function () {
    if (!this.value) return;
    updateWall({ publicUntil: this.value }, 'Public until date saved.');
  });
  $('makeActive').addEventListener('click', function () { updateWall({ active: true }, 'Active wall changed.'); });
  $('newWall').addEventListener('click', function () {
    var t = $('newTitle').value.trim();
    if (t.length < 2) { SW.toast('Type a title for the new wall.', 'bad'); return; }
    post({ action: 'adminCreateWall', title: t }).then(function (res) {
      if (!res.ok) { SW.toast(res.error, 'bad'); return; }
      $('newTitle').value = '';
      state.wall = { id: res.id };
      setWalls(res.walls, res.active);
      loadItems();
      SW.toast('New wall created and set as active.', 'good');
    }).catch(function () { SW.toast('Couldn\'t create the wall.', 'bad'); });
  });
  Array.prototype.forEach.call(document.querySelectorAll('[data-copy]'), function (b) {
    b.addEventListener('click', function () {
      var text = $(b.dataset.copy).textContent;
      (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(function () { SW.toast('Copied!', 'good'); }, function () { SW.toast(text); });
    });
  });

  // ---------- Shoutouts ----------
  function loadItems(quiet) {
    if (!state.key || !state.wall) return;
    if (state.editing) return; // don't redraw while editing
    post({ action: 'adminList', wall: state.wall.id }).then(function (res) {
      if (!res.ok) { if (!quiet) SW.toast(res.error, 'bad'); return; }
      state.items = res.items || [];
      renderItems();
    }).catch(function (err) { if (!quiet && err.message !== 'auth') SW.toast('Couldn\'t load shoutouts.', 'bad'); });
  }

  function counts() {
    var c = { Pending: 0, Approved: 0, Hidden: 0 };
    state.items.forEach(function (x) { if (c[x.status] !== undefined) c[x.status]++; });
    return c;
  }

  function renderItems() {
    var c = counts();
    $('nPending').textContent = c.Pending; $('nApproved').textContent = c.Approved; $('nHidden').textContent = c.Hidden;
    Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (t) { t.setAttribute('aria-selected', String(t.dataset.tab === state.tab)); });
    var cleanPending = state.items.filter(function (x) { return x.status === 'Pending' && !x.flags; });
    $('approveClean').classList.toggle('hidden', state.tab !== 'Pending' || cleanPending.length === 0);
    $('approveClean').textContent = '✔ Approve ' + cleanPending.length + ' without flags';

    var list = state.items.filter(function (x) { return x.status === state.tab; });
    if (state.tab !== 'Pending') list.reverse();
    var q = $('queue');
    q.innerHTML = '';
    $('emptyQueue').classList.toggle('hidden', list.length > 0);
    $('emptyQueue').textContent = state.tab === 'Pending' ? 'No shoutouts waiting. 🎉' : 'Nothing here yet.';
    list.forEach(function (x) { q.appendChild(itemView(x)); });
  }

  function itemView(x) {
    var when = '';
    try { when = new Date(x.ts).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); } catch (e) { /* ignore */ }
    var meta = el('div', { class: 'qmeta' }, [el('span', { text: x.fromBand + ' · ' + when })].concat(
      (x.flags ? x.flags.split('; ') : []).map(function (f) { return el('span', { class: 'flag', text: '⚑ ' + f }); })));
    var actions = el('div', { class: 'qactions' });
    function act(label, cls, status) {
      actions.appendChild(el('button', { type: 'button', class: 'btn ' + cls, text: label, onclick: function () { setStatus([x.id], status); } }));
    }
    if (x.status !== 'Approved') act('✔ Approve', 'ok', 'Approved');
    if (x.status !== 'Hidden') act('✖ Hide', 'danger', 'Hidden');
    if (x.status === 'Hidden') act('↩ Back to pending', '', 'Pending');
    actions.appendChild(el('button', { type: 'button', class: 'btn', text: '✏️ Edit', onclick: function () { startEdit(x, wrap); } }));
    var wrap = el('div', { class: 'qitem', 'data-id': x.id }, [SW.renderCard(x, { noTilt: true }), meta, actions]);
    return wrap;
  }

  function startEdit(x, wrap) {
    state.editing = x.id;
    var from = el('input', { class: 'input', value: x.from, maxlength: '40', 'aria-label': 'From' });
    var to = el('input', { class: 'input', value: x.to, maxlength: '60', 'aria-label': 'To' });
    var msg = el('textarea', { class: 'input', maxlength: '300', 'aria-label': 'Message' });
    msg.value = x.message;
    var rm = el('input', { type: 'checkbox' });
    var box = el('div', { class: 'edit-box' }, [
      el('label', { class: 'field' }, [el('span', { text: 'From' }), from]),
      el('label', { class: 'field' }, [el('span', { text: 'To' }), to]),
      el('label', { class: 'field' }, [el('span', { text: 'Message' }), msg]),
      x.drawing ? el('label', { class: 'toggle', style: 'font-weight:600' }, [rm, 'Remove the drawing']) : null,
      el('div', { class: 'qactions' }, [
        el('button', { type: 'button', class: 'btn primary', text: 'Save', onclick: function () {
          post({ action: 'adminEdit', id: x.id, from: from.value, to: to.value, message: msg.value, removeDrawing: rm.checked }).then(function (res) {
            if (!res.ok) { SW.toast(res.error, 'bad'); return; }
            state.editing = null; SW.toast('Saved.', 'good'); loadItems();
          }).catch(function () { SW.toast('Couldn\'t save.', 'bad'); });
        } }),
        el('button', { type: 'button', class: 'btn', text: 'Cancel', onclick: function () { state.editing = null; renderItems(); } })
      ])
    ]);
    wrap.innerHTML = '';
    wrap.appendChild(box);
    from.focus();
  }

  function setStatus(ids, status) {
    if (state.busy) return;
    state.busy = true;
    // Update the screen right away, then save
    state.items.forEach(function (x) { if (ids.indexOf(x.id) >= 0) x.status = status; });
    renderItems();
    post({ action: 'adminSetStatus', ids: ids, status: status }).then(function (res) {
      if (!res.ok) { SW.toast(res.error, 'bad'); loadItems(); }
    }).catch(function (err) { if (err.message !== 'auth') { SW.toast('Couldn\'t save. Reloading.', 'bad'); loadItems(); } })
      .then(function () { state.busy = false; });
  }

  Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (t) {
    t.addEventListener('click', function () { state.tab = t.dataset.tab; state.editing = null; renderItems(); });
  });
  $('approveClean').addEventListener('click', function () {
    var ids = state.items.filter(function (x) { return x.status === 'Pending' && !x.flags; }).map(function (x) { return x.id; });
    if (ids.length) setStatus(ids, 'Approved');
  });
  $('refresh').addEventListener('click', function () { state.editing = null; loadItems(); });

  // ---------- Start ----------
  if (!SW.apiReady()) { $('setupWarn').classList.remove('hidden'); return; }
  var saved = getKey();
  if (saved) signIn(saved, SW.keyRemembered(), true);
  setInterval(function () { if (!state.busy) loadItems(true); }, 15000);
})();
