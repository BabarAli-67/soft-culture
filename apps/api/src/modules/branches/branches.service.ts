import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service.js";

interface BranchSummary {
  id: string;
  slug: string;
  name: string;
  city: string | null;
  centre: { lat: number; lng: number } | null;
}

function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sa = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(sa));
}

@Injectable()
export class BranchesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(): Promise<BranchSummary[]> {
    const rows = await this.prisma.branch.findMany({
      orderBy: { name: "asc" },
      select: { id: true, slug: true, name: true, lat: true, lng: true },
    });
    return rows.map((row) => ({
      id: row.id,
      slug: row.slug,
      name: row.name,
      city: null,
      centre: row.lat && row.lng ? { lat: Number(row.lat), lng: Number(row.lng) } : null,
    }));
  }

  /** Nearest branch by haversine distance. Branches with no centre are skipped. */
  async nearest(to: { lat: number; lng: number }): Promise<{ branch: BranchSummary | null; distanceKm: number | null }> {
    const all = await this.list();
    const withCentre = all.filter((branch): branch is BranchSummary & { centre: { lat: number; lng: number } } => branch.centre !== null);
    const first = withCentre[0];
    if (!first) {
      return { branch: all[0] ?? null, distanceKm: null };
    }
    let best = first;
    let bestKm = haversineKm(to, best.centre);
    for (let i = 1; i < withCentre.length; i++) {
      const candidate = withCentre[i];
      if (!candidate) continue;
      const km = haversineKm(to, candidate.centre);
      if (km < bestKm) {
        best = candidate;
        bestKm = km;
      }
    }
    return { branch: best, distanceKm: Math.round(bestKm * 10) / 10 };
  }
}
