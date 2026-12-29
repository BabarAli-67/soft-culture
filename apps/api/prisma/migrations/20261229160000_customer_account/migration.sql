-- Customer sign-in sessions and saved addresses.

CREATE TABLE "customer_sessions" (
  "id"         UUID         NOT NULL,
  "customerId" UUID         NOT NULL,
  "tokenHash"  TEXT         NOT NULL,
  "createdAt"  TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt"  TIMESTAMPTZ(3) NOT NULL,
  "lastSeenAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "customer_sessions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "customer_sessions_tokenHash_key" ON "customer_sessions"("tokenHash");
CREATE INDEX "customer_sessions_customerId_idx" ON "customer_sessions"("customerId");
CREATE INDEX "customer_sessions_expiresAt_idx" ON "customer_sessions"("expiresAt");
ALTER TABLE "customer_sessions" ADD CONSTRAINT "customer_sessions_customerId_fkey"
  FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "customer_addresses" (
  "id"         UUID           NOT NULL,
  "customerId" UUID           NOT NULL,
  "label"      TEXT           NOT NULL,
  "text"       TEXT           NOT NULL,
  "lat"        DECIMAL(10, 7) NOT NULL,
  "lng"        DECIMAL(10, 7) NOT NULL,
  "createdAt"  TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "customer_addresses_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "customer_addresses_customerId_idx" ON "customer_addresses"("customerId");
ALTER TABLE "customer_addresses" ADD CONSTRAINT "customer_addresses_customerId_fkey"
  FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
