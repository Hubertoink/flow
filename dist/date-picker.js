// A shared day picker, separate from the week navigator. The original form
// controls keep their ISO values, constraints and input/change handlers.
const flowDatePicker = (() => {
  const panel = document.createElement('section');
  panel.className = 'month-picker flow-day-picker';
  panel.id = 'flow-date-picker';
  panel.hidden = true;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Datum auswählen');
  panel.setAttribute('popover', 'manual');
  let field, anchor, cursor, months, unwatch;
  const keyOf = (d) => dateKey(d).padStart(10, '0');
  const sameMonth = (a, b) => a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear();
  const valid = (key) =>
    /^\d{4}-\d{2}-\d{2}$/.test(key) && key >= (field.min || '0001-01-01') && key <= (field.max || '9999-12-31');
  const deadline = () => field.id === 'td-due' || field.id === 'td-edit-due';

  function close(restore = true) {
    if (panel.hidden) return;
    const target = anchor;
    panel.hidePopover?.();
    panel.hidden = true;
    target.setAttribute('aria-expanded', 'false');
    unwatch?.();
    unwatch = null;
    field = anchor = null;
    if (restore && target.isConnected) target.focus({ preventScroll: true });
  }
  function choose(key) {
    if (key ? !valid(key) : field.required) return;
    const input = field;
    close();
    input.value = key;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function shiftMonth(date, delta) {
    const next = new Date(date);
    next.setDate(1);
    next.setMonth(next.getMonth() + delta);
    const last = new Date(next);
    last.setMonth(last.getMonth() + 1, 0);
    next.setDate(Math.min(date.getDate(), last.getDate()));
    return next;
  }
  function move(next, focus) {
    if (next.getFullYear() < 1 || next.getFullYear() > 9999) return;
    cursor = next;
    render(focus);
  }
  function render(focus) {
    const today = todayKey(),
      tomorrow = keyOf(addDays(parseDate(today), 1));
    const first = new Date(cursor);
    first.setDate(1);
    const start = monday(first),
      year = first.getFullYear();
    const label = months ? String(year) : first.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
    const period = months ? 'Jahr' : 'Monat';
    const days = Array.from({ length: 42 }, (_, i) => {
      const date = addDays(start, i),
        key = keyOf(date),
        current = key === today;
      const title = date.toLocaleDateString('de-DE', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric'
      });
      return `<button type="button" data-day="${key}" aria-label="${title}" aria-pressed="${field.value === key}"
        class="${sameMonth(first, date) ? '' : 'outside-month'} ${current ? 'calendar-today' : ''}"
        ${current ? 'aria-current="date"' : ''} tabindex="${key === keyOf(cursor) ? 0 : -1}" ${valid(key) ? '' : 'disabled'}>${date.getDate()}</button>`;
    }).join('');
    const monthGrid = () =>
      Array.from({ length: 12 }, (_, i) => {
        const date = shiftMonth(first, i - first.getMonth());
        return `<button type="button" data-month="${i}" tabindex="${i === cursor.getMonth() ? 0 : -1}"
        aria-pressed="${!!field.value && sameMonth(parseDate(field.value), date)}">${date.toLocaleDateString('de-DE', { month: 'short' })}</button>`;
      }).join('');
    panel.innerHTML = `
      <div class="month-picker-heading">
        <button type="button" data-view aria-expanded="${months}" aria-live="polite">${label}${icon('chevron-down')}</button>
        <button type="button" class="icon-button" data-step="-1" aria-label="Vorherige${months ? 's' : 'r'} ${period}">${icon('chevron-left')}</button>
        <button type="button" class="icon-button" data-step="1" aria-label="Nächste${months ? 's' : 'r'} ${period}">${icon('chevron-right')}</button>
      </div>
      ${
        months
          ? `<div class="flow-months">${monthGrid()}</div>`
          : `<div class="month-picker-weekdays" aria-hidden="true">${weekdays.map((d) => '<span>' + d.slice(0, 2) + '</span>').join('')}</div>
        <div class="month-picker-days">${days}</div>`
      }
      <div class="flow-date-actions">
        <button type="button" data-pick="${today}" ${valid(today) ? '' : 'disabled'}>Heute</button>
        <button type="button" data-pick="${tomorrow}" ${valid(tomorrow) ? '' : 'disabled'}>Morgen</button>
        ${field.required ? '' : `<button type="button" data-pick="">${deadline() ? 'Ohne Frist' : 'Löschen'}</button>`}
      </div>`;
    positionFloatingPanel(panel, anchor, true, true);
    const target = panel.querySelector(focus || '[tabindex="0"]:enabled') || panel.querySelector('[data-view]');
    target.focus({ preventScroll: true });
    if (panel.scrollHeight > panel.clientHeight) target.scrollIntoView({ block: 'nearest' });
  }
  function open(input, button = input) {
    if (input.disabled || input.readOnly) return;
    if (anchor === button) return close();
    close(false);
    field = input;
    anchor = button;
    cursor = parseDate(field.value || todayKey());
    months = false;
    const root = button.closest('dialog,#td-root') || document.body;
    root.append(panel);
    panel.classList.toggle('team-date', !!button.closest('#td-panel[data-scope="team"]'));
    panel.hidden = false;
    panel.showPopover?.();
    anchor.setAttribute('aria-expanded', 'true');
    anchor.setAttribute('aria-controls', panel.id);
    anchor.setAttribute('aria-haspopup', 'dialog');
    unwatch = dialogNavigation.watch(panel, close);
    render();
  }

  panel.onclick = (e) => {
    e.stopPropagation();
    const button = e.target.closest('button');
    if (!button) return;
    const { day, month, step, pick } = button.dataset;
    if (day) return choose(day);
    if (pick !== undefined) return choose(pick);
    if (step) return move(shiftMonth(cursor, Number(step) * (months ? 12 : 1)), `[data-step="${step}"]`);
    if (month !== undefined) {
      months = false;
      return move(shiftMonth(cursor, Number(month) - cursor.getMonth()));
    }
    months = !months;
    render();
  };
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (!panel.hidden && !panel.contains(e.target) && !anchor.contains(e.target)) close(false);
    },
    true
  );
  window.addEventListener(
    'keydown',
    (e) => {
      if (panel.hidden) {
        if (
          e.target.matches?.('input[type=date]') &&
          (['F4', ' '].includes(e.key) || (e.altKey && e.key === 'ArrowDown'))
        ) {
          e.preventDefault();
          e.stopImmediatePropagation();
          open(e.target);
        }
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (months) {
          months = false;
          render();
        } else close();
        return;
      }
      if (!panel.contains(e.target)) return;
      if (e.key === 'Tab') {
        const buttons = [...panel.querySelectorAll('button:enabled:not([tabindex="-1"])')];
        const index = buttons.indexOf(e.target) + (e.shiftKey ? -1 : 1);
        e.preventDefault();
        if (buttons[index]) buttons[index].focus();
        else close();
        return;
      }
      const col = months ? cursor.getMonth() % 3 : (cursor.getDay() + 6) % 7,
        cols = months ? 3 : 7;
      const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols, Home: -col, End: cols - 1 - col }[
        e.key
      ];
      const page = e.key === 'PageUp' ? -1 : e.key === 'PageDown' ? 1 : 0;
      if (step === undefined && !page) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (page) move(shiftMonth(cursor, page * (months || e.shiftKey ? 12 : 1)));
      else move(months ? shiftMonth(cursor, step) : addDays(cursor, step));
    },
    true
  );
  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || !e.target.matches('input[type=date]')) return;
    e.preventDefault();
    open(e.target);
  });
  document.addEventListener(
    'close',
    (e) => {
      if (!panel.hidden && e.target.contains(panel)) close(false);
    },
    true
  );
  return { open };
})();
