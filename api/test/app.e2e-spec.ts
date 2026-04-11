import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { AppModule } from './../src/app.module';

describe('SlotsController (e2e)', () => {
  let app: INestApplication;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('/slots (GET)', () => {
    return request(app.getHttpServer())
      .get('/slots')
      .expect(200)
      .expect(({ body }) => {
        expect(body).toHaveProperty('data');
        expect(Array.isArray(body.data)).toBe(true);
      });
  });
});
