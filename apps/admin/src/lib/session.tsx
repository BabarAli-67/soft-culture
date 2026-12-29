"use client";

import { type AdminLoginResponse, type AdminMeResponse, type Permission, type StaffUser } from "@sc/shared";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, ask, type Ask } from "./api";
import { HINT_COOKIE } from "./session-hint";

/**
 * Who is signed in, for the whole panel.
 *
 * The access pass is held in memory only, so closing the tab forgets it. The
 * refresh pass is a cookie the page cannot read, kept by the API's own site.
 * On the first paint the panel asks for a new access pass; if that fails, the
 * person is sent to sign in.
 */

export type Status = "checking" | "in" | "out";

interface Session {
  status: Status;
  user: StaffUser | null;
  can: (permission: Permission) => boolean;
  signIn: (email: string, password: string) => Promise<StaffUser>;
  signOut: () => Promise<void>;
  /** Calls the API as this person, renewing the pass once if it has run out. */
  authAsk: <T>(path: string, options?: Omit<Ask, "token">) => Promise<T>;
  /**
   * The access pass itself, renewed first if there is none. Only for the live
   * connection, which sends it in its handshake rather than in a header.
   */
  pass: () => Promise<string | null>;
}

const SessionContext = createContext<Session | null>(null);

/**
 * A hint for proxy.ts, which cannot see the API's cookie from this site. It
 * holds no secret and proves nothing: the API checks every call for itself.
 * Without it the panel would paint a whole page before finding out nobody is
 * signed in.
 */
const HINT_DAYS = 7;

function writeHint(role: string | null): void {
  if (typeof document === "undefined") return;
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = role
    ? `${HINT_COOKIE}=${encodeURIComponent(role)}; Path=/; Max-Age=${HINT_DAYS * 24 * 60 * 60}; SameSite=Lax${secure}`
    : `${HINT_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax${secure}`;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>("checking");
  const [user, setUser] = useState<StaffUser | null>(null);
  const token = useRef<string | null>(null);
  /** One renewal at a time in this tab; every caller waits on the same promise. */
  const renewing = useRef<Promise<string | null> | null>(null);

  const accept = useCallback((answer: AdminLoginResponse): StaffUser => {
    token.current = answer.accessToken;
    setUser(answer.user);
    setStatus("in");
    writeHint(answer.user.role);
    return answer.user;
  }, []);

  const forget = useCallback(() => {
    token.current = null;
    setUser(null);
    setStatus("out");
    writeHint(null);
  }, []);

  /**
   * Asks for a new access pass. Tabs take turns through a browser lock, so
   * several tabs waking at once cannot spend each other's refresh pass and
   * trip the reuse alarm.
   */
  const renew = useCallback(async (): Promise<string | null> => {
    const once = async (): Promise<string | null> => {
      try {
        return accept(await ask<AdminLoginResponse>("/admin/auth/refresh", { method: "POST" })) ? token.current : null;
      } catch {
        forget();
        return null;
      }
    };
    renewing.current ??= (async () => {
      try {
        const locks = typeof navigator === "undefined" ? undefined : navigator.locks;
        return locks ? await locks.request("sc-admin-refresh", once) : await once();
      } finally {
        renewing.current = null;
      }
    })();
    return renewing.current;
  }, [accept, forget]);

  const authAsk = useCallback(
    async <T,>(path: string, options: Omit<Ask, "token"> = {}): Promise<T> => {
      try {
        return await ask<T>(path, { ...options, token: token.current });
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 401) throw error;
        const fresh = await renew();
        if (!fresh) throw error;
        return ask<T>(path, { ...options, token: fresh });
      }
    },
    [renew],
  );

  const pass = useCallback(async (): Promise<string | null> => token.current ?? (await renew()), [renew]);

  const signIn = useCallback(
    async (email: string, password: string) => accept(await ask<AdminLoginResponse>("/admin/auth/login", { method: "POST", body: { email, password } })),
    [accept],
  );

  const signOut = useCallback(async () => {
    try {
      await ask<void>("/admin/auth/logout", { method: "POST" });
    } finally {
      forget();
    }
  }, [forget]);

  useEffect(() => {
    let live = true;
    void (async () => {
      const fresh = await renew();
      if (!live || !fresh) return;
      // The pass carries a role; /me carries the rights that go with it today.
      try {
        const { user: now } = await ask<AdminMeResponse>("/admin/auth/me", { token: fresh });
        if (live) setUser(now);
      } catch {
        if (live) forget();
      }
    })();
    return () => {
      live = false;
    };
  }, [renew, forget]);

  const value = useMemo<Session>(
    () => ({
      status,
      user,
      can: (permission: Permission) => user?.permissions.includes(permission) ?? false,
      signIn,
      signOut,
      authAsk,
      pass,
    }),
    [status, user, signIn, signOut, authAsk, pass],
  );

  return <SessionContext value={value}>{children}</SessionContext>;
}

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error("useSession needs a SessionProvider above it");
  return session;
}
