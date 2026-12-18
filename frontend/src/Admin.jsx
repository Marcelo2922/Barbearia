import { useCallback, useEffect, useState } from 'react';
import { DateInput, TimeInput, MonthInput, DateTimeInput, brToIso } from './inputs.jsx';
import { api, brl, toCents, fmtDT, fmtT, ymd, addDays } from './api.js';

const METHODS = { CASH: 'Dinheiro', PIX: 'Pix', DEBIT: 'Débito', CREDIT: 'Crédito' };
const STATUS = { CONFIRMED: 'Confirmado', CANCELED: 'Cancelado', DONE: 'Concluído', NO_SHOW: 'Faltou' };
const dt = (v) => new Date(v).toISOString();
const useLoad = (fn, deps) => { const [d, setD] = useState(null); const [e, setE] = useState(''); const r = useCallback(() => fn().then((x) => { setD(x); setE(''); }).catch((x) => setE(x.message)), deps); useEffect(() => { r(); }, [r]); return [d, r, e]; };
const Err = ({ m }) => (m ? <p className="msg err">{m}</p> : null);

function Login({ onOk }) {
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [err, setErr] = useState('');
  const go = async (e) => { e.preventDefault(); try { const r = await api('POST', '/auth/login', { email, password }); localStorage.setItem('token', r.token); onOk(); } catch (x) { setErr(x.message); } };
  return (<div className="pub"><header className="brand"><span className="pole" /><h1>Painel da barbearia</h1></header>
    <form className="card" onSubmit={go}><label>E-mail<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
      <label>Senha<input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label><Err m={err} /><button className="btn">Entrar</button></form></div>);
}

function Dashboard() {
  const [d, , e] = useLoad(() => api('GET', '/admin/dashboard'), []);
  if (!d) return <Err m={e} />;
  const max = Math.max(1, ...d.serie.map((s) => Math.max(s.entradas, s.saidas)));
  return (<div>
    <div className="kpis">{[['Faturamento do dia', brl(d.faturamentoDiaCents)], ['Faturamento do mês', brl(d.faturamentoMesCents)], ['Despesas do mês', brl(d.despesasMesCents)], ['Saldo disponível', brl(d.saldoDisponivelCents)], ['Agendamentos hoje', d.agendamentosHoje]].map(([k, v]) => <div className="kpi" key={k}><small>{k}</small><b>{v}</b></div>)}</div>
    <div className="grid2">
      <section className="card"><h3>Entradas e saídas (30 dias)</h3>{d.serie.length ? <div className="bars">{d.serie.map((s) => (<div key={s.d} className="barcol" title={`${s.d}: +${brl(s.entradas)} / -${brl(s.saidas)}`}><i className="in" style={{ height: `${(s.entradas / max) * 100}%` }} /><i className="out" style={{ height: `${(s.saidas / max) * 100}%` }} /></div>))}</div> : <p className="hint">Sem movimentações ainda.</p>}</section>
      <section className="card"><h3>Serviços mais realizados no mês</h3>{d.topServicos.length ? d.topServicos.map((t) => <p key={t.nome} className="row"><span>{t.nome}</span><b>{t.total}</b></p>) : <p className="hint">Conclua atendimentos para ver o ranking.</p>}</section>
      <section className="card"><h3>Próximos clientes</h3>{d.proximos.length ? d.proximos.map((a) => <p key={a.id} className="row"><span>{fmtDT(a.startsAt)} · {a.customer.name}</span><small>{a.service.name} · {a.professional.name}</small></p>) : <p className="hint">Nenhum agendamento futuro.</p>}</section>
    </div></div>);
}

function Agenda() {
  const [date, setDate] = useState(ymd()); const [view, setView] = useState('day');
  const range = view === 'day' ? [date, addDays(date, 1)] : view === 'week' ? [date, addDays(date, 7)] : [date.slice(0, 8) + '01', (() => { const d = new Date(date + 'T12:00:00'); d.setMonth(d.getMonth() + 1, 1); return ymd(d); })()];
  const [list, reload, e] = useLoad(() => api('GET', `/admin/appointments?from=${range[0]}&to=${range[1]}`), [range[0], range[1]]);
  const [pros] = useLoad(() => api('GET', '/admin/professionals'), []); const [svcs] = useLoad(() => api('GET', '/admin/services'), []);
  const [blocks, reloadB] = useLoad(() => api('GET', '/admin/blocks'), []);
  const [err, setErr] = useState(''); const [info, setInfo] = useState('');
  const act = async (id, body) => { try { const r = await api('PATCH', `/admin/appointments/${id}`, body); setErr(''); setInfo(r.whatsapp?.link ? 'Aviso ao cliente: abra o link do WhatsApp mostrado abaixo.' : ''); setLink(r.whatsapp?.link || ''); reload(); } catch (x) { setErr(x.message); } };
  const [link, setLink] = useState('');
  const [f, setF] = useState({ name: '', phone: '', serviceId: '', professionalId: '', when: '', encaixe: false });
  const create = async (ev) => { ev.preventDefault(); if (!f.when) return setErr('Informe data e hora do agendamento'); try { const r = await api('POST', '/admin/appointments', { name: f.name, phone: f.phone, serviceId: +f.serviceId, professionalId: +f.professionalId, startsAt: dt(f.when), encaixe: f.encaixe }); setLink(r.whatsapp?.link || ''); setErr(''); setF({ ...f, name: '', phone: '' }); reload(); } catch (x) { setErr(x.message); } };
  const [b, setB] = useState({ professionalId: '', from: '', to: '', reason: '' });
  const addBlock = async (ev) => { ev.preventDefault(); if (!b.from || !b.to) return setErr('Informe início e fim do bloqueio'); try { await api('POST', '/admin/blocks', { professionalId: b.professionalId ? +b.professionalId : null, startsAt: dt(b.from), endsAt: dt(b.to), reason: b.reason || undefined }); setB({ ...b, reason: '' }); setErr(''); reloadB(); } catch (x) { setErr(x.message); } };
  const byDay = {}; (list || []).forEach((a) => { const k = new Date(a.startsAt).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit' }); (byDay[k] ||= []).push(a); });
  return (<div>
    <div className="bar"><button className="btn ghost" onClick={() => setDate(addDays(date, view === 'day' ? -1 : view === 'week' ? -7 : -30))}>‹</button><DateInput value={date} onChange={setDate} />
      <button className="btn ghost" onClick={() => setDate(addDays(date, view === 'day' ? 1 : view === 'week' ? 7 : 30))}>›</button>
      {['day', 'week', 'month'].map((v) => <button key={v} className={'btn ghost' + (view === v ? ' on' : '')} onClick={() => setView(v)}>{{ day: 'Dia', week: 'Semana', month: 'Mês' }[v]}</button>)}</div>
    <Err m={err || e} />{info && <p className="msg">{info}</p>}{link && <p className="msg"><a href={link} target="_blank" rel="noreferrer">Abrir WhatsApp com a mensagem pronta</a> (não é envio automático)</p>}
    {Object.keys(byDay).length ? Object.entries(byDay).map(([k, items]) => (<section className="card" key={k}><h3>{k}</h3>{items.map((a) => (<div className="appt" key={a.id}>
      <div><b>{fmtT(a.startsAt)}</b> {a.customer.name} <small>{a.customer.phone}</small><br /><small>{a.service.name} · {a.professional.name} · {brl(a.priceCents)} · {STATUS[a.status]}</small></div>
      {a.status === 'CONFIRMED' && <div className="acts">
        <select defaultValue="" onChange={(e) => e.target.value && act(a.id, { action: 'done', method: e.target.value })}><option value="">Concluir…</option>{Object.entries(METHODS).map(([k2, v]) => <option key={k2} value={k2}>{v}</option>)}</select>
        <button className="btn ghost" onClick={() => { const v = prompt('Novo horário (dd/mm/aaaa hh:mm)'); if (!v) return; const m = v.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2})$/); const iso = m && brToIso(`${m[1]}/${m[2]}/${m[3]}`); if (!iso) return setErr('Use o formato dd/mm/aaaa hh:mm, por exemplo 15/12/2026 14:30'); act(a.id, { action: 'reschedule', startsAt: dt(`${iso}T${m[4]}:${m[5]}`) }); }}>Remarcar</button>
        <button className="btn ghost" onClick={() => act(a.id, { action: 'no_show' })}>Faltou</button>
        <button className="btn ghost" onClick={() => confirm('Cancelar agendamento?') && act(a.id, { action: 'cancel' })}>Cancelar</button></div>}</div>))}</section>)) : <p className="hint">Nenhum agendamento neste período.</p>}
    <form className="card" onSubmit={create}><h3>Novo agendamento ou encaixe</h3><div className="fields">
      <input required placeholder="Nome" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /><input required placeholder="WhatsApp com DDD" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
      <select required value={f.serviceId} onChange={(e) => setF({ ...f, serviceId: e.target.value })}><option value="">Serviço</option>{(svcs || []).filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
      <select required value={f.professionalId} onChange={(e) => setF({ ...f, professionalId: e.target.value })}><option value="">Profissional</option>{(pros || []).filter((p) => p.active).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
      <DateTimeInput value={f.when} onChange={(v) => setF({ ...f, when: v })} />
      <label className="chk"><input type="checkbox" checked={f.encaixe} onChange={(e) => setF({ ...f, encaixe: e.target.checked })} /> Encaixe (fora do expediente, sem sobrepor outro cliente)</label></div><button className="btn">Agendar</button></form>
    <form className="card" onSubmit={addBlock}><h3>Bloquear horário, folga, férias ou feriado</h3><div className="fields">
      <select value={b.professionalId} onChange={(e) => setB({ ...b, professionalId: e.target.value })}><option value="">Toda a barbearia</option>{(pros || []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
      <label className="lbl">Início<DateTimeInput value={b.from} onChange={(v) => setB({ ...b, from: v })} /></label><label className="lbl">Fim<DateTimeInput value={b.to} onChange={(v) => setB({ ...b, to: v })} /></label>
      <input placeholder="Motivo (ex.: férias, feriado)" value={b.reason} onChange={(e) => setB({ ...b, reason: e.target.value })} /></div><button className="btn">Bloquear</button>
      {(blocks || []).map((k) => <p className="row" key={k.id}><span>{fmtDT(k.startsAt)} → {fmtDT(k.endsAt)} · {k.professional?.name || 'Todos'} {k.reason && `· ${k.reason}`}</span><button type="button" className="btn ghost" onClick={async () => { await api('DELETE', `/admin/blocks/${k.id}`); reloadB(); }}>Remover</button></p>)}</form>
  </div>);
}

function Cadastros() {
  const [svcs, rs] = useLoad(() => api('GET', '/admin/services'), []); const [pros, rp] = useLoad(() => api('GET', '/admin/professionals'), []);
  const [err, setErr] = useState(''); const [s, setS] = useState({ name: '', description: '', price: '', durationMin: 30 }); const [p, setP] = useState({ name: '', workStart: '09:00', workEnd: '19:00', serviceIds: [] });
  const run = async (fn) => { try { await fn(); setErr(''); rs(); rp(); } catch (x) { setErr(x.message); } };
  const DAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  return (<div><Err m={err} />
    <section className="card"><h3>Serviços</h3>{(svcs || []).map((x) => <p className="row" key={x.id}><span>{x.name} · {brl(x.priceCents)} · {x.durationMin} min {!x.active && '(inativo)'}</span>
      <span><button className="btn ghost" onClick={() => { const v = prompt('Novo preço (R$)', (x.priceCents / 100).toFixed(2)); if (v) run(() => api('PUT', `/admin/services/${x.id}`, { priceCents: toCents(v) })); }}>Preço</button>
        <button className="btn ghost" onClick={() => run(() => api('PUT', `/admin/services/${x.id}`, { active: !x.active }))}>{x.active ? 'Desativar' : 'Ativar'}</button></span></p>)}
      <form className="fields" onSubmit={(e) => { e.preventDefault(); run(() => api('POST', '/admin/services', { name: s.name, description: s.description || null, priceCents: toCents(s.price), durationMin: +s.durationMin })); }}>
        <input required placeholder="Nome" value={s.name} onChange={(e) => setS({ ...s, name: e.target.value })} /><input placeholder="Descrição" value={s.description} onChange={(e) => setS({ ...s, description: e.target.value })} />
        <input required placeholder="Preço (R$)" value={s.price} onChange={(e) => setS({ ...s, price: e.target.value })} /><input required type="number" min="5" step="5" value={s.durationMin} onChange={(e) => setS({ ...s, durationMin: e.target.value })} /><button className="btn">Adicionar serviço</button></form></section>
    <section className="card"><h3>Profissionais e jornada</h3>{(pros || []).map((x) => <div className="appt" key={x.id}><div><b>{x.name}</b> {!x.active && '(inativo)'}<br /><small>{x.workStart}–{x.workEnd} · {x.workDays.map((d) => DAYS[d]).join(', ')} · {x.services.length} serviço(s)</small></div>
      <div className="acts"><button className="btn ghost" onClick={() => { const v = prompt('Jornada HH:MM-HH:MM', `${x.workStart}-${x.workEnd}`); const m = v?.match(/^(\d\d:\d\d)-(\d\d:\d\d)$/); if (m) run(() => api('PUT', `/admin/professionals/${x.id}`, { name: x.name, workStart: m[1], workEnd: m[2] })); }}>Jornada</button>
        <button className="btn ghost" onClick={() => { const v = prompt('Dias de trabalho (0=Dom … 6=Sáb), separados por vírgula', x.workDays.join(',')); if (v) run(() => api('PUT', `/admin/professionals/${x.id}`, { name: x.name, workDays: v.split(',').map((n) => +n.trim()) })); }}>Dias</button>
        <button className="btn ghost" onClick={() => run(() => api('PUT', `/admin/professionals/${x.id}`, { name: x.name, active: !x.active }))}>{x.active ? 'Desativar' : 'Ativar'}</button></div></div>)}
      <form className="fields" onSubmit={(e) => { e.preventDefault(); run(() => api('POST', '/admin/professionals', p)); }}>
        <input required placeholder="Nome" value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} /><TimeInput value={p.workStart} onChange={(v) => setP({ ...p, workStart: v })} /><TimeInput value={p.workEnd} onChange={(v) => setP({ ...p, workEnd: v })} />
        <div className="chips">{(svcs || []).map((x) => <label key={x.id} className="chk"><input type="checkbox" checked={p.serviceIds.includes(x.id)} onChange={(e) => setP({ ...p, serviceIds: e.target.checked ? [...p.serviceIds, x.id] : p.serviceIds.filter((i) => i !== x.id) })} />{x.name}</label>)}</div>
        <button className="btn">Adicionar profissional</button></form></section></div>);
}

function Clientes() {
  const [list, r, e] = useLoad(() => api('GET', '/admin/customers'), []); const [q, setQ] = useState('');
  return (<div><input placeholder="Buscar por nome ou telefone" value={q} onChange={(e2) => setQ(e2.target.value)} /><Err m={e} />
    {(list || []).filter((c) => (c.name + c.phone).toLowerCase().includes(q.toLowerCase())).map((c) => (<section className="card" key={c.id}>
      <p className="row"><b>{c.name}</b><span>{c.phone} · gasto total {brl(c.totalSpentCents)}</span></p>
      <small>{c.history.length} atendimento(s) · {c.upcoming.length} futuro(s){c.upcoming[0] && ` · próximo: ${fmtDT(c.upcoming[0].startsAt)}`}</small>
      <p className="row"><small>{c.notes || 'Sem observações'}</small><button className="btn ghost" onClick={async () => { const v = prompt('Observações', c.notes || ''); if (v !== null) { await api('PUT', `/admin/customers/${c.id}`, { notes: v }); r(); } }}>Editar observação</button></p>
      {c.history.slice(0, 5).map((a) => <small key={a.id} className="blk">{fmtDT(a.startsAt)} · {a.service.name} · {brl(a.priceCents)}</small>)}</section>))}
    {list && !list.length && <p className="hint">Os clientes aparecem aqui após o primeiro agendamento.</p>}</div>);
}

function Financeiro() {
  const [date, setDate] = useState(ymd()); const [c, r, e] = useLoad(() => api('GET', `/admin/cash/${date}`), [date]);
  const [m, setM] = useState({ type: 'IN', method: 'CASH', category: 'Outras receitas', description: '', amount: '' }); const [err, setErr] = useState('');
  const [month, setMonth] = useState(ymd().slice(0, 7)); const [rep] = useLoad(() => api('GET', `/admin/reports/monthly?month=${month}`), [month, c]);
  const run = async (fn) => { try { await fn(); setErr(''); r(); } catch (x) { setErr(x.message); } };
  const CATS = { IN: ['Serviço', 'Outras receitas'], OUT: ['Despesa fixa', 'Despesa variável', 'Produtos', 'Salários'] };
  return (<div><div className="bar"><DateInput value={date} onChange={setDate} /></div><Err m={err || e} />
    {c && <><div className="kpis">{[['Saldo inicial (herdado)', brl(c.openingCents)], ['Entradas', brl(c.entradasCents)], ['Saídas', brl(c.saidasCents)], ['Saldo final', brl(c.saldoFinalCents)]].map(([k, v]) => <div className="kpi" key={k}><small>{k}</small><b>{v}</b></div>)}</div>
      {c.canSetOpening && <section className="card"><p className="row"><span>Este é o primeiro dia do caixa. Informe quanto já havia no caixa para começar.</span>
        <button className="btn ghost" onClick={() => { const v = prompt('Saldo inicial do caixa (R$)', (c.openingCents / 100).toFixed(2).replace('.', ',')); if (v !== null && v.trim() !== '' && !Number.isNaN(toCents(v))) run(() => api('PUT', `/admin/cash/${date}/opening`, { amountCents: toCents(v) })); }}>Definir saldo inicial</button></p></section>}
      <section className="card"><p className="row"><b>Caixa {c.closed ? 'fechado' : 'aberto'}</b>
        {c.closed ? <button className="btn ghost" onClick={() => run(() => api('POST', `/admin/cash/${date}/reopen`))}>Reabrir caixa</button> : <button className="btn" onClick={() => confirm('Conferido? Fechar o caixa deste dia.') && run(() => api('POST', `/admin/cash/${date}/close`))}>Conferir e fechar</button>}</p>
        <small>O saldo final vira o saldo inicial do próximo dia, sem contar como receita.</small></section>
      {!c.closed && <form className="card" onSubmit={(ev) => { ev.preventDefault(); run(() => api('POST', '/admin/movements', { date, type: m.type, method: m.method, category: m.category, description: m.description || undefined, amountCents: toCents(m.amount) })); setM({ ...m, description: '', amount: '' }); }}><h3>Novo lançamento</h3><div className="fields">
        <select value={m.type} onChange={(x) => setM({ ...m, type: x.target.value, category: CATS[x.target.value][0] })}><option value="IN">Entrada</option><option value="OUT">Saída</option></select>
        <select value={m.category} onChange={(x) => setM({ ...m, category: x.target.value })}>{CATS[m.type].map((k) => <option key={k}>{k}</option>)}</select>
        <select value={m.method} onChange={(x) => setM({ ...m, method: x.target.value })}>{Object.entries(METHODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <input placeholder="Descrição" value={m.description} onChange={(x) => setM({ ...m, description: x.target.value })} /><input required placeholder="Valor (R$)" value={m.amount} onChange={(x) => setM({ ...m, amount: x.target.value })} /></div><button className="btn">Lançar</button></form>}
      <section className="card"><h3>Movimentações do dia</h3>{c.moves.length ? c.moves.map((x) => <p className="row" key={x.id}><span>{x.category}{x.description && ` · ${x.description}`} <small>{METHODS[x.method]}</small></span><b className={x.type === 'IN' ? 'pos' : 'neg'}>{x.type === 'IN' ? '+' : '−'}{brl(x.amountCents)}</b></p>) : <p className="hint">Nenhum lançamento neste dia.</p>}</section></>}
    <section className="card"><div className="row"><h3>Relatório mensal</h3><MonthInput value={month} onChange={setMonth} /></div>
      {rep && <><p className="row"><span>Entradas</span><b>{brl(rep.entradasCents)}</b></p><p className="row"><span>Saídas</span><b>{brl(rep.saidasCents)}</b></p><p className="row"><span>Lucro</span><b className={rep.lucroCents >= 0 ? 'pos' : 'neg'}>{brl(rep.lucroCents)}</b></p>
        {rep.detalhes.map((d, i) => <small className="blk" key={i}>{d.type === 'IN' ? 'Entrada' : 'Saída'} · {d.category} · {METHODS[d.method]}: {brl(d.totalCents)}</small>)}</>}</section></div>);
}


function Lembretes() {
  const [date, setDate] = useState(addDays(ymd(), 1));
  const [list, reload, e] = useLoad(() => api('GET', `/admin/reminders?date=${date}`), [date]);
  const pending = (list || []).filter((a) => !a.reminderSent).length;
  const sent = async (a) => { await api('POST', `/admin/appointments/${a.id}/reminded`); setTimeout(reload, 600); };
  return (<div><div className="bar"><button className="btn ghost" onClick={() => setDate(addDays(date, -1))}>‹</button><DateInput value={date} onChange={setDate} /><button className="btn ghost" onClick={() => setDate(addDays(date, 1))}>›</button>
    <button className="btn ghost" onClick={() => setDate(ymd())}>Hoje</button><button className="btn ghost" onClick={() => setDate(addDays(ymd(), 1))}>Amanhã</button></div><Err m={e} />
    <section className="card"><h3>Lembretes para este dia</h3>
      <small>Cada botão abre o seu WhatsApp com a mensagem pronta; você só toca em enviar. {list && `${pending} de ${list.length} ainda sem lembrete.`}</small>
      {(list || []).map((a) => (<div className="appt" key={a.id}><div><b>{fmtT(a.startsAt)}</b> {a.customer} <small>{a.phone}</small><br /><small>{a.service} · {a.professional}</small></div>
        <div className="acts">{a.reminderSent && <small className="pos">Lembrete enviado</small>}<a className={'btn' + (a.reminderSent ? ' ghost' : '')} href={a.link} target="_blank" rel="noreferrer" onClick={() => sent(a)}>{a.reminderSent ? 'Enviar de novo' : 'Lembrar no WhatsApp'}</a></div></div>))}
      {list && !list.length && <p className="hint">Nenhum agendamento confirmado neste dia.</p>}</section></div>);
}

function Conta() {
  const [p, setP] = useState({ current: '', next: '' }); const [msg, setMsg] = useState(''); const [err, setErr] = useState('');
  const [users, ru] = useLoad(() => api('GET', '/admin/users').catch(() => []), []); const [u, setU] = useState({ name: '', email: '', password: '', role: 'BARBER' });
  const go = async (fn, ok) => { try { await fn(); setErr(''); setMsg(ok); } catch (x) { setMsg(''); setErr(x.message); } };
  return (<><section className="card"><h3>Trocar minha senha</h3><form onSubmit={(e) => { e.preventDefault(); go(() => api('PUT', '/auth/password', p).then(() => setP({ current: '', next: '' })), 'Senha alterada.'); }}>
    <label>Senha atual<input type="password" required value={p.current} onChange={(e) => setP({ ...p, current: e.target.value })} /></label>
    <label>Nova senha (mínimo 8 caracteres)<input type="password" required minLength={8} value={p.next} onChange={(e) => setP({ ...p, next: e.target.value })} /></label><button className="btn">Salvar nova senha</button></form>
    <Err m={err} />{msg && <p className="msg">{msg}</p>}</section>
    <section className="card"><h3>Usuários</h3>{(users || []).map((x) => <p className="row" key={x.id}><span>{x.name} · {x.email}</span><small>{x.role === 'ADMIN' ? 'Administrador' : 'Barbeiro (só consulta)'}</small></p>)}
      <form className="fields" onSubmit={(e) => { e.preventDefault(); go(() => api('POST', '/admin/users', u).then(() => { setU({ ...u, name: '', email: '', password: '' }); ru(); }), 'Usuário criado.'); }}>
        <input required placeholder="Nome" value={u.name} onChange={(e) => setU({ ...u, name: e.target.value })} /><input required type="email" placeholder="E-mail" value={u.email} onChange={(e) => setU({ ...u, email: e.target.value })} />
        <input required type="password" minLength={8} placeholder="Senha inicial (mín. 8)" value={u.password} onChange={(e) => setU({ ...u, password: e.target.value })} />
        <select value={u.role} onChange={(e) => setU({ ...u, role: e.target.value })}><option value="BARBER">Barbeiro (só consulta)</option><option value="ADMIN">Administrador</option></select><button className="btn">Criar usuário</button></form></section></>);
}

function Config() {
  const [s, r, e] = useLoad(() => api('GET', '/admin/settings'), []); const [err, setErr] = useState(''); const [logs] = useLoad(() => api('GET', '/admin/audit'), []);
  const save = async (v) => { try { await api('PUT', '/admin/settings', v); r(); setErr(''); } catch (x) { setErr(x.message); } };
  if (!s) return <Err m={e} />;
  return (<div><Err m={err} /><section className="card"><h3>Notificações por WhatsApp</h3>
    <label className="chk"><input type="checkbox" checked={s.notifyEnabled} onChange={(x) => save({ ...s, notifyEnabled: x.target.checked })} /> Enviar avisos de confirmação, cancelamento e alteração</label>
    <label className="chk"><input type="checkbox" checked={s.reminderEnabled} onChange={(x) => save({ ...s, reminderEnabled: x.target.checked })} /> Enviar lembrete 2 horas antes</label>
    <label>Cliente pode cancelar até (horas antes)<input type="number" min="0" value={s.cancelHoursBefore} onChange={(x) => save({ ...s, cancelHoursBefore: +x.target.value })} /></label>
    <small>Sem WHATSAPP_TOKEN e WHATSAPP_PHONE_ID no servidor, o sistema só gera links do WhatsApp; nada é enviado automaticamente.</small></section>
    <Conta />
    <section className="card"><h3>Histórico de alterações</h3>{(logs || []).slice(0, 30).map((l) => <small className="blk" key={l.id}>{fmtDT(l.createdAt)} · {l.action}</small>)}</section></div>);
}

const TABS = { Painel: Dashboard, Agenda, Lembretes, Clientes, Cadastros, Financeiro, Config };
export default function Admin() {
  const [ok, setOk] = useState(!!localStorage.getItem('token')); const [tab, setTab] = useState('Painel');
  if (!ok) return <Login onOk={() => setOk(true)} />;
  const T = TABS[tab];
  return (<div className="adm"><header className="brand"><span className="pole" /><h1>Barbearia</h1><nav>{Object.keys(TABS).map((k) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{k}</button>)}</nav>
    <button className="btn ghost" onClick={() => { localStorage.removeItem('token'); setOk(false); }}>Sair</button></header><main><T key={tab} /></main></div>);
}
