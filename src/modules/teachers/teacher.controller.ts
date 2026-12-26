import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { OrgPolicy } from "src/decorators/orgPolicy.decorator";
import { ApiBearerAuth, ApiBody, ApiParam, ApiQuery, ApiResponse, ApiTags } from "@nestjs/swagger";
import "multer";
import { ContentTranslations, withContentLanguage } from "src/business/content-translations";
import { NO_SCHOOL_NAME, schoolScopeFromToken } from "src/business/school-identity";
import { StandardBusiness } from "src/business/standard.business";
import { StudentBusiness } from "src/business/student.business";
import { TeacherBusiness } from "src/business/teacher.business";
import { TeacherPagesBusiness } from "src/business/teacher-pages.business";
import { CONTENT_TRANSLATIONS_HEADER } from "src/constants/content-translations";
import { User } from "src/decorators/user.decorator";
import { AccessGuard } from "src/guards/access.guard";
import { ContentAccessGuard } from "src/guards/content-access.guard";
import {
  BusinessValidationInterceptor,
  SchemaValidationInterceptor,
} from "src/interceptors";
import { TokenType } from "src/models/enums";
import { SchoolRole } from "src/models/enums/school.role.enum";
import { IMultiPaging } from "src/models/IPaging";
import { Token } from "src/models/token.model";
import { assertTeacherStudent, TeacherStudent } from "./teacher.business.validator";
import { studentstats } from "./teacher.request.validator";

@ApiTags("Teacher")
@Controller("teacher")
@ApiBearerAuth()
@UseGuards(
  AccessGuard(
    TokenType.ACCESS,
    SchoolRole.ADMIN,
    SchoolRole.SUPERADMIN,
    SchoolRole.TEACHER
  )
)
@ApiResponse({
  status: 400,
  description: "Error in request",
})
@ApiResponse({
  status: 500,
  description: "Server error",
})
export class TeacherController {
  @Get("standards")
  @OrgPolicy("teacher", { enforcedBy: "src/modules/org-boundary.leak.spec.ts" })
  @ApiResponse({
    status: 200,
    description: "Teacher standard fetch successfully",
  })
  @HttpCode(HttpStatus.OK)
  async getallstandards(@User() user: Token): Promise<any> {
    return {
      data: await new TeacherBusiness().getTeacherStandard(
        (await schoolScopeFromToken(user)) ?? NO_SCHOOL_NAME
      ),
      error: false,
    };
  }

  @Get("stats")
  @OrgPolicy("teacher", { enforcedBy: "src/modules/org-boundary.leak.spec.ts" })
  @ApiResponse({
    status: 200,
    description: "Teacher stats fetch successfully",
  })
  @HttpCode(HttpStatus.OK)
  async getallstats(@User() user: Token): Promise<any> {
    const tb = new TeacherBusiness();
    const school = (await schoolScopeFromToken(user)) ?? NO_SCHOOL_NAME;
    return {
      data: {
        total: await tb.getTeacherStudentsCount(school),
        gendercount: await tb.getTeacherStudentsGenderCount(school),
      },
      error: false,
    };
  }

  @Get("students")
  @OrgPolicy("teacher", { enforcedBy: "src/modules/org-boundary.leak.spec.ts" })
  @ApiResponse({
    status: 200,
    description: "Teacher students fetch successfully",
  })
  @HttpCode(HttpStatus.OK)
  async getallstudents(@User() user: Token): Promise<any> {
    const tb = new StudentBusiness();
    return {
      data: await tb.getstudentbyschool((await schoolScopeFromToken(user)) ?? NO_SCHOOL_NAME),
      error: false,
    };
  }

  @Get("profile")
  @OrgPolicy("teacher", { enforcedBy: "src/modules/org-boundary.leak.spec.ts" })
  @ApiResponse({
    status: 200,
    description: "Teacher profiles fetch successfully",
  })
  @ApiQuery({ name: "standard", required: false, type: 'string' })
  @HttpCode(HttpStatus.OK)
  async getteacherprofile(
    @User() user: Token,
    @Query("standard") standard: string = '',
  ): Promise<any> {
    const tb = new TeacherBusiness();
    return {
      data: await tb.getTeacherProfile(user, standard),
      error: false,
    };
  }

  @Get("stats/student/:studentid")
  @OrgPolicy("teacher", { enforcedBy: "src/modules/org-boundary.leak.spec.ts" })
  @ApiResponse({
    status: 200,
    description: "Student stats fetch successfully",
  })
  @UseInterceptors(
    new SchemaValidationInterceptor(studentstats),
    new BusinessValidationInterceptor([TeacherStudent])
  )
  @HttpCode(HttpStatus.OK)
  @ApiParam({ name: `studentid`, type: "string", required: true })
  @HttpCode(HttpStatus.OK)
  async getstudentstats(@Param("studentid") studentid: string, @User() user: Token): Promise<any> {
    await assertTeacherStudent(user, studentid);
    const tb = new StudentBusiness();
    return {
      data: (await tb.getstudentstats(studentid))[0],
      error: false,
    };
  }

  @Get("stats/student/:studentid/practice")
  @OrgPolicy("teacher", { enforcedBy: "src/modules/org-boundary.leak.spec.ts" })
  @ApiResponse({
    status: 200,
    description: "Student practice stats fetch successfully",
  })
  @UseInterceptors(
    new SchemaValidationInterceptor(studentstats),
    new BusinessValidationInterceptor([TeacherStudent])
  )
  @HttpCode(HttpStatus.OK)
  @ApiParam({ name: `studentid`, type: "string", required: true })
  @HttpCode(HttpStatus.OK)
  async getstudentpracticestats(
    @Param("studentid") studentid: string,
    @User() user: Token
  ): Promise<any> {
    await assertTeacherStudent(user, studentid);
    const tb = new StudentBusiness();
    return {
      data: await tb.getstudentpracticestats(studentid),
      error: false,
    };
  }

  @Get("stats/student/:studentid/quiz")
  @OrgPolicy("teacher", { enforcedBy: "src/modules/org-boundary.leak.spec.ts" })
  @ApiResponse({
    status: 200,
    description: "Student quiz stats fetch successfully",
  })
  @UseInterceptors(
    new SchemaValidationInterceptor(studentstats),
    new BusinessValidationInterceptor([TeacherStudent])
  )
  @HttpCode(HttpStatus.OK)
  @ApiParam({ name: `studentid`, type: "string", required: true })
  @HttpCode(HttpStatus.OK)
  async getstudentquizstats(
    @Param("studentid") studentid: string,
    @User() user: Token
  ): Promise<any> {
    await assertTeacherStudent(user, studentid);
    const tb = new StudentBusiness();
    return {
      data: await tb.getstudentquizstats(studentid),
      error: false,
    };
  }

  @Get("stats/student/:studentid/level")
  @OrgPolicy("teacher", { enforcedBy: "src/modules/org-boundary.leak.spec.ts" })
  @ApiResponse({
    status: 200,
    description: "Student level stats fetch successfully",
  })
  @UseInterceptors(
    new SchemaValidationInterceptor(studentstats),
    new BusinessValidationInterceptor([TeacherStudent])
  )
  @HttpCode(HttpStatus.OK)
  @ApiParam({ name: `studentid`, type: "string", required: true })
  @HttpCode(HttpStatus.OK)
  async getstudentlevelstats(
    @Param("studentid") studentid: string,
    @User() user: Token
  ): Promise<any> {
    await assertTeacherStudent(user, studentid);
    const tb = new StudentBusiness();
    return {
      data: await tb.getstudentlevelstats(studentid),
      error: false,
    };
  }

  @Get('standard/all')
  @OrgPolicy("teacher", { enforcedBy: "src/modules/org-boundary.leak.spec.ts" })
  @ApiResponse({
    status: 200,
    description: "Fetched standards successfully",
  })
  @ApiResponse({
    status: 400,
    description: "Error fetching standards",
  })
  @ApiResponse({
    status: 500,
    description: "Server error",
  })
  @UseGuards(AccessGuard(TokenType.ACCESS))
  @ApiQuery({ name: "standard", required: false, type: 'string' })
  @HttpCode(HttpStatus.OK)
  async getAllLessons(
    @Query("standard") standardname: string = '',
    @User() user: Token
  ): Promise<any> {
    const data = await new StandardBusiness().getStandardsWithFilter(await schoolScopeFromToken(user), standardname);
    return {
        data: data,
        error: false,
    };
  }

  @Post('studentprogress')
  @OrgPolicy("teacher", { enforcedBy: "src/modules/org-boundary.leak.spec.ts" })
  @ApiResponse({
    status: 200,
    description: "Fetched students progress successfully",
  })
  @ApiResponse({
    status: 400,
    description: "Error fetching students progress",
  })
  @ApiResponse({
    status: 500,
    description: "Server error",
  })
  @ApiBody({ required: false, type: IMultiPaging })
  @HttpCode(HttpStatus.OK)
  async getStudentsProgress(
    @Body() body: IMultiPaging,
    @User() user: Token
  ): Promise<any> {
    const data = await new TeacherBusiness().getStudentsScoresData(user, body);
    return {
      error: false,
      data: {
        data: data.rows,
        total: data.count,
        pageindex: body?.pageindex || 0,
        pagesize: body?.pagesize || 0,
      },
    };
  }

  @Get('studentinfo')
  @OrgPolicy("teacher", { enforcedBy: "src/modules/org-boundary.leak.spec.ts" })
  @ApiResponse({
    status: 200,
    description: "Fetched standards successfully",
  })
  @ApiResponse({
    status: 400,
    description: "Error fetching standards",
  })
  @ApiResponse({
    status: 500,
    description: "Server error",
  })
  @UseGuards(AccessGuard(TokenType.ACCESS))
  @ApiQuery({ name: "studentid", required: false, type: 'string' })
  @HttpCode(HttpStatus.OK)
  async getStudentInfo(
    @Query("studentid") studentid: string = '',
    @User() user: Token
  ): Promise<any> {
    // Only a learner of the token's school: any other answers as no learner.
    const data = await new TeacherBusiness().getStudentLastCompletedQuiz(studentid ?? '', 2, (await schoolScopeFromToken(user)) ?? NO_SCHOOL_NAME);
    return {
        data: data,
        error: false,
    };
  }

  @Get("classes")
  @OrgPolicy("teacher", { enforcedBy: "src/modules/org-boundary.leak.spec.ts" })
  @ApiResponse({
    status: 200,
    description: "The school's classes, each with its number of learners",
  })
  @HttpCode(HttpStatus.OK)
  async getclasses(
    @User() user: Token,
    @Headers(CONTENT_TRANSLATIONS_HEADER.toLowerCase()) translationsheader?: string,
  ): Promise<any> {
    const translations = ContentTranslations.from(translationsheader, user);
    return withContentLanguage(translations, {
      data: await new TeacherPagesBusiness().getclasses(user),
      error: false,
    });
  }

  @Get("classes/:standardid/overview")
  @OrgPolicy("teacher", { enforcedBy: "src/modules/org-boundary.leak.spec.ts" })
  @ApiResponse({
    status: 200,
    description: "How one class is doing",
  })
  @ApiParam({ name: "standardid", type: "string", required: true })
  @HttpCode(HttpStatus.OK)
  async getclassoverview(
    @Param("standardid") standardid: string,
    @User() user: Token,
    @Headers(CONTENT_TRANSLATIONS_HEADER.toLowerCase()) translationsheader?: string,
  ): Promise<any> {
    const translations = ContentTranslations.from(translationsheader, user);
    return withContentLanguage(translations, {
      data: await new TeacherPagesBusiness().getclassoverview(user, standardid, translations),
      error: false,
    });
  }

  @Get("learners/:studentid")
  @OrgPolicy("teacher", { enforcedBy: "src/modules/org-boundary.leak.spec.ts" })
  @ApiResponse({
    status: 200,
    description: "One learner's progress",
  })
  @ApiParam({ name: "studentid", type: "string", required: true })
  @HttpCode(HttpStatus.OK)
  async getlearner(
    @Param("studentid") studentid: string,
    @User() user: Token,
    @Headers(CONTENT_TRANSLATIONS_HEADER.toLowerCase()) translationsheader?: string,
  ): Promise<any> {
    const translations = ContentTranslations.from(translationsheader, user);
    return withContentLanguage(translations, {
      data: await new TeacherPagesBusiness().getlearner(user, studentid, translations),
      error: false,
    });
  }

  @Get("classes/:standardid/modules/:levelid")
  @OrgPolicy("teacher", { enforcedBy: "src/modules/org-boundary.leak.spec.ts" })
  @ApiResponse({
    status: 200,
    description: "One module's quizzes for one class",
  })
  @UseGuards(ContentAccessGuard("level", "levelid"))
  @ApiParam({ name: "standardid", type: "string", required: true })
  @ApiParam({ name: "levelid", type: "string", required: true })
  @HttpCode(HttpStatus.OK)
  async getclassmodule(
    @Param("standardid") standardid: string,
    @Param("levelid") levelid: string,
    @User() user: Token,
    @Headers(CONTENT_TRANSLATIONS_HEADER.toLowerCase()) translationsheader?: string,
  ): Promise<any> {
    const translations = ContentTranslations.from(translationsheader, user);
    return withContentLanguage(translations, {
      data: await new TeacherPagesBusiness().getclassmodule(user, standardid, levelid, translations),
      error: false,
    });
  }

  @Get("classes/:standardid/lessons/:lessonid")
  @OrgPolicy("teacher", { enforcedBy: "src/modules/org-boundary.leak.spec.ts" })
  @ApiResponse({
    status: 200,
    description: "One lesson's quizzes and their questions for one class",
  })
  @UseGuards(ContentAccessGuard("lesson", "lessonid"))
  @ApiParam({ name: "standardid", type: "string", required: true })
  @ApiParam({ name: "lessonid", type: "string", required: true })
  @HttpCode(HttpStatus.OK)
  async getclasslesson(
    @Param("standardid") standardid: string,
    @Param("lessonid") lessonid: string,
    @User() user: Token,
    @Headers(CONTENT_TRANSLATIONS_HEADER.toLowerCase()) translationsheader?: string,
  ): Promise<any> {
    const translations = ContentTranslations.from(translationsheader, user);
    return withContentLanguage(translations, {
      data: await new TeacherPagesBusiness().getclasslesson(user, standardid, lessonid, translations),
      error: false,
    });
  }

  @Get("classes/:standardid/modules/:levelid/quiz")
  @OrgPolicy("teacher", { enforcedBy: "src/modules/org-boundary.leak.spec.ts" })
  @ApiResponse({
    status: 200,
    description: "One module quiz and its questions for one class",
  })
  @UseGuards(ContentAccessGuard("level", "levelid"))
  @ApiParam({ name: "standardid", type: "string", required: true })
  @ApiParam({ name: "levelid", type: "string", required: true })
  @HttpCode(HttpStatus.OK)
  async getclassmodulequiz(
    @Param("standardid") standardid: string,
    @Param("levelid") levelid: string,
    @User() user: Token,
    @Headers(CONTENT_TRANSLATIONS_HEADER.toLowerCase()) translationsheader?: string,
  ): Promise<any> {
    const translations = ContentTranslations.from(translationsheader, user);
    return withContentLanguage(translations, {
      data: await new TeacherPagesBusiness().getclassmodulequiz(user, standardid, levelid, translations),
      error: false,
    });
  }
}
