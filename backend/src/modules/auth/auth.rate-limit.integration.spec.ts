import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';

/**
 * [SECURITY-RL-01 / RL-02] Kiểm thử tích hợp rate-limit của /auth/* với ThrottlerGuard THẬT (HTTP qua supertest).
 *
 * - RL-01: kẻ tấn công gọi thẳng BE, đổi header `x-az-client-ip` mỗi request để né giới hạn 5 lần/10 phút của
 *   `POST /auth/register`. Trước bản vá: không bao giờ bị 429. Sau bản vá (BE có `FIREWALL_BYPASS_SECRET`): header chỉ
 *   được tin khi kèm `x-az-internal-secret` đúng, nên request thứ 6 bị 429.
 * - RL-02: `POST /auth/login`, `POST /auth/refresh` trước đây KHÔNG có trần dồn dập theo IP ở tầng ứng dụng.
 */
describe('Auth rate-limit (SECURITY-RL-01/02) - tích hợp', () => {
  let app: NestExpressApplication;
  const OLD_ENV = process.env.FIREWALL_BYPASS_SECRET;
  const SECRET = 'fe-to-be-shared-secret-123';
  const authService = {
    register: jest.fn().mockResolvedValue({ message: 'ok' }),
    login: jest.fn().mockResolvedValue({ access_token: 'a' }),
    refresh: jest.fn().mockResolvedValue({ access_token: 'a' }),
  };

  const body = {
    name: 'Bot',
    email: 'bot@example.com',
    password: 'Password@123',
  };

  beforeEach(async () => {
    process.env.FIREWALL_BYPASS_SECRET = SECRET;
    jest.clearAllMocks();
    // Mỗi test dựng app mới -> storage in-memory của throttler sạch.
    const moduleRef = await Test.createTestingModule({
      imports: [
        ThrottlerModule.forRoot([
          { name: 'default', ttl: 60_000, limit: 1000 },
        ]),
      ],
      controllers: [AuthController],
      providers: [{ provide: AuthService, useValue: authService }],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    // Giống main.ts: tin đúng 1 lớp proxy -> req.ip lấy từ X-Forwarded-For (giả lập IP thật do Vercel edge gắn).
    app.set('trust proxy', 1);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  afterAll(() => {
    if (OLD_ENV === undefined) delete process.env.FIREWALL_BYPASS_SECRET;
    else process.env.FIREWALL_BYPASS_SECRET = OLD_ENV;
  });

  it('RL-01: đổi x-az-client-ip mỗi request (không kèm secret) KHÔNG né được giới hạn đăng ký', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 7; i++) {
      const res = await request(app.getHttpServer())
        .post('/auth/register')
        .set('X-Forwarded-For', '203.0.113.7')
        .set('x-az-client-ip', `10.0.${i}.${i + 1}`)
        .send(body);
      statuses.push(res.status);
    }
    expect(statuses.slice(0, 5).every((s) => s === 201)).toBe(true);
    expect(statuses[5]).toBe(429);
    expect(statuses[6]).toBe(429);
    expect(authService.register).toHaveBeenCalledTimes(5);
    // IP ghi nhận cho đăng ký là IP thật (req.ip), không phải IP giả trong header.
    expect(authService.register.mock.calls[0][1]).toBe('203.0.113.7');
  });

  it('RL-01: header sai secret cũng bị bỏ qua', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      const res = await request(app.getHttpServer())
        .post('/auth/register')
        .set('X-Forwarded-For', '203.0.113.8')
        .set('x-az-client-ip', `10.1.${i}.1`)
        .set('x-az-internal-secret', 'wrong-secret-of-same-len!!')
        .send(body);
      statuses.push(res.status);
    }
    expect(statuses[5]).toBe(429);
  });

  it('RL-01: route trung gian FE (đúng secret) vẫn đếm riêng theo IP người dùng thật (không gộp chung 1 IP hạ tầng FE)', async () => {
    // 2 người dùng khác nhau cùng đi qua 1 IP hạ tầng FE: mỗi người 5 lần đều qua.
    for (const userIp of ['198.51.100.1', '198.51.100.2']) {
      for (let i = 0; i < 5; i++) {
        const res = await request(app.getHttpServer())
          .post('/auth/register')
          .set('X-Forwarded-For', '76.76.21.21')
          .set('x-az-client-ip', userIp)
          .set('x-az-internal-secret', SECRET)
          .send(body);
        expect(res.status).toBe(201);
      }
    }
    expect(authService.register.mock.calls[0][1]).toBe('198.51.100.1');
    const sixth = await request(app.getHttpServer())
      .post('/auth/register')
      .set('X-Forwarded-For', '76.76.21.21')
      .set('x-az-client-ip', '198.51.100.1')
      .set('x-az-internal-secret', SECRET)
      .send(body);
    expect(sixth.status).toBe(429);
  });

  it('RL-02: login dồn dập từ 1 IP -> 429 RATE_LIMITED kèm retryAfterSeconds; đổi x-az-client-ip không né được', async () => {
    let last: request.Response | undefined;
    let ok = 0;
    for (let i = 0; i < 35; i++) {
      last = await request(app.getHttpServer())
        .post('/auth/login')
        .set('X-Forwarded-For', '203.0.113.9')
        .set('x-az-client-ip', `10.2.${i}.1`)
        .send({ email: 'a@b.co', password: 'x' });
      if (last.status === 200) ok++;
    }
    expect(ok).toBe(30);
    expect(last!.status).toBe(429);
    expect(last!.body.code).toBe('RATE_LIMITED');
    expect(last!.body.retryAfterSeconds).toBeGreaterThan(0);
    expect(authService.login).toHaveBeenCalledTimes(30);

    // IP khác vẫn đăng nhập bình thường (không chặn nhầm cả hệ thống).
    const other = await request(app.getHttpServer())
      .post('/auth/login')
      .set('X-Forwarded-For', '203.0.113.10')
      .send({ email: 'a@b.co', password: 'x' });
    expect(other.status).toBe(200);
  });

  it('RL-02: refresh dồn dập từ 1 IP -> 429 sau 60 lần/phút', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 62; i++) {
      const res = await request(app.getHttpServer())
        .post('/auth/refresh')
        .set('X-Forwarded-For', '203.0.113.11')
        .send({ refreshToken: 't' });
      statuses.push(res.status);
    }
    expect(statuses.filter((s) => s === 200)).toHaveLength(60);
    expect(statuses[60]).toBe(429);
  });
});
