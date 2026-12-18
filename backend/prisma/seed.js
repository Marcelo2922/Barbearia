import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';
const p = new PrismaClient();
await p.user.upsert({ where: { email: 'admin@barbearia.local' }, update: {}, create: { name: 'Administrador', email: 'admin@barbearia.local', passwordHash: await bcrypt.hash('trocar123', 10) } });
const pro = (await p.professional.count()) ? await p.professional.findFirst() : await p.professional.create({ data: { name: 'Profissional 1' } });
if (!(await p.service.count())) {
  for (const [name, priceCents, durationMin] of [['Corte', 4500, 30], ['Barba', 3000, 30], ['Corte + Barba', 7000, 60]]) {
    const s = await p.service.create({ data: { name, priceCents, durationMin } });
    await p.professionalService.create({ data: { professionalId: pro.id, serviceId: s.id } });
  }
}
console.log('Seed ok: admin@barbearia.local / trocar123 (troque a senha)');
await p.$disconnect();
