import { Body, Controller, Get, Header, Param, Post, Put, Query, UseGuards } from "@nestjs/common";
import { ApiOkResponse, ApiOperation } from "@nestjs/swagger";
import {
  type CashUp,
  type CashUpClose,
  type CashUpList,
  cashUpCloseSchema,
  cashUpListSchema,
  cashUpSchema,
  type Expense,
  type ExpenseList,
  type ExpensePaid,
  type ExpenseQuery,
  type ExpenseRuleActive,
  type ExpenseRuleList,
  type ExpenseRuleWrite,
  type ExpenseWrite,
  expenseListSchema,
  expensePaidSchema,
  expenseQuerySchema,
  expenseRuleActiveSchema,
  expenseRuleListSchema,
  expenseRuleWriteSchema,
  expenseSchema,
  expenseWriteSchema,
  type FinanceRange,
  financeRangeSchema,
  idSchema,
  type ProfitView,
  profitViewSchema,
  type ReconciliationDetail,
  type ReconciliationList,
  type ReconciliationUpload,
  reconciliationDetailSchema,
  reconciliationListSchema,
  reconciliationUploadSchema,
  type ReminderList,
  reminderListSchema,
} from "@sc/shared";
import { z } from "zod";
import { CurrentStaff } from "../auth/current-staff.decorator.js";
import { StaffGuard } from "../auth/staff.guard.js";
import type { AccessClaims } from "../auth/tokens.service.js";
import { RequirePermission } from "../rbac/permission.decorator.js";
import { branchQuerySchema } from "../shop/branch.js";
import { FinanceService } from "./finance.service.js";
import { Ip } from "@nestjs/common";

type Branch = { branch: string };
const idParamSchema = z.object({ id: idSchema });

/**
 * The money screens. Reading needs payments.view and changing needs
 * payments.manage, and by the blueprint matrix both belong to the super admin
 * alone, so a manager opening any of this gets a 403 (AC-5.1-4).
 */
@Controller("admin/finance")
@UseGuards(StaffGuard)
export class FinanceController {
  constructor(private readonly finance: FinanceService) {}

  /* ------------------------------------------------------- the cash count */

  @Get("cash-ups")
  @Header("Cache-Control", "no-store")
  @RequirePermission("payments.view")
  @ApiOperation({ summary: "The last fortnight of days, counted and not" })
  @ApiOkResponse({ standardSchema: cashUpListSchema })
  cashUps(@Query({ schema: branchQuerySchema }) { branch }: Branch): Promise<CashUpList> {
    return this.finance.cashUps(branch);
  }

  @Post("cash-ups")
  @RequirePermission("payments.manage")
  @ApiOperation({ summary: "Close a day's till against what was counted" })
  @ApiOkResponse({ standardSchema: cashUpSchema })
  closeCashUp(
    @Query({ schema: branchQuerySchema }) { branch }: Branch,
    @Body({ schema: cashUpCloseSchema }) body: CashUpClose,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<CashUp> {
    return this.finance.closeCashUp(branch, body, { staff, ip });
  }

  /* ------------------------------------------- the payment company's file */

  @Get("reconciliations")
  @Header("Cache-Control", "no-store")
  @RequirePermission("payments.view")
  @ApiOperation({ summary: "Files read in lately, newest first" })
  @ApiOkResponse({ standardSchema: reconciliationListSchema })
  reconciliations(@Query({ schema: branchQuerySchema }) { branch }: Branch): Promise<ReconciliationList> {
    return this.finance.reconciliations(branch);
  }

  @Get("reconciliations/:id")
  @Header("Cache-Control", "no-store")
  @RequirePermission("payments.view")
  @ApiOperation({ summary: "One file's result, with everything that did not match" })
  @ApiOkResponse({ standardSchema: reconciliationDetailSchema })
  reconciliation(
    @Query({ schema: branchQuerySchema }) { branch }: Branch,
    @Param({ schema: idParamSchema }) { id }: { id: string },
  ): Promise<ReconciliationDetail> {
    return this.finance.reconciliation(branch, id);
  }

  @Post("reconciliations")
  @RequirePermission("payments.manage")
  @ApiOperation({ summary: "Read a payment company's file and match it to our payments" })
  @ApiOkResponse({ standardSchema: reconciliationDetailSchema })
  importStatement(
    @Query({ schema: branchQuerySchema }) { branch }: Branch,
    @Body({ schema: reconciliationUploadSchema }) body: ReconciliationUpload,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<ReconciliationDetail> {
    return this.finance.importStatement(branch, body, { staff, ip });
  }

  /* --------------------------------------------------------------- bills */

  @Get("expenses")
  @Header("Cache-Control", "no-store")
  @RequirePermission("payments.view")
  @ApiOperation({ summary: "What is going out, newest first" })
  @ApiOkResponse({ standardSchema: expenseListSchema })
  expenses(
    @Query({ schema: branchQuerySchema }) { branch }: Branch,
    @Query({ schema: expenseQuerySchema }) query: ExpenseQuery,
  ): Promise<ExpenseList> {
    return this.finance.expenses(branch, query);
  }

  @Post("expenses")
  @RequirePermission("payments.manage")
  @ApiOperation({ summary: "Write down something the shop has to pay" })
  @ApiOkResponse({ standardSchema: expenseSchema })
  addExpense(
    @Query({ schema: branchQuerySchema }) { branch }: Branch,
    @Body({ schema: expenseWriteSchema }) body: ExpenseWrite,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<Expense> {
    return this.finance.addExpense(branch, body, { staff, ip });
  }

  @Put("expenses/:id")
  @RequirePermission("payments.manage")
  @ApiOperation({ summary: "Change a bill that is not paid yet" })
  @ApiOkResponse({ standardSchema: expenseSchema })
  editExpense(
    @Query({ schema: branchQuerySchema }) { branch }: Branch,
    @Param({ schema: idParamSchema }) { id }: { id: string },
    @Body({ schema: expenseWriteSchema }) body: ExpenseWrite,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<Expense> {
    return this.finance.editExpense(branch, id, body, { staff, ip });
  }

  @Post("expenses/:id/confirm")
  @RequirePermission("payments.manage")
  @ApiOperation({ summary: "Turn a stock draft into a bill to pay" })
  @ApiOkResponse({ standardSchema: expenseSchema })
  confirmExpense(
    @Query({ schema: branchQuerySchema }) { branch }: Branch,
    @Param({ schema: idParamSchema }) { id }: { id: string },
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<Expense> {
    return this.finance.confirmExpense(branch, id, { staff, ip });
  }

  @Post("expenses/:id/paid")
  @RequirePermission("payments.manage")
  @ApiOperation({ summary: "Mark a bill as paid" })
  @ApiOkResponse({ standardSchema: expenseSchema })
  payExpense(
    @Query({ schema: branchQuerySchema }) { branch }: Branch,
    @Param({ schema: idParamSchema }) { id }: { id: string },
    @Body({ schema: expensePaidSchema }) body: ExpensePaid,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<Expense> {
    return this.finance.payExpense(branch, id, body, { staff, ip });
  }

  /* ----------------------------------------------- bills that come round */

  @Get("rules")
  @Header("Cache-Control", "no-store")
  @RequirePermission("payments.view")
  @ApiOperation({ summary: "The bills that come round again" })
  @ApiOkResponse({ standardSchema: expenseRuleListSchema })
  rules(@Query({ schema: branchQuerySchema }) { branch }: Branch): Promise<ExpenseRuleList> {
    return this.finance.rules(branch);
  }

  @Post("rules")
  @RequirePermission("payments.manage")
  @ApiOperation({ summary: "Add a bill that comes round, such as the rent" })
  @ApiOkResponse({ standardSchema: expenseRuleListSchema })
  addRule(
    @Query({ schema: branchQuerySchema }) { branch }: Branch,
    @Body({ schema: expenseRuleWriteSchema }) body: ExpenseRuleWrite,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<ExpenseRuleList> {
    return this.finance.addRule(branch, body, { staff, ip });
  }

  @Put("rules/:id/active")
  @RequirePermission("payments.manage")
  @ApiOperation({ summary: "Switch a repeating bill on or off" })
  @ApiOkResponse({ standardSchema: expenseRuleListSchema })
  setRuleActive(
    @Query({ schema: branchQuerySchema }) { branch }: Branch,
    @Param({ schema: idParamSchema }) { id }: { id: string },
    @Body({ schema: expenseRuleActiveSchema }) body: ExpenseRuleActive,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<ExpenseRuleList> {
    return this.finance.setRuleActive(branch, id, body.isActive, { staff, ip });
  }

  /* ------------------------------------------------------- the reminders */

  @Get("reminders")
  @Header("Cache-Control", "no-store")
  @RequirePermission("payments.view")
  @ApiOperation({ summary: "Bills due soon and bills already late" })
  @ApiOkResponse({ standardSchema: reminderListSchema })
  reminders(@Query({ schema: branchQuerySchema }) { branch }: Branch): Promise<ReminderList> {
    return this.finance.reminders(branch);
  }

  @Post("reminders/:id/read")
  @RequirePermission("payments.view")
  @ApiOperation({ summary: "Mark one reminder as seen" })
  @ApiOkResponse({ standardSchema: reminderListSchema })
  readReminder(
    @Query({ schema: branchQuerySchema }) { branch }: Branch,
    @Param({ schema: idParamSchema }) { id }: { id: string },
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<ReminderList> {
    return this.finance.readReminder(branch, id, { staff, ip });
  }

  @Post("reminders/read")
  @RequirePermission("payments.view")
  @ApiOperation({ summary: "Mark every reminder as seen" })
  @ApiOkResponse({ standardSchema: reminderListSchema })
  readAll(
    @Query({ schema: branchQuerySchema }) { branch }: Branch,
    @CurrentStaff() staff: AccessClaims,
    @Ip() ip: string,
  ): Promise<ReminderList> {
    return this.finance.readAllReminders(branch, { staff, ip });
  }

  /* ------------------------------------------------------------- profit */

  @Get("profit")
  @Header("Cache-Control", "no-store")
  @RequirePermission("payments.view")
  @ApiOperation({ summary: "Takings, less the drinks, less the bills" })
  @ApiOkResponse({ standardSchema: profitViewSchema })
  profit(
    @Query({ schema: branchQuerySchema }) { branch }: Branch,
    @Query({ schema: financeRangeSchema }) ask: FinanceRange,
  ): Promise<ProfitView> {
    return this.finance.profit(branch, ask);
  }
}
