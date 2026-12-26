import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from "@nestjs/common";
import { Request } from "express";
import { callerKindOf } from "src/business/content-access";
import { Token } from "src/models/token.model";
import { withGuardInfo } from "./guard-info";

/**
 * Stands in front of a route that stores something a learner did (a result, a video position): school staff
 * are refused with a 403. The token's role alone decides, as `callerKindOf` reads it, so a learner account
 * kept for a teacher (`is_teacher_acc`) is a learner here, and so is a token without a role.
 *
 * It runs AFTER the route's access guard (which has put the user on the request) and BEFORE the content
 * guard, so staff get the same 403 whatever the request names or carries; with no user it fails closed.
 *
 *   @UseGuards(LearnerOnlyGuard, ContentAccessGuard("lessonquiz", "lessonquizid"))
 */
@Injectable()
export class LearnerOnlyGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request: Request & { user?: Token } = context.switchToHttp().getRequest();
    if (!request.user) {
      throw new UnauthorizedException();
    }
    if (callerKindOf(request.user) === "staff") {
      throw new ForbiddenException();
    }
    return true;
  }
}
withGuardInfo(LearnerOnlyGuard, { label: "LearnerOnlyGuard" });
