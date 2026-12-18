import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { z } from 'zod';
import { PrismaClient } from '@prisma/client';
import { notify, getSettings, startReminders, whatsappLink } from './whatsapp.js';

export const prisma = new PrismaClient();
const OFFSET = Number(process.env.TZ_OFFSET_MIN ?? -180); // fuso da barbearia (padrão Brasília)
const app = express();
app.use(cors());
app.use(express.json());

const SLOT_MIN = 15;
const day = (s) => new Date(`${s}T00:00:00.000Z`);
const localStart = (s) => new Date(day(s).getTime() - OFFSET * 60000);
const hm = (d, t) => { const [h, m] = t.split(':').map(Number); return new Date(d.getTime() + (h * 60 + m - OFFSET) * 60000); };
const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);
// Para 1 instancia do servidor, as reservas passam por esta fila em memoria
// (protecao contra 2 reservas simultaneas no mesmo horario).
let bookingQueue = Promise.resolve();
const withBookingLock = (fn) => { const run = bookingQueue.then(fn, fn); bookingQueue = run.then(() => undefined, () => undefined); return run; };

// ---------- Auth ----------
const auth = (roles) => (req, res, next) => {
  try {
    const p = jwt.verify((req.headers.authorization || '').replace('Bearer ', ''), process.env.JWT_SECRET);
    if (roles && !roles.includes(p.role)) return res.status(403).json({ error: 'Sem permissão' });
    req.user = p; next();
  } catch { res.status(401).json({ error: 'Não autenticado' }); }
};
app.post('/api/auth/login', wrap(async (req, res) => {
  const { email, password } = z.object({ email: z.string().email(), password: z.string().min(1) }).parse(req.body);
  const u = await prisma.user.findUnique({ where: { email } });
  if (!u || !(await bcrypt.compare(password, u.passwordHash))) return res.status(401).json({ error: 'E-mail ou senha incorretos' });
  res.json({ token: jwt.sign({ id: u.id, role: u.role }, process.env.JWT_SECRET, { expiresIn: '12h' }), name: u.name });
}));

// ---------- Disponibilidade ----------
export async function availableSlots(professionalId, serviceId, dateStr) {
  const [pro, svc] = await Promise.all([
    prisma.professional.findUnique({ where: { id: professionalId } }),
    prisma.service.findUnique({ where: { id: serviceId } })]);
  if (!pro?.active || !svc?.active) return [];
  const d = day(dateStr);
  const workDays = Array.isArray(pro.workDays) ? pro.workDays : JSON.parse(pro.workDays);
  if (!workDays.includes(d.getUTCDay())) return [];
  const open = hm(d, pro.workStart), close = hm(d, pro.workEnd);
  const [appts, blocks] = await Promise.all([
    prisma.appointment.findMany({ where: { professionalId, status: { in: ['CONFIRMED', 'DONE'] }, startsAt: { lt: close }, endsAt: { gt: open } } }),
    prisma.block.findMany({ where: { OR: [{ professionalId }, { professionalId: null }], startsAt: { lt: close }, endsAt: { gt: open } } })]);
  const busy = [...appts, ...blocks];
  const out = [];
  for (let t = open.getTime(); t + svc.durationMin * 60000 <= close.getTime(); t += SLOT_MIN * 60000) {
    const e = t + svc.durationMin * 60000;
    if (t > Date.now() && !busy.some((b) => b.startsAt.getTime() < e && b.endsAt.getTime() > t)) out.push(new Date(t).toISOString());
  }
  return out;
}

// ---------- Público ----------
app.get('/api/public/services', wrap(async (_q, res) => res.json(await prisma.service.findMany({ where: { active: true }, include: { professionals: true } }))));
app.get('/api/public/professionals', wrap(async (_q, res) => res.json(await prisma.professional.findMany({ where: { active: true }, select: { id: true, name: true } }))));
app.get('/api/public/slots', wrap(async (req, res) => {
  const q = z.object({ professionalId: z.coerce.number(), serviceId: z.coerce.number(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).parse(req.query);
  res.json(await availableSlots(q.professionalId, q.serviceId, q.date));
}));
app.post('/api/public/appointments', wrap((req, res) => withBookingLock(async () => {
  const b = z.object({ professionalId: z.number(), serviceId: z.number(), startsAt: z.string().datetime(), name: z.string().min(2), phone: z.string().min(10) }).parse(req.body);
  const svc = await prisma.service.findUnique({ where: { id: b.serviceId } });
  const start = new Date(b.startsAt);
  const slots = await availableSlots(b.professionalId, b.serviceId, b.startsAt.slice(0, 10));
  if (!svc || !slots.includes(start.toISOString())) return res.status(409).json({ error: 'Horário indisponível. Escolha outro.' });
  const phone = b.phone.replace(/\D/g, '');
  try {
    const customer = await prisma.customer.upsert({ where: { phone }, update: { name: b.name }, create: { name: b.name, phone } });
    const a = await prisma.appointment.create({ data: { professionalId: b.professionalId, serviceId: svc.id, customerId: customer.id,
      startsAt: start, endsAt: new Date(start.getTime() + svc.durationMin * 60000), priceCents: svc.priceCents, token: crypto.randomBytes(16).toString('hex') } });
    const wa = await notify(prisma, 'confirm', { phone, name: b.name, when: start, service: svc.name, token: a.token });
    res.status(201).json({ id: a.id, token: a.token, startsAt: a.startsAt, whatsapp: wa });
  } catch (e) {
    if (String(e.message).includes('appt_no_overlap')) return res.status(409).json({ error: 'Esse horário acabou de ser reservado. Escolha outro.' });
    throw e;
  }
})));
app.get('/api/public/appointments/:token', wrap(async (req, res) => {
  const a = await prisma.appointment.findUnique({ where: { token: req.params.token }, include: { service: true, professional: true } });
  a ? res.json(a) : res.status(404).json({ error: 'Agendamento não encontrado' });
}));
app.post('/api/public/appointments/:token/cancel', wrap(async (req, res) => {
  const a = await prisma.appointment.findUnique({ where: { token: req.params.token } });
  if (!a || a.status !== 'CONFIRMED') return res.status(404).json({ error: 'Agendamento não encontrado' });
  const hrs = (await getSettings(prisma)).cancelHoursBefore;
  if (a.startsAt.getTime() - Date.now() < hrs * 3600000) return res.status(400).json({ error: `Cancelamento só até ${hrs} hora(s) antes` });
  res.json(await prisma.appointment.update({ where: { id: a.id }, data: { status: 'CANCELED' } }));
}));
// ---------- Admin: cadastros ----------
const A = auth(['ADMIN']);
const audit = (req, action, detail) => prisma.auditLog.create({ data: { userId: req.user.id, action, detail } });
const proSchema = z.object({ name: z.string().min(2), active: z.boolean().optional(), workStart: z.string().regex(/^\d\d:\d\d$/).optional(), workEnd: z.string().regex(/^\d\d:\d\d$/).optional(), workDays: z.array(z.number().min(0).max(6)).optional(), serviceIds: z.array(z.number()).optional() });
const setServices = (id, ids = []) => prisma.$transaction([prisma.professionalService.deleteMany({ where: { professionalId: id } }), prisma.professionalService.createMany({ data: ids.map((serviceId) => ({ professionalId: id, serviceId })) })]);
app.get('/api/admin/professionals', auth(), wrap(async (_q, res) => res.json(await prisma.professional.findMany({ include: { services: true }, orderBy: { id: 'asc' } }))));
app.post('/api/admin/professionals', A, wrap(async (req, res) => { const { serviceIds, ...d } = proSchema.parse(req.body); const p = await prisma.professional.create({ data: d }); await setServices(p.id, serviceIds); await audit(req, 'professional.create', p); res.status(201).json(p); }));
app.put('/api/admin/professionals/:id', A, wrap(async (req, res) => { const id = +req.params.id; const { serviceIds, ...d } = proSchema.partial().parse(req.body); const p = await prisma.professional.update({ where: { id }, data: d }); if (serviceIds) await setServices(id, serviceIds); await audit(req, 'professional.update', p); res.json(p); }));
const svcSchema = z.object({ name: z.string().min(2), description: z.string().optional().nullable(), priceCents: z.number().int().min(0), durationMin: z.number().int().min(5), active: z.boolean().optional() });
app.get('/api/admin/services', auth(), wrap(async (_q, res) => res.json(await prisma.service.findMany({ orderBy: { id: 'asc' } }))));
app.post('/api/admin/services', A, wrap(async (req, res) => { const s = await prisma.service.create({ data: svcSchema.parse(req.body) }); await audit(req, 'service.create', s); res.status(201).json(s); }));
app.put('/api/admin/services/:id', A, wrap(async (req, res) => { const s = await prisma.service.update({ where: { id: +req.params.id }, data: svcSchema.partial().parse(req.body) }); await audit(req, 'service.update', s); res.json(s); }));
app.get('/api/admin/customers', auth(), wrap(async (_q, res) => {
  const cs = await prisma.customer.findMany({ include: { appointments: { include: { service: true }, orderBy: { startsAt: 'desc' } } }, orderBy: { name: 'asc' } });
  res.json(cs.map((c) => ({ id: c.id, name: c.name, phone: c.phone, notes: c.notes,
    totalSpentCents: c.appointments.filter((a) => a.status === 'DONE').reduce((t, a) => t + a.priceCents, 0),
    history: c.appointments.filter((a) => a.status === 'DONE'), upcoming: c.appointments.filter((a) => a.status === 'CONFIRMED' && a.startsAt > new Date()) })));
}));
app.post('/api/admin/customers', A, wrap(async (req, res) => { const b = z.object({ name: z.string().min(2), phone: z.string().min(10), notes: z.string().optional() }).parse(req.body); res.status(201).json(await prisma.customer.create({ data: { ...b, phone: b.phone.replace(/\D/g, '') } })); }));
app.put('/api/admin/customers/:id', A, wrap(async (req, res) => { const b = z.object({ name: z.string().min(2).optional(), notes: z.string().nullable().optional() }).parse(req.body); res.json(await prisma.customer.update({ where: { id: +req.params.id }, data: b })); }));

// ---------- Admin: agendamentos ----------
const apptInclude = { customer: true, service: true, professional: true };
async function createAppt(b, { force }) { return withBookingLock(async () => {
  const svc = await prisma.service.findUnique({ where: { id: b.serviceId } });
  if (!svc) throw Object.assign(new Error('Serviço inválido'), { status: 400 });
  const start = new Date(b.startsAt);
  const blocked = await prisma.block.findFirst({ where: { OR: [{ professionalId: b.professionalId }, { professionalId: null }], startsAt: { lt: new Date(start.getTime() + svc.durationMin * 60000) }, endsAt: { gt: start } } });
  if (blocked) throw Object.assign(new Error('Horário bloqueado'), { status: 409 });
  if (!force && !(await availableSlots(b.professionalId, b.serviceId, b.startsAt.slice(0, 10))).includes(start.toISOString())) throw Object.assign(new Error('Horário indisponível'), { status: 409 });
  const phone = b.phone.replace(/\D/g, '');
  const customer = await prisma.customer.upsert({ where: { phone }, update: { name: b.name }, create: { name: b.name, phone } });
  try { return await prisma.appointment.create({ data: { professionalId: b.professionalId, serviceId: svc.id, customerId: customer.id, startsAt: start, endsAt: new Date(start.getTime() + svc.durationMin * 60000), priceCents: svc.priceCents, token: crypto.randomBytes(16).toString('hex') }, include: apptInclude }); }
  catch (e) { if (String(e.message).includes('appt_no_overlap')) throw Object.assign(new Error('Conflito com outro agendamento'), { status: 409 }); throw e; }
}); }
app.post('/api/admin/appointments', auth(), wrap(async (req, res) => {
  const b = z.object({ professionalId: z.number(), serviceId: z.number(), startsAt: z.string().datetime(), name: z.string().min(2), phone: z.string().min(10), encaixe: z.boolean().optional() }).parse(req.body);
  const a = await createAppt(b, { force: !!b.encaixe });
  const wa = await notify(prisma, 'confirm', { phone: a.customer.phone, name: a.customer.name, when: a.startsAt, service: a.service.name });
  res.status(201).json({ ...a, whatsapp: wa });
}));
app.patch('/api/admin/appointments/:id', auth(), wrap(async (req, res) => {
  const id = +req.params.id; const b = z.object({ action: z.enum(['cancel', 'reschedule', 'done', 'no_show']), startsAt: z.string().datetime().optional(), method: z.enum(['CASH', 'PIX', 'DEBIT', 'CREDIT']).optional() }).parse(req.body);
  const a = await prisma.appointment.findUnique({ where: { id }, include: apptInclude });
  if (!a || a.status !== 'CONFIRMED') return res.status(404).json({ error: 'Agendamento não está ativo' });
  const info = { phone: a.customer.phone, name: a.customer.name, service: a.service.name };
  if (b.action === 'cancel') { const u = await prisma.appointment.update({ where: { id }, data: { status: 'CANCELED' } }); return res.json({ ...u, whatsapp: await notify(prisma, 'cancel', { ...info, when: a.startsAt }) }); }
  if (b.action === 'no_show') return res.json(await prisma.appointment.update({ where: { id }, data: { status: 'NO_SHOW' } }));
  if (b.action === 'reschedule') {
    if (!b.startsAt) return res.status(400).json({ error: 'Informe o novo horário' });
    const ns = new Date(b.startsAt), ne = new Date(ns.getTime() + a.service.durationMin * 60000);
    if (await prisma.block.findFirst({ where: { OR: [{ professionalId: a.professionalId }, { professionalId: null }], startsAt: { lt: ne }, endsAt: { gt: ns } } })) return res.status(409).json({ error: 'Horário bloqueado' });
    try { const u = await prisma.appointment.update({ where: { id }, data: { startsAt: ns, endsAt: ne, reminderSent: false } }); return res.json({ ...u, whatsapp: await notify(prisma, 'change', { ...info, when: ns }) }); }
    catch (e) { if (String(e.message).includes('appt_no_overlap')) return res.status(409).json({ error: 'Conflito com outro agendamento' }); throw e; }
  }
  // done: conclui e lança a receita no caixa do dia (uma única vez)
  if (!b.method) return res.status(400).json({ error: 'Informe a forma de pagamento' });
  const dayStr = new Date(a.startsAt.getTime() + OFFSET * 60000).toISOString().slice(0, 10);
  const cd = await ensureDay(day(dayStr));
  if (cd.closed) return res.status(409).json({ error: 'Caixa do dia está fechado. Reabra para lançar.' });
  const [u] = await prisma.$transaction([prisma.appointment.update({ where: { id }, data: { status: 'DONE' } }),
    prisma.movement.create({ data: { date: day(dayStr), type: 'IN', method: b.method, category: 'Serviço', description: `${a.service.name} - ${a.customer.name}`, amountCents: a.priceCents, appointmentId: id } })]);
  await audit(req, 'appointment.done', { id, method: b.method });
  res.json(u);
}));
app.get('/api/admin/blocks', auth(), wrap(async (_q, res) => res.json(await prisma.block.findMany({ where: { endsAt: { gt: new Date() } }, include: { professional: true }, orderBy: { startsAt: 'asc' } }))));
app.delete('/api/admin/blocks/:id', A, wrap(async (req, res) => { await prisma.block.delete({ where: { id: +req.params.id } }); res.json({ ok: true }); }));

// ---------- Admin: painel e relatórios ----------
const brDay = () => new Date(Date.now() + OFFSET * 60000).toISOString().slice(0, 10);
async function sumMoves(from, to, type) { return (await prisma.movement.aggregate({ _sum: { amountCents: true }, where: { type, date: { gte: day(from), lt: day(to) } } }))._sum.amountCents ?? 0; }
const nextDay = (s) => new Date(day(s).getTime() + 86400000).toISOString().slice(0, 10);
const monthRange = (m) => { const [y, mo] = m.split('-').map(Number); return [`${m}-01`, new Date(Date.UTC(y, mo, 1)).toISOString().slice(0, 10)]; };
app.get('/api/admin/dashboard', auth(), wrap(async (_q, res) => {
  const today = brDay(); const [mFrom, mTo] = monthRange(today.slice(0, 7));
  const [dayIn, monthIn, monthOut, cd] = await Promise.all([sumMoves(today, nextDay(today), 'IN'), sumMoves(mFrom, mTo, 'IN'), sumMoves(mFrom, mTo, 'OUT'), cashState(day(today))]);
  const [apptsToday, next, top, series] = await Promise.all([
    prisma.appointment.count({ where: { status: { in: ['CONFIRMED', 'DONE'] }, startsAt: { gte: localStart(today), lt: localStart(nextDay(today)) } } }),
    prisma.appointment.findMany({ where: { status: 'CONFIRMED', startsAt: { gt: new Date() } }, include: apptInclude, orderBy: { startsAt: 'asc' }, take: 6 }),
    prisma.appointment.groupBy({ by: ['serviceId'], where: { status: 'DONE', startsAt: { gte: localStart(mFrom), lt: localStart(mTo) } }, _count: true, orderBy: { _count: { serviceId: 'desc' } }, take: 5 }),
    prisma.$queryRaw`SELECT to_char(date, 'YYYY-MM-DD') AS d, SUM(CASE WHEN type='IN' THEN "amountCents" ELSE 0 END)::int AS entradas, SUM(CASE WHEN type='OUT' THEN "amountCents" ELSE 0 END)::int AS saidas FROM "Movement" WHERE date >= ${day(today)}::date - INTERVAL '29 days' GROUP BY date ORDER BY date`]);
  const svcs = await prisma.service.findMany({ where: { id: { in: top.map((t) => t.serviceId) } } });
  res.json({ today, faturamentoDiaCents: dayIn, faturamentoMesCents: monthIn, despesasMesCents: monthOut, saldoDisponivelCents: cd.balance,
    agendamentosHoje: apptsToday, proximos: next, topServicos: top.map((t) => ({ nome: svcs.find((s) => s.id === t.serviceId)?.name, total: t._count })), serie: series });
}));
app.get('/api/admin/reports/monthly', auth(), wrap(async (req, res) => {
  const m = z.string().regex(/^\d{4}-\d{2}$/).parse(req.query.month); const [f, t] = monthRange(m);
  const rows = await prisma.movement.groupBy({ by: ['type', 'category', 'method'], where: { date: { gte: day(f), lt: day(t) } }, _sum: { amountCents: true } });
  const tot = (ty) => rows.filter((r) => r.type === ty).reduce((s, r) => s + r._sum.amountCents, 0);
  res.json({ month: m, entradasCents: tot('IN'), saidasCents: tot('OUT'), lucroCents: tot('IN') - tot('OUT'), detalhes: rows.map((r) => ({ type: r.type, category: r.category, method: r.method, totalCents: r._sum.amountCents })) });
}));
app.get('/api/admin/settings', auth(), wrap(async (_q, res) => res.json(await getSettings(prisma))));
app.put('/api/admin/settings', A, wrap(async (req, res) => {
  const b = z.object({ notifyEnabled: z.boolean(), reminderEnabled: z.boolean(), cancelHoursBefore: z.number().int().min(0) }).parse(req.body);
  for (const [key, v] of Object.entries(b)) await prisma.setting.upsert({ where: { key }, update: { value: String(v) }, create: { key, value: String(v) } });
  await audit(req, 'settings.update', b); res.json(await getSettings(prisma));
}));

// ---------- Lembretes manuais (o dono envia pelo próprio WhatsApp) ----------
app.get('/api/admin/reminders', auth(), wrap(async (req, res) => {
  const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).parse(req.query.date);
  const list = await prisma.appointment.findMany({ where: { status: 'CONFIRMED', startsAt: { gte: localStart(date), lt: localStart(nextDay(date)) } }, include: apptInclude, orderBy: { startsAt: 'asc' } });
  res.json(list.map((a) => ({ id: a.id, startsAt: a.startsAt, customer: a.customer.name, phone: a.customer.phone, service: a.service.name, professional: a.professional.name, reminderSent: a.reminderSent,
    link: whatsappLink('reminder', { phone: a.customer.phone, name: a.customer.name, when: a.startsAt, service: a.service.name }) })));
}));
app.post('/api/admin/appointments/:id/reminded', auth(), wrap(async (req, res) => { await prisma.appointment.update({ where: { id: +req.params.id }, data: { reminderSent: true } }); res.json({ ok: true }); }));

// ---------- Conta: trocar senha e criar usuários ----------
app.put('/api/auth/password', auth(), wrap(async (req, res) => {
  const b = z.object({ current: z.string().min(1), next: z.string().min(8, 'mín. 8') }).parse(req.body);
  const u = await prisma.user.findUnique({ where: { id: req.user.id } });
  if (!(await bcrypt.compare(b.current, u.passwordHash))) return res.status(400).json({ error: 'Senha atual incorreta' });
  await prisma.user.update({ where: { id: u.id }, data: { passwordHash: await bcrypt.hash(b.next, 10) } });
  await audit(req, 'user.password', {}); res.json({ ok: true });
}));
app.get('/api/admin/users', A, wrap(async (_q, res) => res.json(await prisma.user.findMany({ select: { id: true, name: true, email: true, role: true } }))));
app.post('/api/admin/users', A, wrap(async (req, res) => {
  const b = z.object({ name: z.string().min(2), email: z.string().email(), password: z.string().min(8), role: z.enum(['ADMIN', 'BARBER']) }).parse(req.body);
  if (await prisma.user.findUnique({ where: { email: b.email } })) return res.status(409).json({ error: 'E-mail já cadastrado' });
  const u = await prisma.user.create({ data: { name: b.name, email: b.email, role: b.role, passwordHash: await bcrypt.hash(b.password, 10) } });
  await audit(req, 'user.create', { id: u.id, role: u.role }); res.status(201).json({ id: u.id });
}));
app.get('/api/admin/audit', A, wrap(async (_q, res) => res.json(await prisma.auditLog.findMany({ orderBy: { id: 'desc' }, take: 100 }))));


// ---------- Admin: bloqueios e agenda ----------
app.get('/api/admin/appointments', auth(), wrap(async (req, res) => {
  const { from, to } = z.object({ from: z.string(), to: z.string() }).parse(req.query);
  res.json(await prisma.appointment.findMany({ where: { startsAt: { gte: localStart(from), lt: localStart(to) } }, include: { customer: true, service: true, professional: true }, orderBy: { startsAt: 'asc' } }));
}));
app.post('/api/admin/blocks', auth(['ADMIN']), wrap(async (req, res) => {
  const b = z.object({ professionalId: z.number().nullable(), startsAt: z.string().datetime(), endsAt: z.string().datetime(), reason: z.string().optional() }).parse(req.body);
  res.status(201).json(await prisma.block.create({ data: { ...b, startsAt: new Date(b.startsAt), endsAt: new Date(b.endsAt) } }));
}));

// ---------- Financeiro ----------
// Caixa: o saldo inicial de um dia aberto é sempre calculado a partir do dia anterior (nunca é receita).
// Ver um dia no painel NÃO grava nada; o dia só é salvo ao lançar, fechar ou definir o saldo inicial.
const prevDay = (date) => prisma.cashDay.findFirst({ where: { date: { lt: date } }, orderBy: { date: 'desc' } });
async function movesSum(date) {
  const r = await prisma.movement.groupBy({ by: ['type'], where: { date }, _sum: { amountCents: true } });
  const s = (t) => r.find((x) => x.type === t)?._sum.amountCents ?? 0;
  return { in: s('IN'), out: s('OUT') };
}
async function openingFor(date, cd) {
  if (cd?.closed) return cd.openingCents;            // dia fechado fica congelado
  const p = await prevDay(date);
  if (p) return balanceOf(p);                        // saldo final do dia anterior vira o inicial
  return cd?.openingCents ?? 0;                      // primeiro dia: saldo inicial informado pelo dono
}
async function balanceOf(cd) {
  if (cd.closed) return cd.closingCents;
  const m = await movesSum(cd.date);
  return (await openingFor(cd.date, cd)) + m.in - m.out;
}
async function cashState(date) {
  const cd = await prisma.cashDay.findUnique({ where: { date } });
  const opening = await openingFor(date, cd); const m = await movesSum(date);
  return { cd, opening, in: m.in, out: m.out, balance: cd?.closed ? cd.closingCents : opening + m.in - m.out };
}
async function ensureDay(date) {
  const st = await cashState(date);
  return st.cd || prisma.cashDay.create({ data: { date, openingCents: st.opening } });
}
app.post('/api/admin/movements', auth(['ADMIN']), wrap(async (req, res) => {
  const b = z.object({ date: z.string(), type: z.enum(['IN', 'OUT']), method: z.enum(['CASH', 'PIX', 'DEBIT', 'CREDIT']), category: z.string().min(1), description: z.string().optional(), amountCents: z.number().int().positive(), appointmentId: z.number().optional() }).parse(req.body);
  const date = day(b.date);
  const cd = await ensureDay(date);
  if (cd.closed) return res.status(409).json({ error: 'Caixa fechado. Reabra para lançar.' });
  const m = await prisma.movement.create({ data: { ...b, date } });
  await prisma.auditLog.create({ data: { userId: req.user.id, action: 'movement.create', detail: m } });
  res.status(201).json(m);
}));
app.get('/api/admin/cash/:date', auth(), wrap(async (req, res) => {
  const date = day(req.params.date); const st = await cashState(date);
  const moves = await prisma.movement.findMany({ where: { date }, orderBy: { id: 'asc' } });
  res.json({ date: req.params.date, closed: !!st.cd?.closed, openingCents: st.opening, entradasCents: st.in, saidasCents: st.out, saldoFinalCents: st.balance,
    canSetOpening: !st.cd?.closed && !(await prevDay(date)), moves });
}));
app.put('/api/admin/cash/:date/opening', auth(['ADMIN']), wrap(async (req, res) => {
  const { amountCents } = z.object({ amountCents: z.number().int().min(0) }).parse(req.body);
  const date = day(req.params.date); const st = await cashState(date);
  if (st.cd?.closed) return res.status(409).json({ error: 'Caixa fechado. Reabra para alterar.' });
  if (await prevDay(date)) return res.status(409).json({ error: 'O saldo inicial vem do dia anterior e não pode ser digitado.' });
  await prisma.cashDay.upsert({ where: { date }, update: { openingCents: amountCents }, create: { date, openingCents: amountCents } });
  await prisma.auditLog.create({ data: { userId: req.user.id, action: 'cash.opening', detail: { date: req.params.date, amountCents } } });
  res.json({ openingCents: amountCents });
}));
app.post('/api/admin/cash/:date/close', auth(['ADMIN']), wrap(async (req, res) => {
  const date = day(req.params.date); const st = await cashState(date);
  if (st.cd?.closed) return res.json({ closingCents: st.cd.closingCents });
  const data = { openingCents: st.opening, closingCents: st.balance, closed: true, closedAt: new Date() };
  await prisma.cashDay.upsert({ where: { date }, update: data, create: { date, ...data } });
  await prisma.auditLog.create({ data: { userId: req.user.id, action: 'cash.close', detail: { date: req.params.date, closing: st.balance } } });
  res.json({ closingCents: st.balance });
}));
app.post('/api/admin/cash/:date/reopen', auth(['ADMIN']), wrap(async (req, res) => {
  const date = day(req.params.date);
  const later = await prisma.cashDay.findFirst({ where: { date: { gt: date }, closed: true }, orderBy: { date: 'desc' } });
  if (later) return res.status(409).json({ error: `Reabra primeiro o caixa já fechado de ${later.date.toISOString().slice(8, 10)}/${later.date.toISOString().slice(5, 7)}/${later.date.toISOString().slice(0, 4)}, começando pelo mais recente.` });
  await prisma.cashDay.updateMany({ where: { date, closed: true }, data: { closed: false, closingCents: null, closedAt: null } });
  await prisma.auditLog.create({ data: { userId: req.user.id, action: 'cash.reopen', detail: { date: req.params.date } } });
  res.json({ ok: true });
}));

// ---------- Site (frontend compilado) servido pelo mesmo servidor ----------
// No deploy (Render) o build do frontend fica em ../../frontend/dist e o
// mesmo endereco serve o site e a API: um servico so, sem CORS.
app.get('/api/health', (_q, res) => res.json({ ok: true }));
const distDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../frontend/dist');
if (fs.existsSync(path.join(distDir, 'index.html'))) {
  app.use(express.static(distDir));
  app.get(/^\/(?!api\/).*/, (_q, res) => res.sendFile(path.join(distDir, 'index.html')));
}

app.use((err, _q, res, _n) => {
  if (err instanceof z.ZodError) return res.status(400).json({ error: 'Dados inválidos', issues: err.issues });
  if (err.status) return res.status(err.status).json({ error: err.message });
  console.error(err); res.status(500).json({ error: 'Erro interno' });
});

if (process.env.NODE_ENV !== 'test') {
  startReminders(prisma);
  app.listen(process.env.PORT || 3333, () => console.log('API na porta', process.env.PORT || 3333));
}
export default app;
