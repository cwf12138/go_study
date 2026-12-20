(() => {
  'use strict';
  const icon = name => window.DaynestIcons?.markup(name) || '';

  const dialog = document.createElement('dialog');
  dialog.id = 'quick-visit-dialog';
  dialog.className = 'mobile-product-sheet';
  dialog.setAttribute('aria-labelledby', 'quick-visit-title');
  dialog.innerHTML = `
    <header><h2 id="quick-visit-title">当前位置打卡</h2><button type="button" class="icon-button" data-quick-close aria-label="关闭当前位置打卡">${icon('x')}</button></header>
    <form>
      <div class="quick-kinds" hidden>
        <button type="button" data-quick-kind="checkin">${icon('map-pin')}景点 / 地标</button>
        <button type="button" data-quick-kind="mall">${icon('shopping-bag')}商场</button>
      </div>
      <p data-quick-storage hidden></p>
      <p data-quick-status role="status" aria-live="polite"></p>
      <div data-quick-place hidden><div class="quick-place-heading"><span class="trail-place-mark">${icon('map-pin')}</span><div><strong data-quick-name></strong><p data-quick-address></p></div></div>
        <div class="quick-place-actions"><a data-quick-map target="_blank" rel="noopener noreferrer">${icon('external-link')}在高德查看</a>
        <button type="button" class="trail-text-action" data-quick-address-lookup hidden>联网查询地址</button></div>
        <p data-quick-provider hidden>查询会将当前位置发送给 Photon（OpenStreetMap 地址服务）。</p>
        <input name="place" aria-label="地点名称" maxlength="100" autocomplete="off"></div>
      <footer><button type="button" data-quick-manual class="trail-text-action">改为补记</button><button type="button" data-quick-retry class="quiet" hidden>重新定位</button><button type="submit" class="primary" hidden>保存打卡</button></footer>
    </form>`;
  document.body.append(dialog);
  const $ = selector => dialog.querySelector(selector);
  const form = $('form'), name = form.elements.place, message = $('[data-quick-status]');
  const details = $('[data-quick-place]'), submit = $('[type=submit]'), retry = $('[data-quick-retry]');
  const lookup = $('[data-quick-address-lookup]'), provider = $('[data-quick-provider]');
  let active;

  function devicePosition() {
    if (window.DaynestCheckinMap?.locate) return window.DaynestCheckinMap.locate();
    if (!navigator.geolocation) return Promise.reject(Error('当前浏览器无法定位，可手动补记。'));
    return new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(
      ({coords}) => resolve({lat:coords.latitude,lng:coords.longitude,accuracy:coords.accuracy,coordinate:'wgs84'}),
      error => reject(Error(error.code===1?'未允许使用当前位置，可手动补记。':'获取位置失败，可重试或手动补记。')),
      {enableHighAccuracy:true,maximumAge:0,timeout:12000}
    ));
  }

  function showPosition(current, position) {
    current.position = position;
    const {lat,lng,coordinate} = position;
    const title = position.name?.trim() || position.address?.trim() || '';
    name.value = Array.from(title).slice(0,100).join('');
    $('[data-quick-name]').textContent = position.city || '当前位置';
    $('[data-quick-address]').textContent = position.address || '';
    $('[data-quick-map]').href = 'https://uri.amap.com/marker?' + new URLSearchParams({
      position:`${lng},${lat}`,coordinate:coordinate==='gcj02'?'gaode':'wgs84',name:name.value || '打卡位置',src:'Daynest',callnative:'1'
    });
    lookup.hidden = provider.hidden = !!position.address || coordinate !== 'wgs84';
    lookup.disabled = false;
    message.textContent = title ? '' : '暂未查到地址。可以填写名称，或先保存这个位置。';
    submit.textContent = title ? '保存打卡' : '仅保存位置';
    $('[data-quick-manual]').hidden = details.hidden = submit.hidden = false;
  }

  async function locate(current) {
    current.locating = true;
    retry.hidden = true;
    $('[data-quick-manual]').hidden = false;
    details.hidden = submit.hidden = true;
    message.textContent = '正在获取当前位置…';
    try {
      const position = await devicePosition();
      if (active !== current || !dialog.open) return;
      const {lat,lng,coordinate} = position;
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat)>90 || Math.abs(lng)>180 || !['wgs84','gcj02'].includes(coordinate)) throw Error('定位结果无效，可重新定位。');
      showPosition(current,position);
      submit.focus();
    } catch (error) {
      if (active !== current || !dialog.open) return;
      message.textContent = error.message || '暂时无法定位，可手动补记。';
      retry.hidden = false;
    } finally { current.locating = false; }
  }

  const kinds = $('.quick-kinds'), storage = $('[data-quick-storage]');
  function paintKind(current) {
    name.placeholder = current.mall ? '商场名称（可稍后填写）' : '地点名称（可稍后填写）';
    kinds.hidden = storage.hidden = !document.getElementById('mall-open');
    storage.textContent = current.mall ? '商场记录仅保存在这台手机上' : '地点记录将同步到当前账号';
    for (const button of kinds.children) button.setAttribute('aria-pressed', String((button.dataset.quickKind==='mall')===current.mall));
  }
  kinds.addEventListener('click',event=>{
    const kind = event.target.closest('[data-quick-kind]')?.dataset.quickKind;
    if (!kind || !active || active.busy || active.mall===(kind==='mall')) return;
    const accept = options => {
      Object.assign(active,options);
      paintKind(active);
    };
    document.dispatchEvent(new CustomEvent('daynest:footprint-action',{detail:{kind,accept}}));
    if (active.mall!==(kind==='mall')) storage.textContent='暂时无法切换，请稍后重试。';
  });

  window.DaynestQuickVisit = {
    displayTitle(title) { return title.replace(/^(待命名(?:地点|商场)) · -?\d+\.\d{4}, -?\d+\.\d{4}$/u,'$1'); },
    open(options) {
      if (dialog.open) return;
      const current = active = {...options};
      form.reset();
      for (const field of form.elements) field.disabled = false;
      paintKind(current);
      dialog.showModal();
      locate(current);
    }
  };

  retry.addEventListener('click', () => { if (active) locate(active); });
  name.addEventListener('input',()=>{
    submit.textContent = name.value.trim() ? '保存打卡' : '仅保存位置';
  });
  lookup.addEventListener('click', async () => {
    const current = active, position = current?.position;
    if (position?.coordinate !== 'wgs84' || current.addressRequest || current.busy) return;
    const request = current.addressRequest = new AbortController();
    const timeout = setTimeout(() => request.abort(), 5500);
    const originalName = name.value;
    lookup.disabled = true;
    message.textContent = '正在查询附近地址…';
    try {
      const query = new URLSearchParams({lat:position.lat.toFixed(5),lon:position.lng.toFixed(5),radius:'0.25',limit:'3',lang:'zh'});
      const response = await fetch('https://photon.komoot.io/reverse?'+query,{signal:request.signal,referrerPolicy:'no-referrer'});
      if (!response.ok) throw Error();
      const data = await response.json();
      if (active !== current || !dialog.open || current.busy || request.signal.aborted) return;
      const props = data.features?.map(feature => feature.properties).find(place => place?.street || (place?.name && ['house','other'].includes(place.type)));
      if (!props) throw Error();
      const city = props.city || props.locality || '';
      const street = [props.street, props.housenumber].filter(Boolean).join('');
      showPosition(current,{...position,name:name.value !== originalName ? name.value : props.name || street,
        address:[...new Set([city,props.district,street].filter(Boolean))].join(' ') || props.name,city});
    } catch {
      if (active === current && dialog.open && !current.busy) message.textContent = '暂未查到附近地址。仍可填写名称或保存位置。';
    } finally {
      clearTimeout(timeout);
      if (active === current) { current.addressRequest = null; lookup.disabled = false; }
    }
  });
  $('[data-quick-map]').addEventListener('click', async event => {
    if (!active?.position || !window.DaynestCheckinMap) return;
    event.preventDefault();
    try { await window.DaynestCheckinMap.openPlace(active.position,name.value.trim() || '打卡位置'); }
    catch { message.textContent = '暂时无法打开高德地图。'; }
  });
  $('[data-quick-close]').addEventListener('click', () => { if (!active?.busy) dialog.close(); });
  dialog.addEventListener('cancel', event => { if (active?.busy) event.preventDefault(); });
  function leave() {
    if (active?.locating) window.DaynestCheckinMap?.cancelLocate?.().catch(()=>{});
    active?.addressRequest?.abort();
    active = null;
  }
  dialog.addEventListener('close', () => { if (!dialog.open) leave(); });
  for (const event of ['daynest:account-leaving','daynest:auth-expired']) {
    document.addEventListener(event, () => { leave(); if (dialog.open) dialog.close(); });
  }
  $('[data-quick-manual]').addEventListener('click', () => {
    const current = active;
    if (!current || current.busy) return;
    dialog.close();
    current.manual();
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const current = active;
    if (!current || !current.position || current.busy) return;
    const {lat,lng}=current.position;
    const title=name.value.trim() || `待命名${current.mall?'商场':'地点'} · ${lng.toFixed(4)}, ${lat.toFixed(4)}`;
    current.busy = true;
    current.addressRequest?.abort();
    for (const field of form.elements) field.disabled = true;
    message.textContent = '正在保存…';
    try {
      await current.save(title,current.position);
      if (active === current) {
        document.dispatchEvent(new Event('daynest:visit-saved'));
        dialog.close();
      }
    } catch (error) {
      if (active === current) message.textContent = error.message || '保存失败，请重试。';
    } finally {
      current.busy = false;
      if (active === current || !dialog.open) for (const field of form.elements) field.disabled = false;
    }
  });
})();
