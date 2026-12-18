import { useEffect, useState } from 'react';
import { DateInput } from './inputs.jsx';
import { api, brl, fmtDT, fmtT, ymd } from './api.js';

function Manage({ token }) {
  const [a, setA] = useState(null); const [err, setErr] = useState('');
  useEffect(() => { api('GET', `/public/appointments/${token}`).then(setA).catch((e) => setErr(e.message)); }, [token]);
  const cancel = async () => { if (!confirm('Cancelar este agendamento?')) return; try { setA(await api('POST', `/public/appointments/${token}/cancel`).then((x) => ({ ...a, ...x }))); } catch (e) { setErr(e.message); } };
  if (err && !a) return <p className="msg err">{err}</p>;
  if (!a) return <p>Carregando…</p>;
  return (<div className="card"><h2>Seu agendamento</h2>
    <p><b>{a.service.name}</b> com {a.professional.name}</p><p>{fmtDT(a.startsAt)} · {brl(a.priceCents)}</p>
    <p>Situação: <b>{{ CONFIRMED: 'Confirmado', CANCELED: 'Cancelado', DONE: 'Concluído', NO_SHOW: 'Não compareceu' }[a.status]}</b></p>
    {err && <p className="msg err">{err}</p>}
    {a.status === 'CONFIRMED' && <button className="btn ghost" onClick={cancel}>Cancelar agendamento</button>}</div>);
}

export default function Public() {
  const m = location.pathname.match(/^\/meu\/(\w+)/);
  const [services, setServices] = useState([]); const [pros, setPros] = useState([]);
  const [svc, setSvc] = useState(null); const [pro, setPro] = useState(null); const [date, setDate] = useState(ymd());
  const [slots, setSlots] = useState(null); const [slot, setSlot] = useState(null);
  const [name, setName] = useState(''); const [phone, setPhone] = useState(''); const [err, setErr] = useState(''); const [done, setDone] = useState(null); const [busy, setBusy] = useState(false);
  useEffect(() => { api('GET', '/public/services').then(setServices); api('GET', '/public/professionals').then(setPros); }, []);
  const avail = svc ? pros.filter((p) => svc.professionals.some((x) => x.professionalId === p.id)) : [];
  useEffect(() => { setSlot(null); setSlots(null); if (svc && pro) api('GET', `/public/slots?professionalId=${pro.id}&serviceId=${svc.id}&date=${date}`).then(setSlots).catch((e) => setErr(e.message)); }, [svc, pro, date]);
  const confirm_ = async (e) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try { setDone(await api('POST', '/public/appointments', { professionalId: pro.id, serviceId: svc.id, startsAt: slot, name, phone })); }
    catch (x) { setErr(x.message); setSlot(null); api('GET', `/public/slots?professionalId=${pro.id}&serviceId=${svc.id}&date=${date}`).then(setSlots); }
    setBusy(false);
  };
  return (<div className="pub"><header className="brand"><span className="pole" /><h1>Agende seu horário</h1></header>
    <main>
      {m ? <Manage token={m[1]} /> : done ? (
        <div className="card ok"><h2>Horário confirmado</h2><p><b>{svc.name}</b> com {pro.name}</p><p>{fmtDT(done.startsAt)}</p>
          <p>Guarde este link para consultar ou cancelar:<br /><a href={`/meu/${done.token}`}>{location.origin}/meu/{done.token}</a></p>
          {done.whatsapp?.sent && <p className="msg">Confirmação enviada pelo WhatsApp.</p>}
          {done.whatsapp?.link && <a className="btn" href={done.whatsapp.link} target="_blank" rel="noreferrer">Enviar confirmação pelo WhatsApp</a>}
          {done.whatsapp?.link && <p className="hint">Este botão apenas abre o WhatsApp com a mensagem pronta; nada é enviado automaticamente.</p>}</div>
      ) : (<>
        <section className="card"><h2>1. Serviço</h2><div className="opts">
          {services.map((s) => (<button key={s.id} className={'opt' + (svc?.id === s.id ? ' on' : '')} onClick={() => { setSvc(s); setPro(null); }}><b>{s.name}</b><span>{brl(s.priceCents)} · {s.durationMin} min</span>{s.description && <small>{s.description}</small>}</button>))}</div></section>
        {svc && <section className="card"><h2>2. Profissional</h2><div className="opts">
          {avail.map((p) => (<button key={p.id} className={'opt' + (pro?.id === p.id ? ' on' : '')} onClick={() => setPro(p)}><b>{p.name}</b></button>))}
          {!avail.length && <p>Nenhum profissional disponível para este serviço.</p>}</div></section>}
        {svc && pro && <section className="card"><h2>3. Dia e horário</h2>
          <DateInput min={ymd()} value={date} onChange={setDate} />
          {slots === null ? <p>Buscando horários…</p> : slots.length ? <div className="slots">{slots.map((s) => (<button key={s} className={'slot' + (slot === s ? ' on' : '')} onClick={() => setSlot(s)}>{fmtT(s)}</button>))}</div> : <p className="hint">Sem horários livres neste dia. Tente outra data.</p>}</section>}
        {slot && <form className="card" onSubmit={confirm_}><h2>4. Seus dados</h2>
          <label>Nome<input required minLength={2} value={name} onChange={(e) => setName(e.target.value)} /></label>
          <label>WhatsApp com DDD<input required inputMode="tel" pattern="[0-9 ()+-]{10,}" placeholder="(48) 99999-9999" value={phone} onChange={(e) => setPhone(e.target.value)} /></label>
          {err && <p className="msg err">{err}</p>}
          <button className="btn" disabled={busy}>Confirmar agendamento</button></form>}
        {!slot && err && <p className="msg err">{err}</p>}
      </>)}
    </main></div>);
}
