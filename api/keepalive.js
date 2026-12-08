// Acessa o banco uma vez por dia (só leitura) para o Supabase grátis não pausar o projeto por inatividade.
// Chamado automaticamente pelo agendamento (cron) definido em vercel.json. Não cria nem altera tarefas.
const SUPABASE_URL = 'https://rzcqmrhwazeruwlssnvf.supabase.co';
const SUPABASE_KEY = 'sb_publishable_kBt893nBZFwij-VzHB5zAg_8d2pcEdR';

module.exports = async (req, res) => {
  try {
    const r = await fetch(SUPABASE_URL + '/rest/v1/tarefas?select=id&limit=1', {
      headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY },
    });
    res.status(r.ok ? 200 : 502).json({ ok: r.ok, status: r.status, quando: new Date().toISOString() });
  } catch (e) {
    res.status(500).json({ ok: false, erro: String(e) });
  }
};
