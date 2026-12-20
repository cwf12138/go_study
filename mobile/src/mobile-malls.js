import { dayKey } from './mobile-commute-core.js';
import { createMallStore, filterMalls, groupsForVisits, mallMapURL, visitDetails, visitInput } from './mobile-malls-core.js';
import { bindMallMapLink, createMallLocation } from './mobile-mall-map.js';
import { createMallPhotos, createMallPhotoViewer, mallPhotoTiles, mallPhotoURLs, visitPhotos } from './mobile-mall-photos.js';

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

export function installMobileMalls(maps) {
  document.addEventListener('DOMContentLoaded', () => {
    const slot = document.getElementById('trail-mall-slot');
    if (!slot) return;
    const icon = name => window.DaynestIcons?.create(name) || document.createTextNode('');
    const iconMarkup = name => window.DaynestIcons?.markup(name) || '';
    const store = createMallStore(window.indexedDB);
    slot.innerHTML = `<h3 class="trail-record-title">到访记录</h3><button type="button" class="trail-reset" hidden>重置</button><details class="trail-place-filter" hidden><summary>${iconMarkup('list-filter')}<span class="trail-filter-caption">筛选记录</span></summary>
      <div class="trail-places-controls">
        <input type="search" data-mall-search aria-label="搜索商场" placeholder="搜索商场" maxlength="140">
        <select data-mall-sort aria-label="商场排序"><option value="recent">最近到访</option><option value="visits">到访次数</option><option value="rating">平均评分</option></select>
      </div><button type="button" class="quiet mall-photo-filter" data-mall-photo-filter aria-pressed="false">只看有照片</button>
    </details><p class="mall-status" data-mall-status role="status"></p><button type="button" class="quiet" data-mall-retry hidden>重新加载</button>
    <div class="mall-list" data-mall-list></div>`;

    const dialog = document.createElement('dialog');
    dialog.id = 'mall-dialog';
    dialog.className = 'mall-dialog';
    dialog.setAttribute('aria-labelledby', 'mall-title');
    dialog.innerHTML = `
      <header><h2 id="mall-title" data-mall-form-title>补记商场</h2><button type="button" data-mall-close aria-label="关闭商场表单">${iconMarkup('x')}</button></header>
      <div class="mall-body">
        <form class="mall-form">
          <fieldset>
            <label>商场名称<input name="mallName" maxlength="200" required placeholder="例如：万象城" autocomplete="off"></label>
            <div class="mall-suggestions" data-mall-suggestions role="group" aria-label="匹配以前记录过的商场" hidden></div>
            <label>到访日期<input name="day" type="date" required></label>
            <label>备注<textarea name="notes" rows="2" maxlength="1000"></textarea></label>
            <details data-mall-extra>
              <summary>城市与评分</summary>
              <div class="mall-extra-fields">
                <label>城市（选填）<input name="city" maxlength="80" placeholder="例如：杭州" autocomplete="off"></label>
                <label>评分<select name="rating"><option value="">未评分</option><option value="5">5 分</option><option value="4">4 分</option><option value="3">3 分</option><option value="2">2 分</option><option value="1">1 分</option></select></label>
              </div>
            </details>
            <details data-mall-map-options><summary>地图位置</summary>
            <div class="mall-location-actions">
              <button type="button" class="quiet" data-mall-find>联网查位置</button>
              <button type="button" class="quiet" data-mall-map-toggle>高德选点</button>
            </div>
            <div class="mall-location-summary"><span data-mall-location-value></span><button type="button" class="text-button" data-mall-clear-location hidden>清除位置</button></div>
            <p class="mall-status" data-mall-location-status role="status"></p>
            <div class="mall-place-results" data-mall-results hidden></div>
            <a class="mall-amap-link" data-mall-open-amap rel="noreferrer" hidden>在高德查看</a>
            </details>
            <details class="mall-photo-panel"><summary>到访照片 <span data-mall-photo-count>0/3</span></summary>
              <input type="file" accept="image/*" data-mall-photo-input multiple hidden>
              <div class="mall-photo-actions">
                <button type="button" class="quiet" data-mall-photo-add>从手机选照片</button>
                <button type="button" class="quiet" data-mall-photo-find>联网找图</button>
              </div>

              <p class="mall-status" data-mall-photo-status role="status"></p>
              <div data-mall-photo-gallery></div>
            </details>
            <p class="mall-status" data-mall-editor-status role="status"></p>
            <div class="mall-form-actions">
              <button class="primary" type="submit" data-mall-save>记一次到访</button>
            </div>
          </fieldset>
        </form>
        <p class="mall-storage">仅存本机 · 联网查询使用名称和城市 ·  <a href="https://www.openstreetmap.org/copyright" rel="noreferrer">© OpenStreetMap</a>。</p>
      </div>`;
    document.body.append(dialog);

    const $ = selector => dialog.querySelector(selector) || slot.querySelector(selector);
    const form = $('.mall-form'), fields = form.querySelector('fieldset');
    const { mallName, city, day, rating, notes } = form.elements;
    const search = $('[data-mall-search]'), sort = $('[data-mall-sort]');
    const photoFilter = $('[data-mall-photo-filter]'), filter = slot.querySelector('.trail-place-filter');
    const reset = slot.querySelector('.trail-reset');
    const list = $('[data-mall-list]'), suggestions = $('[data-mall-suggestions]'), status = $('[data-mall-status]');
    const viewer = createMallPhotoViewer(dialog);
    const listPhotos = mallPhotoURLs();
    let owner, rows = [], groups = [], busy = false, ready = false, editing = null, photosOnly = false;
    const location = createMallLocation(form, mallName, city, maps, place => {
      if (place.source === 'map') return;
      mallName.value = place.name;
      const cityKey = text => text.trim().replace(/市$/u, '');
      if (place.city && cityKey(city.value) !== cityKey(place.city)) city.value = place.city;
    }, place => {
      photos.placeChanged();
      if (place.source === 'photon') photos.lookupPhoto(true);
    });
    const photos = createMallPhotos(form, mallName, city, viewer.show, syncFormState);

    function syncFormState() {
      location.disable(busy || !ready || photos.processing);
    }

    function account() {
      const value = window.DaynestAccount?.current?.();
      if (!value || window.DaynestHTTP?.authExpired?.()) return null;
      return { key: JSON.stringify([value.server, value.userID]), session: value.sessionID };
    }
    function isCurrent(snapshot) {
      const active = account();
      return owner === snapshot && active?.key === snapshot.key && active.session === snapshot.session;
    }
    function say(message, error = false) {
      const target = dialog.open ? $('[data-mall-editor-status]') : status;
      target.textContent = message;
      target.dataset.error = String(error);
    }
    function paintSuggestions() {
      const matches = mallName.value.trim() ? filterMalls(groups, mallName.value).slice(0, 4) : [];
      suggestions.replaceChildren();
      suggestions.hidden = !matches.length;
      for (const group of matches) {
        const item = element('button', group.city ? `${group.name} · ${group.city}` : group.name);
        item.type = 'button';
        item.addEventListener('click', () => {
          mallName.value = group.name;
          city.value = group.city;
          location.reset(group.place);
          photos.placeChanged();
          if (group.place) photos.lookupPhoto(true);
          if (group.city) $('[data-mall-extra]').open = true;
          suggestions.hidden = true;
        });
        suggestions.append(item);
      }
    }

    function paintList() {
      const open = new Set([...list.querySelectorAll('details[open]')].map(node => node.dataset.key));
      const visibleGroups = photosOnly ? groups.filter(group => group.visits.some(visit => visitPhotos(visit).length)) : groups;
      const hub=slot.closest('.atlas-book[data-page="mall"]');
      const detail=hub?.dataset.visit && groups.find(group=>group.visits.some(v=>v.id===hub.dataset.visit));
      slot.classList.toggle('single-place',!!detail);
      if(detail)open.add(detail.key);
      const matches = detail?[detail]:filterMalls(visibleGroups, search.value, sort.value);
      const active = ready && groups.length && (photosOnly || search.value.trim() || sort.value!=='recent');
      reset.hidden = !active;
      filter.querySelector('.trail-filter-caption').textContent = active ? `已筛选 ${matches.length}` : '筛选记录';
      listPhotos.release();
      list.replaceChildren();
      if (!ready) return;
      document.dispatchEvent(new CustomEvent('daynest:footprint-summary', {detail:{kind:'mall',places:groups.length,visits:rows.length}}));
      if (!matches.length) {
        if (groups.length) list.append(element('p', '没有找到符合筛选条件的到访。', 'mall-empty'));
        else {
          const empty = element('div', '', 'trail-empty mall-empty'), mark = element('span', '', 'trail-empty-mark');
          mark.append(icon('shopping-bag'));
          empty.append(mark, element('strong','还没有商场足迹'));
          list.append(empty);
        }
        return;
      }
      for (const group of matches) {
        const card = element('details', '', 'mall-list-item');
        card.dataset.key = group.key;
        card.open = open.has(group.key);
        const title = element('summary'), info = element('span', '', 'mall-list-name');
        const attached = group.visits.some(visit => visitPhotos(visit).length);
        const displayName = window.DaynestQuickVisit?.displayTitle(group.name) ?? group.name;
        const meta = element('small', [group.city, group.latest].filter(Boolean).join(' · '));
        if (attached) { meta.title = '有照片'; meta.append(icon('camera')); }
        info.append(element('strong', displayName), meta);
        const mark = element('span', '', 'trail-place-mark'), count = element('span', '', 'mall-list-count trail-place-count');
        mark.append(icon('shopping-bag'));
        count.append(element('span', `${group.visits.length} 次`));
        if (group.ratings) {
          const rating = element('span', '', 'mall-list-rating');
          rating.append(icon('star'), document.createTextNode(group.averageRating.toFixed(1)));
          count.prepend(rating);
        }
        count.append(icon('chevron-right'));
        title.append(mark, info, count);
        card.append(title);
        const link = mallMapURL(group.place);
        if (link) {
          const address = element('div', '', 'mall-list-address'), anchor = element('a', '在高德查看', 'trail-action');
          if(group.place.address)address.append(element('span', group.place.address));
          anchor.prepend(icon('external-link'));
          anchor.href = link;
          anchor.rel = 'noreferrer';
          bindMallMapLink(anchor, maps, () => group.place, message => say(message, true));
          address.append(anchor);
          card.append(address);
        }
        if(detail){
          const repeat=element('button','再记一次','trail-action');
          repeat.type='button';
          repeat.prepend(icon('plus'));
          repeat.onclick=()=>startManual(group);
          const bar=element('div','','trail-place-actions');
          const map=card.querySelector('.mall-list-address a');
          if(map)bar.append(map);
          bar.append(repeat);
          card.append(bar);
        }
        const dates = element('ul', '', 'mall-list-dates');
        for (const visit of group.visits) {
          const attachments = visitPhotos(visit);
          if (photosOnly && !attachments.length) continue;
          const row = element('li', '', 'trail-visit-row'), copy = element('div', '', 'mall-visit-summary');
          const when = element('time', visit.day);
          row.dataset.mallVisit = visit.id;
          row.tabIndex = -1;
          when.dateTime = visit.day;
          copy.append(when);
          if (visit.rating) copy.append(element('span', ` · ${visit.rating} 分`));
          if (visit.notes) copy.append(element('small', visit.notes, 'mall-visit-note'));
          const actions = element('button', '', 'trail-action trail-action-more');
          actions.type = 'button';
          actions.dataset.mallVisitMore = '';
          actions.disabled = busy;
          actions.setAttribute('aria-haspopup', 'dialog');
          actions.setAttribute('aria-label', `${visit.day} 到访的更多操作`);
          actions.append(icon('ellipsis'));
          actions.addEventListener('click',()=>window.DaynestVisitActions.open(displayName, {
            edit:()=>startEdit(visit), delete:()=>removeVisit(visit)
          }));
          const tools=element('div','','visit-tools'), edit=element('button','');
          edit.type='button';edit.title='编辑记录';edit.setAttribute('aria-label','编辑记录');
          edit.append(icon('pencil'));edit.disabled=busy;edit.onclick=()=>startEdit(visit);
          tools.append(edit,actions);
          row.append(copy,tools);
          if (attachments.length) row.append(mallPhotoTiles(attachments, listPhotos, viewer.show));
          dates.append(row);
        }
        card.append(dates);
        list.append(card);
      }
    }
    let publishedRows;
    function publishVisits(failed = false) {
      if (!failed && publishedRows === rows) return;
      publishedRows = rows;
      const visits = rows.map(({id,name,city,day,mallKey,place})=>({id,name,city,day,mallKey,place}));
      document.dispatchEvent(new CustomEvent('daynest:footprint-local',{detail:{visits,failed}}));
    }
    function update() {
      groups = groupsForVisits(rows);
      filter.hidden = !groups.length;
      fields.disabled = busy || !ready;
      syncFormState();
      paintList();
      if (ready) publishVisits();
    }
    async function removeVisit(visit) {
      if (!owner || busy || !window.confirm(`删除 ${visit.day} 到访「${visit.name}」的记录和照片？`)) return;
      const snapshot = owner;
      busy = true;
      update();
      try {
        await store.remove(snapshot.key, visit);
        if (!isCurrent(snapshot)) return;
        rows = rows.filter(row => row.id !== visit.id);
        if (editing?.id === visit.id) resetForm();
        say('已删除这次到访。');
      } catch (error) {
        if (isCurrent(snapshot)) say(error.message || '删除失败，请重试。', true);
      } finally {
        if (isCurrent(snapshot)) { busy = false; update(); }
      }
    }
    function resetForm() {
      form.reset();
      editing = null;
      $('[data-mall-form-title]').textContent = '补记商场';
      $('[data-mall-save]').textContent = '保存到访';
      day.value = day.max = dayKey(new Date());
      $('[data-mall-extra]').open = false;
      $('[data-mall-map-options]').open = $('.mall-photo-panel').open = false;
      $('[data-mall-editor-status]').textContent = '';
      suggestions.replaceChildren();
      suggestions.hidden = true;
      location.reset();
      photos.reset();
    }
    function startEdit(visit) {
      if (busy || !ready) return;
      resetForm();
      editing = visit;
      mallName.value = visit.name;
      city.value = visit.city;
      day.value = visit.day;
      rating.value = visit.rating ? String(visit.rating) : '';
      notes.value = visit.notes || '';
      $('[data-mall-form-title]').textContent = '编辑商场到访';
      $('[data-mall-save]').textContent = '保存修改';
      location.reset(visit.place || null);
      photos.reset(visitPhotos(visit));
      $('[data-mall-extra]').open=true;
      initial=signature();
      dialog.showModal();
      $('.mall-body').scrollTop = 0;
    }
    async function loadMalls() {
      if (owner && isCurrent(owner) && (ready || busy)) return;
      owner = account();
      if (!owner) return;
      const snapshot = owner;
      rows = [];
      ready = false;
      busy = true;
      search.value = '';
      sort.value = 'recent';
      photosOnly = false;
      photoFilter.setAttribute('aria-pressed', 'false');
      resetForm();
      update();
      $('[data-mall-retry]').hidden = true;
      say('正在读取本机记录…');
      try {
        const records = await store.list(snapshot.key);
        if (!isCurrent(snapshot)) return;
        rows = records;
        ready = true;
        say('');
      } catch (_) {
        if (isCurrent(snapshot)) { say('读取记录失败。', true); $('[data-mall-retry]').hidden=false; publishVisits(true); }
      } finally {
        if (isCurrent(snapshot)) { busy = false; update(); }
      }
    }
    function startManual(group) {
      if (dialog.open || !ready || busy) return;
      resetForm();
      if(group){
        mallName.value=group.name;
        city.value=group.city||'';
        location.reset(group.place||null);
      }
      initial=signature();
      dialog.showModal();
      $('.mall-body').scrollTop = 0;
    }
    $('[data-mall-retry]').addEventListener('click',loadMalls);
    document.addEventListener('daynest:footprint-tab',event=>{if(event.detail!=='checkin')loadMalls();});
    document.getElementById('panel-timeline').addEventListener('click',event=>{
      const button = event.target.closest('[data-trail-mall-visit]');
      if (!button) return;
      say('');
      document.getElementById('mall-open').click();
      search.value = '';
      photosOnly = false;
      photoFilter.setAttribute('aria-pressed','false');
      paintList();
      const visit = list.querySelector(`[data-mall-visit="${CSS.escape(button.dataset.trailMallVisit)}"]`);
      if (!visit) return;
      visit.closest('details').open = true;
      if(!slot.classList.contains('single-place')||visit.previousElementSibling)visit.scrollIntoView({block:'nearest'});
      visit.focus({preventScroll:true});
    });
    document.addEventListener('daynest:footprint-action', event => {
      if (event.detail.kind!=='mall') return;
      const snapshot = owner;
      if (!snapshot || busy || !ready) {
        if (!event.detail.accept) window.DaynestUI?.notify('商场记录暂不可用，请稍后重试。');
        return;
      }
      if (event.detail.action==='manual') { startManual(); return; }
      (event.detail.accept || window.DaynestQuickVisit.open)({
        mall:true,
        manual:()=>{if(isCurrent(snapshot))startManual();},
        async save(name, position) {
          if (!isCurrent(snapshot)) throw Error('登录状态已变化，请重新打卡。');
          const today = dayKey(new Date());
          const visit = visitInput(name, Array.from(position.city||'').slice(0,40).join(''), today, today);
          const place = {name:visit.name,city:visit.city,address:position.address||'',lat:position.lat,lng:position.lng,
            coordinateSystem:position.coordinate,source:'map',osm:''};
          busy = true;
          update();
          try {
            const result = await store.add(snapshot.key, visit, visitDetails({place}));
            if (!isCurrent(snapshot)) return;
            rows = [...rows.filter(row=>row.id!==result.visit.id),result.visit];
            if (!event.detail.instant) window.DaynestUI?.notify(result.added ? '商场足迹已保存到本机。' : '今天已经记过这家商场了。');
            say('');
            update();
            for (const card of list.querySelectorAll('[data-key]')) if (card.dataset.key===result.visit.mallKey) card.open=true;
            return {id:result.visit.id,title:result.visit.name,duplicate:!result.added,edit:()=>{if(isCurrent(snapshot)) startEdit(result.visit);}};
          } finally {
            if(isCurrent(snapshot)){busy=false;update();}
          }
        }
      });
    });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!owner || busy || !ready || location.searching || photos.processing) return;
      const snapshot = owner;
      let visit, details;
      const today = dayKey(new Date());
      try {
        visit = visitInput(mallName.value, city.value, day.value, today);
        const place = location.place?.source === 'map' ? {...location.place, name:visit.name, city:visit.city} : location.place;
        details = visitDetails({ rating: rating.value, notes: notes.value, place, photos: photos.photos });
      }
      catch (error) { say(error.message, true); return; }
      busy = true;
      update();
      try {
        const result = editing
          ? { visit: await store.update(snapshot.key, editing, visit, details), edited: true }
          : await store.add(snapshot.key, visit, details);
        if (!isCurrent(snapshot)) return;
        rows = [...rows.filter(row => row.id !== result.visit.id), result.visit];
        if (result.added || result.edited) {
          const hub=slot.closest('.atlas-book[data-page="mall"]');
          if(hub)hub.dataset.visit=result.visit.id;
          dialog.close();
        }
        if(result.added || result.edited) {
          say('');
          window.DaynestUI?.notify(result.edited?'已保存修改':'已保存到本机');
        } else say('该商场当天已有记录。',true);
      } catch (error) {
        if (isCurrent(snapshot)) say(error.message || '写入本机失败，请重试。', true);
      } finally {
        if (isCurrent(snapshot)) { busy = false; update(); }
      }
    });
    let initial;
    const signature=()=>JSON.stringify([mallName.value,city.value,day.value,rating.value,notes.value,location.place,photos.photos.map(p=>p.id)]);
    const canClose=()=>!busy&&(initial===signature()||window.confirm('放弃未保存的修改？'));
    $('[data-mall-close]').addEventListener('click', () => { if (canClose()) dialog.close(); });
    dialog.addEventListener('cancel', event=>{if(!canClose())event.preventDefault();});
    dialog.addEventListener('close', () => {
      if (dialog.open) return;
      viewer.close();
      resetForm();
    });
    for (const event of ['daynest:account-leaving', 'daynest:auth-expired']) {
      document.addEventListener(event, () => {
        owner = null;
        rows = groups = [];
        ready = busy = false;
        if (dialog.open) dialog.close();
        viewer.close(); resetForm(); update(); say('');
        filter.open=false;
      });
    }
    mallName.addEventListener('input', paintSuggestions);
    photoFilter.addEventListener('click', () => {
      photosOnly = !photosOnly;
      photoFilter.setAttribute('aria-pressed', String(photosOnly));
      paintList();
    });
    search.addEventListener('input', paintList);
    reset.addEventListener('click', () => {
      search.value = '';
      sort.value = 'recent';
      photosOnly = false;
      photoFilter.setAttribute('aria-pressed','false');
      paintList();
      filter.querySelector('summary').focus();
    });
    sort.addEventListener('change', paintList);
  }, { once: true });
}
