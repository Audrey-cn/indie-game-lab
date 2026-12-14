// Only the active page handles focus. The game owns selection, records and launches.
export function initStorybook(resetPreview) {
  const byId = id => document.getElementById(id);
  const lobby = byId('lobby-screen'), cover = byId('book-cover'), sheet = byId('book-sheet');
  const close = byId('book-close'), practice = byId('btn-practice');
  let opener;

  function syncPage() {
    // renderLobby replaces the buttons on each selection. Project its selected
    // chapter rather than duplicating record formatting or save state here.
    const active = sheet.querySelector('.tcard.active');
    if (active) byId('route-detail').replaceChildren(...Array.from(active.children, el => el.cloneNode(true)));
    for (const grid of [byId('track-cards'), byId('cat-grid')]) {
      Array.from(grid.children).forEach((btn, i) => {
        btn.dataset.slot = i;
        btn.setAttribute('aria-pressed', String(btn.classList.contains('active') && !btn.classList.contains('locked')));
      });
    }
    if (active) byId('play-route').textContent = `练习第 ${Number(active.dataset.slot) + 1} 关 →`;
  }

  function dismiss() {
    if (sheet.hidden) return;
    sheet.hidden = true;
    cover.hidden = false;
    opener.setAttribute('aria-expanded', 'false');
    resetPreview();
    opener.focus({ preventScroll: true });
  }

  for (const tab of cover.querySelectorAll('.htab')) {
    tab.addEventListener('click', () => {
      opener = tab;
      tab.setAttribute('aria-expanded', 'true');
      cover.hidden = true;
      sheet.hidden = false;
      byId('page-title').textContent = tab.dataset.tab === 'cats' ? '猫球衣橱' : '关卡星图';
      syncPage();
      byId('pane-' + tab.dataset.tab).querySelector('.book-content').scrollTop = 0;
      close.focus({ preventScroll: true });
    });
  }
  close.onclick = dismiss;
  lobby.addEventListener('click', e => { if (e.target === lobby) dismiss(); });
  // A paused run can return to the title after a quick launch from either page.
  for (const id of ['btn-pause-lobby', 'btn-res-lobby']) byId(id).addEventListener('click', dismiss);
  byId('play-route').onclick = () => practice.click();
  sheet.addEventListener('click', e => {
    const button = e.target.closest('.tcard,.cat-btn');
    if (!button) return;
    syncPage();
    // Keep keyboard focus on the replacement, even when previewing a locked cat.
    const grid = byId(button.classList.contains('tcard') ? 'track-cards' : 'cat-grid');
    grid.children[button.dataset.slot]?.focus({ preventScroll: true });
  });
  document.addEventListener('keydown', e => {
    if (lobby.hidden || sheet.hidden) return;
    if (e.key === 'Escape') dismiss();
    if (e.key !== 'Tab') return;
    const last = byId(byId('pane-tracks').hidden ? 'btn-cat-go' : 'play-route');
    if (e.target === (e.shiftKey ? close : last)) {
      e.preventDefault();
      (e.shiftKey ? last : close).focus();
    }
  });
}
