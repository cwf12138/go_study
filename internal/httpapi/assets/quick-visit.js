(() => {
  'use strict';

  const dialog = document.createElement('dialog');
  dialog.id = 'quick-visit-dialog';
  dialog.setAttribute('aria-labelledby', 'quick-visit-title');
  dialog.innerHTML = `
    <header><h3 id="quick-visit-title">当前位置打卡</h3><button type="button" class="icon-button" data-quick-close aria-label="关闭当前位置打卡">×</button></header>
    <form>
      <p data-quick-status role="status" aria-live="polite"></p>
      <div data-quick-place hidden><strong data-quick-name></strong><p data-quick-address></p>
        <a data-quick-map target="_blank" rel="noopener noreferrer">在高德查看 ↗</a>
        <details><summary>修改名称</summary><label>地点名称<input name="place" maxlength="100" autocomplete="off"></label></details></div>
      <footer><button type="button" data-quick-manual class="trail-text-action">改为补记</button><button type="button" data-quick-retry class="quiet" hidden>重新定位</button><button type="submit" class="primary" hidden>保存打卡</button></footer>
    </form>`;
  document.body.append(dialog);
  const $ = selector => dialog.querySelector(selector);
  const form = $('form'), name = form.elements.place, message = $('[data-quick-status]');
  const details = $('[data-quick-place]'), submit = $('[type=submit]'), retry = $('[data-quick-retry]');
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
      current.position = position;
      name.value = Array.from(position.name || (!current.mall && position.address) || '').slice(0,100).join('');
      $('[data-quick-name]').textContent = name.value || '当前位置';
      $('[data-quick-address]').textContent = position.address===name.value ? '' : position.address || (position.accuracy>0 ? `定位精度约 ${Math.round(position.accuracy)} 米` : '');
      $('[data-quick-map]').href = 'https://uri.amap.com/marker?' + new URLSearchParams({
        position:`${lng},${lat}`,coordinate:coordinate==='gcj02'?'gaode':'wgs84',name:name.value || '打卡位置',src:'Daynest',callnative:'1'
      });
      message.textContent = '';
      $('[data-quick-manual]').hidden = true;
      details.hidden = submit.hidden = false;
      submit.focus();
    } catch (error) {
      if (active !== current || !dialog.open) return;
      message.textContent = error.message || '暂时无法定位，可手动补记。';
      retry.hidden = false;
    } finally { current.locating = false; }
  }

  window.DaynestQuickVisit = {
    open(options) {
      if (dialog.open) return;
      const current = active = {...options};
      form.reset();
      details.querySelector('details').open = false;
      for (const field of form.elements) field.disabled = false;
      name.placeholder = current.mall ? '商场名称' : '地点名称';
      dialog.showModal();
      locate(current);
    }
  };

  retry.addEventListener('click', () => { if (active) locate(active); });
  name.addEventListener('input',()=>{ $('[data-quick-name]').textContent=name.value.trim() || '当前位置'; });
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
    for (const field of form.elements) field.disabled = true;
    message.textContent = '正在保存…';
    try {
      await current.save(title,current.position);
      if (active === current) dialog.close();
    } catch (error) {
      if (active === current) message.textContent = error.message || '保存失败，请重试。';
    } finally {
      current.busy = false;
      if (active === current || !dialog.open) for (const field of form.elements) field.disabled = false;
    }
  });
})();
