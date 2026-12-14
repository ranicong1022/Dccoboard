/**
 * 경영평가 실적 점검 대시보드 · 공유 저장 서버 (Google Apps Script)
 *
 * [설치]
 *  1) Google 스프레드시트를 새로 만들고, 메뉴 확장 프로그램 → Apps Script 를 엽니다.
 *  2) 기본 Code.gs 내용을 모두 지우고 이 파일 내용을 붙여 넣습니다.
 *  3) 아래 PASSWORD 를 직원들과 공유할 입력 비밀번호로 바꾸고 저장(Ctrl+S)합니다.
 *  4) 배포 → 새 배포 → 유형: 웹 앱 → 실행 사용자: 나 / 액세스 권한: 모든 사용자 → 배포
 *     (처음에는 권한 승인 창이 뜹니다. 내 계정으로 승인하세요.)
 *  5) 나오는 웹 앱 URL(https://script.google.com/macros/s/.../exec)을 대시보드에 넣습니다.
 *
 * [동작]
 *  - '실적데이터' 시트가 대시보드의 원본입니다. 시트를 직접 고쳐도 대시보드에 반영됩니다.
 *  - 시트가 비어 있으면 대시보드에서 처음 저장할 때 현재 데이터가 자동으로 채워집니다.
 *  - 모든 입력은 '변경기록' 시트에 남습니다.
 *  - 코드를 고친 뒤에는 배포 → 배포 관리 → 수정(연필) → 버전: 새 버전 → 배포 해야 반영됩니다.
 */
const PASSWORD = '여기에_입력_비밀번호';

const SHEET = '실적데이터', LOG = '변경기록';
const COLS = ['id', '지표', '배점', '평가항목', '세부평가내용', '점검항목', '담당부서', '작성부서', '추진여부', '추진사항', '추진현황', '완료일'];
const NUM = {'배점': true, '추진현황': true};
const FIELDS = ['작성부서', '추진여부', '추진사항', '추진현황', '완료일'];

function doGet() {
  return out({updatedAt: updatedAt_(), rows: readRows_()});
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const p = JSON.parse(e.postData.contents || '{}');
    if (String(p.password || '') !== String(PASSWORD)) return out({ok: false, error: 'password'});
    const ch = p.changes || {};
    const n = (ch.edits || []).length + (ch.added || []).length + (ch.removed || []).length;
    let rows = readRows_();
    if (!n) return out({ok: true, updatedAt: updatedAt_(), rows: rows});
    if (!rows.length && Array.isArray(p.base)) rows = p.base;
    const before = rows;
    rows = apply_(rows, ch);
    writeRows_(rows);
    const t = new Date().toISOString();
    PropertiesService.getScriptProperties().setProperty('updatedAt', t);
    log_(t, p.name, ch, rows, before);
    return out({ok: true, updatedAt: t, rows: rows});
  } catch (err) {
    return out({ok: false, error: String(err && err.message || err)});
  } finally {
    lock.releaseLock();
  }
}

// 시트를 직접 고쳤을 때도 '최종 입력' 시각 갱신
function onEdit(e) {
  if (e && e.range && e.range.getSheet().getName() === SHEET) {
    PropertiesService.getScriptProperties().setProperty('updatedAt', new Date().toISOString());
  }
}

function out(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
function updatedAt_() {
  return PropertiesService.getScriptProperties().getProperty('updatedAt') || null;
}
function sheet_(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  return ss.getSheetByName(name) || ss.insertSheet(name);
}
function readRows_() {
  const sh = sheet_(SHEET);
  const last = sh.getLastRow();
  if (last < 2) return [];
  const vals = sh.getRange(1, 1, last, sh.getLastColumn()).getDisplayValues();
  const head = vals[0].map(function (h) { return String(h).trim(); });
  return vals.slice(1).map(function (v) {
    const o = {};
    head.forEach(function (h, i) {
      if (COLS.indexOf(h) < 0) return;
      const s = String(v[i]).trim();
      o[h] = s === '' ? null : NUM[h] ? (isNaN(Number(s.replace('%', ''))) ? s : Number(s.replace('%', ''))) : s;
    });
    return o;
  }).filter(function (o) { return o.지표; });
}
function writeRows_(rows) {
  const sh = sheet_(SHEET);
  const data = [COLS].concat(rows.map(function (r) {
    return COLS.map(function (k) { return r[k] == null ? '' : r[k]; });
  }));
  sh.clearContents();
  const rg = sh.getRange(1, 1, data.length, COLS.length);
  rg.setNumberFormat('@');
  rg.setValues(data.map(function (row) { return row.map(String); }));
  sh.setFrozenRows(1);
}
function val_(k, v) {
  if (v === '' || v == null) return null;
  return k === '추진현황' ? Number(v) : v;
}
function apply_(base, ch) {
  const rows = base.map(function (r) { return Object.assign({}, r); });
  const byId = {};
  rows.forEach(function (r) { byId[r.id] = r; });
  (ch.edits || []).forEach(function (e) {
    const r = byId[e.id];
    if (r) FIELDS.forEach(function (k) { if (k in e) r[k] = val_(k, e[k]); });
  });
  (ch.added || []).slice().sort(function (x, y) { return String(x.생성일시 || '').localeCompare(String(y.생성일시 || '')); }).forEach(function (a) {
    const row = {id: a.id, 지표: a.지표, 배점: a.배점 == null ? null : a.배점, 평가항목: a.평가항목 || null, 세부평가내용: a.세부평가내용 || null,
      점검항목: a.점검항목 || null, 담당부서: a.담당부서 || null};
    FIELDS.forEach(function (k) { row[k] = val_(k, a[k]); });
    if (byId[a.id]) { Object.assign(byId[a.id], row); return; }
    let at = -1;
    rows.forEach(function (r, i) { if (r.지표 === row.지표 && r.세부평가내용 === row.세부평가내용) at = i; });
    if (at < 0) rows.forEach(function (r, i) { if (r.지표 === row.지표) at = i; });
    if (at < 0) rows.push(row); else rows.splice(at + 1, 0, row);
    byId[row.id] = row;
  });
  const gone = {};
  (ch.removed || []).forEach(function (x) { gone[x.id] = true; });
  return rows.filter(function (r) { return !gone[r.id]; });
}
function log_(t, name, ch, rows, before) {
  const sh = sheet_(LOG);
  if (sh.getLastRow() === 0) sh.appendRow(['일시', '입력자', '구분', 'ID', '지표', '점검항목', '추진여부', '추진현황', '추진사항']);
  const byId = {};
  rows.forEach(function (r) { byId[r.id] = r; });
  const when = Utilities.formatDate(new Date(t), 'Asia/Seoul', 'yyyy-MM-dd HH:mm:ss');
  const add = function (kind, id, src) {
    const r = byId[id] || src || {};
    sh.appendRow([when, name || '', kind, id, r.지표 || '', r.점검항목 || '', r.추진여부 || '', r.추진현황 == null ? '' : r.추진현황, r.추진사항 || '']);
  };
  (ch.edits || []).forEach(function (e) { add('수정', e.id); });
  (ch.added || []).forEach(function (a) { add('추가', a.id, a); });
  const old = {};
  before.forEach(function (r) { old[r.id] = r; });
  (ch.removed || []).forEach(function (x) { add('삭제', x.id, old[x.id]); });
}
