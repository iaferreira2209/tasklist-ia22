// ════════════════════════════════════════════════════
//  CONEXÃO COM O BANCO DE DADOS (SUPABASE)
// ════════════════════════════════════════════════════
const supabaseUrl = 'https://rzcqmrhwazeruwlssnvf.supabase.co';
const supabaseKey = 'sb_publishable_kBt893nBZFwij-VzHB5zAg_8d2pcEdR';
const db = supabase.createClient(supabaseUrl, supabaseKey);

// ════════════════════════════════════════════════════
//  ESTADO
// ════════════════════════════════════════════════════
let tasks = [];
let filter = 'pending';

const $ = id => document.getElementById(id);


// ════════════════════════════════════════════════════
//  STATUS DE SINCRONIZAÇÃO (rodapé)
// ════════════════════════════════════════════════════
let pendingOps = 0;

function setSync(state, text) {
  const el = $('footer-info');
  el.className = 'sync ' + state;
  $('sync-text').textContent = text;
}

// Executa uma operação no banco mostrando "Salvando…" / "Salvo"
async function run(query) {
  pendingOps++;
  setSync('saving', 'Salvando…');
  const res = await query;
  pendingOps--;
  if (res.error) {
    console.error('Erro no banco:', res.error);
    setSync('error', 'Erro ao salvar — verifique a conexão');
  } else if (pendingOps === 0) {
    setSync('ok', 'Salvo na nuvem');
  }
  return res;
}

// ════════════════════════════════════════════════════
//  INICIALIZAÇÃO E BUSCA DOS DADOS
// ════════════════════════════════════════════════════
function toItem(t) {
  return { id: t.id, text: t.texto, done: t.concluida, created: t.created_at };
}

function sortItems(list) {
  return list.sort((a, b) => {
    if (a.created && b.created) return a.created < b.created ? -1 : 1;
    if (typeof a.id === 'number' && typeof b.id === 'number') return a.id - b.id;
    return 0;
  });
}

async function loadAll() {
  setSync('saving', 'Carregando…');
  const { data, error } = await db.from('tarefas').select('*');
  $('loading').classList.add('hidden');

  if (error) {
    console.error('Erro ao buscar dados:', error);
    setSync('error', 'Não foi possível carregar');
    return;
  }

  // Só tarefas avulsas (itens antigos da rotina ficam guardados no banco, mas não aparecem)
  tasks = sortItems(data.filter(t => t.tipo === 'avulsa').map(toItem));

  setSync('ok', 'Salvo na nuvem');
  render();
}


// ════════════════════════════════════════════════════
//  AÇÕES
// ════════════════════════════════════════════════════
async function addTask(text) {
  text = text.trim();
  if (!text) {
    const c = $('composer');
    c.classList.remove('shake'); void c.offsetWidth; c.classList.add('shake');
    return;
  }

  const { data, error } = await run(
    db.from('tarefas').insert([{ texto: text, concluida: false, tipo: 'avulsa' }]).select()
  );

  if (!error && data) {
    tasks.push(toItem(data[0]));
    if (filter === 'done') setFilter('pending');
    else render();
  }
}

function toggleTask(id, li) {
  const t = tasks.find(t => t.id === id);
  if (!t) return;
  t.done = !t.done;
  run(db.from('tarefas').update({ concluida: t.done }).eq('id', id));

  // Mostra o check animando antes de a tarefa mudar de aba
  li.classList.toggle('done', t.done);
  updateStats();
  setTimeout(render, 380);
}

async function renameTask(id, newText) {
  const t = tasks.find(t => t.id === id);
  newText = newText.trim();
  if (!t || !newText || newText === t.text) return;
  t.text = newText;
  await run(db.from('tarefas').update({ texto: newText }).eq('id', id));
}

// ── Exclusão com "Desfazer" ──────────────────────────
// As tarefas somem da tela na hora, mas só são apagadas do banco
// depois de alguns segundos — dá tempo de desfazer.
let pendingDelete = null;   // { items: [{item, index}], timer }

function commitPendingDelete() {
  if (!pendingDelete) return;
  clearTimeout(pendingDelete.timer);
  const ids = pendingDelete.items.map(p => p.item.id);
  pendingDelete = null;
  hideToast();
  run(db.from('tarefas').delete().in('id', ids));
}

function scheduleDelete(entries, message) {
  commitPendingDelete();   // confirma qualquer exclusão anterior
  pendingDelete = { items: entries, timer: setTimeout(commitPendingDelete, 5000) };
  showToast(message);
}

function undoDelete() {
  if (!pendingDelete) return;
  clearTimeout(pendingDelete.timer);
  [...pendingDelete.items].sort((a, b) => a.index - b.index)
    .forEach(p => tasks.splice(p.index, 0, p.item));
  pendingDelete = null;
  hideToast();
  render();
}

function deleteTask(id, li) {
  const index = tasks.findIndex(t => t.id === id);
  if (index < 0) return;
  const [item] = tasks.splice(index, 1);
  li.classList.add('removing');
  setTimeout(render, 200);
  scheduleDelete([{ item, index }], 'Tarefa excluída');
}

function clearDone() {
  const entries = [];
  tasks.forEach((item, index) => { if (item.done) entries.push({ item, index }); });
  if (entries.length === 0) return;
  tasks = tasks.filter(t => !t.done);
  render();
  const n = entries.length;
  scheduleDelete(entries, n === 1 ? '1 tarefa removida' : n + ' tarefas removidas');
}

// Garante que exclusões pendentes sejam gravadas ao sair da página
window.addEventListener('pagehide', commitPendingDelete);

// ── Toast ────────────────────────────────────────────
function showToast(msg) {
  $('toast-text').textContent = msg;
  $('toast').classList.add('show');
}
function hideToast() { $('toast').classList.remove('show'); }

// ════════════════════════════════════════════════════
//  RENDERIZAÇÃO
// ════════════════════════════════════════════════════
const ICON_EDIT = '<svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.5 3.5l3 3L7 16H4v-3z"/></svg>';
const ICON_DEL  = '<svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h12M8 6V4h4v2M6 6l.8 10h6.4L14 6"/></svg>';

function buildItem(t) {
  const li = document.createElement('li');
  li.className = 'item task-item' + (t.done ? ' done' : '');

  const chk = document.createElement('button');
  chk.className = 'check-btn';
  chk.type = 'button';
    chk.setAttribute('aria-label', t.done ? 'Desmarcar' : 'Concluir');
  chk.addEventListener('click', () => toggleTask(t.id, li));

  const span = document.createElement('span');
  span.className = 'task-text';
  span.textContent = t.text;
  span.title = 'Dois cliques para editar';
  span.addEventListener('dblclick', () => startEdit(t, li, span));

  const actions = document.createElement('div');
  actions.className = 'item-actions';

  const edit = document.createElement('button');
  edit.className = 'icon-btn';
  edit.type = 'button';
  edit.innerHTML = ICON_EDIT;
  edit.title = 'Editar';
  edit.setAttribute('aria-label', 'Editar');
  edit.addEventListener('click', () => startEdit(t, li, span));

  const del = document.createElement('button');
  del.className = 'icon-btn del';
  del.type = 'button';
  del.innerHTML = ICON_DEL;
  del.title = 'Excluir';
  del.setAttribute('aria-label', 'Excluir');
  del.addEventListener('click', () => deleteTask(t.id, li));

  actions.append(edit, del);
  li.append(chk, span, actions);
  return li;
}

function startEdit(t, li, span) {
  if (li.querySelector('.edit-input')) return;
  const input = document.createElement('input');
  input.className = 'edit-input';
  input.value = t.text;
  input.maxLength = 120;
  span.replaceWith(input);
  input.focus();
  input.select();

  let finished = false;
  const finish = async save => {
    if (finished) return;
    finished = true;
    if (save) await renameTask(t.id, input.value);
    span.textContent = t.text;
    input.replaceWith(span);
  };

  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') finish(true);
    if (e.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
}

function render() {
  const list = $('task-list');
  const empty = $('empty-state');
  const visible = tasks.filter(t => (filter === 'done' ? t.done : !t.done));

  list.innerHTML = '';
  visible.forEach(t => list.appendChild(buildItem(t)));

  if (visible.length === 0 && $('loading').classList.contains('hidden')) {
    const doneCount = tasks.filter(t => t.done).length;
    if (filter === 'done') {
      $('empty-icon').textContent = 'Nenhuma tarefa concluída';
      $('empty-text').textContent = 'As tarefas que você marcar aparecem aqui.';
    } else if (doneCount > 0) {
      $('empty-icon').textContent = 'Tudo feito por hoje';
      $('empty-text').textContent = 'Todas as tarefas do dia foram concluídas.';
    } else {
      $('empty-icon').textContent = 'Nada pendente';
      $('empty-text').textContent = 'Escreva uma tarefa no campo acima e pressione Enter.';
    }
    empty.style.display = 'block';
  } else {
    empty.style.display = 'none';
  }

  updateStats();
}

function updateStats() {
  const total = tasks.length;
  const done = tasks.filter(t => t.done).length;
  const pending = total - done;

  $('badge-pending').textContent = pending;
  $('badge-done').textContent = done;
  $('clear-done').disabled = done === 0;

  // Barra de progresso do dia
  const pct = total === 0 ? 0 : Math.round((done / total) * 100);
  $('ring-fill').style.width = pct + '%';
  $('ring-pct').textContent = pct + '%';
  $('meter-summary').textContent =
    total === 0 ? 'Nenhuma tarefa ainda'
    : done === total ? 'Todas as ' + total + ' tarefas concluídas'
    : done + ' de ' + total + (total === 1 ? ' tarefa concluída' : ' tarefas concluídas');
  const meter = $('day-ring');
  meter.classList.toggle('complete', total > 0 && done === total);
  meter.setAttribute('aria-valuenow', String(pct));
}

function renderHeader() {
  const now = new Date();
  const h = now.getHours();
  const greet = h < 5 ? 'Boa noite' : h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
  $('greeting').textContent = greet + ', Igor.';
  const wd = now.toLocaleDateString('pt-BR', { weekday: 'long' });
  const dm = now.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' });
  const h1 = $('today-date');
  h1.innerHTML = '';
  const a = document.createElement('span'); a.className = 'wd'; a.textContent = wd.charAt(0).toUpperCase() + wd.slice(1);
  const b = document.createElement('span'); b.className = 'dm'; b.textContent = dm;
  h1.append(a, b);
}

// ════════════════════════════════════════════════════
//  EVENTOS
// ════════════════════════════════════════════════════
function setFilter(f) {
  filter = f;
  document.querySelectorAll('.filter-btn').forEach(b => b.classList.toggle('active', b.dataset.filter === f));
  render();
}

function submit() {
  const inp = $('task-input');
  addTask(inp.value);
  inp.value = '';
  inp.focus();
}

$('add-btn').addEventListener('click', submit);
$('task-input').addEventListener('keydown', e => { if (e.key === 'Enter') submit(); });

document.querySelectorAll('.filter-btn').forEach(btn => {
  btn.addEventListener('click', () => setFilter(btn.dataset.filter));
});

$('clear-done').addEventListener('click', clearDone);
$('toast-undo').addEventListener('click', undoDelete);

// Atualiza saudação/data ao voltar para a aba
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') renderHeader();
});

// ════════════════════════════════════════════════════
//  INICIA O APLICATIVO
// ════════════════════════════════════════════════════
renderHeader();
setInterval(renderHeader, 60 * 1000);   // troca a saudação sozinha ao longo do dia
loadAll();
