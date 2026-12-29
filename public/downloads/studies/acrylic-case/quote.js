const model = document.querySelector('#model');
const depth = document.querySelector('#depth');
const status = document.querySelector('#status');
const items = document.querySelector('#items');
const labels = {
  body: '本体',
  lid: '蓋',
  base: '脚部',
  left: '左',
  right: '右',
  front: '前',
  rear: '後',
  acrylic: 'アクリル板',
  hardware: '購入金具',
  rail_pcb: 'レール・基板関連',
  rubber: 'ゴム脚',
};
const sizes = (values) => values.map((n) => Number(n.toFixed(2))).join(' × ') + ' mm';
function append(parent, tag, text) {
  const child = document.createElement(tag);
  child.textContent = text;
  parent.append(child);
  return child;
}

function render({ cases, parts, assumptions }) {
  const { totals, quantities, other } = cases[model.value][depth.value];
  items.replaceChildren();
  status.textContent =
    model.value +
    ' / ' +
    depth.value +
    ' mm　仮分割案A・外注 ' +
    totals.pa12 +
    '個・自宅 ' +
    totals.home +
    '個';
  for (const group of ['pa12', 'home']) {
    append(items, 'h2', (group === 'pa12' ? 'PA12外注候補' : '自宅造形候補') + '　' + totals[group] + '個');
    if (!totals[group]) continue;
    append(items, 'p', assumptions[group]);
    for (const [id, row] of Object.entries(quantities)) {
      const part = parts[id];
      if (part.group !== group) continue;
      const card = append(items, 'article', '');
      const info = append(card, 'div', '');
      const layers = Object.entries(row.layers)
        .map(([layer, qty]) => labels[layer] + qty)
        .join('・');
      append(info, 'strong', part.label + '　' + row.qty + '個（' + layers + '）');
      append(info, 'small', id + '　' + sizes(part.size_mm) + '　' + part.volume_mm3.toFixed(2) + ' mm³');
      if (row.units) {
        const locations = row.units.map(
          (u) =>
            labels[u.face.split('/')[1]] +
            '（' +
            u.span_mm.map((n) => Number(n.toFixed(2))).join('〜') +
            ' mm）',
        );
        append(info, 'small', '元の帯の区間（左右はY、前後はX） ' + locations.join('・'));
      }
      for (const hole of part.openings_mm) append(info, 'small', '穴の外接寸法 ' + sizes(hole));
      const link = append(card, 'a', 'STLを保存');
      link.href = part.file;
      link.download = part.file;
      link.setAttribute('aria-label', part.label + ' ' + id + ' のSTLを保存');
    }
  }
  const details = append(items, 'details', '');
  append(details, 'summary', '3DPの対象外（軸はねじ1本として計上）');
  for (const [key, rows] of Object.entries(other)) {
    append(details, 'h3', labels[key]);
    for (const [label, qty] of Object.entries(rows)) append(details, 'div', label + ' × ' + qty);
  }
}
try {
  const response = await fetch('manifest.json');
  if (!response.ok) throw new Error('manifest');
  const data = await response.json();
  for (const id of Object.keys(data.cases)) model.add(new Option(id, id));
  for (const select of [model, depth]) {
    select.disabled = false;
    select.addEventListener('change', () => render(data));
  }
  render(data);
} catch {
  status.textContent = '明細を表示できません。再読み込みするか、上のJSONを保存してください。';
}
