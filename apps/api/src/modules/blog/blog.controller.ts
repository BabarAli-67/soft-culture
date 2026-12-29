import { Body, Controller, Delete, Get, Header, Param, Post, Put, Query, UseGuards } from "@nestjs/common";
import { ApiOkResponse, ApiOperation } from "@nestjs/swagger";
import {
  adminBlogListSchema,
  adminBlogPostSchema,
  adminBlogPostWriteSchema,
  blogCategoriesListSchema,
  blogCategoryWriteSchema,
  blogListSchema,
  blogPostSchema,
  idSchema,
  slugSchema,
} from "@sc/shared";
import { z } from "zod";
import { StaffGuard } from "../auth/staff.guard.js";
import { RequirePermission } from "../rbac/permission.decorator.js";
import { branchQuerySchema } from "../shop/branch.js";
import { BlogService } from "./blog.service.js";

const idParamSchema = z.object({ id: idSchema });
const slugParamSchema = z.object({ slug: slugSchema });
const listQuerySchema = branchQuerySchema.extend({ page: z.coerce.number().int().positive().default(1) });

@Controller("blog")
export class PublicBlogController {
  constructor(private readonly blog: BlogService) {}

  @Get()
  @ApiOperation({ summary: "Published posts" })
  @ApiOkResponse({ standardSchema: blogListSchema })
  async list(@Query({ schema: listQuerySchema }) { branch, page }: { branch: string; page: number }) {
    return this.blog.publicList(branch, page);
  }

  @Get(":slug")
  @ApiOperation({ summary: "One post, if it is published" })
  @ApiOkResponse({ standardSchema: blogPostSchema })
  async get(
    @Query({ schema: branchQuerySchema }) { branch }: { branch: string },
    @Param({ schema: slugParamSchema }) { slug }: { slug: string },
  ) {
    return this.blog.publicGet(branch, slug);
  }
}

@Controller("admin/blog")
@UseGuards(StaffGuard)
export class AdminBlogController {
  constructor(private readonly blog: BlogService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  @RequirePermission("blog.view")
  @ApiOkResponse({ standardSchema: adminBlogListSchema })
  async list(@Query({ schema: branchQuerySchema }) { branch }: { branch: string }) {
    const posts = await this.blog.adminList(await this.blog.branchId(branch));
    return { posts };
  }

  @Post()
  @RequirePermission("blog.manage")
  @ApiOkResponse({ standardSchema: adminBlogPostSchema })
  async create(
    @Query({ schema: branchQuerySchema }) { branch }: { branch: string },
    @Body({ schema: adminBlogPostWriteSchema }) body: z.infer<typeof adminBlogPostWriteSchema>,
  ) {
    return this.blog.adminCreate(await this.blog.branchId(branch), body);
  }

  @Put(":id")
  @RequirePermission("blog.manage")
  async update(
    @Param({ schema: idParamSchema }) { id }: { id: string },
    @Body({ schema: adminBlogPostWriteSchema }) body: z.infer<typeof adminBlogPostWriteSchema>,
  ) {
    return this.blog.adminUpdate(id, body);
  }

  @Delete(":id")
  @RequirePermission("blog.manage")
  async remove(@Param({ schema: idParamSchema }) { id }: { id: string }) {
    await this.blog.adminDelete(id);
    return { ok: true };
  }

  @Get("categories")
  @RequirePermission("blog.view")
  @ApiOkResponse({ standardSchema: blogCategoriesListSchema })
  async listCategories(@Query({ schema: branchQuerySchema }) { branch }: { branch: string }) {
    const categories = await this.blog.listCategories(await this.blog.branchId(branch));
    return { categories };
  }

  @Post("categories")
  @RequirePermission("blog.manage")
  async createCategory(
    @Query({ schema: branchQuerySchema }) { branch }: { branch: string },
    @Body({ schema: blogCategoryWriteSchema }) body: z.infer<typeof blogCategoryWriteSchema>,
  ) {
    return this.blog.createCategory(await this.blog.branchId(branch), body);
  }
}
