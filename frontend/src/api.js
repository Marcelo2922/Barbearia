const tok = () => localStorage.getItem('token'); // só o token de sessão; dados ficam no banco
export async function api(method, path, body) {
  const r = await fetch('/api' + path, { method, headers: { 'Content-Type': 'application/json', ...(tok() && { Authorization: `Bearer ${tok()}` }) }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== '/auth/login') { localStorage.removeItem('token'); location.href = '/admin'; }
  if (!r.ok) throw new Error(j.issues ? 'Confira os campos preenchidos' : j.error || 'Erro inesperado');
  return j;
}
export const brl = (c) => ((c || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const toCents = (v) => Math.round(parseFloat(String(v).replace(',', '.')) * 100);
export const fmtDT = (d) => new Date(d).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
export const fmtT = (d) => new Date(d).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
export const ymd = (d = new Date()) => { const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return z.toISOString().slice(0, 10); };
export const addDays = (s, n) => { const d = new Date(s + 'T12:00:00'); d.setDate(d.getDate() + n); return ymd(d); };
