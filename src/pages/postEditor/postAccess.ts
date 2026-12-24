import { Select } from '@/components/select/select.ts';
import { getMyTiers } from '@/modules/api/tiers.ts';
import type { SubscriptionTier } from '@/modules/api/tiers.ts';
import type { Post, PostAccessStage } from '@/modules/api/posts.types.ts';
import { isSessionCurrent, runSessionRequest } from '@/modules/auth/auth.actions.ts';
import type { SessionContext } from '@/modules/auth/auth.types.ts';
import { requireElement } from '@/utils/helpers/dom.ts';
import { formatMoney } from '@/utils/helpers/money.ts';
import { FUTURE_DATE_ERROR, isFutureMinute, toLocalMinute } from './postDate.ts';

/** Подключает выбор минимального уровня подписки. */
export function bindPostAccess(
  form: HTMLFormElement, post: Post | null, context: SessionContext, signal: AbortSignal,
  getAppliedEnd: () => string | null,
) {
  const initialTierId = post?.min_tier_id ?? null;
  const input = requireElement<HTMLButtonElement>(form, '#post-access-tier');
  const root = requireElement<HTMLElement>(form, '.post-access .select');
  const list = requireElement<HTMLElement>(root, '.select__list');
  const value = requireElement(input, '#post-access-value');
  const price = requireElement(input, '[data-tier-price]');
  const archived = requireElement<HTMLElement>(input, '[data-tier-archived]');
  const status = requireElement<HTMLElement>(form, '[data-post-access-status]');
  const error = requireElement<HTMLElement>(form, '#post-access-tier-error');
  const retry = requireElement<HTMLButtonElement>(form, '[data-post-access-retry]');
  const resetInitial = requireElement<HTMLButtonElement>(form, '[data-post-access-reset-initial]');
  const publicLabel = 'Для всех';
  const redundantTierError = 'Этот уровень доступа уже будет действовать в выбранное время';
  const redundantPublicError = 'В выбранное время пост уже будет доступен всем';
  const endConflict = 'Изменение доступа должно произойти до снятия поста с публикации';
  const savedLabel = 'Сохранённый уровень';
  const unavailableTier = 'Один из уровней больше недоступен. Выберите другой уровень или «Для всех»';
  const schedule = requireElement<HTMLElement>(form, '[data-access-schedule]');
  const scheduleError = requireElement(schedule, '[data-schedule-error]');
  const stages = requireElement(schedule, '[data-access-stages]');
  const stageTemplate = requireElement<HTMLTemplateElement>(schedule, '[data-access-stage]');
  const stageDate = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' });
  const stageTime = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' });
  let savedTierId = initialTierId;
  let selectedTierId = initialTierId;
  let rejectedTierId: string | undefined;
  let rejectedBindings = new Map<Element, string>();
  let tiers: SubscriptionTier[] = [];
  let select: Select | undefined;
  let stageNumber = 0;
  const stageEditors = new Map<HTMLDetailsElement, {
    refresh: () => void;
    destroy: () => void;
    markSaved: () => void;
    value: () => PostAccessStage;
    keepVisible: () => boolean;
    setTier: (tierId: string | null) => void;
    unfinished: () => boolean;
    isDateExpired: () => boolean;
    reveal: (message?: string, field?: HTMLElement) => void;
    warnIfRedundant: (redundant: boolean) => void;
    clearObsoleteTransitionError: () => void;
  }>();
  let activeStage: ReturnType<typeof stageEditors.get>;
  const addStage = requireElement<HTMLButtonElement>(schedule, '[data-stage-add]');
  const zone = requireElement(form, '[data-stage-zone]');
  const now = new Date();
  const year = now.getFullYear();
  const seasonal = new Date(year, 0, 1).getTimezoneOffset() !== new Date(year, 6, 1).getTimezoneOffset();
  const zoneName = new Intl.DateTimeFormat('ru-RU', { timeZoneName: seasonal ? 'shortGeneric' : 'shortOffset' })
    .formatToParts(now).find(({ type }) => type === 'timeZoneName')?.value.replace('GMT', 'UTC');
  zone.textContent = zoneName ?? stageDate.resolvedOptions().timeZone;
  let timelineNow = +now;
  function updateTimeline(): void {
    let hasRows = false;
    stageEditors.forEach((stage, row) => {
      const visible = Date.parse(stage.value().starts_at) > timelineNow || stage.keepVisible();
      if (!visible && row.contains(document.activeElement)) {
        (input.disabled ? addStage : input).focus();
      }
      row.hidden = !visible;
      hasRows ||= visible;
    });
    updateTransitionWarnings();
    zone.toggleAttribute('hidden', !hasRows);
    addStage.textContent = hasRows ? 'Добавить изменение' : 'Запланировать изменение';
  }
  const compareStages = (a: PostAccessStage, b: PostAccessStage) => Date.parse(a.starts_at) - Date.parse(b.starts_at);
  let savedSchedule = [...post?.access_schedule ?? []].sort(compareStages);
  const keepsBinding = (id: string, start: string) =>
    savedSchedule.some((stage) => stage.min_tier_id === id && stage.starts_at === start);
  const tierLabel = ({ name, status }: SubscriptionTier) => status === 'archived' ? `${name} · В архиве` : name;
  const isOpenTier = (tierId: string) => tiers.some(({ id, status }) => id === tierId && status === 'open');
  function changedBindings(): Map<Element, string> {
    const bindings = new Map<Element, string>();
    if (selectedTierId && selectedTierId !== savedTierId) {
      bindings.set(input, selectedTierId);
    }
    stageEditors.forEach((editor, row) => {
      const { starts_at, min_tier_id } = editor.value();
      if (min_tier_id && !keepsBinding(min_tier_id, starts_at)) {
        bindings.set(row, min_tier_id);
      }
    });
    return bindings;
  }
  function showScheduleError(message: string): void {
    scheduleError.textContent = message;
    scheduleError.scrollIntoView({ block: 'nearest' });
  }
  const currentSchedule = () => [...stageEditors.values()].map((stage) => stage.value()).sort(compareStages);
  function confirmedTransitions() {
    return [...stageEditors.entries()].flatMap(([row, editor]) => {
      const stage = editor.value();
      return stage.starts_at ? [{ row, editor, stage }] : [];
    }).sort((a, b) => compareStages(a.stage, b.stage));
  }

  function updateTransitionWarnings(): void {
    stageEditors.forEach((stage) => stage.clearObsoleteTransitionError());
    let previousTierId = selectedTierId;
    for (const { editor, stage } of confirmedTransitions()) {
      editor.warnIfRedundant(previousTierId === stage.min_tier_id);
      previousTierId = stage.min_tier_id;
    }
  }

  function previousTierAt(row: HTMLDetailsElement, startsAt: string): string | null {
    const targetTime = Date.parse(startsAt);
    const previous = confirmedTransitions().reverse().find((item) =>
      item.row !== row && Date.parse(item.stage.starts_at) < targetTime);
    return previous ? previous.stage.min_tier_id : selectedTierId;
  }
  function syncActiveStage(): void {
    timelineNow = Date.now();
    let activeStart = -Infinity;
    let active: typeof activeStage;
    for (const stage of stageEditors.values()) {
      const start = Date.parse(stage.value().starts_at);
      if (start <= timelineNow && start > activeStart) {
        active = stage;
        activeStart = start;
      }
    }
    activeStage = active;
    updateTimeline();
    renderOptions();
  }
  const hasUnfinishedStages = () => [...stageEditors.values()].some((stage) => stage.unfinished());
  function scheduleChange(): PostAccessStage[] | undefined {
    const stages = currentSchedule();
    return stages.length === savedSchedule.length && stages.every((stage, index) =>
      stage.starts_at === savedSchedule[index].starts_at && stage.min_tier_id === savedSchedule[index].min_tier_id)
      ? undefined : stages;
  }
  function appendStage(initial?: PostAccessStage): void {
    const fragment = stageTemplate.content.cloneNode(true) as DocumentFragment;
    const row = requireElement<HTMLDetailsElement>(fragment, 'details');
    const date = requireElement<HTMLInputElement>(row, 'input[type="date"]');
    const clock = requireElement<HTMLInputElement>(row, 'input[type="time"]');
    const stageRoot = requireElement<HTMLElement>(row, '.post-access__stage-select');
    const tierInput = requireElement<HTMLButtonElement>(stageRoot, '.select__input');
    const stageList = requireElement<HTMLElement>(stageRoot, '.select__list');
    const stageLabel = requireElement<HTMLLabelElement>(row, '[data-stage-label]');
    const stageValue = requireElement<HTMLElement>(tierInput, '[data-stage-value]');
    const controller = new AbortController();
    const stageSignal = controller.signal;
    tierInput.id = `post-access-stage-${++stageNumber}`;
    stageLabel.id = `${tierInput.id}-label`;
    stageLabel.htmlFor = tierInput.id;
    stageValue.id = `${tierInput.id}-value`;
    stageList.id = `${tierInput.id}-list`;
    tierInput.setAttribute('aria-controls', stageList.id);
    tierInput.setAttribute('aria-labelledby', `${stageLabel.id} ${stageValue.id}`);
    stageList.setAttribute('aria-labelledby', stageLabel.id);
    let stageSelect: Select | undefined;
    const time = requireElement<HTMLTimeElement>(row, 'time');
    const title = requireElement(row, '[data-stage-tier]');
    const stagePrice = requireElement(row, '[data-tier-price]');
    const stageArchived = requireElement<HTMLElement>(row, '[data-tier-archived]');
    const summary = requireElement<HTMLElement>(row, 'summary');
    const warning = requireElement<HTMLElement>(row, '[data-stage-transition-warning]');
    const dateError = requireElement<HTMLElement>(row, '[data-stage-date-error]');
    dateError.id = `${tierInput.id}-error`;
    for (const field of [date, clock, tierInput]) {
      field.setAttribute('aria-describedby', dateError.id);
    }
    const originalTime = initial ? toLocalMinute(new Date(initial.starts_at)) : '';
    let start = initial?.starts_at ?? '';
    let tierId = initial?.min_tier_id ?? null;
    let draftTierId = tierId;
    let savedStage = initial;
    let edited = false;
    const keepsStageBinding = (id: string, date: string) => savedStage?.min_tier_id === id && savedStage.starts_at === date;
    if (originalTime) {
      [date.value, clock.value] = originalTime.split('T');
    }
    function updateTitle(): void {
      time.dateTime = start;
      time.textContent = start ? `${stageDate.format(new Date(start))}, ${stageTime.format(new Date(start))}` : 'Новое изменение';
      renderTier(tierId, title, stagePrice, stageArchived);
    }
    const enteredTime = () => `${date.value}T${clock.value}`;
    const draftStart = () => {
      const entered = enteredTime();
      if (savedStage && entered === toLocalMinute(new Date(savedStage.starts_at))) {
        return savedStage.starts_at;
      }
      if (start && entered === toLocalMinute(new Date(start))) {
        return start;
      }
      const next = new Date(entered);
      return Number.isFinite(+next) && toLocalMinute(next) === entered ? next.toISOString() : '';
    };
    const renderStageValue = () => {
      const tier = tiers.find(({ id }) => id === draftTierId);
      stageValue.textContent = tier ? tierLabel(tier) : draftTierId ? savedLabel : publicLabel;
      tierInput.value = draftTierId ?? '';
    };
    function refresh(): void {
      stageSelect?.destroy();
      stageSelect = undefined;
      tierInput.disabled = input.disabled;
      renderStageValue();
      updateTitle();
      if (!tierInput.disabled) {
        const start = draftStart();
        renderTierOptions(stageList, tierInput.id, draftTierId, savedStage?.min_tier_id,
          (id, tier) => tier?.status === 'open' || keepsStageBinding(id, start));
        stageSelect = new Select(stageRoot);
      }
    }
    const isDateExpired = (candidate: string) => !!candidate && candidate !== savedStage?.starts_at
      && !isFutureMinute(candidate);
    const reveal = (message?: string, field: HTMLElement = clock) => {
      row.hidden = false;
      row.open = true;
      if (message) {
        dateError.textContent = message;
        updateTimeline();
        field.focus({ preventScroll: true });
        dateError.scrollIntoView({ block: 'nearest' });
      } else {
        updateTimeline();
        dateError.textContent ||= 'Нажмите «Готово», чтобы применить изменения этапа';
        row.scrollIntoView({ block: 'nearest' });
      }
    };
    const unfinished = () => !start || enteredTime() !== toLocalMinute(new Date(start)) || draftTierId !== tierId;
    const hasTransitionError = () => dateError.textContent === redundantTierError
      || dateError.textContent === redundantPublicError;
    stageEditors.set(row, {
      refresh,
      value: () => ({ starts_at: start, min_tier_id: tierId }),
      destroy() {
        stageSelect?.destroy();
        controller.abort();
      },
      markSaved() {
        savedStage = { starts_at: start, min_tier_id: tierId };
        refresh();
      },
      setTier(nextTierId) {
        if (draftTierId === tierId) {
          draftTierId = nextTierId;
        }
        tierId = nextTierId;
        refresh();
      },
      unfinished,
      keepVisible: () => row.open || unfinished() || ((edited || stageEditors.get(row) !== activeStage)
        && !savedSchedule.some((stage) => stage.starts_at === start && stage.min_tier_id === tierId)),
      isDateExpired: () => isDateExpired(start),
      reveal,
      warnIfRedundant(redundant) {
        warning.hidden = row.hidden || !redundant || (row.open && hasTransitionError());
      },
      clearObsoleteTransitionError() {
        if (!hasTransitionError()) {
          return;
        }
        const candidate = draftStart();
        if (candidate && previousTierAt(row, candidate) !== draftTierId) {
          dateError.textContent = '';
        }
      },
    });
    refresh();
    tierInput.addEventListener('input', () => {
      draftTierId = tierInput.value || null;
      renderStageValue();
    }, { signal: stageSignal });
    row.addEventListener('input', (event) => {
      dateError.textContent = '';
      updateTransitionWarnings();
      if (event.target === date || event.target === clock) {
        refresh();
      }
    }, { signal: stageSignal });
    row.addEventListener('toggle', () => {
      if (!row.open) {
        stageSelect?.close();
      }
      updateTimeline();
    }, { signal: stageSignal });
    requireElement(row, '[data-stage-done]').addEventListener('click', () => {
      if (!date.reportValidity() || !clock.reportValidity()) {
        return;
      }
      const nextStart = draftStart();
      if (!nextStart) {
        dateError.textContent = 'Этого времени нет в выбранную дату. Укажите другое время';
        return;
      }
      if (isDateExpired(nextStart)) {
        reveal(FUTURE_DATE_ERROR);
        return;
      }
      const endsAt = getAppliedEnd();
      if (endsAt && Date.parse(nextStart) >= Date.parse(endsAt)) {
        reveal(endConflict);
        return;
      }
      const nextTierId = draftTierId;
      if (nextTierId && !keepsStageBinding(nextTierId, nextStart)
        && !isOpenTier(nextTierId)) {
        dateError.textContent = 'Выберите открытый уровень или «Для всех»';
        return;
      }
      const others = [...stages.querySelectorAll('time')].filter((item) => item !== time);
      if (others.some((item) => Date.parse(item.dateTime) === Date.parse(nextStart))) {
        reveal('На это время уже запланировано изменение доступа');
        return;
      }
      const changed = start !== nextStart || tierId !== nextTierId;
      if (changed && previousTierAt(row, nextStart) === nextTierId) {
        reveal(nextTierId === null ? redundantPublicError : redundantTierError, tierInput);
        return;
      }
      edited ||= changed;
      start = nextStart;
      tierId = nextTierId || null;
      dateError.textContent = '';
      refresh();
      row.open = false;
      const following = others.find((item) => !item.dateTime || Date.parse(item.dateTime) > Date.parse(start));
      stages.insertBefore(row, following?.closest('details') ?? null);
      syncActiveStage();
      (row.hidden ? input : summary).focus();
      form.dispatchEvent(new Event('input', { bubbles: true }));
    }, { signal: stageSignal });
    requireElement(row, '[data-stage-delete]').addEventListener('click', () => {
      stageEditors.get(row)?.destroy();
      stageEditors.delete(row);
      row.remove();
      syncActiveStage();
      addStage.focus();
      form.dispatchEvent(new Event('input', { bubbles: true }));
    }, { signal: stageSignal });
    row.open = !initial;
    stages.append(fragment);
    updateTimeline();
    if (!initial) {
      date.focus();
      form.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }

  savedSchedule.forEach(appendStage);
  addStage.addEventListener('click', () => appendStage(), { signal });
  syncActiveStage();
  input.addEventListener('input', () => {
    const selected = list.querySelector<HTMLElement>('[aria-selected="true"]')?.dataset.tierId || null;
    if (activeStage) {
      activeStage.setTier(selected);
      renderCurrent(selected);
      updateTimeline();
      return;
    }
    selectedTierId = selected;
    renderCurrent(selected);
    updateTransitionWarnings();
    if (selectedTierId !== rejectedTierId) {
      renderTierError();
    }
  }, { signal });
  resetInitial.addEventListener('click', () => {
    selectedTierId = savedTierId;
    rejectedTierId = undefined;
    updateTransitionWarnings();
    renderOptions();
    input.focus({ preventScroll: true });
    form.dispatchEvent(new Event('input', { bubbles: true }));
  }, { signal });
  retry.addEventListener('click', () => { void load(); }, { signal });
  document.addEventListener('visibilitychange', syncActiveStage, { signal });
  signal.addEventListener('abort', () => {
    select?.destroy();
    stageEditors.forEach((stage) => stage.destroy());
  }, { once: true });

  void load();
  return {
    getChange: () => selectedTierId === savedTierId ? undefined : selectedTierId,
    scheduleChange,
    hasStageAtOrAfter(endsAt: string) {
      return currentSchedule().some(({ starts_at }) => Date.parse(starts_at) >= Date.parse(endsAt));
    },
    needsScheduleFix(endsAt: string | null) {
      const stages = [...stageEditors.values()];
      const expired = stages.find((stage) => stage.isDateExpired());
      if (expired) {
        expired.reveal(FUTURE_DATE_ERROR);
        return true;
      }
      const conflict = endsAt && stages.find(({ value }) => Date.parse(value().starts_at) >= Date.parse(endsAt));
      if (conflict) {
        conflict.reveal(endConflict);
        return true;
      }
      if (rejectedBindings.size) {
        const bindings = changedBindings();
        const unchanged = [...rejectedBindings].every(([field, id]) => bindings.get(field) === id);
        if (unchanged || (bindings.size > 0 && input.disabled) || [...bindings.values()].some((id) => !isOpenTier(id))) {
          showScheduleError(unavailableTier);
          return true;
        }
      }
      scheduleError.textContent = '';
      return false;
    },
    rejectSchedule(refreshTiers: boolean) {
      if (refreshTiers) {
        rejectedBindings = changedBindings();
        showScheduleError(unavailableTier);
        void load();
      } else {
        showScheduleError('Проверьте даты и время этапов');
      }
    },
    hasScheduleChanges: () => hasUnfinishedStages() || scheduleChange() !== undefined,
    finishStageBeforeSaving() {
      const unfinished = [...stageEditors.values()].find((stage) => stage.unfinished());
      unfinished?.reveal();
      return !!unfinished;
    },
    needsSelection() {
      if (selectedTierId !== rejectedTierId) {
        return false;
      }
      root.scrollIntoView({ block: 'nearest' });
      return true;
    },
    rejectTier(tierId: string) {
      rejectedTierId = tierId;
      renderTierError();
      root.scrollIntoView({ block: 'nearest' });
      void load();
    },
    markSaved() {
      rejectedBindings.clear();
      savedSchedule = currentSchedule();
      stageEditors.forEach((stage) => stage.markSaved());
      if (selectedTierId !== savedTierId) {
        savedTierId = selectedTierId;
      }
      syncActiveStage();
    },
  };

  function renderTierError(): void {
    const rejected = selectedTierId === rejectedTierId;
    resetInitial.hidden = !rejected || !activeStage;
    input.setAttribute('aria-invalid', String(rejected && !activeStage));
    error.textContent = !rejected ? '' : activeStage
      ? 'Выбранный уровень для начального доступа недоступен. Отмените эту правку'
      : 'Этот уровень больше недоступен. Выберите другой вариант';
  }

  function renderTier(tierId: string | null, label: Element, amount: Element, badge: HTMLElement): void {
    const tier = tiers.find(({ id }) => id === tierId);
    label.textContent = tier ? `«${tier.name}» и выше` : tierId ? savedLabel : publicLabel;
    amount.textContent = tier ? formatMoney(tier.price_minor, tier.currency) : '';
    badge.hidden = tier?.status !== 'archived';
  }

  function renderCurrent(tierId: string | null): void {
    renderTier(tierId, value, price, archived);
  }

  function renderOptions(): void {
    select?.destroy();
    const active = activeStage?.value();
    const shownId = active ? active.min_tier_id : selectedTierId;
    const savedId = active ? savedSchedule.find(({ starts_at }) => starts_at === active.starts_at)?.min_tier_id : savedTierId;
    renderCurrent(shownId);
    renderTierError();
    if (input.disabled) {
      return;
    }

    renderTierOptions(list, input.id, shownId, savedId, (id, tier) =>
      (id === savedId || tier?.status === 'open') && (Boolean(active) || id !== rejectedTierId));
    select = new Select(root);
  }

  function renderTierOptions(
    targetList: HTMLElement, inputId: string, shownId: string | null, savedId: string | null | undefined,
    canChoose: (id: string, tier?: SubscriptionTier) => boolean,
  ): void {
    targetList.replaceChildren();
    const addOption = (id: string | null, label: string, tier?: SubscriptionTier) => {
      const option = document.createElement('li');
      option.id = `${inputId}-option-${targetList.children.length}`;
      option.className = 'select__option';
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', String(id === shownId));
      if (id && !canChoose(id, tier)) {
        option.setAttribute('aria-disabled', 'true');
      }
      option.dataset.value = id ?? '';
      option.dataset.tierId = id ?? '';
      const name = document.createElement('span');
      name.className = 'post-access__option-name';
      name.textContent = label;
      option.append(name);
      if (tier) {
        const detail = document.createElement('span');
        detail.className = 'post-access__tier-detail';
        detail.append(formatMoney(tier.price_minor, tier.currency));
        if (tier.status === 'archived') {
          option.classList.add('post-access__option_archived');
          const badge = document.createElement('span');
          badge.textContent = 'В архиве';
          detail.append(badge);
        }
        option.append(detail);
      }
      targetList.append(option);
    };
    addOption(null, publicLabel);
    if (tiers.length || savedId || shownId) {
      const caption = document.createElement('li');
      caption.className = 'post-access__option-caption';
      caption.setAttribute('role', 'presentation');
      caption.textContent = 'Выбранный уровень и выше';
      targetList.append(caption);
    }
    tiers.forEach((tier) => addOption(tier.id, tier.name, tier));
    for (const id of new Set([savedId, shownId])) {
      if (id && !tiers.some((tier) => tier.id === id)) {
        addOption(id, savedLabel);
      }
    }
  }

  async function load(): Promise<void> {
    select?.destroy();
    select = undefined;
    input.disabled = true;
    stageEditors.forEach((stage) => stage.refresh());
    retry.hidden = true;
    root.setAttribute('aria-busy', 'true');
    status.classList.add('skeleton-status');
    status.textContent = 'Загружаем уровни…';
    let errorMessage = '';
    try {
      const response = await runSessionRequest(context, () => getMyTiers(signal));
      if (!response || signal.aborted || !isSessionCurrent(context)) {
        return;
      }
      tiers = response.items;
      input.disabled = false;
      stageEditors.forEach((stage) => stage.refresh());
      renderOptions();
    } catch {
      if (!signal.aborted && isSessionCurrent(context)) {
        errorMessage = 'Не удалось загрузить уровни подписки';
      }
    } finally {
      root.removeAttribute('aria-busy');
      status.textContent = errorMessage;
      status.classList.remove('skeleton-status');
      retry.hidden = !errorMessage;
    }
  }
}
