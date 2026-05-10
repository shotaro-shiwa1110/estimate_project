const API = '';

// ── Utilities ──────────────────────────────────────────────────────────────

async function request(method, path, body) {
  const opts = { method, headers: {} };
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(API + path, opts);
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: res.statusText }));
    throw new Error(err.detail || res.statusText);
  }
  if (res.status === 204) return null;
  return res.json();
}

const get = (p) => request('GET', p);
const post = (p, b) => request('POST', p, b);
const put = (p, b) => request('PUT', p, b);
const del = (p) => request('DELETE', p);

function showLoading(text = '処理中...') {
  document.getElementById('loading').style.display = 'flex';
  document.getElementById('loading-text').textContent = text;
}
function hideLoading() { document.getElementById('loading').style.display = 'none'; }

function toast(msg, type = '') {
  const el = document.createElement('div');
  el.className = 'toast-item ' + type;
  el.textContent = msg;
  document.getElementById('toast').appendChild(el);
  setTimeout(() => el.remove(), 3000);
}

function fmt(n) { return '¥' + Number(n).toLocaleString('ja-JP'); }

function fmtDate(s) {
  if (!s) return '';
  return s.slice(0, 10);
}

// ── State ──────────────────────────────────────────────────────────────────

let state = {
  clients: [],
  currentItems: [],
  editingClientId: null,
  currentEstimateId: null,
};

// ── Navigation ─────────────────────────────────────────────────────────────

document.querySelectorAll('.nav-menu a').forEach(a => {
  a.addEventListener('click', e => {
    e.preventDefault();
    navigate(a.dataset.page);
  });
});

function navigate(page) {
  document.querySelectorAll('.nav-menu a').forEach(a => a.classList.toggle('active', a.dataset.page === page));
  document.querySelectorAll('.page').forEach(p => p.classList.toggle('active', p.id === 'page-' + page));
  if (page === 'estimates') loadEstimatesList();
  if (page === 'clients') loadClientsList();
}

// ── Clients ────────────────────────────────────────────────────────────────

async function loadClients() {
  state.clients = await get('/api/clients');
  populateClientSelects();
}

function populateClientSelects() {
  const selects = ['est-client-select', 'filter-client'];
  selects.forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    const cur = el.value;
    el.innerHTML = id === 'filter-client'
      ? '<option value="">全クライアント</option>'
      : '<option value="">クライアントを選択（任意）</option>';
    state.clients.forEach(c => {
      const opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = c.name;
      el.appendChild(opt);
    });
    if (cur) el.value = cur;
  });
}

async function loadClientsList() {
  const clients = await get('/api/clients');
  const list = document.getElementById('clients-list');
  if (!clients.length) { list.innerHTML = '<p style="color:var(--text-muted);padding:20px">クライアントがいません</p>'; return; }

  list.innerHTML = '';
  for (const c of clients) {
    const detail = await get(`/api/clients/${c.id}`);
    const row = document.createElement('div');
    row.className = 'client-row';
    row.innerHTML = `
      <div class="client-row-header">
        <div class="client-name">${esc(c.name)}</div>
        <button class="btn btn-sm btn-secondary" onclick="openClientModal(${c.id})">編集</button>
        <button class="btn btn-sm btn-danger" onclick="deleteClient(${c.id})">削除</button>
      </div>
      ${c.notes ? `<div class="client-notes">${esc(c.notes)}</div>` : ''}
      <div class="client-pricing-list" id="pricing-${c.id}"></div>
      <div class="add-pricing-row">
        <input type="text" placeholder="作業名（例: LP コーディング）" id="pname-${c.id}">
        <input type="number" placeholder="単価（円）" id="pprice-${c.id}" style="width:120px">
        <button class="btn btn-sm btn-primary" onclick="addPricing(${c.id})">追加</button>
      </div>
    `;
    list.appendChild(row);
    renderPricing(c.id, detail.pricing);
  }
}

function renderPricing(clientId, pricing) {
  const el = document.getElementById(`pricing-${clientId}`);
  if (!el) return;
  if (!pricing.length) { el.innerHTML = '<p style="color:var(--text-muted);font-size:12px;padding:4px 0">単価設定なし</p>'; return; }
  el.innerHTML = pricing.map(p => `
    <div class="pricing-item">
      <span class="pricing-name">${esc(p.item_name)}</span>
      <span class="pricing-price">${fmt(p.unit_price)}</span>
      <button class="pricing-delete" onclick="deletePricing(${clientId}, '${esc(p.item_name)}')">✕</button>
    </div>
  `).join('');
}

async function addPricing(clientId) {
  const name = document.getElementById(`pname-${clientId}`).value.trim();
  const price = parseInt(document.getElementById(`pprice-${clientId}`).value);
  if (!name || !price) { toast('作業名と単価を入力してください', 'error'); return; }
  await put(`/api/clients/${clientId}/pricing`, { item_name: name, unit_price: price });
  toast('単価を保存しました', 'success');
  loadClientsList();
}

async function deletePricing(clientId, itemName) {
  await del(`/api/clients/${clientId}/pricing/${encodeURIComponent(itemName)}`);
  toast('削除しました');
  loadClientsList();
}

async function deleteClient(id) {
  if (!confirm('このクライアントを削除しますか？')) return;
  await del(`/api/clients/${id}`);
  toast('削除しました');
  loadClients();
  loadClientsList();
}

// Client modal
document.getElementById('new-client-btn').addEventListener('click', () => openClientModal(null));

function openClientModal(id) {
  state.editingClientId = id;
  document.getElementById('client-modal-title').textContent = id ? 'クライアントを編集' : 'クライアントを追加';
  if (id) {
    const c = state.clients.find(c => c.id === id) || {};
    document.getElementById('modal-client-name').value = c.name || '';
    document.getElementById('modal-client-notes').value = c.notes || '';
  } else {
    document.getElementById('modal-client-name').value = '';
    document.getElementById('modal-client-notes').value = '';
  }
  document.getElementById('client-modal').style.display = 'flex';
  document.getElementById('modal-client-name').focus();
}

document.getElementById('modal-client-cancel').addEventListener('click', () => {
  document.getElementById('client-modal').style.display = 'none';
});

document.getElementById('modal-client-save').addEventListener('click', async () => {
  const name = document.getElementById('modal-client-name').value.trim();
  if (!name) { toast('クライアント名を入力してください', 'error'); return; }
  const notes = document.getElementById('modal-client-notes').value;
  if (state.editingClientId) {
    await put(`/api/clients/${state.editingClientId}`, { name, notes });
  } else {
    await post('/api/clients', { name, notes });
  }
  document.getElementById('client-modal').style.display = 'none';
  toast('保存しました', 'success');
  await loadClients();
  loadClientsList();
});

// ── Estimate creation ──────────────────────────────────────────────────────

// File upload
const uploadArea = document.getElementById('upload-area');
const fileInput = document.getElementById('file-input');

uploadArea.addEventListener('click', () => fileInput.click());
uploadArea.addEventListener('dragover', e => { e.preventDefault(); uploadArea.classList.add('dragover'); });
uploadArea.addEventListener('dragleave', () => uploadArea.classList.remove('dragover'));
uploadArea.addEventListener('drop', async e => {
  e.preventDefault();
  uploadArea.classList.remove('dragover');
  const file = e.dataTransfer.files[0];
  if (file) await uploadFile(file);
});
fileInput.addEventListener('change', async () => {
  if (fileInput.files[0]) await uploadFile(fileInput.files[0]);
});

async function uploadFile(file) {
  const form = new FormData();
  form.append('file', file);
  const res = await fetch('/api/upload-text', { method: 'POST', body: form });
  const data = await res.json();
  document.getElementById('instruction-text').value = data.text;
  toast('ファイルを読み込みました', 'success');
}

// Analyze
document.getElementById('analyze-btn').addEventListener('click', async () => {
  const text = document.getElementById('instruction-text').value.trim();
  if (!text) { toast('作業指示書を入力してください', 'error'); return; }
  const clientId = document.getElementById('est-client-select').value;

  showLoading('AIが作業項目を分析中...');
  try {
    const result = await post('/api/analyze', { text, client_id: clientId ? parseInt(clientId) : null });
    state.currentItems = result.items.map((item, i) => ({ ...item, sort_order: i }));
    renderItems();
    document.getElementById('items-card').style.display = 'block';
    document.getElementById('message-card').style.display = 'block';
    document.getElementById('save-actions').style.display = 'flex';
    toast('分析完了！項目を確認してください', 'success');
  } catch (e) {
    toast('エラー: ' + e.message, 'error');
  } finally {
    hideLoading();
  }
});

function renderItems() {
  const list = document.getElementById('estimate-items-list');
  list.innerHTML = state.currentItems.map((item, idx) => `
    <div class="estimate-item" data-idx="${idx}">
      <div>
        <div class="item-label">作業名</div>
        <input type="text" value="${esc(item.item_name)}" onchange="updateItem(${idx},'item_name',this.value)">
      </div>
      <div>
        <div class="item-label">詳細</div>
        <input type="text" value="${esc(item.description)}" onchange="updateItem(${idx},'description',this.value)">
      </div>
      <div>
        <div class="item-label">数量</div>
        <input type="number" value="${item.quantity}" min="0.5" step="0.5" onchange="updateItem(${idx},'quantity',parseFloat(this.value)||1)">
      </div>
      <div>
        <div class="item-label">単位</div>
        <select onchange="updateItem(${idx},'unit',this.value)">
          ${['式','時間','ページ','個','枚','本'].map(u => `<option${item.unit===u?' selected':''}>${u}</option>`).join('')}
        </select>
      </div>
      <div>
        <div class="item-label">単価（円）</div>
        <input type="number" value="${item.unit_price}" step="500" onchange="updateItem(${idx},'unit_price',parseInt(this.value)||0)">
      </div>
      <div class="item-total">
        <div class="item-label">小計</div>
        <span id="subtotal-${idx}">${fmt(item.total_price)}</span>
      </div>
      <button class="item-delete" onclick="removeItem(${idx})" title="削除">✕</button>
    </div>
  `).join('');
  updateTotal();
}

function updateItem(idx, key, value) {
  state.currentItems[idx][key] = value;
  if (key === 'unit_price' || key === 'quantity') {
    const item = state.currentItems[idx];
    item.total_price = Math.round(item.unit_price * item.quantity);
    const el = document.getElementById(`subtotal-${idx}`);
    if (el) el.textContent = fmt(item.total_price);
  }
  updateTotal();
}

function removeItem(idx) {
  state.currentItems.splice(idx, 1);
  renderItems();
}

document.getElementById('add-item-btn').addEventListener('click', () => {
  state.currentItems.push({ item_name: '新しい作業', description: '', quantity: 1, unit: '式', unit_price: 0, total_price: 0 });
  renderItems();
});

function updateTotal() {
  const total = state.currentItems.reduce((s, i) => s + (i.total_price || 0), 0);
  const tax = Math.round(total * 0.1);
  document.getElementById('total-display').textContent = fmt(total);
  document.getElementById('tax-display').textContent = fmt(tax);
  document.getElementById('grand-total-display').textContent = fmt(total + tax);
}

// Generate message
document.getElementById('gen-message-btn').addEventListener('click', async () => {
  if (!state.currentItems.length) { toast('先に作業項目を作成してください', 'error'); return; }
  const clientId = document.getElementById('est-client-select').value;
  const clientName = clientId
    ? (state.clients.find(c => c.id == clientId)?.name || 'クライアント')
    : 'クライアント';
  const total = state.currentItems.reduce((s, i) => s + i.total_price, 0);

  showLoading('メッセージを生成中...');
  try {
    const res = await post('/api/generate-message', {
      client_name: clientName,
      items: state.currentItems,
      total,
      notes: '',
    });
    document.getElementById('client-message').value = res.message;
    toast('メッセージを生成しました', 'success');
  } catch (e) {
    toast('エラー: ' + e.message, 'error');
  } finally {
    hideLoading();
  }
});

document.getElementById('copy-message-btn').addEventListener('click', () => {
  const msg = document.getElementById('client-message').value;
  navigator.clipboard.writeText(msg).then(() => toast('コピーしました', 'success'));
});

// Save estimate
document.getElementById('save-estimate-btn').addEventListener('click', async () => {
  const title = document.getElementById('est-title').value.trim();
  if (!title) { toast('タイトルを入力してください', 'error'); return; }
  if (!state.currentItems.length) { toast('作業項目がありません', 'error'); return; }

  const clientId = document.getElementById('est-client-select').value;
  showLoading('保存中...');
  try {
    const saved = await post('/api/estimates', {
      client_id: clientId ? parseInt(clientId) : null,
      title,
      input_text: document.getElementById('instruction-text').value,
      items: state.currentItems,
      client_message: document.getElementById('client-message').value,
    });
    toast('見積もりを保存しました', 'success');
    state.currentEstimateId = saved.id;
    resetNewEstimateForm();
    navigate('estimates');
  } catch (e) {
    toast('エラー: ' + e.message, 'error');
  } finally {
    hideLoading();
  }
});

function resetNewEstimateForm() {
  document.getElementById('est-title').value = '';
  document.getElementById('instruction-text').value = '';
  document.getElementById('est-client-select').value = '';
  state.currentItems = [];
  document.getElementById('items-card').style.display = 'none';
  document.getElementById('message-card').style.display = 'none';
  document.getElementById('save-actions').style.display = 'none';
  document.getElementById('estimate-items-list').innerHTML = '';
  document.getElementById('client-message').value = '';
}

// ── Estimates list ─────────────────────────────────────────────────────────

document.getElementById('filter-client').addEventListener('change', loadEstimatesList);

async function loadEstimatesList() {
  const clientId = document.getElementById('filter-client').value;
  const url = '/api/estimates' + (clientId ? `?client_id=${clientId}` : '');
  const estimates = await get(url);
  const list = document.getElementById('estimates-list');

  if (!estimates.length) { list.innerHTML = '<p style="color:var(--text-muted);padding:20px">見積もりがありません</p>'; return; }

  list.innerHTML = estimates.map(e => `
    <div class="estimate-row" onclick="openEstimateModal(${e.id})">
      <div>
        <span class="status-badge status-${e.status}">${e.status === 'sent' ? '送付済' : '下書き'}</span>
      </div>
      <div class="est-title">${esc(e.title)}</div>
      <div class="est-client">${esc(e.client_name || '—')}</div>
      <div class="est-total">${fmt(e.total)}</div>
      <div class="est-date">${fmtDate(e.created_at)}</div>
    </div>
  `).join('');
}

async function openEstimateModal(id) {
  showLoading('読み込み中...');
  try {
    const est = await get(`/api/estimates/${id}`);
    hideLoading();
    const modal = document.getElementById('estimate-modal');
    document.getElementById('estimate-modal-title').textContent = est.title;

    const tax = Math.round(est.total * 0.1);
    const content = document.getElementById('estimate-modal-content');
    content.innerHTML = `
      <p style="color:var(--text-muted);font-size:13px;margin-bottom:12px">
        クライアント: <strong>${esc(est.client_name || '—')}</strong>
        &nbsp;|&nbsp; ${fmtDate(est.created_at)}
        &nbsp;|&nbsp; <span class="status-badge status-${est.status}">${est.status === 'sent' ? '送付済' : '下書き'}</span>
      </p>

      <table class="detail-items-table">
        <thead><tr><th>作業名</th><th>詳細</th><th>数量</th><th>単価</th><th>小計</th></tr></thead>
        <tbody>
          ${est.items.map(i => `
            <tr>
              <td>${esc(i.item_name)}</td>
              <td style="color:var(--text-muted)">${esc(i.description)}</td>
              <td>${i.quantity}${i.unit}</td>
              <td>${fmt(i.unit_price)}</td>
              <td>${fmt(i.total_price)}</td>
            </tr>
          `).join('')}
        </tbody>
        <tfoot>
          <tr><td colspan="4" style="text-align:right;color:var(--text-muted)">小計（税別）</td><td>${fmt(est.total)}</td></tr>
          <tr><td colspan="4" style="text-align:right;color:var(--text-muted)">消費税（10%）</td><td>${fmt(tax)}</td></tr>
          <tr><td colspan="4" style="text-align:right;font-weight:700">合計（税込）</td><td style="font-size:16px;font-weight:800;color:var(--primary)">${fmt(est.total + tax)}</td></tr>
        </tfoot>
      </table>

      ${est.client_message ? `
        <h3 style="margin-bottom:8px;font-size:13px;color:var(--text-muted)">クライアントへのメッセージ</h3>
        <div class="detail-message">${esc(est.client_message)}</div>
        <button class="btn btn-sm btn-secondary" onclick="copyText(${JSON.stringify(est.client_message)})">メッセージをコピー</button>
      ` : ''}

      ${est.status !== 'sent' ? `
        <div class="feedback-section">
          <h3 style="font-size:13px;margin-bottom:10px">送付・フィードバック記録</h3>
          <div class="form-row" style="gap:10px;margin-bottom:10px">
            <div>
              <div class="item-label">最終確定金額（税別）</div>
              <input type="number" id="final-total" value="${est.total}" step="1000">
            </div>
            <div>
              <div class="item-label">メモ（値引き理由など）</div>
              <input type="text" id="feedback-notes" placeholder="例: 既存顧客割引 -5000円">
            </div>
          </div>
          <button class="btn btn-success" onclick="submitFeedback(${est.id}, ${est.total})">送付済みとして記録する</button>
        </div>
      ` : ''}

      ${est.feedback?.length ? `
        <div style="margin-top:16px;border-top:1px solid var(--border);padding-top:12px">
          <p style="font-size:12px;color:var(--text-muted)">フィードバック履歴</p>
          ${est.feedback.map(f => `
            <div style="font-size:12px;margin-top:6px;color:var(--text-muted)">
              ${fmtDate(f.created_at)}: 提示額 ${fmt(f.original_total)} → 確定額 ${fmt(f.final_total)}
              ${f.notes ? ` (${esc(f.notes)})` : ''}
            </div>
          `).join('')}
        </div>
      ` : ''}

      <div style="display:flex;gap:10px;margin-top:16px">
        <button class="btn btn-secondary" onclick="cloneEstimate(${est.id})">この見積もりをベースに新規作成</button>
        <button class="btn btn-danger btn-sm" onclick="deleteEstimate(${est.id})">削除</button>
      </div>
    `;

    modal.style.display = 'flex';
  } catch (e) {
    hideLoading();
    toast('エラー: ' + e.message, 'error');
  }
}

document.getElementById('estimate-modal-close').addEventListener('click', () => {
  document.getElementById('estimate-modal').style.display = 'none';
});

async function submitFeedback(estId, originalTotal) {
  const finalTotal = parseInt(document.getElementById('final-total').value) || originalTotal;
  const notes = document.getElementById('feedback-notes').value;
  await post('/api/feedback', { estimate_id: estId, original_total: originalTotal, final_total: finalTotal, notes });
  toast('フィードバックを記録しました', 'success');
  document.getElementById('estimate-modal').style.display = 'none';
  loadEstimatesList();
}

async function deleteEstimate(id) {
  if (!confirm('この見積もりを削除しますか？')) return;
  await del(`/api/estimates/${id}`);
  document.getElementById('estimate-modal').style.display = 'none';
  toast('削除しました');
  loadEstimatesList();
}

async function cloneEstimate(id) {
  const est = await get(`/api/estimates/${id}`);
  document.getElementById('estimate-modal').style.display = 'none';
  navigate('new-estimate');
  document.getElementById('est-title').value = est.title + '（コピー）';
  if (est.client_id) document.getElementById('est-client-select').value = est.client_id;
  document.getElementById('instruction-text').value = est.input_text || '';
  state.currentItems = est.items.map(i => ({ ...i }));
  renderItems();
  document.getElementById('client-message').value = est.client_message || '';
  document.getElementById('items-card').style.display = 'block';
  document.getElementById('message-card').style.display = 'block';
  document.getElementById('save-actions').style.display = 'flex';
}

// ── Helpers ────────────────────────────────────────────────────────────────

function esc(s) {
  if (!s) return '';
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function copyText(text) {
  navigator.clipboard.writeText(text).then(() => toast('コピーしました', 'success'));
}

// Close modals on overlay click
document.getElementById('client-modal').addEventListener('click', function(e) {
  if (e.target === this) this.style.display = 'none';
});
document.getElementById('estimate-modal').addEventListener('click', function(e) {
  if (e.target === this) this.style.display = 'none';
});

// ── Init ───────────────────────────────────────────────────────────────────

loadClients();
