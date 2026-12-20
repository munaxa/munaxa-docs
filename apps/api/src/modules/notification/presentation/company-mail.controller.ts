import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Post, Put } from '@nestjs/common';

import {
  type CompanyMailSignInResult,
  type CompanyMailSignInStart,
  type CompanyMailTestResult,
  type CompanyMailView,
  type CompleteCompanyMailSignInBody,
  type SaveCompanyMailBody,
  type StartCompanyMailSignInBody,
  type TestCompanyMailBody,
  completeCompanyMailSignInSchema,
  saveCompanyMailSchema,
  startCompanyMailSignInSchema,
  testCompanyMailSchema,
} from '@edms/contracts';
import { Permission } from '@edms/domain';

import { RequirePermission } from '../../../core/authorization/permission.decorator';
import { ZodValidationPipe } from '../../../core/http/zod-validation.pipe';
import { CompanyMailService } from '../application/company-mail.service';

/**
 * Settings > Company email (20 Dec 2026, owner decision; report `2026-12-20-docs-company-smtp`).
 *
 * Behind `settings:manage`, which only the company's Tenant admin holds: this decides which server
 * carries every notification the company's people receive, and it holds a credential to that
 * server. Nothing here returns the password or a token, and the sign-in callback is finished by the
 * same signed-in administrator through this API, never by an unauthenticated route.
 *
 * "Send test email" and the sign-in routes are rate limited per company (`core/security/rate-limit.ts`).
 */
@Controller({ path: 'admin/company-email', version: '1' })
@RequirePermission(Permission.SETTINGS_MANAGE)
export class CompanyMailController {
  constructor(private readonly companyMail: CompanyMailService) {}

  @Get()
  view(): Promise<CompanyMailView> {
    return this.companyMail.view();
  }

  @Put()
  @HttpCode(HttpStatus.NO_CONTENT)
  async save(
    @Body(new ZodValidationPipe(saveCompanyMailSchema)) body: SaveCompanyMailBody,
  ): Promise<void> {
    await this.companyMail.save(body);
  }

  @Post('test')
  @HttpCode(HttpStatus.OK)
  test(
    @Body(new ZodValidationPipe(testCompanyMailSchema)) body: TestCompanyMailBody,
  ): Promise<CompanyMailTestResult> {
    return this.companyMail.test(body);
  }

  @Post('sign-in')
  @HttpCode(HttpStatus.OK)
  startSignIn(
    @Body(new ZodValidationPipe(startCompanyMailSignInSchema)) body: StartCompanyMailSignInBody,
  ): Promise<CompanyMailSignInStart> {
    return this.companyMail.startSignIn(body.method);
  }

  @Post('sign-in/complete')
  @HttpCode(HttpStatus.OK)
  completeSignIn(
    @Body(new ZodValidationPipe(completeCompanyMailSignInSchema))
    body: CompleteCompanyMailSignInBody,
  ): Promise<CompanyMailSignInResult> {
    return this.companyMail.completeSignIn(body.state, body.code);
  }

  /** Forgets the password or sign-in and switches the company back to Munaxa's sender. */
  @Delete('connection')
  @HttpCode(HttpStatus.NO_CONTENT)
  async disconnect(): Promise<void> {
    await this.companyMail.disconnect();
  }
}
