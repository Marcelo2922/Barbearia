process.env.NODE_ENV = 'test';
import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
const { default: app, prisma } = await import('../src/server.js');
const srv = app.listen(0); const base = `http://127.0.0.1:${srv.address().port}`;
const call = async (m, p, body, token) => { const r = await fetch(base + p, { method: m, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) }, body: body && JSON.stringify(body) }); return { s: r.status, j: await r.json().catch(() => null) }; };
const nextMonday = () => { const d = new Date(); d.setUTCDate(d.getUTCDate() + ((8 - d.getUTCDay()) % 7 || 7)); return d.toISOString().slice(0, 10); };
let token, pro, svc, slot;
test.before(async () => {
  await prisma.$executeRawUnsafe('TRUNCATE TABLE "Movement", "CashDay", "Appointment", "Block", "Customer", "AuditLog" RESTART IDENTITY CASCADE');
  token = (await call('POST', '/api/auth/login', { email: 'admin@barbearia.local', password: 'trocar123' })).j.token;
  pro = (await prisma.professional.findFirst()).id; svc = (await prisma.service.findFirst({ where: { name: 'Corte' } })).id;
});
test.after(async () => { srv.close(); await prisma.$disconnect(); });
test('login errado é recusado e rota admin exige token', async () => {
  assert.equal((await call('POST', '/api/auth/login', { email: 'admin@barbearia.local', password: 'x' })).s, 401);
  assert.equal((await call('GET', '/api/admin/dashboard')).s, 401);
});
test('duas reservas simultâneas no mesmo horário: só uma vence', async () => {
  const date = nextMonday();
  const slots = (await call('GET', `/api/public/slots?professionalId=${pro}&serviceId=${svc}&date=${date}`)).j; slot = slots[4];
  assert.ok(slots.length > 5);
  const mk = (n) => call('POST', '/api/public/appointments', { professionalId: pro, serviceId: svc, startsAt: slot, name: `Cliente ${n}`, phone: `4899999000${n}` });
  const r = await Promise.all([mk(1), mk(2), mk(3), mk(4)]);
  assert.deepEqual(r.map((x) => x.s).sort(), [201, 409, 409, 409]);
  const after = (await call('GET', `/api/public/slots?professionalId=${pro}&serviceId=${svc}&date=${date}`)).j;
  assert.ok(!after.includes(slot));
});
test('bloqueio remove horários e impede reserva', async () => {
  const date = nextMonday(); const slots = (await call('GET', `/api/public/slots?professionalId=${pro}&serviceId=${svc}&date=${date}`)).j;
  const s = new Date(slots[0]); const e = new Date(s.getTime() + 3600000);
  assert.equal((await call('POST', '/api/admin/blocks', { professionalId: pro, startsAt: s.toISOString(), endsAt: e.toISOString(), reason: 'Almoço' }, token)).s, 201);
  const after = (await call('GET', `/api/public/slots?professionalId=${pro}&serviceId=${svc}&date=${date}`)).j;
  assert.ok(!after.includes(slots[0]) && !after.includes(slots[1]));
  assert.equal((await call('POST', '/api/public/appointments', { professionalId: pro, serviceId: svc, startsAt: slots[0], name: 'Fulano', phone: '48988887777' })).s, 409);
});
test('saldo do caixa passa de um dia para o outro sem virar receita', async () => {
  const mv = (date, type, amountCents) => call('POST', '/api/admin/movements', { date, type, method: 'CASH', category: type === 'IN' ? 'Outras receitas' : 'Despesa fixa', amountCents }, token);
  // Dia 01: inicial 100 (ajuste inicial), entradas 300, saídas 50 => 350
  await prisma.cashDay.create({ data: { date: new Date('2030-03-01T00:00:00Z'), openingCents: 10000 } });
  await mv('2030-03-01', 'IN', 30000); await mv('2030-03-01', 'OUT', 5000);
  const c1 = await call('POST', '/api/admin/cash/2030-03-01/close', null, token);
  assert.equal(c1.j.closingCents, 35000);
  assert.equal((await mv('2030-03-01', 'IN', 100)).s, 409); // fechado
  await mv('2030-03-02', 'IN', 20000); await mv('2030-03-02', 'OUT', 10000);
  const d2 = (await call('GET', '/api/admin/cash/2030-03-02', null, token)).j;
  assert.equal(d2.openingCents, 35000); assert.equal(d2.entradasCents, 20000); assert.equal(d2.saldoFinalCents, 45000);
  const rep = (await call('GET', '/api/admin/reports/monthly?month=2030-03', null, token)).j;
  assert.equal(rep.entradasCents, 50000); // saldo transportado NÃO foi somado como receita
  // apenas olhar dias futuros não pode travar a reabertura (não grava nada)
  for (const d of ['2030-03-03', '2030-03-04', '2030-04-10']) assert.equal((await call('GET', `/api/admin/cash/${d}`, null, token)).s, 200);
  assert.equal((await prisma.cashDay.count({ where: { date: { gt: new Date('2030-03-02T00:00:00Z') } } })), 0);
  assert.equal((await call('POST', '/api/admin/cash/2030-03-01/reopen', null, token)).s, 200); // dia 2 ainda está aberto: pode reabrir o dia 1
  await mv('2030-03-01', 'OUT', 1000); // corrige o dia 1: o dia 2 aberto acompanha (saldo inicial dinâmico)
  const d1 = (await call('GET', '/api/admin/cash/2030-03-01', null, token)).j; assert.equal(d1.saldoFinalCents, 34000);
  assert.equal((await call('GET', '/api/admin/cash/2030-03-02', null, token)).j.openingCents, 34000);
  assert.equal((await call('POST', '/api/admin/cash/2030-03-01/close', null, token)).s, 200);
  assert.equal((await call('POST', '/api/admin/cash/2030-03-02/close', null, token)).s, 200);
  assert.equal((await call('POST', '/api/admin/cash/2030-03-01/reopen', null, token)).s, 409); // dia 2 fechado: reabrir primeiro o mais recente
  assert.equal((await call('POST', '/api/admin/cash/2030-03-02/reopen', null, token)).s, 200);
  assert.equal((await call('POST', '/api/admin/cash/2030-03-01/reopen', null, token)).s, 200);
  assert.equal((await call('PUT', '/api/admin/cash/2030-03-01/opening', { amountCents: 5000 }, token)).s, 200); // primeiro dia: saldo inicial manual
  assert.equal((await call('PUT', '/api/admin/cash/2030-03-02/opening', { amountCents: 5000 }, token)).s, 409); // dia 2 herda do dia 1
});
test('concluir atendimento lança receita e painel responde', async () => {
  const a = (await prisma.appointment.findFirst({ where: { status: 'CONFIRMED' } }));
  const r = await call('PATCH', `/api/admin/appointments/${a.id}`, { action: 'done', method: 'PIX' }, token);
  assert.equal(r.s, 200);
  assert.equal((await prisma.movement.count({ where: { appointmentId: a.id } })), 1);
  assert.equal((await call('GET', '/api/admin/dashboard', null, token)).s, 200);
});

test('lembretes manuais geram link do WhatsApp e marcam como enviado', async () => {
  const slots = (await call('GET', `/api/public/slots?professionalId=${pro}&serviceId=${svc}&date=${nextMonday()}`)).j;
  const created = (await call('POST', '/api/public/appointments', { professionalId: pro, serviceId: svc, startsAt: slots[8], name: 'Lembrete', phone: '48977776666' })).j;
  const a = await prisma.appointment.findUnique({ where: { id: created.id } });
  const day = new Date(a.startsAt.getTime() - 3 * 3600000).toISOString().slice(0, 10);
  const r = (await call('GET', `/api/admin/reminders?date=${day}`, null, token)).j;
  const item = r.find((x) => x.id === a.id);
  assert.ok(item.link.startsWith('https://wa.me/55') && !item.reminderSent);
  await call('POST', `/api/admin/appointments/${a.id}/reminded`, null, token);
  assert.equal((await prisma.appointment.findUnique({ where: { id: a.id } })).reminderSent, true);
});
test('trocar senha exige a atual e login usa a nova', async () => {
  assert.equal((await call('PUT', '/api/auth/password', { current: 'errada', next: 'novasenha123' }, token)).s, 400);
  assert.equal((await call('PUT', '/api/auth/password', { current: 'trocar123', next: 'novasenha123' }, token)).s, 200);
  assert.equal((await call('POST', '/api/auth/login', { email: 'admin@barbearia.local', password: 'novasenha123' })).s, 200);
  await call('PUT', '/api/auth/password', { current: 'novasenha123', next: 'trocar123' }, token);
});
