(() => {
  const cal =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 11h18m-14 4h3"/></svg>';
  const tick = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>';
  const listIcon =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 6 2 2 4-5M12 6h9M3 16l2 2 4-5m3 3h9"/></svg>';
  const after = (n) => dateKey(addDays(parseDate(todayKey()), n));
  const short = (d) => dayLabel(d, { weekday: 'short', day: '2-digit', month: '2-digit' });
  const weekday = (d) => dayLabel(d, { weekday: 'short' });
  // Keep private scheduling separate from data, which is exported and shared.
  const team = window.flowTeam;
  const userId = team?.bootstrap.member.userId;
  const localKey = 'flow-personal-todos-v1';
  let items = [],
    scope = 'mine',
    filter = '',
    lastClaim = '',
    busy = false,
    reading = false,
    epoch = 0;
  const drafts = new Map();
  const self = () => team?.bootstrap.member.personId;
  const person = (id) => data.people.find((p) => p.id === id);
  const who = (id) => person(id)?.name || 'Unbekannt';
  const mine = (t) => t.mine;
  const badge = (id, label) =>
    '<span class="td-owner" style="--user:' +
    (person(id)?.color || 'var(--muted)') +
    '"><i></i>' +
    esc(label || who(id)) +
    '</span>';
  const openBtn = (id, label, content, cls = '') =>
    '<button type="button" class="td-icon ' +
    cls +
    '" id="' +
    id +
    '" aria-label="' +
    label +
    '" title="' +
    label +
    '">' +
    content +
    '</button>';
  $('.footer').insertAdjacentHTML(
    'beforeend',
    '<div id="td-root"><button id="td-trigger" aria-label="To-dos" aria-haspopup="dialog" aria-controls="td-panel" aria-expanded="false">' +
      listIcon +
      ' To-dos <span></span></button><section id="td-panel" role="dialog" aria-label="To-dos" hidden><div id="td-header"><strong>To-dos</strong>' +
      openBtn('td-close', 'Schließen', icon('close')) +
      '</div><div id="td-error" hidden role="alert"></div><div id="td-home"><div id="td-tabs" role="group" aria-label="Bereich"><i></i><button type="button" data-tab="mine">' +
      icon('user') +
      'Meine</button><button type="button" data-tab="team">' +
      icon('users') +
      'Team</button></div><div id="td-person" hidden></div><form id="td-quick"><div class="td-input"><input aria-label="Neues To-do" id="td-title" placeholder="To-do hinzufügen …" maxlength="100" required autocomplete="off">' +
      '<div id="td-date">' +
      openBtn('td-deadline', 'Frist hinzufügen', cal + '<span></span>') +
      '<input type="hidden" id="td-due">' +
      openBtn('td-none', 'Frist entfernen', icon('close')) +
      '</div><button id="td-add" aria-label="Hinzufügen">' +
      icon('plus') +
      '</button></div></form><div id="td-list"></div><div id="td-help">' +
      icon('grip') +
      ' Zum Einplanen auf einen Tag ziehen</div></div><div id="td-detail" hidden></div></section></div>'
  );
  const panel = $('#td-panel'),
    home = $('#td-home'),
    detail = $('#td-detail'),
    trigger = $('#td-trigger'),
    title = $('#td-title'),
    due = $('#td-due'),
    deadline = $('#td-deadline'),
    list = $('#td-list');
  let active = null,
    carried = null,
    showDone = false,
    untrackPanel,
    untrackDetail;
  if (!team) $('#td-root').setAttribute('data-local', '');

  // Both adapters use item versions. A delayed response must not overwrite a new edit.
  function localItems() {
    const stored = JSON.parse(localStorage.getItem(localKey) || '[]');
    if (!Array.isArray(stored)) throw new Error('Lokale To-dos konnten nicht geladen werden.');
    return stored;
  }
  function saveLocal(command) {
    const rows = localItems(),
      { action, id, version, name, due } = command;
    if (action === 'create') {
      rows.unshift({
        id: uid(),
        version: 1,
        name,
        due,
        author: true,
        mine: true,
        owner: true,
        shared: false,
        blocks: [],
        done: false
      });
    } else {
      const row = rows.find((t) => t.id === id);
      if (!row || row.version !== version)
        throw Object.assign(new Error('To-do in einem anderen Fenster geändert.'), { status: 409 });
      if (action === 'delete') rows.splice(rows.indexOf(row), 1);
      else if (action === 'edit') Object.assign(row, { name, due });
      else if (action === 'plan') row.blocks = command.blocks;
      else if (action === 'finish') row.done = command.done;
      else throw new Error('Keine Teamverbindung.');
      row.version++;
    }
    localStorage.setItem(localKey, JSON.stringify(rows));
    return rows;
  }
  function report(message = '') {
    const el = $('#td-error');
    el.textContent = message;
    el.hidden = !message;
    if (message && panel.hidden) toast(message);
  }
  function receive(result) {
    if (team && result.userId !== userId) {
      location.reload();
      return false;
    }
    const rows = team ? result.items : result;
    if (!Array.isArray(rows)) throw new Error('Fehler beim Laden der To-dos.');
    if (JSON.stringify(rows) !== JSON.stringify(items)) {
      items = rows;
      redraw();
    }
    return true;
  }
  async function reload() {
    if (reading || busy || carried || active || document.hidden) return;
    const start = epoch;
    reading = true;
    try {
      const result = team ? await team.todos() : localItems();
      if (start !== epoch || active || carried) return;
      receive(result);
      report();
    } catch (error) {
      if (error.status === 401) location.reload();
      else if (start === epoch) report('To-dos konnten nicht geladen werden. Erneuter Versuch folgt.');
    } finally {
      reading = false;
    }
  }
  async function save(action, t, fields = {}) {
    if (busy) return false;
    const command = { as: userId, action, ...(t ? { id: t.id, version: t.version } : {}), ...fields };
    busy = true;
    epoch++;
    report();
    panel.setAttribute('aria-busy', 'true');
    const focus = document.activeElement;
    const inside = panel.contains(focus);
    panel.inert = true;
    try {
      const result = team ? await team.todos(command) : saveLocal(command);
      return receive(result);
    } catch (error) {
      if (error.status === 401) location.reload();
      if ([403, 404, 409].includes(error.status)) {
        goHome();
        setTimeout(reload, 100);
      }
      report(error.message || 'To-do konnte nicht gespeichert werden.');
      toast(error.message || 'To-do konnte nicht gespeichert werden.');
      return false;
    } finally {
      busy = false;
      panel.inert = false;
      panel.removeAttribute('aria-busy');
      if (inside && focus.isConnected && !panel.hidden) focus.focus({ preventScroll: true });
    }
  }
  function placePanel() {
    const r = trigger.getBoundingClientRect();
    panel.style.right = Math.max(10, Math.min(innerWidth - r.right, innerWidth - panel.offsetWidth - 10)) + 'px';
    const bottom = Math.max(10, innerHeight - r.top + 9);
    panel.style.bottom = bottom + 'px';
    panel.style.maxHeight = Math.max(160, innerHeight - bottom - 10) + 'px';
  }
  window.addEventListener('resize', () => {
    if (!panel.hidden) placePanel();
  });
  window.addEventListener('beforeunload', (event) => {
    if (busy) {
      event.preventDefault();
      event.returnValue = '';
    }
  });
  window.addEventListener('storage', (event) => {
    if (!team && event.key === localKey) reload();
  });
  document.addEventListener('visibilitychange', reload);
  function remember() {
    drafts.set(scope, { title: title.value, due: due.value });
  }
  function restore() {
    const draft = drafts.get(scope);
    title.value = draft?.title || '';
    setDue(draft?.due || '');
  }
  function changeScope(next, whoFilter = '') {
    if (busy) return;
    remember();
    hideToast();
    scope = next;
    filter = whoFilter;
    showDone = false;
    lastClaim = '';
    restore();
    goHome();
    reveal();
    redraw();
    list.scrollTop = 0;
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      list.animate(
        [
          { opacity: 0.25, transform: 'translateY(5px)' },
          { opacity: 1, transform: 'none' }
        ],
        { duration: 280, easing: 'ease-out' }
      );
    }
  }
  $('#td-tabs').onclick = (e) => {
    const next = e.target.closest('button')?.dataset.tab;
    if (next && (next !== scope || filter)) changeScope(next);
  };
  $('#td-person').onclick = () => changeScope('team');
  window.drawTodoCounts = function () {
    if (!team) return;
    const me = self();
    document.querySelectorAll('#tokens .token').forEach((el) => {
      const id = el.dataset.person,
        n = items.filter((t) => t.shared && t.owner === id && !t.done).length;
      el.classList.toggle('td-self', id === me);
      el.querySelector('strong').textContent = who(id) + (id === me ? ' · Du' : '');
      let group = el.parentElement;
      if (!group.classList.contains('td-token')) {
        group = document.createElement('div');
        group.className = 'td-token';
        el.before(group);
        group.append(el);
      }
      group.dataset.member = id;
      group.style.setProperty('--user', person(id).color);
      group.querySelector('.td-count')?.remove();
      if (n) {
        const label = 'Offene Team-To-dos von ' + esc(who(id));
        group.insertAdjacentHTML(
          'beforeend',
          '<button class="td-count" title="' + label + '" aria-label="' + label + '">' + listIcon + n + '</button>'
        );
        group.lastElementChild.onclick = (e) => {
          e.stopPropagation();
          changeScope('team', id);
        };
      }
    });
  };
  async function claim(t) {
    if (!t.shared || t.owner || t.done || !(await save('claim', t))) return;
    lastClaim = t.id;
    filter = '';
    goHome();
    redraw();
    const token = document.querySelector('.td-self');
    if (token && !matchMedia('(prefers-reduced-motion: reduce)').matches)
      token.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.07)' }, { transform: 'scale(1)' }], {
        duration: 370
      });
    list.querySelector('[data-id="' + t.id + '"]')?.scrollIntoView({ block: 'nearest' });
    const current = items.find((row) => row.id === t.id);
    toast('Übernommen · Auch unter „Meine“', () => save('release', current), false);
  }
  async function releaseTask(t) {
    if (!t.shared || !mine(t) || t.done) return;
    if (
      t.blocks.length &&
      !confirm('Zurückgeben und deine ' + t.blocks.length + ' Planeinträge für dieses To-do entfernen?')
    )
      return;
    if (await save('release', t)) {
      lastClaim = '';
      goHome();
      redraw();
      toast('Für das Team wieder verfügbar.');
    }
  }
  function tabs() {
    const team = scope === 'team';
    panel.dataset.scope = scope;
    for (const btn of $('#td-tabs').querySelectorAll('button'))
      btn.setAttribute('aria-pressed', String(btn.dataset.tab === scope));
    $('#td-person').hidden = !filter;
    $('#td-person').innerHTML = filter
      ? '<button>' + badge(filter) + ' · Alle anzeigen ' + icon('close') + '</button>'
      : '';
    $('#td-quick').hidden = !!filter;
    updateTitleHint();
    const me = self();
    $('#td-help').innerHTML =
      team && filter
        ? icon('users') + 'Übernommene Team-To-dos'
        : team
          ? icon('users') +
            ($('.td-self')
              ? 'Zum Übernehmen auf „' + esc(who(me)) + ' · Du“ ziehen'
              : 'Freie To-dos kannst du selbst übernehmen.')
          : icon('grip') + 'Zum Einplanen auf einen Tag ziehen';
  }

  const weekObserver = new MutationObserver(() => {
    if (!panel.hidden && !active) redraw();
  });
  weekObserver.observe($('#date-range'), { childList: true });
  function dueText(t) {
    if (!t.due || t.done) return '';
    const str =
      t.due === todayKey()
        ? 'Heute'
        : t.due === after(1)
          ? 'Morgen'
          : dayLabel(t.due, {
              day: '2-digit',
              month: '2-digit',
              ...(t.due.slice(0, 4) !== todayKey().slice(0, 4) ? { year: '2-digit' } : {})
            });
    const late = t.due < todayKey();
    return (
      '<span class="td-due ' +
      (late ? 'late' : t.due === todayKey() ? 'urgent' : '') +
      '" title="Frist: ' +
      esc(short(t.due)) +
      '">' +
      cal +
      (late ? 'Überfällig · ' : '') +
      str +
      '</span>'
    );
  }
  function summary(t) {
    const b = t.blocks;
    if (!b.length || t.done) return '';
    const total = b.reduce((s, x) => s + (x.start == null ? 0 : x.len), 0);
    const days = [...new Set(b.map((x) => x.date))];
    const when = days
      .map((d) => (d >= dateKey(week) && d <= dateKey(addDays(week, 6)) ? weekday(d) : short(d)))
      .join(' + ');
    const text =
      (b.length === 1 && b[0].start == null ? 'Für ' + when : when) +
      (total ? ' · ' + hours(total / 60) : '') +
      ' geplant';
    return '<small>' + icon('clock') + esc(text) + '</small>';
  }
  function row(t) {
    const team = t.shared && scope === 'team',
      free = team && !t.owner;
    const draggable = !t.done && (free || mine(t));
    const mark = mine(t)
      ? '<button class="td-check" aria-label="' +
        esc(t.name) +
        (t.done ? ' wieder öffnen' : ' abschließen') +
        '">' +
        (t.done ? tick : '') +
        '</button>'
      : '';
    const meta = team
      ? t.owner
        ? badge(t.owner, mine(t) ? 'Du' : person(t.owner)?.name || t.ownerName)
        : ''
      : t.shared
        ? '<span class="td-origin">' + icon('users') + 'Team</span>'
        : '';
    const info = meta + (mine(t) ? summary(t) : '') + dueText(t);
    const action = free
      ? '<button class="td-claim" aria-label="' + esc(t.name) + ' übernehmen">Übernehmen</button>'
      : '<button class="td-more" aria-label="Details für ' + esc(t.name) + '">' + icon('chevron-right') + '</button>';
    return (
      '<div class="td-row ' +
      (t.done ? 'finished ' : '') +
      (t.id === lastClaim ? 'td-hit' : '') +
      '" data-id="' +
      t.id +
      '" draggable="' +
      draggable +
      '"><span class="td-grip">' +
      (draggable ? icon('grip') : '') +
      '</span>' +
      mark +
      '<button class="td-name"><span>' +
      esc(t.name) +
      '</span>' +
      (info ? '<span class="td-meta">' + info + '</span>' : '') +
      '</button>' +
      action +
      '</div>'
    );
  }
  function redraw() {
    window.drawTodoCounts();
    tabs();
    const all = items.filter((t) => (scope === 'mine' ? mine(t) : t.shared && (!filter || t.owner === filter)));
    const open = all.filter((t) => !t.done),
      done = all.filter((t) => t.done);
    const n = items.filter((t) => mine(t) && !t.done).length;
    const count = Math.max(n, items.filter((t) => t.shared && !t.done).length);
    panel.style.setProperty(
      '--td-height',
      (team ? Math.min(526, 292 + count * 47) : Math.min(480, 195 + n * 44)) + 'px'
    );
    trigger.querySelector('span').textContent = n;
    trigger.title = n + ' eigene To-dos offen';
    const section = (label, arr) =>
      arr.length
        ? '<div class="td-section">' + label + ' <span>' + arr.length + '</span></div>' + arr.map(row).join('')
        : '';
    const rows =
      scope === 'team' && !filter
        ? section(
            'Noch frei',
            open.filter((t) => !t.owner)
          ) +
          section(
            'Übernommen',
            open.filter((t) => t.owner)
          )
        : open.map(row).join('');
    list.innerHTML =
      (rows || '<div class="td-empty">Keine offenen To-dos</div>') +
      (done.length
        ? '<button id="td-history" aria-expanded="' +
          showDone +
          '">' +
          icon(showDone ? 'chevron-down' : 'chevron-right') +
          'Erledigt · ' +
          done.length +
          '</button>' +
          (showDone ? done.map(row).join('') : '')
        : '');
    window.drawTodoBoard();
    applyZoom();
  }
  async function done(t) {
    if (!mine(t) || !(await save('finish', t, { done: !t.done }))) return;
    lastClaim = '';
    goHome();
    redraw();
    const saved = items.find((row) => row.id === t.id);
    toast(
      !t.done ? '„' + t.name + '“ erledigt.' : '„' + t.name + '“ wieder geöffnet.',
      () => save('finish', saved, { done: t.done }),
      false
    );
  }
  function goHome() {
    active = null;
    home.hidden = false;
    detail.hidden = true;
    $('#td-header strong').textContent = team ? 'To-dos' : 'Meine To-dos';
    $('#td-back')?.remove();
    untrackDetail?.();
    untrackDetail = null;
  }
  function reveal() {
    panel.hidden = false;
    untrackPanel ??= dialogNavigation.watch(panel, close);
    placePanel();
    trigger.setAttribute('aria-expanded', 'true');
  }
  function close() {
    lastClaim = '';
    filter = '';
    panel.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    goHome();
    untrackPanel?.();
    untrackPanel = null;
  }
  function open() {
    goHome();
    reload();
    redraw();
    reveal();
    if (!filter && matchMedia('(pointer:fine)').matches) title.focus({ preventScroll: true });
  }
  trigger.onclick = () => (panel.hidden ? open() : close());
  $('#td-close').onclick = () => {
    close();
    trigger.focus();
  };
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (!panel.hidden && !e.target.closest('#td-root,.td-pin')) close();
    },
    true
  );
  document.addEventListener(
    'keydown',
    (e) => {
      if (panel.hidden) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (active) open();
        else {
          close();
          trigger.focus();
        }
      }
      if (panel.contains(e.target) && ['ArrowLeft', 'ArrowRight'].includes(e.key)) e.stopPropagation();
    },
    true
  );
  function updateTitleHint() {
    const text = scope === 'team' ? 'To-do fürs Team' : 'Privates To-do';
    title.placeholder = text + (title.clientWidth < 205 ? ' …' : ' hinzufügen …');
    title.setAttribute('aria-label', text + ' hinzufügen');
  }
  function setDue(value) {
    due.value = value;
    const [year, month, day] = due.value.split('-');
    const label = due.value ? `Frist ändern · ${day}.${month}.${year}` : 'Frist hinzufügen';
    deadline.title = label;
    deadline.setAttribute('aria-label', label);
    deadline.querySelector('span').textContent = due.value
      ? `${day}.${month}.${year === todayKey().slice(0, 4) ? '' : year.slice(-2)}`
      : '';
    $('#td-none').hidden = !due.value;
    $('#td-date').classList.toggle('chosen', !!due.value);
  }
  new ResizeObserver(updateTitleHint).observe(title);
  setDue('');
  deadline.setAttribute('aria-haspopup', 'dialog');
  deadline.setAttribute('aria-expanded', 'false');
  deadline.onclick = () => flowDatePicker.open(due, deadline);
  due.onchange = () => {
    setDue(due.value);
    title.focus();
  };
  $('#td-none').onclick = () => {
    setDue('');
    title.focus();
  };
  $('#td-quick').onsubmit = async (e) => {
    e.preventDefault();
    const name = title.value.trim();
    if (!name) return title.focus();
    lastClaim = '';
    if (!(await save('create', null, { name, due: due.value, shared: scope === 'team' }))) return;
    title.value = '';
    setDue('');
    title.focus();
    redraw();
    list.scrollTop = 0;
  };
  list.onclick = (e) => {
    if (busy) return;
    if (e.target.closest('#td-history')) {
      showDone = !showDone;
      redraw();
      if (showDone) list.scrollTop = list.scrollHeight;
      return;
    }
    const t = items.find((t) => t.id === e.target.closest('[data-id]')?.dataset.id);
    if (!t) return;
    if (e.target.closest('.td-claim')) claim(t);
    else if (e.target.closest('.td-check')) done(t);
    else edit(t);
  };
  function range(b) {
    return b.start == null ? 'Ohne Uhrzeit' : fmtTime(b.start / 60) + '–' + fmtTime((b.start + b.len) / 60);
  }
  async function plan(t, blocks, message) {
    blocks.sort((a, b) => a.date.localeCompare(b.date) || (a.start ?? -1) - (b.start ?? -1));
    if (!(await save('plan', t, { blocks }))) return;
    const saved = items.find((row) => row.id === t.id);
    if (active?.id === t.id) edit(saved);
    if (message)
      toast(
        message,
        async () => {
          if ((await save('plan', saved, { blocks: t.blocks })) && active?.id === t.id)
            edit(items.find((row) => row.id === t.id));
        },
        false
      );
  }
  function edit(t) {
    if (busy) return;
    active = t;
    reveal();
    home.hidden = true;
    detail.hidden = false;
    untrackDetail ??= dialogNavigation.watch(detail, open);
    $('#td-header strong').textContent = t.shared ? 'Team-To-do' : 'Mein To-do';
    if (!$('#td-back'))
      $('#td-header').insertAdjacentHTML('afterbegin', openBtn('td-back', 'Zurück', icon('chevron-left')));
    $('#td-back').onclick = open;
    const canEdit = mine(t) || (!t.owner && t.author && !t.done);
    const canDelete = t.author && (!t.shared || (!t.owner && !t.done));
    const canPlan = mine(t) && !t.done;
    const rows = t.blocks
      .map(
        (b) =>
          '<div class="td-slot"><button data-slot="' +
          b.id +
          '"><span>' +
          esc(short(b.date)) +
          '</span><strong>' +
          range(b) +
          '</strong>' +
          icon('edit') +
          '</button><button class="td-icon" data-remove="' +
          b.id +
          '" title="Nur diesen Eintrag entfernen" aria-label="Nur diesen Eintrag entfernen">' +
          icon('close') +
          '</button></div>'
      )
      .join('');
    const editor =
      '<form class="td-editor"><label>Titel<input id="td-edit-name" maxlength="100" required value="' +
      esc(t.name) +
      '"></label><label>Frist<input type="date" value="' +
      esc(t.due) +
      '" id="td-edit-due"></label><button class="td-main td-save-fields" hidden>Änderungen speichern</button></form>';
    const info = t.shared
      ? '<div class="td-info">' +
        (t.done
          ? 'Erledigt'
          : t.owner
            ? badge(t.owner, mine(t) ? 'Du' : person(t.owner)?.name || t.ownerName)
            : 'Noch frei') +
        (canEdit ? '' : dueText(t)) +
        '</div>'
      : '';
    detail.innerHTML =
      (canEdit ? editor : '<h3>' + esc(t.name) + '</h3>') +
      info +
      (canPlan
        ? '<div class="td-caption">' +
          (t.shared ? 'Meine Planung · Nur für mich' : 'Im Plan') +
          '</div>' +
          rows +
          '<button class="td-link" id="td-new">' +
          icon('plus') +
          (t.blocks.length ? 'Weiteren Block planen' : 'Einplanen') +
          '</button><form id="td-slot-editor" hidden></form>'
        : '') +
      '<div class="td-bottom">' +
      (canDelete ? openBtn('td-delete', 'To-do löschen', icon('trash')) : '') +
      (mine(t)
        ? '<button class="td-link" id="td-complete">' + (t.done ? 'Wieder öffnen' : 'To-do abschließen') + '</button>'
        : !t.owner && !t.done
          ? '<button class="td-main" id="td-take">Übernehmen</button>'
          : '') +
      '<button class="td-main" id="td-ok">Zur Liste</button></div>' +
      (canPlan && t.shared
        ? '<button class="td-link" id="td-release">' + icon('undo') + 'Ans Team zurückgeben</button>'
        : '');
    if (canEdit) {
      const form = $('.td-editor');
      form.oninput = () => {
        const dirty = $('#td-edit-name').value !== t.name || $('#td-edit-due').value !== t.due;
        $('.td-save-fields').hidden = !dirty;
        for (const btn of detail.querySelectorAll('button:not(.td-save-fields):not(#td-ok)')) btn.disabled = dirty;
      };
      form.onsubmit = async (e) => {
        e.preventDefault();
        const name = $('#td-edit-name').value.trim(),
          due = $('#td-edit-due').value;
        if (!name) return $('#td-edit-name').focus();
        if (await save('edit', t, { name, due })) {
          edit(items.find((row) => row.id === t.id));
          toast('To-do gespeichert.');
        }
      };
    }
    $('#td-ok').onclick = open;
    if ($('#td-complete')) $('#td-complete').onclick = () => done(t);
    if ($('#td-release')) $('#td-release').onclick = () => releaseTask(t);
    if ($('#td-take')) $('#td-take').onclick = () => claim(t);
    if ($('#td-delete'))
      $('#td-delete').onclick = async () => {
        if (confirm('„' + t.name + '“ mit allen Planeinträgen löschen?') && (await save('delete', t))) {
          open();
          toast('To-do gelöscht.');
        }
      };
    detail.querySelectorAll('[data-remove]').forEach(
      (btn) =>
        (btn.onclick = () =>
          plan(
            t,
            t.blocks.filter((b) => b.id !== btn.dataset.remove),
            'Eintrag entfernt. Das To-do bleibt erhalten.'
          ))
    );
    detail.querySelectorAll('[data-slot]').forEach(
      (btn) =>
        (btn.onclick = () =>
          pick(
            t,
            t.blocks.find((b) => b.id === btn.dataset.slot)
          ))
    );
    if (canPlan) $('#td-new').onclick = () => pick(t);
  }
  function pick(t, b) {
    const form = $('#td-slot-editor');
    form.hidden = false;
    $('#td-new').hidden = true;
    $('.td-bottom').hidden = true;
    const ds = dates().map(dateKey),
      date = b?.date ?? (ds.includes(todayKey()) ? todayKey() : ds[0]);
    form.innerHTML =
      '<label>Tag<input required type="date" id="td-when" value="' +
      date +
      '"></label><div class="td-fields"><label>Beginn (optional)<input type="time" step="900" id="td-start" value="' +
      (b?.start != null ? fmtTime(b.start / 60) : '') +
      '"></label><label>Dauer in Minuten<input type="number" step="15" min="15" max="960" required id="td-len" value="' +
      (b?.len ?? 30) +
      '"></label></div><div id="td-warning" role="status"></div><div class="td-fields"><button type="button" class="td-link" id="td-cancel">Abbrechen</button><button class="td-main">' +
      (b ? 'Übernehmen' : 'Einplanen') +
      '</button></div>';
    const start = $('#td-start'),
      len = $('#td-len'),
      when = $('#td-when');
    const validate = () => {
      len.disabled = !start.value;
      const last = start.value && Math.round(toHour(start.value) * 60) + Number(len.value) > 1440;
      len.setCustomValidity(last ? 'Der Block endet erst am nächsten Tag.' : '');
      $('#td-warning').textContent =
        t.due && when.value > t.due
          ? 'Dieser Termin liegt nach der Frist.'
          : !dates().map(dateKey).includes(when.value)
            ? 'Dieser Tag liegt außerhalb der aktuellen Ansicht.'
            : '';
    };
    form.oninput = validate;
    validate();
    $('#td-cancel').onclick = () => edit(t);
    form.onsubmit = (e) => {
      e.preventDefault();
      const x = {
        id: b?.id ?? uid(),
        date: when.value,
        start: start.value ? Math.round(toHour(start.value) * 60) : null,
        len: Number(len.value)
      };
      if (t.blocks.some((a) => a !== b && a.date === x.date && a.start === x.start)) {
        $('#td-warning').textContent = 'Schon eingeplant. Wähle eine andere Uhrzeit.';
        return;
      }
      plan(t, [...t.blocks.filter((a) => a !== b), x]);
    };
    form.scrollIntoView({ block: 'nearest' });
  }

  function drawTodoMiniature(cell, blocks) {
    const miniatures = cell.querySelector('.day-miniatures');
    miniatures.querySelector('.td-mini')?.remove();
    if (!blocks.length) return;

    // Count each to-do once, even when it has several time slots on this day.
    const open = new Set(blocks.filter(({ t }) => !t.done).map(({ t }) => t.id)).size;
    const label = open ? (open === 1 ? '1 offenes To-do' : open + ' offene To-dos') : 'Alle To-dos erledigt';
    const lines = blocks.slice(0, 5).map(({ t, b }) => (t.done ? '✓ ' : '') + t.name + (b.start == null ? '' : '  ' + range(b)));
    if (blocks.length > lines.length) lines.push('Weitere Einträge anzeigen …');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = open ? 'td-mini' : 'td-mini finished';
    button.innerHTML = open ? listIcon + (open > 99 ? '99+' : open) : tick;
    button.dataset.tooltip = [label, ...lines].join(' · ');
    button.setAttribute('aria-label', short(cell.dataset.date) + ', ' + label + ', Tag öffnen');
    button.onclick = (event) => {
      event.stopPropagation();
      const head = cell.closest('.day-column').querySelector('.day-head');
      head.click();
      head.focus({ preventScroll: true });
    };
    miniatures.append(button);
  }

  window.drawTodoBoard = function () {
    const top =
      Math.max(
        0,
        ...[...document.querySelectorAll('.day-cell .shift')].map((el) => {
          const s = getShift(el.dataset.shift);
          return displayY(s) + editExtra(s) + 44;
        })
      ) + 24;
    document.querySelectorAll('.day-cell').forEach((cell) => {
      cell.querySelector('.td-lane')?.remove();
      const blocks = items
        .filter(mine)
        .flatMap((t) => t.blocks.filter((b) => b.date === cell.dataset.date).map((b) => ({ t, b })))
        .sort((a, b) => (a.b.start ?? -1) - (b.b.start ?? -1));
      drawTodoMiniature(cell, blocks);
      if (!blocks.length) return;
      cell.insertAdjacentHTML(
        'beforeend',
        '<section class="td-lane" style="padding-top:' +
          top +
          'px"><div class="td-lane-title">' +
          listIcon +
          'Meine To-dos</div>' +
          blocks
            .map(
              ({ t, b }) =>
                '<div class="td-entry ' +
                (t.done ? 'finished' : '') +
                '">' +
                (t.blocks.length === 1
                  ? '<button class="td-check" data-quick-done="' +
                    t.id +
                    '" aria-label="' +
                    esc(t.name) +
                    (t.done ? ' wieder öffnen' : ' abschließen') +
                    '">' +
                    (t.done ? tick : '') +
                    '</button>'
                  : '') +
                '<button class="td-pin ' +
                (t.done ? 'finished' : '') +
                '" draggable="' +
                !t.done +
                '" data-id="' +
                t.id +
                '" data-block="' +
                b.id +
                '" title="' +
                esc(t.name) +
                ' · ' +
                range(b) +
                '">' +
                (t.blocks.length === 1 ? '' : t.done ? tick : icon('grip')) +
                '<b>' +
                esc(t.name) +
                '</b>' +
                (b.start == null ? '' : '<span>' + range(b) + '</span>') +
                '</button></div>'
            )
            .join('') +
          '</section>'
      );
      cell.querySelectorAll('[data-quick-done]').forEach(
        (btn) =>
          (btn.onclick = (e) => {
            e.stopPropagation();
            done(items.find((t) => t.id === btn.dataset.quickDone));
          })
      );
      cell.querySelectorAll('.td-pin').forEach(
        (btn) =>
          (btn.onclick = (e) => {
            e.stopPropagation();
            const t = items.find((t) => t.id === btn.dataset.id);
            edit(t);
          })
      );
    });
  };
  function target(e) {
    if (!mine(carried.t)) return;
    const col = e.target.closest('.day-column');
    if (!col) return;
    const s = getShift(e.target.closest('.shift')?.dataset.shift),
      date = col.dataset.date;
    if (s && team && s.person !== self()) return;
    const len = carried.b?.len ?? 30;
    if (s && len > s.length * 60) return;
    const start = s
      ? Math.round(
          clamp(
            hourAt(col.querySelector('.day-cell'), e.clientX),
            s.start,
            Math.max(s.start, s.start + s.length - len / 60)
          ) * 60
        )
      : (carried.b?.start ?? null);
    return { col, date, start, len };
  }
  function clearMark() {
    document.querySelectorAll('.td-target').forEach((el) => {
      el.classList.remove('td-target');
      el.removeAttribute('data-placement');
    });
  }
  function finish() {
    clearMark();
    carried = null;
    document.body.classList.remove('td-dragging', 'td-taking', 'td-hover');
  }
  document.addEventListener('dragstart', (e) => {
    const row = e.target.closest('.td-row,.td-pin');
    if (!row) return;
    const t = items.find((t) => t.id === row.dataset.id);
    if (busy || !t || t.done || (t.owner && !mine(t))) {
      e.preventDefault();
      return;
    }
    carried = { t, b: t.blocks.find((b) => b.id === row.dataset.block) };
    e.dataTransfer.effectAllowed = carried.b ? 'move' : 'copy';
    e.dataTransfer.setData('application/x-flow-todo', t.id);
    requestAnimationFrame(() => {
      if (carried) {
        document.body.classList.add('td-dragging');
        document.body.classList.toggle('td-taking', !carried.t.owner);
      }
    });
  });
  document.addEventListener(
    'dragover',
    (e) => {
      if (!carried) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!carried.t.owner) {
        const valid = e.target.closest('.td-token')?.dataset.member === self();
        document.body.classList.toggle('td-hover', valid);
        e.dataTransfer.dropEffect = valid ? 'copy' : 'none';
        return;
      }
      const dest = target(e);
      if (!dest) {
        clearMark();
        e.dataTransfer.dropEffect = 'none';
        return;
      }
      e.dataTransfer.dropEffect = carried.b ? 'move' : 'copy';
      const { col, date, start } = dest;
      if (!col.classList.contains('td-target')) {
        clearMark();
        col.classList.add('td-target');
      }
      col.dataset.placement =
        short(date) +
        (start != null ? ' · ' + range(dest) : ' · Ohne Uhrzeit') +
        (carried.t.due && date > carried.t.due ? ' · Nach Frist' : '');
    },
    true
  );
  document.addEventListener(
    'drop',
    (e) => {
      if (!carried) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const dest = target(e),
        { t, b } = carried;
      finish();
      if (!t.owner) {
        if (e.target.closest('.td-token')?.dataset.member === self()) claim(t);
        return;
      }
      if (!dest) return;
      const { date, start, len } = dest;
      if (t.blocks.some((a) => a !== b && a.date === date && a.start === start)) {
        edit(t);
        pick(t);
        $('#td-when').value = date;
        $('#td-warning').textContent = 'Schon eingeplant. Wähle eine weitere Uhrzeit.';
        return;
      }
      const slot = { id: b?.id ?? uid(), date, start, len };
      plan(
        t,
        [...t.blocks.filter((a) => a !== b), slot],
        (b ? 'Verschoben' : t.blocks.length ? 'Weiterer Eintrag' : 'Eingeplant') +
          ' · ' +
          short(date) +
          (t.due && date > t.due ? ' · Nach der Frist' : '')
      );
    },
    true
  );
  document.addEventListener('dragend', finish, true);
  redraw();
  reload();
  if (team) setInterval(reload, 5000);
})();
