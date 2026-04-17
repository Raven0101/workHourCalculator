const $ = (id) => document.getElementById(id);

function pad2(n) {
  return n < 10 ? `0${n}` : String(n);
}

function monthToYyMm(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
}

function parseYyMm(s) {
  const m = String(s ?? '').trim().match(/^(\d{4})-(\d{1,2})$/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  if (!Number.isFinite(y) || !Number.isFinite(mo) || mo < 1 || mo > 12) return null;
  return { y, mo };
}

function weekdaysInMonth(y, mo) {
  // mo: 1-12
  const first = new Date(y, mo - 1, 1);
  const nextMonth = new Date(y, mo, 1);
  let cnt = 0;
  for (let d = new Date(first); d < nextMonth; d.setDate(d.getDate() + 1)) {
    const day = d.getDay(); // 0 Sun ... 6 Sat
    if (day >= 1 && day <= 5) cnt += 1;
  }
  return cnt;
}

function daysInMonth(y, mo) {
  return new Date(y, mo, 0).getDate(); // mo: 1-12
}

async function fetchLegalWorkdaysFrom53kr(y, mo) {
  const ym = `${y}-${pad2(mo)}`;
  const url = `http://www.53kr.com/holiday.php?year=${encodeURIComponent(ym)}`;
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  if (!data || data.code !== 0) throw new Error(data?.message || 'bad response');

  const overrides = data.holiday || {};
  let workdays = 0;
  const total = daysInMonth(y, mo);
  for (let day = 1; day <= total; day += 1) {
    const d = new Date(y, mo - 1, day);
    const dow = d.getDay(); // 0 Sun .. 6 Sat
    let isWorkday = dow >= 1 && dow <= 5; // default: Mon-Fri

    const key = `${pad2(mo)}-${pad2(day)}`;
    const item = overrides[key];
    if (item && typeof item.holiday === 'boolean') {
      isWorkday = item.holiday === false; // holiday=false => workday (incl. 补班)
    }

    if (isWorkday) workdays += 1;
  }
  return { workdays, overrides };
}

function buildHolidayNote(overrides) {
  const groups = new Map(); // name -> dates[]
  for (const item of Object.values(overrides || {})) {
    if (!item || item.holiday !== true) continue;
    if (typeof item.name !== 'string') continue;
    if (item.name.startsWith('星期')) continue; // skip weekends
    const date = item.date;
    if (typeof date !== 'string' || date.length < 10) continue;
    if (!groups.has(item.name)) groups.set(item.name, []);
    groups.get(item.name).push(date);
  }

  if (groups.size === 0) return '';

  const parts = [];
  for (const [name, dates] of groups.entries()) {
    dates.sort();
    const first = dates[0];
    const last = dates[dates.length - 1];
    parts.push(first === last ? `${name}（${first}）` : `${name}（${first}~${last}）`);
  }
  return `本月法定节假日：${parts.join('，')}`;
}

function toNum(raw) {
  const v = String(raw ?? '').trim().replace(/，/g, ',');
  if (v === '') return 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
}

function fmt(n) {
  return Number.isFinite(n) ? String(Math.round(n * 10000) / 10000) : 'NaN';
}

function calc() {
  const legal = toNum($('legalDays').value);
  const annual = toNum($('annualDays').value);
  const sick = toNum($('sickDays').value);
  const personal = toNum($('personalDays').value);

  const nums = { legal, annual, sick, personal };
  for (const [k, v] of Object.entries(nums)) {
    if (!Number.isFinite(v)) return { ok: false, msg: `输入有误：${k} 不是数字` };
    if (v < 0) return { ok: false, msg: `输入有误：${k} 不能为负数` };
  }

  const denom = legal - annual - personal;
  if (denom === 0) return { ok: false, msg: '分母为 0（法定-年休-事假=0），无法计算' };

  const workHour = (legal - annual - sick - personal) / denom;
  return { ok: true, workHour, denom };
}

function render() {
  const out = $('result');
  const r = calc();
  if (!r.ok) {
    out.textContent = r.msg;
    out.style.color = '#b42318';
    return;
  }
  out.style.color = '#111';
  out.textContent = `本月工时数量：${fmt(r.workHour)}`;
}

let monthReqId = 0;
async function refreshLegalDays() {
  const hint = $('legalHint');
  const holidayNote = $('holidayNote');
  const p = parseYyMm($('month').value);
  if (!p) {
    hint.textContent = '';
    holidayNote.textContent = '';
    holidayNote.style.display = 'none';
    return;
  }

  const reqId = ++monthReqId;
  hint.textContent = '正在从节假日接口计算工作日…';
  holidayNote.textContent = '';
  holidayNote.style.display = 'none';

  try {
    const { workdays, overrides } = await fetchLegalWorkdaysFrom53kr(p.y, p.mo);
    if (reqId !== monthReqId) return;
    $('legalDays').value = String(workdays);
    hint.textContent = '法定工作日：来自 53kr 节假日/调休数据（含补班）';

    const note = buildHolidayNote(overrides);
    if (note) {
      holidayNote.textContent = note;
      holidayNote.style.display = 'block';
    }
  } catch {
    if (reqId !== monthReqId) return;
    $('legalDays').value = String(weekdaysInMonth(p.y, p.mo));
    hint.textContent = '节假日接口不可用：已按“周一到周五”估算（不含节假日/调休）';
    holidayNote.textContent = '';
    holidayNote.style.display = 'none';
  }

  render();
}

$('month').addEventListener('input', refreshLegalDays);

$('calcBtn').addEventListener('click', render);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') render();
});

// init month + legal days
if ($('month').value.trim() === '') $('month').value = monthToYyMm(new Date());
refreshLegalDays();
render();

