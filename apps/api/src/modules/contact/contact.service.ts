import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service.js";

@Injectable()
export class ContactService {
  private readonly logger = new Logger(ContactService.name);
  constructor(private readonly prisma: PrismaService) {}

  async branchId(slug: string): Promise<string> {
    const branch = await this.prisma.branch.findUnique({ where: { slug }, select: { id: true } });
    if (!branch) throw new NotFoundException("No such branch");
    return branch.id;
  }

  async save(input: {
    branchId: string;
    name: string;
    email: string;
    phone?: string;
    subject: string;
    body: string;
    ip?: string;
  }): Promise<void> {
    await this.prisma.contactMessage.create({
      data: {
        branchId: input.branchId,
        name: input.name,
        email: input.email,
        phone: input.phone ?? null,
        subject: input.subject,
        body: input.body,
        ip: input.ip ?? null,
      },
    });
    // The admin inbox is this table; the panel reads the latest rows and the
    // super admins get a notification channel in .
    this.logger.log(`Contact message saved for branch ${input.branchId} from ${input.email}`);
  }

  async listForAdmin(branchId: string) {
    const rows = await this.prisma.contactMessage.findMany({
      where: { branchId },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      email: row.email,
      phone: row.phone,
      subject: row.subject,
      body: row.body,
      createdAt: row.createdAt.toISOString(),
    }));
  }
}
