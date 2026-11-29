(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const elements = {
    catalog: $('catalog'), catalogList: $('catalog-list'), catalogCount: $('catalog-count'),
    search: $('search-input'), filterAll: $('filter-all'), filterAvailable: $('filter-available'),
    copySelect: $('copy-select'), readerSelect: $('reader-select'), form: $('borrow-form'),
    submit: $('borrow-submit'), formFeedback: $('borrow-feedback'), pageFeedback: $('page-feedback'),
    refresh: $('refresh-button'), loansPanel: $('loan-records'), loansBody: $('loans-body'),
    loansEmpty: $('loans-empty'), loanResults: $('loan-results'),
    tabs: { active: $('tab-active'), returned: $('tab-returned'), all: $('tab-all') },
  };
  let state = { copies: [], readers: [], loans: [] };
  let loaded = false;
  let busy = false;
  let availableOnly = false;
  let loanFilter = 'active';
  const coverColors = ['#49786a', '#7f91a0', '#b99563', '#7b8680', '#a47566', '#657f93'];

  function node(tag, className, value) {
    const item = document.createElement(tag);
    if (className) item.className = className;
    if (value !== undefined && value !== null) item.textContent = String(value);
    return item;
  }

  function feedback(target, message, kind = 'success') {
    target.textContent = message;
    target.classList.toggle('error', kind === 'error');
    target.classList.toggle('info', kind === 'info');
    target.hidden = !message;
  }

  function dateLabel(value) {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    return new Intl.DateTimeFormat('zh-CN', {
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
    }).format(date);
  }

  function matchesSearch(title, copyId) {
    const query = elements.search.value.trim().toLocaleLowerCase('zh-CN');
    return !query || String(title).toLocaleLowerCase('zh-CN').includes(query) || String(copyId).toLocaleLowerCase('zh-CN').includes(query);
  }

  function statusBadge(available, returned = false) {
    return node('span', `status status-${available ? (returned ? 'returned' : 'available') : 'borrowed'}`, available ? (returned ? '已归还' : '可借阅') : '借阅中');
  }

  function emptyCatalog(title, detail) {
    const empty = node('div', 'empty-state');
    const symbol = node('span', 'empty-symbol', '▤');
    symbol.setAttribute('aria-hidden', 'true');
    empty.append(symbol, node('p', '', title), node('span', '', detail));
    elements.catalogList.replaceChildren(empty);
  }

  function chooseCopy(copy) {
    if (busy || !loaded || !copy.available) return;
    elements.copySelect.value = String(copy.id);
    elements.copySelect.removeAttribute('aria-invalid');
    feedback(elements.formFeedback, `已选择《${copy.title}》（副本 ${copy.id}），请选择读者并确认借阅。`, 'info');
    elements.form.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
    elements.readerSelect.focus({ preventScroll: true });
  }

  function renderCatalog() {
    const copies = state.copies.filter((copy) => (!availableOnly || copy.available) && matchesSearch(copy.title, copy.id));
    elements.catalogCount.textContent = `${state.copies.length} 本副本`;
    elements.filterAll.classList.toggle('active', !availableOnly);
    elements.filterAll.setAttribute('aria-pressed', String(!availableOnly));
    elements.filterAvailable.classList.toggle('active', availableOnly);
    elements.filterAvailable.setAttribute('aria-pressed', String(availableOnly));
    if (!copies.length) {
      emptyCatalog(state.copies.length ? '没有找到符合条件的图书' : '馆藏中还没有图书', state.copies.length ? '试试其他书名、副本编号，或切换到「全部」。' : '请先在图书馆数据库中添加图书副本。');
      return;
    }
    const fragment = document.createDocumentFragment();
    copies.forEach((copy) => {
      const row = node('article', 'book-row');
      const cover = node('div', 'book-cover', String(copy.title).slice(0, 1));
      const index = state.copies.indexOf(copy);
      cover.style.setProperty('--book-color', coverColors[index % coverColors.length]);
      cover.setAttribute('aria-hidden', 'true');
      const info = node('div', 'book-info');
      info.append(node('h3', 'book-title', copy.title), node('p', 'book-author', copy.author || '作者未录入'), node('span', 'book-code', `副本 ${copy.id}`));
      const end = node('div', 'book-row-end');
      const button = node('button', 'book-action', copy.available ? '借阅' : '已借出');
      button.type = 'button';
      button.disabled = busy || !loaded || !copy.available;
      button.setAttribute('aria-label', copy.available ? `借阅《${copy.title}》，副本 ${copy.id}` : `《${copy.title}》副本 ${copy.id} 已借出`);
      button.addEventListener('click', () => chooseCopy(copy));
      end.append(statusBadge(copy.available), button);
      row.append(cover, info, end);
      fragment.append(row);
    });
    elements.catalogList.replaceChildren(fragment);
  }

  function renderSelects() {
    const copyId = elements.copySelect.value;
    const readerId = elements.readerSelect.value;
    const available = state.copies.filter((copy) => copy.available);
    const copyPlaceholder = node('option', '', available.length ? '请选择可借图书副本' : '暂无可借图书副本');
    copyPlaceholder.value = '';
    const readerPlaceholder = node('option', '', state.readers.length ? '请选择借阅读者' : '暂无读者，请先录入读者');
    readerPlaceholder.value = '';
    elements.copySelect.replaceChildren(copyPlaceholder);
    elements.readerSelect.replaceChildren(readerPlaceholder);
    available.forEach((copy) => {
      const option = node('option', '', `${copy.title} · ${copy.id}`);
      option.value = String(copy.id);
      elements.copySelect.append(option);
    });
    state.readers.forEach((reader) => {
      const option = node('option', '', `${reader.name} · ${reader.id}`);
      option.value = String(reader.id);
      elements.readerSelect.append(option);
    });
    if (available.some((copy) => String(copy.id) === copyId)) elements.copySelect.value = copyId;
    if (state.readers.some((reader) => String(reader.id) === readerId)) elements.readerSelect.value = readerId;
    updateControls();
  }

  function renderLoans() {
    const active = state.loans.filter((loan) => !loan.returnedAt);
    const returned = state.loans.filter((loan) => loan.returnedAt);
    $('active-count').textContent = String(active.length);
    $('returned-count').textContent = String(returned.length);
    Object.entries(elements.tabs).forEach(([name, tab]) => {
      tab.classList.toggle('active', loanFilter === name);
      tab.setAttribute('aria-pressed', String(loanFilter === name));
    });
    const filtered = (loanFilter === 'active' ? active : loanFilter === 'returned' ? returned : state.loans)
      .filter((loan) => matchesSearch(loan.title, loan.copyId))
      .slice().sort((a, b) => String(b.borrowedAt).localeCompare(String(a.borrowedAt)));
    elements.loanResults.textContent = `${elements.search.value.trim() ? '搜索结果 · ' : ''}共 ${filtered.length} 条记录`;
    const fragment = document.createDocumentFragment();
    filtered.forEach((loan) => {
      const row = node('tr');
      const bookCell = node('td');
      bookCell.append(node('p', 'loan-book-title', loan.title), node('span', 'loan-copy-id', `副本 ${loan.copyId}`));
      const readerCell = node('td');
      readerCell.dataset.label = '借阅读者';
      const reader = node('div', 'loan-reader');
      const avatar = node('span', 'reader-avatar', String(loan.readerName || '读').slice(0, 1));
      avatar.setAttribute('aria-hidden', 'true');
      reader.append(avatar, node('span', '', loan.readerName || '未命名读者'));
      readerCell.append(reader);
      const borrowedCell = node('td');
      borrowedCell.dataset.label = '借出时间';
      borrowedCell.append(node('span', 'loan-date', dateLabel(loan.borrowedAt)));
      const returnedCell = node('td');
      returnedCell.dataset.label = '归还时间';
      returnedCell.append(node('span', 'loan-date', dateLabel(loan.returnedAt)));
      const statusCell = node('td');
      statusCell.dataset.label = '状态';
      statusCell.append(statusBadge(Boolean(loan.returnedAt), true));
      const actionCell = node('td', 'action-column');
      if (loan.returnedAt) {
        actionCell.append(node('span', 'finished-label', '已完成'));
      } else {
        const button = node('button', 'return-button', '办理归还 ↙');
        button.type = 'button';
        button.disabled = busy || !loaded;
        button.setAttribute('aria-label', `归还${loan.readerName || '读者'}借阅的《${loan.title}》，副本 ${loan.copyId}`);
        button.addEventListener('click', () => returnLoan(loan));
        actionCell.append(button);
      }
      row.append(bookCell, readerCell, borrowedCell, returnedCell, statusCell, actionCell);
      fragment.append(row);
    });
    elements.loansBody.replaceChildren(fragment);
    elements.loansEmpty.hidden = filtered.length > 0;
    if (!filtered.length) {
      const searching = Boolean(elements.search.value.trim());
      $('loans-empty-title').textContent = searching ? '没有找到匹配的借阅记录' : loanFilter === 'returned' ? '暂无归还记录' : loanFilter === 'active' ? '当前没有借出的图书' : '暂无借阅记录';
      $('loans-empty-description').textContent = searching ? '尝试其他书名或副本编号，或清空上方搜索框。' : loanFilter === 'returned' ? '办理归还后，记录会保存在这里。' : '在上方选择图书和读者，即可办理借阅。';
    }
  }

  function render() {
    $('total-copies').textContent = String(state.copies.length);
    $('available-copies').textContent = String(state.copies.filter((copy) => copy.available).length);
    $('active-loans').textContent = String(state.loans.filter((loan) => !loan.returnedAt).length);
    $('returned-loans').textContent = String(state.loans.filter((loan) => loan.returnedAt).length);
    renderCatalog();
    renderSelects();
    renderLoans();
  }

  function updateControls() {
    elements.copySelect.disabled = busy || !loaded || !state.copies.some((copy) => copy.available);
    elements.readerSelect.disabled = busy || !loaded || !state.readers.length;
    elements.submit.disabled = busy || !loaded || !state.readers.length || !state.copies.some((copy) => copy.available);
    elements.refresh.disabled = busy;
    elements.submit.replaceChildren(document.createTextNode(busy ? '正在处理…' : '确认借阅'), node('span', '', '↗'));
    elements.submit.lastElementChild.setAttribute('aria-hidden', 'true');
    elements.catalog.setAttribute('aria-busy', String(busy));
    elements.loansPanel.setAttribute('aria-busy', String(busy));
  }

  async function api(url, options) {
    let response;
    try {
      response = await fetch(url, { cache: 'no-store', ...options });
    } catch (_) {
      throw new Error('连接服务器失败，请确认服务已启动后点击「刷新数据」重试。');
    }
    let result;
    try {
      result = await response.json();
    } catch (_) {
      throw new Error('服务器返回的数据无法读取，请稍后刷新重试。');
    }
    if (!result || typeof result !== 'object') throw new Error('服务器返回的数据格式不完整，请刷新重试。');
    if (!response.ok || result.error) throw new Error(result.error || `操作失败（${response.status}），请刷新数据后重试。`);
    return result;
  }

  async function readState() {
    const result = await api('/api/state');
    if (!Array.isArray(result.copies) || !Array.isArray(result.readers) || !Array.isArray(result.loans)) {
      throw new Error('服务器返回的数据格式不完整，请检查服务后重新刷新。');
    }
    state = result;
    loaded = true;
    $('sync-time').textContent = `${new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date())} 已同步`;
  }

  async function refresh() {
    if (busy) return;
    busy = true;
    updateControls();
    feedback(elements.pageFeedback, '', 'info');
    try {
      await readState();
      feedback(elements.formFeedback, '');
      elements.copySelect.removeAttribute('aria-invalid');
      elements.readerSelect.removeAttribute('aria-invalid');
    } catch (error) {
      feedback(elements.pageFeedback, error.message, 'error');
      if (!loaded) {
        emptyCatalog('馆藏暂时无法加载', '请确认服务已启动，然后点击右上角「刷新数据」。');
        elements.loanResults.textContent = '数据加载失败';
      }
    } finally {
      busy = false;
      if (loaded) render();
      updateControls();
    }
  }

  async function mutate(url, values, target) {
    if (busy) return false;
    busy = true;
    updateControls();
    renderCatalog();
    renderLoans();
    feedback(target, '正在提交，请稍候…', 'info');
    let committed = false;
    try {
      const result = await api(url, {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: new URLSearchParams(values).toString(),
      });
      committed = true;
      if (url === '/api/borrow') elements.copySelect.value = '';
      await readState();
      loanFilter = url === '/api/borrow' ? 'active' : loanFilter;
      feedback(target, result.message || '操作已完成。');
    } catch (error) {
      if (committed) {
        loaded = false;
        feedback(target, '操作已成功，但最新数据未能同步。请点击「刷新数据」后继续办理。', 'error');
      } else {
        feedback(target, error.message, 'error');
        try { await readState(); } catch (_) { /* Preserve the original actionable error. */ }
      }
    } finally {
      busy = false;
      render();
      updateControls();
    }
    return committed;
  }

  async function returnLoan(loan) {
    if (busy || !loaded) return;
    await mutate('/api/return', { loanId: String(loan.id) }, elements.pageFeedback);
    elements.pageFeedback.scrollIntoView({ behavior: 'auto', block: 'nearest' });
  }

  elements.form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy || !loaded) return;
    feedback(elements.formFeedback, '');
    elements.copySelect.removeAttribute('aria-invalid');
    elements.readerSelect.removeAttribute('aria-invalid');
    if (!elements.copySelect.value) {
      elements.copySelect.setAttribute('aria-invalid', 'true');
      feedback(elements.formFeedback, '请先选择一本可借阅的图书副本。', 'error');
      elements.copySelect.focus();
      return;
    }
    if (!elements.readerSelect.value) {
      elements.readerSelect.setAttribute('aria-invalid', 'true');
      feedback(elements.formFeedback, '请选择借阅读者，再确认借阅。', 'error');
      elements.readerSelect.focus();
      return;
    }
    const copy = state.copies.find((item) => String(item.id) === elements.copySelect.value);
    if (!copy || !copy.available) {
      feedback(elements.formFeedback, '这本副本当前不可借，请刷新数据后重新选择。', 'error');
      return;
    }
    await mutate('/api/borrow', { copyId: elements.copySelect.value, readerId: elements.readerSelect.value }, elements.formFeedback);
  });

  [elements.copySelect, elements.readerSelect].forEach((select) => select.addEventListener('change', () => {
    select.removeAttribute('aria-invalid');
    feedback(elements.formFeedback, '');
  }));
  elements.search.addEventListener('input', () => { if (loaded) { renderCatalog(); renderLoans(); } });
  elements.filterAll.addEventListener('click', () => { availableOnly = false; if (loaded) renderCatalog(); });
  elements.filterAvailable.addEventListener('click', () => { availableOnly = true; if (loaded) renderCatalog(); });
  Object.entries(elements.tabs).forEach(([name, tab]) => tab.addEventListener('click', () => { loanFilter = name; if (loaded) renderLoans(); }));
  elements.refresh.addEventListener('click', refresh);
  document.addEventListener('keydown', (event) => {
    const tag = document.activeElement && document.activeElement.tagName;
    if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey && !['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) {
      event.preventDefault();
      elements.search.focus();
    }
  });
  $('today').textContent = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' }).format(new Date());
  refresh();
})();
