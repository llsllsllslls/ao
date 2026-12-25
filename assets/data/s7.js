
/* 罗德岛干员数据终端 — 前端逻辑
 * 数据由 tools/build_dataset.py 从公开游戏表生成，前端无任何运行时依赖。
 */
(() => {
  'use strict';

  const DATA = window.ARK_DATA;
  if (!DATA || !Array.isArray(DATA.operators)) {
    document.querySelector('#cards').innerHTML =
      '<div class="empty-state"><h3>数据加载失败</h3><p>请确认 assets/data/operators.js 与 index.html 位于同一目录层级。</p></div>';
    return;
  }

  const OPERATORS = DATA.operators;
  const OP_BY_ID = new Map(OPERATORS.map((op) => [op.id, op]));
  const ITEMS = DATA.items;
  const RANGES = DATA.ranges;
  const PROFESSIONS = DATA.professions;
  const RARITY_LABELS = { 1: '一星', 2: '二星', 3: '三星', 4: '四星', 5: '五星', 6: '六星' };
  const RARITY_ORDER = [6, 5, 4, 3, 2, 1];
  const SLOT_COLORS = ['#f0b93f', '#5ec8e5', '#e58fc3'];
  const PROFESSION_ORDER = Object.keys(PROFESSIONS).sort((a, b) => PROFESSIONS[a].order - PROFESSIONS[b].order);
  const ALL_RARITY_COUNTS = countBy(OPERATORS, (op) => op.rarity);
  const ALL_PROFESSION_COUNTS = countBy(OPERATORS, (op) => op.profession);
  const SEARCH_TAGS = Array.from(new Set(OPERATORS.flatMap((op) => op.tags || [])))
    .filter((tag) => typeof tag === 'string' && tag.trim())
    .sort((a, b) => b.length - a.length);
  const SEARCH_POSITIONS = ['近战位', '远程位', '近战', '远程'];
  const SEARCH_TIERS = ['超大杯', '大杯', '中杯'];
  const SEARCH_STOPWORDS = new Set(['干员', '角色', '查询', '查看', '查', '找', '我要', '我想', '想', '的', '有哪些', '一下', '帮我', '搜索', '搜', '推荐', '看看', '谁']);
  const SIX_STAR_TOTAL = OPERATORS.filter((op) => op.rarity === 6).length;
  const TODAY = new Date();
  const TODAY_MONTH = TODAY.getMonth() + 1;
  const TODAY_DAY = TODAY.getDate();
  const TIER_CLASS = { 超大杯: 'tier-super', 大杯: 'tier-big', 中杯: 'tier-mid' };

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  const state = {
    query: '',
    rarity: 'all',
    profession: 'all',
    subProfession: 'all',
    sort: 'rarity',
    compare: [],
  };

  let detail = null;
  let searchTimer = 0;
  let pickerTimer = 0;
  let pickerMode = null;
  let toastTimer = 0;
  const overlayStack = [];
  let focusBeforeOverlay = null;

  /* ------------------------------------------------------------------ */
  /* 基础工具                                                           */
  /* ------------------------------------------------------------------ */

  function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, (char) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[char]));
  }

  function fmt(value) {
    return Number(value || 0).toLocaleString('zh-CN');
  }

  function countBy(list, fn) {
    const result = {};
    list.forEach((item) => {
      const key = fn(item);
      result[key] = (result[key] || 0) + 1;
    });
    return result;
  }

  function stars(rarity) {
    return '★'.repeat(rarity);
  }

  function professionName(id) {
    return PROFESSIONS[id]?.name || id || '';
  }

  function phaseName(phase) {
    return `精英${phase}`;
  }

  function pad2(value) {
    return String(value).padStart(2, '0');
  }

  function formatDuration(value) {
    if (value < 0) return '无限';
    if (!value) return '';
    return `${Number(value).toFixed(value % 1 === 0 ? 0 : 1)}s`;
  }

  function birthdayLabel(op) {
    if (!op.birthday) return '未知';
    return op.birthday.text || (op.birthday.m ? `${op.birthday.m}月${op.birthday.d}日` : '未知');
  }

  function isBirthdayToday(op) {
    return Boolean(op.birthday && op.birthday.m === TODAY_MONTH && op.birthday.d === TODAY_DAY);
  }

  function todayLabel() {
    const weekdays = ['日', '一', '二', '三', '四', '五', '六'];
    return `${TODAY_MONTH}月${TODAY_DAY}日 · 星期${weekdays[TODAY.getDay()]}`;
  }

  function tierClass(tier) {
    return TIER_CLASS[tier] || '';
  }

  function formatNumber(value, digits = 0) {
    if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
    return Number(value).toLocaleString('zh-CN', { maximumFractionDigits: digits });
  }

  function debounce(fn, wait) {
    let timer = 0;
    return (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), wait);
    };
  }

  function showToast(message) {
    const toast = $('#toast');
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 2200);
  }

  function safeStorageGet(key) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  function safeStorageSet(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      /* 本地文件或隐私模式下可能不可用，不影响核心功能。 */
    }
  }

  /* ------------------------------------------------------------------ */
  /* 顶部栏与首屏统计                                                   */
  /* ------------------------------------------------------------------ */

  function initChrome() {
    window.addEventListener('scroll', () => {
      $('#topbar').classList.toggle('is-scrolled', window.scrollY > 12);
    }, { passive: true });

    $('#statOperators').textContent = fmt(OPERATORS.length);
    $('#statSkills').textContent = fmt(OPERATORS.reduce((sum, op) => sum + op.skills.length, 0));
    $('#statItems').textContent = fmt(Object.values(ITEMS).filter((item) => item.kind !== 'GOLD').length);
    const version = (DATA.meta?.dataVersion || '').replace('CN 客户端', 'CN').split('（')[0].trim();
    if (version) {
      $('.stat-version').textContent = version;
    }
  }

  function renderBirthdayBand() {
    const birthdays = OPERATORS
      .filter(isBirthdayToday)
      .sort((a, b) => b.rarity - a.rarity || a.sort - b.sort);
    $('#birthdayBand').hidden = false;
    $('#birthdayDate').textContent = todayLabel();
    $('#birthdayNote').innerHTML = birthdays.length
      ? `今天有 <strong>${birthdays.length}</strong> 位干员过生日，祝他们生日快乐。`
      : '今天没有已知生日的干员。';
    $('#birthdayMore').hidden = !birthdays.length;
    $('#birthdayList').innerHTML = birthdays
      .slice(0, 8)
      .map((op) => `
        <button class="birthday-item" type="button" data-id="${esc(op.id)}" data-rarity="${op.rarity}" aria-label="查看 ${esc(op.name)} 的档案">
          <img src="${__arkImg('avatars',op.id)}" alt="" width="180" height="180" loading="lazy">
          <span class="birthday-info">
            <span class="birthday-name">${esc(op.name)}</span>
            <span class="birthday-meta">${stars(op.rarity)} · ${esc(professionName(op.profession))}</span>
          </span>
          <span class="birthday-tag">生日快乐</span>
        </button>`)
      .join('');
  }

  function initBirthdayBand() {
    renderBirthdayBand();
    $('#birthdayList').addEventListener('click', (event) => {
      const item = event.target.closest('[data-id]');
      if (item) openDetail(item.dataset.id);
    });
    $('#birthdayMore').addEventListener('click', () => {
      state.rarity = 'all';
      state.profession = 'all';
      state.subProfession = 'all';
      state.query = '今天生日';
      $('#searchInput').value = '今天生日';
      applyFilters();
      $('#archive').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  /* ------------------------------------------------------------------ */
  /* 筛选、搜索与卡片                                                   */
  /* ------------------------------------------------------------------ */

  function initFilters() {
    const rarityButtons = [
      `<button class="pill is-active" type="button" data-filter="rarity" data-value="all" aria-pressed="true">全部<span class="pill-count">${OPERATORS.length}</span></button>`,
      ...RARITY_ORDER.map((rarity) =>
        `<button class="pill" type="button" data-filter="rarity" data-value="${rarity}" aria-pressed="false">${rarity}★<span class="pill-count">${ALL_RARITY_COUNTS[rarity] || 0}</span></button>`,
      ),
    ];
    $('#rarityFilter').innerHTML = rarityButtons.join('');

    const professionButtons = [
      `<button class="pill is-active" type="button" data-filter="profession" data-value="all" aria-pressed="true">全部<span class="pill-count">${OPERATORS.length}</span></button>`,
      ...PROFESSION_ORDER.map((id) =>
        `<button class="pill prof-${id}" type="button" data-filter="profession" data-value="${id}" aria-pressed="false"><i class="pill-dot"></i>${esc(PROFESSIONS[id].name)}<span class="pill-count">${ALL_PROFESSION_COUNTS[id] || 0}</span></button>`,
      ),
    ];
    $('#professionFilter').innerHTML = professionButtons.join('');

    const branchesByProfession = new Map(PROFESSION_ORDER.map((id) => [id, new Set()]));
    OPERATORS.forEach((op) => {
      if (branchesByProfession.has(op.profession)) branchesByProfession.get(op.profession).add(op.subProfession);
    });
    $('#branchFilter').innerHTML = [
      '<option value="all">全部</option>',
      ...PROFESSION_ORDER.map((id) => {
        const branches = Array.from(branchesByProfession.get(id)).sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));
        return `<optgroup label="${esc(PROFESSIONS[id].name)}">${branches.map((branch) => `<option value="${esc(branch)}">${esc(branch)}</option>`).join('')}</optgroup>`;
      }),
    ].join('');

    $('#branchFilter').addEventListener('change', (event) => {
      state.subProfession = event.target.value;
      applyFilters();
    });

    $('#rarityFilter').addEventListener('click', (event) => {
      const button = event.target.closest('button[data-filter]');
      if (!button) return;
      state.rarity = button.dataset.value === 'all' ? 'all' : Number(button.dataset.value);
      applyFilters();
    });

    $('#professionFilter').addEventListener('click', (event) => {
      const button = event.target.closest('button[data-filter]');
      if (!button) return;
      state.profession = button.dataset.value;
      applyFilters();
    });

    const searchInput = $('#searchInput');
    searchInput.addEventListener('input', debounce(() => {
      state.query = searchInput.value.trim();
      applyFilters();
    }, 90));
    searchInput.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        searchInput.value = '';
        state.query = '';
        applyFilters();
        searchInput.blur();
      }
    });

    $('#sortSelect').addEventListener('change', (event) => {
      state.sort = event.target.value;
      applyFilters();
    });

    $('#resetFilters').addEventListener('click', resetFilters);
    $('#emptyReset').addEventListener('click', resetFilters);

    $('#cards').addEventListener('click', (event) => {
      const card = event.target.closest('.op-card');
      if (card) openDetail(card.dataset.id);
    });
    $('#cards').addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      const card = event.target.closest('.op-card');
      if (!card) return;
      event.preventDefault();
      openDetail(card.dataset.id);
    });
  }

  function resetFilters() {
    state.query = '';
    state.rarity = 'all';
    state.profession = 'all';
    state.subProfession = 'all';
    $('#searchInput').value = '';
    $('#branchFilter').value = 'all';
    applyFilters();
  }

  function filterState() {
    return state.rarity !== 'all' || state.profession !== 'all'
      || state.subProfession !== 'all' || Boolean(state.query);
  }

  function searchText(op) {
    if (!op.__searchText) {
      op.__searchText = [
        op.name,
        op.en,
        op.number,
        op.id,
        op.subProfession,
        professionName(op.profession),
        op.position,
        `${op.rarity}星`,
        RARITY_LABELS[op.rarity],
        op.evaluation?.tier,
        birthdayLabel(op),
        ...(op.tags || []),
      ].filter(Boolean).join(' ').toLowerCase();
    }
    return op.__searchText;
  }

  function parseQuery(query) {
    const conditions = {
      rarities: [],
      professions: [],
      positions: [],
      tags: [],
      tiers: [],
      birthdayToday: false,
      free: [],
    };
    if (!query) return conditions;

    let text = String(query)
      .toLowerCase()
      .replace(/[０-９]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
      .replace(/★/g, '星')
      .replace(/[，,、。；;：:!！?？"'“”‘’()（）\[\]【】]/g, ' ');
    const numeral = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6 };

    for (const phrase of ['今天生日', '今日生日', '今天过生日', '今日寿星', '生日']) {
      if (text.includes(phrase)) {
        conditions.birthdayToday = true;
        text = text.replaceAll(phrase, ' ');
      }
    }

    for (const tier of SEARCH_TIERS) {
      if (text.includes(tier)) {
        conditions.tiers.push(tier);
        text = text.replaceAll(tier, ' ');
      }
    }

    text = text.replace(/([1-6一二三四五六])星/g, (match, digit) => {
      conditions.rarities.push(numeral[digit] || Number(digit));
      return ' ';
    });

    for (const position of SEARCH_POSITIONS) {
      if (text.includes(position)) {
        conditions.positions.push(position);
        text = text.replaceAll(position, ' ');
      }
    }

    const professionNames = PROFESSION_ORDER
      .map((id) => ({ id, name: PROFESSIONS[id].name }))
      .sort((a, b) => b.name.length - a.name.length);
    for (const profession of professionNames) {
      if (text.includes(profession.name)) {
        conditions.professions.push(profession.id);
        text = text.replaceAll(profession.name, ' ');
      }
    }

    for (const tag of SEARCH_TAGS) {
      if (text.includes(tag)) {
        conditions.tags.push(tag);
        text = text.replaceAll(tag, ' ');
      }
    }

    conditions.free = text
      .split(/\s+/)
      .map((token) => token.trim())
      .filter((token) => token && !SEARCH_STOPWORDS.has(token))
      .map((token) => token.toLowerCase());

    for (const key of ['rarities', 'professions', 'positions', 'tags', 'tiers', 'free']) {
      conditions[key] = Array.from(new Set(conditions[key]));
    }
    return conditions;
  }

  function matchesQuery(op, conditions) {
    if (conditions.rarities.length && !conditions.rarities.includes(op.rarity)) return false;
    if (conditions.professions.length && !conditions.professions.includes(op.profession)) return false;
    if (conditions.positions.length && !conditions.positions.some((position) => op.position === position || op.position.startsWith(position))) return false;
    if (conditions.tags.length && !conditions.tags.some((tag) => (op.tags || []).includes(tag))) return false;
    if (conditions.tiers.length && !conditions.tiers.includes(op.evaluation?.tier)) return false;
    if (conditions.birthdayToday && !isBirthdayToday(op)) return false;
    if (conditions.free.length) {
      const haystack = searchText(op);
      if (!conditions.free.every((token) => haystack.includes(token))) return false;
    }
    return true;
  }

  function maxUoepDps(op) {
    const variant = op.uoep?.variants?.[op.uoep.primary ?? 0];
    if (!variant) return -1;
    const values = (variant.skills || [])
      .map((item) => item?.dps)
      .filter((value) => typeof value === 'number' && value > 0);
    return values.length ? Math.max(...values) : -1;
  }

  function sortOperators(list) {
    const copy = list.slice();
    if (state.sort === 'dps') {
      copy.sort((a, b) => {
        const dpsA = maxUoepDps(a);
        const dpsB = maxUoepDps(b);
        if (dpsA !== dpsB) return dpsB - dpsA;
        return b.rarity - a.rarity || a.sort - b.sort || a.name.localeCompare(b.name, 'zh-Hans-CN');
      });
    } else if (state.sort === 'bloodwolf') {
      copy.sort((a, b) => {
        const rankA = a.evaluation?.rank ?? Number.POSITIVE_INFINITY;
        const rankB = b.evaluation?.rank ?? Number.POSITIVE_INFINITY;
        if (rankA !== rankB) return rankA - rankB;
        return b.rarity - a.rarity || a.sort - b.sort || a.name.localeCompare(b.name, 'zh-Hans-CN');
      });
    } else if (state.sort === 'order') {
      copy.sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, 'zh-Hans-CN'));
    } else if (state.sort === 'name') {
      copy.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'));
    } else {
      copy.sort((a, b) => b.rarity - a.rarity || a.sort - b.sort || a.name.localeCompare(b.name, 'zh-Hans-CN'));
    }
    // 阿米娅固定在列表首位，其余保持正常排序
    const amidx = copy.findIndex((op) => op && op.name === '阿米娅');
    if (amidx > 0) copy.unshift(copy.splice(amidx, 1)[0]);
    return copy;
  }

  function applyFilters() {
    const parsed = parseQuery(state.query);
    const filtered = OPERATORS.filter((op) => {
      if (state.rarity !== 'all' && op.rarity !== state.rarity) return false;
      if (state.profession !== 'all' && op.profession !== state.profession) return false;
      if (state.subProfession !== 'all' && op.subProfession !== state.subProfession) return false;
      return matchesQuery(op, parsed);
    });

    $$('#rarityFilter .pill').forEach((pill) => {
      const active = pill.dataset.value === String(state.rarity);
      pill.classList.toggle('is-active', active);
      pill.setAttribute('aria-pressed', String(active));
    });
    $$('#professionFilter .pill').forEach((pill) => {
      const active = pill.dataset.value === state.profession;
      pill.classList.toggle('is-active', active);
      pill.setAttribute('aria-pressed', String(active));
    });
    const branchSelect = $('#branchFilter');
    if (branchSelect) branchSelect.value = state.subProfession;

    const sorted = sortOperators(filtered);
    currentSorted = sorted;
    visibleLimit = Math.min(PAGE_INITIAL, sorted.length);
    renderCards(sorted.slice(0, visibleLimit));
    updateLoadMore();
    $('#resultMeta').innerHTML = (filterState()
      ? `找到 <strong>${sorted.length}</strong> 位干员 / 共 ${OPERATORS.length} 位`
      : `共 <strong>${OPERATORS.length}</strong> 位干员`)
      + (visibleLimit < sorted.length ? ` · 已展示 ${visibleLimit} 位` : '');
    $('#resetFilters').hidden = !filterState();

    $('#cards').hidden = sorted.length === 0;
    $('#emptyState').hidden = sorted.length !== 0;
  }

  const PAGE_INITIAL = 20;
  const PAGE_STEP = 40;
  let currentSorted = [];
  let visibleLimit = 0;

  function cardHtml(op) {
    const classLabel = professionName(op.profession);
    const tags = op.tags && op.tags.length
      ? op.tags.map((tag) => `<span class="card-tag">${esc(tag)}</span>`).join('')
      : `<span class="card-tag">${esc(op.subProfession)}</span>`;
    const tierChip = op.evaluation
      ? `<span class="tier-chip ${tierClass(op.evaluation.tier)}">${esc(op.evaluation.tier)}</span>`
      : '';
    return `
      <article class="op-card prof-${esc(op.profession)}" data-id="${esc(op.id)}" data-rarity="${op.rarity}" data-class="${esc(classLabel)}"
        tabindex="0" role="button" aria-label="查看干员 ${esc(op.name)} 的档案，${RARITY_LABELS[op.rarity] || op.rarity + '星'}，${esc(classLabel)}">
        <div class="card-head">
          <span class="class-badge">${esc(classLabel)}</span>
          <span class="card-number">${esc(op.number || op.id)}</span>
        </div>
        <div class="card-avatar-wrap">
          <span class="card-avatar-ring"></span>
          <img class="card-avatar" src="${__arkImg('avatars',op.id)}" alt="" loading="lazy" decoding="async" width="180" height="180">
        </div>
        <div class="card-body">
          <div class="card-rarity" aria-hidden="true">${stars(op.rarity)}</div>
          <h3 class="card-name">${esc(op.name)}</h3>
          <p class="card-en">${esc(op.en || '—')}</p>
          <div class="card-tags">${tierChip}${tags}</div>
        </div>
        <div class="card-foot">
          <span>${esc(op.position || '')}</span>
          <span class="card-more">查看详情<svg class="icon" aria-hidden="true"><use href="#i-arrow"></use></svg></span>
        </div>
      </article>`;
  }

  function renderCards(list) {
    $('#cards').innerHTML = list.map(cardHtml).join('');
  }

  function updateLoadMore() {
    const box = $('#loadMore');
    if (!box) return;
    const remain = currentSorted.length - visibleLimit;
    if (remain <= 0) {
      box.hidden = true;
      box.innerHTML = '';
    } else {
      const step = Math.min(PAGE_STEP, remain);
      box.hidden = false;
      box.innerHTML = `<button class="btn btn-ghost btn-load-more" type="button" id="loadMoreBtn">展开更多 · 再显示 ${step} 位（剩余 ${remain} 位）</button>`;
    }
    const meta = $('#resultMeta');
    if (meta) {
      const base = filterState()
        ? `找到 <strong>${currentSorted.length}</strong> 位干员 / 共 ${OPERATORS.length} 位`
        : `共 <strong>${OPERATORS.length}</strong> 位干员`;
      meta.innerHTML = base + (remain > 0 ? ` · 已展示 ${visibleLimit} 位` : '');
    }
  }

  function initLoadMore() {
    const box = $('#loadMore');
    if (!box) return;
    box.addEventListener('click', (event) => {
      if (!event.target.closest('#loadMoreBtn')) return;
      const next = Math.min(visibleLimit + PAGE_STEP, currentSorted.length);
      const added = currentSorted.slice(visibleLimit, next);
      if (added.length) {
        $('#cards').insertAdjacentHTML('beforeend', added.map(cardHtml).join(''));
      }
      visibleLimit = next;
      updateLoadMore();
    });
  }

  /* ------------------------------------------------------------------ */
  /* 干员详情                                                           */
  /* ------------------------------------------------------------------ */

  function defaultPlan(op) {
    return normalizePlan(op, {
      elite: maxElite(op),
      skill: op.skills.length ? 7 : 1,
      mastery: op.skills.map(() => 0),
      modules: op.modules.map(() => 0),
    });
  }

  function maxElite(op) {
    return Math.max(0, ...(op.promotion || []).map((item) => item.to));
  }

  function requiredElite(op, plan) {
    let need = 0;
    (op.skillLevels || []).forEach((level) => {
      if (level.to <= plan.skill) need = Math.max(need, level.phase);
    });
    (op.skills || []).forEach((skill, index) => {
      const target = plan.mastery[index] || 0;
      (skill.mastery || []).forEach((step) => {
        if (step.to <= target) need = Math.max(need, step.phase);
      });
    });
    (op.modules || []).forEach((module, index) => {
      if ((plan.modules[index] || 0) > 0) need = Math.max(need, module.unlockPhase);
    });
    return need;
  }

  function normalizePlan(op, source) {
    const base = {
      elite: maxElite(op),
      skill: op.skills.length ? 7 : 1,
      mastery: op.skills.map(() => 0),
      modules: op.modules.map(() => 0),
    };
    const plan = {
      elite: clamp(Number(source?.elite ?? base.elite), 0, maxElite(op)),
      skill: clamp(Number(source?.skill ?? base.skill), 1, op.skills.length ? 7 : 1),
      mastery: op.skills.map((skill, index) => {
        const target = Number(source?.mastery?.[index] ?? 0);
        return skill.masteryAvailable ? clamp(target, 0, skill.mastery.length) : 0;
      }),
      modules: op.modules.map((module, index) => {
        const target = Number(source?.modules?.[index] ?? 0);
        return clamp(target, 0, module.stages.length);
      }),
    };
    const hasMastery = plan.mastery.some((value) => value > 0);
    if (hasMastery) plan.skill = 7;
    let need = requiredElite(op, plan);
    if (need > maxElite(op)) {
      // Extra safety: drop targets that the operator cannot reach.
      plan.mastery = plan.mastery.map((value) => (maxElite(op) >= 2 ? value : 0));
      plan.modules = plan.modules.map((value, index) =>
        op.modules[index].unlockPhase <= maxElite(op) ? value : 0);
      need = requiredElite(op, plan);
    }
    plan.elite = Math.max(plan.elite, Math.min(need, maxElite(op)));
    return plan;
  }

  function clamp(value, min, max) {
    if (!Number.isFinite(value)) return min;
    return Math.min(max, Math.max(min, value));
  }

  function getItem(itemId) {
    return ITEMS[itemId] || { name: itemId, kind: 'MATERIAL', rarity: 0 };
  }

  function costChips(costs) {
    return (costs || []).map((cost) => {
      const item = getItem(cost.id);
      return `<span class="cost-chip" title="${esc(item.name)}"><img src="${__arkImg('items',cost.id)}" alt="" loading="lazy" width="20" height="20"><span>${esc(item.name)}</span><b>×${fmt(cost.n)}</b></span>`;
    }).join('');
  }

  function renderRange(rangeId, extraClass = '') {
    const range = RANGES[rangeId];
    if (!range) return '';
    const cols = Math.max(...range.rows.map((row) => row.length));
    const cells = range.rows.map((row) => [...row].map((value) =>
      `<span class="range-cell${value === '2' ? ' self' : value === '1' ? ' on' : ''}"></span>`).join('')).join('');
    return `<div class="range-grid ${extraClass}" style="--cols:${cols}" role="img" aria-label="攻击范围">${cells}</div>`;
  }

  function openDetail(id, options = {}) {
    const op = OP_BY_ID.get(id);
    if (!op) return;
    const initialPlan = options.plan ? normalizePlan(op, { ...defaultPlan(op), ...options.plan }) : defaultPlan(op);
    const wantedTab = options.tab || 'profile';
    const initialTab = wantedTab === 'team' && !teamsOfOp(op.id).length ? 'profile' : wantedTab;
    detail = {
      op,
      tab: initialTab,
      phaseIndex: clamp(options.phaseIndex ?? (op.phases.length - 1), 0, op.phases.length - 1),
      skillRanks: op.skills.map((skill, index) => {
        const requested = options.skillRanks?.[index];
        if (requested === '7' || requested === 'M3') return requested === 'M3' && skill.m3 ? 'M3' : '7';
        return skill.m3 ? 'M3' : '7';
      }),
      plan: initialPlan,
      uoepVariant: 0,
    };
    renderDetail();
    openOverlay('detailOverlay');
    const modal = $('#detailOverlay .modal');
    modal.scrollTop = 0;
  }

  function renderDetail() {
    const op = detail.op;
    const classLabel = professionName(op.profession);
    const phase = op.phases[detail.phaseIndex] || op.phases[op.phases.length - 1];
    const isCompared = state.compare.includes(op.id);
    const header = `
      <div class="detail-top" style="--portrait:url('${__arkImg('portraits',op.id)}')">
        <div class="detail-visual">
          <span class="detail-visual-ring"></span>
          <img class="detail-portrait" src="${__arkImg('portraits',op.id)}" alt="${esc(op.name)} 立绘" decoding="async">
          <span class="detail-number">${esc(op.number || op.id)}</span>
        </div>
        <div class="detail-head">
          <p class="eyebrow">OPERATOR PROFILE / ${esc(classLabel)}</p>
          <div class="detail-title-row">
            <h2 id="detailName">${esc(op.name)}</h2>
            <span class="detail-en">${esc(op.en || '')}</span>
          </div>
          <div class="detail-meta-row">
            <span class="rarity-stars" data-rarity="${op.rarity}" aria-label="${RARITY_LABELS[op.rarity] || op.rarity + '星'}">${stars(op.rarity)}</span>
            <span class="meta-dot"></span>
            <span>${esc(classLabel)} · ${esc(op.subProfession)}</span>
            <span class="meta-dot"></span>
            <span>${esc(op.position)}</span>
          </div>
          <div class="tag-row">${(op.tags || []).map((tag) => `<span class="tag">${esc(tag)}</span>`).join('')}</div>
          ${op.evaluation ? `<div class="detail-tier-row"><span class="tier-chip ${tierClass(op.evaluation.tier)}">${esc(op.evaluation.tier)}</span><span class="tier-rank-inline">血狼合约榜 #3 · 第 ${op.evaluation.rank} 名 / ${op.evaluation.total || 132}</span></div>` : ''}
          <p class="detail-trait"><span class="trait-label">特性</span><span>${op.trait}</span></p>
          <p class="detail-summary">${op.summary}</p>
          ${op.tagline ? `<p class="detail-tagline">“${op.tagline}”</p>` : ''}
          <div class="detail-actions">
            <button class="btn btn-primary btn-sm ${isCompared ? 'is-added' : ''}" type="button" data-action="detail-compare">
              <svg class="icon" aria-hidden="true"><use href="#i-${isCompared ? 'check' : 'compare'}"></use></svg>
              <span>${isCompared ? '移出对比' : '加入对比'}</span>
            </button>
            <button class="btn btn-ghost btn-sm" type="button" data-action="detail-plan">
              <svg class="icon" aria-hidden="true"><use href="#i-plus"></use></svg>养成规划
            </button>
          </div>
          <dl class="detail-facts">
            <div><dt>获取方式</dt><dd>${esc(op.obtain || '—')}</dd></div>
            <div><dt>干员编号</dt><dd>${esc(op.number || '—')}</dd></div>
            <div><dt>生日</dt><dd>${esc(birthdayLabel(op))}</dd></div>
            <div><dt>满级面板</dt><dd>${phaseName(phase.p)} Lv.${phase.maxLv}</dd></div>
          </dl>
        </div>
      </div>`;

    const opTeams = teamsOfOp(op.id);
    const tabs = `
      <div class="detail-tabs" role="tablist" aria-label="干员详情导航">
        ${[
          ['profile', '档案'],
          ['skills', `技能${op.skills.length ? `<span class="tab-count">${op.skills.length}</span>` : ''}`],
          ['evaluation', '评测'],
          ['plan', '养成规划'],
          ...(opTeams.length ? [['team', `配队<span class="tab-count">${opTeams.length}</span>`]] : []),
        ].map(([key, label]) => `
          <button class="detail-tab ${detail.tab === key ? 'is-active' : ''}" type="button" role="tab"
            aria-selected="${detail.tab === key}" data-detail-tab="${key}">${label}</button>`).join('')}
      </div>`;

    const panels = `
      <div class="detail-panels">
        <section class="tab-panel" data-panel="profile" ${detail.tab === 'profile' ? '' : 'hidden'}>${renderProfilePanel()}</section>
        <section class="tab-panel" data-panel="skills" ${detail.tab === 'skills' ? '' : 'hidden'}>${renderSkillsPanel()}</section>
        <section class="tab-panel" data-panel="evaluation" ${detail.tab === 'evaluation' ? '' : 'hidden'}>${renderEvaluationPanel()}</section>
        <section class="tab-panel" data-panel="plan" ${detail.tab === 'plan' ? '' : 'hidden'}>${renderPlanPanel()}</section>
        ${opTeams.length ? `<section class="tab-panel" data-panel="team" ${detail.tab === 'team' ? '' : 'hidden'}>${renderTeamPanel()}</section>` : ''}
      </div>`;

    $('#detailContent').innerHTML = header + tabs + panels;
  }

  function getUoepVariant(op) {
    const variants = op.uoep?.variants || [];
    if (!variants.length) return null;
    const index = detail && detail.op.id === op.id ? (detail.uoepVariant || 0) : 0;
    return variants[clamp(index, 0, variants.length - 1)];
  }

  function masteryAdvice(op, skill, index, variant) {
    if (op.rarity !== 6 || !skill.masteryAvailable) return null;
    const spBefore = skill.r7?.spCost || 0;
    const spAfter = skill.m3?.spCost || 0;
    const spRatio = spBefore > 0 ? (spBefore - spAfter) / spBefore : 0;

    if (variant) {
      const representative = new Set();
      const modeNames = [
        variant.modes?.burst?.skill,
        variant.modes?.instant?.skill,
        variant.modes?.sustain?.skill,
      ].filter(Boolean);
      for (const modeName of modeNames) {
        if (modeName.startsWith('一技能')) representative.add(0);
        if (modeName.startsWith('二技能')) representative.add(1);
        if (modeName.startsWith('三技能')) representative.add(2);
      }
      if (representative.has(index)) {
        return { label: '推荐专精', kind: 'yes', reason: 'UOEP 代表技能（爆发 / 瞬间 / 持续）' };
      }
      const dpsValues = (variant.skills || [])
        .map((item) => item?.dps)
        .filter((value) => typeof value === 'number' && value > 0);
      const maxDps = dpsValues.length ? Math.max(...dpsValues) : 0;
      const dps = variant.skills?.[index]?.dps;
      if (typeof dps === 'number' && dps > 0 && maxDps > 0 && dps >= maxDps * 0.8) {
        return { label: '推荐专精', kind: 'yes', reason: 'UOEP 主要输出技能' };
      }
      if (typeof dps === 'number' && dps > 0) {
        return { label: '不推荐', kind: 'no', reason: 'UOEP DPS 占比有限' };
      }
      return { label: '暂无参考', kind: 'muted', reason: '缺少该技能的 UOEP 输出数据' };
    }

    if (spRatio >= 0.15) {
      return { label: '推荐专精', kind: 'yes', reason: '专精后 SP 消耗明显降低' };
    }
    return { label: '暂无参考', kind: 'muted', reason: '缺少 UOEP 输出数据' };
  }

  function renderEvaluationPanel() {
    const op = detail.op;
    const isSixStar = op.rarity === 6;
    const evaluation = op.evaluation;
    const variants = op.uoep?.variants || [];
    const variant = getUoepVariant(op);
    const variantIndex = variants.length
      ? clamp(detail.uoepVariant || 0, 0, variants.length - 1)
      : 0;

    const tierCard = isSixStar ? `
      <section class="eval-card tier-card" data-tier="${evaluation ? esc(evaluation.tier) : ''}">
        <div class="eval-card-head">
          <div><span class="card-kicker">BLOOD WOLF / CONTRACT RANKING</span><h3>血狼合约榜</h3></div>
          <span class="source-pill">#3</span>
        </div>
        ${evaluation ? `
          <div class="tier-display">
            <span class="tier-chip large ${tierClass(evaluation.tier)}">${esc(evaluation.tier)}</span>
            <div class="tier-rank"><strong>#${evaluation.rank}</strong><span>/ ${evaluation.total || 132}</span></div>
          </div>
          <p class="tier-title">血狼破军《六星强度个人合约向排行榜#3》</p>
          <p class="eval-note">榜单发布于 2026-07-29。杯级按 132 人榜三等分折算：前 44 名超大杯、45–88 名大杯、89–132 名中杯，属于社区常用口径。</p>
          <a class="eval-link" href="https://www.bilibili.com/video/BV1aQ3z6cEiG" target="_blank" rel="noreferrer">查看 B 站原视频<svg class="icon" aria-hidden="true"><use href="#i-external"></use></svg></a>` : `
          <div class="eval-missing">该干员未出现在血狼合约榜 #3（2026-07-29）中，暂无杯级评价。可能是榜单发布后才实装。</div>`}
      </section>` : `
      <section class="eval-card tier-card">
        <div class="eval-card-head"><div><span class="card-kicker">BLOOD WOLF / CONTRACT RANKING</span><h3>血狼合约榜</h3></div></div>
        <div class="eval-missing">血狼合约榜只评价六星干员，本干员暂无杯级评价。</div>
      </section>`;

    const modeCards = [];
    if (variant) {
      const { modes } = variant;
      if (modes?.burst && (modes.burst.skill || modes.burst.total || modes.burst.dps)) {
        modeCards.push({
          label: 'UOEP 爆发总伤',
          value: modes.burst.total,
          unit: '',
          sub: `${modes.burst.skill || '—'}${modes.burst.dps ? ` · DPS ${formatNumber(modes.burst.dps, 0)}` : ''}`,
          accent: 'gold',
        });
      }
      if (modes?.instant && (modes.instant.skill || modes.instant.total)) {
        modeCards.push({
          label: 'UOEP 瞬间总伤',
          value: modes.instant.total,
          unit: '',
          sub: modes.instant.skill || '—',
          accent: 'cyan',
        });
      }
      if (modes?.sustain && (modes.sustain.skill || modes.sustain.dps)) {
        modeCards.push({
          label: 'UOEP 持续主目标 DPS',
          value: modes.sustain.dps,
          unit: '',
          sub: modes.sustain.skill || '—',
          accent: 'purple',
        });
      }
      if (variant.normalDps != null) {
        modeCards.push({
          label: 'UOEP 普攻 DPS',
          value: variant.normalDps,
          unit: '',
          sub: '常态攻击',
          accent: 'muted',
        });
      }
    }

    const uoepModes = modeCards.length
      ? `<div class="mode-grid">${modeCards.map((card) => `
          <div class="mode-card mode-${card.accent}">
            <span class="mode-label">${esc(card.label)}</span>
            <strong class="mode-value">${card.value == null ? '—' : formatNumber(card.value, 0)}</strong>
            <span class="mode-sub">${esc(card.sub)}</span>
          </div>`).join('')}</div>`
      : '<div class="empty-inline">UOEP 未给出该版本的爆发 / 瞬间 / 持续代表技能数据，可查看下方技能 DPS。</div>';

    const skillRows = op.skills.map((skill, index) => {
      const dps = variant?.skills?.[index]?.dps;
      const cycle = variant?.skills?.[index]?.cycleDps;
      const duration = (skill.m3 || skill.r7 || {}).duration || 0;
      const estimatedTotal = typeof dps === 'number' && dps > 0 && duration > 0 ? dps * duration : null;
      return `<tr>
        <th scope="row">技能${index + 1} · ${esc(skill.name)}</th>
        <td>${dps == null ? '—' : formatNumber(dps, 0)}</td>
        <td>${cycle == null ? '—' : formatNumber(cycle, 0)}</td>
        <td>${estimatedTotal == null ? '—' : `≈ ${formatNumber(estimatedTotal, 0)}`}</td>
      </tr>`;
    }).join('');

    const variantSelector = variants.length > 1 ? `
      <div class="variant-row">
        <span class="variant-label">模组版本</span>
        <div class="seg">
          ${variants.map((item, index) => `
            <button class="seg-btn ${index === variantIndex ? 'is-active' : ''}" type="button" data-uoep-variant="${index}"
              aria-pressed="${index === variantIndex}">${item.module === '-' ? '无模组' : `模组 ${esc(item.module)}`}</button>`).join('')}
        </div>
      </div>` : (variants.length === 1 ? `<div class="variant-row"><span class="variant-label">模组版本</span><span class="static-text">${variant.module === '-' ? '无模组' : `模组 ${esc(variant.module)}`}</span></div>` : '');

    const uoepCard = `
      <section class="eval-card uoep-card">
        <div class="eval-card-head">
          <div><span class="card-kicker">UOEP / DAMAGE PROTOCOL</span><h3>DPS 与总伤</h3></div>
          <span class="source-pill">${esc(DATA.meta?.uoepVersion || 'v0.17.0')}</span>
        </div>
        ${variant ? `
          ${variantSelector}
          ${uoepModes}
          <div class="eval-table-wrap">
            <table class="eval-skill-table">
              <thead><tr><th scope="col">技能</th><th scope="col">期间 DPS</th><th scope="col">周期 DPS</th><th scope="col">估算总伤</th></tr></thead>
              <tbody>${skillRows}</tbody>
            </table>
          </div>
          <p class="eval-note">UOEP 默认口径（满级、专精三、指定模组、0 防 0 抗单目标）。估算总伤 = 期间 DPS × M3 技能持续时间，仅对有限时长技能给出，仅供参考。</p>
          <a class="eval-link" href="https://uoep.github.io/UOEP/" target="_blank" rel="noreferrer">查看 UOEP 项目与说明<svg class="icon" aria-hidden="true"><use href="#i-external"></use></svg></a>` : `
          <div class="eval-missing">UOEP ${esc(DATA.meta?.uoepVersion || 'v0.17.0')} 暂未收录该干员的输出数据。</div>`}
      </section>`;

    const masteryRows = isSixStar && op.skills.some((skill) => skill.masteryAvailable)
      ? op.skills.filter((skill) => skill.masteryAvailable).map((skill, index) => {
          const realIndex = op.skills.indexOf(skill);
          const advice = masteryAdvice(op, skill, realIndex, variant);
          return `<tr>
            <th scope="row">技能${realIndex + 1} · ${esc(skill.name)}</th>
            <td>${skill.r7?.spCost ?? '—'} → ${skill.m3?.spCost ?? '—'}</td>
            <td><span class="advice-chip advice-${advice.kind}" title="${esc(advice.reason)}">${esc(advice.label)}</span><small class="advice-reason">${esc(advice.reason)}</small></td>
          </tr>`;
        }).join('')
      : '';

    const masteryCard = isSixStar ? `
      <section class="eval-card mastery-card">
        <div class="eval-card-head">
          <div><span class="card-kicker">MASTERY ADVISOR</span><h3>专精建议</h3></div>
          <span class="source-pill">数值参考</span>
        </div>
        ${masteryRows ? `
          <div class="eval-table-wrap">
            <table class="eval-skill-table mastery-table">
              <thead><tr><th scope="col">技能</th><th scope="col">SP 消耗（7 → M3）</th><th scope="col">建议</th></tr></thead>
              <tbody>${masteryRows}</tbody>
            </table>
          </div>` : '<div class="eval-missing">该干员的技能暂无可专精内容。</div>'}
        <p class="eval-note">专精建议由本工具结合 UOEP 代表技能、技能 DPS 与 SP 变化自动生成，不是血狼的逐技能原话；请结合使用习惯与资源判断。</p>
      </section>` : '';

    return `
      <div class="eval-intro">
        <p>本页把「社区评价」与「数值计算」分开呈现：杯级来自血狼公开合约榜，DPS / 总伤来自 UOEP，专精建议是本工具的数值参考。</p>
      </div>
      <div class="eval-layout">
        ${tierCard}
        ${uoepCard}
      </div>
      ${masteryCard}`;
  }

  function renderProfilePanel() {
    const op = detail.op;
    const phase = op.phases[detail.phaseIndex] || op.phases[op.phases.length - 1];
    const trust = op.trust || { hp: 0, atk: 0, def: 0, res: 0 };
    const statRows = [
      { label: '生命上限', value: phase.stats.hp + (trust.hp || 0), bonus: trust.hp, raw: phase.stats.hp, unit: '' },
      { label: '攻击力', value: phase.stats.atk + (trust.atk || 0), bonus: trust.atk, raw: phase.stats.atk, unit: '' },
      { label: '防御力', value: phase.stats.def + (trust.def || 0), bonus: trust.def, raw: phase.stats.def, unit: '' },
      { label: '法术抗性', value: phase.stats.res + (trust.res || 0), bonus: trust.res, raw: phase.stats.res, unit: '' },
      { label: '部署费用', value: phase.stats.cost, unit: '' },
      { label: '阻挡数', value: phase.stats.block, unit: '' },
      { label: '攻击间隔', value: phase.stats.interval, unit: 's' },
      { label: '再部署时间', value: phase.stats.respawn, unit: 's' },
    ];
    const phaseTabs = op.phases.map((item, index) => `
      <button class="phase-btn ${index === detail.phaseIndex ? 'is-active' : ''}" type="button" data-phase-index="${index}"
        aria-pressed="${index === detail.phaseIndex}">${phaseName(item.p)}</button>`).join('');

    const statTiles = statRows.map((row) => `
      <div class="stat-tile">
        <span class="stat-label">${row.label}</span>
        <span class="stat-value">${fmt(row.value)}${row.unit ? `<small>${row.unit}</small>` : ''}</span>
        ${row.bonus ? `<span class="stat-sub">含信赖 +${fmt(row.bonus)}</span>` : row.label === '攻击间隔' || row.label === '再部署时间' ? '' : '<span class="stat-sub stat-sub-empty">&nbsp;</span>'}
      </div>`).join('');

    const talents = (op.talents || []).map((talent, index) => `
      <article class="talent-card">
        <div class="talent-top">
          <span class="talent-index">TALENT ${pad2(index + 1)}</span>
          <span class="pill-soft">${phaseName(talent.phase)}解锁</span>
        </div>
        <h4>${esc(talent.name)}</h4>
        <div class="rich-text talent-desc">${talent.desc}</div>
        ${(talent.upgrades || []).map((upgrade) => `
          <div class="talent-upgrade">
            <span class="pill-gold">潜能${upgrade.pot}</span>
            <div class="rich-text">${upgrade.desc}</div>
          </div>`).join('')}
      </article>`).join('');

    const modules = (op.modules || []).map((module) => {
      const condition = `${phaseName(module.unlockPhase)}${module.unlockLevel ? ` Lv.${module.unlockLevel}` : ''}解锁`;
      return `
        <article class="module-card">
          <span class="module-type">${esc(module.type)}</span>
          <h4>${esc(module.name)}</h4>
          <p class="module-cond">${condition}${module.mission ? ' · 需完成解锁任务' : ''}</p>
          <div class="module-stages">${module.stages.map((stage) => `<span>等级${stage.to}</span>`).join('')}</div>
        </article>`;
    }).join('');

    return `
      <div class="profile-layout">
        <section class="info-card stats-card">
          <div class="info-card-head">
            <div><span class="card-kicker">STATS</span><h3>面板数据</h3></div>
            <div class="phase-tabs" role="group" aria-label="精英阶段">${phaseTabs}</div>
          </div>
          <div class="stat-grid">${statTiles}</div>
          <div class="dps-strip">
            <div class="dps-strip-main">
              <span class="dps-kicker">BASE ATTACK DPS</span>
              <strong>${formatNumber(op.basicDps, 1)}</strong>
              <span class="dps-caption">满级普攻 DPS</span>
            </div>
            <p>按满级攻击力（含信赖）÷ 攻击间隔计算，不含技能、天赋与模组；医疗等职业仅作攻击频率参考。</p>
          </div>
          <p class="info-note">展示各精英阶段满级面板，已计入满信赖加成。攻击间隔与再部署时间的单位为秒。</p>
        </section>
        <section class="info-card range-card">
          <div class="info-card-head">
            <div><span class="card-kicker">RANGE</span><h3>攻击范围</h3></div>
            <span class="range-id">${esc(phase.range || '—')}</span>
          </div>
          <div class="range-showcase">${renderRange(phase.range, '')}</div>
          <dl class="range-facts">
            <div><dt>当前阶段</dt><dd>${phaseName(phase.p)} · Lv.${phase.maxLv}</dd></div>
            <div><dt>职业分支</dt><dd>${esc(op.subProfession)}</dd></div>
            <div><dt>稀有度</dt><dd class="rarity-text" data-rarity="${op.rarity}">${stars(op.rarity)}</dd></div>
          </dl>
        </section>
      </div>

      <div class="detail-section">
        <div class="section-bar">
          <div><span class="card-kicker">TALENTS</span><h3>天赋</h3></div>
          <span class="section-count">${op.talents.length} 项</span>
        </div>
        ${talents || '<div class="empty-inline">该干员没有可展示的天赋。</div>'}
      </div>

      <div class="detail-section">
        <div class="section-bar">
          <div><span class="card-kicker">MODULES</span><h3>模组</h3></div>
          <span class="section-count">${op.modules.length} 个</span>
        </div>
        ${modules || '<div class="empty-inline">该干员尚未实装可升级模组。</div>'}
        ${op.modules.length ? '<p class="info-note">模组的解锁条件与三个等级的所需材料可在「养成规划」中逐级计算。</p>' : ''}
      </div>`;
  }

  function renderSkillsPanel() {
    const op = detail.op;
    if (!op.skills.length) {
      return '<div class="empty-inline tall">该干员没有可升级技能。</div>';
    }
    const variant = getUoepVariant(op);
    return op.skills.map((skill, index) => {
      const rank = detail.skillRanks[index] || (skill.m3 ? 'M3' : '7');
      const level = rank === 'M3' && skill.m3 ? skill.m3 : skill.r7;
      const meta = [];
      if (level.type) meta.push(`<span class="meta-chip">${esc(level.type)}</span>`);
      if (level.spType) meta.push(`<span class="meta-chip">${esc(level.spType)}</span>`);
      if (level.spCost > 0) meta.push(`<span class="meta-chip">消耗 SP <b>${level.spCost}</b></span>`);
      if (level.initSp > 0) meta.push(`<span class="meta-chip">初始 SP <b>${level.initSp}</b></span>`);
      if (level.duration > 0) meta.push(`<span class="meta-chip">持续 <b>${formatDuration(level.duration)}</b></span>`);
      if (level.duration < 0) meta.push('<span class="meta-chip">持续时间 <b>无限</b></span>');
      const uoepSkill = variant?.skills?.[index];
      if (typeof uoepSkill?.dps === 'number' && uoepSkill.dps > 0) {
        meta.push(`<span class="meta-chip meta-uoep">UOEP 专三 DPS <b>${formatNumber(uoepSkill.dps, 0)}</b></span>`);
      }
      const advice = masteryAdvice(op, skill, index, variant);
      if (advice) {
        meta.push(`<span class="advice-chip advice-${advice.kind}" title="${esc(advice.reason)}">${esc(advice.label)}</span>`);
      }
      const range = level.range && RANGES[level.range]
        ? `<div class="skill-range-wrap"><span>技能范围</span>${renderRange(level.range, 'mini')}</div>`
        : '';
      return `
        <article class="skill-card">
          <div class="skill-head">
            <div class="skill-order">${pad2(skill.order)}</div>
            <div class="skill-head-main">
              <div class="skill-title-row">
                <h3>${esc(skill.name)}</h3>
                <span class="skill-type">${esc(skill.type || '')}</span>
              </div>
              <div class="skill-rank-switch" role="group" aria-label="技能等级">
                <button class="rank-btn ${rank === '7' ? 'is-active' : ''}" type="button" data-skill-index="${index}" data-skill-rank="7" aria-pressed="${rank === '7'}">等级 7</button>
                ${skill.m3 ? `<button class="rank-btn ${rank === 'M3' ? 'is-active' : ''}" type="button" data-skill-index="${index}" data-skill-rank="M3" aria-pressed="${rank === 'M3'}">专精三</button>` : ''}
              </div>
            </div>
          </div>
          <div class="skill-body">
            <div class="skill-main">
              <div class="skill-desc rich-text">${level.desc}</div>
              <div class="skill-meta">${meta.join('')}</div>
              ${skill.masteryAvailable ? '<p class="skill-cost-note">专精材料与训练时间可在「养成规划」中查看。</p>' : ''}
            </div>
            ${range}
          </div>
        </article>`;
    }).join('');
  }

  function computePlan(op, plan) {
    const promo = (op.promotion || []).filter((item) => item.to <= plan.elite);
    const levels = (op.skillLevels || []).filter((item) => item.to <= plan.skill);
    const masteries = [];
    const modules = [];

    (op.skills || []).forEach((skill, skillIndex) => {
      const target = plan.mastery[skillIndex] || 0;
      (skill.mastery || []).forEach((step) => {
        if (step.to <= target) masteries.push({ ...step, skill, skillIndex });
      });
    });

    (op.modules || []).forEach((module, moduleIndex) => {
      const target = plan.modules[moduleIndex] || 0;
      (module.stages || []).forEach((stage) => {
        if (stage.to <= target) modules.push({ ...stage, module, moduleIndex });
      });
    });

    const totals = new Map();
    const addCosts = (costs) => {
      (costs || []).forEach((cost) => totals.set(cost.id, (totals.get(cost.id) || 0) + cost.n));
    };
    promo.forEach((item) => addCosts(item.costs));
    levels.forEach((item) => addCosts(item.costs));
    masteries.forEach((item) => addCosts(item.costs));
    modules.forEach((item) => addCosts(item.costs));

    const entries = Array.from(totals.entries()).map(([id, count]) => ({
      id,
      count,
      item: getItem(id),
    }));
    const materials = entries
      .filter((entry) => entry.item.kind !== 'GOLD')
      .sort((a, b) => (b.item.rarity || 0) - (a.item.rarity || 0) || b.count - a.count || a.item.name.localeCompare(b.item.name, 'zh-Hans-CN'));
    const gold = entries
      .filter((entry) => entry.item.kind === 'GOLD')
      .reduce((sum, entry) => sum + entry.count, 0);

    return {
      promo,
      levels,
      masteries,
      modules,
      entries,
      materials,
      gold,
      materialKinds: materials.length,
      materialPieces: materials.reduce((sum, entry) => sum + entry.count, 0),
      hasAny: entries.length > 0,
    };
  }

  function planTargets(op, plan) {
    const parts = [`精英${plan.elite}`];
    if (op.skills.length) parts.push(`技能等级${plan.skill}`);
    const masteries = plan.mastery
      .map((target, index) => target > 0 ? `技能${index + 1}·专精${['一', '二', '三'][target - 1] || target}` : null)
      .filter(Boolean);
    parts.push(masteries.length ? masteries.join('、') : '无专精');
    if (op.modules.length) {
      const modules = plan.modules
        .map((target, index) => target > 0 ? `「${op.modules[index].name}」等级${target}` : null)
        .filter(Boolean);
      parts.push(modules.length ? `模组${modules.join('、')}` : '模组未解锁');
    }
    return parts;
  }

  function renderPlanPanel() {
    const op = detail.op;
    detail.plan = normalizePlan(op, detail.plan);
    const plan = detail.plan;
    const computed = computePlan(op, plan);
    const need = requiredElite(op, plan);
    const hasMastery = plan.mastery.some((value) => value > 0);
    const hasModules = plan.modules.some((value) => value > 0);

    const eliteButtons = maxElite(op) === 0
      ? '<span class="static-text">该干员没有精英化阶段</span>'
      : Array.from({ length: maxElite(op) + 1 }, (_, index) => {
          const disabled = index < need;
          return `<button class="seg-btn ${plan.elite === index ? 'is-active' : ''}" type="button" data-plan-elite="${index}"
            ${disabled ? 'disabled' : ''} aria-pressed="${plan.elite === index}"
            ${disabled ? 'title="当前技能、专精或模组目标需要更高的精英阶段"' : ''}>精英${index}</button>`;
        }).join('');

    const skillButtons = !op.skills.length
      ? '<span class="static-text">该干员没有可升级技能</span>'
      : Array.from({ length: 7 }, (_, index) => index + 1).map((level) => {
          const disabled = hasMastery && level < 7;
          return `<button class="seg-btn ${plan.skill === level ? 'is-active' : ''}" type="button" data-plan-skill="${level}"
            ${disabled ? 'disabled' : ''} aria-pressed="${plan.skill === level}"
            ${disabled ? 'title="已选择专精目标，技能等级需为 7"' : ''}>${level}</button>`;
        }).join('');

    const masteryRows = op.skills.length && op.skills.some((skill) => skill.masteryAvailable)
      ? op.skills.map((skill, index) => {
          if (!skill.masteryAvailable) {
            return `<div class="plan-row">
              <span class="plan-row-name">技能${index + 1} · ${esc(skill.name)}<span class="plan-row-sub">该技能没有专精</span></span>
              <span class="static-text">—</span>
            </div>`;
          }
          const current = plan.mastery[index] || 0;
          return `<div class="plan-row">
            <span class="plan-row-name">技能${index + 1} · ${esc(skill.name)}<span class="plan-row-sub">${skill.mastery.length ? '可专精至三' : '无专精'}</span></span>
            <div class="seg">
              ${[0, 1, 2, 3].map((mastery) => {
                const disabled = mastery > skill.mastery.length;
                return `<button class="seg-btn ${current === mastery ? 'is-active' : ''}" type="button" data-plan-mastery="${mastery}" data-skill-index="${index}"
                  ${disabled ? 'disabled' : ''} aria-pressed="${current === mastery}">${mastery === 0 ? '无' : `专${['一', '二', '三'][mastery - 1]}`}</button>`;
              }).join('')}
            </div>
          </div>`;
        }).join('')
      : '<div class="plan-row"><span class="plan-row-name">专精<span class="plan-row-sub">该干员的技能暂无可专精内容</span></span><span class="static-text">—</span></div>';

    const moduleRows = op.modules.length
      ? op.modules.map((module, index) => {
          const current = plan.modules[index] || 0;
          const condition = `${phaseName(module.unlockPhase)}${module.unlockLevel ? ` Lv.${module.unlockLevel}` : ''}${module.mission ? ' · 需完成解锁任务' : ''}`;
          return `<div class="plan-row">
            <span class="plan-row-name">「${esc(module.name)}」<span class="plan-row-sub">${esc(module.type)} · ${condition}</span></span>
            <div class="seg">
              ${[0, ...module.stages.map((stage) => stage.to)].map((stage) => {
                const disabled = stage > module.stages.length;
                return `<button class="seg-btn ${current === stage ? 'is-active' : ''}" type="button" data-plan-module="${stage}" data-module-index="${index}"
                  ${disabled ? 'disabled' : ''} aria-pressed="${current === stage}">${stage === 0 ? '未解锁' : `等级${stage}`}</button>`;
              }).join('')}
            </div>
          </div>`;
        }).join('')
      : '<div class="plan-row"><span class="plan-row-name">模组<span class="plan-row-sub">该干员尚未实装可升级模组</span></span><span class="static-text">—</span></div>';

    const targets = planTargets(op, plan);
    const materialHtml = computed.materials.length
      ? computed.materials.map((entry) => `
          <div class="material-chip" title="${esc(entry.item.name)}">
            <img src="${__arkImg('items',entry.id)}" alt="" loading="lazy" width="34" height="34">
            <div class="material-info"><span class="material-name">${esc(entry.item.name)}</span><span class="material-count">×${fmt(entry.count)}</span></div>
          </div>`).join('')
      : '<div class="empty-inline">当前目标无需消耗材料。</div>';

    const promotionRows = computed.promo.length
      ? computed.promo.map((item) => `
          <div class="breakdown-row">
            <span class="breakdown-label">精英化 ${item.to === 1 ? '一' : item.to === 2 ? '二' : item.to}</span>
            <div class="cost-chips">${costChips(item.costs)}</div>
          </div>`).join('')
      : `<div class="breakdown-row"><span class="breakdown-label">${maxElite(op) ? '精英化' : '无精英化'}</span><span class="breakdown-empty">${maxElite(op) ? '当前目标保持在精英0，无需材料。' : '该干员没有精英化阶段。'}</span></div>`;

    const skillLevelRows = computed.levels.length
      ? computed.levels.map((item) => `
          <div class="breakdown-row">
            <span class="breakdown-label">Lv.${item.to - 1} → Lv.${item.to}</span>
            <div class="cost-chips">${costChips(item.costs)}</div>
          </div>`).join('')
      : `<div class="breakdown-row"><span class="breakdown-label">${op.skills.length ? '技能等级' : '无技能'}</span><span class="breakdown-empty">${op.skills.length ? `当前目标保持在 Lv.${plan.skill}，无需升级材料。` : '该干员没有技能。'}</span></div>`;

    const masteryBySkill = op.skills.map((skill, index) => {
      const steps = (skill.mastery || []).filter((step) => step.to <= (plan.mastery[index] || 0));
      if (!skill.masteryAvailable) return '';
      const rows = steps.length
        ? steps.map((step) => `
            <div class="breakdown-row">
              <span class="breakdown-label">专精${['一', '二', '三'][step.to - 1]}<small>训练 ${step.time} 小时</small></span>
              <div class="cost-chips">${costChips(step.costs)}</div>
            </div>`).join('')
        : `<div class="breakdown-row"><span class="breakdown-label">专精</span><span class="breakdown-empty">未选择该技能的专精目标。</span></div>`;
      return `<div class="breakdown-subgroup"><div class="breakdown-subhead">技能${index + 1} · ${esc(skill.name)}</div>${rows}</div>`;
    }).join('');

    const masteryGroup = op.skills.some((skill) => skill.masteryAvailable)
      ? (masteryBySkill || '<div class="breakdown-row"><span class="breakdown-label">专精</span><span class="breakdown-empty">当前无专精目标。</span></div>')
      : '<div class="breakdown-row"><span class="breakdown-label">专精</span><span class="breakdown-empty">该干员的技能没有专精系统。</span></div>';

    const moduleByModule = op.modules.map((module, index) => {
      const steps = (module.stages || []).filter((stage) => stage.to <= (plan.modules[index] || 0));
      const rows = steps.length
        ? steps.map((stage) => `
            <div class="breakdown-row">
              <span class="breakdown-label">等级${stage.to}${stage.to === 1 ? '<small>解锁模组</small>' : '<small>提升模组等级</small>'}</span>
              <div class="cost-chips">${costChips(stage.costs)}</div>
            </div>`).join('')
        : '<div class="breakdown-row"><span class="breakdown-label">未解锁</span><span class="breakdown-empty">当前未选择该模组。</span></div>';
      return `<div class="breakdown-subgroup"><div class="breakdown-subhead">「${esc(module.name)}」 · ${esc(module.type)}${module.mission ? ' · 需完成解锁任务' : ''}</div>${rows}</div>`;
    }).join('');

    const moduleGroup = op.modules.length
      ? (moduleByModule || '<div class="breakdown-row"><span class="breakdown-label">模组</span><span class="breakdown-empty">当前无模组目标。</span></div>')
      : '<div class="breakdown-row"><span class="breakdown-label">模组</span><span class="breakdown-empty">该干员尚未实装可升级模组。</span></div>';

    return `
      <div class="plan-head">
        <div>
          <span class="card-kicker">TRAINING PLANNER</span>
          <h3>养成规划</h3>
          <p class="plan-intro">从精英0、技能等级1、无专精、模组未解锁开始计算；专精与模组会自动补足前置精英阶段。计算精英化（含精英化龙门币）、技能等级、专精与模组材料，不含干员升级经验；模组解锁任务与等级条件仅作提示。</p>
        </div>
        <div class="plan-actions">
          <button class="btn btn-ghost btn-sm" type="button" data-plan-action="reset">重置</button>
          <button class="btn btn-ghost btn-sm" type="button" data-plan-action="copy" ${computed.hasAny ? '' : 'disabled'}>
            <svg class="icon" aria-hidden="true"><use href="#i-copy"></use></svg>复制清单
          </button>
          <button class="btn btn-primary btn-sm" type="button" data-plan-action="download" ${computed.hasAny ? '' : 'disabled'}>
            <svg class="icon" aria-hidden="true"><use href="#i-download"></use></svg>下载清单
          </button>
        </div>
      </div>

      <div class="plan-target-line">
        <div><span class="target-kicker">规划目标</span>${targets.map((part) => `<strong>${esc(part)}</strong>`).join('<span class="target-sep">/</span>')}</div>
        <span class="target-start">从零开始</span>
      </div>

      <div class="plan-controls">
        <section class="control-card">
          <div class="control-title"><span>精英化目标</span><span class="control-hint">含全部前置阶段</span></div>
          <div class="seg">${eliteButtons}</div>
        </section>
        <section class="control-card">
          <div class="control-title"><span>技能等级目标</span><span class="control-hint">1 → 7 共享等级</span></div>
          <div class="seg">${skillButtons}</div>
        </section>
        <section class="control-card wide">
          <div class="control-title"><span>专精目标</span><span class="control-hint">需精英二 + 技能等级7</span></div>
          ${masteryRows}
        </section>
        <section class="control-card wide">
          <div class="control-title"><span>模组目标</span><span class="control-hint">解锁与升级逐级累计</span></div>
          ${moduleRows}
          ${hasModules ? '<p class="control-note">提升模组等级会自动累计低等级的材料与龙门币。</p>' : ''}
        </section>
      </div>

      <div class="plan-summary">
        <div class="plan-metric"><span class="metric-label">材料种类</span><span class="metric-value">${fmt(computed.materialKinds)}</span></div>
        <div class="plan-metric"><span class="metric-label">材料总数</span><span class="metric-value">${fmt(computed.materialPieces)}</span></div>
        <div class="plan-metric"><span class="metric-label">龙门币</span><span class="metric-value">${fmt(computed.gold)}</span></div>
      </div>

      <div class="plan-section-title">
        <div><span class="card-kicker">MATERIALS</span><h4>所需材料总览</h4></div>
        <span class="section-count">${computed.materialKinds} 种 / ${fmt(computed.materialPieces)} 件</span>
      </div>
      <div class="material-grid">${materialHtml}</div>

      <div class="plan-section-title">
        <div><span class="card-kicker">BREAKDOWN</span><h4>培养明细</h4></div>
        <span class="section-count">精英化 / 技能等级 / 专精 / 模组</span>
      </div>
      <div class="breakdown">
        <div class="breakdown-group">
          <div class="breakdown-head"><span>精英化</span><span>${computed.promo.length} 项</span></div>
          ${promotionRows}
        </div>
        <div class="breakdown-group">
          <div class="breakdown-head"><span>技能等级提升</span><span>${computed.levels.length} 项</span></div>
          ${skillLevelRows}
        </div>
        <div class="breakdown-group">
          <div class="breakdown-head"><span>专精</span><span>${computed.masteries.length} 项</span></div>
          ${masteryGroup}
        </div>
        <div class="breakdown-group">
          <div class="breakdown-head"><span>模组</span><span>${computed.modules.length} 项</span></div>
          ${moduleGroup}
        </div>
      </div>`;
  }

  function rerenderPlan() {
    const panel = detail && $('#detailContent [data-panel="plan"]');
    if (!panel) return;
    panel.innerHTML = renderPlanPanel();
  }

  function rerenderSkills() {
    const panel = detail && $('#detailContent [data-panel="skills"]');
    if (!panel) return;
    panel.innerHTML = renderSkillsPanel();
  }

  function rerenderEvaluation() {
    const panel = detail && $('#detailContent [data-panel="evaluation"]');
    if (!panel) return;
    panel.innerHTML = renderEvaluationPanel();
  }

  function rerenderProfile() {
    const panel = detail && $('#detailContent [data-panel="profile"]');
    if (!panel) return;
    panel.innerHTML = renderProfilePanel();
  }

  function switchDetailTab(tab, { scroll = false } = {}) {
    if (!detail) return;
    detail.tab = tab;
    $$('#detailContent [data-detail-tab]').forEach((button) => {
      const active = button.dataset.detailTab === tab;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-selected', String(active));
    });
    $$('#detailContent [data-panel]').forEach((panel) => {
      panel.hidden = panel.dataset.panel !== tab;
    });
    if (scroll) {
      const modal = $('#detailOverlay .modal');
      const tabs = $('#detailContent .detail-tabs');
      if (modal && tabs) {
        const target = Math.max(0, tabs.getBoundingClientRect().top - modal.getBoundingClientRect().top + modal.scrollTop);
        if (typeof modal.scrollTo === 'function') modal.scrollTo({ top: target, behavior: 'smooth' });
        else modal.scrollTop = target;
      }
    }
  }

  function updateDetailCompareButton() {
    const button = $('#detailContent [data-action="detail-compare"]');
    if (!button || !detail) return;
    const included = state.compare.includes(detail.op.id);
    button.classList.toggle('is-added', included);
    button.innerHTML = `<svg class="icon" aria-hidden="true"><use href="#i-${included ? 'check' : 'compare'}"></use></svg><span>${included ? '移出对比' : '加入对比'}</span>`;
  }

  function planText(op, plan) {
    const computed = computePlan(op, plan);
    const lines = [];
    lines.push('【罗德岛干员数据终端】养成规划清单');
    lines.push(`干员：${op.name}（${RARITY_LABELS[op.rarity] || op.rarity + '星'} ${professionName(op.profession)} / ${op.subProfession}）`);
    lines.push(`规划目标：${planTargets(op, plan).join(' / ')}`);
    lines.push('计算起点：精英0、技能等级1、无专精、模组未解锁');
    lines.push(`数据版本：${DATA.meta?.dataVersion || '—'}`);
    lines.push('说明：不含干员升级经验与升级所需龙门币；精英化龙门币已按稀有度计入；模组解锁任务与等级条件仅作提示。');
    lines.push('');
    lines.push(`一、所需材料总览（${computed.materialKinds} 种，共 ${fmt(computed.materialPieces)} 件${computed.gold ? `；龙门币 ${fmt(computed.gold)}` : ''}）`);
    if (computed.entries.length) {
      computed.entries
        .slice()
        .sort((a, b) => (a.item.kind === 'GOLD') - (b.item.kind === 'GOLD') || (b.item.rarity || 0) - (a.item.rarity || 0) || b.count - a.count || a.item.name.localeCompare(b.item.name, 'zh-Hans-CN'))
        .forEach((entry) => lines.push(`- ${entry.item.name} ×${fmt(entry.count)}`));
    } else {
      lines.push('- 当前目标无需消耗材料');
    }
    lines.push('');
    lines.push('二、培养明细');
    lines.push('【精英化】');
    if (computed.promo.length) {
      computed.promo.forEach((item) => {
        lines.push(`精英化 ${item.to === 1 ? '一' : item.to === 2 ? '二' : item.to}：${item.costs.map((cost) => `${getItem(cost.id).name} ×${fmt(cost.n)}`).join('、')}`);
      });
    } else {
      lines.push(op.promotion.length ? `保持精英${plan.elite}，无需材料。` : '该干员没有精英化阶段。');
    }
    lines.push('【技能等级提升】');
    if (computed.levels.length) {
      computed.levels.forEach((item) => {
        lines.push(`Lv.${item.to - 1} → Lv.${item.to}：${item.costs.map((cost) => `${getItem(cost.id).name} ×${fmt(cost.n)}`).join('、')}`);
      });
    } else {
      lines.push(op.skills.length ? `保持技能等级 ${plan.skill}，无需升级材料。` : '该干员没有技能。');
    }
    lines.push('【专精】');
    const masterySteps = computed.masteries;
    if (masterySteps.length) {
      masterySteps.forEach((step) => {
        lines.push(`技能${step.skillIndex + 1}「${step.skill.name}」专精${['一', '二', '三'][step.to - 1]}（训练 ${step.time} 小时）：${step.costs.map((cost) => `${getItem(cost.id).name} ×${fmt(cost.n)}`).join('、')}`);
      });
    } else {
      lines.push(op.skills.some((skill) => skill.masteryAvailable) ? '当前无专精目标。' : '该干员的技能没有专精系统。');
    }
    lines.push('【模组】');
    if (computed.modules.length) {
      computed.modules.forEach((stage) => {
        lines.push(`「${stage.module.name}」等级${stage.to}${stage.to === 1 ? '（解锁）' : '（提升等级）'}：${stage.costs.map((cost) => `${getItem(cost.id).name} ×${fmt(cost.n)}`).join('、')}`);
      });
    } else {
      lines.push(op.modules.length ? '当前未选择模组目标。' : '该干员尚未实装可升级模组。');
    }
    lines.push('');
    lines.push('数据来源：Kengxxiao/ArknightsGameData；素材来源：PRTS Wiki / AK ASSETS。本清单仅用于学习与非商业展示。');
    return lines.join('\n');
  }

  function copyViaTextarea(text) {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    textarea.remove();
    return ok;
  }

  async function copyPlanText() {
    if (!detail) return;
    const text = planText(detail.op, detail.plan);
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else if (!copyViaTextarea(text)) {
        throw new Error('copy failed');
      }
      showToast('养成规划清单已复制');
    } catch {
      try {
        if (copyViaTextarea(text)) {
          showToast('养成规划清单已复制');
        } else {
          showToast('复制失败，请改用下载清单');
        }
      } catch {
        showToast('复制失败，请改用下载清单');
      }
    }
  }

  function downloadPlanText() {
    if (!detail) return;
    const text = planText(detail.op, detail.plan);
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${detail.op.name.replace(/[\\/:*?"<>|]/g, '_')}-养成规划.txt`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('养成规划清单已开始下载');
  }

  function handleDetailAction(target) {
    if (!detail) return;
    const op = detail.op;
    if (target.matches('[data-detail-tab]')) {
      switchDetailTab(target.dataset.detailTab, { scroll: true });
      return;
    }
    if (target.matches('[data-action="detail-plan"]')) {
      switchDetailTab('plan', { scroll: true });
      return;
    }
    if (target.matches('[data-action="detail-compare"]')) {
      toggleCompare(op.id);
      updateDetailCompareButton();
      return;
    }
    if (target.matches('[data-team-op]')) {
      openDetail(target.dataset.teamOp);
      return;
    }
    if (target.matches('[data-team-open]')) {
      closeOverlay('detailOverlay');
      openTeams(target.dataset.teamOpen);
      return;
    }
    if (target.matches('[data-phase-index]')) {
      detail.phaseIndex = Number(target.dataset.phaseIndex);
      rerenderProfile();
      return;
    }
    if (target.matches('[data-skill-rank]')) {
      const index = Number(target.dataset.skillIndex);
      const rank = target.dataset.skillRank;
      detail.skillRanks[index] = rank;
      rerenderSkills();
      return;
    }
    if (target.matches('[data-uoep-variant]')) {
      detail.uoepVariant = Number(target.dataset.uoepVariant) || 0;
      rerenderEvaluation();
      rerenderSkills();
      return;
    }
    if (target.matches('[data-plan-elite]')) {
      const value = Number(target.dataset.planElite);
      if (value < requiredElite(op, detail.plan)) return;
      detail.plan.elite = value;
      rerenderPlan();
      return;
    }
    if (target.matches('[data-plan-skill]')) {
      const value = Number(target.dataset.planSkill);
      if (detail.plan.mastery.some((item) => item > 0) && value < 7) return;
      detail.plan.skill = value;
      const need = requiredElite(op, detail.plan);
      if (need > detail.plan.elite) {
        detail.plan.elite = Math.min(need, maxElite(op));
        showToast(`已自动调整至${phaseName(detail.plan.elite)}以满足技能等级前置`);
      }
      rerenderPlan();
      return;
    }
    if (target.matches('[data-plan-mastery]')) {
      const index = Number(target.dataset.skillIndex);
      const value = Number(target.dataset.planMastery);
      detail.plan.mastery[index] = value;
      if (value > 0) {
        detail.plan.skill = 7;
        const need = requiredElite(op, detail.plan);
        if (need > detail.plan.elite) {
          detail.plan.elite = Math.min(need, maxElite(op));
          showToast('已自动调整至精英二、技能等级7以满足专精前置');
        }
      }
      rerenderPlan();
      return;
    }
    if (target.matches('[data-plan-module]')) {
      const index = Number(target.dataset.moduleIndex);
      const value = Number(target.dataset.planModule);
      detail.plan.modules[index] = value;
      if (value > 0) {
        const need = requiredElite(op, detail.plan);
        if (need > detail.plan.elite) {
          detail.plan.elite = Math.min(need, maxElite(op));
          showToast(`已自动调整至${phaseName(detail.plan.elite)}以满足模组前置`);
        }
      }
      rerenderPlan();
      return;
    }
    if (target.matches('[data-plan-action]')) {
      const action = target.dataset.planAction;
      if (action === 'reset') {
        detail.plan = defaultPlan(op);
        rerenderPlan();
        showToast('已重置养成规划目标');
      } else if (action === 'copy') {
        copyPlanText();
      } else if (action === 'download') {
        downloadPlanText();
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /* 对比                                                               */
  /* ------------------------------------------------------------------ */

  function loadCompare() {
    const saved = safeStorageGet('ark-compare-v1');
    if (!saved) return [];
    try {
      const ids = JSON.parse(saved);
      if (!Array.isArray(ids)) return [];
      return ids.filter((id) => OP_BY_ID.has(id)).slice(0, 3);
    } catch {
      return [];
    }
  }

  function saveCompare() {
    safeStorageSet('ark-compare-v1', JSON.stringify(state.compare));
    updateCompareBadge();
  }

  function updateCompareBadge() {
    const badge = $('#compareCount');
    badge.hidden = state.compare.length === 0;
    badge.textContent = String(state.compare.length);
  }

  function toggleCompare(id) {
    const index = state.compare.indexOf(id);
    if (index >= 0) {
      state.compare.splice(index, 1);
      saveCompare();
      showToast('已移出对比');
      return;
    }
    if (state.compare.length >= 3) {
      showToast('最多选择 3 位干员进行对比');
      return;
    }
    state.compare.push(id);
    saveCompare();
    showToast(`已加入对比（${state.compare.length}/3）`);
  }

  function addToCompare(id) {
    if (!OP_BY_ID.has(id) || state.compare.includes(id)) return false;
    if (state.compare.length >= 3) {
      showToast('最多选择 3 位干员进行对比');
      return false;
    }
    state.compare.push(id);
    saveCompare();
    showToast(`已加入对比（${state.compare.length}/3）`);
    return true;
  }

  function openCompare() {
    renderCompare();
    openOverlay('compareOverlay');
  }

  function compareStats(op) {
    const phase = op.phases[op.phases.length - 1];
    const trust = op.trust || {};
    return {
      phase,
      hp: phase.stats.hp + (trust.hp || 0),
      atk: phase.stats.atk + (trust.atk || 0),
      def: phase.stats.def + (trust.def || 0),
      res: phase.stats.res + (trust.res || 0),
      cost: phase.stats.cost,
      block: phase.stats.block,
      interval: phase.stats.interval,
      respawn: phase.stats.respawn,
    };
  }

  function renderCompare() {
    const ops = state.compare.map((id) => OP_BY_ID.get(id)).filter(Boolean);
    const content = $('#compareContent');
    if (!ops.length) {
      content.innerHTML = `
        <div class="compare-empty">
          <span class="empty-code">NO OPERATORS SELECTED</span>
          <h3>还没有选择要对比的干员</h3>
          <p>从 441 位干员中选择 2–3 位，横向比较满级面板与技能数量。也可以在干员详情中点击「加入对比」。</p>
          <button class="btn btn-primary" type="button" data-compare-add><svg class="icon" aria-hidden="true"><use href="#i-plus"></use></svg>添加干员</button>
        </div>`;
      return;
    }

    const slots = ops.map((op, index) => `
      <div class="compare-slot" style="--slot-color:${SLOT_COLORS[index]}">
        <img src="${__arkImg('avatars',op.id)}" alt="" width="180" height="180">
        <div><strong>${esc(op.name)}</strong><span>${RARITY_LABELS[op.rarity]} · ${professionName(op.profession)}</span></div>
        <button class="slot-remove" type="button" data-compare-remove="${esc(op.id)}" aria-label="移除 ${esc(op.name)}"><svg class="icon" aria-hidden="true"><use href="#i-close"></use></svg></button>
      </div>`).join('');

    const rows = [
      { key: 'hp', label: '生命上限', higher: true },
      { key: 'atk', label: '攻击力', higher: true },
      { key: 'def', label: '防御力', higher: true },
      { key: 'res', label: '法术抗性', higher: true },
      { key: 'cost', label: '部署费用', higher: false },
      { key: 'block', label: '阻挡数', higher: true },
      { key: 'interval', label: '攻击间隔', higher: false, suffix: 's' },
      { key: 'respawn', label: '再部署时间', higher: false, suffix: 's' },
    ];
    const stats = ops.map(compareStats);

    const tableRows = rows.map((row) => {
      const values = stats.map((item) => item[row.key]);
      const bestValue = row.higher ? Math.max(...values) : Math.min(...values);
      const maxValue = Math.max(...values, 1);
      const hasMeaningfulBest = row.higher ? bestValue > 0 : values.some((value) => value > 0);
      return `<tr>
        <th scope="row">${row.label}</th>
        ${values.map((value, index) => {
          const isBest = hasMeaningfulBest && value === bestValue;
          const percent = Math.max(0, Math.min(100, (value / maxValue) * 100));
          const display = row.key === 'interval'
            ? (Number.isInteger(value) ? value : Number(value).toFixed(1))
            : fmt(value);
          return `<td>
            <div class="cmp-cell">
              <div class="cmp-value ${isBest ? 'is-best' : ''}"><span>${display}${row.suffix || ''}</span>${isBest ? `<em>${row.higher ? '最高' : '最低'}</em>` : ''}</div>
              <div class="cmp-bar-track"><i style="width:${percent}%;--slot-color:${SLOT_COLORS[index]}"></i></div>
            </div>
          </td>`;
        }).join('')}
      </tr>`;
    }).join('');

    const extraRows = [
      { label: '最高精英阶段', values: stats.map((item) => phaseName(item.phase.p)) },
      { label: '满级等级', values: stats.map((item) => `Lv.${item.phase.maxLv}`) },
      { label: '技能数量', values: ops.map((op) => String(op.skills.length)) },
      { label: '天赋数量', values: ops.map((op) => String(op.talents.length)) },
      { label: '模组数量', values: ops.map((op) => String(op.modules.length)) },
      { label: '获取方式', values: ops.map((op) => op.obtain || '—') },
    ].map((row) => `<tr class="cmp-extra-row"><th scope="row">${row.label}</th>${row.values.map((value) => `<td>${esc(value)}</td>`).join('')}</tr>`).join('');

    content.innerHTML = `
      <div class="compare-toolbar">
        <div class="compare-slots">${slots}
          ${ops.length < 3 ? '<button class="compare-add-slot" type="button" data-compare-add><svg class="icon" aria-hidden="true"><use href="#i-plus"></use></svg><span>添加干员</span></button>' : ''}
        </div>
        <button class="text-btn" type="button" data-compare-clear>清空对比</button>
      </div>
      <div class="compare-table-wrap">
        <table class="compare-table">
          <thead><tr><th scope="col">属性</th>${ops.map((op, index) => `
            <th scope="col" style="--slot-color:${SLOT_COLORS[index]}">
              <div class="cmp-op-head">
                <img src="${__arkImg('avatars',op.id)}" alt="" width="180" height="180">
                <div>
                  <button class="cmp-op-name" type="button" data-compare-open="${esc(op.id)}">${esc(op.name)}</button>
                  <span class="cmp-op-meta" data-rarity="${op.rarity}">${stars(op.rarity)} · ${esc(professionName(op.profession))}</span>
                </div>
              </div>
            </th>`).join('')}</tr></thead>
          <tbody>${tableRows}${extraRows}</tbody>
        </table>
      </div>
      <p class="compare-note">面板按各干员最高精英阶段满级计算，并计入满信赖加成。不同职业的数值定位不同，仅作查询参考。</p>`;
  }

  function handleCompareAction(target) {
    if (target.matches('[data-compare-add]')) {
      openPicker('compare');
      return;
    }
    if (target.matches('[data-compare-remove]')) {
      state.compare = state.compare.filter((id) => id !== target.dataset.compareRemove);
      saveCompare();
      renderCompare();
      return;
    }
    if (target.matches('[data-compare-clear]')) {
      state.compare = [];
      saveCompare();
      renderCompare();
      return;
    }
    if (target.matches('[data-compare-open]')) {
      const id = target.dataset.compareOpen;
      closeOverlay('compareOverlay');
      openDetail(id);
    }
  }

  /* ------------------------------------------------------------------ */
  /* 公开招募 · 干员索引                                                */
  /* ------------------------------------------------------------------ */

  const RECRUIT_META = window.__ARK_RECRUIT__ || { ids: [] };
  const RECRUIT_POOL = (RECRUIT_META.ids || []).map((id) => OP_BY_ID.get(id)).filter(Boolean);
  const RECRUIT_MAX = 3;
  const RECRUIT_LOCK_TAGS = new Set(['高级资深干员', '资深干员', '新手']);
  const RECRUIT_GROUPS = [
    { label: '资历', tags: ['高级资深干员', '资深干员', '新手'] },
    { label: '职业', tags: PROFESSION_ORDER.map((id) => professionName(id)) },
    { label: '位置', tags: ['近战位', '远程位'] },
    { label: '词缀', tags: ['控场', '爆发', '治疗', '支援', '费用回复', '输出', '生存', '群攻', '防护', '减速', '削弱', '快速复活', '位移', '召唤', '支援机械', '元素'] },
  ];
  const RECRUIT_COMBO_EXCLUDE = new Set(['支援机械', '元素']);
  /* 近期加入公开招募的干员（按公招词条更新批次）：
   * 2026-11-01 琴柳、桑葚、罗比菈塔；2026-08-01 水月、羽毛笔；2026-05-01 帕拉斯、GALLUS²。 */
  const RECRUIT_RECENT = [
    { date: '2026-11-01', names: ['琴柳', '桑葚', '罗比菈塔'] },
    { date: '2026-08-01', names: ['水月', '羽毛笔'] },
    { date: '2026-05-01', names: ['帕拉斯', 'GALLUS²'] },
  ];
  const RECRUIT_BY_NAME = new Map(RECRUIT_POOL.map((op) => [op.name, op]));
  const recruitState = { tags: [] };
  let recruitComboCache = null;

  function recruitTagsOf(op) {
    if (!op.__recruitTags) {
      // 职业词条同样属于公招词条（含一星小车：近卫+支援机械 锁定 Castle-3）
      const tags = [op.position, professionName(op.profession), ...(op.tags || [])];
      op.__recruitTags = Array.from(new Set(tags.filter(Boolean)));
    }
    return op.__recruitTags;
  }

  function evaluateRecruit(selected) {
    const hasTop = selected.includes('高级资深干员');
    const hasSenior = selected.includes('资深干员');
    const hasNew = !hasTop && !hasSenior && selected.includes('新手');
    const wantsRobot = !hasTop && !hasSenior && !hasNew && (selected.includes('支援机械') || selected.includes('元素'));
    let pool = RECRUIT_POOL;
    let locked = 0;
    if (hasTop) {
      pool = pool.filter((op) => op.rarity === 6);
      locked = 6;
    } else if (hasSenior) {
      pool = pool.filter((op) => op.rarity === 5);
      locked = 5;
    } else if (hasNew) {
      pool = pool.filter((op) => op.rarity === 2);
      locked = 2;
    } else if (wantsRobot) {
      // 支援机械 / 元素只对应 1★ 小车，需要把招募时间压到 3:50 以内
      pool = pool.filter((op) => op.rarity === 1);
      locked = 1;
    } else {
      pool = pool.filter((op) => op.rarity >= 3 && op.rarity <= 5);
    }
    const filters = selected.filter((tag) => !RECRUIT_LOCK_TAGS.has(tag));
    const matches = pool
      .filter((op) => filters.every((tag) => recruitTagsOf(op).includes(tag)))
      .sort((a, b) => b.rarity - a.rarity || a.name.localeCompare(b.name, 'zh-Hans-CN'));
    const minRarity = matches.length ? Math.min(...matches.map((op) => op.rarity)) : 0;
    const maxRarity = matches.length ? Math.max(...matches.map((op) => op.rarity)) : 0;
    const guarantee = locked === 1
      ? (matches.length ? 1 : 0)
      : (locked || minRarity);
    return { matches, guarantee, minRarity, maxRarity, locked };
  }

  function recruitGuaranteedCombos() {
    if (recruitComboCache) return recruitComboCache;
    const base = RECRUIT_POOL.filter((op) => op.rarity >= 3 && op.rarity <= 5);
    const tags = RECRUIT_GROUPS
      .filter((group) => group.label !== '资历')
      .flatMap((group) => group.tags)
      .filter((tag) => !RECRUIT_COMBO_EXCLUDE.has(tag));
    const singleFloor = new Map(tags.map((tag) => {
      const matched = base.filter((op) => recruitTagsOf(op).includes(tag));
      return [tag, matched.length ? Math.min(...matched.map((op) => op.rarity)) : 0];
    }));
    const out = [];
    for (let i = 0; i < tags.length; i += 1) {
      for (let j = i + 1; j < tags.length; j += 1) {
        const a = tags[i];
        const b = tags[j];
        // 单词条已保底 4★ 的（特种、控场等）不算“隐藏组合”
        if (singleFloor.get(a) >= 4 || singleFloor.get(b) >= 4) continue;
        const matched = base.filter((op) => {
          const list = recruitTagsOf(op);
          return list.includes(a) && list.includes(b);
        });
        if (!matched.length) continue;
        const min = Math.min(...matched.map((op) => op.rarity));
        if (min >= 4) out.push({ tags: [a, b], min, count: matched.length });
      }
    }
    out.sort((x, y) => y.min - x.min || x.count - y.count || x.tags[0].localeCompare(y.tags[0], 'zh-Hans-CN'));
    recruitComboCache = out;
    return out;
  }

  function recruitSummaryHtml(result) {
    const { matches, guarantee, locked, minRarity, maxRarity } = result;
    let note;
    if (locked === 6) note = '已选「高级资深干员」，必定为 6★；其余词条只用于缩小范围。';
    else if (locked === 5) note = '已选「资深干员」，必定为 5★；其余词条只用于缩小范围。';
    else if (locked === 2) note = '已选「新手」，招募结果为 2★ 干员。';
    else if (locked === 1 && matches.length) note = '「支援机械 / 元素」只对应 1★ 小车。';
    else if (locked === 1) note = '支援机械类词条与所选词条没有同时满足的干员，词条会被划去。';
    else if (matches.length) note = `所选词条全部保留时至少 ${minRarity}★；词条被划去时结果可能更低。`;
    else note = '没有同时满足这些词条的干员，词条会在招募中被划去。';
    const headline = matches.length
      ? `命中 ${matches.length} 位可招募干员 · 最高 ${maxRarity}★`
      : '没有命中的可招募干员';
    return `
      <div class="recruit-summary">
        <div class="recruit-guarantee">
          <span class="rg-kicker">${guarantee ? '保底' : '无保底'}</span>
          <strong class="rg-value">${guarantee ? `${guarantee}★` : '—'}</strong>
        </div>
        <div class="recruit-summary-copy">
          <strong>${headline}</strong>
          <p>${note}</p>
        </div>
      </div>`;
  }

  function renderRecruit() {
    const content = $('#recruitContent');
    if (!content) return;
    const selected = recruitState.tags;
    const groupsHtml = RECRUIT_GROUPS.map((group) => `
      <div class="recruit-group">
        <span class="recruit-group-label">${group.label}</span>
        <div class="recruit-pills">${group.tags.map((tag) => {
          const active = selected.includes(tag);
          const rare = tag === '高级资深干员' || tag === '资深干员';
          return `<button class="recruit-pill${active ? ' is-active' : ''}${rare ? ' is-rare' : ''}" type="button" data-recruit-tag="${esc(tag)}" aria-pressed="${active}">${esc(tag)}</button>`;
        }).join('')}</div>
      </div>`).join('');

    const pickedHtml = selected.length
      ? `<span class="recruit-picked-label">已选 ${selected.length}/${RECRUIT_MAX}</span>${selected.map((tag) => `
          <span class="recruit-chip">${esc(tag)}<button type="button" data-recruit-remove="${esc(tag)}" aria-label="移除词条 ${esc(tag)}"><svg class="icon" aria-hidden="true"><use href="#i-close"></use></svg></button></span>`).join('')}`
      : '<span class="recruit-picked-empty">还没有选择词条 — 挑本次招募出现的标签试试，最多 3 个</span>';

    let bodyHtml = '';
    if (!selected.length) {
      const combos = recruitGuaranteedCombos();
      const shown = combos.slice(0, 18);
      bodyHtml = `
        <div class="recruit-section-title"><span>容易漏掉的双词条保底组合（必出 4★ 及以上）</span></div>
        <div class="recruit-combos">${shown.map((combo) => `
          <button class="recruit-combo" type="button" data-recruit-combo="${esc(combo.tags.join('|'))}"><span>${combo.tags.map((tag) => esc(tag)).join(' + ')}</span><b>${combo.min}★+</b></button>`).join('')}</div>
        ${combos.length > shown.length ? `<p class="recruit-disclaimer">共 ${combos.length} 组，按保底星级从高到低展示前 ${shown.length} 组；点击任意一组即可填入词条并查看命中的干员。</p>` : ''}`;
    } else {
      const result = evaluateRecruit(selected);
      const cards = result.matches.map((op) => `
        <button class="recruit-card" type="button" data-recruit-op="${esc(op.id)}" data-rarity="${op.rarity}" aria-label="查看干员 ${esc(op.name)} 的档案">
          <img src="${__arkImg('avatars', op.id)}" alt="" loading="lazy" decoding="async" width="180" height="180">
          <span class="recruit-card-info">
            <span class="recruit-card-name">${esc(op.name)}</span>
            <span class="recruit-card-meta"><span class="recruit-card-stars">${stars(op.rarity)}</span>${esc(professionName(op.profession))} · ${esc(op.subProfession)}</span>
            <span class="recruit-card-tags">${recruitTagsOf(op).map((tag) => esc(tag)).join(' / ')}</span>
          </span>
        </button>`).join('');
      bodyHtml = `
        ${recruitSummaryHtml(result)}
        <div class="recruit-results">${cards || '<div class="recruit-empty">没有同时包含这些词条的干员。删掉一两个词条再试试。</div>'}</div>`;
    }

    const recentHtml = `
      <div class="recruit-section-title"><span>近期加入公开招募</span></div>
      <div class="recruit-recent">${RECRUIT_RECENT.map((group) => `
        <div class="recruit-recent-row">
          <span class="recruit-recent-date">${group.date}</span>
          ${group.names.map((name) => {
            const op = RECRUIT_BY_NAME.get(name);
            if (!op) return '';
            return `<button class="recruit-recent-op" type="button" data-recruit-op="${esc(op.id)}" title="查看 ${esc(op.name)} 的档案">
              <img src="${__arkImg('avatars', op.id)}" alt="" loading="lazy" width="180" height="180">
              <span>${esc(op.name)}</span>
              <i class="recruit-recent-stars" data-rarity="${op.rarity}" aria-hidden="true">${stars(op.rarity)}</i>
            </button>`;
          }).join('')}
        </div>`).join('')}</div>`;

    content.innerHTML = `
      <div class="recruit-tags">${groupsHtml}</div>
      <div class="recruit-bar">
        <div class="recruit-picked">${pickedHtml}</div>
        ${selected.length ? '<button class="text-btn" type="button" data-recruit-clear>清空词条</button>' : ''}
      </div>
      ${bodyHtml}
      ${recentHtml}
      <p class="recruit-disclaimer">数据：bilibili wiki「公开招募工具」（2026-11-01 版，${RECRUIT_POOL.length} 名可招募干员）；词条由干员档案标签 + 职业 + 位置推导。保底按词条全部保留估算，实际招募中词条可能被划去，以游戏内为准；点击干员卡片可查看完整档案。</p>`;
  }

  function openRecruit() {
    renderRecruit();
    openOverlay('recruitOverlay');
    const modal = $('#recruitOverlay .modal');
    if (modal) modal.scrollTop = 0;
  }

  function initRecruit() {
    $('#recruitContent').addEventListener('click', (event) => {
      const tagButton = event.target.closest('[data-recruit-tag]');
      if (tagButton) {
        const tag = tagButton.dataset.recruitTag;
        const index = recruitState.tags.indexOf(tag);
        if (index >= 0) {
          recruitState.tags.splice(index, 1);
        } else if (recruitState.tags.length >= RECRUIT_MAX) {
          showToast('公开招募一次最多选择 3 个词条');
          return;
        } else {
          recruitState.tags.push(tag);
        }
        renderRecruit();
        return;
      }
      const removeButton = event.target.closest('[data-recruit-remove]');
      if (removeButton) {
        recruitState.tags = recruitState.tags.filter((tag) => tag !== removeButton.dataset.recruitRemove);
        renderRecruit();
        return;
      }
      const comboButton = event.target.closest('[data-recruit-combo]');
      if (comboButton) {
        recruitState.tags = comboButton.dataset.recruitCombo.split('|').slice(0, RECRUIT_MAX);
        renderRecruit();
        return;
      }
      if (event.target.closest('[data-recruit-clear]')) {
        recruitState.tags = [];
        renderRecruit();
        return;
      }
      const card = event.target.closest('[data-recruit-op]');
      if (card) {
        const id = card.dataset.recruitOp;
        closeOverlay('recruitOverlay');
        openDetail(id);
      }
    });
  }

  /* ------------------------------------------------------------------ */
  /* 配队指南（阵营 / 职业体系）                                        */
  /* ------------------------------------------------------------------ */

  const TEAM_META = window.__ARK_TEAMS__ || { teams: [], kinds: {} };
  const TEAM_KINDS = TEAM_META.kinds || {};
  const OP_BY_NAME = new Map(OPERATORS.map((op) => [op.name, op]));
  let TEAMS = [];
  const teamState = { filter: 'all' };

  function stripTags(value) {
    return String(value || '')
      .replace(/<[^>]+>/g, '')
      .replace(/\\n/g, ' ')
      .replace(/\s*\n+\s*/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  function teamLinkQuote(op, link) {
    if (!op) return null;
    if (link.talent) {
      const talent = (op.talents || []).find((item) => item.name === link.talent);
      if (!talent) return null;
      const raw = talent.desc || (talent.candidates || []).map((item) => item.desc).find(Boolean) || '';
      if (!raw) return null;
      return { type: '天赋', name: talent.name, text: stripTags(raw) };
    }
    if (link.skill) {
      const skill = (op.skills || []).find((item) => item.name === link.skill);
      if (!skill) return null;
      const raw = (skill.m3 && skill.m3.desc) || (skill.r7 && skill.r7.desc) || '';
      if (!raw) return null;
      let text = stripTags(raw);
      if (link.brief) {
        // 只保留第一句，用于技能描述过长的条目
        const head = text.split(/[；。]/)[0];
        if (head && head.length < text.length) text = `${head}…`;
      }
      return { type: '技能', name: skill.name, text };
    }
    return null;
  }

  function initTeams() {
    TEAMS = (TEAM_META.teams || []).map((team) => {
      const members = (team.members || [])
        .map((member) => ({ ...member, op: OP_BY_NAME.get(member.name) }))
        .filter((member) => member.op);
      const links = (team.links || [])
        .map((link) => {
          const op = OP_BY_NAME.get(link.op);
          const quote = teamLinkQuote(op, link);
          return quote ? { op, ...quote } : null;
        })
        .filter(Boolean);
      const compareOps = (team.compare || []).map((name) => OP_BY_NAME.get(name)).filter(Boolean).slice(0, 3);
      return { ...team, members, links, compareOps };
    }).filter((team) => team.members.length);
  }

  function teamById(id) {
    return TEAMS.find((team) => team.id === id) || null;
  }

  function teamsOfOp(opId) {
    return TEAMS.filter((team) => team.members.some((member) => member.op.id === opId));
  }

  function teamRoleKind(role) {
    if (role === '核心') return 'core';
    if (role === '替代' || role === '补位') return 'alt';
    return 'normal';
  }

  function teamText(raw) {
    return esc(raw).replace(/【([^】]+)】/g, '<span class="team-faction">【$1】</span>');
  }

  function teamMemberHtml(member) {
    const op = member.op;
    return `<button class="team-member is-${teamRoleKind(member.role)}" type="button" data-team-op="${esc(op.id)}" data-rarity="${op.rarity}" title="查看 ${esc(op.name)} 的完整档案">
        <img src="${__arkImg('avatars', op.id)}" alt="" loading="lazy" width="180" height="180">
        <span class="tm-info">
          <span class="tm-top"><strong>${esc(op.name)}</strong><span class="rarity-stars" data-rarity="${op.rarity}" aria-hidden="true">${stars(op.rarity)}</span></span>
          <span class="tm-role"><b>${esc(member.role)}</b>${member.note ? ` · ${esc(member.note)}` : ''}</span>
        </span>
      </button>`;
  }

  function teamLinksHtml(links, ownId = '') {
    if (!links.length) return '';
    return `<ul class="team-link-list">${links.map((link) => `
      <li class="team-link${ownId && link.op.id === ownId ? ' is-own' : ''}">
        <span class="tl-source">${esc(link.op.name)}<i>${link.type}「${esc(link.name)}」</i></span>
        <span class="tl-text">${teamText(link.text)}</span>
      </li>`).join('')}</ul>`;
  }

  function renderTeamCard(team) {
    const kindLabel = TEAM_KINDS[team.kind] || '体系';
    const allIn = team.compareOps.length > 0 && team.compareOps.every((op) => state.compare.includes(op.id));
    const compareLabel = allIn ? '查看对比' : `核心 ${team.compareOps.length} 人加入对比`;
    return `
      <article class="team-card" data-team-card="${esc(team.id)}" data-kind="${esc(team.kind)}">
        <header class="team-head">
          <div class="team-heading">
            <span class="team-kind">${esc(kindLabel)}</span>
            <h3>${esc(team.name)}<span class="team-tagline">${esc(team.tagline || '')}</span></h3>
          </div>
          <button class="btn btn-ghost btn-sm team-compare" type="button" data-team-compare="${esc(team.id)}">
            <svg class="icon" aria-hidden="true"><use href="#i-compare"></use></svg><span>${esc(compareLabel)}</span>
          </button>
        </header>
        <p class="team-idea">${teamText(team.idea || '')}</p>
        <div class="team-members">${team.members.map((member) => teamMemberHtml(member)).join('')}</div>
        ${team.links.length ? `
        <div class="team-links">
          <div class="team-links-title"><span>联动依据 · 引自游戏内天赋 / 技能原文</span></div>
          ${teamLinksHtml(team.links)}
        </div>` : ''}
        ${(team.tips || []).length ? `<ul class="team-tips">${team.tips.map((tip) => `<li>${teamText(tip)}</li>`).join('')}</ul>` : ''}
      </article>`;
  }

  function renderTeams() {
    const content = $('#teamContent');
    if (!content) return;
    const filters = [{ key: 'all', label: '全部' }, ...Object.keys(TEAM_KINDS).map((key) => ({ key, label: TEAM_KINDS[key] }))];
    const list = teamState.filter === 'all' ? TEAMS : TEAMS.filter((team) => team.kind === teamState.filter);
    const filterHtml = `<div class="team-filters">${filters.map((filter) => {
      const count = filter.key === 'all' ? TEAMS.length : TEAMS.filter((team) => team.kind === filter.key).length;
      const active = teamState.filter === filter.key;
      return `<button class="team-filter${active ? ' is-active' : ''}" type="button" data-team-filter="${esc(filter.key)}" aria-pressed="${active}">${esc(filter.label)}<i>${count}</i></button>`;
    }).join('')}</div>`;
    content.innerHTML = `${filterHtml}
      <div class="team-list">${list.map(renderTeamCard).join('')}</div>
      <p class="team-disclaimer">阵容为人工整理的体系参考；每条联动数值都在运行时取自页面内嵌数据的天赋 / 技能原文，游戏版本更新后以游戏内为准。点击干员卡片可打开完整档案。</p>`;
  }

  function openTeams(focusId = null) {
    if (focusId && teamById(focusId)) teamState.filter = 'all';
    renderTeams();
    openOverlay('teamOverlay');
    const modal = $('#teamOverlay .modal');
    if (modal) modal.scrollTop = 0;
    if (focusId && modal) {
      requestAnimationFrame(() => {
        const card = modal.querySelector(`[data-team-card="${focusId}"]`);
        if (!card) return;
        const top = Math.max(0, card.offsetTop - 14);
        if (typeof modal.scrollTo === 'function') modal.scrollTo({ top, behavior: 'smooth' });
        else modal.scrollTop = top;
        card.classList.add('is-focus');
        setTimeout(() => card.classList.remove('is-focus'), 1800);
      });
    }
  }

  function compareTeam(teamId) {
    const team = teamById(teamId);
    if (!team || !team.compareOps.length) return;
    const wanted = team.compareOps.map((op) => op.id);
    if (!wanted.every((id) => state.compare.includes(id))) {
      let added = 0;
      let skipped = 0;
      wanted.forEach((id) => {
        if (state.compare.includes(id)) return;
        if (state.compare.length >= 3) {
          skipped += 1;
          return;
        }
        state.compare.push(id);
        added += 1;
      });
      if (added) saveCompare();
      if (skipped) showToast(`对比最多 3 位，已加入 ${added} 位，其余跳过`);
      else if (added) showToast(`已加入对比（${state.compare.length}/3）`);
    }
    openCompare();
  }

  function renderTeamPanel() {
    const op = detail.op;
    const list = teamsOfOp(op.id);
    if (!list.length) return '';
    return list.map((team) => {
      const me = team.members.find((member) => member.op.id === op.id);
      const others = team.members.filter((member) => member.op.id !== op.id);
      const kindLabel = TEAM_KINDS[team.kind] || '体系';
      return `
        <section class="dp-team" data-kind="${esc(team.kind)}">
          <header class="dp-team-head">
            <div class="team-heading">
              <span class="team-kind">${esc(kindLabel)}</span>
              <h3>${esc(team.name)}<span class="team-tagline">${esc(team.tagline || '')}</span></h3>
            </div>
            <button class="btn btn-ghost btn-sm" type="button" data-team-open="${esc(team.id)}">查看整支队伍<svg class="icon" aria-hidden="true"><use href="#i-arrow"></use></svg></button>
          </header>
          <div class="dp-team-role"><span class="dp-role-badge is-${teamRoleKind(me.role)}">${esc(me.role)}</span><p>${teamText(me.note || '')}</p></div>
          <p class="team-idea">${teamText(team.idea || '')}</p>
          ${team.links.length ? `<div class="team-links"><div class="team-links-title"><span>体系联动 · 高亮的是 ${esc(op.name)} 提供的部分</span></div>${teamLinksHtml(team.links, op.id)}</div>` : ''}
          ${others.length ? `<div class="team-links-title"><span>同队干员 · 点击切换档案</span></div><div class="team-members">${others.map((member) => teamMemberHtml(member)).join('')}</div>` : ''}
        </section>`;
    }).join('');
  }

  function initTeamPanel() {
    const content = $('#teamContent');
    if (!content) return;
    content.addEventListener('click', (event) => {
      const filter = event.target.closest('[data-team-filter]');
      if (filter) {
        teamState.filter = filter.dataset.teamFilter;
        renderTeams();
        return;
      }
      const compare = event.target.closest('[data-team-compare]');
      if (compare) {
        compareTeam(compare.dataset.teamCompare);
        return;
      }
      const member = event.target.closest('[data-team-op]');
      if (member) openDetail(member.dataset.teamOp);
    });
  }

  /* ------------------------------------------------------------------ */
  /* 基建排班（RIIC Shift Planner）                                      */
  /* ------------------------------------------------------------------ */

  const BASE_RAW = window.__ARK_BASE__ || { meta: {}, ops: {} };
  const BASE_SKILLS = BASE_RAW.ops || {};
  const BASE_FAC_ORDER = ['CONTROL', 'POWER', 'TRADING', 'MANUFACTURE', 'MEETING', 'HIRE', 'RECYCLE', 'WORKSHOP', 'TRAINING'];
  const BASE_FILL_ORDER = ['MANUFACTURE', 'TRADING', 'POWER', 'CONTROL', 'MEETING', 'HIRE', 'RECYCLE', 'WORKSHOP', 'TRAINING'];
  const BASE_FAC_NAME = { CONTROL: '控制中枢', POWER: '发电站', TRADING: '贸易站', MANUFACTURE: '制造站', MEETING: '会客室', HIRE: '办公室', RECYCLE: '回收站', WORKSHOP: '加工站', TRAINING: '训练室' };
  const BASE_FAC_SHORT = { CONTROL: '中枢', POWER: '发电', TRADING: '贸易', MANUFACTURE: '制造', MEETING: '会客', HIRE: '办公', RECYCLE: '回收', WORKSHOP: '加工', TRAINING: '训练' };
  const BASE_FAC_UNIT = { MANUFACTURE: '生产力', TRADING: '订单效率', POWER: '充能速度', MEETING: '线索速度', HIRE: '联络速度', RECYCLE: '转化效率', WORKSHOP: '副产物率', TRAINING: '训练速度' };
  const BASE_FAC_WEIGHT = { MANUFACTURE: 1, TRADING: 1, POWER: 0.85, CONTROL: 1, MEETING: 0.5, HIRE: 0.5, RECYCLE: 0.6, WORKSHOP: 0.5, TRAINING: 0.35 };
  const BASE_GLOBAL_KEY = { MANUFACTURE: 'mft', TRADING: 'trade', POWER: 'power', MEETING: 'meet', HIRE: 'hire' };
  const BASE_GLOBAL_NAME = { mft: '制造', trade: '贸易', power: '充能', meet: '会客', hire: '办公' };
  const BASE_PRESETS = {
    '243': { desc: '2 贸易 · 4 制造 · 3 发电', counts: { power: 3, trade: 2, manuf: 4, dorm: 4 } },
    '153': { desc: '1 贸易 · 5 制造 · 3 发电', counts: { power: 3, trade: 1, manuf: 5, dorm: 4 } },
    '333': { desc: '3 贸易 · 3 制造 · 3 发电', counts: { power: 3, trade: 3, manuf: 3, dorm: 4 } },
  };
  const BASE_CFG_KEY = 'ark-base-layout-v1';
  const BASE_ROSTER_KEY = 'ark-base-roster-v1';
  const BASE_DEFAULT_CFG = { counts: { power: 3, trade: 2, manuf: 4, dorm: 4 }, facLevel: 3, dormLevel: 5, centralLevel: 5 };
  const baseState = {
    tab: 'layout',
    cfg: { ...BASE_DEFAULT_CFG, counts: { ...BASE_DEFAULT_CFG.counts } },
    roster: new Map(),
    rosterSaved: false,
    search: '',
    rarity: 'all',
    usefulOnly: false,
    importMsg: '',
    importCls: '',
  };

  function baseNum(value) {
    const n = Math.round(Number(value) * 100) / 100;
    return Math.abs(n - Math.round(n)) < 1e-9 ? String(Math.round(n)) : String(n);
  }

  /* ---------- 配置与干员名单的读取 / 保存 ---------- */

  function baseSaveCfg() {
    safeStorageSet(BASE_CFG_KEY, JSON.stringify(baseState.cfg));
  }

  function baseSaveRoster() {
    const ops = {};
    baseState.roster.forEach((info, id) => {
      ops[id] = info && info.elite != null ? { e: info.elite, l: info.level ?? null } : null;
    });
    safeStorageSet(BASE_ROSTER_KEY, JSON.stringify({ ops }));
  }

  function baseLoad() {
    try {
      const rawCfg = safeStorageGet(BASE_CFG_KEY);
      if (rawCfg) {
        const cfg = JSON.parse(rawCfg);
        const c = cfg.counts || {};
        baseState.cfg = {
          counts: {
            power: clamp(Number(c.power) || 3, 1, 3),
            trade: clamp(Number(c.trade) || 0, 0, 4),
            manuf: clamp(Number(c.manuf) || 0, 0, 5),
            dorm: clamp(Number(c.dorm) || 1, 1, 4),
          },
          facLevel: clamp(Number(cfg.facLevel) || 3, 1, 3),
          dormLevel: clamp(Number(cfg.dormLevel) || 5, 1, 5),
          centralLevel: clamp(Number(cfg.centralLevel) || 5, 1, 5),
        };
      }
    } catch { /* 配置损坏时回落到默认值 */ }
    try {
      const rawRoster = safeStorageGet(BASE_ROSTER_KEY);
      if (rawRoster) {
        const obj = JSON.parse(rawRoster);
        const ops = obj && obj.ops ? obj.ops : {};
        baseState.roster = new Map(
          Object.keys(ops)
            .filter((id) => OP_BY_ID.has(id))
            .map((id) => [id, ops[id] && typeof ops[id] === 'object' ? { elite: ops[id].e ?? null, level: ops[id].l ?? null } : null]),
        );
        baseState.rosterSaved = true;
      }
    } catch { /* 忽略损坏的名单 */ }
  }

  /* ---------- 布局：电力、工位、换班后的休息时间 ---------- */

  function basePresetKey(cfg) {
    for (const key of Object.keys(BASE_PRESETS)) {
      const c = BASE_PRESETS[key].counts;
      if (c.power === cfg.counts.power && c.trade === cfg.counts.trade && c.manuf === cfg.counts.manuf && c.dorm === cfg.counts.dorm) return key;
    }
    return 'custom';
  }

  function baseLayoutInfo(cfg) {
    const lv = clamp(Number(cfg.facLevel) || 3, 1, 3);
    const dormLv = clamp(Number(cfg.dormLevel) || 5, 1, 5);
    const c = cfg.counts;
    const perRoomPower = [0, 10, 30, 60][lv];
    const powerOut = [0, 60, 130, 270][lv];
    const dormPower = [0, 10, 20, 30, 45, 65][dormLv];
    const powerGen = c.power * powerOut;
    const powerUse = c.trade * perRoomPower + c.manuf * perRoomPower + c.dorm * dormPower + perRoomPower * 3 + 10;
    const slots3 = lv;
    const slots = {
      CONTROL: clamp(Number(cfg.centralLevel) || 5, 1, 5),
      POWER: 1,
      TRADING: slots3,
      MANUFACTURE: slots3,
      MEETING: 2,
      HIRE: 1,
      RECYCLE: lv >= 2 ? 2 : 1,
      WORKSHOP: 1,
      TRAINING: 1,
    };
    const roomCount = { CONTROL: 1, POWER: c.power, TRADING: c.trade, MANUFACTURE: c.manuf, MEETING: 1, HIRE: 1, RECYCLE: 1, WORKSHOP: 1, TRAINING: 1 };
    const positions = {};
    BASE_FAC_ORDER.forEach((fac) => { positions[fac] = (roomCount[fac] || 0) * (slots[fac] || 0); });
    const perShift = BASE_FAC_ORDER.reduce((sum, fac) => sum + positions[fac], 0);
    const beds = 5 * c.dorm;
    const batches = perShift > 0 ? Math.max(1, Math.ceil(perShift / beds)) : 1;
    const restHours = 12 / batches;
    // 换班后休息时段内，按满级宿舍约 2.0 心情/小时估算；只选择能回满（或不亏心情）的技能
    const maxDrain = Math.min(1.9, Math.floor(((restHours * 2) / 12) * 100 + 1e-6) / 100);
    return { lv, dormLv, counts: c, slots, roomCount, positions, perShift, powerGen, powerUse, powerOk: powerGen >= powerUse, beds, batches, restHours, maxDrain };
  }

  /* ---------- 干员基建技能的读取与评分 ---------- */

  // 3★ / 4★ 及以下公招都能出，默认视为人人都有：作为自动补位，不需要导入或勾选
  const BASE_LOW_RARITY = 4;

  function baseOwnedEntries() {
    if (!baseState.rosterSaved) return OPERATORS.map((op) => ({ op, elite: null, level: null, known: false }));
    const list = [];
    OPERATORS.forEach((op) => {
      if (op.rarity <= BASE_LOW_RARITY) {
        list.push({ op, elite: null, level: null, known: false, auto: true });
      }
    });
    baseState.roster.forEach((info, id) => {
      const op = OP_BY_ID.get(id);
      if (op) list.push({ op, elite: info ? info.elite : null, level: info ? info.level : null, known: !!info && info.elite != null });
    });
    return list;
  }

  function baseSkillUnlocked(entry, row) {
    if (!entry.known) return true;
    const needPhase = row[5] || 0;
    const needLevel = row[6] || 1;
    if (entry.elite > needPhase) return true;
    if (entry.elite < needPhase) return false;
    if (entry.elite >= 2) return true;
    return entry.level == null || entry.level >= needLevel;
  }

  function baseSkillValue(row, fac, layout) {
    if (fac === 'CONTROL') {
      const g = row[7];
      if (g) {
        return (g.trade || 0) * Math.max(1, layout.counts.trade)
          + (g.mft || 0) * Math.max(1, layout.counts.manuf)
          + (g.power || 0) * Math.max(1, layout.counts.power) * 0.85
          + (g.meet || 0) * 0.5
          + (g.hire || 0) * 0.5;
      }
      return /特殊加成/.test(row[2]) ? 3 : 0;
    }
    return row[3];
  }

  function baseBestBuff(entry, fac, layout) {
    const rows = BASE_SKILLS[entry.op.id];
    if (!rows || !rows.length) return null;
    const slots = layout.positions[fac] || 0;
    let best = null;
    for (const row of rows) {
      if (row[1] !== fac) continue;
      if (row[4] > layout.maxDrain + 1e-9) continue;
      if (slots > 1 && /只有自身处于工作状态/.test(row[2])) continue;
      if (!baseSkillUnlocked(entry, row)) continue;
      const val = baseSkillValue(row, fac, layout);
      if (!(val > 0)) continue;
      if (!best || val > best.val) best = { name: row[0], desc: row[2], val, drain: row[4], phase: row[5], g: row[7] || null };
    }
    return best;
  }

  function baseIsUseful(op) {
    const rows = BASE_SKILLS[op.id] || [];
    return rows.some((row) => {
      if (row[1] === 'DORMITORY' || row[4] > 1.0 + 1e-9) return false;
      if (row[1] === 'CONTROL') {
        const g = row[7];
        if (g) return Object.keys(BASE_GLOBAL_NAME).some((k) => (g[k] || 0) > 0);
        return /特殊加成/.test(row[2]);
      }
      return row[3] > 0;
    });
  }

  function baseSkillBrief(op) {
    const rows = BASE_SKILLS[op.id] || [];
    const best = {};
    for (const row of rows) {
      if (row[1] === 'DORMITORY' || row[4] > 1.0 + 1e-9) continue;
      let val = 0;
      let label = '';
      if (row[1] === 'CONTROL') {
        const g = row[7];
        if (g) {
          const keys = Object.keys(BASE_GLOBAL_NAME).filter((k) => (g[k] || 0) > 0).sort((a, b) => g[b] - g[a]);
          if (keys.length) {
            label = `中枢 ${BASE_GLOBAL_NAME[keys[0]]}+${baseNum(g[keys[0]])}%`;
            val = g[keys[0]];
          }
        } else if (/特殊加成/.test(row[2])) {
          label = '中枢 特殊加成';
          val = 3;
        }
      } else if (row[3] > 0) {
        label = `${BASE_FAC_SHORT[row[1]]} +${baseNum(row[3])}%`;
        val = row[3];
      }
      if (label && (!best[row[1]] || val > best[row[1]].val)) best[row[1]] = { val, label };
    }
    return Object.values(best).sort((a, b) => b.val - a.val).slice(0, 2).map((item) => item.label).join(' · ');
  }

  /* ---------- 排班：贪心分配 + 拆成两条队列 ---------- */

  function baseBuildPlan(layout, owned) {
    const cap = {};
    const load = {};
    BASE_FILL_ORDER.forEach((fac) => { cap[fac] = (layout.positions[fac] || 0) * 2; load[fac] = 0; });
    const assigned = new Map();
    const edges = [];
    owned.forEach((entry) => {
      BASE_FILL_ORDER.forEach((fac) => {
        if (!cap[fac]) return;
        const best = baseBestBuff(entry, fac, layout);
        if (!best) return;
        edges.push({ entry, fac, best, weight: best.val * (BASE_FAC_WEIGHT[fac] || 1), op: entry.op });
      });
    });
    edges.sort((a, b) => b.weight - a.weight || b.best.val - a.best.val || b.op.rarity - a.op.rarity || a.op.name.localeCompare(b.op.name, 'zh-Hans-CN'));
    edges.forEach((e) => {
      if (assigned.has(e.op.id) || load[e.fac] >= cap[e.fac]) return;
      assigned.set(e.op.id, { fac: e.fac, best: e.best, op: e.op, entry: e.entry });
      load[e.fac] += 1;
    });
    // 有加成的人用完还缺岗：用剩余干员补位（没有对应技能，但不空岗）
    owned
      .filter((entry) => !assigned.has(entry.op.id))
      .sort((a, b) => b.op.rarity - a.op.rarity || a.op.name.localeCompare(b.op.name, 'zh-Hans-CN'))
      .forEach((entry) => {
        for (const fac of BASE_FILL_ORDER) {
          if (load[fac] < cap[fac]) {
            assigned.set(entry.op.id, { fac, best: null, op: entry.op, entry });
            load[fac] += 1;
            break;
          }
        }
      });
    const byFac = {};
    BASE_FILL_ORDER.forEach((fac) => { byFac[fac] = []; });
    assigned.forEach((info) => { if (byFac[info.fac]) byFac[info.fac].push(info); });
    const queues = { A: {}, B: {} };
    BASE_FILL_ORDER.forEach((fac) => {
      const list = byFac[fac].sort((a, b) => (b.best ? b.best.val : 0) - (a.best ? a.best.val : 0) || b.op.rarity - a.op.rarity || a.op.name.localeCompare(b.op.name, 'zh-Hans-CN'));
      queues.A[fac] = list.filter((_, index) => index % 2 === 0);
      queues.B[fac] = list.filter((_, index) => index % 2 === 1);
    });
    return { queues, assigned };
  }

  function baseQueueGlobal(plan, q) {
    const g = { mft: 0, trade: 0, power: 0, meet: 0, hire: 0 };
    (plan.queues[q].CONTROL || []).forEach((item) => {
      const bg = item.best && item.best.g;
      if (!bg) return;
      Object.keys(g).forEach((k) => { if ((bg[k] || 0) > g[k]) g[k] = bg[k]; });
    });
    return g;
  }

  function baseGlobalLabel(g) {
    const parts = Object.keys(BASE_GLOBAL_NAME).filter((k) => g[k] > 0).map((k) => `${BASE_GLOBAL_NAME[k]} +${baseNum(g[k])}%`);
    return parts.length ? parts.join(' · ') : '';
  }

  function baseGlobalShort(g) {
    const keys = Object.keys(BASE_GLOBAL_NAME).filter((k) => g[k] > 0).sort((a, b) => g[b] - g[a]);
    if (!keys.length) return '';
    return `${BASE_GLOBAL_NAME[keys[0]]}+${baseNum(g[keys[0]])}%${keys.length > 1 ? ` 等${keys.length}项` : ''}`;
  }

  function baseQueueBonus(fac, items, g) {
    if (fac === 'CONTROL') return 0;
    let sum = 0;
    items.forEach((item) => { if (item.best) sum += item.best.val; });
    const key = BASE_GLOBAL_KEY[fac];
    return sum + (key ? g[key] || 0 : 0);
  }

  function baseOpValueLabel(fac, item) {
    if (!item.best) return '补位';
    if (fac === 'CONTROL') {
      if (item.best.g) return baseGlobalShort(item.best.g);
      return /特殊加成/.test(item.best.desc) ? '特殊加成' : '中枢';
    }
    return `+${baseNum(item.best.val)}%`;
  }

  function baseQOpHtml(fac, item) {
    const val = baseOpValueLabel(fac, item);
    const skill = item.best
      ? `${item.best.name}${item.best.drain < 1 ? ` · 心情 ${baseNum(item.best.drain)}/h` : ''}`
      : '无基建加成 · 补位';
    const title = item.best
      ? `${item.op.name} · ${item.best.name}\n${item.best.desc}`
      : `${item.op.name} · 没有适配该设施的基建技能，作为补位`;
    return `<div class="q-op${item.best ? '' : ' is-zero'}" title="${esc(title)}">
        <img src="${__arkImg('avatars', item.op.id)}" alt="" loading="lazy" width="180" height="180">
        <span class="qo-main"><span class="qo-name">${esc(item.op.name)}</span><span class="qo-skill">${esc(skill)}</span></span>
        <span class="qo-val">${esc(val)}</span>
      </div>`;
  }

  function baseQueueHtml(fac, items, q, g, slots) {
    const bonus = baseQueueBonus(fac, items, g);
    let sumLabel;
    if (fac === 'CONTROL') {
      const gl = baseGlobalLabel(g);
      sumLabel = gl ? `全局：${gl}` : '无全局加成';
    } else {
      sumLabel = bonus > 0 ? `合计 +${baseNum(bonus)}%` : '无加成';
    }
    const opsHtml = items.map((item) => baseQOpHtml(fac, item)).join('');
    const empties = Array.from({ length: Math.max(0, slots - items.length) }, () => '<div class="q-empty">队列里还没有人</div>').join('');
    return `<div class="queue ${q === 'A' ? 'q1' : 'q2'}">
        <div class="queue-head"><span class="q-tag ${q === 'A' ? 'q1' : 'q2'}">${q === 'A' ? '队列一' : '队列二'}<small>${q === 'A' ? '08:00–20:00' : '20:00–08:00'}</small></span><span class="queue-sum${bonus > 0 || fac === 'CONTROL' ? '' : ' is-zero'}">${esc(sumLabel)}</span></div>
        <div class="q-ops">${opsHtml}${empties}</div>
      </div>`;
  }

  function basePlanChecks(plan, info, owned, countA, countB) {
    const out = [];
    const seen = { A: new Map(), B: new Map() };
    let maxDrain = 0;
    ['A', 'B'].forEach((q) => {
      BASE_FILL_ORDER.forEach((fac) => {
        (plan.queues[q][fac] || []).forEach((item) => {
          seen[q].set(item.op.id, (seen[q].get(item.op.id) || 0) + 1);
          if (item.best && item.best.drain > maxDrain) maxDrain = item.best.drain;
        });
      });
    });
    let dup = 0;
    seen.A.forEach((n) => { if (n > 1) dup += 1; });
    seen.B.forEach((n) => { if (n > 1) dup += 1; });
    let overlap = 0;
    seen.A.forEach((_, id) => { if (seen.B.has(id)) overlap += 1; });
    out.push({ ok: dup === 0, text: dup === 0 ? '同一队列内没有干员被重复派到两个设施' : `队内重复派驻 ${dup} 人，请调整` });
    out.push({ ok: overlap === 0, text: overlap === 0 ? '两条队列没有共用人选，每人每天只上一班（12 小时）' : `有 ${overlap} 人同时出现在两条队列里` });
    if (baseState.rosterSaved && !owned.some((entry) => entry.op.rarity > BASE_LOW_RARITY)) {
      out.unshift({ ok: false, text: '还没有导入任何五星 / 六星干员：现在全靠 3★ / 4★ 自动补位，吃不到高加成。去「我的干员」导入或勾选。' });
    }
    const vacA = info.perShift - countA;
    const vacB = info.perShift - countB;
    out.push({
      ok: vacA + vacB === 0,
      text: vacA + vacB === 0
        ? `两班岗位全部排满（每班 ${info.perShift} 人，共 ${info.perShift * 2} 人次）`
        : `还有 ${vacA + vacB} 个岗位空缺（队列一 ${vacA} / 队列二 ${vacB}）：可用干员不足，去「我的干员」补充`,
    });
    const workCost = 12 * maxDrain;
    const recover = info.restHours * 2;
    out.push({
      ok: workCost <= recover + 1e-6,
      text: `心情：每班最多消耗 ${baseNum(workCost)} 点，换班后可休息 ${baseNum(info.restHours)} 小时，按满级宿舍约 2.0 点/小时可恢复 ${baseNum(recover)} 点，长期循环不亏心情`,
    });
    if (info.batches > 2) {
      out.push({ ok: false, text: `宿舍床位不足：${info.perShift} 人需要分 ${info.batches} 批轮换，每批只能睡 ${baseNum(info.restHours)} 小时，已自动避开高心情消耗技能；建议把宿舍加到 4 间` });
    }
    const gA = baseGlobalLabel(baseQueueGlobal(plan, 'A'));
    const gB = baseGlobalLabel(baseQueueGlobal(plan, 'B'));
    if (gA || gB) out.push({ ok: true, text: `中枢全局加成：队列一 ${gA || '无'}；队列二 ${gB || '无'}` });
    return out;
  }

  /* ---------- 导入解析：JSON / CSV / Markdown / 纯文本 ---------- */

  const BASE_NAME_INDEX = new Map();
  OPERATORS.forEach((op) => {
    BASE_NAME_INDEX.set(op.name.toLowerCase(), op.id);
    if (op.en) BASE_NAME_INDEX.set(String(op.en).toLowerCase(), op.id);
    BASE_NAME_INDEX.set(op.id.toLowerCase(), op.id);
  });

  function baseParseElite(value) {
    if (value == null || value === '') return null;
    if (typeof value === 'number') return value >= 2 ? 2 : value === 1 ? 1 : 0;
    const s = String(value).trim();
    const phase = /^PHASE_(\d+)/i.exec(s);
    if (phase) return Math.min(2, Number(phase[1]));
    if (/^精英?化?/.test(s)) {
      if (/[二贰2]/.test(s)) return 2;
      if (/[一壹1]/.test(s)) return 1;
      if (/[零0]/.test(s)) return 0;
    }
    const n = Number(s.replace(/[^\d]/g, ''));
    if (!Number.isFinite(n)) return null;
    return n >= 2 ? 2 : n === 1 ? 1 : 0;
  }

  function baseParseLevel(value) {
    if (value == null || value === '') return null;
    const n = Number(String(value).replace(/[^\d]/g, ''));
    return Number.isFinite(n) && n > 0 ? Math.min(90, n) : null;
  }

  function baseMatchOp(token) {
    if (!token) return null;
    let s = String(token).trim().replace(/^["'“”‘’\s]+|["'“”‘’\s]+$/g, '');
    if (!s) return null;
    s = s.replace(/[（(][^（()）]*[)）]$/, '');
    const lower = s.toLowerCase();
    if (BASE_NAME_INDEX.has(lower)) return BASE_NAME_INDEX.get(lower);
    const cleaned = s.replace(/(精[英零一二三123]|精英化?[0-3]|E[012]|Lv\.?\s*\d+|等级?\s*\d+|\d+\s*级|★+|☆+|\s+)/gi, '').trim();
    if (cleaned && BASE_NAME_INDEX.has(cleaned.toLowerCase())) return BASE_NAME_INDEX.get(cleaned.toLowerCase());
    return null;
  }

  function baseNodeId(node) {
    const keys = ['id', 'charId', 'char_id', 'operatorId', 'operator_id', 'key', 'char'];
    for (const k of keys) {
      const v = node[k];
      if (typeof v === 'string' && OP_BY_ID.has(v)) return v;
    }
    return null;
  }

  function baseCollectJson(node, acc, inOwned, lenient, depth = 0) {
    if (!node || depth > 9 || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach((child) => baseCollectJson(child, acc, inOwned, lenient, depth + 1));
      return;
    }
    const id = baseNodeId(node);
    if (id) {
      const flag = node.own ?? node.owned ?? node.have ?? node.isOwned ?? node.obtained;
      const eliteRaw = node.elite ?? node.evolvePhase ?? node.evolve_phase ?? node.promotion ?? node.elitePhase ?? node.elite_phase ?? node.phase;
      const levelRaw = node.level ?? node.lvl ?? node.charLevel ?? node.evoLevel ?? node.levelValue;
      const own = flag === false
        ? false
        : flag === true || inOwned || lenient || eliteRaw != null || levelRaw != null;
      if (own) acc.push({ id, elite: baseParseElite(eliteRaw), level: baseParseLevel(levelRaw) });
    }
    Object.keys(node).forEach((k) => {
      const v = node[k];
      if (v && typeof v === 'object') baseCollectJson(v, acc, inOwned || /^own/i.test(k), lenient, depth + 1);
    });
  }

  function baseParseJson(data) {
    const build = (lenient) => {
      const acc = [];
      baseCollectJson(data, acc, Array.isArray(data), lenient, 0);
      const out = new Map();
      acc.forEach((rec) => {
        const prev = out.get(rec.id);
        if (!prev) out.set(rec.id, rec);
        else if (prev.elite == null && rec.elite != null) out.set(rec.id, rec);
        else if (prev.level == null && rec.level != null) out.set(rec.id, { ...prev, level: rec.level });
      });
      return out;
    };
    const strict = build(false);
    return strict.size ? strict : build(true);
  }

  function baseSplitCells(line) {
    if (line.includes('|')) return line.split('|').map((c) => c.trim());
    if (line.includes('\t')) return line.split('\t').map((c) => c.trim());
    return line.split(',').map((c) => c.trim());
  }

  function baseCellToOp(cell) {
    const direct = baseMatchOp(cell);
    if (direct) return direct;
    const tokens = String(cell || '').match(/[\u4e00-\u9fffA-Za-z0-9·.\-²]+/g) || [];
    for (const t of tokens) {
      const id = baseMatchOp(t);
      if (id) return id;
    }
    return null;
  }

  function baseParseTable(lines) {
    for (let i = 0; i < Math.min(lines.length, 40); i += 1) {
      const cells = baseSplitCells(lines[i]);
      if (cells.length < 2) continue;
      const nameIdx = cells.findIndex((c) => /^(干员|名称|代号|角色|name|operator)$/i.test(c.trim()));
      if (nameIdx < 0) continue;
      const eliteIdx = cells.findIndex((c) => /精英化?|elite|phase|晋升/i.test(c));
      const levelIdx = cells.findIndex((c) => /^(等级|level|lv\.?|级)$/i.test(c.trim()));
      const ownIdx = cells.findIndex((c) => /持有|拥有|own/i.test(c));
      const out = new Map();
      for (let j = i + 1; j < lines.length && out.size < 700; j += 1) {
        if (/^\|?\s*[-: ]+\|/.test(lines[j])) continue;
        const row = baseSplitCells(lines[j]);
        if (row.length < 2 || row.every((c) => !c.trim())) continue;
        if (ownIdx >= 0 && /未持有|未拥有|未获得|^否$|^no$|^false$/i.test((row[ownIdx] || '').trim())) continue;
        const id = baseCellToOp(row[nameIdx] || '');
        if (!id) continue;
        out.set(id, {
          elite: eliteIdx >= 0 ? baseParseElite(row[eliteIdx]) : null,
          level: levelIdx >= 0 ? baseParseLevel(row[levelIdx]) : null,
        });
      }
      if (out.size) return out;
    }
    return null;
  }

  function baseParsePlain(text) {
    const out = new Map();
    text.split(/\r?\n/).forEach((line) => {
      if (/未持有|未拥有|未获得|未解锁/.test(line)) return;
      const tokens = line.split(/[\s,，、;；|/\\]+/).filter(Boolean);
      tokens.forEach((raw) => {
        const t = raw.replace(/^[\[(（【★☆*'"“”`]+|[\]）)】★☆*'"“”`]+$/g, '');
        if (!t) return;
        let id = baseMatchOp(t);
        if (!id && /[:：]/.test(t)) id = baseMatchOp(t.split(/[:：]/).pop());
        if (!id) {
          const cn = t.match(/[\u4e00-\u9fff·]{2,}/g) || [];
          for (const c of cn) {
            const cid = baseMatchOp(c);
            if (cid) { id = cid; break; }
          }
        }
        if (id) out.set(id, null);
      });
    });
    return out;
  }

  function baseParseImport(text) {
    const raw = String(text || '').trim().replace(/^\uFEFF/, '');
    if (!raw) return { map: new Map(), kind: 'empty' };
    if (/^[\[{]/.test(raw)) {
      try {
        const data = JSON.parse(raw);
        const map = baseParseJson(data);
        if (map.size) return { map, kind: 'json' };
      } catch { /* 不是合法 JSON，按表格/文本继续 */ }
    }
    const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const table = baseParseTable(lines);
    if (table && table.size) return { map: table, kind: 'table' };
    return { map: baseParsePlain(raw), kind: 'text' };
  }

  function baseApplyImport(text, sourceLabel) {
    const parsed = baseParseImport(text);
    if (!parsed.map.size) {
      baseState.importMsg = `没有识别到干员${sourceLabel ? `（${sourceLabel}）` : ''}：内容里需要有干员中文名、英文名，或 char_ 开头的干员 ID。`;
      baseState.importCls = 'is-warn';
      renderBase();
      showToast('没有识别到干员，检查一下内容');
      return;
    }
    const next = new Map();
    const skippedLow = new Set();
    parsed.map.forEach((info, id) => {
      const op = OP_BY_ID.get(id);
      if (!op) return;
      if (op.rarity <= BASE_LOW_RARITY) {
        skippedLow.add(id);
        return; // 3★ / 4★ 及以下默认视为都有，不进名单
      }
      next.set(id, info && info.elite != null ? { elite: info.elite, level: info.level ?? null } : null);
    });
    baseState.roster = next;
    baseState.rosterSaved = true;
    baseSaveRoster();
    const withElite = Array.from(next.values()).filter(Boolean).length;
    const lowNote = skippedLow.size ? `；名单里 ${skippedLow.size} 名 3★/4★ 及以下已自动忽略（默认视为都有，直接用来补位）` : '';
    if (!next.size) {
      baseState.importMsg = `名单里没有五星或六星干员${lowNote}。目前只会用 3★/4★ 自动补位，没有加成——确认一下粘贴的是不是我的干员名单？`;
      baseState.importCls = 'is-warn';
      renderBase();
      showToast('没有识别到五星 / 六星干员');
      return;
    }
    baseState.importMsg = `已导入 ${next.size} 名五星 / 六星干员${withElite ? `，其中 ${withElite} 名带精英化信息（按实际练度判断基建技能是否解锁）` : '，未带练度信息（按全员精二处理）'}${lowNote}。下一步点右上角「查看排班方案」。`;
    baseState.importCls = 'is-ok';
    renderBase();
    showToast(`已导入 ${next.size} 名五星 / 六星干员`);
  }

  function baseReadFile(file) {
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      baseState.importMsg = `文件太大（${(file.size / 1024 / 1024).toFixed(1)} MB），不像是干员 Box 导出文件。`;
      baseState.importCls = 'is-warn';
      renderBase();
      return;
    }
    const reader = new FileReader();
    reader.onload = () => baseApplyImport(String(reader.result || ''), file.name);
    reader.onerror = () => {
      baseState.importMsg = `读取文件失败：${file.name}`;
      baseState.importCls = 'is-warn';
      renderBase();
    };
    reader.readAsText(file, 'utf-8');
  }

  /* ---------- 排班结果的文字版（复制用） ---------- */

  function basePlanText() {
    const info = baseLayoutInfo(baseState.cfg);
    const owned = baseOwnedEntries();
    if (!info.powerOk || !owned.length) return '';
    const plan = baseBuildPlan(info, owned);
    const cfg = baseState.cfg;
    const preset = basePresetKey(cfg);
    const lines = [];
    lines.push('【罗德岛干员数据终端】基建排班表');
    lines.push(`布局：${preset === 'custom' ? '自定义' : preset}（${cfg.counts.trade} 贸易 / ${cfg.counts.manuf} 制造 / ${cfg.counts.power} 发电·${cfg.counts.dorm} 宿舍）· 设施 Lv.${info.lv} · 电力 ${info.powerGen}/${info.powerUse}`);
    lines.push('换班：队列一 08:00–20:00，队列二 20:00–08:00；每天 08:00 / 20:00 各换一次。');
    lines.push('');
    BASE_FAC_ORDER.forEach((fac) => {
      const rooms = info.roomCount[fac];
      if (!rooms) return;
      const slots = info.slots[fac];
      lines.push(`■ ${BASE_FAC_NAME[fac]} ×${rooms}（每${fac === 'CONTROL' ? '' : '间'} ${slots} 工位）`);
      for (let r = 0; r < rooms; r += 1) {
        ['A', 'B'].forEach((q) => {
          const g = baseQueueGlobal(plan, q);
          const items = (plan.queues[q][fac] || []).slice(r * slots, (r + 1) * slots);
          const bonus = baseQueueBonus(fac, items, g);
          const parts = items.map((item) => `${item.op.name}（${item.best ? `${item.best.name} ${baseOpValueLabel(fac, item)}` : '补位'}）`);
          const emptyCount = Math.max(0, slots - items.length);
          for (let e = 0; e < emptyCount; e += 1) parts.push('空缺');
          const tail = fac === 'CONTROL'
            ? (baseGlobalLabel(g) ? `全局：${baseGlobalLabel(g)}` : '无全局加成')
            : (bonus > 0 ? `合计 +${baseNum(bonus)}%` : '无加成');
          lines.push(`  ${rooms > 1 ? `${r + 1} 号 ` : ''}${q === 'A' ? '队列一' : '队列二'}：${parts.join('、')}  ｜ ${tail}`);
        });
      }
    });
    lines.push('');
    lines.push(`宿舍轮换：${cfg.counts.dorm} 间宿舍共 ${info.beds} 床；非当班队列分 ${info.batches} 批轮换，每批 ${baseNum(info.restHours)} 小时。`);
    lines.push('说明：基建技能按内嵌数据原文取值；配方限定、同设施人数等条件加成不逐项计算，实际效率通常更高。');
    return lines.join('\n');
  }

  function baseCopyPlan() {
    const text = basePlanText();
    if (!text) {
      showToast('先修正电力或补充干员再复制');
      return;
    }
    const done = () => showToast('基建排班表已复制');
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(done).catch(() => {
        if (copyViaTextarea(text)) done();
        else showToast('复制失败，请手动截图');
      });
    } else if (copyViaTextarea(text)) done();
    else showToast('复制失败，请手动截图');
  }

  /* ---------- 三个标签页的渲染 ---------- */

  function renderBaseLayout() {
    const content = $('#baseContent');
    if (!content) return;
    const cfg = baseState.cfg;
    const info = baseLayoutInfo(cfg);
    const preset = basePresetKey(cfg);
    const presetsHtml = Object.keys(BASE_PRESETS).map((key) => `
        <button class="base-preset${preset === key ? ' is-active' : ''}" type="button" data-base-preset="${key}">
          <strong>${key}</strong><small>${BASE_PRESETS[key].desc}</small>
        </button>`).join('') + `
        <div class="base-preset is-static${preset === 'custom' ? ' is-active' : ''}"><strong>自定义</strong><small>用下面按钮自己调</small></div>`;

    const steps = [
      ['power', '发电站', '1–3 座', 1, 3],
      ['trade', '贸易站', '0–4 座', 0, 4],
      ['manuf', '制造站', '0–5 座', 0, 5],
      ['dorm', '宿舍', '1–4 间', 1, 4],
    ].map(([key, label, hint, min, max]) => {
      const v = cfg.counts[key];
      return `<div class="base-stepper"><span>${label}<i>${hint}</i></span>
          <span class="base-step">
            <button type="button" data-base-step="${key}" data-dir="-1" aria-label="减少${label}" ${v <= min ? 'disabled' : ''}>−</button>
            <b>${v}</b>
            <button type="button" data-base-step="${key}" data-dir="1" aria-label="增加${label}" ${v >= max ? 'disabled' : ''}>+</button>
          </span></div>`;
    }).join('');

    const opts = (from, to, cur) => Array.from({ length: to - from + 1 }, (_, i) => from + i)
      .map((n) => `<option value="${n}"${n === cur ? ' selected' : ''}>Lv.${n}</option>`).join('');

    const chips = BASE_FAC_ORDER.filter((fac) => info.positions[fac] > 0).map((fac) => {
      const extra = fac === 'MANUFACTURE' || fac === 'TRADING' ? ` ×${info.roomCount[fac]}` : '';
      return `<span class="base-pos-chip">${BASE_FAC_NAME[fac]}${extra} <b>${info.positions[fac]}</b> 岗</span>`;
    }).join('') + `<span class="base-pos-chip">宿舍 <b>${info.beds}</b> 床</span>`;
    const emptyFacs = BASE_FAC_ORDER.filter((fac) => !info.positions[fac]).map((fac) => BASE_FAC_NAME[fac]).join('、');

    const balance = info.powerGen - info.powerUse;
    const nextBtn = baseState.rosterSaved
      ? '<button class="btn btn-primary btn-sm" type="button" data-base-go="plan">生成排班方案<svg class="icon" aria-hidden="true"><use href="#i-arrow"></use></svg></button><button class="btn btn-ghost btn-sm" type="button" data-base-go="roster">改我的干员</button>'
      : '<button class="btn btn-primary btn-sm" type="button" data-base-go="roster">下一步：导入我的干员<svg class="icon" aria-hidden="true"><use href="#i-arrow"></use></svg></button><button class="btn btn-ghost btn-sm" type="button" data-base-go="plan">先按全部干员演示</button>';

    content.innerHTML = `
      <p class="base-note">选一个和你游戏里一致的布局；数量一改就会自动变成「自定义」。功能设施（中枢 / 会客室 / 办公室 / 回收站 / 加工站 / 训练室）固定各 1 间，不参与数量调整。</p>
      <div class="base-presets">${presetsHtml}</div>
      <div class="base-grid">
        <section class="base-card">
          <h4>房间数量</h4>
          <div class="base-steppers">${steps}</div>
        </section>
        <section class="base-card">
          <h4>设施等级</h4>
          <div class="base-selects">
            <label class="base-select"><span>生产 / 功能设施等级<i>（发电·贸易·制造·会客·办公·回收·训练）</i></span>
              <select data-base-select="facLevel">${opts(1, 3, cfg.facLevel)}</select></label>
            <label class="base-select"><span>宿舍等级</span><select data-base-select="dormLevel">${opts(1, 5, cfg.dormLevel)}</select></label>
            <label class="base-select"><span>控制中枢等级</span><select data-base-select="centralLevel">${opts(1, 5, cfg.centralLevel)}</select></label>
          </div>
        </section>
        <section class="base-card">
          <h4>固定功能设施</h4>
          <ul class="base-fixed-list">
            <li>控制中枢<span>Lv.${cfg.centralLevel} · ${info.slots.CONTROL} 工位</span></li>
            <li>会客室<span>2 工位</span></li>
            <li>办公室<span>1 工位</span></li>
            <li>回收站<span>${info.slots.RECYCLE} 工位</span></li>
            <li>加工站<span>1 工位</span></li>
            <li>训练室<span>1 个协助位（训练位给受训干员）</span></li>
          </ul>
        </section>
      </div>
      <div class="base-power${info.powerOk ? '' : ' is-bad'}">
        <span>电力 产出 <b>${info.powerGen}</b> / 消耗 <b>${info.powerUse}</b></span>
        <span class="${info.powerOk ? 'ok' : 'bad'}">${info.powerOk ? (balance === 0 ? '刚好平衡 ✓' : `余量 +${balance} ✓`) : `还缺 ${-balance}，无法满负荷运转`}</span>
        <span>每班岗位 <b>${info.perShift}</b> 个 → 两班共需 <b>${info.perShift * 2}</b> 名干员</span>
        <span>换班后每人可休息 <b>${baseNum(info.restHours)}</b> 小时</span>
      </div>
      <div class="base-positions">${chips}${emptyFacs ? `<span class="base-pos-chip is-empty">未建：${emptyFacs}</span>` : ''}</div>
      <div class="base-plan-actions">${nextBtn}</div>
      <p class="base-disclaimer">电力与工位取自官方建筑表：发电站 Lv1/2/3 产电 60/130/270；贸易站与制造站耗电 10/30/60、工位 1/2/3；宿舍耗电 10/20/30/45/65；会客室 / 办公室 / 训练室耗电 10/30/60；加工站固定 10。默认 243 三座 3 级发电站刚好带满。</p>`;
  }

  function renderRosterList() {
    const host = $('#baseRosterList');
    if (!host) return;
    const demo = !baseState.rosterSaved;
    const q = baseState.search.trim().toLowerCase();
    const list = OPERATORS
      .filter((op) => {
        if (op.rarity <= BASE_LOW_RARITY) return false;
        if (baseState.rarity === 'low') { if (op.rarity > 3) return false; }
        else if (baseState.rarity !== 'all' && op.rarity !== Number(baseState.rarity)) return false;
        if (baseState.usefulOnly && !baseIsUseful(op)) return false;
        if (!q) return true;
        return op.name.toLowerCase().includes(q) || (op.en || '').toLowerCase().includes(q) || op.id.toLowerCase().includes(q);
      })
      .slice()
      .sort((a, b) => b.rarity - a.rarity || a.name.localeCompare(b.name, 'zh-Hans-CN'));
    host.innerHTML = list.length ? list.map((op) => {
      const on = !demo && baseState.roster.has(op.id);
      return `<button class="roster-op${on ? ' is-on' : ''}" type="button" data-roster-op="${esc(op.id)}" aria-pressed="${on}" title="点击选中 / 取消">
          <img src="${__arkImg('avatars', op.id)}" alt="" loading="lazy" width="180" height="180">
          <span class="ro-main"><span class="ro-name">${esc(op.name)}<span class="rarity-stars" data-rarity="${op.rarity}" aria-hidden="true">${stars(op.rarity)}</span></span><span class="ro-skill">${esc(baseSkillBrief(op) || '无基建加成')}</span></span>
          <span class="ro-check" aria-hidden="true"><svg class="icon" aria-hidden="true"><use href="#i-check"></use></svg></span>
        </button>`;
    }).join('') : '<div class="roster-empty">没有匹配的干员，换个关键词或稀有度试试。</div>';
  }

  function updateBaseRosterCount() {
    const count = $('#baseOwnedCount');
    if (count) {
      const picked = Array.from(baseState.roster.keys()).filter((id) => (OP_BY_ID.get(id)?.rarity || 0) > BASE_LOW_RARITY).length;
      count.textContent = String(picked);
    }
  }

  function renderBaseRoster() {
    const content = $('#baseContent');
    if (!content) return;
    const ownedCount = baseOwnedEntries().length;
    const demo = !baseState.rosterSaved;
    const totalHigh = OPERATORS.filter((op) => op.rarity > BASE_LOW_RARITY).length;
    const totalLow = OPERATORS.length - totalHigh;
    const pickedHigh = Array.from(baseState.roster.keys()).filter((id) => (OP_BY_ID.get(id)?.rarity || 0) > BASE_LOW_RARITY).length;
    const rarities = [['all', '全部'], ['6', '6★'], ['5', '5★']];
    content.innerHTML = `
      <div class="roster-head">
        <div class="roster-count">${demo ? `当前按全部干员演示（<b>${OPERATORS.length}</b> 名）` : `已选 <b id="baseOwnedCount">${pickedHigh}</b> 名五星 / 六星 <span>（共 ${totalHigh} 名）</span>`} <span>· 3★ / 4★ 共 ${totalLow} 名默认视为都有，自动补位</span>${demo ? ' <span id="baseRosterNote">· 尚未导入</span>' : ''}</div>
        <button class="btn btn-primary btn-sm" type="button" data-base-go="plan">查看排班方案<svg class="icon" aria-hidden="true"><use href="#i-arrow"></use></svg></button>
      </div>
      <div class="base-card" style="margin-top:12px">
        <h4>一键导入（只认五星 / 六星，3★、4★ 不用管）</h4>
        <p class="base-note">3★、4★ 公招基本都能出，这里默认你全都有，直接拿来补位；需要导入的只有<b>五星和六星</b>。最省事的方式：MAA「小工具 → 干员识别」识别完，把导出的 <b>Arknights_OperBox_Export.json</b> 拖进来；或者把 MAA 复制到剪贴板的文本 / CSV / Markdown 直接粘贴到下面，<b>粘上就自动解析</b>。只写名字的名单（中文名、英文名、char_ ID）也能认，其余低星名字会自动忽略。</p>
        <div class="roster-drop" id="baseDrop">把导出文件拖到这里，或 <label>选择文件<input type="file" id="baseFile" accept=".json,.csv,.md,.txt,application/json,text/plain"></label></div>
        <div class="roster-import">
          <textarea id="baseImportText" placeholder="Ctrl+V 直接粘贴（粘上就自动解析）：MAA 干员识别结果，或任意含五星 / 六星干员名的名单文本"></textarea>
          <button class="btn btn-primary btn-sm" type="button" data-roster-parse>解析并导入</button>
        </div>
        ${baseState.importMsg ? `<p class="roster-msg ${baseState.importCls}">${esc(baseState.importMsg)}</p>` : ''}
      </div>
      <div class="roster-tools">
        <input class="roster-search" id="baseSearch" type="search" placeholder="搜索五星 / 六星干员（名字或英文名）" value="${esc(baseState.search)}">
        <div class="roster-rarity">${rarities.map(([key, label]) => `<button class="roster-chip${baseState.rarity === key ? ' is-active' : ''}" type="button" data-roster-rarity="${key}">${label}</button>`).join('')}<button class="roster-chip is-ghost${baseState.usefulOnly ? ' is-active' : ''}" type="button" data-roster-useful>只看有基建加成的</button></div>
      </div>
      <div class="roster-bulk">
        <button class="roster-chip" type="button" data-roster-bulk="useful">全选有基建加成的</button>
        <button class="roster-chip" type="button" data-roster-bulk="six">全选六星</button>
        <button class="roster-chip" type="button" data-roster-bulk="five">全选五星及以上</button>
        <button class="roster-chip" type="button" data-roster-bulk="all">全选</button>
        <button class="roster-chip" type="button" data-roster-bulk="none">清空</button>
        ${baseState.rosterSaved ? '<button class="roster-chip is-ghost" type="button" data-roster-demo>恢复“全部干员演示”</button>' : ''}
      </div>
      <div class="roster-list" id="baseRosterList"></div>
      <p class="base-disclaimer">手动点选是兜底：点卡片即选中 / 取消，名单存在本机浏览器里，下次打开自动带出。带精英化信息时按实际练度判断技能解锁（例如能天使的“物流专家 +35%”需要精二），没带就按精二计算。这里只读取你自己提供的文件或文本，不上传、不联网。</p>`;
    renderRosterList();
  }

  function renderBasePlan() {
    const content = $('#baseContent');
    if (!content) return;
    const cfg = baseState.cfg;
    const info = baseLayoutInfo(cfg);
    if (!info.powerOk) {
      content.innerHTML = `<div class="base-warnbox"><div><b>电力不足，排班生成不了。</b><br>当前发电 ${info.powerGen}、耗电 ${info.powerUse}，还差 ${info.powerUse - info.powerGen}。降低设施等级、减少房间数量，或把发电站补满。</div><button class="btn btn-primary btn-sm" type="button" data-base-go="layout">去调整布局</button></div>`;
      return;
    }
    const owned = baseOwnedEntries();
    if (!owned.length) {
      content.innerHTML = `<div class="base-empty">你目前选了 0 名干员，排不出任何岗位。<br>去「我的干员」导入名单、勾选干员，或恢复“全部干员演示”。<br><button class="btn btn-primary btn-sm" type="button" data-base-go="roster">去导入干员</button> <button class="btn btn-ghost btn-sm" type="button" data-roster-demo>恢复全部干员演示</button></div>`;
      return;
    }
    const plan = baseBuildPlan(info, owned);
    const preset = basePresetKey(cfg);
    const countA = BASE_FILL_ORDER.reduce((sum, fac) => sum + (plan.queues.A[fac] || []).length, 0);
    const countB = BASE_FILL_ORDER.reduce((sum, fac) => sum + (plan.queues.B[fac] || []).length, 0);
    const vacA = info.perShift - countA;
    const vacB = info.perShift - countB;
    const checks = basePlanChecks(plan, info, owned, countA, countB);

    const planSummary = `
      <div class="base-plan-summary">
        <div class="bps-item"><span>基建布局</span><strong>${esc(preset === 'custom' ? '自定义' : preset)}<small>${cfg.counts.trade} 贸 / ${cfg.counts.manuf} 造 / ${cfg.counts.power} 发电</small></strong></div>
        <div class="bps-item"><span>电力</span><strong>${info.powerGen}/${info.powerUse}<small>${info.powerGen === info.powerUse ? '刚好平衡' : `余 ${info.powerGen - info.powerUse}`}</small></strong></div>
        <div class="bps-item"><span>每班岗位</span><strong>${info.perShift}<small>人</small></strong></div>
        <div class="bps-item"><span>可用干员</span><strong>${owned.length}<small>名${baseState.rosterSaved ? ' · 含3/4★补位' : ' · 演示'}</small></strong></div>
        <div class="bps-item${vacA + vacB > 0 ? ' is-warn' : ''}"><span>空缺岗位</span><strong>${vacA + vacB}<small>一 ${vacA} / 二 ${vacB}</small></strong></div>
        <div class="bps-item"><span>宿舍</span><strong>${info.beds}<small>床 · 每人休 ${baseNum(info.restHours)} 小时</small></strong></div>
      </div>`;

    const checksHtml = `<ul class="base-checks">${checks.map((item) => `<li class="base-check${item.ok ? '' : ' is-warn'}">${esc(item.text)}</li>`).join('')}</ul>`;

    const facHtml = BASE_FAC_ORDER.filter((fac) => info.positions[fac] > 0).map((fac) => {
      const rooms = info.roomCount[fac];
      const slots = info.slots[fac];
      let inst = '';
      for (let r = 0; r < rooms; r += 1) {
        const a = (plan.queues.A[fac] || []).slice(r * slots, (r + 1) * slots);
        const b = (plan.queues.B[fac] || []).slice(r * slots, (r + 1) * slots);
        const gA = baseQueueGlobal(plan, 'A');
        const gB = baseQueueGlobal(plan, 'B');
        inst += `<div class="fac-inst">
            <div class="fac-title"><b>${BASE_FAC_NAME[fac]}${rooms > 1 ? ` ${r + 1} 号` : ''}</b><span>${slots} 个工位${fac === 'CONTROL' ? ` · Lv.${cfg.centralLevel}` : ''}</span></div>
            <div class="queue-pair">${baseQueueHtml(fac, a, 'A', gA, slots)}${baseQueueHtml(fac, b, 'B', gB, slots)}</div>
          </div>`;
      }
      return `<section class="base-fac" data-fac="${fac}">
          <div class="base-fac-head"><h4>${BASE_FAC_NAME[fac]} ×${rooms}</h4><span>${fac === 'CONTROL' ? '全局加成取最高值' : fac === 'TRAINING' ? '只排协助位；不专精时可不派人' : fac === 'WORKSHOP' ? '加工时才需要人在岗' : `每${fac === 'DORMITORY' ? '间' : '座'} ${slots} 个工位`}</span></div>
          ${inst}
        </section>`;
    }).join('');

    // 宿舍轮换名单
    const dormParts = [];
    ['A', 'B'].forEach((q) => {
      const names = BASE_FILL_ORDER.flatMap((fac) => (plan.queues[q][fac] || []).map((item) => item.op.name));
      if (!names.length) return;
      const per = Math.ceil(names.length / info.batches);
      const startHour = q === 'A' ? 20 : 8;
      const batchHours = 12 / info.batches;
      for (let i = 0; i < info.batches; i += 1) {
        const chunk = names.slice(i * per, (i + 1) * per);
        if (!chunk.length) continue;
        const from = (startHour + i * batchHours) % 24;
        const to = (startHour + (i + 1) * batchHours) % 24;
        dormParts.push(`<div class="dorm-batch"><b>${q === 'A' ? '队列一' : '队列二'}休息 · 第 ${i + 1} 批（${pad2(Math.floor(from))}:00–${pad2(Math.floor(to))}:00，${chunk.length} 人）</b><p>${esc(chunk.join('、'))}</p></div>`);
      }
    });
    const dormHtml = dormParts.length ? `<details class="base-details"><summary>查看宿舍轮换名单（非当班队列怎么分批睡）</summary><div class="bd-body">${dormParts.join('')}<p>每间宿舍 5 床，共 ${info.beds} 床；分 ${info.batches} 批轮换，每批 ${baseNum(info.restHours)} 小时，按满级宿舍约 2.0 点/小时估算可回 ${baseNum(info.restHours * 2)} 点心情。</p></div></details>` : '';

    content.innerHTML = `
      <div class="base-plan-actions" style="margin-top:0;margin-bottom:12px">
        <button class="btn btn-primary btn-sm" type="button" data-base-copy><svg class="icon" aria-hidden="true"><use href="#i-copy"></use></svg>复制排班表</button>
        <button class="btn btn-ghost btn-sm" type="button" data-base-go="layout">改布局</button>
        <button class="btn btn-ghost btn-sm" type="button" data-base-go="roster">改我的干员</button>
        ${baseState.rosterSaved ? '' : '<span class="base-note" style="margin:0">当前未导入名单，按全部干员演示；导入后只排你有的。</span>'}
      </div>
      ${planSummary}
      ${checksHtml}
      <div class="base-queue-hint">
        <span class="q-tag q1">队列一<small>08:00–20:00 · 白天</small></span>
        <span class="q-tag q2">队列二<small>20:00–08:00 · 夜间</small></span>
        <span>每天 08:00 和 20:00 各换一次班：到点把队列一的人从对应设施里换成队列二的人，两班岗位完全一致。</span>
      </div>
      ${facHtml}
      ${dormHtml}
      <details class="base-details"><summary>排班口径与假设（点开看）</summary><div class="bd-body"><ul>
        <li>干员拥有情况只来自你自己导入的文件 / 文本 / 手选，存本机浏览器；页面不联网、不读取游戏账号。</li>
        <li>换班制按 12 小时两班倒：每人每天上一班（12 小时），其余 12 小时进宿舍休息。每人心情消耗取所用技能文本里的“每小时消耗”（基础 1.0/h，技能 +0.25 即 1.25/h）；只选用能回满心情的技能，心情消耗偏高的技能会被自动避开。</li>
        <li>宿舍恢复按满级宿舍、氛围 5000 估算 2.0 点/小时。换班后休息方人数超过床位数时自动分批（每批 12 / 批数 小时）。床位少于 3 批时可选技能明显变少，界面会给出提示。</li>
        <li>加成数值取技能自带的 efficiency（缺省时取描述中首个百分数）：如“标准化 +15%”“订单获取效率 +35%”。配方限定（作战记录 / 源石类等）、同设施人数、阵营联动、线索倾向等条件加成不逐项计算，实际效率通常更高；被“只有自身处于工作状态”限定的技能不会放进多人工位。</li>
        <li>中枢技能只计算“所有制造站 +x% / 所有贸易站 +x%”这类全局加成（同种效果取最高），特殊阵营加成仅标为“特殊加成”，未折算数值。</li>
        <li>训练室只排 1 个协助位，训练位留给受训干员；加工站在加工时才有产出，平时可以空着。</li>
      </ul></div></details>
      <p class="base-disclaimer">基建数据：ArknightsGameData「building_data.json」（与页面内嵌干员数据同版本）。排班为本地贪心求解，目标是先把贸易 / 制造 / 发电 / 中枢填满并给出最高加成组合，不保证全局最优；实际以游戏内为准。</p>`;
  }

  function renderBase() {
    $$('#baseTabs [data-base-tab]').forEach((btn) => {
      const active = btn.dataset.baseTab === baseState.tab;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    if (baseState.tab === 'roster') renderBaseRoster();
    else if (baseState.tab === 'plan') renderBasePlan();
    else renderBaseLayout();
  }

  function openBase(tab) {
    if (tab === 'layout' || tab === 'roster' || tab === 'plan') baseState.tab = tab;
    renderBase();
    openOverlay('baseOverlay');
    const modal = $('#baseOverlay .modal');
    if (modal) {
      if (typeof modal.scrollTo === 'function') modal.scrollTo({ top: 0 });
      else modal.scrollTop = 0;
    }
  }

  function baseStep(key, dir) {
    const limits = { power: [1, 3], trade: [0, 4], manuf: [0, 5], dorm: [1, 4] };
    if (!limits[key]) return;
    const [min, max] = limits[key];
    const next = clamp(baseState.cfg.counts[key] + dir, min, max);
    if (next === baseState.cfg.counts[key]) return;
    baseState.cfg.counts[key] = next;
    baseSaveCfg();
    renderBaseLayout();
  }

  function baseToggleOp(id) {
    if (!OP_BY_ID.has(id)) return;
    const wasDemo = !baseState.rosterSaved;
    if (wasDemo) {
      baseState.roster = new Map();
      baseState.rosterSaved = true;
    }
    if (baseState.roster.has(id)) baseState.roster.delete(id);
    else baseState.roster.set(id, null);
    baseSaveRoster();
    if (wasDemo) {
      // 从「全部干员演示」切到真实名单：整体重绘，表头与列表状态才一致
      renderBaseRoster();
      return;
    }
    const row = $(`#baseRosterList [data-roster-op="${id}"]`);
    if (row) {
      const on = baseState.roster.has(id);
      row.classList.toggle('is-on', on);
      row.setAttribute('aria-pressed', String(on));
    }
    updateBaseRosterCount();
  }

  function baseBulk(kind) {
    if (!baseState.rosterSaved) {
      baseState.roster = new Map();
      baseState.rosterSaved = true;
    }
    const add = (op) => { if (op.rarity > BASE_LOW_RARITY && !baseState.roster.has(op.id)) baseState.roster.set(op.id, null); };
    if (kind === 'all') OPERATORS.forEach(add);
    else if (kind === 'none') baseState.roster = new Map();
    else if (kind === 'six') OPERATORS.filter((op) => op.rarity === 6).forEach(add);
    else if (kind === 'five') OPERATORS.filter((op) => op.rarity >= 5).forEach(add);
    else if (kind === 'useful') OPERATORS.filter((op) => op.rarity > BASE_LOW_RARITY && baseIsUseful(op)).forEach(add);
    baseSaveRoster();
    baseState.tab = 'roster';
    renderBase();
  }

  function initBase() {
    baseLoad();
    const tabs = $('#baseTabs');
    if (tabs) {
      tabs.addEventListener('click', (event) => {
        const btn = event.target.closest('[data-base-tab]');
        if (!btn) return;
        baseState.tab = btn.dataset.baseTab;
        renderBase();
        const modal = $('#baseOverlay .modal');
        if (modal) modal.scrollTop = 0;
      });
    }
    const content = $('#baseContent');
    if (!content) return;
    content.addEventListener('click', (event) => {
      const t = event.target;
      const preset = t.closest('[data-base-preset]');
      if (preset) {
        const p = BASE_PRESETS[preset.dataset.basePreset];
        if (p) {
          baseState.cfg.counts = { ...p.counts };
          baseSaveCfg();
          renderBaseLayout();
        }
        return;
      }
      const step = t.closest('[data-base-step]');
      if (step) {
        baseStep(step.dataset.baseStep, Number(step.dataset.dir));
        return;
      }
      const go = t.closest('[data-base-go]');
      if (go) {
        baseState.tab = go.dataset.baseGo;
        renderBase();
        const modal = $('#baseOverlay .modal');
        if (modal) modal.scrollTop = 0;
        return;
      }
      const rosterOp = t.closest('[data-roster-op]');
      if (rosterOp) {
        baseToggleOp(rosterOp.dataset.rosterOp);
        return;
      }
      const bulk = t.closest('[data-roster-bulk]');
      if (bulk) {
        baseBulk(bulk.dataset.rosterBulk);
        return;
      }
      const rarity = t.closest('[data-roster-rarity]');
      if (rarity) {
        baseState.rarity = rarity.dataset.rosterRarity;
        renderBaseRoster();
        return;
      }
      if (t.closest('[data-roster-useful]')) {
        baseState.usefulOnly = !baseState.usefulOnly;
        renderBaseRoster();
        return;
      }
      if (t.closest('[data-roster-parse]')) {
        const ta = $('#baseImportText');
        baseApplyImport(ta ? ta.value : '', '粘贴文本');
        return;
      }
      if (t.closest('[data-roster-demo]')) {
        baseState.roster = new Map();
        baseState.rosterSaved = false;
        try { window.localStorage.removeItem(BASE_ROSTER_KEY); } catch { /* ignore */ }
        baseState.importMsg = '已恢复为「全部干员演示」。导入或点选干员后会按你的名单排。';
        baseState.importCls = '';
        renderBase();
        return;
      }
      if (t.closest('[data-base-copy]')) baseCopyPlan();
    });
    content.addEventListener('change', (event) => {
      const target = event.target;
      const sel = target.closest('[data-base-select]');
      if (sel) {
        baseState.cfg[sel.dataset.baseSelect] = Number(sel.value);
        baseSaveCfg();
        renderBaseLayout();
        return;
      }
      if (target && target.id === 'baseFile') {
        const file = target.files && target.files[0];
        if (file) baseReadFile(file);
        target.value = '';
      }
    });
    content.addEventListener('input', (event) => {
      if (event.target && event.target.id === 'baseSearch') {
        baseState.search = event.target.value;
        renderRosterList();
      }
    });
    content.addEventListener('paste', (event) => {
      const ta = event.target;
      if (ta && ta.id === 'baseImportText') {
        setTimeout(() => baseApplyImport(ta.value, '粘贴内容'), 0);
      }
    });
    content.addEventListener('dragover', (event) => {
      const zone = event.target.closest('.roster-drop');
      if (!zone) return;
      event.preventDefault();
      zone.classList.add('is-over');
    });
    content.addEventListener('dragleave', (event) => {
      const zone = event.target.closest('.roster-drop');
      if (zone) zone.classList.remove('is-over');
    });
    content.addEventListener('drop', (event) => {
      const zone = event.target.closest('.roster-drop');
      if (!zone) return;
      event.preventDefault();
      zone.classList.remove('is-over');
      const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
      if (file) baseReadFile(file);
    });
  }

  /* ------------------------------------------------------------------ */
  /* 敌方档案库（Boss / 精英 / 特殊机制小怪，含集成战略）               */
  /* ------------------------------------------------------------------ */

  const ENEMY_RAW = window.__ARK_ENEMY__ || { meta: {}, enemies: [] };
  const ENEMY_TOPICS = (ENEMY_RAW.meta && ENEMY_RAW.meta.topics) || {};
  const ENEMIES = (ENEMY_RAW.enemies || []).map((row) => ({
    name: row[0],
    lv: row[1],
    topics: row[2] || '',
    idx: row[3] || '',
    desc: row[4] || '',
    hp: row[5],
    atk: row[6],
    def: row[7],
    res: row[8],
    int: row[9],
    spd: row[10],
    wt: row[11],
    rg: row[12],
    lpr: row[13],
    stun: row[14],
    sil: row[15],
    regen: row[16],
    block: row[17],
    way: row[18],
    motion: row[19],
    dmg: row[20],
    variants: row[21] || 1,
    skills: row[22] || [],
    talents: row[23] || [],
    id: row[24],
    src: (() => {
      const num = Number((/^enemy_(\d+)_/.exec(row[24] || '') || [0, 0])[1]);
      if (num >= 2000 && num < 3000) return 'is';
      if (num >= 7000 && num < 8000) return 'ra';
      if (num >= 8000) return 'other';
      return 'main';
    })(),
  }));
  const ENEMY_BY_ID = new Map(ENEMIES.map((e) => [e.id, e]));
  const ENEMY_TEXT = window.__ARK_ENEMY_TEXT__ || {};
  const ENEMY_SOURCE = window.__ARK_ENEMY_SOURCE__ || { dict: [], ops: {} };
  const ENEMY_LV_NAME = { 3: 'BOSS', 2: '精英', 1: '特殊小怪' };
  const ENEMY_TOPIC_SHORT = { '1': '傀影', '2': '水月', '3': '银凇', '4': '萨卡兹', '5': '界园', '6': '黑流树海' };
  const ENEMY_SRC_NAME = { main: '主线 / SideStory', ra: '生息演算', other: '其他模式' };
  const ENEMY_WAY_LABEL = { MELEE: '近战', RANGED: '远程', ALL: '近战 + 远程', NONE: '不攻击' };
  const ENEMY_SKILL_LABEL = {
    summon: '召唤', Summon: '召唤', Spawn: '生成', spawn: '生成', Revive: '复活', revive: '复活',
    Reborning: '重生', Reborn: '重生', fake_revive: '假死 / 复活', shield: '护盾', Shield: '护盾',
    Blink: '闪现', blink: '闪现', Charge: '冲锋', charge: '冲锋', ChargeAttack: '冲锋攻击',
    Boom: '爆炸', boom: '爆炸', boomb: '爆炸', Bombard: '轰炸', AOEAttack: '范围攻击', aoe: '范围攻击',
    MultiAttack: '连击', StunAttack: '眩晕攻击', stuncombat: '眩晕打击', Devour: '吞噬', Eat: '吞噬 / 进食',
    Fly: '飞行', TakeOff: '起飞', Roar: '咆哮', PowerAttack: '强力攻击', CrossAttack: '交叉攻击',
    StartBattle: '开战强化', Awake: '觉醒', Transfor: '变形', switch: '形态切换', heal: '治疗', Heal: '治疗',
    Fire: '火焰伤害', Flame: '火焰伤害', coldattack: '寒冷攻击', slapshot: '拍击', clearance: '清场',
    passtheball: '传接球', Lasso: '套索', Doom: '终局审判', Backstab: '背刺', Steal: '窃取',
  };
  const ENEMY_BB_LABEL = {
    atk_scale: '攻击倍率', duration: '持续(秒)', range_radius: '半径', interval: '间隔(秒)', stun: '眩晕(秒)',
    max_target: '目标数', enemy_key: '召唤对象', ep_damage_ratio: '元素损伤倍率', cnt: '数量', move_speed: '移速',
    branch_id: '分支', projectile_range: '弹道距离', value: '数值', hp_ratio: '生命比例', attack_speed: '攻速',
    sp: 'SP', dist: '距离', hit_duration: '命中持续(秒)', projectile_life_time: '弹道存在(秒)', atk: '攻击',
    projectile_delay_time: '弹道延迟(秒)', damage_resistance: '伤害减免', respawn_time: '刷新(秒)', times: '次数',
    def: '防御', max_cnt: '上限', max_stack_cnt: '最大层数', hit_interval: '命中间隔(秒)', heal_scale: '治疗倍率',
    damage: '伤害', cost: '费用', cooldown: '冷却(秒)', block_duration: '阻挡(秒)', max_hp: '生命上限',
    speed: '速度', range: '范围', radius: '半径', count: '数量', time: '时间(秒)', hp: '生命', shield: '护盾值',
    life_point_reduce: '漏怪扣血', buff: '增益', stack: '层数', max_stack: '最大层数', trigger: '触发',
  };
  const enemyState = { q: '', lv: 'all', topic: 'all', sel: null };

  function enemyDmgLabel(flags) {
    const parts = [];
    if (flags & 1) parts.push('物理');
    if (flags & 2) parts.push('法术');
    if (flags & 8) parts.push('治疗');
    if (!parts.length) parts.push('无伤害');
    return parts.join(' + ');
  }

  function enemyCdText(cd) {
    const parts = String(cd || '').split('\n').map((x) => x.trim()).filter(Boolean);
    if (!parts.length || parts.every((x) => x === '/')) return '';
    if (parts.length >= 2) return `初始 ${parts[0]} 秒 · 冷却 ${parts[1]} 秒`;
    return `冷却 ${parts[0]} 秒`;
  }

  function enemySpText(sp) {
    const parts = String(sp || '').split('\n').map((x) => x.trim()).filter(Boolean);
    if (!parts.length || parts.every((x) => x === '/')) return '';
    return `技力消耗 ${parts.join(' / ')}`;
  }

  function enemySkillKeys(e) {
    return (e.skills || []).map((s) => String(s[0] || '').toLowerCase()).join(' ');
  }

  function enemyTags(e) {
    const tags = [];
    if (e.lpr >= 10) tags.push({ label: `漏怪 -${e.lpr}`, danger: true });
    else if (e.lpr >= 2) tags.push({ label: `漏怪 -${e.lpr}`, danger: e.lpr >= 3 });
    if (e.stun) tags.push({ label: '免疫眩晕', danger: false });
    if (e.sil) tags.push({ label: '免疫沉默', danger: false });
    if (e.def >= 1000) tags.push({ label: '高物防', danger: true });
    if (e.res >= 70) tags.push({ label: '高法抗', danger: true });
    if (e.hp >= 200000) tags.push({ label: '血牛', danger: true });
    if (e.atk >= 2000) tags.push({ label: '高攻击', danger: true });
    if (e.motion === 'FLY') tags.push({ label: '飞行', danger: false });
    if (e.regen > 0) tags.push({ label: '自回血', danger: false });
    const keys = enemySkillKeys(e);
    if (/summon|spawn/.test(keys)) tags.push({ label: '召唤', danger: false });
    if (/revive|reborn/.test(keys)) tags.push({ label: '复活', danger: true });
    if (/shield/.test(keys)) tags.push({ label: '护盾', danger: false });
    if (/blink|teleport/.test(keys)) tags.push({ label: '闪现', danger: false });
    if (/charge/.test(keys)) tags.push({ label: '冲锋', danger: false });
    if (/devour|eat/.test(keys)) tags.push({ label: '吞噬', danger: false });
    return tags;
  }

  function enemyStrategy(e) {
    const out = [];
    const defHigh = e.def >= 1000;
    const resHigh = e.res >= 70;
    const defMid = e.def >= 600;
    const resMid = e.res >= 50;
    if (defHigh && resHigh) {
      out.push({ key: true, text: `双抗都高（防御 ${fmt(e.def)} / 法抗 ${fmt(e.res)}%）：物理、法术都打折，优先真实伤害、元素损伤，或用眩晕 / 减速 / 位移拖时间。` });
    } else if (defMid && !resMid) {
      out.push({ key: true, text: `物防偏高（${fmt(e.def)}）而法抗只有 ${fmt(e.res)}%：主用术师 / 法伤，物理位留给无视防御或高倍率爆发。` });
    } else if (resMid && !defMid) {
      out.push({ key: true, text: `法抗偏高（${fmt(e.res)}%）而防御只有 ${fmt(e.def)}：主用物理输出，法伤留给高爆发或无视法抗的手段。` });
    } else {
      out.push({ key: false, text: `防御 ${fmt(e.def)} / 法抗 ${fmt(e.res)}%，双抗不算离谱，上练度最高的物理或法术输出即可。` });
    }
    if (e.hp >= 200000) {
      out.push({ key: true, text: `生命 ${fmt(e.hp)}，属于持久战：带足阻挡 / 控制与至少两个输出核心，别指望一波技能带走。` });
    } else if (e.hp >= 60000) {
      out.push({ key: false, text: `生命 ${fmt(e.hp)} 偏高，注意留技能填线，避免第一波打完出现真空期。` });
    }
    if (e.atk >= 1500) {
      out.push({ key: false, text: `攻击 ${fmt(e.atk)} 很高（攻击间隔 ${baseNum(e.int)} 秒）：奶妈与重装别硬吃，用眩晕 / 减速 / 位移拉长输出时间。` });
    }
    if (e.lpr >= 10) {
      out.push({ key: true, text: `漏掉它会直接扣 ${e.lpr} 点关卡生命：务必在到达蓝门前拦住，别为了省干员放漏。` });
    } else if (e.lpr >= 2) {
      out.push({ key: false, text: `漏怪扣 ${e.lpr} 点生命（普通怪只扣 1），尽量别放。` });
    }
    if (e.stun) out.push({ key: false, text: '免疫眩晕：别依赖眩晕链，改用减速、沉默、位移或硬阻挡。' });
    if (e.sil) out.push({ key: false, text: '免疫沉默：封不住它的技能，只能靠输出与站位处理。' });
    if (e.spd >= 0.9) {
      out.push({ key: false, text: `移速 ${baseNum(e.spd)} 偏快：开怪后尽早接敌，提前在路径中段布置阻挡或减速。` });
    } else if (e.spd <= 0.2) {
      out.push({ key: false, text: `移速只有 ${baseNum(e.spd)}：可以在远处用远程火力先磨血，留好技能打最后一波。` });
    }
    if (e.motion === 'FLY') {
      out.push({ key: true, text: '飞行单位：地面近卫 / 重装打不到，需要狙击或术师等对空输出。' });
    } else if (e.way === 'RANGED' || e.way === 'ALL') {
      out.push({ key: false, text: `可以远程攻击（攻击半径约 ${baseNum(e.rg)}）：注意别把奶妈 / 高台脆皮站进它的射程。` });
    }
    if (e.way === 'NONE' && (e.dmg & 4)) {
      out.push({ key: false, text: '本体没有普通攻击，威胁来自技能或召唤物。' });
    }
    const keys = enemySkillKeys(e);
    if (/summon|spawn/.test(keys)) out.push({ key: false, text: '有召唤 / 生成技能：优先处理召唤物，或直接压本体血线，别被小怪拖住节奏。' });
    if (/revive|reborn/.test(keys)) out.push({ key: true, text: '带复活 / 多阶段：留好第二波技能和费用，别把技能全丢在第一管血。' });
    if (/shield/.test(keys)) out.push({ key: false, text: '有护盾 / 减伤类技能：破盾前输出会被吃掉，尽量集中火力或用无视防御手段。' });
    if (e.regen > 0 || /heal|recover/.test(keys)) out.push({ key: false, text: '会自我回复：拖得越久越难磨，尽量在它站桩时集火。' });
    if (/blink|teleport/.test(keys)) out.push({ key: false, text: '会闪现 / 瞬移：别把防线押在一侧，留机动干员补防。' });
    if (/charge/.test(keys)) out.push({ key: false, text: '带冲锋 / 加速：在路径中段放阻挡位，别把重装堵在家门口。' });
    if (/devour|eat/.test(keys)) out.push({ key: false, text: '有吞噬 / 吞人机制：别把关键干员放在它嘴边，尽量用远程输出。' });
    if (/boom|bomb|fire|flame|cold|aoe|stunattack/.test(keys)) out.push({ key: false, text: '带范围 / 元素类技能：站位分散，避免被一发覆盖多个干员。' });
    if (e.wt >= 6) out.push({ key: false, text: `重量 ${e.wt} 很高：推拉位移效果有限，别把控制全押在推拉上。` });
    if (e.topics) {
      const names = Array.from(e.topics).map((t) => ENEMY_TOPICS[t] || t);
      out.push({ key: false, text: `集成战略出场：「${names.join('」「')}」。同名变体共 ${e.variants} 个，这里取血量最高的一版；肉鸽里还要看难度与藏品。` });
    }
    return out;
  }

  function enemyTopicBadges(e, cls = 'is') {
    if (!e.topics) return '';
    return Array.from(e.topics).map((t) => `<span class="enemy-badge ${cls}">${esc(ENEMY_TOPIC_SHORT[t] || t)}</span>`).join('');
  }

  function enemyCardHtml(e) {
    const tags = enemyTags(e).slice(0, 4);
    return `<button class="enemy-card" type="button" data-enemy-id="${esc(e.id)}" data-lv="${e.lv}">
        <span class="enemy-card-top"><span class="enemy-name">${esc(e.name)}</span>${e.lv === 3 ? '<span class="enemy-badge lv3">BOSS</span>' : e.lv === 1 ? '<span class="enemy-badge lv1">特殊功能</span>' : ''}</span>
        <span class="enemy-stats"><span>生命 <b>${fmt(e.hp)}</b></span><span>攻 <b>${fmt(e.atk)}</b></span><span>防 <b>${fmt(e.def)}</b></span><span>法抗 <b>${fmt(e.res)}%</b></span></span>
        <span class="enemy-tags">${enemyTopicBadges(e)}${tags.map((tag) => `<span class="enemy-tag${tag.danger ? ' is-danger' : ''}">${esc(tag.label)}</span>`).join('')}</span>
      </button>`;
  }

  function enemyFilteredList() {
    const q = enemyState.q.trim().toLowerCase();
    return ENEMIES.filter((e) => {
      if (enemyState.lv !== 'all' && String(e.lv) !== enemyState.lv) return false;
      if (enemyState.topic !== 'all') {
        const t = enemyState.topic;
        if (t === 'main' || t === 'ra' || t === 'other') { if (e.src !== t) return false; }
        else if (!e.topics.includes(t)) return false;
      }
      if (!q) return true;
      return e.name.toLowerCase().includes(q) || e.idx.toLowerCase().includes(q) || e.desc.toLowerCase().includes(q) || e.id.toLowerCase().includes(q);
    });
  }

  function renderEnemyGrid() {
    const host = $('#enemyGrid');
    if (!host) return;
    const list = enemyFilteredList();
    host.innerHTML = list.length ? list.map(enemyCardHtml).join('') : '<div class="enemy-empty">没有匹配的敌人，换个关键词或筛选条件。</div>';
    const count = $('#enemyCount');
    if (count) count.textContent = `共 ${list.length} 条`;
  }

  function renderEnemyList() {
    const content = $('#enemyContent');
    if (!content) return;
    const lvCount = { all: ENEMIES.length };
    [3, 2, 1].forEach((lv) => { lvCount[lv] = ENEMIES.filter((e) => e.lv === lv).length; });
    const topicCount = {};
    Object.keys(ENEMY_TOPICS).forEach((t) => { topicCount[t] = ENEMIES.filter((e) => e.topics.includes(t)).length; });
    const lvChips = [['all', '全部'], ['3', 'BOSS'], ['2', '精英怪'], ['1', '特殊功能小怪']]
      .map(([k, label]) => `<button class="enemy-chip${enemyState.lv === k ? ' is-active' : ''}" type="button" data-enemy-lv="${k}">${label}<i>${lvCount[k] || 0}</i></button>`).join('');
    const srcChips = [['main', '主线 / SideStory'], ['ra', '生息演算'], ['other', '其他模式']]
      .map(([k, label]) => `<button class="enemy-chip is-topic${enemyState.topic === k ? ' is-active' : ''}" type="button" data-enemy-topic="${k}">${label}<i>${ENEMIES.filter((e) => e.src === k).length}</i></button>`).join('');
    const topicChips = `<button class="enemy-chip is-topic${enemyState.topic === 'all' ? ' is-active' : ''}" type="button" data-enemy-topic="all">全部来源</button>`
      + srcChips
      + Object.keys(ENEMY_TOPICS).map((t) => `<button class="enemy-chip is-topic${enemyState.topic === t ? ' is-active' : ''}" type="button" data-enemy-topic="${t}">肉鸽 · ${esc(ENEMY_TOPIC_SHORT[t] || t)}<i>${topicCount[t] || 0}</i></button>`).join('');
    content.innerHTML = `
      <div class="enemy-tools">
        <input class="enemy-search" id="enemySearch" type="search" placeholder="搜索名字 / 图鉴编号 / 描述（如 锈锤、低语、界园）" value="${esc(enemyState.q)}">
        <span class="enemy-count" id="enemyCount"></span>
      </div>
      <div class="enemy-chips">${lvChips}</div>
      <div class="enemy-chips">${topicChips}</div>
      <div class="enemy-grid" id="enemyGrid"></div>
      <p class="base-disclaimer">数据：enemy_database / enemy_handbook_table / roguelike_topic_table（CN 2.8.01 同版本）。收录全部 Boss、精英怪与带技能 / 天赋的特殊小怪；同名多阶段合并；同一敌人多等级条目按等级逐项继承（后续档位的 0 视为沿用上一档），再取血量最高的一档作为面板，并已逐项对照 PRTS 数值校验。来源分类按敌人内部 ID 段位划分（肉鸽 2xxx、生息演算 7xxx、其余 8xxx/9xxx 归为其他模式，1xxx/3xxx 为主线与 SideStory），只作粗略筛选参考。技能与天赋文字来自 PRTS Wiki（带技能/能力的 627 只敌人中 626 只有文字描述）；对策由面板与机制自动生成，只作思路参考，实战以游戏内为准。</p>`;
    renderEnemyGrid();
  }

  function renderEnemyDetail() {
    const content = $('#enemyContent');
    const e = ENEMY_BY_ID.get(enemyState.sel);
    if (!e) {
      enemyState.sel = null;
      renderEnemyList();
      return;
    }
    const tags = enemyTags(e);
    const strategy = enemyStrategy(e);
    const eText = ENEMY_TEXT[e.id] || null;
    const tSkills = eText && Array.isArray(eText[0]) ? eText[0] : [];
    const tAbility = eText && eText[1] ? String(eText[1]) : '';
    let skillSection = '';
    if (tSkills.length) {
      const items = tSkills.map((item) => {
        const nameLines = String(item[0] || '').split('\n').map((x) => x.trim()).filter(Boolean);
        const mainName = nameLines.shift() || '未命名技能';
        const meta = [enemyCdText(item[1]), enemySpText(item[2])].filter(Boolean).join(' · ');
        const desc = String(item[3] || '').split('\n').map((x) => x.trim()).filter(Boolean);
        return `<li class="enemy-skill">
          <div class="es-head"><b>${esc(mainName)}</b>${nameLines.map((x) => `<span class="es-form">${esc(x.replace(/^\[|\]$/g, ''))}</span>`).join('')}${meta ? `<span class="es-meta">${esc(meta)}</span>` : ''}</div>
          ${desc.map((line) => `<p class="es-desc">${esc(line)}</p>`).join('')}
        </li>`;
      }).join('');
      skillSection = `<div class="enemy-section"><h4>技能<small>文字说明来自 PRTS Wiki</small></h4><ul class="enemy-skill-list">${items}</ul></div>`;
    } else if (tAbility) {
      skillSection = '';
    } else if (eText && eText[2]) {
      skillSection = '<div class="enemy-section"><h4>技能</h4><ul class="enemy-skill-list"><li class="enemy-skill is-plain">PRTS 将这名敌人标注为「无特殊能力」，威胁主要来自面板与常规攻击。</li></ul></div>';
    } else if ((e.skills || []).length) {
      skillSection = '<div class="enemy-section"><h4>技能</h4><ul class="enemy-skill-list"><li class="enemy-skill is-plain">该敌人有技能机制，但 PRTS 暂无对应的文字说明，可点下方 PRTS 链接查看原页面。</li></ul></div>';
    } else {
      skillSection = '<div class="enemy-section"><h4>技能</h4><ul class="enemy-skill-list"><li class="enemy-skill is-plain">没有独立技能（白板数值怪），威胁完全来自面板。</li></ul></div>';
    }
    const abilitySection = tAbility
      ? `<div class="enemy-section"><h4>天赋 / 能力</h4><ul class="enemy-skill-list"><li class="enemy-skill">${tAbility.split('\n').map((x) => x.trim()).filter(Boolean).map((line) => `<p class="es-desc">${esc(line)}</p>`).join('')}</li></ul></div>`
      : '';
    const srcData = ENEMY_SOURCE.ops && ENEMY_SOURCE.ops[e.id];
    let sourceHero = '';
    if (srcData && typeof srcData === 'object') {
      const srcOrder = (label) => {
        if (label === '主线') return 0;
        if (label.indexOf('活动 · ') === 0) return 1;
        if (label === '危机合约') return 2;
        if (label === '集成战略') return 3;
        if (label === '生息演算') return 4;
        if (label === '剿灭') return 5;
        if (label === '保全派驻') return 6;
        if (label === '悖论模拟') return 7;
        if (label === '全息作战矩阵') return 8;
        if (label === '活动') return 9;
        return 10;
      };
      const srcGroups = Object.keys(srcData)
        .map((label) => [label, srcData[label] || []])
        .filter(([, ids]) => ids.length)
        .sort((x, y) => srcOrder(x[0]) - srcOrder(y[0]) || y[1].length - x[1].length);
      const srcTotal = srcGroups.reduce((n, [, ids]) => n + ids.length, 0);
      const srcChip = (id) => {
        const title = String((ENEMY_SOURCE.dict || [])[id] || '');
        const sp = title.indexOf(' ');
        const code = sp > 0 ? title.slice(0, sp) : '';
        const name = sp > 0 ? title.slice(sp + 1) : title;
        return `<span class="esrc-chip" title="${esc(title)}">${code ? `<b>${esc(code)}</b>` : ''}${esc(name)}</span>`;
      };
      if (srcTotal) {
        const titleOf = (id) => String((ENEMY_SOURCE.dict || [])[id] || '');
        const mainGroup = srcGroups.find(([label]) => label === '主线') || null;
        const otherGroups = srcGroups.filter(([label]) => label !== '主线');
        const mainIds = mainGroup ? mainGroup[1] : [];
        const mainShown = mainIds.slice(0, 6);
        const parts = [];
        if (mainShown.length) {
          parts.push(mainShown.map(titleOf).join('、') + (mainIds.length > mainShown.length ? ` 等 ${mainIds.length} 关` : ''));
        }
        if (otherGroups.length) {
          const shown = otherGroups.slice(0, 5);
          const text = shown.map(([label, ids]) => `${String(label).replace('活动 · ', '活动·')} ${ids.length} 关`).join('、');
          parts.push(text + (otherGroups.length > shown.length ? ` 等 ${otherGroups.length} 个来源` : ''));
        }
        const summaryText = parts.join('；');
        const needMore = srcTotal > mainShown.length;
        const groupsHtml = srcGroups.map(([label, ids]) => `<div class="esrc-group${label === '主线' ? ' is-main' : ''}"><div class="esrc-head"><span class="esrc-name">${esc(label)}</span><span class="esrc-count">${ids.length} 关</span></div><div class="esrc-chips">${ids.map(srcChip).join('')}</div></div>`).join('');
        sourceHero = `<div class="enemy-origin">
          <span class="eo-label">出场关卡</span><span class="eo-total">（共 ${srcTotal} 处${srcGroups.length > 1 ? ` · ${srcGroups.length} 个来源` : ''}）</span>：<span class="eo-text">${esc(summaryText)}</span>
          ${needMore ? `<details class="eo-more"><summary>展开全部 ${srcTotal} 处关卡</summary><div class="esrc-groups">${groupsHtml}</div></details>` : ''}
        </div>`;
      }
    }
    const stat = (label, value, unit = '', danger = false) => `<div class="enemy-stat${danger ? ' is-danger' : ''}"><span>${label}</span><b>${value}${unit ? `<small>${unit}</small>` : ''}</b></div>`;
    const topicLine = e.topics ? `集成战略主题：${Array.from(e.topics).map((t) => ENEMY_TOPICS[t] || t).join('、')}；` : '';
    content.innerHTML = `
      <div class="enemy-detail-top">
        <div>
          <div class="enemy-detail-title">
            <h3>${esc(e.name)}</h3>
            <span class="enemy-badge lv${e.lv}">${ENEMY_LV_NAME[e.lv] || ''}</span>
            ${Array.from(e.topics || '').map((t) => `<span class="enemy-badge is">集成战略 · ${esc(ENEMY_TOPIC_SHORT[t] || t)}</span>`).join('')}
            <span class="enemy-tag">来源 · ${esc(ENEMY_SRC_NAME[e.src] || '主线 / SideStory')}</span>
            ${e.idx ? `<span class="enemy-tag">图鉴 ${esc(e.idx)}</span>` : ''}
          </div>
          ${e.desc ? `<p class="enemy-detail-desc">${esc(e.desc)}</p>` : ''}
        </div>
        <button class="btn btn-ghost btn-sm" type="button" data-enemy-back>← 返回列表</button>
      </div>
      ${sourceHero}
      <div class="enemy-stat-grid">
        ${stat('生命', fmt(e.hp), '', e.hp >= 200000)}
        ${stat('攻击', fmt(e.atk), '', e.atk >= 1500)}
        ${stat('防御', fmt(e.def), '', e.def >= 1000)}
        ${stat('法抗', baseNum(e.res), '%', e.res >= 70)}
        ${stat('攻击间隔', baseNum(e.int), '秒')}
        ${stat('移速', baseNum(e.spd))}
        ${stat('重量', String(e.wt))}
        ${stat('攻击半径', e.rg > 0 ? baseNum(e.rg) : '—')}
        ${stat('漏怪扣血', String(e.lpr), '点', e.lpr >= 3)}
        ${stat('攻击方式', esc(ENEMY_WAY_LABEL[e.way] || e.way || '—'))}
        ${stat('移动方式', e.motion === 'FLY' ? '飞行' : '地面')}
        ${stat('伤害类型', esc(enemyDmgLabel(e.dmg)))}
      </div>
      <div class="enemy-section">
        <h4>威胁标签</h4>
        <div class="enemy-tags">${tags.length ? tags.map((tag) => `<span class="enemy-tag${tag.danger ? ' is-danger' : ''}">${esc(tag.label)}</span>`).join('') : '<span class="enemy-tag">面板平平</span>'}${e.stun ? '' : '<span class="enemy-tag">可被眩晕</span>'}${e.sil ? '' : '<span class="enemy-tag">可被沉默</span>'}</div>
      </div>
      ${skillSection}
      ${abilitySection}
      <div class="enemy-section">
        <h4>针对性对策</h4>
        <ul class="enemy-strategy">${strategy.map((item) => `<li${item.key ? ' class="is-key"' : ''}>${esc(item.text)}</li>`).join('')}</ul>
      </div>
      <p class="enemy-meta-line">内部 ID：${esc(e.id)} · 同名变体 ${e.variants} 个 · ${topicLine}数据版本 ${esc((ENEMY_RAW.meta && ENEMY_RAW.meta.dataVersion) || '—')} · 技能文字 PRTS Wiki（2026-12-25）${eText ? ` · <a class="enemy-prts-link" href="https://prts.wiki/w/${encodeURIComponent(e.name)}" target="_blank" rel="noopener noreferrer">PRTS 原页面</a>` : ''}</p>`;
  }

  function renderEnemies() {
    if (enemyState.sel) renderEnemyDetail();
    else renderEnemyList();
  }

  function openEnemies() {
    enemyState.sel = null;
    renderEnemies();
    openOverlay('enemyOverlay');
    const modal = $('#enemyOverlay .modal');
    if (modal) {
      if (typeof modal.scrollTo === 'function') modal.scrollTo({ top: 0 });
      else modal.scrollTop = 0;
    }
  }

  function initEnemies() {
    const content = $('#enemyContent');
    if (!content) return;
    content.addEventListener('click', (event) => {
      const t = event.target;
      const card = t.closest('[data-enemy-id]');
      if (card) {
        enemyState.sel = card.dataset.enemyId;
        renderEnemies();
        const modal = $('#enemyOverlay .modal');
        if (modal) modal.scrollTop = 0;
        return;
      }
      if (t.closest('[data-enemy-back]')) {
        enemyState.sel = null;
        renderEnemies();
        const modal = $('#enemyOverlay .modal');
        if (modal) modal.scrollTop = 0;
        return;
      }
      const lv = t.closest('[data-enemy-lv]');
      if (lv) {
        enemyState.lv = lv.dataset.enemyLv;
        renderEnemyList();
        return;
      }
      const topic = t.closest('[data-enemy-topic]');
      if (topic) {
        enemyState.topic = topic.dataset.enemyTopic;
        renderEnemyList();
      }
    });
    content.addEventListener('input', (event) => {
      if (event.target && event.target.id === 'enemySearch') {
        enemyState.q = event.target.value;
        renderEnemyGrid();
      }
    });
  }

  /* ------------------------------------------------------------------ */
  /* 今日运势 · 钱盒投钱                                                 */
  /* ------------------------------------------------------------------ */

  const FORTUNE_KEY = 'ark-fortune-v2';
  const FQ_REROLL_TICKETS = 3; // 每日票券：首次重新投钱免费，之后每次消耗 1 张
  const FQ_TYPES = {
    hua: { name: '花钱', cls: 'is-hua' },
    heng: { name: '衡钱', cls: 'is-heng' },
    li: { name: '厉钱', cls: 'is-li' },
  };
  // 通宝：名字 / 卦辞 / 效果取自「岁的界园志异」；dims 与 read、yi、ji 是本工具写的娱乐向解读。
  // icon 是与官方通宝徽记同结构的线稿示意（官方为插画，此处用 48×48 单色线稿替代，不再用文字）。
  // dims 顺序与 FQ_DIMS 一致：[财运, 战力, 机缘, 灵光]
  const FQ_COINS = [
    {
      id: 'jianchengjuan', name: '茧成绢', type: 'hua', icon: '<ellipse cx="24" cy="24" rx="10" ry="14"/><path d="M15 17c6 2 12 2 18 0M14 24c7 2 13 2 20 0M15 31c6-2 12-2 18 0"/>',
      verse: ['茧能成绢，故得青目。', '天下熙熙，惟利是营。'],
      effect: '投出时，每有 4 点源石锭，获得 1 点源石锭。',
      read: '利滚利的一天：手里的东西会自己生息，越攒越快。适合清旧账、把库存变成战力。',
      dims: [28, 2, 6, 8], yi: ['搓玉', '清理智', '攒合成玉'], ji: [],
    },
    {
      id: 'zaidaoyuan', name: '载道远', type: 'hua', icon: '<path d="M14 12h20a3 3 0 0 1 3 3v18a3 3 0 0 1-3 3H14a3 3 0 0 1-3-3V15a3 3 0 0 1 3-3z"/><path d="M18 19h12M18 24h14M18 29h9"/>',
      verse: ['著文载道，行以文传。', '彼江杳杳，有光始清。'],
      effect: '每次投出时，使下次进入岁兽残识时随机一个节点变为已探索状态；在界园投出时，生效期间可刷新节点两次。',
      read: '前路会自己亮起来：卡着的关卡、看不懂的机制，今天容易找到答案或有人点拨。',
      dims: [6, 6, 14, 26], yi: ['抄作业', '开荒新关卡', '打肉鸽'], ji: [],
    },
    {
      id: 'yajuejinbi', name: '鸭爵金币', type: 'hua', icon: '<path d="M14 15l3 6 4-5 3 4 3-4 4 5 3-6"/><circle cx="24" cy="29" r="9"/><path d="M20 29h8M24 25v8"/>',
      verse: ['东西不错。千金不换？', '哈哈哈哈，再加个零。'],
      effect: '投出时，使作战及紧急作战中必定出现一名属性大幅提升的鸭爵、高普尼克、流泪小子或圆仔。（下次投钱前变化为大炎通宝）',
      read: '容易撞上“加料”的遭遇：好东西是真的，难度也是真的，量力而行。',
      dims: [16, 18, 22, 4], yi: ['刷肉鸽', '打剿灭'], ji: ['贪心硬刚'],
    },
    {
      id: 'dejianfanhua', name: '得见繁花', type: 'hua', icon: '<circle cx="24" cy="24" r="3.5"/><circle cx="24" cy="14" r="5"/><circle cx="33" cy="20" r="5"/><circle cx="30" cy="31" r="5"/><circle cx="18" cy="31" r="5"/><circle cx="15" cy="20" r="5"/>',
      verse: ['衡不现益，祸有行时。', '若得花迹，福慧将至。'],
      effect: '回到钱盒时，使当前已投出的通宝变化为随机花钱。',
      read: '好运会被放大：起手一般也能越打越顺，偏财与贵人都在路上。',
      dims: [20, 8, 26, 12], yi: ['抽卡（小试）', '领信用商店'], ji: ['把合成玉抽光'],
    },
    {
      id: 'baizaoshengjing', name: '百灶盛景', type: 'hua', icon: '<path d="M24 9c6 8 11 12 11 19a11 11 0 0 1-22 0c0-4 3-7 5-10 1 3 2 4 4 5 0-5 0-9 2-14z"/><path d="M24 38c-3 0-5-2-5-5 0-2 2-4 5-6 3 2 5 4 5 6 0 3-2 5-5 5z"/>',
      verse: ['国都既建，社稷乃成。', '裁断万策，节制诸司。'],
      effect: '投出时，希望 +1。携带期间每经过一个非战斗节点，失去时可获得一个收藏品（最多获得 5 个）。',
      read: '正道稳进之象：不急不躁走好每一步，回头一看已经攒下不少家底。',
      dims: [20, 6, 18, 16], yi: ['专精技能', '刷材料', '清日常'], ji: [],
    },
    {
      id: 'longmenshengjing', name: '龙门盛景', type: 'hua', icon: '<ellipse cx="24" cy="24" rx="9" ry="11"/><path d="M18 12h12M18 36h12M24 36v5M20 15v18M28 15v18"/>',
      verse: ['落于炎西，灯火不熄。', '惠商聚财，通联大地。'],
      effect: '投出时，源石锭 +8。失去时，消耗至多 60 源石锭，每消耗 12 源石锭获得一个随机收藏品。',
      read: '财气最旺的一枚：进账爽快，花钱也爽快——今天适合该花就花。',
      dims: [30, 4, 10, 6], yi: ['领信用商店', '打剿灭'], ji: ['把合成玉抽光'],
    },
    {
      id: 'dayantongbao', name: '大炎通宝', type: 'heng', icon: '<circle cx="24" cy="24" r="13"/><rect x="20" y="20" width="8" height="8" rx="1"/>',
      verse: ['普通又空白，', '什么也没有。'],
      effect: '没有效果。',
      read: '平平无奇，却也不添乱。今天不冲不赌，按部就班就是最好的运势。',
      dims: [10, 10, 10, 10], yi: ['清日常', '基建换班'], ji: [],
    },
    {
      id: 'juntunken', name: '军屯垦', type: 'heng', icon: '<path d="M24 38V20"/><path d="M24 25c0-6-4-9-10-9 0 6 4 9 10 9zM24 31c0-6 4-9 10-9 0 6-4 9-10 9z"/><path d="M9 40h30"/>',
      verse: ['执刃之手，挥锄不辍。', '良田郁郁，谷仓盈盈。'],
      effect: '投出时，每次经过非战斗节点，获得 3 点源石锭及 1 点希望。',
      read: '勤恳有收：不求爆、但求稳，日常与基建的收益最扎实。',
      dims: [22, 8, 14, 10], yi: ['刷材料', '清日常', '搓玉'], ji: [],
    },
    {
      id: 'zhiyusui', name: '志欲遂', type: 'heng', icon: '<circle cx="24" cy="24" r="13"/><circle cx="24" cy="24" r="7"/><circle cx="24" cy="24" r="2"/><path d="M24 24L38 10M31 9h8v8"/>',
      verse: ['老树开花，心顽志坚。', '耄儒看榜，今年中乎？'],
      effect: '投出时，所有我方单位的攻击速度 +80，每额外投出一次，攻击速度加成效果 -20（最多减少至 0）。',
      read: '冲劲最足的是开头：第一把最猛，别贪多，见好就收。',
      dims: [4, 28, 8, 12], yi: ['打剿灭', '挑战高难'], ji: ['头铁连凹'],
    },
    {
      id: 'jianlingguang', name: '见灵光', type: 'heng', icon: '<path d="M23 7c2 10 6 14 16 16-10 2-14 6-16 16-2-10-6-14-16-16 10-2 14-6 16-16z"/><path d="M38 32l1.4 3.6L43 37l-3.6 1.4L38 42l-1.4-3.6L33 37l3.6-1.4z"/>',
      verse: ['思绪滞涩，杂疑难解。', '火花乍现，茅塞顿开。'],
      effect: '位于钱盒中时，战斗不再获得指挥经验；投出时，指挥等级 +1。',
      read: '开窍的一天：适合看攻略、学新打法，重新过一遍技能与模组。',
      dims: [4, 12, 10, 28], yi: ['抄作业', '专精技能', '打肉鸽'], ji: ['熬夜刷素材'],
    },
    {
      id: 'shanglunanxing', name: '商路难行', type: 'li', icon: '<path d="M7 37l11-16 6 9M19 30l5-9 17 16z"/><path d="M22 37c4-2-2-4 2-6"/>',
      verse: ['国之初开，荒路匪起。', '出金买路，镖匪同存。'],
      effect: '位于钱盒内时，当前节点获得纵向通路。投出时，源石锭 -5。',
      read: '破小财、图大局：今天容易为了抄近路而花钱，值不值看你自己。',
      dims: [4, 16, 18, 12], yi: ['借支援干员', '开荒新关卡'], ji: ['冲动抽卡'],
    },
    {
      id: 'fayulv', name: '法与律', type: 'li', icon: '<path d="M24 11v27M14 38h20M9 17h30M12 17v9M36 17v9"/><path d="M6 28a6 6 0 0 0 12 0zM30 28a6 6 0 0 0 12 0z"/>',
      verse: ['法之为公，情无可恕。', '律之悦情，翩翾若舞。'],
      effect: '投出时，所有我方单位再部署时间 -65%，但我方可同时部署人数 -2。',
      read: '效率拉满，代价也不小：快是快，位子少了，别把事情塞太满。',
      dims: [10, 24, 4, 10], yi: ['快活速刷', '打剿灭'], ji: ['乱动基建排班'],
    },
    {
      id: 'anshuoxi', name: '安硕鼷', type: 'li', icon: '<path d="M24 41V13"/><path d="M24 19c-4-1-6-3-6-6 4 0 6 2 6 6zM24 19c4-1 6-3 6-6-4 0-6 2-6 6zM24 28c-4-1-6-3-6-6 4 0 6 2 6 6zM24 28c4-1 6-3 6-6-4 0-6 2-6 6zM24 37c-4-1-6-3-6-6 4 0 6 2 6 6zM24 37c4-1 6-3 6-6-4 0-6 2-6 6z"/>',
      verse: ['戾彼硕鼷，横行纵暴。', '食以好麦，无食我苗。'],
      effect: '投出时，击败雕伥后额外获得票券；雕伥最大生命值大幅提升。',
      read: '高风险高回报：今天容易遇到“大块头”，打过了收益很香，打不过先绕开。',
      dims: [14, 22, 16, 6], yi: ['刷肉鸽', '挑战高难'], ji: ['深夜打高难'],
    },
  ];
  const FQ_COIN_COUNT = FQ_COINS.length;
  const FQ_BOX_SIZE = 8;
  const FQ_DRAW_SIZE = 3;
  const FQ_RARE_RATE = 0.14;
  const FQ_DIMS = ['财运', '战力', '机缘', '灵光'];
  const FQ_TIERS = [
    { key: 'ss', name: '大吉', low: 86, high: 98, stars: 5, shift: 28, read: '三枚通宝把路都铺好了：该拿的拿得到，想推的推得动。今天适合把攒着的大动作放出来，不过顺风也别浪。' },
    { key: 's', name: '上吉', low: 70, high: 86, stars: 4, shift: 14, read: '整体走顺，偶有小波折。按自己的计划推进就有收获，遇到“厉”的提醒绕一步就行。' },
    { key: 'm', name: '中平', low: 50, high: 70, stars: 3, shift: 0, read: '不好不坏的一天。适合收菜、换班、清日常，把大动作留到更稳的时候。' },
    { key: 'x', name: '小凶', low: 32, high: 50, stars: 2, shift: -16, read: '厉钱压过了花钱，今天容易事倍功半。别头铁、别上头，守住已有的就算赚。' },
    { key: 'xx', name: '凶中藏机', low: 12, high: 32, stars: 1, shift: -32, read: '三枚厉钱齐聚：风浪最大，也最容易出“名场面”。清完日常就收手，明天重开一局。' },
  ];
  // 三枚通宝按花钱/衡钱/厉钱枚数组合出的格局名，键为 花衡厉 三位的计数
  const FQ_COMBOS = {
    '300': '三花聚顶', '210': '花衡相济', '201': '花里藏锋', '120': '一花二衡', '111': '祸福相依',
    '102': '双厉夹花', '030': '三衡守中', '021': '衡中带厉', '012': '双厉一衡', '003': '三厉临门',
  };
  const FQ_FALLBACK_YI = ['清日常', '刷材料', '基建换班', '专精技能', '打剿灭', '领信用商店', '给干员刷信赖'];
  const FQ_FALLBACK_JI = ['头铁连凹', '冲动抽卡', '碎石刷图', '深夜打高难', '乱动基建排班', '和群友晒卡', '熬夜刷素材', '贪心硬刚'];
  const FQ_ITEMS = ['一枚大炎通宝', '一枚铜钱', '一杯热茶', '门口的风铃', '旧书签', '红绳', '白瓷杯', '小柑橘', '旧唱片', '平安符', '窗边的一盏灯', '一串糖葫芦'];
  const FQ_COLORS = [
    { name: '赤金', hex: '#f0b93f' }, { name: '竹青', hex: '#62d39c' }, { name: '靛蓝', hex: '#4b7bec' },
    { name: '朱砂', hex: '#e25b4a' }, { name: '月白', hex: '#e9eef5' }, { name: '藕荷', hex: '#bfa0ff' },
    { name: '松烟', hex: '#7f8690' }, { name: '杏黄', hex: '#f5c451' }, { name: '雪青', hex: '#9ec5e8' },
  ];
  const FQ_WINDOWS = ['08:00–10:00', '11:00–13:00', '14:00–16:00', '17:00–19:00', '20:00–22:00', '23:00–01:00'];
  const fortuneState = { date: '', salt: 0, drawn: false, revealed: false, rolling: false, freeUsed: false, tickets: FQ_REROLL_TICKETS, result: null, timer: 0 };

  function fortuneDateKey(date = new Date()) {
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
  }

  function fortuneSeed(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i += 1) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function fortuneRng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function fortuneBuild(dateStr, salt) {
    const rng = fortuneRng(fortuneSeed(`${dateStr}#${salt}`));
    const shuffle = (arr) => {
      for (let i = arr.length - 1; i > 0; i -= 1) {
        const j = Math.floor(rng() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
      return arr;
    };
    // 钱盒：八枚通宝，从全部通宝里抽；投出前三枚，其余五枚留盒
    const box = shuffle(FQ_COINS.slice()).slice(0, FQ_BOX_SIZE);
    const coins = box.slice(0, FQ_DRAW_SIZE).map((coin) => ({ coin, rare: rng() < FQ_RARE_RATE }));
    const rareCount = coins.filter((item) => item.rare).length;
    const count = { hua: 0, heng: 0, li: 0 };
    coins.forEach(({ coin }) => { count[coin.type] += 1; });
    // 花钱 +2、衡钱 +1、厉钱 -1，每枚珍品 +1.5
    const score = count.hua * 2 + count.heng - count.li + rareCount * 1.5;
    let tier = FQ_TIERS[FQ_TIERS.length - 1];
    if (score >= 6.5) tier = FQ_TIERS[0];
    else if (score >= 4) tier = FQ_TIERS[1];
    else if (score >= 1) tier = FQ_TIERS[2];
    else if (score >= -1) tier = FQ_TIERS[3];
    const comboTitle = FQ_COMBOS[`${count.hua}${count.heng}${count.li}`] || '通宝自随';
    const dims = FQ_DIMS.map((label, idx) => {
      const raw = coins.reduce((sum, item) => sum + (item.coin.dims[idx] || 0), 0);
      const value = clamp(Math.round(50 + tier.shift + (raw - 34) * 0.85 + (rng() * 12 - 6)), 6, 99);
      return { label, value };
    });
    const avg = dims.reduce((sum, d) => sum + d.value, 0) / dims.length;
    const overall = clamp(Math.round(avg * 0.55 + ((tier.low + tier.high) / 2) * 0.45), tier.low, tier.high);
    const yiPool = [];
    const jiPool = [];
    coins.forEach(({ coin }) => {
      (coin.yi || []).forEach((x) => yiPool.push(x));
      (coin.ji || []).forEach((x) => jiPool.push(x));
    });
    const yi = [];
    shuffle(Array.from(new Set(yiPool))).forEach((x) => { if (yi.length < 2) yi.push(x); });
    while (yi.length < 2) {
      const pick = FQ_FALLBACK_YI[Math.floor(rng() * FQ_FALLBACK_YI.length)];
      if (!yi.includes(pick)) yi.push(pick);
    }
    let ji = '';
    shuffle(Array.from(new Set(jiPool))).forEach((x) => { if (!ji && !yi.includes(x)) ji = x; });
    while (!ji || yi.includes(ji)) {
      const pick = FQ_FALLBACK_JI[Math.floor(rng() * FQ_FALLBACK_JI.length)];
      if (!yi.includes(pick)) ji = pick;
    }
    const color = FQ_COLORS[Math.floor(rng() * FQ_COLORS.length)];
    const op = OPERATORS[Math.floor(rng() * OPERATORS.length)];
    return {
      date: dateStr,
      no: 1 + Math.floor(rng() * 88),
      tier,
      comboTitle,
      coins,
      rest: box.slice(FQ_DRAW_SIZE),
      rareCount,
      dims,
      overall,
      yi,
      ji: [ji],
      color,
      number: Math.floor(rng() * 10),
      item: FQ_ITEMS[Math.floor(rng() * FQ_ITEMS.length)],
      window: FQ_WINDOWS[Math.floor(rng() * FQ_WINDOWS.length)],
      op,
    };
  }

  function fortuneEnsure() {
    const today = fortuneDateKey();
    let store = null;
    try {
      const raw = safeStorageGet(FORTUNE_KEY);
      if (raw) store = JSON.parse(raw);
    } catch { store = null; }
    if (!store || store.date !== today) {
      store = { date: today, salt: Math.floor(Math.random() * 1e9), drawn: false, freeUsed: false, tickets: FQ_REROLL_TICKETS };
      safeStorageSet(FORTUNE_KEY, JSON.stringify(store));
    }
    fortuneState.date = today;
    fortuneState.salt = store.salt;
    fortuneState.drawn = !!store.drawn;
    fortuneState.freeUsed = !!store.freeUsed;
    fortuneState.tickets = typeof store.tickets === 'number' ? store.tickets : FQ_REROLL_TICKETS;
    fortuneState.revealed = fortuneState.drawn;
    fortuneState.rolling = false;
    fortuneState.result = fortuneBuild(today, store.salt);
  }

  function fortuneSave() {
    safeStorageSet(FORTUNE_KEY, JSON.stringify({
      date: fortuneState.date,
      salt: fortuneState.salt,
      drawn: fortuneState.drawn,
      freeUsed: fortuneState.freeUsed,
      tickets: fortuneState.tickets,
    }));
  }

  function fortuneNextCost() {
    return fortuneState.freeUsed ? 1 : 0;
  }

  function fortuneText() {
    const f = fortuneState.result;
    if (!f) return '';
    return [
      `【今日运势】${f.date} · 第 ${f.no} 投`,
      `${f.tier.name} · ${f.comboTitle} · 运势 ${f.overall}/100`,
      `投出三枚：${f.coins.map(({ coin, rare }) => `${coin.name}（${FQ_TYPES[coin.type].name}${rare ? '·珍品' : ''}）`).join('、')}`,
      ...f.coins.map(({ coin }) => `「${coin.verse.join('')}」${coin.effect}｜今日解语：${coin.read}`),
      `卦解：${f.tier.read}${f.rareCount ? `（本次有 ${f.rareCount} 枚珍品通宝，运势上调。）` : ''}`,
      `评分：${f.dims.map((d) => `${d.label} ${d.value}`).join(' · ')}`,
      `宜：${f.yi.join('、')}　｜　忌：${f.ji.join('、')}`,
      `幸运色：${f.color.name}　幸运数字：${f.number}　幸运物：${f.item}　旺时：${f.window}　今日幸运干员：${f.op.name}`,
      '（通宝名与效果取自界园志异，运势解读由日期与本机种子生成，纯属娱乐）',
    ].join('\n');
  }

  function renderFortune() {
    const content = $('#fortuneContent');
    if (!content) return;
    if (!fortuneState.revealed) {
      const slotTypes = ['hua', 'heng', 'li', 'hua', 'heng', 'li', 'hua', 'heng'];
      const slots = slotTypes.map((type, i) => `<div class="fq-slot${i < FQ_DRAW_SIZE ? ' is-draw' : ''}"><span class="fq-coin is-mini is-down ${FQ_TYPES[type].cls}"><i class="fq-coin-ring"></i><i class="fq-coin-face"></i></span></div>`).join('');
      content.innerHTML = `
        <div class="fq-stage${fortuneState.rolling ? ' is-rolling' : ''}">
          <div class="fq-box-wrap">
            <div class="fq-box"><div class="fq-slots">${slots}</div></div>
            <span class="fq-box-tag">钱 盒 · 八 枚</span>
          </div>
          <p class="fortune-hint">${fortuneState.rolling ? '钱盒摇动，三枚通宝将出……' : '钱盒里备好了八枚通宝。摇一摇，投出其中三枚，看看今天的运势。'}</p>
          <button class="btn btn-primary fortune-btn" type="button" data-fortune-draw${fortuneState.rolling ? ' disabled' : ''}>投 钱</button>
        </div>
        <p class="fortune-foot fq-center">通宝分三类：花钱稳赚、衡钱均衡、厉钱激进；投出哪三枚只看今天的手气，和你的练度没有关系。</p>`;
      return;
    }
    const f = fortuneState.result;
    const stars = '★'.repeat(f.tier.stars) + '☆'.repeat(5 - f.tier.stars);
    const coinHtml = f.coins.map(({ coin, rare }, i) => {
      const type = FQ_TYPES[coin.type];
      return `
        <article class="fq-coin-item ${type.cls}" style="--i:${i}">
          <span class="fq-coin is-lg ${type.cls}${rare ? ' is-rare' : ''}">
            <i class="fq-coin-ring"></i><i class="fq-coin-face"><svg class="fq-ico" viewBox="0 0 48 48" aria-hidden="true">${coin.icon}</svg></i>
          </span>
          <div class="fq-coin-meta">
            <h4 class="fq-coin-name">${esc(coin.name)}<span class="fq-type ${type.cls}">${type.name}</span>${rare ? '<span class="fq-rare-tag">珍品</span>' : ''}</h4>
            <span class="fq-coin-status">已投出</span>
            <p class="fq-verse">${coin.verse.map((line) => `<span>${esc(line)}</span>`).join('')}</p>
            <p class="fq-effect"><b>界园效果</b>${esc(coin.effect)}</p>
            <p class="fq-read"><b>今日解语</b>${esc(coin.read)}</p>
          </div>
        </article>`;
    }).join('');
    const restHtml = f.rest.map((coin) => `<span class="fq-rest-chip">${esc(coin.name)}</span>`).join('');
    const cost = fortuneNextCost();
    const rerollLabel = cost === 0 ? '重新投钱（本次免费）' : (fortuneState.tickets > 0 ? '重新投钱（票券 -1）' : '票券已用完');
    const ticketsHtml = Array.from({ length: FQ_REROLL_TICKETS }, (_, i) => `<i class="fq-ticket${i < fortuneState.tickets ? '' : ' is-off'}"></i>`).join('');
    content.innerHTML = `
      <div class="fortune-card">
        <div class="ft-head">
          <span class="ft-no">今日运势 · 第 ${f.no} 投</span>
          <span class="ft-tier tier-${f.tier.key}">${esc(f.tier.name)} · ${esc(f.comboTitle)}</span>
          <span class="ft-seal" aria-hidden="true">今日<br>运势</span>
        </div>
        <div class="fq-coins">${coinHtml}</div>
        <div class="fq-rest"><span>留盒未投</span>${restHtml}</div>
        <p class="ft-read"><b>卦解</b>${esc(f.tier.read)}${f.rareCount ? `本次有 ${f.rareCount} 枚珍品通宝，运势上调。` : ''}</p>
        <div class="ft-scores">
          <div class="ft-overall"><span>今日运势</span><b>${f.overall}</b><i aria-hidden="true">${stars}</i></div>
          <div class="ft-dims">${f.dims.map((d) => `<div class="ft-dim"><span>${esc(d.label)}</span><span class="ft-bar"><i style="width:${d.value}%"></i></span><b>${d.value}</b></div>`).join('')}</div>
        </div>
        <div class="ft-tags">
          <span class="ft-tag-label yi">宜</span>${f.yi.map((x) => `<span class="ft-item">${esc(x)}</span>`).join('')}
          <span class="ft-tag-label ji">忌</span>${f.ji.map((x) => `<span class="ft-item">${esc(x)}</span>`).join('')}
        </div>
        <div class="ft-lucky">
          <span><b>幸运色</b><i class="ft-swatch" style="background:${f.color.hex}"></i>${esc(f.color.name)}</span>
          <span><b>幸运数字</b>${f.number}</span>
          <span><b>幸运物</b>${esc(f.item)}</span>
          <span><b>旺时</b>${esc(f.window)}</span>
          <span class="ft-op"><b>今日幸运干员</b><img src="${__arkImg('avatars', f.op.id)}" alt="" width="180" height="180">${esc(f.op.name)}</span>
        </div>
        <div class="fortune-actions">
          <button class="btn btn-primary btn-sm" type="button" data-fortune-copy><svg class="icon" aria-hidden="true"><use href="#i-copy"></use></svg>复制运势</button>
          <button class="btn btn-ghost btn-sm" type="button" data-fortune-reroll${cost > 0 && fortuneState.tickets <= 0 ? ' disabled' : ''}>${rerollLabel}</button>
          <span class="fq-tickets" title="每日 3 张票券，首次重新投钱免费">票券${ticketsHtml}</span>
          <span class="fortune-foot" style="margin:0">结果已存在本机，明天 0 点刷新</span>
        </div>
      </div>
      <p class="fortune-foot">通宝名、卦辞与效果取自集成战略「岁的界园志异」；今日解语、评分与宜忌为娱乐向生成，不构成任何抽卡或消费建议。</p>`;
  }

  function fortuneDraw() {
    if (fortuneState.rolling || fortuneState.revealed) return;
    fortuneState.rolling = true;
    renderFortune();
    clearTimeout(fortuneState.timer);
    fortuneState.timer = setTimeout(() => {
      fortuneState.rolling = false;
      fortuneState.revealed = true;
      fortuneState.drawn = true;
      fortuneSave();
      renderFortune();
    }, 1300);
  }

  function fortuneReroll() {
    if (fortuneState.rolling) return;
    const cost = fortuneNextCost();
    if (cost > 0 && fortuneState.tickets <= 0) {
      showToast('今日票券用完了，明天 0 点刷新');
      return;
    }
    if (cost === 0) fortuneState.freeUsed = true;
    else fortuneState.tickets -= 1;
    fortuneState.salt = Math.floor(Math.random() * 1e9);
    fortuneState.result = fortuneBuild(fortuneState.date, fortuneState.salt);
    fortuneState.drawn = true;
    fortuneState.revealed = false;
    fortuneState.rolling = true;
    fortuneSave();
    renderFortune();
    clearTimeout(fortuneState.timer);
    fortuneState.timer = setTimeout(() => {
      fortuneState.rolling = false;
      fortuneState.revealed = true;
      renderFortune();
      showToast(cost === 0 ? '重新投钱：本次免费' : '重新投钱：票券 -1');
    }, 1300);
  }

  function fortuneCopy() {
    const text = fortuneText();
    if (!text) return;
    const done = () => showToast('今日运势已复制');
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(done).catch(() => {
        if (copyViaTextarea(text)) done();
        else showToast('复制失败，请手动截图');
      });
    } else if (copyViaTextarea(text)) done();
    else showToast('复制失败，请手动截图');
  }

  function openFortune() {
    fortuneEnsure();
    renderFortune();
    openOverlay('fortuneOverlay');
    const modal = $('#fortuneOverlay .modal');
    if (modal) {
      if (typeof modal.scrollTo === 'function') modal.scrollTo({ top: 0 });
      else modal.scrollTop = 0;
    }
  }

  function initFortune() {
    const content = $('#fortuneContent');
    if (!content) return;
    content.addEventListener('click', (event) => {
      const t = event.target;
      if (t.closest('[data-fortune-draw]')) { fortuneDraw(); return; }
      if (t.closest('[data-fortune-reroll]')) { fortuneReroll(); return; }
      if (t.closest('[data-fortune-copy]')) fortuneCopy();
    });
  }

  /* ------------------------------------------------------------------ */
  /* 自定义头图 + 自动取色渐变                                          */
  /* ------------------------------------------------------------------ */

  const HERO_STORAGE_KEY = 'ark-hero-custom-v1';

  function heroApplyCustom(store) {
    const hero = $('#top');
    const bg = $('#heroCustomBg');
    const reset = $('#heroReset');
    if (!hero || !bg) return;
    if (!store || !store.img) {
      hero.classList.remove('has-custom-hero');
      bg.hidden = true;
      bg.style.backgroundImage = '';
      hero.style.removeProperty('--hero-tint-a');
      hero.style.removeProperty('--hero-tint-b');
      if (reset) reset.hidden = true;
      return;
    }
    bg.style.backgroundImage = `url("${store.img}")`;
    bg.hidden = false;
    hero.classList.add('has-custom-hero');
    hero.style.setProperty('--hero-tint-a', store.a || 'rgba(240, 185, 63, 0.42)');
    hero.style.setProperty('--hero-tint-b', store.b || 'rgba(70, 110, 150, 0.4)');
    if (reset) reset.hidden = false;
  }

  // 从图片里取两组主色：亮部一组（主光晕）、暗部一组（次光晕）
  function heroPalette(img) {
    const canvas = document.createElement('canvas');
    canvas.width = 24;
    canvas.height = 24;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, 24, 24);
    const data = ctx.getImageData(0, 0, 24, 24).data;
    const pixels = [];
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 24) continue;
      pixels.push([data[i], data[i + 1], data[i + 2], 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]]);
    }
    if (!pixels.length) return null;
    pixels.sort((a, b) => a[3] - b[3]);
    const cut = Math.floor(pixels.length * 0.55);
    const avg = (arr) => {
      let r = 0; let g = 0; let b = 0;
      arr.forEach((p) => { r += p[0]; g += p[1]; b += p[2]; });
      const n = arr.length || 1;
      return [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
    };
    const boost = (rgb, k) => {
      const l = (rgb[0] + rgb[1] + rgb[2]) / 3;
      return rgb.map((v) => Math.max(0, Math.min(255, Math.round(l + (v - l) * k))));
    };
    const bright = boost(avg(pixels.slice(cut)), 1.28);
    const dark = boost(avg(pixels.slice(0, cut)), 1.12);
    return {
      a: `rgba(${bright[0]}, ${bright[1]}, ${bright[2]}, 0.55)`,
      b: `rgba(${dark[0]}, ${dark[1]}, ${dark[2]}, 0.45)`,
    };
  }

  function heroHandleFile(file) {
    if (!file) return;
    if (!/^image\//.test(file.type || '')) {
      showToast('请选择图片文件（jpg / png / webp）');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      showToast('图片太大了（超过 15MB），换一张小点的');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        try {
          const maxSide = 1600;
          const sw = img.naturalWidth || img.width;
          const sh = img.naturalHeight || img.height;
          const scale = Math.min(1, maxSide / Math.max(sw, sh));
          const w = Math.max(1, Math.round(sw * scale));
          const h = Math.max(1, Math.round(sh * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) throw new Error('no-canvas');
          ctx.drawImage(img, 0, 0, w, h);
          let out = canvas.toDataURL('image/jpeg', 0.82);
          if (out.length > 1300000) out = canvas.toDataURL('image/jpeg', 0.68);
          if (out.length > 1700000) {
            canvas.width = Math.max(1, Math.round(w * 0.72));
            canvas.height = Math.max(1, Math.round(h * 0.72));
            const ctx2 = canvas.getContext('2d');
            ctx2.drawImage(img, 0, 0, canvas.width, canvas.height);
            out = canvas.toDataURL('image/jpeg', 0.62);
          }
          const palette = heroPalette(img) || { a: '', b: '' };
          const store = { img: out, a: palette.a, b: palette.b };
          heroApplyCustom(store);
          try {
            window.localStorage.setItem(HERO_STORAGE_KEY, JSON.stringify(store));
          } catch {
            showToast('头图已生效，但图片太大存不进浏览器，刷新后需要重新上传');
            return;
          }
          showToast('头图已更新：已自动压图并取色生成渐变');
        } catch {
          showToast('这张图片处理失败，换一张试试');
        }
      };
      img.onerror = () => showToast('图片读取失败，换一张试试');
      img.src = String(reader.result || '');
    };
    reader.onerror = () => showToast('读取图片失败');
    reader.readAsDataURL(file);
  }

  function initHeroCustom() {
    const hero = $('#top');
    if (!hero) return;
    let store = null;
    try {
      const raw = safeStorageGet(HERO_STORAGE_KEY);
      if (raw) store = JSON.parse(raw);
    } catch { store = null; }
    if (store && store.img) heroApplyCustom(store);
    const input = $('#heroFile');
    if (input) {
      input.addEventListener('change', () => {
        const file = input.files && input.files[0];
        input.value = '';
        if (file) heroHandleFile(file);
      });
    }
    const reset = $('#heroReset');
    if (reset) {
      reset.addEventListener('click', () => {
        try { window.localStorage.removeItem(HERO_STORAGE_KEY); } catch { /* ignore */ }
        heroApplyCustom(null);
        showToast('已恢复默认头图');
      });
    }
    hero.addEventListener('dragover', (event) => {
      const types = event.dataTransfer && event.dataTransfer.types ? Array.from(event.dataTransfer.types) : [];
      if (types.includes('Files')) {
        event.preventDefault();
        hero.classList.add('is-drag');
      }
    });
    hero.addEventListener('dragleave', (event) => {
      if (!event.relatedTarget || !hero.contains(event.relatedTarget)) hero.classList.remove('is-drag');
    });
    hero.addEventListener('drop', (event) => {
      if (!event.dataTransfer || !event.dataTransfer.files || !event.dataTransfer.files.length) return;
      event.preventDefault();
      hero.classList.remove('is-drag');
      heroHandleFile(event.dataTransfer.files[0]);
    });
  }

  /* ------------------------------------------------------------------ */
  /* 更新日历（2026 国服版本 / 活动时间线）                              */
  /* ------------------------------------------------------------------ */

  const CAL_META = {
    updated: '2026-12-25',
    source: 'PRTS 活动一览 / 官网公告',
    cats: { m: '版本重点', r: '复刻', g: '签到福利', p: '玩法更新', o: '其他活动' },
    cls: { m: 'major', r: 'rerun', g: 'gift', p: 'mode', o: 'other' },
    defaultNote: { r: '活动复刻：老关卡重开，可补拿奖励与干员', g: '签到 / 登录福利活动', p: '玩法更新 / 挑战赛季', o: '限时活动' },
  };
  // [开始日期, 名称, 类别 m=版本重点 r=复刻 g=签到福利 p=玩法更新 o=其他活动, 说明?]
  const CAL_EVENTS = [
    ['2026-12-30', '跨年纪念2027', 'g', '跨年纪念活动（页面抓取时尚未开始）'],
    ['2026-12-23', '玲珑心愿', 'o', '限时活动'],
    ['2026-12-16', '未许之地·复刻', 'r', ''],
    ['2026-12-02', '星星不愿入睡', 'm', '全新 SideStory：活动关卡、剧情与新干员寻访'],
    ['2026-11-22', '雪山降临1101·复刻', 'r', ''],
    ['2026-11-12', '感谢庆典2026补给签到', 'g', '感谢庆典签到奖励'],
    ['2026-11-08', '卫戍协议·规程', 'p', '卫戍协议玩法更新（联机向）'],
    ['2026-11-01', '感谢庆典2026限时签到', 'g', ''],
    ['2026-11-01', '时间啊，向前！', 'm', '感谢庆典 SideStory：新干员寻访与限定内容'],
    ['2026-10-24', '感谢庆典2026前瞻签到', 'g', ''],
    ['2026-10-24', '视相博物馆：演化', 'o', '限时活动'],
    ['2026-10-16', '恒远津梁', 'o', '合作活动'],
    ['2026-10-09', '昨日海', 'm', '全新 SideStory'],
    ['2026-09-29', '矢量突破 #3', 'p', '挑战玩法「矢量突破」第 3 期'],
    ['2026-09-28', '稳态测定', 'g', ''],
    ['2026-09-23', '锦枫映月', 'g', ''],
    ['2026-09-20', '逐影集趣', 'o', '限时活动'],
    ['2026-09-04', '此夜同行', 'g', ''],
    ['2026-09-04', '月行水上', 'm', '联动 SideStory：联动干员与活动关卡'],
    ['2026-08-22', '墟·复刻', 'r', ''],
    ['2026-08-08', '奇象巡展', 'o', '限时活动'],
    ['2026-08-01', '直到大地变成一颗酸橙', 'm', '全新 SideStory'],
    ['2026-08-01', '透明信笺', 'g', ''],
    ['2026-07-20', '红丝绒·复刻', 'r', ''],
    ['2026-07-17', '沉沦者的黑流树海', 'm', '全新集成战略（肉鸽）主题开放'],
    ['2026-07-10', '丛林症结', 'm', '故事集：短篇剧情与新干员'],
    ['2026-07-03', '魔法与友谊', 'o', '合作活动'],
    ['2026-06-26', '涤墨作战', 'm', '危机合约赛季开启'],
    ['2026-06-17', '舞桨！甜咸竞渡大比拼', 'g', ''],
    ['2026-06-15', '落叶逐火·复刻', 'r', '联动活动复刻'],
    ['2026-06-08', '阵地足球锦标', 'o', '限时活动'],
    ['2026-06-01', '泡影苍霆', 'm', '联动 SideStory'],
    ['2026-06-01', '狩猎时光', 'g', ''],
    ['2026-05-22', '众生行记·复刻', 'r', ''],
    ['2026-05-15', '重启锚点', 'p', '生息演算模式更新'],
    ['2026-05-01', '七周年庆典签到', 'g', ''],
    ['2026-05-01', '共贺庆典', 'o', '七周年网页活动'],
    ['2026-05-01', '相变临界', 'm', '七周年主线版本：新主线章节与限定寻访'],
    ['2026-04-25', '争锋频道：绿藤城', 'p', '限时竞技玩法'],
    ['2026-04-25', '七周年专享月卡', 'g', ''],
    ['2026-04-25', '回望泰拉', 'g', ''],
    ['2026-04-07', '人们，我们', 'm', '全新 SideStory'],
    ['2026-03-27', '挽歌燃烧殆尽·复刻', 'r', ''],
    ['2026-03-14', '卫戍协议：盟约 下半', 'p', '卫戍协议玩法更新'],
    ['2026-03-10', '十字路口', 'm', '故事集'],
    ['2026-02-24', '矢量突破 #2', 'p', '挑战玩法「矢量突破」第 2 期'],
    ['2026-02-16', '新春签到2026', 'g', ''],
    ['2026-02-10', '辞岁行', 'm', '春节 SideStory：限定寻访与新干员'],
    ['2026-02-06', '鸣羽颂新', 'g', ''],
    ['2026-01-27', '相见欢·复刻', 'r', ''],
    ['2026-01-24', '界园志异限时任务(内容拓展Ⅱ)', 'p', '集成战略「岁的界园志异」内容拓展 Ⅱ 限时任务'],
    ['2026-01-16', '慵懒心意', 'o', '限时活动'],
    ['2026-01-09', '雅赛努斯复仇记', 'm', '全新 SideStory'],
  ];
  const calendarState = { filter: 'all' };

  function calDayDiff(dateStr) {
    const [y, m, d] = dateStr.split('-').map(Number);
    const now = new Date();
    const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.round((Date.UTC(y, m - 1, d) - today) / 86400000);
  }

  function calRelLabel(diff) {
    if (diff === 0) return '今天';
    return diff > 0 ? `${diff} 天后` : `${-diff} 天前`;
  }

  function renderCalendar() {
    const content = $('#calendarContent');
    if (!content) return;
    const today = fortuneDateKey();
    const all = CAL_EVENTS.map((row) => ({ date: row[0], name: row[1], cat: row[2], note: row[3] || CAL_META.defaultNote[row[2]] || '', diff: calDayDiff(row[0]) }));
    const chips = [['all', '全部']].concat(Object.keys(CAL_META.cats).map((k) => [k, CAL_META.cats[k]]));
    const counts = { all: all.length };
    Object.keys(CAL_META.cats).forEach((k) => { counts[k] = all.filter((e) => e.cat === k).length; });
    const chipsHtml = chips.map(([k, label]) => `<button class="cal-chip${calendarState.filter === k ? ' is-active' : ''}" type="button" data-cal-filter="${k}">${label}<i>${counts[k] || 0}</i></button>`).join('');

    const past = all.filter((e) => e.diff <= 0).sort((a, b) => b.diff - a.diff)[0];
    const next = all.filter((e) => e.diff > 0).sort((a, b) => a.diff - b.diff)[0];
    const nowCard = (label, e, cls) => e
      ? `<div class="cal-now-item${cls}"><span>${label}${e.diff === 0 ? ' · 今天' : ''}</span><b>${esc(e.name)}</b><small>${esc(e.date)} · ${esc(CAL_META.cats[e.cat])}${e.note ? ` · ${esc(e.note)}` : ''}</small></div>`
      : '';
    const nowHtml = `<div class="cal-now">${nowCard('最近已更新', past, '')}${nowCard('下一个版本节点', next, ' is-next')}</div>`;

    const list = (calendarState.filter === 'all' ? all : all.filter((e) => e.cat === calendarState.filter)).slice().sort((a, b) => (a.date < b.date ? 1 : -1));
    const months = [];
    const byMonth = new Map();
    list.forEach((e) => {
      const key = e.date.slice(0, 7);
      if (!byMonth.has(key)) { byMonth.set(key, []); months.push(key); }
      byMonth.get(key).push(e);
    });
    const itemsHtml = list.length
      ? months.map((key) => {
        const [y, m] = key.split('-');
        return `<div class="cal-month">${y} 年 ${Number(m)} 月</div>` + byMonth.get(key).map((e) => {
          const rel = calRelLabel(e.diff);
          const cls = e.diff === 0 ? ' is-today' : e.diff > 0 ? ' is-upcoming' : '';
          return `<div class="cal-item${cls}">
              <span class="cal-date">${e.date.slice(5)}</span>
              <span class="cal-main"><span class="cal-title"><span class="cal-badge ${CAL_META.cls[e.cat] || 'other'}">${esc(CAL_META.cats[e.cat])}</span>${esc(e.name)}</span><span class="cal-note">${esc(e.note)}</span></span>
              <span class="cal-rel${e.diff >= 0 && e.diff <= 14 ? ' is-soon' : ''}">${esc(rel)}</span>
            </div>`;
        }).join('');
      }).join('')
      : '<div class="cal-empty">这个分类下暂时没有条目。</div>';

    content.innerHTML = `
      ${nowHtml}
      <div class="cal-chips">${chipsHtml}</div>
      <div class="cal-list">${itemsHtml}</div>
      <p class="base-disclaimer">数据：PRTS 活动一览 + 官网公告（抓取于 ${CAL_META.updated}，2026 年国服）；「版本重点」为主线与 SideStory 新活动、集成战略、危机合约与故事集。内容说明按活动类型归纳，具体开放内容、卡池与结束时间以游戏内公告为准；排期可能随官方调整，未公布的活动不会出现在这里（今天：${today}）。</p>`;
  }

  function openCalendar() {
    renderCalendar();
    openOverlay('calendarOverlay');
    const modal = $('#calendarOverlay .modal');
    if (modal) {
      if (typeof modal.scrollTo === 'function') modal.scrollTo({ top: 0 });
      else modal.scrollTop = 0;
    }
  }

  function initCalendar() {
    const content = $('#calendarContent');
    if (!content) return;
    content.addEventListener('click', (event) => {
      const chip = event.target.closest('[data-cal-filter]');
      if (!chip) return;
      calendarState.filter = chip.dataset.calFilter;
      renderCalendar();
    });
  }

  /* ------------------------------------------------------------------ */
  /* 干员选择器                                                         */
  /* ------------------------------------------------------------------ */

  function openPicker(mode) {
    pickerMode = mode;
    const planMode = mode === 'plan';
    $('#pickerTitle').textContent = planMode ? '选择要规划的干员' : '添加对比干员';
    $('#pickerSub').textContent = planMode
      ? '选择一名干员，查看精英化、技能等级、专精与模组升级所需材料。'
      : '选择要加入对比的干员，最多 3 名。';
    $('#pickerInput').value = '';
    $('#pickerInput').placeholder = '搜索干员名称 / 英文名 / 编号';
    renderPickerList();
    openOverlay('pickerOverlay');
    const input = $('#pickerInput');
    requestAnimationFrame(() => input.focus());
  }

  function renderPickerList() {
    const query = ($('#pickerInput').value || '').trim().toLowerCase();
    let list = OPERATORS.filter((op) => {
      if (pickerMode === 'compare' && state.compare.includes(op.id)) return false;
      return !query || searchText(op).includes(query);
    });
    list = sortOperators(list);
    const total = list.length;
    const limited = list.slice(0, 80);
    const rows = limited.map((op) => `
      <button class="picker-row" type="button" data-pick-id="${esc(op.id)}" data-rarity="${op.rarity}">
        <img src="${__arkImg('avatars',op.id)}" alt="" loading="lazy" width="180" height="180">
        <span class="picker-info"><strong>${esc(op.name)}</strong><small>${esc(op.en || '')}${op.number ? ` · ${esc(op.number)}` : ''}</small></span>
        <span class="picker-meta"><span class="rarity-stars" data-rarity="${op.rarity}" aria-hidden="true">${stars(op.rarity)}</span><small>${esc(professionName(op.profession))} · ${esc(op.subProfession)}</small></span>
        <svg class="icon picker-arrow" aria-hidden="true"><use href="#i-arrow"></use></svg>
      </button>`).join('');

    $('#pickerList').innerHTML = `
      <div class="picker-summary">${total ? `共匹配 ${total} 位干员${total > 80 ? '，显示前 80 位；继续输入可缩小范围' : ''}` : '没有找到匹配的干员'}</div>
      ${rows || '<div class="empty-inline">换一个关键词再试试。</div>'}`;
  }

  function pickOperator(id) {
    const mode = pickerMode;
    closeOverlay('pickerOverlay');
    if (mode === 'compare') {
      addToCompare(id);
      renderCompare();
    } else if (mode === 'plan') {
      openDetail(id, { tab: 'plan' });
    }
  }

  /* ------------------------------------------------------------------ */
  /* 浮层管理与键盘交互                                                 */
  /* ------------------------------------------------------------------ */

  function openOverlay(id) {
    const overlay = document.getElementById(id);
    if (!overlay) return;
    if (!overlayStack.length) focusBeforeOverlay = document.activeElement;
    if (!overlayStack.includes(id)) overlayStack.push(id);
    overlay.hidden = false;
    // 后打开的浮层压在上面（例如从配队指南里打开干员详情或数据对比）
    overlay.style.zIndex = String(100 + Math.max(0, overlayStack.indexOf(id)));
    document.body.classList.add('modal-open');
    requestAnimationFrame(() => {
      const modal = overlay.querySelector('.modal');
      modal?.focus({ preventScroll: true });
    });
  }

  function closeOverlay(id) {
    const overlay = document.getElementById(id);
    if (!overlay || overlay.hidden) return;
    overlay.hidden = true;
    const index = overlayStack.lastIndexOf(id);
    if (index >= 0) overlayStack.splice(index, 1);
    if (overlayStack.length) {
      const top = document.getElementById(overlayStack[overlayStack.length - 1]);
      top?.querySelector('.modal')?.focus({ preventScroll: true });
    } else {
      document.body.classList.remove('modal-open');
      if (focusBeforeOverlay && document.contains(focusBeforeOverlay)) {
        focusBeforeOverlay.focus?.({ preventScroll: true });
      }
      focusBeforeOverlay = null;
    }
  }

  function closeTopOverlay() {
    if (!overlayStack.length) return;
    closeOverlay(overlayStack[overlayStack.length - 1]);
  }

  function initOverlays() {
    $$('[data-close]').forEach((button) => {
      const id = button.dataset.close;
      button.addEventListener('click', () => closeOverlay(id));
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && overlayStack.length) {
        event.preventDefault();
        closeTopOverlay();
      }
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Tab' && overlayStack.length) {
        const overlay = document.getElementById(overlayStack[overlayStack.length - 1]);
        const modal = overlay?.querySelector('.modal');
        if (!modal) return;
        const focusable = $$('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])', modal)
          .filter((element) => element.offsetParent !== null);
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && (document.activeElement === first || document.activeElement === modal)) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    });

    $('#detailContent').addEventListener('click', (event) => {
      const target = event.target.closest('button');
      if (target) handleDetailAction(target);
    });

    $('#compareContent').addEventListener('click', (event) => {
      const target = event.target.closest('button');
      if (target) handleCompareAction(target);
    });

    $('#pickerList').addEventListener('click', (event) => {
      const row = event.target.closest('[data-pick-id]');
      if (row) pickOperator(row.dataset.pickId);
    });

    $('#pickerInput').addEventListener('input', () => {
      clearTimeout(pickerTimer);
      pickerTimer = setTimeout(renderPickerList, 80);
    });

    document.addEventListener('click', (event) => {
      const target = event.target.closest('[data-action]');
      if (!target) return;
      const action = target.dataset.action;
      if (action === 'open-planner') openPicker('plan');
      if (action === 'open-compare') openCompare();
      if (action === 'open-recruit') openRecruit();
      if (action === 'open-teams') openTeams();
      if (action === 'open-base') openBase();
      if (action === 'open-enemy') openEnemies();
      if (action === 'open-fortune') openFortune();
      if (action === 'open-calendar') openCalendar();
      if (action === 'open-about') openOverlay('aboutOverlay');
    });
  }

  /* ------------------------------------------------------------------ */
  /* 回到顶部                                                          */
  /* ------------------------------------------------------------------ */

  function initToTop() {
    const btn = $('#toTop');
    if (!btn) return;
    const sync = () => btn.classList.toggle('is-on', (window.scrollY || 0) > 420);
    window.addEventListener('scroll', sync, { passive: true });
    sync();
    btn.addEventListener('click', () => {
      try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch { window.scrollTo(0, 0); }
    });
  }

  /* ------------------------------------------------------------------ */
  /* 彩蛋：普瑞赛斯（Priestess）                                         */
  /* ------------------------------------------------------------------ */

  const PRS_IMG = {
    card: 'data:image/webp;base64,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',
    sprite: 'data:image/webp;base64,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',
  };
  const PRS_POOL = '▓▒░█▯▮■□◢◣◤◥�✶✦☆▨▧▦▩╳╱╲ﾊﾋﾌﾍﾎｱｲｳｴｵｶｷｸｹｺ龘齉爩麤淼舙';
  const prs = {
    phase: '', card: null, active: false, cooldownUntil: 0,
    reversals: 0, dir: 0, dist: 0, lastY: 0,
    autoTimer: 0, scrambleTimer: 0, typeTimer: 0, typing: false, fullText: '', titleBefore: '',
  };

  function prsRandChar() {
    return PRS_POOL[Math.floor(Math.random() * PRS_POOL.length)];
  }

  function prsMix(text, keepRatio) {
    let out = '';
    for (const ch of String(text)) out += Math.random() < keepRatio ? ch : prsRandChar();
    return out;
  }

  function prsGarbleStars() {
    const pool = '★☆✶✦▯�▮▓✴✳';
    let out = '';
    for (let i = 0; i < 6; i += 1) out += Math.random() < 0.45 ? '★' : pool[Math.floor(Math.random() * pool.length)];
    return out;
  }

  function prsGarbleFields() {
    return {
      badge: prsMix('术师', 0.3),
      stars: prsGarbleStars(),
      name: Math.random() < 0.2 ? '别忘记我' : (Math.random() < 0.35 ? prsMix('普瑞赛斯', 0.72) : '普瑞赛斯'),
      en: Math.random() < 0.25 ? prsMix('PRIESTESS', 0.6) : 'Priestess',
      pos: '位置　' + prsMix('远程位', 0.25),
      prof: '职业　' + prsMix('近战', 0.25),
      tier: '杯级　' + prsMix('超·大·杯', 0.28),
      num: 'No.' + prsMix('PRTS', 0.3),
      foot: prsMix('???????', 0.15),
    };
  }

  function prsPaintCard() {
    const card = prs.card;
    if (!card) return;
    const f = prsGarbleFields();
    card.querySelectorAll('[data-prs]').forEach((el) => {
      const key = el.dataset.prs;
      if (f[key] != null) el.textContent = f[key];
    });
  }

  function prsSpawn() {
    if (prs.active || prs.phase) return;
    if (document.body.classList.contains('modal-open')) return;
    prs.active = true;
    prs.phase = 'card';
    prs.reversals = 0; prs.dir = 0; prs.dist = 0;
    prs.titleBefore = document.title;
    document.title = '别忘记我，预言家';
    const dim = $('#prsDim');
    if (dim) dim.hidden = false;
    const card = document.createElement('div');
    card.className = 'prs-card';
    card.id = 'prsCard';
    card.setAttribute('role', 'button');
    card.tabIndex = 0;
    card.setAttribute('aria-label', '普瑞赛斯 Priestess');
    card.innerHTML = `
      <div class="prs-card-head"><span class="prs-badge" data-prs="badge"></span><span class="prs-num" data-prs="num"></span></div>
      <div class="prs-avatar"><img src="${PRS_IMG.card}" alt="" draggable="false"></div>
      <div class="prs-stars" data-prs="stars" aria-hidden="true"></div>
      <div class="prs-name" data-prs="name"></div>
      <div class="prs-en" data-prs="en"></div>
      <div class="prs-meta">
        <span data-prs="prof"></span>
        <span data-prs="pos"></span>
        <span data-prs="tier"></span>
      </div>
      <div class="prs-foot" data-prs="foot"></div>`;
    prs.card = card;
    prsPaintCard();
    document.body.appendChild(card);
    // 当前视口内的随机落点
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 800;
    const cw = card.offsetWidth || 196;
    const ch = card.offsetHeight || 340;
    const padX = 14;
    const maxLeft = Math.max(padX, vw - cw - padX);
    const topMin = 76;
    const topMax = Math.max(topMin, vh - ch - 96);
    const left = Math.round(padX + Math.random() * (maxLeft - padX));
    const top = Math.round(topMin + Math.random() * (topMax - topMin));
    card.style.left = `${left}px`;
    card.style.top = `${top}px`;
    prs.scrambleTimer = setInterval(prsPaintCard, 230);
    card.addEventListener('click', prsCardClick);
    prs.autoTimer = setTimeout(() => {
      if (prs.phase === 'card') prsOpenDialog('你不是在找我吗，预言家？');
    }, 6800);
  }

  function prsCardClick(ev) {
    if (ev) { ev.preventDefault(); ev.stopPropagation(); }
    if (prs.phase !== 'card') return;
    prs.phase = 'shaking';
    clearTimeout(prs.autoTimer);
    const card = prs.card;
    if (card) {
      card.classList.remove('is-shaking');
      void card.offsetWidth;
      card.classList.add('is-shaking');
      card.style.pointerEvents = 'none';
    }
    setTimeout(() => { if (prs.phase === 'shaking') prsOpenDialog('这就把我忘了吗，预言家？'); }, 520);
  }

  function prsOpenDialog(text) {
    if (prs.phase === 'dialog' || prs.phase === 'flash') return;
    clearTimeout(prs.autoTimer);
    prs.phase = 'dialog';
    prs.fullText = text;
    prs.typing = true;
    const dlg = $('#prsDialogue');
    const line = $('#prsLine');
    if (!dlg || !line) return;
    line.textContent = '';
    dlg.hidden = false;
    document.body.classList.add('prs-lock');
    let i = 0;
    clearInterval(prs.typeTimer);
    prs.typeTimer = setInterval(() => {
      i += 1;
      line.textContent = text.slice(0, i);
      if (i >= text.length) {
        clearInterval(prs.typeTimer);
        prs.typing = false;
      }
    }, 55);
  }

  function prsOnDialogueClick() {
    if (prs.phase !== 'dialog') return;
    if (prs.typing) {
      clearInterval(prs.typeTimer);
      const line = $('#prsLine');
      if (line) line.textContent = prs.fullText;
      prs.typing = false;
      return;
    }
    prsFlash();
  }

  function prsFlash() {
    if (prs.phase === 'flash') return;
    prs.phase = 'flash';
    const flash = $('#prsFlash');
    // 1) 纯白层直接拉到不透明（不走渐变），并靠 will-change 让它成为独立合成层
    if (flash) {
      flash.style.transition = 'none';
      flash.style.visibility = 'visible';
      flash.style.opacity = '1';
    }
    // 2) 此时底层已被白光盖住：清理卡片 / 对话框 / 变灰遮罩，重绘藏在白屏后面
    prsCleanup();
    prs.phase = 'flash';
    if (!flash) { prs.phase = ''; return; }
    // 3) 等两帧确认白屏已经上屏，再只对 opacity 做过渡（合成器负责，不触发重排重绘）
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const dur = reduce ? 650 : 2400;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(prs.fallbackTimer);
      flash.style.transition = 'none';
      flash.style.opacity = '0';
      flash.style.visibility = 'hidden';
      if (prs.phase === 'flash') prs.phase = '';
    };
    prs.flashFinish = finish;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        flash.style.transition = `opacity ${dur}ms cubic-bezier(0.22, 0.61, 0.36, 1)`;
        flash.style.opacity = '0';
        prs.fallbackTimer = setTimeout(finish, dur + 150);
      });
    });
  }

  function prsCleanup() {
    clearTimeout(prs.autoTimer);
    clearInterval(prs.scrambleTimer);
    clearInterval(prs.typeTimer);
    if (prs.card) { prs.card.remove(); prs.card = null; }
    const dim = $('#prsDim'); if (dim) dim.hidden = true;
    const dlg = $('#prsDialogue'); if (dlg) dlg.hidden = true;
    const line = $('#prsLine'); if (line) line.textContent = '';
    document.body.classList.remove('prs-lock');
    document.title = prs.titleBefore || document.title;
    prs.active = false; prs.phase = ''; prs.typing = false;
    prs.reversals = 0; prs.dir = 0; prs.dist = 0;
    prs.lastY = window.scrollY || 0;
    prs.cooldownUntil = Date.now() + 18000;
  }

  function prsOnScroll() {
    if (prs.phase || Date.now() < prs.cooldownUntil) return;
    if (document.body.classList.contains('modal-open')) return;
    const y = window.scrollY || 0;
    const dy = y - prs.lastY;
    if (Math.abs(dy) < 2) return;
    prs.lastY = y;
    const dir = dy > 0 ? 1 : -1;
    if (prs.dir === 0) { prs.dir = dir; prs.dist = Math.abs(dy); return; }
    if (dir === prs.dir) { prs.dist += Math.abs(dy); return; }
    // 方向切换：上一方向累计滚过 260px 才算一次“上下折返”
    if (prs.dist >= 260) prs.reversals += 1;
    prs.dir = dir;
    prs.dist = Math.abs(dy);
    if (prs.reversals >= 6) prsSpawn();
  }

  function initPriestess() {
    prs.lastY = window.scrollY || 0;
    window.addEventListener('scroll', prsOnScroll, { passive: true });
    const spr = $('#prsSprite');
    if (spr) spr.src = PRS_IMG.sprite;
    const dlg = $('#prsDialogue');
    if (dlg) dlg.addEventListener('click', prsOnDialogueClick);
    const flash = $('#prsFlash');
    if (flash) {
      flash.addEventListener('transitionend', (ev) => {
        if (ev.target === flash && ev.propertyName === 'opacity' && typeof prs.flashFinish === 'function') prs.flashFinish();
      });
    }
  }

  function initShortcuts() {
    document.addEventListener('keydown', (event) => {
      if (event.defaultPrevented || overlayStack.length > 0) return;
      const target = event.target;
      const typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable);
      if (event.key === '/' && !typing && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        const input = $('#searchInput');
        input.focus();
        input.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    });
  }

  /* ------------------------------------------------------------------ */
  /* 启动与深链接                                                       */
  /* ------------------------------------------------------------------ */

  function parseDeepLink() {
    const params = new URLSearchParams(window.location.search);
    if (params.has('q')) {
      state.query = params.get('q') || '';
      $('#searchInput').value = state.query;
      applyFilters();
    }

    if (params.has('op')) {
      const id = params.get('op');
      const planInput = {};
      if (params.has('elite')) planInput.elite = Number(params.get('elite'));
      if (params.has('skill')) planInput.skill = Number(params.get('skill'));
      if (params.has('mastery')) planInput.mastery = params.get('mastery').split(',').map(Number);
      if (params.has('modules')) planInput.modules = params.get('modules').split(',').map(Number);
      const tab = params.get('tab');
      openDetail(id, {
        tab: ['profile', 'skills', 'evaluation', 'plan', 'team'].includes(tab) ? tab : 'profile',
        plan: Object.keys(planInput).length ? planInput : undefined,
      });
      return;
    }

    if (params.has('compare')) {
      const ids = params.get('compare').split(',').map((id) => id.trim()).filter((id) => OP_BY_ID.has(id));
      state.compare = Array.from(new Set(ids)).slice(0, 3);
      saveCompare();
      openCompare();
      if (params.has('detail') && OP_BY_ID.has(params.get('detail'))) {
        openDetail(params.get('detail'));
      }
      return;
    }

    if (params.get('view') === 'compare') {
      openCompare();
      return;
    }
    if (params.get('view') === 'about') {
      openOverlay('aboutOverlay');
      return;
    }
    if (params.get('view') === 'recruit') {
      openRecruit();
      return;
    }
    if (params.get('view') === 'teams') {
      openTeams(params.get('team') || null);
      return;
    }
    if (params.get('view') === 'base') {
      openBase(['layout', 'roster', 'plan'].includes(params.get('tab')) ? params.get('tab') : null);
      return;
    }
    if (params.get('view') === 'enemies') {
      openEnemies();
      if (params.has('enemy') && ENEMY_BY_ID.has(params.get('enemy'))) {
        enemyState.sel = params.get('enemy');
        renderEnemies();
      }
      return;
    }
    if (params.get('view') === 'fortune') {
      openFortune();
      return;
    }
    if (params.get('view') === 'calendar') {
      openCalendar();
    }
  }

  function init() {
    state.compare = loadCompare();
    updateCompareBadge();
    initChrome();
    initFilters();
    initBirthdayBand();
    initOverlays();
    initRecruit();
    initTeams();
    initTeamPanel();
    initBase();
    initEnemies();
    initFortune();
    initHeroCustom();
    initCalendar();
    initToTop();
    initPriestess();
    initShortcuts();
    initLoadMore();
    applyFilters();
    parseDeepLink();
  }



  init();
})();

