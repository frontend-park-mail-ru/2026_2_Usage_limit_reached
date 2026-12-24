import { Select } from '@/components/select/select.ts';
import { getMyTiers } from '@/modules/api/tiers.ts';
import type { SubscriptionTier } from '@/modules/api/tiers.ts';
import type { Post, PostAccessStage } from '@/modules/api/posts.types.ts';
import { isSessionCurrent, runSessionRequest } from '@/modules/auth/auth.actions.ts';
import type { SessionContext } from '@/modules/auth/auth.types.ts';
import { requireElement } from '@/utils/helpers/dom.ts';
import { formatMoney } from '@/utils/helpers/money.ts';
import { toLocalMinute } from './postDate.ts';

/** Подключает выбор минимального уровня подписки. */
export function bindPostAccess(form: HTMLFormElement, post: Post | null, context: SessionContext, signal: AbortSignal) {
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
  const stageEditors = new Map<HTMLDetailsElement, {
    refresh: () => void;
    value: () => PostAccessStage;
    keepVisible: () => boolean;
    setTier: (tierId: string | null) => void;
    unfinished: () => boolean;
    reveal: () => void;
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
    const tierInput = requireElement<HTMLSelectElement>(row, 'select');
    const time = requireElement<HTMLTimeElement>(row, 'time');
    const title = requireElement(row, '[data-stage-tier]');
    const stagePrice = requireElement(row, '[data-tier-price]');
    const stageArchived = requireElement<HTMLElement>(row, '[data-tier-archived]');
    const dateError = requireElement(row, '[data-stage-date-error]');
    const originalTime = initial ? toLocalMinute(new Date(initial.starts_at)) : '';
    let start = initial?.starts_at ?? '';
    let tierId = initial?.min_tier_id ?? null;
    let edited = false;
    const keepsStageBinding = (id: string, date: string) => keepsBinding(id, date) && (
      (id === tierId && date === start) || (id === initial?.min_tier_id && date === initial.starts_at)
    );
    if (originalTime) {
      [date.value, clock.value] = originalTime.split('T');
    }
    function updateTitle(): void {
      time.dateTime = start;
      time.textContent = start ? `${stageDate.format(new Date(start))}, ${stageTime.format(new Date(start))}` : 'Новое изменение';
      renderTier(tierId, title, stagePrice, stageArchived);
    }
    function refresh(): void {
      const selected = tierInput.selectedIndex < 0 ? tierId ?? '' : tierInput.value;
      const options = tiers.filter(({ id, status }) => status === 'open'
        || (id === tierId && keepsBinding(id, start))
        || (id === initial?.min_tier_id && keepsBinding(id, initial.starts_at)))
        .map((tier) => new Option(tierLabel(tier), tier.id));
      if (selected && !options.some(({ value }) => value === selected)) {
        const tier = tiers.find(({ id }) => id === selected);
        options.push(new Option(tier ? tierLabel(tier) : tierInput.selectedOptions[0]?.text ?? savedLabel, selected));
      }
      tierInput.replaceChildren(new Option(publicLabel, ''), ...options);
      tierInput.value = selected;
      updateTitle();
    }
    const enteredTime = () => `${date.value}T${clock.value}`;
    const unfinished = () => !start || enteredTime() !== toLocalMinute(new Date(start)) || (tierInput.value || null) !== tierId;
    stageEditors.set(row, {
      refresh,
      value: () => ({ starts_at: start, min_tier_id: tierId }),
      setTier(nextTierId) {
        const keepDraft = (tierInput.value || null) !== tierId;
        tierId = nextTierId;
        if (!keepDraft && ![...tierInput.options].some(({ value }) => value === (tierId ?? ''))) {
          tierInput.add(new Option(tiers.find(({ id }) => id === tierId)?.name ?? savedLabel, tierId ?? ''));
        }
        if (!keepDraft) {
          tierInput.value = tierId ?? '';
        }
        refresh();
      },
      unfinished,
      keepVisible: () => row.open || unfinished() || ((edited || stageEditors.get(row) !== activeStage)
        && !savedSchedule.some((stage) => stage.starts_at === start && stage.min_tier_id === tierId)),
      reveal() {
        row.hidden = false;
        row.open = true;
        updateTimeline();
        dateError.textContent ||= 'Нажмите «Готово», чтобы применить изменения этапа';
        row.scrollIntoView({ block: 'nearest' });
      },
    });
    refresh();
    row.addEventListener('input', () => { dateError.textContent = ''; });
    row.addEventListener('toggle', updateTimeline, { signal });
    requireElement(row, '[data-stage-done]').addEventListener('click', () => {
      if (!date.reportValidity() || !clock.reportValidity()) {
        return;
      }
      const entered = enteredTime();
      const next = new Date(entered);
      if (!Number.isFinite(+next) || toLocalMinute(next) !== entered) {
        dateError.textContent = 'Этого времени нет в выбранную дату. Укажите другое время';
        return;
      }
      const nextStart = initial && entered === originalTime ? initial.starts_at : next.toISOString();
      const nextTierId = tierInput.value;
      if (nextTierId && !keepsStageBinding(nextTierId, nextStart)
        && !isOpenTier(nextTierId)) {
        dateError.textContent = 'Выберите открытый уровень или «Для всех»';
        return;
      }
      const others = [...stages.querySelectorAll('time')].filter((item) => item !== time);
      if (others.some((item) => Date.parse(item.dateTime) === Date.parse(nextStart))) {
        dateError.textContent = 'На это время уже есть этап. Укажите другое время';
        return;
      }
      edited ||= start !== nextStart || tierId !== (nextTierId || null);
      start = nextStart;
      tierId = nextTierId || null;
      dateError.textContent = '';
      refresh();
      row.open = false;
      const following = others.find((item) => !item.dateTime || Date.parse(item.dateTime) > Date.parse(start));
      stages.insertBefore(row, following?.closest('details') ?? null);
      syncActiveStage();
      (row.hidden ? input : requireElement<HTMLElement>(row, 'summary')).focus();
      form.dispatchEvent(new Event('input', { bubbles: true }));
    });
    requireElement(row, '[data-stage-delete]').addEventListener('click', () => {
      stageEditors.delete(row);
      row.remove();
      syncActiveStage();
      addStage.focus();
      form.dispatchEvent(new Event('input', { bubbles: true }));
    });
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
    if (selectedTierId !== rejectedTierId) {
      renderTierError();
    }
  }, { signal });
  resetInitial.addEventListener('click', () => {
    selectedTierId = savedTierId;
    rejectedTierId = undefined;
    renderOptions();
    input.focus({ preventScroll: true });
    form.dispatchEvent(new Event('input', { bubbles: true }));
  }, { signal });
  retry.addEventListener('click', () => { void load(); }, { signal });
  document.addEventListener('visibilitychange', syncActiveStage, { signal });
  signal.addEventListener('abort', () => {
    select?.destroy();
  }, { once: true });

  void load();
  return {
    getChange: () => selectedTierId === savedTierId ? undefined : selectedTierId,
    scheduleChange,
    needsScheduleFix(endsAt: string | null) {
      if (endsAt && currentSchedule().some(({ starts_at }) => Date.parse(starts_at) >= Date.parse(endsAt))) {
        showScheduleError('Этапы должны начинаться до завершения публикации');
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
      stageEditors.forEach((stage) => stage.refresh());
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

    list.replaceChildren();
    const addOption = (id: string | null, label: string, tier?: SubscriptionTier) => {
      const option = document.createElement('li');
      option.id = `${input.id}-option-${list.children.length}`;
      option.className = 'select__option';
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', String(id === shownId));
      if ((tier?.status === 'archived' && id !== savedId) || (!active && id === rejectedTierId)) {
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
      list.append(option);
    };
    addOption(null, publicLabel);
    if (tiers.length || savedId) {
      const caption = document.createElement('li');
      caption.className = 'post-access__option-caption';
      caption.setAttribute('role', 'presentation');
      caption.textContent = 'Выбранный уровень и выше';
      list.append(caption);
    }
    tiers.forEach((tier) => addOption(tier.id, tier.name, tier));
    if (savedId && !tiers.some(({ id }) => id === savedId)) {
      addOption(savedId, savedLabel);
    }
    select = new Select(root);
  }

  async function load(): Promise<void> {
    select?.destroy();
    select = undefined;
    input.disabled = true;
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
      stageEditors.forEach((stage) => stage.refresh());
      input.disabled = false;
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
