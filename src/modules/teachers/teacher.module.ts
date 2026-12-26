import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { NextFunction, Request, Response } from 'express';
import { TeacherController } from './teacher.controller';

// Devices are shared, so no HTTP cache may keep an answer of the teacher routes.
const noStore = (_request: Request, response: Response, next: NextFunction): void => {
  response.setHeader('Cache-Control', 'no-store');
  next();
};

@Module({
  controllers: [TeacherController],
})
export class TeacherModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(noStore).forRoutes(TeacherController);
  }
}
