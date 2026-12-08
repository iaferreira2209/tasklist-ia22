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
let routineTasks = [];
let filter = 'pending';
let isRoutineMode = false;
let routineOpen = localStorage.getItem('routine_open') !== '0';
let loadedDate = todayKey();

const $ = id => document.getElementById(id);

function todayKey() {
  // Data local (não UTC), para a rotina virar à meia-noite do Brasil
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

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

  tasks = sortItems(data.filter(t => t.tipo === 'avulsa').map(toItem));
  routineTasks = sortItems(data.filter(t => t.tipo === 'rotina').map(toItem));

  // Desmarca a rotina quando o dia muda
  const lastDate = localStorage.getItem('routine_last_date');
  const today = todayKey();
  // (a versão antiga gravava a data em UTC, que à noite já é "amanhã";
  //  nesse caso não desmarca nada)
  if (lastDate !== today && !(lastDate && lastDate > today)) {
    localStorage.setItem('routine_last_date', today);
    if (routineTasks.some(t => t.done)) {
      routineTasks.forEach(t => t.done = false);
      await run(db.from('tarefas').update({ concluida: false }).eq('tipo', 'rotina'));
    }
  }
  loadedDate = today;

  setSync('ok', 'Salvo na nuvem');
  renderAll();
}

// ════════════════════════════════════════════════════
//  AÇÕES (servem para tarefas avulsas e rotina)
// ════════════════════════════════════════════════════
function listOf(tipo) { return tipo === 'rotina' ? routineTasks : tasks; }

async function addItem(text, tipo) {
  text = text.trim();
  if (!text) {
    const c = $('composer');
    c.classList.remove('shake'); void c.offsetWidth; c.classList.add('shake');
    return;
  }

  const { data, error } = await run(
    db.from('tarefas').insert([{ texto: text, concluida: false, tipo }]).select()
  );

  if (!error && data) {
    listOf(tipo).push(toItem(data[0]));
    if (tipo === 'avulsa' && filter === 'done') setFilter('pending');
    if (tipo === 'rotina' && !routineOpen) toggleRoutineOpen();
    renderAll();
  }
}

function toggleItem(id, tipo, li) {
  const t = listOf(tipo).find(t => t.id === id);
  if (!t) return;
  t.done = !t.done;
  run(db.from('tarefas').update({ concluida: t.done }).eq('id', id));

  // Mostra o check animando antes de a tarefa mudar de aba
  li.classList.toggle('done', t.done);
  li.querySelector('.check-btn').textContent = t.done ? '✓' : '';
  updateStats();
  if (tipo === 'avulsa') setTimeout(render, 380);
  else renderRoutine();
}

async function renameItem(id, tipo, newText) {
  const t = listOf(tipo).find(t => t.id === id);
  newText = newText.trim();
  if (!t || !newText || newText === t.text) return;
  t.text = newText;
  await run(db.from('tarefas').update({ texto: newText }).eq('id', id));
}

// ── Exclusão com "Desfazer" ──────────────────────────
// Os itens somem da tela na hora, mas só são apagados do banco
// depois de alguns segundos — dá tempo de desfazer.
let pendingDelete = null;   // { items: [{item, tipo, index}], timer }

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
  pendingDelete = {
    items: entries,
    timer: setTimeout(commitPendingDelete, 5000),
  };
  showToast(message);
}

function undoDelete() {
  if (!pendingDelete) return;
  clearTimeout(pendingDelete.timer);
  // Recoloca na posição original
  [...pendingDelete.items].sort((a, b) => a.index - b.index).forEach(p => {
    listOf(p.tipo).splice(p.index, 0, p.item);
  });
  pendingDelete = null;
  hideToast();
  renderAll();
}

function deleteItem(id, tipo, li) {
  const list = listOf(tipo);
  const index = list.findIndex(t => t.id === id);
  if (index < 0) return;
  const [item] = list.splice(index, 1);

  li.classList.add('removing');
  setTimeout(() => (tipo === 'rotina' ? renderRoutine() : render()), 200);
  scheduleDelete([{ item, tipo, index }], tipo === 'rotina' ? 'Rotina excluída' : 'Tarefa excluída');
}

function clearDone() {
  const entries = [];
  tasks.forEach((item, index) => { if (item.done) entries.push({ item, tipo: 'avulsa', index }); });
  if (entries.length === 0) return;
  tasks = tasks.filter(t => !t.done);
  renderAll();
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
function buildItem(t, tipo) {
  const li = document.createElement('li');
  li.className = 'item' + (tipo === 'rotina' ? ' routine-item' : ' task-item') + (t.done ? ' done' : '');

  const chk = document.createElement('button');
  chk.className = 'check-btn';
  chk.type = 'button';
  chk.textContent = t.done ? '✓' : '';
  chk.setAttribute('aria-label', t.done ? 'Desmarcar' : 'Concluir');
  chk.addEventListener('click', () => toggleItem(t.id, tipo, li));

  const span = document.createElement('span');
  span.className = 'task-text';
  span.textContent = t.text;
  span.title = 'Dois cliques para editar';
  span.addEventListener('dblclick', () => startEdit(t, tipo, li, span));

  const actions = document.createElement('div');
  actions.className = 'item-actions';

  const edit = document.createElement('button');
  edit.className = 'icon-btn';
  edit.type = 'button';
  edit.textContent = '✎';
  edit.title = 'Editar';
  edit.setAttribute('aria-label', 'Editar');
  edit.addEventListener('click', () => startEdit(t, tipo, li, span));

  const del = document.createElement('button');
  del.className = 'icon-btn del';
  del.type = 'button';
  del.innerHTML = '&#10005;';
  del.title = 'Excluir';
  del.setAttribute('aria-label', 'Excluir');
  del.addEventListener('click', () => deleteItem(t.id, tipo, li));

  actions.append(edit, del);
  li.append(chk, span, actions);
  return li;
}

function startEdit(t, tipo, li, span) {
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
    if (save) await renameItem(t.id, tipo, input.value);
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
  visible.forEach(t => list.appendChild(buildItem(t, 'avulsa')));

  if (visible.length === 0 && $('loading').classList.contains('hidden')) {
    const doneCount = tasks.filter(t => t.done).length;
    if (filter === 'done') {
      $('empty-icon').textContent = '🗂️';
      $('empty-text').innerHTML = 'Nenhuma tarefa concluída ainda.';
    } else if (doneCount > 0) {
      $('empty-icon').textContent = '🎉';
      $('empty-text').innerHTML = 'Tudo feito por hoje!<br>Aproveite o descanso.';
    } else {
      $('empty-icon').textContent = '✨';
      $('empty-text').innerHTML = 'Nada pendente por aqui.<br>Adicione uma tarefa acima!';
    }
    empty.style.display = 'block';
  } else {
    empty.style.display = 'none';
  }

  updateStats();
}

function renderRoutine() {
  const list = $('routine-list');
  const total = routineTasks.length;
  const done = routineTasks.filter(t => t.done).length;
  const pct = total === 0 ? 0 : Math.round((done / total) * 100);

  $('progress-bar-fill').style.width = pct + '%';
  $('routine-progress').textContent = done + '/' + total;
  $('routine-done-msg').classList.toggle('visible', total > 0 && done === total);

  list.innerHTML = '';
  routineTasks.forEach(t => list.appendChild(buildItem(t, 'rotina')));
  $('routine-empty').style.display = total === 0 ? 'block' : 'none';

  updateStats();
}

function renderAll() {
  render();
  renderRoutine();
}

function updateStats() {
  const total = tasks.length + routineTasks.length;
  const done = tasks.filter(t => t.done).length + routineTasks.filter(t => t.done).length;
  const pending = total - done;
  const taskDone = tasks.filter(t => t.done).length;

  $('count-total').textContent = total;
  $('count-done').textContent = done;
  $('count-pending').textContent = pending;
  $('badge-pending').textContent = tasks.length - taskDone;
  $('badge-done').textContent = taskDone;
  $('clear-done').disabled = taskDone === 0;

  // Anel de progresso do dia
  const pct = total === 0 ? 0 : Math.round((done / total) * 100);
  const circ = 2 * Math.PI * 27;
  $('ring-fill').style.strokeDashoffset = circ * (1 - pct / 100);
  $('ring-pct').textContent = pct + '%';
  $('day-ring').classList.toggle('complete', total > 0 && done === total);
  $('day-ring').setAttribute('aria-label', 'Progresso do dia: ' + pct + '%');
}

function renderHeader() {
  const now = new Date();
  const h = now.getHours();
  const greet = h < 5 ? 'Boa noite' : h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
  $('greeting').textContent = greet + ' 👋';
  $('today-date').textContent =
    now.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
}

// ════════════════════════════════════════════════════
//  EVENTOS
// ════════════════════════════════════════════════════
function setRoutineMode(on) {
  isRoutineMode = on;
  $('routine-chip').setAttribute('aria-pressed', String(on));
  $('composer').classList.toggle('routine-mode', on);
  $('task-input').placeholder = on ? 'Novo hábito diário… (ex: beber água)' : 'O que você precisa fazer?';
}

function setFilter(f) {
  filter = f;
  document.querySelectorAll('.filter-btn').forEach(b => b.classList.toggle('active', b.dataset.filter === f));
  render();
}

function toggleRoutineOpen() {
  routineOpen = !routineOpen;
  localStorage.setItem('routine_open', routineOpen ? '1' : '0');
  applyRoutineOpen();
}

function applyRoutineOpen() {
  $('routine-body').classList.toggle('collapsed', !routineOpen);
  $('routine-chevron').classList.toggle('collapsed', !routineOpen);
  $('routine-toggle').setAttribute('aria-expanded', String(routineOpen));
}

function submit() {
  const inp = $('task-input');
  addItem(inp.value, isRoutineMode ? 'rotina' : 'avulsa');
  inp.value = '';
  inp.focus();
}

$('routine-chip').addEventListener('click', () => {
  setRoutineMode(!isRoutineMode);
  $('task-input').focus();
});

$('add-btn').addEventListener('click', submit);
$('task-input').addEventListener('keydown', e => { if (e.key === 'Enter') submit(); });

document.querySelectorAll('.filter-btn').forEach(btn => {
  btn.addEventListener('click', () => setFilter(btn.dataset.filter));
});

$('clear-done').addEventListener('click', clearDone);
$('routine-toggle').addEventListener('click', toggleRoutineOpen);
$('toast-undo').addEventListener('click', undoDelete);

// Se a aba ficar aberta de um dia para o outro, recarrega ao voltar
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    renderHeader();
    if (todayKey() !== loadedDate) loadAll();
  }
});

// ════════════════════════════════════════════════════
//  INICIA O APLICATIVO
// ════════════════════════════════════════════════════
renderHeader();
applyRoutineOpen();
loadAll();
