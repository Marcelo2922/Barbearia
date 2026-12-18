import { useEffect, useRef, useState } from 'react';

// Campos de data e hora sempre no padrão brasileiro (dd/mm/aaaa e 24 h), independente do idioma do navegador.
const pad = (n) => String(n).padStart(2, '0');
export const isoToBr = (iso) => (/^\d{4}-\d{2}-\d{2}$/.test(iso || '') ? `${iso.slice(8)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');
export const brToIso = (br) => {
  const m = br.match(/^(\d{2})\/(\d{2})\/(\d{4})$/); if (!m) return '';
  const [d, mo, y] = [+m[1], +m[2], +m[3]]; const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d ? `${y}-${pad(mo)}-${pad(d)}` : '';
};
const maskDate = (v) => { const d = v.replace(/\D/g, '').slice(0, 8); return d.length > 4 ? `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}` : d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d; };
const maskTime = (v) => { const d = v.replace(/\D/g, '').slice(0, 4); return d.length > 2 ? `${d.slice(0, 2)}:${d.slice(2)}` : d; };
const maskMonth = (v) => { const d = v.replace(/\D/g, '').slice(0, 6); return d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d; };
const validTime = (t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
const validMonth = (t) => /^(0[1-9]|1[0-2])\/\d{4}$/.test(t);

export function DateInput({ value, onChange, min, required = true, className }) {
  const [txt, setTxt] = useState(isoToBr(value)); const pick = useRef(null);
  useEffect(() => setTxt(isoToBr(value)), [value]);
  const change = (e) => { const t = maskDate(e.target.value); setTxt(t); const iso = brToIso(t); if (iso && (!min || iso >= min)) onChange(iso); else if (!t) onChange(''); };
  return (<span className={'dateinp ' + (className || '')}>
    <input inputMode="numeric" placeholder="dd/mm/aaaa" maxLength={10} required={required} pattern="\d{2}/\d{2}/\d{4}" value={txt} onChange={change} onBlur={() => setTxt(isoToBr(value))} aria-label="Data (dia/mês/ano)" />
    <input ref={pick} type="date" tabIndex={-1} aria-hidden="true" className="nativepick" min={min} value={value || ''} onChange={(e) => e.target.value && onChange(e.target.value)} />
    <button type="button" className="btn ghost cal" onClick={() => pick.current?.showPicker?.()} aria-label="Abrir calendário">Calendário</button></span>);
}

export function TimeInput({ value, onChange, required = true }) {
  const [txt, setTxt] = useState(value || ''); useEffect(() => setTxt(value || ''), [value]);
  const change = (e) => { const t = maskTime(e.target.value); setTxt(t); if (validTime(t)) onChange(t); else if (!t) onChange(''); };
  return <input inputMode="numeric" placeholder="hh:mm" maxLength={5} required={required} pattern="([01]\d|2[0-3]):[0-5]\d" value={txt} onChange={change} onBlur={() => setTxt(value || '')} aria-label="Hora (24 horas)" className="timeinp" />;
}

export function MonthInput({ value, onChange }) {
  const br = (v) => (/^\d{4}-\d{2}$/.test(v || '') ? `${v.slice(5)}/${v.slice(0, 4)}` : '');
  const [txt, setTxt] = useState(br(value)); useEffect(() => setTxt(br(value)), [value]);
  const change = (e) => { const t = maskMonth(e.target.value); setTxt(t); if (validMonth(t)) onChange(`${t.slice(3)}-${t.slice(0, 2)}`); };
  return <input inputMode="numeric" placeholder="mm/aaaa" maxLength={7} value={txt} onChange={change} onBlur={() => setTxt(br(value))} aria-label="Mês (mês/ano)" className="timeinp" />;
}

// value no formato "AAAA-MM-DDTHH:mm" (ou vazio enquanto incompleto)
export function DateTimeInput({ value, onChange }) {
  const [d, setD] = useState(value ? value.slice(0, 10) : ''); const [t, setT] = useState(value ? value.slice(11, 16) : '');
  useEffect(() => { if (!value) { setD(''); setT(''); } }, [value]);
  const up = (nd, nt) => onChange(nd && nt ? `${nd}T${nt}` : '');
  return (<span className="dtinp"><DateInput value={d} onChange={(x) => { setD(x); up(x, t); }} /><TimeInput value={t} onChange={(x) => { setT(x); up(d, x); }} /></span>);
}
