import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import { getDataSourceToken } from '@nestjs/typeorm';
import express from 'express';
import request from 'supertest';
import { KeepAliveController } from '../../keep-alive/keep-alive.controller';
import { AdmsController } from '../../modules/zk-device/adms.controller';
import { ZkDeviceService } from '../../modules/zk-device/zk-device.service';

/**
 * Kiểm thử tích hợp (HTTP thật qua supertest) cho các endpoint CÔNG KHAI không cần JWT:
 * - SECURITY-DOS-02: `/keep-alive` bị gọi dồn dập -> mỗi GET chạy 1 `SELECT 1` thật. Sau vá: 20 lần/phút/IP rồi 429.
 * - SECURITY-ADMS-01: `/iclock/cdata` chấp nhận log chấm công từ bất kỳ ai biết SN. Sau vá (khi có ZK_ADMS_ALLOWED_IPS):
 *   chỉ IP văn phòng được ghi.
 */
describe('Endpoint công khai - rate limit & nguồn ADMS (tích hợp)', () => {
  let app: NestExpressApplication;
  const ds = { isInitialized: true, query: jest.fn().mockResolvedValue([{ alive: 1 }]) };
  const zk = {
    isKnownDeviceSerial: jest.fn((sn: string) => sn === 'SN123'),
    ingestPushAttendance: jest.fn().mockResolvedValue(undefined),
  };
  const OLD = process.env.ZK_ADMS_ALLOWED_IPS;

  beforeEach(async () => {
    jest.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 1000 }])],
      controllers: [KeepAliveController, AdmsController],
      providers: [
        { provide: getDataSourceToken(), useValue: ds },
        { provide: ZkDeviceService, useValue: zk },
      ],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
    app.set('trust proxy', 1);
    app.use('/iclock/cdata', express.text({ type: () => true, limit: '2mb' }));
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  afterAll(() => {
    if (OLD === undefined) delete process.env.ZK_ADMS_ALLOWED_IPS;
    else process.env.ZK_ADMS_ALLOWED_IPS = OLD;
  });

  it('DOS-02: GET /keep-alive dồn dập từ 1 IP -> 429 sau 20 lần, DB chỉ bị chạm 20 lần', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 25; i++) {
      const res = await request(app.getHttpServer()).get('/keep-alive').set('X-Forwarded-For', '203.0.113.50');
      statuses.push(res.status);
    }
    expect(statuses.filter((s) => s === 200)).toHaveLength(20);
    expect(statuses[20]).toBe(429);
    expect(ds.query).toHaveBeenCalledTimes(20);

    // Monitor ở IP khác không bị ảnh hưởng.
    const other = await request(app.getHttpServer()).head('/keep-alive').set('X-Forwarded-For', '198.51.100.60');
    expect(other.status).toBe(200);
  });

  it('ADMS-01: có ZK_ADMS_ALLOWED_IPS -> log từ IP lạ (dù đúng SN) bị bỏ qua, vẫn trả OK', async () => {
    process.env.ZK_ADMS_ALLOWED_IPS = '113.161.10.20';
    const forged = await request(app.getHttpServer())
      .post('/iclock/cdata?SN=SN123&table=ATTLOG')
      .set('X-Forwarded-For', '203.0.113.66')
      .set('Content-Type', 'text/plain')
      .send('1\t2026-12-22 08:00:00\t0\t1\t0\t0');
    expect(forged.status).toBe(200);
    expect(forged.text).toBe('OK');
    expect(zk.ingestPushAttendance).not.toHaveBeenCalled();

    const real = await request(app.getHttpServer())
      .post('/iclock/cdata?SN=SN123&table=ATTLOG')
      .set('X-Forwarded-For', '113.161.10.20')
      .set('Content-Type', 'text/plain')
      .send('1\t2026-12-22 08:00:00\t0\t1\t0\t0');
    expect(real.status).toBe(200);
    expect(zk.ingestPushAttendance).toHaveBeenCalledTimes(1);
  });

  it('ADMS-01: chưa cấu hình ZK_ADMS_ALLOWED_IPS -> hành vi cũ (chỉ kiểm SN)', async () => {
    delete process.env.ZK_ADMS_ALLOWED_IPS;
    await request(app.getHttpServer())
      .post('/iclock/cdata?SN=SN123&table=ATTLOG')
      .set('X-Forwarded-For', '203.0.113.66')
      .set('Content-Type', 'text/plain')
      .send('x');
    expect(zk.ingestPushAttendance).toHaveBeenCalledTimes(1);
  });
});
