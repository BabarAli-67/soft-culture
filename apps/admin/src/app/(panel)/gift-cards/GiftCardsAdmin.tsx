"use client";

import { useEffect, useState } from "react";
import { useSession } from "@/lib/session";

interface Card {
  id: string;
  code: string;
  initialPaisa: number;
  balancePaisa: number;
  status: string;
  expiresAt: string;
  createdAt: string;
}

export function GiftCardsAdmin() {
  const session = useSession();
  const { authAsk } = session;
  const [cards, setCards] = useState<Card[]>([]);

  useEffect(() => {
    void (async () => {
      const result = await authAsk<{ cards: Card[] }>("/admin/gift-cards");
      setCards(result.cards);
    })();
  }, [authAsk]);

  return (
    <div className="p-8">
      <h1 className="text-2xl font-semibold">Gift cards</h1>
      <table className="mt-6 w-full text-sm">
        <thead className="text-left"><tr><th>Code</th><th>Initial</th><th>Balance</th><th>Status</th><th>Expires</th><th>Bought</th></tr></thead>
        <tbody>
          {cards.map((card) => (
            <tr key={card.id} className="border-t">
              <td className="py-2 font-mono">{card.code}</td>
              <td>Rs {(card.initialPaisa / 100).toLocaleString()}</td>
              <td>Rs {(card.balancePaisa / 100).toLocaleString()}</td>
              <td>{card.status}</td>
              <td>{card.expiresAt.slice(0, 10)}</td>
              <td>{card.createdAt.slice(0, 10)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
