-- blog posts, blog categories, contact messages.

CREATE TABLE "blog_categories" (
  "id"        UUID           NOT NULL,
  "branchId"  UUID           NOT NULL,
  "slug"      TEXT           NOT NULL,
  "name"      TEXT           NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "blog_categories_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "blog_categories_branch_slug" ON "blog_categories"("branchId", "slug");
CREATE INDEX "blog_categories_branch" ON "blog_categories"("branchId");

CREATE TABLE "blog_posts" (
  "id"              UUID           NOT NULL,
  "branchId"        UUID           NOT NULL,
  "categoryId"      UUID,
  "slug"            TEXT           NOT NULL,
  "title"           TEXT           NOT NULL,
  "description"     TEXT           NOT NULL,
  "coverImageUrl"   TEXT           NOT NULL,
  "body"            TEXT           NOT NULL,
  "publishAt"       TIMESTAMPTZ(3),
  "relatedProductIds" UUID[] NOT NULL DEFAULT ARRAY[]::UUID[],
  "createdAt"       TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"       TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "blog_posts_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "blog_posts_branch_slug" ON "blog_posts"("branchId", "slug");
CREATE INDEX "blog_posts_branch_publishAt" ON "blog_posts"("branchId", "publishAt");
ALTER TABLE "blog_posts"
  ADD CONSTRAINT "blog_posts_category_fk"
  FOREIGN KEY ("categoryId") REFERENCES "blog_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "contact_messages" (
  "id"        UUID           NOT NULL,
  "branchId"  UUID           NOT NULL,
  "name"      TEXT           NOT NULL,
  "phone"     TEXT,
  "email"     TEXT           NOT NULL,
  "subject"   TEXT           NOT NULL,
  "body"      TEXT           NOT NULL,
  "ip"        TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "contact_messages_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "contact_messages_branch_created" ON "contact_messages"("branchId", "createdAt");
