// WhatsApp Business Cloud API; sem credenciais, devolve link wa.me (NÃO envia sozinho).
const TEXT = {
  confirm: (d) => `Olá, ${d.name}! Seu horário de ${d.service} está confirmado para ${fmt(d.when)}.`,
  reminder: (d) => `Lembrete: ${d.name}, seu horário de ${d.service} é hoje às ${fmt(d.when)}.`,
  cancel: (d) => `${d.name}, seu agendamento de ${fmt(d.when)} foi cancelado.`,
  change: (d) => `${d.name}, seu agendamento foi alterado para ${fmt(d.when)}.`,
};
const fmt = (d) => new Date(d).toLocaleString('pt-BR', { timeZone: process.env.TZ_NAME || 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });
export function whatsappLink(kind, d) {
  const to = d.phone.startsWith('55') ? d.phone : `55${d.phone}`;
  return `https://wa.me/${to}?text=${encodeURIComponent(TEXT[kind](d))}`;
}
export async function getSettings(prisma) {
  const rows = await prisma.setting.findMany();
  const m = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  return { notifyEnabled: (m.notifyEnabled ?? 'true') === 'true', reminderEnabled: (m.reminderEnabled ?? 'true') === 'true', cancelHoursBefore: Number(m.cancelHoursBefore ?? 2) };
}
export async function notify(prisma, kind, d) {
  const s = await getSettings(prisma);
  if (!s.notifyEnabled) return { sent: false, reason: 'notificações desativadas' };
  const text = TEXT[kind](d);
  const to = d.phone.startsWith('55') ? d.phone : `55${d.phone}`;
  const { WHATSAPP_TOKEN: token, WHATSAPP_PHONE_ID: id } = process.env;
  if (!token || !id) return { sent: false, link: `https://wa.me/${to}?text=${encodeURIComponent(text)}`, reason: 'sem credenciais: link manual, nada foi enviado automaticamente' };
  try {
    const r = await fetch(`https://graph.facebook.com/v20.0/${id}/messages`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'text', text: { body: text } }) });
    return { sent: r.ok, reason: r.ok ? undefined : `API respondeu ${r.status}` };
  } catch (e) { return { sent: false, reason: e.message }; }
}
export function startReminders(prisma) {
  setInterval(async () => {
    try {
      if (!(await getSettings(prisma)).reminderEnabled) return;
      const list = await prisma.appointment.findMany({ where: { status: 'CONFIRMED', reminderSent: false, startsAt: { gt: new Date(), lt: new Date(Date.now() + 2 * 3600000) } }, include: { customer: true, service: true } });
      for (const a of list) {
        const r = await notify(prisma, 'reminder', { phone: a.customer.phone, name: a.customer.name, when: a.startsAt, service: a.service.name });
        if (r.sent) await prisma.appointment.update({ where: { id: a.id }, data: { reminderSent: true } });
      }
    } catch (e) { console.error('lembretes', e.message); }
  }, 60000);
}
